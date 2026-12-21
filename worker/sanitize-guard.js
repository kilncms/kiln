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
 * a relative-src external <script> (a reference to an owner-committed file — and
 * editors cannot commit .js/.mjs/etc, those are sensitive paths). Everything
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
 */

import { parse, parseFragment } from 'parse5';

const FRAMING_TAGS = new Set(['iframe', 'object', 'embed', 'form', 'base', 'frame', 'frameset']);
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
  return /^javascript:|^vbscript:|^data:text\/html|^data:image\/svg/.test(s);
}

/** Collect normalized "risk tokens" from a parse5 node tree. */
function collect(root) {
  const tokens = [];
  walk(root, (n) => {
    if (!n.tagName) return;
    const tag = n.tagName.toLowerCase();
    const attrs = n.attrs || [];
    if (tag === 'script') {
      const src = attrs.find(a => a.name.toLowerCase() === 'src')?.value;
      if (src != null && String(src).trim() !== '') tokens.push('script-src:' + String(src).trim());
      else tokens.push('script-inline:' + textOf(n).trim());
    } else if (tag === 'style') {
      // Not script execution, but tracked so a NEW inline <style> can't smuggle a
      // CSS payload past a fragment check. In diff mode existing owner CSS is in
      // both versions, so real pages are unaffected.
      tokens.push('style:' + textOf(n).trim());
    } else if (FRAMING_TAGS.has(tag)) {
      const key = attrs.find(a => /^(src|srcdoc|action|data|href)$/i.test(a.name))?.value || '';
      tokens.push('tag:' + tag + ':' + key);
    } else if (RAW_TEXT_TAGS.has(tag)) {
      // The parser keeps these elements' contents as text, so markup inside
      // them is never seen above. But the editor reads a field's contents as
      // markup wherever it moves them (a resumed draft, a restored version),
      // so what they hold is checked as markup too.
      tokens.push(...collect(parseFragment(textOf(n))));
    } else if (ANIMATION_TAGS.has(tag)) {
      // SVG animation can rewrite another attribute (a link's href) after the
      // page loads, from values the URL check below never sees.
      const target = attrs.find(a => a.name.toLowerCase() === 'attributename')?.value || '';
      tokens.push('animate:' + tag + ':' + target);
    }
    for (const a of attrs) {
      const name = a.name.toLowerCase();
      if (/^on[a-z]/.test(name)) tokens.push('on:' + name + '=' + a.value);
      else if (name === 'srcdoc') tokens.push('srcdoc:' + a.value);
      else if (name === 'http-equiv' && String(a.value).toLowerCase() === 'refresh') tokens.push('meta-refresh');
      else if (URL_ATTRS.test(name) && isDangerousUrl(a.value)) tokens.push('url:' + String(a.value).trim());
    }
  });
  return tokens;
}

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
 * null if the write introduces nothing disallowed.
 */
export function checkDocumentWrite(oldHtml, newHtml) {
  const isNew = oldHtml == null || oldHtml === '';
  const oldTokens = isNew ? [] : collect(parse(String(oldHtml)));
  return firstAdded(oldTokens, collect(parse(String(newHtml))), isNew);
}

/**
 * The first token in `newTokens` that `oldTokens` does not account for, or
 * null. Counted: a token the old text has once covers one in the new text,
 * not two. `isNew` also lets through what any brand-new page may carry.
 */
function firstAdded(oldTokens, newTokens, isNew) {
  const counts = new Map();
  for (const t of oldTokens) counts.set(t, (counts.get(t) || 0) + 1);
  for (const t of newTokens) {
    const c = counts.get(t) || 0;
    if (c > 0) { counts.set(t, c - 1); continue; }
    // Token not present in the current version.
    if (isNew && t.startsWith('script-src:')) {
      const src = t.slice('script-src:'.length);
      // Relative, same-origin script include → a reference to an owner file
      // (editors can't commit script files). Absolute or //protocol-relative
      // src could point at an attacker origin — reject.
      if (/^[./]/.test(src) && !/^\/\//.test(src)) continue;
    }
    if (isNew && t.startsWith('style:')) continue; // page-level CSS in a new page is fine
    return t;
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
export function checkNewPageWrite(newHtml, templates = []) {
  const newTokens = collect(parse(String(newHtml)));
  const bad = firstAdded([], newTokens, true);
  if (bad == null) return null;
  // What is named when the page is refused: the first thing the first
  // template does not account for (the script that was added, not the
  // template's own), or with no template the first thing no new file may hold.
  let beyondTemplate = null;
  for (const t of templates || []) {
    if (t == null || t === '') continue;
    const extra = firstAdded(collect(parse(String(t))), newTokens, true);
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
 * paragraph), and nothing more. Returns the first new token, or null.
 */
export function checkFragmentWrite(oldFragment, newFragment) {
  const counts = new Map();
  for (const t of collect(parseFragment(String(oldFragment ?? '')))) counts.set(t, (counts.get(t) || 0) + 1);
  for (const t of collect(parseFragment(String(newFragment ?? '')))) {
    const c = counts.get(t) || 0;
    if (c > 0) { counts.set(t, c - 1); continue; }
    return t;
  }
  return null;
}

/** Guard a fragment (a field's innerHTML). Any executable markup is rejected. */
export function checkFragment(fragmentHtml) {
  const tokens = collect(parseFragment(String(fragmentHtml)));
  // A fragment may carry inline styles legitimately (image resize writes them as
  // an attribute, not a <style> tag); only flag genuinely executable tokens.
  const bad = tokens.find(t => !t.startsWith('style:'));
  return bad || null;
}
