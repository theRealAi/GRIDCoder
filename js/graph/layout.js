// Auto-layout ("Tidy up"): simple layered layout (Sugiyama-lite).
import { store } from '../state/store.js';
import { getDef } from '../catalog/index.js';

const GAP_LAYER = 90;
const GAP_NODE = 40;

/** Lay out `targets` (node objects). Returns true if anything moved. */
export function layeredLayout(targets) {
  if (!targets.length) return false;
  const lr = store.doc.settings.layout !== 'TB';
  const ids = new Set(targets.map((n) => n.id));
  const byId = new Map(targets.map((n) => [n.id, n]));
  const es = store.doc.edges.filter((e) => ids.has(e.from.node) && ids.has(e.to.node) && e.from.node !== e.to.node);

  const succ = new Map(targets.map((n) => [n.id, []]));
  const pred = new Map(targets.map((n) => [n.id, []]));
  for (const e of es) { succ.get(e.from.node).push(e); pred.get(e.to.node).push(e); }

  // 1. break cycles (reverse DFS back-edges)
  const color = new Map();
  const back = new Set();
  const key = (n) => (lr ? n.y : n.x);
  const order = [...targets].sort((a, b) => (pred.get(a.id).length - pred.get(b.id).length) || key(a) - key(b));
  const dfs = (u) => {
    color.set(u, 1);
    for (const e of succ.get(u)) {
      const v = e.to.node;
      if (color.get(v) === 1) back.add(e.id);
      else if (!color.get(v)) dfs(v);
    }
    color.set(u, 2);
  };
  for (const n of order) if (!color.get(n.id)) dfs(n.id);

  // 2. longest-path layering on the DAG (Kahn)
  const indeg = new Map(targets.map((n) => [n.id, 0]));
  for (const e of es) if (!back.has(e.id)) indeg.set(e.to.node, indeg.get(e.to.node) + 1);
  const layer = new Map(targets.map((n) => [n.id, 0]));
  const queue = targets.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  while (queue.length) {
    const u = queue.shift();
    for (const e of succ.get(u)) {
      if (back.has(e.id)) continue;
      const v = e.to.node;
      layer.set(v, Math.max(layer.get(v), layer.get(u) + 1));
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) queue.push(v);
    }
  }

  // 3. order within layers: seed by current position, then barycenter sweeps
  const layers = [];
  for (const n of [...targets].sort((a, b) => key(a) - key(b))) {
    const l = layer.get(n.id);
    (layers[l] ||= []).push(n.id);
  }
  for (let i = 0; i < layers.length; i++) layers[i] ||= [];
  const pos = new Map();
  const reindex = () => layers.forEach((L) => L.forEach((id, i) => pos.set(id, i)));
  reindex();
  const bary = (id, nbrs) => {
    const ps = nbrs.map((e) => pos.get(e)).filter((x) => x !== undefined);
    return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : pos.get(id);
  };
  for (let it = 0; it < 4; it++) {
    for (let l = 1; l < layers.length; l++) {
      layers[l].sort((a, b) => bary(a, pred.get(a).filter((e) => !back.has(e.id)).map((e) => e.from.node)) -
        bary(b, pred.get(b).filter((e) => !back.has(e.id)).map((e) => e.from.node)));
      reindex();
    }
    for (let l = layers.length - 2; l >= 0; l--) {
      layers[l].sort((a, b) => bary(a, succ.get(a).filter((e) => !back.has(e.id)).map((e) => e.to.node)) -
        bary(b, succ.get(b).filter((e) => !back.has(e.id)).map((e) => e.to.node)));
      reindex();
    }
  }

  // 4. coordinates (keep the top-left of the original bounding box)
  let x0 = Infinity, y0 = Infinity;
  for (const n of targets) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); }
  const across = (n) => (lr ? n.h : n.w); // size inside a layer
  const along = (n) => (lr ? n.w : n.h); // size across layers
  const extent = layers.map((L) => L.reduce((s, id, i) => s + across(byId.get(id)) + (i ? GAP_NODE : 0), 0));
  const maxExtent = Math.max(0, ...extent);
  let cursor = lr ? x0 : y0;
  let moved = false;
  layers.forEach((L, li) => {
    const thick = Math.max(0, ...L.map((id) => along(byId.get(id))));
    let c = (lr ? y0 : x0) + (maxExtent - extent[li]) / 2;
    for (const id of L) {
      const n = byId.get(id);
      const nx = lr ? cursor + (thick - n.w) / 2 : c;
      const ny = lr ? c : cursor + (thick - n.h) / 2;
      if (Math.round(nx) !== n.x || Math.round(ny) !== n.y) moved = true;
      n.x = Math.round(nx);
      n.y = Math.round(ny);
      c += across(n) + GAP_NODE;
    }
    cursor += thick + GAP_LAYER;
  });
  return moved;
}

export function tidyTargets() {
  const notAnno = (n) => getDef(n.type).category !== 'notes' && !store.isHidden(n);
  const sel = [...store.sel.nodes].map((id) => store.node(id)).filter(Boolean).filter(notAnno);
  return sel.length > 1 ? sel : store.doc.nodes.filter(notAnno);
}
