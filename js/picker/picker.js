// The node picker: placeholder + dropdown. Wheel, click-drag (with inertia), search and keyboard all work.
import { store } from '../state/store.js';
import { viewport } from '../canvas/viewport.js';
import { CATEGORIES, CATEGORY_MAP, getDef } from '../catalog/index.js';
import { buildGhost } from '../graph/nodes.js';
import { candidates, suggested, search } from './suggest.js';
import { h, clamp } from '../util.js';

const RECENT_KEY = 'gridcoder.recents';
const MENU_W = 280;
const BASE = { w: 200, h: 60 };
let cur = null;

function recents() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; }
}
function recordRecent(id) {
  try {
    const list = [id, ...recents().filter((x) => x !== id)].slice(0, 12);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* storage unavailable */ }
}

export const picker = {
  get isOpen() { return !!cur; },
  contains(el) { return !!cur && cur.menu.contains(el); },
  open,
  cancel: () => close(true),
};

/**
 * opts: { anchor:{x,y,mode:'center'|'left'|'right'} (world), src, requireTo,
 *         onPick(def, rect), onCancel(), onRect(rect) }
 */
function open(opts) {
  if (cur) close(true);
  const placeholder = h('div', { class: 'placeholder', 'aria-hidden': 'true' }, h('span', { class: 'caret' }));
  document.getElementById('placeholder-layer').append(placeholder);

  const input = h('input', {
    type: 'text', class: 'pk-input', placeholder: 'Search nodes\u2026', autocomplete: 'off', spellcheck: 'false',
    role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pk-list', 'aria-label': 'Search node types',
  });
  const list = h('div', { class: 'pk-list', id: 'pk-list', role: 'listbox', 'aria-label': 'Node types' });
  const rail = h('nav', { class: 'pk-rail', 'aria-label': 'Categories' });
  const showAll = h('input', { type: 'checkbox', id: 'pk-showall' });
  const foot = h('div', { class: 'pk-foot' },
    opts.src ? h('label', { for: 'pk-showall' }, showAll, ' Show all nodes') : h('span', {}, ''),
    h('span', { class: 'pk-hint' }, '\u2191\u2193 Enter Esc'));
  const menu = h('div', { class: 'picker', role: 'dialog', 'aria-label': 'Choose a node' },
    h('div', { class: 'pk-search' }, input), h('div', { class: 'pk-body' }, list, rail), foot);
  document.getElementById('overlay').append(menu);

  cur = {
    opts, placeholder, menu, input, list, rail, showAll,
    query: '', rows: [], active: -1, collapsed: new Set(), previewId: null,
    rect: null, drag: null, inertia: 0, suppressClick: false, ghost: null, sections: [],
  };

  setRect(BASE.w, BASE.h);
  placeMenu();
  render();
  setActive(0, { scroll: false });
  bind();
  store.emit('picker');
  requestAnimationFrame(() => cur && cur.input.focus());
}

function snapPoint(x, y) {
  const g = store.doc.settings.grid;
  if (!g.snap || g.style === 'none') return { x, y };
  const s = g.spacing;
  return { x: Math.round(x / s) * s, y: Math.round(y / s) * s };
}

function rectFor(w, hh) {
  const { x, y, mode } = cur.opts.anchor;
  let rx = x, ry = y - hh / 2;
  if (mode === 'center') rx = x - w / 2;
  else if (mode === 'right') rx = x - w;
  else if (mode === 'top') { rx = x - w / 2; ry = y; }
  else if (mode === 'bottom') { rx = x - w / 2; ry = y - hh; }
  const s = snapPoint(rx, ry);
  return { x: s.x, y: s.y, w, h: hh };
}

function setRect(w, hh) {
  const r = rectFor(w, hh);
  cur.rect = r;
  const p = cur.placeholder;
  p.style.transform = `translate(${r.x}px, ${r.y}px)`;
  p.style.width = r.w + 'px';
  p.style.height = r.h + 'px';
  cur.opts.onRect?.(r);
}

function placeMenu() {
  if (!cur) return;
  const r0 = rectFor(BASE.w, BASE.h);
  const a = viewport.toClient(r0.x, r0.y);
  const b = viewport.toClient(r0.x + r0.w, r0.y + r0.h);
  const vw = innerWidth, vh = innerHeight;
  const m = cur.menu;
  const H = Math.min(m.offsetHeight || 360, 400);
  let left, top;
  if (b.x + 12 + MENU_W <= vw - 8) { left = b.x + 12; top = clamp(a.y - 10, 52, vh - H - 8); }
  else if (a.x - 12 - MENU_W >= 8) { left = a.x - 12 - MENU_W; top = clamp(a.y - 10, 52, vh - H - 8); }
  else if (b.y + 10 + H <= vh - 8) { left = clamp(a.x, 8, vw - MENU_W - 8); top = b.y + 10; }
  else { left = clamp(a.x, 8, vw - MENU_W - 8); top = Math.max(52, a.y - 10 - H); }
  m.style.left = left + 'px';
  m.style.top = top + 'px';
}

// ---------- model + render ----------
function buildSections() {
  const { src, requireTo } = cur.opts;
  const cands = candidates({ src, showAll: cur.showAll.checked, requireTo });
  const set = new Set(cands.map((d) => d.id));
  const q = cur.query.trim();
  if (q) {
    const res = search(cands, q);
    return { sections: [{ id: 'results', name: `Results (${res.length})`, items: res, flat: true }], cands };
  }
  const sections = [];
  if (src && !cur.showAll.checked) {
    const sug = suggested(src, cands);
    if (sug.length) sections.push({ id: 'suggested', name: 'Suggested', items: sug, accent: true });
  }
  const rec = recents().map((id) => getDef(id)).filter((d) => set.has(d.id)).slice(0, 5);
  if (rec.length) sections.push({ id: 'recent', name: 'Recently used', items: rec });
  for (const c of CATEGORIES) {
    const items = cands.filter((d) => d.category === c.id);
    if (items.length) sections.push({ id: 'cat:' + c.id, name: c.name, items, cat: c });
  }
  return { sections, cands };
}

function render() {
  const { list, rail } = cur;
  const prevTop = list.scrollTop;
  const { sections } = buildSections();
  cur.sections = sections;
  cur.rows = [];
  list.textContent = '';
  rail.textContent = '';
  let n = 0;
  for (const s of sections) {
    const collapsed = !cur.query && cur.collapsed.has(s.id);
    const head = h('div', {
      class: 'pk-head' + (s.accent ? ' accent' : ''), role: 'presentation',
      onclick: () => { if (!cur.query) toggleCollapse(s.id); },
    }, h('span', { class: 'pk-caret' }, cur.query ? '' : collapsed ? '\u25B8' : '\u25BE'), h('span', {}, s.name), h('span', { class: 'pk-count' }, String(s.items.length)));
    const sec = h('div', { class: 'pk-sec', 'data-sec': s.id }, head);
    s.el = sec;
    if (!collapsed) {
      for (const def of s.items) {
        const el = h('div', {
          class: 'pk-item', role: 'option', id: `pk-opt-${n++}`, 'data-id': def.id,
          style: `--cat: var(--c-${def.category})`,
        },
        h('span', { class: 'node-icon', 'aria-hidden': 'true' }, def.icon),
        h('span', { class: 'pk-name' }, def.name),
        h('span', { class: 'pk-meta' }, s.flat || s.accent ? (CATEGORY_MAP[def.category]?.name || '') : ''));
        sec.append(el);
        cur.rows.push({ def, el, sec: s });
      }
    }
    list.append(sec);
    if (s.cat) {
      rail.append(h('button', {
        type: 'button', class: 'pk-rail-btn', title: s.name, 'aria-label': s.name, 'data-sec': s.id,
        style: `--cat: var(--c-${s.cat.id})`,
        onclick: () => { cur.collapsed.delete(s.id); if (collapsed) render(); jumpTo(s.id); },
        tabindex: '-1',
      }, s.cat.icon));
    }
  }
  if (!cur.rows.length && !sections.length) {
    list.append(h('div', { class: 'pk-empty' }, 'No matching nodes.'));
  }
  list.scrollTop = prevTop;
  if (cur.active >= cur.rows.length) cur.active = cur.rows.length - 1;
  if (cur.active >= 0) markActive(false);
  updateRail();
}

function jumpTo(secId) {
  const s = cur.sections.find((x) => x.id === secId);
  if (s?.el) cur.list.scrollTo({ top: s.el.offsetTop, behavior: 'smooth' });
}

function updateRail() {
  const top = cur.list.scrollTop + 8;
  let active = null;
  for (const s of cur.sections) if (s.el && s.cat && s.el.offsetTop <= top) active = s.id;
  cur.rail.querySelectorAll('.pk-rail-btn').forEach((b) => b.classList.toggle('on', b.dataset.sec === active));
}

function toggleCollapse(secId) {
  if (cur.query) return;
  if (cur.collapsed.has(secId)) cur.collapsed.delete(secId); else cur.collapsed.add(secId);
  const activeDef = cur.rows[cur.active]?.def.id;
  render();
  const i = cur.rows.findIndex((r) => r.def.id === activeDef);
  cur.active = i >= 0 ? i : 0;
  markActive(false);
}

function markActive(scroll = true) {
  cur.rows.forEach((r, i) => {
    const on = i === cur.active;
    r.el.classList.toggle('active', on);
    r.el.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const row = cur.rows[cur.active];
  if (row) {
    cur.input.setAttribute('aria-activedescendant', row.el.id);
    if (scroll) row.el.scrollIntoView({ block: 'nearest' });
  } else cur.input.removeAttribute('aria-activedescendant');
}

function setActive(i, { scroll = true, preview = true } = {}) {
  if (!cur.rows.length) { cur.active = -1; setGhost(null); return; }
  cur.active = clamp(i, 0, cur.rows.length - 1);
  markActive(scroll);
  if (preview) setGhost(cur.rows[cur.active].def);
}

/** Hover preview: the placeholder morphs into a ghost of the highlighted node type. */
function setGhost(def) {
  if (!def) { cur.previewId = null; return; }
  if (cur.previewId === def.id) return;
  cur.previewId = def.id;
  const p = cur.placeholder;
  const g = buildGhost(def.id);
  p.textContent = '';
  p.classList.add('has-ghost');
  p.append(g.el);
  const w = g.node.w;
  const hh = Math.max(g.el.offsetHeight, 36);
  setRect(w, hh);
}

// ---------- events ----------
function move(delta) { setActive((cur.active < 0 ? 0 : cur.active) + delta); }

function pick(def) {
  if (!def || !cur) return;
  const { opts } = cur;
  const rect = rectFor(def.w || cur.rect.w, cur.rect.h);
  recordRecent(def.id);
  close(false);
  opts.onPick(def, rect);
}

function close(cancelled) {
  if (!cur) return;
  const c = cur;
  cur = null;
  cancelAnimationFrame(c.inertia);
  unbind(c);
  c.placeholder.remove();
  c.menu.remove();
  store.emit('picker');
  if (cancelled) c.opts.onCancel?.();
}

let handlers = null;
function bind() {
  const c = cur;
  const onInput = () => { c.query = c.input.value; c.active = 0; render(); setActive(0, { scroll: false }); };
  const onKey = (e) => {
    if (!cur) return;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(1); break;
      case 'ArrowUp': e.preventDefault(); move(-1); break;
      case 'PageDown': e.preventDefault(); move(8); break;
      case 'PageUp': e.preventDefault(); move(-8); break;
      case 'Enter': e.preventDefault(); e.stopPropagation(); pick(cur.rows[cur.active]?.def); break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); close(true); break;
      case 'Tab': {
        e.preventDefault();
        const row = cur.rows[cur.active];
        if (row && !cur.query) toggleCollapse(row.sec.id);
        break;
      }
      default: return;
    }
    e.stopPropagation();
  };
  const onDocDown = (e) => {
    if (!cur || cur.menu.contains(e.target)) return;
    const panning = e.button === 1 || document.getElementById('canvas').classList.contains('space');
    if (!panning) { e.preventDefault(); e.stopPropagation(); }
    close(true);
  };
  const onWinKey = (e) => { if (cur && e.key === 'Escape') { e.preventDefault(); close(true); } };
  const onMenuMouseDown = (e) => { if (e.target !== c.input && e.target !== c.showAll) e.preventDefault(); };
  const onListClick = (e) => {
    if (c.suppressClick) { c.suppressClick = false; return; }
    const it = e.target.closest('.pk-item');
    if (it) pick(c.rows.find((r) => r.el === it)?.def);
  };
  const onListOver = (e) => {
    if (c.drag?.moved) return;
    const it = e.target.closest('.pk-item');
    if (!it) return;
    const i = c.rows.findIndex((r) => r.el === it);
    if (i >= 0 && i !== c.active) setActive(i, { scroll: false });
  };
  const onScroll = () => updateRail();
  const onShowAll = () => { c.active = 0; render(); setActive(0, { scroll: false }); c.input.focus(); };

  // click-drag scrolling with inertia (press and drag anywhere on the list)
  const onPtrDown = (e) => {
    if (e.button !== 0) return;
    cancelAnimationFrame(c.inertia);
    c.drag = { y: e.clientY, top: c.list.scrollTop, id: e.pointerId, moved: false, samples: [{ t: performance.now(), y: e.clientY }] };
  };
  const onPtrMove = (e) => {
    const d = c.drag;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) > 4) {
      d.moved = true;
      c.list.setPointerCapture?.(d.id);
      c.list.classList.add('dragging');
    }
    if (d.moved) {
      c.list.scrollTop = d.top - dy;
      d.samples.push({ t: performance.now(), y: e.clientY });
      if (d.samples.length > 6) d.samples.shift();
    }
  };
  const onPtrUp = (e) => {
    const d = c.drag;
    if (!d || e.pointerId !== d.id) return;
    c.drag = null;
    c.list.classList.remove('dragging');
    if (!d.moved) return;
    c.suppressClick = true;
    setTimeout(() => { if (cur === c) c.suppressClick = false; }, 0);
    const a = d.samples[0], b = d.samples[d.samples.length - 1];
    let v = b.t > a.t ? -(b.y - a.y) / (b.t - a.t) : 0; // px per ms (scroll direction)
    if (performance.now() - b.t > 80) v = 0;
    const step = () => {
      if (cur !== c) return;
      c.list.scrollTop += v * 16;
      v *= 0.95;
      if (Math.abs(v) > 0.02) c.inertia = requestAnimationFrame(step);
    };
    if (Math.abs(v) > 0.05) c.inertia = requestAnimationFrame(step);
  };

  c.input.addEventListener('input', onInput);
  c.input.addEventListener('keydown', onKey);
  c.menu.addEventListener('mousedown', onMenuMouseDown);
  c.list.addEventListener('click', onListClick);
  c.list.addEventListener('pointerover', onListOver);
  c.list.addEventListener('scroll', onScroll, { passive: true });
  c.list.addEventListener('pointerdown', onPtrDown);
  c.list.addEventListener('pointermove', onPtrMove);
  c.list.addEventListener('pointerup', onPtrUp);
  c.list.addEventListener('pointercancel', onPtrUp);
  c.showAll.addEventListener('change', onShowAll);
  document.addEventListener('pointerdown', onDocDown, true);
  window.addEventListener('keydown', onWinKey, true);
  window.addEventListener('resize', placeMenu);
  handlers = { onDocDown, onWinKey };
}

function unbind() {
  if (!handlers) return;
  document.removeEventListener('pointerdown', handlers.onDocDown, true);
  window.removeEventListener('keydown', handlers.onWinKey, true);
  window.removeEventListener('resize', placeMenu);
  handlers = null;
}
