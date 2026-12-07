// Declarative graph builder shared by the template gallery and the agent (MCP) API.
//
// nodes: either tuples  [key, typeId, col, row, { title?, data?, color? }]
//        or objects      { id, type, title?, data?, color?, col?, row?, x?, y?, w?, h? }
// edges: either strings  'from[:port]>to[:port][|label]'
//        or objects      { from, fromPort?, to, toPort?, label? }
// Ports default to the first sensible one (first non-error output, first input).
//
// Returns { graph: {nodes, edges}, problems: string[], warnings: string[], positioned: number }.
// Items that cannot be built are skipped and described in `problems`; nothing throws.
import { NODE_TYPES, getDef, resolvePorts } from '../catalog/index.js';
import { makeNode } from './nodes.js';
import { portsCompatible } from './ports.js';

export const COL = 290;
export const ROW = 135;

const EDGE_RE = /^([\w.-]+)(?::([\w-]+))?>([\w.-]+)(?::([\w-]+))?(?:\|(.*))?$/;
const TYPE_IDS = new Set(NODE_TYPES.map((d) => d.id));
export const hasType = (id) => TYPE_IDS.has(id);

const portList = (ports) => ports.map((p) => `${p.id}:${p.type}`).join(', ') || '(none)';

function normNode(raw) {
  if (Array.isArray(raw)) {
    const [id, type, col, row, over = {}] = raw;
    return { id, type, col, row, ...over };
  }
  if (raw && typeof raw === 'object') return { ...raw, id: raw.id ?? raw.key };
  return null;
}

function normEdge(raw) {
  if (typeof raw === 'string') {
    const m = EDGE_RE.exec(raw.trim());
    if (!m) return { error: `bad edge "${raw}" (expected "from[:port]>to[:port][|label]")` };
    const [, from, fromPort, to, toPort, label = ''] = m;
    return { from, fromPort, to, toPort, label, text: raw };
  }
  if (raw && typeof raw === 'object') {
    const e = { from: raw.from, fromPort: raw.fromPort ?? raw.from_port, to: raw.to, toPort: raw.toPort ?? raw.to_port, label: raw.label ?? '' };
    e.text = `${e.from}${e.fromPort ? ':' + e.fromPort : ''}>${e.to}${e.toPort ? ':' + e.toPort : ''}`;
    return e;
  }
  return { error: `bad edge ${JSON.stringify(raw)}` };
}

/** external(id) may return an already-placed node so edges can attach new nodes to existing ones. */
export function buildGraph(spec, { colWidth = COL, rowHeight = ROW, idPrefix = '', external = null } = {}) {
  const problems = [];
  const warnings = [];
  const byKey = new Map();
  const nodes = [];
  let positioned = 0;

  (spec.nodes || []).forEach((raw, i) => {
    const o = normNode(raw);
    if (!o || !o.id) { problems.push(`nodes[${i}]: missing id`); return; }
    const id = idPrefix + o.id;
    if (byKey.has(id)) { problems.push(`nodes[${i}]: duplicate id "${o.id}"`); return; }
    if (!hasType(o.type)) { problems.push(`node "${o.id}": unknown type "${o.type}" (call list_node_types to find valid ids)`); return; }
    let x, y;
    if (Number.isFinite(+o.x) && Number.isFinite(+o.y) && o.x != null && o.y != null) { x = +o.x; y = +o.y; positioned++; }
    else if (Number.isFinite(+o.col) && Number.isFinite(+o.row) && o.col != null && o.row != null) { x = o.col * colWidth; y = o.row * rowHeight; positioned++; }
    else { x = (i % 6) * colWidth; y = Math.floor(i / 6) * rowHeight; }
    const n = makeNode(o.type, x, y);
    n.id = id;
    if (o.title != null && o.title !== '') n.title = String(o.title);
    if (o.color) n.color = String(o.color);
    if (Number.isFinite(+o.w) && o.w != null) n.w = +o.w;
    if (Number.isFinite(+o.h) && o.h != null) n.h = +o.h;
    if (o.parent) n.parent = idPrefix + o.parent;
    if (o.data && typeof o.data === 'object') {
      const def = getDef(o.type);
      const keys = new Set(def.fields.map((f) => f.key));
      for (const k of Object.keys(o.data)) {
        if (def.fields.length && !keys.has(k)) warnings.push(`node "${o.id}": "${k}" is not a field of ${o.type} (fields: ${[...keys].join(', ') || 'none'})`);
      }
      Object.assign(n.data, o.data);
    }
    byKey.set(id, n);
    nodes.push(n);
  });

  for (const n of nodes) {
    if (!n.parent) continue;
    const raw = n.parent.slice(idPrefix.length);
    const p = byKey.get(n.parent) || (external ? external(raw) : null);
    if (p && getDef(p.type).shape === 'group' && p.id !== n.id) n.parent = p.id;
    else { warnings.push(`node "${n.id.slice(idPrefix.length)}": parent "${raw}" is not a group node, ignored`); n.parent = null; }
  }

  const edges = [];
  const seen = new Set();
  (spec.edges || []).forEach((raw, i) => {
    const e = normEdge(raw);
    if (e.error) { problems.push(e.error); return; }
    const find = (k) => byKey.get(idPrefix + k) || (external ? external(k) : undefined);
    const A = find(e.from), B = find(e.to);
    if (!A || !B) { problems.push(`edge ${e.text}: unknown node "${!A ? e.from : e.to}"`); return; }
    if (A === B) { problems.push(`edge ${e.text}: a node cannot connect to itself`); return; }
    const pa = resolvePorts(getDef(A.type), A.data), pb = resolvePorts(getDef(B.type), B.data);
    const out = e.fromPort ? pa.outputs.find((p) => p.id === e.fromPort) : (pa.outputs.find((p) => p.type !== 'error') || pa.outputs[0]);
    const inn = e.toPort ? pb.inputs.find((p) => p.id === e.toPort) : pb.inputs[0];
    if (!out) { problems.push(`edge ${e.text}: "${e.from}" (${A.type}) has no output ${e.fromPort ? `"${e.fromPort}"` : ''}; outputs: ${portList(pa.outputs)}`); return; }
    if (!inn) { problems.push(`edge ${e.text}: "${e.to}" (${B.type}) has no input ${e.toPort ? `"${e.toPort}"` : ''}; inputs: ${portList(pb.inputs)}`); return; }
    if (!portsCompatible(out, inn)) {
      problems.push(`edge ${e.text}: ${out.type} output "${out.id}" cannot feed input "${inn.id}" of ${B.type}` +
        (out.type === 'error' ? ' (error outputs only connect to error-handling nodes such as Log, Retry, Fallback, Throw, Respond)' : ''));
      return;
    }
    const id = `${A.id}_${out.id}_${B.id}_${inn.id}`;
    if (seen.has(id)) { problems.push(`edge ${e.text}: duplicate`); return; }
    seen.add(id);
    edges.push({ id, from: { node: A.id, port: out.id }, to: { node: B.id, port: inn.id }, label: e.label == null ? '' : String(e.label) });
  });

  return { graph: { nodes, edges }, problems, warnings, positioned };
}

