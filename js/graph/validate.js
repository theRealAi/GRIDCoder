// Validation hints: non-blocking observations about a flow. Pure (works on {nodes, edges}),
// so the UI badges, the search panel and the agent API all share it.
//
// Returns [{ id, level: 'warn' | 'info', code, msg }]. `id` is null for diagram-level hints.
import { getDef } from '../catalog/index.js';
import { getPorts } from './ports.js';

const isNote = (n) => getDef(n.type).category === 'notes';

/** kinds whose condition/expression should not be blank */
const NEEDS_TEXT = {
  decision: ['condition', 'a condition'],
  loop: ['condition', 'a condition'],
  foreach: ['collection', 'a collection to iterate'],
  switch: ['expr', 'an expression'],
};

/** Strongly connected components (Tarjan). Recursion depth equals the longest path, fine for diagrams. */
function sccs(ids, adj) {
  let index = 0;
  const idx = new Map(), low = new Map(), on = new Set(), stack = [], out = [];
  const visit = (v) => {
    idx.set(v, index); low.set(v, index); index++;
    stack.push(v); on.add(v);
    for (const w of adj.get(v) || []) {
      if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
      out.push(comp);
    }
  };
  for (const v of ids) if (!idx.has(v)) visit(v);
  return out;
}

export function validateFlow({ nodes, edges }, { isHidden = () => false } = {}) {
  const hints = [];
  const real = nodes.filter((n) => !isNote(n) && !isHidden(n));
  if (!real.length) return hints;
  const byId = new Map(real.map((n) => [n.id, n]));
  const live = edges.filter((e) => byId.has(e.from.node) && byId.has(e.to.node));
  const ports = new Map(real.map((n) => [n.id, getPorts(n)]));

  const entries = real.filter((n) => getDef(n.type).kind === 'start' || ports.get(n.id).inputs.length === 0);
  // goto -> label jumps count as wires for reachability and loops
  const adj = new Map(real.map((n) => [n.id, []]));
  for (const e of live) adj.get(e.from.node).push(e.to.node);
  const labels = new Map();
  for (const n of real) if (getDef(n.type).kind === 'label' && n.data?.name) labels.set(String(n.data.name), n.id);
  for (const n of real) {
    if (getDef(n.type).kind === 'goto' && n.data?.name && labels.has(String(n.data.name))) adj.get(n.id).push(labels.get(String(n.data.name)));
  }

  // 1. entry point
  if (!entries.length) {
    hints.push({ id: null, level: 'warn', code: 'no-start', msg: 'No Start node or other entry point (a node with no input), so nothing triggers this flow.' });
  } else {
    // 2. unreachable
    const seen = new Set();
    const queue = entries.map((n) => n.id);
    queue.forEach((id) => seen.add(id));
    while (queue.length) {
      const u = queue.shift();
      for (const v of adj.get(u)) if (!seen.has(v)) { seen.add(v); queue.push(v); }
    }
    for (const n of real) {
      if (!seen.has(n.id)) hints.push({ id: n.id, level: 'warn', code: 'unreachable', msg: 'Unreachable: nothing connects this node to a Start or entry point.' });
    }
  }

  // 3. dead ends and unconnected outputs
  for (const n of real) {
    const def = getDef(n.type);
    const outs = ports.get(n.id).outputs.filter((p) => p.type !== 'error');
    if (!outs.length) continue;
    const used = new Set(live.filter((e) => e.from.node === n.id).map((e) => e.from.port));
    const connected = outs.filter((p) => used.has(p.id));
    if (!connected.length) {
      if (def.kind === 'label') continue;
      hints.push({ id: n.id, level: 'info', code: 'dead-end', msg: 'Dead end: nothing follows this node. Fine if the flow ends here.' });
      continue;
    }
    for (const p of outs) {
      if (used.has(p.id) || ['finally', 'default'].includes(p.id)) continue;
      hints.push({ id: n.id, level: 'warn', code: 'open-output', msg: `Output \u201C${p.label || p.id}\u201D is not connected.` });
    }
  }

  // 4. cycles with no way out
  const flagged = new Set();
  for (const comp of sccs(real.map((n) => n.id), adj)) {
    if (comp.length < 2) continue;
    const inside = new Set(comp);
    const exits = comp.some((id) => adj.get(id).some((v) => !inside.has(v)));
    if (exits) continue;
    const members = comp.map((id) => byId.get(id));
    const rep = members.find((n) => ['loop', 'foreach'].includes(getDef(n.type).kind)) || [...members].sort((a, b) => a.x - b.x)[0];
    if (flagged.has(rep.id)) continue;
    flagged.add(rep.id);
    hints.push({ id: rep.id, level: 'warn', code: 'infinite-loop', msg: `Possible infinite loop: these ${comp.length} nodes only lead back into each other. Connect an exit (for example the loop\u2019s \u201Cdone\u201D output).` });
  }

  // 5. blank conditions
  for (const n of real) {
    const need = NEEDS_TEXT[getDef(n.type).kind];
    if (need && !String(n.data?.[need[0]] ?? '').trim()) {
      hints.push({ id: n.id, level: 'info', code: 'empty-field', msg: `Add ${need[1]} so the logic is clear.` });
    }
  }
  return hints;
}

/** Group hints by node id: Map<id, hint[]> (diagram-level hints under null). */
export function groupHints(hints) {
  const m = new Map();
  for (const h of hints) {
    if (!m.has(h.id)) m.set(h.id, []);
    m.get(h.id).push(h);
  }
  return m;
}
