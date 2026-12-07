// App-level preferences (not part of a document). Persisted in localStorage.
const KEY = 'gridcoder.prefs';

const DEFAULTS = {
  keymap: {}, // user shortcut overrides: { commandId: ['ctrl+shift+x', ...] }
  hints: true, // show validation hint badges on nodes
  agent: true, // let AI agents connected through the MCP server edit the diagram
  wheel: 'zoom', // 'zoom' = mouse wheel zooms at the cursor, 'pan' = wheel scrolls the canvas (Ctrl+wheel zooms)
  place: 'dblclick', // 'dblclick' | 'click' — how empty-canvas opens the node picker
};

let data = { ...DEFAULTS };
try {
  data = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch { /* ignore */ }

const listeners = new Set();

export const prefs = {
  get: (k) => data[k],
  set(k, v) {
    data[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
    for (const fn of listeners) fn(k, v);
  },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
