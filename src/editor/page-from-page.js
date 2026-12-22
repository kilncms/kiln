/**
 * A new page made from one of the site's own pages.
 *
 * "New post or page" copies a starting page (`_templates/page.html`), and only
 * our own starter site has one. On a site that was copied in, uploaded, or
 * written by hand there is nothing to copy, so nothing could be made. Here one
 * of the site's pages is the starting page: its header, menu, footer and
 * styles stay as its file holds them, and where its own content was there is a
 * title and one part to write in, both marked for editing.
 *
 * How the page's own content is told from what every page has:
 *   - by what the page says itself: <main>, <header>, <nav>, <footer>, roles,
 *     and the names builders and themes give those parts;
 *   - by the site's other pages, when there are any: a part that at least half
 *     of them have too, word for word, is the site's, whatever it is called.
 *
 * Of the content, two parts are kept as places: the heading (its element, its
 * class, and what wraps it) and the block that holds the most running text.
 * They carry the site's widths, spacing and type. Everything else in the
 * content goes.
 *
 * What the new page never brings along from the page it was made from:
 *   - its description, canonical address, social tags and dates;
 *   - a form a visitor fills in, unless it is part of the header or footer
 *     that the site's other pages have too (a search box); a Kiln form never;
 *   - a script written for that page: with other pages to compare with, a
 *     script stays only if at least half of them have it too; with none, a script that
 *     names a part that went, or that counts something having happened (a
 *     sale, a sign-up), goes;
 *   - a frame (a map, a video) of its content;
 *   - the menu's mark for "you are on this page".
 *
 * Everything that is kept is kept byte for byte, but for the addresses that
 * are written from where the page is: those are written again for the folder
 * the new page is in.
 *
 * Pure, and tested in node (test/page-from-page.test.js). The files, the blog
 * list and the commit are in new-from-site.js and post-list.js.
 */
import { parse } from 'parse5';
import { indexHtml } from '../engine.js';

// ─── Small readers ───────────────────────────────────────────────────────────

export const isEl = (n) => !!n && typeof n.tagName === 'string';
const kids = (n) => (n && n.childNodes) || [];
export const els = (n) => kids(n).filter(isEl);
export const attrOf = (n, name) => n.attrs?.find(a => a.name === name)?.value;
export const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export const classesOf = (n) => oneLine(attrOf(n, 'class')).split(' ').filter(Boolean);
export function walk(n, fn) { if (fn(n) === false) return; for (const c of kids(n)) walk(c, fn); }
export function find(n, test) { let hit = null; walk(n, x => { if (hit) return false; if (isEl(x) && test(x)) { hit = x; return false; } }); return hit; }
export function findAll(n, test) { const out = []; walk(n, x => { if (isEl(x) && test(x)) out.push(x); }); return out; }
export const within = (root, n) => { for (let x = n; x; x = x.parentNode) if (x === root) return true; return false; };

const SILENT = new Set(['script', 'style', 'noscript', 'template', 'svg', 'link', 'meta', 'title', 'head']);
export function textOf(n) {
  let out = '';
  walk(n, x => { if (isEl(x) && SILENT.has(x.tagName)) return false; if (x.nodeName === '#text') out += x.value; else if (isEl(x)) out += ' '; });
  return oneLine(out);
}
const letters = (n) => textOf(n).replace(/\s/g, '').length;
const MEDIA = new Set(['img', 'picture', 'video', 'audio', 'iframe', 'object', 'embed', 'canvas', 'form', 'input', 'button', 'hr']);
/** Something a visitor sees or uses: words, a picture, a form. */
export const shows = (n) => !SILENT.has(n.tagName) && (MEDIA.has(n.tagName) || letters(n) > 0 || !!find(n, x => MEDIA.has(x.tagName)));
const HEADING = /^h[1-6]$/;

/** `html` with `cuts` ([{ start, end, text }]) made. A cut inside a larger one is left out: the larger one says what is there. */
export function cut(html, cuts) {
  const sorted = [...cuts].sort((a, b) => a.start - b.start || b.end - a.end);
  let out = '', at = 0;
  for (const c of sorted) {
    if (c.start < at) continue;
    out += html.slice(at, c.start) + (c.text || '');
    at = c.end;
  }
  return out + html.slice(at);
}

/** The cut that takes `n` out, with the blank line it would leave behind. */
export function without(html, n) {
  const loc = n.sourceCodeLocation;
  if (!loc) return null;
  let start = loc.startOffset;
  const end = loc.endOffset;
  let s = start;
  while (s > 0 && (html[s - 1] === ' ' || html[s - 1] === '\t')) s--;
  if (s > 0 && html[s - 1] === '\n' && /^[ \t]*(?:\r?\n|$)/.test(html.slice(end, end + 200))) start = html[s - 2] === '\r' ? s - 2 : s - 1;
  return { start, end, text: '' };
}

/** The start tag of `n` as the file has it, with attributes taken off, set, or added. `set` maps a name to its new value, or to null to take it off. */
export function startTag(html, n, set) {
  const loc = n.sourceCodeLocation?.startTag || n.sourceCodeLocation;
  let tag = html.slice(loc.startOffset, loc.endOffset);
  const cuts = [], add = [];
  const at = loc.attrs || n.sourceCodeLocation.attrs || {};
  for (const [name, value] of Object.entries(set)) {
    const a = at[name];
    if (!a) { if (value !== null) add.push(` ${name}="${escAttr(value)}"`); continue; }
    let start = a.startOffset - loc.startOffset;
    const end = a.endOffset - loc.startOffset;
    if (value === null) { while (start > 0 && /\s/.test(tag[start - 1])) start--; cuts.push({ start, end, text: '' }); }
    else cuts.push({ start, end, text: `${name}="${escAttr(value)}"` });
  }
  tag = cut(tag, cuts);
  if (add.length) { const end = tag.length - (tag.endsWith('/>') ? 2 : 1); tag = tag.slice(0, end).replace(/\s+$/, '') + add.join('') + tag.slice(end); }
  return tag;
}

// ─── What the site's other pages have too ────────────────────────────────────

// A menu says which page it is on: that is not a difference between two pages' menus.
const CURRENT = /^(?:active|current|selected|is-active|is-current|w--current|current[-_](?:menu|page)[-_](?:item|parent|ancestor)|current-(?:menu|page)-(?:item|parent|ancestor)|[\w-]*--(?:active|current)|menu-item-home)$/i;
const fileOf = (src) => String(src || '').split(/[?#]/)[0].split('/').pop();
function hash(s, seed) { let h = seed; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
const mark = (s) => `${hash(s, 2166136261).toString(36)}${hash(s, 84696351).toString(36)}`;

/** A short print of each element: its tag, classes, words and pictures, and those of all it holds. Two parts with the same print read the same. */
function printsOf(root) {
  const out = new Map();
  (function print(n) {
    if (n.nodeName === '#text') return oneLine(n.value);
    if (!isEl(n) || SILENT.has(n.tagName)) return '';
    const own = `${n.tagName}.${classesOf(n).filter(c => !CURRENT.test(c)).sort().join('.')}${n.tagName === 'img' ? fileOf(attrOf(n, 'src')) : ''}`;
    const p = mark(`${own}[${kids(n).map(print).filter(Boolean).join('|')}]`);
    out.set(n, p);
    return p;
  })(root);
  return out;
}

/** Do at least half of the site's other pages have this part? One page that happens to say the same does not make it the site's. */
const mostHave = (known, print) => known.count > 0 && (known.prints.get(print) || 0) * 2 >= known.count;

const scriptText = (n) => oneLine(kids(n).map(c => c.value || '').join(''));
const bodyOf = (doc) => find(doc, n => n.tagName === 'body');

/** What is known of the site from its other pages: the parts, scripts and head lines they have. */
function readOthers(others) {
  const known = { count: 0, prints: new Map(), scripts: new Map(), metas: new Set(), links: new Set(), titles: [] };
  for (const html of others || []) {
    let doc;
    try { doc = parse(String(html)); } catch { continue; }
    known.count++;
    const scripts = new Set();
    const body = bodyOf(doc);
    if (body) for (const p of new Set(printsOf(body).values())) known.prints.set(p, (known.prints.get(p) || 0) + 1);
    walk(doc, n => {
      if (!isEl(n)) return;
      if (n.tagName === 'script') scripts.add(attrOf(n, 'src') ? `src:${fileOf(attrOf(n, 'src'))}` : scriptText(n));
      else if (n.tagName === 'meta') known.metas.add(`${metaName(n)}=${attrOf(n, 'content') || ''}`);
      else if (n.tagName === 'link') known.links.add(`${oneLine(attrOf(n, 'rel')).toLowerCase()}=${fileOf(attrOf(n, 'href'))}`);
      else if (n.tagName === 'title') known.titles.push(oneLine(kids(n).map(c => c.value || '').join('')));
    });
    for (const s of scripts) known.scripts.set(s, (known.scripts.get(s) || 0) + 1);
  }
  return known;
}

// ─── The site's parts, and the page's own ────────────────────────────────────

const dashed = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2');
const namesOf = (n) => [attrOf(n, 'id') || '', ...classesOf(n)].filter(Boolean).map(dashed);
const SITE_NAME = /(?:^|[-_])(?:header|footer|nav|navbar|navigation|menu|topbar|masthead|colophon|sidebar|cookies?|offcanvas|drawer|announcement)(?:$|[-_])/i;
// entry-header, page-header, has-sidebar: these say something about the text or the layout.
const TEXT_NAME = /^(?:entry|post|page|article|section|hero|content|card|single|blog|product|has|no|with|is|without)[-_]/i;
// Parts that go with one post or page, whatever the site's other pages have.
const PAGE_ONLY = /(?:^|[-_])(?:comments?|respond|related|share|sharing|sharedaddy|social-share|author-(?:box|bio)|post-navigation|posts-navigation|pagination|paging|breadcrumbs?|entry-footer|entry-meta|post-meta|item-pagination)(?:$|[-_])/i;
const SITE_ROLES = new Set(['banner', 'navigation', 'contentinfo', 'dialog', 'search']);
// What the part with the site's own name in it is called.
const LOGO = /(?:^|[-_])(?:logo|brand|branding|wordmark|site-?(?:title|name)|blog-?(?:title|name))(?:$|[-_])/i;
const linksIn = (n) => findAll(n, x => x.tagName === 'a' && attrOf(x, 'href') !== undefined).length;
export const pageOnly = (n) => namesOf(n).some(x => PAGE_ONLY.test(x));
const holdsNav = (n) => !!find(n, x => x.tagName === 'nav' || attrOf(x, 'role') === 'navigation') || linksIn(n) >= 3;
const holdsForm = (n) => !!find(n, x => x.tagName === 'form' || attrOf(x, 'data-kiln-form') !== undefined);

/** Is this part the site's (its header, menu, footer), going by what it is or is called? Asked only outside <main>. */
function namedSite(n) {
  if (pageOnly(n)) return false;
  for (let p = n.parentNode; p; p = p.parentNode) if (p.tagName === 'article') return false;
  if (n.tagName === 'nav' || n.tagName === 'footer' || n.tagName === 'aside') return true;
  if (n.tagName === 'header') return !find(n, x => x.tagName === 'h1') || holdsNav(n);
  if (SITE_ROLES.has(attrOf(n, 'role'))) return true;
  if (n.tagName === 'a' && /^#/.test(attrOf(n, 'href') || '')) return true;   // "Skip to content"
  if (find(n, x => x.tagName === 'main' || x.tagName === 'article')) return false;
  if (find(n, x => x.tagName === 'h1') && !holdsNav(n)) return false;
  return namesOf(n).some(x => SITE_NAME.test(x) && !TEXT_NAME.test(x));
}

/** Is this heading the site's name, and not what the page is about? It is a link as a whole, is called a logo, or is what the pages' titles have in common. */
function isSiteName(h, siteName) {
  const link = find(h, x => x.tagName === 'a' && !/^#/.test(attrOf(x, 'href') || '#'));
  if (link && textOf(link) === textOf(h)) return true;
  for (let x = h, i = 0; isEl(x) && i < 4; x = x.parentNode, i++) if (x.tagName === 'a' || namesOf(x).some(c => LOGO.test(c))) return true;
  return !!siteName && textOf(h).toLowerCase() === siteName.toLowerCase();
}

/** Reads a page's own content out of it: where it is, its heading, the block that holds its text, its date. Null when nothing can be told. */
function readParts(doc, known, { dated = false } = {}) {
  const body = bodyOf(doc);
  if (!body) return null;
  const prints = known.count ? printsOf(body) : new Map();
  const shared = (n) => mostHave(known, prints.get(n));

  let main = find(body, n => (n.tagName === 'main' || attrOf(n, 'role') === 'main') && letters(n) > 0);
  const siteName = siteNameIn(doc, known);
  const heads = findAll(body, n => n.tagName === 'h1' && letters(n) > 0);
  // One <header> with the menu and the page's own heading in it is not the site's as a whole; the parts of it that are, are told apart inside it.
  const mixed = (n) => known.count > 0 && n.tagName !== 'nav' && holdsNav(n) && heads.length > 0 && heads.every(h => within(n, h) && !shared(h) && !isSiteName(h, siteName));
  const inMixed = (n) => { for (let x = n.parentNode; isEl(x) && x !== body; x = x.parentNode) if (x.tagName === 'header' && mixed(x)) return true; return false; };
  // Outside <main>, a part is the site's by its name, or because other pages have it. A wrapper of nothing but such parts is one too.
  const memo = new Map();
  const isSite = (n) => {
    if (memo.has(n)) return memo.get(n);
    let yes = false;
    if (shows(n)) {
      yes = !mixed(n) && ((namedSite(n) && (!inMixed(n) || holdsNav(n))) || (shared(n) && !pageOnly(n)));
      if (!yes && !textBeside(n)) { const inside = els(n).filter(shows); yes = inside.length > 0 && inside.every(isSite); }
    }
    memo.set(n, yes);
    return yes;
  };
  const textBeside = (n) => kids(n).some(c => c.nodeName === '#text' && c.value.trim());

  // The page's own heading, in <main> or not: its words are nowhere else on the site.
  const ownHead = (h) => { for (let x = h; x && x !== body; x = x.parentNode) if (isSite(x)) return false; return !isSiteName(h, siteName); };
  const holdsHead = (n) => heads.some(h => within(n, h) && ownHead(h));
  // A banner with the heading and a photo in it, and then <main>: the page's content is the two together.
  if (main && !heads.some(h => within(main, h)) && holdsHead(body)) main = null;

  let region = main;
  if (!region) {
    region = body;
    for (;;) {
      const own = els(region).filter(n => shows(n) && !isSite(n));
      if (!own.length) return null;
      const holders = own.filter(n => findAll(n, isSite).length > 0 && !['p', 'ul', 'ol', 'table'].includes(n.tagName));
      const total = own.reduce((s, n) => s + letters(n), 0);
      const next = own.length === 1 && !textBeside(region) ? own[0] : holders.find(n => letters(n) * 2 > total && !own.some(o => o !== n && holdsHead(o)));
      if (!next || !['div', 'section', 'article', 'form', 'center'].includes(next.tagName) || (own.length === 1 && !holders.length)) break;
      region = next;
    }
  }

  // The content, and every wrapper in it that has the site's header, menu or footer straight inside: there the site's parts stand between the page's own.
  const frame = (n) => {
    if (n === region) return true;
    if (!isEl(n) || !within(region, n) || ['main', 'section', 'article'].includes(n.tagName) || isSite(n)) return false;
    return (mixed(n) || els(n).some(c => isSite(c) && (holdsNav(c) || (c.tagName === 'footer' && !known.count) || (['header', 'footer'].includes(c.tagName) && shared(c))))) && frame(n.parentNode);
  };

  // Beside the content: a banner, a call to action. With other pages to go by, what they do not have is the old page's own, and goes with it.
  const strays = [];
  const stray = (n) => {
    // A side column is the site's by its name, but not one that says something else on every page.
    if (!shows(n) || (isSite(n) && !(n.tagName === 'aside' && known.count > 1 && !shared(n)))) return;
    if (!pageOnly(n) && find(n, x => x !== n && x.tagName !== 'a' && isSite(x) && (namedSite(x) || letters(x) >= 20))) els(n).forEach(stray);
    else if (pageOnly(n) || !holdsNav(n)) strays.push(n);
  };
  if (known.count) for (let x = region; x !== body && isEl(x.parentNode); x = x.parentNode) for (const s of els(x.parentNode)) if (s !== x) stray(s);

  // Inside the content: what stays all the same. A whole block that other pages have too (a "Call us" band), or the site's own header or footer when they lie in here.
  const stays = (n) => {
    if (!isEl(n) || !shows(n) || pageOnly(n)) return false;
    if (!main) { if (frame(n.parentNode) && isSite(n)) return true; }
    else if (n.parentNode === region || n.parentNode?.parentNode === region) {
      if (n.tagName === 'header' && find(n, x => x.tagName === 'nav')) return true;
      if (n.tagName === 'footer' && !known.count && holdsNav(n)) return true;
    }
    return ['div', 'section', 'aside', 'footer', 'header', 'nav'].includes(n.tagName) && known.count > 1 && shared(n) && letters(n) >= 20 && !holdsForm(n);
  };
  const out = (n) => stays(n) || pageOnly(n) || ['form', 'nav', 'table', 'figure', 'blockquote', 'button', 'select'].includes(n.tagName) || SILENT.has(n.tagName);
  // Three or more blocks of one kind side by side are cards: a place in one of them is a narrow place.
  const kindOf = (n) => `${n.tagName}.${classesOf(n).filter(c => !/\d/.test(c)).sort().join('.')}`;
  // (The sections a page is made of, one under the other, are not.)
  const isSection = (n) => n.tagName === 'section' || namesOf(n).some(c => /(?:^|[-_])(?:section|strip|row)(?:$|[-_])/i.test(c));
  const isCard = (n) => !['p', 'li', 'br'].includes(n.tagName) && !isSection(n) && !HEADING.test(n.tagName) && isEl(n.parentNode) && n !== region
    && (attrOf(n.parentNode, 'data-cms-repeat') !== undefined || els(n.parentNode).filter(s => kindOf(s) === kindOf(n) && shows(s)).length >= 3 && !!classesOf(n).length);

  // The block with the most running text of its own.
  const blocks = [];
  (function look(n, inCard) {
    if (n !== region && out(n)) return;
    const card = inCard || (n !== region && isCard(n));
    if (!['p', 'li', 'a', 'ul', 'ol', 'span'].includes(n.tagName) && !HEADING.test(n.tagName)) {
      const lines = els(n).filter(c => (c.tagName === 'p' || c.tagName === 'ul' || c.tagName === 'ol') && letters(c) > 0);
      const bare = kids(n).filter(c => c.nodeName === '#text').reduce((s, c) => s + c.value.replace(/\s/g, '').length, 0);
      const size = lines.some(c => c.tagName === 'p') ? lines.reduce((s, c) => s + letters(c), 0) : 0;
      if (size || bare) blocks.push({ n, size: size || bare / 4, card, lines: lines.length });
    }
    for (const c of els(n)) look(c, card);
  })(region, false);
  const best = (list) => list.reduce((a, b) => (!a || b.size > a.size ? b : a), null);
  const chosen = best(blocks.filter(b => !b.card));

  const headingIn = (root, test) => find(root, n => test(n.tagName, n) && letters(n) > 0 && !inAny(n, root, out) && !inCardUnder(n));
  const inAny = (n, root, test) => { for (let x = n.parentNode; x && x !== root.parentNode; x = x.parentNode) if (x !== root && isEl(x) && test(x)) return true; return false; };
  const inCardUnder = (n) => { for (let x = n; x && x !== region; x = x.parentNode) if (isCard(x)) return true; return false; };
  let title = headingIn(region, (t, n) => t === 'h1' && !isSiteName(n, siteName)) || (chosen && headingIn(chosen.n, t => HEADING.test(t))) || headingIn(region, t => HEADING.test(t));
  // Any heading does for the title only when it stands before the text.
  if (title && title.tagName !== 'h1' && chosen && !within(chosen.n, title) && (title.sourceCodeLocation?.startOffset ?? 0) > (chosen.n.sourceCodeLocation?.startOffset ?? 0)) title = null;

  let host = chosen ? chosen.n : null;
  if (!host) {
    host = title ? title.parentNode : region;
    if (host.tagName === 'header' && host !== region) host = host.parentNode;
    if (!title) for (let one = els(host).filter(n => shows(n) && !out(n)); one.length === 1 && ['div', 'section', 'article'].includes(one[0].tagName) && !isCard(one[0]); one = els(host).filter(n => shows(n) && !out(n))) host = one[0];
  }

  // A form that is the page's own (a contact page). The one under a post, for comments, is not.
  const formIn = (n) => (n.tagName === 'form' || attrOf(n, 'data-kiln-form') !== undefined ? n : els(n).filter(c => !pageOnly(c)).map(formIn).find(Boolean));

  let date = null;
  if (dated && title) {
    for (let up = title.parentNode, i = 0; isEl(up) && i < 3 && within(region, up) && !date; up = up.parentNode, i++) {
      date = find(up, n => n !== title && !within(n, title) && !within(title, n) && (n.tagName === 'time' || classesOf(n).some(c => /(?:^|[-_])(?:date|published|posted-on)(?:$|[-_])/i.test(c)))
        && /\d/.test(textOf(n)) && textOf(n).length <= 60 && !els(n).some(c => c.tagName === 'p' || c.tagName === 'div') && !within(n, host));
    }
    // A date is often a link to that day's posts: the link goes, its place stays.
    while (date && date.parentNode.tagName === 'a') date = date.parentNode;
    if (date && within(host, date) && host !== region && !within(host, title)) date = null;
  }
  return { body, region, title, host, date, stays, isSite, isCard, frame, strays, chosen, main, cards: blocks.filter(b => b.card).length, form: !!formIn(region) };
}

/**
 * Where a page's own content is, for its sections (own-sections.js): { region, main, isSite }, or null when that
 * cannot be told. `isSite(n)` is only to be asked when there is no <main>: is this part the site's header, menu or footer?
 */
export function contentOf(doc, others = []) {
  const parts = readParts(doc, readOthers(others));
  return parts && { region: parts.region, main: !!parts.main, isSite: parts.isSite };
}

// ─── The content, made new ───────────────────────────────────────────────────

const MARKS = ['data-cms', 'data-cms-repeat', 'data-cms-list', 'data-cms-menu', 'data-cms-attr', 'data-cms-plain', 'data-cms-partial', 'data-kiln-source', 'data-kiln-entry', 'data-kiln-md-src', 'data-kiln-form', 'data-kiln-events', 'data-kiln-gallery', 'data-kiln-tags', 'data-kiln-filters'];
const unmarked = (n) => Object.fromEntries(MARKS.filter(m => attrOf(n, m) !== undefined).map(m => [m, null]));
// postid-14, page-id-7: the number of the page it was copied from.
const PAGE_NUMBER = /^(?:post|postid|page-id|parent-pageid|page|entry)-\d+$/i;
const lessNumbers = (n) => {
  const set = {};
  const cls = classesOf(n);
  if (cls.some(c => PAGE_NUMBER.test(c))) set.class = cls.filter(c => !PAGE_NUMBER.test(c)).join(' ') || null;
  if (PAGE_NUMBER.test(attrOf(n, 'id') || '')) set.id = null;
  return set;
};

/**
 * What the text of a new page says in the editor until the first words are
 * typed (main.js `markBlank`). It is not in the page's file: the page is
 * public from the moment it is made, and a visitor sees its heading only.
 */
export const WRITE_HERE = 'Start writing here.';
const NO_WORDS_YET = '<br>';

// What builders and stylesheets call a line that is not running text: a label over a heading, a caption, a button, small print.
const NOT_TEXT = /(?:^|[-_])(?:eyebrow|kicker|over-?line|(?:over|pre|sur)-?(?:title|heading)|label|caption|cap|credits?|badge|tag|tags|pill|chip|btn|button|cta|meta|byline|date|(?:small|fine)-?print|foot-?note|uppercase|small-?caps|(?:all-?)?caps)(?:$|[-_])/i;
const CAPITALS = /text-transform\s*:\s*uppercase|font-variant(?:-caps)?\s*:\s*[\w-]*small-caps/i;
const TEXT_LINE = 40;   // letters: a shorter line is running text only when it is a sentence

/**
 * The class and style of the paragraphs most of a block's words are in: { classes, style }, or null when it holds no
 * running text, and then a plain <p> has the site's own look. A page often begins with a small label, so the first
 * paragraph says nothing of the text. `notForText(classes, style)` says whether the site's stylesheets draw such a
 * paragraph in capitals or hide it, where that can be told (looks.js); `skip` is asked of every element.
 */
export function runningText(host, { notForText = () => false, skip = () => false } = {}) {
  const sorts = new Map();
  const linked = (p) => findAll(p, n => n.tagName === 'a' || n.tagName === 'button').reduce((s, n) => s + letters(n), 0);
  walk(host, n => {
    if (!isEl(n)) return;
    if (n !== host && skip(n)) return false;
    if (n.tagName !== 'p') return;
    const text = textOf(n), size = letters(n), classes = classesOf(n).filter(c => !/drop-?cap/i.test(c)), style = oneLine(attrOf(n, 'style'));
    if (!size || linked(n) >= size) return false;                                             // a button, or a link on a line of its own
    if (size < TEXT_LINE && !/\S\s+\S.*[.!?…。]["'”’)]*$/.test(text)) return false;             // a label, a caption
    if (text === text.toUpperCase() && text !== text.toLowerCase()) return false;
    if (classes.some(c => NOT_TEXT.test(dashed(c))) || CAPITALS.test(style)) return false;
    const key = [...classes].sort().join(' ');
    const sort = sorts.get(key) || { classes, size: 0, styles: new Map() };
    sort.size += size;
    sort.styles.set(style, (sort.styles.get(style) || 0) + size);
    sorts.set(key, sort);
    return false;
  });
  for (const sort of [...sorts.values()].sort((a, b) => b.size - a.size)) {
    const style = [...sort.styles].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    if (!notForText(sort.classes, style)) return { classes: sort.classes, style };
  }
  return null;
}

function rewriteContent(html, parts, { title, date, kind, list, notForText }) {
  const { region, host, body } = parts;
  const cuts = [];
  const H = parts.title, D = parts.date;
  const path = new Set();
  for (const n of [H, D, host]) for (let x = n; isEl(x); x = x.parentNode) { path.add(x); if (x === region) break; }
  if (H) path.delete(H);
  if (D) path.delete(D);

  // Names not used by a part that stays.
  const used = new Set();
  walk(body, n => {
    if (!isEl(n)) return;
    if (n === region || path.has(n)) return;
    if (parts.strays.includes(n)) return false;
    if (within(region, n)) { if (n.parentNode && path.has(n.parentNode) && !parts.stays(n)) return false; }
    for (const m of MARKS.slice(0, 4)) if (attrOf(n, m)) used.add(attrOf(n, m));
  });
  const name = (want) => { let k = want, i = 2; while (used.has(k)) k = `${want}_${i++}`; used.add(k); return k; };
  const keys = { title: name(`${kind}_title`), ...(date ? { date: name(`${kind}_date`) } : {}), body: list ? name('post_list') : name(`${kind}_body`) };

  const outer = (n, set, inside) => `${startTag(html, n, { ...unmarked(n), ...set })}${inside}</${n.tagName}>`;
  // The heading's own inside, when all it is is one more element round the words, keeps that element.
  const inHeading = (n) => {
    const only = els(n);
    const bare = kids(n).some(c => c.nodeName === '#text' && c.value.trim());
    if (!bare && only.length === 1 && ['span', 'strong', 'em', 'b', 'font'].includes(only[0].tagName) && only[0].sourceCodeLocation?.startTag) return outer(only[0], {}, inHeading(only[0]));
    return escText(title);
  };
  const titleHtml = H ? outer(H, { 'data-cms': keys.title }, inHeading(H)) : `<h1 data-cms="${keys.title}">${escText(title)}</h1>`;
  const dateIn = !D ? '' : `<span${classesOf(D).length ? ` class="${escAttr(classesOf(D).join(' '))}"` : ''} data-cms="${keys.date}">${escText(date)}</span>`;

  const text = runningText(host, { notForText, skip: n => ['figure', 'blockquote', 'form', 'button', 'nav', 'table'].includes(n.tagName) || SILENT.has(n.tagName) || parts.stays(n) || (parts.chosen?.n === host && parts.isCard(n)) });
  const pSet = text ? [['class', text.classes.join(' ')], ['style', text.style]].filter(([, v]) => v).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('') : '';
  const words = list ? list(keys.body) : `<p${pSet}>${NO_WORDS_YET}</p>`;
  const ownBlock = list ? `<div data-cms-repeat="${keys.body}">${words}</div>` : `<div data-cms="${keys.body}">${words}</div>`;

  // The text's block takes the mark itself when nothing else that stays is in it.
  const direct = !list && host !== region && ['div', 'section', 'article'].includes(host.tagName) && H && !within(host, H) && !(D && within(host, D))
    && !findAll(host, n => n !== host && parts.stays(n)).length && host.sourceCodeLocation?.startTag;
  const after = [];   // what is put right behind the heading
  if (date && !D) after.push(`<p data-cms="${keys.date}">${escText(date)}</p>`);
  const inHost = [];  // what is put into the text's block
  if (!H) inHost.push(titleHtml, ...after.splice(0));
  if (!direct) inHost.push(ownBlock);

  let placed = direct;
  (function prune(n) {
    // Where the text goes in its block: in place of the first thing that is taken out after the heading.
    const holdsTitle = n === host && H && within(host, H);
    let seenTitle = !holdsTitle;
    for (const c of kids(n)) {
      const loc = c.sourceCodeLocation;
      if (c === H) { if (loc) cuts.push({ start: loc.startOffset, end: loc.endOffset, text: titleHtml + after.join('') }); seenTitle = true; continue; }
      if (c === D) { if (loc) cuts.push({ start: loc.startOffset, end: loc.endOffset, text: dateIn }); continue; }
      if (isEl(c) && path.has(c)) {
        if (c === host && direct) { cuts.push({ start: loc.startOffset, end: loc.endOffset, text: outer(c, { ...lessNumbers(c), 'data-cms': keys.body }, words) }); continue; }
        const set = { ...unmarked(c), ...lessNumbers(c) };
        if (Object.keys(set).length && loc?.startTag) cuts.push({ start: loc.startTag.startOffset, end: loc.startTag.endOffset, text: startTag(html, c, set) });
        prune(c);
        if (H && within(c, H)) seenTitle = true;
        continue;
      }
      if (isEl(c) && (parts.stays(c) || c.tagName === 'style' || c.tagName === 'link')) continue;
      // Scripts side by side with the menu and the footer are judged one by one (rewriteWorkings), with the head's.
      if (c.tagName === 'script' && !parts.main && parts.frame(n)) continue;
      if (c.nodeName === '#text' && !c.value.trim()) continue;
      if (!loc) { if (isEl(c)) prune(c); continue; }
      const gone = without(html, c);
      if (n === host && !placed && seenTitle && (isEl(c) ? shows(c) : c.nodeName === '#text')) {
        placed = true;
        cuts.push({ start: loc.startOffset, end: loc.endOffset, text: inHost.join('\n') });
      } else cuts.push(gone);
    }
    if (n === host && !placed) {
      placed = true;
      const loc = n.sourceCodeLocation;
      const titleEnd = H && within(host, H) ? (() => { let x = H; while (x.parentNode !== host) x = x.parentNode; return x.sourceCodeLocation?.endOffset; })() : null;
      const at = titleEnd ?? loc?.endTag?.startOffset ?? loc?.endOffset ?? html.length;
      cuts.push({ start: at, end: at, text: `\n${inHost.join('\n')}` });
    }
  })(region);
  for (const n of parts.strays) { const c = without(html, n); if (c) cuts.push(c); }
  if (region.sourceCodeLocation?.startTag) {
    const set = region.tagName === 'body' ? {} : { ...unmarked(region), ...lessNumbers(region) };
    if (Object.keys(set).length) cuts.push({ start: region.sourceCodeLocation.startTag.startOffset, end: region.sourceCodeLocation.startTag.endOffset, text: startTag(html, region, set) });
  }
  // What wraps the content is not a part to edit any more, and the page's number goes from <body>.
  for (let x = region.parentNode; isEl(x); x = x.parentNode) {
    const set = { ...unmarked(x), ...lessNumbers(x) };
    if (Object.keys(set).length && x.sourceCodeLocation?.startTag) cuts.push({ start: x.sourceCodeLocation.startTag.startOffset, end: x.sourceCodeLocation.startTag.endOffset, text: startTag(html, x, set) });
  }
  if (region === body && body.sourceCodeLocation?.startTag && Object.keys(lessNumbers(body)).length) cuts.push({ start: body.sourceCodeLocation.startTag.startOffset, end: body.sourceCodeLocation.startTag.endOffset, text: startTag(html, body, lessNumbers(body)) });

  const ids = new Set();   // the places in the content a link of the menu may point at
  const idsOf = (root) => walk(root, n => { if (isEl(n) && n !== root && parts.stays(n)) return false; if (isEl(n)) for (const a of ['id', 'name']) if (attrOf(n, a) && (a === 'id' || n.tagName === 'a')) ids.add(attrOf(n, a)); });
  [region, ...parts.strays].forEach(idsOf);
  const frame = new Set();   // …but "Skip to content" still leads to the content
  for (let x = region; isEl(x); x = x.parentNode) if (attrOf(x, 'id')) frame.add(attrOf(x, 'id'));
  const gone = new Set(ids);
  const next = cut(html, cuts);
  walk(parse(next), n => { if (isEl(n) && attrOf(n, 'id')) gone.delete(attrOf(n, 'id')); });
  return { html: next, keys, ids, frame, gone };
}

// ─── The head ────────────────────────────────────────────────────────────────

const metaName = (n) => (attrOf(n, 'name') || attrOf(n, 'property') || (attrOf(n, 'itemprop') ? `itemprop:${attrOf(n, 'itemprop')}` : '') || attrOf(n, 'http-equiv') || '').toLowerCase();
// What a home page is called. It is never the name of the site.
const HOME_WORD = /^(?:home|home[ -]?page|start|start[ -]?page|main(?: page)?|index|welcome|startseite|willkommen|accueil|bienvenue|inicio|página principal|início|página inicial|hem|hjem|etusivu|strona główna|главная|ホーム|首页|首頁)$/i;
const BETWEEN = /\s+(?:[|–—\-·•»:/~]|&#8211;)\s+/;

/** A page's title taken apart: { own, site, join }, where `site` is the piece the site's other pages' titles have too. */
export function readTitle(title, others = [], siteName = '') {
  const t = oneLine(title);
  const m = BETWEEN.exec(t);
  if (!m) {
    if (siteName && t !== siteName) return { own: t, site: '', join: '' };
    return { own: t, site: '', join: '' };
  }
  const pieces = t.split(BETWEEN), joins = t.match(new RegExp(BETWEEN, 'g'));
  const last = pieces[pieces.length - 1], first = pieces[0];
  const known = (p) => !HOME_WORD.test(p) && ((siteName && p === siteName) || others.some(o => { const q = oneLine(o).split(BETWEEN); return oneLine(o) !== t && (q[0] === p || q[q.length - 1] === p); }));
  if (known(last)) return { own: t.slice(0, t.length - last.length - joins[joins.length - 1].length), site: last, join: joins[joins.length - 1], end: true };
  if (known(first)) return { own: t.slice(first.length + joins[0].length), site: first, join: joins[0], end: false };
  return { own: t, site: '', join: '' };
}

const titleIn = (doc) => { const head = find(doc, n => n.tagName === 'head'), t = head && find(head, n => n.tagName === 'title'); return t ? oneLine(kids(t).map(c => c.value || '').join('')) : ''; };
const ogName = (doc) => oneLine(attrOf(find(doc, n => n.tagName === 'meta' && metaName(n) === 'og:site_name') || {}, 'content') || '');
/** The site's name as far as the titles of its pages tell it, or ''. */
const siteNameIn = (doc, known) => ogName(doc) || readTitle(titleIn(doc), known.titles).site;

/**
 * The home page's title, read with no other page's to go by: { site, join, end } or null. "Home" is not
 * the site's name, so "Home | Acme" says Acme; of what is left the piece that is also the link home in the
 * page's header is the name, and else the first.
 */
function readHomeTitle(title, doc) {
  const pieces = title.split(BETWEEN), joins = title.match(new RegExp(BETWEEN, 'g')) || [];
  const names = pieces.filter(p => p.length <= 40 && !HOME_WORD.test(p));
  if (!names.length) return null;
  const top = findAll(doc, n => (n.tagName === 'a' && /^(?:\.?\/|\.|(?:\.?\/)?index\.html?)$/i.test((attrOf(n, 'href') || '').trim())) || namesOf(n).some(c => LOGO.test(c)))
    .flatMap(n => [textOf(n), ...findAll(n, x => x.tagName === 'img').map(x => oneLine(attrOf(x, 'alt')))]).map(t => t.toLowerCase());
  const site = names.find(p => top.includes(p.toLowerCase())) || names[0];
  const rest = pieces.filter(p => p !== site);
  const only = rest.length > 0 && rest.every(p => HOME_WORD.test(p));
  return { site, join: only ? joins[0] : ' | ', end: !(only && pieces[0] === site) };
}

/** What a site calls itself, from the file of its home page alone: og:site_name, or the name in its title. '' when neither says. */
export function siteNameOf(html) {
  const doc = parse(html), title = titleIn(doc);
  return ogName(doc) || (title && readHomeTitle(title, doc)?.site) || '';
}

function rewriteHead(html, known, { title, description, href, origin, kind, home }) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const head = find(doc, n => n.tagName === 'head');
  const cuts = [];
  const all = head ? findAll(head, n => ['meta', 'title', 'link'].includes(n.tagName)) : [];
  // Some builders leave a meta line in the body: those are read too.
  const metas = findAll(doc, n => n.tagName === 'meta');
  const titleEl = all.find(n => n.tagName === 'title');
  const was = titleIn(doc);
  const siteName = ogName(doc);
  let read = readTitle(was, known.titles, siteName);
  if (!read.site && siteName) read = { site: siteName, join: ' | ', end: true };
  // One page alone, the site's home page: its title is the nearest thing to the site's name.
  else if (!read.site && home && was) read = readHomeTitle(was, doc) || read;
  const full = !read.site || read.site === title ? title : read.end === false ? `${read.site}${read.join}${title}` : `${title}${read.join}${read.site}`;
  if (titleEl?.sourceCodeLocation) cuts.push({ start: titleEl.sourceCodeLocation.startOffset, end: titleEl.sourceCodeLocation.endOffset, text: `<title>${escText(full)}</title>` });

  const about = oneLine(description) || full;
  const shared = (n) => known.count > 0 && known.metas.has(`${metaName(n)}=${attrOf(n, 'content') || ''}`);
  const canon = all.find(n => n.tagName === 'link' && oneLine(attrOf(n, 'rel')).toLowerCase() === 'canonical');
  // The site's own address as its pages write it. When that is not where the site is now (a copy whose pages
  // still name the old address), the new page names itself by its path, which is right wherever it is served.
  const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
  const base = (() => { const u = attrOf(canon || {}, 'href') || attrOf(metas.find(n => metaName(n) === 'og:url') || {}, 'content') || ''; return hostOf(u) && hostOf(u) === hostOf(origin || '') ? new URL(u).origin : ''; })();
  const set = (n, value) => cuts.push({ start: n.sourceCodeLocation.startOffset, end: n.sourceCodeLocation.endOffset, text: startTag(html, n, { content: value }) });
  const drop = (n) => { const c = without(html, n); if (c) cuts.push(c); };
  let described = false;
  for (const n of metas) {
    if (!n.sourceCodeLocation) continue;
    const name = metaName(n);
    if (name === 'description') { if (described) drop(n); else set(n, about); described = true; }
    else if (['og:title', 'twitter:title', 'itemprop:name', 'itemprop:headline'].includes(name)) set(n, oneLine(attrOf(n, 'content')) === was ? full : title);
    else if (['og:description', 'twitter:description', 'itemprop:description'].includes(name)) set(n, about);
    else if (['og:url', 'twitter:url', 'itemprop:url'].includes(name)) { if (base) set(n, base + href); else drop(n); }
    else if (name === 'og:type') set(n, kind === 'post' ? 'article' : 'website');
    else if (/^(?:og:image|twitter:image|itemprop:(?:image|thumbnailurl)|og:video|og:audio)/.test(name)) { if (!shared(n)) drop(n); }
    else if (/^(?:article:|og:updated_time|twitter:(?:label|data)\d|itemprop:date|date$|dc\.|last-modified$|revised$)/.test(name)) drop(n);
    else if (/^(?:keywords|robots|googlebot|news_keywords|google-site-verification|msvalidate\.01|p:domain_verify|yandex-verification|facebook-domain-verification|author|parsely-|sailthru\.|refresh)/.test(name)) { if (!shared(n)) drop(n); }
  }
  for (const n of all) {
    if (n.tagName !== 'link' || !n.sourceCodeLocation) continue;
    const rels = oneLine(attrOf(n, 'rel')).toLowerCase().split(' ');
    if (rels.includes('canonical')) cuts.push({ start: n.sourceCodeLocation.startOffset, end: n.sourceCodeLocation.endOffset, text: startTag(html, n, { href: base + href }) });
    else if (rels.includes('alternate') && !rels.includes('stylesheet')) { if (!/rss|atom/i.test(attrOf(n, 'type') || '') || !known.links.has(`${rels.join(' ')}=${fileOf(attrOf(n, 'href'))}`) && known.count) drop(n); }
    else if (rels.some(r => ['shortlink', 'prev', 'next', 'amphtml', 'image_src'].includes(r))) drop(n);
    else if (rels.includes('preload') && attrOf(n, 'as') === 'image' && !known.links.has(`${rels.join(' ')}=${fileOf(attrOf(n, 'href'))}`)) drop(n);
  }
  if (!described && oneLine(description) && titleEl?.sourceCodeLocation) {
    const at = titleEl.sourceCodeLocation.endOffset;
    cuts.push({ start: at, end: at, text: `\n  <meta name="description" content="${escAttr(about)}">` });
  }
  let out = cut(html, cuts);
  if (!titleEl) {
    const tag = `<title>${escText(full)}</title>`;
    const m = /<head(?:\s[^>]*)?>/i.exec(out) || /<html(?:\s[^>]*)?>/i.exec(out) || /<!doctype[^>]*>/i.exec(out);
    const at = m ? m.index + m[0].length : 0;
    out = `${out.slice(0, at)}${at ? '\n' : ''}${tag}${at ? '' : '\n'}${out.slice(at)}`;
  }
  return { html: out, full, site: read.site || '' };
}

// ─── Scripts, forms and frames ───────────────────────────────────────────────

// Something having happened, told to a counter: that belongs to one page.
const EVENT = /\bfbq\s*\(\s*['"]track(?:Custom)?['"]\s*,\s*['"](?!PageView)|\bgtag\s*\(\s*['"]event['"]|\bga\s*\(\s*['"]send['"]\s*,\s*['"]event|send_to|conversion|\bttq\.track\b|\blintrk\s*\(\s*['"]track/i;
const FORM_SCRIPT = /recaptcha|hcaptcha|turnstile|\/forms?(?:\.min)?\.js(?:$|\?)|hsforms|contact-form|jotform|typeform/i;
const KILN_FILE = /^(?:kiln|kiln-config)\.js$/;

function rewriteWorkings(html, known, gone) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const body = bodyOf(doc);
  const prints = known.count && body ? printsOf(body) : new Map();
  const cuts = [];
  const drop = (n) => { const c = without(html, n); if (c) cuts.push(c); };
  const ofSite = (s) => (known.scripts.get(s) || 0) * 2 >= known.count;
  // A form's own script has nothing to do on a page without one.
  const forms = body ? findAll(body, x => x.tagName === 'form').some(f => mostHave(known, prints.get(f))) : false;
  const names = (code) => [...gone].some(id => id.length > 2 && new RegExp(`['"\`#]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`\\s.\\]]`).test(code));
  walk(doc, n => {
    if (!isEl(n)) return;
    if (n.tagName === 'script') {
      const src = attrOf(n, 'src');
      if (src) {
        if (KILN_FILE.test(fileOf(src))) return;
        if ((known.count && !ofSite(`src:${fileOf(src)}`)) || (!forms && FORM_SCRIPT.test(src))) drop(n);
      } else {
        const code = scriptText(n);
        if (!code || /\bKILN_CONFIG\b/.test(code)) return;
        const data = /ld\+json/i.test(attrOf(n, 'type') || '');
        if (known.count ? !ofSite(code) : data || EVENT.test(code) || names(code)) drop(n);
      }
      return false;
    }
    if (attrOf(n, 'data-kiln-form') !== undefined) { drop(n); return false; }
    if (n.tagName === 'form' && !find(n, x => ['main', 'header', 'footer', 'nav', 'article', 'h1'].includes(x.tagName))) {
      if (!mostHave(known, prints.get(n))) { drop(n); return false; }
    }
    if (['iframe', 'object', 'embed'].includes(n.tagName) && known.count && !mostHave(known, prints.get(n))) { drop(n); return false; }
  });
  return cut(html, cuts);
}

// ─── Addresses ───────────────────────────────────────────────────────────────

const folderOf = (path) => String(path).split('/').slice(0, -1);

/** A file of the site as an address written from the page at `from` (both paths from the top of the site). */
export function relativeTo(from, target) {
  const dir = folderOf(from), to = String(target).split('/');
  let i = 0;
  while (i < dir.length && i < to.length - 1 && dir[i] === to[i]) i++;
  const out = '../'.repeat(dir.length - i) + to.slice(i).join('/');
  return out || './';
}

/** An address written in the page at `from`, written again so that it leads to the same place from the page at `to`. */
export function relocate(url, from, to) {
  const u = String(url);
  if (!u.trim() || /^\s*(?:[a-z][a-z0-9+.-]*:|\/|\\|#|\?)/i.test(u) || /[{}]/.test(u)) return u;
  const [, path, rest] = /^\s*([^?#]*)(.*)$/s.exec(u);
  const segs = folderOf(from);
  const parts = path.trim().split('/');
  for (const [i, s] of parts.entries()) {
    if (s === '..') { if (!segs.length) return u; segs.pop(); if (i === parts.length - 1) segs.push(''); }
    else if (s === '.') { if (i === parts.length - 1) segs.push(''); }
    else segs.push(s);
  }
  if (folderOf(from).join('/') === folderOf(to).join('/')) return u;
  return relativeTo(to, segs.join('/')) + rest;
}

const ONE_URL = new Set(['href', 'src', 'poster', 'action', 'formaction', 'data', 'background', 'xlink:href', 'data-src', 'data-lazy-src', 'data-bg', 'data-background', 'data-background-image', 'data-image', 'data-original', 'data-href', 'data-thumb']);
const MANY_URLS = new Set(['srcset', 'data-srcset', 'data-lazy-srcset', 'imagesrcset']);
const inCss = (css, move) => css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, u) => { const v = move(u); return v === u ? m : `url(${q}${v}${q})`; })
  .replace(/(@import\s+)(['"])([^'"]+)\2/gi, (m, a, q, u) => `${a}${q}${move(u)}${q}`);
/** Each address of a srcset. A comma may be part of an address (a picture service's own), so the list is read the way a browser reads it. */
export function inSrcset(value, move) {
  let out = '', i = 0;
  while (i < value.length) {
    const lead = /^[\s,]*/.exec(value.slice(i))[0];
    out += lead; i += lead.length;
    const m = /^\S+/.exec(value.slice(i));
    if (!m) break;
    let u = m[0], tail = '';
    if (/,+$/.test(u)) { tail = /,+$/.exec(u)[0]; u = u.slice(0, -tail.length); }
    out += move(u); i += u.length;
    if (tail) continue;
    const d = /^[^,]*/.exec(value.slice(i))[0];
    out += d; i += d.length;
  }
  return out;
}

const samePlace = (href) => String(href).replace(/[?#].*$/, '').replace(/(?:^|\/)index\.html?$/i, m => (m[0] === '/' ? '/' : '')).replace(/\.html?$/i, '').replace(/\/+$/, '');

function rewriteAddresses(html, { from, to, fromHref, ids, frame, home }) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const base = find(doc, n => n.tagName === 'base' && attrOf(n, 'href') !== undefined);
  const move = (u) => (base ? u : relocate(u, from, to));
  const cuts = [];
  const isSource = (href) => {
    const h = String(href || '').trim();
    if (!h || h.startsWith('#')) return false;
    if (/^[a-z][a-z0-9+.-]*:/i.test(h)) return false;
    const abs = h.startsWith('/') ? h.slice(1) : relocate(h, from, 'index.html').replace(/^\.\//, '');
    const place = samePlace(abs);
    return place === samePlace(from) || (!!place && samePlace(from).startsWith(`${place}/`));   // the page itself, or the section it was in
  };
  // A menu marks where you are in more ways than one: by the link's address, by saying so, or by a theme's own word for it.
  const saysHere = (a) => {
    const href = attrOf(a, 'href') || '';
    if (isSource(href) || attrOf(a, 'aria-current') !== undefined || (/^#./.test(href) && ids.has(href.slice(1)))) return true;
    for (let x = a, i = 0; isEl(x) && i < 3; x = x.parentNode, i++) if (classesOf(x).some(c => /^current[-_](?:menu|page)/i.test(c))) return true;
    return false;
  };
  const lead = relativeTo(to, from === 'index.html' || from.endsWith('/index.html') ? from.slice(0, -'index.html'.length) || '' : from);
  walk(doc, n => {
    if (!isEl(n) || !n.sourceCodeLocation) return;
    const loc = n.sourceCodeLocation.startTag || n.sourceCodeLocation;
    const set = {};
    for (const a of n.attrs || []) {
      const name = a.prefix ? `${a.prefix}:${a.name}` : a.name;
      let v = a.value;
      if (ONE_URL.has(name)) {
        if (n === base) v = relocate(v, from, to);
        else if (n.tagName === 'a' && /^#./.test(v) && !base) {
          let id = v.slice(1);
          try { id = decodeURIComponent(id); } catch { /* as written */ }
          // A menu that jumps to a part of the page it was on leads to that part, there. "Skip to content" stays.
          const skip = classesOf(n).some(c => /skip|screen-reader/i.test(c)) || /^(?:skip|jump) to\b/i.test(textOf(n)) || frame.has(id);
          if (ids.has(id) && !skip) v = (home && fromHref ? fromHref : lead) + v;
        } else v = move(v);
        if (n.tagName === 'script' && v !== a.value && !/^(?:\.|\/|[a-z][a-z0-9+.-]*:)/i.test(v)) v = `./${v}`;
      } else if (MANY_URLS.has(name)) v = inSrcset(v, move);
      else if (name === 'style' && /url\(/i.test(v)) v = inCss(v, move);
      if (v !== a.value) set[name] = v;
    }
    // "You are on this page" was said of the page this one was made from.
    if (n.tagName === 'a' && saysHere(n)) {
      for (let x = n, i = 0; isEl(x) && i < 4 && (x === n || ['li', 'div', 'span', 'ul'].includes(x.tagName)); x = x.parentNode, i++) {
        if (x !== n && findAll(x, y => y.tagName === 'a').length > 1 && x.tagName !== 'li') break;
        const cls = classesOf(x), left = cls.filter(c => !CURRENT.test(c));
        const own = x === n ? set : {};
        if (left.length !== cls.length) own.class = left.join(' ') || null;
        if (attrOf(x, 'aria-current') !== undefined) own['aria-current'] = null;
        if (x !== n && Object.keys(own).length && x.sourceCodeLocation?.startTag) cuts.push({ start: x.sourceCodeLocation.startTag.startOffset, end: x.sourceCodeLocation.startTag.endOffset, text: startTag(html, x, own) });
      }
    }
    if (Object.keys(set).length) cuts.push({ start: loc.startOffset, end: loc.endOffset, text: startTag(html, n, set) });
    if (n.tagName === 'style' && n.sourceCodeLocation.endTag) {
      const start = n.sourceCodeLocation.startTag.endOffset, end = n.sourceCodeLocation.endTag.startOffset;
      const css = html.slice(start, end), moved = inCss(css, move);
      if (moved !== css) cuts.push({ start, end, text: moved });
    }
  });
  return cut(html, cuts);
}

/** The page at `from` as it reads in the folder of `to`: every address in it leads where it led. Nothing else changes. */
export const pageMoved = (html, from, to) => partMoved(html, from, to, new Set());
/** The same for a part of the page at `from`: a link to one of `ids`, places on that page the part does not hold, leads to them there. */
export const partMoved = (html, from, to, ids) => rewriteAddresses(html, { from, to, fromHref: '', ids, frame: new Set(), home: false });

/**
 * The page with the mark of the menu `key` put on it, when it has that menu and only the mark is missing:
 * one part of it reads the same as the menu that is marked on one of `samples` (other pages of the site).
 * The page itself when it has the mark, or no such part.
 */
export function markMenu(html, key, samples) {
  if (indexHtml(html).fields.has(key)) return html;
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const body = bodyOf(doc);
  if (!body) return html;
  const here = printsOf(body);
  const marked = (n) => { for (let x = n; isEl(x); x = x.parentNode) if (MARKS.some(m => attrOf(x, m) !== undefined)) return true; return false; };
  for (const s of samples) {
    const other = bodyOf(parse(String(s)));
    const menu = other && find(other, n => attrOf(n, 'data-cms-menu') === key);
    const print = menu && printsOf(other).get(menu);
    const same = print ? [...here].filter(([, p]) => p === print).map(([n]) => n) : [];
    if (same.length !== 1 || marked(same[0]) || !same[0].sourceCodeLocation?.startTag) continue;
    const loc = same[0].sourceCodeLocation.startTag;
    return cut(html, [{ start: loc.startOffset, end: loc.endOffset, text: startTag(html, same[0], { 'data-cms-menu': key }) }]);
  }
  return html;
}

// ─── The whole of it ─────────────────────────────────────────────────────────

/** How well a page suits as a start: higher is better, and -10 when it cannot be one. A page of running text with a heading is best; a form, or a page of cards, is not. */
export function suits(html, others = []) {
  let parts = null;
  try { parts = readParts(parse(String(html), { sourceCodeLocationInfo: true }), readOthers(others)); } catch { /* unreadable */ }
  if (!parts) return -10;
  const { chosen, title } = parts;
  return (chosen ? (chosen.size >= 80 ? 3 : chosen.size >= 20 ? 1 : 0) : -2) + (title ? (title.tagName === 'h1' ? 2 : 1) : 0)
    - (parts.form ? 3 : 0) - (parts.cards >= 3 ? 1 : 0);
}

/**
 * The new page.
 *
 *   source       the text of the page it is made from
 *   others       the texts of other pages of the site (what they share is the site's)
 *   from, to     the two pages' files, from the top of the site: 'about/index.html'
 *   fromHref     the address of the page it is made from, for a menu that jumps to its parts
 *   href         the new page's own address: '/services/'
 *   origin       where the site is being looked at, 'https://smith.example'
 *   title, description, kind ('page' or 'post'), date (a post's, as shown)
 *   list         for a page that lists posts: (key) => its cards' HTML
 *
 * Returns { html, keys, full } (`keys` names the marked parts, `full` is the
 * page's title with the site's name), or null when the page's own content
 * cannot be told from the rest: nothing is guessed at.
 */
export function pageFrom({ source, others = [], from, to, fromHref = '', href, origin = '', title, description = '', kind = 'page', date = '', list = null, notForText }) {
  const text = String(source ?? '');
  const name = oneLine(title);
  const attempt = (known) => {
    const parts = readParts(parse(text, { sourceCodeLocationInfo: true }), known, { dated: !!date });
    if (!parts) return null;
    const made = rewriteContent(text, parts, { title: name, date, kind, list, notForText });
    const home = samePlace(from) === '' ;
    const worked = rewriteWorkings(made.html, known, made.gone);
    const headed = rewriteHead(worked, known, { title: name, description, href, origin, kind, home });
    const html = rewriteAddresses(headed.html, { from, to, fromHref, ids: made.ids, frame: made.frame, home });
    const { fields } = indexHtml(html);
    const words = (k) => { const f = fields.get(k); return f?.inner ? html.slice(f.inner.start, f.inner.end) : null; };
    if (!(words(made.keys.title) || '').includes(escText(name)) || !words(made.keys.body)) return null;
    return { html, keys: made.keys, full: headed.full, site: headed.site };
  };
  const known = readOthers(others);
  // Two pages with the same words everywhere say nothing about which part is whose.
  return attempt(known) || (known.count ? attempt(readOthers([])) : null);
}
