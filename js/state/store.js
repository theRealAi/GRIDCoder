// Single source of truth: document model + selection + UI state + pub/sub.
//
// Events: 'doc' (structure/content changed), 'node' (one node's data changed, payload id),
//         'sel', 'view', 'settings', 'meta', 'dirty', 'history'.

export const DEFAULT_SETTINGS = {
  grid: { style: 'dots', spacing: 24, snap: true },
  layout: 'LR',
  theme: 'system',
  edgeStyle: 'bezier',
  portLabels: false,
  guides: true,
};

export function newDoc() {
  const now = new Date().toISOString();
  return {
    format: 'gridcoder',
    version: 1,
    meta: { title: 'Untitled', created: now, modified: now },
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    edges: [],
    customTypes: [],
  };
}

/** Validate + fill defaults. Unknown fields are preserved (forward compatible). */
export function normalizeDoc(d) {
  if (!d || typeof d !== 'object' || d.format !== 'gridcoder') {
    throw new Error('Not a GRIDCoder document.');
  }
  d.format = 'gridcoder';
  d.version = d.version || 1; // migrations would branch on d.version here
  d.meta = { title: 'Untitled', created: new Date().toISOString(), modified: new Date().toISOString(), ...d.meta };
  const s = d.settings || {};
  d.settings = { ...DEFAULT_SETTINGS, ...s, grid: { ...DEFAULT_SETTINGS.grid, ...(s.grid || {}) } };
  d.viewport = { x: 0, y: 0, zoom: 1, ...d.viewport };
  d.nodes = Array.isArray(d.nodes) ? d.nodes : [];
  d.edges = Array.isArray(d.edges) ? d.edges : [];
  d.customTypes = Array.isArray(d.customTypes) ? d.customTypes : [];
  fixGraph(d);
  // Subflows: { id: { id, name, nodes, edges } }. The root flow is always d.nodes / d.edges.
  const flows = {};
  if (d.flows && typeof d.flows === 'object') {
    for (const [id, f] of Object.entries(d.flows)) {
      if (!f || id === 'root') continue;
      const flow = { id, name: String(f.name || id), nodes: Array.isArray(f.nodes) ? f.nodes : [], edges: Array.isArray(f.edges) ? f.edges : [], viewport: { x: 0, y: 0, zoom: 1, ...f.viewport } };
      fixGraph(flow);
      flows[id] = flow;
    }
  }
  d.flows = flows;
  return d;
}

function fixGraph(g) {
  for (const n of g.nodes) {
    n.x = +n.x || 0; n.y = +n.y || 0;
    n.w = +n.w || 200; n.h = +n.h || 60;
    n.data = n.data || {};
    n.collapsed = !!n.collapsed;
    if (n.parent === undefined) n.parent = null;
    if (n.color === undefined) n.color = null;
  }
  for (const e of g.edges) { if (e.label == null) e.label = ''; }
}

export const ROOT_FLOW = 'root';
export const ROOT_NAME = 'Main';

/** Move d.flows (a plain object) into a Map and drop it from the document. */
function loadFlows(d) {
  const m = new Map(Object.entries(d.flows || {}));
  delete d.flows;
  return m;
}

class Store {
  constructor() {
    this.listeners = {};
    this.sel = { nodes: new Set(), edges: new Set() };
    this.ui = {
      expanded: new Set(), // nodes whose inline config is open
      dirty: false,
      fileHandle: null,
      fileName: null,
      libraryId: null, // id of the browser-library entry this document was opened from / saved to
      minimap: false,
      rev: 0, // bumps on wholesale document replacement / undo / redo
      flowId: ROOT_FLOW, // which flow doc.nodes / doc.edges currently show
      trail: [ROOT_FLOW], // breadcrumb path of flow ids, root first
      tabs: [ROOT_FLOW], // open flow tabs (Main first; subflows get their own coloured tab)
    };
    // Every flow that is not the live one (plus every subflow, kept in sync by flushFlow()):
    // id -> { id, name, nodes, edges, viewport }. The root flow is only here while you are inside a subflow.
    this.flows = new Map();
    this.nodeMap = new Map();
    this.edgeMap = new Map();
    this.doc = normalizeDoc(newDoc());
    this.flows = loadFlows(this.doc);
    this.reindex();
  }

  on(evt, fn) {
    (this.listeners[evt] ||= []).push(fn);
    return () => { this.listeners[evt] = this.listeners[evt].filter((f) => f !== fn); };
  }
  emit(evt, payload) {
    const l = this.listeners[evt];
    if (l) for (const fn of [...l]) fn(payload);
  }

  setDoc(doc) {
    this.doc = normalizeDoc(doc);
    this.flows = loadFlows(this.doc);
    this.ui.flowId = ROOT_FLOW;
    this.ui.trail = [ROOT_FLOW];
    this.ui.tabs = [ROOT_FLOW];
    this.reindex();
    this.sel.nodes.clear();
    this.sel.edges.clear();
    this.ui.expanded.clear();
    this.ui.rev++;
    this.emit('settings');
    this.emit('meta');
    this.emit('flow');
    this.emit('doc');
    this.emit('view');
    this.emit('sel');
  }

  // ---- flows (subflows) ----
  /** Write the live nodes/edges back into their flow entry (no-op for the root flow). */
  flushFlow() {
    if (this.ui.flowId === ROOT_FLOW) return;
    const f = this.flows.get(this.ui.flowId);
    if (f) { f.nodes = this.doc.nodes; f.edges = this.doc.edges; f.viewport = this.doc.viewport; }
  }
  flowName(id = this.ui.flowId) {
    return id === ROOT_FLOW ? ROOT_NAME : (this.flows.get(id)?.name || id);
  }
  /** Every flow with up-to-date content: root first, then subflows. */
  allFlows() {
    this.flushFlow();
    const live = this.ui.flowId === ROOT_FLOW;
    const root = live ? { nodes: this.doc.nodes, edges: this.doc.edges } : this.flows.get(ROOT_FLOW);
    const out = [{ id: ROOT_FLOW, name: ROOT_NAME, nodes: root.nodes, edges: root.edges }];
    for (const f of this.flows.values()) if (f.id !== ROOT_FLOW) out.push(f);
    return out;
  }
  subflows() { return [...this.flows.values()].filter((f) => f.id !== ROOT_FLOW); }
  findFlowByName(name) {
    const want = String(name || '').trim().toLowerCase();
    return want ? this.subflows().find((f) => f.name.trim().toLowerCase() === want) || null : null;
  }
  addFlow(flow) {
    this.flows.set(flow.id, { viewport: { x: 0, y: 0, zoom: 1 }, ...flow });
    return this.flows.get(flow.id);
  }
  removeFlow(id) { this.flows.delete(id); }

  /** Switch which flow is live. `trail` overrides the breadcrumb path. Returns false if unknown. */
  enterFlow(id, { trail = null } = {}) {
    if (id === this.ui.flowId) return false;
    const target = this.flows.get(id);
    if (!target) return false;
    if (this.ui.flowId === ROOT_FLOW) {
      this.flows.set(ROOT_FLOW, { id: ROOT_FLOW, name: ROOT_NAME, nodes: this.doc.nodes, edges: this.doc.edges, viewport: this.doc.viewport });
    } else this.flushFlow();
    this.doc.nodes = target.nodes;
    this.doc.edges = target.edges;
    this.doc.viewport = target.viewport || { x: 0, y: 0, zoom: 1 };
    if (id === ROOT_FLOW) this.flows.delete(ROOT_FLOW);
    this.ui.flowId = id;
    if (trail) this.ui.trail = trail;
    else if (id === ROOT_FLOW) this.ui.trail = [ROOT_FLOW];
    else {
      const i = this.ui.trail.indexOf(id);
      this.ui.trail = i >= 0 ? this.ui.trail.slice(0, i + 1) : [...this.ui.trail, id];
    }
    this.reindex();
    this.sel.nodes.clear();
    this.sel.edges.clear();
    this.ui.expanded.clear();
    this.ui.rev++;
    this.emit('flow');
    this.emit('doc');
    this.emit('view');
    this.emit('sel');
    return true;
  }

  /** The whole document as a plain object for saving: root in nodes/edges, subflows under `flows`. */
  exportDoc() {
    this.flushFlow();
    const live = this.ui.flowId === ROOT_FLOW;
    const root = live ? { nodes: this.doc.nodes, edges: this.doc.edges, viewport: this.doc.viewport } : this.flows.get(ROOT_FLOW);
    const flows = {};
    for (const f of this.flows.values()) {
      if (f.id !== ROOT_FLOW) flows[f.id] = { id: f.id, name: f.name, nodes: f.nodes, edges: f.edges };
    }
    const out = { ...this.doc, nodes: root.nodes, edges: root.edges, viewport: root.viewport };
    if (Object.keys(flows).length) out.flows = flows; else delete out.flows;
    return out;
  }

  /** Flow bookkeeping for undo snapshots (the live flow's graph is stored separately by history). */
  flowSnapshot() {
    this.flushFlow();
    const others = {};
    for (const f of this.flows.values()) {
      if (f.id !== this.ui.flowId) others[f.id] = { id: f.id, name: f.name, nodes: f.nodes, edges: f.edges };
    }
    return { flowId: this.ui.flowId, trail: this.ui.trail, tabs: [...this.ui.tabs], activeName: this.flowName(), flows: others };
  }
  flowRestore(o) {
    const prev = this.ui.flowId;
    const flows = new Map();
    for (const f of Object.values(o.flows || {})) flows.set(f.id, { viewport: { x: 0, y: 0, zoom: 1 }, ...f });
    const id = o.flowId || ROOT_FLOW;
    if (id !== ROOT_FLOW) {
      flows.set(id, { id, name: o.activeName || id, nodes: this.doc.nodes, edges: this.doc.edges, viewport: this.doc.viewport });
    }
    // keep per-flow viewports we already know about
    for (const [k, f] of flows) { const old = this.flows.get(k); if (old?.viewport) f.viewport = old.viewport; }
    this.flows = flows;
    this.ui.flowId = id;
    this.ui.trail = o.trail || [ROOT_FLOW];
    const known = new Set([ROOT_FLOW, ...flows.keys()]);
    const tabs = (o.tabs || [ROOT_FLOW, id]).filter((t) => known.has(t));
    this.ui.tabs = tabs.includes(ROOT_FLOW) ? tabs : [ROOT_FLOW, ...tabs];
    if (!this.ui.tabs.includes(id)) this.ui.tabs.push(id);
    if (id !== prev) {
      this.doc.viewport = { x: 0, y: 0, zoom: 1 };
      if (id !== ROOT_FLOW) flows.get(id).viewport = this.doc.viewport;
      this.emit('view');
    }
    this.emit('flow');
  }

  /** Keep a flow visible as a tab (Main always stays first). */
  ensureTab(id) {
    let tabs = this.ui.tabs.filter((t) => t === ROOT_FLOW || this.flows.has(t) || t === this.ui.flowId);
    if (!tabs.includes(ROOT_FLOW)) tabs = [ROOT_FLOW, ...tabs];
    if (!tabs.includes(id) && (id === ROOT_FLOW || this.flows.has(id) || id === this.ui.flowId)) tabs = [...tabs, id];
    this.ui.tabs = tabs;
  }

  reindex() {
    this.nodeMap = new Map(this.doc.nodes.map((n) => [n.id, n]));
    this.edgeMap = new Map(this.doc.edges.map((e) => [e.id, e]));
  }

  node(id) { return this.nodeMap.get(id); }
  edge(id) { return this.edgeMap.get(id); }

  touch() {
    this.doc.meta.modified = new Date().toISOString();
    this.emit('doc');
  }
  setDirty(v) {
    this.ui.dirty = v;
    this.emit('dirty');
  }

  // ---- mutations ----
  addNode(n) {
    this.doc.nodes.push(n);
    this.nodeMap.set(n.id, n);
    return n;
  }
  hasEdge(from, to, ignoreId = null) {
    return this.doc.edges.some(
      (e) => e.id !== ignoreId && e.from.node === from.node && e.from.port === from.port &&
        e.to.node === to.node && e.to.port === to.port
    );
  }
  addEdge(e) {
    this.doc.edges.push(e);
    this.edgeMap.set(e.id, e);
    return e;
  }
  removeEdges(ids) {
    const set = new Set(ids);
    this.doc.edges = this.doc.edges.filter((e) => !set.has(e.id));
    for (const id of set) { this.edgeMap.delete(id); this.sel.edges.delete(id); }
  }
  removeNodes(ids) {
    const set = new Set(ids);
    this.doc.nodes = this.doc.nodes.filter((n) => !set.has(n.id));
    const dead = this.doc.edges.filter((e) => set.has(e.from.node) || set.has(e.to.node)).map((e) => e.id);
    this.removeEdges(dead);
    for (const n of this.doc.nodes) if (n.parent && set.has(n.parent)) n.parent = null;
    for (const id of set) { this.nodeMap.delete(id); this.sel.nodes.delete(id); this.ui.expanded.delete(id); }
  }

  childrenOf(id, deep = true) {
    const out = [];
    const walk = (pid) => {
      for (const n of this.doc.nodes) {
        if (n.parent === pid) { out.push(n); if (deep) walk(n.id); }
      }
    };
    walk(id);
    return out;
  }

  isHidden(n) {
    let p = n.parent;
    let guard = 0;
    while (p && guard++ < 50) {
      const pn = this.nodeMap.get(p);
      if (!pn) return false;
      if (pn.collapsed) return true;
      p = pn.parent;
    }
    return false;
  }

  // ---- selection ----
  selectNodes(ids, { add = false, toggle = false } = {}) {
    if (toggle) {
      for (const id of ids) {
        if (this.sel.nodes.has(id)) this.sel.nodes.delete(id); else this.sel.nodes.add(id);
      }
    } else {
      if (!add) { this.sel.nodes.clear(); this.sel.edges.clear(); }
      for (const id of ids) this.sel.nodes.add(id);
    }
    this.emit('sel');
  }
  selectEdges(ids, { add = false } = {}) {
    if (!add) { this.sel.nodes.clear(); this.sel.edges.clear(); }
    for (const id of ids) this.sel.edges.add(id);
    this.emit('sel');
  }
  clearSelection() {
    if (!this.sel.nodes.size && !this.sel.edges.size) return;
    this.sel.nodes.clear();
    this.sel.edges.clear();
    this.emit('sel');
  }
  pruneSelection() {
    for (const id of [...this.sel.nodes]) if (!this.nodeMap.has(id)) this.sel.nodes.delete(id);
    for (const id of [...this.sel.edges]) if (!this.edgeMap.has(id)) this.sel.edges.delete(id);
  }
}

export const store = new Store();
