// Ports: lookup, geometry, type compatibility and rejection feedback.
import { store } from '../state/store.js';
import { getDef, resolvePorts } from '../catalog/index.js';
import { h } from '../util.js';

export function getPorts(node) {
  return resolvePorts(getDef(node.type), node.data);
}

export function findPort(node, portId, dir) {
  const p = getPorts(node);
  return (dir === 'in' ? p.inputs : p.outputs).find((x) => x.id === portId) || null;
}

/** World-space position of a port, from node geometry (no DOM reads). */
export function portPos(node, portId, dir) {
  const { inputs, outputs } = getPorts(node);
  const list = dir === 'in' ? inputs : outputs;
  let i = list.findIndex((p) => p.id === portId);
  const missing = i < 0;
  if (missing) i = 0;
  const f = missing ? 0.5 : (i + 1) / (list.length + 1);
  if (store.doc.settings.layout !== 'TB') {
    return { x: node.x + (dir === 'out' ? node.w : 0), y: node.y + node.h * f, side: dir === 'out' ? 'right' : 'left', missing };
  }
  return { x: node.x + node.w * f, y: node.y + (dir === 'out' ? node.h : 0), side: dir === 'out' ? 'bottom' : 'top', missing };
}

export function portsCompatible(outPort, inPort) {
  if (!outPort || !inPort) return false;
  if (outPort.type === 'any') return true;
  const acc = inPort.accepts || [];
  return acc.includes(outPort.type) || acc.includes('any');
}

/** Can `a` and `b` ({node, port, dir}) be wired together? Returns {ok, reason, from, to}. */
export function canConnect(a, b, { ignoreEdgeId = null } = {}) {
  if (a.dir === b.dir) {
    return { ok: false, reason: a.dir === 'out' ? 'Outputs can only connect to inputs.' : 'Inputs can only connect to outputs.' };
  }
  const [from, to] = a.dir === 'out' ? [a, b] : [b, a];
  if (from.node === to.node) return { ok: false, reason: "A node can't connect to itself." };
  const fn = store.node(from.node);
  const tn = store.node(to.node);
  if (!fn || !tn) return { ok: false, reason: 'That node no longer exists.' };
  const fp = findPort(fn, from.port, 'out');
  const tp = findPort(tn, to.port, 'in');
  if (!fp || !tp) return { ok: false, reason: 'That port no longer exists.' };
  if (!portsCompatible(fp, tp)) {
    return {
      ok: false,
      reason: fp.type === 'error'
        ? 'Error outputs only connect to error-handling nodes (Log, Retry, Fallback, Throw, Respond\u2026).'
        : `This input doesn't accept ${fp.type} wires.`,
    };
  }
  if (store.hasEdge(from, to, ignoreEdgeId)) return { ok: false, reason: 'These ports are already connected.' };
  return { ok: true, from, to };
}

/** First port on `ports` (resolved {inputs, outputs}) that can join the existing end `src`. */
export function firstCompatible(ports, src, srcPortDef) {
  if (src.dir === 'out') {
    return ports.inputs.find((p) => portsCompatible(srcPortDef, p))?.id ?? null;
  }
  return ports.outputs.find((p) => portsCompatible(p, srcPortDef))?.id ?? null;
}

/** Red flash + short tooltip explaining the rejection. */
export function flashReject(el, reason) {
  if (el) {
    el.classList.add('reject');
    setTimeout(() => el.classList.remove('reject'), 700);
  }
  const rect = el ? el.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  const tip = h('div', { class: 'port-tip', role: 'status' }, reason);
  tip.style.left = Math.min(innerWidth - 280, Math.max(8, rect.left + rect.width / 2 - 130)) + 'px';
  tip.style.top = Math.max(8, rect.top - 44) + 'px';
  document.getElementById('overlay').append(tip);
  setTimeout(() => tip.remove(), 2600);
}
