// SVG export: renders the document model (not the DOM) so the output is portable.
import { store } from '../state/store.js';
import { getDef } from '../catalog/index.js';
import { getPorts, portPos } from '../graph/ports.js';
import { edgeGeometry } from '../graph/edges.js';
import { safeUrl, isImageUrl, contrastFg } from '../util.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  return {
    bg: v('--bg'), node: v('--node-bg'), border: v('--border'), text: v('--text'), text2: v('--text-2'),
    wire: v('--wire'), data: v('--wire-data'), error: v('--wire-error'), event: v('--wire-event'),
    accent: v('--accent'), portFill: v('--port-fill'), portBorder: v('--port-border'),
    note: v('--note-bg'), noteText: v('--note-text'), panel: v('--panel'),
    cat: (id) => v('--c-' + id),
  };
}

function truncate(s, max) {
  s = String(s ?? '');
  return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '\u2026' : s;
}

function effectiveSize(n) {
  const def = getDef(n.type);
  if (def.shape === 'group' && n.collapsed) return { w: n.w, h: 36 };
  return { w: n.w, h: n.h };
}

function wrapText(text, maxChars, maxLines) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if ((line + ' ' + word).trim().length > maxChars) { if (line) out.push(line); line = word; }
      else line = (line + ' ' + word).trim();
    }
    out.push(line);
  }
  return out.slice(0, maxLines);
}

function portShape(p, type, c) {
  const col = type === 'data' ? c.data : type === 'error' ? c.error : type === 'event' ? c.event : c.portBorder;
  if (type === 'data') return `<rect x="${p.x - 5}" y="${p.y - 5}" width="10" height="10" rx="2" fill="${c.portFill}" stroke="${col}" stroke-width="1.5"/>`;
  if (type === 'error') return `<polygon points="${p.x},${p.y - 6.5} ${p.x + 6.5},${p.y} ${p.x},${p.y + 6.5} ${p.x - 6.5},${p.y}" fill="${c.portFill}" stroke="${col}" stroke-width="1.5"/>`;
  return `<circle cx="${p.x}" cy="${p.y}" r="5" fill="${c.portFill}" stroke="${col}" stroke-width="1.5"/>`;
}

function nodeSvg(n, c) {
  const def = getDef(n.type);
  const { w, h } = effectiveSize(n);
  const x = n.x, y = n.y;
  const cat = n.color || c.cat(def.category);
  const fg = contrastFg(cat);
  const title = n.title ?? def.name;
  const lr = store.doc.settings.layout !== 'TB';
  let s = '';

  if (def.shape === 'group') {
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${cat}" fill-opacity="0.09" stroke="${cat}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    s += `<rect x="${x}" y="${y}" width="${w}" height="36" rx="10" fill="${cat}" fill-opacity="0.2"/>`;
    s += `<text x="${x + 14}" y="${y + 23}" font-family="${FONT}" font-size="13" font-weight="600" fill="${c.text}">${esc(truncate(title, Math.floor((w - 28) / 7.4)))}</text>`;
    return s;
  }
  if (def.shape === 'label') {
    return `<text x="${x + 6}" y="${y + 26}" font-family="${FONT}" font-size="20" font-weight="700" fill="${c.text}">${esc(title)}</text>`;
  }
  if (def.shape === 'note') {
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.note}" stroke="rgba(0,0,0,.18)" stroke-width="1.5"/>`;
    s += `<text x="${x + 12}" y="${y + 20}" font-family="${FONT}" font-size="12" font-weight="600" fill="${c.noteText}">${esc(truncate(title, Math.floor((w - 24) / 6.6)))}</text>`;
    wrapText(n.data.text, Math.floor((w - 24) / 6.8), Math.max(1, Math.floor((h - 40) / 17))).forEach((ln, i) => {
      s += `<text x="${x + 12}" y="${y + 42 + i * 17}" font-family="${FONT}" font-size="13" fill="${c.noteText}">${esc(ln)}</text>`;
    });
    return s;
  }
  if (def.shape === 'image') {
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.node}" stroke="${c.border}" stroke-width="1.5"/>`;
    s += `<text x="${x + 12}" y="${y + 20}" font-family="${FONT}" font-size="12" font-weight="600" fill="${c.text}">${esc(truncate(title, Math.floor((w - 24) / 6.6)))}</text>`;
    const url = safeUrl(n.data.url);
    if (url && isImageUrl(url)) {
      s += `<image href="${esc(url)}" x="${x + 8}" y="${y + 30}" width="${w - 16}" height="${h - 38}" preserveAspectRatio="xMidYMid meet"/>`;
    } else if (url) {
      s += `<text x="${x + 12}" y="${y + 46}" font-family="${FONT}" font-size="11" fill="${c.accent}" text-decoration="underline">${esc(truncate(url, Math.floor((w - 24) / 6)))}</text>`;
    }
    return s;
  }

  // regular nodes
  const ports = getPorts(n);
  const multi = ports.outputs.length > 1;
  if (def.shape === 'diamond') {
    const k = w * 0.12;
    s += `<polygon points="${x + k},${y} ${x + w - k},${y} ${x + w},${y + h / 2} ${x + w - k},${y + h} ${x + k},${y + h} ${x},${y + h / 2}" fill="${c.node}" stroke="${c.border}" stroke-width="1.5"/>`;
  } else {
    const rx = def.shape === 'pill' ? h / 2 : def.shape === 'cylinder' ? 12 : 8;
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ry="${def.shape === 'cylinder' ? 9 : rx}" fill="${c.node}" stroke="${c.border}" stroke-width="1.5"/>`;
    if (def.shape !== 'pill') s += `<rect x="${x}" y="${y + 6}" width="4" height="${h - 12}" rx="2" fill="${cat}"/>`;
  }
  const padL = def.shape === 'diamond' ? 26 : def.shape === 'pill' ? 16 : 14;
  const iy = y + (n.collapsed ? h / 2 - 11 : 8);
  s += `<rect x="${x + padL}" y="${iy}" width="22" height="22" rx="6" fill="${cat}"/>`;
  s += `<text x="${x + padL + 11}" y="${iy + 15}" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="700" fill="${fg}">${esc(n.icon || def.icon)}</text>`;
  const avail = w - padL - 22 - 8 - 14 - (multi ? 50 : 0);
  s += `<text x="${x + padL + 30}" y="${iy + 16}" font-family="${FONT}" font-size="13" font-weight="600" fill="${c.text}">${esc(truncate(title, Math.floor(avail / 7.3)))}</text>`;
  const sub = !n.collapsed && def.summary ? def.summary(n.data || {}) : '';
  if (sub) {
    s += `<text x="${x + padL + 30}" y="${iy + 34}" font-family="${MONO}" font-size="12" fill="${c.text2}">${esc(truncate(sub, Math.floor(avail / 7.2)))}</text>`;
  }
  const showLabels = multi || store.doc.settings.portLabels;
  for (const p of ports.inputs) {
    const pp = portPos(n, p.id, 'in');
    s += portShape(pp, p.type, c);
  }
  for (const p of ports.outputs) {
    const pp = portPos(n, p.id, 'out');
    s += portShape(pp, p.type, c);
    if (showLabels && p.label) {
      s += lr
        ? `<text x="${pp.x - 12}" y="${pp.y + 4}" text-anchor="end" font-family="${FONT}" font-size="11" fill="${c.text2}">${esc(p.label)}</text>`
        : `<text x="${pp.x}" y="${pp.y - 10}" text-anchor="middle" font-family="${FONT}" font-size="11" fill="${c.text2}">${esc(p.label)}</text>`;
    }
  }
  return s;
}

/**
 * Build a standalone SVG string. ids: Set of node ids to include (null = everything).
 */
export function buildSvg({ ids = null, padding = 32, transparent = false } = {}) {
  const c = palette();
  const doc = store.doc;
  const nodes = doc.nodes.filter((n) => (!ids || ids.has(n.id)) && !store.isHidden(n));
  if (!nodes.length) return null;
  const set = new Set(nodes.map((n) => n.id));
  const edges = doc.edges.filter((e) => set.has(e.from.node) && set.has(e.to.node));

  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of nodes) {
    const { w, h } = effectiveSize(n);
    x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + w); y2 = Math.max(y2, n.y + h);
  }
  const W = Math.ceil(x2 - x1 + padding * 2);
  const H = Math.ceil(y2 - y1 + padding * 2);
  const vx = Math.floor(x1 - padding), vy = Math.floor(y1 - padding);

  const lr = doc.settings.layout !== 'TB';
  const marker = (id, col) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M0 0L10 5L0 10z" fill="${col}"/></marker>`;
  let body = '';
  for (const n of nodes) if (getDef(n.type).shape === 'group') body += nodeSvg(n, c);
  for (const e of edges) {
    const a = store.node(e.from.node), b = store.node(e.to.node);
    const p1 = portPos(a, e.from.port, 'out');
    const p2 = portPos(b, e.to.port, 'in');
    const geo = edgeGeometry(p1, p2, doc.settings.edgeStyle, lr);
    const type = getPorts(a).outputs.find((p) => p.id === e.from.port)?.type || 'flow';
    const col = type === 'data' ? c.data : type === 'error' ? c.error : type === 'event' ? c.event : c.wire;
    const dash = type === 'error' ? ' stroke-dasharray="6 4"' : type === 'event' ? ' stroke-dasharray="2 4"' : '';
    body += `<path d="${geo.d}" fill="none" stroke="${col}" stroke-width="1.75" stroke-linecap="round"${dash} marker-end="url(#m-${type === 'any' ? 'flow' : type})"/>`;
    if (e.label) {
      const lw = Math.max(24, e.label.length * 6.8 + 16);
      body += `<rect x="${geo.mid.x - lw / 2}" y="${geo.mid.y - 10}" width="${lw}" height="20" rx="8" fill="${c.panel}" stroke="${c.border}"/>`;
      body += `<text x="${geo.mid.x}" y="${geo.mid.y + 4}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="600" fill="${c.text}">${esc(e.label)}</text>`;
    }
  }
  for (const n of nodes) if (getDef(n.type).shape !== 'group') body += nodeSvg(n, c);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${vx} ${vy} ${W} ${H}">` +
    `<defs>${marker('m-flow', c.wire)}${marker('m-data', c.data)}${marker('m-error', c.error)}${marker('m-event', c.event)}</defs>` +
    (transparent ? '' : `<rect x="${vx}" y="${vy}" width="${W}" height="${H}" fill="${c.bg}"/>`) +
    body + '</svg>';
  return { svg, width: W, height: H, bg: c.bg };
}
