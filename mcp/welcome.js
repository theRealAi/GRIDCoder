// The welcome screen shown when the packaged app is double-clicked: name, version, listen address, port.
// Served by a short-lived local server in server.js; this file only builds the page.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function welcomeHtml({ version, token, host, port, hasIcon }) {
  const local = host !== '0.0.0.0';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GRIDCoder ${esc(version)}</title>
${hasIcon ? '<link rel="icon" href="/icon">' : ''}
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #14161a; color: #e6e8ec; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { width: min(480px, 94vw); background: #1d2026; border: 1px solid #2c313a; border-radius: 14px; padding: 28px 28px 22px; box-shadow: 0 12px 40px rgba(0,0,0,.45); }
  header { text-align: center; margin-bottom: 20px; }
  header img { width: 88px; height: 88px; border-radius: 18px; display: block; margin: 0 auto 10px; }
  h1 { margin: 0; font-size: 26px; letter-spacing: .2px; }
  .ver { color: #8b93a1; font-size: 13px; margin-top: 2px; }
  .tag { color: #aab1bd; margin-top: 6px; font-size: 14px; }
  .by { color: #8b93a1; margin-top: 2px; font-size: 12.5px; }
  fieldset { border: 0; padding: 0; margin: 0 0 14px; }
  legend, label.title { font-weight: 600; font-size: 13px; color: #aab1bd; margin-bottom: 6px; padding: 0; display: block; }
  .opt { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid #2c313a; border-radius: 10px; margin-bottom: 8px; cursor: pointer; }
  .opt:hover { border-color: #3d4452; }
  .opt:has(input:checked) { border-color: #4c8dff; background: #202838; }
  .opt input { margin-top: 4px; }
  .opt b { display: block; }
  .opt small { color: #8b93a1; display: block; }
  code { background: #14161a; padding: 1px 6px; border-radius: 5px; font: 12.5px ui-monospace, Consolas, monospace; }
  input[type=number], input[type=text] { width: 100%; padding: 9px 11px; border-radius: 9px; border: 1px solid #2c313a; background: #14161a; color: inherit; font: inherit; }
  input[type=number] { width: 140px; }
  input:focus-visible, button:focus-visible { outline: 2px solid #4c8dff; outline-offset: 2px; }
  .hint { color: #8b93a1; font-size: 12.5px; margin-top: 5px; }
  .row { display: flex; align-items: center; gap: 8px; margin: 14px 0; color: #aab1bd; font-size: 13.5px; }
  button { font: inherit; border: 0; border-radius: 10px; padding: 11px 16px; cursor: pointer; }
  .primary { width: 100%; background: #4c8dff; color: #fff; font-weight: 600; font-size: 16px; }
  .primary:hover { background: #3f7fee; }
  .primary:disabled { opacity: .6; cursor: default; }
  .small { background: #2c313a; color: #e6e8ec; padding: 6px 10px; font-size: 12.5px; }
  .err { color: #ff8b8b; margin-top: 10px; min-height: 1.2em; font-size: 13.5px; }
  .foot { color: #6f7785; font-size: 12px; text-align: center; margin-top: 14px; }
  .kv { margin: 10px 0; }
  .kv .k { color: #8b93a1; font-size: 12.5px; margin-bottom: 3px; }
  .kv .v { display: flex; gap: 8px; align-items: center; }
  .kv input { flex: 1; font: 12.5px ui-monospace, Consolas, monospace; }
  .ok { color: #7ee2a0; font-weight: 600; font-size: 17px; margin-bottom: 8px; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<main data-token="${esc(token)}">
  <header>
    ${hasIcon ? '<img src="/icon" alt="">' : ''}
    <h1>GRIDCoder</h1>
    <div class="ver">Version ${esc(version)}</div>
    <div class="tag">GRAPH-BASED REASONING &amp; INTERACTIVE DEVELOPMENT</div>
    <div class="tag">Don't vibe code. GRID code.</div>
    <div class="by">Design the logic. Connect the system. Engineer the result.</div>
    <div class="by">Created by Julien Brami</div>
  </header>

  <section id="setup">
    <fieldset>
      <legend>Who can connect?</legend>
      <label class="opt"><input type="radio" name="host" value="127.0.0.1" ${local ? 'checked' : ''}>
        <span><b>Only this computer</b><small><code>127.0.0.1</code> &middot; recommended</small></span></label>
      <label class="opt"><input type="radio" name="host" value="0.0.0.0" ${local ? '' : 'checked'}>
        <span><b>Local/Network access</b><small><code>0.0.0.0</code> &middot; lets a harness on another machine or in a container connect. It needs an access token.</small></span></label>
    </fieldset>
    <div>
      <label class="title" for="port">Port</label>
      <input id="port" type="number" min="1024" max="65535" value="${esc(port)}">
      <div class="hint">Keep the same port each time: diagrams saved in your browser belong to this address.</div>
    </div>
    <label class="row"><input id="skip" type="checkbox"> Don't show this screen again</label>
    <button id="go" class="primary">Start GRIDCoder</button>
    <div id="err" class="err" role="alert"></div>
  </section>

  <section id="done" hidden>
    <div class="ok" id="doneTitle">GRIDCoder is running</div>
    <div class="kv"><div class="k">App address</div><div class="v"><input id="appUrl" type="text" readonly><button class="small" data-copy="appUrl">Copy</button></div></div>
    <div id="remote" hidden>
      <div class="kv"><div class="k">MCP URL for agents on other machines</div><div class="v"><input id="mcpLan" type="text" readonly><button class="small" data-copy="mcpLan">Copy</button></div></div>
      <div class="kv"><div class="k">MCP URL from a Docker container</div><div class="v"><input id="mcpDocker" type="text" readonly><button class="small" data-copy="mcpDocker">Copy</button></div></div>
      <div class="kv"><div class="k">Access token (use as Bearer token)</div><div class="v"><input id="tok" type="text" readonly><button class="small" data-copy="tok">Copy</button></div></div>
    </div>
    <div class="kv" id="mcpLocalBox"><div class="k">MCP URL on this computer</div><div class="v"><input id="mcpLocal" type="text" readonly><button class="small" data-copy="mcpLocal">Copy</button></div></div>
    <button id="open" class="primary" style="margin-top:10px">Open GRIDCoder</button>
  </section>

  <div class="foot">Close the console window to quit GRIDCoder. Run <code>gridcoder --welcome</code> to see this screen again.</div>
</main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var token = document.querySelector('main').dataset.token;
  var go = $('go');
  function chosenHost() { return document.querySelector('input[name=host]:checked').value; }
  go.addEventListener('click', function () {
    var port = Number($('port').value);
    $('err').textContent = '';
    if (!Number.isInteger(port) || port < 1024 || port > 65535) { $('err').textContent = 'Enter a port between 1024 and 65535.'; return; }
    go.disabled = true; go.textContent = 'Starting\\u2026';
    fetch('/start', { method: 'POST', headers: { 'content-type': 'application/json', 'x-launcher-token': token },
      body: JSON.stringify({ host: chosenHost(), port: port, skip: $('skip').checked }) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok) { $('err').textContent = r.error || 'Could not start.'; go.disabled = false; go.textContent = 'Start GRIDCoder'; return; }
        show(r);
      })
      .catch(function () { $('err').textContent = 'Lost contact with GRIDCoder. Was the console window closed?'; go.disabled = false; go.textContent = 'Start GRIDCoder'; });
  });
  function show(r) {
    $('setup').hidden = true; $('done').hidden = false;
    if (r.existing) $('doneTitle').textContent = 'GRIDCoder was already running';
    $('appUrl').value = r.url;
    var base = 'http://localhost:' + r.port + '/mcp';
    $('mcpLocal').value = base;
    if (!r.loopback) {
      $('remote').hidden = false; $('mcpLocalBox').hidden = false;
      $('mcpLan').value = 'http://' + (r.lan[0] || '<this-computer>') + ':' + r.port + '/mcp';
      $('mcpDocker').value = 'http://host.docker.internal:' + r.port + '/mcp';
      $('tok').value = r.token;
    }
    $('open').addEventListener('click', function () { location.href = r.url; });
    if (r.loopback) setTimeout(function () { location.href = r.url; }, 900);
  }
  document.addEventListener('click', function (e) {
    var id = e.target && e.target.dataset && e.target.dataset.copy;
    if (!id) return;
    var el = $(id); el.select();
    if (navigator.clipboard) navigator.clipboard.writeText(el.value); else document.execCommand('copy');
    var t = e.target.textContent; e.target.textContent = 'Copied'; setTimeout(function () { e.target.textContent = t; }, 1200);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('setup').hidden && e.target.tagName !== 'BUTTON') go.click(); });
})();
</script>
</body>
</html>`;
}
