import { N, F } from './helpers.js';

export default [
  N('ops.shell', 'Shell Command / CLI', 'devops', {
    icon: '$', out: ['success:flow|ok', 'error:error|error'], kw: ['bash', 'exec', 'terminal', 'command', 'script', 'cli', 'powershell'],
    fields: [F.text('command', 'Command', 'npm run build')],
    summary: (d) => d.command || '',
    nextBy: { error: ['err.log', 'err.throw', 'err.retry'] },
  }),
  N('ops.docker', 'Docker / Container', 'devops', {
    icon: '\u25A3', kw: ['container', 'image', 'compose', 'kubernetes', 'k8s', 'pod'],
    fields: [F.sel('op', 'Operation', ['build', 'run', 'push', 'pull', 'stop'], 'build'), F.text('image', 'Image', 'myapp:latest')],
    summary: (d) => `${d.op || ''} ${d.image || ''}`.trim(),
  }),
  N('ops.ci', 'CI/CD Step', 'devops', {
    icon: '\u2699', out: ['pass:flow|pass', 'fail:error|fail'], kw: ['build', 'test', 'lint', 'pipeline', 'github actions', 'jenkins'],
    fields: [F.sel('stage', 'Stage', ['build', 'test', 'lint', 'package', 'scan'], 'build'), F.text('job', 'Job', 'unit-tests')],
    summary: (d) => `${d.stage || ''} ${d.job || ''}`.trim(),
    nextBy: { pass: ['ops.deploy', 'ops.ci'], fail: ['ops.notify', 'err.log'] },
  }),
  N('ops.deploy', 'Deploy / Release', 'devops', {
    icon: '\u21EA', kw: ['release', 'ship', 'rollout', 'publish', 'production', 'staging'],
    fields: [F.sel('env', 'Environment', ['dev', 'staging', 'production'], 'staging'), F.text('version', 'Version', 'v1.2.3')],
    summary: (d) => `${d.env || ''} ${d.version || ''}`.trim(),
  }),
  N('ops.lambda', 'Cloud Function (Lambda)', 'devops', {
    icon: '\u03BB', out: ['result:data|result', 'error:error|error'], kw: ['lambda', 'serverless', 'azure function', 'cloud run', 'faas'],
    fields: [F.text('name', 'Function', 'resize-image'), F.text('runtime', 'Runtime', 'nodejs20.x')],
    summary: (d) => d.name || '',
  }),
  N('ops.lb', 'Load Balancer / Proxy', 'devops', {
    icon: '\u2AF4', kw: ['nginx', 'haproxy', 'gateway', 'reverse proxy', 'cdn', 'ingress'],
    fields: [F.text('strategy', 'Strategy', 'round-robin')],
    summary: (d) => d.strategy || '',
  }),
  N('ops.notify', 'Email / SMS / Push Notification', 'devops', {
    icon: '\u2709', kw: ['email', 'sms', 'push', 'alert', 'slack', 'message', 'notify', 'twilio'],
    fields: [F.sel('channel', 'Channel', ['email', 'sms', 'push', 'slack'], 'email'), F.text('to', 'To', 'user@example.com'), F.text('subject', 'Subject', 'Welcome!')],
    summary: (d) => `${d.channel || 'email'}: ${d.subject || d.to || ''}`,
  }),
  N('ops.flag', 'Feature Flag', 'devops', {
    icon: '\u2691', out: ['on:flow|on', 'off:flow|off'], kw: ['toggle', 'launchdarkly', 'experiment', 'ab test', 'rollout'],
    fields: [F.text('flag', 'Flag', 'new-checkout')],
    summary: (d) => d.flag || '',
  }),
];
