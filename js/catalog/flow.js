import { N, F } from './helpers.js';

const common = ['flow.process', 'flow.decision', 'net.http', 'data.sql', 'err.log', 'flow.end'];

export default [
  N('flow.start', 'Start / Entry Point', 'flow', {
    icon: '\u25B6', shape: 'pill', w: 170, in: [], unique: true, kind: 'start',
    kw: ['begin', 'main', 'entry', 'init', 'trigger'],
    fields: [F.sel('kind', 'Kind', ['main()', 'event', 'route handler', 'script'], 'main()'), F.text('name', 'Name', 'main')],
    summary: (d) => d.name || d.kind || '',
    next: ['flow.process', 'flow.decision', 'net.http', 'data.sql', 'logic.set'],
  }),
  N('flow.end', 'End / Return', 'flow', {
    icon: '\u25A0', shape: 'pill', w: 170, out: [], kind: 'end',
    kw: ['return', 'stop', 'finish', 'exit'],
    fields: [F.text('value', 'Return value', 'result')],
    summary: (d) => (d.value ? `return ${d.value}` : ''),
  }),
  N('flow.process', 'Process / Step', 'flow', {
    icon: '\u25AD', kw: ['action', 'step', 'do', 'task', 'function'],
    fields: [F.text('action', 'Action', 'what happens here')],
    summary: (d) => d.action || '',
    next: common,
  }),
  N('flow.decision', 'Decision (if / else)', 'flow', {
    icon: '\u25C7', shape: 'diamond', w: 220, kind: 'decision',
    kw: ['if', 'else', 'condition', 'branch', 'check', 'when'],
    out: ['true:flow', 'false:flow'],
    fields: [F.text('condition', 'Condition', "user.role === 'admin'")],
    summary: (d) => d.condition || '',
    next: ['flow.process', 'net.respond', 'err.log', 'flow.end', 'err.throw'],
    nextBy: { true: ['flow.process', 'flow.end', 'net.http', 'data.sql'], false: ['flow.end', 'err.log', 'err.throw', 'net.respond'] },
  }),
  N('flow.switch', 'Switch / Match', 'flow', {
    icon: '\u2442', kind: 'switch', kw: ['case', 'match', 'select', 'enum'],
    ports: (d) => ({ in: ['in'], out: [...(d.cases || []).map((c, i) => `case_${i}|${c || 'case ' + (i + 1)}`), 'default'] }),
    add: (d) => { d.cases = [...(d.cases || []), `case ${(d.cases || []).length + 1}`]; },
    fields: [F.text('expr', 'Expression', 'status'), F.list('cases', 'Cases (one per line)', ['A', 'B'])],
    summary: (d) => d.expr || '',
    next: common,
  }),
  N('flow.loop', 'Loop (for / while)', 'flow', {
    icon: '\u27F3', kind: 'loop', kw: ['for', 'while', 'repeat', 'iterate', 'until'],
    out: ['body:flow', 'done:flow'],
    fields: [F.text('condition', 'Condition', 'i < 10')],
    summary: (d) => d.condition || '',
    next: ['flow.process', 'flow.break', 'net.http'],
    nextBy: { body: ['flow.process', 'net.http', 'data.sql', 'flow.break'], done: ['flow.end', 'flow.process', 'net.respond'] },
  }),
  N('flow.foreach', 'For Each', 'flow', {
    icon: '\u21BB', kind: 'foreach', kw: ['iterate', 'collection', 'array', 'map', 'each'],
    out: ['item:flow', 'done:flow'],
    fields: [F.text('item', 'Item variable', 'item'), F.text('collection', 'Collection', 'items')],
    summary: (d) => (d.collection ? `${d.item || 'item'} in ${d.collection}` : ''),
    nextBy: { item: ['flow.process', 'net.http', 'logic.transform', 'data.sql'], done: ['flow.end', 'flow.process', 'net.respond'] },
  }),
  N('flow.break', 'Break / Continue', 'flow', {
    icon: '\u2298', out: [], kind: 'break', kw: ['exit loop', 'skip', 'next iteration'],
    fields: [F.sel('mode', 'Mode', ['break', 'continue'], 'break')],
    summary: (d) => d.mode || 'break',
  }),
  N('flow.split', 'Parallel Split', 'flow', {
    icon: '\u2AFC', kind: 'split', kw: ['fork', 'threads', 'Promise.all', 'goroutine', 'concurrent', 'async'],
    ports: (d) => ({ in: ['in'], out: Array.from({ length: Math.max(2, d.branches || 2) }, (_, i) => `b${i + 1}|branch ${i + 1}`) }),
    add: (d) => { d.branches = Math.max(2, d.branches || 2) + 1; },
    fields: [F.num('branches', 'Branches', 2, 2, 12)],
    summary: (d) => `${Math.max(2, d.branches || 2)} branches`,
  }),
  N('flow.join', 'Parallel Join', 'flow', {
    icon: '\u2AFB', kind: 'join', kw: ['merge', 'wait all', 'sync', 'barrier', 'Promise.all'],
    ports: (d) => ({ in: Array.from({ length: Math.max(2, d.branches || 2) }, (_, i) => `in${i + 1}|in ${i + 1}`), out: ['out'] }),
    add: (d) => { d.branches = Math.max(2, d.branches || 2) + 1; },
    addSide: 'in',
    fields: [F.num('branches', 'Branches', 2, 2, 12)],
    summary: (d) => `wait for ${Math.max(2, d.branches || 2)}`,
  }),
  N('flow.delay', 'Delay / Wait', 'flow', {
    icon: '\u23F1', kw: ['sleep', 'debounce', 'timeout', 'pause', 'wait'],
    fields: [F.num('ms', 'Milliseconds', 1000, 0)],
    summary: (d) => (d.ms != null ? `${d.ms} ms` : ''),
  }),
  N('flow.subflow', 'Subflow / Call Function', 'flow', {
    icon: '\u21AA', kw: ['function', 'call', 'invoke', 'method', 'procedure', 'module'],
    fields: [F.text('name', 'Function / flow', 'processOrder'), F.text('args', 'Arguments', 'order, user')],
    summary: (d) => (d.name ? `${d.name}(${d.args || ''})` : ''),
  }),
  N('flow.goto', 'Goto (jump to label)', 'flow', {
    icon: '\u2934', out: [], kind: 'goto', kw: ['teleport', 'jump', 'connector', 'reference'],
    fields: [F.text('name', 'Label name', 'retry_point')],
    summary: (d) => (d.name ? `\u2192 ${d.name}` : ''),
  }),
  N('flow.label', 'Label (jump target)', 'flow', {
    icon: '\u2691', in: [], kind: 'label', kw: ['teleport', 'anchor', 'connector', 'target'],
    fields: [F.text('name', 'Label name', 'retry_point')],
    summary: (d) => (d.name ? `${d.name}:` : ''),
  }),
];
