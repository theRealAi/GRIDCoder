// In-app file dialogs: Open (browser library, recent files, device, drag & drop) and Save As.
import { h } from '../util.js';
import { dialog } from './toast.js';
import { prefs } from '../state/prefs.js';

function ago(ts) {
  if (!ts) return '';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return new Date(ts).toLocaleDateString();
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * Open dialog. `lib` and `recent` are arrays supplied by persistence.js with delete callbacks.
 * Resolves to { kind: 'library'|'recent', entry } | { kind: 'device' } | { kind: 'file', file } | null.
 */
export function openDialog({ library, recent, onDeleteLibrary, onRemoveRecent }) {
  let tab = library.length || !recent.length ? 'library' : 'recent';
  let query = '';
  let sel = 0;
  let picked = null; // set when a drop happens
  let api;

  const list = h('div', { class: 'fd-list', role: 'listbox', 'aria-label': 'Diagrams', tabindex: '-1' });
  const search = h('input', { type: 'search', class: 'fd-search', placeholder: 'Search…', 'aria-label': 'Search diagrams', autocomplete: 'off' });
  const tabBtns = {
    library: h('button', { type: 'button', class: 'seg-btn', role: 'tab', onclick: () => setTab('library') }),
    recent: h('button', { type: 'button', class: 'seg-btn', role: 'tab', onclick: () => setTab('recent') }),
  };

  const items = () => {
    const src = tab === 'library' ? library : recent;
    const q = query.trim().toLowerCase();
    const rows = src.filter((e) => !q || e.name.toLowerCase().includes(q));
    return rows.sort((a, b) => (b.modified || b.time || 0) - (a.modified || a.time || 0));
  };

  const updateOpenBtn = () => { if (api) api.buttons[1].disabled = !items()[sel]; };

  function setTab(t) {
    tab = t; sel = 0;
    render();
  }

  function render() {
    tabBtns.library.textContent = `Browser library (${library.length})`;
    tabBtns.recent.textContent = `Recent files (${recent.length})`;
    for (const [k, b] of Object.entries(tabBtns)) { b.classList.toggle('on', k === tab); b.setAttribute('aria-selected', String(k === tab)); }
    const rows = items();
    sel = Math.min(sel, Math.max(0, rows.length - 1));
    list.textContent = '';
    if (!rows.length) {
      const msg = query
        ? 'No diagrams match your search.'
        : tab === 'library'
          ? 'Nothing saved in this browser yet. Use File \u2192 Save As\u2026 and choose \u201CBrowser library\u201D.'
          : 'No recently opened files.';
      list.append(h('div', { class: 'fd-empty' }, msg));
    }
    rows.forEach((e, i) => {
      const meta = tab === 'library'
        ? `${plural(e.nodes || 0, 'node')} \u00B7 ${plural(e.edges || 0, 'wire')} \u00B7 ${ago(e.modified)}`
        : `${e.handle ? 'Device file' : 'Saved copy'} \u00B7 ${ago(e.time)}`;
      let armed = false;
      const del = h('button', { type: 'button', class: 'fd-del', title: tab === 'library' ? 'Delete from library' : 'Remove from recent', 'aria-label': 'Remove' }, '\u2715');
      del.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (tab === 'library' && !armed) {
          armed = true; del.textContent = 'Delete?'; del.classList.add('armed');
          setTimeout(() => { if (del.isConnected) { armed = false; del.textContent = '\u2715'; del.classList.remove('armed'); } }, 2500);
          return;
        }
        if (tab === 'library') { await onDeleteLibrary(e); library.splice(library.indexOf(e), 1); }
        else { await onRemoveRecent(e); recent.splice(recent.indexOf(e), 1); }
        render();
      });
      const row = h('div', {
        class: 'fd-row' + (i === sel ? ' sel' : ''), role: 'option', 'aria-selected': String(i === sel), tabindex: '-1',
        onclick: () => { sel = i; render(); },
        ondblclick: () => { sel = i; api.close('open'); },
      },
      h('span', { class: 'fd-ico', 'aria-hidden': 'true' }, tab === 'library' ? '\u25A4' : '\u2750'),
      h('span', { class: 'fd-main' }, h('span', { class: 'fd-name' }, e.name), h('span', { class: 'fd-meta' }, meta)),
      del);
      list.append(row);
    });
    list.querySelector('.fd-row.sel')?.scrollIntoView({ block: 'nearest' });
    updateOpenBtn();
  }

  search.addEventListener('input', () => { query = search.value; sel = 0; render(); });
  search.addEventListener('keydown', (e) => {
    const n = items().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(n - 1, sel + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
  });

  const body = (a) => {
    api = a;
    const zone = h('div', { class: 'fd-drop' },
      h('div', { class: 'fd-drop-t' }, 'Drop a .cflow file here'),
      h('button', { type: 'button', class: 'btn', onclick: () => api.close('device') }, 'Browse this device\u2026'));
    for (const ev of ['dragenter', 'dragover']) {
      zone.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.add('over'); });
    }
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      zone.classList.remove('over');
      const f = e.dataTransfer?.files?.[0];
      if (f) { picked = f; api.close('file'); }
    });
    const root = h('div', { class: 'fd' },
      zone,
      h('div', { class: 'fd-bar' },
        h('div', { class: 'seg', role: 'tablist' }, tabBtns.library, tabBtns.recent),
        search),
      list);
    queueMicrotask(() => { render(); search.focus(); });
    return root;
  };

  return dialog({
    title: 'Open diagram',
    width: 560,
    cls: 'dlg-file',
    body,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Open', value: 'open', primary: true }],
  }).then((v) => {
    if (v === 'device') return { kind: 'device' };
    if (v === 'file') return { kind: 'file', file: picked };
    if (v === 'open') { const e = items()[sel]; return e ? { kind: tab, entry: e } : null; }
    return null;
  });
}

/**
 * Save As dialog. Resolves to { name, where: 'library' | 'device' } or null.
 * `libraryNames` is a list of existing library entries (for overwrite warnings).
 */
export function saveDialog({ name, where, library, currentId, canPickFile }) {
  const input = h('input', { type: 'text', class: 'fd-name-input', id: 'fd-name', value: name, maxlength: '120', autocomplete: 'off', spellcheck: 'false' });
  const warn = h('div', { class: 'fd-warn', role: 'status' });
  let choice = where;
  let api;

  const clash = () => {
    const v = input.value.trim().toLowerCase();
    return library.find((e) => e.name.toLowerCase() === v && e.id !== currentId);
  };
  const refresh = () => {
    const bad = !input.value.trim();
    if (api) api.buttons[1].disabled = bad;
    const c = choice === 'library' && clash();
    warn.textContent = c ? `\u201C${c.name}\u201D already exists in your library and will be replaced.` : '';
    warn.hidden = !c;
    for (const r of radios) r.el.classList.toggle('on', r.value === choice);
  };

  const radios = [];
  const card = (value, title, desc) => {
    const r = h('input', { type: 'radio', name: 'fd-where', value, checked: choice === value, onchange: () => { choice = value; refresh(); } });
    const el = h('label', { class: 'fd-card' }, r, h('span', { class: 'fd-card-t' }, title), h('span', { class: 'fd-card-d' }, desc));
    radios.push({ value, el });
    return el;
  };

  input.addEventListener('input', refresh);
  const body = (a) => {
    api = a;
    queueMicrotask(() => { refresh(); input.focus(); input.select(); });
    return h('div', { class: 'dlg-form' },
      h('div', { class: 'field' }, h('label', { for: 'fd-name' }, 'Name'),
        h('div', { class: 'fd-name-row' }, input, h('span', { class: 'fd-ext' }, '.cflow'))),
      h('div', { class: 'field' }, h('span', { class: 'fd-label' }, 'Save to'),
        h('div', { class: 'fd-cards' },
          card('library', 'Browser library', 'Kept inside this browser. Always available from File \u2192 Open, nothing to download.'),
          card('device', 'This device', canPickFile ? 'Choose a folder and save a .cflow file you can share or back up.' : 'Downloads a .cflow file you can share or back up.'))),
      warn);
  };

  return dialog({
    title: 'Save diagram',
    width: 460,
    body,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
  }).then((v) => {
    if (v !== 'save') return null;
    prefs.set('saveWhere', choice);
    return { name: input.value.trim(), where: choice };
  });
}
