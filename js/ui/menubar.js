// Top menu bar: File / Edit / View / Export, document title, settings. Fully keyboard accessible.
import { store } from '../state/store.js';
import { getCommand, shortcutLabel, hooks } from '../commands.js';
import { recentList, openRecent } from '../state/persistence.js';
import { prefs } from '../state/prefs.js';
import { bridge } from '../agent/bridge.js';
import { h } from '../util.js';

const ci = (cmd, label) => ({ cmd, label });
const SEP = '-';

const gridMenu = [
  ci('view.grid.dots', 'Dots'), ci('view.grid.lines', 'Lines'), ci('view.grid.cross', 'Cross'), ci('view.grid.none', 'None'), SEP,
  ci('view.spacing.12', '12 px'), ci('view.spacing.16', '16 px'), ci('view.spacing.24', '24 px'), ci('view.spacing.32', '32 px'), ci('view.spacing.48', '48 px'), SEP,
  ci('view.snap', 'Snap to grid'),
];
const themeMenu = [ci('view.theme.light', 'Light'), ci('view.theme.dark', 'Dark'), ci('view.theme.system', 'System')];
const wheelMenu = [ci('view.wheel.zoom', 'Zoom'), ci('view.wheel.pan', 'Scroll')];
const layoutMenu = [ci('view.layout.LR', 'Left to right'), ci('view.layout.TB', 'Top to bottom')];
const edgeMenu = [ci('view.edge.bezier', 'Curved'), ci('view.edge.orthogonal', 'Orthogonal'), ci('view.edge.straight', 'Straight')];

const MENUS = [
  {
    label: 'File',
    items: [
      ci('file.new'), ci('file.template'), ci('file.open'),
      { label: 'Open Recent', submenu: async () => {
        const list = await recentList();
        if (!list.length) return [{ label: 'No recent files', disabled: true }];
        return list.map((e) => ({ label: e.name, run: () => openRecent(e) }));
      } },
      SEP, ci('file.save'), ci('file.saveas'), SEP, ci('app.settings'),
    ],
  },
  {
    label: 'Edit',
    items: [
      ci('edit.undo'), ci('edit.redo'), SEP,
      ci('edit.cut'), ci('edit.copy'), ci('edit.paste'), ci('edit.duplicate'), SEP,
      ci('edit.selectall'), ci('edit.delete'), SEP, ci('find.open'), SEP,
      ci('edit.tidy'), ci('edit.collapse'), ci('edit.rename'), SEP, ci('edit.template'), SEP,
      ci('flow.enter'), ci('flow.exit'), ci('flow.new'), ci('flow.dialog'),
    ],
  },
  {
    label: 'View',
    items: [
      ci('view.zoomin'), ci('view.zoomout'), ci('view.zoomreset'), ci('view.zoomfit'), SEP,
      { label: 'Grid', submenu: gridMenu }, ci('view.guides', 'Smart guides'),
      { label: 'Theme', submenu: themeMenu }, { label: 'Flow direction', submenu: layoutMenu }, { label: 'Wire style', submenu: edgeMenu },
      { label: 'Mouse wheel', submenu: wheelMenu }, ci('view.portlabels'), ci('view.minimap'), SEP,
      ci('view.hints'), ci('view.nexthint'),
    ],
  },
  {
    label: 'Export',
    items: [
      ci('export.json'), ci('export.png'), ci('export.svg'), ci('export.pdf'), SEP,
      ci('export.mermaid'), ci('export.pseudocode'), ci('export.code'), ci('export.markdown'),
    ],
  },
  { label: 'Help', items: [ci('help.guide'), ci('help.shortcuts'), ci('app.keymap'), SEP, ci('app.settings'), ci('help.about')] },
];

const SETTINGS = [
  ci('app.settings'), SEP,
  { label: 'Theme', submenu: themeMenu }, { label: 'Mouse wheel', submenu: wheelMenu }, { label: 'Grid', submenu: gridMenu }, { label: 'Flow direction', submenu: layoutMenu },
  { label: 'Wire style', submenu: edgeMenu }, ci('view.portlabels'), ci('view.guides', 'Smart guides'), SEP, ci('help.guide'), ci('help.shortcuts'), ci('palette.open'),
];

let overlay, bar;
let open = null; // { btn, panels: [panelEl...] }
const btns = [];

function closeAll({ refocus = false } = {}) {
  if (!open) return;
  open.panels.forEach((p) => p.remove());
  open.btn.setAttribute('aria-expanded', 'false');
  const b = open.btn;
  open = null;
  if (refocus) b.focus();
}

function resolve(item) {
  if (item.cmd) {
    const c = getCommand(item.cmd);
    return { label: item.label || c.label, key: shortcutLabel(c), checked: c.checked?.(), enabled: !c.enabled || c.enabled(), run: () => c.run(), isCheck: !!c.checked };
  }
  return { label: item.label, key: '', enabled: !item.disabled, run: item.run, submenu: item.submenu };
}

function buildPanel(items, depth) {
  const panel = h('div', { class: 'menu-panel', role: 'menu', 'data-depth': depth });
  fill(panel, items, depth);
  return panel;
}

function fill(panel, items, depth) {
  panel.textContent = '';
  for (const it of items) {
    if (it === SEP) { panel.append(h('div', { class: 'menu-sep', role: 'separator' })); continue; }
    const r = resolve(it);
    const role = r.isCheck ? 'menuitemcheckbox' : 'menuitem';
    const btn = h('button', {
      type: 'button', class: 'menu-item', role, tabindex: '-1', disabled: r.enabled ? null : true,
      'aria-checked': r.isCheck ? String(!!r.checked) : null, 'aria-haspopup': r.submenu ? 'menu' : null,
    },
    h('span', { class: 'mi-check', 'aria-hidden': 'true' }, r.checked ? '\u2713' : ''),
    h('span', { class: 'mi-label' }, r.label),
    h('span', { class: 'mi-key' }, r.submenu ? '\u25B8' : r.key));
    btn._item = it;
    btn._r = r;
    btn.addEventListener('pointerenter', () => {
      closeDeeper(depth);
      btn.focus({ preventScroll: true });
      if (r.submenu && r.enabled) openSub(btn, depth);
    });
    btn.addEventListener('click', () => {
      if (!r.enabled) return;
      if (r.submenu) { openSub(btn, depth); return; }
      closeAll();
      r.run?.();
    });
    panel.append(btn);
  }
}

function closeDeeper(depth) {
  if (!open) return;
  while (open.panels.length > depth + 1) open.panels.pop().remove();
}

async function openSub(btn, depth) {
  closeDeeper(depth);
  const r = btn._r;
  const panel = h('div', { class: 'menu-panel', role: 'menu', 'data-depth': depth + 1 });
  overlay.append(panel);
  open.panels.push(panel);
  const rect = btn.getBoundingClientRect();
  position(panel, rect.right - 4, rect.top - 5, rect);
  const src = r.submenu;
  if (typeof src === 'function') {
    fill(panel, [{ label: 'Loading\u2026', disabled: true }], depth + 1);
    const items = await src();
    if (!open || !open.panels.includes(panel)) return;
    fill(panel, items, depth + 1);
    position(panel, rect.right - 4, rect.top - 5, rect);
  } else {
    fill(panel, src, depth + 1);
    position(panel, rect.right - 4, rect.top - 5, rect);
  }
}

function position(panel, x, y, anchorRect) {
  panel.style.left = '0px';
  panel.style.top = '0px';
  const w = panel.offsetWidth, hh = panel.offsetHeight;
  let left = x;
  if (left + w > innerWidth - 6) left = anchorRect ? Math.max(6, anchorRect.left - w + 4) : innerWidth - w - 6;
  panel.style.left = Math.max(6, left) + 'px';
  panel.style.top = Math.max(6, Math.min(y, innerHeight - hh - 6)) + 'px';
}

function openMenu(btn, items, { focusFirst = false, alignRight = false } = {}) {
  closeAll();
  const panel = buildPanel(items, 0);
  overlay.append(panel);
  open = { btn, panels: [panel] };
  btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect();
  position(panel, alignRight ? r.right - panel.offsetWidth : r.left, r.bottom + 2);
  if (focusFirst) panel.querySelector('.menu-item:not(:disabled)')?.focus();
}

function items(panel) { return [...panel.querySelectorAll('.menu-item:not(:disabled)')]; }

function onKey(e) {
  if (!open) return;
  const panel = open.panels[open.panels.length - 1];
  const list = items(panel);
  const i = list.indexOf(document.activeElement);
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  switch (e.key) {
    case 'ArrowDown': stop(); (list[(i + 1) % list.length] || list[0])?.focus(); break;
    case 'ArrowUp': stop(); (list[(i - 1 + list.length) % list.length] || list[list.length - 1])?.focus(); break;
    case 'Home': stop(); list[0]?.focus(); break;
    case 'End': stop(); list[list.length - 1]?.focus(); break;
    case 'ArrowRight': {
      stop();
      const cur = document.activeElement;
      if (cur?._r?.submenu) {
        openSub(cur, open.panels.length - 1).then(() => { items(open?.panels[open.panels.length - 1] || panel)[0]?.focus(); });
      } else cycleTop(1);
      break;
    }
    case 'ArrowLeft':
      stop();
      if (open.panels.length > 1) {
        const p = open.panels.pop();
        p.remove();
        items(open.panels[open.panels.length - 1]).find((b) => b._r?.submenu)?.focus();
      } else cycleTop(-1);
      break;
    case 'Enter': case ' ':
      stop();
      document.activeElement?.click?.();
      break;
    case 'Escape':
      stop();
      if (open.panels.length > 1) open.panels.pop().remove(); else closeAll({ refocus: true });
      break;
    case 'Tab': closeAll(); break;
    default: break;
  }
}

function cycleTop(dir) {
  const cur = open?.btn;
  const idx = btns.indexOf(cur);
  if (idx < 0) return;
  const next = btns[(idx + dir + btns.length) % btns.length];
  next.click();
  const p = open?.panels[0];
  p?.querySelector('.menu-item:not(:disabled)')?.focus();
}

export function initMenubar(barEl, overlayEl) {
  bar = barEl;
  overlay = overlayEl;

  const brand = h('button', { type: 'button', class: 'mb-brand', title: 'Command palette (Ctrl+K)', 'aria-label': 'Open command palette' },
    h('span', { class: 'mb-burger', 'aria-hidden': 'true' }, '\u2630'), h('span', { class: 'mb-name' }, 'GRIDCoder'));
  brand.addEventListener('click', () => hooks.palette());
  bar.append(brand);

  for (const m of MENUS) {
    const b = h('button', { type: 'button', class: 'mb-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, m.label);
    b.addEventListener('click', () => {
      if (open && open.btn === b) closeAll(); else openMenu(b, m.items);
    });
    b.addEventListener('pointerenter', () => { if (open && open.btn !== b) openMenu(b, m.items); });
    b.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu(b, m.items, { focusFirst: true }); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const i = btns.indexOf(b);
        btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length].focus();
      }
    });
    btns.push(b);
    bar.append(b);
  }

  // document title
  const dot = h('span', { class: 'dirty-dot', title: 'Unsaved changes', hidden: true });
  const title = h('span', { class: 'doc-title', role: 'textbox', tabindex: '0', 'aria-label': 'Document title (click to rename)' }, store.doc.meta.title);
  const pen = h('button', { type: 'button', class: 'icon-btn', title: 'Rename', 'aria-label': 'Rename document' }, '\u270E');
  const wrap = h('div', { class: 'doc-title-wrap' }, dot, title, pen);
  bar.append(h('div', { class: 'mb-spacer' }), wrap, h('div', { class: 'mb-spacer' }));

  let editing = false;
  const startRename = () => {
    if (editing) return;
    editing = true;
    const orig = store.doc.meta.title;
    title.contentEditable = 'plaintext-only';
    if (title.contentEditable !== 'plaintext-only') title.contentEditable = 'true';
    title.classList.add('editing');
    title.focus();
    const r = document.createRange();
    r.selectNodeContents(title);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    const finish = (ok) => {
      if (!editing) return;
      editing = false;
      title.removeEventListener('keydown', onK);
      title.removeEventListener('blur', onB);
      title.contentEditable = 'false';
      title.classList.remove('editing');
      const v = title.textContent.replace(/\s+/g, ' ').trim();
      if (ok && v && v !== orig) { store.doc.meta.title = v; store.setDirty(true); }
      store.emit('meta');
      title.textContent = store.doc.meta.title;
    };
    const onK = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); title.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); title.blur(); }
      e.stopPropagation();
    };
    const onB = () => finish(true);
    title.addEventListener('keydown', onK);
    title.addEventListener('blur', onB);
  };
  title.addEventListener('click', startRename);
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !editing) { e.preventDefault(); startRename(); } });
  pen.addEventListener('click', startRename);

  const syncTitle = () => {
    if (!editing) title.textContent = store.doc.meta.title;
    dot.hidden = !store.ui.dirty;
    document.title = `${store.ui.dirty ? '\u2022 ' : ''}${store.doc.meta.title} \u2013 GRIDCoder`;
  };
  store.on('meta', syncTitle);
  store.on('dirty', syncTitle);
  syncTitle();

  const gear = h('button', { type: 'button', class: 'icon-btn mb-gear', title: 'Settings', 'aria-label': 'Settings', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, '\u2699');
  gear.addEventListener('click', () => { if (open && open.btn === gear) closeAll(); else openMenu(gear, SETTINGS, { alignRight: true }); });
  gear.addEventListener('keydown', (e) => { if (['ArrowDown', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu(gear, SETTINGS, { focusFirst: true, alignRight: true }); } });
  // agent bridge status (only shown when the page was served by the MCP server)
  if (bridge.available) {
    const pill = h('button', { type: 'button', class: 'agent-pill', 'aria-live': 'polite' }, h('span', { class: 'agent-dot' }), h('span', { class: 'agent-text' }, 'Agent'));
    const TEXT = {
      connecting: ['Connecting\u2026', 'Connecting to the GRIDCoder MCP server'],
      connected: ['Agent ready', 'Connected to the MCP server. AI agents can build and edit this diagram. Click to turn off.'],
      off: ['Agent off', 'Agent access is turned off. Click to turn it on.'],
      stale: ['Reload', 'The MCP server restarted with a new key. Click to reload the page.'],
    };
    const paint = () => {
      const s = bridge.status();
      const [text, tip] = TEXT[s] || TEXT.connecting;
      pill.dataset.state = s;
      pill.title = tip;
      pill.querySelector('.agent-text').textContent = text;
    };
    pill.addEventListener('click', () => {
      const s = bridge.status();
      if (s === 'stale') { store.setDirty(false); location.reload(); return; }
      if (s === 'connected' || s === 'off') prefs.set('agent', s === 'off');
    });
    bridge.on(paint);
    paint();
    bar.append(pill);
  }
  bar.append(gear);

  document.addEventListener('pointerdown', (e) => {
    if (!open) return;
    if (e.target.closest('.menu-panel') || open.btn.contains(e.target)) return;
    closeAll();
  }, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', () => closeAll());
}
