// Minimal scripted MCP client for smoke-testing the GRIDCoder server.
//
//   node mcp/test-client.mjs            # protocol checks only (works with no browser tab)
//   node mcp/test-client.mjs --live     # also drives the open GRIDCoder tab (open http://127.0.0.1:8765/ first)
//   node mcp/test-client.mjs --exe dist/gridcoder-win-x64.exe   # test a built executable (adds embedded-asset checks)
//
// Spawns `node mcp/server.js` (or the executable with --mcp) over stdio exactly like an agent client would.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const live = process.argv.includes('--live');
const exeIdx = process.argv.indexOf('--exe');
const exe = exeIdx >= 0 ? path.resolve(process.argv[exeIdx + 1] || '') : null;
const port = process.env.GRIDCODER_PORT || (exe ? '8768' : '');
const env = port ? { ...process.env, GRIDCODER_PORT: port } : process.env;
const child = exe
  ? spawn(exe, ['--mcp'], { stdio: ['pipe', 'pipe', 'inherit'], env })
  : spawn(process.execPath, [path.join(here, 'server.js')], { stdio: ['pipe', 'pipe', 'inherit'], env });
const rl = readline.createInterface({ input: child.stdout });
const waiting = new Map();
let nextId = 1;
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  const w = waiting.get(msg.id);
  if (w) { waiting.delete(msg.id); w(msg); }
});

const rpc = (method, params = {}) => new Promise((resolve) => {
  const id = nextId++;
  waiting.set(id, resolve);
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});
const call = async (name, args = {}) => {
  const r = await rpc('tools/call', { name, arguments: args });
  if (r.error) return { error: r.error.message };
  return { isError: r.result.isError, text: r.result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), images: r.result.content.filter((c) => c.type === 'image').length };
};

let failures = 0;
const check = (label, ok, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra ? '\n      ' + extra : ''}`);
};

try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  check('initialize returns serverInfo and instructions', init.result?.serverInfo?.name === 'gridcoder' && init.result.instructions?.length > 100);
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  const list = await rpc('tools/list');
  const names = list.result.tools.map((t) => t.name);
  check('tools/list has the expected tools', ['build_diagram', 'edit_diagram', 'get_diagram', 'list_node_types', 'export_diagram'].every((n) => names.includes(n)), names.join(','));
  check('every tool has an object inputSchema', list.result.tools.every((t) => t.inputSchema?.type === 'object'));

  const res = await rpc('resources/read', { uri: 'gridcoder://guide' });
  check('guide resource is readable', res.result?.contents?.[0]?.text?.includes('build_diagram'));

  const unknown = await rpc('tools/call', { name: 'nope', arguments: {} });
  check('unknown tool is a protocol error', !!unknown.error);

  const ping = await rpc('ping');
  check('ping', !!ping.result);

  if (exe) {
    // the executable serves the app from embedded assets
    const base = `http://127.0.0.1:${port}`;
    await new Promise((r) => setTimeout(r, 400));
    const page = await fetch(`${base}/`).then((r) => r.text()).catch(() => '');
    check('exe serves index.html with the agent token', page.includes('<title>') && page.includes('gridcoder-agent'));
    const main = await fetch(`${base}/js/main.js`);
    check('exe serves js/main.js', main.ok && /javascript/.test(main.headers.get('content-type')));
    const css = await fetch(`${base}/css/ui.css`);
    check('exe serves css/ui.css', css.ok && (await css.text()).length > 1000);
    check('exe does not serve mcp/ files', (await fetch(`${base}/mcp/server.js`)).status === 404);
  }

  {
    // MCP over HTTP (what harnesses that connect by URL use): POST http://127.0.0.1:PORT/mcp
    const url = `http://127.0.0.1:${port || 8765}/mcp`;
    await new Promise((r) => setTimeout(r, 400));
    const post = (body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const a = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const aj = a && a.ok ? await a.json() : null;
    check('HTTP /mcp lists tools', aj?.result?.tools?.some((t) => t.name === 'build_diagram'));
    const n = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    check('HTTP /mcp accepts notifications with 202', n?.status === 202);
    const g = await fetch(url).catch(() => null);
    check('HTTP /mcp rejects GET', g?.status === 405);
  }

  if (!live) {
    const r = await call('get_diagram');
    check('without a tab, tools return a helpful error', r.isError && /open http/i.test(r.text), r.text);
  } else {
    const types = await call('list_node_types', { query: 'retry' });
    check('list_node_types query works', !types.isError && /retry/i.test(types.text), types.text);

    const built = await call('build_diagram', {
      title: 'MCP smoke test',
      nodes: [
        { id: 'start', type: 'flow.start' },
        { id: 'check', type: 'flow.decision', title: 'Valid?', data: { condition: 'creds.ok' } },
        { id: 'ok', type: 'flow.end', title: 'Signed in' },
        { id: 'bad', type: 'flow.end', title: 'Rejected' },
        { id: 'oops', type: 'does.not.exist' },
      ],
      edges: ['start>check', 'check:true>ok', 'check:false>bad|401', 'check:maybe>ok', 'ghost>ok'],
    });
    const out = JSON.parse(built.text);
    check('build_diagram applies valid items', out.added?.nodes === 4 && out.added?.edges === 3, built.text);
    check('build_diagram reports problems for invalid items', out.problems?.length === 3, built.text);

    const got = JSON.parse((await call('get_diagram', { include_ports: true })).text);
    check('get_diagram reads it back', got.nodes.length === 4 && got.edges.length === 3 && got.title === 'MCP smoke test');

    const edit = JSON.parse((await call('edit_diagram', {
      ops: [
        { op: 'add_node', id: 'log', type: 'err.log', title: 'Log failure', near: 'bad' },
        { op: 'connect', from: 'start', to: 'log', label: 'audit' },
        { op: 'connect', from: 'bad', to: 'nowhere' },
        { op: 'update_node', id: 'ok', title: 'Welcome back' },
        { op: 'set_label', from: 'check', to: 'ok', label: 'yes' },
      ],
    })).text);
    check('edit_diagram applies ops and reports failures per op', edit.applied === 4 && edit.failed === 1 && edit.results[2].ok === false, JSON.stringify(edit));

    const mm = await call('export_diagram', { format: 'mermaid' });
    check('export mermaid', !mm.isError && /flowchart|graph/.test(mm.text) && mm.text.includes('Welcome back'), mm.text);

    const png = await call('export_diagram', { format: 'png' });
    check('export png returns an image', png.images === 1, png.text);

    const lay = await call('auto_layout', { direction: 'TB' });
    check('auto_layout', !lay.isError, lay.text);

    const tpl = await call('apply_template', { id: 'retry', mode: 'append' });
    check('apply_template append', !tpl.isError, tpl.text);

    const hints = await call('get_hints', {});
    check('get_hints returns a count', !hints.isError && typeof JSON.parse(hints.text).count === 'number', hints.text);

    const py = await call('export_diagram', { format: 'python' });
    check('export python skeleton', !py.isError && /def \w+\(/.test(py.text), py.text);

    const sub = await call('open_flow', { name: 'helper', create: true });
    check('open_flow creates a subflow', !sub.isError && JSON.parse(sub.text).created === true && JSON.parse(sub.text).flow === 'helper', sub.text);
    const inSub = JSON.parse((await call('get_diagram', {})).text);
    check('get_diagram reports the open flow', inSub.flow === 'helper' && inSub.flows.includes('Main'), JSON.stringify(inSub.flows));
    const back = await call('open_flow', { name: 'Main' });
    check('open_flow returns to Main', !back.isError && JSON.parse(back.text).flow === 'Main', back.text);
    const missing = await call('open_flow', { name: 'nope' });
    check('open_flow rejects unknown flow', missing.isError, missing.text);
  }
} finally {
  child.stdin.end();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
}
