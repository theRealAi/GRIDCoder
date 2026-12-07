// Mermaid `flowchart` export. Groups become subgraphs.
import { store } from '../state/store.js';
import { getDef } from '../catalog/index.js';
import { getPorts } from '../graph/ports.js';

const q = (s) => String(s ?? '').replace(/"/g, '#quot;').replace(/\n/g, '<br/>');

function shapeWrap(def, text) {
  const t = `"${text}"`;
  if (def.kind === 'start' || def.kind === 'end' || def.shape === 'pill') return `([${t}])`;
  if (def.kind === 'decision') return `{${t}}`;
  if (def.shape === 'cylinder') return `[(${t})]`;
  return `[${t}]`;
}

export function toMermaid(ids = null) {
  const doc = store.doc;
  const dir = doc.settings.layout === 'TB' ? 'TD' : 'LR';
  const all = doc.nodes.filter((n) => !ids || ids.has(n.id));
  const real = all.filter((n) => getDef(n.type).category !== 'notes' || getDef(n.type).shape === 'group');
  const idOf = new Map(real.map((n, i) => [n.id, `n${i + 1}`]));
  const lines = [`flowchart ${dir}`];

  const decl = (n, indent) => {
    const def = getDef(n.type);
    const sub = def.summary ? def.summary(n.data || {}) : '';
    const title = n.title ?? def.name;
    const text = q(sub && sub !== title ? `${title}\n${sub}` : title);
    return `${indent}${idOf.get(n.id)}${shapeWrap(def, text)}`;
  };
  const emit = (parent, indent) => {
    for (const n of real) {
      if ((n.parent || null) !== parent && !(parent === null && n.parent && !idOf.has(n.parent))) continue;
      const def = getDef(n.type);
      if (def.shape === 'group') {
        lines.push(`${indent}subgraph ${idOf.get(n.id)}["${q(n.title ?? def.name)}"]`);
        emit(n.id, indent + '  ');
        lines.push(`${indent}end`);
      } else {
        lines.push(decl(n, indent));
      }
    }
  };
  emit(null, '  ');

  const nodeIds = new Set(real.map((n) => n.id));
  for (const e of doc.edges) {
    if (!nodeIds.has(e.from.node) || !nodeIds.has(e.to.node)) continue;
    const a = store.node(e.from.node);
    const outs = getPorts(a).outputs;
    const port = outs.find((p) => p.id === e.from.port);
    let label = e.label || (outs.length > 1 && port?.label ? port.label : '');
    const arrow = port?.type === 'error' ? '-.->' : '-->';
    label = label ? `|"${q(label)}"|` : '';
    lines.push(`  ${idOf.get(e.from.node)} ${arrow}${label} ${idOf.get(e.to.node)}`);
  }
  // goto -> label teleports by name
  const labels = real.filter((n) => n.type === 'flow.label' && n.data.name);
  for (const g of real.filter((n) => n.type === 'flow.goto' && n.data.name)) {
    const target = labels.find((l) => l.data.name === g.data.name);
    if (target) lines.push(`  ${idOf.get(g.id)} -.->|"goto"| ${idOf.get(target.id)}`);
  }
  for (const n of all) {
    if (getDef(n.type).category === 'notes' && getDef(n.type).shape !== 'group' && (n.data.text || n.title)) {
      lines.push(`  %% ${String(n.title ?? '').replace(/\n/g, ' ')}${n.data.text ? ': ' + String(n.data.text).replace(/\n/g, ' ') : ''}`);
    }
  }
  return lines.join('\n');
}

export function toMarkdown(ids = null) {
  return '```mermaid\n' + toMermaid(ids) + '\n```\n';
}
