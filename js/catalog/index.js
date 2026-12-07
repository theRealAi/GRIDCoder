// Aggregates every category into NODE_TYPES (a plain array: add a node = add one object).
import { CATEGORIES, CATEGORY_MAP, N, resolvePorts } from './helpers.js';
import flow from './flow.js';
import data from './data.js';
import network from './network.js';
import logic from './logic.js';
import errors from './errors.js';
import security from './security.js';
import events from './events.js';
import ui from './ui.js';
import devops from './devops.js';
import ai from './ai.js';
import annotation from './annotation.js';

export { CATEGORIES, CATEGORY_MAP, resolvePorts };

export const NODE_TYPES = [
  ...flow, ...data, ...network, ...logic, ...errors, ...security,
  ...events, ...ui, ...devops, ...ai, ...annotation,
];

const BY_ID = new Map(NODE_TYPES.map((d) => [d.id, d]));

// Drop suggestion ids that do not exist so typos can never surface as ghosts.
for (const d of NODE_TYPES) {
  d.suggestNext = d.suggestNext.filter((id) => BY_ID.has(id));
  d.suggestPrev = d.suggestPrev.filter((id) => BY_ID.has(id));
  for (const k of Object.keys(d.suggestNextByPort)) {
    d.suggestNextByPort[k] = d.suggestNextByPort[k].filter((id) => BY_ID.has(id));
  }
}

/** Placeholder for node types we do not know (e.g. from a newer file version). */
export const UNKNOWN = N('unknown', 'Unknown node', 'notes', { icon: '?', kw: [] });

export function getDef(id) {
  return BY_ID.get(id) || { ...UNKNOWN, id, name: id || 'Unknown node' };
}

export function isAnnotation(def) {
  return def.category === 'notes';
}
