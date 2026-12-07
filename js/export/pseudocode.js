// Pseudocode export: a topological walk with indentation for branches and loops.
// By default every flow is included (Main first, then each subflow as its own FUNCTION).
// Cycles are guarded (back-edges become "continue at" references); unreachable nodes are listed separately.
import { store, ROOT_FLOW } from '../state/store.js';
import { getDef } from '../catalog/index.js';
import { getPorts } from '../graph/ports.js';

/** One flow → indented lines. `ids` limits which nodes (null = all non-note nodes). */
function flowPseudocode(flow, { ids = null, heading = null } = {}) {
  const nodes = flow.nodes.filter((n) => (!ids || ids.has(n.id)) && getDef(n.type).category !== 'notes');
  const set = new Set(nodes.map((n) => n.id));
  const edges = flow.edges.filter((e) => set.has(e.from.node) && set.has(e.to.node));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = [];
  const emitted = new Set();
  const loopStack = [];
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) indeg.set(e.to.node, indeg.get(e.to.node) + 1);

  const titleOf = (n) => n.title ?? getDef(n.type).name;
  const line = (d, s) => out.push('  '.repeat(d) + s);
  const from = (n, port) => edges.filter((e) => e.from.node === n.id && e.from.port === port).map((e) => byId.get(e.to.node)).filter(Boolean);
  const labelOf = (n, port) => getPorts(n).outputs.find((p) => p.id === port)?.label || port;

  function stmt(n) {
    const def = getDef(n.type);
    const sum = def.summary ? def.summary(n.data || {}) : '';
    const t = titleOf(n);
    return sum && sum !== t ? `${t}: ${sum}` : t;
  }

  function branch(n, port, d, emptyNote = true) {
    const targets = from(n, port);
    if (!targets.length) { if (emptyNote) line(d, '// (nothing connected)'); return; }
    for (const t of targets) walk(t, d);
  }

  function walk(n, d) {
    if (loopStack.includes(n.id)) { line(d, '// next iteration'); return; }
    if (emitted.has(n.id)) { line(d, `-> continue at "${titleOf(n)}" (see above)`); return; }
    emitted.add(n.id);
    const def = getDef(n.type);
    const data = n.data || {};
    if (indeg.get(n.id) > 1) line(d, `${titleOf(n)}:`);
    const outs = getPorts(n).outputs;

    switch (def.kind) {
      case 'start':
        line(d, `START ${data.name || titleOf(n)}${data.kind ? ` (${data.kind})` : ''}`);
        branch(n, outs[0]?.id, d + 1, false);
        return;
      case 'end':
        line(d, data.value ? `RETURN ${data.value}` : 'END');
        return;
      case 'decision':
        line(d, `IF ${data.condition || titleOf(n)} THEN`);
        branch(n, 'true', d + 1);
        if (from(n, 'false').length) { line(d, 'ELSE'); branch(n, 'false', d + 1); }
        line(d, 'END IF');
        return;
      case 'loop':
        line(d, `WHILE ${data.condition || titleOf(n)} DO`);
        loopStack.push(n.id);
        branch(n, 'body', d + 1);
        loopStack.pop();
        line(d, 'END WHILE');
        branch(n, 'done', d, false);
        return;
      case 'foreach':
        line(d, `FOR EACH ${data.item || 'item'} IN ${data.collection || titleOf(n)} DO`);
        loopStack.push(n.id);
        branch(n, 'item', d + 1);
        loopStack.pop();
        line(d, 'END FOR');
        branch(n, 'done', d, false);
        return;
      case 'switch':
        line(d, `SWITCH ${data.expr || titleOf(n)}`);
        for (const p of outs) {
          line(d + 1, p.id === 'default' ? 'DEFAULT:' : `CASE ${p.label}:`);
          branch(n, p.id, d + 2);
        }
        line(d, 'END SWITCH');
        return;
      case 'try':
        line(d, 'TRY');
        branch(n, 'try', d + 1);
        if (from(n, 'catch').length) { line(d, 'CATCH'); branch(n, 'catch', d + 1); }
        if (from(n, 'finally').length) { line(d, 'FINALLY'); branch(n, 'finally', d + 1); }
        line(d, 'END TRY');
        return;
      case 'split':
        line(d, 'PARALLEL');
        for (const p of outs) { line(d + 1, `BRANCH ${p.label}:`); branch(n, p.id, d + 2); }
        line(d, 'END PARALLEL');
        return;
      case 'join':
        line(d, 'JOIN (wait for all branches)');
        branch(n, 'out', d, false);
        return;
      case 'break':
        line(d, (data.mode || 'break').toUpperCase());
        return;
      case 'goto':
        line(d, `GOTO ${data.name || titleOf(n)}`);
        return;
      case 'label':
        line(d, `LABEL ${data.name || titleOf(n)}:`);
        branch(n, outs[0]?.id, d, false);
        return;
      case 'throw':
        line(d, `THROW ${data.error || titleOf(n)}`);
        return;
      case 'respond':
        line(d, `RESPOND ${data.status || 200}${data.body ? ' ' + String(data.body).replace(/\s+/g, ' ') : ''}`);
        return;
      default: break;
    }

    if (n.type === 'flow.subflow' && String(data.name || '').trim()) {
      const args = String(data.args || '').trim();
      line(d, `CALL ${String(data.name).trim()}${args ? `(${args})` : '()'}`);
    } else {
      line(d, stmt(n));
    }
    if (!outs.length) return;
    const used = outs.filter((p) => from(n, p.id).length);
    if (used.length === 1 && used[0].id === outs[0].id) { branch(n, used[0].id, d, false); return; }
    for (const p of used) {
      line(d, `ON ${labelOf(n, p.id).toUpperCase()}:`);
      branch(n, p.id, d + 1);
    }
  }

  if (heading) out.push(heading, '');

  const roots = nodes.filter((n) => indeg.get(n.id) === 0)
    .sort((a, b) => (getDef(a.type).inputs.length - getDef(b.type).inputs.length) || a.y - b.y || a.x - b.x);
  roots.forEach((r, i) => { if (i) out.push(''); walk(r, 0); });

  const rest = nodes.filter((n) => !emitted.has(n.id));
  if (rest.length) {
    if (out.length) out.push('');
    out.push('// Unreachable / unconnected nodes:');
    for (const n of rest) out.push(`//   - ${stmt(n)}`);
  }
  return out;
}

/**
 * Pseudocode for the diagram.
 * @param {Set<string>|null} ids  Limit to these node ids (selection). Only applied when scope is "current".
 * @param {{ scope?: 'all'|'current' }} [opts]
 */
export function toPseudocode(ids = null, { scope = 'all' } = {}) {
  const all = store.allFlows();
  const picked = scope === 'current' ? all.filter((f) => f.id === store.ui.flowId) : all;
  if (!picked.length) return '// (empty diagram)';

  const multi = picked.length > 1 || (picked[0] && picked[0].id !== ROOT_FLOW && scope === 'all' && all.length > 1);
  const parts = [];
  for (const f of picked) {
    const root = f.id === ROOT_FLOW;
    const start = f.nodes.find((n) => getDef(n.type).kind === 'start');
    const name = root ? String(start?.data?.name || '').trim() || 'main' : f.name;
    const heading = multi || !root
      ? `FUNCTION ${name}${root ? '  // Main' : '  // subflow'}`
      : null;
    // Selection only applies to the live flow in "current" scope.
    const useIds = (scope === 'current' && f.id === store.ui.flowId) ? ids : null;
    const lines = flowPseudocode(f, { ids: useIds, heading });
    if (lines.length) {
      if (parts.length) parts.push('');
      parts.push(...lines);
      if (heading) parts.push('END FUNCTION');
    }
  }
  return parts.length ? parts.join('\n') : '// (empty diagram)';
}
