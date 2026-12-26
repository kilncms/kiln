/**
 * An app React draws, such as the ones Lovable, Bolt and v0 make: which kind a
 * repository holds, where Kiln's two lines and its sign-in page go in it, and
 * the first pass over all of its components.
 *
 * The service (worker/prepare.js, worker/firstpass.js) and the setup tool
 * (cli/index.mjs) both ask here, so that a repository gets the same change
 * from either. Nothing here writes a file or asks the network: the caller
 * hands over the names of the files, and a way to read one.
 *
 *   findReactApp(…)      the app in a repository, or null when there is none
 *                        Kiln knows
 *   withReactLines(…)    the file that holds the page's <body>, with the two lines
 *   planReactPass(…)     every component's words moved into files Kiln can edit,
 *                        each change checked (src/react-firstpass.js does both)
 *   react…Sentences(…)   what the app's owner is told
 *
 * Three kinds are known:
 *   vite    Vite with an index.html (older Lovable apps, most Bolt apps). The
 *           browser draws every page.
 *   start   TanStack Start (newer Lovable apps), src/routes/__root.tsx
 *   next    Next.js with the App Router (v0), app/layout.tsx
 * Everything else that uses React answers null, and is told what it was told
 * before.
 */

import { parse } from '@babel/parser';
import { placeKind } from './adapters/app-address.js';
import { isWordsFile } from './adapters/words-file.js';
import { appSettings, SETTINGS_FILES, changeReact, checkReactChange, passingParts, placesKept, skippedPath, tallyReact, wordsImportOf, wordsPathFor, withWordsBack, WORDS_NAME } from './react-firstpass.js';

export const REACT_KINDS = Object.freeze({ vite: 'Vite', start: 'TanStack Start', next: 'Next.js' });
/** More component files than this is the setup tool's job: each one is a request to GitHub. */
export const MAX_REACT_FILES = 400;
/** A component file larger than this is left alone and named. */
export const MAX_REACT_BYTES = 128 * 1024;
/** All of them together: more than this is the setup tool's job too. */
export const MAX_REACT_TOTAL = 2.5 * 1024 * 1024;
const MAX_LAYOUTS = 60;
const MAX_BASE_DEPTH = 3;          // apps/web/package.json, no deeper
const MAX_BASES = 40;              // a repository with more packages than this holds more than one app

/**
 * The two lines as JSX, for a page a framework writes out. Both are deferred:
 * a browser runs deferred scripts in the order they stand, so the settings
 * still come first, and Next.js stops a build over a script that is not.
 */
export const REACT_TAGS = ['<script src="/assets/kiln-config.js" defer />', '<script src="/assets/kiln.js" defer />'];
const LOADS_KILN = /<script\b[^>]*\bsrc=["'][^"']*\bkiln\.js(?:\?[^"']*)?["']/i;

const NOT_THE_APP = /(?:^|\/)(?:node_modules|\.[^/]+|dist|build|out|coverage)\//;
const COMPONENT = /\.(?:tsx|jsx)$/;
const VITE_SETTINGS = /^vite\.config\.[cm]?[jt]s$/;
const NEXT_SETTINGS = /^next\.config\.[cm]?[jt]s$/;
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Settings files and pages longer than this are no longer looked into for a word or two. */
const MAX_LOOKED_INTO = 200 * 1024;
/** Text without what stands between two marks; one that is never closed takes the rest with it. */
function without(src, open, close) {
  let out = '', at = 0;
  for (;;) {
    const a = src.indexOf(open, at);
    if (a < 0) return out + src.slice(at);
    out += src.slice(at, a) + ' ';
    const b = src.indexOf(close, a + open.length);
    if (b < 0) return out;
    at = b + close.length;
  }
}
const withoutComments = (src) => without(src.slice(0, MAX_LOOKED_INTO), '/*', '*/').replace(/(^|[^:])\/\/.*$/gm, '$1');

// ── Which app ────────────────────────────────────────────────────────────────

/** The kinds a folder of the repository could be, from the names of its files alone. */
function kindsByName(paths, root) {
  const own = paths.filter(p => p.startsWith(root) && !NOT_THE_APP.test(p.slice(root.length))).map(p => p.slice(root.length));
  const appDir = own.some(p => p.startsWith('app/')) ? 'app' : 'src/app';
  const layouts = own.filter(p => p.startsWith(`${appDir}/`) && /\/layout\.(?:tsx|jsx|js)$/.test(p));
  const rootRoute = own.find(p => /^src\/routes\/__root\.(?:tsx|jsx)$/.test(p));
  const vite = own.includes('index.html') && own.some(p => VITE_SETTINGS.test(p)) && own.some(p => COMPONENT.test(p));
  const kinds = [...(layouts.length ? ['next'] : []), ...(rootRoute ? ['start'] : []), ...(vite ? ['vite'] : [])];
  return { own, appDir, layouts, rootRoute, kinds };
}

/** The words of a page that stand in its <body>: an app React draws has next to none. */
export function wordsInBody(html) {
  let src = without(html.slice(0, MAX_LOOKED_INTO), '<!--', '-->');
  for (const tag of ['script', 'style', 'noscript', 'svg', 'template']) {
    let out = '', at = 0;
    const opens = new RegExp(`<${tag}\\b`, 'gi'), closes = new RegExp(`</${tag}\\s*>`, 'gi');
    for (let m; (opens.lastIndex = at, m = opens.exec(src));) {
      out += `${src.slice(at, m.index)} `;
      closes.lastIndex = m.index;
      const end = closes.exec(src);
      if (!end) { at = m.index + 1; out += '<'; break; }      // never closed: what follows is read as it stands
      at = closes.lastIndex;
    }
    src = out + src.slice(at);
  }
  return (/<body\b[^>]*>([\s\S]*)/i.exec(src)?.[1] ?? src).replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
export const MODULE_FROM_CODE = /<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["']\.?\/?[^"':]+\.(?:tsx|jsx|ts|js)["'])[^>]*>/i;

/**
 * The React app a repository holds.
 *
 *   paths   every file of the repository
 *   pages   the ones that are web pages of its own (prepare.js: isSitePage)
 *   read    async (path) => { text } | { failed: true } | { notText: true }
 *
 * Answers null when there is none of the three kinds (the repository is then
 * treated as it always was); `{ state: 'github' }` when a file could not be
 * had; `{ state: 'react_unusual' | 'react_no_layout', kind, name, base }` when
 * there is one that is set up in a way Kiln does not add itself to; else
 *   { state: 'ok', kind, name, base, publicDir, shells, signIn, madeWith }
 * `base` is the app's folder in the repository ('' for the top), `publicDir`
 * the folder served as it is (with `base`), `shells` the files that hold a
 * <body> ([{ path, text }]), `signIn` the sign-in page ({ path, text: null for
 * Kiln's usual page }), `madeWith` 'lovable', 'bolt' or null.
 *
 * Nothing is read unless the names already look like one of the three, so a
 * site of plain pages is asked nothing more than before.
 */
export async function findReactApp({ paths, pages = [], read }) {
  const bases = paths.filter(p => /(?:^|\/)package\.json$/.test(p) && !NOT_THE_APP.test(p)).map(p => p.slice(0, -'package.json'.length))
    .filter(b => b.split('/').length - 1 <= MAX_BASE_DEPTH);
  const look = (list) => list.map(root => ({ root, ...kindsByName(paths, root) })).filter(b => b.kinds.length);
  let could = bases.includes('') ? look(['']) : [];
  if (!could.length) could = bases.length > MAX_BASES ? [] : look(bases.filter(Boolean));
  if (!could.length) return null;
  // The app at the top of the repository. Else the only one in a folder, when the repository has no web pages beside it.
  const at = could.find(b => b.root === '') || (could.length === 1 && pages.every(p => p.startsWith(could[0].root)) ? could[0] : null);
  if (!at) return null;
  const { root, own } = at;

  const got = await read(`${root}package.json`);
  if (got.failed) return { state: 'github' };
  let pkg = null;
  try { pkg = JSON.parse(String(got.text).replace(/^\uFEFF/, '')); } catch { return null; }
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if (!deps.react) return null;
  const kind = at.kinds.find(k => (k === 'next' ? deps.next : k === 'start' ? deps['@tanstack/react-start'] || deps['@tanstack/start'] : deps.vite));
  if (!kind) return null;

  // Kiln is on this repository already, for pages of its own: it stays a site of plain pages.
  const mine = own.find(p => /(?:^|\/)kiln-config\.js$/.test(p) && !p.startsWith('public/'));
  if (mine) {
    const set = await read(root + mine);
    if (set.failed) return { state: 'github' };
    if (!/\badapter\s*:\s*['"`]react['"`]/.test(String(set.text || ''))) return null;
  }

  // A page at the top with words of its own is a plain page, whatever stands beside it.
  let index = null;
  if (own.includes('index.html')) {
    index = await read(`${root}index.html`);
    if (index.failed) return { state: 'github' };
    if (typeof index.text !== 'string' || wordsInBody(index.text).length > 200) return null;
    if (kind === 'vite' && !MODULE_FROM_CODE.test(index.text)) return null;
  }

  const base = root.replace(/\/$/, '');
  const madeWith = Object.keys(deps).some(d => d === 'lovable-tagger' || d.startsWith('@lovable.dev/')) || paths.some(p => p.startsWith(`${root}.lovable/`)) ? 'lovable'
    : paths.some(p => p.startsWith(`${root}.bolt/`)) ? 'bolt' : null;
  const about = { kind, name: REACT_KINDS[kind], base, madeWith };
  const stop = (state) => ({ state, ...about });

  // What its settings say, as far as Kiln has to know it. Comments do not count.
  let publicDir = 'public';
  const settings = own.find(p => (kind === 'next' ? NEXT_SETTINGS : VITE_SETTINGS).test(p));
  if (settings) {
    const file = await read(root + settings);
    if (file.failed) return { state: 'github' };
    if (typeof file.text !== 'string') return stop('react_unusual');
    const src = withoutComments(file.text);
    if (kind === 'next') {
      // Pages with other endings beside the usual ones (mdx) are fine; without the layout's own ending the sign-in page would not be one.
      const endings = /\bpageExtensions\s*:\s*(\[[^\]]*\]|[^,}\n]*)/.exec(src)?.[1];
      if (/\bbasePath\s*:/.test(src) || (endings && !/(['"`])[tj]sx?\1/.test(endings))) return stop('react_unusual');
    }
    else {
      const based = [...src.matchAll(/\bbase\s*:\s*([^,}\n]*)/g)].map(m => m[1].trim());
      if (based.some(v => !/^(['"`])(?:\.?\/)?\1$/.test(v)) || /\broot\s*:/.test(src)) return stop('react_unusual');
      if (/\bpublicDir\s*:/.test(src)) {
        const named = src.match(/\bpublicDir\s*:\s*['"`](?:\.\/)?([^'"`]+?)\/?['"`]/)?.[1];
        if (!named || !/^[\w.-]+(\/[\w.-]+)*$/.test(named) || named.split('/').some(d => d === '.' || d === '..')) return stop('react_unusual');
        publicDir = named;
      }
    }
  }
  const found = (shells, signIn) => ({ state: 'ok', ...about, publicDir: root + publicDir, shells, signIn });
  // Served as a folder's own page, /kiln answers on every host: some of them look for kiln.html only when asked for that name.
  const page = { path: `${root}${publicDir}/kiln/index.html`, text: null };

  if (kind === 'vite') {
    // The app's own page, and any other page beside it that starts code the same way.
    const shells = [{ path: `${root}index.html`, text: index.text }];
    for (const name of own.filter(p => /^[^/]+\.html$/.test(p) && p !== 'index.html').slice(0, 20)) {
      const r = await read(root + name);
      if (r.failed) return { state: 'github' };
      if (typeof r.text === 'string' && wordsInBody(r.text).length > 200) return null;      // pages of its own, written out
      if (typeof r.text === 'string' && MODULE_FROM_CODE.test(r.text)) shells.push({ path: root + name, text: r.text });
    }
    return found(shells, page);
  }

  if (kind === 'start') {
    const r = await read(root + at.rootRoute);
    if (r.failed) return { state: 'github' };
    return holdsBody(r.text, at.rootRoute) ? found([{ path: root + at.rootRoute, text: r.text }], page) : stop('react_no_layout');
  }

  // Next.js: a layout that writes <body> is the outermost one of the pages under it.
  if (at.layouts.length > MAX_LAYOUTS) return stop('react_unusual');
  const shells = [];
  for (const path of [...at.layouts].sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1))) {
    const r = await read(root + path);
    if (r.failed) return { state: 'github' };
    if (holdsBody(r.text, path)) shells.push({ path: root + path, text: r.text });
  }
  if (!shells.length) return stop('react_no_layout');
  // Next.js serves only whole file names from public/, so /kiln is a page of the app: an empty one under such a layout,
  // whose two lines draw the sign-in on it. A folder in ( ) is not part of an address; any other folder would be.
  const under = new RegExp(`^${escaped(root + at.appDir)}/((?:\\([^/.]+\\)/)*)layout\\.(tsx|jsx|js)$`);
  const beside = shells.map(s => under.exec(s.path)).find(Boolean);
  if (!beside) return stop('react_unusual');
  return found(shells, { path: `${root}${at.appDir}/${beside[1]}kiln/page.${beside[2]}`, text: NEXT_SIGN_IN });
}

/** The sign-in page of a Next.js app: nothing of its own, because the layout around it loads Kiln. */
export const NEXT_SIGN_IN = `// Kiln entry point. Visiting /kiln shows the sign-in; there is no edit button on the site.
// The layout around this page loads Kiln, and Kiln draws the sign-in here.
export const metadata = { title: "Sign in · Kiln", robots: { index: false } };

export default function KilnSignIn() {
  return null;
}
`;

// ── The two lines ────────────────────────────────────────────────────────────

/** Where every <body> of a component closes; null for code that cannot be followed. */
function bodyEnds(text, path) {
  try { return bodiesIn(text, path); } catch { return null; }     // nested deeper than it can be walked
}
function bodiesIn(text, path) {
  let program;
  try { program = parse(String(text), { sourceType: 'module', plugins: /\.tsx$/.test(path) ? ['jsx', 'typescript'] : ['jsx'] }).program; } catch { return null; }
  const ends = [];
  (function look(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(look); return; }
    if (typeof n.type !== 'string') return;
    if (n.type === 'JSXElement' && n.openingElement.name.name === 'body' && n.closingElement) ends.push(n.closingElement.start);
    for (const k of Object.keys(n)) if (k !== 'loc' && !k.endsWith('Comments')) look(n[k]);
  })(program.body);
  return ends;
}
const holdsBody = (text, path) => typeof text === 'string' && /<\/body>/.test(text) && !!bodyEnds(text, path)?.length;

/**
 * One of the app's shells with the two lines. An .html file is done the way
 * every page is (`page`: the caller's withKilnTags); a component gets them as
 * JSX, at the end of each <body>. Answers { text, state } with the states of
 * withKilnTags: 'added', 'already', 'no-body'.
 */
export function withReactLines(text, path, page) {
  if (/\.html$/.test(path)) { const r = page(text); return { text: r.html, state: r.state }; }
  if (LOADS_KILN.test(text)) return { text, state: 'already' };
  const ends = bodyEnds(text, path);
  if (!ends?.length) return { text, state: 'no-body' };
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const tags = REACT_TAGS.filter(t => !(t.includes('kiln-config.js') && /kiln-config\.js/.test(text)));
  let out = text;
  for (const at of [...ends].sort((a, b) => b - a)) {
    const lineStart = out.lastIndexOf('\n', at - 1) + 1;
    const indent = /^[ \t]*/.exec(out.slice(lineStart, at))[0];
    const lines = tags.map(t => indent + (indent.includes('\t') ? '\t' : '  ') + t + nl).join('');
    out = lineStart + indent.length === at ? out.slice(0, lineStart) + lines + out.slice(lineStart) : out.slice(0, at) + nl + lines + indent + out.slice(at);
  }
  return bodyEnds(out, path)?.length === ends.length ? { text: out, state: 'added' } : { text, state: 'no-body' };
}

// ── The first pass ───────────────────────────────────────────────────────────

/** The files a first pass has to read: every component (shadcn's own among them, to see which hand a mark on) and the app's settings. */
export function reactPassFiles(paths, base = '') {
  const root = base ? `${base}/` : '';
  // A name that starts with a dot is a leftover of somebody's computer (._Hero.tsx), not a component.
  const own = paths.filter(p => p.startsWith(root) && !NOT_THE_APP.test(p.slice(root.length)) && !/(?:^|\/)\.[^/]*$/.test(p));
  return {
    settings: SETTINGS_FILES.map(n => root + n).filter(p => paths.includes(p)),
    components: own.filter(p => { if (SETTINGS_FILES.includes(p.slice(root.length))) return false; const why = skippedPath(p); return why === null || why === 'ui'; }).sort(),
  };
}

/** The words files that components of an earlier pass import. A further pass reads them too, and gives them to planReactPass beside the others. */
export function reactWordsFiles(files, paths, base = '') {
  const there = new Set(paths);
  return [...new Set((files || []).filter(f => typeof f?.text === 'string' && f.text.includes(WORDS_NAME)).map(f => wordsImportOf(f.path, f.text, { base, paths: there })))]
    .filter(p => p && there.has(p) && isWordsFile(p)).sort();
}

/**
 * The first pass over a whole app, worked out and checked, not written.
 *   files   [{ path, mode, text }]: what reactPassFiles names, and then
 *           reactWordsFiles (`text` undefined for one that is too large or is
 *           not text)
 *   paths   every file the repository holds
 *   base    the app's folder in the repository, '' for the top
 * Answers { report, changes: [{ path, mode, text }], react: { pieces, files, left: [{ path, why }] } }.
 * `changes` holds each changed component and its new words file. `report` is
 * tallyReact's, with `blocked` when the app's own settings do not let its code
 * read a words file; there is then nothing in `changes`. A component is left
 * alone and named, with why:
 *   'unread'      the reader cannot follow it (or it is too large, or not text)
 *   'name'        it uses the name `kilnWords` in a way Kiln did not write
 *   'path'        its path, or its words file's name, is one that cannot be used
 *   'place'       there is no line for the import to stand on
 *   'words_file'  there is no free name for its words file
 *   'unsafe'      the changed component did not pass the check
 *
 * A component of an earlier pass that has new words in its code by now (the AI
 * wrote a part anew) is taken again: its words go back into the code first
 * (withWordsBack), and all of them are moved together, each into the place it
 * had. Its words file is written over only when no other component reads it.
 * One that lost its import in the meantime gets a words file of a new name
 * (Hero-2.json): the old one is never written over.
 */
export function planReactPass(files, paths = [], { base = '' } = {}) {
  const settings = appSettings(files, { base });
  const passes = passingParts(files, { base });
  const options = { base, passes, ...(settings.lists ? {} : { lists: false }), ...(settings.typedRoutes ? { typedRoutes: true } : {}) };
  const looked = files.filter(f => skippedPath(f.path) === null && !SETTINGS_FILES.includes(base ? f.path.slice(base.length + 1) : f.path));
  const report = tallyReact(looked, options);
  const none = { report, changes: [], react: { pieces: 0, pictures: 0, links: 0, files: 0, left: [] } };
  if (!settings.json) return { ...none, report: { ...report, blocked: settings.why } };

  // Files and folders that are there, without regard to capitals: two names that differ only there are one file on many computers.
  const held = new Set(), folders = new Set();
  const hold = (p) => {
    const low = String(p).toLowerCase();
    held.add(low);
    for (let k = low.lastIndexOf('/'); k > 0; k = low.lastIndexOf('/', k - 1)) folders.add(low.slice(0, k));
  };
  paths.forEach(hold);
  const taken = (p) => {
    const low = p.toLowerCase();
    if (held.has(low) || folders.has(low)) return true;
    for (let k = low.lastIndexOf('/'); k > 0; k = low.lastIndexOf('/', k - 1)) if (held.has(low.slice(0, k))) return true;   // a file where a folder must be
    return false;
  };

  const changes = [], left = [];
  let pieces = 0, pictures = 0, links = 0, components = 0;
  const there = new Set(paths), textOf = new Map(files.map(f => [f.path, f.text]));
  const readers = new Map();                // words file -> how many components read it
  for (const f of files) {
    if (typeof f.text !== 'string' || !f.text.includes(WORDS_NAME)) continue;
    const from = wordsImportOf(f.path, f.text, { base, paths: there });
    readers.set(from, (readers.get(from) || 0) + 1);
  }
  for (const f of looked) {
    let before = f.text, back = null, opts = options, own = null;
    let c = changeReact(f.path, before, opts);
    if (c.none) continue;
    if (c.left === 'name') {
      // A component of an earlier pass, with words in its code that are not moved yet.
      const from = wordsImportOf(f.path, f.text, { base, paths: there });
      let words = null;
      try { words = JSON.parse(textOf.get(from)); } catch { /* not a words file, or not read */ }
      back = words && isWordsFile(from) ? withWordsBack(f.path, f.text, { words, wordsPath: from }) : null;
      if (!back) { left.push({ path: f.path, why: 'name' }); continue; }
      before = back.text; opts = { ...options, keep: back.keep };
      if (readers.get(from) === 1) own = from;
      c = changeReact(f.path, before, opts);
      if (!c.left) {
        const { kept, fresh } = placesKept(back, c);
        if (!fresh) continue;                                           // nothing new in it after all
        if (!kept) c = { left: 'name' };                                // a text would be lost, or go to another place
      }
    }
    if (c.left) { left.push({ path: f.path, why: c.left }); continue; }
    // Where its words go: the file they are in, its own name, or that name with a number. Never a name a tool reads as
    // its own settings, and never over a file that is there.
    const usual = wordsPathFor(f.path, { base });
    const name = own || [usual, ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => usual.replace(/\.json$/, `-${n}.json`))].find(p => isWordsFile(p) && !taken(p));
    if (!name) { left.push({ path: f.path, why: isWordsFile(usual.replace(/\.json$/, '-2.json')) ? 'words_file' : 'path' }); continue; }
    if (name !== c.wordsPath) { opts = { ...opts, wordsPath: name }; c = changeReact(f.path, before, opts); }
    let wrong = c.left || c.none;
    if (!wrong) try { wrong = checkReactChange({ path: f.path, before, after: c.text, words: JSON.parse(c.wordsText), ...opts }); } catch { wrong = 'words'; }
    if (wrong) { left.push({ path: f.path, why: 'unsafe' }); continue; }
    hold(name);
    changes.push({ path: f.path, mode: f.mode || '100644', text: c.text }, { path: name, mode: '100644', text: c.wordsText });
    const words = new Set(c.pieces.map(p => p.pointer)), had = (back?.refs || []).map(r => c.moved.find(m => m.start <= r.start && r.end <= m.end)?.pointer);
    for (const m of c.moved) {
      if (had.includes(m.pointer)) continue;
      const kind = words.has(m.pointer) ? null : placeKind(m.pointer.slice(1).split('/'));
      if (!kind) pieces++; else if (kind === 'src') pictures++; else if (kind === 'href') links++;      // a description belongs to its picture
    }
    components++;
  }
  left.sort((x, y) => (x.path < y.path ? -1 : 1));
  return { report, changes, react: { pieces, pictures, links, files: components, left } };
}

// ── What the owner is told ───────────────────────────────────────────────────

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const listOf = (parts) => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/**
 * Who shows the site, when that is Lovable or Bolt itself: 'Lovable', 'Bolt' or
 * null. There a change in the repository reaches the site only when somebody
 * presses Publish. `said` is what the owner answered ('lovable', 'bolt'), which
 * is the only way to know it for a site on a domain of its own.
 */
export function publisherOf(origin, said = null) {
  if (said === 'lovable') return 'Lovable';
  if (said === 'bolt') return 'Bolt';
  let host = '';
  try { host = new URL(String(origin || '')).hostname.toLowerCase(); } catch { return null; }
  const on = (d) => host === d || host.endsWith(`.${d}`);
  return on('lovable.app') || on('lovableproject.com') ? 'Lovable' : on('bolt.host') ? 'Bolt' : null;
}

/** The tool named in a site's settings file (assets/kiln-config.js), which Kiln writes when the owner says where they press Publish: a site at Lovable may have an address of its own. */
export function publishInOf(config) {
  return /\bpublishIn\s*:\s*['"`](Lovable|Bolt)['"`]/.exec(String(config || ''))?.[1] || null;
}

const WHY_LEFT = [
  [['fromCode'], 'comes from a database or is worked out by the app', 'come from a database or are worked out by the app'],
  [['otherPart'], 'is handed from one part of the app to another', 'are handed from one part of the app to another'],
  [['inList'], 'is in a list Kiln cannot follow safely', 'are in lists Kiln cannot follow safely'],
  [['mixed', 'withTags', 'otherTag', 'odd', 'outside'], 'stands where Kiln cannot mark it safely', 'stand where Kiln cannot mark them safely'],
];
/** What stays in the code, and why: '' when nothing does. */
export function reactLeftSentence(report) {
  const parts = WHY_LEFT.map(([keys, one, many]) => [keys.reduce((n, k) => n + (Number(report.left[k]) || 0), 0), one, many]).filter(([n]) => n);
  const k = parts.reduce((n, p) => n + p[0], 0);
  if (!k) return '';
  if (parts.length === 1) return k === 1 ? `1 more text stays in the code, because it ${parts[0][1]}.` : `${k} more texts stay in the code, because they ${parts[0][2]}.`;
  return `${k} more texts stay in the code: ${listOf(parts.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`))}.`;
}
/** '48 texts, 3 pictures and 12 links': only what there is. `as`: how the last two are called. */
export const reactWhat = ({ pieces = 0, pictures = 0, links = 0 }, as = ['picture', 'link']) => listOf([
  [pieces, 'text', 'texts'], [pictures, as[0], as[0] + (as[0].endsWith('s') ? 'es' : 's')], [links, as[1], as[1] + (as[1].endsWith('s') ? 'es' : 's')],
].filter(([n]) => n).map(([n, one, many]) => count(n, one, many)));
/** What stays in the code, texts first, then pictures and links: a sentence for each that there is. */
export function reactLeftSentences(report) {
  const pictures = Number(report.picturesLeft) || 0, links = Number(report.linksLeft) || 0, one = pictures + links === 1;
  return [reactLeftSentence(report), pictures + links ? `${reactWhat({ pictures, links })} ${one ? 'stays' : 'stay'} in the code, because ${one ? 'it comes' : 'they come'} from a database or the app does something of its own with ${one ? 'it' : 'them'}.` : ''].filter(Boolean);
}
const couldNotRead = (n) => `Kiln could not read ${count(n, 'file', 'files')} of this app, so ${n === 1 ? 'it is' : 'they are'} not counted.`;

/** The sentences under the report, when there is nothing Kiln can move. */
export function reactReportSentences(report) {
  if (report.blocked) return ['This app is set up in a way that does not let Kiln move its words out of the code. Nothing was changed. A developer can allow it: with "resolveJsonModule": true in tsconfig.json, the app\'s code can read the files Kiln edits.'];
  const marked = reactWhat({ pieces: Number(report.left.marked) || 0, pictures: report.picturesMarked, links: report.linksMarked });
  const out = [marked
    ? `Kiln has nothing more to mark by itself in this app. ${marked} can be edited already.`
    : 'Kiln found no text, picture or link in this app\'s code that it can mark by itself.'];
  out.push(...reactLeftSentences(report));
  if (report.unread.length) out.push(couldNotRead(report.unread.length));
  return out;
}

/** What the owner reads before the change is made. */
export function reactBeforeSentences(plan) {
  const { pieces: n, pictures = 0, links = 0, files: f } = plan.react;
  const stays = pictures + links ? 'everything on your pages in the same place' : `${n === 1 ? 'it' : 'each one'} showing in the same place`;
  const out = [`Kiln will move ${reactWhat(plan.react, ['picture address', 'link address'])} out of ${count(f, 'file', 'files')} of this app's code into ${f === 1 ? 'a file' : 'files'} it can edit, and leave ${stays}. Your pages will look the same. Press Mark them to make this change.`];
  out.push(...reactLeftSentences(plan.report));
  if (plan.report.unread.length) out.push(couldNotRead(plan.report.unread.length));
  return out;
}

/** What they read after it is made. `publisher` is publisherOf's answer. */
export function reactAfterSentences(plan, { publisher = null } = {}) {
  const { pieces: n, pictures = 0, links = 0, left } = plan.react;
  const it = n + pictures + links === 1 ? 'it' : 'any of them';
  const out = [`${reactWhat(plan.react)} can now be edited. ${publisher
    ? `This change goes live when you press Publish in ${publisher}. Then open your site's address with /kiln at the end, sign in and click ${it}.`
    : `Your site is building again. When it is done, open your site's address with /kiln at the end, sign in and click ${it}.`}`];
  if (publisher) out.push(`Each edit you save in Kiln also goes live when you press Publish in ${publisher}.`);
  out.push(...reactLeftSentences(plan.report));
  if (left.length) out.push(reactLeftAlone(left));
  return out;
}
/** About the files a pass did not touch (planReactPass `left`). */
export const reactLeftAlone = (left) => `Kiln left ${count(left.length, 'file as it was', 'files as they were')}, because it could not be sure the change was safe there.`;

/** What a person reads before Kiln is added: what the one change will be. `add` and `lines` are the paths of new and changed files. */
export function reactBefore({ name, publicDir, signIn }, { add, lines }) {
  const files = !add.length ? '' : add.every(p => p === signIn.path) ? `its sign-in page, ${signIn.path},` : `its own files to the ${publicDir} folder${signIn.path.startsWith(`${publicDir}/`) || !add.includes(signIn.path) ? '' : `, its sign-in page, ${signIn.path},`}`;
  const two = !lines.length ? '' : `two lines to ${listOf(lines)}`;
  return `This is a React app, built with ${name}. Kiln will add ${[files, two].filter(Boolean).join(' and ')}. Your pages and your words stay as they are. Press Add Kiln to make this change.`;
}

/** What a person reads once Kiln is in the app's repository. */
export function reactAfter({ publisher = null, hosted = false } = {}) {
  return [
    publisher ? `Kiln is in your repository. It goes live when you press Publish in ${publisher}. Then open your site's address with /kiln at the end and sign in.`
      : hosted ? 'Kiln is in your repository.'
        : 'Kiln is in your repository. Your host is building the site again, which usually takes a minute or two. Then open your site\'s address with /kiln at the end and sign in.',
    'Nothing on your pages can be edited yet. Press Mark what can be edited, and Kiln shows which texts, pictures and links it can take.',
  ];
}
