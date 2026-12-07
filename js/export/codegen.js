// Code skeleton generation: JavaScript / TypeScript / Python.
// Each flow becomes one function. Control-flow nodes (decision, loop, for each, switch, try, parallel, ...)
// turn into real statements; everything else becomes a "TODO: <title>" comment you fill in.
// Pipeline: flow graph -> neutral statement tree (buildFlow) -> language printer (LANGS[...]).
import { store, ROOT_FLOW } from '../state/store.js';
import { getDef } from '../catalog/index.js';
import { getPorts } from '../graph/ports.js';

export const LANGS = {
  js: { id: 'js', label: 'JavaScript', ext: 'js', mime: 'text/javascript' },
  ts: { id: 'ts', label: 'TypeScript', ext: 'ts', mime: 'text/typescript' },
  py: { id: 'py', label: 'Python', ext: 'py', mime: 'text/x-python' },
};

// ---------- naming ----------
const ident = (s, fallback = 'flow') => {
  let v = String(s || '').trim().replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^_+|_+$/g, '');
  if (!v) v = fallback;
  return /^[0-9]/.test(v) ? '_' + v : v;
};
const snake = (s) => ident(s).replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/\$/g, '_').toLowerCase();
const isIdent = (s) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s);
const splitArgs = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// ---------- flow graph -> statement tree ----------
/**
 * Statement shapes: comment, todo, return, if, while, foreach, switch, try, throw, respond, break, continue,
 * parallel, call, assign, log, delay, when.
 */
function buildFlow(flow, fnName) {
  const nodes = flow.nodes.filter((n) => getDef(n.type).category !== 'notes');
  const ids = new Set(nodes.map((n) => n.id));
  const edges = flow.edges.filter((e) => ids.has(e.from.node) && ids.has(e.to.node));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) indeg.set(e.to.node, indeg.get(e.to.node) + 1);
  const emitted = new Set();
  const st = { loops: [], stops: new Map(), joinDepth: 0, joinHit: null };
  const info = { assigned: new Set(), calls: new Set(), async: false, log: false, parallel: false };

  const titleOf = (n) => n.title ?? getDef(n.type).name;
  const targets = (n, port) => edges.filter((e) => e.from.node === n.id && e.from.port === port).map((e) => byId.get(e.to.node));
  const usedPorts = (n) => getPorts(n).outputs.filter((p) => targets(n, p.id).length);
  const todoText = (n) => {
    const def = getDef(n.type);
    const sum = def.summary ? def.summary(n.data || {}) : '';
    const t = titleOf(n);
    return sum && sum !== t ? `${t}: ${sum}` : t;
  };

  function reach(starts) {
    const seen = new Set();
    const stack = [...starts];
    while (stack.length) {
      const n = stack.pop();
      if (!n || seen.has(n.id)) continue;
      seen.add(n.id);
      for (const e of edges) if (e.from.node === n.id) stack.push(byId.get(e.to.node));
    }
    return seen;
  }
  /** Closest node every non-empty branch reaches: the point where the branches rejoin. */
  function mergeOf(n, portIds) {
    const sets = portIds.map((p) => reach(targets(n, p))).filter((s) => s.size);
    if (sets.length < 2) return null;
    const seen = new Set([n.id]);
    const queue = [n];
    while (queue.length) {
      const cur = queue.shift();
      for (const e of edges) {
        if (e.from.node !== cur.id || seen.has(e.to.node)) continue;
        seen.add(e.to.node);
        const m = byId.get(e.to.node);
        if (sets.every((s) => s.has(m.id))) return m;
        queue.push(m);
      }
    }
    return null;
  }

  function block(n, port) {
    const out = [];
    for (const t of targets(n, port)) walk(t, out);
    while (out.length && out[out.length - 1].t === 'continue' && out[out.length - 1].loop === st.loops[st.loops.length - 1]) out.pop();
    return out;
  }
  /** Walk several branches; returns their bodies and the merge node (walked afterwards by the caller). */
  function fork(n, portIds) {
    const m = mergeOf(n, portIds);
    const added = m && !st.stops.has(m.id);
    if (added) st.stops.set(m.id, true);
    const bodies = portIds.map((p) => block(n, p));
    if (added) st.stops.delete(m.id);
    return { bodies, m };
  }
  const after = (m, out) => { if (m) walk(m, out); };

  function walk(n, out) {
    if (!n) return;
    const def = getDef(n.type);
    if (st.stops.has(n.id)) return;
    if (def.kind === 'join' && st.joinDepth > 0) { st.joinHit = n; return; }
    if (st.loops.includes(n.id)) { out.push({ t: 'continue', loop: n.id }); return; }
    if (emitted.has(n.id)) { out.push({ t: 'comment', text: `continue at "${titleOf(n)}" (emitted above)` }); return; }
    emitted.add(n.id);
    const data = n.data || {};
    const outs = getPorts(n).outputs;
    const kind = def.kind;

    switch (kind) {
      case 'start':
        for (const t of targets(n, outs[0]?.id)) walk(t, out);
        return;
      case 'end':
        out.push({ t: 'return', expr: String(data.value || '').trim() });
        return;
      case 'decision': {
        if (!data.condition) out.push({ t: 'todo', text: `${titleOf(n)}: set the condition` });
        const { bodies, m } = fork(n, ['true', 'false']);
        out.push({ t: 'if', cond: data.condition || 'true', then: bodies[0], else: bodies[1] });
        after(m, out);
        return;
      }
      case 'loop': {
        st.loops.push(n.id);
        const body = block(n, 'body');
        st.loops.pop();
        out.push({ t: 'while', cond: data.condition || 'true', body });
        for (const t of targets(n, 'done')) walk(t, out);
        return;
      }
      case 'foreach': {
        st.loops.push(n.id);
        const body = block(n, 'item');
        st.loops.pop();
        out.push({ t: 'foreach', item: data.item || 'item', coll: data.collection || 'items', body });
        for (const t of targets(n, 'done')) walk(t, out);
        return;
      }
      case 'switch': {
        const ports = outs.map((p) => p.id);
        const { bodies, m } = fork(n, ports);
        const cases = [];
        outs.forEach((p, i) => { if (p.id !== 'default') cases.push({ label: (data.cases || [])[i] ?? p.label, body: bodies[i] }); });
        out.push({ t: 'switch', expr: data.expr || 'value', cases, def: bodies[ports.indexOf('default')] || [] });
        after(m, out);
        return;
      }
      case 'try': {
        const { bodies, m } = fork(n, ['try', 'catch', 'finally']);
        out.push({ t: 'try', body: bodies[0], catchBody: targets(n, 'catch').length ? bodies[1] : null, finallyBody: targets(n, 'finally').length ? bodies[2] : null, err: 'err' });
        after(m, out);
        return;
      }
      case 'split': {
        const savedHit = st.joinHit;
        st.joinHit = null;
        st.joinDepth++;
        const bodies = outs.map((p) => block(n, p.id));
        st.joinDepth--;
        const join = st.joinHit;
        st.joinHit = savedHit;
        info.parallel = true;
        info.async = true;
        out.push({ t: 'parallel', branches: bodies.filter((b) => b.length) });
        if (join && !emitted.has(join.id)) {
          emitted.add(join.id);
          for (const t of targets(join, getPorts(join).outputs[0]?.id)) walk(t, out);
        }
        return;
      }
      case 'join':
        for (const t of targets(n, getPorts(n).outputs[0]?.id)) walk(t, out);
        return;
      case 'break':
        out.push({ t: data.mode === 'continue' ? 'continue' : 'break', loop: st.loops[st.loops.length - 1] });
        return;
      case 'goto':
        out.push({ t: 'todo', text: `goto "${data.name || titleOf(n)}" is not expressible here; restructure as a loop or function call` });
        return;
      case 'label':
        out.push({ t: 'comment', text: `label: ${data.name || titleOf(n)}` });
        for (const t of targets(n, outs[0]?.id)) walk(t, out);
        return;
      case 'throw':
        out.push({ t: 'throw', expr: String(data.error || '').trim() });
        return;
      case 'respond':
        out.push({ t: 'respond', status: data.status || 200, body: String(data.body || '').trim() });
        return;
      default: break;
    }

    // ---- ordinary nodes ----
    let stmt;
    if (n.type === 'flow.subflow' && String(data.name || '').trim()) {
      stmt = { t: 'call', name: String(data.name).trim(), args: String(data.args || '').trim() };
      info.calls.add(stmt.name);
    } else if (n.type === 'logic.set' && isIdent(String(data.name || '').trim())) {
      stmt = { t: 'assign', name: String(data.name).trim(), value: String(data.value || '').trim() };
      info.assigned.add(stmt.name);
    } else if (n.type === 'err.log') {
      stmt = { t: 'log', level: data.level || 'info', msg: String(data.message || titleOf(n)) };
      info.log = true;
    } else if (n.type === 'flow.delay') {
      stmt = { t: 'delay', ms: Number(data.ms) || 0 };
      info.async = true;
    } else {
      stmt = { t: 'todo', text: todoText(n) };
      if (def.category === 'network' || def.category === 'data') info.async = true;
    }

    const used = usedPorts(n);
    const errPort = used.find((p) => p.type === 'error');
    if (errPort) {
      const okPorts = used.filter((p) => p !== errPort).map((p) => p.id);
      const { bodies, m } = fork(n, [...okPorts, errPort.id]);
      const body = [stmt, ...bodies.slice(0, okPorts.length).flat()];
      out.push({ t: 'try', body, catchBody: bodies[bodies.length - 1], finallyBody: null, err: 'err' });
      after(m, out);
      return;
    }
    out.push(stmt);
    if (used.length === 1) { for (const t of targets(n, used[0].id)) walk(t, out); return; }
    if (used.length > 1) {
      const { bodies, m } = fork(n, used.map((p) => p.id));
      used.forEach((p, i) => out.push({ t: 'when', label: p.label || p.id, body: bodies[i] }));
      after(m, out);
    }
  }

  // entry: the Start node, otherwise every node nothing points at
  const starts = nodes.filter((n) => getDef(n.type).kind === 'start');
  const roots = starts.length ? starts : nodes.filter((n) => indeg.get(n.id) === 0 && getDef(n.type).kind !== 'label')
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const body = [];
  for (const r of roots) walk(r, body);
  const rest = nodes.filter((n) => !emitted.has(n.id) && getDef(n.type).kind !== 'label').map((n) => todoText(n));
  return { name: fnName, body, rest, info, hasStart: starts.length > 0, startKind: starts[0]?.data?.kind || '' };
}

// ---------- program model ----------
function buildProgram(scope) {
  const all = store.allFlows();
  const callerArgs = new Map(); // flow name (lowercase) -> args text
  for (const f of all) {
    for (const n of f.nodes) {
      if (n.type !== 'flow.subflow') continue;
      const nm = String(n.data?.name || '').trim().toLowerCase();
      const args = String(n.data?.args || '').trim();
      if (nm && args && !callerArgs.has(nm)) callerArgs.set(nm, args);
    }
  }
  const picked = scope === 'current' ? all.filter((f) => f.id === store.ui.flowId) : all;
  const fns = picked.map((f) => {
    const root = f.id === ROOT_FLOW;
    const start = f.nodes.find((n) => getDef(n.type).kind === 'start');
    const name = root ? String(start?.data?.name || '').trim() || 'main' : f.name;
    const fn = buildFlow(f, name);
    fn.flowName = f.name;
    fn.root = root;
    fn.params = root ? [] : splitArgs(callerArgs.get(f.name.trim().toLowerCase())).map((a, i) => (isIdent(a) ? a : `arg${i + 1}`));
    return fn;
  });
  // async propagates through calls
  const byName = new Map(fns.map((f) => [f.name.toLowerCase(), f]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of fns) {
      if (f.info.async) continue;
      for (const c of f.info.calls) if (byName.get(c.toLowerCase())?.info.async) { f.info.async = true; changed = true; break; }
    }
  }
  const defined = new Set(fns.map((f) => f.name.toLowerCase()));
  const stubs = new Map();
  for (const f of fns) {
    for (const c of f.info.calls) if (!defined.has(c.toLowerCase()) && !stubs.has(c.toLowerCase())) stubs.set(c.toLowerCase(), c);
  }
  return { fns, byName, stubs: [...stubs.values()] };
}

// ---------- printers ----------
const endsFlow = (b) => b.length && ['return', 'throw', 'break', 'continue', 'respond'].includes(b[b.length - 1].t);

function braceLang(ts) {
  const any = ts ? ': any' : '';
  const q = JSON.stringify;
  const printer = (prog) => {
    const isAsync = (name) => prog.byName.get(String(name).toLowerCase())?.info.async;
    function stmts(list, d, out) {
      const pad = '  '.repeat(d);
      const add = (s) => out.push(pad + s);
      const sub = (b, extra = 1) => {
        if (!b.length) add('  // (nothing connected)');
        else stmts(b, d + extra, out);
      };
      for (const s of list) {
        switch (s.t) {
          case 'comment': add(`// ${s.text}`); break;
          case 'todo': add(`// TODO: ${s.text}`); break;
          case 'return': add(s.expr ? `return ${s.expr};` : 'return;'); break;
          case 'throw': add(`throw ${s.expr || 'new Error("TODO")'};`); break;
          case 'respond': add(`return { status: ${s.status}, body: ${s.body || 'null'} };`); break;
          case 'break': add('break;'); break;
          case 'continue': add('continue;'); break;
          case 'assign': add(`${s.name} = ${s.value || 'undefined'};`); break;
          case 'log': add(`console.${['debug', 'info', 'warn', 'error'].includes(s.level) ? s.level : 'log'}(${q(s.msg)});`); break;
          case 'delay': add(`await new Promise((resolve) => setTimeout(resolve, ${s.ms}));`); break;
          case 'call': add(`${isAsync(s.name) ? 'await ' : ''}${ident(s.name)}(${s.args});`); break;
          case 'if':
            add(`if (${s.cond}) {`); sub(s.then);
            if (s.else.length) { add('} else {'); sub(s.else); }
            add('}');
            break;
          case 'while': add(`while (${s.cond}) {`); sub(s.body); add('}'); break;
          case 'foreach': add(`for (const ${ident(s.item, 'item')} of ${s.coll}) {`); sub(s.body); add('}'); break;
          case 'switch':
            add(`switch (${s.expr}) {`);
            for (const c of s.cases) {
              add(`  case ${q(c.label)}: {`); stmts(c.body, d + 2, out);
              if (!endsFlow(c.body)) add('    break;');
              add('  }');
            }
            if (s.def.length) { add('  default: {'); stmts(s.def, d + 2, out); add('  }'); }
            add('}');
            break;
          case 'try':
            add('try {'); sub(s.body);
            if (s.catchBody) { add(`} catch (${s.err}) {`); sub(s.catchBody); }
            if (s.finallyBody) { add('} finally {'); sub(s.finallyBody); }
            if (!s.catchBody && !s.finallyBody) { add(`} catch (${s.err}) {`); add('  throw err;'); }
            add('}');
            break;
          case 'parallel':
            add('await Promise.all([');
            for (const b of s.branches) { add('  (async () => {'); stmts(b, d + 2, out); add('  })(),'); }
            add(']);');
            break;
          case 'when': add(`// when ${s.label}`); add('{'); sub(s.body); add('}'); break;
          default: break;
        }
      }
    }
    const lines = ['// Generated by GRIDCoder. A skeleton: fill in each TODO.', ''];
    prog.fns.forEach((f, i) => {
      if (i) lines.push('');
      if (f.root && f.startKind) lines.push(`// entry point (${f.startKind})`);
      else if (!f.root) lines.push(`// subflow: ${f.flowName}`);
      const params = f.params.map((p) => ident(p) + any).join(', ');
      lines.push(`${f.info.async ? 'async ' : ''}function ${ident(f.name)}(${params})${ts ? (f.info.async ? ': Promise<any>' : ': any') : ''} {`);
      if (f.info.assigned.size) lines.push(`  let ${[...f.info.assigned].map((v) => v + any).join(', ')};`);
      if (!f.body.length) lines.push('  // TODO: this flow has no connected steps');
      else stmts(f.body, 1, lines);
      lines.push('}');
      if (f.rest.length) { lines.push('// Not connected to the flow:'); for (const r of f.rest) lines.push(`//   - ${r}`); }
    });
    for (const s of prog.stubs) { lines.push('', `function ${ident(s)}(...args${any}[])${ts ? ': any' : ''} {`, '  // TODO: implement (called from a "Subflow / Call Function" node, no flow with this name)', '}'); }
    if (!prog.fns.length || prog.fns.every((f) => !f.body.length && !f.rest.length)) lines.push('', '// (empty diagram)');
    return lines.join('\n') + '\n';
  };
  return printer;
}

function pyExpr(src) {
  const s = String(src || '');
  if (!s) return s;
  return s.split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/).map((part, i) => (i % 2 ? part : part
    .replace(/!==/g, '!=').replace(/===/g, '==')
    .replace(/&&/g, ' and ').replace(/\|\|/g, ' or ')
    .replace(/!(?!=)/g, 'not ')
    .replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\b(null|undefined)\b/g, 'None')
    .replace(/\bnew\s+Error\s*\(/g, 'Exception(').replace(/\bnew\s+(\w+)\s*\(/g, '$1(')
    .replace(/\s{2,}/g, ' '))).join('');
}

function pythonPrinter(prog) {
  const isAsync = (name) => prog.byName.get(String(name).toLowerCase())?.info.async;
  const q = JSON.stringify;
  let n = 0;
  const imports = new Set();
  function stmts(list, d, out) {
    const pad = '    '.repeat(d);
    const add = (s) => out.push(pad + s);
    const sub = (b) => { if (!b.length) out.push(pad + '    pass'); else stmts(b, d + 1, out); };
    if (!list.length) { add('pass'); return; }
    for (const s of list) {
      switch (s.t) {
        case 'comment': add(`# ${s.text}`); break;
        case 'todo': add(`# TODO: ${s.text}`); break;
        case 'return': add(s.expr ? `return ${pyExpr(s.expr)}` : 'return'); break;
        case 'throw': add(`raise ${pyExpr(s.expr) || 'Exception("TODO")'}`); break;
        case 'respond': add(`return {"status": ${s.status}, "body": ${pyExpr(s.body) || 'None'}}`); break;
        case 'break': add('break'); break;
        case 'continue': add('continue'); break;
        case 'assign': add(`${snake(s.name)} = ${pyExpr(s.value) || 'None'}`); break;
        case 'log': imports.add('logging'); add(`logging.${{ warn: 'warning' }[s.level] || (['debug', 'info', 'error'].includes(s.level) ? s.level : 'info')}(${q(s.msg)})`); break;
        case 'delay': imports.add('asyncio'); add(`await asyncio.sleep(${s.ms / 1000})`); break;
        case 'call': add(`${isAsync(s.name) ? 'await ' : ''}${snake(s.name)}(${pyExpr(s.args)})`); break;
        case 'if':
          add(`if ${pyExpr(s.cond)}:`); sub(s.then);
          if (s.else.length) { add('else:'); sub(s.else); }
          break;
        case 'while': add(`while ${pyExpr(s.cond)}:`); sub(s.body); break;
        case 'foreach': add(`for ${snake(s.item)} in ${pyExpr(s.coll)}:`); sub(s.body); break;
        case 'switch':
          s.cases.forEach((c, i) => { add(`${i ? 'elif' : 'if'} ${pyExpr(s.expr)} == ${q(c.label)}:`); sub(c.body); });
          if (!s.cases.length) stmts(s.def, d, out);
          else if (s.def.length) { add('else:'); sub(s.def); }
          break;
        case 'try':
          add('try:'); sub(s.body);
          if (s.catchBody) { add(`except Exception as ${s.err}:`); sub(s.catchBody); }
          if (s.finallyBody) { add('finally:'); sub(s.finallyBody); }
          if (!s.catchBody && !s.finallyBody) { add(`except Exception as ${s.err}:`); add('    raise'); }
          break;
        case 'parallel': {
          imports.add('asyncio');
          const names = s.branches.map(() => `_branch_${++n}`);
          s.branches.forEach((b, i) => { add(`async def ${names[i]}():`); stmts(b, d + 1, out); });
          add(`await asyncio.gather(${names.map((x) => x + '()').join(', ')})`);
          break;
        }
        case 'when': add(`if True:  # when ${s.label}`); sub(s.body); break;
        default: break;
      }
    }
    // a block holding only comments is not valid Python
    if (list.every((s) => s.t === 'comment' || s.t === 'todo')) add('pass');
  }
  const body = [];
  prog.fns.forEach((f, i) => {
    if (i) body.push('', '');
    if (f.root && f.startKind) body.push(`# entry point (${f.startKind})`);
    else if (!f.root) body.push(`# subflow: ${f.flowName}`);
    body.push(`${f.info.async ? 'async ' : ''}def ${snake(f.name)}(${f.params.map(snake).join(', ')}):`);
    if (!f.body.length) body.push('    # TODO: this flow has no connected steps', '    pass');
    else stmts(f.body, 1, body);
    if (f.rest.length) { body.push('# Not connected to the flow:'); for (const r of f.rest) body.push(`#   - ${r}`); }
  });
  for (const s of prog.stubs) body.push('', '', `def ${snake(s)}(*args):`, '    # TODO: implement (called from a "Subflow / Call Function" node, no flow with this name)', '    pass');
  if (!prog.fns.length || prog.fns.every((f) => !f.body.length && !f.rest.length)) body.push('', '# (empty diagram)');
  const head = ['# Generated by GRIDCoder. A skeleton: fill in each TODO.', ...[...imports].sort().map((m) => `import ${m}`), '', ''];
  return head.join('\n') + body.join('\n') + '\n';
}

/** Generate source for the document. opts: { scope: 'all' | 'current' } */
export function generateCode(lang, { scope = 'all' } = {}) {
  const prog = buildProgram(scope);
  if (lang === 'py') return pythonPrinter(prog);
  return braceLang(lang === 'ts')(prog);
}
