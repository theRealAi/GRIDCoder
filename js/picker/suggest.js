// Context-aware filtering and ranking for the node picker (spec section 7).
import { NODE_TYPES, CATEGORY_MAP, getDef, isAnnotation } from '../catalog/index.js';
import { store } from '../state/store.js';
import { findPort, portsCompatible } from '../graph/ports.js';
import { makeNode } from '../graph/nodes.js';
import { resolvePorts } from '../catalog/index.js';

// Port semantics fallback when a node type declares no explicit suggestions.
const BY_PORT_TYPE = {
  flow: ['flow.process', 'flow.decision', 'err.log', 'flow.end'],
  data: ['logic.transform', 'logic.filter', 'logic.validate', 'net.respond'],
  error: ['err.log', 'err.retry', 'err.fallback', 'err.throw', 'net.respond'],
  event: ['flow.process', 'logic.parse', 'flow.decision'],
  any: ['flow.process', 'flow.decision'],
};

const portCache = new Map();
function defaultPorts(def) {
  let p = portCache.get(def.id);
  if (!p) {
    const n = makeNode(def.id, 0, 0);
    p = resolvePorts(def, n.data);
    portCache.set(def.id, p);
  }
  return p;
}

function endPort(end) {
  const n = store.node(end.node);
  return n ? findPort(n, end.port, end.dir === 'out' ? 'out' : 'in') : null;
}

/**
 * Hard filter by port-type compatibility.
 * src: {node, port, dir}  (the end we are dragging from)  or null for "everything".
 * requireTo: {node, port}  extra input end the new node must also be able to feed (insert on wire).
 */
export function candidates({ src = null, showAll = false, requireTo = null } = {}) {
  const used = new Set(store.doc.nodes.map((n) => n.type));
  let list = NODE_TYPES.filter((d) => !(d.unique && used.has(d.id)));
  if (!src || showAll) return list;
  const sp = endPort(src);
  if (!sp) return list;
  const toPort = requireTo ? endPort({ ...requireTo, dir: 'in' }) : null;
  return list.filter((d) => {
    if (isAnnotation(d)) return false;
    const ports = defaultPorts(d);
    if (src.dir === 'out') {
      if (!ports.inputs.some((p) => portsCompatible(sp, p))) return false;
      if (toPort && !ports.outputs.some((p) => portsCompatible(p, toPort))) return false;
      return true;
    }
    return ports.outputs.some((p) => portsCompatible(p, sp));
  });
}

/** Ranked "Suggested" ids: port-specific, then node-level, then port-type fallback. */
export function suggested(src, cands, limit = 8) {
  if (!src) return [];
  const sn = store.node(src.node);
  if (!sn) return [];
  const sdef = getDef(sn.type);
  const sp = endPort(src);
  const ok = new Set(cands.map((d) => d.id));
  const used = new Map();
  for (const n of store.doc.nodes) used.set(n.type, (used.get(n.type) || 0) + 1);

  let ids = [];
  if (src.dir === 'out') {
    ids = [...(sdef.suggestNextByPort[src.port] || []), ...sdef.suggestNext];
  } else {
    ids = [...sdef.suggestPrev];
    for (const d of NODE_TYPES) {
      if (d.suggestNext.includes(sdef.id) || Object.values(d.suggestNextByPort).some((a) => a.includes(sdef.id))) ids.push(d.id);
    }
  }
  if (ids.length < 3 && sp) ids.push(...(BY_PORT_TYPE[sp.type] || BY_PORT_TYPE.flow));
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (seen.has(id) || !ok.has(id)) continue;
    seen.add(id);
    out.push(getDef(id));
  }
  // stable: explicit ordering first, nodes already used in this document break ties among the fallback tail
  return out.slice(0, limit);
}

// ---------- fuzzy search ----------
function subseq(q, s) {
  let i = 0;
  for (const ch of s) if (ch === q[i] && ++i === q.length) return true;
  return false;
}

function tokenScore(tok, def) {
  const name = def.name.toLowerCase();
  let best = 0;
  if (name.startsWith(tok)) best = 100;
  else if (name.split(/[^a-z0-9]+/).some((w) => w.startsWith(tok))) best = 80;
  else if (name.includes(tok)) best = 60;
  for (const k of def.keywords) {
    const kw = k.toLowerCase();
    if (kw === tok) best = Math.max(best, 90);
    else if (kw.startsWith(tok)) best = Math.max(best, 70);
    else if (kw.includes(tok)) best = Math.max(best, 50);
  }
  if ((CATEGORY_MAP[def.category]?.name || '').toLowerCase().includes(tok)) best = Math.max(best, 40);
  if (tok.length > 1 && subseq(tok, name)) best = Math.max(best, 20);
  return best;
}

export function search(list, query) {
  const toks = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!toks.length) return list;
  const scored = [];
  for (const d of list) {
    let total = 0;
    let ok = true;
    for (const t of toks) {
      const s = tokenScore(t, d);
      if (!s) { ok = false; break; }
      total += s;
    }
    if (ok) scored.push([total, d]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
  return scored.map((x) => x[1]);
}
