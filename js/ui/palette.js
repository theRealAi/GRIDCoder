// Command palette (Ctrl+K or "/"): every action, searchable.
import { COMMANDS, shortcutLabel, hooks } from '../commands.js';
import { h } from '../util.js';

let openPalette = null;

function score(label, q) {
  const l = label.toLowerCase();
  let total = 0;
  for (const t of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    if (l.startsWith(t)) total += 100;
    else if (l.split(/[^a-z0-9]+/).some((w) => w.startsWith(t))) total += 70;
    else if (l.includes(t)) total += 40;
    else return 0;
  }
  return total || 1;
}

function open() {
  if (openPalette) { openPalette(); return; }
  const prevFocus = document.activeElement;
  const input = h('input', { type: 'text', class: 'pal-input', placeholder: 'Type a command\u2026', 'aria-label': 'Command palette', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list', autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'pal-list', id: 'pal-list', role: 'listbox' });
  const box = h('div', { class: 'palette', role: 'dialog', 'aria-label': 'Command palette' }, input, list);
  const back = h('div', { class: 'palette-back' }, box);
  document.getElementById('overlay').append(back);

  const cmds = COMMANDS.filter((c) => !c.hidden);
  let rows = [];
  let active = 0;

  const render = () => {
    const q = input.value.trim();
    const matched = q ? cmds.map((c) => [score(c.label, q), c]).filter((x) => x[0]).sort((a, b) => b[0] - a[0]).map((x) => x[1]) : cmds;
    list.textContent = '';
    rows = matched.map((c, i) => {
      const enabled = !c.enabled || c.enabled();
      const el = h('div', { class: 'pal-item' + (enabled ? '' : ' disabled'), role: 'option', id: `pal-${i}` },
        h('span', {}, (c.checked && c.checked() ? '\u2713 ' : '') + c.label), h('span', { class: 'pal-key' }, shortcutLabel(c)));
      el.addEventListener('click', () => run(c));
      el.addEventListener('pointermove', () => setActive(i, false));
      list.append(el);
      return { c, el };
    });
    if (!rows.length) list.append(h('div', { class: 'pk-empty' }, 'No matching commands.'));
    active = 0;
    setActive(0, false);
  };
  const setActive = (i, scroll = true) => {
    if (!rows.length) return;
    active = (i + rows.length) % rows.length;
    rows.forEach((r, k) => { r.el.classList.toggle('active', k === active); r.el.setAttribute('aria-selected', String(k === active)); });
    input.setAttribute('aria-activedescendant', rows[active].el.id);
    if (scroll) rows[active].el.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    back.remove();
    openPalette = null;
    prevFocus?.focus?.();
  };
  const run = (c) => {
    if (c.enabled && !c.enabled()) return;
    close();
    setTimeout(() => c.run(), 0);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (rows[active]) run(rows[active].c); }
    else if (e.key === 'Tab') e.preventDefault();
  };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  input.addEventListener('input', render);
  openPalette = close; // toggling: second call closes
  render();
  input.focus();
}

export function initPalette() { hooks.palette = open; }
