// Pan / zoom math and screen <-> world transforms.
import { store } from '../state/store.js';
import { clamp } from '../util.js';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;

let canvas, world, zoomLabel;

function apply() {
  const v = store.doc.viewport;
  world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
  zoomLabel.textContent = Math.round(v.zoom * 100) + '%';
}

export const viewport = {
  init(canvasEl, worldEl, labelEl) {
    canvas = canvasEl; world = worldEl; zoomLabel = labelEl;
    store.on('view', apply);
    apply();
  },
  get v() { return store.doc.viewport; },
  rect() { return canvas.getBoundingClientRect(); },

  toWorld(cx, cy) {
    const r = canvas.getBoundingClientRect();
    const v = store.doc.viewport;
    return { x: (cx - r.left - v.x) / v.zoom, y: (cy - r.top - v.y) / v.zoom };
  },
  toClient(wx, wy) {
    const r = canvas.getBoundingClientRect();
    const v = store.doc.viewport;
    return { x: r.left + v.x + wx * v.zoom, y: r.top + v.y + wy * v.zoom };
  },

  panBy(dx, dy) {
    const v = store.doc.viewport;
    v.x += dx; v.y += dy;
    store.emit('view');
  },
  zoomAt(cx, cy, factor) {
    const v = store.doc.viewport;
    const r = canvas.getBoundingClientRect();
    const nz = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (nz === v.zoom) return;
    const px = cx - r.left;
    const py = cy - r.top;
    const wx = (px - v.x) / v.zoom;
    const wy = (py - v.y) / v.zoom;
    v.zoom = nz;
    v.x = px - wx * nz;
    v.y = py - wy * nz;
    store.emit('view');
  },
  zoomCenter(factor) {
    const r = canvas.getBoundingClientRect();
    this.zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
  },
  reset() {
    const v = store.doc.viewport;
    const r = canvas.getBoundingClientRect();
    const wx = (r.width / 2 - v.x) / v.zoom;
    const wy = (r.height / 2 - v.y) / v.zoom;
    v.zoom = 1;
    v.x = r.width / 2 - wx;
    v.y = r.height / 2 - wy;
    store.emit('view');
  },
  fitBounds(b, pad = 60) {
    const v = store.doc.viewport;
    const r = canvas.getBoundingClientRect();
    if (!b || !isFinite(b.w) || b.w <= 0) {
      v.zoom = 1; v.x = 0; v.y = 0;
      store.emit('view');
      return;
    }
    const z = clamp(Math.min((r.width - pad * 2) / Math.max(b.w, 1), (r.height - pad * 2) / Math.max(b.h, 1), 1.5), MIN_ZOOM, MAX_ZOOM);
    v.zoom = z;
    v.x = r.width / 2 - (b.x + b.w / 2) * z;
    v.y = r.height / 2 - (b.y + b.h / 2) * z;
    store.emit('view');
  },
  centerOn(wx, wy) {
    const v = store.doc.viewport;
    const r = canvas.getBoundingClientRect();
    v.x = r.width / 2 - wx * v.zoom;
    v.y = r.height / 2 - wy * v.zoom;
    store.emit('view');
  },
  /** World-space rectangle currently visible. */
  visibleWorldRect() {
    const r = canvas.getBoundingClientRect();
    const v = store.doc.viewport;
    return { x: -v.x / v.zoom, y: -v.y / v.zoom, w: r.width / v.zoom, h: r.height / v.zoom };
  },
};
