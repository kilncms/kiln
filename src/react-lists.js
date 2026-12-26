/**
 * Lists of a React app that stand in a file of their own and are shown by one
 * or several components: `export const services = [{ title: "…" }]` in
 * src/data/services.ts, imported by a page with all of them and by a page for
 * each one. The reader of one component (react-firstpass.js) follows a list
 * through the file it stands in; this one follows it out of that file, into
 * every file that imports it, and says which of its strings can be moved and
 * which elements show them.
 *
 *   appFiles(files)          the app's files, opened as they are asked for
 *   sharedLists(files, …)    what can be taken, as plain data (see there)
 *   prunedLists(plan, …)     the same without a file that could not be changed
 *   leadsHome(…)             the check: does a mark name the very words its
 *                            element shows, in the file they stand in?
 *
 * The rule is that of the reader: a string is taken when every use of it, in
 * every file, is known, at least one is an element whose whole content it is,
 * and no other use decides anything. A use that is not one of those below
 * spoils the string, or the whole item that was handed on:
 *   - `.map`, `.filter`, `.find`, `.slice`, a copy that is sorted, `list[n]`,
 *     `list[key]`; a const, a pattern, `x ?? y`, `a ? x : y`, useMemo, useState;
 *   - a function of the app that answers with it, and every call of that
 *     function; a component of the app that is given it; what a TanStack
 *     route's loader answers with, and Route.useLoaderData();
 *   - whether there is one (`!x`, `x === y`);
 *   - the page's own title and description, and its data for search engines (a
 *     script of type application/ld+json), which say the words and nothing else.
 * What an async function answers with is the thing only once it is awaited.
 *
 * Which item an element shows is known in one of three ways, and the mark
 * says it: the map's own index; `services.indexOf(service)` for an item that
 * was looked up or filtered; `services.findIndex((k) => k.slug === service.slug)`
 * for a copy of one, as a loader hands it on, or a page Next.js draws on the
 * server to a part of it that runs in the browser. The last two are right for
 * whatever stands there: an item that is not of the list has the place -1,
 * which no words file has. Where none of the three can be written, the words
 * are shown without a mark, and an edit made elsewhere changes them too.
 */

import {
  ATTRS_ATTR, INSIDE_ATTR, SOURCE_ATTR, WORDS_NAME, addressOf, ask, attrNamed, bare, fits, give, holdsPicture, heldPlace, holdsString, importOf, isCall, isFn, isMember, isString,
  items, kindOf, movable, nameOf, open, placeKey, pointerFor, skippedPath, spoil, stringOf, typeGiven, under, use, wordsImportOf, wordsPlace,
} from './react-firstpass.js';

const NAME = /^[A-Za-z_$][\w$]*$/;
const MODULE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const TRIES = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts'];
/** Files a tool runs by itself, outside the app's build: what they import has to stay as it is, and what that imports. A plain Node does not read a .json file the way the app's build does. */
const RUN_ALONE = /\.config\.[a-z]+$|^(?:scripts?|tools?|bin|tasks|server|api|functions|supabase|convex|netlify|workers?|cypress|e2e|playwright)\//;
/** The files of its own that Next.js looks for beside the app's folders. */
const NEXT_OWN = /^(?:middleware|proxy|instrumentation(?:-client)?)\.[jt]s$/;
const GENERATED = /routeTree\.gen\.[jt]s$/;
// The path an import names. There may be a note before it (`import(/* webpackChunkName: "x" */ "../data")`), and one that is called may be put together while the app runs.
const GAP = '(?:\\s|/\\*(?:[^*]|\\*(?!/)){0,400}\\*/|//[^\\n]*\\n)*';
const NAMED = new RegExp(`\\b(?:from|import)${GAP}(["'])([^"'\\n]+)\\1`, 'g');
const CALLED = new RegExp(`\\b(?:import|require)${GAP}\\(${GAP}(["'\`])([^"'\`\\n]+)\\1${GAP}(\\+|\\.concat\\b)?`, 'g');
const MOST_USES = 6000;               // of one list: more than this is not followed

// ── The app's files ──────────────────────────────────────────────────────────

/**
 * The files of an app, opened as they are asked for and closed again (the trees
 * of a large app do not fit beside each other). `open(path)` answers what the
 * reader's `open` does, with `app` in it, or null; `resolve(from, path)` the
 * file an import in `path` names, or null; `importers(path)` who imports it.
 */
export function appFiles(files, { base = '', paths = null } = {}) {
  const root = base ? `${base}/` : '';
  const by = new Map((files || []).filter(x => typeof x?.text === 'string' && MODULE.test(x.path)).map(x => [x.path, x.text]));
  const now = new Map();
  let size = 0;
  const at = (full) => {
    if (!full) return null;
    if (by.has(full)) return full;
    const bareName = full.replace(MODULE, '');
    for (const x of TRIES) if (by.has(bareName + x)) return bareName + x;
    for (const x of TRIES) if (by.has(full + x)) return full + x;
    for (const x of TRIES) if (by.has(`${full}/index${x}`)) return `${full}/index${x}`;
    return null;
  };
  const joined = (from, path) => {
    const segs = path.split('/').slice(0, -1);
    for (const s of from.split('/')) { if (s === '..') { if (!segs.length) return null; segs.pop(); } else if (s !== '.' && s) segs.push(s); }
    return segs.join('/');
  };
  const app = {
    by, root, paths: paths && new Set(paths),
    resolve(from, path) {
      if (/^[@~]\//.test(from)) return [`${root}src/`, root, `${root}app/`].map(p => at(p + from.slice(2))).find(Boolean) || null;
      if (/^\.\.?(?:\/|$)/.test(from)) return at(joined(from, path));
      if (/^\/?src\//.test(from)) return at(root + from.replace(/^\//, ''));
      return at(root + from);
    },
    open(path) {
      if (now.has(path)) { const f = now.get(path); now.delete(path); now.set(path, f); return f; }
      if (!by.has(path)) return null;
      let f = null;
      try { f = open(by.get(path), path); f.app = app; } catch { f = null; }
      now.set(path, f);
      size += by.get(path).length;
      for (const p of now.keys()) { if (size < 500000 || p === path) break; now.delete(p); size -= by.get(p).length; }
      return f;
    },
    importers(path) { return (seen ||= look()).importers.get(path) || new Set(); },
    /** Why a file's lists cannot be followed whoever asks: something names it in a way that cannot be told, or takes it into a file this does not read. */
    unsure(path) {
      const { odd, globs, blind } = (seen ||= look()), segs = path.replace(MODULE, '').split('/'), last = segs.pop();
      return blind.has(path) || odd.has(last === 'index' ? segs.pop() : last) || globs.some(g => path.startsWith(g));
    },
    /** Is a file read by one a tool runs by itself, through as many others as it takes, or named in one (which may read it as a text)? */
    alone(path) {
      const { importers, tools, alone } = (seen ||= look());
      if (alone.has(path)) return alone.get(path);
      const all = new Set([path]), name = path.split('/').pop();
      let yes = tools.some(p => by.get(p).includes(name));
      for (const p of yes ? [] : all) for (const q of importers.get(p) || []) if (tools.includes(q)) yes = true; else if (!asksAnything(q)) all.add(q);
      alone.set(path, yes);
      return yes;
    },
    get loadersElsewhere() { return (seen ||= look()).loaders; },
    /** Next.js: a part with "use client" is given copies by a page that has none. */
    get next() { return (seen ||= look()).next; },
  };
  let seen = null;
  function look() {
    const importers = new Map(), odd = new Set(), globs = [], blind = new Set();
    let loaders = false, installed = null, scripts = '';
    try { const p = JSON.parse(files.find(x => x.path === `${root}package.json`).text); installed = new Set(Object.keys({ ...p.dependencies, ...p.devDependencies })); scripts = Object.values(p.scripts || {}).join(' '); } catch { /* then every short name counts */ }
    /** The folders a path begins with that is put together while the app runs, or stands for many files. */
    const begins = (start, path) => (!start ? [''] : start.startsWith('/') ? [root + start.slice(1)] : /^[@~]\//.test(start) ? ['src/', '', 'app/'].map(x => root + x + start.slice(2)) : [joined(start.replace(/[^/]*$/, ''), path) ?? '']);
    /** One path a file imports; `unread`: that file is none this follows. */
    const one = (said, path, unread) => {
      const [from, query] = said.split('?'), to = app.resolve(from, path);
      if (to && (unread || query !== undefined)) blind.add(to);
      else if (to) { if (!importers.has(to)) importers.set(to, new Set()); importers.get(to).add(path); }
      else if (!/^(?:\.|node:)/.test(from) && !installed?.has(from.split('/').slice(0, from[0] === '@' ? 2 : 1).join('/'))) odd.add(from.replace(MODULE, '').split('/').pop().replace(/^[@#$~]+/, ''));    // a short name of the app's own for a file or a folder, maybe
    };
    const imports = (path, text, unread = false) => {
      for (const m of text.matchAll(NAMED)) one(m[2], path, unread);
      for (const m of text.matchAll(CALLED)) { const cut = m[2].indexOf('${'); if (m[3] || cut >= 0) globs.push(...begins(cut < 0 ? m[2] : m[2].slice(0, cut), path)); else one(m[2], path, unread); }
    };
    for (const x of files || []) if (typeof x?.text === 'string' && /\.mdx$/.test(x.path)) imports(x.path, x.text, true);
    for (const [path, text] of by) {
      if (GENERATED.test(path)) continue;
      // What a loader answered with, read by another way than its own route's.
      loaders ||= /\buseLoaderData\s*\(\s*\{/.test(text) || (/\bgetRouteApi\b/.test(text) && /\buseLoaderData\b/.test(text)) || (/\b(?:useMatch(?:es)?|useRouterState|\.matches)\b/.test(text) && /\bloaderData\b/.test(text));
      imports(path, text);
      for (const m of text.matchAll(/(?:\.glob(?:Eager)?\s*(?:<[^>(]*>)?|require\.context)\s*\(\s*(\[[^\]]*\]|["'`][^"'`]*["'`])/g)) for (const [, , said] of m[1].matchAll(/(["'`])([^"'`]*)\1/g)) {
        globs.push(...begins(said.replace(/^!/, '').split('*')[0], path));
      }
    }
    // Run by themselves: by their folder, by a script of package.json, or a file nobody imports beside the app's own folders. A component is drawn by the app, wherever it stands.
    const ran = new Set([...scripts.matchAll(/[\w@./-]+/g)].flatMap(([w]) => { const p = joined(w, `${root}package.json`); return p ? ['', ...TRIES].map(x => p + x) : []; }));
    const has = (dir) => [...by.keys()].some(p => p.startsWith(root + dir)), inSrc = has('src/') && !has('app/') && !has('pages/');
    const tools = [...by.keys()].filter(p => {
      const own = p.slice(root.length);
      if (asksAnything(p)) return false;
      if (RUN_ALONE.test(own)) return true;
      return !/x$/.test(p) && (ran.has(p) || by.get(p).startsWith('#!') || (!importers.has(p) && !NEXT_OWN.test(own) && (inSrc ? !own.startsWith('src/') : !own.includes('/'))));
    });
    return { importers, odd, globs, blind, loaders, tools, alone: new Map(), next: !installed || installed.has('next') };
  }
  return app;
}

/** A test asks what it likes. */
const asksAnything = (path) => ['test', 'story'].includes(skippedPath(path.replace(MODULE, '.tsx')));

/** Where a name is made that a file hands out: { f, value (its code), id }, through as many files as it takes; null when it cannot be told. */
function exportedAs(app, path, name, depth = 0) {
  const f = path && depth < 8 ? app.open(path) : null;
  if (!f) return null;
  const local = (id) => {
    const b = f.resolve(id.name, f.program);
    if (!b || b === 'murky') return null;
    if (b.kind === 'import') { const from = importOf(f, id.name, f.program); return from.name === '*' ? null : exportedAs(app, app.resolve(from.from, path), from.name, depth + 1); }
    const over = f.up.get(b.node);
    return b.kind === 'function' ? { f, value: over, id: b.node } : over.type === 'VariableDeclarator' && b.kind === 'const' ? { f, value: over.init, id: b.node } : null;
  };
  const stars = [];
  for (const s of f.program.body) {
    if (s.type === 'ExportDefaultDeclaration' && name === 'default') return s.declaration.type === 'Identifier' ? local(s.declaration) : { f, value: s.declaration, id: s.declaration.id || null };
    if (s.type === 'ExportAllDeclaration') { stars.push(s.source.value); continue; }
    if (s.type !== 'ExportNamedDeclaration') continue;
    if (s.declaration?.type === 'FunctionDeclaration' && s.declaration.id.name === name) return { f, value: s.declaration, id: s.declaration.id };
    if (s.declaration?.type === 'VariableDeclaration') { const d = s.declaration.declarations.find(x => x.id.name === name); if (d) return s.declaration.kind === 'const' ? { f, value: d.init, id: d.id } : null; }
    for (const x of s.specifiers || []) {
      if (x.type !== 'ExportSpecifier' || (x.exported.name ?? x.exported.value) !== name) continue;
      return s.source ? exportedAs(app, app.resolve(s.source.value, path), x.local.name ?? x.local.value, depth + 1) : local(x.local);
    }
  }
  for (const from of name === 'default' ? [] : stars) { const got = exportedAs(app, app.resolve(from, path), name, depth + 1); if (got) return got; }
  return null;
}

/** A type a file imports: { f, node }, or null. */
export function typeElsewhere(f, name) {
  const from = importOf(f, name, f.program);
  let path = from && f.app.resolve(from.from, f.path), called = from?.name;
  for (let i = 0; path && i < 5; i++) {
    const g = f.app.open(path), own = g?.types.get(called);
    if (own) return own.length === 1 ? { f: g, node: own[0] } : null;
    const s = g?.program.body.find(x => x.type === 'ExportNamedDeclaration' && x.source && x.specifiers.some(y => (y.exported.name ?? y.exported.value) === called));
    if (!s) return null;
    called = s.specifiers.find(y => (y.exported.name ?? y.exported.value) === called).local.name;
    path = f.app.resolve(s.source.value, path);
  }
  return null;
}

/** The function a name stands for, in this file or the one it comes from: { f, fn }, or null. */
function functionCalled(f, name, at) {
  const b = f.resolve(name, at);
  if (!b || b === 'murky') return null;
  let g = f, value = null;
  if (b.kind === 'import') { const from = importOf(f, name, at), got = from.name === '*' ? null : exportedAs(f.app, f.app.resolve(from.from, f.path), from.name); if (!got) return null; g = got.f; value = got.value; }
  else value = b.kind === 'function' ? f.up.get(b.node) : b.kind === 'const' && f.up.get(b.node).type === 'VariableDeclarator' ? f.up.get(b.node).init : null;
  while (isCall(value) && /^(?:React\.)?(?:memo|forwardRef|observer)$/.test(g.text.slice(value.callee.start, value.callee.end))) value = value.arguments[0];
  if (value?.type === 'Identifier' && value !== b.node) return functionCalled(g, value.name, value);
  return value && isFn(value) ? { f: g, fn: value } : null;
}

// ── Where a followed thing goes ──────────────────────────────────────────────

const optsIn = (opts, f) => (opts.path === f.path ? opts : { ...opts, path: f.path });
const textOf = (f, n) => f.text.slice(n.start, n.end);
const nothing = (n) => n?.type === 'NullLiteral' || (n?.type === 'Identifier' && n.name === 'undefined') || (n?.type === 'ArrayExpression' && !n.elements.length) || (n?.type === 'ObjectExpression' && !n.properties.length);
/** Said of a spoiled place, for whoever asks why. */
export const standsFor = (root, at) => (at && typeof at === 'object' && root.now ? `${root.now.path}:${root.now.lineOf(at.start)}: ${textOf(root.now, at).replace(/\s+/g, ' ').slice(0, 90)}` : at || 'unknown');

/** `services`, `service.faqs`: code that says the same thing wherever its first name does: { code, refs }, or null. */
function plainWay(f, n) {
  let top = n;
  while (top?.type === 'MemberExpression' && !top.computed) top = top.object;
  if (top?.type !== 'Identifier') return null;
  const b = f.resolve(top.name, top);
  return b && b !== 'murky' && (b.kind === 'import' || f.steady(b)) ? { code: textOf(f, n), refs: [{ name: top.name, binding: b }] } : null;
}

/** The items of an array whose order is no longer the written one, or of which only some are left. */
export function pickItems(cur) {
  const values = [];
  for (const v of cur.values) v.node.elements.forEach((e, i) => values.push({ node: bare(e), at: [...v.at, i] }));
  return { root: cur.root, steps: [...cur.steps, { index: { pick: true, list: cur.loose.list, item: null, of: cur.values, at: placeKey(cur), copied: cur.copy } }], values, missing: 0, copy: cur.copy, typed: cur.typed };
}
const listAt = (f, node, cur) => ({ ...plainWay(f, node), whole: !cur.steps.length });
const loosely = (f, node, cur) => (cur.loose ? cur : { ...cur, loose: { list: listAt(f, node, cur) } });
/** A thing that goes where its map's index is not known, or that is one of two: the item says itself which it is. */
function onItsOwn(cur) {
  const last = cur.steps[cur.steps.length - 1];
  if (cur.loose || !last || last.key !== undefined || last.index?.pick || last.index?.dictionary) return cur;
  const steps = cur.steps.slice(0, -1), { up } = cur.root.f, of = new Map();
  for (const v of cur.values) { let n = up.get(v.node); while (/^TS/.test(n.type)) n = up.get(n); of.set(n, { node: n, at: v.at.slice(0, -1) }); }
  return { ...cur, steps: [...steps, { index: { pick: true, list: { whole: cur.steps.length === 1 }, item: null, of: [...of.values()], at: placeKey({ steps }), copied: cur.copy } }] };
}
/** The same handed on as a copy: the list does not hold that very item, only one that says the same. */
const copied = (cur) => ({ ...cur, copy: true, steps: cur.steps.map(s => (s.index?.pick ? { index: { ...s.index, copy: true } } : s)) });
const says = (all, what) => (all || []).some(d => d.value.value === what);
const inBrowser = (f) => says(f.program.directives, 'use client');
/** The one of an object whose key the code works out: `projects[key]`. */
function oneOf(cur, f, key) {
  const values = [];
  for (const v of cur.values) for (const p of v.node.properties) if (p.type === 'ObjectProperty') values.push({ node: bare(p.value), at: [...v.at, p.key.name ?? p.key.value] });
  const way = plainWay(f, key);
  return { ...cur, steps: [...cur.steps, { index: { dictionary: true, name: way?.code, refs: way?.refs } }], values, missing: 0 };
}

const wayKey = (cur) => cur.steps.map(s => (s.key !== undefined ? s.key : s.n !== undefined ? `#${s.n}` : s.index.fn ? `fn${s.index.fn.start}` : `${s.index.name || s.index.list?.code || '*'}@${(s.index.item?.binding || s.index.binding)?.node.start ?? ''}`)).join('/');
/** Was this use looked at before, for the same thing? A list that goes round in circles ends here. */
export function wentElsewhere(f, cur, node) {
  const { root } = cur, key = `${f.path}:${node.type}:${node.start}:${node.end}:${cur.part ? 1 : 0}${cur.loose ? 1 : 0}${cur.copy ? 1 : 0}${cur.promised ? 1 : 0}:${wayKey(cur)}`;
  root.now = f;
  if (root.seen.has(key)) return true;
  if (root.seen.size > MOST_USES) { spoil({ ...cur, steps: [], values: [] }, 'uses'); return true; }
  root.seen.add(key);
  return false;
}

/** Every use of a name, in its own file and in every file that imports it. `visit(f, opts, node)` for each. */
function everywhere(f, opts, id, cur, visit) {
  const b = f.bindingAt(id), uses = b && !b.murky ? f.usesOf(b) : null;
  if (!uses) return spoil(cur, id);
  for (const u of uses) {
    const over = f.up.get(u);
    if (over.type === 'ExportSpecifier') outside(f, opts, over.exported.name ?? over.exported.value, cur, visit);
    else if (over.type === 'ExportDefaultDeclaration') outside(f, opts, 'default', cur, visit);
    else visit(f, opts, u);
  }
  let from = id, over = f.up.get(id);
  while (/Pattern$/.test(over.type) || (over.type === 'ObjectProperty' && /Pattern$/.test(f.up.get(over).type))) { from = over; over = f.up.get(over); }
  if (over.type === 'VariableDeclarator') { from = over; over = f.up.get(over); } else if (over.id !== from) return;      // an argument of a function, not the function
  if (f.up.get(over)?.type === 'ExportNamedDeclaration') outside(f, opts, id.name, cur, visit);
  else if (f.up.get(over)?.type === 'ExportDefaultDeclaration' || over.type === 'ExportDefaultDeclaration') outside(f, opts, 'default', cur, visit);
}

/** The same for a name a file hands out. */
function outside(f, opts, name, cur, visit) {
  const { app, path } = f, { root } = cur;
  if (!app || app.unsure(path)) return spoil(cur, 'import');
  const own = !cur.steps.length && f === root.f;
  if (app.alone(path)) return spoil(cur, 'alone');
  const from = [...app.importers(path)].filter(p => !asksAnything(p));
  for (const p of from) {
    const g = app.open(p);
    if (!g) return spoil(cur, 'unread');
    root.now = g;
    if (g.asked.some(c => !isString(c.arguments[0]) || (app.resolve(stringOf(c.arguments[0]), p) === path && !(name !== 'default' && isLazy(g, c))))) return spoil(cur, 'import');
    for (const s of g.program.body) {
      if (!s.source || app.resolve(s.source.value, p) !== path) continue;
      if (s.type === 'ExportAllDeclaration') { if (s.exported) spoil(cur, s); else if (name !== 'default') again(g, name); continue; }
      for (const x of s.specifiers) {
        if (s.type === 'ExportNamedDeclaration') { if (x.type !== 'ExportSpecifier') spoil(cur, s); else if ((x.local.name ?? x.local.value) === name) again(g, x.exported.name ?? x.exported.value); continue; }
        if (x.type === 'ImportNamespaceSpecifier') {
          for (const u of g.usesOf(g.bindingAt(x.local)) || [null]) {
            const m = u && g.up.get(u);
            if (!m || !(isMember(m) && m.object === u && !m.computed)) { if (m?.type !== 'TSTypeQuery') return spoil(cur, m || s); } else if (m.property.name === name) visit(g, optsIn(opts, g), m);
          }
          continue;
        }
        if ((x.type === 'ImportDefaultSpecifier' ? 'default' : x.imported.name ?? x.imported.value) !== name) continue;
        if (own) root.named.set(p, x.local.name);
        everywhere(g, optsIn(opts, g), x.local, cur, visit);
      }
    }
  }
  function again(g, as) {
    const key = `out:${g.path}#${as}:${wayKey(cur)}`;
    if (root.seen.has(key)) return;
    root.seen.add(key);
    outside(g, opts, as, cur, visit);
  }
}
/** `lazy(() => import("./Page"))` takes the file's default export and nothing else of it. */
function isLazy(f, call) {
  const fn = f.up.get(call), over = f.up.get(fn);
  return isFn(fn) && isCall(over) && over.arguments[0] === fn && /^(?:React\.)?(?:lazy|dynamic|lazyRouteComponent)$/.test(textOf(f, over.callee));
}

/** A name that now stands for the thing. */
export function leaves(f, opts, id, cur) {
  const last = cur.steps[cur.steps.length - 1], b = f.bindingAt(id);
  if (last?.index?.pick && !cur.loose) {
    const item = b ? { name: id.name, binding: b } : null;
    // A type written at the name may be wider than what the list holds, and then `list.indexOf(name)` is refused.
    const typed = cur.typed || !!id.typeAnnotation;
    cur = { ...cur, steps: [...cur.steps.slice(0, -1), { index: { ...last.index, item, typed } }] };
  }
  everywhere(f, opts, id, cur, (g, o, u) => use(g, o, u, cur));
}

/** What an object holds under `keys`, where the object is given to a pattern or a name. */
function heldBy(f, opts, id, keys, cur) {
  if (id.type === 'AssignmentPattern') id = id.left;
  if (!keys.length) return give(f, opts, id, cur);
  if (id.type === 'Identifier') {
    const b = f.bindingAt(id), uses = b && !b.murky ? f.usesOf(b) : null;
    if (!uses) return spoil(cur, id);
    for (const u of uses) held(f, opts, u, keys, cur);
    return;
  }
  if (id.type !== 'ObjectPattern' || id.properties.some(p => p.type !== 'RestElement' && p.computed)) return spoil(cur, id);
  const p = id.properties.find(x => x.type !== 'RestElement' && (x.key.name ?? x.key.value) === keys[0]);
  if (p) heldBy(f, opts, p.value, keys.slice(1), cur);
  else if (id.properties.some(x => x.type === 'RestElement')) spoil(cur, id);
}
/** The same for one use of such an object. */
function held(f, opts, node, keys, cur) {
  if (!keys.length) return use(f, opts, node, cur);
  cur.root.now = f;
  let over = f.up.get(node);
  while (over.type === 'TSNonNullExpression' || over.type === 'AwaitExpression') { node = over; over = f.up.get(over); }
  if (over.type === 'VariableDeclarator' && over.init === node && f.up.get(over).kind === 'const') return heldBy(f, opts, over.id, keys, cur);
  if (isMember(over) && over.object === node) {
    const key = !over.computed ? over.property.name : isString(over.property) ? stringOf(over.property) : null;
    if (key === null) return spoil(cur, over);
    return key === keys[0] ? held(f, opts, over, keys.slice(1), cur) : undefined;
  }
  if (onlyAsked(node, over) || over.type === 'TSTypeQuery' || over.type === 'ExpressionStatement') return;
  if ((over.type === 'LogicalExpression' && (over.right === node || nothing(over.right))) || (over.type === 'ConditionalExpression' && over.test !== node)) return held(f, opts, over, keys, cur);
  spoil(cur, over);
}

/** Is it only asked whether there is one, or whether it is this one? */
const onlyAsked = (node, over) => (over.type === 'UnaryExpression' && over.operator === '!')
  || (over.type === 'BinaryExpression' && /^[!=]==?$/.test(over.operator))
  || ((over.type === 'ConditionalExpression' || over.type === 'IfStatement') && over.test === node)
  || (over.type === 'LogicalExpression' && over.operator === '&&' && over.left === node);
/** `useEffect(() => …, [services])`: a change of it runs something again, and nothing changes here. */
const inDeps = (f, node, over) => { const call = over.type === 'ArrayExpression' ? f.up.get(over) : null; return isCall(call) && call.arguments[1] === over && /^(?:React\.)?use[A-Z]\w*$/.test(textOf(f, call.callee)); };

/** The property of a TanStack route's options a function is, `loader` for one: { key, options, route }, or null. */
function routeOption(f, fn) {
  const p = fn.type === 'ObjectMethod' ? fn : f.up.get(fn);
  if (p !== fn && !(p?.type === 'ObjectProperty' && p.value === fn)) return null;
  const options = f.up.get(p), call = f.up.get(options);
  if (options?.type !== 'ObjectExpression' || !isCall(call) || call.arguments[0] !== options) return null;
  const maker = isCall(call.callee) ? call.callee.callee : call.callee;
  if (maker.type !== 'Identifier' || !/^create\w*Route\w*$/.test(maker.name)) return null;
  const d = f.up.get(call);
  return { key: p.key.name ?? p.key.value, options, route: d?.type === 'VariableDeclarator' && d.id.type === 'Identifier' ? d.id : null };
}

/** What a route's loader answers with: its page asks for it with Route.useLoaderData(), and its `head` is given it. A copy, by the time the page has it. */
function toPage(f, opts, fn, key, cur) {
  const at = routeOption(f, fn);
  if (at?.key !== 'loader' || !at.route || f.app.loadersElsewhere) return false;
  const next = { ...copied(cur), promised: false }, keys = key === null ? [] : [key];      // what it answers with is awaited for the page
  if (fn.returnType) fits(f, fn.returnType, cur, keys);
  for (const p of at.options.properties) {
    const g = p.type === 'ObjectMethod' ? p : p.type === 'ObjectProperty' && isFn(p.value) ? p.value : null;
    if (g && g !== fn && g.params[0]) heldBy(f, opts, g.params[0], ['loaderData', ...keys], next);
  }
  everywhere(f, opts, at.route, cur, (g, o, u) => {
    if (GENERATED.test(g.path)) return;
    const m = g.up.get(u), call = g.up.get(m);
    if (g !== f || !isMember(m) || m.computed) { if (m.type !== 'TSTypeQuery') spoil(cur, m); return; }
    if (m.property.name !== 'useLoaderData') return;
    if (!isCall(call) || call.callee !== m || call.arguments.length) return spoil(cur, m);
    held(g, o, call, keys, next);
  });
  return true;
}

/** What a function answers with goes to whoever calls it, by way of a promise when it is async. */
function answered(f, opts, fn, cur) {
  const over = f.up.get(fn);
  if (fn.async) cur = { ...cur, promised: true };
  if (isCall(over) && over.arguments[0] === fn) {
    if (!/^(?:React\.)?useMemo$/.test(textOf(f, over.callee))) return false;
    for (const type of [fn.returnType, typeGiven(over)]) if (type) fits(f, type, cur);
    use(f, opts, over, cur);
    return true;
  }
  if (toPage(f, opts, fn, null, cur)) return true;
  const id = fn.type === 'FunctionDeclaration' ? fn.id : over?.type === 'VariableDeclarator' && over.init === fn && f.up.get(over).kind === 'const' ? over.id : null;
  if (id?.type !== 'Identifier' || fn.generator || /^[A-Z][a-z]/.test(id.name)) return false;
  // A type at the name says it for the function: `const get: () => Service = () => …`.
  if (fn.returnType || id.typeAnnotation) fits(f, id.typeAnnotation ? null : fn.returnType, cur);
  const own = onItsOwn({ ...cur, typed: cur.typed || !!fn.returnType }), next = says([...f.program.directives, ...(fn.body.directives || [])], 'use server') ? copied(own) : own;
  everywhere(f, opts, id, cur, (g, o, u) => {
    const call = g.up.get(u);
    if (isCall(call) && call.callee === u) use(g, o, call, next); else if (call.type !== 'TSTypeQuery' && !inDeps(g, u, call)) spoil(cur, call);
  });
  return true;
}

/** An argument of a function of the app is given it, under these names; the type written there has to take any string. */
function given(to, opts, at, keys, cur) {
  const id = to.fn.params[at];
  fits(to.f, (id.type === 'AssignmentPattern' ? id.left : id).typeAnnotation, cur, keys);
  heldBy(to.f, optsIn(opts, to.f), id, keys, cur);
}

/** Given to a component of the app under a name of its own. */
function toPart(f, opts, el, name, cur) {
  const n = el.openingElement.name, to = n.type === 'JSXIdentifier' && /^[A-Z]/.test(n.name) ? functionCalled(f, n.name, el) : null;
  if (!to || name === 'children' || name === 'ref' || name === 'key') return false;
  const next = { ...onItsOwn(cur), typed: true };
  if (to.fn.params[0]) given(to, opts, 0, [name], f.app.next && inBrowser(to.f) && !inBrowser(f) ? copied(next) : next);
  return true;
}

const WITH_EACH = new Set(['filter', 'find', 'findLast', 'some', 'every', 'findIndex', 'findLastIndex', 'forEach']);
/**
 * One use of a thing from a list that other files show too, where it is not one the reader follows by itself. `kind` is
 * what it is: 'array', 'object' or 'string'. Answers whether it was followed (or is harmless).
 */
export function goesOn(f, opts, node, over, kind, cur) {
  const { root } = cur;
  root.now = f;
  const on = (n, c = cur) => { use(f, opts, n, c); return true; };
  if (over.type === 'TSTypeQuery') { if (root.asConst) return false; fits(f, null, cur); return true; }      // with `as const` its type is the words themselves
  if (cur.promised) {
    // Still to come: a `.then`, or anything else that takes it, may do what it likes with it.
    if (over.type === 'AwaitExpression') return on(over, { ...cur, promised: false });
    if (!['ArrowFunctionExpression', 'ReturnStatement', 'ExpressionStatement'].includes(over.type) && !(over.type === 'VariableDeclarator' && over.id.type === 'Identifier')) { spoil(cur, over); return true; }
  }
  if (over.type === 'JSXAttribute') return typeof over.name.name === 'string' && toPart(f, opts, f.up.get(f.up.get(over)), over.name.name, cur);
  if (over.type === 'AwaitExpression') return on(over);
  if (over.type === 'ArrowFunctionExpression' && over.body === node) return answered(f, opts, over, cur);
  if (over.type === 'ReturnStatement') { let fn = f.up.get(over); while (!isFn(fn)) fn = f.up.get(fn); return answered(f, opts, fn, cur); }
  if (over.type === 'ObjectProperty' && over.value === node && !over.computed) {
    const obj = f.up.get(over), at = f.up.get(obj);
    const fn = at.type === 'ReturnStatement' ? (() => { let x = f.up.get(at); while (!isFn(x)) x = f.up.get(x); return x; })() : at.type === 'ArrowFunctionExpression' && at.body === obj ? at : null;
    return !!fn && toPage(f, opts, fn, over.key.name ?? over.key.value, cur);
  }
  if (kind === 'string') return false;

  if (over.type === 'ExpressionStatement' || onlyAsked(node, over) || inDeps(f, node, over)) return true;
  if (over.type === 'LogicalExpression') {
    if (over.operator === '&&') return on(over);
    return on(over, over.left === node && nothing(over.right) ? cur : kind === 'array' ? loosely(f, node, cur) : onItsOwn(cur));
  }
  if (over.type === 'ConditionalExpression') return on(over, nothing(over.consequent === node ? over.alternate : over.consequent) ? cur : kind === 'array' ? loosely(f, node, cur) : onItsOwn(cur));
  if (over.type === 'JSXExpressionContainer' && f.up.get(over).type === 'JSXAttribute') return goesOn(f, opts, over, f.up.get(over), kind, cur);
  if (over.type === 'JSXSpreadAttribute' && kind === 'object') {
    const el = f.up.get(f.up.get(over)), keys = new Set(cur.values.flatMap(v => v.node.properties.map(p => p.key.name ?? p.key.value)));
    return [...keys].every(k => toPart(f, opts, el, k, under(onItsOwn(cur), k)));
  }
  if (isCall(over) && over.arguments.includes(node)) {
    const at = over.arguments.indexOf(node), b = over.callee.type === 'Identifier' ? f.resolve(over.callee.name, over) : null;
    if (/^(?:React\.)?useState$/.test(textOf(f, over.callee))) { const d = f.up.get(over); return d.type === 'VariableDeclarator' && d.id.type === 'ArrayPattern' && toState(d.id.elements[0], over); }
    if (!b || b === 'murky' || at !== over.arguments.lastIndexOf(node)) return false;
    const pair = f.up.get(b.node);
    if (pair.type === 'ArrayPattern' && pair.elements[1] === b.node && at === 0) { const d = f.up.get(pair); return isCall(d?.init) && /^(?:React\.)?useState$/.test(textOf(f, d.init.callee)) && toState(pair.elements[0], d.init); }
    const to = functionCalled(f, over.callee.name, over), param = to?.fn.params[at];
    if (!to || to.fn.params.some(p => p.type === 'RestElement')) return false;
    if (param) given(to, opts, at, [], { ...onItsOwn(cur), typed: true });
    return true;
  }
  function toState(id, made) {
    if (!id) return true;
    if (id.type !== 'Identifier') return false;
    if (typeGiven(made)) fits(f, typeGiven(made), cur);
    give(f, opts, id, { ...onItsOwn(cur), typed: true });
    return true;
  }

  if (kind === 'object') return isMember(over) && over.object === node && over.computed && !isString(over.property) ? on(over, oneOf(cur, f, over.property)) : false;

  if (over.type === 'ForOfStatement' && over.right === node && over.left.type === 'VariableDeclaration') { give(f, opts, over.left.declarations[0].id, items({ ...cur, loose: { list: null } })); return true; }
  if (over.type === 'SpreadElement' && f.up.get(over).type === 'ArrayExpression') {
    const all = f.up.get(over);
    const same = all.elements.every(e => e?.type === 'SpreadElement' && textOf(f, e.argument) === textOf(f, node));       // [...partners, ...partners], for a band that goes round
    return on(all, { ...cur, own: true, loose: same ? loosely(f, node, cur).loose : { list: null } });
  }
  if (!isMember(over) || over.object !== node) return false;
  if (over.computed) return !(over.property.type === 'NumericLiteral' || (over.property.type === 'Identifier' && !cur.loose)) && on(over, items(loosely(f, node, cur)));
  const call = f.up.get(over), name = over.property.name, args = isCall(call) && call.callee === over ? call.arguments : null;
  if (!args || name === 'map') return false;
  const each = (count) => {
    const fn = args[0];
    if (args.length !== 1) return false;
    if (fn.type === 'Identifier' && fn.name === 'Boolean') return true;
    if (!(fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression') || fn.async || fn.generator || fn.params.length > 2) return false;
    const item = loosely(f, node, cur);
    for (const p of fn.params.slice(0, count)) if (p.type === 'Identifier' || p.type === 'ObjectPattern') give(f, opts, p, items(item)); else return false;
    return true;
  };
  if (WITH_EACH.has(name)) {
    if (!each(1)) return false;
    return name === 'filter' ? on(call, { ...loosely(f, node, cur), own: true }) : name === 'find' || name === 'findLast' ? on(call, items(loosely(f, node, cur))) : true;
  }
  if (name === 'slice') return on(call, { ...loosely(f, node, cur), own: true });      // whoever has the copy may sort it where it stands
  if (/^(?:toSorted|toReversed|sort|reverse)$/.test(name)) {
    if (!name.startsWith('to') && !cur.own) return false;                      // sorted where it stands: its order is no longer the written one, for everybody
    if (args.length && !each(2)) return false;
    return on(call, { ...loosely(f, node, cur), own: true });
  }
  if (name === 'at') return on(call, items(loosely(f, node, cur)));
  if (name === 'includes' || name === 'indexOf') { const one = items({ ...cur, loose: { list: null } }); if (kindOf(f, one) === 'string') ask(one, over); return true; }
  if (name === 'join' && args.every(isString)) { const one = { ...items({ ...cur, loose: { list: null } }), part: true }; return kindOf(f, one) === 'string' && on(call, one); }
  return false;
}

const PAGE_SAYS = new Set(['title', 'description', 'content', 'keywords', 'siteName', 'alt', 'absolute', 'default', 'openGraph', 'twitter', 'meta']);
const isLinkedData = (n) => { n = n?.type === 'JSXExpressionContainer' ? n.expression : n; return isString(n) && stringOf(n) === 'application/ld+json'; };
/**
 * Do these words end up only in what a page says about itself: its title, its description, its data for search engines?
 * The last is JSON.stringify inside a script of type application/ld+json, and nowhere else: what is sent, kept or
 * compared as JSON is no text of the page.
 */
export function saysOfPage(f, n) {
  const keys = [];
  let data = false;
  for (let at = n, over = f.up.get(n); over; at = over, over = f.up.get(over)) {
    if (over.type === 'ObjectProperty') {
      if (over.value !== at) return false;
      keys.push(over.key.name ?? over.key.value);
      if (data && keys.join() === 'children' && !isLinkedData(f.up.get(over).properties.find(p => p.key?.name === 'type')?.value)) return false;
      const beside = f.up.get(over).properties.find(p => ['name', 'property', 'rel'].includes(p.key?.name) && p !== over)?.value;
      if (isString(beside) && /url|image|robots|type|card|canonical/.test(stringOf(beside))) return false;
      continue;
    }
    if (['ObjectExpression', 'ArrayExpression', 'SpreadElement', 'TemplateLiteral', 'ReturnStatement', 'BlockStatement', 'TSAsExpression', 'TSSatisfiesExpression'].includes(over.type)) continue;
    if (over.type === 'ConditionalExpression' ? over.test !== at : over.type === 'LogicalExpression') continue;
    if (isFn(over)) {
      const holder = f.up.get(over), option = routeOption(f, over);
      if (option) return option.key === 'head' && (data ? keys.join() === 'children,scripts' : keys.length > 1 && keys.every(k => PAGE_SAYS.has(k)));
      if (over.type === 'FunctionDeclaration') return !data && over.id?.name === 'generateMetadata' && keys.length > 0 && keys.every(k => PAGE_SAYS.has(k));
      if (!isCall(holder) || holder.arguments[0] !== over || !isMember(holder.callee) || !/^(?:map|flatMap)$/.test(holder.callee.property.name || '')) return false;
      over = holder;
      continue;
    }
    if (isCall(over)) {
      if (data || textOf(f, over.callee) !== 'JSON.stringify' || over.arguments[0] !== at) return false;
      data = true;
      keys.length = 0;
      const m = f.up.get(over), call = f.up.get(m);      // .replace(/</g, "\\u003c"), as Next.js advises
      if (isMember(m) && m.object === over && m.property.name === 'replace' && isCall(call) && call.callee === m && call.arguments.every(a => isString(a) || a.type === 'RegExpLiteral')) over = call;
      continue;
    }
    if (over.type === 'JSXExpressionContainer') {
      const attr = f.up.get(over), tag = f.up.get(attr);
      return data && keys.join() === '__html' && attr.type === 'JSXAttribute' && attr.name.name === 'dangerouslySetInnerHTML' && /^script$/i.test(nameOf(tag.name)) && isLinkedData(attrNamed(f.up.get(tag), 'type')?.value);
    }
    if (over.type === 'VariableDeclarator') return !data && over.id.name === 'metadata' && f.up.get(f.up.get(over)).type === 'ExportNamedDeclaration' && keys.length > 0 && keys.every(k => PAGE_SAYS.has(k));
    return false;
  }
  return false;
}

// ── What an element can say of the item it shows ─────────────────────────────

/** A key by which every item of a written list can be told from the others: `slug`, `id`, or the first that does. */
function tellingKey(arrays, one = null) {
  const list = (arrays || []).map(v => v.node.elements.map(bare));
  if (!list.length || list.some(l => !l.length || l.some(e => e?.type !== 'ObjectExpression'))) return null;
  const valueOf = (o, k) => { const p = o.properties.filter(x => x.type === 'ObjectProperty' && !x.computed && (x.key.name ?? x.key.value) === k).pop(), v = p && bare(p.value); return isString(v) ? stringOf(v) : v?.type === 'NumericLiteral' ? v.value : undefined; };
  const all = list[0][0].properties.map(p => p.key?.name).filter(k => k && NAME.test(k));
  return (one ? [one] : ['slug', 'id', 'key', 'handle', 'code', ...all]).filter(k => all.includes(k)).find(k => list.every(l => { const had = l.map(o => valueOf(o, k)); return !had.includes(undefined) && new Set(had).size === l.length; })) || null;
}

/** What the items of these arrays hold under a key. */
const valuesUnder = (arrays, key) => arrays.flatMap(v => v.node.elements.map((e, i) => ({ node: bare(bare(e).properties.filter(p => (p.key?.name ?? p.key?.value) === key).pop().value), at: [...v.at, i, key] })));

/** For root.shows: can the mark of this element name the item, and with which code? `attr`: the attribute that shows it, null for its content. */
function showsIt(root, f, el, cur, attr) {
  const stands = (name, binding) => f.resolve(name, el) === binding;
  let ok = !cur.part;
  // `service?.title`, `service!.title`: the item may be missing as far as the compiler knows, and then it cannot be looked up.
  const code = attr ? (attr.value.expression || attr.value) : el.children.find(c => c.type === 'JSXExpressionContainer' && c.expression.type !== 'JSXEmptyExpression' && !isString(c.expression))?.expression;
  let unsure = false;
  for (let n = code; n; n = n.type === 'LogicalExpression' ? n.left : isMember(n) || n.type === 'TSNonNullExpression' ? n.object || n.expression : null) if (n.optional || n.type === 'TSNonNullExpression') unsure = true;
  const way = cur.steps.map(s => {
    if (s.key !== undefined) return { key: s.key };
    if (s.n !== undefined) return { n: s.n };
    const x = s.index;
    if (x.fn) { if (!f.up.has(x.fn) || el.start < x.fn.start || el.end > x.fn.end) ok = false; return { fn: x.fn.start }; }
    if (x.dictionary) { if (!x.name || !x.refs.every(r => stands(r.name, r.binding))) ok = false; return { code: x.name }; }
    if (!x.pick) { if (!stands(x.name, x.binding)) ok = false; return { code: x.name }; }
    let list = x.list?.code && x.list.refs.every(r => stands(r.name, r.binding)) ? x.list.code : null, { copy } = x;
    if (!list && x.list?.whole) { copy ||= x.copied; const name = f === root.f ? root.name : root.named.get(f.path), b = name && f.resolve(name, el); if (b && b !== 'murky' && (b.kind === 'import' || b.scope === f.program)) list = name; }
    const telling = copy ? tellingKey(x.of) : null;
    if (!list || !x.item || !stands(x.item.name, x.item.binding) || !f.steady(x.item.binding) || unsure || (x.typed && /\.tsx?$/.test(f.path) && !root.typed) || (copy && !telling)) { ok = false; return { code: null }; }
    // Two items that say the same there could not be told apart any more: it stays in the code.
    if (telling) { spoil({ root, steps: [{ key: `${x.at ? `${x.at}/` : ''}*/${telling}` }], values: valuesUnder(x.of, telling), missing: 0 }, 'telling'); const k = x.item.name === 'k' || list === 'k' ? 'x' : 'k'; return { code: `${list}.findIndex((${k}) => ${k}.${telling} === ${x.item.name}.${telling})` }; }
    return { code: `${list}.indexOf(${x.item.name})` };
  });
  const mine = attr ? [ATTRS_ATTR] : [SOURCE_ATTR, INSIDE_ATTR], had = mine.map(n => attrNamed(el, n)).find(Boolean);
  if (!attr && !had && el.openingElement.attributes.some(a => /^data-(?:kiln|cms)/.test(a.name?.name) && a.name.name !== ATTRS_ATTR)) ok = false;
  return { path: f.path, ok, way, had: had ? textOf(f, had) : null };
}

// ── The plan ─────────────────────────────────────────────────────────────────

const HAS_LIST = /\bexport\s+const\s+[\w$]+[^=\n]*=\s*(?:\n\s*)?[[{"'`]|\bexport\s+default\s+(?:[[{]|[\w$]+\s*;?\s*$)|\bexport\s*\{/m;
const HAS_CONST = /\bconst\s+[\w$]+[^=\n]*=\s*(?:\n\s*)?[[{"'`]|\bexport\s+default\s+[[{]/;
/** Can a file hold a list that others show? */
const mayHold = (path, app) => /\.(?:tsx?|jsx?)$/.test(path) && !/\.d\.ts$/.test(path) && skippedPath(path.replace(/\.ts$/, '.tsx')) === null && !GENERATED.test(path) && !RUN_ALONE.test(path.slice(app.root.length));

/**
 * The lists other files show, over a whole app. `files` holds every module of
 * it ([{ path, text }]), as each reads without an earlier pass; options as for
 * readReact, and `closed`: paths that may not be changed. Answers plain data
 * that react-firstpass.js reads again when it changes a file:
 *   { lists: { path: [{ id, name, fields: [{ key, kind, more, values: [start] }] }] },
 *     shows: { path: [{ el, attr, kind, as, from, id, key, more, way, had, words }] },
 *     because: { 'path name': { place: why } } }
 * `el` and `attr` are where an element, or an attribute, starts; `way` are the
 * steps of its pointer: { key }, { n }, { fn: where the map's function starts }
 * or { code }. `had` is the mark an earlier pass wrote, `kind` null for words.
 */
export function sharedLists(files, options = {}) {
  const app = appFiles(files, options), closed = options.closed || new Set();
  const plan = { lists: {}, shows: {}, because: {} }, found = [];
  for (const [path, text] of app.by) {
    if (!mayHold(path, app) || closed.has(path) || !(path.endsWith('.ts') ? HAS_CONST : HAS_LIST).test(text) || text.includes(WORDS_NAME)) continue;
    const f = app.open(path);
    if (!f || f.program.directives.some(d => d.value.value === 'use server')) continue;
    const opts = { ...options, path };
    f.consts.forEach(({ d, exported }, i) => {
      const init = bare(d.init);
      if (d.id.name === '__proto__' || (d.id.name && f.bindingAt(d.id)?.scope !== f.program)) return;
      if (!(init?.type === 'ArrayExpression' || init?.type === 'ObjectExpression' || isString(init)) || !(holdsString(init) || holdsPicture(f, init))) return;
      const b = d.id.name ? f.bindingAt(d.id) : null, uses = b && !b.murky ? f.usesOf(b) : d.id.name ? null : [];
      // In a component, a list nobody else can see is the reader's own to follow.
      if (!uses || (!exported && !uses.some(u => /^Export/.test(f.up.get(u).type)) && !path.endsWith('.ts'))) return;
      const asConst = /\bas\s+const\b/.test(f.text.slice(init.end, d.init.end));
      const root = { name: d.id.name || 'list', d, f, id: `const ${i}`, wide: true, asConst, typed: !!d.id.typeAnnotation, places: new Map(), indexes: [], because: null, seen: new Set(), named: new Map(), now: f };
      root.shows = (g, el, cur, attr) => showsIt(root, g, el, cur, attr);
      const start = { root, steps: [], values: [{ node: init, at: [] }], missing: 0 };
      // Who imports it is noted first: a page that is given an item by another way may still ask the list for its place.
      if (app.importers(path).size) namesOf(app, path, exported && d.id.name ? d.id.name : null, root);
      if (d.id.name) leaves(f, opts, d.id, start); else outside(f, opts, 'default', start, (g, o, u) => use(g, o, u, start));
      found.push({ path, f, root });
    });
  }
  // An element that would show one thing or another, as it happens, has no place of its own.
  const at = new Map();
  for (const { root } of found) for (const [key, p] of root.places) for (const x of [...p.showings, ...p.addresses, ...p.alts]) {
    if (!x.ok) continue;
    const el = `${x.path}:${x.attr ? x.attr.start : x.el.start}`, says = `${root.f.path}#${root.id}/${key}:${JSON.stringify(x.way)}`;
    if (!at.has(el)) at.set(el, new Map());
    at.get(el).set(says, [...(at.get(el).get(says) || []), x]);
  }
  for (const all of at.values()) if (all.size > 1) for (const l of all.values()) for (const x of l) x.ok = false;
  for (const { path, f, root } of found) {
    const good = movable(f, root), why = {};
    for (const [key, p] of root.places) if (p.because && (p.showings.length || p.addresses.length || p.spoiled)) why[key] = p.because;
    if (Object.keys(why).length) plan.because[`${path} ${root.name}`] = why;
    const fields = [];
    for (const m of good) {
      const key = m.place.key, kind = m.kind || null;
      fields.push({ key, kind, more: m.more, values: m.values.map(v => v.node.start) });
      const first = m.values[0], words = kind ? addressOf(f, first.node, kind).words : stringOf(first.node);
      for (const x of m.kind ? m.addresses : m.showings) {
        const seen = new Set((plan.shows[x.path] ||= []).map(y => y.attr ?? y.el));
        if (!seen.has(x.attr ? x.attr.start : x.el.start)) plan.shows[x.path].push({ el: x.el.start, attr: x.attr ? x.attr.start : null, kind, as: x.as || null, from: path, id: root.id, key, more: m.more, way: x.way, had: x.had, words });
      }
    }
    if (fields.length) (plan.lists[path] ||= []).push({ id: root.id, name: root.name, fields });
  }
  return prunedLists(plan, { closed });
}

/** Under which name each file imports a list by itself. */
function namesOf(app, path, name, root) {
  for (const p of app.importers(path)) {
    const g = app.open(p);
    for (const s of g?.program.body || []) {
      if (s.type !== 'ImportDeclaration' || app.resolve(s.source.value, p) !== path) continue;
      for (const x of s.specifiers) if (x.type !== 'ImportNamespaceSpecifier' && (x.type === 'ImportDefaultSpecifier' ? !name : (x.imported.name ?? x.imported.value) === name)) root.named.set(p, x.local.name);
    }
  }
}

/** The plan without the lists of some files and the marks in some others; what no element shows any more goes too. */
export function prunedLists(plan, { data = new Set(), closed = new Set() } = {}) {
  let shows = Object.entries(plan.shows).flatMap(([path, all]) => (closed.has(path) ? all.filter(x => x.had) : all).filter(x => !data.has(x.from)).map(x => ({ path, x })));
  for (;;) {
    const id = (x) => `${x.from}#${x.id}/${x.key}`, src = new Set(shows.filter(s => s.x.kind === 'src').map(s => `${s.path}:${s.x.el}:${s.x.from}`));
    // The description of a picture whose address is not in the same file stays with it: one mark names one file.
    const next = shows.filter(s => s.x.kind !== 'alt' || src.has(`${s.path}:${s.x.el}:${s.x.from}`)), kept = new Set(next.map(s => id(s.x)));
    if (next.length === shows.length) {
      const lists = {}, out = {};
      for (const [path, all] of Object.entries(plan.lists)) {
        const left = data.has(path) || closed.has(path) ? [] : all.map(l => ({ ...l, fields: l.fields.filter(x => kept.has(`${path}#${l.id}/${x.key}`)) })).filter(l => l.fields.length);
        if (left.length) lists[path] = left;
      }
      const there = new Set(Object.entries(lists).flatMap(([path, all]) => all.flatMap(l => l.fields.map(x => `${path}#${l.id}/${x.key}`))));
      for (const s of shows) if (there.has(id(s.x))) (out[s.path] ||= []).push(s.x);
      return Object.keys(lists).length ? { lists, shows: out, because: plan.because } : { lists: {}, shows: {}, because: plan.because };
    }
    shows = next;
  }
}

/** The strings (and addresses) of a file's shared lists, found again in the file: [{ root, moved }] as movable answers them. */
export function listsHere(f, plan) {
  return (plan || []).map(l => {
    const d = f.consts[Number(l.id.split(' ')[1])].d, nodes = new Map();
    (function look(n, at) {
      n = bare(n);
      nodes.set(n.start, { node: n, at });
      if (n.type === 'ArrayExpression') n.elements.forEach((e, i) => e && look(e, [...at, i]));
      if (n.type === 'ObjectExpression') for (const p of n.properties) if (p.type === 'ObjectProperty') look(p.value, [...at, p.key.name ?? p.key.value]);
    })(d.init, []);
    const moved = l.fields.map(x => ({
      place: { key: x.key }, kind: x.kind || undefined, more: x.more, showings: [], addresses: [],
      values: x.values.map(start => { const v = nodes.get(start); return x.kind ? { ...v, kind: x.kind, is: addressOf(f, v.node, x.kind) } : v; }),
    }));
    return { root: { name: l.name, d, id: l.id, shared: true, places: new Map() }, moved };
  });
}

// ── The check ────────────────────────────────────────────────────────────────

const written = (n) => { n = bare(n); return n?.type === 'ArrayExpression' || n?.type === 'ObjectExpression' || isString(n) || !!wordsPlace(n); };
/**
 * Where a shown piece of code comes from, read backwards through as many files
 * as it takes: { f, init: the list as it is written there, steps }, or null.
 * It ends early at an item the mark itself looks up (`looked`: its binding ->
 * the code of the list): whatever that item is, its place is asked for.
 */
function cameHome(f, code, looked, depth = 0) {
  let n = bare(code);
  if (depth > 20 || !n) return null;
  if (n.type === 'LogicalExpression' && (n.operator === '||' || n.operator === '??') && (nothing(n.right) || isString(n.right))) return cameHome(f, n.left, looked, depth + 1);
  const from = (path, name) => { const got = exportedAs(f.app, f.app.resolve(path, f.path), name); return !got ? null : written(got.value) ? { f: got.f, init: got.value, steps: [] } : cameHome(got.f, got.value, new Map(), depth + 1); };
  if (isMember(n)) {
    const whole = n.object.type === 'Identifier' && !looked.has(f.resolve(n.object.name, n)) ? importOf(f, n.object.name, n) : null;
    if (whole?.name === '*' && !n.computed) return from(whole.from, n.property.name);
    const r = cameHome(f, n.object, looked, depth + 1);
    if (!r) return null;
    if (!n.computed) r.steps.push({ key: n.property.name });
    else if (n.property.type === 'NumericLiteral') r.steps.push({ n: n.property.value });
    else if (isString(n.property)) r.steps.push({ key: stringOf(n.property) });
    else { const way = plainWay(f, n.property); if (!way) return null; r.steps.push({ way }); }
    return r;
  }
  if (n.type !== 'Identifier') return null;
  const b = f.resolve(n.name, n);
  if (!b || b === 'murky') return null;
  if (looked.has(b)) { const r = cameHome(f, looked.get(b), new Map([...looked].filter(([k]) => k !== b)), depth + 1); if (r) r.steps.push({ item: b }); return r; }
  if (b.kind === 'import') { const at = importOf(f, n.name, n); return at.name === '*' ? null : from(at.from, at.name); }
  const keys = [];
  let at = b.node;
  while (f.up.get(at).type === 'ObjectProperty') { const p = f.up.get(at); keys.unshift({ key: p.key.name ?? p.key.value }); at = f.up.get(p); }
  const over = f.up.get(at);
  if (b.kind === 'const' && over.type === 'VariableDeclarator') {
    const r = !keys.length && written(over.init) ? { f, init: over.init, steps: [] } : cameHome(f, over.init, looked, depth + 1);
    r?.steps.push(...keys);
    return r;
  }
  if (b.kind !== 'param' || b.scope.params[0] !== at) return null;
  const call = f.up.get(b.scope);
  if (!isCall(call) || !isMember(call.callee) || call.callee.property.name !== 'map' || call.arguments[0] !== b.scope) return null;
  const r = call.callee.object.type === 'ArrayExpression' ? { f, init: call.callee.object, steps: [] } : cameHome(f, call.callee.object, looked, depth + 1), second = b.scope.params[1];
  r?.steps.push({ index: second ? f.bindingAt(second) : null }, ...keys);
  return r;
}

/** `services.indexOf(service)`, `services.findIndex((k) => k.slug === service.slug)`: { list, item: its binding, key }, or null. */
function lookUpOf(f, part, el) {
  if (!isCall(part) || !isMember(part.callee) || part.callee.computed || part.arguments.length !== 1) return null;
  const [a] = part.arguments, list = part.callee.object, bindingOf = (n) => { const b = n?.type === 'Identifier' ? f.resolve(n.name, el) : null; return b && b !== 'murky' && f.steady(b) ? b : null; };
  if (part.callee.property.name === 'indexOf') { const item = bindingOf(a); return item && { list, item, key: null }; }
  const c = part.callee.property.name === 'findIndex' && a.type === 'ArrowFunctionExpression' && a.params.length === 1 ? a.body : null;
  if (c?.type !== 'BinaryExpression' || c.operator !== '===' || !isMember(c.left) || !isMember(c.right) || c.left.computed || c.right.computed || c.left.object.name !== a.params[0].name || c.left.property.name !== c.right.property.name || c.right.object.name === a.params[0].name) return null;
  const item = bindingOf(c.right.object);
  return item && { list, item, key: c.left.property.name };
}

/** Do the parts of a pointer name, for every item, the place in another file (or a shared list of this one) this code takes its string from? Puts 'file.json#/pointer' of each into `elsewhere`. */
export function leadsHome(f, el, code, parts, more, file, elsewhere) {
  const looks = parts.map(p => (typeof p === 'string' ? null : lookUpOf(f, p, el)));
  const from = cameHome(f, code, new Map(looks.filter(Boolean).map(l => [l.item, l.list])));
  if (!from || parts.length !== from.steps.length + 1 || wordsImportOf(from.f.path, from.f.text, { base: f.app.root.replace(/\/$/, ''), paths: f.app.paths }) !== file) return false;
  const found = [];
  const visit = (node, steps, at) => {
    node = bare(node);
    if (!steps.length) {
      const place = heldPlace(node);
      if (!place || pointerFor(place) !== `/${parts[0]}${pointerFor(at)}${more}`) return false;
      found.push(`${file}#${pointerFor(place)}`);
      return true;
    }
    const [s, ...rest] = steps, part = parts[at.length + 1], look = looks[at.length + 1];
    if (node?.type === 'ObjectExpression') {
      if (s.key === undefined) return !!s.way && typeof part === 'object' && textOf(f, part) === s.way.code && s.way.refs.every(r => f.resolve(r.name, el) === r.binding) && node.properties.every(p => p.type === 'ObjectProperty' && !p.computed && visit(p.value, rest, [...at, p.key.name ?? p.key.value]));
      if (part !== s.key) return false;
      const p = node.properties.filter(x => (x.key?.name ?? x.key?.value) === s.key).pop();
      return p ? visit(p.value, rest, [...at, s.key]) : true;
    }
    if (node?.type !== 'ArrayExpression' || s.key !== undefined) return false;
    if (s.n !== undefined) return part === String(s.n) && !!node.elements[s.n] && visit(node.elements[s.n], rest, [...at, s.n]);
    if (s.item) { if (look?.item !== s.item || (look.key && tellingKey([{ node }], look.key) !== look.key)) return false; }
    else if (s.way ? part?.type !== 'Identifier' || part.name !== s.way.code || !s.way.refs.every(r => f.resolve(r.name, el) === r.binding) : part?.type !== 'Identifier' || !s.index || f.resolve(part.name, el) !== s.index) return false;
    return node.elements.every((e, i) => visit(e, rest, [...at, i]));
  };
  if (!visit(from.init, from.steps, []) || !found.length) return false;
  for (const x of found) elsewhere?.add(x);
  return true;
}

/** Everything there is under a node, for whoever has to find one by its place. */
export const functionsAt = (f) => new Map([...f.up.keys()].filter(isFn).map(n => [n.start, n]));
export { exportedAs, routeOption };
