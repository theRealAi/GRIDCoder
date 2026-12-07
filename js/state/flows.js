// Subflows: operations on the multi-flow document model (open, create, rename, delete).
import { store, ROOT_FLOW } from './store.js';
import { history } from './history.js';
import { makeNode } from '../graph/nodes.js';
import { getPorts } from '../graph/ports.js';
import { fitView } from './actions.js';
import { uid } from '../util.js';
import { toast } from '../ui/toast.js';

/** A fresh flow body: Start -> End, named so codegen emits a function with that name. */
function starterGraph(name) {
  const tb = store.doc.settings.layout === 'TB';
  const start = makeNode('flow.start', 0, 0, { data: { kind: 'main()', name } });
  const end = makeNode('flow.end', tb ? 0 : 290, tb ? 135 : 0, { data: { value: '' } });
  const edge = {
    id: uid('e'),
    from: { node: start.id, port: getPorts(start).outputs[0].id },
    to: { node: end.id, port: getPorts(end).inputs[0].id },
    label: '',
  };
  return { nodes: [start, end], edges: [edge] };
}

export function createFlow(name) {
  const f = store.addFlow({ id: uid('f'), name, ...starterGraph(name) });
  return f;
}

function isFreshViewport(v) { return !v || (v.x === 0 && v.y === 0 && v.zoom === 1); }

/** Make `id` the live flow (one undo step). Opens it as a tab. */
export function openFlow(id, { trail = null } = {}) {
  store.ensureTab(id);
  if (id === store.ui.flowId) { store.emit('flow'); return true; }
  if (!store.enterFlow(id, { trail })) return false;
  store.ensureTab(id);
  if (isFreshViewport(store.doc.viewport)) fitView();
  history.commit();
  return true;
}

/** Close a flow tab. Main stays unless it is the only tab. */
export function closeFlowTab(id) {
  if (id === ROOT_FLOW && store.ui.tabs.length <= 1) return false;
  const tabs = store.ui.tabs.filter((t) => t !== id);
  if (!tabs.includes(ROOT_FLOW)) tabs.unshift(ROOT_FLOW);
  store.ui.tabs = tabs.length ? tabs : [ROOT_FLOW];
  if (store.ui.flowId === id) {
    const fallback = store.ui.tabs[store.ui.tabs.length - 1] || ROOT_FLOW;
    openFlow(fallback, { trail: fallback === ROOT_FLOW ? [ROOT_FLOW] : [ROOT_FLOW, fallback] });
  } else {
    store.emit('flow');
  }
  return true;
}

/** Drill into a "Subflow / Call Function" node, creating the flow on first use. */
export function openSubflow(nodeId) {
  const n = store.node(nodeId);
  if (!n || n.type !== 'flow.subflow') return false;
  const name = String(n.data.name || '').trim();
  if (!name) {
    toast('Give this node a "Function / flow" name first (press Enter to edit it), then open it.', { kind: 'error' });
    return false;
  }
  let f = store.findFlowByName(name);
  const created = !f;
  if (!f) f = createFlow(name);
  openFlow(f.id);
  if (created) toast(`Created subflow "${name}"`, { timeout: 2200 });
  return true;
}

export function exitFlow() {
  if (store.ui.flowId === ROOT_FLOW) { toast('Already at the top-level flow', { timeout: 1500 }); return false; }
  const t = store.ui.trail;
  const parent = t.length >= 2 ? t[t.length - 2] : ROOT_FLOW;
  return openFlow(store.flows.has(parent) || parent === ROOT_FLOW ? parent : ROOT_FLOW);
}

/** Jump straight to a flow from a list (breadcrumb path is root > flow). */
export function goToFlow(id) {
  return openFlow(id, { trail: id === ROOT_FLOW ? [ROOT_FLOW] : [ROOT_FLOW, id] });
}

/** Subflow nodes (across every flow) that call a flow by name. */
export function flowCallers(name) {
  const want = String(name || '').trim().toLowerCase();
  const out = [];
  if (!want) return out;
  for (const f of store.allFlows()) {
    for (const n of f.nodes) {
      if (n.type === 'flow.subflow' && String(n.data.name || '').trim().toLowerCase() === want) out.push({ flow: f, node: n });
    }
  }
  return out;
}

export function nameProblem(name, exceptId = null) {
  const v = String(name || '').trim();
  if (!v) return 'Enter a name';
  if (v.toLowerCase() === 'main') return '"Main" is the top-level flow';
  const clash = store.subflows().find((f) => f.id !== exceptId && f.name.trim().toLowerCase() === v.toLowerCase());
  return clash ? 'A flow with that name already exists' : '';
}

/** Rename a subflow and every call node that references it. */
export function renameFlow(id, name) {
  const f = store.flows.get(id);
  if (!f || id === ROOT_FLOW) return false;
  const v = String(name).trim();
  if (nameProblem(v, id)) return false;
  const old = f.name;
  for (const c of flowCallers(old)) c.node.data.name = v;
  f.name = v;
  // the flow's own Start node usually carries the function name
  for (const n of f.nodes) if (n.type === 'flow.start' && n.data.name === old) n.data.name = v;
  store.emit('flow');
  store.emit('doc');
  history.commit();
  return true;
}

export function deleteFlow(id) {
  if (id === ROOT_FLOW || !store.flows.has(id)) return false;
  store.ui.tabs = store.ui.tabs.filter((t) => t !== id);
  if (store.ui.flowId === id) openFlow(ROOT_FLOW);
  store.removeFlow(id);
  store.emit('flow');
  store.emit('doc');
  history.commit();
  return true;
}
