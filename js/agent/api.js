// Agent API: the tools an MCP client can call. Everything runs in this tab against the same store
// and actions the UI uses, so agent edits are rendered live and undone with Ctrl+Z.
//
// Every tool takes a plain args object and returns a JSON-able result. Throw AgentError for
// problems the agent can fix (they are reported as tool errors, not crashes).
import { store } from '../state/store.js';
import { history } from '../state/history.js';
import { viewport } from '../canvas/viewport.js';
import { NODE_TYPES, CATEGORIES, getDef, resolvePorts } from '../catalog/index.js';
import { buildGraph, hasType, COL, ROW } from '../graph/build.js';
import { markFresh, sync, boundsOf } from '../graph/nodes.js';
import { layeredLayout } from '../graph/layout.js';
import { findPort } from '../graph/ports.js';
import { reparent } from '../state/actions.js';
import { TEMPLATES } from '../catalog/templates.js';
import { toMermaid, toMarkdown } from '../export/mermaid.js';
import { toPseudocode } from '../export/pseudocode.js';
import { buildSvg } from '../export/svg.js';
import { svgToPngBlob } from '../export/png.js';
import { serialize } from '../state/persistence.js';
import { generateCode } from '../export/codegen.js';
import { validateFlow } from '../graph/validate.js';
import { openFlow, goToFlow, createFlow, nameProblem } from '../state/flows.js';
import { ROOT_FLOW } from '../state/store.js';
import { toast } from '../ui/toast.js';
import { uid, clone } from '../util.js';

export class AgentError extends Error {}
const fail = (msg) => { throw new AgentError(msg); };

const SAFE_ID = /^[A-Za-z0-9_-]{1,48}$/;
const isAnno = (n) => getDef(n.type).category === 'notes';
const layoutTargets = (nodes) => nodes.filter((n) => !isAnno(n) && !store.isHidden(n));

// ---------- describing things ----------
function defaultData(def) {
  const d = {};
  for (const f of def.fields) if (f.default !== undefined) d[f.key] = clone(f.default);
  return d;
}

function portStr(p, dir) {
  let t = p.type;
  if (dir === 'in' && p.type !== 'error' && p.accepts?.includes('error')) t += '+error';
  return `${p.id}:${t}`;
}

function nodeInfo(n, { ports = false } = {}) {
  const def = getDef(n.type);
  const base = defaultData(def);
  const data = {};
  for (const [k, v] of Object.entries(n.data || {})) {
    if (JSON.stringify(v) !== JSON.stringify(base[k]) && !(v === '' && base[k] === undefined)) data[k] = v;
  }
  const o = { id: n.id, type: n.type, title: n.title, x: Math.round(n.x), y: Math.round(n.y) };
  if (Object.keys(data).length) o.data = data;
  if (n.color) o.color = n.color;
  if (n.parent) o.parent = n.parent;
  if (n.collapsed) o.collapsed = true;
  if (def.shape === 'group' || def.shape === 'note') { o.w = Math.round(n.w); o.h = Math.round(n.h); }
  if (ports) {
    const p = resolvePorts(def, n.data);
    o.inputs = p.inputs.map((x) => portStr(x, 'in'));
    o.outputs = p.outputs.map((x) => portStr(x, 'out'));
  }
  return o;
}

const edgeInfo = (e) => {
  const o = { id: e.id, from: e.from.node, fromPort: e.from.port, to: e.to.node, toPort: e.to.port };
  if (e.label) o.label = e.label;
  return o;
};

function snapshot({ selectionOnly = false, ports = false } = {}) {
  const sel = store.sel.nodes;
  const keep = selectionOnly && sel.size ? sel : null;
  const nodes = store.doc.nodes.filter((n) => !keep || keep.has(n.id));
  const ids = new Set(nodes.map((n) => n.id));
  return {
    title: store.doc.meta.title,
    flow: store.flowName(),
    flows: store.subflows().length ? [store.flowName(ROOT_FLOW), ...store.subflows().map((f) => f.name)] : undefined,
    direction: store.doc.settings.layout,
    counts: { nodes: nodes.length },
    nodes: nodes.map((n) => nodeInfo(n, { ports })),
    edges: store.doc.edges.filter((e) => ids.has(e.from.node) && ids.has(e.to.node)).map(edgeInfo),
    selection: { nodes: [...store.sel.nodes], edges: [...store.sel.edges] },
  };
}

// ---------- shared mutation plumbing ----------
function existingBounds() {
  return boundsOf(store.doc.nodes.filter((n) => !store.isHidden(n)));
}

function shiftBlock(nodes, dx, dy) {
  for (const n of nodes) { n.x += dx; n.y += dy; }
}

function finishEdit({ added = [], fit = false, layoutAll = false, message = '', quiet = false }) {
  sync(); // render + measure real heights
  if (layoutAll) {
    layeredLayout(layoutTargets(store.doc.nodes));
    reparent(store.doc.nodes.filter((n) => getDef(n.type).shape !== 'group' && !n.parent));
  }
  store.pruneSelection();
  if (added.length) store.selectNodes(added.map((n) => n.id));
  else store.emit('sel');
  store.emit('doc');
  sync();
  history.commit();
  if (fit) {
    const vis = store.doc.nodes.filter((n) => !store.isHidden(n));
    if (vis.length) viewport.fitBounds(boundsOf(vis));
  }
  if (message && !quiet) toast(`Agent: ${message}. Ctrl+Z undoes it.`, { timeout: 3500 });
}

function setDirection(direction) {
  if (!direction) return;
  if (direction !== 'LR' && direction !== 'TB') fail('direction must be "LR" or "TB"');
  if (store.doc.settings.layout !== direction) {
    store.doc.settings.layout = direction;
    store.emit('settings');
  }
}

/** Add a built graph to the document. */
function applyGraph(built, { mode, layout, direction, fit = true, block = false, quiet = false, label = 'built a diagram' }) {
  const { graph, positioned } = built;
  const nodes = graph.nodes;
  setDirection(direction);

  if (mode === 'replace') {
    store.removeNodes(store.doc.nodes.map((n) => n.id));
    store.removeEdges(store.doc.edges.map((e) => e.id));
    store.ui.expanded.clear();
    store.sel.nodes.clear(); store.sel.edges.clear();
  }
  const eb = mode === 'append' ? existingBounds() : null;

  for (const n of nodes) { store.addNode(n); markFresh(n.id); }
  for (const e of graph.edges) store.addEdge(e);

  // keep new, unpositioned blocks clear of what is already on the canvas
  if (eb && (block || positioned === 0) && nodes.length) {
    const nb = boundsOf(nodes);
    shiftBlock(nodes, Math.round(eb.x - nb.x), Math.round(eb.y + eb.h + 110 - nb.y));
  }

  const auto = layout === 'auto' || (layout == null && positioned === 0 && !block);
  if (auto && nodes.length) {
    sync();
    layeredLayout(layoutTargets(nodes));
  }
  reparent(nodes.filter((n) => !n.parent && getDef(n.type).shape !== 'group'));
  finishEdit({
    added: nodes, fit, quiet,
    message: `${label} (${nodes.length} node${nodes.length === 1 ? '' : 's'}, ${graph.edges.length} wire${graph.edges.length === 1 ? '' : 's'})`,
  });
}

// ---------- tools ----------
const tools = {};

tools.get_diagram = (a = {}) => snapshot({ selectionOnly: !!a.selection_only, ports: !!a.include_ports });

tools.list_node_types = (a = {}) => {
  const q = String(a.query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const cat = a.category ? String(a.category).toLowerCase() : null;
  const detail = a.detail ?? (q.length > 0 || !!cat);
  if (cat && !CATEGORIES.some((c) => c.id === cat)) fail(`unknown category "${a.category}". Categories: ${CATEGORIES.map((c) => c.id).join(', ')}`);
  const lines = [];
  let count = 0;
  for (const c of CATEGORIES) {
    if (cat && c.id !== cat) continue;
    const defs = NODE_TYPES.filter((d) => d.category === c.id).filter((d) => {
      if (!q.length) return true;
      const hay = `${d.id} ${d.name} ${d.desc} ${d.keywords.join(' ')} ${c.id} ${c.name}`.toLowerCase();
      return q.every((t) => hay.includes(t));
    });
    if (!defs.length) continue;
    lines.push(`## ${c.name} (${c.id})`);
    for (const d of defs) {
      count++;
      const p = resolvePorts(d, defaultData(d));
      const io = `in: ${p.inputs.map((x) => portStr(x, 'in')).join(', ') || '-'} | out: ${p.outputs.map((x) => portStr(x, 'out')).join(', ') || '-'}${d.ports ? ' (ports depend on data)' : ''}`;
      lines.push(`${d.id} - ${d.name}${d.desc ? ': ' + d.desc : ''}`, `  ${io}`);
      if (detail && d.fields.length) {
        lines.push('  fields: ' + d.fields.map((f) => {
          const bits = [f.type];
          if (f.options) bits.push(f.options.join('|'));
          if (f.default !== undefined && f.default !== '' && !(Array.isArray(f.default) && !f.default.length)) bits.push(`default ${JSON.stringify(f.default)}`);
          return `${f.key} (${bits.join(', ')})`;
        }).join('; '));
      }
    }
  }
  if (!count) return `No node types match${a.query ? ` "${a.query}"` : ''}. Try fewer words or omit query to list everything.`;
  return `${count} node type${count === 1 ? '' : 's'}. Port format id:type; types are flow, data, error, event, any. "flow+error" inputs also accept error wires.\n\n${lines.join('\n')}`;
};

function checkNewIds(graph) {
  const clash = graph.nodes.filter((n) => store.node(n.id)).map((n) => n.id);
  if (clash.length) fail(`ids already exist in the diagram: ${clash.join(', ')}. Choose new ids, or use edit_diagram to change existing nodes.`);
}

tools.build_diagram = (a = {}) => {
  const mode = a.mode || 'replace';
  if (mode !== 'replace' && mode !== 'append') fail('mode must be "replace" or "append"');
  if (!Array.isArray(a.nodes) && !Array.isArray(a.edges)) fail('provide "nodes" (and usually "edges")');
  const built = buildGraph(
    { nodes: a.nodes || [], edges: a.edges || [] },
    { external: mode === 'append' ? (id) => store.node(id) : null },
  );
  if (built.problems.length && a.strict) {
    return { ok: false, applied: false, problems: built.problems, warnings: built.warnings };
  }
  if (mode === 'append') checkNewIds(built.graph);
  if (a.title) { store.doc.meta.title = String(a.title); store.emit('meta'); }
  // edges that point at existing nodes are only valid in append mode; they carry real ids already
  applyGraph(built, { mode, layout: a.layout, direction: a.direction, fit: a.fit !== false, quiet: !!a.quiet });
  const out = {
    ok: true,
    added: { nodes: built.graph.nodes.length, edges: built.graph.edges.length },
    total: { nodes: store.doc.nodes.length, edges: store.doc.edges.length },
    ids: built.graph.nodes.map((n) => n.id),
  };
  if (built.problems.length) { out.problems = built.problems; out.note = 'Valid items were applied; fix the problems with edit_diagram.'; }
  if (built.warnings.length) out.warnings = built.warnings;
  return out;
};

// ---- edit_diagram ----
function needNode(id, what = 'node') {
  const n = id == null ? null : store.node(String(id));
  if (!n) fail(`unknown ${what} "${id}"`);
  return n;
}

function findEdges(op) {
  if (op.edge) {
    const e = store.edge(op.edge);
    if (!e) fail(`unknown edge "${op.edge}"`);
    return [e];
  }
  if (!op.from || !op.to) fail('give either "edge" (an edge id) or both "from" and "to" node ids');
  const list = store.doc.edges.filter((e) => e.from.node === op.from && e.to.node === op.to &&
    (!op.fromPort || e.from.port === op.fromPort) && (!op.toPort || e.to.port === op.toPort));
  if (!list.length) fail(`no wire from "${op.from}" to "${op.to}"`);
  return list;
}

function pruneDangling(nodeId) {
  const n = store.node(nodeId);
  const dead = store.doc.edges.filter((e) => (e.from.node === nodeId && !findPort(n, e.from.port, 'out')) ||
    (e.to.node === nodeId && !findPort(n, e.to.port, 'in')));
  if (dead.length) store.removeEdges(dead.map((e) => e.id));
  return dead.length;
}

const EDIT_OPS = {
  add_node(op, ctx) {
    if (!op.type) fail('add_node needs "type"');
    const id = op.id || uid('n');
    if (!SAFE_ID.test(id)) fail(`bad id "${id}" (use letters, digits, _ and -, max 48)`);
    if (store.node(id)) fail(`id "${id}" already exists`);
    const spec = { ...op, id };
    const hasPos = op.x != null && op.y != null;
    const built = buildGraph({ nodes: [spec], edges: [] }, { external: (i) => store.node(i) });
    if (built.problems.length) fail(built.problems.join('; '));
    const n = built.graph.nodes[0];
    if (!hasPos) {
      const near = op.near ? needNode(op.near, 'near node') : null;
      if (near) { n.x = Math.round(near.x + near.w + 90); n.y = Math.round(near.y); }
      else {
        const b = existingBounds();
        n.x = b ? Math.round(b.x + b.w + 90) : 0;
        n.y = b ? Math.round(b.y) : 0;
      }
      // step down while overlapping another node
      const lr = store.doc.settings.layout !== 'TB';
      for (let i = 0; i < 40 && store.doc.nodes.some((o) => Math.abs(o.x - n.x) < 60 && Math.abs(o.y - n.y) < 40); i++) {
        if (lr) n.y += 90; else n.x += 230;
      }
    }
    store.addNode(n);
    markFresh(n.id);
    ctx.added.push(n);
    if (built.warnings.length) ctx.warnings.push(...built.warnings);
    return { id: n.id };
  },

  update_node(op, ctx) {
    const n = needNode(op.id);
    if (op.title != null) n.title = String(op.title);
    if (op.color !== undefined) n.color = op.color || null;
    if (op.collapsed != null) n.collapsed = !!op.collapsed;
    for (const k of ['x', 'y', 'w', 'h']) if (op[k] != null && Number.isFinite(+op[k])) n[k] = +op[k];
    let removed = 0;
    if (op.data) {
      const def = getDef(n.type);
      const keys = new Set(def.fields.map((f) => f.key));
      for (const [k, v] of Object.entries(op.data)) {
        if (def.fields.length && !keys.has(k)) ctx.warnings.push(`node "${n.id}": "${k}" is not a field of ${n.type} (fields: ${[...keys].join(', ') || 'none'})`);
        if (v === null) delete n.data[k]; else n.data[k] = v;
      }
      removed = pruneDangling(n.id);
    }
    return removed ? { id: n.id, removedWires: removed } : { id: n.id };
  },

  delete_node(op) {
    const n = needNode(op.id);
    const wires = store.doc.edges.filter((e) => e.from.node === n.id || e.to.node === n.id).length;
    store.removeNodes([n.id]);
    return { id: op.id, removedWires: wires };
  },

  connect(op) {
    const built = buildGraph(
      { nodes: [], edges: [{ from: op.from, fromPort: op.fromPort, to: op.to, toPort: op.toPort, label: op.label }] },
      { external: (id) => store.node(id) },
    );
    if (built.problems.length) fail(built.problems.join('; '));
    const e = built.graph.edges[0];
    if (store.hasEdge(e.from, e.to)) fail(`"${op.from}" is already connected to "${op.to}" on those ports`);
    // use a unique id so a later reconnect with the same ports never collides
    const edge = { ...e, id: store.edgeMap.has(e.id) ? uid('e') : e.id };
    store.addEdge(edge);
    return { edge: edge.id, from: `${edge.from.node}:${edge.from.port}`, to: `${edge.to.node}:${edge.to.port}` };
  },

  disconnect(op) {
    const list = findEdges(op);
    store.removeEdges(list.map((e) => e.id));
    return { removed: list.map((e) => e.id) };
  },

  set_label(op) {
    const list = findEdges(op);
    for (const e of list) e.label = op.label == null ? '' : String(op.label);
    return { edges: list.map((e) => e.id) };
  },

  set_parent(op) {
    const n = needNode(op.id);
    if (op.parent == null) { n.parent = null; return { id: n.id }; }
    const p = needNode(op.parent, 'group');
    if (getDef(p.type).shape !== 'group') fail(`"${p.id}" is not a group node (type ${p.type})`);
    if (p.id === n.id || store.childrenOf(n.id).some((c) => c.id === p.id)) fail('a group cannot contain itself');
    n.parent = p.id;
    return { id: n.id, parent: p.id };
  },
};

tools.edit_diagram = (a = {}) => {
  const ops = a.ops;
  if (!Array.isArray(ops) || !ops.length) fail('"ops" must be a non-empty array of operations');
  if (ops.length > 500) fail('too many ops in one call (max 500)');
  const ctx = { added: [], warnings: [] };
  const results = [];
  let okCount = 0;
  ops.forEach((op, index) => {
    const name = op && op.op;
    try {
      if (!EDIT_OPS[name]) fail(`unknown op "${name}". Ops: ${Object.keys(EDIT_OPS).join(', ')}`);
      const r = EDIT_OPS[name](op, ctx);
      results.push({ index, op: name, ok: true, ...r });
      okCount++;
    } catch (err) {
      if (!(err instanceof AgentError)) throw err;
      results.push({ index, op: name, ok: false, error: err.message });
    }
  });
  if (okCount) {
    setDirection(a.direction);
    finishEdit({
      added: ctx.added, fit: !!a.fit, layoutAll: a.layout === 'auto', quiet: !!a.quiet,
      message: `edited the diagram (${okCount} change${okCount === 1 ? '' : 's'})`,
    });
  }
  const out = { ok: okCount > 0, applied: okCount, failed: ops.length - okCount, results };
  if (ctx.warnings.length) out.warnings = ctx.warnings;
  if (okCount === 0) out.ok = false;
  return out;
};

// ---- layout / view / settings ----
tools.auto_layout = (a = {}) => {
  setDirection(a.direction);
  if (!store.doc.nodes.length) fail('the diagram is empty');
  sync();
  const sel = [...store.sel.nodes].map((id) => store.node(id)).filter(Boolean);
  const targets = layoutTargets(a.selection_only && sel.length > 1 ? sel : store.doc.nodes);
  layeredLayout(targets);
  reparent(targets.filter((n) => getDef(n.type).shape !== 'group'));
  finishEdit({ fit: a.fit !== false, quiet: !!a.quiet, message: 'tidied the layout' });
  return { ok: true, laidOut: targets.length, direction: store.doc.settings.layout };
};

tools.select_nodes = (a = {}) => {
  const ids = Array.isArray(a.ids) ? a.ids.map(String) : [];
  if (!ids.length) fail('"ids" must list at least one node id');
  const missing = ids.filter((id) => !store.node(id));
  if (missing.length) fail(`unknown node ids: ${missing.join(', ')}`);
  store.selectNodes(ids);
  if (a.fit !== false) viewport.fitBounds(boundsOf(ids.map((id) => store.node(id))));
  return { ok: true, selected: ids.length };
};

const THEMES = ['light', 'dark', 'system'];
const EDGE_STYLES = ['bezier', 'orthogonal', 'straight'];
const GRID_STYLES = ['dots', 'lines', 'cross', 'none'];

tools.set_settings = (a = {}) => {
  const s = store.doc.settings;
  const changed = [];
  const pick = (name, val, allowed) => { if (!allowed.includes(val)) fail(`${name} must be one of: ${allowed.join(', ')}`); };
  if (a.title != null) { store.doc.meta.title = String(a.title); store.emit('meta'); changed.push('title'); }
  if (a.theme != null) { pick('theme', a.theme, THEMES); s.theme = a.theme; changed.push('theme'); }
  if (a.direction != null) { pick('direction', a.direction, ['LR', 'TB']); s.layout = a.direction; changed.push('direction'); }
  if (a.edge_style != null) { pick('edge_style', a.edge_style, EDGE_STYLES); s.edgeStyle = a.edge_style; changed.push('edge_style'); }
  if (a.grid_style != null) { pick('grid_style', a.grid_style, GRID_STYLES); s.grid.style = a.grid_style; changed.push('grid_style'); }
  if (a.port_labels != null) { s.portLabels = !!a.port_labels; changed.push('port_labels'); }
  if (!changed.length) fail('nothing to change. Options: title, theme, direction, edge_style, grid_style, port_labels');
  store.emit('settings');
  store.setDirty(true);
  const out = { ok: true, changed };
  if (changed.includes('direction')) out.note = 'Existing nodes did not move. Call auto_layout to re-flow them.';
  return out;
};

// ---- templates ----
tools.list_templates = () => TEMPLATES.map((t) => `${t.id} - ${t.name} [${t.group}]: ${t.desc} (${t.nodes.length} nodes)`).join('\n');

tools.apply_template = (a = {}) => {
  const t = TEMPLATES.find((x) => x.id === a.id);
  if (!t) fail(`unknown template "${a.id}". Templates: ${TEMPLATES.map((x) => x.id).join(', ')}`);
  const mode = a.mode || 'replace';
  if (mode !== 'replace' && mode !== 'append') fail('mode must be "replace" or "append"');
  let prefix = '';
  if (mode === 'append') {
    for (let k = 1; k < 100; k++) {
      prefix = `${t.id}${k}_`;
      if (!t.nodes.some(([key]) => store.node(prefix + key))) break;
    }
  }
  const built = buildGraph(t, { idPrefix: prefix });
  if (a.title || mode === 'replace') { store.doc.meta.title = String(a.title || t.name); store.emit('meta'); }
  // templates are drawn left-to-right; re-flow them when the document runs top-to-bottom
  const layout = store.doc.settings.layout === 'TB' ? 'auto' : 'keep';
  applyGraph(built, { mode, layout, fit: a.fit !== false, block: true, label: `inserted the "${t.name}" template` });
  return { ok: true, template: t.id, ids: built.graph.nodes.map((n) => n.id), edges: built.graph.edges.length };
};

// ---- export ----
const FORMATS = ['mermaid', 'markdown', 'pseudocode', 'svg', 'cflow', 'png', 'javascript', 'typescript', 'python'];

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

tools.export_diagram = async (a = {}) => {
  const format = a.format || 'mermaid';
  if (!FORMATS.includes(format)) fail(`format must be one of: ${FORMATS.join(', ')}`);
  if (!store.doc.nodes.length && !store.subflows().length) fail('the diagram is empty');
  const ids = a.selection_only && store.sel.nodes.size ? new Set(store.sel.nodes) : null;
  switch (format) {
    case 'mermaid': return { text: toMermaid(ids) };
    case 'markdown': return { text: toMarkdown(ids) };
    case 'pseudocode': return { text: toPseudocode(ids, { scope: a.scope === 'current' ? 'current' : 'all' }) };
    case 'cflow': return { text: serialize() };
    case 'javascript': case 'typescript': case 'python':
      return { text: generateCode({ javascript: 'js', typescript: 'ts', python: 'py' }[format], { scope: a.scope === 'current' ? 'current' : 'all' }) };
    case 'svg': return { text: buildSvg({ ids, padding: 32, transparent: !!a.transparent }).svg };
    case 'png': {
      sync();
      const out = buildSvg({ ids, padding: 32, transparent: !!a.transparent });
      const max = Math.min(4096, Math.max(256, +a.max_size || 1568));
      const scale = Math.min(2, Math.max(0.15, max / Math.max(out.width, out.height)));
      const { blob, scale: used } = await svgToPngBlob(out, { scale });
      return { image: { data: await toBase64(blob), mimeType: 'image/png' }, text: `PNG of the diagram (${Math.round(out.width * used)}x${Math.round(out.height * used)})` };
    }
    default: return fail('unreachable');
  }
};

// ---- flows & checks ----
tools.open_flow = (a = {}) => {
  const name = String(a.name || '').trim();
  if (!name) fail('"name" is required: "Main" for the top-level flow, or the name of a subflow');
  let target = null;
  if (name.toLowerCase() === 'main') target = ROOT_FLOW;
  else target = store.findFlowByName(name)?.id || null;
  let created = false;
  if (!target) {
    if (!a.create) fail(`no flow named "${name}". Existing: ${[store.flowName(ROOT_FLOW), ...store.subflows().map((f) => f.name)].join(', ')}. Pass create:true to make it.`);
    const bad = nameProblem(name);
    if (bad) fail(bad);
    target = createFlow(name).id;
    created = true;
  }
  if (target !== store.ui.flowId) {
    sync();
    if (target === ROOT_FLOW) goToFlow(ROOT_FLOW); else openFlow(target, { trail: [ROOT_FLOW, target] });
    sync();
  } else if (created) history.commit();
  return { ok: true, flow: store.flowName(), created, nodes: store.doc.nodes.length, flows: [store.flowName(ROOT_FLOW), ...store.subflows().map((f) => f.name)] };
};

tools.get_hints = () => {
  const out = [];
  for (const f of store.allFlows()) {
    for (const h of validateFlow({ nodes: f.nodes, edges: f.edges })) {
      const n = f.nodes.find((x) => x.id === h.id);
      out.push({ flow: f.name, node: h.id, title: n?.title, level: h.level, code: h.code, message: h.msg });
    }
  }
  return { count: out.length, hints: out };
};

// ---------- dispatch ----------
export const TOOL_NAMES = Object.keys(tools);

/** Run a tool. Resolves to { text?, image?, isError? }. Never rejects. */
export async function callTool(name, args) {
  const fn = tools[name];
  if (!fn) return { isError: true, text: `unknown tool "${name}"` };
  try {
    const r = await fn(args || {});
    if (typeof r === 'string') return { text: r };
    if (r && (r.text !== undefined || r.image) && Object.keys(r).every((k) => k === 'text' || k === 'image')) return r;
    return { text: JSON.stringify(r), isError: r && r.ok === false };
  } catch (err) {
    if (err instanceof AgentError) return { isError: true, text: err.message };
    console.error('[gridcoder agent]', err);
    return { isError: true, text: `internal error in ${name}: ${err && err.message ? err.message : err}` };
  }
}

export { COL, ROW, hasType };
