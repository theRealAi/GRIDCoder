// Right-click context menus for nodes, wires and empty canvas.
import { store } from '../state/store.js';
import { getDef, isAnnotation, CATEGORIES } from '../catalog/index.js';
import { viewport } from '../canvas/viewport.js';
import { toggleExpand, editTitle } from '../graph/nodes.js';
import { editLabel } from '../graph/edges.js';
import { getCommand, shortcutLabel } from '../commands.js';
import * as A from '../state/actions.js';
import { openTemplates } from './templates.js';
import { h } from '../util.js';

let panel = null;
let cleanup = [];

export function closeContextMenu() {
  if (!panel) return;
  panel.remove();
  panel = null;
  for (const off of cleanup) off();
  cleanup = [];
  document.getElementById('canvas')?.focus({ preventScroll: true });
}

const SEP = '-';
const keyOf = (id) => { const c = getCommand(id); return c ? shortcutLabel(c) : ''; };
const cmd = (id, label) => ({ label: label || getCommand(id).label.replace(/\u2026$/, '\u2026'), key: keyOf(id), run: () => getCommand(id).run(), disabled: getCommand(id).enabled ? !getCommand(id).enabled() : false });

export function showContextMenu(x, y, items) {
  closeContextMenu();
  const overlay = document.getElementById('overlay');
  panel = h('div', { class: 'menu-panel ctx-menu', role: 'menu' });
  const focusables = [];

  for (const it of items) {
    if (it === SEP) { panel.append(h('div', { class: 'menu-sep', role: 'separator' })); continue; }
    if (it.header) { panel.append(h('div', { class: 'menu-head' }, it.header)); continue; }
    if (it.swatches) {
      const row = h('div', { class: 'ctx-swatches', role: 'group', 'aria-label': it.label || 'Colour' });
      for (const s of it.swatches) {
        const b = h('button', {
          type: 'button', class: 'swatch' + (s.on ? ' on' : ''), title: s.label, 'aria-label': s.label, role: 'menuitem', tabindex: '-1',
          style: s.color ? `background:${s.color}` : '',
        }, s.color ? '' : '\u2205');
        b.addEventListener('click', () => { closeContextMenu(); it.onPick(s.color); });
        focusables.push(b);
        row.append(b);
      }
      panel.append(h('div', { class: 'ctx-row' }, h('span', { class: 'ctx-row-label' }, it.label || ''), row));
      continue;
    }
    const b = h('button', {
      type: 'button', class: 'menu-item' + (it.danger ? ' danger' : ''), role: 'menuitem', tabindex: '-1',
      disabled: it.disabled ? true : null,
    },
    h('span', { class: 'mi-check', 'aria-hidden': 'true' }, it.checked ? '\u2713' : ''),
    h('span', { class: 'mi-label' }, it.label),
    h('span', { class: 'mi-key' }, it.key || ''));
    b.addEventListener('click', () => { if (it.disabled) return; closeContextMenu(); it.run?.(); });
    b.addEventListener('pointerenter', () => { if (!it.disabled) b.focus({ preventScroll: true }); });
    if (!it.disabled) focusables.push(b);
    panel.append(b);
  }

  overlay.append(panel);
  panel.style.left = '0px';
  panel.style.top = '0px';
  const w = panel.offsetWidth, hh = panel.offsetHeight;
  panel.style.left = Math.max(6, Math.min(x, innerWidth - w - 6)) + 'px';
  panel.style.top = Math.max(6, Math.min(y, innerHeight - hh - 6)) + 'px';

  const onDown = (e) => { if (!panel?.contains(e.target)) closeContextMenu(); };
  const onKey = (e) => {
    if (!panel) return;
    const i = focusables.indexOf(document.activeElement);
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { stop(); closeContextMenu(); }
    else if (e.key === 'ArrowDown') { stop(); focusables[(i + 1) % focusables.length]?.focus(); }
    else if (e.key === 'ArrowUp') { stop(); focusables[(i - 1 + focusables.length) % focusables.length]?.focus(); }
    else if (e.key === 'Home') { stop(); focusables[0]?.focus(); }
    else if (e.key === 'End') { stop(); focusables[focusables.length - 1]?.focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { stop(); document.activeElement?.click?.(); }
    else if (e.key === 'Tab') { stop(); closeContextMenu(); }
  };
  const close = () => closeContextMenu();
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('wheel', close, { passive: true, capture: true });
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  cleanup = [
    () => window.removeEventListener('pointerdown', onDown, true),
    () => window.removeEventListener('keydown', onKey, true),
    () => window.removeEventListener('wheel', close, true),
    () => window.removeEventListener('resize', close),
    () => window.removeEventListener('blur', close),
  ];
  focusables.find((b) => b.classList.contains('menu-item'))?.focus({ preventScroll: true });
}

// ---------- item builders ----------
function nodeItems(id) {
  const sel = A.selectedNodes();
  const n = store.node(id);
  const def = getDef(n.type);
  const multi = sel.length > 1;
  const items = [];

  if (!multi) {
    if (def.fields.length && def.shape !== 'note') {
      items.push({ label: store.ui.expanded.has(id) ? 'Hide settings' : 'Edit settings', key: 'Enter', run: () => toggleExpand(id) });
    }
    if (n.type === 'flow.subflow') items.push({ label: 'Open subflow', key: keyOf('flow.enter'), run: () => getCommand('flow.enter').run() });
    if (def.shape !== 'note') items.push({ label: 'Rename', key: keyOf('edit.rename'), run: () => editTitle(id) });
    if (!isAnnotation(def)) items.push({ label: 'Add next node\u2026', key: 'Tab', run: () => A.openFromNode(id) });
    if (items.length) items.push(SEP);
  } else {
    items.push({ header: `${sel.length} nodes selected` });
  }

  items.push(
    { label: 'Duplicate', key: keyOf('edit.duplicate'), run: () => A.duplicateSelection() },
    { label: 'Copy', key: keyOf('edit.copy'), run: () => A.copySelection() },
    { label: 'Cut', key: keyOf('edit.cut'), run: () => A.cutSelection() },
    SEP,
    { label: sel.every((s) => s.collapsed) ? 'Expand' : 'Collapse', key: keyOf('edit.collapse'), run: () => A.toggleCollapse() },
  );

  const same = sel.every((s) => (s.color || null) === (sel[0].color || null));
  items.push({
    label: 'Colour',
    swatches: [{ color: null, label: 'Default colour', on: same && !sel[0].color }, ...CATEGORIES.map((c) => ({ color: c.color, label: c.name, on: same && sel[0].color === c.color }))],
    onPick: (c) => A.setSelectionColor(c),
  });
  items.push(SEP);

  const ids = new Set(sel.map((s) => s.id));
  const wired = store.doc.edges.some((e) => ids.has(e.from.node) || ids.has(e.to.node));
  items.push({ label: 'Disconnect all wires', disabled: !wired, run: () => A.disconnectSelection() });
  if (multi) items.push(cmd('edit.tidy', 'Tidy up selection'));
  items.push(SEP, { label: multi ? `Delete ${sel.length} nodes` : 'Delete', key: 'Del', danger: true, run: () => A.deleteSelection() });
  return items;
}

function edgeItems(id) {
  const e = store.edge(id);
  return [
    { label: e?.label ? 'Edit label' : 'Add label', key: 'Enter', run: () => editLabel(id) },
    { label: 'Insert node on wire\u2026', run: () => A.insertOnEdge(id) },
    SEP,
    { label: 'Delete wire', key: 'Del', danger: true, run: () => A.deleteEdge(id) },
  ];
}

function canvasItems(x, y) {
  const w = viewport.toWorld(x, y);
  return [
    { label: 'Add node here\u2026', key: 'N', run: () => A.createAtClient(x, y) },
    { label: 'Insert template\u2026', run: () => openTemplates({ at: w }) },
    { label: 'Paste', key: keyOf('edit.paste'), run: () => A.pasteClipboard(w) },
    SEP,
    cmd('edit.selectall', 'Select all'),
    cmd('edit.tidy', 'Tidy up (auto-layout)'),
    cmd('view.zoomfit', 'Zoom to fit'),
    SEP,
    { label: 'Snap to grid', checked: store.doc.settings.grid.snap, run: () => getCommand('view.snap').run() },
    { label: 'Minimap', key: keyOf('view.minimap'), checked: store.ui.minimap, run: () => getCommand('view.minimap').run() },
    { label: 'Preferences\u2026', key: keyOf('app.settings'), run: () => getCommand('app.settings').run() },
  ];
}

/** ctx: { kind: 'node'|'edge'|'canvas', id? } at client coordinates. */
export function openContextMenu(ctx, x, y) {
  let items;
  if (ctx.kind === 'node' && store.node(ctx.id)) items = nodeItems(ctx.id);
  else if (ctx.kind === 'edge' && store.edge(ctx.id)) items = edgeItems(ctx.id);
  else items = canvasItems(x, y);
  showContextMenu(x, y, items);
}

/** Keyboard (Shift+F10 / Menu key): anchor on the selected node or wire, else the canvas centre. */
export function openContextMenuForSelection() {
  const r = viewport.rect();
  if (store.sel.nodes.size) {
    const id = [...store.sel.nodes][0];
    const n = store.node(id);
    const c = viewport.toClient(n.x + n.w / 2, n.y + n.h / 2);
    openContextMenu({ kind: 'node', id }, c.x, c.y);
  } else if (store.sel.edges.size === 1) {
    openContextMenu({ kind: 'edge', id: [...store.sel.edges][0] }, r.left + r.width / 2, r.top + r.height / 2);
  } else {
    openContextMenu({ kind: 'canvas' }, r.left + r.width / 2, r.top + r.height / 2);
  }
}
