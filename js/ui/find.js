// Find bar (Ctrl+F): searches titles, types and field values in every flow of the document.
import { store, ROOT_FLOW } from '../state/store.js';
import { getDef } from '../catalog/index.js';
import { getEl, nodeHooks } from '../graph/nodes.js';
import { viewport } from '../canvas/viewport.js';
import { openFlow } from '../state/flows.js';
import { h } from '../util.js';

let box = null;
let input = null;
let list = null;
let countEl = null;
let results = []; // [{ flowId, flowName, node, label, snippet }]
let cur = -1;
let open = false;
let navigated = false; // false until the first jump after typing, so Enter lands on result 1

function haystack(n) {
  const def = getDef(n.type);
  const parts = [n.title || '', def.name || '', n.type];
  const collect = (v) => {
    if (v == null) return;
    if (Array.isArray(v)) v.forEach(collect);
    else if (typeof v === 'object') Object.values(v).forEach(collect);
    else parts.push(String(v));
  };
  collect(n.data);
  return parts;
}

function snippetFor(n, words) {
  const def = getDef(n.type);
  const sum = def.summary ? def.summary(n.data || {}) : '';
  const hit = haystack(n).slice(3).find((p) => words.every((w) => p.toLowerCase().includes(w)) || words.some((w) => p.toLowerCase().includes(w)));
  return String(sum || hit || def.name || '').replace(/\s+/g, ' ').slice(0, 70);
}

/** Pure search over every flow. */
export function findNodes(query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const f of store.allFlows()) {
    for (const n of f.nodes) {
      const def = getDef(n.type);
      if (def.shape === 'group' && !n.title) continue;
      const text = haystack(n).join('\n').toLowerCase();
      if (words.every((w) => text.includes(w))) {
        out.push({ flowId: f.id, flowName: f.name, node: n, label: n.title || def.name, snippet: snippetFor(n, words) });
      }
    }
  }
  return out;
}

function paint() {
  const active = open && results.length > 0;
  const hit = new Set(results.filter((r) => r.flowId === store.ui.flowId).map((r) => r.node.id));
  const curId = cur >= 0 ? results[cur]?.node.id : null;
  for (const n of store.doc.nodes) {
    const el = getEl(n.id);
    if (!el) continue;
    el.classList.toggle('dim', active && !hit.has(n.id));
    el.classList.toggle('found', active && n.id === curId);
  }
}

function clearPaint() {
  for (const n of store.doc.nodes) getEl(n.id)?.classList.remove('dim', 'found');
}

function renderList() {
  list.replaceChildren();
  results.forEach((r, i) => {
    const showFlow = store.subflows().length > 0;
    list.append(h('button', { type: 'button', class: 'find-item' + (i === cur ? ' on' : ''), onclick: () => go(i) },
      h('span', { class: 'find-title' }, r.label),
      h('span', { class: 'find-snip' }, r.snippet),
      showFlow ? h('span', { class: 'find-flow' }, r.flowId === ROOT_FLOW ? 'Main' : r.flowName) : null));
  });
  list.hidden = results.length === 0;
  const q = input.value.trim();
  countEl.textContent = !q ? '' : results.length ? `${cur + 1} / ${results.length}` : 'No results';
  countEl.classList.toggle('none', !!q && !results.length);
  list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

function run(keepIndex = false) {
  const prev = keepIndex && cur >= 0 ? results[cur]?.node.id : null;
  results = findNodes(input.value);
  cur = results.length ? Math.max(0, results.findIndex((r) => r.node.id === prev)) : -1;
  renderList();
  paint();
}

function go(i) {
  if (!results.length) return;
  navigated = true;
  cur = (i + results.length) % results.length;
  const r = results[cur];
  if (r.flowId !== store.ui.flowId) {
    openFlow(r.flowId, { trail: r.flowId === ROOT_FLOW ? [ROOT_FLOW] : [ROOT_FLOW, r.flowId] });
  }
  const n = store.node(r.node.id);
  if (n) {
    store.selectNodes([n.id]);
    viewport.centerOn(n.x + n.w / 2, n.y + n.h / 2);
  }
  renderList();
  paint();
}

export function closeFind() {
  if (!open) return;
  open = false;
  box.hidden = true;
  results = [];
  cur = -1;
  clearPaint();
  document.getElementById('canvas')?.focus({ preventScroll: true });
}

export function openFind() {
  if (!box) build();
  open = true;
  box.hidden = false;
  const sel = window.getSelection?.()?.toString?.() || '';
  if (sel && sel.length < 60 && !sel.includes('\n')) input.value = sel;
  input.focus();
  input.select();
  navigated = false;
  run();
}

function build() {
  input = h('input', { type: 'text', class: 'find-input', placeholder: 'Find nodes in all flows\u2026', 'aria-label': 'Find nodes', autocomplete: 'off', spellcheck: 'false' });
  countEl = h('span', { class: 'find-count' });
  list = h('div', { class: 'find-list', hidden: true });
  box = h('div', { id: 'find', class: 'ui-float', role: 'search', hidden: true },
    h('div', { class: 'find-row' },
      input, countEl,
      h('button', { type: 'button', class: 'find-btn', title: 'Previous (Shift+Enter)', 'aria-label': 'Previous result', onclick: () => go(cur - 1) }, '\u2191'),
      h('button', { type: 'button', class: 'find-btn', title: 'Next (Enter)', 'aria-label': 'Next result', onclick: () => go(cur + 1) }, '\u2193'),
      h('button', { type: 'button', class: 'find-btn', title: 'Close (Esc)', 'aria-label': 'Close find', onclick: closeFind }, '\u00D7')),
    list);
  document.getElementById('canvas').append(box);
  input.addEventListener('input', () => { navigated = false; run(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(!navigated ? Math.max(cur, 0) : e.shiftKey ? cur - 1 : cur + 1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(cur + (e.key === 'ArrowDown' ? 1 : -1)); }
  });
}

let raf = 0;
export function initFind() {
  nodeHooks.built.push((el, n) => {
    if (!open || !results.length) return;
    const mine = results.some((r) => r.node.id === n.id);
    if (!mine) el.classList.add('dim');
    else if (results[cur]?.node.id === n.id) el.classList.add('found');
  });
  store.on('doc', () => {
    if (!open) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => run(true));
  });
}
