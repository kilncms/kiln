/**
 * Server-side commit guard for invited (non-admin) editors.
 *
 * Client-side DOMPurify is not a security boundary: an editor holds a valid
 * session token and can bypass the browser, POSTing raw markup straight at the
 * `/gh/*` commit proxy. This module is the server-side enforcement of the SAME
 * policy the editor's DOMPurify config enforces in the browser — no <script>,
 * no event handlers, no javascript:/dangerous-scheme URLs, no framing/form
 * tags, no srcdoc, no meta-refresh.
 *
 * A whole page legitimately contains executable markup the OWNER put there (the
 * Kiln boot <script src>, an analytics snippet, inline CSS). So for EXISTING
 * files we don't ban executable markup outright — we require that a non-admin
 * write introduces NOTHING executable that wasn't already in the committed
 * version (a multiset-subset check against the current source). Editing a
 * headline keeps the owner's scripts intact (they're in both versions) but an
 * injected <script> is new, and rejected.
 *
 * For a BRAND-NEW file (no prior version) the only executable markup allowed is
 * a relative-src external <script> naming a .js or .mjs file the site already
 * has (editors cannot commit those, they are sensitive paths). Everything
 * else — inline scripts, absolute/protocol-relative script src, handlers,
 * dangerous URLs, frame/form tags — is rejected.
 *
 * One more thing a brand-new page may carry: what ONE of the site's own page
 * templates already carries (checkNewPageWrite). "New post or page" makes a
 * page as a copy of `_templates/page.html` or `_templates/post.html`, and a
 * site's template may hold a small script of the owner's (a phone menu). The
 * template is the "before" of such a page, counted the way an existing page's
 * own markup is: each thing as many times as the template has it, no more.
 * A site with no templates has its new pages made from one of its own pages
 * (src/editor/page-from-page.js); the commit names that page, and it is the
 * "before" in the same way (madeFrom, below).
 *
 * For FRAGMENTS (a scheduled field's innerHTML) nothing executable is ever
 * legitimate, so any hit is rejected.
 *
 * parse5 and a visitor's browser do not read every page the same way, and they
 * drift further apart as browsers change. So a text is never judged by the
 * parser's tree alone (tokensOf): a tag that stands in the text and is not in
 * the tree is counted too, wherever it stands, and a page with a <select> is
 * read a second time the way today's browsers read one. Where two readings
 * differ in anything that can run, the write is refused.
 */

import { parse, parseFragment, Tokenizer } from 'parse5';
import { isEmbed } from '../src/embeds.js';

const FRAMING_TAGS = new Set(['iframe', 'object', 'embed', 'applet', 'form', 'base', 'frame', 'frameset', 'portal', 'fencedframe']);
const ANIMATION_TAGS = new Set(['set', 'animate', 'animatemotion', 'animatetransform']);
const RAW_TEXT_TAGS = new Set(['noscript', 'textarea', 'xmp', 'noembed', 'noframes', 'title', 'plaintext']);
const URL_ATTRS = /^(href|src|action|formaction|xlink:href|poster|data|background|ping)$/i;
const CONTROL_WS = /[\x00-\x20]/g;

function walk(node, fn) {
  fn(node);
  for (const c of node.childNodes || []) walk(c, fn);
  // Descend into <template> content too — a payload can hide there.
  if (node.content) walk(node.content, fn);
}

function textOf(node) {
  let out = '';
  walk(node, (n) => { if (n.nodeName === '#text') out += n.value; });
  return out;
}

function isDangerousUrl(value) {
  // Strip control chars and whitespace (incl. the classic "java\tscript:")
  const s = String(value).replace(CONTROL_WS, '').toLowerCase();
  return /^javascript:|^vbscript:|^data:(?:text\/html|image\/svg|[^,;]*xml|[^,;]*script)/.test(s);
}

// Attributes that the script libraries sites use (Alpine, Vue, AngularJS, htmx,
// hyperscript) run as code, or load a page's next piece from.
const CODE_ATTR = /^(?:[@:#*([]|_$|x-|v-|(?:data-|x-)?(?:ng|hx)[-:_])/;
// Attributes that only change how a frame or a form looks. All its others count.
const LOOKS_ATTR = /^(?:class|style|title|lang|dir|role|width|height|loading|hidden|tabindex|aria-.*|data-cms.*)$/;
// What a brand-new page's own <script src> may carry beside the address.
const PLAIN_SCRIPT_ATTR = /^(?:src|defer|async|type|nomodule|crossorigin|integrity|id|class|charset|nonce|fetchpriority|referrerpolicy|data-cfasync|data-wp-strategy)$/;
// An element with one of these names stands in for the page's own Kiln settings (`window.KILN`).
const KILN_NAME = /^(?:KILN|KILN_VERSION|__KILN_\w+)$/;
// What a form's service acts on: a field that is filled in before the visitor
// types ("_cc", "_next") says where the form's answers go too.
const FIELD_TAGS = new Set(['input', 'button', 'select', 'textarea']);
const FIELD_ATTR = /^(?:type|name|value|form|checked)$/;
const LOADING_REL = /(?:^|\s)(?:stylesheet|import|manifest|modulepreload|preload)(?:\s|$)/i;

/** Attributes as one text, in one order, each value quoted so that two can never run together. */
const written = (attrs) => attrs.map(a => ` ${a.prefix ? a.prefix + ':' : ''}${a.name.toLowerCase()}=${JSON.stringify(a.value)}`).sort().join('');

/** An address as a browser resolves it (`/\host`, `/<tab>/host`), or null when it is on another site or is none. */
function onThisSite(address) {
  try {
    const u = new URL(address, 'https://site.invalid/a/');
    return u.origin === 'https://site.invalid' ? u : null;
  } catch { return null; }
}

/**
 * What one start tag can run, load or send, as "risk tokens": `say` names the
 * thing in full, `fresh` marks what any brand-new page may carry, and `again`
 * what may stand on a page any number of times once it is there. `text` is
 * what the element holds; `foreign` says it is an SVG or MathML one.
 */
function risksOf(tag, attrs, text = '', foreign = false) {
  const out = [];
  const add = (say, more) => out.push({ say, ...more });
  const get = (name) => attrs.find(a => a.name.toLowerCase() === name)?.value;
  // Every attribute of a script counts: a type taken off makes a template run.
  if (tag === 'script' && foreign) {
    add(`script-svg${written(attrs)}:${text.trim()}`);   // this kind loads its href, or its xlink:href
  } else if (tag === 'script') {
    const src = String(get('src') ?? '').trim();
    const rest = written(attrs.filter(a => a.name.toLowerCase() !== 'src' || !src));
    if (src) {
      // On a brand-new page: a relative reference to an owner's script file.
      // Editors can't commit .js files, but they can commit others (a
      // stylesheet, a PDF) that a browser would run if a script named them.
      // Whether the site has such a file is asked where its files are known (scriptThere).
      const own = /^[./]/.test(src) && onThisSite(src);
      const fresh = !!own && /\.m?js$/i.test(own.pathname) && attrs.every(a => PLAIN_SCRIPT_ATTR.test(a.name.toLowerCase()));
      add(`script-src:${src}${rest}`, { fresh, ...(fresh && { script: src }) });
    } else {
      add(`script-inline${rest && `(${rest.trim()})`}:${text.trim()}`);
    }
  } else if (tag === 'style') {
    // Not script execution, but tracked so a NEW inline <style> can't smuggle a
    // CSS payload past a fragment check. In diff mode existing owner CSS is in
    // both versions, so real pages are unaffected.
    add('style:' + text.trim(), { fresh: true });   // page-level CSS in a new page is fine
  } else if (tag === 'link') {
    // The same CSS, kept on another site.
    if (LOADING_REL.test(get('rel') || '') && !onThisSite(get('href') || '')) add(`link:${get('rel')}:${get('href')}`, { fresh: true });
  } else if (tag === 'iframe' && !foreign && isEmbed(attrs)) {
    // A video player or a map at the address its own site gives for this (src/embeds.js): the one kind of frame anybody may add.
    // Its attributes are held to a list there; what is in them is still judged below, as on any tag.
  } else if (FRAMING_TAGS.has(tag)) {
    add(`tag:${tag}:${written(attrs.filter(a => !LOOKS_ATTR.test(a.name.toLowerCase()))).trim()}`, { base: tag === 'base' && get('href') != null && !onThisSite(get('href')) });
  } else if (FIELD_TAGS.has(tag)) {
    if (get('name')) add(`field:${tag}:${written(attrs.filter(a => FIELD_ATTR.test(a.name.toLowerCase()))).trim()}`, { again: true });
  } else if (ANIMATION_TAGS.has(tag)) {
    // SVG animation can rewrite another attribute (a link's href) after the
    // page loads, from values the URL check below never sees.
    add(`animate:${tag}:${written(attrs).trim()}`);
  } else if (tag === 'meta') {
    const equiv = String(get('http-equiv') || '').trim().toLowerCase();
    if (equiv === 'refresh') add(`meta-refresh:${get('content') || ''}`);
    // A page that says it is in another encoding is read as other characters than these.
    const charset = String(get('charset') ?? (equiv === 'content-type' && /charset\s*=\s*["']?([^\s;"']+)/i.exec(get('content') || '')?.[1] || '')).trim();
    if (charset && !/^utf-?8$/i.test(charset)) add(`charset:${charset}`);
  }
  for (const a of attrs) {
    const name = a.name.toLowerCase();
    if ((name === 'id' || name === 'name') && KILN_NAME.test(a.value.trim())) add('name:' + a.value.trim());
    if (name.startsWith('on')) add('on:' + name + '=' + a.value);
    else if (name === 'srcdoc' || name === 'formaction') add(name + ':' + a.value);
    else if (URL_ATTRS.test(name) && isDangerousUrl(a.value)) add('url:' + String(a.value).trim());
    // A picture's name stands in for the document's own property of that name
    // (`currentScript`), which is where scripts ask for their own address.
    else if (tag === 'img' && name === 'name') add('name:' + a.value, { again: true });
    else if (CODE_ATTR.test(name)) add('code:' + name + '=' + a.value, { again: true });
  }
  return out;
}

const TAG_START = /<[a-z]/gi;
const LONGEST_TAG = 8192;
const MOST_READ = 5e6;   // characters of one page read a second time, all its levels together; no real page comes near it
const EACH_TAG = 40;     // and what reading one tag costs beside its length, in characters
const MOST_LEVELS = 4;   // a <noscript> in a <textarea> in a …: how deep a page is followed
const LONGEST_PLACE = 20_000;   // and how long the way to a place inside <template>s may be written
/** Nobody's page: what is left of it is not read, and the write is refused. */
const UNREAD = { say: 'unread:too much markup in quotes, comments, scripts or one inside the other', never: true };

/** The start tag that begins at `at` in `text`, read as if nothing stood before it: { tagName, attrs, length }, or null when it never ends. */
function tagAt(text, at) {
  let tag = null;
  const skip = () => {};
  const tokenizer = new Tokenizer({ sourceCodeLocationInfo: true }, {
    onStartTag(t) { tag = t; tokenizer.pause(); },
    onEndTag: skip, onComment: skip, onDoctype: skip, onEof: skip, onCharacter: skip, onNullCharacter: skip, onWhitespaceCharacter: skip,
  });
  tokenizer.write(text.slice(at, at + LONGEST_TAG), true);
  if (tag) return { tagName: tag.tagName.toLowerCase(), attrs: tag.attrs, length: tag.location.endOffset };
  // Too long to be read here: it counts as a script, by how it begins.
  return at + LONGEST_TAG < text.length ? { tagName: 'script', attrs: [{ name: 'unread', value: text.slice(at, at + 500) }], length: LONGEST_TAG } : null;
}

/**
 * Where a browser ends the script or style that begins at `from`. In a script, "<!--" and then "<script" make the next
 * "</script>" part of the script's own text: what stands behind that one still runs.
 */
function codeEnds(text, name, from) {
  const marks = new RegExp(name === 'script' ? '<!--|-->|<(/?)script(?=[\\t\\n\\f\\r />])' : `<(/)${name}(?=[\\t\\n\\f\\r />])`, 'gi');
  marks.lastIndex = from + 1;
  let commented = false, inner = false;
  for (let m; (m = marks.exec(text));) {
    if (m[0] === '<!--') { if (!commented) { commented = true; marks.lastIndex = m.index + 2; } }   // "<!-->" opens and closes at once
    else if (m[0] === '-->') commented = inner = false;
    else if (m[1]) { if (!inner) return m.index; inner = false; }
    else if (commented) inner = true;
  }
  return text.length;
}

/**
 * The risk tokens of every start tag in `text`, wherever it stands: in a
 * comment, in a script, in a quoted value. `except` holds the places of tags
 * that are accounted for; `whole` takes a script's text with its tag.
 */
function tagsIn(text, { except = new Set(), whole = false, budget = { read: 0 } } = {}) {
  const tokens = [];
  for (const { index } of text.matchAll(TAG_START)) {
    if (except.has(index)) continue;
    const tag = tagAt(text, index);
    let end = index;
    if (whole && (tag?.tagName === 'script' || tag?.tagName === 'style')) {
      // In the text itself, never in a lower-case copy of it: there the letter İ is two characters, so every place
      // after one is off, and with a counted number of them a script added to the owner's was not seen. And it ends
      // where a browser ends it: </scriptx> is still the script's own text.
      end = codeEnds(text, tag.tagName, index);
    }
    budget.read += (tag ? tag.length : LONGEST_TAG) + end - index + EACH_TAG;
    if (budget.read > MOST_READ) { tokens.push(UNREAD); break; }
    if (tag) for (const t of risksOf(tag.tagName, tag.attrs, text.slice(index, end))) tokens.push({ ...t, where: 'unseen' });
  }
  return tokens;
}

/**
 * The risk tokens of a text that `read` (parse or parseFragment) makes a tree
 * of, each with `where` it stands when that is somewhere markup does not run
 * (a <template>, a <noscript>): the same markup brought out from there is
 * another thing. Tags in the text that the tree does not have come last.
 * `level` is how many raw-text elements this text stands in, and `budget` is
 * shared by all of a page's levels: reading each of them again from the start
 * would take a page of a few hundred kilobytes longer than the service has.
 */
function tokensOf(text, read, where = '', level = 0, budget = { read: 0 }) {
  const tokens = [];
  if (level) budget.read += text.length;
  if (level > MOST_LEVELS || budget.read > MOST_READ || where.length > LONGEST_PLACE) return [UNREAD];
  const seen = new Set();   // where in `text` the tags of the tree's elements begin
  const visit = (n, at) => {
    let inner = at;
    if (n.tagName) {
      const tag = n.tagName.toLowerCase();
      const attrs = n.attrs || [];
      const foreign = n.namespaceURI !== 'http://www.w3.org/1999/xhtml';
      const start = n.sourceCodeLocation?.startOffset;
      // One tag can make several elements when tags are closed out of order. It
      // counts once: the copies have no place of their own. (Nor has a <body>
      // nobody wrote, and that one takes the attributes of a later <body> tag.)
      if (start === undefined ? tag === 'html' || tag === 'body' : !seen.has(start)) {
        // The element's own text and no deeper: a browser runs that much of an SVG script.
        const own = (n.childNodes || []).filter(c => c.nodeName === '#text').map(c => c.value).join('');
        for (const t of risksOf(tag, attrs, own, foreign)) tokens.push({ ...t, where: at });
      }
      if (start !== undefined) seen.add(start);
      // The parser keeps these elements' contents as text, so markup inside
      // them is never seen above. But the editor reads a field's contents as
      // markup wherever it moves them (a resumed draft, a restored version),
      // so what they hold is checked as markup too.
      if (RAW_TEXT_TAGS.has(tag)) for (const t of tokensOf(textOf(n), parseFragment, `${at}<${tag}>`, level + 1, budget)) tokens.push(t);
      if (n.content) inner = `${at}<template${written(attrs)}>`;
      if (inner.length > LONGEST_PLACE) { tokens.push(UNREAD); return; }
    }
    for (const c of n.childNodes || []) visit(c, at);
    // Descend into <template> content too — a payload can hide there.
    if (n.content) visit(n.content, inner);
  };
  visit(read(text, { sourceCodeLocationInfo: true }), where);
  for (const t of tagsIn(text, { except: seen, budget })) tokens.push(t);
  return tokens;
}

/**
 * The ways a page is read. parse5 leaves out most of what stands inside a
 * <select>, and browsers no longer do: a page with one is read again with it
 * as an element that holds anything.
 */
const READINGS = [(html) => html, (html) => html.replace(/<(\/?)select(?=[\s/>])/gi, '<$1x-select')];
const readingsOf = (html) => READINGS.slice(0, /<select/i.test(html) ? 2 : 1);

/**
 * Pages this guard can vouch for: files a host serves as text/html, which a
 * browser parses the way parse5 does. `.xhtml` is deliberately NOT one of
 * them — it is served as XML, where `<x:script xmlns:x="…/xhtml">` is a real
 * script element that an HTML parser reads as an unknown tag. Editor sessions
 * and API tokens do not write XML documents at all (src/file-policy.js).
 */
export function isHtmlPath(p) {
  return /\.html?$/i.test(String(p || ''));
}

/**
 * Guard a full-document write. `oldHtml` is the current committed source (or
 * null/'' for a brand-new file). Returns the first offending token string, or
 * null if the write introduces nothing disallowed. `page: false` is for a content
 * file (Markdown, JSON), whose settings block is there to be edited; `has` says
 * which scripts the site has (scriptThere).
 */
export function checkDocumentWrite(oldHtml, newHtml, { has, page = true } = {}) {
  const isNew = oldHtml == null || oldHtml === '';
  return addedToPage(isNew ? '' : String(oldHtml), String(newHtml), isNew, { has, page });
}

/** Does this text name a script a brand-new page may only name when the site has it? Then the site's files are worth asking for. */
export const namesScripts = (html) => /<script/i.test(String(html || ''));

/**
 * Whether a script a new page names is a file the site has: `has(src)`, for checkDocumentWrite and checkNewPageWrite.
 * `files` are the repository's paths as they were before the write, `page` the new page's own. An address that names no
 * such file can still be answered by the host with something else, and an editor may have written that.
 * The site may lie in a folder of its repository, and a GitHub Pages site lies under the repository's name.
 */
export function scriptThere(files, page, repo = '') {
  const all = [...files], named = `${String(repo).split('/')[1] || ''}/`.toLowerCase();
  return (src) => {
    const at = scriptAt(src, page);
    const is = (path) => !!path && all.some(f => f === path || f.endsWith(`/${path}`));
    return is(at) || (named !== '/' && !!at && at.toLowerCase().startsWith(named) && is(at.slice(named.length)));
  };
}
/** The file an address names, seen from a page of the site: '../js/x.js' on blog/a.html is 'js/x.js'. '' when it names none. */
function scriptAt(src, page) {
  const folder = String(page).split('/').slice(0, -1).map(s => encodeURIComponent(s) + '/').join('');
  try { return decodeURIComponent(new URL(src, `https://site.invalid/${folder}`).pathname).replace(/^\/+/, ''); } catch { return ''; }
}
/**
 * The same question for a page made from another one of the site's (`from`: [{ path, html }]): a script that page names
 * counts too, whether or not the site still has the file. From another folder the same file is written another way.
 */
export function scriptThereOrIn(has, page, from) {
  const named = new Set();
  for (const f of from) walk(parse(String(f.html)), (n) => { const src = n.tagName === 'script' && n.attrs.find(a => a.name === 'src')?.value; if (src && onThisSite(src)) named.add(scriptAt(src, f.path)); });
  return (src) => has(src) || named.has(scriptAt(src, page));
}

// How a file that passes for UTF-8 is still read by a browser as UTF-16 (NUL) or
// ISO-2022-JP (ESC): as other characters than this guard is shown.
const OTHER_ENCODING = /[\0\x1b]/g;

/**
 * What a site's own build would run, or fill in, before any browser sees the page. An .html file can be the source of a
 * page: Eleventy, Jekyll and Hugo read `{{ … }}` and `{% … %}` in it, others `<% … %>`, PHP `<?php`, and Eleventy runs a
 * block at the top that opens with `---js` (settingsBlock). To a browser it is all text, so the reading below never sees it. On a site
 * that is plain files it does nothing, but this guard is not told which kind a site is: such a tag is let through only
 * where the page, or the template a new page is made from, already has the very same one.
 */
const BUILD_OPENER = /\{\{|\{%|<%|<\?(?:php\b|=)/gi;
const BUILD_CLOSER = { '{{': '}}', '{%': '%}', '<%': '%>', '<?': '?>' };
// The same characters in a plain page's own script or address, where no such language would read a tag: a block in a
// block of minified script, an address with `{%22`, a string or a pattern that holds `<%`.
const NOT_A_TAG = {
  '{{': /^(?:(?:let|var|const|function|class|throw|return)\s|(?:if|for|while|switch)\(|(?:try|do)\{)/,
  '{%': /^(?:\d|[A-F][0-9A-F])/,
  '<%': /^["'`\\)\]]/,
};
/**
 * The block at the very top of a file that a site's build reads as settings (front matter): `---`, `+++` or `{`, first in
 * the file. What follows on the first line may name a language to run it in, with any kind of space before it, and what is
 * inside may say where the page is written (`permalink: /x.js`) or by which engine it is built. So the block counts as a
 * whole: a page that has one keeps it letter for letter, and one that has none does not get one.
 */
export function settingsBlock(text) {
  const t = text.replace(/^\uFEFF/, ''), mark = /^(?:---|\+\+\+)/.exec(t)?.[0];
  if (mark) {
    const line = t.indexOf('\n'), end = line < 0 ? -1 : t.indexOf(`\n${mark}`, line);
    return end < 0 ? t : t.slice(0, end + 4);
  }
  if (t[0] === '{' && !/^\{[{%]/.test(t)) { const page = t.search(/\n\s*</); return page < 0 ? t : t.slice(0, page); }
  return '';
}
function buildTagsOf(html, page) {
  const text = String(html || ''), out = [], gone = new Set();   // gone: closers that do not come any more, looked for once
  BUILD_OPENER.lastIndex = 0;
  for (let m; (m = BUILD_OPENER.exec(text));) {
    const kind = m[0].slice(0, 2), from = m.index + m[0].length;
    const odd = NOT_A_TAG[kind]?.test(text.slice(from, from + 12));
    const at = odd || gone.has(kind) ? -1 : text.indexOf(BUILD_CLOSER[kind], from);
    if (at < 0 && !odd) gone.add(kind);
    // One that is never closed is not a tag to these languages, so it counts as its two characters: the text after it may
    // change, and closing it makes a new tag. PHP is the exception: it runs to the end of the file without a closer.
    const end = at >= 0 ? at + 2 : kind === '<?' ? text.length : from;
    out.push({ where: '', say: `build tag:${text.slice(m.index, end)}` });
    BUILD_OPENER.lastIndex = end;
  }
  const block = page ? settingsBlock(text) : '';
  if (block) out.push({ where: '', say: `code block:${block}` });
  return out;
}

/** A tag another build would fill in (`{{ … }}`, `{% … %}`) that a content file's new text holds and its old one does not, or null. */
export const addedBuildTag = (oldText, newText) => firstAdded(buildTagsOf(oldText, false), buildTagsOf(newText, false), false);

/** The first thing `newHtml` holds that `oldHtml` does not account for, in any way the page is read, or null. */
function addedToPage(oldHtml, newHtml, isNew, { has, page = true } = {}) {
  const odd = (html) => (html.match(OTHER_ENCODING) || []).length;
  if (odd(newHtml) > odd(oldHtml)) return 'encoding:control character';
  const built = firstAdded(buildTagsOf(oldHtml, page), buildTagsOf(newHtml, page), isNew);
  if (built != null) return built;
  for (const as of readingsOf(newHtml)) {
    const bad = firstAdded(oldHtml ? tokensOf(as(oldHtml), parse) : [], tokensOf(as(newHtml), parse), isNew, has);
    if (bad != null) return bad;
  }
  return null;
}

/**
 * The first token in `newTokens` that `oldTokens` does not account for, as a
 * text, or null. Counted: a token the old text has once covers one in the new
 * text, not two. `isNew` also lets through what any brand-new page may carry:
 * of scripts, those the site has (`has`), where its files are known.
 */
function firstAdded(oldTokens, newTokens, isNew, has) {
  const counts = new Map();
  const key = (t) => JSON.stringify([t.where, t.say]);
  for (const t of oldTokens) counts.set(key(t), (counts.get(key(t)) || 0) + 1);
  // With a <base>, a relative address can be on any site.
  const rebased = newTokens.some(t => t.base);
  for (const t of newTokens) {
    const c = counts.get(key(t));
    if (c > 0 && !t.again) counts.set(key(t), c - 1);
    if (c > 0 && !t.never) continue;
    // Token not present in the current version.
    if (isNew && t.fresh && !(rebased && t.say.startsWith('script')) && (!t.script || !has || has(t.script))) continue;
    return t.say.slice(0, 500);
  }
  return null;
}

// The files "New post or page" copies a new page from (src/editor/main.js).
const TEMPLATE_FILES = ['_templates/page.html', '_templates/post.html'];

/**
 * Where the templates a new file at `path` could have been made from are
 * kept: the `_templates` folder at the top of the repository and in each
 * folder above the file (a site may live in a folder of its repository, and
 * the worker is not told which). Every one of these is a page like any other
 * to this guard, so an editor can never have put a script in one.
 */
export function templatePathsFor(path) {
  const dirs = String(path || '').replace(/^\/+/, '').split('/').slice(0, -1);
  const out = [];
  for (let i = 0; i <= dirs.length; i++) {
    const folder = dirs.slice(0, i).join('/');
    for (const f of TEMPLATE_FILES) out.push(folder ? `${folder}/${f}` : f);
  }
  return out;
}

/**
 * Guard a brand-new page that may have been made from one of the site's page
 * templates. `templates` holds the text of each template as the branch being
 * written to has it. The page passes if it passes as any new file does, or if
 * ONE template accounts for everything else in it: the same script, word for
 * word, as many times as that template has it. Two templates are never added
 * together, so a page cannot carry a script twice because two templates each
 * have it once. Returns the first offending token, or null.
 */
export function checkNewPageWrite(newHtml, templates = [], { has } = {}) {
  const page = String(newHtml);
  const bad = addedToPage('', page, true, { has });
  if (bad == null) return null;
  // What is named when the page is refused: the first thing the first
  // template does not account for (the script that was added, not the
  // template's own), or with no template the first thing no new file may hold.
  let beyondTemplate = null;
  for (const t of templates || []) {
    if (t == null || t === '') continue;
    const extra = addedToPage(String(t), page, true, { has });
    if (extra == null) return null;
    if (beyondTemplate == null) beyondTemplate = extra;
  }
  return beyondTemplate ?? bad;
}

/**
 * The page a commit says its new pages were made from: the path on the line
 * "Made from about/index.html" that ends the message of "New post or page" on
 * a site with no templates (src/editor/new-from-site.js). '' when it names
 * none. The name is a claim and nothing more: the caller reads that page from
 * the commit this one sits on, and only when the person may edit it. Someone
 * who may edit a page can already change every word around its scripts, so a
 * new page with that page's scripts gives them nothing they did not have.
 */
export function madeFrom(message) {
  const m = /\n\nMade from ([^\r\n]{1,500})\s*$/.exec(String(message || ''));
  const path = m ? m[1].trim() : '';
  return isHtmlPath(path) && !/(?:^|\/)\.{0,2}(?:\/|$)/.test(path) ? path : '';
}

/**
 * Guard a change to a text that may already hold markup (a Markdown body, a
 * Markdown field): the new text may carry the executable markup the current
 * one has (an embed the owner put there survives an edit to another
 * paragraph), and nothing more. Every tag counts wherever it stands, because
 * Markdown and HTML disagree about what is a comment and what is text.
 * Returns the first new token, or null.
 */
export function checkFragmentWrite(oldFragment, newFragment) {
  const tokens = (text) => tagsIn(String(text ?? ''), { whole: true });
  return firstAdded(tokens(oldFragment), tokens(newFragment), false);
}

/** Guard a fragment (a field's innerHTML). Any executable markup is rejected. */
export function checkFragment(fragmentHtml) {
  const text = String(fragmentHtml);
  // A fragment may carry inline styles legitimately (image resize writes them as
  // an attribute, not a <style> tag); only flag genuinely executable tokens.
  const bad = tokensOf(text, parseFragment).find(t => !t.say.startsWith('style:'));
  return bad ? bad.say.slice(0, 500) : leftOpen(text);
}

/**
 * The same for a part that holds `held` on the page now: a film's frame, a
 * form or a drawing of the site's own may stand in the new words as often as
 * it stands there, and nothing else that runs may.
 */
export function checkFragmentOver(held, fragmentHtml) {
  const text = String(fragmentHtml);
  return firstAdded(tokensOf(String(held), parseFragment), tokensOf(text, parseFragment).filter(t => !t.say.startsWith('style:')), false) || leftOpen(text);
}

function leftOpen(text) {
  // A tag, a quote or a comment left open would take in the page that follows it.
  // So would a <template>: what comes after it would be its contents, which no page shows.
  const comesOut = (n) => (n.tagName && n.sourceCodeLocation?.startOffset === text.length) || (n.childNodes || []).some(comesOut);
  return comesOut(parseFragment(text + '<kiln-end>', { sourceCodeLocationInfo: true })) ? null : 'unfinished:' + text.slice(-80);
}
