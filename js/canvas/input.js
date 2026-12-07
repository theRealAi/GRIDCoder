// Input layer: an explicit pointer/keyboard state machine.
//
//  IDLE
//   |- pointerdown on empty --> (move < 4px & up) --> PLACING_NODE (picker; single- or double-click per prefs) | (move >= 4px) --> PANNING
//   |                        \-> (Shift held / right button) --> MARQUEE
//   |- pointerdown on node  --> DRAGGING_NODE / SELECTING
//   |- pointerdown on port  --> WIRING --> up on port --> CONNECT | up on empty --> PLACING_NODE (contextual)
//   |- Space / middle-drag  --> PANNING
//   '- wheel                --> PAN / ZOOM (unless a picker is open)
import { store } from '../state/store.js';
import { prefs } from '../state/prefs.js';
import { history } from '../state/history.js';
import { viewport } from './viewport.js';
import { picker } from '../picker/picker.js';
import { getDef } from '../catalog/index.js';
import { moveEl, boundsOf, toggleExpand } from '../graph/nodes.js';
import { portPos, canConnect, flashReject } from '../graph/ports.js';
import { setTemp, clearTemp, setGuides, setEdgeGhost, schedule as scheduleEdges, editLabel } from '../graph/edges.js';
import { nodesInRect, setNodeSelection } from './selection.js';
import {
  createAtClient, openCreatePicker, openFromNode, wireEnds, wireToNode, reparent, duplicateIds, nudge,
  selectNeighbor,
} from '../state/actions.js';
import { runKey, keyString } from '../commands.js';
import { openContextMenu, openContextMenuForSelection } from '../ui/contextmenu.js';
import { isTextTarget } from '../util.js';

let canvasEl, marqueeEl;
let space = false;
let active = null; // current gesture: { cancel() }
export const pointer = { x: innerWidth / 2, y: innerHeight / 2 };
export const isSpace = () => space;

const DRAG_THRESHOLD = 4;
const DBLCLICK_MS = 400;
const DBLCLICK_PX = 6;
const INTERACTIVE = 'input, textarea, select, button, a, [contenteditable="true"], [contenteditable="plaintext-only"]';
const NO_PORT_SHAPES = ['.shape-group', '.shape-note', '.shape-label', '.shape-image'];
let lastEmptyUp = 0;
let lastEmptyPos = null;

// ---------- gesture plumbing ----------
function track(e, { move, up, cancel }, { capture = false } = {}) {
  if (capture) { try { canvasEl.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
  const mv = (ev) => { if (ev.pointerId === e.pointerId) move(ev); };
  const end = () => {
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    if (capture) { try { canvasEl.releasePointerCapture(e.pointerId); } catch { /* ignore */ } }
    active = null;
  };
  const onUp = (ev) => { if (ev.pointerId !== e.pointerId) return; end(); up(ev); };
  const onCancel = () => { end(); cancel?.(); };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  active = { cancel: onCancel };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- pointer down ----------
function onPointerDown(e) {
  if (picker.isOpen) return; // the picker's capture handler already dismissed itself
  if (e.target.closest('.ui-float, .inline-input')) return;
  const t = e.target;
  pointer.x = e.clientX; pointer.y = e.clientY;

  // commit any in-progress text edit by blurring it
  const ae = document.activeElement;
  if (ae && ae !== document.body && ae !== canvasEl && ae.matches?.(INTERACTIVE + ', [contenteditable]') && !ae.contains(t)) ae.blur();

  if (e.button === 1 || (e.button === 0 && space)) { e.preventDefault(); return startPan(e); }
  if (e.button === 2) {
    if (t.closest(INTERACTIVE)) return; // keep the native menu (copy/paste) in text fields
    e.preventDefault();
    // Right-click opens a context menu; right-drag still box-selects.
    const nodeEl = t.closest('.node:not(.ghost)');
    const edgeEl = !nodeEl && t.closest('.edge');
    let ctx = { kind: 'canvas' };
    if (nodeEl) {
      ctx = { kind: 'node', id: nodeEl.dataset.id };
      if (!store.sel.nodes.has(ctx.id)) store.selectNodes([ctx.id]);
    } else if (edgeEl) {
      ctx = { kind: 'edge', id: edgeEl.dataset.id };
      if (!store.sel.edges.has(ctx.id)) store.selectEdges([ctx.id]);
    }
    canvasEl.focus({ preventScroll: true });
    return startMarquee(e, false, ctx);
  }
  if (e.button !== 0) return;

  const grip = t.closest('.grip');
  if (grip) { e.preventDefault(); return startReconnect(e, grip); }
  const port = t.closest('.port');
  if (port && !port.closest('.ghost')) { e.preventDefault(); return startWire(e, port); }
  const resize = t.closest('.resize');
  if (resize) { e.preventDefault(); return startResize(e, resize); }

  const nodeEl = t.closest('.node');
  if (nodeEl) {
    if (t.closest(INTERACTIVE) || t.closest('.node-config')) {
      if (!store.sel.nodes.has(nodeEl.dataset.id) || store.sel.nodes.size > 1) store.selectNodes([nodeEl.dataset.id]);
      return;
    }
    return startNodeDrag(e, nodeEl);
  }

  const edgeEl = t.closest('.edge');
  if (edgeEl) {
    e.preventDefault();
    store.selectEdges([edgeEl.dataset.id], { add: e.shiftKey });
    canvasEl.focus({ preventScroll: true });
    return;
  }

  if (e.shiftKey) { e.preventDefault(); return startMarquee(e, true); }
  e.preventDefault();
  canvasEl.focus({ preventScroll: true });
  startEmpty(e);
}

// ---------- empty canvas: click/double-click creates (prefs.place), drag pans ----------
function startEmpty(e) {
  const start = { x: e.clientX, y: e.clientY };
  let last = start;
  let panning = false;
  store.clearSelection();
  track(e, {
    move(ev) {
      const p = { x: ev.clientX, y: ev.clientY };
      if (!panning && dist(p, start) >= DRAG_THRESHOLD) { panning = true; canvasEl.classList.add('panning'); }
      if (panning) { viewport.panBy(p.x - last.x, p.y - last.y); last = p; }
    },
    up() {
      canvasEl.classList.remove('panning');
      if (panning) { lastEmptyUp = 0; lastEmptyPos = null; return; }
      const place = prefs.get('place') === 'click' ? 'click' : 'dblclick';
      if (place === 'click') {
        lastEmptyUp = 0; lastEmptyPos = null;
        createAtClient(start.x, start.y);
        return;
      }
      // Double-click (timed): a single click only clears the selection.
      const now = performance.now();
      const near = lastEmptyPos && dist(start, lastEmptyPos) <= DBLCLICK_PX;
      if (near && now - lastEmptyUp <= DBLCLICK_MS) {
        lastEmptyUp = 0; lastEmptyPos = null;
        createAtClient(start.x, start.y);
      } else {
        lastEmptyUp = now;
        lastEmptyPos = start;
      }
    },
    cancel() { canvasEl.classList.remove('panning'); },
  });
}

function startPan(e) {
  let last = { x: e.clientX, y: e.clientY };
  canvasEl.classList.add('panning');
  track(e, {
    move(ev) { viewport.panBy(ev.clientX - last.x, ev.clientY - last.y); last = { x: ev.clientX, y: ev.clientY }; },
    up() { canvasEl.classList.remove('panning'); },
    cancel() { canvasEl.classList.remove('panning'); },
  }, { capture: true });
}

// ---------- marquee ----------
function startMarquee(e, additive, ctx = null) {
  const base = additive ? new Set(store.sel.nodes) : new Set();
  // with a context target, selection is kept until the pointer actually drags
  if (!additive && !ctx) store.clearSelection();
  const start = { x: e.clientX, y: e.clientY };
  let shown = false;
  const hide = () => { marqueeEl.hidden = true; };
  track(e, {
    move(ev) {
      if (!shown && dist({ x: ev.clientX, y: ev.clientY }, start) < DRAG_THRESHOLD) return;
      if (!shown && ctx && !additive) store.clearSelection();
      shown = true;
      const cr = viewport.rect();
      const x1 = Math.min(start.x, ev.clientX), y1 = Math.min(start.y, ev.clientY);
      const x2 = Math.max(start.x, ev.clientX), y2 = Math.max(start.y, ev.clientY);
      Object.assign(marqueeEl.style, { left: x1 - cr.left + 'px', top: y1 - cr.top + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
      marqueeEl.hidden = false;
      const a = viewport.toWorld(x1, y1), b = viewport.toWorld(x2, y2);
      const hits = nodesInRect({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
      setNodeSelection([...base, ...hits]);
    },
    up(ev) {
      hide();
      if (!shown && ctx) openContextMenu(ctx, ev.clientX, ev.clientY);
    },
    cancel() { hide(); },
  }, { capture: true });
}

// ---------- node dragging ----------
function withChildren(ids) {
  const set = new Set(ids);
  for (const id of [...set]) for (const c of store.childrenOf(id)) set.add(c.id);
  return set;
}

function startNodeDrag(e, nodeEl) {
  const id = nodeEl.dataset.id;
  const n = store.node(id);
  if (!n) return;
  e.preventDefault();
  const was = store.sel.nodes.has(id);
  if (e.shiftKey) {
    store.selectNodes([id], { toggle: true });
    if (!store.sel.nodes.has(id)) return;
  } else if (!was) {
    store.selectNodes([id]);
  } else if (store.sel.edges.size) {
    store.sel.edges.clear(); store.emit('sel');
  }
  nodeEl.focus({ preventScroll: true });

  let ids = withChildren(store.sel.nodes);
  let items = [...ids].map((i) => store.node(i)).filter(Boolean);
  let orig = new Map(items.map((m) => [m.id, { x: m.x, y: m.y }]));
  let bbox0 = boundsOf(items);
  const wantDup = e.altKey;
  const startW = viewport.toWorld(e.clientX, e.clientY);
  const startC = { x: e.clientX, y: e.clientY };
  const settings = store.doc.settings;
  let moved = false;
  let createdDup = false;
  let others = [];

  const restore = () => { for (const m of items) { const o = orig.get(m.id); m.x = o.x; m.y = o.y; moveEl(m); } scheduleEdges(); };

  track(e, {
    move(ev) {
      if (!moved) {
        if (dist({ x: ev.clientX, y: ev.clientY }, startC) < 3) return;
        moved = true;
        canvasEl.classList.add('moving');
        if (wantDup) {
          const newIds = duplicateIds([...store.sel.nodes], 0, 0);
          createdDup = true;
          ids = withChildren(newIds);
          items = [...ids].map((i) => store.node(i)).filter(Boolean);
          orig = new Map(items.map((m) => [m.id, { x: m.x, y: m.y }]));
          bbox0 = boundsOf(items);
        }
        others = store.doc.nodes.filter((m) => !ids.has(m.id) && !store.isHidden(m) && getDef(m.type).shape !== 'group');
      }
      const w = viewport.toWorld(ev.clientX, ev.clientY);
      let dx = w.x - startW.x, dy = w.y - startW.y;
      const lines = [];
      let snappedX = false, snappedY = false;
      if (settings.guides !== false && others.length) {
        const thr = 6 / store.doc.viewport.zoom;
        const bb = { x: bbox0.x + dx, y: bbox0.y + dy, w: bbox0.w, h: bbox0.h };
        const xs = [bb.x, bb.x + bb.w / 2, bb.x + bb.w];
        const ys = [bb.y, bb.y + bb.h / 2, bb.y + bb.h];
        let bx = null, by = null;
        for (const o of others) {
          const oxs = [o.x, o.x + o.w / 2, o.x + o.w];
          const oys = [o.y, o.y + o.h / 2, o.y + o.h];
          for (const a of xs) for (const b of oxs) { const d = b - a; if (Math.abs(d) < thr && (bx === null || Math.abs(d) < Math.abs(bx))) bx = d; }
          for (const a of ys) for (const b of oys) { const d = b - a; if (Math.abs(d) < thr && (by === null || Math.abs(d) < Math.abs(by))) by = d; }
        }
        if (bx !== null) { dx += bx; snappedX = true; }
        if (by !== null) { dy += by; snappedY = true; }
        if (snappedX || snappedY) {
          const f = { x: bbox0.x + dx, y: bbox0.y + dy, w: bbox0.w, h: bbox0.h };
          const fxs = [f.x, f.x + f.w / 2, f.x + f.w];
          const fys = [f.y, f.y + f.h / 2, f.y + f.h];
          for (const o of others) {
            const oxs = [o.x, o.x + o.w / 2, o.x + o.w];
            const oys = [o.y, o.y + o.h / 2, o.y + o.h];
            if (snappedX) for (const a of fxs) for (const b of oxs) if (Math.abs(a - b) < 0.5) {
              lines.push({ x1: a, y1: Math.min(f.y, o.y) - 8, x2: a, y2: Math.max(f.y + f.h, o.y + o.h) + 8 });
            }
            if (snappedY) for (const a of fys) for (const b of oys) if (Math.abs(a - b) < 0.5) {
              lines.push({ x1: Math.min(f.x, o.x) - 8, y1: a, x2: Math.max(f.x + f.w, o.x + o.w) + 8, y2: a });
            }
          }
        }
      }
      const g = settings.grid;
      if (g.snap && g.style !== 'none') {
        const s = g.spacing;
        if (!snappedX) dx = Math.round((bbox0.x + dx) / s) * s - bbox0.x;
        if (!snappedY) dy = Math.round((bbox0.y + dy) / s) * s - bbox0.y;
      }
      for (const m of items) { const o = orig.get(m.id); m.x = o.x + dx; m.y = o.y + dy; moveEl(m); }
      setGuides(lines);
      scheduleEdges();
    },
    up() {
      canvasEl.classList.remove('moving');
      setGuides([]);
      if (moved) {
        reparent(items.filter((m) => !m.parent || !ids.has(m.parent)));
        store.emit('doc');
        history.commit();
      } else if (!e.shiftKey && was && store.sel.nodes.size > 1) {
        store.selectNodes([id]);
      }
    },
    cancel() {
      canvasEl.classList.remove('moving');
      setGuides([]);
      if (moved) {
        if (createdDup) { store.removeNodes([...ids]); store.emit('doc'); } else restore();
      }
    },
  });
}

// ---------- resizing (groups, notes, images) ----------
function startResize(e, handle) {
  const n = store.node(handle.dataset.node);
  if (!n) return;
  const def = getDef(n.type);
  const min = { group: [160, 100], note: [140, 80], image: [110, 80] }[def.shape] || [100, 60];
  const start = viewport.toWorld(e.clientX, e.clientY);
  const o = { w: n.w, h: n.h };
  const g = store.doc.settings.grid;
  track(e, {
    move(ev) {
      const w = viewport.toWorld(ev.clientX, ev.clientY);
      let nw = Math.max(min[0], o.w + w.x - start.x);
      let nh = Math.max(min[1], o.h + w.y - start.y);
      if (g.snap && g.style !== 'none') {
        nw = Math.max(min[0], Math.round((n.x + nw) / g.spacing) * g.spacing - n.x);
        nh = Math.max(min[1], Math.round((n.y + nh) / g.spacing) * g.spacing - n.y);
      }
      n.w = nw; n.h = nh;
      moveEl(n);
      scheduleEdges();
    },
    up() { store.emit('doc'); history.commit(); },
    cancel() { n.w = o.w; n.h = o.h; moveEl(n); scheduleEdges(); },
  }, { capture: true });
}

// ---------- wiring ----------
function markPorts(src, ignoreEdgeId) {
  document.querySelectorAll('.node:not(.ghost) .port').forEach((p) => {
    const r = canConnect(src, { node: p.dataset.node, port: p.dataset.port, dir: p.dataset.dir }, { ignoreEdgeId });
    p.classList.toggle('compat', r.ok);
    p.classList.toggle('bad', !r.ok);
  });
}
function unmarkPorts() {
  document.querySelectorAll('.port.compat, .port.bad').forEach((p) => p.classList.remove('compat', 'bad'));
}

function startReconnect(e, grip) {
  const edge = store.edge(grip.dataset.edge);
  if (!edge) return;
  const fixed = grip.dataset.end === 'to'
    ? { node: edge.from.node, port: edge.from.port, dir: 'out' }
    : { node: edge.to.node, port: edge.to.port, dir: 'in' };
  startWire(e, null, { reconnect: edge, src: fixed });
}

function startWire(e, portEl, { reconnect = null, src = null } = {}) {
  const source = src || { node: portEl.dataset.node, port: portEl.dataset.port, dir: portEl.dataset.dir };
  const srcNode = store.node(source.node);
  if (!srcNode) return;
  const p0 = portPos(srcNode, source.port, source.dir);
  const start = { x: e.clientX, y: e.clientY };
  const tb = store.doc.settings.layout === 'TB';
  let moved = false;
  canvasEl.classList.add('wiring');
  if (reconnect) setEdgeGhost(reconnect.id, true);
  markPorts(source, reconnect?.id);

  const finish = () => {
    canvasEl.classList.remove('wiring');
    unmarkPorts();
    clearTemp();
  };
  const restoreGhost = () => { if (reconnect) setEdgeGhost(reconnect.id, false); };

  track(e, {
    move(ev) {
      if (!moved && dist({ x: ev.clientX, y: ev.clientY }, start) >= DRAG_THRESHOLD) moved = true;
      if (!moved) return;
      const w = viewport.toWorld(ev.clientX, ev.clientY);
      if (source.dir === 'out') setTemp(p0, w); else setTemp(w, p0);
    },
    up(ev) {
      finish();
      const w = viewport.toWorld(ev.clientX, ev.clientY);
      if (!moved && !reconnect) {
        // plain click on a port: open the contextual picker next to it
        const off = source.dir === 'out' ? 100 : -100;
        openCreatePicker({ x: tb ? p0.x : p0.x + off, y: tb ? p0.y + off : p0.y, src: source });
        return;
      }
      if (!moved && reconnect) { restoreGhost(); return; }
      const t = document.elementFromPoint(ev.clientX, ev.clientY);
      const portT = t?.closest?.('.port');
      let nodeT = t?.closest?.('.node:not(.ghost)');
      if (nodeT && NO_PORT_SHAPES.some((s) => nodeT.matches(s))) nodeT = null; // annotation: treat as empty canvas
      if (portT && !portT.closest('.ghost')) {
        const res = wireEnds(source, { node: portT.dataset.node, port: portT.dataset.port, dir: portT.dataset.dir }, { reconnect });
        if (!res.ok) { restoreGhost(); flashReject(portT, res.reason); }
        return;
      }
      if (nodeT) {
        const res = wireToNode(source, nodeT.dataset.id, { reconnect });
        if (!res.ok) { restoreGhost(); flashReject(nodeT, res.reason); }
        return;
      }
      openCreatePicker({ x: w.x, y: w.y, src: source, reconnect });
    },
    cancel() { finish(); restoreGhost(); },
  }, { capture: true });
}

// ---------- wheel ----------
function onWheel(e) {
  if (picker.isOpen) { e.preventDefault(); return; }
  if (e.target.closest('textarea, select, .ui-float') && !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  let dx = e.deltaX, dy = e.deltaY;
  if (e.deltaMode === 1) { dx *= 33; dy *= 33; } // lines -> px
  else if (e.deltaMode === 2) { dx *= innerWidth; dy *= innerHeight; }
  const zoomMode = prefs.get('wheel') === 'zoom';
  const pinch = e.ctrlKey || e.metaKey; // trackpad pinch arrives as ctrl+wheel with small deltas
  // Wheel zooms (default) or pans depending on the preference; Ctrl always zooms, Shift scrolls sideways.
  if (pinch || (zoomMode && !e.shiftKey && !e.altKey)) {
    const k = pinch && Math.abs(dy) < 50 ? 0.01 : 0.0012;
    const f = Math.min(2, Math.max(0.5, Math.exp(-dy * k)));
    viewport.zoomAt(e.clientX, e.clientY, f);
    return;
  }
  if (e.shiftKey && dx === 0) { dx = dy; dy = 0; }
  viewport.panBy(-dx, -dy);
}

// ---------- keyboard ----------
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function modalOpen() {
  return !!document.querySelector('.dlg-back, .palette-back, .menu-panel');
}

function onKeyDown(e) {
  if (e.defaultPrevented || picker.isOpen || modalOpen()) return;
  const inText = isTextTarget(e.target);
  const onCanvas = e.target === document.body || e.target === canvasEl || !!e.target.closest?.('#canvas');

  if (e.key === ' ' && !inText && onCanvas) {
    if (!space) { space = true; canvasEl.classList.add('space'); }
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') {
    if (active) { e.preventDefault(); active.cancel(); return; }
    if (inText) return;
    store.clearSelection();
    return;
  }
  if (inText) { runKey(keyString(e), e, true); return; }
  if (onCanvas && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); openContextMenuForSelection(); return; }

  if (onCanvas) {
    const ar = ARROWS[e.key];
    if (ar && !(e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (e.altKey) { selectNeighbor(ar[0], ar[1]); return; }
      if (store.sel.nodes.size) {
        const g = store.doc.settings.grid;
        const step = (g.snap && g.style !== 'none' ? g.spacing : 8) * (e.shiftKey ? 10 : 1);
        nudge(ar[0] * step, ar[1] * step);
      } else {
        const s = e.shiftKey ? 200 : 40;
        viewport.panBy(-ar[0] * s, -ar[1] * s);
      }
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && store.sel.nodes.size === 1) {
      e.preventDefault();
      openFromNode([...store.sel.nodes][0]);
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey) {
      if (store.sel.edges.size === 1) { e.preventDefault(); editLabel([...store.sel.edges][0]); return; }
      if (store.sel.nodes.size === 1) {
        const id = [...store.sel.nodes][0];
        const n = store.node(id);
        if (n && getDef(n.type).fields.length && getDef(n.type).shape !== 'note') { e.preventDefault(); toggleExpand(id); return; }
      }
    }
    if (e.key === 'F2' && store.sel.edges.size === 1) { e.preventDefault(); editLabel([...store.sel.edges][0]); return; }
  }
  if (!onCanvas && !(e.ctrlKey || e.metaKey) && !e.altKey) return; // let menus/buttons handle their own keys
  runKey(keyString(e), e, false);
}

function onKeyUp(e) {
  if (e.key === ' ' && space) { space = false; canvasEl.classList.remove('space'); }
}

export function initInput(canvas) {
  canvasEl = canvas;
  marqueeEl = document.getElementById('marquee');
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => { if (!isTextTarget(e.target)) e.preventDefault(); });
  window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
  window.addEventListener('wheel', (e) => { if ((e.ctrlKey || e.metaKey) && (picker.isOpen || e.target.closest?.('#overlay'))) e.preventDefault(); }, { passive: false, capture: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => { space = false; canvasEl.classList.remove('space'); });
}
