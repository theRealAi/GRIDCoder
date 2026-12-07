// Subflow UI: coloured flow tabs, Flows dropdown switcher, Open button on call nodes, Flows dialog.
import { store, ROOT_FLOW, ROOT_NAME } from '../state/store.js';
import { nodeHooks } from '../graph/nodes.js';
import { history } from '../state/history.js';
import { openFlow, goToFlow, openSubflow, createFlow, renameFlow, deleteFlow, nameProblem, flowCallers, closeFlowTab } from '../state/flows.js';
import { dialog, toast } from './toast.js';
import { h } from '../util.js';

let bar = null;
let drop = null;

export function initFlows() {
  nodeHooks.openSubflow = openSubflow;
  nodeHooks.built.push((el, n) => {
    if (n.type !== 'flow.subflow') return;
    el.append(h('button', {
      type: 'button', class: 'node-open', title: 'Open this subflow in a tab (double-click or Ctrl+Enter)',
      onpointerdown: (e) => e.stopPropagation(),
      onclick: (e) => { e.stopPropagation(); openSubflow(n.id); },
    }, 'Open \u2197'));
  });
  bar = document.getElementById('crumbs');
  if (bar) bar.setAttribute('aria-label', 'Open flows');
  store.on('flow', renderBar);
  store.on('doc', () => { if (bar && !bar.hidden) renderBar(); });
  document.addEventListener('pointerdown', (e) => {
    if (!drop || drop.contains(e.target) || e.target.closest?.('.flow-dd-btn')) return;
    closeDrop();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrop(); });
  renderBar();
}

function closeDrop() {
  if (!drop) return;
  drop.remove();
  drop = null;
  bar?.querySelector('.flow-dd-btn')?.setAttribute('aria-expanded', 'false');
}

function renderBar() {
  if (!bar) return;
  closeDrop();
  const tabs = store.ui.tabs.filter((id) => id === ROOT_FLOW || store.flows.has(id) || id === store.ui.flowId);
  if (tabs.length !== store.ui.tabs.length) store.ui.tabs = tabs.includes(ROOT_FLOW) ? tabs : [ROOT_FLOW, ...tabs];
  const inside = store.ui.flowId !== ROOT_FLOW;
  const any = store.subflows().length > 0;
  const multi = store.ui.tabs.length > 1;
  bar.hidden = !inside && !any && !multi;
  if (bar.hidden) return;
  bar.replaceChildren();

  for (const id of store.ui.tabs) {
    const root = id === ROOT_FLOW;
    const live = id === store.ui.flowId;
    const name = store.flowName(id);
    const tab = h('div', {
      class: `flow-tab${root ? ' root' : ' sub'}${live ? ' live' : ''}`,
      role: 'tab',
      'aria-selected': live ? 'true' : 'false',
      title: root ? 'Main flow' : `Subflow "${name}"`,
    },
      h('button', {
        type: 'button', class: 'flow-tab-btn',
        onclick: () => { if (!live) goToFlow(id); },
      }, name),
      (!root || store.ui.tabs.length > 1) ? h('button', {
        type: 'button', class: 'flow-tab-x', title: 'Close tab', 'aria-label': `Close ${name}`,
        onclick: (e) => { e.stopPropagation(); closeFlowTab(id); },
      }, '\u00d7') : null,
    );
    bar.append(tab);
  }

  bar.append(h('button', {
    type: 'button', class: 'crumb crumb-all flow-dd-btn', title: 'Switch flow',
    'aria-haspopup': 'listbox', 'aria-expanded': 'false',
    onclick: (e) => { e.stopPropagation(); toggleDrop(e.currentTarget); },
  }, '\u2630 Flows'));
}

function toggleDrop(btn) {
  if (drop) { closeDrop(); return; }
  btn.setAttribute('aria-expanded', 'true');
  const menu = h('div', { class: 'flow-dd', role: 'listbox', 'aria-label': 'Flows' });
  for (const f of store.allFlows()) {
    const live = f.id === store.ui.flowId;
    const root = f.id === ROOT_FLOW;
    menu.append(h('button', {
      type: 'button',
      class: `flow-dd-item${live ? ' live' : ''}${root ? '' : ' sub'}`,
      role: 'option',
      'aria-selected': live ? 'true' : 'false',
      onclick: () => { closeDrop(); goToFlow(f.id); },
    },
      h('span', { class: 'flow-dd-mark', 'aria-hidden': 'true' }, live ? '\u2713' : ''),
      h('span', { class: 'flow-dd-name' }, root ? ROOT_NAME : f.name),
      h('span', { class: 'flow-dd-meta' }, root ? 'top level' : `${f.nodes.length} nodes`),
    ));
  }
  menu.append(h('div', { class: 'flow-dd-sep' }));
  menu.append(h('button', { type: 'button', class: 'flow-dd-item', onclick: () => { closeDrop(); newFlowDialog(); } },
    h('span', { class: 'flow-dd-mark' }), h('span', { class: 'flow-dd-name' }, 'New subflow\u2026')));
  menu.append(h('button', { type: 'button', class: 'flow-dd-item', onclick: () => { closeDrop(); flowsDialog(); } },
    h('span', { class: 'flow-dd-mark' }), h('span', { class: 'flow-dd-name' }, 'Manage flows\u2026')));
  drop = menu;
  bar.append(menu);
}

function askName(title, initial, exceptId) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', class: 'dlg-input', value: initial || '', spellcheck: 'false' });
    const note = h('div', { class: 'fl-note' });
    const check = () => { note.textContent = initial !== input.value ? nameProblem(input.value, exceptId) : ''; };
    input.addEventListener('input', check);
    dialog({
      title, width: 380,
      body: h('div', {}, h('p', { class: 'dlg-text' }, 'Call nodes ("Subflow / Call Function") use this name to find the flow.'), input, note),
      buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }],
    }).then((v) => {
      if (v !== 'ok') return resolve(null);
      const val = input.value.trim();
      const bad = val === initial ? '' : nameProblem(val, exceptId);
      if (bad) { toast(bad, { kind: 'error' }); return resolve(null); }
      resolve(val);
    });
  });
}

export async function newFlowDialog() {
  const name = await askName('New subflow', '', null);
  if (!name) return false;
  const f = createFlow(name);
  openFlow(f.id, { trail: [ROOT_FLOW, f.id] });
  return true;
}

export function flowsDialog() {
  return new Promise((resolve) => {
    const list = h('div', { class: 'fl-list' });
    let api = null;
    const render = () => {
      list.replaceChildren();
      for (const f of store.allFlows()) {
        const root = f.id === ROOT_FLOW;
        const calls = root ? null : flowCallers(f.name).length;
        const live = f.id === store.ui.flowId;
        list.append(h('div', { class: 'fl-row' + (live ? ' live' : '') },
          h('div', { class: 'fl-main' },
            h('div', { class: 'fl-name' }, root ? ROOT_NAME : f.name, live ? h('span', { class: 'fl-tag' }, 'open') : null),
            h('div', { class: 'fl-sub' }, `${f.nodes.length} node${f.nodes.length === 1 ? '' : 's'}${root ? ' \u00B7 top level' : ` \u00B7 called by ${calls} node${calls === 1 ? '' : 's'}`}`)),
          h('div', { class: 'fl-acts' },
            h('button', { type: 'button', class: 'btn', disabled: live, onclick: () => { goToFlow(f.id); api.close(true); } }, 'Open'),
            root ? null : h('button', { type: 'button', class: 'btn', onclick: async () => { const v = await askName('Rename flow', f.name, f.id); if (v && v !== f.name) renameFlow(f.id, v); render(); } }, 'Rename'),
            root ? null : h('button', { type: 'button', class: 'btn danger', onclick: () => {
              deleteFlow(f.id); render();
              toast(`Deleted flow "${f.name}"`, { actions: [{ label: 'Undo', run: () => { history.undo(); } }] });
            } }, 'Delete'))));
      }
    };
    dialog({
      title: 'Flows', width: 520, cls: 'fl-dlg',
      body: (a) => { api = a; render(); return h('div', {}, h('p', { class: 'dlg-text' }, 'A diagram can hold several flows. Open a "Subflow / Call Function" node to open it in a coloured tab.'), list); },
      buttons: [{ label: 'New flow\u2026', value: 'new', left: true }, { label: 'Close', value: true, primary: true }],
    }).then((v) => { if (v === 'new') newFlowDialog(); resolve(v); });
  });
}
