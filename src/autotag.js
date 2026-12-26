/**
 * Heuristic first-pass auto-tagger: given a page's HTML, decide which elements
 * are content and annotate them (data-cms / data-cms-attr / data-cms-repeat /
 * data-cms-menu) by splicing attributes at exact source offsets — the same
 * technique the engine uses, so hand-written formatting survives untouched.
 *
 * This is deliberately a FIRST PASS: conservative rules, reviewable via
 * `git diff`, refinable in the browser with Make-editable. It never touches
 * anything already annotated, so running it twice is a no-op.
 *
 * "Never touches" is meant whole: a part that is already marked keeps its
 * inside and its outside. Nothing within it is marked (a paragraph in a marked
 * block of text would become a part inside a part), nothing that holds it is
 * marked (a heading around a marked link would swallow the link's own mark),
 * and a group of blocks with a mark anywhere inside is not turned into a list
 * (that would change how parts someone marked by hand are published).
 *
 * Beyond headings, paragraphs and pictures it marks a button's words, a list
 * in the main text of a page, and the pictures in the site's header (its
 * logo). It marks nothing inside a form a visitor fills in.
 *
 * Last it looks at the words in plain elements: a span, a box, a table's
 * cell, a line of a list, a phone or mail link. A price, a time, a phone
 * number, a mail address or a street address is marked wherever it stands,
 * the site's header and footer included; any other words only in the main text
 * of the page. What is not the page's own words is told apart in
 * plain-words.js: icons, counters, menus, whatever a script fills in.
 */

import { parse } from 'parse5';
import { isBuilderName } from './builder-words.js';
import { isNotice } from './engine.js';
import { attrOf, elementChildren, textOf, wordsOf, factOf, closedThatDay, notItsWords, filledByScripts, isFilledBy, isWorded, mostlyLinks, nameWords, wordsBeside } from './plain-words.js';

const FIELD_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'figcaption']);
const SKIP_SUBTREES = new Set(['script', 'style', 'svg', 'template', 'noscript']);
const CMS_ATTRS = ['data-cms', 'data-cms-repeat', 'data-cms-menu'];

const hasCms = (node) => !!node.attrs?.some(a => CMS_ATTRS.includes(a.name));
/** Marked itself in a way that makes its whole inside its own: a field, a menu, or a part that comes from a content file. */
const ownsInside = (node) => !!node.attrs?.some(a => a.name === 'data-cms' || a.name === 'data-cms-menu' || a.name === 'data-kiln-source');
/** True when anything under `node` (not `node` itself) is already marked, in the file or by this run (`now`). */
function holdsMarked(node, now) {
  for (const c of node.childNodes || []) {
    if (c.tagName && (hasCms(c) || now?.has(c) || attrOf(c, 'data-kiln-source') !== undefined || holdsMarked(c, now))) return true;
  }
  return false;
}
/**
 * True when a block holds something the pass marks inside a list (the same
 * rules as tagRepeatItem below). A group whose blocks hold none, such as a row
 * of short labels, is not made a list: its blocks could be copied and moved
 * but never reworded.
 */
function holdsMarkable(node) {
  if (skipped(node)) return false;
  if (node.tagName && !hasCms(node)) {
    if (/^h[1-6]$/.test(node.tagName) || ['p', 'figcaption', 'blockquote', 'time'].includes(node.tagName)) { if (textOf(node)) return true; }
    else if (node.tagName === 'img' && attrOf(node, 'src')) return true;
  }
  return (node.childNodes || []).some(c => c.tagName && holdsMarkable(c));
}
/** True when `node` is `root` or somewhere under it. */
function within(root, node) {
  for (let n = node; n; n = n.parentNode) if (n === root) return true;
  return false;
}

// ── Forms, buttons, lists ────────────────────────────────────────────────────
// A form a visitor fills in is not the page's words: its labels, notes and
// submit button are left alone. A form wrapped round a whole page (as ASP.NET
// pages are) is the page itself, so it is read like any other part.
const PAGE_PARTS = new Set(['main', 'header', 'footer', 'nav', 'article', 'section', 'aside', 'h1']);
function holdsTag(node, tags) {
  return (node.childNodes || []).some(c => c.tagName && (tags.has(c.tagName) || holdsTag(c, tags)));
}
const isForm = (node) => node.tagName === 'form' && !holdsTag(node, PAGE_PARTS);
/** Nothing in here is ever marked: code, drawings, and forms. */
const skipped = (node) => SKIP_SUBTREES.has(node.tagName) || isForm(node) || isNotice(node);   // the notice on every page is changed in its own panel

// What a button or a line of a list may hold and still be changed as words.
// An icon drawn inside (svg, img) is not among them: changing the words would
// put the icon at risk, so such a button or list is left as it is.
const WORD_TAGS = new Set(['span', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'mark', 'sub', 'sup', 'br', 'wbr',
  'abbr', 'code', 'kbd', 'cite', 'q', 'del', 'ins', 'time']);
const LIST_TAGS = new Set([...WORD_TAGS, 'a', 'ul', 'ol', 'li']);
/** True when every element under `node` is one of `allowed`. */
function holdsOnly(node, allowed) {
  return elementChildren(node).every(c => allowed.has(c.tagName) && holdsOnly(c, allowed));
}

// button  btn  btn-primary  button-large  wp-block-button__link  wp-element-button
// elementor-button  et_pb_button  add_to_cart_button
const BUTTON_CLASS = /^(?:btn|button)(?:[-_].*)?$|[-_](?:btn|button)(?:__link)?$/i;
// A button that opens or switches something on the page is the page's working part, not its words.
const SWITCH_ATTRS = ['aria-expanded', 'aria-controls', 'aria-haspopup', 'aria-pressed', 'aria-selected',
  'data-toggle', 'data-bs-toggle', 'data-target', 'data-bs-target'];
/**
 * A link or button that is plainly a button, by its class or role="button",
 * holding nothing but words. The mark goes on the link itself: the editor
 * shows a marked link's address beside its words, so both can be changed.
 */
function isButton(node) {
  if (node.tagName !== 'a' && node.tagName !== 'button') return false;
  const named = (attrOf(node, 'class') || '').split(/\s+/).some(c => BUTTON_CLASS.test(c));
  if (!named && !(node.tagName === 'a' && attrOf(node, 'role') === 'button')) return false;
  if (SWITCH_ATTRS.some(a => attrOf(node, a) !== undefined)) return false;
  if (node.tagName === 'button' && (/^(submit|reset)$/i.test(attrOf(node, 'type') || '') || attrOf(node, 'form') !== undefined)) return false;
  return /\p{L}{2}/u.test(textOf(node)) && holdsOnly(node, WORD_TAGS);
}

// A list is in the main text when the nearest part that says where it is, is
// an article, <main> or the block a theme puts a page's or post's text in, and
// not a menu, header, footer or sidebar.
const MAIN_TEXT_CLASSES = new Set(['entry-content', 'post-content', 'page-content', 'article-content', 'wp-block-post-content',
  'post-body', 'article-body', 'main-content', 'site-content', 'content', 'prose']);
const MAIN_TEXT_IDS = new Set(['content', 'main', 'main-content', 'primary']);
const BESIDE_CLASSES = new Set(['sidebar', 'widget', 'widget-area', 'menu', 'nav', 'navigation', 'navbar', 'breadcrumb', 'breadcrumbs', 'pagination']);
function inMainText(parts) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const a = parts[i], role = attrOf(a, 'role');
    const cls = (attrOf(a, 'class') || '').split(/\s+/);
    if (['nav', 'header', 'footer', 'aside'].includes(a.tagName) || role === 'navigation' || role === 'complementary' || cls.some(c => BESIDE_CLASSES.has(c))) return false;
    if (a.tagName === 'article' || a.tagName === 'main' || role === 'main' || MAIN_TEXT_IDS.has(attrOf(a, 'id')) || cls.some(c => MAIN_TEXT_CLASSES.has(c))) return true;
  }
  return false;
}
/** How many letters of `node` are inside links. */
function linkLetters(node) {
  let n = 0;
  (function walk(x, inLink) {
    if (x.nodeName === '#text' && inLink) n += x.value.replace(/\s/g, '').length;
    for (const c of x.childNodes || []) walk(c, inLink || x.tagName === 'a');
  })(node, false);
  return n;
}
/**
 * A list of words: every child is a line, the lines hold words (and links and
 * lists of their own) and nothing else, and it is not a list of links. A list
 * where more than half the lines are only a link is a menu, a row of page
 * numbers or tabs, and keeps the handling it had.
 */
function isWordList(node) {
  const lines = elementChildren(node);
  if (!lines.length || lines.some(l => l.tagName !== 'li') || !holdsOnly(node, LIST_TAGS)) return false;
  const worded = lines.filter(l => textOf(l));
  if (!worded.length || textOf(node).length < 3) return false;
  const onlyLinks = worded.filter(l => linkLetters(l) >= textOf(l).replace(/\s/g, '').length).length;
  return onlyLinks * 2 <= worded.length;
}

/** A list's words with a space between its lines, for its name: "Shape" and "Score" are two words. */
function listWords(node) {
  let out = '';
  (function walk(n) {
    const line = ['li', 'ul', 'ol'].includes(n.tagName);
    if (line) out += ' ';
    if (n.nodeName === '#text') out += n.value;
    for (const c of n.childNodes || []) walk(c);
    if (line) out += ' ';
  })(node);
  return out.replace(/\s+/g, ' ').trim();
}

// ── Names that say how a thing looks, not what it is ─────────────────────────
// A field's name starts with the name of the part of the page it is in, taken
// from an id or a class. A page styled with a utility framework (Tailwind,
// Bootstrap and the like) carries dozens of classes such as mx-auto, gap-10 or
// md:grid-cols-3, and a name made from one of those (mx_auto_our_story) tells
// the owner nothing. isStylingName says which names to pass over. The rule:
//   1. it has a character a hand-written name never has   md:flex  w-1/2  p-[3px]  -mt-2
//   2. it is one of the single words frameworks lay out with   flex  grid  hidden  container
//   3. it starts with a property or its short form        mx-auto  gap-10  text-lg  bg-white
//   4. it ends in a side or a size                        border-t  hairline-t  btn-sm  w-full
//   5. it starts with a word that is also an ordinary word, and ends in a
//      number or a setting                                top-0  order-2  list-none  self-center
// Everything else is taken as a name: hero, card, footer, intro-block, card-1,
// top-bar, order-form, self-care.
const STYLE_WORDS = new Set(['wrap', 'wrapper', 'container', 'inner', 'row', 'col', 'grid', 'flex',
  'reveal', 'rise', 'fade', 'animate', 'section', 'content', 'main', 'box', 'block', 'body',
  'hidden', 'visible', 'invisible', 'relative', 'absolute', 'fixed', 'sticky', 'static', 'inline', 'contents',
  'uppercase', 'lowercase', 'capitalize', 'italic', 'underline', 'truncate', 'antialiased', 'group', 'peer',
  'isolate', 'clearfix', 'transition', 'transform', 'shadow', 'rounded', 'border', 'grow', 'shrink',
  'root', 'app']);
const STYLE_ROOTS = new Set(['m', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me', 'p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe',
  'w', 'h', 'z', 'bg', 'gap', 'min', 'max', 'sr', 'd', 'g', 'gx', 'gy', 'fs', 'fw', 'lh', 'u', 'is', 'has', 'js', 'css', 'sc', 'jsx',
  'text', 'font', 'border', 'rounded', 'shadow', 'ring', 'outline', 'divide', 'items', 'justify', 'leading', 'tracking',
  'opacity', 'overflow', 'overscroll', 'space', 'transition', 'duration', 'ease', 'delay', 'animate', 'cursor', 'whitespace',
  'aspect', 'inset', 'backdrop', 'blur', 'brightness', 'scale', 'rotate', 'translate', 'skew', 'flex', 'grid', 'inline',
  'col', 'row', 'align', 'display', 'position', 'pointer', 'decoration']);
const MAYBE_ROOTS = new Set(['top', 'right', 'bottom', 'left', 'start', 'end', 'line', 'size', 'list', 'table', 'content', 'scroll',
  'basis', 'span', 'order', 'from', 'via', 'to', 'place', 'self', 'select', 'break', 'float', 'columns', 'origin', 'object',
  'fill', 'stroke', 'snap', 'grow', 'shrink', 'underline']);
const SIDES = new Set(['t', 'b', 'l', 'r', 'x', 'y', 's', 'e', 'tl', 'tr', 'bl', 'br']);
const SIZES = new Set(['xs', 'sm', 'md', 'lg', 'xl', 'full', 'auto', 'none', 'screen', 'px', 'fit', 'min', 'max']);
const SETTINGS = new Set(['center', 'start', 'end', 'between', 'around', 'evenly', 'stretch', 'baseline', 'wrap', 'nowrap',
  'reverse', 'hidden', 'visible', 'left', 'right', 'top', 'bottom', 'first', 'last', 'col', 'row', 'cols', 'rows', 'cover',
  'contain', 'words', 'all', 'inside', 'outside', 'disc', 'decimal', 'fixed', 'flex', 'grid', 'block', 'current', 'transparent']);

/** True when an id or class says how a thing looks or is laid out, so it is no name for a part of the page. */
export function isStylingName(name) {
  const n = String(name).toLowerCase();
  if (/[^a-z0-9_-]/.test(n) || n.startsWith('-')) return true;
  if (STYLE_WORDS.has(n.replace(/[-_]?\d+$/, ''))) return true;
  const parts = n.split('-').filter(Boolean);
  if (parts.length < 2) return false;
  const root = parts[0], last = parts[parts.length - 1];
  if (STYLE_ROOTS.has(root)) return true;
  if (SIDES.has(last) || SIZES.has(last) || /^\d+xl$/.test(last)) return true;
  return MAYBE_ROOTS.has(root) && (/^\d/.test(last) || SETTINGS.has(last));
}

// ── Words in plain elements ──────────────────────────────────────────────────
// An element counts when it holds words itself and nothing but word markup
// inside. A cell, a term or an address counts too when its words are all in
// markup (<td><b>$5</b></td>): the whole cell is what a person means to change.
const CELLS = new Set(['td', 'th', 'dt', 'dd', 'address']);
const PLAIN_TAGS = new Set([...CELLS, 'div', 'span', 'li', 'a', 'strong', 'b', 'em', 'i', 'small', 'mark', 'time']);
const PLAIN_INSIDE = new Set([...WORD_TAGS, 'a']);
// A bit of a line that was given an id was given it for a script to find: "<span id="total">$40</span>".
const isHook = (n) => WORD_TAGS.has(n.tagName) && !!attrOf(n, 'id');
// A page keeps working only so long: every mark is a part the editor watches.
// A table with more cells than this is a sheet of data, not a price list, and
// all its cells are left (a part of a table marked and the rest not would only
// puzzle); a price list of sixty rows and four columns is well inside it. And
// on a page that already has PAGE_MOST marks, no plain words are added. Both
// numbers count what is in the file, so a second run stops at the same place.
const TABLE_MOST = 300;
const PAGE_MOST = 1000;

const isContactLink = (n) => n.tagName === 'a' && /^\s*(?:tel|mailto|sms):/i.test(attrOf(n, 'href') || '');
const namedLike = (n, re) => [attrOf(n, 'id'), ...(attrOf(n, 'class') || '').split(/\s+/)].some(t => t && re.test(t.toLowerCase()));
const PAGE_BODY = new Set(['main', 'article', 'section']);
/** 'footer', 'header', 'beside' (a sidebar, a widget) or 'text': which part of the page something stands in. */
function regionOf(parts) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const a = parts[i], role = attrOf(a, 'role');
    if (a.tagName === 'footer' || role === 'contentinfo' || namedLike(a, /^(?:site|page|main|global)?[-_]?footer(?:[-_]|$)/)) return 'footer';
    const inBody = parts.slice(0, i).some(p => PAGE_BODY.has(p.tagName));
    if (role === 'banner' || (!inBody && (a.tagName === 'header' || namedLike(a, /^(?:site|page|main|global|top)?[-_]?(?:header|topbar|top-bar)$/)))) return 'header';
    if (a.tagName === 'aside' || role === 'complementary' || namedLike(a, /^(?:sidebar|widget|widget-area)$/)) return 'beside';
  }
  return 'text';
}

/** A name made of words, held to a length without cutting a word in half ("testimonials_s", "elementor_widg"). One long word stays whole. */
function wholeWords(s, max) {
  if (s.length <= max) return s;
  const words = s.split('_');
  let out = words[0];
  for (const w of words.slice(1)) { if (out.length + 1 + w.length > max) break; out += '_' + w; }
  return out;
}

function slug(text, words = 3) {
  const s = String(text).toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim()
    .split(/\s+/).slice(0, words).join('_');
  return wholeWords(s.replace(/^[0-9_]+/, ''), 28).slice(0, 40) || 'text';
}

/** tag + sorted classes — two siblings with the same signature are "the same kind of block" */
function signature(node) {
  const cls = (attrOf(node, 'class') || '').split(/\s+/).filter(Boolean).sort().join('.');
  return `${node.tagName}${cls ? '.' + cls : ''}`;
}

/**
 * Analyze + annotate one page. Returns { html, counts } where counts =
 * { fields, images, repeats, menu } — all zero and html unchanged when there
 * is nothing (new) to tag.
 */
export function autotag(raw) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  const splices = [];   // { offset, text }
  const counts = { fields: 0, images: 0, repeats: 0, menu: 0 };
  const usedKeys = new Set();

  const uniq = (base) => {
    let k = base, i = 2;
    while (usedKeys.has(k)) k = `${base}_${i++}`;
    usedKeys.add(k);
    return k;
  };
  const insertPoint = (node) => {
    const loc = node.sourceCodeLocation?.startTag;
    if (!loc) return null;
    const text = raw.slice(loc.startOffset, loc.endOffset);
    return loc.endOffset - (text.endsWith('/>') ? 2 : 1);
  };
  const marked = new Set();   // what this run has marked: never the same element twice
  // A tag that is never closed ("<b>Open 9 to 5</div>") is repeated by the
  // browser in every block that follows, and all of those elements stand for
  // the one tag in the file. A name on it would be the name of all of them,
  // and a change to one block's words would land in another's.
  const tagsAt = new Map();
  (function count(n) {
    const at = n.sourceCodeLocation?.startTag?.startOffset;
    if (n.tagName && at !== undefined) tagsAt.set(at, (tagsAt.get(at) || 0) + 1);
    for (const c of n.childNodes || []) count(c);
  })(doc);
  const isRepeated = (n) => tagsAt.get(n.sourceCodeLocation?.startTag?.startOffset) > 1;
  const holdsRepeated = (n) => elementChildren(n).some(c => isRepeated(c) || holdsRepeated(c));
  const annotate = (node, attrs) => {
    if (marked.has(node) || isRepeated(node)) return false;
    const at = insertPoint(node);
    if (at === null) return false;
    splices.push({ offset: at, text: attrs });
    marked.add(node);
    return true;
  };

  // Pre-scan: existing keys stay reserved so generated ones can't collide.
  (function scan(n) {
    for (const a of n.attrs || []) if (CMS_ATTRS.includes(a.name)) usedKeys.add(a.value);
    for (const c of n.childNodes || []) scan(c);
  })(doc);

  // Locate landmarks.
  let main = null, header = null, firstNav = null, body = null;
  (function find(n) {
    if (n.tagName === 'main' && !main) main = n;
    if (n.tagName === 'header' && !header) header = n;
    if (n.tagName === 'nav' && !firstNav) firstNav = n;
    if (n.tagName === 'body' && !body) body = n;
    for (const c of n.childNodes || []) find(c);
  })(doc);

  // ── Menu: the primary nav (inside <header> if there is one) with ≥3 links ──
  const navHost = (function findNav(n) {
    if (n?.tagName === 'nav') return n;
    for (const c of n?.childNodes || []) { const f = findNav(c); if (f) return f; }
    return null;
  })(header) || firstNav;
  if (navHost && !hasCms(navHost)) {
    const links = [];
    (function la(n) { if (n.tagName === 'a') links.push(n); for (const c of n.childNodes || []) la(c); })(navHost);
    if (links.length >= 3 && annotate(navHost, ' data-cms-menu="main"')) counts.menu++;
  }

  // ── Section prefix for key names: nearest ancestor section/article id/class ──
  // A name is taken from an id or class that says what the part is. Classes
  // that only style it (see isStylingName) are passed over, so the search
  // moves on to the next class, then outward to the part that holds this one.
  const prefixFor = (ancestors) => {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const a = ancestors[i];
      if (!['section', 'article', 'aside', 'footer', 'header', 'div'].includes(a.tagName)) continue;
      const hints = [attrOf(a, 'id'), ...(attrOf(a, 'class') || '').split(/\s+/)].filter(Boolean);
      // A page builder's or theme's own class ("elementor-widget-container",
      // "astra-shop-thumbnail-wrap") says which tool made the part, not what
      // it is. No name is made from it: null sends the caller to the part's
      // own words, or to where the part is (wordsKey, imgKey, placeOf).
      if (hints.some(isBuilderName)) return null;
      const hint = hints.find(h => /^[a-z]/i.test(h) && !isStylingName(h));
      if (hint) return wholeWords(slug(hint, 2), 14);
    }
    return 'page';
  };

  // Where a part is, in a word anyone would use, on a page whose classes are a builder's.
  const placeOf = (ancestors) => {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const a = ancestors[i];
      if (a.tagName === 'header') return 'header';
      if (a.tagName === 'footer') return 'footer';
      if (a.tagName === 'aside') return 'sidebar';
      const cls = (attrOf(a, 'class') || '').split(/\s+/);
      if (cls.includes('products') || cls.includes('product')) return 'shop';
    }
    return 'page';
  };
  // Words: "hero_welcome_home" where the page names its parts; on a builder's
  // page the words themselves, "featured_products_heading" for a heading.
  const wordsKey = (n, ancestors, text) => {
    const prefix = prefixFor(ancestors);
    if (prefix !== null) return `${prefix}_${slug(text)}`;
    const place = placeOf(ancestors);
    const lead = place === 'page' || place === 'shop' ? '' : place + '_';
    return `${lead}${slug(text)}${/^h[1-6]$/.test(n.tagName) ? '_heading' : ''}`;
  };
  // A picture: "hero_img"; on a builder's page what its description says
  // ("yellow_shoes_img"), or without one where it is ("shop_img_2").
  const imgKey = (n, ancestors) => {
    const prefix = prefixFor(ancestors);
    if (prefix !== null) return `${prefix}_img`;
    const alt = (attrOf(n, 'alt') || '').trim();
    const words = /[a-z]{3}/i.test(alt) ? slug(alt) : '';
    return `${words && words !== 'text' ? words : placeOf(ancestors)}_img`;
  };

  // ── Repeats: a container whose element children are ≥3 same-signature blocks ──
  const repeatContainers = new Set();
  const repeatKeys = new Map();   // this run's lists and their names, for the plain words in their blocks
  const insideRepeat = (ancestors) => ancestors.some(a => repeatContainers.has(a) || a.attrs?.some(x => x.name === 'data-cms-repeat'));
  const inMenu = (ancestors, node) => [node, ...ancestors].some(a => a === navHost || a.tagName === 'nav');

  const scope = main || body || doc;
  (function findRepeats(n, ancestors) {
    if (skipped(n) || (n.tagName && ownsInside(n))) return;
    const kids = elementChildren(n).filter(k => k.tagName !== 'template');
    if (n.tagName && !hasCms(n) && !insideRepeat(ancestors) && !inMenu(ancestors, n) && kids.length >= 3 && !kids.some(isNotice) && !holdsMarked(n, marked)) {
      const sigs = kids.map(signature);
      const top = sigs.sort().filter((s, i, a) => s === a[0]).length >= 3 ? sigs[0] : null;
      const share = kids.filter(k => signature(k) === sigs[0]).length / kids.length;
      // all (or nearly all) children are the same kind of block, and blocks have content
      if (top && share >= 0.8 && textOf(kids[0]).length > 0 && !['table', 'tbody', 'thead', 'tfoot', 'tr', 'select', 'optgroup', 'datalist'].includes(n.tagName)
        && kids.filter(k => signature(k) === sigs[0]).every(holdsMarkable)) {
        const prefix = prefixFor([...ancestors, n]) ?? placeOf([...ancestors, n]);
        const key = uniq(`${prefix}_items`);
        if (annotate(n, ` data-cms-repeat="${key}"`)) {
          counts.repeats++;
          repeatContainers.add(n);
          repeatKeys.set(n, key);
          // Shared field keys across every block (Kiln's repeat convention).
          for (const item of elementChildren(n)) tagRepeatItem(item, key);
          return;   // don't descend further — fields are handled per item
        }
      }
    }
    for (const c of n.childNodes || []) if (c.tagName) findRepeats(c, [...ancestors, n]);
  })(scope, []);

  function tagRepeatItem(item, repKey) {
    let heads = 0, bodies = 0, imgs = 0;
    (function walk(n) {
      if (skipped(n)) return;
      if (n.tagName && !hasCms(n)) {
        if (/^h[1-6]$/.test(n.tagName) && textOf(n)) { if (annotate(n, ` data-cms="${repKey}_title${heads++ ? heads : ''}"`)) counts.fields++; return; }
        if ((n.tagName === 'p' || n.tagName === 'figcaption' || n.tagName === 'blockquote') && textOf(n)) { if (annotate(n, ` data-cms="${repKey}_body${bodies++ ? bodies : ''}"`)) counts.fields++; return; }
        if (n.tagName === 'time' && textOf(n)) { if (annotate(n, ` data-cms="${repKey}_when" data-cms-plain`)) counts.fields++; return; }
        if (n.tagName === 'img' && attrOf(n, 'src')) { if (annotate(n, ` data-cms="${repKey}_img${imgs++ ? imgs : ''}" data-cms-attr="src"`)) counts.images++; return; }
      }
      for (const c of n.childNodes || []) walk(c);
    })(item);
  }

  // ── Plain fields + images everywhere in scope (outside repeats/menu) ──
  (function tagFields(n, ancestors) {
    if (skipped(n) || repeatContainers.has(n)) return;
    if (n.tagName && ownsInside(n)) return;   // already marked: its inside is its own
    if (n.tagName && !hasCms(n) && !insideRepeat(ancestors) && !inMenu(ancestors, n)) {
      if (FIELD_TAGS.has(n.tagName)) {
        const text = textOf(n);
        if (text.length >= 3 && !elementChildren(n).some(k => FIELD_TAGS.has(k.tagName)) && !holdsMarked(n, marked)) {
          const key = uniq(wordsKey(n, ancestors, text));
          if (annotate(n, ` data-cms="${key}"`)) counts.fields++;
          return;
        }
      }
      if (n.tagName === 'img' && attrOf(n, 'src')) {
        const key = uniq(imgKey(n, ancestors));
        if (annotate(n, ` data-cms="${key}" data-cms-attr="src"`)) counts.images++;
        return;
      }
      // A button: its words, marked on the link itself so its address can be
      // changed beside them. One inside a marked paragraph or heading is never
      // reached, and one that holds a marked part is passed over.
      if (isButton(n) && !holdsMarked(n, marked)) {
        const key = uniq(`${wordsKey(n, ancestors, textOf(n))}_button`);
        if (annotate(n, ` data-cms="${key}"`)) counts.fields++;
        return;
      }
      // A list in the main text: one part, so a line can be changed, added or taken out.
      if ((n.tagName === 'ul' || n.tagName === 'ol') && inMainText([...ancestors, n]) && isWordList(n) && !holdsMarked(n, marked)) {
        const key = uniq(`${wordsKey(n, ancestors, listWords(n))}_list`);
        if (annotate(n, ` data-cms="${key}"`)) counts.fields++;
        return;
      }
    }
    for (const c of n.childNodes || []) if (c.tagName) tagFields(c, [...ancestors, n]);
  })(scope, []);

  // Also tag footer content (contact lines etc.) when scope was <main>. A
  // footer that lies inside <main> has had its pass already.
  if (main && body) {
    let footer = null;
    (function ff(n) { if (n.tagName === 'footer' && !footer) footer = n; for (const c of n.childNodes || []) ff(c); })(body);
    if (footer && !within(main, footer)) {
      (function tagFields(n, ancestors) {
        if (skipped(n) || repeatContainers.has(n)) return;
        if (n.tagName && (ownsInside(n) || marked.has(n) || attrOf(n, 'data-cms-repeat') !== undefined)) return;   // already marked: its inside is its own
        if (n.tagName && !hasCms(n) && !inMenu(ancestors, n) && FIELD_TAGS.has(n.tagName)) {
          const text = textOf(n);
          if (text.length >= 3 && !holdsMarked(n, marked)) {
            const key = uniq(`footer_${slug(text)}`);
            if (annotate(n, ` data-cms="${key}"`)) counts.fields++;
            return;
          }
        }
        for (const c of n.childNodes || []) if (c.tagName) tagFields(c, [...ancestors, n]);
      })(footer, []);
    }
  }

  // The site's header, when it lies outside <main>: its logo and any other
  // picture in it, marked like the pictures of the page. Nothing in its menu.
  if (main && body) {
    const top = (function findTop(n) {
      if (n === main || n.tagName === 'footer' || skipped(n)) return null;
      if (n.tagName === 'header' || attrOf(n, 'role') === 'banner') return n;
      for (const c of n.childNodes || []) { const f = c.tagName ? findTop(c) : null; if (f) return f; }
      return null;
    })(body);
    const isLogo = (n, ancestors) => [n, ...ancestors.slice(-3)].some(a => /logo|brand/i.test(`${attrOf(a, 'class') || ''} ${attrOf(a, 'id') || ''}`));
    if (top) (function tagTop(n, ancestors) {
      if (skipped(n) || repeatContainers.has(n) || n.tagName === 'nav') return;
      if (ownsInside(n) || marked.has(n) || attrOf(n, 'data-cms-repeat') !== undefined) return;   // already marked: its inside is its own
      if (n.tagName === 'img' && attrOf(n, 'src') && !hasCms(n)) {
        const key = uniq(isLogo(n, ancestors) ? 'logo_img' : prefixFor(ancestors) === 'page' ? 'header_img' : imgKey(n, ancestors));
        if (annotate(n, ` data-cms="${key}" data-cms-attr="src"`)) counts.images++;
        return;
      }
      for (const c of n.childNodes || []) if (c.tagName) tagTop(c, [...ancestors, n]);
    })(top, []);
  }

  // ── Words in plain elements (see PLAIN_TAGS) ──
  const filled = filledByScripts(doc);
  const tableSize = new Map();
  const inBigTable = (parts) => {
    const table = parts.find(p => p.tagName === 'table');   // the outermost: a table in a table is the same sheet
    if (!table) return false;
    if (!tableSize.has(table)) {
      let n = 0;
      (function cells(x) { if ((x.tagName === 'td' || x.tagName === 'th') && textOf(x)) n++; for (const c of x.childNodes || []) cells(c); })(table);
      tableSize.set(table, n);
    }
    return tableSize.get(table) > TABLE_MOST;
  };
  const isFilled = (n) => isFilledBy(filled, n);
  /** Something under `n` that is not the page's words (a clock, a count, an icon written as a word); an icon that is drawn and holds no words does no harm. */
  const holdsOther = (n) => elementChildren(n).some(c => isHook(c) || isFilled(c) || (notItsWords(c) && !!textOf(c)) || holdsOther(c));
  /** Its own words, not those of an element in it: letters or a digit, not a stray "|" or ":". */
  const saysItself = (n) => /\p{L}{2}|\d/u.test((n.childNodes || []).filter(c => c.nodeName === '#text').map(c => c.value).join(' '));
  /** How many elements under `n` hold words of the page themselves. */
  const wordedUnder = (n) => elementChildren(n).filter(c => !notItsWords(c)).reduce((sum, c) => sum + (saysItself(c) ? 1 : 0) + wordedUnder(c), 0);

  // What `n` holds as plain words: { text, fact, cell }, or null.
  const plainWords = (n, parts) => {
    const heading = FIELD_TAGS.has(n.tagName);
    if (!heading && !PLAIN_TAGS.has(n.tagName)) return null;
    const cell = CELLS.has(n.tagName);
    if (!cell && !saysItself(n) && !(isContactLink(n) || heading)) return null;
    if (isRepeated(n) || holdsRepeated(n)) return null;
    if (!holdsOnly(n, PLAIN_INSIDE) || holdsMarked(n, marked) || holdsOther(n) || isHook(n) || isFilled(n) || (isFilled(n.parentNode) && elementChildren(n.parentNode).length === 1)) return null;
    // Lines of a list that someone marked by hand: the ones they left are left.
    if (n.tagName === 'li' && elementChildren(n.parentNode).some(hasCms)) return null;
    const text = wordsOf(n), fact = factOf(text) || (closedThatDay(n, text) ? 'hours' : null);
    if (!isWorded(text, { fact, cell })) return null;
    if (heading && !fact) return null;   // a heading or a paragraph outside the main text keeps the handling it had
    if (n.tagName === 'a' && !fact && !isContactLink(n)) return null;   // an ordinary link goes on being one
    if (inBigTable(parts)) return null;
    const linked = elementChildren(n).length > 0 && mostlyLinks(n);
    if (linked) {
      // Nothing but a phone or mail link in it: the link itself is marked, so its address is changed beside its words.
      let link = n;
      while (link.tagName !== 'a' && elementChildren(link).length === 1 && wordsOf(elementChildren(link)[0]) === text) link = elementChildren(link)[0];
      if (isContactLink(link)) return null;
      const table = cell && parts.find(p => p.tagName === 'table');
      if (!fact && (!table || mostlyLinks(table))) return null;   // a row of links
    }
    return { text, fact, cell };
  };
  // Every plain element under `root` that holds words, in the order of the page.
  const plainUnder = (root, above, found) => {
    (function walk(n, parts) {
      if (n !== root) {
        if (skipped(n) || inMenu([], n) || notItsWords(n) || ownsInside(n) || marked.has(n) || attrOf(n, 'data-cms-repeat') !== undefined) return;
        const has = plainWords(n, parts);
        if (has) { found(n, parts, has); return; }
        // A link whose words are all in one element ("Read more") is an
        // ordinary link too. One with a picture, or with several texts, is a card.
        if (n.tagName === 'a' && !isContactLink(n) && !factOf(textOf(n)) && wordedUnder(n) < 2 && !holdsTag(n, new Set(['img', 'picture']))) return;
      }
      for (const c of n.childNodes || []) if (c.tagName) walk(c, [...parts, n]);
    })(root, above);
  };
  const partsAbove = (n) => { const out = []; for (let p = n.parentNode; p && p.tagName; p = p.parentNode) out.unshift(p); return out; };

  let room = PAGE_MOST - (function count(n) {
    return (n.tagName && (hasCms(n) || marked.has(n)) ? 1 : 0) + (n.childNodes || []).reduce((sum, c) => sum + count(c), 0);
  })(doc);

  /**
   * The plain words of a list's blocks. The same part has the same name in
   * every block, so what is found is sorted by where it stands: under the
   * same elements with the same classes. Where some blocks have fewer of them
   * than others (a dish with no price), the kind of fact tells which is
   * missing, so a "Vegan" never takes the name of the price that is not there.
   */
  function tagRepeatWords(list, key) {
    const above = [...partsAbove(list), list];
    const inText = regionOf(above) === 'text';
    const places = new Map();   // where → [{ n, block, has }]
    const step = (n) => ({ tag: n.tagName, cls: (attrOf(n, 'class') || '').split(/\s+/).filter(Boolean).sort() });
    elementChildren(list).forEach((block, at) => !ownsInside(block) && !marked.has(block) && plainUnder(block, above, (n, parts, has) => {
      const steps = [...parts.slice(parts.indexOf(block) + 1), n].map(step);
      const where = JSON.stringify(steps);
      if (!places.has(where)) places.set(where, { steps, all: [] });
      places.get(where).all.push({ n, at, has });
    }));
    // One place written two ways: "price" in one block, "price sale" in
    // another. The same elements, a class in common at every step (or none on
    // either side), and never both in one block.
    const sameStep = (a, b) => a.tag === b.tag && ((!a.cls.length && !b.cls.length) || a.cls.some(c => b.cls.includes(c)));
    const slots = [];
    for (const place of places.values()) {
      const perBlock = new Map();
      for (const f of place.all) perBlock.set(f.at, [...(perBlock.get(f.at) || []), f]);
      const even = new Set([...perBlock.values()].map(l => l.length)).size === 1;
      const byName = new Map();
      for (const found of perBlock.values()) {
        const seen = {};
        found.forEach((f, i) => {
          const kind = f.has.fact || 'text';
          const id = even ? `${i}` : `${kind} ${seen[kind] = (seen[kind] || 0) + 1}`;
          byName.set(id, [...(byName.get(id) || []), f]);
        });
      }
      for (const found of byName.values()) {
        // "Bacon bap £6.50" is a line of a menu, "from £6.50" is a price.
        const kinds = found.map(f => (nameWords(f.has.text).split(' ').length > 1 ? 'text' : f.has.fact || 'text'));
        const kind = kinds.find(k => k !== 'text' && kinds.filter(x => x === k).length * 2 >= kinds.length) || 'text';
        const twin = slots.find(s => s.kind === kind && s.steps.length === place.steps.length && s.steps.every((x, i) => sameStep(x, place.steps[i]))
          && !s.found.some(a => found.some(b => a.at === b.at)));
        if (twin) twin.found.push(...found); else slots.push({ kind, steps: place.steps, found });
      }
    }
    const kept = slots.filter(s => inText || s.found.some(f => f.has.fact));
    if (kept.reduce((sum, s) => sum + s.found.length, 0) > room) return;   // all of a list's blocks or none
    for (const s of kept) {
      const name = s.kind === 'text' ? 'text' : s.kind;
      let k = `${key}_${name}`;
      for (let i = 2; usedKeys.has(k); i++) k = `${key}_${name}${i}`;
      usedKeys.add(k);
      for (const f of s.found) if (annotate(f.n, ` data-cms="${k}"${f.n.tagName === 'time' ? ' data-cms-plain' : ''}`)) { counts.fields++; room--; }
    }
  }
  for (const [list, key] of repeatKeys) tagRepeatWords(list, key);

  if (body) plainUnder(body, partsAbove(body), (n, parts, { text, fact }) => {
    if (room <= 0) return;
    const region = regionOf([...parts, n]);
    if (!fact && (region !== 'text' || !within(scope, n))) return;
    // Its own words, or the words beside it when it is a number: "latte_price".
    // A long text that only mentions a price is named by how it starts.
    const short = text.length <= 60, kind = fact && short ? fact : '';
    const own = closedThatDay(n, text) ? '' : nameWords(text);   // "Closed": which day is what matters
    const words = fact || !own ? own || (fact === 'phone' || fact === 'email' ? '' : wordsBeside(n, body)) : slug(text) === 'text' ? own : text;
    const lead = region === 'footer' || region === 'header' ? region : prefixFor(parts) ?? (placeOf(parts) === 'page' ? '' : placeOf(parts));
    const said = words ? slug(words) : '';
    const bits = [lead, said === 'text' && kind ? '' : said, kind].filter((b, i, all) => b && b !== all[i - 1] && !(i === 2 && all[1].split('_').includes(b)));
    if (annotate(n, ` data-cms="${uniq(bits.join('_') || 'page_text')}"${n.tagName === 'time' ? ' data-cms-plain' : ''}`)) { counts.fields++; room--; }
  });

  if (!splices.length) return { html: raw, counts };
  splices.sort((a, b) => b.offset - a.offset);
  let html = raw;
  for (const s of splices) html = html.slice(0, s.offset) + s.text + html.slice(s.offset);
  return { html, counts };
}

// What the pass may add to a page, and nothing else: one or more data-cms
// attributes with a plain value. (A run found by walking the two texts side by
// side can start or end one space off, so a space is allowed at either end.)
// Sticky: it is tried at the exact place where the two texts part.
const EDGE = /[\s>/]/;   // what may stand next to a mark inside a tag
const MARKS_RUN = / ?(?:data-cms(?:-[a-z]+)*(?:="[a-z0-9_-]*")? ?)+/y;

/**
 * True when `after` is `before` with nothing but marks added: every character
 * of the page is still there, in order, and each added run is a data-cms
 * attribute. The two are walked side by side once. Where they part, what was
 * added has to be marks from that very character on, and the page's own text
 * has to pick up right after them.
 *
 * (It used to look for where the page's own text picked up again by its next
 * twelve characters. Two marks less than twelve characters apart, as in
 * `<h3>Ana</h3><p>`, were then read as one long run that was not marks, and a
 * page with a short heading was refused although only marks had been added.
 * And a bare `data-cms` run together with the attribute after it passed.)
 */
export function onlyAddsMarks(before, after) {
  if (after.length < before.length) return false;
  let i = 0, j = 0;
  while (j < after.length) {
    if (i < before.length && before[i] === after[j]) { i++; j++; continue; }
    MARKS_RUN.lastIndex = j;
    const run = MARKS_RUN.exec(after);
    if (!run) return false;
    // The marks stand apart from what is around them: `data-cmsclass="x"` is
    // not a mark put in front of `class="x"`.
    const end = j + run[0].length;
    if (!run[0].startsWith(' ') && !EDGE.test(after[j - 1] || '')) return false;
    if (!run[0].endsWith(' ') && !EDGE.test(after[end] || '>')) return false;
    j = end;
  }
  return i === before.length;
}
