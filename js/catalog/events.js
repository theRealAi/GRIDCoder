import { N, F } from './helpers.js';

export default [
  N('ev.emit', 'Event Emit', 'events', {
    icon: '\u21E2', kw: ['dispatch', 'publish', 'fire', 'trigger', 'notify', 'bus'],
    fields: [F.text('event', 'Event name', 'user.created'), F.code('payload', 'Payload', 'json', '{ "id": 1 }')],
    summary: (d) => d.event || '',
  }),
  N('ev.listen', 'Event Listen', 'events', {
    icon: '\u21E0', in: [], out: ['event:event|event'], kw: ['subscribe', 'handler', 'on', 'addEventListener', 'trigger'],
    fields: [F.text('event', 'Event name', 'user.created')],
    summary: (d) => d.event || '',
  }),
  N('ev.timer', 'Timer / Cron Trigger', 'events', {
    icon: '\u23F0', in: [], out: ['tick:event|tick'], kw: ['cron', 'schedule', 'interval', 'every', 'periodic', 'trigger'],
    fields: [F.text('cron', 'Cron / interval', '*/5 * * * *')],
    summary: (d) => d.cron || '',
  }),
  N('ev.ui', 'UI Event (click, submit\u2026)', 'events', {
    icon: '\u261D', in: [], out: ['event:event|event'], kw: ['click', 'submit', 'input', 'change', 'keypress', 'hover', 'trigger', 'dom event'],
    fields: [F.sel('type', 'Event', ['click', 'submit', 'input', 'change', 'keydown', 'hover', 'scroll'], 'click'), F.text('target', 'Target', '#save-button')],
    summary: (d) => `${d.type || 'click'} ${d.target || ''}`.trim(),
  }),
  N('ev.signal', 'Signal / Interrupt', 'events', {
    icon: '\u26A0', in: [], out: ['signal:event|signal'], kw: ['sigint', 'sigterm', 'kill', 'interrupt', 'os signal', 'shutdown', 'trigger'],
    fields: [F.sel('signal', 'Signal', ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGUSR1'], 'SIGTERM')],
    summary: (d) => d.signal || '',
  }),
  N('ev.job', 'Background Job / Worker', 'events', {
    icon: '\u2692', kw: ['queue', 'worker', 'async', 'sidekiq', 'celery', 'thread', 'background'],
    fields: [F.text('name', 'Job', 'send-welcome-email'), F.text('queue', 'Queue', 'default')],
    summary: (d) => d.name || '',
  }),
];
