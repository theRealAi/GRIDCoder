import { N, F } from './helpers.js';

export default [
  N('sec.authn', 'Authenticate', 'security', {
    icon: '\u26BF', out: ['authenticated:flow|authenticated', 'denied:flow|denied'], kw: ['login', 'jwt', 'session', 'verify token', 'identity'],
    fields: [F.sel('method', 'Method', ['JWT', 'Session', 'API key', 'Basic', 'OAuth'], 'JWT')],
    summary: (d) => d.method || '',
    nextBy: { authenticated: ['sec.authz', 'flow.process', 'data.sql', 'logic.validate'], denied: ['net.respond', 'err.log', 'err.throw'] },
  }),
  N('sec.authz', 'Authorize (permission check)', 'security', {
    icon: '\u25C8', out: ['allowed:flow|allowed', 'denied:flow|denied'], kw: ['permission', 'rbac', 'acl', 'role', 'policy', 'can'],
    fields: [F.text('permission', 'Permission / role', 'admin')],
    summary: (d) => d.permission || '',
    nextBy: { denied: ['net.respond', 'err.log', 'err.throw'] },
  }),
  N('sec.crypto', 'Hash / Encrypt / Decrypt', 'security', {
    icon: '#', kw: ['bcrypt', 'sha', 'aes', 'cipher', 'hmac', 'sign', 'password'],
    fields: [F.sel('op', 'Operation', ['hash', 'encrypt', 'decrypt', 'sign', 'verify'], 'hash'), F.text('algo', 'Algorithm', 'bcrypt')],
    summary: (d) => `${d.op || 'hash'} ${d.algo || ''}`.trim(),
  }),
  N('sec.sanitize', 'Sanitize Input', 'security', {
    icon: '\u2733', kw: ['escape', 'xss', 'clean', 'injection', 'trim'],
    fields: [F.text('target', 'Target', 'request.body')],
    summary: (d) => d.target || '',
  }),
  N('sec.secret', 'Secret / Env Config', 'security', {
    icon: '\u2689', in: [], out: ['value:data|value'], kw: ['env', 'environment', 'vault', 'key', 'config', 'dotenv', 'token'],
    fields: [F.text('name', 'Name', 'DATABASE_URL'), F.sel('source', 'Source', ['env', 'vault', 'kms', 'file'], 'env')],
    summary: (d) => d.name || '',
  }),
];
