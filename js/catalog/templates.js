// Starter diagrams for the template gallery.
//
// nodes: [key, typeId, col, row, { title?, data?, color? }]
// edges: 'from[:port]>to[:port][|label]'   (ports default to the first sensible one)
import { buildGraph, COL, ROW } from '../graph/build.js';

export const TEMPLATE_GROUPS = ['All', 'Basics', 'Web API', 'Resilience', 'Events', 'DevOps', 'AI'];

const T = (id, name, group, desc, nodes, edges) => ({ id, name, group, desc, nodes, edges });

export const TEMPLATES = [
  T('basic', 'Basic flow', 'Basics', 'Start, a step, a decision and two endings. A tidy place to begin.', [
    ['s', 'flow.start', 0, 1],
    ['p', 'flow.process', 1, 1, { title: 'Do the work', data: { action: 'process the input' } }],
    ['d', 'flow.decision', 2, 1, { title: 'Succeeded?', data: { condition: 'result.ok' } }],
    ['ok', 'flow.end', 3, 0, { title: 'Done', data: { value: 'result' } }],
    ['bad', 'flow.end', 3, 2, { title: 'Give up', data: { value: 'error' } }],
  ], ['s>p', 'p>d', 'd:true>ok', 'd:false>bad']),

  T('loop', 'Batch with For Each', 'Basics', 'Load rows, loop over them, call an API for each and collect the result.', [
    ['s', 'flow.start', 0, 1],
    ['q', 'data.sql', 1, 1, { title: 'Load pending orders', data: { op: 'SELECT', query: 'SELECT * FROM orders WHERE status = \'pending\'' } }],
    ['fe', 'flow.foreach', 2, 1, { data: { item: 'order', collection: 'orders' } }],
    ['http', 'net.http', 3, 0, { title: 'Submit order', data: { method: 'POST', url: 'https://api.example.com/orders' } }],
    ['tally', 'logic.set', 4, 0, { title: 'Count result', data: { name: 'processed', value: 'processed + 1' } }],
    ['end', 'flow.end', 3, 2, { title: 'All processed', data: { value: 'processed' } }],
  ], ['s>q', 'q:rows>fe', 'fe:item>http', 'http:success>tally', 'tally>fe|next', 'fe:done>end']),

  T('login', 'Login endpoint', 'Web API', 'POST /login: validate, look the user up, verify the password, return a token.', [
    ['route', 'net.route', 0, 1, { data: { method: 'POST', path: '/login' } }],
    ['val', 'logic.validate', 1, 1, { title: 'Validate body', data: { schema: 'LoginBody' } }],
    ['find', 'data.sql', 2, 0, { title: 'Find user', data: { op: 'SELECT', query: 'SELECT * FROM users WHERE email = $1' } }],
    ['chk', 'flow.decision', 3, 0, { title: 'Password matches?', data: { condition: 'bcrypt.compare(pw, user.hash)' } }],
    ['ok', 'net.respond', 4, 0, { title: 'Respond 200', data: { status: 200, body: '{ "token": "..." }' } }],
    ['deny', 'net.respond', 4, 1, { title: 'Respond 401', data: { status: 401, body: '{ "error": "invalid credentials" }' } }],
    ['bad', 'net.respond', 2, 2, { title: 'Respond 400', data: { status: 400, body: '{ "error": "bad request" }' } }],
    ['e500', 'net.respond', 3, -1, { title: 'Respond 500', data: { status: 500, body: '{ "error": "server error" }' } }],
    ['note', 'note.note', 1, -1, { data: { text: 'Never log passwords or tokens.' } }],
  ], ['route>val', 'val:valid>find', 'val:invalid>bad', 'find:rows>chk', 'find:error>e500', 'chk:true>ok', 'chk:false>deny']),

  T('crud', 'Create-record endpoint', 'Web API', 'Authenticated POST that validates, inserts a row and handles failures.', [
    ['route', 'net.route', 0, 1, { data: { method: 'POST', path: '/users' } }],
    ['auth', 'sec.authn', 1, 1, { data: { method: 'JWT' } }],
    ['val', 'logic.validate', 2, 0, { title: 'Validate body', data: { schema: 'NewUser' } }],
    ['ins', 'data.sql', 3, 0, { title: 'Insert user', data: { op: 'INSERT', query: 'INSERT INTO users (...) VALUES (...)' } }],
    ['r201', 'net.respond', 4, 0, { title: 'Respond 201', data: { status: 201, body: '{ "id": 1 }' } }],
    ['log', 'err.log', 4, 1, { title: 'Log failure', data: { level: 'error', message: 'insert failed' } }],
    ['r500', 'net.respond', 5, 1, { title: 'Respond 500', data: { status: 500, body: '{ "error": "server error" }' } }],
    ['r422', 'net.respond', 3, 1, { title: 'Respond 422', data: { status: 422, body: '{ "errors": [] }' } }],
    ['r401', 'net.respond', 2, 2, { title: 'Respond 401', data: { status: 401, body: '{ "error": "unauthorized" }' } }],
  ], ['route>auth', 'auth:authenticated>val', 'auth:denied>r401', 'val:valid>ins', 'val:invalid>r422', 'ins:rows>r201', 'ins:error>log', 'log>r500']),

  T('ratelimit', 'Rate-limited API', 'Web API', 'Throttle callers before the handler runs; reply 429 when they go over.', [
    ['route', 'net.route', 0, 1, { data: { method: 'GET', path: '/search' } }],
    ['rl', 'net.ratelimit', 1, 1, { data: { limit: 100, window: '1m' } }],
    ['h', 'flow.process', 2, 0, { title: 'Run search', data: { action: 'query the index' } }],
    ['r200', 'net.respond', 3, 0, { title: 'Respond 200', data: { status: 200, body: '{ "results": [] }' } }],
    ['r429', 'net.respond', 2, 2, { title: 'Respond 429', data: { status: 429, body: '{ "error": "slow down" }' } }],
  ], ['route>rl', 'rl:allowed>h', 'rl:limited>r429', 'h>r200']),

  T('retry', 'API call with retry & fallback', 'Resilience', 'Call a flaky service, retry with backoff, then fall back to cached data.', [
    ['s', 'flow.start', 0, 0],
    ['http', 'net.http', 1, 0, { data: { method: 'GET', url: 'https://api.example.com/items' } }],
    ['ret', 'err.retry', 1, 1, { data: { max: 3, backoff: 'exponential' } }],
    ['fb', 'err.fallback', 2, 1, { data: { value: 'cached response' } }],
    ['parse', 'logic.parse', 2, 0, { data: { format: 'JSON' } }],
    ['end', 'flow.end', 3, 0, { title: 'Return items', data: { value: 'items' } }],
  ], ['s>http', 'http:success>parse', 'http:error>ret', 'ret:success>parse', 'ret:failed>fb', 'parse:parsed>end', 'fb>end']),

  T('trycatch', 'Try / catch / finally', 'Resilience', 'The classic error-handling shape with a cleanup branch that always runs.', [
    ['s', 'flow.start', 0, 1],
    ['try', 'err.try', 1, 1],
    ['work', 'flow.process', 2, 0, { title: 'Risky work', data: { action: 'write to the file' } }],
    ['handle', 'err.log', 2, 1, { title: 'Handle error', data: { level: 'error', message: 'work failed' } }],
    ['clean', 'flow.process', 2, 2, { title: 'Clean up', data: { action: 'release resources' } }],
    ['end', 'flow.end', 3, 1, { title: 'Done', data: { value: '' } }],
  ], ['s>try', 'try:try>work', 'try:catch>handle', 'try:finally>clean', 'work>end', 'handle>end']),

  T('queue', 'Queue consumer', 'Events', 'Consume messages, route by event type and publish a follow-up event.', [
    ['sub', 'data.mqsub', 0, 1, { data: { broker: 'Kafka', topic: 'orders' } }],
    ['sw', 'flow.switch', 1, 1, { title: 'Route by type', data: { expr: 'event.type', cases: ['order.created', 'order.cancelled'] } }],
    ['a', 'flow.process', 2, 0, { title: 'Reserve stock', data: { action: 'reserve inventory' } }],
    ['b', 'flow.process', 2, 1, { title: 'Release stock', data: { action: 'return inventory' } }],
    ['c', 'err.log', 2, 2, { title: 'Unknown event', data: { level: 'warn', message: 'unhandled event type' } }],
    ['emit', 'ev.emit', 3, 0, { data: { event: 'stock.updated', payload: '{ "sku": "..." }' } }],
  ], ['sub:message>sw', 'sw:case_0>a', 'sw:case_1>b', 'sw:default>c', 'a>emit', 'b>emit']),

  T('cicd', 'CI/CD pipeline', 'DevOps', 'Build and test on every push, deploy on success, alert on failure.', [
    ['trig', 'ev.listen', 0, 1, { data: { event: 'git.push' } }],
    ['build', 'ops.ci', 1, 1, { title: 'Build', data: { stage: 'build', job: 'compile' } }],
    ['test', 'ops.ci', 2, 1, { title: 'Test', data: { stage: 'test', job: 'unit-tests' } }],
    ['dep', 'ops.deploy', 3, 1, { data: { env: 'staging', version: 'v1.2.3' } }],
    ['log', 'err.log', 2, 2, { title: 'Pipeline failed', data: { level: 'error', message: 'build or tests failed' } }],
    ['note', 'ops.notify', 3, 2, { title: 'Alert the team', data: { channel: 'slack', to: '#engineering', subject: 'Pipeline failed' } }],
  ], ['trig>build', 'build:pass>test', 'build:fail>log', 'test:pass>dep', 'test:fail>log', 'log>note']),

  T('agent', 'AI agent with tools', 'AI', 'An LLM loop: think, call a tool when needed, feed the result back, then answer.', [
    ['s', 'flow.start', 0, 1],
    ['llm', 'ai.llm', 1, 1, { data: { model: 'gpt-4o' } }],
    ['d', 'flow.decision', 2, 1, { title: 'Needs a tool?', data: { condition: 'response.tool_calls.length > 0' } }],
    ['tool', 'ai.tool', 3, 0, { data: { tool: 'search_web', args: '{ "q": "..." }' } }],
    ['end', 'flow.end', 3, 2, { title: 'Final answer', data: { value: 'response.content' } }],
  ], ['s>llm', 'llm:response>d', 'd:true>tool', 'd:false>end', 'tool:result>llm|observation']),
];

/** Turn a template into a plain {nodes, edges} graph with local ids. Returns { graph, problems }. */
export function buildTemplate(t) {
  const { graph, problems } = buildGraph(t, { colWidth: COL, rowHeight: ROW });
  return { graph, problems };
}
