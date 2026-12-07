import { N, F } from './helpers.js';

const after = ['flow.decision', 'logic.transform', 'net.respond', 'err.log'];

export default [
  N('logic.set', 'Set Variable / Assign', 'logic', {
    icon: '=', kw: ['assign', 'variable', 'let', 'const', 'state'],
    fields: [F.text('name', 'Variable', 'total'), F.text('value', 'Value', 'a + b')],
    summary: (d) => (d.name ? `${d.name} = ${d.value || '\u2026'}` : ''),
    next: after,
  }),
  N('logic.transform', 'Transform / Map', 'logic', {
    icon: '\u21A6', kw: ['map', 'convert', 'select', 'project', 'reshape'],
    fields: [F.text('expr', 'Expression', 'x => x.id')],
    summary: (d) => d.expr || '',
    next: ['logic.filter', 'net.respond', 'data.kv', 'flow.decision'],
  }),
  N('logic.filter', 'Filter', 'logic', {
    icon: '\u2A52', kw: ['where', 'predicate', 'select', 'only'],
    fields: [F.text('expr', 'Predicate', 'x => x.active')],
    summary: (d) => d.expr || '',
    next: ['logic.transform', 'logic.sort', 'net.respond'],
  }),
  N('logic.reduce', 'Reduce / Aggregate', 'logic', {
    icon: '\u03A3', kw: ['sum', 'count', 'fold', 'aggregate', 'total'],
    fields: [F.text('expr', 'Reducer', '(acc, x) => acc + x')],
    summary: (d) => d.expr || '',
    next: after,
  }),
  N('logic.sort', 'Sort / Group', 'logic', {
    icon: '\u21C5', kw: ['order', 'groupby', 'rank', 'sortby'],
    fields: [F.text('by', 'By', 'createdAt'), F.sel('dir', 'Direction', ['asc', 'desc'], 'asc')],
    summary: (d) => (d.by ? `${d.by} ${d.dir || 'asc'}` : ''),
    next: ['net.respond', 'logic.transform'],
  }),
  N('logic.parse', 'Parse (JSON / XML / CSV / YAML)', 'logic', {
    icon: '{}', out: ['parsed:data|parsed', 'error:error|error'], kw: ['json', 'xml', 'csv', 'yaml', 'deserialize', 'decode'],
    fields: [F.sel('format', 'Format', ['JSON', 'XML', 'CSV', 'YAML'], 'JSON')],
    summary: (d) => d.format || 'JSON',
    next: ['logic.validate', 'logic.transform', 'flow.decision'],
    nextBy: { parsed: ['logic.validate', 'logic.transform', 'logic.filter', 'flow.decision'], error: ['err.log', 'err.throw', 'err.fallback', 'net.respond'] },
  }),
  N('logic.serialize', 'Serialize / Stringify', 'logic', {
    icon: '\u2937', kw: ['json', 'encode', 'stringify', 'marshal'],
    fields: [F.sel('format', 'Format', ['JSON', 'XML', 'CSV', 'YAML'], 'JSON')],
    summary: (d) => d.format || 'JSON',
    next: ['net.respond', 'data.file', 'net.http'],
  }),
  N('logic.validate', 'Validate (schema)', 'logic', {
    icon: '\u2713', out: ['valid:flow|valid', 'invalid:flow|invalid'], kw: ['schema', 'zod', 'joi', 'check', 'verify', 'sanitize'],
    fields: [F.text('schema', 'Schema', 'UserSchema')],
    summary: (d) => d.schema || '',
    next: ['flow.process', 'logic.transform', 'net.respond'],
    nextBy: { valid: ['logic.transform', 'data.sql', 'flow.process', 'data.orm'], invalid: ['net.respond', 'err.log', 'err.throw'] },
  }),
  N('logic.regex', 'Regex Match', 'logic', {
    icon: '.*', out: ['match:flow|match', 'nomatch:flow|no match'], kw: ['regexp', 'pattern', 'test', 'match'],
    fields: [F.text('pattern', 'Pattern', '^[a-z]+$')],
    summary: (d) => (d.pattern ? `/${d.pattern}/` : ''),
    nextBy: { match: ['logic.transform', 'flow.process'], nomatch: ['err.log', 'flow.end', 'net.respond'] },
  }),
  N('logic.math', 'Math / Compute', 'logic', {
    icon: '\u00B1', kw: ['calculate', 'compute', 'add', 'multiply', 'formula'],
    fields: [F.text('expr', 'Expression', 'price * qty')],
    summary: (d) => d.expr || '',
    next: after,
  }),
  N('logic.merge', 'Merge / Join Data', 'logic', {
    icon: '\u22C8', kw: ['combine', 'join', 'zip', 'union', 'concat'],
    fields: [F.text('strategy', 'Strategy', 'shallow merge')],
    summary: (d) => d.strategy || '',
    next: after,
  }),
  N('logic.template', 'Template / Format String', 'logic', {
    icon: '\u2762', kw: ['string', 'format', 'interpolate', 'mustache', 'handlebars', 'render text'],
    fields: [F.area('tpl', 'Template', 'Hello, {{name}}!')],
    summary: (d) => (d.tpl ? d.tpl.split('\n')[0] : ''),
    next: ['net.respond', 'ops.notify'],
  }),
];
