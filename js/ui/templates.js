// Template gallery: browse starter diagrams, insert one into the canvas or start a new diagram from it.
import { store } from '../state/store.js';
import { history } from '../state/history.js';
import { viewport } from '../canvas/viewport.js';
import { TEMPLATES, TEMPLATE_GROUPS, buildTemplate } from '../catalog/templates.js';
import { getDef } from '../catalog/index.js';
import { insertGraph, fitView } from '../state/actions.js';
import { newDocument } from '../state/persistence.js';
import { dialog, toast } from './toast.js';
import { h, svgEl } from '../util.js';

const catColor = (type) => `var(--c-${getDef(type).category})`;

/** Tiny schematic preview (coloured boxes + wires) of a built graph. */
function preview(graph) {
  const nodes = graph.nodes;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of nodes) { x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + n.w); y2 = Math.max(y2, n.y + n.h); }
  const pad = 30;
  const svg = svgEl('svg', { class: 'tpl-svg', viewBox: `${x1 - pad} ${y1 - pad} ${x2 - x1 + pad * 2} ${y2 - y1 + pad * 2}`, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const e of graph.edges) {
    const a = byId.get(e.from.node), b = byId.get(e.to.node);
    const p = { x: a.x + a.w, y: a.y + a.h / 2 }, q = { x: b.x, y: b.y + b.h / 2 };
    const dx = Math.max(40, Math.abs(q.x - p.x) / 2);
    svg.append(svgEl('path', { d: `M${p.x} ${p.y} C${p.x + dx} ${p.y} ${q.x - dx} ${q.y} ${q.x} ${q.y}`, class: 'tpl-wire', fill: 'none' }));
  }
  for (const n of nodes) {
    const def = getDef(n.type);
    if (def.category === 'notes') {
      svg.append(svgEl('rect', { x: n.x, y: n.y, width: n.w, height: n.h, rx: 10, class: 'tpl-note' }));
      continue;
    }
    svg.append(svgEl('rect', { x: n.x, y: n.y, width: n.w, height: n.h, rx: def.shape === 'pill' ? n.h / 2 : 10, class: 'tpl-node' }));
    svg.append(svgEl('rect', { x: n.x, y: n.y + 6, width: 9, height: n.h - 12, rx: 4, fill: n.color || catColor(n.type) }));
    svg.append(svgEl('rect', { x: n.x + 28, y: n.y + n.h / 2 - 7, width: n.w * 0.55, height: 14, rx: 7, class: 'tpl-text' }));
  }
  return svg;
}

/**
 * Open the gallery. mode 'insert' adds the template at `at` (world coords, default: view centre);
 * mode 'new' starts a new diagram from it.
 */
export async function openTemplates({ mode = 'insert', at = null } = {}) {
  const built = TEMPLATES.map((t) => ({ t, ...buildTemplate(t) }));
  let group = 'All';
  let query = '';
  let sel = 0;
  let api;

  const grid = h('div', { class: 'tpl-grid', role: 'listbox', 'aria-label': 'Templates' });
  const detail = h('div', { class: 'tpl-detail' });
  const search = h('input', { type: 'search', class: 'fd-search', placeholder: 'Search templates\u2026', 'aria-label': 'Search templates', autocomplete: 'off' });
  const chips = h('div', { class: 'seg tpl-chips', role: 'tablist' });

  const visible = () => {
    const q = query.trim().toLowerCase();
    return built.filter((b) => (group === 'All' || b.t.group === group) && (!q || (b.t.name + ' ' + b.t.desc + ' ' + b.t.group).toLowerCase().includes(q)));
  };

  function render() {
    chips.textContent = '';
    for (const g of TEMPLATE_GROUPS) {
      chips.append(h('button', { type: 'button', class: 'seg-btn' + (g === group ? ' on' : ''), role: 'tab', 'aria-selected': String(g === group), onclick: () => { group = g; sel = 0; render(); } }, g));
    }
    const list = visible();
    sel = Math.min(sel, Math.max(0, list.length - 1));
    grid.textContent = '';
    if (!list.length) grid.append(h('div', { class: 'fd-empty' }, 'No templates match.'));
    list.forEach((b, i) => {
      const card = h('div', {
        class: 'tpl-card' + (i === sel ? ' sel' : ''), role: 'option', 'aria-selected': String(i === sel), tabindex: '-1',
        onclick: () => { sel = i; render(); },
        ondblclick: () => { sel = i; api.close('use'); },
      },
      h('div', { class: 'tpl-thumb' }, preview(b.graph)),
      h('div', { class: 'tpl-name' }, b.t.name),
      h('div', { class: 'tpl-meta' }, `${b.t.group} \u00B7 ${b.graph.nodes.filter((n) => getDef(n.type).category !== 'notes').length} nodes`));
      grid.append(card);
    });
    const cur = list[sel];
    detail.textContent = cur ? cur.t.desc : '';
    grid.querySelector('.tpl-card.sel')?.scrollIntoView({ block: 'nearest' });
    if (api) api.buttons[1].disabled = !cur;
  }

  search.addEventListener('input', () => { query = search.value; sel = 0; render(); });
  search.addEventListener('keydown', (e) => {
    const n = visible().length;
    const cols = 3;
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (move) { e.preventDefault(); sel = Math.max(0, Math.min(n - 1, sel + move)); render(); }
  });

  const body = (a) => {
    api = a;
    queueMicrotask(() => { render(); search.focus(); });
    return h('div', { class: 'tpl' }, h('div', { class: 'fd-bar' }, chips, search), grid, detail);
  };

  const v = await dialog({
    title: mode === 'new' ? 'New from template' : 'Insert template',
    width: 760,
    cls: 'dlg-tpl',
    body,
    buttons: [{ label: 'Cancel', value: null }, { label: mode === 'new' ? 'Create diagram' : 'Insert', value: 'use', primary: true }],
  });
  if (v !== 'use') return false;
  const pick = visible()[sel];
  if (!pick) return false;
  if (pick.problems.length) console.warn('template problems', pick.t.id, pick.problems);

  if (mode === 'new') {
    if (!(await newDocument())) return false;
    const r = viewport.rect();
    const c = viewport.toWorld(r.left + r.width / 2, r.top + r.height / 2);
    insertGraph(pick.graph, c.x, c.y);
    store.doc.meta.title = pick.t.name;
    store.emit('meta');
    store.clearSelection();
    fitView();
    history.reset();
    store.setDirty(true);
    toast(`Started from \u201C${pick.t.name}\u201D`, { timeout: 1800 });
    return true;
  }
  let p = at;
  if (!p) {
    const r = viewport.rect();
    p = viewport.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }
  insertGraph(pick.graph, p.x, p.y);
  return true;
}
