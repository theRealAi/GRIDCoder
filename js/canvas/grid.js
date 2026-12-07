// Infinite grid: redraws from the current pan/zoom so it never ends.
// Level of detail: when zoomed out, every Nth dot is drawn and the grid fades.
import { store } from '../state/store.js';

let cv, ctx, raf = 0, dotColor = '#c9c9c4';

function readColor() {
  dotColor = getComputedStyle(document.documentElement).getPropertyValue('--dot').trim() || dotColor;
}

function resize() {
  const r = cv.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.max(1, Math.round(r.width * dpr));
  cv.height = Math.max(1, Math.round(r.height * dpr));
  schedule();
}

export function schedule() {
  if (!raf) raf = requestAnimationFrame(draw);
}

function draw() {
  raf = 0;
  const g = store.doc.settings.grid;
  const v = store.doc.viewport;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (g.style === 'none') return;

  let step = Math.max(4, g.spacing) * v.zoom;
  while (step < 10) step *= 2; // level of detail
  const fade = Math.min(1, (step - 10) / 8 + 0.35);
  const w = cv.width / dpr;
  const h = cv.height / dpr;
  const ox = ((v.x % step) + step) % step;
  const oy = ((v.y % step) + step) % step;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = fade;
  ctx.fillStyle = dotColor;
  ctx.strokeStyle = dotColor;

  if (g.style === 'lines') {
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
    for (let y = oy; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
    ctx.stroke();
  } else if (g.style === 'cross') {
    const s = Math.min(3, step / 6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x < w; x += step) {
      for (let y = oy; y < h; y += step) {
        ctx.moveTo(x - s, y); ctx.lineTo(x + s, y);
        ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
      }
    }
    ctx.stroke();
  } else {
    const d = step > 16 ? 2 : 1.5;
    for (let x = ox; x < w; x += step) {
      for (let y = oy; y < h; y += step) ctx.fillRect(x - d / 2, y - d / 2, d, d);
    }
  }
  ctx.globalAlpha = 1;
}

export function initGrid(canvasEl) {
  cv = canvasEl;
  ctx = cv.getContext('2d');
  readColor();
  new ResizeObserver(resize).observe(cv.parentElement);
  store.on('view', schedule);
  store.on('settings', () => { readColor(); schedule(); });
  window.addEventListener('gridcoder:theme', () => { readColor(); schedule(); });
  resize();
}
