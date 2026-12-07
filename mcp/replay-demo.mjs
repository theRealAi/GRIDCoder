// Replays a .cflow file onto the open GRIDCoder tab one node at a time, so you can screen-record a
// "diagram being built" timelapse. It talks to the running server through the same MCP-over-HTTP endpoint
// an AI agent uses, so the tab animates exactly like an agent drawing.
//
//   1. node mcp/server.js --serve        (or run gridcoder.exe) and open http://127.0.0.1:8765/ in a browser tab
//   2. node mcp/replay-demo.mjs [file.cflow] [options]
//   3. start your screen recorder during the countdown
//
// Options
//   --port N         server port (default 8765, or GRIDCODER_PORT)
//   --delay MS       pause after each node (default 900)
//   --follow MODE    window (default: the camera stays on the newest few nodes at a readable zoom), fit (zoom out to keep
//                    everything visible), none (camera does not move)
//   --window K       how many of the newest nodes "window" keeps in view (default 4)
//   --theme T        light | dark | system (default: leave as is)
//   --countdown S    seconds to wait before starting (default 5)
//   --no-subflows    only replay the main flow
//   --toasts         show the app's "Agent: edited the diagram" pop-ups (hidden by default)
//   --keep           do not clear the canvas first (append to what is there)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);
const valueFlags = new Set(['port', 'delay', 'follow', 'window', 'theme', 'countdown']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && valueFlags.has(argv[i - 1].slice(2))));

const file = path.resolve(positional[0] || path.join(here, '..', 'assets', 'GRIDCode_template_Multi-user Music & Video Sharing NAS.cflow'));
const port = Number(opt('port', process.env.GRIDCODER_PORT || 8765));
const delay = Number(opt('delay', 900));
const follow = opt('follow', 'window');
const windowSize = Math.max(1, Number(opt('window', 4)));
const theme = opt('theme', '');
const countdown = Number(opt('countdown', 5));
const quiet = !flag('toasts'); // hide the app's "Agent: edited the diagram" pop-ups so they stay out of the recording
const url = `http://localhost:${port}/mcp`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rpcId = 1;
async function call(name, args = {}) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method: 'tools/call', params: { name, arguments: args } }),
    });
  } catch {
    throw new Error(`Cannot reach ${url}. Start GRIDCoder first (node mcp/server.js --serve).`);
  }
  const msg = await res.json();
  if (msg.error) throw new Error(`${name}: ${msg.error.message}`);
  const text = msg.result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  if (msg.result.isError) throw new Error(`${name}: ${text}`);
  return text;
}

// Order nodes so the diagram grows along the flow: breadth-first from the start nodes, then anything
// unreachable (sticky notes, loose nodes) slotted in by x position.
function replayOrder(nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map();
  for (const e of edges) { if (!out.has(e.from.node)) out.set(e.from.node, []); out.get(e.from.node).push(e.to.node); }
  const seen = new Set();
  const order = [];
  const reach = (from) => { const s = new Set(); const q = [from]; while (q.length) { const id = q.shift(); if (s.has(id)) continue; s.add(id); q.push(...(out.get(id) || [])); } return s.size; };
  // the biggest chain first, so the main story is told before side entry points (timers etc.)
  const starts = nodes.filter((n) => n.type === 'flow.start').sort((a, b) => reach(b.id) - reach(a.id) || a.x - b.x);
  const hasIncoming = new Set(edges.map((e) => e.to.node));
  const otherRoots = nodes.filter((n) => n.type !== 'flow.start' && n.type !== 'note.note' && !hasIncoming.has(n.id) && (out.get(n.id) || []).length)
    .sort((a, b) => reach(b.id) - reach(a.id) || a.x - b.x); // timers and other entry points, after the main story
  for (const start of [...starts, ...otherRoots]) {
    const queue = [start.id];
    while (queue.length) {
      const id = queue.shift();
      if (seen.has(id) || !byId.has(id)) continue;
      seen.add(id);
      order.push(byId.get(id));
      for (const next of out.get(id) || []) queue.push(next);
    }
  }
  for (const n of nodes) {
    if (seen.has(n.id)) continue;
    const at = order.findIndex((o) => o.x > n.x);
    order.splice(at < 0 ? order.length : at, 0, n);
  }
  return order;
}

async function clearCanvas() {
  const doc = JSON.parse(await call('get_diagram'));
  const ids = (doc.nodes || []).map((n) => n.id);
  if (ids.length) await call('edit_diagram', { ops: ids.map((id) => ({ op: 'delete_node', id })), quiet });
}

async function replayFlow(label, nodes, edges) {
  const order = replayOrder(nodes, edges);
  const present = new Set();
  const connected = new Set();
  console.log(`${label}: ${order.length} nodes, ${edges.length} wires`);
  let step = 0;
  for (const n of order) {
    const ops = [{ op: 'add_node', id: n.id, type: n.type, title: n.title, data: n.data, x: n.x, y: n.y }];
    if (n.color) ops[0].color = n.color;
    if (n.w || n.h) ops.push({ op: 'update_node', id: n.id, w: n.w, h: n.h });
    if (n.collapsed) ops.push({ op: 'update_node', id: n.id, collapsed: true });
    present.add(n.id);
    for (const e of edges) {
      if (connected.has(e.id) || !present.has(e.from.node) || !present.has(e.to.node)) continue;
      connected.add(e.id);
      ops.push({ op: 'connect', from: e.from.node, fromPort: e.from.port, to: e.to.node, toPort: e.to.port, label: e.label || undefined });
    }
    const result = await call('edit_diagram', { ops, fit: follow === 'fit', quiet });
    let failed = 0;
    try { failed = JSON.parse(result).failed || 0; } catch { /* plain text result */ }
    if (failed) console.warn(`\n  ${n.id}: ${result}`);
    if (follow === 'window') {
      const recent = order.slice(Math.max(0, step - windowSize + 1), step + 1).map((o) => o.id);
      await call('select_nodes', { ids: recent, fit: true });
    }
    step++;
    process.stdout.write(`\r  ${step}/${order.length} ${n.title.slice(0, 60).padEnd(60)}`);
    await sleep(delay);
  }
  process.stdout.write('\n');
  if (follow === 'window') { // closing shot: the whole diagram
    const last = order[order.length - 1];
    await call('edit_diagram', { ops: [{ op: 'update_node', id: last.id, title: last.title }], fit: true, quiet });
  }
}

const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new Error(`${file} does not look like a .cflow file`);
const title = doc.meta?.title || path.basename(file, '.cflow');

await call('get_diagram'); // fails early with a clear message when no browser tab is open
if (theme) await call('set_settings', { theme });
await call('set_settings', { title, direction: doc.settings?.layout === 'TB' ? 'TB' : 'LR' });
if (!flag('keep')) await clearCanvas();

for (let s = countdown; s > 0; s--) { process.stdout.write(`\rstarting in ${s}s (start your recorder)... `); await sleep(1000); }
process.stdout.write('\r' + ' '.repeat(50) + '\r');

await replayFlow(`Main "${title}"`, doc.nodes, doc.edges);
const subflows = flag('no-subflows') ? [] : Object.values(doc.flows || {});
for (const f of subflows) {
  await sleep(1500);
  await call('open_flow', { name: f.name, create: true });
  await clearCanvas();
  await replayFlow(`Subflow "${f.name}"`, f.nodes, f.edges);
}
if (subflows.length) { await sleep(1500); await call('open_flow', { name: 'Main' }); }
console.log('done. stop your recorder.');
