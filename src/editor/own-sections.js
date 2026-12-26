/**
 * The site's own sections, as what "Add a section" starts from.
 *
 * Only a site somebody built for Kiln has a `_blocks/` folder of ready-made
 * sections. A site that was copied in, uploaded or written by hand has none,
 * and there the button led nowhere. Every site has sections, though: the ones
 * its pages are made of. Here a page's text is read for them (readSections),
 * and a copy of one is made that can stand anywhere on any page of the site
 * (copyOf).
 *
 * What a section is:
 *   - one of the blocks the page's content is stacked from, however deep the
 *     builder or theme has put them (WordPress: article > entry-content);
 *   - where the content is loose text (a post, a page written by hand), a
 *     heading with what follows it up to the next one;
 *   - never the site's header, menu or footer, nor comments, related posts and
 *     the like (page-from-page.js tells them apart), and never one column of
 *     several that stand side by side: those are one section together.
 *
 * What a copy never brings along, whoever adds it. The service refuses most of
 * it from an invited editor (worker/sanitize-guard.js), and an owner gets the
 * same copy:
 *   - scripts, code in attributes, style blocks. A section whose looks come
 *     from a style block or a stylesheet that the page it would go on does not
 *     have is not offered there: it would come out plain;
 *   - a form or a frame. A section with one is not offered at all: a second
 *     form of the same name would be changed and switched off with the first
 *     (engine.js replaceKilnForm finds one by its name), and a form of another
 *     service, or a map, is not its text;
 *   - an id the page has already: it gets another, and so does what points at it;
 *   - marks another part has: each gets a name of its own (blocks.js uniquifyCmsKeys);
 *   - what hides a part until a script of the page brings it in.
 * Its words and pictures are marked for editing where they were not yet, by the
 * same first pass a whole page gets (autotag.js). Pictures stay by address.
 *
 * Pure, and tested in node (test/own-sections.test.js). The dialog, the small
 * pictures and the place on the page are in blocks.js.
 */
import { parse } from 'parse5';
import { autotag } from '../autotag.js';
import { isNotice } from '../engine.js';
import { attrOf, classesOf, contentOf, cut, els, find, findAll, isEl, oneLine, pageOnly, partMoved, readTitle, shows, startTag, textOf, walk, within, without } from './page-from-page.js';
import { collectCmsKeys, uniquifyCmsKeys } from './cms-keys.js';

const HEADING = /^h[1-6]$/;
const LOOSE = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'dl', 'img', 'picture', 'figure', 'blockquote', 'table', 'hr', 'a', 'span', 'strong', 'em', 'b', 'i', 'small', 'font', 'pre', 'address', 'time', 'video', 'svg', 'button', 'center']);
const WORDS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote']);
const has = (n, name) => attrOf(n, name) !== undefined;
const isLoose = (n) => LOOSE.has(n.tagName);
const isMarked = (n) => ['data-cms', 'data-cms-repeat', 'data-cms-list', 'data-cms-menu', 'data-kiln-source', 'data-cms-partial'].some(a => has(n, a));
const named = (n, re) => [attrOf(n, 'id') || '', ...classesOf(n)].some(c => re.test(c));
const isSection = (n) => n.tagName === 'section' || named(n, /(?:^|[-_])(?:section|strip|row)(?:$|[-_])/i);
const isColumn = (n) => n.tagName === 'aside' || named(n, /(?:^|[-_])(?:col|cols|column|sidebar|aside)(?:$|[-_])/i);
// The block a theme or builder puts a page's text in.
const holdsText = (n) => named(n, /^(?:entry|post|page|article|main|site|single)[-_]?(?:content|body|text)$|^(?:content|prose|wp-block-post-content)$/i);
const isHidden = (n) => has(n, 'hidden') || attrOf(n, 'aria-hidden') === 'true' || /(?:^|;)\s*display\s*:\s*none/i.test(attrOf(n, 'style') || '') || attrOf(n, 'role') === 'dialog' || n.tagName === 'dialog';
const letters = (n) => textOf(n).replace(/\s/g, '').length;
const PICTURES = new Set(['img', 'video']);
const pictures = (n) => findAll(n, x => PICTURES.has(x.tagName)).length;
const weight = (n) => letters(n) + 40 * pictures(n);
const bareText = (n) => (n.childNodes || []).some(c => c.nodeName === '#text' && c.value.trim());
const levelOf = (n) => { const h = HEADING.test(n.tagName) ? n : find(n, x => HEADING.test(x.tagName) && letters(x) > 0); return h ? Number(h.tagName[1]) : 0; };

/** The sections of `region`, each a run of elements side by side in the file: [[node, …], …]. */
function runsOf(region, skip) {
  const inside = (n) => els(n).filter(c => shows(c) && c.sourceCodeLocation && !isHidden(c) && !skip(c));
  // The runs a wrapper is made of, or null when it is one thing.
  const split = (n) => {
    if (n !== region && isMarked(n)) return null;
    const own = inside(n);
    if (!own.length || bareText(n)) return null;
    if (own.length === 1) {
      const c = own[0];
      return (isLoose(c) || isSection(c) ? null : split(c)) || [[c]];
    }
    // Columns are one section together, and so is a list of posts.
    if (own.some(isColumn) || own.filter(c => c.tagName === 'article').length > 1) return null;
    if (own.some(c => WORDS.has(c.tagName))) return flow(own);
    // Beside a title and a line of small print, one wrapper holds the page: its parts are the page's.
    const total = own.reduce((s, c) => s + weight(c), 0);
    const big = own.find(c => !isLoose(c) && !isSection(c) && !isMarked(c) && weight(c) * 10 >= total * 6);
    const parts = big && split(big);
    if (parts && parts.length > 1 && (holdsText(big) || parts.some(r => !isLoose(r[0])))) return own.flatMap(c => (c === big ? parts : [[c]]));
    return own.map(c => [c]);
  };
  // Loose text: a heading takes what follows it along, up to the next heading or a block that is a section of its own.
  const flow = (own) => {
    const out = [];
    let run = null, level = 0;
    for (const c of own) {
      const heading = HEADING.test(c.tagName), l = levelOf(c);
      const alone = !isLoose(c) && (isSection(c) || (l > 0 && l <= (level || 7)));
      const starts = !run || run.alone || alone || (heading && run.some(x => !HEADING.test(x.tagName)));
      if (starts) { run = [c]; run.alone = alone; level = alone ? 0 : l; out.push(run); } else run.push(c);
    }
    return out;
  };
  const all = inside(region);
  return split(region) || (all.length ? [all] : []);
}

const TOO_LARGE = 150_000;   // characters: no section of a page a person reads
// What a copy could not hold without coming apart, or that would act twice.
const WORKING = new Set(['form', 'iframe', 'object', 'embed', 'frame', 'canvas', 'audio', 'input', 'select', 'textarea', 'applet', 'dialog', 'nav']);
function canBeCopied(run, size) {
  if (size > TOO_LARGE) return false;
  if (run.length > 1 && run.filter(n => n.tagName === 'article').length > 1) return false;
  // A title alone is not a section, nor is the box a theme keeps the page's own title and date in.
  if (run.every(n => HEADING.test(n.tagName) || named(n, /^(?:entry|post|page|article)-(?:header|title)$/i))) return false;
  if (run.some(n => find(n, x => WORKING.has(x.tagName) || has(x, 'data-kiln-form') || has(x, 'data-kiln-source') || has(x, 'data-kiln-entry') || has(x, 'data-cms-list')
    || attrOf(x, 'role') === 'navigation' || (has(x, 'contenteditable') && attrOf(x, 'contenteditable') !== 'false')))) return false;
  return run.reduce((s, n) => s + letters(n), 0) >= 12 || run.some(n => pictures(n) > 0);
}

const short = (text, max) => { const t = oneLine(text); if (t.length <= max) return t; const at = t.lastIndexOf(' ', max - 1); return `${t.slice(0, at > max / 2 ? at : max - 1).replace(/[\s,.;:–—-]+$/, '')}…`; };
/** What a section is called where a person picks one: its heading, or its first words. `words` are the first of its other words. */
function nameOf(run) {
  let head = null;
  for (const n of run) { head = head || find(n, x => HEADING.test(x.tagName) && letters(x) > 0); }
  const all = oneLine(run.map(textOf).join(' '));
  const title = head ? textOf(head) : all;
  const rest = head ? oneLine(all.replace(title, '')) : '';
  if (title) return { title: short(title, 60), words: short(rest, 90) };
  const alt = run.flatMap(n => findAll(n, x => x.tagName === 'img').map(x => oneLine(attrOf(x, 'alt')))).find(Boolean);
  return { title: alt ? short(alt, 60) : 'A picture', words: '' };
}

/** Every element's place among those of its tag, counted as the engine counts (engine.js findNthTag). */
function countTags(doc) {
  const seen = new Map(), nth = new Map();
  walk(doc, n => {
    if (isEl(n) && isNotice(n)) return false;   // Kiln's own (engine.js findNthTag does not count it either)
    if (!isEl(n) || !n.sourceCodeLocation?.startTag) return;
    const i = seen.get(n.tagName) || 0;
    nth.set(n, i);
    seen.set(n.tagName, i + 1);
  });
  return nth;
}
const LIKE_TEXT = 80;
const likeOf = (html, n) => { const t = n.sourceCodeLocation.startTag; return { tag: html.slice(t.startOffset, t.endOffset), text: textOf(n).slice(0, LIKE_TEXT) }; };

/**
 * The sections of a page's text, in order. Each: {
 *   title, words   what it is called where a person picks one
 *   copy           whether a copy of it can be offered
 *   first, last    where it is: { tag, nth, id, classes } of its first and its last element
 *   like           what the last one reads like, to find it again (nthLike)
 *   above          what the last one is in, from the nearest out to the page's content, each as `last` and with a `like`
 *   start, end     its characters in the text
 * }
 * `others`: the texts of other pages, when they are at hand.
 */
export function readSections(html, others = []) {
  return sectionsIn(html, (content, doc) => {
    const skip = (n) => pageOnly(n) || isMenu(n) || (content.main ? n.tagName === 'nav' || ['navigation', 'search', 'dialog'].includes(attrOf(n, 'role')) : content.isSite(n));
    return runsOf(content.region, skip);
  }, others);
}
/** The one element at { tag, nth } of a page's text as a section, or null: what stands side by side is taken together, which only the screen can tell. */
export function sectionAt(html, { tag, nth }) {
  return sectionsIn(html, (content, doc) => { let i = -1; const n = find(doc, x => x.tagName === tag && !!x.sourceCodeLocation?.startTag && ++i === nth); return n ? [[n]] : []; })[0] || null;
}
// A row of links and nothing else, called whatever a hand-written page calls it.
const isMenu = (n) => ['div', 'ul'].includes(n.tagName) && findAll(n, x => x.tagName === 'a').length >= 3 && !pictures(n) && findAll(n, x => x.tagName === 'a').reduce((s, a) => s + letters(a), 0) >= letters(n) * 0.9;

function sectionsIn(html, runs, others = []) {
  const text = String(html ?? '');
  let doc, content;
  try { doc = parse(text, { sourceCodeLocationInfo: true }); content = contentOf(doc, others); } catch { return []; }
  if (!content) return [];
  const nth = countTags(doc);
  const at = (n) => ({ tag: n.tagName, nth: nth.get(n), id: attrOf(n, 'id') || '', classes: classesOf(n) });
  const above = (n) => { const out = []; for (let x = n; isEl(x) && x !== content.region; ) { x = x.parentNode; if (!isEl(x) || x.tagName === 'body' || !nth.has(x)) break; out.push({ ...at(x), like: likeOf(text, x) }); } return out; };
  return runs(content, doc).filter(run => nth.has(run[0]) && nth.has(run[run.length - 1])).map(run => {
    const start = run[0].sourceCodeLocation.startOffset, end = run[run.length - 1].sourceCodeLocation.endOffset;
    return { ...nameOf(run), copy: canBeCopied(run, end - start), start, end, first: at(run[0]), last: at(run[run.length - 1]), like: likeOf(text, run[run.length - 1]), above: above(run[run.length - 1]),
      print: oneLine(run.map(n => `${textOf(n)}|${findAll(n, x => x.tagName === 'img').map(x => (attrOf(x, 'src') || '').split('/').pop()).join('|')}`).join('|')) };
  });
}

/**
 * Where the element an insert goes behind is in `raw` now: `op` is { tag, nth, like }. The page may have changed since
 * the insert was staged (another one before it was taken back, somebody else published), and then the count is off:
 * the nearest element that reads the same is it. When that one is gone too, and it was itself an insert, the element
 * it stood behind (`like.else`). The count as it was when nothing reads the same.
 */
export function nthLike(raw, op) {
  const all = [];
  walk(parse(String(raw), { sourceCodeLocationInfo: true }), n => { if (isEl(n) && n.tagName === op.tag && n.sourceCodeLocation?.startTag) all.push(likeOf(raw, n)); });
  const is = (a, tag, text) => (!tag || a.tag === op.like.tag) && (!text || a.text === op.like.text);
  const pick = (tag, text) => all.map((a, i) => i).filter(i => is(all[i], tag, text)).sort((a, b) => Math.abs(a - op.nth) - Math.abs(b - op.nth))[0];
  const near = pick(true, true) ?? (op.like.text.length >= 12 ? pick(false, true) : undefined) ?? (op.like.else ? undefined : pick(true, false));
  if (near !== undefined) return { tag: op.tag, nth: near };
  return op.like.else ? nthLike(raw, op.like.else) : { tag: op.tag, nth: op.nth };
}

// ─── What the page it would go on lacks ──────────────────────────────────────

const FONTS = /^(?:https?:)?\/\/(?:fonts\.|use\.typekit|p\.typekit|kit\.fontawesome)/i;
function looksOf(html) {
  const sheets = new Set(), blocks = [];
  walk(parse(String(html)), n => {
    if (!isEl(n)) return;
    if (n.tagName === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(attrOf(n, 'rel') || '') && !FONTS.test(attrOf(n, 'href') || '')) sheets.add((attrOf(n, 'href') || '').split(/[?#]/)[0].split('/').pop());
    else if (n.tagName === 'style') blocks.push(oneLine((n.childNodes || []).map(c => c.value || '').join('')));
  });
  return { sheets, blocks };
}
/** The sections of the page `there` that would look the same on the page `here`: both link the same stylesheets, and no style block only `there` has speaks of them. */
export function wearable(sections, there, here) {
  const a = looksOf(there), b = looksOf(here);
  if ([...a.sheets].some(s => !b.sheets.has(s))) return [];
  const only = a.blocks.filter(css => css && !b.blocks.includes(css)).join('\n');
  if (!only) return sections;
  const spokenOf = new Set([...only.matchAll(/[.#](-?[_a-z][\w-]*)/gi)].map(m => m[1]));
  return sections.filter(s => !findAll(parse(there.slice(s.start, s.end)), n => [attrOf(n, 'id') || '', ...classesOf(n)].some(c => c && spokenOf.has(c))).length);
}

// ─── The copy ────────────────────────────────────────────────────────────────

const GONE = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'base', 'title', 'animate', 'set', 'animatemotion', 'animatetransform']);
// Attributes that script libraries run as code (the service's own list, worker/sanitize-guard.js CODE_ATTR), and marks that belong to one place.
const NO_ATTR = /^(?:on|[@:#*([]|_$|x-|v-|(?:data-|x-)?(?:ng|hx)[-:_]|data-aos|(?:srcdoc|formaction|nonce|autofocus|ping|contenteditable|data-cms-menu|data-cms-list|data-cms-partial|data-kiln-md-src)$)/i;
const LINKS = /^(?:href|src|action|poster|data|background|xlink:href)$/i;
const RUNS = /^(?:javascript:|vbscript:|data:(?!image\/(?:png|jpe?g|gif|webp|avif)[;,]))/i;
// A part with one of these is not shown until a script of the page has seen it come by. A copy is there from the start.
const WAITS = /^(?:elementor-invisible|wow|aos-init|aos-animate|lazyload|lazyloading|lazyloaded|lazy|lazy-hidden|b-lazy|preFade|preSlide|preScale|preFlex|preClip)$/;
// A slider that fades keeps each slide on top of the others and shows one: `left:-800px;opacity:0` beside `left:0;opacity:1`.
const SLID = /(?:^|;)\s*left\s*:\s*-\d|translate(?:3d|x)\(\s*-\d{3,}|^(?=.*(?:^|;)\s*position\s*:\s*absolute)(?=.*(?:^|;)\s*z-index\s*:)/i;
const underAnother = (n) => SLID.test(attrOf(n, 'style') || '') && els(n.parentNode).some(s => s !== n && s.tagName === n.tagName && /(?:^|;)\s*opacity\s*:\s*1\s*(?:;|$)/.test(attrOf(s, 'style') || ''));
const LAZY = [['src', ['data-src', 'data-lazy-src', 'data-original', 'data-orig-src']], ['srcset', ['data-srcset', 'data-lazy-srcset']], ['sizes', ['data-sizes', 'data-lazy-sizes']]];
const ID_LISTS = new Set(['for', 'headers', 'list', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-details', 'aria-flowto']);

const OPEN = '<!doctype html><html><head></head><body><main>', CLOSE = '</main></body></html>';
const inMain = (html) => { const m = find(parse(html, { sourceCodeLocationInfo: true }), n => n.tagName === 'main'); return html.slice(m.sourceCodeLocation.startTag.endOffset, m.sourceCodeLocation.endTag?.startOffset ?? html.length); };

/** What is taken out of the part, or written another way. */
function cleaned(html, idsTaken) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const main = find(doc, n => n.tagName === 'main');
  const ids = new Map(), used = new Set(idsTaken);
  walk(main, n => { const id = isEl(n) && attrOf(n, 'id'); if (id) used.add(id); });
  walk(main, n => {
    const id = isEl(n) && attrOf(n, 'id');
    if (!id || ids.has(id)) return;
    if (!idsTaken.has(id)) { ids.set(id, id); return; }
    let i = 2;
    while (used.has(`${id}-${i}`)) i++;
    used.add(`${id}-${i}`);
    ids.set(id, `${id}-${i}`);
  });
  const cuts = [], had = new Set();
  walk(main, n => {
    if (n === main) return;
    if (n.nodeName === '#comment') { if (n.sourceCodeLocation) cuts.push({ start: n.sourceCodeLocation.startOffset, end: n.sourceCodeLocation.endOffset, text: '' }); return; }
    if (!isEl(n) || !n.sourceCodeLocation) return;
    // An icon by its number in a sheet on the page stays; one from a file elsewhere cannot.
    if (GONE.has(n.tagName.toLowerCase()) && !(n.tagName === 'title' && n.namespaceURI !== 'http://www.w3.org/1999/xhtml')) { cuts.push(without(html, n)); return false; }
    const set = {};
    for (const a of n.attrs) {
      const name = a.prefix ? `${a.prefix}:${a.name}` : a.name;
      const v = a.value;
      if (NO_ATTR.test(name) || /<[a-z!/]/i.test(v) || (n.tagName === 'img' && name === 'name') || (name === 'name' && ['button', 'a'].includes(n.tagName))
        || (LINKS.test(name) && RUNS.test(v.replace(/[\x00-\x20]/g, '')))) { set[name] = null; continue; }
      let to = v;
      if (name === 'id') { to = had.has(v) ? null : ids.get(v) ?? null; had.add(v); }   // the page's own file may have one twice
      else if (ID_LISTS.has(name)) to = v.split(/\s+/).map(x => ids.get(x) || x).join(' ');
      else if (/^(?:xlink:)?href$/.test(name) && /^#./.test(v)) to = `#${ids.get(v.slice(1)) || v.slice(1)}`;
      // What a button of the copy opens or moves is in the copy too: Bootstrap's data-bs-target and data-bs-parent, and the like.
      else if (name.startsWith('data-') && /^#./.test(v)) to = v.split(',').map(x => x.replace(/^(\s*#)(.+?)(\s*)$/, (m, a, id, z) => `${a}${ids.get(id) || id}${z}`)).join(',');
      else if (/^data-(?:[a-z-]+-)?(?:target|controls|panel|parent|tab)$/.test(name) && ids.has(v)) to = ids.get(v);
      else if (name === 'class') to = classesOf(n).filter(c => !WAITS.test(c)).join(' ') || null;
      else if (name === 'style' && /(?:^|;)\s*opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)/i.test(v) && !underAnother(n)) to = v.split(';').filter(d => d.trim() && !/^\s*(?:opacity|visibility|(?:-webkit-|-moz-|-ms-)?transform|transform-style)\s*:/i.test(d)).join(';') || null;
      if (to !== null && /url\(\s*['"]?#/.test(to)) to = to.replace(/url\(\s*(['"]?)#([^'")]+)\1\s*\)/g, (m, q, id) => `url(${q}#${ids.get(id) || id}${q})`);
      if (to !== v && !(name === 'class' && to === oneLine(v))) set[name] = to;
    }
    if (n.tagName === 'img' || n.tagName === 'source') {
      for (const [name, from] of LAZY) {
        const real = from.find(f => (attrOf(n, f) || '').trim() && attrOf(n, f) !== 'auto');
        if (real && !(name === 'src' && RUNS.test(attrOf(n, real)))) set[name] = attrOf(n, real);
        for (const f of from) if (has(n, f)) set[f] = null;
      }
    }
    if (Object.keys(set).length) { const t = n.sourceCodeLocation.startTag || n.sourceCodeLocation; cuts.push({ start: t.startOffset, end: t.endOffset, text: startTag(html, n, set) }); }
  });
  return cut(html, cuts);
}

const idsIn = (html) => { const out = new Set(); walk(parse(String(html)), n => { if (isEl(n) && attrOf(n, 'id')) out.add(attrOf(n, 'id')); }); return out; };

/**
 * A copy of `section` of the page `there`, for the page `here`: { html, title, words, keys }, one element that carries
 * the class every added section has (so it can be taken away again), or null when nothing would be left of it.
 *   from, to   the two pages' files, from the top of the site
 *   taken      names of marks in use on the page beside those in its text (inserts that wait)
 */
export function copyOf(section, { there, here, from, to, taken = [] }) {
  const part = there.slice(section.start, section.end);
  const own = idsIn(OPEN + part + CLOSE);
  let html = OPEN + part + CLOSE;
  if (from !== to) html = partMoved(html, from, to, new Set([...idsIn(there)].filter(id => !own.has(id))));
  html = cleaned(html, idsIn(here));
  try { html = autotag(html).html; } catch { /* what it cannot read stays as it was marked */ }
  const inner = uniquifyCmsKeys(inMain(html).trim(), new Set([...collectCmsKeys(here), ...taken])).html;
  const doc = parse(OPEN + inner + CLOSE, { sourceCodeLocationInfo: true });
  const main = find(doc, n => n.tagName === 'main');
  const roots = els(main).filter(shows);
  if (!roots.length || !roots.some(n => within(main, n))) return null;
  const one = roots.length === 1 && !isLoose(roots[0]) && els(main).length === 1 && !bareText(main) ? roots[0] : null;
  const out = one
    ? cut(inner, [{ start: one.sourceCodeLocation.startTag.startOffset - OPEN.length, end: one.sourceCodeLocation.startTag.endOffset - OPEN.length, text: startTag(OPEN + inner + CLOSE, one, { class: [...classesOf(one).filter(c => c !== 'kiln-added'), 'kiln-added'].join(' ') }) }])
    : `<div class="kiln-added">\n${inner}\n</div>`;
  return { html: out, title: section.title, words: section.words, keys: [...collectCmsKeys(out)] };
}

// ─── What is offered ─────────────────────────────────────────────────────────

export const EACH_PAGE = 6;

/** The sections of one page that can be offered, each once. `seen` holds what is offered already. */
export function offered(sections, seen = new Set(), max = Infinity) {
  const out = [];
  for (const s of sections) {
    if (out.length >= max) break;
    if (!s.copy || seen.has(s.print)) continue;
    seen.add(s.print);
    out.push(s);
  }
  return out;
}

/** What each page is called where its sections are offered: "the home page", or its own title without the site's name. `pages`: [{ rel, text }]. */
export function pageNames(pages, here = '') {
  const titleIn = (html) => { const t = find(parse(String(html)), n => n.tagName === 'title'); return t ? oneLine((t.childNodes || []).map(c => c.value || '').join('')) : ''; };
  const titles = [here, ...pages.map(p => p.text)].map(titleIn);
  return pages.map((p, i) => (/^index\.html?$/i.test(p.rel) ? 'the home page' : short(readTitle(titles[i + 1], titles.filter((t, j) => j !== i + 1)).own, 40) || `/${p.rel.replace(/(?:^|\/)index\.html?$/i, '')}`));
}
