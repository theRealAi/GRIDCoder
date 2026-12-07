import { N, F } from './helpers.js';

const EP = 'in:flow+error'; // error handlers also accept error wires

export default [
  N('err.try', 'Try / Catch / Finally', 'errors', {
    icon: '\u26D2', kind: 'try', in: [EP], out: ['try:flow|try', 'catch:flow|catch', 'finally:flow|finally'],
    kw: ['exception', 'handle', 'guard', 'except'],
    nextBy: { try: ['flow.process', 'net.http', 'data.sql'], catch: ['err.log', 'err.fallback', 'net.respond', 'err.throw'], finally: ['flow.process', 'flow.end'] },
  }),
  N('err.throw', 'Throw / Raise', 'errors', {
    icon: '\u2191', in: [EP], out: [], kind: 'throw', kw: ['raise', 'error', 'exception', 'panic', 'fail'],
    fields: [F.text('error', 'Error', 'new Error("Not found")')],
    summary: (d) => d.error || '',
  }),
  N('err.retry', 'Retry (with backoff)', 'errors', {
    icon: '\u21BA', in: [EP], out: ['success:flow|ok', 'failed:error|gave up'], kw: ['backoff', 'attempt', 'again', 'exponential'],
    fields: [F.num('max', 'Max attempts', 3, 1, 20), F.sel('backoff', 'Backoff', ['exponential', 'linear', 'fixed'], 'exponential')],
    summary: (d) => `${d.max || 3}\u00D7 ${d.backoff || 'exponential'}`,
    nextBy: { success: ['flow.process', 'logic.parse'], failed: ['err.log', 'err.fallback', 'err.throw', 'net.respond'] },
  }),
  N('err.breaker', 'Circuit Breaker', 'errors', {
    icon: '\u2300', in: [EP], out: ['closed:flow|closed', 'open:flow|open'], kw: ['resilience', 'trip', 'hystrix', 'bulkhead'],
    fields: [F.num('threshold', 'Failure threshold', 5, 1), F.text('reset', 'Reset after', '30s')],
    summary: (d) => `${d.threshold || 5} failures`,
    nextBy: { open: ['err.fallback', 'net.respond', 'err.log'] },
  }),
  N('err.fallback', 'Fallback / Default', 'errors', {
    icon: '\u21E2', in: [EP], kw: ['default', 'backup', 'degrade', 'alternative'],
    fields: [F.text('value', 'Fallback value', 'cached response')],
    summary: (d) => d.value || '',
    next: ['net.respond', 'flow.end', 'logic.transform'],
  }),
  N('err.log', 'Log', 'errors', {
    icon: '\u2261', in: [EP], kw: ['print', 'console', 'debug', 'info', 'warn', 'logger', 'trace'],
    fields: [F.sel('level', 'Level', ['debug', 'info', 'warn', 'error'], 'info'), F.text('message', 'Message', 'something happened')],
    summary: (d) => (d.message ? `[${d.level || 'info'}] ${d.message}` : ''),
    next: ['flow.end', 'net.respond', 'err.throw', 'flow.process'],
  }),
  N('err.metrics', 'Metrics / Trace', 'errors', {
    icon: '\u2197', in: [EP], kw: ['telemetry', 'prometheus', 'datadog', 'span', 'opentelemetry', 'counter'],
    fields: [F.sel('kind', 'Kind', ['counter', 'gauge', 'histogram', 'span'], 'counter'), F.text('name', 'Name', 'requests_total')],
    summary: (d) => d.name || '',
  }),
  N('err.assert', 'Assert', 'errors', {
    icon: '\u2261!', in: [EP], out: ['pass:flow|pass', 'fail:error|fail'], kw: ['invariant', 'precondition', 'check', 'expect'],
    fields: [F.text('condition', 'Condition', 'user != null')],
    summary: (d) => d.condition || '',
    nextBy: { fail: ['err.throw', 'err.log', 'net.respond'] },
  }),
];
