// Wires: one SVG overlay inside the transformed world. Updates are batched in rAF.
import { store } from '../state/store.js';
import { history } from '../state/history.js';
import { portPos, getPorts } from './ports.js';
import { viewport } from '../canvas/viewport.js';
import { svgEl, h, clamp } from '../util.js';

let svg, edgeLayer, tempPath, guideLayer, handle, raf = 0, hideTimer = 0;
const items = new Map(); // edge id -> {g, hit, path, labelG, rect, text, gf, gt, mid, ...}
let hoverId = null;

/** Hooks assigned by the app (avoids a circular dependency on actions). */
export const hooks = { insert() {}, remove() {} };

const ARROW = 8; // pull the wire end back so the arrowhead sits just outside the port

function rounded(pts, r = 8) {
  let d = `M${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1], p = pts[i], p1 = pts[i + 1];
    const v1 = { x: p.x - p0.x, y: p.y - p0.y };
    const v2 = { x: p1.x - p.x, y: p1.y - p.y };
    const l1 = Math.hypot(v1.x, v1.y), l2 = Math.hypot(v2.x, v2.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 1) { d += ` L${p.x} ${p.y}`; continue; }
    const a = { x: p.x - (v1.x / l1) * rr, y: p.y - (v1.y / l1) * rr };
    const b = { x: p.x + (v2.x / l2) * rr, y: p.y + (v2.y / l2) * rr };
    d += ` L${a.x} ${a.y} Q${p.x} ${p.y} ${b.x} ${b.y}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last.x} ${last.y}`;
}

/** Path + midpoint for a wire from output position p1 to input position p2. Shared with the SVG exporter. */
export function edgeGeometry(p1, p2, style = 'bezier', lr = true, arrow = true) {
  const e = arrow ? ARROW : 0;
  const x1 = p1.x, y1 = p1.y;
  const x2 = lr ? p2.x - e : p2.x;
  const y2 = lr ? p2.y : p2.y - e;
  if (style === 'straight') {
    return { d: `M${x1} ${y1} L${x2} ${y2}`, mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 } };
  }
  if (style === 'orthogonal') {
    const pts = lr
      ? [{ x: x1, y: y1 }, { x: (x1 + x2) / 2, y: y1 }, { x: (x1 + x2) / 2, y: y2 }, { x: x2, y: y2 }]
      : [{ x: x1, y: y1 }, { x: x1, y: (y1 + y2) / 2 }, { x: x2, y: (y1 + y2) / 2 }, { x: x2, y: y2 }];
    return { d: rounded(pts), mid: { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 } };
  }
  let c1, c2;
  if (lr) {
    const dx = Math.max(50, Math.abs(x2 - x1) * 0.5);
    c1 = { x: x1 + dx, y: y1 }; c2 = { x: x2 - dx, y: y2 };
  } else {
    const dy = Math.max(50, Math.abs(y2 - y1) * 0.5);
    c1 = { x: x1, y: y1 + dy }; c2 = { x: x2, y: y2 - dy };
  }
  return {
    d: `M${x1} ${y1} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${x2} ${y2}`,
    mid: { x: (x1 + 3 * c1.x + 3 * c2.x + x2) / 8, y: (y1 + 3 * c1.y + 3 * c2.y + y2) / 8 },
  };
}

function portType(node, portId) {
  return getPorts(node).outputs.find((p) => p.id === portId)?.type || 'flow';
}

function build(e) {
  const g = svgEl('g', { class: 'edge', 'data-id': e.id });
  const hit = svgEl('path', { class: 'wire-hit' });
  const path = svgEl('path', { class: 'wire' });
  const rect = svgEl('rect', { rx: 8, ry: 8, height: 20 });
  const text = svgEl('text');
  const labelG = svgEl('g', { class: 'wire-label' }, rect, text);
  const gf = svgEl('circle', { class: 'grip grip-from', r: 6, 'data-edge': e.id, 'data-end': 'from' });
  const gt = svgEl('circle', { class: 'grip grip-to', r: 6, 'data-edge': e.id, 'data-end': 'to' });
  g.append(hit, path, labelG, gf, gt);
  g.addEventListener('pointerenter', () => showHandle(e.id));
  g.addEventListener('pointerleave', scheduleHide);
  g.addEventListener('dblclick', (ev) => { ev.preventDefault(); editLabel(e.id); });
  const it = { g, hit, path, labelG, rect, text, gf, gt, mid: { x: 0, y: 0 }, cls: '', marker: '', label: null };
  edgeLayer.append(g);
  return it;
}

function update() {
  raf = 0;
  const { layout, edgeStyle } = store.doc.settings;
  const lr = layout !== 'TB';
  for (const e of store.doc.edges) {
    const it = items.get(e.id);
    if (!it) continue;
    const a = store.node(e.from.node);
    const b = store.node(e.to.node);
    if (!a || !b || store.isHidden(a) || store.isHidden(b)) { it.g.style.display = 'none'; continue; }
    it.g.style.display = '';
    const p1 = portPos(a, e.from.port, 'out');
    const p2 = portPos(b, e.to.port, 'in');
    const geo = edgeGeometry(p1, p2, edgeStyle, lr);
    it.path.setAttribute('d', geo.d);
    it.hit.setAttribute('d', geo.d);
    it.mid = geo.mid;
    const type = portType(a, e.from.port);
    const sel = store.sel.edges.has(e.id);
    const cls = `edge wire-${type}${p1.missing || p2.missing ? ' dangling' : ''}${sel ? ' selected' : ''}${it.ghost ? ' ghosting' : ''}`;
    if (cls !== it.cls) { it.cls = cls; it.g.setAttribute('class', cls); }
    const marker = `url(#${sel ? 'arrow-sel' : 'arrow-' + type})`;
    if (marker !== it.marker) { it.marker = marker; it.path.setAttribute('marker-end', marker); }

    if (e.label) {
      if (it.label !== e.label) {
        it.label = e.label;
        it.text.textContent = e.label;
        const w = Math.max(24, e.label.length * 6.8 + 16);
        it.rect.setAttribute('width', w);
        it.rect.setAttribute('x', -w / 2);
        it.rect.setAttribute('y', -10);
      }
      it.labelG.style.display = '';
      it.labelG.setAttribute('transform', `translate(${geo.mid.x} ${geo.mid.y})`);
    } else {
      it.labelG.style.display = 'none';
      it.label = null;
    }
    if (sel) {
      it.gf.setAttribute('cx', p1.x); it.gf.setAttribute('cy', p1.y);
      it.gt.setAttribute('cx', lr ? p2.x - 2 : p2.x); it.gt.setAttribute('cy', lr ? p2.y : p2.y - 2);
    }
  }
  if (hoverId) positionHandle();
}

export function schedule() {
  if (!raf) raf = requestAnimationFrame(update);
}

function markConnected() {
  document.querySelectorAll('.port.connected').forEach((p) => p.classList.remove('connected'));
  const map = new Map();
  document.querySelectorAll('.port').forEach((p) => map.set(`${p.dataset.node}|${p.dataset.dir}|${p.dataset.port}`, p));
  for (const e of store.doc.edges) {
    map.get(`${e.from.node}|out|${e.from.port}`)?.classList.add('connected');
    map.get(`${e.to.node}|in|${e.to.port}`)?.classList.add('connected');
  }
}

export function sync() {
  const ids = new Set();
  for (const e of store.doc.edges) {
    ids.add(e.id);
    if (!items.has(e.id)) items.set(e.id, build(e));
  }
  for (const [id, it] of items) {
    if (!ids.has(id)) { it.g.remove(); items.delete(id); if (hoverId === id) hideHandle(); }
  }
  markConnected();
  schedule();
}

export function setEdgeGhost(id, on) {
  const it = items.get(id);
  if (it) { it.ghost = on; it.cls = ''; schedule(); }
}

// ---------- temp wire & guides ----------
export function setTemp(from, to, type = 'flow') {
  const lr = store.doc.settings.layout !== 'TB';
  const geo = edgeGeometry(from, to, store.doc.settings.edgeStyle, lr, false);
  tempPath.setAttribute('d', geo.d);
  tempPath.style.display = '';
  tempPath.dataset.type = type;
}
export function clearTemp() { tempPath.style.display = 'none'; tempPath.setAttribute('d', ''); }

export function setGuides(lines) {
  guideLayer.textContent = '';
  for (const l of lines) guideLayer.append(svgEl('line', { class: 'guide-line', x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 }));
}

// ---------- hover handle (+ insert / x delete) ----------
function busy() {
  const c = document.getElementById('canvas').classList;
  return c.contains('moving') || c.contains('wiring') || c.contains('panning');
}

function showHandle(id) {
  if (busy()) return;
  clearTimeout(hideTimer);
  hoverId = id;
  handle.style.display = '';
  positionHandle();
}
function hideHandle() { hoverId = null; if (handle) handle.style.display = 'none'; }
function scheduleHide() { clearTimeout(hideTimer); hideTimer = setTimeout(hideHandle, 350); }

function positionHandle() {
  const it = items.get(hoverId);
  if (!it || it.g.style.display === 'none') { hideHandle(); return; }
  const s = clamp(1 / store.doc.viewport.zoom, 0.8, 2.6);
  handle.setAttribute('transform', `translate(${it.mid.x} ${it.mid.y}) scale(${s})`);
}

// ---------- label editing ----------
export function editLabel(id) {
  const e = store.edge(id);
  const it = items.get(id);
  if (!e || !it) return;
  const canvas = document.getElementById('canvas');
  const r = canvas.getBoundingClientRect();
  const c = viewport.toClient(it.mid.x, it.mid.y);
  const input = h('input', {
    class: 'inline-input', type: 'text', value: e.label || '', placeholder: 'label (e.g. yes, on error, 200)',
    'aria-label': 'Wire label',
  });
  input.style.left = c.x - r.left - 90 + 'px';
  input.style.top = c.y - r.top - 14 + 'px';
  canvas.append(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    input.remove();
    if (ok && v !== (e.label || '')) { e.label = v; it.label = null; store.emit('doc'); history.commit(); }
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
    ev.stopPropagation();
  });
  input.addEventListener('blur', () => finish(true));
}

function applySelection() { for (const it of items.values()) it.cls = ''; schedule(); }

export function initEdges(svgElement) {
  svg = svgElement;
  const marker = (id, cls) => svgEl('marker', {
    id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 5.5, markerHeight: 5.5, orient: 'auto-start-reverse',
  }, svgEl('path', { d: 'M0 0 L10 5 L0 10 z', class: cls }));
  const defs = svgEl('defs', {},
    marker('arrow-flow', 'arrow-flow'), marker('arrow-data', 'arrow-data'), marker('arrow-error', 'arrow-error'),
    marker('arrow-event', 'arrow-event'), marker('arrow-any', 'arrow-flow'), marker('arrow-sel', 'arrow-sel'));
  edgeLayer = svgEl('g', { class: 'edges' });
  tempPath = svgEl('path', { class: 'temp-wire' });
  tempPath.style.display = 'none';
  guideLayer = svgEl('g', { class: 'guides' });

  const plus = svgEl('g', { class: 'eh-btn eh-plus', transform: 'translate(-14 0)', role: 'button', 'aria-label': 'Insert node on wire' },
    svgEl('title', { text: 'Insert a node on this wire' }), svgEl('circle', { r: 10 }), svgEl('text', { text: '+' }));
  const del = svgEl('g', { class: 'eh-btn eh-del', transform: 'translate(14 0)', role: 'button', 'aria-label': 'Delete wire' },
    svgEl('title', { text: 'Delete this wire' }), svgEl('circle', { r: 10 }), svgEl('text', { text: '\u00D7' }));
  handle = svgEl('g', { class: 'edge-handle' }, plus, del);
  handle.style.display = 'none';
  handle.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  handle.addEventListener('pointerleave', scheduleHide);
  plus.addEventListener('click', (ev) => { ev.stopPropagation(); const id = hoverId; hideHandle(); if (id) hooks.insert(id, ev); });
  del.addEventListener('click', (ev) => { ev.stopPropagation(); const id = hoverId; hideHandle(); if (id) hooks.remove(id); });
  // keep clicks on the handle from reaching the canvas input layer
  handle.addEventListener('pointerdown', (ev) => ev.stopPropagation());

  svg.append(defs, edgeLayer, tempPath, guideLayer, handle);
  store.on('doc', sync);
  store.on('settings', schedule);
  store.on('sel', applySelection);
  store.on('view', () => { if (hoverId) positionHandle(); });
}
