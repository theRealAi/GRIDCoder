// Optional minimap (bottom-left). Toggle with M or View > Minimap.
import { store } from '../state/store.js';
import { viewport } from '../canvas/viewport.js';
import { CATEGORIES, getDef } from '../catalog/index.js';

let cv, ctx, raf = 0, frozen = null, xf = null;

function colors() {
  const cs = getComputedStyle(document.documentElement);
  const m = {};
  for (const c of CATEGORIES) m[c.id] = cs.getPropertyValue('--c-' + c.id).trim() || c.color;
  m.accent = cs.getPropertyValue('--accent').trim();
  m.text2 = cs.getPropertyValue('--text-2').trim();
  return m;
}

function draw() {
  raf = 0;
  if (cv.hidden) return;
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const col = colors();
  const nodes = store.doc.nodes.filter((n) => !store.isHidden(n));
  const vr = viewport.visibleWorldRect();
  let x1 = vr.x, y1 = vr.y, x2 = vr.x + vr.w, y2 = vr.y + vr.h;
  for (const n of nodes) { x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + n.w); y2 = Math.max(y2, n.y + n.h); }
  let b = { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
  if (frozen) b = frozen;
  const pad = 8;
  const s = Math.min((W - pad * 2) / b.w, (H - pad * 2) / b.h);
  const ox = (W - b.w * s) / 2 - b.x * s;
  const oy = (H - b.h * s) / 2 - b.y * s;
  xf = { s, ox, oy, b };
  for (const n of nodes) {
    const def = getDef(n.type);
    ctx.globalAlpha = def.shape === 'group' ? 0.35 : 0.9;
    ctx.fillStyle = n.color || col[def.category] || col.text2;
    ctx.fillRect(n.x * s + ox, n.y * s + oy, Math.max(2, n.w * s), Math.max(2, n.h * s));
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = col.accent;
  ctx.lineWidth = 1.5;
  ctx.fillStyle = col.accent;
  ctx.globalAlpha = 0.12;
  ctx.fillRect(vr.x * s + ox, vr.y * s + oy, vr.w * s, vr.h * s);
  ctx.globalAlpha = 1;
  ctx.strokeRect(vr.x * s + ox, vr.y * s + oy, vr.w * s, vr.h * s);
}

function schedule() { if (!raf) raf = requestAnimationFrame(draw); }

function navigate(e) {
  if (!xf) return;
  const r = cv.getBoundingClientRect();
  const wx = (e.clientX - r.left - xf.ox) / xf.s;
  const wy = (e.clientY - r.top - xf.oy) / xf.s;
  viewport.centerOn(wx, wy);
}

export function initMinimap(canvasEl) {
  cv = canvasEl;
  ctx = cv.getContext('2d');
  const sync = () => { cv.hidden = !store.ui.minimap; schedule(); };
  store.on('minimap', sync);
  store.on('doc', schedule);
  store.on('view', schedule);
  window.addEventListener('gridcoder:theme', schedule);
  cv.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    cv.setPointerCapture(e.pointerId);
    frozen = xf ? { ...xf.b } : null;
    navigate(e);
    const move = (ev) => navigate(ev);
    const up = () => { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); frozen = null; schedule(); };
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
  });
  sync();
}
