// Floating mini-inspector: appears above a single selected node (colour, icon, notes, node fields).
import { store } from '../state/store.js';
import { history } from '../state/history.js';
import { getDef, CATEGORIES } from '../catalog/index.js';
import { getEl } from '../graph/nodes.js';
import { renderFields } from './fields.js';
import { h, clamp } from '../util.js';

const ICONS = ['', '\u2605', '\u2691', '\u2714', '\u2716', '\u26A0', '\u260E', '\u2709', '\u2302', '\u2699', '\u2601', '\u2726', '$', '#', '?', '!'];
let el, canvas, raf = 0;

function single() {
  if (store.sel.nodes.size !== 1 || store.sel.edges.size) return null;
  return store.node([...store.sel.nodes][0]) || null;
}

function keyOf(n) { return [n.id, n.type, store.ui.rev, n.color || '', n.icon || ''].join('|'); }

function build(n) {
  const def = getDef(n.type);
  el._key = keyOf(n);
  el.textContent = '';

  const head = h('div', { class: 'ins-head' },
    h('span', { class: 'node-icon', style: `--cat: var(--c-${def.category})` }, n.icon || def.icon),
    h('span', { class: 'ins-title' }, def.name));
  el.append(head);

  // colour swatches
  const sw = h('div', { class: 'ins-swatches', role: 'group', 'aria-label': 'Node colour' });
  const mk = (color, label) => {
    const b = h('button', {
      type: 'button', class: 'swatch' + ((n.color || null) === color ? ' on' : ''), title: label, 'aria-label': label,
      'aria-pressed': String((n.color || null) === color),
      style: color ? `background:${color}` : '',
    }, color ? '' : '\u2205');
    b.addEventListener('click', () => { n.color = color; store.emit('doc'); history.commit(); });
    return b;
  };
  sw.append(mk(null, 'Default colour'));
  for (const c of CATEGORIES) sw.append(mk(c.color, c.name));
  el.append(h('div', { class: 'field' }, h('label', {}, 'Colour'), sw));

  // icon
  if (def.shape !== 'label') {
    const sel = h('select', { 'aria-label': 'Icon' }, ICONS.map((i) => h('option', { value: i }, i || '(default)')));
    sel.value = n.icon || '';
    sel.addEventListener('change', () => { n.icon = sel.value || undefined; if (!n.icon) delete n.icon; store.emit('doc'); history.commit(); });
    el.append(h('div', { class: 'field' }, h('label', {}, 'Icon'), sel));
  }

  // node-specific fields (notes edit their text inline)
  if (def.fields.length && def.shape !== 'note') {
    const box = h('div', { class: 'ins-fields' });
    renderFields(n, def, box);
    el.append(box);
  }

  // notes
  const ta = h('textarea', { rows: 2, placeholder: 'Notes for this node\u2026', spellcheck: 'false', 'aria-label': 'Notes' });
  ta.value = n.notes || '';
  ta.addEventListener('input', () => { n.notes = ta.value; if (!n.notes) delete n.notes; history.dataChanged(n.id); });
  ta.addEventListener('change', () => history.commit());
  ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ta.blur(); e.stopPropagation(); } });
  el.append(h('div', { class: 'field' }, h('label', {}, 'Notes'), ta));
}

function place() {
  raf = 0;
  const n = single();
  if (!n || store.isHidden(n) || document.querySelector('.picker')) { el.hidden = true; return; }
  const ne = getEl(n.id);
  if (!ne) { el.hidden = true; return; }
  el.hidden = false;
  const r = ne.getBoundingClientRect();
  const cr = canvas.getBoundingClientRect();
  const w = el.offsetWidth, hh = el.offsetHeight;
  let top = r.top - cr.top - hh - 12;
  if (top < 8) top = r.bottom - cr.top + 12;
  top = clamp(top, 8, Math.max(8, cr.height - hh - 8));
  const left = clamp(r.left - cr.left + r.width / 2 - w / 2, 8, Math.max(8, cr.width - w - 8));
  el.style.left = left + 'px';
  el.style.top = top + 'px';
}

function schedule() { if (!raf) raf = requestAnimationFrame(place); }

function refresh() {
  const n = single();
  if (!n) { el.hidden = true; el._key = ''; return; }
  if (el._key !== keyOf(n)) {
    // never rebuild under the user's cursor while typing in the inspector
    if (!(el.contains(document.activeElement) && el._key.startsWith(n.id + '|') && el._key.split('|')[2] === String(store.ui.rev))) build(n);
  }
  schedule();
}

export function initInspector(inspectorEl, canvasEl) {
  el = inspectorEl;
  canvas = canvasEl;
  el._key = '';
  store.on('sel', refresh);
  store.on('doc', refresh);
  store.on('node', schedule);
  store.on('picker', schedule);
  store.on('view', schedule);
  window.addEventListener('resize', schedule);
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
}
