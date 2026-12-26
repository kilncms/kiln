/**
 * A reader for the components of an app React draws (.tsx, .jsx and .js files),
 * such as the ones Lovable, Bolt and v0 make.
 *
 * The words of such an app stand in its code. Kiln never edits code, so its
 * words are moved once into words files Kiln can edit: this file says which
 * words of a component can be moved without changing what a visitor sees, works
 * out the change, and checks a changed component before anyone writes it. It is
 * the same idea as src/astro-firstpass.js. Nothing here writes a file.
 *
 *   readReact(text, path)      one component file: the text elements that can be
 *                              taken with their places, and how many are left
 *                              under each reason
 *   tallyReact(files)          the numbers over many files
 *   passingParts(files)        which of the app's own components hand a mark on
 *                              to the element that shows their words
 *   appSettings(files)         can this app's build take the change at all?
 *   changeReact(path, text)    the changed component and its words file
 *   checkReactChange(…)        is a changed component the old one with exactly
 *                              that done to it, and nothing else?
 *
 * Plain functions over strings. The code is read by a real parser
 * (@babel/parser), which gives the exact place of everything; the change is
 * made by cutting at those places, never by printing the code anew. A file it
 * cannot follow answers `{ unread: true }`; nothing here throws.
 *
 * What is looked at: every element whose own content holds words, and every
 * text element whose content is code. An element is TAKEN when
 *   - it is an element of the page (a lowercase tag of TEXT_TAGS), or a part
 *     that is known to hand its attributes on to one (motion.h1, a router's
 *     Link, a part of `passes`), so that the mark ends up on the page;
 *   - its content is words only: text and string literals, read exactly as
 *     React shows them; or one string of a list (or object) written out in the
 *     same file, reached through a direct `.map`, that no code uses for
 *     anything but showing it; or words with tags or code beside them, which
 *     are taken piece by piece (see PIECES_ATTR);
 *   - it is inside a component, and neither it nor an element around it is
 *     already marked.
 * Every other one is counted under one reason:
 *   marked     it, or an element around it, is already marked
 *   mixed      words together with code, where the pieces cannot be taken
 *   withTags   words with tags among them, where the pieces cannot be taken
 *   otherPart  its words are handed to, or come from, another component
 *   inList     its words come from a list that cannot be followed safely
 *   fromCode   its content is code
 *   otherTag   words in a tag that is not taken (option, code, …)
 *   odd        white space or characters that builds do not all read alike
 *   outside    words in code that is not a component
 * `{ pieces: false }` takes no pieces, `{ lists: false }` nothing from lists:
 * what they would have taken is then counted as left.
 *
 * Beside the words, the address and description of a picture and the address
 * of a link are taken, under a mark of their own (adapters/app-address.js):
 *   - a picture is an <img>, motion.img or a next/image with its own size; its
 *     address a string, one of a list in the same file, or a picture the file
 *     imports, which stays the picture for as long as the words file says
 *     nothing else: `src={kilnWords.img.src || hero}`;
 *   - a link is an <a>, motion.a or a router's Link; its address a string, or
 *     one of a list in the same file.
 * They are left when code has a say in them (a spread, an onError, a click that
 * goes elsewhere), and counted apart from the texts: more.pictures, more.links,
 * more.picturesLeft, more.linksLeft. `{ attrs: false }` takes none.
 */

import { parse } from '@babel/parser';
import { ATTRS_ATTR, PICTURE_ENDING, isLinkAddress, isPictureAddress } from './adapters/app-address.js';
import { functionsAt, goesOn, leadsHome, leaves as leavesFile, listsHere, pickItems, saysOfPage, standsFor, typeElsewhere, wentElsewhere } from './react-lists.js';

export { ATTRS_ATTR };

/** The tags whose words are taken. */
export const TEXT_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'figcaption',
  'li', 'dt', 'dd', 'td', 'th', 'caption', 'div', 'span', 'a', 'button', 'label', 'legend', 'summary',
  'strong', 'b', 'em', 'i', 'small', 'mark', 'u', 's', 'cite', 'q', 'time', 'address', 'abbr', 'sup', 'sub',
];
/** The name the words are imported under. A file that already uses it is left alone. */
export const WORDS_NAME = 'kilnWords';
/** The attribute that says which words file, and which place in it, an element's words come from. */
export const SOURCE_ATTR = 'data-kiln-source';
/**
 * The attribute of an element whose own text has tags or code beside it
 * (`Build <span>faster</span> sites`). Its pointer leads to an array of strings: the
 * element's own pieces of text, in order. Nothing is wrapped, so everything
 * stays where it is (two texts that become one, `od{" "}`, can move the letters
 * after them by a hundredth of a point). `?at=0,2` after it says which of the
 * element's children they are, counted from 0 as React counts them: text that
 * code puts beside them (`© {year} Acme`) is so never taken for one.
 */
export const PIECES_ATTR = 'data-kiln-pieces';
/**
 * The attribute of a part that shows the words it is given somewhere inside
 * itself: shadcn's AccordionTrigger puts an arrow beside them, its
 * AccordionContent another element around them. Its pointer leads to a string,
 * as that of SOURCE_ATTR does, and nothing else in the part is words.
 */
export const INSIDE_ATTR = 'data-kiln-inside';

export const REASONS = ['mixed', 'withTags', 'otherPart', 'inList', 'fromCode', 'otherTag', 'odd', 'outside', 'marked'];

const TEXT = new Set(TEXT_TAGS);
const READING = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'figcaption', 'li']);   // {children} in one of these is words
const UNSEEN = new Set(['head', 'title', 'script', 'style', 'svg', 'noscript', 'template', 'textarea', 'iframe', 'canvas', 'math', 'Head', 'Helmet', 'Script']);
const MACROS = new Set(['Trans', 'Translate', 'T', 'Plural', 'FormattedMessage']);   // a build step reads what is inside these
const WORDY = /[\p{L}\p{N}]/u;
const NAME = /^[A-Za-z_$][\w$]*$/;
const MOTION = new Set(['framer-motion', 'motion/react', 'motion/react-client', 'framer-motion/client']);
const MOTION_SPACE = new Set(['motion/react-m', 'motion/react-client', 'framer-motion/m', 'framer-motion/client']);   // import * as motion from …
// Links that put every attribute they do not know on their <a>.
const LINKS = { 'react-router-dom': ['Link', 'NavLink'], 'react-router': ['Link', 'NavLink'], '@tanstack/react-router': ['Link'], 'next/link': ['default'] };
// The parts of a Radix primitive that are one element, with the words given to them as its content.
const RADIX = /^(?:@radix-ui\/react-[a-z-]+|radix-ui)$/;
const RADIX_PARTS = new Set(['Title', 'Description', 'Trigger', 'Close', 'Action', 'Cancel', 'Fallback', 'Label']);
// Parts that are one element in these and something else in others: a tooltip's Content says its words twice, a list's Item is shown in its button too.
const RADIX_ALSO = { accordion: 'Content', collapsible: 'Content', tabs: 'Content', 'dropdown-menu': 'Item', 'context-menu': 'Item', menubar: 'Item' };
const ICONS = /^(?:lucide-react|react-icons(?:\/[\w-]+)*|@heroicons\/react(?:\/[\w-]+)*|@radix-ui\/react-icons|@tabler\/icons-react|@phosphor-icons\/react(?:\/[\w-]+)*)$/;
const VALUES = new Set(['option', 'textarea', 'script', 'style']);   // what is written in these is a value or code, not only words
const SAID_ATTRS = new Set(['alt', 'aria-label', 'title']);   // attributes that hold words and decide nothing
const ICON_CLASS = /(?:^|\s)(?:material-(?:icons|symbols)[\w-]*|fa[srbl]?|sr-only)(?:\s|$)/;
const VALUE_TS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression', 'TSParameterProperty', 'TSExportAssignment', 'TSEnumDeclaration', 'TSEnumBody', 'TSEnumMember', 'TSModuleDeclaration', 'TSModuleBlock']);
export const SKIP_KEYS = new Set(['type', 'start', 'end', 'loc', 'extra', 'range', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'errors', 'tokens']);

export const isFn = (n) => n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration' || n.type === 'ObjectMethod' || n.type === 'ClassMethod' || n.type === 'ClassPrivateMethod';
export const isMember = (n) => n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression';
export const isCall = (n) => n?.type === 'CallExpression' || n?.type === 'OptionalCallExpression';
const isPlainTemplate = (n) => n?.type === 'TemplateLiteral' && n.expressions.length === 0 && typeof n.quasis[0].value.cooked === 'string';
export const isString = (n) => n?.type === 'StringLiteral' || isPlainTemplate(n);
export const stringOf = (n) => (n.type === 'StringLiteral' ? n.value : n.quasis[0].value.cooked);
/** What stands inside `x as T`, `x satisfies T` and `x!`. */
export const bare = (n) => { while (n && (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression')) n = n.expression; return n; };

// ── The file as the parser sees it ───────────────────────────────────────────

const KINDS = /\.(tsx|jsx|js)$/;
const ENDING = /\.(?:tsx|ts|jsx|js)$/;
const NOT_LOOKED = [
  [/(?:^|\/)components\/ui\//, 'ui'],
  [/\.(?:test|spec|cy|e2e)\.[a-z]+$|(?:^|\/)(?:__tests__|__mocks__|tests?|e2e|cypress|playwright)\//, 'test'],
  [/\.stories\.[a-z]+$|(?:^|\/)(?:stories|\.storybook)\//, 'story'],
  [/\.config\.[a-z]+$|(?:^|\/)(?:node_modules|dist|build|out|\.next|\.output|public|supabase|scripts|server|api|functions)\//, 'config'],
  [/(?:^|\/)(?:opengraph-image|twitter-image|icon|apple-icon|sitemap|robots|manifest|middleware)\d*\.[a-z]+$|(?:^|\/)emails?\//, 'notAPage'],
  [/(?:^|\/)kiln\//, 'words'],
];

/** Why a file is not looked at, from its path alone; null when it is. */
export function skippedPath(path) {
  const p = String(path || '');
  if (!KINDS.test(p)) return 'kind';
  for (const [re, why] of NOT_LOOKED) if (re.test(p)) return why;
  return null;
}

/** The same for a file that may hold a list other files show: that one may be a .ts file too. */
const notLooked = (path, options) => (options.shared && Object.hasOwn(options.shared.lists, path) ? null : skippedPath(path));

/** Parse one file and note, for everything in it, what is around it, which name stands for what, and where. */
export function open(text, path) {
  const plugins = /\.tsx$/.test(String(path || 'x.tsx')) ? ['jsx', 'typescript'] : /\.[cm]?ts$/.test(path) ? ['typescript'] : ['jsx'];
  const program = parse(text, { sourceType: 'module', plugins }).program;
  const up = new Map();                 // node -> the node around it
  const refs = new Map();               // name -> the places it is used
  const binds = new Map();              // name -> the places it is made: { node, scope, kind, murky }
  const names = new Set();              // every name in the file, for choosing a new one
  const elements = [], consts = [], inline = [], types = new Map(), asked = [];
  const put = (map, key, value) => { const l = map.get(key); if (l) l.push(value); else map.set(key, [value]); };
  const bound = new Set();
  const made = new Map();               // name -> scope -> the places it is made there

  const bind = (id, scope, kind, murky = false) => {
    if (!id) return;
    if (id.type === 'Identifier') {
      const b = { node: id, scope, kind, murky };
      bound.add(id); put(binds, id.name, b);
      if (!made.has(id.name)) made.set(id.name, new Map());
      put(made.get(id.name), scope, b);
      return;
    }
    if (id.type === 'ObjectPattern') { for (const p of id.properties) bind(p.type === 'RestElement' ? p.argument : p.value, scope, kind, murky); return; }
    if (id.type === 'ArrayPattern') { for (const p of id.elements) bind(p, scope, kind, murky); return; }
    if (id.type === 'AssignmentPattern') { bind(id.left, scope, kind, murky); return; }
    if (id.type === 'RestElement') { bind(id.argument, scope, kind, murky); return; }
    if (id.type === 'TSParameterProperty') bind(id.parameter, scope, kind, murky);
  };
  const isRef = (n, over, key) => {
    if (bound.has(n)) return false;
    const t = over.type;
    if (key === 'property' && (isMember(over) || t === 'JSXMemberExpression')) return !!over.computed;
    if (key === 'key') return !!over.computed;
    if (key === 'name') return t === 'JSXOpeningElement' && (n.type !== 'JSXIdentifier' || !/^[a-z]/.test(n.name));
    if (t === 'JSXNamespacedName' || t === 'MetaProperty' || key === 'label') return false;
    if (t === 'ImportSpecifier' || t === 'ImportDefaultSpecifier' || t === 'ImportNamespaceSpecifier') return false;
    if (t === 'ExportSpecifier') return key === 'local';
    if (t === 'JSXMemberExpression') { let top = over; while (up.get(top)?.type === 'JSXMemberExpression') top = up.get(top); return up.get(top)?.type === 'JSXOpeningElement'; }
    return true;
  };

  const walk = (n, over, key, scope, inType) => {
    up.set(n, over);
    const t = n.type;
    if (t === 'Identifier' || t === 'JSXIdentifier') {
      if (t === 'Identifier' || over.type === 'JSXMemberExpression' || !/^[a-z]/.test(n.name)) names.add(n.name);   // <i> is a tag, not a name
      if (!inType && isRef(n, over, key)) put(refs, n.name, n);
    }
    if (inType && t === 'TSTypeQuery') {          // typeof something, in a type: a use of that something
      let e = n.exprName;
      while (e?.type === 'TSQualifiedName') e = e.left;
      if (e?.type === 'Identifier') put(refs, e.name, e);
    }
    if (t.startsWith('TS') && !VALUE_TS.has(t)) inType = true;
    if (t === 'TSInterfaceDeclaration' || t === 'TSTypeAliasDeclaration') put(types, n.id.name, n);
    let inner = scope;
    if (!inType) {
      if (t === 'JSXElement') elements.push(n);
      if (t === 'ArrayExpression' && key === 'object' && isMember(over) && !over.computed && over.property.name === 'map') inline.push(n);
      if (isFn(n)) {
        if (t === 'FunctionDeclaration') bind(n.id, scope, 'function', over.type !== 'Program' && !over.type.startsWith('Export') && !(over.type === 'BlockStatement' && isFn(up.get(over))));
        if (t === 'FunctionExpression' && n.id) bind(n.id, n, 'function');
        for (const p of n.params) bind(p, n, 'param');
        inner = n;
      } else if (t === 'ClassDeclaration') bind(n.id, scope, 'class');
      else if (t === 'ClassExpression') { if (n.id) bind(n.id, scope, 'class', true); }
      else if (t === 'CatchClause') bind(n.param, scope, 'let', true);
      else if (t === 'TSEnumDeclaration' || t === 'TSModuleDeclaration') bind(n.id, scope, 'const');
      else if (t === 'ImportDeclaration') for (const s of n.specifiers) bind(s.local, scope, 'import');
      else if (t === 'VariableDeclaration') {
        const plain = over.type === 'Program' || over.type === 'ExportNamedDeclaration' || (over.type === 'BlockStatement' && isFn(up.get(over)));
        for (const d of n.declarations) {
          bind(d.id, scope, n.kind, !plain);
          if (n.kind === 'const' && plain && d.id.type === 'Identifier' && d.init) consts.push({ d, exported: over.type === 'ExportNamedDeclaration' });
        }
      } else if (t === 'ExportDefaultDeclaration') consts.push({ d: { id: {}, init: n.declaration }, exported: true });     // export default [ … ]
      else if (isCall(n) && (n.callee.type === 'Import' || n.callee.name === 'require') && n.arguments[0]) asked.push(n);
    }
    for (const k of Object.keys(n)) {
      if (SKIP_KEYS.has(k)) continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, n, k, inner, inType); }
      else if (v && typeof v.type === 'string') walk(v, n, k, inner, inType);
    }
  };
  walk(program, null, null, program, false);

  /** What a name means at a place: its binding, null (not made in this file) or 'murky' (cannot be told for sure). */
  const resolve = (name, at) => {
    const all = made.get(name);
    if (!all) return null;
    for (let n = at; n; n = up.get(n)) {
      const here = all.get(n);
      if (here) return here.length === 1 && !here[0].murky ? here[0] : 'murky';
    }
    return null;
  };
  const used = new Map();               // name -> { by: binding -> its uses, murky: uses that cannot be told }
  /** In one of Kiln's own marks: `services.indexOf(service)` there names a place, and is no use the app makes of it. */
  const inMark = (r) => { for (let n = r; n && !/Statement$|^Program$/.test(n.type); n = up.get(n)) if (n.type === 'JSXAttribute') return MARKS.includes(n.name.name); return false; };
  /** Every use of the thing a binding made; null when one of them cannot be told for sure. */
  const usesOf = (b) => {
    const name = b.node.name;
    if (!used.has(name)) {
      const all = { by: new Map(), murky: [] };
      for (const r of refs.get(name) || []) { if (inMark(r)) continue; const to = resolve(name, r); if (to === 'murky') all.murky.push(r); else if (to) put(all.by, to, r); }
      used.set(name, all);
    }
    const { by, murky } = used.get(name);
    for (const r of murky) for (let n = r; n; n = up.get(n)) if (n === b.scope) return null;   // elsewhere it cannot be this one
    return by.get(b) || [];
  };
  const bindingAt = (id) => (binds.get(id.name) || []).find(b => b.node === id) || null;
  const steady = (b) => b.kind === 'const' || (b.kind === 'param' && (usesOf(b) || [null]).every(r => r && up.get(r).type !== 'AssignmentExpression' && up.get(r).type !== 'UpdateExpression'));

  const breaks = [];
  for (let k = text.indexOf('\n'); k >= 0; k = text.indexOf('\n', k + 1)) breaks.push(k);
  const lineOf = (pos) => { let lo = 0, hi = breaks.length; while (lo < hi) { const m = (lo + hi) >> 1; if (breaks[m] < pos) lo = m + 1; else hi = m; } return lo + 1; };
  return { path, text, program, up, refs, names, elements, consts, inline, types, asked, resolve, usesOf, bindingAt, steady, lineOf };
}

// ── Words as React shows them ────────────────────────────────────────────────

const ODD_SPACE = /[\v\f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;
const CODE_REF = /&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));/g;

/**
 * The text of a piece of JSX as React shows it: lines are trimmed and joined
 * with one space, lines with nothing on them vanish, space at the outer ends
 * stays when it is on the line of a tag, and character references are read.
 * Null for the few cases in which Babel, TypeScript, esbuild and SWC do not all
 * do the same: a tab between words, a rare space at the end of a line, white
 * space written as a character reference.
 */
export function shownText(value, raw) {
  if (/[\u2028\u2029\v\f]/.test(raw)) return null;
  for (const m of raw.matchAll(CODE_REF)) {
    const c = m[1] ? parseInt(m[1], 16) : parseInt(m[2], 10);
    if (!(c > 32) || c === 0x85 || c === 0x2028 || c === 0x2029 || c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff)) return null;
  }
  const trim = (s) => s.split(/\r\n|\n|\r/).map((l, i, all) => {
    if (i > 0) l = l.replace(/^[ \t]+/, '');
    if (i < all.length - 1) l = l.replace(/[ \t]+$/, '');
    return l;
  });
  const lines = trim(raw);
  for (let i = 0; i < lines.length; i++) {
    if (i > 0 && ODD_SPACE.test(lines[i].charAt(0))) return null;
    if (i < lines.length - 1 && ODD_SPACE.test(lines[i].slice(-1))) return null;
  }
  const out = trim(value).filter(Boolean).join(' ');
  return out.includes('\t') ? null : out;
}

/** The content of an element, piece by piece: words, code, tags. Text that React does not show is `blank`. */
function contentOf(f, el) {
  const parts = [];
  let odd = false, code = false, tags = false, note = false;
  for (const c of el.children) {
    if (c.type === 'JSXText') {
      const s = shownText(c.value, f.text.slice(c.start, c.end));
      if (s === null) { odd = true; parts.push({ node: c, words: '' }); } else parts.push(s ? { node: c, words: s } : { node: c, blank: true });
    } else if (c.type === 'JSXExpressionContainer') {
      if (c.expression.type === 'JSXEmptyExpression') { note = true; parts.push({ node: c, note: true }); }
      else if (isString(c.expression)) parts.push({ node: c, words: stringOf(c.expression) });
      else { code = true; parts.push({ node: c, code: c.expression }); }
    } else if (c.type === 'JSXSpreadChild') { code = true; parts.push({ node: c, code: c.expression }); }
    else { tags = true; parts.push({ node: c, tag: true }); }
  }
  const words = parts.some(p => p.words && WORDY.test(p.words)) || odd;
  return { parts, odd, code, tags, note, words };
}

/**
 * The words that stand together in an element's content, each run with the place
 * it takes in the code. Space React does not show (a line break with the space
 * around it) stays outside that place, so the code keeps its lines.
 */
function runsOf(f, content) {
  const runs = [];
  let now = [];
  const close = () => {
    while (now.length && now[0].blank) now.shift();
    while (now.length && now[now.length - 1].blank) now.pop();
    if (now.length) {
      const a = now[0].node, b = now[now.length - 1].node;
      let start = a.start, end = b.end;
      if (a.type === 'JSXText') { const m = /^[ \t\r\n]*/.exec(f.text.slice(a.start, a.end))[0]; if (/[\r\n]/.test(m)) start += m.length; }
      if (b.type === 'JSXText') { const m = /[ \t\r\n]*$/.exec(f.text.slice(b.start, b.end))[0]; if (/[\r\n]/.test(m)) end -= m.length; }
      runs.push({ start, end, words: now.map(p => p.words || '').join(''), parts: [...now] });
    }
    now = [];
  };
  for (const p of content.parts) { if (p.blank || p.words !== undefined) now.push(p); else close(); }
  close();
  return runs;
}

/** Which of the element's children each of these runs is, once it is one piece: blank lines and notes are no children. */
function childrenAt(content, runs) {
  const first = new Map(runs.map((r, i) => [r.parts[0], i])), rest = new Set(runs.flatMap(r => r.parts.slice(1)));
  const at = [];
  let n = 0;
  for (const p of content.parts) {
    if (p.blank || p.note || rest.has(p)) continue;
    if (first.has(p)) at[first.get(p)] = n;
    n++;
  }
  return at;
}

// ── Which element a mark ends up on ──────────────────────────────────────────

/** Where a name was imported from: { from, name } with 'default' and '*' for the other two kinds; null when it was not. */
export function importOf(f, name, at) {
  const b = f.resolve(name, at);
  if (!b || b === 'murky' || b.kind !== 'import') return null;
  const s = f.up.get(b.node), d = f.up.get(s);
  const what = s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : (s.imported.name ?? s.imported.value);
  return { from: d.source.value, name: what };
}

/** The file an import names, without its ending, as the possible paths from the repository's root. */
function importedPaths(from, path, base) {
  const root = base ? `${base}/` : '';
  let full;
  if (/^[@~]\//.test(from)) return [`${root}src/${from.slice(2)}`, `${root}${from.slice(2)}`, `${root}app/${from.slice(2)}`].map(p => p.replace(KINDS, ''));
  if (from.startsWith('./') || from.startsWith('../')) {
    const at = path.split('/').slice(0, -1);
    for (const s of from.split('/')) { if (s === '..') { if (!at.length) return []; at.pop(); } else if (s !== '.' && s) at.push(s); }
    full = at.join('/');
  } else if (from.startsWith('src/') || from.startsWith('components/')) full = root + from;
  return full ? [full.replace(KINDS, '')] : [];
}

export const nameOf = (n) => (n.type === 'JSXIdentifier' ? n.name : n.type === 'JSXMemberExpression' ? `${nameOf(n.object)}.${n.property.name}` : '');
export const attrNamed = (el, name) => el.openingElement.attributes.find(a => a.type === 'JSXAttribute' && a.name.name === name);
const attrText = (a) => (a?.value?.type === 'StringLiteral' ? a.value.value : a?.value?.type === 'JSXExpressionContainer' && isString(a.value.expression) ? stringOf(a.value.expression) : '');

/**
 * Is this one of the app's own parts that hand their attributes on (passingParts)? 'on' the very element that shows the
 * words, 'in' when the words are somewhere inside that element, null when neither.
 */
function partOf(f, el, opts) {
  const n = el.openingElement.name;
  if (!opts.passes || n.type !== 'JSXIdentifier' || /^[a-z]/.test(n.name) || attrNamed(el, 'asChild')) return null;
  const from = importOf(f, n.name, el);
  if (!from || LINKS[from.from]) return null;
  for (const p of importedPaths(from.from, opts.path || '', opts.base || '')) {
    const list = opts.passes[p] || opts.passes[`${p}/index`];
    if (list) return list.includes(from.name) ? 'on' : list.includes(`${from.name}>`) ? 'in' : null;
  }
  return null;
}
const attrFor = (f, el, opts) => (partOf(f, el, opts) === 'in' ? INSIDE_ATTR : SOURCE_ATTR);

/** The tag of an element of the page, the name of a part that hands its attributes on to one, or null. */
function landsOn(f, el, opts) {
  const n = el.openingElement.name;
  if (n.type === 'JSXIdentifier' && /^[a-z]/.test(n.name)) return n.name;
  if (n.type === 'JSXMemberExpression') {
    if (n.object.type !== 'JSXIdentifier' || !/^[a-z][a-z0-9]*$/.test(n.property.name)) return null;
    const from = importOf(f, n.object.name, el);
    const motion = from && ((MOTION.has(from.from) && (from.name === 'motion' || from.name === 'm')) || (MOTION_SPACE.has(from.from) && from.name === '*'));
    return motion ? n.property.name : null;
  }
  if (n.type !== 'JSXIdentifier') return null;
  const from = importOf(f, n.name, el);
  if (!from || attrNamed(el, 'asChild')) return null;
  if (LINKS[from.from]?.includes(from.name)) return attrNamed(el, 'legacyBehavior') || attrNamed(el, 'passHref') ? null : 'a';
  return partOf(f, el, opts) ? 'span' : null;
}

const MARKS = [SOURCE_ATTR, PIECES_ATTR, INSIDE_ATTR, ATTRS_ATTR];
const isMark = (name) => /^data-(?:kiln|cms)(?:-|$)/.test(name);
const marks = (el) => el.openingElement.attributes.some(a => a.type === 'JSXAttribute' && typeof a.name.name === 'string' && isMark(a.name.name) && a.name.name !== ATTRS_ATTR);

/** Is this place inside something React draws as a component: a function or class with a capital letter, or the file's default export? */
function inComponent(f, el) {
  for (let n = f.up.get(el); n; n = f.up.get(n)) {
    if (n.type === 'ClassMethod' && n.key?.name === 'render') return true;
    if (!isFn(n)) continue;
    if (n.type === 'ObjectMethod') continue;
    if (n.id && /^[A-Z]/.test(n.id.name)) return true;
    let o = f.up.get(n);
    while (isCall(o) && o.arguments[0] && !isMember(f.up.get(o))) { if (!/^(?:React\.)?(?:memo|forwardRef|observer)$/.test(f.text.slice(o.callee.start, o.callee.end))) break; o = f.up.get(o); }
    if (o?.type === 'ExportDefaultDeclaration') return true;
    if (o?.type === 'VariableDeclarator' && o.id.type === 'Identifier' && /^[A-Z]/.test(o.id.name)) return true;
    if (o?.type === 'ObjectProperty' && /^(?:component|\w+Component)$/.test(o.key?.name || '')) return true;
  }
  return false;
}

/**
 * Can the words of this element carry a mark? Null when it can, else the
 * reason. 'unseen' is for places whose words are not on the page as elements.
 */
export function whyNot(f, el, opts, own = true) {
  const name = nameOf(el.openingElement.name);
  if (UNSEEN.has(name) || MACROS.has(name)) return 'unseen';
  for (let n = f.up.get(el); n; n = f.up.get(n)) {
    if (n.type !== 'JSXElement') continue;
    const over = nameOf(n.openingElement.name);
    if (UNSEEN.has(over) || MACROS.has(over)) return 'unseen';
    if (marks(n) && !attrNamed(n, PIECES_ATTR)) return 'marked';
  }
  if (own && marks(el)) return 'marked';
  if (attrNamed(el, 'ref')) return 'fromCode';           // code holds on to this element: a counter, a typing effect
  if (ICON_CLASS.test(attrText(attrNamed(el, 'className')))) return 'unseen';   // an icon's name, or words only a screen reader says
  const tag = landsOn(f, el, opts);
  if (tag === null) return 'otherPart';
  if (!TEXT.has(tag)) return 'otherTag';
  for (const a of el.openingElement.attributes) {
    // The content written between the tags wins over a spread's, and the mark goes after it.
    if (a.type === 'JSXSpreadAttribute') { if (/kiln|data-cms/.test(f.text.slice(a.start, a.end))) return 'marked'; continue; }
    if (a.name.type !== 'JSXIdentifier' || ['children', 'dangerouslySetInnerHTML', 'contentEditable'].includes(a.name.name)) return 'fromCode';
  }
  return inComponent(f, el) ? null : 'outside';
}

// ── Pictures and links ───────────────────────────────────────────────────────

/** A picture the file imports: `hero`, of `import hero from "@/assets/hero.jpg"`. */
function importedPicture(f, n) {
  const from = n?.type === 'Identifier' ? importOf(f, n.name, n) : null;
  return !!from && from.name === 'default' && PICTURE_ENDING.test(from.from);
}

/** The address a piece of code is: { words } for a string, { words, own } with the picture the code brings, null when Kiln cannot take it. */
export function addressOf(f, n, kind) {
  const good = kind === 'src' ? isPictureAddress : kind === 'href' ? isLinkAddress : () => true;
  if (isString(n)) return good(stringOf(n)) ? { words: stringOf(n) } : null;
  if (kind !== 'src') return null;
  if (importedPicture(f, n)) return { words: '', own: n };
  // Another picture put in its place, as withWordsBack writes it: `"/images/new.jpg" || hero`.
  if (n?.type !== 'LogicalExpression' || n.operator !== '||' || !isString(n.left) || !importedPicture(f, n.right)) return null;
  const words = stringOf(n.left);
  return words === '' || good(words) ? { words, own: n.right, left: n.left } : null;
}

/** The code of an attribute, without what it says for an empty value: `p.image` of `src={p.image || "/placeholder.svg"}`. */
function codeOf(attr) {
  if (attr?.value?.type === 'StringLiteral') return attr.value;
  const n = attr?.value?.type === 'JSXExpressionContainer' ? attr.value.expression : null;
  return n?.type === 'LogicalExpression' && n.operator === '||' && isString(n.right) ? n.left : n;
}

/** Does a click on this link do what its address says? Not where the handler stops it, or cannot be read. */
function followsAddress(f, el) {
  const a = attrNamed(el, 'onClick');
  if (!a) return true;
  let n = a.value?.type === 'JSXExpressionContainer' ? a.value.expression : null;
  if (n?.type === 'Identifier') {
    const b = f.resolve(n.name, n);
    if (!b || b === 'murky') return false;
    n = b.kind === 'function' ? f.up.get(b.node) : b.kind === 'const' ? f.up.get(b.node)?.init : null;
  }
  return !!n && isFn(n) && !/preventDefault|return false/.test(f.text.slice(n.start, n.end));
}

const ROUTER_LINKS = new Set(['react-router-dom', 'react-router', '@tanstack/react-router']);
/** A picture or a link of the page: { kind: 'src' | 'href', name: the attribute that holds its address }, or null. */
function addressed(f, el) {
  const n = el.openingElement.name;
  const from = n.type === 'JSXIdentifier' && !/^[a-z]/.test(n.name) ? importOf(f, n.name, el) : null;
  if (from?.from === 'next/image' && from.name === 'default') return { kind: 'src', name: 'src', next: true };
  const tag = landsOn(f, el, {});
  if (tag === 'img') return { kind: 'src', name: 'src' };
  if (tag !== 'a') return null;
  return { kind: 'href', name: ROUTER_LINKS.has(from?.from) ? 'to' : 'href', from: from?.from };
}

/** The same, where nothing but the address decides what is shown or where it leads; `as` is its name in the mark. `again`: an earlier pass marked its address, and maybe its words, for a list of another file. */
function canAddress(f, el, opts, again = false) {
  if (opts.attrs === false) return null;
  const on = addressed(f, el);
  if (!on || !attrNamed(el, on.name) || (marks(el) && !(again && [SOURCE_ATTR, INSIDE_ATTR].some(x => attrNamed(el, x))))) return null;
  const all = el.openingElement.attributes;
  if (all.some(a => a.type !== 'JSXAttribute' || a.name.type !== 'JSXIdentifier')) return null;     // a spread may hold another one
  const has = (...names) => names.some(x => attrNamed(el, x));
  if (has('ref', 'dangerouslySetInnerHTML')) return null;
  for (let n = f.up.get(el); n; n = f.up.get(n)) {
    if (n.type !== 'JSXElement') continue;
    const over = nameOf(n.openingElement.name);
    if (UNSEEN.has(over) || MACROS.has(over) || over === 'picture' || (marks(n) && !attrNamed(n, PIECES_ATTR))) return null;
  }
  if (!inComponent(f, el)) return null;
  if (on.kind === 'src') {
    if (has('srcSet', 'onError', 'onLoad', 'loader', 'placeholder', 'overrideSrc')) return null;
    // A plain address has no size of its own for Next.js, which fails without one.
    return on.next && !has('fill') && !(has('width') && has('height')) ? null : { ...on, as: 'src' };
  }
  if (has('download') || !followsAddress(f, el)) return null;
  if (on.from === '@tanstack/react-router') return has('params', 'search', 'hash', 'from', 'mask') ? null : { ...on, as: 'page' };
  return on.from === 'next/link' && opts.typedRoutes ? null : { ...on, as: 'href' };
}

// ── Lists (and objects) written out in the file ──────────────────────────────
//
// `const features = [{ icon: Zap, title: "Fast" }, …]`. A string in it can be
// moved when every use of it in the file is known, at least one of them is an
// element whose whole content it is, and no other use decides anything. The
// uses are followed from the list's name: through `.map(` with the function
// written right there, `.title`, `{ title }`, a const that stands for an item,
// `list[active]`, and into lists inside items. Anything else done with a thing
// (handed to a function or a component, spread, filtered, sorted, compared, its
// type asked for) spoils that thing and everything in it.

const GOOD_METHODS = new Set(['charAt', 'slice', 'substring', 'toUpperCase', 'toLowerCase', 'trim']);   // they answer with a string whatever the words are

function followLists(f, opts) {
  const roots = [];
  for (const { d, exported } of f.consts) {
    const init = bare(d.init);
    if (!d.id.name || !(init.type === 'ArrayExpression' || init.type === 'ObjectExpression' || isString(init))) continue;
    if (d.id.name === '__proto__' || !(holdsString(init) || holdsPicture(f, init))) continue;
    const root = { name: d.id.name, d, places: new Map(), indexes: [], because: exported ? 'exported' : null };
    roots.push(root);
    const b = f.bindingAt(d.id);
    const uses = b && !b.murky && !exported ? f.usesOf(b) : null;
    if (!uses) { root.because ??= 'name'; continue; }
    const start = { root, steps: [], values: [{ node: init, at: [] }], missing: 0 };
    for (const u of uses) use(f, opts, u, start);
  }
  // `{["One", "Two"].map((x) => …)}`: written straight into the page, so nothing else can use it.
  for (const n of f.inline) {
    if (!(holdsString(n) || holdsPicture(f, n))) continue;
    const root = { name: 'list', d: { init: n, id: {} }, places: new Map(), indexes: [], because: null };
    roots.push(root);
    use(f, opts, n, { root, steps: [], values: [{ node: n, at: [] }], missing: 0 });
  }
  return roots;
}

/** Words, or words that were moved already: read again, a changed list is still the same list. */
export const holdsString = (n) => isString(n) || !!wordsPlace(n) || (n?.type === 'ArrayExpression' ? n.elements.some(e => holdsString(bare(e))) : n?.type === 'ObjectExpression' ? n.properties.some(p => p.type === 'ObjectProperty' && holdsString(bare(p.value))) : false);
export const holdsPicture = (f, n) => importedPicture(f, n) || (n?.type === 'ArrayExpression' ? n.elements.some(e => holdsPicture(f, bare(e))) : n?.type === 'ObjectExpression' ? n.properties.some(p => p.type === 'ObjectProperty' && holdsPicture(f, bare(p.value))) : false);
export const placeKey = (cur) => cur.steps.map(s => (s.key !== undefined ? s.key : '*')).join('/');
export function placeOf(cur) {
  const key = placeKey(cur);
  let p = cur.root.places.get(key);
  if (!p) cur.root.places.set(key, p = { key, showings: [], addresses: [], alts: [], said: false, asked: false, spoiled: false, guards: [], values: new Map(), missing: 0 });
  for (const v of cur.values) p.values.set(v.node, v);
  p.steps ??= cur.steps;
  p.missing = Math.max(p.missing, cur.missing);
  return p;
}
/** Leave this and everything in it alone; `at` is the code that is the reason, for whoever asks. */
export const spoil = (cur, at) => { const p = placeOf(cur); p.spoiled = true; p.because ??= cur.root.wide ? standsFor(cur.root, at) : at; };
/** Fine for an address, which may be compared with another; words are left alone then. */
export const ask = (cur, at) => { const p = placeOf(cur); p.asked = true; p.because ??= cur.root.wide ? standsFor(cur.root, at) : at; };
export function kindOf(f, cur) {
  if (!cur.values.length) return 'none';
  if (cur.values.every(v => v.node.type === 'ArrayExpression' && v.node.elements.every(e => e && e.type !== 'SpreadElement'))) return 'array';
  if (cur.values.every(v => v.node.type === 'ObjectExpression' && v.node.properties.every(p => (p.type === 'ObjectProperty' || p.type === 'ObjectMethod') && !p.computed))) return 'object';
  if (cur.values.every(v => isString(v.node) || addressOf(cur.root.f || f, v.node, 'src'))) return 'string';
  return 'other';
}
/** The same thing one step in: the value under a key. */
export function under(cur, key) {
  const values = [];
  let missing = 0;
  for (const v of cur.values) {
    const all = v.node.properties.filter(p => (p.key.name ?? p.key.value) === key);
    if (!all.length) { missing++; continue; }
    const p = all[all.length - 1];
    values.push({ node: p.type === 'ObjectProperty' ? bare(p.value) : p, at: [...v.at, key] });
  }
  return { root: cur.root, steps: [...cur.steps, { key }], values, missing, copy: cur.copy, typed: cur.typed };
}
/** The same thing one step in: the items of an array, by an index, or the one at `n`. */
export function items(cur, index, n) {
  if (cur.loose) return pickItems(cur);             // not in the order they are written in: the item itself says which one it is
  const values = [];
  for (const v of cur.values) v.node.elements.forEach((e, i) => { if (n === undefined || i === n) values.push({ node: bare(e), at: [...v.at, i] }); });
  return { root: cur.root, steps: [...cur.steps, n === undefined ? { index } : { n }], values, missing: 0, copy: cur.copy, typed: cur.typed };
}

/** One use of a followed thing: `node` is where the code names it. */
export function use(f, opts, node, cur) {
  let over = f.up.get(node);
  while (over.type === 'TSNonNullExpression') { node = over; over = f.up.get(over); }
  const kind = kindOf(f, cur);
  if (cur.root.wide && wentElsewhere(f, cur, node)) return;
  if (kind === 'none' || kind === 'other') return spoil(cur, over);
  if (cur.root.wide && goesOn(f, opts, node, over, kind, cur)) return;

  if (over.type === 'VariableDeclarator' && over.init === node && f.up.get(over).kind === 'const') return give(f, opts, over.id, cur);
  if ((isMember(over) || over.type === 'JSXMemberExpression') && over.object === node) {
    const key = !over.computed ? over.property.name : isString(over.property) ? stringOf(over.property) : null;
    if (kind === 'array') {
      if (key === 'length') return;
      const call = f.up.get(over);
      if (key === 'map' && isCall(call) && call.callee === over) return follow(f, opts, call, cur);
      if (over.computed && over.property.type === 'NumericLiteral') return use(f, opts, over, items(cur, null, over.property.value));
      if (over.computed && over.property.type === 'Identifier') {
        const b = f.resolve(over.property.name, over);
        if (b && b !== 'murky' && f.steady(b)) return use(f, opts, over, items(cur, { binding: b, name: b.node.name }));
      }
      return spoil(cur, over);
    }
    if (kind === 'object') {
      if (key === null) return spoil(cur, over);
      if (!cur.values.some(v => v.node.properties.some(p => (p.key.name ?? p.key.value) === key))) {
        // Nothing stands there. A method every object has, or one nobody knows, is given the whole of it all the same.
        if (cur.root.wide && (key in {} || (isCall(f.up.get(over)) && f.up.get(over).callee === over))) spoil(cur, over);
        return;
      }
      const sub = under(cur, key);
      return over.type === 'JSXMemberExpression' ? spoil(sub, over) : use(f, opts, over, sub);
    }
  }
  if (kind === 'string') return word(f, opts, node, cur);
  spoil(cur, over);
}

/** A name, or `{ title, icon: Icon }`, that now stands for the thing. */
export function give(f, opts, id, cur) {
  if (id.typeAnnotation) fits(f, id.typeAnnotation, cur);
  if (id.type === 'Identifier') {
    if (cur.root.wide) return leavesFile(f, opts, id, cur);
    const b = f.bindingAt(id), uses = b && !b.murky ? f.usesOf(b) : null;
    if (!uses || f.up.get(f.up.get(f.up.get(id)))?.type === 'ExportNamedDeclaration') return spoil(cur, id);
    for (const u of uses) use(f, opts, u, cur);
    return;
  }
  if (id.type !== 'ObjectPattern' || kindOf(f, cur) !== 'object' || id.properties.some(p => p.type === 'RestElement' || p.computed)) return spoil(cur, id);
  for (const p of id.properties) {
    const sub = under(cur, p.key.name ?? p.key.value);
    if (!sub.values.length) continue;
    if (p.value.type === 'Identifier' || p.value.type === 'ObjectPattern') give(f, opts, p.value, sub); else spoil(sub, p);
  }
}

/** `list.map((item, i) => …)`. */
function follow(f, opts, call, cur) {
  const fn = call.arguments[0];
  if (call.arguments.length !== 1 || !(fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression') || fn.async || fn.generator || fn.params.length > 2) return spoil(cur, call);
  if (!fn.params.length) return;
  const [item, second] = fn.params;
  if (item.type !== 'Identifier' && item.type !== 'ObjectPattern') return spoil(cur, call);
  if (item.typeAnnotation && (cur.root.d.init.type === 'TSAsExpression' || (cur.root.wide && cur.root.asConst))) return spoil(cur, call);   // `as const` with a type of its own at the item
  let index;
  if (second) {
    if (second.type !== 'Identifier' || second.optional) return spoil(cur, call);
    const b = f.bindingAt(second);
    if (!b || !f.steady(b)) return spoil(cur, call);
    index = { binding: b, name: second.name };
  } else {
    index = cur.root.indexes.find(x => x.fn === fn);
    if (!index) cur.root.indexes.push(index = { fn, after: item, name: null });   // one is added when the change is made
  }
  give(f, opts, item, items(cur, index));
}

/** One use of a string: does an element show it, is it harmless, or does something hang on it? */
export function word(f, opts, node, cur) {
  const place = placeOf(cur), wide = cur.root.wide;
  let n = node, over = f.up.get(n), whole = !cur.part, orElse = false;
  for (;;) {
    // What a string method answers, when it answers whatever the words are: initials, capitals, the first letters.
    if (isMember(over) && over.object === n) {
      whole = false;
      if (over.computed) { if (over.property.type !== 'NumericLiteral') return spoil(cur, over); n = over; over = f.up.get(n); if (isMember(over) && over.object === n) return spoil(cur, over); continue; }
      const call = f.up.get(over), m = over.property.name;
      if (wide && m === 'length') return;                                        // how many letters, or whether there are any
      if (!isCall(call) || call.callee !== over) return spoil(cur, over);
      if (n === node && ASKS.has(m)) return ask(cur, over);
      if (m === 'split') { const end = initials(f, call); if (!end) return spoil(cur, over); n = end; over = f.up.get(n); continue; }
      if (!GOOD_METHODS.has(m) || !call.arguments.every(a => a.type === 'NumericLiteral')) return spoil(cur, over);
      n = call; over = f.up.get(n); continue;
    }
    if (over.type === 'TemplateLiteral' || (over.type === 'BinaryExpression' && over.operator === '+')) { whole = false; n = over; over = f.up.get(n); continue; }
    if (over.type === 'ConditionalExpression' && over.test !== n) { whole = false; n = over; over = f.up.get(n); continue; }
    if (over.type === 'LogicalExpression' && over.operator === '&&' && over.right === n) { whole = false; n = over; over = f.up.get(n); continue; }
    if (n === node && over.type === 'LogicalExpression' && over.operator === '||' && over.left === n && isString(over.right)) { orElse = true; n = over; over = f.up.get(n); continue; }
    break;
  }
  if (n === node && ((over.type === 'BinaryExpression' && /^[!=]==?$/.test(over.operator)) || (isCall(over) && over.arguments.includes(n) && asksOnly(over)))) {
    if (isCall(over) && over.callee.type === 'Identifier') fits(f, typeAsked(f, over, n), cur);
    return ask(cur, over);
  }
  // Only asked whether there are any words.
  if ((n === node || (wide && f.up.get(node) === n && n.type === 'LogicalExpression' && n.right === node && n.operator === '&&')) && ((over.type === 'LogicalExpression' && over.operator === '&&' && over.left === n) || (over.type === 'ConditionalExpression' && over.test === n))) { place.guards.push({ start: over.start, end: over.end, path: f.path }); return; }
  if (over.type !== 'JSXExpressionContainer') {
    if (wide && saysOfPage(f, n)) { place.said = true; return; }
    return spoil(cur, over);
  }
  const holder = f.up.get(over);
  if (holder.type === 'JSXAttribute') {
    const name = holder.name.name, el = f.up.get(holder), at = f.up.get(el);
    const on = whole && (name === 'src' || name === 'href' || name === 'to' || name === 'alt') ? canAddress(f, at, opts, wide && !!attrNamed(at, ATTRS_ATTR)) : null;
    const shown = (kind, as) => ({ el: at, attr: holder, kind, as, steps: cur.steps, ...(wide && cur.root.shows(f, at, cur, holder)) });
    if (on?.name === name) { place.addresses.push(shown(on.kind, on.as)); return; }
    if (orElse) return spoil(cur, f.up.get(node));
    if (on && name === 'alt') { place.alts.push(shown('alt', 'alt')); return; }
    if (name === 'key' && opts.keys !== false) return;
    if (SAID_ATTRS.has(name) && (name !== 'title' || /^[a-z]/.test(nameOf(el.name)))) { place.said = true; return; }
    if (wide && goesOn(f, opts, over, holder, 'string', { ...cur, part: cur.part || !whole })) return;
    return spoil(cur, over);
  }
  if (orElse) return spoil(cur, f.up.get(node));
  place.said = true;
  if (holder.type === 'JSXFragment') return;
  const lands = landsOn(f, holder, opts);
  if (lands === null || VALUES.has(lands)) return spoil(cur, over);   // handed to another component, which may do anything with it, or a form's value
  const c = contentOf(f, holder);
  if (whole && !c.words && !c.tags && !c.note && c.parts.filter(p => p.code).length === 1 && !c.parts.some(p => p.words) && whyNot(f, holder, opts, !wide) === null) {
    place.showings.push({ el: holder, steps: cur.steps, ...(wide && cur.root.shows(f, holder, cur, null)) });
  }
}

// Questions about an address that any address answers: is it the page that is open, does it lead away?
const ASKS = new Set(['startsWith', 'endsWith', 'includes']);
const asksOnly = (call) => (isMember(call.callee) ? !call.callee.computed && ASKS.has(call.callee.property.name) : /^is[A-Z]/.test(call.callee.name || ''));

/** `name.split(" ").map((n) => n[0]).join("")`: the call that ends it, or null for anything else done with the pieces. */
function initials(f, split) {
  if (split.arguments.length !== 1 || !isString(split.arguments[0])) return null;
  const next = (call, name) => { const m = f.up.get(call), c = f.up.get(m); return isMember(m) && m.object === call && !m.computed && m.property.name === name && isCall(c) && c.callee === m ? c : null; };
  const map = next(split, 'map'), fn = map?.arguments[0];
  if (!map || fn?.type !== 'ArrowFunctionExpression' || fn.params.length !== 1 || fn.params[0].type !== 'Identifier') return null;
  const b = fn.body, one = fn.params[0].name;
  const first = (isMember(b) && b.computed && b.object.name === one && b.property.type === 'NumericLiteral')
    || (isCall(b) && isMember(b.callee) && b.callee.object.name === one && b.callee.property.name === 'charAt' && b.arguments.every(a => a.type === 'NumericLiteral'));
  const join = first ? next(map, 'join') : null;
  return join && join.arguments.every(isString) ? join : null;
}

// ── What a list's written type says about a string in it ─────────────────────

/** The type of that name, and the file it is written in: { f, node }; null when there is none, or more than one. */
function typeCalled(f, name) {
  const own = f.types.get(name);
  return own ? (own.length === 1 ? { f, node: own[0] } : null) : f.app ? typeElsewhere(f, name) : null;
}

/** Does the type at `steps` inside `type` take any string? Unknown is no. */
function takesString(f, type, steps, optional = false, depth = 0) {
  if (!type || depth > 20) return false;
  if (type.type === 'TSTypeAnnotation') return takesString(f, type.typeAnnotation, steps, optional, depth + 1);
  if (type.type === 'TSParenthesizedType' || (type.type === 'TSTypeOperator' && type.operator === 'readonly')) return takesString(f, type.typeAnnotation, steps, optional, depth + 1);
  if (type.type === 'TSAnyKeyword') return true;
  const name = type.type === 'TSTypeReference' ? f.text.slice(type.typeName.start, type.typeName.end) : null;
  const given = type.typeArguments?.params || type.typeParameters?.params;
  if (!steps.length) {
    if (type.type === 'TSStringKeyword' || (name && /^(?:React\.)?ReactNode$/.test(name))) return true;
    if (type.type === 'TSUnionType') return type.types.some(t => t.type === 'TSStringKeyword');
    if (name && !given) { const own = typeCalled(f, name); return own?.node.type === 'TSTypeAliasDeclaration' && takesString(own.f, own.node.typeAnnotation, steps, optional, depth + 1); }
    return false;
  }
  const [step, ...rest] = steps;
  if (step.key === undefined) {
    if (type.type === 'TSArrayType') return takesString(f, type.elementType, rest, optional, depth + 1);
    if ((name === 'Array' || name === 'ReadonlyArray') && given?.length === 1) return takesString(f, given[0], rest, optional, depth + 1);
  }
  if (name && !given) {
    const own = typeCalled(f, name);
    if (!own) return false;
    return own.node.type === 'TSInterfaceDeclaration' ? takesString(own.f, own.node.body, steps, optional, depth + 1) : takesString(own.f, own.node.typeAnnotation, steps, optional, depth + 1);
  }
  if (name === 'Record' && given?.length === 2) return takesString(f, given[1], rest, optional, depth + 1);
  if (step.key === undefined) return false;
  const members = type.type === 'TSInterfaceBody' ? type.body : type.type === 'TSTypeLiteral' ? type.members : null;
  const m = members?.find(x => x.type === 'TSPropertySignature' && !x.computed && (x.key.name ?? x.key.value) === step.key);
  return !!m && takesString(f, m.typeAnnotation, rest, optional, depth + 1);
}

/** The first type a call is given: `useState<Service>(…)`. */
export const typeGiven = (call) => (call.typeArguments || call.typeParameters)?.params[0] || null;
/** The type a function of this file asks for where it is given `n`; null when that cannot be told. */
function typeAsked(f, call, n) {
  const b = f.resolve(call.callee.name, call), over = b && b !== 'murky' ? f.up.get(b.node) : null, fn = b?.kind === 'function' ? over : b?.kind === 'const' ? over?.init : null;
  return (fn && isFn(fn) && fn.params[call.arguments.indexOf(n)]?.typeAnnotation) || null;
}
const isConst = (f, n) => n.type === 'TSAsExpression' && f.text.slice(n.typeAnnotation.start, n.typeAnnotation.end) === 'const';
/** Is this string its own type: one under `as const`, or a const (or default) that is nothing but the string? */
function ownType(f, node) {
  for (let n = node, over = f.up.get(n); over; n = over, over = f.up.get(n)) {
    if (isConst(f, over)) return true;
    if (over.type === 'VariableDeclarator') return !over.id.typeAnnotation && bare(over.init) === node;
    if (!/^(?:Object|Array)Expression$|^ObjectProperty$|^TS\w+Expression$/.test(over.type)) return over.type === 'ExportDefaultDeclaration' && bare(over.declaration) === node;
  }
  return false;
}
/**
 * A followed thing goes where the code writes a type (`type`, in the file f; null for one that cannot be told), under
 * `keys` there. A string that is its own type fits `"Bread" | "Cake"` and no longer does once it is read from a file:
 * it stays in the code unless that type takes any string.
 */
export function fits(f, type, cur, keys = []) {
  if (cur.part || !/\.(?:[cm]?ts|tsx)$/.test(f.path || '')) return;
  const home = cur.root.f || f;
  const look = (n, at, way) => {
    n = bare(n);
    if (n?.type === 'ArrayExpression') n.elements.forEach((e, i) => look(e, [...at, i], [...way, {}]));
    else if (n?.type === 'ObjectExpression') { for (const p of n.properties) if (p.type === 'ObjectProperty' && !p.computed) { const key = p.key.name ?? p.key.value; look(p.value, [...at, key], [...way, { key }]); } }
    else if (isString(n) && ownType(home, n) && !takesString(f, type, [...keys.map(key => ({ key })), ...way])) spoil({ ...cur, steps: [...cur.steps, ...way], values: [{ node: n, at }] }, type || 'type');
  };
  if (cur.root.wide) cur.root.now = f;
  for (const v of cur.values) look(v.node, v.at, []);
}
/** May this string be read from a file as far as the types written around it go, from its own quotes to the whole list? */
function wrapped(f, node) {
  const way = [];
  for (let n = node, over = f.up.get(n); over; n = over, over = f.up.get(n)) {
    if (over.type === 'ObjectProperty') way.unshift({ key: over.key.name ?? over.key.value });
    else if (over.type === 'ArrayExpression') way.unshift({});
    else if (over.type === 'TSSatisfiesExpression') { if (!takesString(f, over.typeAnnotation, way)) return false; }
    else if (isConst(f, over)) { if (!way.length) return false; }                       // `kilnWords.title as const` is no program
    else if (!/^ObjectExpression$|^TS\w+Expression$/.test(over.type)) break;
  }
  return true;
}

/** The strings of a list that can be moved, and the elements that show them. */
export function movable(f, root) {
  // Decided for each string and not for each way the code has to it: `pages.home.title` and `pages[key].title` are the same words.
  const places = [...root.places.values()], spoiled = places.filter(p => p.spoiled), gone = new Map(spoiled.flatMap(p => [...p.values.keys()].map(n => [n, p]))), ways = new Map();
  for (const p of places) for (const n of p.values.keys()) ways.set(n, [...(ways.get(n) || []), p]);
  const goneBy = (p) => {
    const by = spoiled.find(q => q.key === '' || q.key === p.key || p.key.startsWith(`${q.key}/`));
    if (by) return by;
    for (const v of p.values.keys()) for (let n = v; n && n !== root.d; n = f.up.get(n)) if (gone.has(n)) return gone.get(n);
    return null;
  };
  const written = root.d.id.typeAnnotation
    || (root.d.init.type === 'TSSatisfiesExpression' || root.d.init.type === 'TSAsExpression' ? root.d.init.typeAnnotation : null);
  const asConst = written?.type === 'TSTypeReference' && f.text.slice(written.start, written.end) === 'const';
  const out = [];
  // `ok`: in a list that other files show too, where the mark could name the item (react-lists.js). One such place is enough; everywhere else the words are only shown.
  const within = (x, g) => g.start <= x.el.start && x.el.end <= g.end && g.path === (x.path ?? f.path);
  const reach = (el) => (s) => !s.index || !!s.index.fn || f.resolve(s.index.name, el) === s.index.binding;
  const markable = (all) => (root.wide ? all.filter(x => x.ok) : all);
  for (const p of places) {
    const by = goneBy(p);
    if (by) { if (by !== p) p.because ??= by.because; continue; }
    const values = [...p.values.values()], near = [...new Set([...p.values.keys()].flatMap(n => ways.get(n)))];      // every way there is to these strings
    const asked = near.some(q => q.asked), said = near.some(q => q.said), addressed = near.some(q => q.addresses.length);
    const all = p.addresses.length ? p.addresses : p.showings.length || p.said ? [] : p.alts, to = markable(all), seen = markable(p.showings);      // a name shown under its picture is words
    if (all.length && !to.length) { p.because ??= 'index'; continue; }
    if (to.length) {                  // an address, or a picture's description: used as that and as nothing else, everywhere
      const kind = to[0].kind, steps = to[0].steps, last = steps[steps.length - 1]?.key;
      const is = values.map(v => addressOf(f, v.node, kind));
      const free = (v, i) => !is[i].own || ['ObjectProperty', 'ArrayExpression'].includes(f.up.get(v.node).type);
      const ok = !near.some(q => q.showings.length) && !said && !(addressed && near.some(q => q.alts.length)) && !(asked && kind === 'alt') && near.every(q => q.addresses.every(x => x.kind === kind))
        && is.every(Boolean) && values.every(v => wrapped(f, v.node)) && values.every(free) && values.every(v => v.at.every(k => typeof k === 'number' || (NAME.test(k) && k !== '__proto__')))
        && !(p.missing && !to.every(x => p.guards.some(g => within(x, g)))) && (!written || asConst || takesString(f, written, steps))
        && (root.wide || to.every(x => x.steps.every(reach(x.el))));
      if (ok) out.push({ place: p, kind, values: values.map((v, i) => ({ ...v, is: is[i], kind })), showings: [], addresses: to, more: last === kind ? [] : [kind] });
      continue;
    }
    if (!p.showings.length || asked || addressed) continue;
    if (!seen.length) { p.because ??= 'index'; continue; }
    if (!values.every(v => isString(v.node))) p.because = 'values';
    else if (!values.some(v => WORDY.test(stringOf(v.node)))) p.because = 'noWords';
    else if (!values.every(v => v.at.every(k => typeof k === 'number' || (NAME.test(k) && k !== '__proto__')))) p.because = 'key';
    else if (p.missing && !seen.every(x => p.guards.some(g => within(x, g)))) p.because = 'missing';   // an element for an item that has no such words
    else if ((written && !asConst && !takesString(f, written, p.showings[0].steps)) || !values.every(v => wrapped(f, v.node))) p.because = 'type';
    else if (!root.wide && !seen.every(x => x.steps.every(reach(x.el)))) p.because = 'index';                          // the index has another meaning where the element is
    if (p.because) continue;
    out.push({ place: p, values, showings: seen, addresses: [], more: [] });
  }
  return out;
}

// ── Reading ──────────────────────────────────────────────────────────────────

const holdsElements = (n) => { let yes = false; (function look(x) { if (yes || !x || typeof x.type !== 'string') return; if (x.type === 'JSXElement' || x.type === 'JSXFragment') { yes = true; return; } for (const k of Object.keys(x)) { if (SKIP_KEYS.has(k)) continue; const v = x[k]; if (Array.isArray(v)) v.forEach(look); else if (v && typeof v === 'object') look(v); } })(n); return yes; };
const LOOPS = /^(?:map|filter|slice|sort|flatMap|forEach|reduce|concat|reverse)$/;

/** Where the words of a piece of code come from: a list, the component's own arguments, or other code. */
function originOf(f, code, depth = 0) {
  let n = bare(code);
  if (depth > 5) return 'fromCode';
  while (n && (isMember(n) || isCall(n) || n.type === 'LogicalExpression')) n = bare(isMember(n) ? n.object : isCall(n) ? n.callee : n.left);
  if (n?.type === 'ArrayExpression') return n.elements.some(e => e?.type === 'SpreadElement') ? originOf(f, n.elements.find(e => e?.type === 'SpreadElement').argument, depth + 1) : 'inList';
  if (n?.type !== 'Identifier') return 'fromCode';
  for (let b = f.resolve(n.name, n), i = 0; b && b !== 'murky' && i < 5; i++) {
    if (b.kind === 'param') {
      const call = f.up.get(b.scope);
      if (isCall(call) && isMember(call.callee) && LOOPS.test(call.callee.property.name || '')) return originOf(f, call.callee.object, depth + 1);
      return b.scope.params[0] && b.scope.params[0].start <= b.node.start && b.node.end <= b.scope.params[0].end ? 'otherPart' : 'fromCode';
    }
    if (b.kind === 'import') return depth || !isCall(bare(code)) ? 'inList' : 'fromCode';   // a list in another file
    if (b.kind !== 'const') return 'fromCode';
    let d = b.node;
    while (d && d.type !== 'VariableDeclarator') d = f.up.get(d);
    let from = bare(d?.init);
    if (from?.type === 'ArrayExpression' || from?.type === 'ObjectExpression') return 'inList';
    while (from && isMember(from)) from = bare(from.object);
    if (from?.type !== 'Identifier') return 'fromCode';
    b = f.resolve(from.name, from);
  }
  return 'fromCode';
}

function study(text, path, options = {}) {
  const f = open(text, path);
  if (f.program.directives.some(d => d.value.value === 'use server')) throw new Error('not a page');
  const opts = { ...options, path };
  const left = Object.fromEntries(REASONS.map(r => [r, 0]));
  const more = { noWords: 0, unseen: 0, strings: 0 };
  const taken = [], leftAt = [];
  const shows = new Map();     // element -> the string of a list it shows
  const lists = [];
  const roots = followLists(f, opts);
  const inLists = opts.lists === false ? [] : roots.map(root => ({ root, moved: movable(f, root) }));
  // What other files show of its lists, and what it shows of theirs (react-lists.js), found by where it stands.
  const shared = opts.shared && path in opts.shared.shows ? opts.shared.shows[path].filter(x => !x.had) : [];
  const attrs = addressesOf(f, opts, inLists, new Map(shared.filter(x => x.attr !== null).map(x => [x.attr, x])));
  const showsShared = new Map(shared.filter(x => x.attr === null).map(x => [x.el, x]));
  for (const { root, moved } of inLists) {
    if (!moved.length) continue;
    lists.push({ root, moved });
    for (const m of moved) for (const s of m.showings) shows.set(s.el, { root, m, s });
  }
  lists.push(...listsHere(f, opts.shared?.lists[path]));
  const state = new Map();     // element -> 'taken' or the reason it was left; an element that is not counted is not in it
  const leave = (why, el, words, because) => { left[why]++; state.set(el, why); leftAt.push({ why, tag: nameOf(el.openingElement.name), line: f.lineOf(el.start), words, own: contentOf(f, el).words, ...(because ? { because } : {}) }); };
  /** Why the list a piece of code shows was not taken: a word, or the code that stands in the way. */
  const because = (code) => {
    const from = cameFrom(f, code), root = from && roots.find(r => r.d === from.d || r.d.init === from.d.init);
    if (!root) return null;
    const key = placeKey(from);
    const all = [...(root.places.get(key)?.values.keys() || [])];
    if (all.length && !all.some(n => (isString(n) ? WORDY.test(stringOf(n)) : wordsPlace(n)))) return 'noWords';      // an icon, a number, a picture
    const at = root.because || [...root.places.values()].filter(p => p.because && (p.key === '' || p.key === key || key.startsWith(`${p.key}/`))).map(p => p.because)[0];
    return !at || typeof at === 'string' ? at || null : `${f.lineOf(at.start)}: ${f.text.slice(at.start, at.end).replace(/\s+/g, ' ').slice(0, 80)}`;
  };
  for (const el of f.elements) {
    if (shows.has(el)) { taken.push({ kind: 'list', el, tag: landsOn(f, el, opts), ...shows.get(el) }); continue; }
    if (showsShared.has(el.start)) { taken.push({ kind: 'list', el, tag: landsOn(f, el, opts), shared: showsShared.get(el.start) }); continue; }
    const c = contentOf(f, el);
    const why = whyNot(f, el, opts);
    const said = c.parts.map(p => p.words || (p.code ? '{…}' : p.tag ? '<…>' : '')).join('').trim().slice(0, 80);
    if (c.words) {
      if (why === 'unseen') { more.unseen++; continue; }
      if (why === 'marked') { leave('marked', el, said); continue; }
      if (c.odd) { leave('odd', el, said); continue; }
      if (c.code || c.tags || c.note) {
        // Children spread into the element cannot be counted.
        const runs = opts.pieces !== false && !why && partOf(f, el, opts) !== 'in' && !c.parts.some(p => p.node.type === 'JSXSpreadChild') ? runsOf(f, c).filter(r => WORDY.test(r.words)) : [];
        if (runs.length) taken.push({ kind: 'pieces', el, tag: landsOn(f, el, opts), runs, at: childrenAt(c, runs) });
        else leave(c.code || c.note ? 'mixed' : 'withTags', el, said);
        continue;
      }
      if (why) { leave(why, el, said); continue; }
      const runs = runsOf(f, c);
      if (runs.length === 1) taken.push({ kind: 'words', el, tag: landsOn(f, el, opts), runs }); else leave('odd', el, said);
      continue;
    }
    if (why === 'unseen') continue;
    if (!c.code || c.tags) { if (!c.tags && c.parts.some(p => p.words)) more.noWords++; continue; }
    const code = c.parts.filter(p => p.code).map(p => p.code);
    const tag = landsOn(f, el, opts);
    if (tag === null || !TEXT.has(tag) || code.some(holdsElements)) continue;       // it holds other elements, or is not a text element
    if (code.every(x => x.type === 'Identifier' && x.name === 'children') && !READING.has(tag)) continue;
    if (why === 'marked') { leave('marked', el, ''); continue; }
    const stands = because(code[0]);
    if (stands === 'noWords') { more.noWords++; continue; }
    const origins = code.map(x => originOf(f, x));
    const reason = why === 'outside' ? why : ['inList', 'otherPart', 'fromCode'].find(x => origins.includes(x));
    leave(reason, el, f.text.slice(code[0].start, code[0].end).slice(0, 80), stands);
  }
  for (const t of taken) { state.set(t.el, 'taken'); if (t.kind !== 'list') more.strings += t.runs.length; }
  for (const l of lists) for (const m of l.moved) if (!m.kind) more.strings += m.values.length;
  Object.assign(more, attrs.more);
  const total = taken.length + Object.values(left).reduce((a, b) => a + b, 0);
  return { f, opts, taken, lists, left, leftAt, more, total, state, attrs: attrs.taken, attrState: attrs.state };
}

/**
 * The pictures and links whose address can be taken: element -> its attributes,
 * each { name (in the mark), attr, own: what the element itself says } or
 * { name, attr, list, m, x } for one of a list. Takes the descriptions out of
 * `inLists` that belong to a picture that is left.
 */
function addressesOf(f, opts, inLists, shared) {
  const taken = new Map(), state = new Map(), more = { pictures: 0, links: 0, picturesLeft: 0, linksLeft: 0, picturesMarked: 0, linksMarked: 0 };
  const listed = new Map();             // attribute -> the string of a list it is
  for (const l of inLists) for (const m of l.moved) for (const x of m.addresses) listed.set(x.attr, { list: l, m, x });
  for (const el of f.elements) {
    const what = addressed(f, el), attr = what && attrNamed(el, what.name);
    if (!attr) continue;
    const on = canAddress(f, el, opts), other = on && shared.get(attr.start), from = on && (listed.get(attr) || (other && { shared: other })), is = on && !from ? addressOf(f, codeOf(attr), on.kind) : null;
    if (attrNamed(el, ATTRS_ATTR)) { more[what.kind === 'src' ? 'picturesMarked' : 'linksMarked']++; state.set(el, 'marked'); continue; }
    if (!from && !is) { more[what.kind === 'src' ? 'picturesLeft' : 'linksLeft']++; state.set(el, 'left'); continue; }
    more[what.kind === 'src' ? 'pictures' : 'links']++;
    state.set(el, 'taken');
    taken.set(el, [{ name: on.as, attr, kind: on.kind, ...(from || { own: is }) }]);
    const alt = on.kind === 'src' ? attrNamed(el, 'alt') : null, say = alt && codeOf(alt);
    if (!alt?.value || (alt.value.type === 'StringLiteral' && /[\r\n\t]/.test(f.text.slice(alt.value.start, alt.value.end)))) continue;
    // One mark names one file: a picture of a list in another file takes its description from there or not at all.
    const said = shared.get(alt.start);
    if (other || said) { if (other && said?.from === other.from) taken.get(el).push({ name: 'alt', attr: alt, kind: 'alt', shared: said }); continue; }
    if (listed.has(alt)) taken.get(el).push({ name: 'alt', attr: alt, kind: 'alt', ...listed.get(alt) });
    else if (isString(say) && (alt.value.type === 'StringLiteral' || alt.value.expression === say)) taken.get(el).push({ name: 'alt', attr: alt, kind: 'alt', own: { words: stringOf(say) } });
  }
  // The description of a picture that stays in the code stays with it.
  for (const l of inLists) l.moved = l.moved.filter(m => m.kind !== 'alt' || m.addresses.every(x => taken.has(x.el)));
  for (const [el, all] of taken) taken.set(el, all.filter(a => !a.m || a.list.moved.includes(a.m)));
  return { taken, state, more };
}

/**
 * Read one component file. `options`: base (the app's folder in the
 * repository, '' when it is the root), passes (from passingParts), and three
 * that are on unless they are false: pieces (see PIECES_ATTR), lists, and keys
 * (a string that is also used as `key={…}`).
 * Answers
 *   { safe: [{ kind, tag, start, end, openEnd, line, words }], left: { …REASONS },
 *     leftAt: [{ why, tag, line, words, own, because }], total, more: { strings, noWords, unseen, pictures, links, picturesLeft, linksLeft },
 *     attrs: [{ kind: 'picture' | 'link', tag, line, names, value }] }
 * `kind` is 'words' (the element's own words), 'list' (a string of a list, for
 * every item at once; `words` is the first of them) or 'pieces'. more.strings is
 * how many strings would go into the words file. `own` says that the words left
 * stand in the element itself, `because` what stands in the way of a list. Or
 *   { skipped: why }   a file that is not looked at (a test, components/ui, …)
 *   { unread: true }   a file it cannot follow
 * Never throws.
 */
export function readReact(text, path = 'Component.tsx', options = {}) {
  const why = notLooked(path, options);
  if (why) return { skipped: why };
  if (typeof text !== 'string') return { unread: true };
  try {
    const s = study(text, path, options);
    return {
      safe: s.taken.map(t => ({ kind: t.kind, tag: t.tag, start: t.el.start, end: t.el.end, openEnd: t.el.openingElement.end, line: s.f.lineOf(t.el.start), words: t.shared ? t.shared.words : t.kind === 'list' ? stringOf(t.m.values[0].node) : t.runs.map(r => r.words).join(' … ') })),
      left: s.left, leftAt: s.leftAt, total: s.total, more: s.more,
      attrs: [...s.attrs].map(([el, all]) => ({ kind: all[0].kind === 'src' ? 'picture' : 'link', tag: nameOf(el.openingElement.name), line: s.f.lineOf(el.start), names: all.map(a => a.name), value: (all[0].own || all[0].shared || all[0].m.values[0].is).words })),
    };
  } catch { return { unread: true }; }
}

/**
 * The numbers over many files: [{ path, text }]. Answers { files, skipped,
 * total, safe, strings, left, unread: [path], perFile: [{ path, total, safe,
 * left }] }, perFile with the most safe text first.
 */
export function tallyReact(files, options = {}) {
  const out = { files: 0, skipped: 0, total: 0, safe: 0, strings: 0, left: Object.fromEntries(REASONS.map(r => [r, 0])), unread: [], perFile: [], pictures: 0, links: 0, picturesLeft: 0, linksLeft: 0, picturesMarked: 0, linksMarked: 0 };
  for (const file of files || []) {
    const r = readReact(file?.text, file?.path, options);
    if (r.skipped) { out.skipped++; continue; }
    out.files++;
    if (r.unread) { out.unread.push(file?.path); continue; }
    out.total += r.total; out.safe += r.safe.length; out.strings += r.more.strings;
    for (const k of REASONS) out.left[k] += r.left[k];
    for (const k of ['pictures', 'links', 'picturesLeft', 'linksLeft', 'picturesMarked', 'linksMarked']) out[k] += r.more[k];
    out.perFile.push({ path: file.path, total: r.total, safe: r.safe.length, left: { ...r.left } });
  }
  out.unread.sort();
  out.perFile.sort((x, y) => (y.safe - x.safe) || (y.total - x.total) || (x.path < y.path ? -1 : 1));
  return out;
}

// ── The app's own components that hand a mark on ─────────────────────────────

/**
 * Which components of the app put the attributes they are given on the very
 * element that shows what is written between their tags, such as shadcn's
 * Button and CardTitle: `<h3 className={…} {...props} />`. Read from their own
 * code, never guessed from a name. Answers { 'src/components/ui/button':
 * ['Button'] }, paths without the ending, for the option `passes`. A name with
 * `>` behind it is a part that shows them somewhere inside that element, and no
 * other words there: { 'src/components/ui/accordion': ['AccordionTrigger>'] }.
 */
export function passingParts(files, options = {}) {
  const out = {}, could = (files || []).filter(x => typeof x?.text === 'string' && KINDS.test(x.path || '') && x.text.includes('{...'));
  const last = (p) => p.split('/').slice(p.endsWith('/index') ? -2 : -1)[0];
  // One tree at a time: those of a large app do not fit beside each other. Again for a part made of a part, but only
  // the files that name one of the last round's.
  for (let round = 0, now = could; round < 4 && now.length; round++) {
    const more = [];
    for (const file of now) {
      const key = file.path.replace(KINDS, '');
      let names;
      try { names = partsOf(open(file.text, file.path), { ...options, path: file.path, passes: out }); } catch { continue; }   // a file it cannot follow has no such part
      if (names.length > (out[key]?.length || 0)) more.push(last(key));
      if (names.length) out[key] = names;
    }
    now = more.length ? could.filter(x => more.some(n => x.text.includes(n))) : [];
  }
  return out;
}

function partsOf(f, opts) {
  const passing = new Map(), out = new Set();
  const look = (name, value) => {
    let n = value;
    while (isCall(n) && /^(?:React\.)?(?:memo|forwardRef)$/.test(f.text.slice(n.callee.start, n.callee.end))) n = n.arguments[0];
    const how = n && isFn(n) && handsOn(f, n, opts);
    if (how) passing.set(name, how);
  };
  const statement = (s) => {
    if (s?.type === 'FunctionDeclaration' && s.id) { look(s.id.name, s); return [s.id.name]; }
    if (s?.type === 'VariableDeclaration' && s.kind === 'const') return s.declarations.filter(d => d.id.type === 'Identifier').map(d => { if (d.init) look(d.id.name, d.init); return d.id.name; });
    return [];
  };
  const exported = [];
  for (const s of f.program.body) {
    if (s.type === 'ExportNamedDeclaration') {
      if (s.declaration) exported.push(...statement(s.declaration).map(n => [n, n]));
      else if (!s.source) for (const x of s.specifiers) if (x.type === 'ExportSpecifier') exported.push([x.local.name, x.exported.name ?? x.exported.value]);
    } else if (s.type === 'ExportDefaultDeclaration') {
      if (s.declaration.type === 'Identifier') exported.push([s.declaration.name, 'default']);
      else { look('default', s.declaration); exported.push(['default', 'default']); }
    } else statement(s);
  }
  for (const [local, name] of exported) if (passing.has(local)) out.add(passing.get(local) === 'in' ? `${name}>` : name);
  return [...out].sort();
}

/** Is `kid` all that this element holds, at any depth, but for elements around it and icons beside it? */
function holdsOnly(f, el, kid) {
  let seen = 0;
  const gap = (n) => (n.type === 'JSXText' ? !/\S/.test(n.value) : n.type === 'JSXExpressionContainer' && (n.expression.type === 'JSXEmptyExpression' || (n.expression.type === 'StringLiteral' && !/\S/.test(n.expression.value))));
  const drawing = (n) => gap(n) || (n.type === 'JSXElement' && n.children.every(drawing));      // an <svg>, with no words in it
  const fine = (n) => {
    if (gap(n)) return true;
    if (n.type === 'JSXExpressionContainer' && n.expression === kid) { seen++; return true; }
    if (n.type !== 'JSXElement') return false;
    const name = n.openingElement.name;
    if (n.openingElement.attributes.some(a => a.type === 'JSXSpreadAttribute' || a.name.name === 'children' || a.name.name === 'dangerouslySetInnerHTML')) return false;
    if (name.type !== 'JSXIdentifier') return false;
    if (name.name === 'svg') return n.children.every(drawing);
    if (/^[a-z]/.test(name.name)) return !VALUES.has(name.name) && !UNSEEN.has(name.name) && !ICON_CLASS.test(attrText(attrNamed(n, 'className'))) && n.children.every(fine);
    const from = importOf(f, name.name, n);
    return !!from && ICONS.test(from.from) && n.children.every(gap);
  };
  return el.children.every(fine) && seen === 1;
}

/** Does this component put the rest of what it is given on the one element that shows its children? 'on', 'in' when they are further inside it (holdsOnly), or false. */
function handsOn(f, fn, opts) {
  const given = fn.params[0];
  let rest = null, kids = null;
  if (given?.type === 'Identifier') rest = f.bindingAt(given);
  else if (given?.type === 'ObjectPattern') for (const p of given.properties) {
    if (p.type === 'RestElement') rest = p.argument.type === 'Identifier' ? f.bindingAt(p.argument) : null;
    else if ((p.key.name ?? p.key.value) === 'children') { if (p.value.type !== 'Identifier') return false; kids = f.bindingAt(p.value); }
  }
  if (!rest) return false;
  const uses = f.usesOf(rest);
  if (uses?.length !== 1) return false;
  const spread = f.up.get(uses[0]);
  if (spread.type !== 'JSXSpreadAttribute') return false;
  const open = f.up.get(spread), el = f.up.get(open);
  // Drawn always, and straight away: nothing but tags between it and the component's one return.
  let n = f.up.get(el);
  while (n.type === 'JSXElement' || n.type === 'JSXFragment') n = f.up.get(n);
  if (n !== fn && !(n.type === 'ReturnStatement' && f.up.get(f.up.get(n)) === fn && fn.body.body.filter(s => s.type === 'ReturnStatement').length === 1 && !fn.body.body.some(s => /^(?:If|Switch|Try|For|While)/.test(s.type)))) return false;
  const after = open.attributes.slice(open.attributes.indexOf(spread) + 1);
  if (after.some(a => a.type === 'JSXSpreadAttribute' || a.name.name === 'children') || attrNamed(el, 'dangerouslySetInnerHTML')) return false;
  const c = contentOf(f, el);
  let how = 'on';
  if (kids) {
    const at = f.usesOf(kids);
    if (at?.length !== 1) return false;
    if (c.words || c.tags || c.parts.filter(p => p.code).length !== 1 || c.parts.find(p => p.code).code !== at[0]) { if (!holdsOnly(f, el, at[0])) return false; how = 'in'; }
  } else if (c.words || c.code || c.tags) return false;
  // On what: an element of the page, `asChild ? Slot : "button"`, a primitive, a link.
  const tag = landsOn(f, el, opts);
  if (tag !== null) return TEXT.has(tag) && (partOf(f, el, opts) === 'in' ? 'in' : how);
  const name = open.name;
  if (name.type === 'JSXMemberExpression' && name.object.type === 'JSXIdentifier') {
    const from = importOf(f, name.object.name, el);
    if (!from || !RADIX.test(from.from)) return false;
    const what = name.property.name, set = from.from === 'radix-ui' ? from.name.replace(/(?<=[a-z])(?=[A-Z])/g, '-').toLowerCase() : from.from.replace('@radix-ui/react-', '');
    return (RADIX_PARTS.has(what) || RADIX_ALSO[set] === what || (what === 'Root' && (from.from === '@radix-ui/react-label' || from.name === 'Label'))) && how;
  }
  if (name.type === 'JSXIdentifier') {
    const b = f.resolve(name.name, el), d = b && b !== 'murky' && b.kind === 'const' ? f.up.get(b.node) : null;
    const x = d?.type === 'VariableDeclarator' ? d.init : null;
    return x?.type === 'ConditionalExpression' && x.test.name === 'asChild' && x.alternate.type === 'StringLiteral' && /^[a-z]/.test(x.alternate.value) && how;
  }
  return false;
}

/** The files of an app that say how it is built, as far as this looks. */
const NEXT_CONFIGS = ['next.config.ts', 'next.config.mjs', 'next.config.js', 'next.config.cjs'];
export const SETTINGS_FILES = ['package.json', 'tsconfig.json', 'tsconfig.app.json', ...NEXT_CONFIGS];

/**
 * Can this app's build take the change? `files` holds at least its
 * package.json and tsconfig files. Answers { json, lists, why }: json is false
 * when its type check would refuse an import of a .json file, numbered is true
 * when a type check would refuse `kilnWords.features[0].title` for an array, even one the
 * build does not run (`why` says which setting); its lists are written as `{ "0": …, "1": … }` then: change it with `{ numbered: true }`. typedRoutes is
 * there, and true, when Next.js checks every link of the app against its pages
 * (next.config, to be among `files`): an address read from a file is refused then.
 */
export function appSettings(files, { base = '' } = {}) {
  const root = base ? `${base}/` : '';
  const textOf = (name) => (files || []).find(x => x?.path === root + name)?.text;
  const typed = NEXT_CONFIGS.some(n => /\btypedRoutes\b\s*["']?\s*:(?!\s*false\b)/.test(textOf(n) || ''));
  return { ...typesOf(textOf), ...(typed && { typedRoutes: true }) };
}
function typesOf(textOf) {
  const loose = (t) => { try { return JSON.parse(String(t).replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => (m[0] === '"' ? m : '')).replace(/,(\s*[}\]])/g, '$1')); } catch { return null; } };
  const pkg = loose(textOf('package.json')) || {};
  const build = String(pkg.scripts?.build || '');
  const next = !!(pkg.dependencies?.next || pkg.devDependencies?.next);
  const checked = next || /\btsc\b/.test(build);      // are types checked on the way to the site?
  const settings = {};
  let extended = false;
  for (const name of ['tsconfig.json', 'tsconfig.app.json']) {
    const t = textOf(name);
    if (t === undefined) continue;
    const c = loose(t);
    if (!c && checked) return { json: false, lists: false, why: name };
    if (!c) continue;
    if (c.extends) extended = true;
    Object.assign(settings, c.compilerOptions, c.include ? { include: c.include } : {});
  }
  // Its site would be built either way, but its owner would find new faults in the code: `kilnWords.features[0]` may be missing, says this setting.
  if (!checked) return settings.noUncheckedIndexedAccess === true ? { json: true, lists: true, numbered: true, why: 'noUncheckedIndexedAccess' } : { json: true, lists: true, why: null };
  const bundler = /^bundler$/i.test(settings.moduleResolution || '') || /^(?:node20|nodenext|preserve)$/i.test(settings.module || '');
  if (!next && (settings.resolveJsonModule === false || (settings.resolveJsonModule === undefined && !bundler))) return { json: false, lists: false, why: 'resolveJsonModule' };
  if (!next && settings.composite === true && !(settings.include || []).some(x => x.endsWith('.json'))) return { json: false, lists: false, why: 'composite' };
  if (settings.noUncheckedIndexedAccess === true) return { json: true, lists: true, numbered: true, why: 'noUncheckedIndexedAccess' };
  // Settings taken from a file that is not read here may hold that one too.
  if (extended && settings.noUncheckedIndexedAccess === undefined) return { json: true, lists: true, numbered: true, why: 'extends' };
  return { json: true, lists: true, why: null };
}

// ── The change ───────────────────────────────────────────────────────────────
//
// For `src/components/Hero.tsx`: the words go into
// `src/kiln/components/Hero.json`, the component imports that file as
// `kilnWords`, shows `{kilnWords.h1}` where the words stood, and the element
// gets `data-kiln-source="src/kiln/components/Hero.json#/h1"`. A list keeps its
// place and its shape; each moved string in it becomes
// `kilnWords.features[0].title`, and the element that shows it names its place
// with the map's own index. Nothing else changes, not a space.
//
// A picture or a link has its address and description in one object of its own
// (`{ "img": { "src": "/hero.jpg", "alt": "Bread" } }`), one of a list has it
// where it stands in the list, always under a last key that says what it is.

// A path that can stand, as it is, in a quoted import, in an attribute, in a template string and before a `#`.
const PLAIN_PATH = /^(?:[A-Za-z0-9._@+()[\]$~-]+\/)*[A-Za-z0-9._@+()[\]$~-]+\.(?:tsx|ts|jsx|js)$/;

/** The words file of a component: 'src/components/Hero.tsx' → 'src/kiln/components/Hero.json', 'app/page.tsx' → 'kiln/app/page.json'. Null for a path this does not handle. `wordsPath`: another one, when that name is taken. */
export function wordsPathFor(path, { base = '', wordsPath = null } = {}) {
  const p = String(path || ''), root = base ? `${String(base).replace(/\/+$/, '')}/` : '';
  if (!PLAIN_PATH.test(p) || p.length > 400 || p.split('/').some(s => s === '.' || s === '..') || !p.startsWith(root)) return null;
  if (wordsPath) return wordsPath;
  const own = p.slice(root.length).replace(ENDING, '');
  return own.startsWith('src/') ? `${root}src/kiln/${own.slice(4)}.json` : `${root}kiln/${own}.json`;
}

/** The words file as the component imports it: '../kiln/components/Hero.json'. */
export function wordsImportFor(path, options = {}) {
  const words = wordsPathFor(path, options);
  if (!words) return null;
  const a = String(path).split('/').slice(0, -1), b = words.split('/');
  let k = 0;
  while (k < a.length && k < b.length - 1 && a[k] === b[k]) k++;
  return `${a.length > k ? '../'.repeat(a.length - k) : './'}${b.slice(k).join('/')}`;
}

/** The words file's text: two spaces, the keys in the order of the page, one line feed at the end. */
export const wordsFileText = (words) => `${JSON.stringify(words, null, 2)}\n`;

const importLine = (rel) => `import ${WORDS_NAME} from "${rel}";`;
const codeFor = (at) => WORDS_NAME + at.map(k => (typeof k === 'number' ? `[${k}]` : `.${k}`)).join('');
export const pointerFor = (at) => at.map(k => `/${k}`).join('');
/** Where a new attribute goes: after the last one. */
const attrPlace = (el) => { const o = el.openingElement; return o.attributes.length ? o.attributes[o.attributes.length - 1].end : (o.typeArguments || o.typeParameters || o.name).end; };

/** Where the import line goes, and what is added there; null when the line cannot stand on its own. */
function importPlace(f, line) {
  const { text, program } = f;
  const first = text.indexOf('\n');
  const nl = first > 0 && text[first - 1] === '\r' ? '\r\n' : '\n';
  const imports = program.body.filter(s => s.type === 'ImportDeclaration');
  const last = imports[imports.length - 1] || program.directives[program.directives.length - 1];
  if (last) {
    let k = text.indexOf('\n', last.end);
    if (k < 0) k = text.length;
    if (text[k - 1] === '\r') k--;
    if (!/^[ \t]*(?:\/\/.*)?$/.test(text.slice(last.end, k))) return null;
    return { at: k, add: `${nl}${line}` };
  }
  const body = program.body[0];
  if (!body) return null;
  let k = body.start;
  while (k > 0 && text[k - 1] !== '\n') k--;
  if (k === 0 && text.charCodeAt(0) === 0xFEFF) k = 1;
  return /^[ \t]*$/.test(text.slice(k, body.start)) ? { at: k, add: `${line}${nl}` } : null;
}

/** A new name for something, from the first that is free. */
function free(taken, name) {
  let k = name;
  for (let i = 2; taken.has(k) || k in {}; i++) k = `${name}_${i}`;
  taken.add(k);
  return k;
}
/** What one element's mark says for its attributes, as in adapters/app-address.js; `parts`: [name, pointer], a pointer of a list with `${i}` in it. */
const attrsMark = (wordsPath, parts) => { const all = `${wordsPath}#${parts.map(([name, at]) => `${name}=${at}`).join(' ')}`; return ` ${ATTRS_ATTR}=${all.includes('${') ? `{\`${all}\`}` : `"${all}"`}`; };
const keyFor = (el) => { const n = nameOf(el.openingElement.name).split('.').pop(); return n[0].toLowerCase() + n.slice(1); };

/** The words file a component was given by an earlier pass, as a path of the repository (`paths`: a Set of what is there, for an import written with `@/`); null when it imports none. */
export function wordsImportOf(path, text, { base = '', paths = null } = {}) {
  const all = [...String(text || '').matchAll(/^\uFEFF?import\s+kilnWords\s+from\s*(["'])([^"'\n]+\.json)\1/gm)];
  if (all.length !== 1) return null;
  const rel = all[0][2], root = base ? `${base}/` : '';
  if (rel.startsWith('@/')) return [`${root}src/${rel.slice(2)}`, root + rel.slice(2)].find(p => paths?.has(p)) || null;
  if (!/^\.\.?\//.test(rel)) return null;
  const to = String(path).split('/').slice(0, -1);
  for (const s of rel.split('/')) { if (s === '..') { if (!to.length) return null; to.pop(); } else if (s !== '.') to.push(s); }
  return to.join('/');
}

/**
 * A component of an earlier pass as it reads without it: every use of `kilnWords` is the words themselves again, and
 * the marks and the import are gone. It is what a further pass starts from, so that words written into the component
 * since are moved like all others and checkReactChange can hold the result to the same rule.
 *   words, wordsPath   the words file it imports, read, and its path
 * Answers { text, refs, keep: { keys: Map(number of the element → its place), attrs: the same for its addresses, lists: Map(rootId → [its place]) } },
 * or null when it uses the words in a way Kiln did not write. `refs` says where each of them stands in `text`:
 * { start, end, pointer, words, stays }; `stays` when it stands where Kiln put it, and not where somebody moved it since.
 * placesKept holds the further pass to them. Never throws.
 */
export function withWordsBack(path, text, { words, wordsPath }) {
  try {
    const f = open(text, path), edits = [], refs = [], keys = new Map(), attrs = new Map(), lists = new Map();
    const lines = f.program.body.filter(n => n.type === 'ImportDeclaration' && n.specifiers.some(s => s.local.name === WORDS_NAME));
    const line = lines[0];
    if (lines.length !== 1 || line.specifiers.length !== 1 || line.specifiers[0].type !== 'ImportDefaultSpecifier') return null;
    // The whole line goes, with the line break before it, as it was added; the first line of a file goes with the one after it.
    let from = line.start, to = line.end;
    while (from > 0 && /[ \t]/.test(text[from - 1])) from--;
    while (/[ \t]/.test(text[to] || '')) to++;
    if ((from > 0 && text[from - 1] !== '\n' && text.charCodeAt(from - 1) !== 0xFEFF) || !/^(?:\r?\n|$)/.test(text.slice(to))) return null;
    if (from > 0 && text[from - 1] === '\n') { from--; if (text[from - 1] === '\r') from--; } else to += /^\r?\n/.exec(text.slice(to))?.[0].length || 0;
    edits.push([from, to, '']);

    /** Does the mark of an element name this place? */
    const says = (el, names, at) => el.openingElement.attributes.some(a => a.type === 'JSXAttribute' && names.includes(a.name.name) && a.value?.type === 'StringLiteral'
      && (a.name.name === ATTRS_ATTR ? (markParts(a.value, wordsPath) || []).some(x => pointerFor(x.parts) === pointerFor(at)) : a.value.value.split('?')[0] === `${wordsPath}#/${at[0]}`));
    for (const r of f.refs.get(WORDS_NAME) || []) {
      const at = [];
      let n = r;
      for (let o = f.up.get(n); o?.type === 'MemberExpression' && o.object === n; o = f.up.get(n)) {
        const k = o.property;
        if (!o.computed ? k.type !== 'Identifier' : k.type !== 'NumericLiteral' && k.type !== 'StringLiteral') return null;
        at.push(o.computed ? k.value : k.name);
        n = o;
      }
      const own = at.reduce((o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined), words);
      if (typeof own !== 'string') return null;
      const ref = { pointer: pointerFor(at), words: own, stays: false };
      refs.push(ref);
      edits.push([n.start, n.end, JSON.stringify(own), ref]);
      let over = f.up.get(n);
      if (over?.type === 'LogicalExpression' && over.operator === '||' && over.left === n && over.right.type === 'Identifier') { n = over; over = f.up.get(n); }      // kilnWords.img.src || hero
      if (over?.type === 'JSXExpressionContainer') {
        const holder = f.up.get(over);
        ref.stays = holder.type === 'JSXElement' ? says(holder, at.length === 1 ? [SOURCE_ATTR, INSIDE_ATTR] : [PIECES_ATTR], at) : holder.type === 'JSXAttribute' && says(f.up.get(f.up.get(holder)), [ATTRS_ATTR], at);
        continue;
      }
      // In a list: the whole of what is written out there, and the way from it to here.
      const way = [];
      for (;; n = over, over = f.up.get(n)) {
        if (over?.type === 'ArrayExpression') way.unshift(over.elements.indexOf(n));
        else if (over?.type === 'ObjectProperty' && over.value === n && !over.computed) way.unshift(over.key.name ?? over.key.value);
        else if (over?.type !== 'ObjectExpression' && !/^TS(?:As|Satisfies|NonNull)Expression$/.test(over?.type)) break;
      }
      const id = rootId(f, n);
      if (id === null) return null;
      ref.stays = [way, at[at.length - 1] === way[way.length - 1] ? way : [...way, at[at.length - 1]]].some(w => pointerFor([at[0], ...w]) === ref.pointer);
      const has = lists.get(id) || [];
      if (!has.includes(at[0])) lists.set(id, [...has, at[0]]);
    }

    const prefix = `${wordsPath}#/`;
    for (const [i, el] of f.elements.entries()) for (const a of el.openingElement.attributes) {
      if (a.type !== 'JSXAttribute' || ![SOURCE_ATTR, PIECES_ATTR, INSIDE_ATTR, ATTRS_ATTR].includes(a.name.name)) continue;
      const v = a.value?.type === 'JSXExpressionContainer' ? a.value.expression : a.value;
      if (a.name.name === ATTRS_ATTR) {
        const all = markParts(v, wordsPath);
        if (!all && otherFile(v, wordsPath)) continue;       // a list of another file: that mark stays where it is
        if (!all) return null;
        const own = all.find(x => x.parts.length === 2 && x.parts.every(p => typeof p === 'string'));
        if (own) attrs.set(i, own.parts[0]);
        let k = a.start;
        while (/\s/.test(text[k - 1])) k--;
        edits.push([k, a.end, '']);
        continue;
      }
      const said = v?.type === 'StringLiteral' ? v.value : v?.type === 'TemplateLiteral' ? v.quasis[0].value.cooked : '';
      if (otherFile(v, wordsPath) && a.name.name !== PIECES_ATTR) continue;
      if (!said.startsWith(prefix)) return null;
      const key = v.type === 'StringLiteral' ? said.slice(prefix.length).split('?')[0] : '';
      if (NAME.test(key)) keys.set(i, key);
      let k = a.start;
      while (/\s/.test(text[k - 1])) k--;
      edits.push([k, a.end, '']);
    }
    edits.sort((a, b) => a[0] - b[0]);
    let out = '', at = 0;
    for (const [a, b, t, ref] of edits) { if (a < at) return null; out += text.slice(at, a); if (ref) Object.assign(ref, { start: out.length, end: out.length + t.length }); out += t; at = b; }
    out += text.slice(at);
    return out.includes(WORDS_NAME) ? null : { text: out, refs, keep: { keys, attrs, lists } };
  } catch { return null; }
}

/** A file without some of its marks: `gone(the words file a mark names, the number of its element)`. Null when it has none of those, or cannot be followed. */
export function withoutMarks(path, text, gone) {
  try {
    const f = open(text, path), cuts = [];
    for (const [i, el] of f.elements.entries()) for (const a of el.openingElement.attributes) {
      const file = a.type === 'JSXAttribute' && MARKS.includes(a.name.name) ? markFile(a.value?.type === 'JSXExpressionContainer' ? a.value.expression : a.value) : null;
      if (!file || !gone(file, i)) continue;
      let k = a.start;
      while (/\s/.test(text[k - 1])) k--;
      cuts.push([k, a.end]);
    }
    let out = '', at = 0;
    for (const [a, b] of cuts.sort((x, y) => x[0] - y[0])) { out += text.slice(at, a); at = b; }
    return cuts.length ? out + text.slice(at) : null;
  } catch { return null; }
}

/** Does a mark name another words file than this one? */
function otherFile(v, wordsPath) {
  const file = markFile(v);
  return !!file && file !== wordsPath;
}
/** The words file a mark names, or null. */
const markFile = (v) => /^([^#\s]+\.json)#/.exec(v?.type === 'StringLiteral' ? v.value : v?.type === 'TemplateLiteral' ? v.quasis[0].value.cooked : '')?.[1] || null;

/** What a list is known by from one pass to the next, whatever its name: its number among those of the file. `n` is the list as it is written; null when it is none that is followed. */
function rootId(f, n) {
  const own = f.inline.indexOf(n), named = f.consts.findIndex(c => c.d.init === n);
  return own >= 0 ? `list ${own}` : named >= 0 ? `const ${named}` : null;
}

/**
 * A further pass over a component of an earlier one: `back` is what withWordsBack answered, `change` what changeReact made
 * of it. `kept` is false when a text would be lost (it stood in the words file and would stand in the code again) or would
 * change its place although nobody moved it; such a component is left as it is. `fresh` is how many strings are new in the words file.
 */
export function placesKept(back, change) {
  const moved = change?.moved || [], now = new Map(moved.map(m => [m.pointer, m.words]));
  const over = (m, r) => m.start <= r.start && r.end <= m.end;
  const kept = back.refs.every(r => { const m = moved.find(x => over(x, r)); return !!m && (!r.stays || m.pointer === r.pointer || now.get(r.pointer) === r.words); });
  return { kept, fresh: moved.filter(m => { const had = back.refs.filter(r => over(m, r)); return had.length !== 1 || had[0].words !== m.words; }).length };
}

/**
 * Move a component's safe words out. Answers
 *   { none: true }                       nothing in it can be moved
 *   { left: 'skipped' | 'unread' | 'name' | 'path' | 'place' }  left alone: not
 *                                        a file that is looked at, one it cannot
 *                                        follow, one that uses the name
 *                                        `kilnWords`, a path that is not plain,
 *                                        no line for the import to stand on
 *   { path, text, wordsPath, words, wordsText, pieces: [{ pointer, words, line }], moved }
 * `text` is the new code, `words` the words file as an object and `wordsText`
 * as text; `moved` is every string that went there, addresses too, with where
 * it stood: [{ start, end, pointer, words }]. Options as for readReact.
 * Never throws. The answer is not yet checked: checkReactChange does that.
 */
export function changeReact(path, text, options = {}) {
  if (notLooked(path, options)) return { left: 'skipped' };
  if (typeof text !== 'string') return { left: 'unread' };
  try {
    const s = study(text, path, options), { f } = s;
    const wordsPath = wordsPathFor(path, options), rel = wordsImportFor(path, options);
    const { lists } = s;
    const own = s.taken.filter(t => t.kind !== 'list'), others = s.taken.filter(t => t.shared);
    if (!own.length && !lists.length && !s.attrs.size && !others.length) return { none: true };
    if (f.names.has(WORDS_NAME) || text.includes(WORDS_NAME)) return { left: 'name' };
    if (!wordsPath) return { left: 'path' };
    // Only marks for the lists of other files: then it has no words file of its own to read.
    const reads = own.length > 0 || lists.length > 0 || [...s.attrs.values()].some(all => all.some(a => !a.shared));
    const place = reads ? importPlace(f, importLine(rel)) : null;
    if (reads && !place) return { left: 'place' };

    const edits = place ? [{ start: place.at, end: place.at, text: place.add }] : [];
    const words = {}, pieces = [], moved = [];
    // `keep` (withWordsBack): the places the words had before, which they keep; everything new gets a name nobody has.
    const keep = { keys: new Map(), attrs: new Map(), lists: new Map(), ...options.keep };
    const keys = new Set([...keep.keys.values(), ...keep.attrs.values(), ...[...keep.lists.values()].flat()]), inFile = new Set(f.names);
    const place0 = new Map(f.elements.map((el, i) => [el, i])), given = new Set();
    const keyOf = (kept, name) => { if (kept === undefined || given.has(kept)) return free(keys, name); given.add(kept); return kept; };
    for (const l of lists) l.key = keyOf((keep.lists.get(rootId(f, l.root.d.init)) || []).find(k => !given.has(k)), l.root.name);
    const entries = [
      ...own.map(t => ({ at: t.el.start, own: t })),
      ...lists.map(l => ({ at: l.root.shared ? l.root.d.init.start : Math.min(...l.moved.flatMap(m => [...m.showings, ...m.addresses].map(x => x.el.start))), list: l })),
      ...[...s.attrs].filter(([, all]) => all.some(a => a.own)).map(([el, all]) => ({ at: el.start, el, attrs: all.filter(a => a.own) })),
    ].sort((a, b) => a.at - b.at);
    const marked = new Map();         // element -> [name, pointer] of its attributes, and the words file they are in
    const say = (el, name, at, file = wordsPath) => marked.set(el, { file, parts: [...(marked.get(el)?.parts || []), [name, at]] });
    /** A map without an index is given one. */
    const nameIndex = (ix) => {
      if (ix.name) return ix.name;
      ix.name = ['i', 'index', 'kilnIndex'].find(n => !inFile.has(n));
      for (let i = 2; !ix.name; i++) if (!inFile.has(`kilnIndex${i}`)) ix.name = `kilnIndex${i}`;
      inFile.add(ix.name);
      const bareParam = text[f.up.get(ix.after).start] !== '(' && ix.fn.type === 'ArrowFunctionExpression' && ix.fn.params[0].start === ix.fn.start;
      if (bareParam) edits.push({ start: ix.after.start, end: ix.after.end, text: `(${text.slice(ix.after.start, ix.after.end)}, ${ix.name})` });
      else edits.push({ start: ix.after.end, end: ix.after.end, text: `, ${ix.name}` });
      return ix.name;
    };
    /** An address in the code, and where the words file has it. */
    const move = (n, is, at, quoted) => {
      const gone = is.left || n;
      moved.push({ start: gone.start, end: gone.end, pointer: pointerFor(at), words: is.words });
      edits.push({ start: gone.start, end: gone.end, text: quoted ? `{${codeFor(at)}}` : is.own && !is.left ? `${codeFor(at)} || ${f.text.slice(n.start, n.end)}` : codeFor(at) });
    };
    for (const e of entries) {
      if (e.attrs) {
        const key = keyOf(keep.attrs.get(place0.get(e.el)), e.attrs[0].kind === 'href' ? 'linkTo' : 'img');
        words[key] = {};
        for (const a of e.attrs) {
          words[key][a.kind] = a.own.words;
          move(codeOf(a.attr), a.own, [key, a.kind], a.attr.value.type === 'StringLiteral');
          say(e.el, a.name, pointerFor([key, a.kind]));
        }
        continue;
      }
      if (e.own) {
        const t = e.own, key = keyOf(keep.keys.get(place0.get(t.el)), keyFor(t.el)), whole = t.kind === 'words';
        words[key] = whole ? t.runs[0].words : t.runs.map(r => r.words);
        t.runs.forEach((r, i) => {
          const at = whole ? [key] : [key, i];
          edits.push({ start: r.start, end: r.end, text: `{${codeFor(at)}}` });
          pieces.push({ pointer: pointerFor(at), words: r.words, line: f.lineOf(r.start) });
          moved.push({ start: r.start, end: r.end, pointer: pointerFor(at), words: r.words });
        });
        const p = attrPlace(t.el);
        edits.push({ start: p, end: p, text: ` ${whole ? attrFor(f, t.el, s.opts) : PIECES_ATTR}="${wordsPath}#/${key}${whole ? '' : `?at=${t.at.join(',')}`}"` });
        continue;
      }
      const { root, moved: all, key } = e.list;
      const values = all.flatMap(m => m.values).sort((a, b) => a.node.start - b.node.start);
      // The shape the strings had, with only them in it: an item nothing was taken from stays as {}, so every index is right.
      const shape = (node, at) => {
        const v = values.find(x => x.node === node);
        if (v) {
          if (v.kind) {
            const more = at[at.length - 1] === v.kind ? [] : [v.kind];
            move(node, v.is, [key, ...at, ...more], false);
            return more.length ? { [v.kind]: v.is.words } : v.is.words;
          }
          const p = [key, ...at], w = stringOf(node);
          edits.push({ start: node.start, end: node.end, text: codeFor(p) });
          pieces.push({ pointer: pointerFor(p), words: w, line: f.lineOf(node.start) });
          moved.push({ start: node.start, end: node.end, pointer: pointerFor(p), words: w });
          return w;
        }
        const holds = values.some(x => x.node.start >= node.start && x.node.end <= node.end);
        if (node.type === 'ArrayExpression') { const all = holds ? node.elements.map((x, i) => shape(bare(x), [...at, i]) ?? {}) : undefined; return all && options.numbered ? Object.fromEntries(all.entries()) : all; }
        if (node.type !== 'ObjectExpression' || !holds) return undefined;
        const o = {};
        for (const p of node.properties) { if (p.type !== 'ObjectProperty') continue; const k = p.key.name ?? p.key.value, w = shape(bare(p.value), [...at, k]); if (w !== undefined) o[k] = w; }
        return o;
      };
      words[key] = shape(bare(root.d.init), []);
      for (const m of all) for (const x of [...m.showings, ...m.addresses]) {
        for (const step of x.steps) if (step.index?.fn) nameIndex(step.index);
        const live = x.steps.some(st => st.index);
        const way = `/${key}${x.steps.map(st => `/${st.key ?? st.n ?? `\${${st.index.name}}`}`).join('')}`, to = `${wordsPath}#${way}`;
        if (m.kind) { say(x.el, x.as, way + pointerFor(m.more)); continue; }
        const p = attrPlace(x.el);
        edits.push({ start: p, end: p, text: live ? ` ${attrFor(f, x.el, s.opts)}={\`${to}\`}` : ` ${attrFor(f, x.el, s.opts)}="${to}"` });
      }
    }
    // The lists of other files. `at`: where each of them has its words, { 'path#id': { wordsPath, key } }.
    if (others.length || [...s.attrs.values()].some(all => all.some(a => a.shared))) {
      const fns = functionsAt(f), given = new Map();
      const wayOf = (x) => {
        const to = options.at?.[`${x.from}#${x.id}`];
        if (!to) throw new Error('no place');
        const steps = x.way.map(w => {
          if (w.key !== undefined || w.n !== undefined) return `/${w.key ?? w.n}`;
          if (w.fn === undefined) return `/\${${w.code}}`;
          const fn = fns.get(w.fn);
          if (!given.has(fn)) given.set(fn, { fn, after: fn.params[0], name: null });
          return `/\${${nameIndex(given.get(fn))}}`;
        });
        return { file: to.wordsPath, way: `/${to.key}${steps.join('')}` };
      };
      for (const t of others) {
        const { file, way } = wayOf(t.shared), p = attrPlace(t.el), name = attrFor(f, t.el, s.opts);
        edits.push({ start: p, end: p, text: way.includes('${') ? ` ${name}={\`${file}#${way}\`}` : ` ${name}="${file}#${way}"` });
      }
      for (const [el, all] of s.attrs) for (const a of all) if (a.shared) { const { file, way } = wayOf(a.shared); say(el, a.name, way + pointerFor(a.shared.more), file); }
    }
    // After the mark of the words, where an element has both (the sort keeps their order).
    for (const [el, { file, parts }] of marked) { const p = attrPlace(el), order = ['src', 'href', 'page', 'alt']; edits.push({ start: p, end: p, text: attrsMark(file, parts.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))) }); }
    edits.sort((a, b) => a.start - b.start || a.end - b.end);
    let out = '', at = 0;
    for (const e of edits) { if (e.start < at) return { left: 'unread' }; out += text.slice(at, e.start) + e.text; at = e.end; }
    const keysOf = Object.fromEntries(lists.filter(l => l.root.shared).map(l => [l.root.id, l.key]));
    const all = { path, text: out + text.slice(at), pieces, moved, keys: keysOf, others: others.length + [...s.attrs.values()].filter(x => x.some(a => a.shared)).length };
    return reads ? { ...all, wordsPath, words, wordsText: wordsFileText(words) } : { ...all, wordsPath: null, words: null, wordsText: null };
  } catch { return { left: 'unread' }; }
}

// ── The check ────────────────────────────────────────────────────────────────

const lookUp = (words, at) => at.reduce((v, k) => (v !== null && typeof v === 'object' && Object.hasOwn(v, k) ? v[k] : undefined), words);
/** `kilnWords.features[0].title` → ['features', 0, 'title']; null for any other code. */
export function wordsPlace(n) {
  const at = [];
  while (n?.type === 'MemberExpression') {
    if (n.computed ? n.property.type !== 'NumericLiteral' : n.property.type !== 'Identifier') return null;
    at.unshift(n.computed ? n.property.value : n.property.name);
    n = n.object;
  }
  return at.length && n?.type === 'Identifier' && n.name === WORDS_NAME ? at : null;
}
/** `kilnWords.img.src || hero` → the place of its first half; for a place that is not of that form, wordsPlace. */
export const heldPlace = (n) => wordsPlace(n?.type === 'LogicalExpression' && n.operator === '||' && n.right.type === 'Identifier' ? n.left : n);
/** A mark for addresses in its parts: [{ name, parts: [a key, a number, or the code of an index] }], or null. */
function markParts(v, wordsPath) {
  const said = v?.type === 'StringLiteral' ? [v.value] : v?.type === 'TemplateLiteral' ? v.quasis.flatMap((q, i) => (i ? [v.expressions[i - 1], q.value.cooked] : [q.value.cooked])) : [];
  const start = `${wordsPath}#`;
  if (typeof said[0] !== 'string' || !said[0].startsWith(start) || said.some(x => typeof x === 'string' && x.includes('\0'))) return null;
  said[0] = said[0].slice(start.length);
  const out = [];
  for (const bit of said.map((x, i) => (typeof x === 'string' ? x : `\0${i}`)).join('').split(' ')) {
    const m = /^(src|alt|href|page)=\/([^=]+)$/.exec(bit);
    if (!m || out.some(x => x.name === m[1])) return null;
    out.push({ name: m[1], parts: m[2].split('/').map(p => (/^\0\d+$/.test(p) ? said[Number(p.slice(1))] : p)) });
  }
  return out.some(x => x.parts.some(p => p === '' || (typeof p === 'string' && p.includes('\0')))) ? null : out;
}
const leaves = (v, at = []) => (typeof v === 'string' ? [at] : v && typeof v === 'object' ? Object.keys(v).flatMap(k => leaves(v[k], [...at, Array.isArray(v) ? Number(k) : k])) : [null]);

/** Go through both programs side by side. Throws the name of the first difference that is not one of the listed ones. */
function sideBySide(was, now, words) {
  const spans = [], used = new Map(), marked = [];
  const value = (a, b, at, shown) => {
    if (lookUp(words, at) !== shown) throw 'value';
    const key = pointerFor(at);
    if (used.has(key)) throw 'value';
    used.set(key, b);
    spans.push([a.start, a.end, b.start, b.end]);
  };
  const children = (a, b) => {
    // Both contents as runs of words and the other things between them.
    const cut = (f, el) => {
      const c = contentOf(f, el), out = [];
      const runs = runsOf(f, c);
      for (const p of c.parts) {
        if (p.blank) continue;
        const at = p.code ? wordsPlace(p.code) : null;
        if (at) out.push({ at, start: p.node.start, end: p.node.end });
        else if (p.words !== undefined) { const r = runs.find(x => x.start < p.node.end && p.node.start < x.end); if (r && out[out.length - 1]?.run !== r) out.push({ run: r, start: r.start, end: r.end }); }
        else out.push({ node: p.node });
      }
      return out;
    };
    const x = cut(was, a), y = cut(now, b);
    if (x.length !== y.length) throw 'differs';
    x.forEach((p, i) => {
      const q = y[i];
      if (p.run && q.at) value(p, q, q.at, p.run.words);
      else if (p.run && q.run) { if (p.run.words !== q.run.words) throw 'differs'; }
      else if (p.node && q.node) same(p.node, q.node);
      else throw 'differs';
    });
  };
  const same = (a, b) => {
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { if (a !== b) throw 'differs'; return; }
    if (a.type !== b.type) {
      if (importedPicture(was, a) && b.type === 'LogicalExpression' && b.right.type === 'Identifier' && b.right.name === a.name && heldPlace(b)) return value(a, b, heldPlace(b), '');
      const at = isString(a) ? wordsPlace(b.type === 'JSXExpressionContainer' && was.up.get(a)?.type === 'JSXAttribute' ? b.expression : b) : null;
      if (!at) throw 'differs';
      value(a, b, at, stringOf(a));
      return;
    }
    if (a.type === 'JSXElement') {
      const x = a.openingElement.attributes, y = b.openingElement.attributes;
      // One mark for its words, one for its addresses, in that order.
      const added = y.slice(x.length), kind = (m) => (m.type !== 'JSXAttribute' ? -1 : [[SOURCE_ATTR, PIECES_ATTR, INSIDE_ATTR], [ATTRS_ATTR]].findIndex(l => l.includes(m.name.name)));
      if (y.length < x.length || added.some((m, i) => kind(m) < i || (i && kind(m) <= kind(added[i - 1])))) throw 'attribute';
      const from = attrPlace(a);
      added.forEach((m, i) => {
        const before = y[x.length + i - 1], end = before ? before.end : (b.openingElement.typeArguments || b.openingElement.typeParameters || b.openingElement.name).end;
        if (now.text.slice(end, m.start) !== ' ') throw 'attribute';
        spans.push([from, from, end, m.end]);
        marked.push({ el: b, was: a, m });
      });
      same(a.openingElement.name, b.openingElement.name);
      x.forEach((p, i) => same(p, y[i]));
      children(a, b);
      return;
    }
    if (isFn(a) && b.params.length === a.params.length + 1) {
      const [p, q] = b.params, o = a.params[0], call = now.up.get(b);
      if (a.params.length !== 1 || q.type !== 'Identifier' || q.typeAnnotation || !isCall(call) || call.callee.property?.name !== 'map' || was.names.has(q.name)) throw 'differs';
      const body = was.text.slice(o.start, o.end);
      if (now.text.slice(p.end, q.end) === `, ${q.name}` && a.start !== o.start) spans.push([o.end, o.end, p.end, q.end]);
      else if (a.start === o.start && now.text.slice(p.start - 1, q.end + 1) === `(${body}, ${q.name})`) spans.push([o.start, o.end, p.start - 1, q.end + 1]);
      else throw 'differs';
      same(o, p);
      for (const k of Object.keys(a)) if (!SKIP_KEYS.has(k) && k !== 'params') same(a[k], b[k]);
      return;
    }
    if (Array.isArray(a)) { if (a.length !== b.length) throw 'differs'; a.forEach((x, i) => same(x, b[i])); return; }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!SKIP_KEYS.has(k)) same(a[k] ?? null, b[k] ?? null);
  };
  return { same, spans, used, marked };
}

/** Where a shown piece of code comes from, read backwards: the const it is part of, and the steps into it. Null when it cannot be told. */
function cameFrom(f, code) {
  const n = bare(code);
  if (isMember(n)) {
    const r = cameFrom(f, n.object);
    if (!r) return null;
    if (!n.computed) r.steps.push({ key: n.property.name });
    else if (n.property.type === 'NumericLiteral') r.steps.push({ n: n.property.value });
    else if (n.property.type === 'Identifier') r.steps.push({ index: f.resolve(n.property.name, n) });
    else return null;
    return r;
  }
  if (n?.type !== 'Identifier') return null;
  const b = f.resolve(n.name, n);
  if (!b || b === 'murky') return null;
  // The way from the whole pattern to this name: { a: { b } } is a, then b.
  const keys = [];
  let at = b.node;
  while (f.up.get(at).type === 'ObjectProperty') { const p = f.up.get(at); keys.unshift({ key: p.key.name ?? p.key.value }); at = f.up.get(p); }
  const over = f.up.get(at);
  if (b.kind === 'const' && over.type === 'VariableDeclarator') {
    const init = bare(over.init);
    if (!keys.length && (init.type === 'ArrayExpression' || init.type === 'ObjectExpression' || wordsPlace(init))) return { d: over, steps: [] };
    const r = cameFrom(f, init);
    if (r) r.steps.push(...keys);
    return r;
  }
  if (b.kind === 'param' && b.scope.params[0] === at) {
    const call = f.up.get(b.scope);
    if (!isCall(call) || call.callee.property?.name !== 'map' || call.arguments[0] !== b.scope) return null;
    const list = call.callee.object;
    const r = list.type === 'ArrayExpression' ? { d: { init: list }, steps: [] } : cameFrom(f, list), second = b.scope.params[1];
    if (r) r.steps.push({ index: second ? f.bindingAt(second) : null }, ...keys);
    return r;
  }
  return null;
}

/** Does the mark of this element name the very words it shows, for every item? */
function rightMark(f, el, m, wordsPath, covered, elsewhere) {
  const v = m.value?.type === 'JSXExpressionContainer' ? m.value.expression : m.value;
  const file = markFile(v) || wordsPath, foreign = file !== wordsPath;      // a list of another file has its words in that file's
  if (foreign && (!f.app || m.name.name === PIECES_ATTR)) return false;
  const prefix = `${file}#/`;
  const c = contentOf(f, el), code = c.parts.filter(p => p.code).map(p => p.code);
  if (m.name.name === PIECES_ATTR) {
    if (v?.type !== 'StringLiteral' || !v.value.startsWith(prefix)) return false;
    const [key, at] = v.value.slice(prefix.length).split('?at=');
    const shown = c.parts.filter(p => !p.blank && !p.note), own = shown.map(p => (p.code ? wordsPlace(p.code) : null));
    own.forEach(place => place && covered.add(pointerFor(place)));
    const places = own.filter(Boolean);
    return places.length > 0 && places.every((place, i) => place.length === 2 && place[0] === key && place[1] === i)
      && at === own.flatMap((place, i) => (place ? [i] : [])).join(',');
  }
  if (c.words || c.tags || code.length !== 1) return false;
  const direct = wordsPlace(code[0]);
  if (direct) { covered.add(pointerFor(direct)); return !foreign && v?.type === 'StringLiteral' && v.value === `${wordsPath}#${pointerFor(direct)}`; }
  // The pointer in steps: words, numbers, and names of an index.
  let parts;
  if (v?.type === 'StringLiteral') parts = v.value.startsWith(prefix) ? v.value.slice(prefix.length).split('/') : null;
  else if (v?.type === 'TemplateLiteral' && v.quasis[0].value.cooked.startsWith(prefix)) {
    parts = v.quasis.map((q, i) => (i ? q.value.cooked : q.value.cooked.slice(prefix.length))).reduce((all, q, i) => {
      if (i) all[all.length - 1] = v.expressions[i - 1];
      const cut = q.split('/');
      if (i ? cut[0] !== '' : false) all.push(null);
      return i ? [...all, ...cut.slice(1)] : cut;
    }, []);
  }
  if (!parts || parts.includes(null)) return false;
  return (!foreign && leadsTo(f, el, code[0], parts, '', covered)) || (!!f.app && leadsHome(f, el, code[0], parts, '', file, elsewhere));
}

/** Do the parts of a pointer name, for every item, the place this code takes its string from? `more`: the key that says what kind of address it is, where the app's own key does not. */
function leadsTo(f, el, code, parts, more, covered) {
  const from = cameFrom(f, code);
  if (!from || parts.length !== from.steps.length + 1) return false;
  let any = false;
  const visit = (node, steps, at) => {
    node = bare(node);
    if (!steps.length) {
      const place = heldPlace(node);
      if (!place || pointerFor(place) !== `/${parts[0]}${pointerFor(at)}${more}`) return false;
      covered.add(pointerFor(place)); any = true;
      return true;
    }
    const [s, ...rest] = steps, part = parts[at.length + 1];
    if (s.key !== undefined) {
      if (part !== s.key || node?.type !== 'ObjectExpression') return false;
      const p = node.properties.filter(x => (x.key?.name ?? x.key?.value) === s.key).pop();
      return p ? visit(p.value, rest, [...at, s.key]) : true;       // an item without it draws no such element
    }
    if (node?.type !== 'ArrayExpression') return false;
    if (s.n !== undefined) return part === String(s.n) && !!node.elements[s.n] && visit(node.elements[s.n], rest, [...at, s.n]);
    if (part?.type !== 'Identifier' || !s.index || f.resolve(part.name, el) !== s.index) return false;
    return node.elements.every((e, i) => visit(e, rest, [...at, i]));
  };
  return visit(from.d.init, from.steps, []) && any;
}

/** The same for the mark of its addresses: every attribute it names takes its string from there. */
function rightAddresses(f, el, m, wordsPath, covered, elsewhere) {
  const v = m.value?.type === 'JSXExpressionContainer' ? m.value.expression : m.value, file = markFile(v) || wordsPath, foreign = file !== wordsPath;
  if (foreign && !f.app) return false;
  const all = markParts(v, file);
  return !!all && all.every(({ name, parts }) => {
    const kind = name === 'page' ? 'href' : name, on = addressed(f, el);
    if (!on || (kind === 'alt' ? on.kind !== 'src' : on.kind !== kind) || parts[parts.length - 1] !== kind || (name === 'page') !== (on.from === '@tanstack/react-router')) return false;
    const code = codeOf(attrNamed(el, kind === 'alt' ? 'alt' : on.name)), direct = heldPlace(code);
    if (direct) { covered.add(pointerFor(direct)); return !foreign && direct.length === 2 && direct.join('/') === parts.join('/'); }
    if (!foreign && (leadsTo(f, el, code, parts, '', covered) || leadsTo(f, el, code, parts.slice(0, -1), `/${kind}`, covered))) return true;
    return !!f.app && (leadsHome(f, el, code, parts, '', file, elsewhere) || leadsHome(f, el, code, parts.slice(0, -1), `/${kind}`, file, elsewhere));
  });
}

/**
 * The words that other files' marks name, and rightly so: 'file.json#/pointer', put into `elsewhere`. `app` holds every
 * file as it will be (appFiles, with `paths`), `path` is the one whose marks are read.
 */
export function namedElsewhere(path, app, elsewhere) {
  const f = app.open(path);
  for (const el of f?.elements || []) for (const m of el.openingElement.attributes) {
    const name = m.type === 'JSXAttribute' ? m.name.name : null;
    if (name === SOURCE_ATTR || name === INSIDE_ATTR) rightMark(f, el, m, null, new Set(), elsewhere);
    else if (name === ATTRS_ATTR) rightAddresses(f, el, m, null, new Set(), elsewhere);
  }
}

/**
 * The check before a changed component is written. `before` is the file as it
 * was, `after` the changed one, `words` what the words file holds, as the
 * caller read it back (null when the file only got marks for the lists of other
 * files). Options as they were given to changeReact, and for an app with shared
 * lists `all`, its files as they will be (appFiles), and `covered`, what namedElsewhere
 * found in them. Null when the
 * change is exactly the one described above, else the first thing wrong:
 *   'words'      no words, or something in the words file that is not a string
 *   'import'     the import line is not there once, in its place
 *   'attribute'  something else than Kiln's attribute was added to an element
 *   'value'      a value is not what the words were, is used twice or never
 *   'place'      a mark does not name the words its element shows
 *   'differs'    the two programs differ in anything else, or, with every
 *                change put back, the file is not what it was, byte for byte
 *   'unsafe'     words were moved that the reader does not call safe
 *   'unread'     one of the two cannot be followed
 *   'counts'     read again, a moved element still counts as safe, or another one is not what it was
 * Never throws.
 */
export function checkReactChange({ path, before, after, words, ...options }) {
  try {
    const wordsPath = wordsPathFor(path, options), rel = wordsImportFor(path, options);
    if (!wordsPath || typeof before !== 'string' || typeof after !== 'string') return 'unread';
    const places = words && typeof words === 'object' && !Array.isArray(words) ? leaves(words) : [], reads = words !== null;
    if (reads ? !places.length || places.includes(null) : !options.shared?.shows[path]?.length) return 'words';

    let s, now;
    try { s = study(before, path, options); now = options.all?.open(path) || open(after, path); } catch { return 'unread'; }
    if (now.text !== after) return 'unread';
    const was = s.f, line = importLine(rel), spot = importPlace(was, line);
    if (reads ? !spot || after.split(line).length !== 2 : after.includes(WORDS_NAME)) return 'import';
    const extra = now.program.body.filter(n => n.type === 'ImportDeclaration' && after.slice(n.start, n.end) === line);
    if (extra.length !== (reads ? 1 : 0)) return 'import';
    const at = reads ? extra[0].start - spot.add.indexOf(line) : 0;
    if (reads && after.slice(at, at + spot.add.length) !== spot.add) return 'import';

    const pair = sideBySide(was, now, words);
    try {
      pair.same(was.program.directives, now.program.directives);
      pair.same(was.program.body, now.program.body.filter(n => n !== extra[0]));
    } catch (why) { if (typeof why === 'string') return why; throw why; }
    if (places.some(p => !pair.used.has(pointerFor(p))) || pair.used.size !== places.length) return 'value';

    // Everything put back: the old file, byte for byte.
    const spans = [...pair.spans, ...(reads ? [[spot.at, spot.at, at, at + spot.add.length]] : [])].sort((a, b) => a[2] - b[2] || a[3] - b[3]);
    let back = '', k = 0;
    for (const [a, b, c, d] of spans) { if (c < k) return 'differs'; back += after.slice(k, c) + before.slice(a, b); k = d; }
    if (back + after.slice(k) !== before) return 'differs';

    // Every mark names what its element shows, and every moved string is shown by a marked element.
    const covered = new Set(), elsewhere = new Set();
    const ofWords = pair.marked.filter(x => x.m.name.name !== ATTRS_ATTR), ofAttrs = pair.marked.filter(x => x.m.name.name === ATTRS_ATTR);
    for (const x of ofWords) if (!rightMark(now, x.el, x.m, wordsPath, covered, elsewhere)) return 'place';
    for (const x of ofAttrs) if (!rightAddresses(now, x.el, x.m, wordsPath, covered, elsewhere)) return 'place';
    if (places.some(p => !covered.has(pointerFor(p)) && !elsewhere.has(`${wordsPath}#${pointerFor(p)}`) && !options.covered?.has(`${wordsPath}#${pointerFor(p)}`))) return 'place';

    // Only elements the reader calls safe were touched.
    const safe = new Map(s.taken.map(t => [t.el, t.kind]));
    for (const x of ofWords) if (safe.get(x.was) === undefined || x.m.name.name !== (safe.get(x.was) === 'pieces' ? PIECES_ATTR : attrFor(was, x.was, s.opts))) return 'unsafe';

    if (ofAttrs.length !== s.attrs.size) return 'unsafe';
    for (const x of ofAttrs) {
      const names = s.attrs.get(x.was)?.map(a => a.name).sort().join(' ');
      const v = x.m.value.type === 'JSXExpressionContainer' ? x.m.value.expression : x.m.value;
      if (!names || names !== markParts(v, markFile(v)).map(a => a.name).sort().join(' ')) return 'unsafe';
    }

    // Read again: what was moved is marked now, and every other element is what it was before.
    const again = study(after, path, { ...options, shared: undefined }), moved = new Set(ofWords.map(x => x.was)), addressedNow = new Set(ofAttrs.map(x => x.was));
    if (was.elements.length !== again.f.elements.length || moved.size !== ofWords.length || addressedNow.size !== ofAttrs.length) return 'counts';
    for (let i = 0; i < was.elements.length; i++) {
      const a = s.attrState.get(was.elements[i]), b = again.attrState.get(again.f.elements[i]);
      if (addressedNow.has(was.elements[i]) ? b !== 'marked' : a !== b) return 'counts';
    }
    for (let i = 0; i < was.elements.length; i++) {
      const a = s.state.get(was.elements[i]), b = again.state.get(again.f.elements[i]);
      if (moved.has(was.elements[i]) ? b !== undefined && b !== 'marked' : a !== b) return 'counts';
    }
    return null;
  } catch { return 'unread'; }
}
