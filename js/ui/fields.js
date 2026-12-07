// Config-field rendering shared by the inline config panel and the floating inspector.
import { store } from '../state/store.js';
import { history } from '../state/history.js';
import { h } from '../util.js';

let uidn = 0;

function getVal(node, f) {
  const v = node.data[f.key];
  return v === undefined ? f.default : v;
}

function setCtl(el, f, val) {
  if (f.type === 'checkbox') el.checked = !!val;
  else if (f.type === 'list') el.value = Array.isArray(val) ? val.join('\n') : '';
  else el.value = val == null ? '' : val;
}

function readCtl(el, f) {
  if (f.type === 'checkbox') return el.checked;
  if (f.type === 'number') return el.value === '' ? '' : +el.value;
  if (f.type === 'list') return el.value.split('\n').map((s) => s.replace(/\r/g, '')).filter((s, i, a) => s !== '' || i < a.length - 1);
  return el.value;
}

function row(node, f) {
  const id = `fld_${++uidn}`;
  const val = getVal(node, f);
  let ctl;
  if (f.type === 'select') {
    ctl = h('select', { id }, f.options.map((o) => h('option', { value: o }, o)));
  } else if (f.type === 'textarea' || f.type === 'code' || f.type === 'list') {
    ctl = h('textarea', {
      id, rows: f.type === 'list' ? 4 : 3, spellcheck: 'false', placeholder: f.placeholder || '',
      class: f.type === 'code' ? 'mono' : '',
    });
  } else if (f.type === 'checkbox') {
    ctl = h('input', { id, type: 'checkbox' });
  } else {
    ctl = h('input', {
      id, type: f.type === 'number' ? 'number' : 'text', placeholder: f.placeholder || '', autocomplete: 'off',
      min: f.min, max: f.max, spellcheck: 'false',
    });
  }
  ctl.dataset.key = f.key;
  setCtl(ctl, f, val);

  const discrete = f.type === 'select' || f.type === 'checkbox';
  ctl.addEventListener(discrete ? 'change' : 'input', () => {
    node.data[f.key] = readCtl(ctl, f);
    history.dataChanged(node.id);
    refreshFieldValues(node.id, ctl);
    if (discrete) history.commit();
  });
  if (!discrete) ctl.addEventListener('change', () => history.commit());
  ctl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { ctl.blur(); e.stopPropagation(); }
    if (e.key === 'Enter' && !(f.type === 'textarea' || f.type === 'code' || f.type === 'list')) ctl.blur();
  });

  const label = h('label', { for: id }, f.label || f.key);
  return h('div', { class: 'field field-' + f.type }, f.type === 'checkbox' ? [ctl, label] : [label, ctl]);
}

export function renderFields(node, def, container) {
  container.textContent = '';
  container.dataset.fnode = node.id;
  for (const f of def.fields) container.append(row(node, f));
  return container;
}

/** Keep every visible copy of a node's fields (inline + inspector) in sync. */
export function refreshFieldValues(nodeId, except = null) {
  const node = store.node(nodeId);
  if (!node) return;
  document.querySelectorAll(`[data-fnode="${CSS.escape(nodeId)}"] [data-key]`).forEach((el) => {
    if (el === except || el === document.activeElement) return;
    const key = el.dataset.key;
    const type = el.tagName === 'SELECT' ? 'select' : el.type === 'checkbox' ? 'checkbox' : el.dataset.list != null ? 'list' : 'text';
    const v = node.data[key];
    if (type === 'checkbox') el.checked = !!v;
    else if (Array.isArray(v)) el.value = v.join('\n');
    else if (v !== undefined) el.value = v == null ? '' : v;
  });
}
