// High-level, undoable operations used by input, menus and commands.
import { store } from './store.js';
import { history } from './history.js';
import { picker } from '../picker/picker.js';
import { viewport } from '../canvas/viewport.js';
import { getDef } from '../catalog/index.js';
import { makeNode, markFresh, editTitle, boundsOf, measure } from '../graph/nodes.js';
import { findPort, getPorts, canConnect, portPos, firstCompatible } from '../graph/ports.js';
import { setTemp, clearTemp, setEdgeGhost, edgeGeometry, schedule as scheduleEdges } from '../graph/edges.js';
import { layeredLayout, tidyTargets } from '../graph/layout.js';
import { uid, clone } from '../util.js';
import { toast } from '../ui/toast.js';

const CLIP_KEY = 'gridcoder.clipboard';
let pasteCount = 0;

export const selectedNodes = () => [...store.sel.nodes].map((id) => store.node(id)).filter(Boolean);

// ---------- wiring ----------
function addEdgeRaw(from, to, label = '') {
  const e = { id: uid('e'), from: { node: from.node, port: from.port }, to: { node: to.node, port: to.port }, label };
  store.addEdge(e);
  return e;
}

/** Connect two ends if compatible. Returns canConnect()'s result. */
export function wireEnds(a, b, { reconnect = null } = {}) {
  const res = canConnect(a, b, { ignoreEdgeId: reconnect?.id });
  if (!res.ok) return res;
  if (reconnect) store.removeEdges([reconnect.id]);
  addEdgeRaw(res.from, res.to, reconnect?.label || '');
  store.emit('doc');
  history.commit();
  return res;
}

/** Drop on a node body: connect to the first compatible port. */
export function wireToNode(src, nodeId, opts = {}) {
  const node = store.node(nodeId);
  const srcNode = store.node(src.node);
  if (!node || !srcNode) return { ok: false, reason: 'That node no longer exists.' };
  const sp = findPort(srcNode, src.port, src.dir);
  const pid = firstCompatible(getPorts(node), src, sp);
  if (!pid) return { ok: false, reason: "This node has no port that can accept that wire." };
  return wireEnds(src, { node: nodeId, port: pid, dir: src.dir === 'out' ? 'in' : 'out' }, opts);
}

// ---------- groups ----------
/** Assign `parent` for nodes whose centre lies inside a group frame. */
export function reparent(nodes) {
  const groups = store.doc.nodes.filter((n) => getDef(n.type).shape === 'group' && !n.collapsed);
  for (const n of nodes) {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
    const banned = new Set([n.id, ...store.childrenOf(n.id).map((c) => c.id)]);
    let best = null;
    for (const g of groups) {
      if (banned.has(g.id)) continue;
      if (cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h) {
        if (!best || g.w * g.h < best.w * best.h) best = g;
      }
    }
    n.parent = best ? best.id : null;
  }
}

// ---------- create (picker flows) ----------
function visibleNodeRects() {
  return store.doc.nodes.filter((n) => !store.isHidden(n) && getDef(n.type).shape !== 'group');
}

/**
 * Open the picker with a placeholder. Flow A: no src (click on empty canvas).
 * Flow B: src = {node, port, dir}. Also used for reconnect and insert-on-wire.
 */
export function openCreatePicker({ x, y, src = null, reconnect = null, insertEdge = null, mode = null }) {
  const tb = store.doc.settings.layout === 'TB';
  if (!mode) {
    if (!src && !insertEdge) mode = 'center';
    else if (insertEdge) mode = 'center';
    else if (tb) mode = src.dir === 'out' ? 'top' : 'bottom';
    else mode = src.dir === 'out' ? 'left' : 'right';
  }
  let requireTo = null;
  if (insertEdge) {
    requireTo = { node: insertEdge.to.node, port: insertEdge.to.port };
    src = { node: insertEdge.from.node, port: insertEdge.from.port, dir: 'out' };
  }
  const srcNode = src ? store.node(src.node) : null;
  const wireTemp = !!(src && srcNode && !insertEdge);
  if (reconnect) setEdgeGhost(reconnect.id, true);

  const onRect = (r) => {
    if (!wireTemp) return;
    const p = portPos(srcNode, src.port, src.dir);
    if (src.dir === 'out') {
      setTemp(p, tb ? { x: r.x + r.w / 2, y: r.y } : { x: r.x, y: r.y + r.h / 2 });
    } else {
      setTemp(tb ? { x: r.x + r.w / 2, y: r.y + r.h } : { x: r.x + r.w, y: r.y + r.h / 2 }, p);
    }
  };
  const cleanup = () => { clearTemp(); if (reconnect) setEdgeGhost(reconnect.id, false); };

  picker.open({
    anchor: { x, y, mode }, src, requireTo, onRect,
    onCancel: cleanup,
    onPick: (def, rect) => {
      cleanup();
      const node = makeNode(def.id, rect.x, rect.y);
      node.h = rect.h || node.h;
      store.addNode(node);
      reparent([node]);
      let note = '';
      if (insertEdge) {
        const ports = getPorts(node);
        const fromNode = store.node(insertEdge.from.node);
        const toNode = store.node(insertEdge.to.node);
        const fp = findPort(fromNode, insertEdge.from.port, 'out');
        const tp = findPort(toNode, insertEdge.to.port, 'in');
        const inId = firstCompatible(ports, { dir: 'out' }, fp);
        const outId = firstCompatible(ports, { dir: 'in' }, tp);
        if (inId && outId) {
          store.removeEdges([insertEdge.id]);
          addEdgeRaw(src, { node: node.id, port: inId }, insertEdge.label || '');
          addEdgeRaw({ node: node.id, port: outId }, insertEdge.to);
        } else note = 'Added the node, but it has no compatible ports to splice into that wire.';
      } else if (src && srcNode) {
        const sp = findPort(srcNode, src.port, src.dir);
        const pid = firstCompatible(getPorts(node), src, sp);
        if (pid) {
          const end = { node: node.id, port: pid, dir: src.dir === 'out' ? 'in' : 'out' };
          const res = canConnect(src, end, { ignoreEdgeId: reconnect?.id });
          if (res.ok) {
            if (reconnect) store.removeEdges([reconnect.id]);
            addEdgeRaw(res.from, res.to, reconnect?.label || '');
          }
        } else note = 'Added the node, but it has no port that can connect to that wire.';
      }
      markFresh(node.id);
      store.selectNodes([node.id]);
      store.emit('doc');
      history.commit();
      if (note) toast(note, { kind: 'warn' });
      editTitle(node.id);
    },
  });
}

/** Flow A at a client position. */
export function createAtClient(cx, cy) {
  const w = viewport.toWorld(cx, cy);
  openCreatePicker({ x: w.x, y: w.y });
}

/** Tab on a selected node: picker linked to its primary output. */
export function openFromNode(nodeId) {
  const n = store.node(nodeId);
  if (!n) return false;
  const { outputs } = getPorts(n);
  if (!outputs.length) { toast('This node has no outputs to chain from.'); return false; }
  const used = new Set(store.doc.edges.filter((e) => e.from.node === n.id).map((e) => e.from.port));
  const port = (outputs.find((p) => !used.has(p.id)) || outputs[0]).id;
  const tb = store.doc.settings.layout === 'TB';
  let x = tb ? n.x + n.w / 2 : n.x + n.w + 70;
  let y = tb ? n.y + n.h + 70 : n.y + n.h / 2;
  const rects = visibleNodeRects();
  for (let i = 0; i < 40; i++) {
    const hit = rects.some((o) => (tb
      ? Math.abs(o.x + o.w / 2 - x) < 120 && Math.abs(o.y - y) < 70
      : Math.abs(o.y + o.h / 2 - y) < 50 && Math.abs(o.x - x) < 120));
    if (!hit) break;
    if (tb) x += 230; else y += 84;
  }
  const b = viewport.toClient(x, y);
  const r = viewport.rect();
  if (b.x < r.left + 40 || b.x > r.right - 340 || b.y < r.top + 40 || b.y > r.bottom - 40) viewport.centerOn(x - (tb ? 0 : 150), y);
  openCreatePicker({ x, y, src: { node: n.id, port, dir: 'out' } });
  return true;
}

export function insertOnEdge(edgeId) {
  const e = store.edge(edgeId);
  if (!e) return;
  const a = store.node(e.from.node), b = store.node(e.to.node);
  if (!a || !b) return;
  const lr = store.doc.settings.layout !== 'TB';
  const geo = edgeGeometry(portPos(a, e.from.port, 'out'), portPos(b, e.to.port, 'in'), store.doc.settings.edgeStyle, lr);
  openCreatePicker({ x: geo.mid.x, y: geo.mid.y, insertEdge: e, mode: 'center' });
}

// ---------- delete / duplicate / clipboard ----------
export function deleteSelection() {
  const ne = store.sel.edges.size, nn = store.sel.nodes.size;
  if (!ne && !nn) return false;
  if (ne) store.removeEdges([...store.sel.edges]);
  if (nn) store.removeNodes([...store.sel.nodes]);
  store.sel.nodes.clear(); store.sel.edges.clear();
  store.emit('sel');
  store.emit('doc');
  history.commit();
  return true;
}

export function deleteEdge(id) {
  store.removeEdges([id]);
  store.emit('sel');
  store.emit('doc');
  history.commit();
}

function withChildren(ids) {
  const set = new Set(ids);
  for (const id of [...set]) for (const c of store.childrenOf(id)) set.add(c.id);
  return set;
}

function snapshotGraph(set) {
  return {
    nodes: store.doc.nodes.filter((n) => set.has(n.id)).map(clone),
    edges: store.doc.edges.filter((e) => set.has(e.from.node) && set.has(e.to.node)).map(clone),
  };
}

function instantiate(graph, dx, dy) {
  const map = new Map();
  const nodes = graph.nodes.map((n) => {
    const c = clone(n);
    c.id = uid('n');
    map.set(n.id, c.id);
    c.x += dx; c.y += dy;
    return c;
  });
  for (const c of nodes) c.parent = c.parent ? map.get(c.parent) || null : null;
  for (const c of nodes) store.addNode(c);
  reparent(nodes.filter((c) => !c.parent));
  for (const e of graph.edges) {
    store.addEdge({ id: uid('e'), from: { node: map.get(e.from.node), port: e.from.port }, to: { node: map.get(e.to.node), port: e.to.port }, label: e.label || '' });
  }
  return nodes.map((c) => c.id);
}

/** Duplicate ids (and group children) with an offset. Selects the copies. Does not commit history. */
export function duplicateIds(ids, dx = 24, dy = 24) {
  const set = withChildren(ids);
  const newIds = instantiate(snapshotGraph(set), dx, dy);
  store.emit('doc');
  store.selectNodes(newIds);
  return newIds;
}

export function duplicateSelection() {
  if (!store.sel.nodes.size) return false;
  duplicateIds([...store.sel.nodes]);
  history.commit();
  return true;
}

export function copySelection() {
  if (!store.sel.nodes.size) return false;
  const graph = snapshotGraph(withChildren([...store.sel.nodes]));
  try { localStorage.setItem(CLIP_KEY, JSON.stringify(graph)); } catch { /* quota */ }
  pasteCount = 0;
  toast(`Copied ${graph.nodes.length} node${graph.nodes.length === 1 ? '' : 's'}`, { timeout: 1200 });
  return true;
}

export function cutSelection() {
  if (!copySelection()) return false;
  deleteSelection();
  return true;
}

/** Paste the clipboard; with `at` ({x, y} in world coords) the pasted block is centred there. */
export function pasteClipboard(at = null) {
  let graph;
  try { graph = JSON.parse(localStorage.getItem(CLIP_KEY)); } catch { graph = null; }
  if (!graph || !graph.nodes?.length) { toast('Nothing to paste', { timeout: 1200 }); return false; }
  let dx, dy;
  if (at) {
    const b = boundsOf(graph.nodes);
    dx = Math.round(at.x - (b.x + b.w / 2)); dy = Math.round(at.y - (b.y + b.h / 2));
  } else {
    pasteCount++;
    dx = dy = 24 * pasteCount;
  }
  const ids = instantiate(graph, dx, dy);
  store.emit('doc');
  store.selectNodes(ids);
  history.commit();
  return true;
}

/** Insert a prebuilt graph ({nodes, edges}, ids local to the graph) centred on a world point. */
export function insertGraph(graph, cx, cy) {
  const b = boundsOf(graph.nodes);
  if (!b) return [];
  const ids = instantiate(graph, Math.round(cx - (b.x + b.w / 2)), Math.round(cy - (b.y + b.h / 2)));
  store.emit('doc');
  store.selectNodes(ids);
  history.commit();
  return ids;
}

/** Remove every wire attached to the selected nodes. */
export function disconnectSelection() {
  const ids = store.sel.nodes;
  const doomed = store.doc.edges.filter((e) => ids.has(e.from.node) || ids.has(e.to.node)).map((e) => e.id);
  if (!doomed.length) return false;
  store.removeEdges(doomed);
  store.emit('doc');
  history.commit();
  return true;
}

export function setSelectionColor(color) {
  const nodes = selectedNodes();
  if (!nodes.length) return false;
  for (const n of nodes) n.color = color;
  store.emit('doc');
  history.commit();
  return true;
}

// ---------- misc edits ----------
export function selectAll() {
  store.selectNodes(store.doc.nodes.filter((n) => !store.isHidden(n)).map((n) => n.id));
}

export function nudge(dx, dy) {
  const nodes = selectedNodes();
  if (!nodes.length) return false;
  const set = withChildren(nodes.map((n) => n.id));
  for (const id of set) {
    const n = store.node(id);
    n.x += dx; n.y += dy;
  }
  store.emit('doc');
  history.commitSoon();
  return true;
}

export function toggleCollapse() {
  const nodes = selectedNodes();
  if (!nodes.length) return false;
  const target = !nodes.every((n) => n.collapsed);
  for (const n of nodes) n.collapsed = target;
  store.emit('doc');
  history.commit();
  return true;
}

export function renameSelected() {
  const n = selectedNodes();
  if (n.length !== 1) return false;
  editTitle(n[0].id);
  return true;
}

export function tidy() {
  const targets = tidyTargets();
  if (!targets.length) return false;
  const moved = layeredLayout(targets);
  if (!moved) { toast('Already tidy', { timeout: 1200 }); return false; }
  reparent(targets);
  store.emit('doc');
  history.commit();
  return true;
}

export function fitView() {
  const nodes = store.doc.nodes.filter((n) => !store.isHidden(n));
  viewport.fitBounds(boundsOf(nodes));
}

/** Select the spatially nearest node in a direction (Alt+Arrow keyboard navigation). */
export function selectNeighbor(dx, dy) {
  const cur = selectedNodes()[0];
  const all = store.doc.nodes.filter((n) => !store.isHidden(n) && getDef(n.type).shape !== 'group');
  if (!all.length) return;
  if (!cur) { store.selectNodes([all[0].id]); return; }
  const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
  let best = null, bestScore = Infinity;
  for (const n of all) {
    if (n.id === cur.id) continue;
    const vx = n.x + n.w / 2 - cx, vy = n.y + n.h / 2 - cy;
    const along = vx * dx + vy * dy;
    if (along <= 1) continue;
    const across = Math.abs(vx * dy) + Math.abs(vy * dx);
    const score = along + across * 2;
    if (score < bestScore) { bestScore = score; best = n; }
  }
  if (best) {
    store.selectNodes([best.id]);
    document.querySelector(`.node[data-id="${best.id}"]`)?.focus({ preventScroll: true });
  }
}

export { measure, scheduleEdges };
