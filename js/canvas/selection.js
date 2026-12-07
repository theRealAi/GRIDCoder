// Selection helpers: marquee hit-testing in world space.
import { store } from '../state/store.js';
import { getDef } from '../catalog/index.js';

/** Node ids hit by a world-space rectangle. Groups need to be fully enclosed. */
export function nodesInRect(r) {
  const out = [];
  for (const n of store.doc.nodes) {
    if (store.isHidden(n)) continue;
    const inter = n.x < r.x + r.w && n.x + n.w > r.x && n.y < r.y + r.h && n.y + n.h > r.y;
    if (!inter) continue;
    if (getDef(n.type).shape === 'group') {
      const inside = n.x >= r.x && n.y >= r.y && n.x + n.w <= r.x + r.w && n.y + n.h <= r.y + r.h;
      if (!inside) continue;
    }
    out.push(n.id);
  }
  return out;
}

export function setNodeSelection(ids) {
  const next = new Set(ids);
  const cur = store.sel.nodes;
  if (next.size === cur.size && [...next].every((i) => cur.has(i)) && !store.sel.edges.size) return;
  store.sel.nodes = next;
  store.sel.edges.clear();
  store.emit('sel');
}
