// Command registry: one place for every action, shared by keyboard, menus and the command palette.
import { store } from './state/store.js';
import { history } from './state/history.js';
import * as A from './state/actions.js';
import * as P from './state/persistence.js';
import * as X from './export/index.js';
import * as D from './ui/appdialogs.js';
import { openTemplates } from './ui/templates.js';
import { openHelp } from './ui/help.js';
import { keymapDialog } from './ui/keymap.js';
import { nextHint } from './ui/hints.js';
import * as F from './state/flows.js';
import { openFind } from './ui/find.js';
import { flowsDialog, newFlowDialog } from './ui/flows.js';
import { prefs } from './state/prefs.js';
import { viewport } from './canvas/viewport.js';
import { pointer } from './canvas/input.js';
import { isMac } from './util.js';

export const COMMANDS = [];
const byId = new Map();
const byKey = new Map();

/** opts: keys[], global (works inside text fields), checked(), enabled(), hidden */
function C(id, label, run, opts = {}) {
  const c = { id, label, run, keys: [], ...opts };
  c.defaultKeys = [...c.keys];
  COMMANDS.push(c);
  byId.set(id, c);
  for (const k of c.keys) byKey.set(k, c);
  return c;
}

export const getCommand = (id) => byId.get(id);

// ---------- remappable keys ----------
// Overrides live in prefs ('keymap': { commandId: [keys] }). `c.keys` is always the effective list.
// Key strings look like 'ctrl+shift+s', 'delete', '?' (see keyString).

/** Canonical key string for a keyboard event. */
export function keyString(e) {
  const k = String(e.key || '').toLowerCase();
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey && (k.length > 1 || e.ctrlKey || e.metaKey || e.altKey)) parts.push('shift');
  parts.push(k);
  return parts.join('+');
}

export function rebuildKeymap() {
  const o = prefs.get('keymap') || {};
  byKey.clear();
  for (const c of COMMANDS) {
    c.keys = Array.isArray(o[c.id]) ? [...o[c.id]] : [...c.defaultKeys];
    for (const k of c.keys) byKey.set(k, c);
  }
}

const MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'meta', 'altgraph', 'capslock', 'os']);
const hasMod = (key) => /(^|\+)(ctrl|alt)\+/.test(key);

/** Why `key` cannot be assigned to command `c`, or null when it is fine. */
export function keyProblem(c, key) {
  const base = key.split('+').pop();
  if (!base || MODIFIER_KEYS.has(base)) return 'Press a key together with any modifiers.';
  if (['escape', 'tab', 'enter', ' ', 'contextmenu'].includes(base) && !hasMod(key)) return `${base === ' ' ? 'Space' : base[0].toUpperCase() + base.slice(1)} has a fixed job on the canvas.`;
  if (base.startsWith('arrow') && !/(^|\+)ctrl\+/.test(key)) return 'Arrow keys are used for nudging and navigating.';
  if (c.global && !hasMod(key)) return `"${c.label.replace(/\u2026$/, '')}" works inside text fields, so its shortcut needs Ctrl or Alt.`;
  return null;
}

/** Another command already using `key`, if any. */
export const keyOwner = (key, exceptId) => { const c = byKey.get(key); return c && c.id !== exceptId ? c : null; };

/** Assign `keys` to a command (empty = unbound). Pass null to restore the default. */
export function setKeys(id, keys) {
  const c = byId.get(id);
  if (!c) return;
  const o = { ...(prefs.get('keymap') || {}) };
  if (keys == null || JSON.stringify(keys) === JSON.stringify(c.defaultKeys)) delete o[id]; else o[id] = keys;
  prefs.set('keymap', o);
  rebuildKeymap();
}
export function resetAllKeys() { prefs.set('keymap', {}); rebuildKeymap(); }
export const isCustomKey = (c) => JSON.stringify(c.keys) !== JSON.stringify(c.defaultKeys);

export function runKey(keystr, e, inText) {
  const c = byKey.get(keystr);
  if (!c) return false;
  if (inText && !c.global) return false;
  e.preventDefault();
  if (c.enabled && !c.enabled()) return true;
  c.run();
  return true;
}

const KEY_LABEL = { delete: 'Del', backspace: 'Backspace', arrowup: '\u2191', arrowdown: '\u2193', '=': '+', ' ': 'Space' };
export function shortcutLabel(c) {
  const k = c.keys.find((x) => x !== '=' && x !== 'backspace' && x !== 'ctrl+y') || c.keys[0];
  if (!k) return '';
  return (k === '+' ? ['+'] : k.split('+')).map((p, i, a) => {
    if (p === 'ctrl') return isMac ? '\u2318' : 'Ctrl';
    if (p === 'alt') return isMac ? '\u2325' : 'Alt';
    if (p === 'shift') return isMac ? '\u21E7' : 'Shift';
    if (i === a.length - 1 && a.length === 1 && p.length === 1) return p.toUpperCase();
    return KEY_LABEL[p] || (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1));
  }).join(isMac ? '' : '+');
}

function setting(fn) {
  fn(store.doc.settings);
  store.emit('settings');
  store.setDirty(true);
}
const hasSel = () => store.sel.nodes.size > 0 || store.sel.edges.size > 0;
const hasNodeSel = () => store.sel.nodes.size > 0;

// ---------- File ----------
C('file.new', 'New', () => P.newDocument(), { keys: ['ctrl+n'], global: true });
C('file.open', 'Open\u2026', () => P.open(), { keys: ['ctrl+o'], global: true });
C('file.template', 'New from template\u2026', () => openTemplates({ mode: 'new' }));
C('edit.template', 'Insert template\u2026', () => openTemplates({ mode: 'insert' }));
C('file.save', 'Save', () => P.save(), { keys: ['ctrl+s'], global: true });
C('file.saveas', 'Save As\u2026', () => P.saveAs(), { keys: ['ctrl+shift+s'], global: true });

// ---------- Edit ----------
C('edit.undo', 'Undo', () => history.undo(), { keys: ['ctrl+z'], enabled: () => history.canUndo() });
C('edit.redo', 'Redo', () => history.redo(), { keys: ['ctrl+shift+z', 'ctrl+y'], enabled: () => history.canRedo() });
C('edit.cut', 'Cut', () => A.cutSelection(), { keys: ['ctrl+x'], enabled: hasNodeSel });
C('edit.copy', 'Copy', () => A.copySelection(), { keys: ['ctrl+c'], enabled: hasNodeSel });
C('edit.paste', 'Paste', () => A.pasteClipboard(), { keys: ['ctrl+v'] });
C('edit.duplicate', 'Duplicate', () => A.duplicateSelection(), { keys: ['ctrl+d'], global: true, enabled: hasNodeSel });
C('edit.selectall', 'Select All', () => A.selectAll(), { keys: ['ctrl+a'] });
C('edit.delete', 'Delete', () => A.deleteSelection(), { keys: ['delete', 'backspace'], enabled: hasSel });
C('edit.tidy', 'Tidy up (auto-layout)', () => A.tidy(), { keys: ['ctrl+l'], global: true });
C('edit.collapse', 'Collapse / expand selected', () => A.toggleCollapse(), { keys: ['c'], enabled: hasNodeSel });
C('edit.rename', 'Rename selected node', () => A.renameSelected(), { keys: ['f2'], enabled: hasNodeSel });
C('node.new', 'New node\u2026', () => {
  const r = viewport.rect();
  const inside = pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
  A.createAtClient(inside ? pointer.x : r.left + r.width / 2, inside ? pointer.y : r.top + r.height / 2);
}, { keys: ['n'] });

// ---------- View ----------
C('view.zoomin', 'Zoom In', () => viewport.zoomCenter(1.25), { keys: ['+', '='] });
C('view.zoomout', 'Zoom Out', () => viewport.zoomCenter(0.8), { keys: ['-'] });
C('view.zoomreset', 'Reset Zoom', () => viewport.reset(), { keys: ['0'] });
C('view.zoomfit', 'Zoom to Fit', () => A.fitView(), { keys: ['1'] });
C('view.minimap', 'Minimap', () => { store.ui.minimap = !store.ui.minimap; store.emit('minimap'); }, { keys: ['m'], checked: () => store.ui.minimap });

for (const [id, label] of [['dots', 'Dots'], ['lines', 'Lines'], ['cross', 'Cross'], ['none', 'None']]) {
  C(`view.grid.${id}`, `Grid: ${label}`, () => setting((s) => { s.grid.style = id; }), { checked: () => store.doc.settings.grid.style === id });
}
for (const sp of [12, 16, 24, 32, 48]) {
  C(`view.spacing.${sp}`, `Grid spacing: ${sp}px`, () => setting((s) => { s.grid.spacing = sp; }), { checked: () => store.doc.settings.grid.spacing === sp });
}
C('view.snap', 'Snap to grid', () => setting((s) => { s.grid.snap = !s.grid.snap; }), { checked: () => store.doc.settings.grid.snap });
C('view.guides', 'Smart guides', () => setting((s) => { s.guides = s.guides === false; }), { checked: () => store.doc.settings.guides !== false });
for (const [id, label] of [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']]) {
  C(`view.theme.${id}`, `Theme: ${label}`, () => setting((s) => { s.theme = id; }), { checked: () => store.doc.settings.theme === id });
}
for (const [id, label] of [['LR', 'Left to right'], ['TB', 'Top to bottom']]) {
  C(`view.layout.${id}`, `Flow direction: ${label}`, () => setting((s) => { s.layout = id; }), { checked: () => store.doc.settings.layout === id });
}
for (const [id, label] of [['bezier', 'Curved'], ['orthogonal', 'Orthogonal'], ['straight', 'Straight']]) {
  C(`view.edge.${id}`, `Wire style: ${label}`, () => setting((s) => { s.edgeStyle = id; }), { checked: () => store.doc.settings.edgeStyle === id });
}
C('view.hints', 'Show hints', () => prefs.set('hints', !prefs.get('hints')), { checked: () => !!prefs.get('hints') });
C('view.nexthint', 'Go to next hint', () => nextHint(), { keys: ['f8'] });
C('view.portlabels', 'Always show port labels', () => setting((s) => { s.portLabels = !s.portLabels; }), { checked: () => !!store.doc.settings.portLabels });

C('find.open', 'Find nodes\u2026', () => openFind(), { keys: ['ctrl+f'], global: true });

// ---------- Flows (subflows) ----------
const selectedSubflow = () => {
  const ns = A.selectedNodes();
  return ns.length === 1 && ns[0].type === 'flow.subflow' ? ns[0] : null;
};
C('flow.enter', 'Open subflow', () => { const n = selectedSubflow(); if (n) F.openSubflow(n.id); }, { keys: ['ctrl+enter'], enabled: () => !!selectedSubflow() });
C('flow.exit', 'Exit to parent flow', () => F.exitFlow(), { keys: ['ctrl+shift+enter'], enabled: () => store.ui.flowId !== 'root' });
C('flow.main', 'Go to top-level flow', () => F.goToFlow('root'), { enabled: () => store.ui.flowId !== 'root' });
C('flow.dialog', 'Flows\u2026', () => flowsDialog());
C('flow.new', 'New subflow\u2026', () => newFlowDialog());

// ---------- Export ----------
C('export.json', 'JSON (.cflow)', () => X.exportJson());
C('export.png', 'PNG\u2026', () => X.exportPng());
C('export.svg', 'SVG\u2026', () => X.exportSvg());
C('export.pdf', 'PDF\u2026', () => X.exportPdf());
C('export.mermaid', 'Mermaid\u2026', () => X.exportMermaid());
C('export.pseudocode', 'Pseudocode\u2026', () => X.exportPseudocode());
C('export.code', 'Code skeleton (JS / TS / Python)\u2026', () => X.exportCode());
C('export.markdown', 'Copy as Markdown', () => X.copyMarkdown());

// ---------- App ----------
C('app.settings', 'Preferences\u2026', () => D.settingsDialog(), { keys: ['ctrl+,'], global: true });
C('help.guide', 'User guide', () => openHelp(), { keys: ['f1'], global: true });
C('help.shortcuts', 'Keyboard shortcuts', () => D.shortcutsDialog(), { keys: ['?'] });
C('help.about', 'About GRIDCoder', () => D.aboutDialog());
C('app.keymap', 'Customize keyboard shortcuts\u2026', () => keymapDialog());
C('view.wheel.zoom', 'Mouse wheel: Zoom', () => prefs.set('wheel', 'zoom'), { checked: () => prefs.get('wheel') === 'zoom' });
C('view.wheel.pan', 'Mouse wheel: Scroll', () => prefs.set('wheel', 'pan'), { checked: () => prefs.get('wheel') === 'pan' });

// ---------- Palette (registered by ui/palette.js) ----------
export const hooks = { palette() {} };
C('palette.open', 'Command palette\u2026', () => hooks.palette(), { keys: ['ctrl+k'], global: true });
C('palette.slash', 'Command palette\u2026', () => hooks.palette(), { keys: ['/'], hidden: true });

rebuildKeymap();
