// Export commands (JSON, PNG, SVG, PDF, Mermaid, Pseudocode, Markdown) and their small dialogs.
import { store } from '../state/store.js';
import { dialog, toast } from '../ui/toast.js';
import { buildSvg } from './svg.js';
import { svgToPngBlob } from './png.js';
import { toMermaid, toMarkdown } from './mermaid.js';
import { toPseudocode } from './pseudocode.js';
import { generateCode, LANGS } from './codegen.js';
import { exportJson } from '../state/persistence.js';
import { download, h } from '../util.js';

const baseName = () => (store.doc.meta.title || 'diagram').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'diagram';

function selectionIds() {
  return store.sel.nodes.size ? new Set(store.sel.nodes) : null;
}

/** Options dialog; returns the chosen options or null when cancelled. */
async function options(title, { scale = false, transparent = true, label = 'Export' } = {}) {
  const hasSel = store.sel.nodes.size > 0;
  const sel = h('select', { id: 'xo-scale' }, ['1', '2', '4'].map((s) => h('option', { value: s, selected: s === '2' }, `${s}\u00D7`)));
  const trans = h('input', { type: 'checkbox', id: 'xo-trans' });
  const onlySel = h('input', { type: 'checkbox', id: 'xo-sel' });
  if (!hasSel) onlySel.disabled = true;
  const pad = h('input', { type: 'number', id: 'xo-pad', value: '32', min: '0', max: '400' });
  const rows = [
    scale ? h('div', { class: 'field' }, h('label', { for: 'xo-scale' }, 'Scale'), sel) : null,
    h('div', { class: 'field' }, h('label', { for: 'xo-pad' }, 'Padding (px)'), pad),
    transparent ? h('div', { class: 'field field-checkbox' }, trans, h('label', { for: 'xo-trans' }, 'Transparent background')) : null,
    h('div', { class: 'field field-checkbox' }, onlySel, h('label', { for: 'xo-sel' }, hasSel ? `Selection only (${store.sel.nodes.size} node${store.sel.nodes.size === 1 ? '' : 's'})` : 'Selection only (nothing selected)')),
  ];
  const body = h('div', { class: 'dlg-form' }, rows);
  const ok = await dialog({ title, body, buttons: [{ label: 'Cancel', value: null }, { label, value: true, primary: true }], width: 360 });
  if (!ok) return null;
  return { scale: +sel.value, transparent: trans.checked, selection: onlySel.checked, padding: Math.max(0, +pad.value || 0) };
}

function nothing() { toast('Nothing to export yet. Add a node first.'); }

export async function exportPng() {
  const o = await options('Export PNG', { scale: true });
  if (!o) return;
  const out = buildSvg({ ids: o.selection ? selectionIds() : null, padding: o.padding, transparent: o.transparent });
  if (!out) return nothing();
  try {
    const { blob, scale } = await svgToPngBlob(out, { scale: o.scale });
    download(`${baseName()}.png`, blob);
    if (scale < o.scale) toast(`Image was large, exported at ${scale.toFixed(2)}\u00D7`);
  } catch { toast('PNG export failed.', { kind: 'error' }); }
}

export async function exportSvg() {
  const o = await options('Export SVG', { label: 'Export' });
  if (!o) return;
  const out = buildSvg({ ids: o.selection ? selectionIds() : null, padding: o.padding, transparent: o.transparent });
  if (!out) return nothing();
  download(`${baseName()}.svg`, new Blob([out.svg], { type: 'image/svg+xml' }));
}

export async function exportPdf() {
  const o = await options('Export PDF', { transparent: false, label: 'Print / Save as PDF' });
  if (!o) return;
  const out = buildSvg({ ids: o.selection ? selectionIds() : null, padding: o.padding });
  if (!out) return nothing();
  const frame = h('iframe', { style: { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' }, 'aria-hidden': 'true' });
  document.body.append(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><title>${baseName()}</title><style>
    @page { size: auto; margin: 10mm; }
    html, body { margin: 0; background: ${out.bg}; }
    svg { display: block; width: 100%; height: auto; max-height: 100vh; }
    @media print { html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>${out.svg}`);
  doc.close();
  setTimeout(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 1500);
  }, 150);
}

async function textDialog(title, text, filename, mime = 'text/plain') {
  const ta = h('textarea', { class: 'dlg-text-area mono', readonly: '', rows: '16', spellcheck: 'false' });
  ta.value = text;
  const body = h('div', {}, ta);
  const v = await dialog({
    title, body, width: 640,
    buttons: [{ label: 'Close', value: null }, { label: 'Download', value: 'dl' }, { label: 'Copy', value: 'copy', primary: true }],
  });
  if (v === 'copy') await copyText(text);
  if (v === 'dl') download(filename, new Blob([text], { type: mime }));
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard', { timeout: 1400 }); return true; } catch { /* fall through */ }
  const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  toast(ok ? 'Copied to clipboard' : 'Could not copy', { timeout: 1400 });
  return ok;
}

export async function exportMermaid() {
  if (!store.doc.nodes.length) return nothing();
  await textDialog('Mermaid', toMermaid(selectionIds()), `${baseName()}.mmd`);
}

export async function exportPseudocode() {
  if (!store.doc.nodes.length && !store.subflows().length) return nothing();
  const hasSubs = store.subflows().length > 0;
  const prefs = { scope: 'all' };
  const ta = h('textarea', { class: 'dlg-text-area mono', readonly: '', rows: '18', spellcheck: 'false' });
  const scope = hasSubs ? h('select', { id: 'pc-scope' },
    h('option', { value: 'all' }, 'All flows'),
    h('option', { value: 'current' }, `Only "${store.flowName()}"`)) : null;
  const refresh = () => {
    prefs.scope = scope ? scope.value : 'all';
    ta.value = toPseudocode(prefs.scope === 'current' ? selectionIds() : null, { scope: prefs.scope });
  };
  if (scope) scope.addEventListener('change', refresh);
  refresh();
  const v = await dialog({
    title: 'Pseudocode', width: 700,
    body: h('div', {},
      h('p', { class: 'dlg-text' }, hasSubs
        ? 'Each flow becomes a FUNCTION. Subflow / Call Function nodes emit CALL name(...).'
        : 'A readable outline of the diagram: IF / ELSE, WHILE, FOR EACH, and so on.'),
      hasSubs ? h('div', { class: 'field' }, h('label', { for: 'pc-scope' }, 'Include'), scope) : null,
      ta),
    buttons: [{ label: 'Close', value: null }, { label: 'Download', value: 'dl' }, { label: 'Copy', value: 'copy', primary: true }],
  });
  if (v === 'copy') await copyText(ta.value);
  if (v === 'dl') download(`${baseName()}.txt`, new Blob([ta.value], { type: 'text/plain' }));
}

/** Code skeleton dialog: pick language + scope, live preview, copy or download. */
export async function exportCode(lang = null) {
  if (!store.doc.nodes.length && !store.subflows().length) return nothing();
  const prefs = { lang: lang || 'js', scope: 'all' };
  const ta = h('textarea', { class: 'dlg-text-area mono', readonly: '', rows: '18', spellcheck: 'false' });
  const sel = h('select', { id: 'cg-lang' }, Object.values(LANGS).map((l) => h('option', { value: l.id, selected: l.id === prefs.lang }, l.label)));
  const scope = h('select', { id: 'cg-scope' },
    h('option', { value: 'all' }, store.subflows().length ? 'All flows' : 'This diagram'),
    store.subflows().length ? h('option', { value: 'current' }, `Only "${store.flowName()}"`) : null);
  const refresh = () => { prefs.lang = sel.value; prefs.scope = scope.value; ta.value = generateCode(prefs.lang, { scope: prefs.scope }); };
  sel.addEventListener('change', refresh);
  scope.addEventListener('change', refresh);
  refresh();
  const row = h('div', { class: 'cg-row' },
    h('div', { class: 'field' }, h('label', { for: 'cg-lang' }, 'Language'), sel),
    store.subflows().length ? h('div', { class: 'field' }, h('label', { for: 'cg-scope' }, 'Include'), scope) : null);
  const v = await dialog({
    title: 'Code skeleton', width: 700,
    body: h('div', {}, h('p', { class: 'dlg-text' }, 'Control flow becomes real code; every other step becomes a TODO comment to fill in.'), row, ta),
    buttons: [{ label: 'Close', value: null }, { label: 'Download', value: 'dl' }, { label: 'Copy', value: 'copy', primary: true }],
  });
  const text = ta.value;
  if (v === 'copy') await copyText(text);
  if (v === 'dl') download(`${baseName()}.${LANGS[prefs.lang].ext}`, new Blob([text], { type: LANGS[prefs.lang].mime }));
}

export async function copyMarkdown() {
  if (!store.doc.nodes.length) return nothing();
  await copyText(toMarkdown(selectionIds()));
}

export { exportJson };
