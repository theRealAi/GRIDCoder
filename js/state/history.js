// Undo / redo via document snapshots. Every user gesture calls history.commit() once,
// so a drag (many mutations) is a single history entry.
import { store } from './store.js';

const MAX = 1000;
let stack = [];
let idx = -1;
let timer = null;

function snap() {
  const d = store.doc;
  return JSON.stringify({ nodes: d.nodes, edges: d.edges, customTypes: d.customTypes, flow: store.flowSnapshot() });
}

function restore(s) {
  const o = JSON.parse(s);
  store.doc.nodes = o.nodes;
  store.doc.edges = o.edges;
  store.doc.customTypes = o.customTypes || [];
  store.flowRestore(o.flow || {});
  store.reindex();
  store.pruneSelection();
  store.ui.rev++;
  store.emit('doc');
  store.emit('sel');
  store.setDirty(true);
  store.emit('history');
}

export const history = {
  /** Start a fresh history from the current document. */
  reset() {
    clearTimeout(timer); timer = null;
    stack = [snap()];
    idx = 0;
    store.emit('history');
  },
  commit() {
    clearTimeout(timer); timer = null;
    const s = snap();
    if (s === stack[idx]) return false;
    stack.length = idx + 1;
    stack.push(s);
    idx++;
    if (stack.length > MAX) { stack.shift(); idx--; }
    store.doc.meta.modified = new Date().toISOString();
    store.setDirty(true);
    store.emit('history');
    return true;
  },
  /** Debounced commit for typing. */
  commitSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => history.commit(), 500);
    store.setDirty(true);
  },
  /** A node's data was edited in place (field typing etc). */
  dataChanged(id) {
    store.emit('node', id);
    history.commitSoon();
  },
  flush() { if (timer) history.commit(); },
  canUndo() { return idx > 0 || !!timer; },
  canRedo() { return idx < stack.length - 1; },
  undo() {
    history.flush();
    if (idx <= 0) return false;
    idx--;
    restore(stack[idx]);
    return true;
  },
  redo() {
    history.flush();
    if (idx >= stack.length - 1) return false;
    idx++;
    restore(stack[idx]);
    return true;
  },
};
