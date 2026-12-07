// Bootstrap: wire modules together and start the app.
import { store } from './state/store.js';
import { history } from './state/history.js';
import { viewport } from './canvas/viewport.js';
import { initGrid } from './canvas/grid.js';
import { initInput } from './canvas/input.js';
import { initNodes, sync as syncNodes } from './graph/nodes.js';
import { initEdges, hooks as edgeHooks } from './graph/edges.js';
import { initMenubar } from './ui/menubar.js';
import { initInspector } from './ui/inspector.js';
import { initMinimap } from './ui/minimap.js';
import { initPalette } from './ui/palette.js';
import { initPersistence, offerRestore } from './state/persistence.js';
import { insertOnEdge, deleteEdge, fitView } from './state/actions.js';
import { prefs } from './state/prefs.js';
import { toast } from './ui/toast.js';
import { getCommand } from './commands.js';
import { initAgentBridge } from './agent/bridge.js';
import { initHints } from './ui/hints.js';
import { initFlows } from './ui/flows.js';
import { initFind } from './ui/find.js';

const $ = (id) => document.getElementById(id);

// ---- theme ----
const dark = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = store.doc.settings.theme;
  const isDark = t === 'dark' || (t === 'system' && dark.matches);
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  window.dispatchEvent(new Event('gridcoder:theme'));
}
store.on('settings', applyTheme);
dark.addEventListener('change', applyTheme);
applyTheme();

// ---- modules (order matters: nodes render before wires) ----
const canvas = $('canvas');
viewport.init(canvas, $('world'), $('zoom-label'));
initGrid($('grid'));
initNodes($('nodes'), $('groups'));
initEdges($('wires'));
initInput(canvas);
initInspector($('inspector'), canvas);
initMinimap($('minimap'));
initPalette();
initMenubar($('menubar'), $('overlay'));
initPersistence();
initAgentBridge();
initHints();
initFlows();
initFind();

edgeHooks.insert = (id) => insertOnEdge(id);
edgeHooks.remove = (id) => deleteEdge(id);

// ---- zoom controls ----
$('zoom-in').addEventListener('click', () => viewport.zoomCenter(1.25));
$('zoom-out').addEventListener('click', () => viewport.zoomCenter(0.8));
$('zoom-label').addEventListener('click', () => viewport.reset());
$('zoom-fit').addEventListener('click', () => fitView());

// ---- go ----
syncNodes();
history.reset();
store.setDirty(false);
offerRestore().finally(() => {
  if (prefs.get('seenHelp')) return;
  prefs.set('seenHelp', true);
  toast('New here? The guide covers everything, and F1 opens it any time.', {
    actions: [{ label: 'Open guide', run: () => getCommand('help.guide').run() }],
    timeout: 10000,
  });
});

// handy for debugging from the console
window.gridcoder = { store, history, viewport };
