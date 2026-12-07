// Keyboard shortcut editor: click a shortcut, press the new keys. Conflicts are explained and can be reassigned.
import { COMMANDS, keyString, keyProblem, keyOwner, setKeys, resetAllKeys, shortcutLabel, isCustomKey } from '../commands.js';
import { prefs } from '../state/prefs.js';
import { dialog } from './toast.js';
import { h } from '../util.js';

const clean = (s) => s.replace(/\u2026$/, '');

export function keymapDialog() {
  const cmds = COMMANDS.filter((c) => !c.hidden);
  let box = null;
  let capturing = null; // command being recorded
  let notice = null; // { id, text, key, owner }
  let query = '';

  const search = h('input', { type: 'text', class: 'km-search', placeholder: 'Filter commands\u2026', 'aria-label': 'Filter commands', autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'km-list', role: 'list' });
  const status = h('div', { class: 'km-status', role: 'status' });
  const resetAll = h('button', { type: 'button', class: 'btn', onclick: () => { resetAllKeys(); notice = null; render(); } }, 'Reset all to defaults');
  const root = h('div', { class: 'km' },
    h('p', { class: 'pref-note' }, 'Click a shortcut, then press the keys you want. Esc cancels. Some keys (Tab, Enter, Esc, Space, arrows) have fixed jobs on the canvas.'),
    h('div', { class: 'km-bar' }, search, resetAll), list, status);

  const stop = () => {
    capturing = null;
    box?.removeAttribute('data-capturing');
    window.removeEventListener('keydown', onCapture, true);
  };

  function onCapture(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { stop(); render(); return; }
    const key = keyString(e);
    const c = capturing;
    const base = key.split('+').pop();
    if (['control', 'shift', 'alt', 'meta'].includes(base)) return; // wait for the real key
    const problem = keyProblem(c, key);
    if (problem) { stop(); notice = { id: c.id, text: problem }; render(); return; }
    const owner = keyOwner(key, c.id);
    stop();
    if (owner) { notice = { id: c.id, key, owner, text: `Already used by \u201C${clean(owner.label)}\u201D.` }; render(); return; }
    setKeys(c.id, [key]);
    notice = null;
    render();
  }

  function assign(c, key, owner) {
    if (owner) setKeys(owner.id, owner.keys.filter((k) => k !== key));
    setKeys(c.id, [key]);
    notice = null;
    render();
  }

  function render() {
    list.textContent = '';
    const q = query.toLowerCase();
    const rows = cmds.filter((c) => !q || clean(c.label).toLowerCase().includes(q));
    for (const c of rows) {
      const isCap = capturing === c.id;
      const key = h('button', {
        type: 'button', class: 'km-key' + (isCap ? ' recording' : '') + (isCustomKey(c) ? ' custom' : '') + (!c.keys.length ? ' empty' : ''),
        title: 'Click, then press the new shortcut', 'aria-label': `Shortcut for ${clean(c.label)}`,
        onclick: () => { stop(); notice = null; capturing = c; box?.setAttribute('data-capturing', ''); window.addEventListener('keydown', onCapture, true); render(); },
      }, isCap ? 'Press keys\u2026' : (c.keys.length ? shortcutLabel(c) : 'Not set'));
      const unbind = c.keys.length && !isCap ? h('button', { type: 'button', class: 'km-x', title: 'Remove shortcut', 'aria-label': `Remove shortcut for ${clean(c.label)}`, onclick: () => { setKeys(c.id, []); render(); } }, '\u00D7') : null;
      const reset = isCustomKey(c) && !isCap ? h('button', { type: 'button', class: 'km-reset', title: 'Restore the default shortcut', onclick: () => { setKeys(c.id, null); render(); } }, 'Reset') : null;
      const row = h('div', { class: 'km-row', role: 'listitem' }, h('span', { class: 'km-name' }, clean(c.label)), key, unbind, reset);
      list.append(row);
      if (notice && notice.id === c.id) {
        const n = h('div', { class: 'km-note' }, h('span', {}, notice.text));
        if (notice.owner) {
          n.append(h('button', { type: 'button', class: 'btn', onclick: () => assign(c, notice.key, notice.owner) }, 'Reassign'),
            h('button', { type: 'button', class: 'btn', onclick: () => { notice = null; render(); } }, 'Cancel'));
        }
        list.append(n);
      }
    }
    if (!rows.length) list.append(h('div', { class: 'km-empty' }, 'No commands match.'));
    const n = Object.keys(prefs.get('keymap') || {}).length;
    status.textContent = n ? `${n} customised shortcut${n === 1 ? '' : 's'}` : 'Using default shortcuts';
  }

  search.addEventListener('input', () => { query = search.value.trim(); render(); });
  render();

  const done = dialog({
    title: 'Customize keyboard shortcuts', width: 600, cls: 'dlg-km',
    body: root,
    buttons: [{ label: 'Done', value: true, primary: true }],
  });
  box = document.querySelector('.dlg-km');
  done.then(stop);
  return done;
}
