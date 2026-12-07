// In-app user guide: searchable, with a table of contents. Content lives in helpcontent.js.
import { GUIDE } from './helpcontent.js';
import { dialog } from './toast.js';
import { CATEGORIES, NODE_TYPES } from '../catalog/index.js';
import { TEMPLATES } from '../catalog/templates.js';
import { keyboardRows, GESTURES } from './appdialogs.js';
import { h } from '../util.js';

// ---------- inline markup: **bold**, `code`, [[Key]] ----------
const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[\[[^\]]+\]\])/g;
function inline(text) {
  return String(text).split(INLINE).filter((s) => s !== '').map((part) => {
    if (part.startsWith('**')) return h('strong', {}, part.slice(2, -2));
    if (part.startsWith('*') && part.length > 2) return h('em', {}, part.slice(1, -1));
    if (part.startsWith('`')) return h('code', {}, part.slice(1, -1));
    if (part.startsWith('[[')) return h('kbd', {}, part.slice(2, -2));
    return part;
  });
}

// ---------- generated blocks ----------
const PORT_ROWS = [
  ['flow', 'Flow', 'Grey circle', 'The order things happen in: \u201Cthen do this\u201D.', 'Any input'],
  ['data', 'Data', 'Blue square', 'A value being handed over (rows, a token, a parsed body).', 'Any input'],
  ['event', 'Event', 'Orange half-round', 'A trigger such as a click, cron tick or incoming message.', 'Any input'],
  ['error', 'Error', 'Red diamond', 'Something went wrong; routes to error handling.', 'Only inputs marked flow + error'],
  ['any', 'Any', 'Dashed circle', 'Custom nodes and wildcards that adapt to what they connect to.', 'Any input'],
];

function genPorts() {
  return h('table', { class: 'help-table' },
    h('thead', {}, h('tr', {}, ['Type', 'Looks like', 'Meaning', 'Can connect to'].map((t) => h('th', {}, t)))),
    h('tbody', {}, PORT_ROWS.map(([cls, name, look, meaning, to]) => h('tr', {},
      h('td', {}, h('span', { class: `help-glyph g-${cls}`, 'aria-hidden': 'true' }), ' ', h('strong', {}, name)),
      h('td', {}, look), h('td', {}, meaning), h('td', {}, to)))));
}

function genCatalog() {
  const wrap = h('div', { class: 'help-cats' });
  for (const c of CATEGORIES) {
    const types = NODE_TYPES.filter((d) => d.category === c.id);
    if (!types.length) continue;
    wrap.append(h('div', { class: 'help-cat' },
      h('div', { class: 'help-cat-head', style: `--cat:${c.color}` }, h('span', { class: 'help-cat-ico', 'aria-hidden': 'true' }, c.icon), h('strong', {}, c.name), h('span', { class: 'help-cat-n' }, String(types.length))),
      h('ul', {}, types.map((d) => h('li', {}, d.name)))));
  }
  return wrap;
}

function genShortcuts() {
  const t = (rows, head) => h('table', { class: 'help-table help-keys' },
    h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))),
    h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('td', {}, h('kbd', {}, a)), h('td', {}, b)))));
  const g = h('table', { class: 'help-table' },
    h('thead', {}, h('tr', {}, ['Mouse / canvas', 'What happens'].map((x) => h('th', {}, x)))),
    h('tbody', {}, GESTURES.map(([a, b]) => h('tr', {}, h('td', {}, h('strong', {}, a)), h('td', {}, b)))));
  return h('div', {}, h('h4', {}, 'Keyboard'), t(keyboardRows(), ['Keys', 'Action']), h('h4', {}, 'Mouse & gestures'), g);
}

function genTemplates() {
  return h('div', { class: 'help-tpls' }, TEMPLATES.map((t) => h('div', { class: 'help-tpl' },
    h('strong', {}, t.name), h('span', { class: 'help-tag' }, t.group), h('div', {}, t.desc))));
}

const GENERATORS = { ports: genPorts, catalog: genCatalog, shortcuts: genShortcuts, templates: genTemplates };

// ---------- block renderer ----------
function block(b) {
  if (b.p) return h('p', {}, inline(b.p));
  if (b.h) return h('h4', {}, b.h);
  if (b.ul) return h('ul', {}, b.ul.map((x) => h('li', {}, inline(x))));
  if (b.ol) return h('ol', {}, b.ol.map((x) => h('li', {}, inline(x))));
  if (b.tip) return h('div', { class: 'help-callout help-tipbox' }, h('span', { class: 'help-callout-t' }, 'Tip'), h('div', {}, inline(b.tip)));
  if (b.warn) return h('div', { class: 'help-callout help-warnbox' }, h('span', { class: 'help-callout-t' }, 'Note'), h('div', {}, inline(b.warn)));
  if (b.table) {
    const { head, rows } = b.table;
    return h('table', { class: 'help-table' },
      h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', {}, i === 0 ? h('strong', {}, inline(c)) : inline(c)))))));
  }
  if (b.gen) return GENERATORS[b.gen]();
  return null;
}

/** Open the user guide, optionally scrolled to a section id. */
export function openHelp({ section = null } = {}) {
  const secEls = new Map();
  const navBtns = new Map();

  const body = h('div', { class: 'help-body', tabindex: '-1' });
  const nav = h('nav', { class: 'help-nav', 'aria-label': 'Help topics' });
  const search = h('input', { type: 'search', class: 'fd-search help-search', placeholder: 'Search the guide\u2026', 'aria-label': 'Search the guide', autocomplete: 'off' });
  const status = h('div', { class: 'help-status', role: 'status' });

  GUIDE.forEach((s, i) => {
    const el = h('section', { class: 'help-sec', id: `help-${s.id}`, 'aria-labelledby': `help-h-${s.id}` },
      h('h3', { id: `help-h-${s.id}` }, h('span', { class: 'help-num' }, String(i + 1)), s.title),
      s.blocks.map(block));
    el._text = el.textContent.toLowerCase();
    secEls.set(s.id, el);
    body.append(el);
    const b = h('button', { type: 'button', class: 'help-nav-btn', 'data-id': s.id, onclick: () => goTo(s.id) }, s.title);
    navBtns.set(s.id, b);
    nav.append(b);
  });

  function setActive(id) {
    for (const [k, b] of navBtns) b.classList.toggle('on', k === id);
  }
  function goTo(id) {
    const el = secEls.get(id);
    if (!el || el.hidden) return;
    body.scrollTo({ top: el.offsetTop - 8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setActive(id);
  }
  function spy() {
    let cur = null;
    for (const [id, el] of secEls) {
      if (el.hidden) continue;
      if (el.offsetTop - body.scrollTop <= 24) cur = id; else break;
    }
    if (cur) setActive(cur);
  }
  body.addEventListener('scroll', spy, { passive: true });

  function filter() {
    const q = search.value.trim().toLowerCase();
    let n = 0;
    for (const s of GUIDE) {
      const el = secEls.get(s.id);
      const hit = !q || q.split(/\s+/).every((w) => el._text.includes(w));
      el.hidden = !hit;
      navBtns.get(s.id).hidden = !hit;
      if (hit) n++;
    }
    status.textContent = q ? (n ? `${n} matching topic${n === 1 ? '' : 's'}` : 'No topics match.') : '';
    body.scrollTop = 0;
    spy();
  }
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); } });

  const root = h('div', { class: 'help' },
    h('div', { class: 'help-side' }, search, status, nav),
    body);

  const done = dialog({
    title: 'GRIDCoder guide',
    width: 1020,
    cls: 'dlg-help',
    body: () => root,
    buttons: [{ label: 'Close', value: true }],
  });
  queueMicrotask(() => { if (section) goTo(section); else setActive(GUIDE[0].id); });
  return done;
}
