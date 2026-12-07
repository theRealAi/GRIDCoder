// Small shared helpers (no dependencies).

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clone = (o) => JSON.parse(JSON.stringify(o));

export function uid(prefix = 'n') {
  return prefix + '_' + Math.random().toString(36).slice(2, 8);
}

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : String(c));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c) el.append(c);
  return el;
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function isTextTarget(t) {
  if (!t || !t.closest) return false;
  if (t.closest('input, textarea, select')) return true;
  const ce = t.closest('[contenteditable]');
  return !!ce && ce.getAttribute('contenteditable') !== 'false';
}

export function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'x';
}

export function hexLuminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Pick black or white, whichever has more contrast on the given hex colour. */
export function contrastFg(hex) {
  const L = hexLuminance(hex);
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#000' : '#fff';
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');

export function safeUrl(u) {
  if (!u) return null;
  const s = String(u).trim();
  if (/^(https?:|blob:)/i.test(s) || /^data:image\//i.test(s)) return s;
  return null;
}

export function isImageUrl(u) {
  if (!u) return false;
  return /^data:image\//i.test(u) || /\.(png|jpe?g|gif|webp|svg|avif|bmp)(\?|#|$)/i.test(u);
}
