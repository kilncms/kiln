/**
 * Is a published change on the site yet, when the site is an app?
 *
 * The page of a site drawn in the browser holds no words: they are in the
 * script the build wrote, under a name that changes with what is in it. So
 * the page is asked again. Where its HTML holds the edited part (an app drawn
 * on a server), the part itself says whether it is live. Where it does not,
 * the HTML has to name other scripts than this page was loaded with, and
 * those have to hold the new words, more often than the ones they replace.
 * The parts of an app that are loaded later are scripts named inside scripts,
 * and are followed.
 *
 * And why it is not on the site: Lovable's and Bolt's own hosting take a
 * change from GitHub and show it only once somebody presses Publish there.
 * No build reports back from them, so waiting would say "rebuilding" for
 * ever (appStanding, appSays).
 *
 * Pure: the caller fetches (test/react-live.test.js).
 */
import { parse } from 'parse5';
import { SOURCE_ATTR, parseSourceRef } from '../adapters/pointer.js';
import { ATTRS_ATTR, attrsRefs } from '../adapters/app-address.js';
import { PIECES_ATTR, INSIDE_ATTR, piecesRef } from './react-page.js';
import { kindOfPlace, isShown, isFromBefore } from './react-attrs.js';

// ─── Words in a script ───────────────────────────────────────────────────────

/** A script's text with its escapes undone, however often it was written inside a string, and no backslash left. */
export function plainScript(text) {
  const chr = (hex, whole) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return whole; } };
  return String(text)
    .replace(/\\+u\{([0-9a-fA-F]{1,6})\}/g, (m, h) => chr(h, m))
    .replace(/\\+u([0-9a-fA-F]{4})/g, (m, h) => chr(h, m))
    .replace(/\\+x([0-9a-fA-F]{2})/g, (m, h) => chr(h, m))
    .replace(/\\+n/g, '\n').replace(/\\+r/g, '\r').replace(/\\+t/g, '\t')
    .replace(/\\+/g, '');
}

/** How often `words` stand in a script (already plain) as a whole string of their own. */
export function countWords(plain, words) {
  const want = plainScript(JSON.stringify(String(words)).slice(1, -1));
  if (!want) return 0;
  let n = 0;
  for (let i = plain.indexOf(want); i !== -1; i = plain.indexOf(want, i + 1)) {
    if (/["'`]/.test(plain[i - 1] || '') && /["'`]/.test(plain[i + want.length] || '')) n++;
  }
  return n;
}

// ─── Scripts of a page, and scripts named in scripts ─────────────────────────

const isScript = (url) => /\.m?js$/i.test(url.pathname);

function sameSite(name, base) {
  let u;
  try { u = new URL(name, base); } catch { return null; }
  if (u.origin !== new URL(base).origin || !isScript(u) || /\/kiln(-[a-z]+)?(\.min)?\.js$/.test(u.pathname)) return null;
  return u.origin + u.pathname;
}

/** The JSON value that begins at `i`, or undefined. */
function jsonAt(text, i) {
  if (!/["[{]/.test(text[i])) { try { return JSON.parse(/^[^,\]}\s]*/.exec(text.slice(i, i + 40))[0]); } catch { return undefined; } }
  let depth = 0, k = i;
  for (; k < text.length; k++) {
    if (text[k] === '"') { for (k++; k < text.length && text[k] !== '"'; k++) if (text[k] === '\\') k++; } else if (text[k] === '[' || text[k] === '{') depth++; else if (text[k] === ']' || text[k] === '}') depth--;
    if (depth <= 0) break;
  }
  try { return JSON.parse(text.slice(i, k + 1)); } catch { return undefined; }
}

/** The rows of a Next.js page's data that are one long text: Map(name → text). A row ends with its line, one of these after its bytes. */
function longTexts(all) {
  const out = new Map(), bytes = new TextEncoder(), row = /([0-9a-f]*):(?:T([0-9a-f]+),)?/y;
  for (let i = 0; i < all.length;) {
    row.lastIndex = i;
    const m = row.exec(all);
    if (m?.[2]) {
      const from = row.lastIndex, n = parseInt(m[2], 16);
      const { read } = bytes.encodeInto(all.slice(from, from + n), new Uint8Array(n));
      out.set(m[1], all.slice(from, from + read));
      i = from + read;
    } else { const end = all.indexOf('\n', i); i = end === -1 ? all.length : end + 1; }
  }
  return out;
}

/**
 * What a Next.js page says in its own data of marked words, pictures and links that are not in its HTML, such as those
 * of an answer that is shut: [[ref, words]]. The data is what the server drew, in pieces that may end anywhere: `self.__next_f.push([1,"…"])`.
 */
function inFlight(pushed) {
  const out = [], all = pushed.map((t) => {
    const m = /^\s*(?:\(?self\.__next_f\s*=\s*self\.__next_f\s*\|\|\s*\[\]\)?|self\.__next_f)\.push\((\[[\s\S]*\])\)\s*;?\s*$/.exec(t);
    try { const a = m && JSON.parse(m[1]); return a && a[0] === 1 && typeof a[1] === 'string' ? a[1] : ''; } catch { return ''; }
  }).join('');
  // A text that begins with a dollar sign has a second one there; with one alone it stands for something else: a long
  // text, for one, has a row of its own (`7:T44c,` and as many bytes), and `$7` where it belongs.
  let long = null;
  const said = (c) => {
    if (typeof c === 'number') return String(c);
    if (typeof c !== 'string') return null;
    if (/^\$[0-9a-f]+$/.test(c)) return (long ||= longTexts(all)).get(c.slice(1)) ?? null;
    return /^\$(?!\$)/.test(c) ? null : c.replace(/^\$\$/, '$');
  };
  const mark = new RegExp(`"(${SOURCE_ATTR}|${INSIDE_ATTR}|${PIECES_ATTR})":("(?:[^"\\\\]|\\\\.)*"),"children":`, 'g');
  for (let m; (m = mark.exec(all));) {
    const children = jsonAt(all, mark.lastIndex), ref = JSON.parse(m[2]), some = m[1] === PIECES_ATTR ? piecesRef(ref) : null;
    if (some) some.at.forEach((n, i) => { const w = said([].concat(children)[n]); if (w !== null) out.push([`${some.ref}/${i}`, w]); });
    else if (m[1] !== PIECES_ATTR) { const w = said(children); if (w !== null) out.push([ref, w]); }
  }
  const marks = new RegExp(`"${ATTRS_ATTR}":("(?:[^"\\\\]|\\\\.)*")`, 'g');
  for (let m; (m = marks.exec(all));) {
    const at = openedAt(all, m.index), props = at === -1 ? null : jsonAt(all, at);
    if (!props || typeof props !== 'object') continue;
    for (const { name, ref } of attrsRefs(JSON.parse(m[1])) || []) { const w = said(props[name === 'page' ? 'href' : name]); if (w !== null) out.push([ref, w]); }
  }
  return out;
}

/** Where the object begins that the key at `i` stands in, or -1. What is in quotes is passed over. */
function openedAt(text, i) {
  const escaped = (k) => { let n = 0; while (text[k - 1 - n] === '\\') n++; return n % 2 === 1; };
  for (let k = i - 1, depth = 0; k >= 0 && text[k] !== '\n'; k--) {
    if (text[k] === '"') { do k--; while (k >= 0 && (text[k] !== '"' || escaped(k))); } else if (/[}\]]/.test(text[k])) depth++; else if (/[{[]/.test(text[k])) { if (!depth) return text[k] === '{' ? k : -1; depth--; }
  }
  return -1;
}

/** What a page's HTML says: { parts: Map(ref → [words, or the address of a picture or a link]), scripts: [address] }. Words that are not shown yet are not in it. */
export function readAppPage(html, address) {
  const parts = new Map();
  const scripts = new Set();
  const pushed = [];
  const words = (n) => (n.nodeName === '#text' ? n.value : n.nodeName === 'svg' ? '' : (n.childNodes || []).map(words).join(''));   // an icon's title is not the text
  const walk = (n) => {
    const attrs = Object.fromEntries((n.attrs || []).map(a => [a.name, a.value]));
    const one = attrs[SOURCE_ATTR] || attrs[INSIDE_ATTR];
    if (one && words(n).trim()) parts.set(one, [...(parts.get(one) || []), words(n)]);      // a part that is shut is there without its words
    if (n.nodeName === 'script' && !attrs.src && words(n).includes('__next_f')) pushed.push(words(n));
    // Words with tags or code beside them: any of the element's own texts may be the part that is asked for.
    const some = piecesRef(attrs[PIECES_ATTR]);
    if (some) {
      const own = (n.childNodes || []).filter(c => c.nodeName === '#text').map(c => c.value);
      some.at.forEach((_, i) => parts.set(`${some.ref}/${i}`, [...(parts.get(`${some.ref}/${i}`) || []), ...own]));
    }
    for (const { name, ref } of attrsRefs(attrs[ATTRS_ATTR]) || []) parts.set(ref, [...(parts.get(ref) || []), attrs[name === 'page' ? 'href' : name] ?? '']);
    const name = n.nodeName === 'script' ? attrs.src
      : n.nodeName === 'link' && (/\bmodulepreload\b/i.test(attrs.rel || '') || attrs.as === 'script') ? attrs.href : null;
    const at = name ? sameSite(name, address) : null;
    if (at) scripts.add(at);
    for (const c of n.childNodes || []) walk(c);
    if (n.content) walk(n.content);
  };
  walk(parse(String(html)));
  const shown = new Set(parts.keys());
  if (pushed.length) for (const [ref, w] of inFlight(pushed)) if (!shown.has(ref)) parts.set(ref, [...(parts.get(ref) || []), w]);
  return { parts, scripts: [...scripts] };
}

/** The scripts a script names, as addresses of this site. */
export function scriptsNamedIn(text, address) {
  const out = new Set();
  const re = /["'`]((?:\.{0,2}\/)?[\w@~+()[\]$./-]*[\w)\]-]\.m?js)["'`]/g;
  let m;
  while ((m = re.exec(text)) && out.size < 400) {
    let name = m[1];
    // "assets/About-x.js": from the top of the app, which is where this script's own folder of that name is.
    if (!/^(?:\.{0,2}\/)/.test(name)) {
      const folder = `/${name.split('/')[0]}/`;
      const here = new URL(address).pathname;
      const at = name.includes('/') ? here.indexOf(folder) : -1;
      name = at === -1 ? (name.includes('/') ? `/${name}` : `./${name}`) : `${here.slice(0, at)}/${name}`;
    }
    const u = sameSite(name, address);
    if (u) out.add(u);
  }
  return [...out];
}

export const SCRIPTS_MAX = 40;

/**
 * Every script reached from `first`: Map(address → plain text). `get(address)`
 * gives a script's text, or null when it is not there. `skip`: addresses not
 * read again (they are known, and their name says what is in them).
 */
export async function readScripts(first, get, { skip = new Set(), max = SCRIPTS_MAX } = {}) {
  const out = new Map();
  const seen = new Set(first);
  let todo = [...first];
  while (todo.length && out.size < max) {
    const now = todo.filter(u => !skip.has(u)).slice(0, max - out.size);
    todo = [];
    for (const address of now) {   // one after another: this is a page somebody is working on
      let text = null;
      try { text = await get(address); } catch { text = null; }
      if (typeof text !== 'string' || /^\s*</.test(text)) continue;   // a page sent in place of a script that is gone
      out.set(address, plainScript(text));
      for (const u of scriptsNamedIn(text, address)) if (!seen.has(u)) { seen.add(u); todo.push(u); }
    }
  }
  return out;
}

/** A name that changes with what is in it: index-B3x9_aQz.js, 4bd1b696-52a5b2.js. */
const namedByContent = (address) => /[.-][A-Za-z0-9_-]{6,}\.m?js$/.test(address);

// ─── Live, or not yet ────────────────────────────────────────────────────────

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * One look at the site.
 *
 *   edits     [{ ref, value, was, page, drawn }] as published; none: any new build will do. `drawn`: what the page
 *             made of a picture's or a link's address before (react-attrs.js asDrawn)
 *   here      the address of the page that is open
 *   getPage   async (address) => its HTML, or null
 *   getScript async (address) => its text, or null
 *   before    Map(address → plain text): the scripts this page was loaded with (readScripts)
 *
 * Returns true when the edits are on the site, false while one is not, and
 * 'over' when the site shows other words again by now: somebody has published
 * there since, and there is nothing left to wait for.
 */
export async function lookLive({ edits, here, getPage, getScript, before }) {
  const pages = [...new Set((edits.length ? edits : [{}]).map(e => new URL(e.page || here, here).href))].slice(0, 3);
  const parts = new Map();
  const scripts = new Set();
  let answered = false;
  for (const address of pages) {
    let html = null;
    try { html = await getPage(address); } catch { html = null; }
    if (typeof html !== 'string') continue;
    answered = true;
    const p = readAppPage(html, address);
    for (const [ref, words] of p.parts) parts.set(ref, [...(parts.get(ref) || []), ...words]);
    p.scripts.forEach(s => scripts.add(s));
  }
  if (!answered) return false;
  const inScript = [];
  const seen = [];
  for (const e of edits) {
    if (!parts.has(e.ref)) { inScript.push(e); continue; }
    const kind = kindOfPlace(parseSourceRef(e.ref));
    if (kind) {
      const there = parts.get(e.ref);
      if (there.some(s => isShown(kind, e.value, s, e))) seen.push(true);
      else if (!there.some(s => isFromBefore(kind, s, e))) seen.push('over');
      else return false;
      continue;
    }
    const shown = parts.get(e.ref).map(flat);
    if (shown.includes(flat(e.value))) seen.push(true);
    else if (e.was !== undefined && !shown.includes(flat(e.was))) seen.push('over');
    else return false;
  }
  const verdict = () => (seen.includes(true) ? true : 'over');
  if (edits.length && !inScript.length) return verdict();
  const known = new Set([...before.keys()].filter(namedByContent));
  const now = await readScripts([...scripts], getScript, { skip: known });
  // A script under the same name and with the same text is no news.
  for (const [address, text] of now) if (before.get(address) === text) now.delete(address);
  if (!now.size) return false;
  if (!edits.length) return true;
  // What the new scripts stand in the place of: those of before that nobody names any more, or that changed.
  const named = new Set([...scripts, ...now.keys()]);
  const gone = [...before].filter(([address]) => !named.has(address) || now.has(address)).map(([, text]) => text);
  const count = (texts, words) => texts.reduce((n, t) => n + countWords(t, words), 0);
  const texts = [...now.values()];
  // Two links that changed places: each address stands there as often as before, so the other edits say it, or the new build does.
  const by = (words) => inScript.filter(e => e.value === words).length - inScript.filter(e => e.was === words).length;
  const told = inScript.filter(e => !kindOfPlace(parseSourceRef(e.ref)) || by(e.value) > 0 || (e.value === '' && by(e.was) < 0));
  if (!told.length) return true;
  for (const e of told) {
    const left = count(texts, e.was ?? '');
    const fewer = left < count(gone, e.was ?? '');
    const n = count(texts, e.value);
    if (flat(e.value) === '' ? fewer : n > count(gone, e.value) || (n > 0 && fewer)) seen.push(true);
    else if (fewer && !left && !n) seen.push('over');
    else return false;
  }
  return verdict();
}

/**
 * The scripts the site is made of now, as `before` for the next publish from this tab. The scripts the tab was loaded
 * with are no longer what stands on the site: compared with them, words changed back to what they were would never be
 * found new. Null when the site did not answer with an app's page.
 */
export async function scriptsNow(address, { getPage, getScript }) {
  let html = null;
  try { html = await getPage(address); } catch { html = null; }
  if (typeof html !== 'string') return null;
  // A name that changes with what is in it may come from the browser's own copy; any other is asked for anew.
  const now = await readScripts(readAppPage(html, address).scripts, (u) => getScript(u, namedByContent(u) ? 'default' : 'no-store'));
  return now.size ? now : null;
}

/**
 * The words a reference is known by, from what React draws in its elements
 * now: undefined while each of them is drawn empty. The panel of a tab that is
 * not open is (Radix), and "" was never what the file says: an edit sent with
 * it as the words from before would be refused.
 */
export const firstWords = (shown) => shown.find(words => words !== '');

/**
 * What was published from this browser and the running app may not hold yet,
 * kept in `saved`: Map(ref → { was: [words], value }). `was` holds every text
 * the app may still show until it is built again: of several publishes some
 * may be built and the last not.
 */
export function keepWords(saved, ref, was, value) {
  const had = saved.get(ref)?.was || [];
  saved.set(ref, { was: was === undefined || had.includes(was) ? had : [...had, was], value });
}
export function keepSaved(saved, files) {
  for (const f of files) for (const r of f.refs || []) keepWords(saved, r.ref, r.drawn ?? r.was, r.value);   // a picture or a link is known by what the page made of it
}

/** The words a text stands at when its element is first seen: what was published, where the app still draws words from before. */
export const standsAt = (saved, drawn) => (saved?.was.includes(drawn) ? saved.value : drawn);

/**
 * An earlier visit's publish, judged by what the running app itself draws:
 * `drawn(ref)` is what it was built with for a reference, or undefined when
 * that text has not been on this page. 'waiting', 'live', 'over', or null
 * while nothing of it has been seen.
 */
export function savedStands(rec, drawn) {
  let found = null;
  for (const f of rec?.files || []) for (const r of f.refs || []) {
    const now = drawn(r.ref);
    if (now === undefined) continue;
    const kind = kindOfPlace(parseSourceRef(r.ref));
    if (kind) {
      const there = isShown(kind, r.value, now, r);
      if (!there && isFromBefore(kind, now, r)) return 'waiting';
      found = found === 'live' || there ? 'live' : 'over';
      continue;
    }
    if (flat(now) === flat(r.was) && flat(r.value) !== flat(r.was)) return 'waiting';
    found = found === 'live' || flat(now) === flat(r.value) ? 'live' : 'over';
  }
  return found;
}

// ─── What to say while it is not ─────────────────────────────────────────────

/** The maker whose own hosting this address is: a change shows there only after Publish is pressed. */
export function ownHosting(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (/(^|\.)(lovable\.app|lovableproject\.com)$/.test(h)) return 'Lovable';
  if (/(^|\.)(bolt\.host|bolt\.new)$/.test(h)) return 'Bolt';
  return null;
}

/** A host that builds from GitHub has said something by then. */
export const NO_WORD_MS = 3 * 60 * 1000;
/** The same where the site's settings name Lovable or Bolt: a host that builds from GitHub, taken since, has spoken by then. */
export const HINT_MS = 25 * 1000;
/** A build that was announced is done by then. */
export const SLOW_MS = 10 * 60 * 1000;
/** How long the site is asked, and how long a publish is remembered in this browser. */
export const APP_WATCH_MS = 45 * 60 * 1000;
export const APP_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Where a published change stands: 'live', 'failed', 'building', 'press' (it
 * waits for Publish at the maker's), 'unseen' (its host says it is done, and
 * the site does not show it), 'slow'.
 *   maker   Lovable or Bolt, when this address is theirs
 *   hint    the same, when only the site's settings say so (`publishIn`)
 *   signal  what the host told GitHub: null nothing, else 'building', 'published' or 'failed'
 */
export function appStanding({ live = false, signal = null, elapsed = 0, maker = null, hint = null } = {}) {
  if (live) return 'live';
  if (signal === 'failed') return 'failed';
  if (maker) return 'press';
  if (!signal) return elapsed >= (hint ? HINT_MS : NO_WORD_MS) ? 'press' : 'building';
  if (elapsed < SLOW_MS) return 'building';
  return signal === 'published' ? 'unseen' : 'slow';
}

/** The status line for 'press' and 'unseen'. `owner`: this person can open Lovable or Bolt. */
export function appSays(standing, { maker = null, owner = false } = {}) {
  if (standing === 'unseen') return 'Saved. The site’s host says it is done, but the site is not showing the change yet. Reload this page in a few minutes to see it.';
  if (standing !== 'press') return '';
  if (maker) return owner ? `Saved. Press Publish in ${maker} to put it on your site.` : `Saved. It shows on the site once the site’s owner presses Publish in ${maker}.`;
  return owner ? 'Saved, but your site is not showing it yet. If you publish the site from Lovable or Bolt, press Publish there now.'
    : 'Saved, but the site is not showing it yet. If it is published from Lovable or Bolt, ask the site’s owner to press Publish there.';
}

/** How long to wait before the next look. */
export function nextLook(elapsed, standing) {
  if (standing === 'press') return elapsed < SLOW_MS ? 10000 : 30000;
  return elapsed < 60000 ? 5000 : elapsed < SLOW_MS ? 10000 : 30000;
}
