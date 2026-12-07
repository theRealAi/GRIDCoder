import { N, F } from './helpers.js';

export default [
  N('ui.render', 'Render Component', 'ui', {
    icon: '\u25A2', kw: ['react', 'vue', 'component', 'view', 'jsx', 'draw', 'display'],
    fields: [F.text('component', 'Component', '<UserCard />'), F.text('props', 'Props', 'user')],
    summary: (d) => d.component || '',
  }),
  N('ui.state', 'State Update (store / hook)', 'ui', {
    icon: '\u21C5', kw: ['redux', 'setState', 'useState', 'zustand', 'pinia', 'store', 'dispatch'],
    fields: [F.text('store', 'Store / hook', 'useCart'), F.text('change', 'Change', 'items.push(item)')],
    summary: (d) => d.change || d.store || '',
  }),
  N('ui.route', 'Route / Navigate', 'ui', {
    icon: '\u279C', out: [], kw: ['router', 'navigate', 'redirect', 'link', 'history', 'page'],
    fields: [F.text('to', 'Destination', '/dashboard')],
    summary: (d) => d.to || '',
  }),
  N('ui.form', 'Form Submit', 'ui', {
    icon: '\u2709', out: ['valid:flow|valid', 'invalid:flow|invalid'], kw: ['form', 'submit', 'input', 'fields', 'validation'],
    fields: [F.text('form', 'Form', 'login-form')],
    summary: (d) => d.form || '',
    nextBy: { valid: ['net.http', 'ui.state'], invalid: ['ui.render', 'err.log'] },
  }),
  N('ui.storage', 'Local Storage / Cookie', 'ui', {
    icon: '\u25A5', kw: ['localstorage', 'sessionstorage', 'cookie', 'indexeddb', 'persist'],
    fields: [F.sel('op', 'Operation', ['get', 'set', 'remove'], 'get'), F.text('key', 'Key', 'token')],
    summary: (d) => `${d.op || 'get'} ${d.key || ''}`.trim(),
  }),
  N('ui.dom', 'DOM Operation', 'ui', {
    icon: '\u2317', kw: ['querySelector', 'element', 'class', 'innerHTML', 'append', 'focus'],
    fields: [F.text('selector', 'Selector', '#app'), F.text('op', 'Operation', 'classList.add("open")')],
    summary: (d) => d.selector || '',
  }),
  N('ui.anim', 'Animation / Transition', 'ui', {
    icon: '\u2735', kw: ['css', 'motion', 'tween', 'fade', 'slide', 'animate'],
    fields: [F.text('effect', 'Effect', 'fade-in'), F.num('ms', 'Duration (ms)', 300, 0)],
    summary: (d) => (d.effect ? `${d.effect} ${d.ms || ''}ms` : ''),
  }),
];
