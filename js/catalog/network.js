import { N, F } from './helpers.js';

const errNext = ['err.retry', 'err.log', 'err.fallback', 'err.throw', 'net.respond'];

export default [
  N('net.http', 'HTTP Request (REST)', 'network', {
    icon: '\u25CE', kw: ['fetch', 'axios', 'rest', 'api', 'get', 'post', 'request', 'curl', 'call'],
    out: ['success:flow|ok', 'error:error|error'],
    fields: [
      F.sel('method', 'Method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], 'GET'),
      F.text('url', 'URL', 'https://api.example.com/\u2026'),
      F.code('body', 'Body', 'json', '{ "key": "value" }'),
    ],
    summary: (d) => `${d.method || 'GET'} ${d.url || '\u2026'}`,
    next: ['logic.parse', 'logic.validate', 'flow.decision', 'err.log'],
    nextBy: { success: ['logic.parse', 'logic.validate', 'logic.transform', 'flow.decision', 'data.kv', 'err.log'], error: errNext },
    codegen: {
      js: (d) => `const res = await fetch(${JSON.stringify(d.url || '')}, { method: '${d.method || 'GET'}' });`,
      py: (d) => `res = requests.${(d.method || 'GET').toLowerCase()}(${JSON.stringify(d.url || '')})`,
    },
  }),
  N('net.graphql', 'GraphQL Query / Mutation', 'network', {
    icon: '\u2B21', kw: ['gql', 'apollo', 'query', 'mutation', 'subscription'],
    out: ['success:flow|ok', 'error:error|error'],
    fields: [F.sel('op', 'Operation', ['query', 'mutation'], 'query'), F.text('endpoint', 'Endpoint', '/graphql'), F.code('query', 'Document', 'graphql', '{ user(id: 1) { name } }')],
    summary: (d) => `${d.op || 'query'} ${d.endpoint || ''}`.trim(),
    nextBy: { success: ['logic.parse', 'logic.validate', 'logic.transform', 'flow.decision'], error: errNext },
  }),
  N('net.grpc', 'gRPC Call', 'network', {
    icon: '\u21C6', kw: ['protobuf', 'rpc', 'proto', 'service'],
    out: ['success:flow|ok', 'error:error|error'],
    fields: [F.text('service', 'Service', 'users.UserService'), F.text('method', 'Method', 'GetUser')],
    summary: (d) => (d.service ? `${d.service}/${d.method || ''}` : ''),
    nextBy: { success: ['logic.validate', 'logic.transform', 'flow.decision'], error: errNext },
  }),
  N('net.ws', 'WebSocket (Send / Receive)', 'network', {
    icon: '\u2194', kw: ['socket', 'realtime', 'ws', 'socket.io', 'push'],
    fields: [F.sel('dir', 'Direction', ['send', 'receive'], 'send'), F.text('url', 'URL', 'wss://example.com/socket')],
    summary: (d) => `${d.dir || 'send'} ${d.url || ''}`.trim(),
  }),
  N('net.webhook', 'Webhook Receiver', 'network', {
    icon: '\u2693', in: [], out: ['request:data|request'], kw: ['callback', 'hook', 'incoming', 'trigger', 'stripe'],
    fields: [F.text('path', 'Path', '/webhooks/stripe'), F.text('source', 'Source', 'Stripe')],
    summary: (d) => d.path || '',
    nextBy: { request: ['sec.authn', 'logic.validate', 'logic.parse', 'flow.decision'] },
  }),
  N('net.route', 'API Endpoint (Route Handler)', 'network', {
    icon: '\u2301', in: [], out: ['request:data|request'], kw: ['route', 'controller', 'handler', 'endpoint', 'express', 'trigger', 'get', 'post'],
    fields: [F.sel('method', 'Method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], 'GET'), F.text('path', 'Path', '/users/:id')],
    summary: (d) => `${d.method || 'GET'} ${d.path || ''}`.trim(),
    nextBy: { request: ['sec.authn', 'logic.validate', 'logic.parse', 'data.sql', 'flow.decision'] },
  }),
  N('net.respond', 'Respond (HTTP Response)', 'network', {
    icon: '\u21A9', in: ['in:flow+error'], out: [], kind: 'respond', kw: ['response', 'reply', 'send', 'status', 'return', 'json'],
    fields: [F.num('status', 'Status', 200, 100, 599), F.code('body', 'Body', 'json', '{ "ok": true }')],
    summary: (d) => `${d.status || 200}`,
  }),
  N('net.sdk', 'Third-Party SDK Call', 'network', {
    icon: '\u2B22', out: ['success:flow|ok', 'error:error|error'], kw: ['stripe', 'twilio', 'sendgrid', 'aws', 'sdk', 'provider', 'integration'],
    fields: [F.text('provider', 'Provider', 'Stripe'), F.text('call', 'Call', 'charges.create')],
    summary: (d) => (d.provider ? `${d.provider}: ${d.call || ''}` : ''),
    nextBy: { error: errNext },
  }),
  N('net.oauth', 'OAuth / Token Exchange', 'network', {
    icon: '\u26BF', out: ['token:data|token', 'error:error|error'], kw: ['token', 'oauth2', 'login', 'bearer', 'refresh', 'openid'],
    fields: [F.sel('grant', 'Grant', ['authorization_code', 'client_credentials', 'refresh_token', 'password'], 'authorization_code'), F.text('provider', 'Provider', 'Google')],
    summary: (d) => d.grant || '',
    nextBy: { error: ['err.log', 'err.throw', 'net.respond'] },
  }),
  N('net.ratelimit', 'Rate Limiter / Throttle', 'network', {
    icon: '\u29D6', out: ['allowed:flow|allowed', 'limited:flow|limited'], kw: ['throttle', 'quota', '429', 'limit'],
    fields: [F.num('limit', 'Requests', 100, 1), F.text('window', 'Per', '1m')],
    summary: (d) => (d.limit ? `${d.limit} / ${d.window || '1m'}` : ''),
    nextBy: { limited: ['net.respond', 'err.log'] },
  }),
];
