// Toasts and a small promise-based dialog.
import { h } from '../util.js';

export function toast(message, { actions = [], timeout = 3200, kind = 'info' } = {}) {
  const host = document.getElementById('toasts');
  const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, h('span', {}, message));
  for (const a of actions) {
    el.append(h('button', { type: 'button', class: 'toast-btn', onclick: () => { el.remove(); a.run(); } }, a.label));
  }
  host.append(el);
  if (timeout) setTimeout(() => el.remove(), actions.length ? Math.max(timeout, 8000) : timeout);
  return el;
}

/**
 * dialog({title, body, buttons}) -> Promise<value | null>
 * body may be a string or a Node. Esc resolves null; Enter triggers the primary button.
 */
export function dialog({ title, body, buttons = [{ label: 'OK', value: true, primary: true }], width = 420, cls = '' }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const overlay = document.getElementById('overlay');
    const btns = buttons.map((b) => h('button', {
      type: 'button', class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '') + (b.left ? ' left' : ''),
      onclick: () => finish(b.value),
    }, b.label));
    // body may be a string, a Node, or (api) => Node where api = { close(value), buttons }
    const api = { close: (v) => finish(v), buttons: btns };
    const made = typeof body === 'function' ? body(api) : body;
    const content = typeof made === 'string' ? h('p', { class: 'dlg-text' }, made) : made;
    const box = h('div', { class: `dlg ${cls}`.trim(), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: { width: width + 'px' } },
      h('h2', {}, title), content, h('div', { class: 'dlg-actions' }, btns));
    const back = h('div', { class: 'dlg-back' }, box);
    overlay.append(back);
    const finish = (v) => {
      window.removeEventListener('keydown', onKey, true);
      back.remove();
      prevFocus?.focus?.();
      resolve(v);
    };
    const onKey = (e) => {
      if (box.hasAttribute('data-capturing')) return; // a widget inside is recording a key press
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
      else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) {
        const i = buttons.findIndex((b) => b.primary);
        if (i >= 0 && !btns[i].disabled) { e.preventDefault(); finish(buttons[i].value); }
      } else if (e.key === 'Tab') {
        const f = [...box.querySelectorAll('button, input, select, textarea')].filter((x) => !x.disabled);
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) finish(null); });
    (box.querySelector('input, select, textarea') || btns.find((_, i) => buttons[i].primary) || btns[0])?.focus();
  });
}
