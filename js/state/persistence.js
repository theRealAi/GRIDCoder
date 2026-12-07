// Save / open: in-app dialogs, browser library (IndexedDB), File System Access API with download fallback,
// recents, and IndexedDB autosave + restore.
import { store, newDoc } from './store.js';
import { history } from './history.js';
import { prefs } from './prefs.js';
import { toast, dialog } from '../ui/toast.js';
import { openDialog, saveDialog } from '../ui/filedialogs.js';
import { debounce, download, uid } from '../util.js';

const DB = 'gridcoder';
const KV = 'kv';
const FILE_TYPES = [{ description: 'GRIDCoder diagram', accept: { 'application/json': ['.cflow'] } }];

// ---------- tiny IndexedDB key/value ----------
let dbp;
function openKv(name) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(KV)) r.result.createObjectStore(KV); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function db() {
  dbp ||= openKv(DB);
  return dbp;
}
async function kvGet(k) {
  try {
    const d = await db();
    return await new Promise((res, rej) => { const q = d.transaction(KV).objectStore(KV).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  } catch { return undefined; }
}
async function kvSet(k, v) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction(KV, 'readwrite'); t.objectStore(KV).put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
    return true;
  } catch { return false; }
}
async function kvDel(k) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction(KV, 'readwrite'); t.objectStore(KV).delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch { /* ignore */ }
}

// ---------- serialization ----------
export function serialize() {
  store.doc.meta.modified = new Date().toISOString();
  return JSON.stringify(store.exportDoc(), null, 2);
}
const safeName = (s) => (s || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_').trim().replace(/\.cflow$/i, '') || 'Untitled';
export const suggestedName = () => `${safeName(store.doc.meta.title)}.cflow`;

function markSaved() {
  history.flush();
  store.setDirty(false);
}

// ---------- confirm discard ----------
export async function confirmDiscard() {
  if (!store.ui.dirty) return true;
  const v = await dialog({
    title: 'Unsaved changes',
    body: `"${store.doc.meta.title}" has changes that are not saved. Save them first?`,
    buttons: [
      { label: "Don't save", value: 'discard', danger: true },
      { label: 'Cancel', value: null },
      { label: 'Save', value: 'save', primary: true },
    ],
  });
  if (v === 'save') return save();
  return v === 'discard';
}

// ---------- recents ----------
async function addRecent({ name, handle, text }) {
  const list = (await kvGet('recent')) || [];
  const entry = { name, time: Date.now() };
  if (handle) entry.handle = handle; else entry.data = text;
  const next = [entry, ...list.filter((e) => e.name !== name)].slice(0, 10);
  if (!(await kvSet('recent', next)) && handle) {
    // handle could not be stored; keep the content instead
    const fallback = { name, time: Date.now(), data: text };
    await kvSet('recent', [fallback, ...list.filter((e) => e.name !== name)].slice(0, 10));
  }
}
export async function recentList() { return (await kvGet('recent')) || []; }
async function recentRemove(entry) {
  const list = (await kvGet('recent')) || [];
  await kvSet('recent', list.filter((e) => e.name !== entry.name || e.time !== entry.time));
}

// ---------- browser library ----------
export async function libraryList() { return (await kvGet('library')) || []; }
async function libraryWrite(list) { return kvSet('library', list); }
async function libraryDelete(entry) {
  const list = await libraryList();
  await libraryWrite(list.filter((e) => e.id !== entry.id));
}
async function libraryPut(id, name) {
  const list = await libraryList();
  const entry = {
    id, name, modified: Date.now(),
    nodes: store.doc.nodes.length, edges: store.doc.edges.length,
    doc: JSON.parse(serialize()),
  };
  // names are unique (case-insensitive); an entry with the same name but another id is replaced
  const next = [entry, ...list.filter((e) => e.id !== id && e.name.toLowerCase() !== name.toLowerCase())];
  if (!(await libraryWrite(next))) throw new Error('Could not write to browser storage (is it full or blocked?).');
  return entry;
}

// ---------- load ----------
export function loadText(text, { handle = null, name = null, libraryId = null } = {}) {
  let doc;
  try { doc = JSON.parse(text); } catch { toast("That file isn't valid JSON.", { kind: 'error' }); return false; }
  return loadDoc(doc, { handle, name, libraryId, recentText: text });
}

function loadDoc(doc, { handle = null, name = null, libraryId = null, recentText = null } = {}) {
  try {
    store.ui.fileHandle = handle;
    store.ui.fileName = name || handle?.name || null;
    store.ui.libraryId = libraryId;
    store.setDoc(doc);
  } catch (err) {
    toast(err.message || 'Could not open that file.', { kind: 'error' });
    return false;
  }
  history.reset();
  store.setDirty(false);
  if (recentText && (name || handle) && !libraryId) addRecent({ name: name || handle.name, handle, text: recentText });
  return true;
}

export async function newDocument() {
  if (!(await confirmDiscard())) return false;
  store.ui.fileHandle = null;
  store.ui.fileName = null;
  store.ui.libraryId = null;
  store.setDoc(newDoc());
  history.reset();
  store.setDirty(false);
  return true;
}

/** File \u2192 Open: shows the in-app Open dialog. */
export async function open() {
  const [library, recent] = await Promise.all([libraryList(), recentList()]);
  const pick = await openDialog({
    library, recent,
    onDeleteLibrary: libraryDelete,
    onRemoveRecent: recentRemove,
  });
  if (!pick) return;
  if (pick.kind === 'library') return openLibrary(pick.entry);
  if (pick.kind === 'recent') return openRecent(pick.entry);
  if (pick.kind === 'file') return openFile(pick.file);
  return openFromDevice();
}

export async function openLibrary(entry) {
  if (!(await confirmDiscard())) return;
  const list = await libraryList();
  const fresh = list.find((e) => e.id === entry.id) || entry;
  loadDoc(JSON.parse(JSON.stringify(fresh.doc)), { libraryId: fresh.id, name: fresh.name });
}

async function openFromDevice() {
  if (!(await confirmDiscard())) return;
  if ('showOpenFilePicker' in window) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES, multiple: false });
      const file = await handle.getFile();
      loadText(await file.text(), { handle });
    } catch (e) { if (e.name !== 'AbortError') toast('Could not open the file.', { kind: 'error' }); }
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.cflow,.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (f) loadText(await f.text(), { name: f.name });
  };
  input.click();
}

export async function openFile(file) {
  if (!(await confirmDiscard())) return;
  loadText(await file.text(), { name: file.name });
}

export async function openRecent(entry) {
  if (!(await confirmDiscard())) return;
  if (entry.handle) {
    try {
      let perm = await entry.handle.queryPermission?.({ mode: 'read' });
      if (perm !== 'granted') perm = await entry.handle.requestPermission?.({ mode: 'read' });
      if (perm === 'granted') {
        const file = await entry.handle.getFile();
        loadText(await file.text(), { handle: entry.handle });
        return;
      }
      toast('Permission to read that file was denied.', { kind: 'error' });
    } catch { toast('That file is no longer available.', { kind: 'error' }); }
    return;
  }
  if (entry.data) loadText(entry.data, { name: entry.name });
}

// ---------- save ----------
async function writeHandle(handle) {
  const w = await handle.createWritable();
  await w.write(serialize());
  await w.close();
}

export function exportJson() {
  download(suggestedName(), new Blob([serialize()], { type: 'application/json' }));
}

async function saveToLibrary(name, id) {
  try {
    const entry = await libraryPut(id, name);
    store.ui.libraryId = entry.id;
    store.ui.fileHandle = null;
    store.ui.fileName = name;
    markSaved();
    toast(`Saved \u201C${name}\u201D to your browser library`, { timeout: 1600 });
    return true;
  } catch (err) {
    toast(err.message || 'Save failed.', { kind: 'error' });
    return false;
  }
}

async function saveToDevice(name) {
  if ('showSaveFilePicker' in window) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: `${name}.cflow`, types: FILE_TYPES });
      await writeHandle(handle);
      store.ui.fileHandle = handle;
      store.ui.fileName = handle.name;
      store.ui.libraryId = null;
      markSaved();
      addRecent({ name: handle.name, handle, text: serialize() });
      toast(`Saved ${handle.name}`, { timeout: 1500 });
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
      toast('Save failed. Downloading a copy instead.', { kind: 'error' });
    }
  }
  download(`${name}.cflow`, new Blob([serialize()], { type: 'application/json' }));
  store.ui.libraryId = null;
  markSaved();
  return true;
}

/** File \u2192 Save As: shows the in-app Save dialog. */
export async function saveAs() {
  const library = await libraryList();
  const where = store.ui.libraryId ? 'library' : store.ui.fileHandle ? 'device' : (prefs.get('saveWhere') || 'library');
  const r = await saveDialog({
    name: safeName(store.doc.meta.title),
    where,
    library,
    currentId: store.ui.libraryId,
    canPickFile: 'showSaveFilePicker' in window,
  });
  if (!r) return false;
  const name = safeName(r.name);
  if (store.doc.meta.title !== name) { store.doc.meta.title = name; store.emit('meta'); }
  if (r.where === 'library') {
    const clash = library.find((e) => e.name.toLowerCase() === name.toLowerCase());
    return saveToLibrary(name, store.ui.libraryId && (!clash || clash.id === store.ui.libraryId) ? store.ui.libraryId : clash?.id || uid('lib'));
  }
  return saveToDevice(name);
}

export async function save() {
  if (store.ui.fileHandle) {
    try {
      await writeHandle(store.ui.fileHandle);
      markSaved();
      toast(`Saved ${store.ui.fileHandle.name}`, { timeout: 1200 });
      return true;
    } catch { /* permission lost: fall through to Save As */ }
  } else if (store.ui.libraryId) {
    const list = await libraryList();
    const cur = list.find((e) => e.id === store.ui.libraryId);
    if (cur) return saveToLibrary(safeName(store.doc.meta.title), cur.id);
  }
  return saveAs();
}

// ---------- autosave + restore ----------
const autosave = debounce(async () => {
  const s = { doc: store.exportDoc(), dirty: store.ui.dirty, fileName: store.ui.fileName, libraryId: store.ui.libraryId, savedAt: Date.now() };
  if (store.ui.fileHandle) s.handle = store.ui.fileHandle;
  if (!(await kvSet('session', s)) && s.handle) { delete s.handle; await kvSet('session', s); }
}, 3000);

export async function offerRestore() {
  const s = await kvGet('session');
  if (!s?.doc?.nodes?.length) return false;
  const when = new Date(s.savedAt || Date.now()).toLocaleString();
  const ans = await dialog({
    title: 'Restore last session?',
    body: `GRIDCoder found an autosaved diagram "${s.doc.meta?.title || 'Untitled'}" with ${s.doc.nodes.length} node${s.doc.nodes.length === 1 ? '' : 's'} (${when}).`,
    buttons: [{ label: 'Start fresh', value: 'no' }, { label: 'Restore', value: 'yes', primary: true }],
  });
  if (ans === 'yes') {
    store.ui.fileHandle = s.handle || null;
    store.ui.fileName = s.fileName || null;
    store.ui.libraryId = s.libraryId || null;
    try { store.setDoc(s.doc); } catch { toast('The autosave could not be restored.', { kind: 'error' }); return false; }
    history.reset();
    store.setDirty(!!s.dirty);
    return true;
  }
  if (ans === 'no') await kvDel('session');
  return false;
}

export function initPersistence() {
  for (const ev of ['doc', 'dirty', 'settings', 'meta']) store.on(ev, autosave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autosave.flush(); });
  window.addEventListener('pagehide', () => autosave.flush());
  window.addEventListener('beforeunload', (e) => {
    if (store.ui.dirty) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    if (/\.(cflow|json)$/i.test(f.name)) openFile(f); else toast('Drop a .cflow file to open it.');
  });
}
