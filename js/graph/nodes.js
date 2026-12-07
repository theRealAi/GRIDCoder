// Node creation + DOM rendering. Nodes are absolutely-positioned elements inside the world.
import { store } from '../state/store.js';
import { history } from '../state/history.js';
import { getDef, resolvePorts, CATEGORY_MAP } from '../catalog/index.js';
import { getPorts } from './ports.js';
import { schedule as scheduleEdges } from './edges.js';
import { renderFields } from '../ui/fields.js';
import { h, svgEl, uid, clone, contrastFg, safeUrl, isImageUrl } from '../util.js';

const els = new Map(); // node id -> element
const freshIds = new Set(); // nodes that should play the morph-in animation
let layer, groupLayer;

const RESIZABLE = new Set(['group', 'note', 'image']);
export const isResizable = (def) => RESIZABLE.has(def.shape);

// ---------- model helpers ----------
export function makeNode(typeId, x, y, over = {}) {
  const def = getDef(typeId);
  const data = {};
  for (const f of def.fields) if (f.default !== undefined) data[f.key] = clone(f.default);
  const ports = resolvePorts(def, data);
  const n = Math.max(ports.inputs.length, ports.outputs.length);
  const dims = {
    group: [340, 220], note: [220, 120], image: [200, 130], label: [160, 36],
    pill: [170, 56], diamond: [220, 76],
  }[def.shape] || [200, 0];
  const node = {
    id: uid('n'), type: typeId, x, y,
    w: def.w || dims[0],
    h: dims[1] || Math.max(60, n * 24 + 16),
    title: def.name, color: null, collapsed: false, data, parent: null,
  };
  return Object.assign(node, over);
}

export function nodeRect(n) { return { x: n.x, y: n.y, w: n.w, h: n.h }; }

export function boundsOf(nodes) {
  if (!nodes.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of nodes) {
    x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y);
    x2 = Math.max(x2, n.x + n.w); y2 = Math.max(y2, n.y + n.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function getEl(id) { return els.get(id); }
export function markFresh(id) { freshIds.add(id); }

// ---------- rendering ----------
function structSig(n, def, ports, expanded) {
  const s = store.doc.settings;
  return [
    n.type, n.w, n.collapsed ? 1 : 0, expanded ? 1 : 0, n.color || '', n.icon || '',
    ports.inputs.map((p) => p.id + p.label).join(','), ports.outputs.map((p) => p.id + p.label).join(','),
    s.layout, s.portLabels ? 1 : 0, store.ui.rev, def.name,
    def.shape === 'image' ? n.data.url || '' : '',
  ].join('|');
}

function minHeight(n, ports) {
  const k = Math.max(ports.inputs.length, ports.outputs.length);
  return n.collapsed ? Math.max(36, k * 20 + 8) : Math.max(60, k * 24 + 16);
}

function portEl(n, p, i, count, dir, lr) {
  const f = ((i + 1) / (count + 1)) * 100;
  const label = p.label || '';
  return h('div', {
    class: `port port-${dir} port-${p.type}`,
    'data-node': n.id, 'data-port': p.id, 'data-dir': dir, 'data-type': p.type,
    style: lr ? `top:${f}%` : `left:${f}%`,
    title: `${label || p.id} (${p.type})`,
    role: 'button', 'aria-label': `${dir === 'in' ? 'Input' : 'Output'} ${label || p.id}, ${p.type}`,
  }, h('span', { class: 'dot' }), label ? h('span', { class: 'port-label' }, label) : null);
}

function rebuildInner(el, n, def, ports, expanded) {
  const cfgKey = store.ui.rev + '|' + n.type;
  const keepCfg = expanded && el._cfg && el._cfgKey === cfgKey ? el._cfg : null;
  el.textContent = '';
  el._cfg = null;
  const lr = store.doc.settings.layout !== 'TB';
  const multiOut = ports.outputs.length > 1;
  const keepClasses = ['selected', 'morph-in', 'ghost'].filter((c) => el.classList.contains(c)).map((c) => ' ' + c).join('');
  el.className = `node cat-${def.category} shape-${def.shape}` + keepClasses +
    (n.collapsed ? ' collapsed' : '') + (expanded ? ' expanded' : '') +
    (multiOut ? ' multi-out' : '') + (store.doc.settings.portLabels ? ' show-labels' : '') +
    (n.color ? ' custom-color' : '') + (lr ? '' : ' tb') + (def.add ? ' has-add' : '');
  if (n.color) {
    el.style.setProperty('--cat', n.color);
    el.style.setProperty('--on-cat', contrastFg(n.color));
  } else {
    el.style.removeProperty('--cat');
    el.style.removeProperty('--on-cat');
  }
  const icon = h('span', { class: 'node-icon', 'aria-hidden': 'true' }, n.icon || def.icon);
  const title = h('div', { class: 'node-title', spellcheck: 'false' });
  el._title = title;
  el._sub = null;

  switch (def.shape) {
    case 'group': {
      const toggle = h('button', { type: 'button', class: 'group-toggle', title: 'Collapse / expand group', 'aria-label': 'Collapse or expand group' }, n.collapsed ? '\u25B8' : '\u25BE');
      el.append(h('div', { class: 'node-head' }, icon, title, toggle));
      if (!n.collapsed) el.append(h('div', { class: 'resize', 'data-node': n.id, title: 'Resize' }));
      break;
    }
    case 'note': {
      const ta = h('textarea', { class: 'note-text', placeholder: 'Write a note\u2026', spellcheck: 'false', 'aria-label': 'Note text' });
      ta.value = n.data.text || '';
      ta.addEventListener('input', () => { n.data.text = ta.value; history.dataChanged(n.id); });
      ta.addEventListener('change', () => history.commit());
      ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') ta.blur(); });
      el.append(h('div', { class: 'node-head' }, icon, title), ta, h('div', { class: 'resize', 'data-node': n.id, title: 'Resize' }));
      break;
    }
    case 'label':
      el.append(h('div', { class: 'node-head' }, title));
      break;
    case 'image': {
      const url = safeUrl(n.data.url);
      let media;
      if (url && isImageUrl(url)) media = h('img', { src: url, alt: n.title || 'image', draggable: 'false', referrerpolicy: 'no-referrer' });
      else if (url) media = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url);
      else media = h('span', { class: 'image-empty' }, 'Add a URL in the inspector (double-click)');
      el.append(h('div', { class: 'node-head' }, icon, title), h('div', { class: 'image-body' }, media), h('div', { class: 'resize', 'data-node': n.id, title: 'Resize' }));
      break;
    }
    default: {
      if (def.shape === 'diamond') {
        el.append(svgEl('svg', { class: 'shape-bg', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
          svgEl('path', { d: 'M12 0 H88 L100 50 L88 100 H12 L0 50 Z', 'vector-effect': 'non-scaling-stroke' })));
      }
      el.append(h('div', { class: 'node-head' }, icon, title));
      el._sub = h('div', { class: 'node-sub' });
      el.append(el._sub);
      if (expanded && def.fields.length) {
        let cfg = keepCfg;
        if (!cfg) {
          cfg = h('div', { class: 'node-config' });
          renderFields(n, def, cfg);
        }
        el._cfg = cfg;
        el._cfgKey = cfgKey;
        el.append(cfg);
      }
      ports.inputs.forEach((p, i) => el.append(portEl(n, p, i, ports.inputs.length, 'in', lr)));
      ports.outputs.forEach((p, i) => el.append(portEl(n, p, i, ports.outputs.length, 'out', lr)));
      if (def.add) {
        const b = h('button', { type: 'button', class: `port-add side-${def.addSide}`, title: 'Add a port', 'aria-label': 'Add a port' }, '+');
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          def.add(n.data);
          store.emit('doc');
          history.commit();
        });
        el.append(b);
      }
    }
  }
}

/** Extension points: `built(el, node)` runs after a node's DOM is (re)built, so overlays can re-attach. */
export const nodeHooks = { built: [], openSubflow: null };

function update(el, n, { ghost = false } = {}) {
  const def = getDef(n.type);
  const ports = getPorts(n);
  const expanded = !ghost && store.ui.expanded.has(n.id);
  const sig = structSig(n, def, ports, expanded);
  if (el._sig !== sig) {
    el._sig = sig;
    rebuildInner(el, n, def, ports, expanded);
    if (!ghost) for (const f of nodeHooks.built) f(el, n);
  }
  // text parts (cheap; skipped while the title is being edited)
  const titleText = n.title ?? def.name;
  if (el._title && !el._editing && el._title.textContent !== titleText) el._title.textContent = titleText;
  if (el._sub) {
    const s = def.summary ? def.summary(n.data || {}) : '';
    if (el._sub.textContent !== s) el._sub.textContent = s;
    el._sub.hidden = !s;
  }
  const aria = `${def.name} node, ${titleText}, ${ports.inputs.length} input${ports.inputs.length === 1 ? '' : 's'}, ${ports.outputs.length} output${ports.outputs.length === 1 ? '' : 's'}`;
  if (el._aria !== aria) { el._aria = aria; el.setAttribute('aria-label', aria); }

  el.style.width = n.w + 'px';
  if (isResizable(def)) {
    el.style.height = def.shape === 'group' && n.collapsed ? '' : n.h + 'px';
    el.style.minHeight = '';
  } else {
    el.style.height = '';
    el.style.minHeight = minHeight(n, ports) + 'px';
  }
  if (!ghost) {
    el.style.transform = `translate(${n.x}px, ${n.y}px)`;
    el.style.display = store.isHidden(n) ? 'none' : '';
  }
}

function createEl(n) {
  const def = getDef(n.type);
  const el = h('div', { class: 'node', tabindex: '0', role: 'group', 'data-id': n.id });
  el.dataset.type = n.type;
  (def.shape === 'group' ? groupLayer : layer).append(el);
  return el;
}

/** Render a standalone, non-interactive preview of a node type (used by the picker). */
export function buildGhost(typeId) {
  const n = makeNode(typeId, 0, 0);
  n.id = 'ghost';
  const el = h('div', { class: 'node ghost', 'aria-hidden': 'true' });
  update(el, n, { ghost: true });
  el.querySelectorAll('[tabindex]').forEach((x) => x.removeAttribute('tabindex'));
  return { el, node: n };
}

export function sync() {
  const nodes = store.doc.nodes;
  const seen = new Set();
  for (const n of nodes) {
    seen.add(n.id);
    let el = els.get(n.id);
    if (!el) {
      el = createEl(n);
      els.set(n.id, el);
      if (freshIds.has(n.id)) {
        el.classList.add('morph-in');
        el.addEventListener('animationend', () => el.classList.remove('morph-in'), { once: true });
        freshIds.delete(n.id);
      }
    }
    update(el, n);
    if (store.sel.nodes.has(n.id) !== el.classList.contains('selected')) el.classList.toggle('selected', store.sel.nodes.has(n.id));
  }
  for (const [id, el] of els) {
    if (!seen.has(id)) { el.remove(); els.delete(id); }
  }
  measure();
  scheduleEdges();
}

/** Copy real rendered heights back into the model so wires attach exactly. */
export function measure(ids = null) {
  let changed = false;
  const list = ids ? ids.map((id) => store.node(id)).filter(Boolean) : store.doc.nodes;
  for (const n of list) {
    const el = els.get(n.id);
    if (!el || el.style.display === 'none') continue;
    const def = getDef(n.type);
    if (isResizable(def)) continue;
    const hgt = el.offsetHeight;
    if (hgt && Math.abs(hgt - n.h) > 0.5) { n.h = Math.round(hgt * 10) / 10; changed = true; }
  }
  return changed;
}

export function applySelection() {
  for (const [id, el] of els) el.classList.toggle('selected', store.sel.nodes.has(id));
}

/** Cheap in-place move/resize used while dragging. */
export function moveEl(n) {
  const el = els.get(n.id);
  if (!el) return;
  el.style.transform = `translate(${n.x}px, ${n.y}px)`;
  const def = getDef(n.type);
  if (isResizable(def)) {
    el.style.width = n.w + 'px';
    if (!(def.shape === 'group' && n.collapsed)) el.style.height = n.h + 'px';
  }
}

export function toggleExpand(id) {
  if (store.ui.expanded.has(id)) store.ui.expanded.delete(id); else store.ui.expanded.add(id);
  store.emit('doc');
}

// ---------- title editing ----------
export function editTitle(id, { selectAll = true } = {}) {
  const el = els.get(id);
  const n = store.node(id);
  if (!el || !n || !el._title) return;
  const t = el._title;
  const def = getDef(n.type);
  const original = n.title ?? def.name;
  el._editing = true;
  try { t.contentEditable = 'plaintext-only'; } catch { /* fallback below */ }
  if (t.contentEditable !== 'plaintext-only') t.contentEditable = 'true';
  t.classList.add('editing');
  t.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(t);
  if (!selectAll) range.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);

  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    t.removeEventListener('keydown', onKey);
    t.removeEventListener('blur', onBlur);
    t.removeEventListener('paste', onPaste);
    t.contentEditable = 'false';
    t.classList.remove('editing');
    el._editing = false;
    getSelection().removeAllRanges();
    const text = t.textContent.replace(/\s+/g, ' ').trim();
    if (commit && text && text !== original) n.title = text;
    t.textContent = n.title ?? def.name;
    store.emit('node', id);
    history.commit();
    el.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    e.stopPropagation();
  };
  const onBlur = () => finish(true);
  const onPaste = (e) => {
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text').replace(/\s+/g, ' '));
  };
  t.addEventListener('keydown', onKey);
  t.addEventListener('blur', onBlur);
  t.addEventListener('paste', onPaste);
}

// ---------- init ----------
export function initNodes(nodesLayer, groupsLayer) {
  layer = nodesLayer;
  groupLayer = groupsLayer;
  store.on('doc', sync);
  store.on('settings', sync);
  store.on('sel', applySelection);
  store.on('node', (id) => {
    const n = store.node(id);
    const el = els.get(id);
    if (!n || !el) return;
    update(el, n);
    if (measure([id])) scheduleEdges();
    scheduleEdges();
  });

  const onDbl = (e) => {
    const nodeEl = e.target.closest('.node');
    if (!nodeEl) return;
    const id = nodeEl.dataset.id;
    const n = store.node(id);
    if (!n) return;
    if (e.target.closest('input, textarea, select, button, a, .node-config, .port')) return;
    const def = getDef(n.type);
    if (e.target.closest('.node-title, .node-icon') || def.shape === 'label') { e.preventDefault(); editTitle(id); return; }
    if (n.type === 'flow.subflow' && nodeHooks.openSubflow) { e.preventDefault(); nodeHooks.openSubflow(id); return; }
    if (def.fields.length && !['note'].includes(def.shape)) {
      if (def.shape === 'image') { store.selectNodes([id]); document.querySelector('#inspector input')?.focus(); return; }
      toggleExpand(id);
    }
  };
  const onClick = (e) => {
    const t = e.target.closest('.group-toggle');
    if (!t) return;
    const n = store.node(t.closest('.node').dataset.id);
    if (!n) return;
    n.collapsed = !n.collapsed;
    store.emit('doc');
    history.commit();
  };
  const onFocus = (e) => {
    const nodeEl = e.target.closest?.('.node');
    if (!nodeEl || nodeEl.classList.contains('ghost')) return;
    if (!store.sel.nodes.has(nodeEl.dataset.id)) store.selectNodes([nodeEl.dataset.id]);
  };
  for (const l of [layer, groupLayer]) {
    l.addEventListener('dblclick', onDbl);
    l.addEventListener('click', onClick);
    l.addEventListener('focusin', onFocus);
  }
}

export { CATEGORY_MAP };
