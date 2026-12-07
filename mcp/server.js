#!/usr/bin/env node
// GRIDCoder MCP server. Zero dependencies (Node 18+).
//
//   agent client --stdio (MCP / JSON-RPC)--> this process --HTTP--> hub --SSE--> GRIDCoder browser tab
//
// The first process to start owns the "hub": a local HTTP server on 127.0.0.1 that serves the app
// and relays tool calls to the open tab. Further processes (e.g. a second editor window) notice the
// port is taken and forward their calls to that hub, so everything shares one canvas.
//
// Logging goes to stderr only: stdout is reserved for MCP messages.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { TOOLS, INSTRUCTIONS, GUIDE, RESOURCES } from './tools.js';
import { welcomeHtml } from './welcome.js';

// When packaged as a single executable (Node SEA), the app files are embedded assets instead of files on disk.
// Everything below works unchanged when run as plain `node mcp/server.js`.
const sea = (() => {
  try {
    const m = process.getBuiltinModule && process.getBuiltinModule('node:sea');
    return m && m.isSea() ? m : null;
  } catch { return null; }
})();

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const flagValue = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };

const ROOT = sea ? '' : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
const VERSION = '0.9.0';
const CALL_TIMEOUT_MS = 45000;
const MAX_BODY = 40 * 1024 * 1024;

const log = (...a) => console.error('[gridcoder-mcp]', ...a);
const QUIET = flag('--quiet') || process.env.GRIDCODER_QUIET === '1';
const agentLog = (...a) => { if (!QUIET) log(...a); };

/** Compact one-line JSON for the console (truncate long strings / arrays). */
function brief(value, depth = 0) {
  if (value == null) return String(value);
  if (typeof value === 'string') return value.length > 80 ? JSON.stringify(value.slice(0, 77) + '...') : JSON.stringify(value);
  if (typeof value !== 'object') return JSON.stringify(value);
  if (depth > 2) return Array.isArray(value) ? `[${value.length}]` : '{…}';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    if (value.length > 6) return `[${value.length} items]`;
    return `[${value.map((v) => brief(v, depth + 1)).join(', ')}]`;
  }
  const keys = Object.keys(value);
  if (!keys.length) return '{}';
  const shown = keys.slice(0, 8).map((k) => `${k}:${brief(value[k], depth + 1)}`);
  return `{${shown.join(', ')}${keys.length > 8 ? `, +${keys.length - 8}` : ''}}`;
}

function briefResult(r) {
  if (!r) return 'empty';
  if (r.isError) return `ERROR ${String(r.text || '').replace(/\s+/g, ' ').slice(0, 160)}`;
  if (r.image) return `ok image(${r.image.mimeType || 'image'}, ${String(r.image.data || '').length} b64 chars)${r.text ? ' ' + String(r.text).replace(/\s+/g, ' ').slice(0, 80) : ''}`;
  const t = String(r.text ?? 'ok').replace(/\s+/g, ' ');
  return `ok ${t.length > 160 ? t.slice(0, 157) + '...' : t}`;
}

// ------------------------------------------------------------------ token
const TOKEN_RE = /^[a-f0-9]{48}$/;
function readStateToken() {
  try {
    const t = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).token;
    if (TOKEN_RE.test(t)) return t;
  } catch { /* no saved token yet */ }
  return null;
}

// ------------------------------------------------------------------ settings
// Precedence: command-line flag > environment variable > saved welcome-screen choice (packaged app only) > default.
const CONFIG_FILE = path.join(os.homedir(), '.gridcoder', 'config.json');
function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (c && typeof c === 'object') return c;
  } catch { /* no saved config yet */ }
  return {};
}
function saveConfig(c) {
  try { fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true }); fs.writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2)); } catch { /* best effort */ }
}
const saved = sea ? loadConfig() : {};

// Listen address and port can change once, when the welcome screen applies the user's choice.
let PORT, BIND, LOOPBACK, BASE, STATE_FILE, allowedHosts, allowedOrigins, hubToken;
/** BIND: 127.0.0.1 (this machine only) or 0.0.0.0 (e.g. a harness in Docker can reach /mcp, with a bearer token). */
function configure(bind, port) {
  BIND = bind;
  PORT = port;
  LOOPBACK = ['127.0.0.1', 'localhost', '::1'].includes(BIND);
  BASE = `http://${HOST}:${PORT}`;
  STATE_FILE = path.join(os.tmpdir(), `gridcoder-mcp-${PORT}.json`);
  allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
  allowedOrigins = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
  // Reuse a previous token so open browser tabs reconnect after a restart.
  hubToken = readStateToken() || crypto.randomBytes(24).toString('hex');
}
configure(
  flagValue('--host') || process.env.GRIDCODER_HOST || saved.host || HOST,
  Number(flagValue('--port')) || Number(process.env.GRIDCODER_PORT) || Number(saved.port) || 8765,
);

function tokenOk(given, expected) {
  if (typeof given !== 'string' || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// ------------------------------------------------------------------ hub state
/** @type {Map<string, {cid: string, res: import('node:http').ServerResponse, ping: NodeJS.Timeout}>} */
const tabs = new Map();
let activeCid = null;
/** @type {Map<string, {resolve: Function, timer: NodeJS.Timeout, cid: string}>} */
const pending = new Map();

const activeTab = () => tabs.get(activeCid) || [...tabs.values()].pop() || null;

const noTab = () => `No GRIDCoder tab is connected. Ask the user to open ${BASE}/ in a browser (this MCP server serves the app there), then try again.`;

function callTab(tool, args) {
  const tab = activeTab();
  if (!tab) {
    agentLog(`tool ${tool}: no browser tab connected`);
    return Promise.resolve({ isError: true, text: noTab() });
  }
  const t0 = Date.now();
  agentLog(`tool ${tool} → tab ${tab.cid.slice(0, 8)}…  ${brief(args || {})}`);
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      agentLog(`tool ${tool}: TIMEOUT after ${CALL_TIMEOUT_MS / 1000}s`);
      resolve({ isError: true, text: `The GRIDCoder tab did not answer within ${CALL_TIMEOUT_MS / 1000}s. It may be in the background or busy; ask the user to look at the tab and retry.` });
    }, CALL_TIMEOUT_MS);
    pending.set(id, {
      resolve: (r) => {
        agentLog(`tool ${tool}: ${briefResult(r)}  (${Date.now() - t0}ms)`);
        resolve(r);
      },
      timer,
      cid: tab.cid,
    });
    tab.res.write(`event: call\ndata: ${JSON.stringify({ id, tool, args })}\n\n`);
  });
}

function dropTab(cid) {
  const tab = tabs.get(cid);
  if (!tab) return;
  clearInterval(tab.ping);
  tabs.delete(cid);
  if (activeCid === cid) activeCid = null;
  agentLog(`tab disconnected (${cid.slice(0, 8)}…, ${tabs.size} open)`);
  for (const [id, p] of pending) {
    if (p.cid === cid) {
      clearTimeout(p.timer);
      pending.delete(id);
      p.resolve({ isError: true, text: 'The GRIDCoder tab was closed before it finished. Ask the user to reopen it.' });
    }
  }
}

// ------------------------------------------------------------------ http hub
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json',
};
const PUBLIC_DIRS = ['css', 'js'];

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  const payload = isObj ? JSON.stringify(body) : body;
  res.writeHead(status, { 'cache-control': 'no-store', ...(isObj ? { 'content-type': 'application/json' } : {}), ...headers });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const parts = rel.split('/').filter(Boolean);
  const top = parts[0];
  if (!(rel === '/index.html' || PUBLIC_DIRS.includes(top)) || parts.some((p) => p.startsWith('.') || p === '..')) {
    return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  }
  const type = MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream';
  const done = (err, buf) => {
    if (err) return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
    if (rel === '/index.html') {
      const html = buf.toString('utf8').replace('</head>', `  <meta name="gridcoder-agent" content="${hubToken}">\n</head>`);
      return send(res, 200, html, { 'content-type': type });
    }
    send(res, 200, buf, { 'content-type': type });
  };
  if (sea) {
    let buf = null;
    try { buf = Buffer.from(sea.getAsset(parts.join('/'))); } catch { /* not embedded */ }
    return done(buf ? null : new Error('missing'), buf);
  }
  const file = path.join(ROOT, ...parts);
  if (!file.startsWith(ROOT + path.sep)) return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  fs.readFile(file, done);
}

// MCP over HTTP (Streamable HTTP, JSON responses) for harnesses that want a URL: http://localhost:8765/mcp
// Declared below with the stdio handler; shares handle().
function onMcpHttp(req, res) {
  const who = String(req.socket.remoteAddress || '?').replace(/^::ffff:/, '');
  const t0 = Date.now();
  res.on('finish', () => log(`mcp http: ${req.method} from ${who} (host ${req.headers.host || '-'}) -> ${res.statusCode} in ${Date.now() - t0}ms${res.statusCode === 401 ? ' (send header "Authorization: Bearer <token>")' : ''}`));
  return onMcpHttpInner(req, res, who);
}

async function onMcpHttpInner(req, res, who) {
  const cors = { 'cache-control': 'no-store' };
  // A client on this same machine that addresses us as localhost/127.0.0.1 is as trusted as the stdio client, so it needs no token.
  const sameMachine = (who === '127.0.0.1' || who === '::1') && allowedHosts.has(String(req.headers.host || '').toLowerCase()) && !req.headers.origin;
  if (!LOOPBACK && !sameMachine) {
    // Reachable from other machines/containers: require the bearer token (printed at startup).
    const m = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''));
    if (!m || !tokenOk(m[1].trim(), hubToken)) return send(res, 401, { error: 'Missing or wrong bearer token' }, { ...cors, 'www-authenticate': 'Bearer' });
  } else if (LOOPBACK) {
    if (!allowedHosts.has(String(req.headers.host || '').toLowerCase())) return send(res, 403, 'Bad host', { 'content-type': 'text/plain' });
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return send(res, 403, 'Bad origin', { 'content-type': 'text/plain' });
  }
  if (req.method === 'DELETE') return send(res, 200, '', cors);
  if (req.method !== 'POST') return send(res, 405, 'Use POST', { ...cors, allow: 'POST', 'content-type': 'text/plain' });
  let body;
  try { body = await readBody(req); } catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  const one = async (msg) => {
    if (!msg || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: msg && msg.id != null ? msg.id : null, error: { code: -32600, message: 'Invalid request' } };
    if (msg.id === undefined || msg.id === null) return null; // notification
    try { return { jsonrpc: '2.0', id: msg.id, result: await handle(msg, 'http') }; }
    catch (err) { return { jsonrpc: '2.0', id: msg.id, error: { code: err.code || -32603, message: err.message || String(err) } }; }
  };
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(one))).filter(Boolean);
    return out.length ? send(res, 200, out, cors) : send(res, 202, '', cors);
  }
  const out = await one(body);
  return out ? send(res, 200, out, cors) : send(res, 202, '', cors);
}

async function onRequest(req, res) {
  if (new URL(req.url, BASE).pathname === '/mcp') return onMcpHttp(req, res);
  // DNS-rebinding and cross-site protection
  if (!allowedHosts.has(String(req.headers.host || '').toLowerCase())) return send(res, 403, 'Bad host', { 'content-type': 'text/plain' });
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) return send(res, 403, 'Bad origin', { 'content-type': 'text/plain' });

  const url = new URL(req.url, BASE);
  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { 'content-type': 'text/plain' });
    if (url.pathname === '/favicon.ico') {
      const icon = readIcon();
      if (icon) return send(res, 200, icon.buf, { 'content-type': icon.type, 'cache-control': 'max-age=86400' });
    }
    return serveStatic(req, res, url.pathname);
  }

  const given = req.headers['x-gridcoder-token'] || url.searchParams.get('token');
  if (!tokenOk(given, hubToken)) return send(res, 401, { error: 'bad token' });

  try {
    if (req.method === 'GET' && url.pathname === '/api/status') {
      return send(res, 200, { ok: true, tabs: tabs.size, version: VERSION });
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      const cid = (url.searchParams.get('cid') || crypto.randomUUID()).slice(0, 64);
      res.writeHead(200, {
        'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no',
      });
      res.write('retry: 2000\nevent: hello\ndata: {}\n\n');
      if (tabs.has(cid)) dropTab(cid);
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      tabs.set(cid, { cid, res, ping });
      activeCid = cid;
      res.on('close', () => dropTab(cid));
      agentLog(`tab connected (${cid.slice(0, 8)}…, ${tabs.size} open)`);
      return undefined;
    }

    if (req.method === 'POST' && url.pathname === '/api/claim') {
      const { cid } = await readBody(req);
      if (tabs.has(cid)) activeCid = cid;
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/result') {
      const { id, result } = await readBody(req);
      const p = pending.get(id);
      if (p) { clearTimeout(p.timer); pending.delete(id); p.resolve(result || { isError: true, text: 'empty result' }); }
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/call') {
      const { tool, args } = await readBody(req);
      return send(res, 200, await callTab(String(tool), args || {}));
    }

    return send(res, 404, { error: 'not found' });
  } catch (err) {
    return send(res, 400, { error: String(err && err.message ? err.message : err) });
  }
}

// ------------------------------------------------------------------ hub ownership
let hubUp = false;
let hubStarting = null;

/** Try to become the hub. Resolves true if we own the port, false if another process does. */
function ensureHub() {
  if (hubUp) return Promise.resolve(true);
  if (hubStarting) return hubStarting;
  hubStarting = new Promise(async (resolve) => {
    // On Windows a second copy can bind 127.0.0.1:PORT even while another holds 0.0.0.0:PORT, so ask the port first.
    if (await isGridcoderHub()) { hubStarting = null; resolve(false); return; }
    const server = http.createServer((req, res) => { onRequest(req, res); });
    server.once('error', (err) => {
      hubStarting = null;
      if (err.code !== 'EADDRINUSE') log('hub failed to start:', err.message);
      resolve(false);
    });
    server.listen(PORT, BIND, () => {
      hubUp = true;
      hubStarting = null;
      if (!LOOPBACK) log(`listening on ${BIND}:${PORT}. MCP URL: http://<this-machine>:${PORT}/mcp (from Docker: http://host.docker.internal:${PORT}/mcp). Clients on this machine using localhost need no token; others send header "Authorization: Bearer ${hubToken}"`);
      try { fs.writeFileSync(STATE_FILE, JSON.stringify({ token: hubToken, pid: process.pid, port: PORT }), { mode: 0o600 }); } catch { /* best effort */ }
      log(`app and bridge ready at ${BASE}/`);
      resolve(true);
    });
  });
  return hubStarting;
}

async function forward(tool, args) {
  const token = readStateToken();
  if (!token) throw new Error('hub token unavailable');
  const r = await fetch(`${BASE}/api/call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-gridcoder-token': token },
    body: JSON.stringify({ tool, args }),
  });
  if (!r.ok) throw new Error(`hub answered ${r.status}`);
  return r.json();
}

async function runTool(name, args) {
  if (await ensureHub()) return callTab(name, args);
  agentLog(`tool ${name}: forwarding to hub on :${PORT}`);
  try {
    const t0 = Date.now();
    agentLog(`tool ${name} → hub  ${brief(args || {})}`);
    const r = await forward(name, args);
    agentLog(`tool ${name}: ${briefResult(r)}  (${Date.now() - t0}ms, via hub)`);
    return r;
  } catch (err) {
    // The hub's owner may have exited. Try to take over once.
    hubUp = false;
    agentLog(`tool ${name}: hub unreachable (${err.message}); trying to take over`);
    if (await ensureHub()) return callTab(name, args);
    return { isError: true, text: `Could not reach the GRIDCoder server on port ${PORT} (${err.message}). Is another program using that port? Set GRIDCODER_PORT to use a different one.` };
  }
}

// ------------------------------------------------------------------ MCP over stdio
const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];
const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

function toContent(r) {
  const content = [];
  if (r && r.text !== undefined) content.push({ type: 'text', text: String(r.text) });
  if (r && r.image) content.push({ type: 'image', data: r.image.data, mimeType: r.image.mimeType || 'image/png' });
  if (!content.length) content.push({ type: 'text', text: 'ok' });
  return content;
}

async function readResource(uri) {
  if (uri === 'gridcoder://guide') return { uri, mimeType: 'text/markdown', text: GUIDE };
  const tool = uri === 'gridcoder://node-types' ? 'list_node_types' : uri === 'gridcoder://diagram' ? 'get_diagram' : null;
  if (!tool) throw Object.assign(new Error(`Unknown resource ${uri}`), { code: -32002 });
  const r = await runTool(tool, {});
  if (r.isError) throw Object.assign(new Error(r.text), { code: -32603 });
  return { uri, mimeType: tool === 'get_diagram' ? 'application/json' : 'text/plain', text: r.text };
}

async function handle(msg, via = 'stdio') {
  const { method, params = {} } = msg;
  switch (method) {
    case 'initialize': {
      const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
      const client = params.clientInfo || {};
      agentLog(`agent connected via ${via}: ${client.name || '?'} ${client.version || ''} (protocol ${v})`.trim());
      ensureHub();
      return {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false } },
        serverInfo: { name: 'gridcoder', title: 'GRIDCoder flowchart builder (by Julien Brami)', version: VERSION },
        instructions: INSTRUCTIONS,
      };
    }
    case 'ping': return {};
    case 'tools/list':
      agentLog(`agent tools/list (${TOOLS.length} tools)`);
      return { tools: TOOLS };
    case 'tools/call': {
      const name = params.name;
      if (!TOOL_NAMES.has(name)) throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
      const r = await runTool(name, params.arguments || {});
      return { content: toContent(r), isError: !!r.isError };
    }
    case 'resources/list':
      agentLog('agent resources/list');
      return { resources: RESOURCES };
    case 'resources/templates/list': return { resourceTemplates: [] };
    case 'resources/read':
      agentLog(`agent resources/read ${params.uri || ''}`);
      return { contents: [await readResource(params.uri)] };
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

function write(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

function attachStdio() {
agentLog('MCP stdio ready — waiting for an agent');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
  const isRequest = msg && msg.id !== undefined && msg.id !== null && typeof msg.method === 'string';
  if (!msg || typeof msg.method !== 'string') return; // responses to us: we never send requests
  if (!isRequest) {
    if (msg.method === 'notifications/initialized') agentLog('agent initialized');
    else if (msg.method) agentLog(`agent notify ${msg.method}`);
    return;
  }
  try {
    write({ jsonrpc: '2.0', id: msg.id, result: await handle(msg, 'stdio') });
  } catch (err) {
    agentLog(`agent error on ${msg.method}: ${err.message || err}`);
    write({ jsonrpc: '2.0', id: msg.id, error: { code: err.code || -32603, message: err.message || String(err) } });
  }
});
rl.on('close', () => { agentLog('agent stdio closed'); process.exit(0); });
}
process.on('uncaughtException', (err) => log('uncaught:', err && err.stack ? err.stack : err));
process.on('unhandledRejection', (err) => log('unhandled:', err));

// ------------------------------------------------------------------ launcher (CLI)
const USAGE = `GRIDCoder ${VERSION}: flowchart builder + MCP server
Created by Julien Brami

Usage: ${sea ? 'gridcoder' : 'node mcp/server.js'} [options]

  (no options)   ${sea ? 'Show the welcome screen (choose address and port), then open the app.' : 'Serve the app only when run in a terminal. Agent clients start this process with pipes, which makes it speak MCP.'}
  --welcome      Show the welcome screen, even if you chose not to see it again.
  --serve        Serve the app only${sea ? '' : ' (default when run in a terminal)'}.
  --mcp          Speak MCP over stdio (use this in your agent client's config).
  --open         Open the app in your browser once it is running${sea ? ' (default)' : ''}.
  --no-open      Do not open a browser.
  --host ADDR    Address to listen on (default 127.0.0.1). Use 0.0.0.0 for Docker clients; /mcp then needs a bearer token.
                 The app is also an MCP server over HTTP at http://127.0.0.1:PORT/mcp (for harnesses that connect by URL).
  --port N       Port to use (default 8765, or the GRIDCODER_PORT environment variable).
  --quiet        Less agent activity in the console (or set GRIDCODER_QUIET=1).
  --version      Print the version.
  --help         Print this help.
`;

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => log(`could not open a browser; open ${url} yourself`));
    child.unref();
  } catch { log(`could not open a browser; open ${url} yourself`); }
}

/** Is whatever holds our port a GRIDCoder hub? (Same token file, so only our own copies answer.) */
async function isGridcoderHub() {
  const token = readStateToken();
  if (!token) return false;
  try {
    const r = await fetch(`${BASE}/api/status`, { headers: { 'x-gridcoder-token': token }, signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch { return false; }
}

/** Keep a double-clicked console window readable when something goes wrong. */
function pauseThenExit(code) {
  if (!process.stdin.isTTY) process.exit(code);
  console.error('\nPress Enter to close.');
  process.stdin.once('data', () => process.exit(code));
  process.stdin.resume();
}

if (flag('--version')) { console.log(VERSION); process.exit(0); }
if (flag('--help') || flag('-h')) { console.log(USAGE); process.exit(0); }

// Plain `node mcp/server.js`: a terminal (or --serve) only serves the app; an agent client spawns us with pipes.
// The packaged executable cannot guess from pipes (a file manager launch has none either), so it serves unless --mcp is given.
const mcpMode = flag('--mcp');
// Double-clicking the packaged app (no arguments) shows the welcome screen unless the user turned it off.
const welcomeWanted = !mcpMode && (flag('--welcome') || (!!sea && argv.every((a) => a === '--no-open') && !saved.skipWelcome));
const serveOnly = !mcpMode && (flag('--serve') || (sea ? true : !!process.stdin.isTTY));
const wantOpen = !flag('--no-open') && (flag('--open') || (!!sea && serveOnly));

/** The welcome screen's logo: the PNG if the build embedded one, else the SVG. */
function readIcon() {
  const names = [['icon.png', 'image/png'], ['icon.svg', 'image/svg+xml']];
  for (const [name, type] of names) {
    try {
      if (sea) return { buf: Buffer.from(sea.getAsset(name)), type };
      const file = path.join(ROOT, 'build', name === 'icon.png' ? 'icon_512x512.png' : 'gridcoder.svg');
      if (fs.existsSync(file)) return { buf: fs.readFileSync(file), type };
    } catch { /* try next */ }
  }
  return null;
}

/** Welcome screen: a short-lived page on a random local port. "Start" applies host/port and starts the real server. */
function runWelcome() {
  const lt = crypto.randomBytes(16).toString('hex');
  const icon = readIcon();
  let lport = 0;
  const lan = () => Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const server = http.createServer(async (req, res) => {
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `127.0.0.1:${lport}` && host !== `localhost:${lport}`) return send(res, 403, 'Bad host', { 'content-type': 'text/plain' });
    const pathname = new URL(req.url, 'http://x').pathname;
    if (req.method === 'GET' && pathname === '/') {
      return send(res, 200, welcomeHtml({ version: VERSION, token: lt, host: BIND === '0.0.0.0' ? '0.0.0.0' : HOST, port: PORT, hasIcon: !!icon }), { 'content-type': 'text/html; charset=utf-8' });
    }
    if (req.method === 'GET' && pathname === '/icon' && icon) return send(res, 200, icon.buf, { 'content-type': icon.type });
    if (req.method === 'POST' && pathname === '/start') {
      if (req.headers['x-launcher-token'] !== lt || (req.headers.origin && req.headers.origin !== `http://${host}`)) return send(res, 403, { error: 'forbidden' });
      let body;
      try { body = await readBody(req); } catch { return send(res, 400, { ok: false, error: 'bad request' }); }
      const bind = body.host === '0.0.0.0' ? '0.0.0.0' : HOST;
      const port = Number(body.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return send(res, 200, { ok: false, error: 'Enter a port between 1024 and 65535.' });
      configure(bind, port);
      let existing = false;
      if (!(await ensureHub())) {
        if (!(await isGridcoderHub())) return send(res, 200, { ok: false, error: `Port ${port} is already used by another program. Choose a different port.` });
        existing = true;
      }
      saveConfig({ host: bind, port, skipWelcome: !!body.skip });
      console.error(`GRIDCoder ${VERSION}, created by Julien Brami\nGRIDCoder ${existing ? 'is already running' : 'is running'} at ${BASE}/${LOOPBACK ? '' : ` (listening on all interfaces, port ${PORT})`}\nClose this window or press Ctrl+C to quit.`);
      send(res, 200, { ok: true, existing, url: `${BASE}/`, port, token: hubToken, lan: lan(), loopback: LOOPBACK });
      // The welcome page has done its job; free its port. An already-running copy owns the app, so we are done.
      setTimeout(() => { server.close(); if (server.closeAllConnections) server.closeAllConnections(); if (existing) process.exit(0); }, existing ? 4000 : 8000);
      return undefined;
    }
    return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  });
  server.listen(0, HOST, () => {
    lport = server.address().port;
    const url = `http://${HOST}:${lport}/`;
    console.error(`GRIDCoder ${VERSION}, created by Julien Brami\nWelcome screen: ${url}\n(If your browser did not open, open that address. Close this window to quit.)`);
    if (!flag('--no-open')) openBrowser(url);
  });
}

if (welcomeWanted) {
  runWelcome();
} else {
if (!serveOnly) attachStdio();
// Start the hub eagerly so the app URL works before the first tool call.
ensureHub().then(async (owned) => {
  if (!serveOnly) return;
  if (owned) {
    console.error(`GRIDCoder ${VERSION}, created by Julien Brami\nRunning at ${BASE}/\n${sea ? 'Close this window or press Ctrl+C to quit.' : '(Ctrl+C to stop)'}`);
    if (wantOpen) openBrowser(`${BASE}/`);
    return;
  }
  if (await isGridcoderHub()) {
    console.error(`GRIDCoder is already running at ${BASE}/`);
    if (wantOpen) openBrowser(`${BASE}/`);
    if (sea) setTimeout(() => process.exit(0), 500);
    return;
  }
  console.error(`Port ${PORT} is already in use by another program. If that is GRIDCoder, it is available at ${BASE}/\nTo use a different port run with --port N or set GRIDCODER_PORT (diagrams saved in the browser belong to one address, so keep the same port).`);
  if (sea) pauseThenExit(1);
});
}
