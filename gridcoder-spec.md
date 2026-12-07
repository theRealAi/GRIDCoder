# GRIDCoder — Flowchart Builder for Coders
### Product & Technical Specification (HTML + JavaScript web app)

---

## 1. Vision

GRIDCoder is a browser-based tool for sketching **program logic as a flowmap**. The whole experience is built around one idea:

> **Click → pick → connected. Never leave the canvas.**

No sidebars full of draggable shapes, no property dialogs to open before you can do anything. You double-click empty space (or single-click, if preferred), choose what you need from a menu that appears right there, and keep going by dragging out of a connector. The menu is always *smart*: when you drag from an existing node, it only offers what makes sense next.

### Design principles

1. **One gesture to create.** Double-click on the canvas = new node (single-click is optional in Preferences). Drag from a connector = new connected node.
2. **Context beats configuration.** The menu shows what's relevant, not everything.
3. **The canvas is infinite and calm.** Dot grid, minimal chrome, nothing in the way.
4. **Keyboard + mouse parity.** Everything quick with the mouse can also be done from the keyboard.
5. **Nothing is lost.** Autosave, unlimited undo/redo, forgiving cancel (`Esc`).
6. **Zero dependencies required.** Vanilla HTML/CSS/JS, runs from a static file or any static host.

---

## 2. Application Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ ☰ GRIDCoder   File ▾  Edit ▾  View ▾  Export ▾      Untitled ✎   ⚙  │  ← top menu bar
├──────────────────────────────────────────────────────────────────────┤
│  · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · │
│  · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · │
│  · · · · ┌────────────┐ · · · · · · · · · · · · · · · · · · · · · · │
│  · · · ○─┤  Start     ├─○ · · · · ·                                  │
│  · · · · └────────────┘ · · · · · · · · · · · · · · · · · · · · · · │
│  · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · │
│                                                       ┌────┐         │
│                                                       │ −  │ 100%    │  ← zoom (bottom right)
│                                                       │ +  │ ⤢ fit   │
│                                                       └────┘         │
└──────────────────────────────────────────────────────────────────────┘
```

- **Top menu bar** (fixed, ~44px): File / Edit / View / Export, document title (click to rename), settings.
- **Canvas**: fills everything else. Infinite, pannable, zoomable.
- **Zoom controls**: bottom-right, small and unobtrusive. Optional **minimap** bottom-left (toggle in View).
- No permanent side panels. A **floating inspector** appears only when a node is selected (see §8).

---

## 3. Top Menu

| Menu | Item | Shortcut | Behavior |
|---|---|---|---|
| **File** | New | `Ctrl/Cmd+N` | Prompts to save if there are unsaved changes, then opens a blank infinite dot-grid canvas. |
| | Open… | `Ctrl/Cmd+O` | File picker for `.cflow` (JSON). Drag-and-drop a file onto the window also works. |
| | Open Recent ▸ | | Last 10 documents (stored in `localStorage`/IndexedDB). |
| | Save | `Ctrl/Cmd+S` | Saves to the current file (File System Access API when available, otherwise downloads `.cflow`). |
| | Save As… | `Ctrl/Cmd+Shift+S` | Always prompts for a name/location. |
| **Edit** | Undo / Redo | `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` | Unlimited (bounded by memory). |
| | Cut / Copy / Paste / Duplicate | `Ctrl/Cmd+X/C/V/D` | Works on multi-selection, preserves internal connections. |
| | Select All | `Ctrl/Cmd+A` | |
| | Delete | `Del` / `Backspace` | Deletes selected nodes/edges. |
| **View** | Zoom In / Out / Reset / Fit | `+` `−` `0` `1` | |
| | Grid ▸ | | Dots / Lines / Cross / None; spacing; snap on/off. |
| | Theme ▸ | | Light / Dark / System. |
| | Minimap | `M` | |
| **Export** | JSON (`.cflow`) | | Same as Save, but always downloads. |
| | PNG / SVG | | Whole diagram or selection; transparent background option. |
| | PDF | | Via print stylesheet / SVG-to-PDF. |
| | Mermaid | | `flowchart TD` text for READMEs/docs. |
| | Pseudocode | | Walks the graph, emits indented pseudocode. |
| | Code skeleton ▸ | | JavaScript / Python / TypeScript stubs (v2). |
| | Copy as Markdown | | Mermaid block wrapped in a fenced code block. |

A small dot next to the document title indicates unsaved changes. **Autosave** writes to IndexedDB every few seconds; reopening the app offers to restore the last session.

---

## 4. The Canvas

### 4.1 Infinite dot grid
- Rendered on a `<canvas>` background layer (or CSS `radial-gradient` fallback) that **redraws based on the current pan/zoom transform**, so it never ends.
- Dot spacing scales with zoom: when zoomed out, dots fade and every Nth dot is drawn (level-of-detail) so the grid never turns into noise.
- Grid options (stored in document settings, **customizable later**): style (dots / lines / cross / none), spacing (default 24px), dot size, color, snap-to-grid.

### 4.2 Navigation

| Action | Input |
|---|---|
| Pan | Hold `Space` + drag, **or** middle-mouse drag, **or** two-finger trackpad scroll, **or** drag on empty canvas with the Hand tool |
| Zoom | `Ctrl/Cmd + wheel`, trackpad pinch, `+`/`−` |
| Zoom to fit | `1` (or button) |
| Reset zoom | `0` |
| Scroll wheel on empty canvas | Pans vertically (Shift = horizontal); with `Ctrl/Cmd` zooms around the cursor |

> **Important:** when the node-picker menu is open (see §5), the scroll wheel scrolls **the menu**, not the canvas.

### 4.3 Selection
- Click a node to select; `Shift+click` to add; drag a rectangle on empty space to **marquee select**.
- Hmm — *click on empty space creates a node* (§5), so marquee select requires `Shift+drag` on empty canvas (or right-drag). This keeps the primary gesture simple.
- Selected nodes show a subtle outline and can be moved together, copied, aligned, or deleted.

---

## 5. Core Interaction: Creating Nodes

This is the heart of the product. Two flows, one menu.

### 5.1 Flow A — Click on empty canvas

1. **User clicks any empty spot** on the canvas.
2. A **placeholder node** appears at the click position (dashed outline, pulsing caret, snapped to grid if enabled).
3. A **dropdown picker** opens anchored to the placeholder, listing *all* node types (see §6).
4. User picks an item (click, or arrows + `Enter`).
5. The placeholder **morphs into the real node** (short 120ms animation), with its **input and output connectors** in place.
6. The new node is selected and its label is immediately editable (cursor in the title) — type to name it, `Enter` to finish.

**Cancel:** `Esc`, or clicking elsewhere, removes the placeholder with no trace.

```
 click ──► [ placeholder ┄┄┄ ]
                │
                ▼
         ┌──────────────────┐
         │ 🔍 Search…        │
         │ ─ Flow ───────── │
         │   ▶ Start         │
         │   ◇ Decision      │
         │   ⟳ Loop          │
         │ ─ Data ───────── │
         │   🗄 Query DB     │
         │   …               │ ▼ scroll
         └──────────────────┘
```

### 5.2 Flow B — Drag from a connector

1. User **presses on a connector** (output or input port) and drags.
2. A **live wire** follows the cursor.
3. On **release over empty canvas**, a **temporary placeholder node** appears at that spot already **wired to the source connector**.
4. The **same dropdown opens, but filtered by context** (see §7): only node types that make sense after/before the source node are shown (e.g., after "HTTP Request" you'd see *Parse JSON*, *Handle Error*, *Decision*, *Transform*… not *Start*).
5. On confirm, the node is created and the wire becomes permanent, connecting to the **first compatible port** of the new node.
6. On cancel (`Esc`) the placeholder **and** the wire vanish.

**Releasing on an existing node/port** connects directly (if compatible; otherwise the wire snaps back and the incompatible port flashes red with a tooltip explaining why).

**Dragging from an input port** works backwards: the picker shows nodes that can *precede* it.

### 5.3 The dropdown picker — detailed behavior

| Aspect | Specification |
|---|---|
| **Size** | ~280px wide, max ~360px tall; never covers the placeholder (flips above/below/left/right as needed to stay on screen). |
| **Scrolling** | Mouse **wheel** scrolls the list. The list can **also be dragged**: press-and-hold anywhere on the list background and drag up/down (touch-style, with inertia) — *wheel + click-drag are both supported*. A slim scrollbar appears on hover. |
| **Wheel isolation** | While open, wheel events are captured by the menu (`overscroll-behavior: contain`) and **do not pan/zoom the canvas**. |
| **Search** | A search field is focused automatically: type to filter instantly (fuzzy, matches name, category, and keywords like "fetch" → HTTP Request). |
| **Categories** | Sticky category headers while scrolling; a compact category rail (icons) on the right edge for quick jumps. |
| **Recents / Suggested** | Top of the list: "Suggested" (context-aware, drag-from-connector only) and "Recently used". |
| **Keyboard** | `↑ ↓` move, `PgUp/PgDn` jump, `Enter` confirm, `Esc` cancel, `Tab` toggles category collapse, typing searches. |
| **Hover preview** | Hovering an item morphs the placeholder to show a ghost of that node type (shape, ports) before confirming. |
| **Confirm** | Click an item, press `Enter`, or double-click. |
| **Dismiss** | `Esc`, click outside, or start panning. |

---

## 6. Node Catalog

Every node has: **icon, color (per category), title, optional subtitle/description, typed ports, and a small config block** (see §8). Names below are the default labels.

### 6.1 Flow control
| Node | Ports (in → out) | Notes |
|---|---|---|
| **Start / Entry Point** | — → `next` | One per flow; can be `main()`, event, or route handler. |
| **End / Return** | `in` → — | Optional return value. |
| **Process / Step** | `in` → `next` | Generic action. |
| **Decision (if / else)** | `in` → `true`, `false` | Condition expression. |
| **Switch / Match** | `in` → `case…n`, `default` | Dynamic number of cases. |
| **Loop (for / while)** | `in` → `body`, `done` | Body loops back to `in`. |
| **For Each** | `in` → `item`, `done` | Iteration over collection. |
| **Break / Continue** | `in` → — | |
| **Parallel Split / Join** | `in` → `branch…n` / `branch…n` → `out` | Threads, `Promise.all`, goroutines. |
| **Delay / Wait** | `in` → `next` | `sleep`, debounce, timeout. |
| **Subflow / Call Function** | `in` → `next` | References another flow (double-click to drill in). |
| **Goto / Label (connector reference)** | | Avoids spaghetti wires; "teleport" between points. |

### 6.2 Data & storage
| Node | Notes |
|---|---|
| **Database Query (SQL)** | Select/Insert/Update/Delete; connection name, query. Out: `rows`, `error`. |
| **NoSQL Operation** | Mongo/Dynamo/Firestore — find, insert, update, aggregate. |
| **Key-Value / Cache** | Redis/Memcached — get, set, expire. |
| **ORM / Repository Call** | Model, method. |
| **Transaction (Begin / Commit / Rollback)** | Group region. |
| **File Read / Write** | Local FS, path, mode. |
| **Object Storage** | S3 / GCS / Blob — upload, download, presign. |
| **Search Index** | Elasticsearch / Algolia query. |
| **Message Queue — Publish** | Kafka/RabbitMQ/SQS topic. |
| **Message Queue — Consume** | Trigger-type node (no input port). |
| **Stream / Pipe** | Readable → transform → writable. |
| **Migration / Schema** | DDL change. |

### 6.3 Network & APIs
| Node | Notes |
|---|---|
| **HTTP Request (REST)** | Method, URL, headers, body. Out: `success`, `error`. |
| **GraphQL Query / Mutation** | |
| **gRPC Call** | |
| **WebSocket (Send / Receive)** | |
| **Webhook Receiver** | Trigger. |
| **API Endpoint (Route Handler)** | Trigger: `GET /users/:id`. Out: `request`. |
| **Respond (HTTP Response)** | Status, body. Terminal. |
| **Third-Party SDK Call** | Stripe, Twilio, SendGrid… generic w/ provider field. |
| **OAuth / Token Exchange** | |
| **Rate Limiter / Throttle** | |

### 6.4 Logic & data manipulation
| Node | Notes |
|---|---|
| **Set Variable / Assign** | |
| **Transform / Map** | |
| **Filter** | |
| **Reduce / Aggregate** | |
| **Sort / Group** | |
| **Parse (JSON / XML / CSV / YAML)** | |
| **Serialize / Stringify** | |
| **Validate (schema)** | Out: `valid`, `invalid`. |
| **Regex Match** | |
| **Math / Compute** | |
| **Merge / Join Data** | |
| **Template / Format String** | |

### 6.5 Error handling & resilience
| Node | Notes |
|---|---|
| **Try / Catch / Finally** | Out: `try`, `catch`, `finally`. |
| **Throw / Raise** | |
| **Retry (with backoff)** | |
| **Circuit Breaker** | |
| **Fallback / Default** | |
| **Log** | Level + message. |
| **Metrics / Trace** | |
| **Assert** | |

### 6.6 Security & auth
| Node | Notes |
|---|---|
| **Authenticate** | Session/JWT verification. Out: `authenticated`, `denied`. |
| **Authorize (permission check)** | |
| **Hash / Encrypt / Decrypt** | |
| **Sanitize Input** | |
| **Secret / Env Config** | |

### 6.7 Events & scheduling
| Node | Notes |
|---|---|
| **Event Emit / Listen** | |
| **Timer / Cron Trigger** | |
| **UI Event (click, submit…)** | Trigger for frontend flows. |
| **Signal / Interrupt** | |
| **Background Job / Worker** | |

### 6.8 Frontend / UI
| Node | Notes |
|---|---|
| **Render Component** | |
| **State Update (store / hook)** | |
| **Route / Navigate** | |
| **Form Submit** | |
| **Local Storage / Cookie** | |
| **DOM Operation** | |
| **Animation / Transition** | |

### 6.9 DevOps & infrastructure
| Node | Notes |
|---|---|
| **Shell Command / CLI** | |
| **Docker / Container** | |
| **CI/CD Step** | Build, test, deploy. |
| **Deploy / Release** | |
| **Cloud Function (Lambda)** | |
| **Load Balancer / Proxy** | |
| **Email / SMS / Push Notification** | |
| **Feature Flag** | |

### 6.10 AI / ML
| Node | Notes |
|---|---|
| **LLM Call / Prompt** | Model, system prompt. |
| **Embedding / Vector Search** | |
| **Model Inference** | |
| **Tool / Function Call (agent)** | |

### 6.11 Annotation (non-executable)
| Node | Notes |
|---|---|
| **Note / Comment** | Sticky note, no ports. |
| **Group / Frame** | Container with title; drag nodes in/out; collapsible. |
| **Text Label** | |
| **Image / Link** | |
| **Custom Node** | User-defined (name, color, icon, ports) — saved in the document and in a personal library. |

> **Extensibility:** the catalog is a plain JS array (`NODE_TYPES`). Adding a node = adding one object (see §10.2). Users can later import/export **node packs** as JSON.

---

## 7. Context-Aware Suggestions (the "smart menu")

When creating a node by dragging from a connector, the picker **filters and ranks** its items. Resolution order:

1. **Port-type compatibility (hard filter).** Each port has a `type`: `flow` (control flow), `data`, `error`, `event`, `any`. A wire can only join compatible types. Flow ports only offer nodes with a flow input; error ports only offer error-handling nodes, etc.
2. **Source-node affinity (ranking).** Every node type declares `suggestNext: [typeIds]` (and optionally `suggestPrev`). Those appear in the **Suggested** section at the top.
3. **Port semantics.** Specific ports narrow further, e.g. an HTTP Request's `error` port suggests *Retry, Log, Fallback, Throw, Respond (500)*; a Decision's `false` port suggests *Return, Log, Throw*; a Database Query's `rows` suggests *Transform, Filter, Respond, Cache Set*.
4. **Terminal rules.** Nodes with no output (End, Respond) never get an output wire. Triggers (Start, Webhook, Cron) have no input port, so they're excluded when dragging *forward*.
5. **Document context.** Already-used nodes bubble up ("recently used"); a flow with a Start node won't suggest a second Start.
6. **"Show all" escape hatch.** A footer toggle **"Show all nodes"** disables filtering for the current picker (the user is never locked in by our guesses).

Example:

```
Source: [HTTP Request] ──success──○ (drag)
Suggested  →  Parse JSON · Validate · Transform · Decision · Cache Set · Log
All compatible →  (every node with a flow/data input, grouped by category)
```

---

## 8. Nodes in Detail

### 8.1 Anatomy
```
        ┌─ icon + title (double-click to rename)
 in ○───┤  ◇ Is user admin?           ├───○ true
        │  user.role === 'admin'      │
        │                             ├───○ false
        └─ subtitle / short config summary
```

- **Input connectors** on the left (or top in vertical layout), **outputs** on the right (or bottom). Layout direction is a document setting (LR / TB).
- Connectors are **circles ~10px**, enlarge on hover (hit area ≥ 24px), colored by port type, labeled on hover or always (setting).
- A node can have **multiple inputs and outputs**; dynamic nodes (Switch, Parallel) show a `+` ghost port to add more.
- Shape by category (rounded rect for process, diamond for decisions, pill for start/end, cylinder for DB…) — kept subtle; all shapes share the same port model.

### 8.2 Editing
- **Single click** selects → a **floating mini-inspector** appears above the node: color, icon, notes, and *node-specific fields* (URL, SQL, condition…).
- **Double-click** the title for inline rename; double-click the body to expand the config panel inline (node grows, no modal).
- **Collapse** a node to a compact chip (`C`), collapse groups to hide detail.

### 8.3 Wires (edges)
- Smooth **bezier** curves by default (option: orthogonal / straight), with an **arrowhead** at the input.
- Hover a wire → midpoint handle appears: **`+` to insert a node on the wire** (opens the picker, rewires automatically), **`×` to delete**.
- Click a wire to select, add a **label** (e.g., "yes", "on error", "200").
- Wires avoid overlapping nodes where practical (simple routing; no heavy auto-router in v1).
- **Reconnect:** drag a wire end off a port to detach/reattach elsewhere; drop on empty space to open the contextual picker again.

### 8.4 Moving, aligning
- Drag a node by its body; **snap to grid** and **smart guides** (alignment lines to neighbors).
- **Auto-layout** command (`Edit → Tidy up`, `Ctrl+L`): simple layered layout (Sugiyama-lite) for selected nodes/whole graph.
- Arrow keys nudge by one grid step (`Shift` = 10 steps).

### 8.5 Validation hints (non-blocking)
Subtle badges (never modal) such as: "unconnected output", "no Start node", "unreachable node", "infinite loop without exit". Toggle via View → Show hints.

---

## 9. Gestures & Shortcuts Cheat-Sheet

| Action | Mouse | Keyboard |
|---|---|---|
| Create node at spot | **Click** empty canvas | — |
| Create connected node | **Drag** from a connector, release on empty canvas | Select node, `Tab` |
| Confirm / cancel creation | Click item / click away | `Enter` / `Esc` |
| Scroll the picker | **Wheel** or **click-drag** the list | `↑ ↓ PgUp PgDn` |
| Select / multi-select | Click / `Shift+click` / `Shift+drag` marquee | `Ctrl+A` |
| Pan | `Space+drag` / middle-drag / wheel | Arrow keys (nothing selected) |
| Zoom | `Ctrl+wheel` / pinch | `+ − 0 1` |
| Rename | Double-click title | `F2` |
| Delete | — | `Del` |
| Duplicate | `Alt+drag` | `Ctrl+D` |
| Insert node on wire | Hover wire → `+` | — |
| Undo / Redo | — | `Ctrl+Z` / `Ctrl+Shift+Z` |
| Command palette (all actions) | — | `Ctrl+K` / `/` |

**Keyboard-first creation (power users):** select a node → press `Tab` → the picker opens already linked to that node's primary output → type to filter → `Enter`. Chains of nodes can be built without touching the mouse.

---

## 10. Technical Architecture

### 10.1 Stack
- **HTML5 + CSS + vanilla ES modules.** No build step required.
- **Rendering:** hybrid approach
  - **Background grid:** `<canvas>` (cheap infinite redraw).
  - **Nodes:** absolutely-positioned DOM elements inside a transformed `<div class="world">` (`transform: translate() scale()`), which gives crisp text, native editing, accessibility, and easy CSS theming.
  - **Wires:** single `<svg>` overlay inside the same transformed world (paths update on move).
  - If graphs exceed ~1,500 nodes, switch node rendering to a canvas/WebGL layer or virtualize off-screen nodes (viewport culling).
- **Optional libraries** (not required): `lucide` icons (SVG sprite inline), `dagre`/`elkjs` for auto-layout, `html-to-image` for PNG export.

### 10.2 Suggested file structure
```
gridcoder/
├── index.html
├── css/
│   ├── base.css            # reset, variables, themes
│   ├── canvas.css          # world, grid, wires
│   ├── nodes.css           # node + port styling per category
│   └── ui.css              # menu bar, picker, inspector, toasts
├── js/
│   ├── main.js             # bootstrap
│   ├── state/
│   │   ├── store.js        # document model + pub/sub
│   │   ├── history.js      # undo/redo (command pattern / patches)
│   │   └── persistence.js  # autosave, open/save, File System Access API
│   ├── canvas/
│   │   ├── viewport.js     # pan/zoom math, screen<->world transforms
│   │   ├── grid.js         # dot grid renderer
│   │   ├── selection.js
│   │   └── input.js        # pointer/keyboard state machine
│   ├── graph/
│   │   ├── nodes.js        # node creation/rendering
│   │   ├── ports.js        # port types + compatibility
│   │   ├── edges.js        # wire rendering + routing
│   │   └── layout.js       # auto-layout
│   ├── picker/
│   │   ├── picker.js       # dropdown UI, scroll, search, keyboard
│   │   └── suggest.js      # context-aware filtering/ranking
│   ├── catalog/
│   │   ├── index.js        # aggregates all categories
│   │   ├── flow.js  data.js  network.js  logic.js
│   │   ├── errors.js  security.js  events.js  ui.js
│   │   └── devops.js  ai.js  annotation.js
│   ├── export/
│   │   ├── png.js  svg.js  mermaid.js  pseudocode.js  codegen.js
│   └── ui/
│       ├── menubar.js  inspector.js  minimap.js  toast.js  palette.js
└── README.md
```

### 10.3 Node type definition (catalog entry)

```js
export const httpRequest = {
  id: 'net.http',
  name: 'HTTP Request',
  category: 'network',
  icon: 'globe',
  keywords: ['fetch', 'axios', 'rest', 'api', 'get', 'post'],
  shape: 'rect',
  ports: {
    inputs:  [{ id: 'in',      type: 'flow', label: '' }],
    outputs: [
      { id: 'success', type: 'flow',  label: 'ok' },
      { id: 'error',   type: 'error', label: 'error' },
    ],
  },
  fields: [
    { key: 'method', type: 'select', options: ['GET','POST','PUT','PATCH','DELETE'], default: 'GET' },
    { key: 'url',    type: 'text',   placeholder: 'https://api.example.com/…' },
    { key: 'body',   type: 'code',   lang: 'json', optional: true },
  ],
  summary: (d) => `${d.method} ${d.url || '…'}`,        // subtitle on the node
  suggestNext: ['data.parse', 'logic.validate', 'flow.decision', 'err.log'],
  suggestNextByPort: {
    error: ['err.retry', 'err.log', 'err.fallback', 'net.respond'],
  },
  codegen: {
    js: (d) => `const res = await fetch(${JSON.stringify(d.url)}, { method: '${d.method}' });`,
    py: (d) => `res = requests.${d.method.toLowerCase()}(${JSON.stringify(d.url)})`,
  },
};
```

### 10.4 Document model (`.cflow` — JSON)

```json
{
  "format": "gridcoder",
  "version": 1,
  "meta": { "title": "Login flow", "created": "2026-11-13T10:00:00Z", "modified": "…" },
  "settings": {
    "grid": { "style": "dots", "spacing": 24, "snap": true },
    "layout": "LR",
    "theme": "system",
    "edgeStyle": "bezier"
  },
  "viewport": { "x": 0, "y": 0, "zoom": 1 },
  "nodes": [
    {
      "id": "n_8f2a",
      "type": "net.http",
      "x": 240, "y": 120, "w": 220, "h": 72,
      "title": "Fetch user",
      "color": null,
      "collapsed": false,
      "data": { "method": "GET", "url": "/api/users/42" },
      "parent": null
    }
  ],
  "edges": [
    {
      "id": "e_31bc",
      "from": { "node": "n_start", "port": "next" },
      "to":   { "node": "n_8f2a", "port": "in" },
      "label": ""
    }
  ],
  "customTypes": []
}
```

- IDs are short random strings; coordinates are in **world space**.
- Forward-compatible: unknown fields are preserved on save; `version` drives migrations.

### 10.5 Interaction state machine

The input layer is a small explicit state machine, which keeps the "click vs drag vs pan" rules reliable:

```
 IDLE
  ├─ pointerdown on empty ──► (move < 4px & pointerup) ──► PLACING_NODE   (opens picker)
  │                         └► (Shift held, move)        ──► MARQUEE
  ├─ pointerdown on node    ──► DRAGGING_NODE / SELECTING
  ├─ pointerdown on port    ──► WIRING   ──► pointerup on port  ──► CONNECT ──► IDLE
  │                                      └─► pointerup on empty ──► PLACING_NODE (contextual)
  ├─ Space / middle-drag    ──► PANNING
  └─ wheel                  ──► PAN / ZOOM (unless a picker is open)

 PLACING_NODE
  ├─ pick item   ──► commit command "AddNode(+Edge)" ──► IDLE (new node selected, title editing)
  └─ Esc / blur  ──► discard placeholder (+ temp wire) ──► IDLE
```

A **4px drag threshold** separates "click to create" from "drag to pan/marquee", so an accidental tiny mouse movement doesn't break node creation.

### 10.6 State, history & performance
- Single source of truth in `store.js`; UI subscribes to granular changes.
- **Undo/redo** via commands or JSON patches; a drag counts as **one** history entry.
- Wire updates are batched in `requestAnimationFrame`.
- Pointer events everywhere (`pointerdown/move/up`) → mouse, pen, touch handled uniformly; `setPointerCapture` during drags.
- Targets: 60fps pan/zoom with 500 nodes on a mid-range laptop; usable up to ~2,000 with culling.

### 10.7 Persistence
- **Autosave:** IndexedDB every 3s after changes (debounced), plus `beforeunload` guard.
- **Save/Open:** File System Access API (`showSaveFilePicker` / `showOpenFilePicker`) where available; fallback to `<a download>` and `<input type=file>`.
- **Recent files:** stored as metadata + handles (when supported).

### 10.8 Accessibility
- All menu items and the picker are reachable by keyboard with visible focus.
- Nodes are focusable (`tabindex`), with `aria-label` like "HTTP Request node, 1 input, 2 outputs".
- Respect `prefers-reduced-motion` (disable morph/pulse animations) and `prefers-color-scheme`.
- Minimum 4.5:1 contrast for text in both themes; port colors paired with shape/label so color is never the only signal.

---

## 11. Visual Design Notes

- **Tone:** calm, tool-like, slightly technical. Neutral canvas, color reserved for meaning (node category + port type).
- **Light theme:** off-white canvas `#f7f7f5`, dots `#c9c9c4`. **Dark theme:** `#16171a` canvas, dots `#34363c`.
- **Category colors (accents only):** Flow `#6b7cff` · Data `#2fb67c` · Network `#2d9cdb` · Logic `#e0a030` · Errors `#e5534b` · Security `#9b6bd6` · Events `#e07a3f` · UI `#d65ea0` · DevOps `#6c7a89` · AI `#14b8a6` · Notes `#b8b05a`.
- **Port colors:** flow = neutral/white-ish, data = blue, error = red, event = orange.
- **Typography:** system UI sans for chrome, monospace for code fields.
- **Motion:** 100–150ms eases (placeholder → node morph, picker fade/slide, wire snap). Nothing bouncy.
- **Placeholder look:** dashed 1.5px outline, 60% opacity, soft pulse, ghost preview of the hovered picker item.

---

## 12. Customization (later phases)

- **Grid:** style, spacing, color, snap, major-line every N.
- **Themes:** user-defined color palettes; per-document override.
- **Node library:** hide categories you never use; reorder; star favorites; import/export node packs.
- **Custom nodes:** define name, icon, color, ports, fields; stored per-document and in a personal library.
- **Layout direction:** LR / TB per document.
- **Keybindings:** remappable.
- **Code generation templates:** user-editable per language.

---

## 13. Export Details

| Format | Details |
|---|---|
| **`.cflow` JSON** | Lossless round-trip. |
| **PNG** | Scale 1×/2×/4×, background transparent/solid, whole diagram or selection, padding. |
| **SVG** | Inline fonts/styles so it's portable; text stays selectable. |
| **PDF** | Fit to page or tiled. |
| **Mermaid** | Node types map to Mermaid shapes (`{}` for decision, `([ ])` for start/end, `[( )]` for DB); groups become `subgraph`. |
| **Pseudocode** | Topological walk; indentation for branches/loops; unreachable nodes listed separately. |
| **Code skeleton** (v2) | Uses each node type's `codegen` template; unsupported nodes emit `// TODO: <title>` comments. |

---

## 14. Roadmap

### MVP (v0.1) — "Click, pick, connect"
- [ ] Infinite dot-grid canvas, pan + zoom
- [ ] Click-to-create placeholder + dropdown picker (wheel + drag scrolling, search, keyboard)
- [ ] ~25 core nodes (Flow, Data, Network, Error basics)
- [ ] Input/output ports, drag wire to empty space → contextual picker
- [ ] Select, move, delete, undo/redo
- [ ] Menu: New / Open / Save / Export JSON + PNG
- [ ] Autosave

### v0.2 — "Comfortable"
- [ ] Full catalog (§6), inline config panels, wire labels, insert-on-wire
- [ ] Groups/frames, notes, copy/paste, duplicate
- [ ] Smart guides, auto-layout, minimap
- [ ] Export SVG / Mermaid / pseudocode
- [ ] Dark theme, grid customization

### v0.3 — "Power"
- [ ] Subflows (drill-in), custom nodes, node packs
- [ ] Command palette, remappable keys
- [ ] Code skeleton generation (JS / Python / TS)
- [ ] Validation hints, search across nodes

### Later
- Real-time collaboration (CRDT), version history, shareable read-only links
- Import from code (parse function → flowchart)
- Plugin API

---

## 15. Acceptance Criteria (MVP)

1. **New document** opens an empty infinite dot grid in < 200ms.
2. A single click on empty canvas shows a placeholder and a picker within **one frame** (~16ms perceived).
3. The picker can be scrolled with **mouse wheel** and by **click-dragging** the list; canvas does **not** move while scrolling it.
4. Choosing an item creates the node in place with correct input/output connectors and puts the title in edit mode.
5. Dragging from any connector and releasing on empty canvas shows a **filtered** picker; confirming creates a **wired** node; `Esc` removes both.
6. Releasing a wire on an incompatible port is rejected with visible feedback.
7. Pan/zoom stays at ≥ 55fps with 300 nodes.
8. Save → Open round-trips a document with **no data loss**; Autosave restores the session after a tab crash.
9. Every action in §9 marked as keyboard-accessible works without a mouse.
10. All text meets contrast requirements in light and dark themes.

---

## 16. Open Questions

1. Should the **default flow direction** be left→right or top→bottom? (Spec assumes LR, configurable.)
2. Is **multi-page / multi-flow** per document needed early, or is Subflow enough?
3. Should **Start** be auto-created in a new document, or stay a purely empty canvas? (Spec: empty canvas, per your brief.)
4. Preferred **export priority** for v0.2: Mermaid vs. code skeleton?
5. Target **browsers**: evergreen only (Chromium/Firefox/Safari latest) is assumed.

---

*End of specification.*
