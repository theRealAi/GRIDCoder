// Catalog building blocks: categories, port parsing and the N() node-type factory.
import { slug } from '../util.js';

export const CATEGORIES = [
  { id: 'flow', name: 'Flow control', color: '#6b7cff', icon: '\u25B6' },
  { id: 'data', name: 'Data & storage', color: '#2fb67c', icon: '\u25A4' },
  { id: 'network', name: 'Network & APIs', color: '#2d9cdb', icon: '\u25CE' },
  { id: 'logic', name: 'Logic & data', color: '#e0a030', icon: '\u0192' },
  { id: 'errors', name: 'Errors & resilience', color: '#e5534b', icon: '!' },
  { id: 'security', name: 'Security & auth', color: '#9b6bd6', icon: '\u25C6' },
  { id: 'events', name: 'Events & scheduling', color: '#e07a3f', icon: '\u21AF' },
  { id: 'ui', name: 'Frontend / UI', color: '#d65ea0', icon: '\u25A2' },
  { id: 'devops', name: 'DevOps & infra', color: '#6c7a89', icon: '\u2699' },
  { id: 'ai', name: 'AI / ML', color: '#14b8a6', icon: '\u2726' },
  { id: 'notes', name: 'Annotation', color: '#b8b05a', icon: '\u270E' },
];

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

const ALL_TYPES = ['flow', 'data', 'error', 'event', 'any'];

/**
 * Port spec string: "id", "id:type", "id:type|label". Inputs may combine types with "+":
 * "in:flow+error" accepts error wires too. Plain inputs accept flow/data/event but not error.
 */
export function parsePort(spec, dir) {
  if (typeof spec !== 'string') return spec;
  const bar = spec.indexOf('|');
  const head = bar < 0 ? spec : spec.slice(0, bar);
  const label = bar < 0 ? null : spec.slice(bar + 1);
  const [id, typeSpec = 'flow'] = head.split(':');
  const types = typeSpec.split('+');
  const type = types[0];
  let accepts;
  if (dir === 'in') {
    if (type === 'any') accepts = [...ALL_TYPES];
    else if (type === 'error') accepts = ['error'];
    else accepts = ['flow', 'data', 'event'];
    if (types.includes('error')) accepts = [...new Set([...accepts, 'error'])];
  }
  return {
    id, type, dir, accepts,
    label: label ?? (['in', 'out', 'next'].includes(id) ? '' : id),
  };
}

export function resolvePorts(def, data) {
  if (def.ports) {
    const p = def.ports(data || {});
    return {
      inputs: (p.in || []).map((s) => parsePort(s, 'in')),
      outputs: (p.out || []).map((s) => parsePort(s, 'out')),
    };
  }
  return { inputs: def.inputs, outputs: def.outputs };
}

// Field descriptors for the config block / inspector.
export const F = {
  text: (key, label, placeholder = '', def = '') => ({ key, label, type: 'text', placeholder, default: def }),
  area: (key, label, placeholder = '', def = '') => ({ key, label, type: 'textarea', placeholder, default: def }),
  code: (key, label, lang = '', placeholder = '', def = '') => ({ key, label, type: 'code', lang, placeholder, default: def }),
  sel: (key, label, options, def) => ({ key, label, type: 'select', options, default: def ?? options[0] }),
  num: (key, label, def = 0, min, max) => ({ key, label, type: 'number', default: def, min, max }),
  chk: (key, label, def = false) => ({ key, label, type: 'checkbox', default: def }),
  list: (key, label, def = []) => ({ key, label, type: 'list', default: def }),
};

/** Node type factory. Defaults: one flow input, one flow output named "next". */
export function N(id, name, category, o = {}) {
  return {
    id, name, category,
    icon: o.icon || '\u2022',
    keywords: o.kw || [],
    desc: o.desc || '',
    shape: o.shape || 'rect',
    w: o.w,
    inputs: (o.in === undefined ? ['in'] : o.in || []).map((s) => parsePort(s, 'in')),
    outputs: (o.out === undefined ? ['next'] : o.out || []).map((s) => parsePort(s, 'out')),
    ports: o.ports,           // (data) => ({in:[], out:[]}) for dynamic nodes
    add: o.add,               // (data) => void : "+" ghost port handler
    addSide: o.addSide || 'out',
    fields: o.fields || [],
    summary: o.summary,
    suggestNext: o.next || [],
    suggestPrev: o.prev || [],
    suggestNextByPort: o.nextBy || {},
    unique: !!o.unique,
    kind: o.kind || '',
    codegen: o.codegen,
  };
}

export const joinSummary = (...keys) => (d) => keys.map((k) => d[k]).filter(Boolean).join(' ');
export { slug };
