// Tool definitions, resources and agent-facing instructions for the GRIDCoder MCP server.
// The implementations live in the browser (js/agent/api.js); keep names and arguments in sync.

export const INSTRUCTIONS = `GRIDCoder is a live flowchart editor that the user has open in a browser tab. Everything you create appears on their canvas immediately and each tool call can be undone with Ctrl+Z.

Workflow
1. list_node_types (use "query", e.g. "http", "retry", "queue") to learn valid node type ids and their port ids.
2. build_diagram creates a whole diagram in one call: a list of nodes plus a list of edges. Layout is automatic unless you give x/y.
3. export_diagram with format "png" returns an image so you can check the result visually; get_diagram reads the diagram back as JSON.
4. edit_diagram makes targeted changes (add/update/delete nodes, connect/disconnect wires, labels).
5. get_hints lists problems (unreachable nodes, missing Start, open outputs). A diagram can hold several flows: open_flow switches between "Main" and subflows, and the other tools act on the open flow.

Edges are strings "from>to", "from:port>to:port" or "from:port>to|label". Without ports, the first non-error output connects to the first input. Decision nodes have "true" and "false" outputs; try/catch style nodes expose "error" outputs that only connect to inputs that accept errors (log, retry, fallback, throw, respond).

If the user already has a diagram, call get_diagram first and prefer edit_diagram or build_diagram with mode "append". Only use mode "replace" when asked to start over. Give nodes short, meaningful titles and put detail in "data" fields (see list_node_types).`;

const nodeSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Your unique id for the node (letters, digits, _ and -). Edges refer to it.' },
    type: { type: 'string', description: 'Node type id from list_node_types, e.g. "flow.decision", "net.http".' },
    title: { type: 'string', description: 'Label shown on the node. Defaults to the type name.' },
    data: { type: 'object', description: 'Field values, keys as listed by list_node_types (e.g. {"method":"POST","url":"/orders"}).' },
    color: { type: 'string', description: 'Optional CSS colour such as "#e5534b" to override the category colour.' },
    x: { type: 'number', description: 'Optional canvas x. Omit x and y to let auto-layout place the node.' },
    y: { type: 'number' },
    w: { type: 'number', description: 'Width, only meaningful for groups and notes.' },
    h: { type: 'number', description: 'Height, only meaningful for groups and notes.' },
    parent: { type: 'string', description: 'Id of a group node that contains this node.' },
  },
  required: ['id', 'type'],
};

const edgeSchema = {
  anyOf: [
    { type: 'string', description: '"from[:port]>to[:port][|label]"' },
    {
      type: 'object',
      properties: {
        from: { type: 'string' }, fromPort: { type: 'string' },
        to: { type: 'string' }, toPort: { type: 'string' },
        label: { type: 'string' },
      },
      required: ['from', 'to'],
    },
  ],
};

const EDIT_OPS = ['add_node', 'update_node', 'delete_node', 'connect', 'disconnect', 'set_label', 'set_parent'];

export const TOOLS = [
  {
    name: 'get_diagram',
    description: 'Read the diagram currently on the canvas: title, direction, nodes (id, type, title, position, non-default data), edges and the user\'s current selection. Call this before editing a diagram you did not just create.',
    inputSchema: {
      type: 'object',
      properties: {
        selection_only: { type: 'boolean', description: 'Only return the nodes the user has selected (and wires between them).' },
        include_ports: { type: 'boolean', description: 'Also list each node\'s input and output port ids (needed for nodes whose ports depend on data).' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_node_types',
    description: 'List the available node types with their ports (id:type) and, when filtered, their data fields. With no arguments returns a compact list of every type. Use "query" (e.g. "retry", "database", "queue") or "category" to get details.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to match against id, name, description and keywords.' },
        category: { type: 'string', description: 'One of: flow, data, network, logic, errors, security, events, ui, devops, ai, notes.' },
        detail: { type: 'boolean', description: 'Include data fields for every type listed (default true when filtering).' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'build_diagram',
    description: 'Create a diagram from nodes and edges in one call. The main tool for drawing flowcharts. Mode "replace" (default) clears the canvas first; "append" adds below what is there, and edges may reference existing node ids. Layout is automatic when nodes have no x/y. Valid items are applied even if some are rejected; check "problems" in the result.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Document title.' },
        mode: { type: 'string', enum: ['replace', 'append'], description: 'Default "replace".' },
        nodes: { type: 'array', items: nodeSchema },
        edges: { type: 'array', items: edgeSchema },
        direction: { type: 'string', enum: ['LR', 'TB'], description: 'Flow direction: left-to-right (default) or top-to-bottom.' },
        layout: { type: 'string', enum: ['auto', 'keep'], description: '"auto" tidies the new nodes; "keep" uses the x/y you gave. Default: auto when no positions were given.' },
        strict: { type: 'boolean', description: 'If true, change nothing when any node or edge is invalid.' },
        fit: { type: 'boolean', description: 'Zoom the view to show the result (default true).' },
        quiet: { type: 'boolean', description: 'Do not show the "Agent: ..." toast in the app (useful when screen-recording). Default false.' },
      },
      required: ['nodes'],
    },
  },
  {
    name: 'edit_diagram',
    description: `Apply a batch of edits in order, as one undo step. Ops: ${EDIT_OPS.join(', ')}. A failing op is reported with its index and does not stop the others.
- add_node {id?, type, title?, data?, color?, x?, y?, near?, parent?}: without x/y the node is placed right of "near" (or after the existing nodes).
- update_node {id, title?, data?, color?, collapsed?, x?, y?, w?, h?}: "data" is merged; a null value removes a key.
- delete_node {id}
- connect {from, fromPort?, to, toPort?, label?}
- disconnect {edge} or {from, to, fromPort?, toPort?}
- set_label {edge} or {from, to}, plus label
- set_parent {id, parent|null} (parent must be a group node)`,
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type: 'array',
          items: {
            type: 'object',
            properties: { op: { type: 'string', enum: EDIT_OPS } },
            required: ['op'],
            additionalProperties: true,
          },
        },
        layout: { type: 'string', enum: ['keep', 'auto'], description: '"auto" re-tidies the whole diagram afterwards. Default "keep".' },
        direction: { type: 'string', enum: ['LR', 'TB'] },
        fit: { type: 'boolean', description: 'Zoom to fit afterwards (default false).' },
        quiet: { type: 'boolean', description: 'Do not show the "Agent: ..." toast in the app (useful when screen-recording). Default false.' },
      },
      required: ['ops'],
    },
  },
  {
    name: 'auto_layout',
    description: 'Re-flow the diagram into tidy layers (like the app\'s Tidy up). Optionally change direction first. Groups and notes are left alone.',
    inputSchema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['LR', 'TB'] },
        selection_only: { type: 'boolean', description: 'Only lay out the user\'s selected nodes (needs 2 or more selected).' },
        fit: { type: 'boolean', description: 'Zoom to fit afterwards (default true).' },
        quiet: { type: 'boolean', description: 'Do not show the "Agent: ..." toast in the app (useful when screen-recording). Default false.' },
      },
    },
  },
  {
    name: 'select_nodes',
    description: 'Select nodes and scroll them into view, to point the user at something.',
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' } }, fit: { type: 'boolean', description: 'Default true.' } },
      required: ['ids'],
    },
  },
  {
    name: 'set_settings',
    description: 'Change document settings: title, theme, flow direction, wire style, grid style, port labels.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        theme: { type: 'string', enum: ['light', 'dark', 'system'] },
        direction: { type: 'string', enum: ['LR', 'TB'] },
        edge_style: { type: 'string', enum: ['bezier', 'orthogonal', 'straight'] },
        grid_style: { type: 'string', enum: ['dots', 'lines', 'cross', 'none'] },
        port_labels: { type: 'boolean' },
      },
    },
  },
  {
    name: 'list_templates',
    description: 'List the built-in starter diagrams (login flow, retry with backoff, CI/CD pipeline, AI agent loop, ...).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'apply_template',
    description: 'Put a built-in template on the canvas, replacing the diagram (default) or appended below it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Template id from list_templates.' },
        mode: { type: 'string', enum: ['replace', 'append'] },
        title: { type: 'string' },
        fit: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'export_diagram',
    description: 'Export the diagram. "png" returns an image you can look at to verify the layout; "mermaid", "markdown", "svg" and "cflow" (the native JSON file format, all flows) return text. "pseudocode", "javascript", "typescript" and "python" include every flow by default (one FUNCTION / function each; subflow calls become CALL / function calls). mermaid/markdown/svg/png cover the open flow only.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['mermaid', 'markdown', 'pseudocode', 'svg', 'cflow', 'png', 'javascript', 'typescript', 'python'], description: 'Default "mermaid".' },
        scope: { type: 'string', enum: ['all', 'current'], description: 'pseudocode and code formats: every flow (default) or only the open one.' },
        selection_only: { type: 'boolean' },
        transparent: { type: 'boolean', description: 'svg/png: transparent background.' },
        max_size: { type: 'number', description: 'png: longest side in pixels (default 1568).' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'open_flow',
    description: 'A diagram can hold several flows (subflows). Every other tool works on the flow that is open in the tab. Use this to switch: "Main" is the top-level flow, any other name is a subflow (the same name a "flow.subflow" node holds in its "name" field). With create:true a missing subflow is created (Start -> End). The user sees the tab switch.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '"Main" or a subflow name.' },
        create: { type: 'boolean', description: 'Create the subflow when it does not exist.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'get_hints',
    description: 'Validation hints for every flow, the same ones the user sees as badges: missing Start, unreachable nodes, unconnected required outputs, loops that cannot exit, empty fields. Run it after building a diagram and fix warnings.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
];

export const GUIDE = `# GRIDCoder quick reference for agents

## Building
build_diagram({
  title: "Login",
  nodes: [
    { id: "start", type: "flow.start" },
    { id: "check", type: "flow.decision", title: "Valid?", data: { condition: "creds.ok" } },
    { id: "ok", type: "flow.end", title: "Signed in" },
    { id: "bad", type: "flow.end", title: "Rejected" }
  ],
  edges: ["start>check", "check:true>ok", "check:false>bad|401"]
})

## Rules
- Ids: letters, digits, _ and -. Edge strings: "from[:port]>to[:port][|label]".
- Port types: flow, data, error, event, any. Error outputs only connect to inputs that accept errors (flow+error).
- Call list_node_types with a query to get exact type ids, port ids and data fields.
- Subflows: add a "flow.subflow" node with data.name (e.g. "checkout") and data.args, then open_flow({name:"checkout", create:true}) and build that flow's body there. open_flow({name:"Main"}) returns to the top. get_diagram lists the flow names.
- After building, call get_hints and fix warnings; export_diagram with format "python"/"typescript"/"javascript" gives the user a code skeleton.
- Omit x/y to get automatic layout. Groups ("parent") need explicit x/y/w/h on the group and positions for the children.
`;

export const RESOURCES = [
  { uri: 'gridcoder://guide', name: 'GRIDCoder agent guide', description: 'How to build diagrams with the GRIDCoder tools.', mimeType: 'text/markdown' },
  { uri: 'gridcoder://node-types', name: 'GRIDCoder node types', description: 'Every node type with ports and data fields (needs a connected browser tab).', mimeType: 'text/plain' },
  { uri: 'gridcoder://diagram', name: 'Current diagram', description: 'The diagram currently open in the browser, as JSON.', mimeType: 'application/json' },
];
