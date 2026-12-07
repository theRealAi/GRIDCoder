// Browser end of the MCP bridge. When the page was served by `node mcp/server.js`, the server injects
// <meta name="gridcoder-agent" content="TOKEN">. We then open an SSE stream to receive tool calls,
// run them through api.js and POST the results back. Without that meta tag (plain static server)
// the bridge stays dormant and the UI hides its status pill.
import { prefs } from '../state/prefs.js';
import { callTool } from './api.js';

const token = document.querySelector('meta[name="gridcoder-agent"]')?.content || '';
const cid = Math.random().toString(36).slice(2, 10);
const listeners = new Set();

// 'unavailable' (no server), 'connecting', 'connected', 'stale' (token rejected)
let state = token ? 'connecting' : 'unavailable';
let source = null;
let retry = 0;
let chain = Promise.resolve();

export const bridge = {
  available: !!token,
  /** What the pill should show: unavailable | connecting | connected | off | stale. */
  status() { return state === 'connected' && !prefs.get('agent') ? 'off' : state; },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

function setState(s) {
  if (s === state) return;
  state = s;
  for (const fn of listeners) fn();
}

const post = (path, body) => fetch(path, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-gridcoder-token': token },
  body: JSON.stringify(body),
});

async function handleCall(msg) {
  let res;
  if (!prefs.get('agent')) {
    res = { isError: true, text: 'The user has turned off agent access in GRIDCoder (Preferences > Agents). Ask them to turn it back on.' };
  } else {
    res = await callTool(msg.tool, msg.args);
  }
  try {
    await post('/api/result', { id: msg.id, result: res });
  } catch {
    // the server went away mid-call; nothing useful to do
  }
}

function open() {
  if (source) source.close();
  source = new EventSource(`/api/events?token=${encodeURIComponent(token)}&cid=${cid}`);
  source.addEventListener('hello', () => { retry = 0; setState('connected'); });
  source.addEventListener('call', (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    chain = chain.then(() => handleCall(msg));
  });
  source.addEventListener('error', async () => {
    // EventSource gives no status code, so ask the server why the stream dropped.
    if (source.readyState === EventSource.OPEN) return;
    source.close();
    source = null;
    setState('connecting');
    try {
      const r = await fetch(`/api/status?token=${encodeURIComponent(token)}`);
      if (r.status === 401 || r.status === 403) { setState('stale'); return; }
    } catch { /* server is down: keep retrying */ }
    retry++;
    setTimeout(open, Math.min(10000, 800 * retry));
  });
}

export function initAgentBridge() {
  if (!token) return;
  open();
  const claim = () => { if (state === 'connected' && !document.hidden) post('/api/claim', { cid }).catch(() => {}); };
  document.addEventListener('visibilitychange', claim);
  window.addEventListener('focus', claim);
  prefs.on((k) => { if (k === 'agent') for (const fn of listeners) fn(); });
}
