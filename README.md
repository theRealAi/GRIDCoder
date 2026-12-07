

https://github.com/user-attachments/assets/66b07abc-4ac9-4f40-a8f6-e34bf133f56e

# GRIDCoder

**GRAPH-BASED REASONING & INTERACTIVE DEVELOPMENT**

Don't vibe code. GRID code.  
Design the logic. Connect the system. Engineer the result.

Created by **Julien Brami**.

A browser-based flowchart builder for software logic, and for any complex plan with decisions in it. **Click → pick → connected.** You never leave the canvas.

Zero dependencies: vanilla HTML, CSS and ES modules. Optional MCP server (Node 18+) lets AI agents draw on the canvas.

## Why GRIDCoder exists

GRIDCoder is meant as the next step after vibe coding. Vibe coding turns a chat prompt into a long block of prose or code. It works, but that block is expensive to hand back to a model, hard to review, and impossible to diff in a useful way. GRIDCoder swaps the block for a graph. You design the logic once, by hand offline or with an agent drawing for you over MCP, and then give the model a compact, unambiguous definition to implement.

**1. It costs a model far less to read.** The same system, described two ways:

| | GRIDCoder pseudocode export | Prose spec written by ChatGPT |
| --- | ---: | ---: |
| Tokens | 925 | 2,840 |
| Words | 556 | 1,867 |
| Characters | about 4,000 | about 15,700 |

The input is the [multi-user NAS flowchart](<assets/GRIDCode_template_Multi-user%20Music%20&%20Video%20Sharing%20NAS.cflow>). The two outputs are the GRIDCoder [pseudocode export](example/example_pseudocode.txt) and a [ChatGPT description](example/example_chatgpt_spec.md) of the same behaviour. The graph version needs about **a third of the tokens (roughly 67% fewer)**, so every round trip with a model is cheaper and leaves more of the context window for the actual work. This is one worked example, not a benchmark, and token counts vary by tokenizer, but the ratio is what matters.

**2. You can version it.** A `.cflow` file is plain JSON with stable node ids. Put it in git, diff it, branch it, and roll the design forward or back, which you cannot do with a chat transcript or a pile of generated prose.

**3. The model gets a clean definition.** Every step is a typed node and every branch is an explicit wire (`ON VALID`, `ON ERROR`, `ELSE`). Free-form vibe-coding text leaves the structure to be guessed, and that is where a model gets confused. A graph states the structure outright.

## Not only for code

The same idea works for any complex planning task, not just software. Anything made of steps, parameters and decisions fits a graph: planning a vacation, choosing and buying a new car, moving house, organising an event, a hiring process, a household budget with "if this, then that" rules.

- **Decisions become decision nodes.** "Is the total under budget?", "Is the flight direct?", "Does the car have a service history?" Each answer is a labelled branch, so the plan shows what you do in every case.
- **Parameters live in the nodes.** Budget, dates, distances and requirements go into node fields or notes, so they sit next to the step that uses them.
- **Groups and subflows keep it readable.** Put "Flights", "Hotels" and "Activities" in their own frames or subflows, and keep the overview on one screen.
- **Notes carry the reasoning.** Sticky notes and labels hold the *why* behind a choice, which a plain checklist loses.
- **You can hand it to an AI.** Export the plan as pseudocode, Markdown or Mermaid, or let an agent build and edit it live over MCP, and ask it to find gaps, compare options or fill in the details. Because the structure is explicit, the model reasons about your plan instead of guessing at it.

The node catalog is software-flavoured, but the generic nodes (Start, Process, Decision, Parallel, Subflow, End, Note, Group, Label and Custom node) do not care what the diagram is about. Use them as they are, or define your own node types.

<p align="center">
  <video src="[assets/GRIDflow_demo_low.mp4](https://github.com/user-attachments/assets/2da77636-a2bc-4ed6-a11e-95944c9f6413
)" controls muted loop playsinline width="920">
    Your viewer does not play embedded video. <a href="[assets/GRIDflow_demo_low.mp4](https://github.com/user-attachments/assets/2da77636-a2bc-4ed6-a11e-95944c9f6413
)">Watch the demo (MP4)</a>.
  </video>
</p>



<p align="center"><em>A diagram building itself on the canvas, one node at a time.</em></p>

<p align="center">
  <img src="assets/nas-library-overview.png" alt="GRIDCoder dark theme — multi-user media library flowchart" width="920">
</p>

<p align="center"><em>Dark theme — auth, routing, catalog, ingest and sticky notes in one view.</em></p>

<p align="center">
  <img src="assets/nas-library-light.png" alt="GRIDCoder light theme — same media library flowchart" width="920">
</p>

<p align="center"><em>Light theme — same diagram; switch under Preferences or the menu-bar theme control.</em></p>

## Run

ES modules need a web server (`file://` won't work). Pick one:

```
node mcp/server.js --serve     # also enables the AI agent bridge
python -m http.server 8765     # any static server works
```

Then open <http://127.0.0.1:8765/> (the Node server also honours `GRIDCODER_PORT`). Use any evergreen browser; Chrome/Edge give the best save/open experience via the File System Access API, other browsers fall back to download/upload.

## Download (no Node, no setup)

Prefer a single file? Releases contain a standalone executable per platform. It bundles the app and the MCP server, so nothing else needs to be installed. The scripts above keep working exactly as before; this is an extra way to run the same code.

| Platform | File | Run |
| --- | --- | --- |
| Windows (x64) | `gridcoder-<version>-win-x64.zip` | Unzip, double-click `gridcoder.exe` |
| macOS (Apple silicon / Intel) | `gridcoder-<version>-mac-arm64.tar.gz` / `mac-x64.tar.gz` | Extract, run `./gridcoder` |
| Linux (x64 / arm64) | `gridcoder-<version>-linux-*.tar.gz` or `gridcoder_<version>_amd64.deb` / `arm64.deb` | `./gridcoder`, or `sudo apt install ./gridcoder_*.deb` then `gridcoder` |

Double-clicking it opens a small welcome page in your browser (name, version) where you choose who can connect (**Only this computer** `127.0.0.1`, or **Local/Network access** `0.0.0.0`) and the port (default 8765), then press *Start GRIDCoder*. Tick *Don't show this screen again* to start straight away with your saved choice next time; `gridcoder --welcome` brings the screen back. The choice is stored in `~/.gridcoder/config.json`. A small console window stays open; close it to quit. Running it again just reopens the browser. Diagrams saved in the browser library belong to the address, so keep using the same port.

<p align="center">
  <img src="assets/welcomeScreen01_localSelect.png" alt="GRIDCoder welcome page: choose who can connect and the port" width="360">
</p>

<p align="center"><em>The welcome page: pick <strong>Only this computer</strong> or <strong>Local/Network access</strong>, set the port, then start.</em></p>

Starting it with any option below skips the welcome page and behaves as before (your saved host and port still act as defaults; `--host`, `--port`, `GRIDCODER_HOST` and `GRIDCODER_PORT` win over them).

Options: `--welcome`, `--serve` (app only), `--mcp` (speak MCP over stdio), `--open` / `--no-open`, `--port N`, `--host ADDR`, `--quiet` (less agent activity in the console), `--version`, `--help`.

Use it as the MCP server by pointing your agent client at the executable with `--mcp`:

```json
{ "mcpServers": { "gridcoder": { "command": "C:/path/to/gridcoder.exe", "args": ["--mcp"] } } }
```

### Harnesses that want a URL

Some harnesses (the programs that run your AI agent) connect to an MCP server by URL instead of starting a program. While GRIDCoder is running (the executable, or `node mcp/server.js --serve`), it also speaks MCP over HTTP (Streamable HTTP) at:

```
http://localhost:8765/mcp
```

In the harness's MCP settings, add a server of type **Streamable HTTP** with that URL and no authentication. Open the GRIDCoder page in a browser too; the agent draws on that open tab.

If the harness runs in Docker or on another machine, `localhost` is not this computer, so choose **Local/Network access** on the welcome page (or start GRIDCoder listening on all interfaces) and use a bearer token:

```
gridcoder --serve --no-open --host 0.0.0.0
```

It prints the token (also kept in `gridcoder-mcp-8765.json` in your temp folder, so it stays the same across restarts). In the harness use URL `http://host.docker.internal:8765/mcp` (from Docker) or `http://<this-computer's-IP>:8765/mcp` (from another machine), authentication **Bearer**, and paste that token. The welcome page shows both URLs and the token. Only `/mcp` is reachable this way; the app itself and its bridge stay localhost-only. Allow the firewall prompt for private networks only.

<p align="center">
  <img src="assets/welcomeScreen02_MCPSetup.png" alt="GRIDCoder welcome page once running: app address, MCP URLs and access token with copy buttons" width="360">
</p>

<p align="center"><em>Once running, the welcome page lists the app address, the MCP URLs and the access token, each with a Copy button.</em></p>

The binaries are not code-signed yet, so the first launch may show a warning: on Windows choose *More info → Run anyway* (SmartScreen); on macOS right-click the file and choose *Open*, or run `xattr -d com.apple.quarantine gridcoder`.

### Building the executables

Requires Node 20.12+ (24 recommended) on the platform you are building for; each platform builds its own binary.

```
npm install          # build tools only (esbuild, postject); the app has no dependencies
npm run build        # -> dist/gridcoder-<os>-<arch>[.exe]   (Node single-executable application)
npm run package      # -> zip / tar.gz (and .deb on Linux with dpkg-deb) + SHA256SUMS
node mcp/test-client.mjs --exe dist/gridcoder-win-x64.exe   # smoke test the result
```

`.github/workflows/release.yml` builds all five targets (Windows x64, macOS arm64 and x64, Linux x64 and arm64) on every push and publishes them with checksums when you push a `v*` tag.

## Quick tour

| Do this | To get this |
| --- | --- |
| Double-click empty canvas | Node picker opens there (Preferences → Add node on empty canvas can switch this to a single click; `N` also opens it) |
| Mouse wheel | Zoom at the cursor (Preferences → Mouse wheel switches it to scrolling; Ctrl+wheel always zooms, Shift+wheel scrolls sideways) |
| Drag empty canvas | Pan (Space+drag or middle-drag also pans) |
| Right-click a node, wire or empty canvas | Context menu (also `Shift+F10` / Menu key for the selection) |
| Shift+drag / right-drag | Marquee select (a right-click without dragging opens the menu) |
| Drag from a port into empty space | Picker filtered to nodes that can accept that wire |
| Drag from a port onto a node | Connect to the first compatible port |
| Select a node, press `Tab` | Create and connect the next node (chaining) |
| Hover a wire, click `+` | Insert a node into the wire |
| Double-click a wire | Edit its label |
| `Enter` on a node | Toggle inline config panel (title edit when it has no config) |
| `Ctrl+K` | Command palette |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+C` / `X` / `V` / `D` | Copy / cut / paste / duplicate (Alt+drag also duplicates) |
| `Alt+Arrows` | Move selection between neighbouring nodes |
| `Ctrl+L` (or Edit → Tidy up) | Auto-layout the selection or whole graph |
| `C` / `F2` | Collapse-expand / rename the selected node |
| `M`, `1`, `0`, `+` / `-` | Toggle minimap, zoom to fit, reset zoom, zoom in/out |
| `Ctrl+F` | Find nodes in every flow (Enter / Shift+Enter step through results) |
| Double-click a subflow node, or `Ctrl+Enter` | Open that subflow in a coloured tab (`Ctrl+Shift+Enter` goes back up) |
| `F8` | Jump to the next validation hint |

> `Ctrl+N` and `Ctrl+O` are reserved by browsers, so use the **File** menu for New/Open.

### Subflows in practice

One diagram can hold several flows. Opening a *Subflow / Call Function* node adds a teal tab next to Main; **☰ Flows** switches between them.

<p align="center">
  <img src="assets/nas-review-pipeline.png" alt="Review & ingest subflow with an Approved? decision" width="920">
</p>

<p align="center"><em>Review & ingest — a decision node splits rejected vs approved, then catalog and notify.</em></p>

<p align="center">
  <img src="assets/nas-archive-git.png" alt="Archive and Git push subflow with success and failure paths" width="920">
</p>

<p align="center"><em>Archive & Git push — linear steps, then a Push ok? branch with an alert on failure.</em></p>

## Features

- ~95 node types in 10 categories (flow, data, network, logic, errors, security, events, UI, DevOps, AI) plus notes, groups, labels, images and custom nodes.
- Typed ports (flow / data / error / event / any) with live compatibility checks and rejection feedback.
- Inline config panels, floating inspector (colour, icon, notes), wire labels, insert-on-wire.
- Smart guides, grid snap, auto-layout, minimap, light/dark theme, grid customisation.
- Template gallery (File → New from template, Edit → Insert template, or right-click the canvas): ten starter diagrams such as a login endpoint, queue consumer, CI/CD pipeline and AI agent loop.
- Context menus for nodes (edit, rename, add next, duplicate, copy/cut, colour, disconnect, delete), wires (label, insert node, delete) and the canvas.
- In-app Open and Save As dialogs: a browser library (stored in IndexedDB), recent files, drag & drop, or save/open `.cflow` files on your device.
- Preferences (`Ctrl+,`) and keyboard shortcuts (`?`) dialogs; IndexedDB autosave with restore prompt.
- Built-in user guide (**Help → User guide**, `F1`): searchable, 21 topics covering every feature; the catalog, port types and shortcut tables are generated from the live code so they never go stale.
- Export: PNG, SVG, PDF (print), Mermaid, pseudocode (every flow by default), Markdown (copy), JSON, and code skeletons.
- **Subflows**: one diagram holds several flows. Open a *Subflow / Call Function* node to add a coloured tab; **☰ Flows** drops down to switch, create or manage flows. Cross-flow undo; saved in the same `.cflow` file.
- **Find** (`Ctrl+F`): search titles, types and settings across every flow, dim non-matches and jump to results.
- **Validation hints**: badges for unreachable nodes, missing Start, unconnected outputs, loops without an exit and blank conditions, with a counter chip and `F8` to step through them (View → Show hints).
- **Code skeletons** (Export → Code skeleton): JavaScript, TypeScript or Python, one function per flow. Control flow becomes real `if` / `while` / `for` / `switch` / `try` / parallel code, other nodes become `TODO` comments.
- **Remappable shortcuts** (Help → Customize keyboard shortcuts): click a shortcut, press new keys, conflicts ask before reassigning; stored per browser.
- **Empty-canvas placement** (Preferences): double-click to add a node by default, or switch back to single click; `N` always opens the picker at the cursor.
- Optional MCP server so AI agents can build and edit diagrams live (see **Agents (MCP)**).

## Is it standalone?

Yes, in the sense that matters: zero dependencies, no build step, no backend, no network requests, and all data stays in your browser or in `.cflow` files you save. The one caveat is that browsers block ES modules on `file://`, so you serve the folder with any static server (see **Run**) rather than double-clicking `index.html`.

## Agents (MCP)

`mcp/server.js` is a zero-dependency Node (18+) MCP server. It serves the app and relays agent tool calls to the open browser tab, so agents draw on your canvas while you watch and every call is one undo step (`Ctrl+Z`).

1. Add it to your agent client's MCP config (Cursor: `.cursor/mcp.json`; Claude Desktop: `claude_desktop_config.json`), using the full path to this folder:

   ```json
   {
     "mcpServers": {
       "gridcoder": {
         "command": "node",
         "args": ["E:/Standalones/Misc_Codes/GRIDCoder/mcp/server.js"]
       }
     }
   }
   ```

2. Open <http://127.0.0.1:8765/> in a browser (the MCP server serves the app there; an app served by any other server has no bridge). A green **Agent ready** pill in the menu bar means the bridge is live. If port 8765 is taken (for example by `python -m http.server`), stop that server or set `GRIDCODER_PORT` in the config's `env` and open that port instead.
3. Ask the agent for a flowchart, e.g. "Draw the login flow for my API in GRIDCoder, with a retry on the database call."

```
agent client --stdio--> mcp/server.js --HTTP/SSE--> GRIDCoder tab (js/agent/*)
```

Tools: `get_diagram`, `list_node_types`, `build_diagram`, `edit_diagram`, `auto_layout`, `select_nodes`, `set_settings`, `list_templates`, `apply_template`, `open_flow` (switch to or create a subflow), `get_hints` (validation), `export_diagram` (PNG comes back as an image the agent can look at; also Mermaid, Markdown, pseudocode, SVG, `.cflow` and JavaScript / TypeScript / Python skeletons). Every tool acts on the flow that is open in the tab. Resources: `gridcoder://guide`, `gridcoder://node-types`, `gridcoder://diagram`.

Notes:

- The first server process owns the port; additional agent windows forward their calls to it, so all share one canvas. If several browser tabs are open, the most recently focused one is used.
- Security: bound to `127.0.0.1`, a private token (kept in your OS temp directory) is required for every `/api` call, `Host` and `Origin` headers are checked, and only `index.html`, `css/` and `js/` are served. **Preferences → Allow AI agents to edit** (or the menu-bar pill) pauses agent access.
- `node mcp/server.js --serve` runs just the app server (handy as a replacement for `python -m http.server`).
- While an agent is driving, the console logs each connect, tool call (compact args), result and timing on stderr. Use `--quiet` or `GRIDCODER_QUIET=1` to turn that down.
- Smoke test: `node mcp/test-client.mjs` (protocol only) or `node mcp/test-client.mjs --live` with a tab open.

## Layout

```
index.html
assets/     README screenshots, demo video, example .cflow diagram
example/    pseudocode export vs. a ChatGPT description of the same diagram
css/        base, canvas, nodes, ui
js/
  main.js, commands.js, util.js
  state/    store (multi-flow model), history, actions, flows (subflow ops), persistence, prefs
  canvas/   viewport, grid, selection, input
  graph/    nodes, ports, edges, layout, validate (hints), build (declarative nodes/edges -> graph)
  catalog/  node type definitions per category, templates
  picker/   picker UI + suggestion engine
  export/   svg, png, mermaid, pseudocode, codegen (JS / TS / Python)
  agent/    bridge (SSE client), api (the tools agents call)
  ui/       menubar, palette, inspector, minimap, fields, toast, dialogs (file, app, templates, keymap, flows), find bar, hints, context menu, help
mcp/        server.js (MCP + app server), tools.js (tool schemas), welcome.js (launcher page), test-client.mjs, replay-demo.mjs (replays a .cflow onto the canvas for screen recordings)
gridcoder-spec.md   product and technical specification
LICENSE, COMMERCIAL.md, CLA.md   AGPL-3.0 text, commercial licensing, contributor agreement
build/      build.mjs (single-file executable), package.mjs (zip / tar.gz / .deb), icon.ico, icon_512x512.png, gridcoder.svg
.github/    workflows/release.yml (CI builds + releases)
```

## Ideas for later

Extract-selection-to-subflow, subflow ports (wires that cross the boundary), code skeletons for more languages, diagram diffing.

## License

- **Community Edition:** [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0)
- **Commercial licensing:** see [COMMERCIAL.md](COMMERCIAL.md) — contact **jbrami@pm.me**
- **Contributions:** by submitting, you agree to the [Contributor License Agreement](CLA.md)

## Credits

GRIDCoder was created by **Julien Brami**. &copy; 2026 Julien Brami.
