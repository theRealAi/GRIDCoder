// Validation hints UI: small badges on nodes and a counter chip next to the zoom controls.
// Never modal. Toggle with View > Show hints; F8 jumps to the next hint.
import { store } from '../state/store.js';
import { prefs } from '../state/prefs.js';
import { validateFlow, groupHints } from '../graph/validate.js';
import { getEl, nodeHooks } from '../graph/nodes.js';
import { viewport } from '../canvas/viewport.js';
import { toast } from './toast.js';
import { h } from '../util.js';

let hints = [];
let byId = new Map();
let timer = 0;
let chip = null;
let cursor = -1;

/** Hints for the flow on screen (empty when hints are switched off). */
export const currentHints = () => hints;

function badge(el, id) {
  el.querySelector(':scope > .hint-badge')?.remove();
  const list = byId.get(id);
  if (!list || !list.length) return;
  const level = list.some((x) => x.level === 'warn') ? 'warn' : 'info';
  const text = list.map((x) => x.msg).join('\n');
  el.append(h('span', { class: `hint-badge level-${level}`, title: text, role: 'img', 'aria-label': `${list.length} hint${list.length === 1 ? '' : 's'}: ${text}` }, level === 'warn' ? '!' : 'i'));
}

function paint() {
  for (const el of document.querySelectorAll('#nodes .node, #groups .node')) {
    const id = el.dataset.id;
    if (byId.has(id) || el.querySelector(':scope > .hint-badge')) badge(el, id);
  }
  if (!chip) return;
  const warn = hints.filter((x) => x.level === 'warn').length;
  const total = hints.length;
  chip.hidden = !total;
  if (!total) return;
  chip.dataset.level = warn ? 'warn' : 'info';
  chip.textContent = `${warn ? '\u26A0' : '\u24D8'} ${total}`;
  chip.title = `${total} hint${total === 1 ? '' : 's'} (${warn} warning${warn === 1 ? '' : 's'}). Click or press F8 to review them one by one.`;
}

function compute() {
  timer = 0;
  if (!prefs.get('hints')) { hints = []; byId = new Map(); } else {
    hints = validateFlow(store.doc, { isHidden: (n) => store.isHidden(n) });
    // warnings first, then by position so cycling feels spatial
    hints.sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1));
    byId = groupHints(hints);
  }
  cursor = -1;
  paint();
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(compute, 220);
}

/** Select the next hinted node and explain the hint. */
export function nextHint() {
  if (!prefs.get('hints')) { toast('Hints are switched off. Turn them on in View \u2192 Show hints.'); return; }
  if (!hints.length) { toast('No hints. This flow looks consistent.', { timeout: 2000 }); return; }
  cursor = (cursor + 1) % hints.length;
  const hint = hints[cursor];
  const n = hint.id ? store.node(hint.id) : null;
  if (n) {
    store.selectNodes([n.id]);
    viewport.centerOn(n.x + n.w / 2, n.y + n.h / 2);
  }
  toast(`${cursor + 1}/${hints.length}  ${hint.msg}`, { timeout: 4500, kind: hint.level === 'warn' ? 'warn' : 'info' });
}

export function initHints() {
  chip = document.getElementById('hint-chip');
  chip?.addEventListener('click', nextHint);
  nodeHooks.built.push((el, n) => { if (byId.has(n.id)) badge(el, n.id); });
  store.on('doc', schedule);
  prefs.on((k) => { if (k === 'hints') schedule(); });
  schedule();
}
