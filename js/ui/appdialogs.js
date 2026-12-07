// Preferences, keyboard shortcuts and About dialogs.
import { store } from '../state/store.js';
import { prefs } from '../state/prefs.js';
import { bridge } from '../agent/bridge.js';
import { keymapDialog } from './keymap.js';
import { dialog } from './toast.js';
import { COMMANDS, shortcutLabel } from '../commands.js';
import { h, isMac } from '../util.js';

function applySetting(fn) {
  fn(store.doc.settings);
  store.emit('settings');
  store.setDirty(true);
}

/** Segmented control. `get()` returns the current value, `set(v)` applies it. */
function seg(label, options, get, set) {
  const btns = options.map(([value, text]) => h('button', {
    type: 'button', class: 'seg-btn', role: 'radio', 'data-v': String(value),
    onclick: () => { set(value); paint(); },
  }, text));
  const paint = () => btns.forEach((b) => {
    const on = b.dataset.v === String(get());
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  paint();
  return h('div', { class: 'pref-row' }, h('span', { class: 'pref-label' }, label), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, btns));
}

function toggle(label, hint, get, set) {
  const cb = h('input', { type: 'checkbox', checked: get(), onchange: () => set(cb.checked) });
  return h('label', { class: 'pref-row pref-check' }, h('span', { class: 'pref-label' }, label, hint ? h('span', { class: 'pref-hint' }, hint) : null), cb);
}

export function settingsDialog() {
  const s = () => store.doc.settings;
  const body = h('div', { class: 'prefs' },
    h('h3', {}, 'Appearance'),
    seg('Theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], () => s().theme, (v) => applySetting((x) => { x.theme = v; })),
    h('h3', {}, 'Canvas'),
    seg('Mouse wheel', [['zoom', 'Zoom'], ['pan', 'Scroll']], () => prefs.get('wheel'), (v) => prefs.set('wheel', v)),
    h('p', { class: 'pref-note' }, 'Ctrl + wheel always zooms. Shift + wheel scrolls sideways.'),
    seg('Add node on empty canvas', [['dblclick', 'Double-click'], ['click', 'Single click']], () => (prefs.get('place') === 'click' ? 'click' : 'dblclick'), (v) => prefs.set('place', v)),
    h('p', { class: 'pref-note' }, 'Double-click is the default. Dragging empty canvas still pans either way. Press N to open the picker at the cursor.'),
    seg('Grid', [['dots', 'Dots'], ['lines', 'Lines'], ['cross', 'Cross'], ['none', 'None']], () => s().grid.style, (v) => applySetting((x) => { x.grid.style = v; })),
    seg('Grid spacing', [[12, '12'], [16, '16'], [24, '24'], [32, '32'], [48, '48']], () => s().grid.spacing, (v) => applySetting((x) => { x.grid.spacing = v; })),
    toggle('Snap to grid', '', () => s().grid.snap, (v) => applySetting((x) => { x.grid.snap = v; })),
    toggle('Smart guides', 'Alignment lines while dragging', () => s().guides !== false, (v) => applySetting((x) => { x.guides = v; })),
    h('h3', {}, 'Diagram'),
    seg('Flow direction', [['LR', 'Left \u2192 right'], ['TB', 'Top \u2193 bottom']], () => s().layout, (v) => applySetting((x) => { x.layout = v; })),
    seg('Wire style', [['bezier', 'Curved'], ['orthogonal', 'Orthogonal'], ['straight', 'Straight']], () => s().edgeStyle, (v) => applySetting((x) => { x.edgeStyle = v; })),
    toggle('Always show port labels', '', () => !!s().portLabels, (v) => applySetting((x) => { x.portLabels = v; })),
    toggle('Show validation hints', 'Warning badges on nodes (F8 jumps to the next)', () => !!prefs.get('hints'), (v) => prefs.set('hints', v)),
    h('p', { class: 'pref-note' }, 'Theme, grid and diagram options are saved with the diagram. Mouse wheel, empty-canvas click and hints are remembered for this browser.'),
    bridge.available ? h('h3', {}, 'Agents') : null,
    bridge.available ? toggle('Allow AI agents to edit', 'Via the MCP server. Every agent edit can be undone with Ctrl+Z', () => !!prefs.get('agent'), (v) => prefs.set('agent', v)) : null);
  return dialog({ title: 'Preferences', body, width: 520, cls: 'dlg-prefs', buttons: [{ label: 'Done', value: true, primary: true }] });
}

export const GESTURES = [
  ['Double-click empty canvas', 'Add a node there (or single-click, if set in Preferences)'],
  ['Drag from a port', 'Connect, or drop on empty space to add a matching node'],
  ['Drag empty canvas', 'Pan (also Space + drag, or middle-drag)'],
  ['Mouse wheel', 'Zoom at the cursor (configurable in Preferences)'],
  ['Shift + wheel', 'Scroll sideways'],
  ['Shift + drag', 'Box-select (also right-drag)'],
  ['Alt + drag a node', 'Duplicate while dragging'],
  ['Double-click a wire', 'Edit the wire label'],
  ['Double-click a subflow node', 'Open its flow (Ctrl+Enter); Ctrl+Shift+Enter goes back up'],
  ['Right-click', 'Context menu for a node, wire or the canvas (right-drag box-selects)'],
  ['Shift+F10 / Menu key', 'Open the context menu for the selection'],
  ['Tab (node selected)', 'Add and connect the next node'],
  ['Arrow keys', 'Nudge selection (Alt + arrows jumps between nodes)'],
  ['Enter', 'Open node config, or rename'],
  ['Esc', 'Cancel / close / deselect'],
];

/** [[keys, action], ...] for every command that has a shortcut. */
export function keyboardRows() {
  const seen = new Set();
  const rows = [];
  for (const c of COMMANDS) {
    if (!c.keys.length || c.hidden) continue;
    const label = c.label.replace(/\u2026$/, '');
    if (seen.has(label)) continue;
    seen.add(label);
    rows.push([shortcutLabel(c), label]);
  }
  return rows;
}

export function shortcutsDialog() {
  const rows = keyboardRows().map(([k, l]) => [l, k]);
  const table = (data, mono) => h('table', { class: 'kb-table' }, h('tbody', {}, data.map(([a, b]) => h('tr', {},
    h('td', { class: mono ? 'kb-key' : 'kb-name' }, a), h('td', { class: mono ? 'kb-name' : 'kb-desc' }, b)))));
  const body = h('div', { class: 'kb' },
    h('div', {}, h('h3', {}, 'Keyboard'), table(rows.map(([l, k]) => [k, l]), true), h('p', { class: 'pref-note' }, `${isMac ? '\u2318' : 'Ctrl'}+N / ${isMac ? '\u2318' : 'Ctrl'}+O may be reserved by your browser; use the File menu instead.`)),
    h('div', {}, h('h3', {}, 'Mouse & canvas'), table(GESTURES, false)));
  return dialog({
    title: 'Keyboard shortcuts', body, width: 760, cls: 'dlg-kb',
    buttons: [{ label: 'Customize\u2026', value: 'custom', left: true }, { label: 'Close', value: true, primary: true }],
  }).then((v) => { if (v === 'custom') return keymapDialog(); return v; });
}

export function aboutDialog() {
  const body = h('div', { class: 'dlg-text' },
    h('p', {}, h('strong', {}, 'GRIDCoder'), ' \u2014 GRAPH-BASED REASONING & INTERACTIVE DEVELOPMENT'),
    h('p', {}, 'Don\u2019t vibe code. GRID code.'),
    h('p', {}, 'Design the logic. Connect the system. Engineer the result.'),
    h('p', {}, 'Click, pick, connected \u2014 without leaving the canvas. Diagrams live in your browser library or in .cflow files you save yourself.'),
    h('p', {}, 'Created by ', h('strong', {}, 'Julien Brami'), '.'),
    h('p', { class: 'pref-note' }, 'AGPL-3.0 Community Edition \u00b7 \u00a9 2026 Julien Brami'));
  return dialog({ title: 'About GRIDCoder', body, width: 440, buttons: [{ label: 'Close', value: true, primary: true }] });
}
