/**
 * Changing the last part of a page's address.
 *
 * It is one change of the site: the page's file gets its new name, every link
 * to it follows, the sitemap names the new address, and the old one leads on.
 * All of it goes or none.
 *
 * The old address: a line in `_redirects` where the site's host reads that
 * file (forwarding.js), and a small page that leads on everywhere else, which
 * works on any host. Which of the two is told by the host itself, not by the
 * file alone: a site may have brought a `_redirects` along to a host that does
 * not read it, and a page that is gone there would be gone for good.
 *
 * No address that ever worked stops working. What led to the page before leads
 * to its new address, without a stop in between; and when an address is taken
 * back (a became b, now b becomes a again), a is the page and b leads to it.
 *
 * Links keep the way they are written: only the last part of the address is
 * swapped, so /about, about.html, ../about/#team and https://site/about.html
 * each stay what they were. The rest of a file stays byte for byte.
 *
 * Not carried along: links that a script writes, a feed, and robots.txt.
 *
 * What people left on the page (comments, suggestions, scheduled changes, who
 * may edit it) is kept by the service, which moves it (worker/page-moved.js).
 *
 * Pure of the page, and tested in node (test/move-page.test.js).
 */
import { parse } from 'parse5';
import { getFile, commitFilesOn, HeadMoved, patient } from '../github.js';
import { placeOf, withLast } from '../place.js';
import { movedInSitemap } from '../sitemap.js';
import { lookAtSite, hrefOf, isOwnPage, isTaken, wasMade } from './new-from-site.js';
import { attrOf, cut, isEl, relativeTo, walk, pageAtNewAddress } from './page-from-page.js';
import { FORWARDS_FILE, addressesOf, forwardingPage, leadsAway, readsForwards, otherHost, withMoved } from './forwarding.js';
import { sitemapFiles, saysOfItself } from './site-map.js';
import { MENU_PAGES_MAX } from './menu-save.js';
import { plainAddress } from './page-address.js';
import { movedMessage } from './older-versions.js';

const TRIES = 3;
const AT_ONCE = 6;
const BOM = '\ufeff';
const later = (ms) => new Promise(r => setTimeout(r, ms));
const isHtml = (rel) => /\.html?$/i.test(rel);
const isIndex = (rel) => /(?:^|\/)index\.html?$/i.test(rel);
const placeAt = (rel) => placeOf(hrefOf(rel), 'index.html');
const lastOf = (place) => place.split('/').pop();
const folder = (root) => { const r = String(root || '').replace(/^\/+|\/+$/g, ''); return r ? `${r}/` : ''; };
const readable = (gh, repo, path, sha) => getFile(gh, repo, path, sha).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });
const said = (words) => Object.assign(new Error(words), { kilnFriendly: words });

/** The page's address in three pieces: { before: '/blog/', last: 'one', after: '.html' }. */
export function addressParts(rel) {
  const href = hrefOf(rel), last = encodeURIComponent(lastOf(placeAt(rel))), at = href.lastIndexOf(last);
  return { before: href.slice(0, at), last: lastOf(placeAt(rel)), after: href.slice(at + last.length) };
}
/** The file of the page at `rel` once the last part of its address is `last`: about/index.html → our-story/index.html. */
export function fileAtNew(rel, last) {
  const segs = String(rel).split('/'), i = isIndex(rel) ? segs.length - 2 : segs.length - 1;
  segs[i] = isIndex(rel) ? last : `${last}${/\.html?$/i.exec(rel)[0]}`;
  return segs.join('/');
}

// Names a site's own workings use, or that search engines and hosts give a meaning to (isTaken and isOwnPage know the rest).
const RESERVED = new Set(['index', 'members', 'members-login', 'kiln', 'functions', 'assets', 'cdn-cgi', '404', '500', 'feed']);

/** May this page's address be changed at all? The reason why not, or ''. `files` and `templates` as lookAtSite answers them, when the site has been read. */
export function staysWhere(rel, { files = null, templates = false } = {}) {
  if (!isHtml(rel) || !placeAt(rel)) return 'This is the home page, so its address stays as it is.';
  if (!isOwnPage(rel)) return 'The site itself needs this page at its address, so it stays as it is.';
  if (templates && rel === 'blog/index.html') return 'New posts are listed on this page, so its address stays as it is.';
  const place = placeAt(rel);
  if (files && [...files.keys()].some(f => f !== rel && isHtml(f) && placeAt(f) === place)) return 'Another page answers at this address too, so it stays as it is.';
  return '';
}
/** Why the page at `rel` cannot get the address of `to`, or ''. `rules` is the site's `_redirects`; `leadsHere` says that `to` holds a small page that leads to this one. */
function whyNot(rel, to, { site, rules, leadsHere }) {
  const stays = staysWhere(rel, site);
  if (stays) return stays;
  if (placeAt(to).toLowerCase() === placeAt(rel).toLowerCase()) return 'That is its address already.';
  if (RESERVED.has(lastOf(placeAt(to))) || !isOwnPage(to)) return `The site itself uses ${hrefOf(to)}, so please pick another.`;
  const others = new Map([...site.files].filter(([f]) => f !== rel && !(leadsHere && f === to)));
  if (isTaken(others, to)) return `${hrefOf(to)} is another page or folder of this site, so please pick another.`;
  if (isTaken(others, to, withMoved(rules, rel, to, { check: true }))) return `${hrefOf(to)} leads to another page of this site, so please pick another.`;
  return '';
}

/**
 * The page `on` with every address that leads to the page `from` leading to
 * `to`, each written as it was. `hosts` are the addresses the site itself is
 * at, `top` the folder it begins in ('repo' on somebody.github.io/repo/).
 */
export function linksMoved(html, on, { from, to, hosts = [], top = '' }) {
  if (!html.includes(lastOf(placeAt(from))) && !isIndex(from) && !html.includes(encodeURIComponent(lastOf(placeAt(from))))) return html;   // most pages, without reading them
  const place = placeAt(from), last = lastOf(place), next = lastOf(placeAt(to));
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const here = new URL(hrefOf(on).slice(1), `https://site.invalid/${top ? `${top}/` : ''}`);
  let base = null;
  walk(doc, n => { if (!base && isEl(n) && n.tagName === 'base' && attrOf(n, 'href')) { try { base = new URL(attrOf(n, 'href'), here); } catch { /* unreadable */ } } });
  /** The address written anew, or null when it leads elsewhere. */
  const anew = (v) => {
    const raw = String(v ?? '').trim();
    if (!raw || /^(?!https?:)[a-z][a-z0-9+.-]*:/i.test(raw) || /\{\{|<%|\$\{/.test(raw)) return null;
    let u;
    try { u = new URL(raw, base || here); } catch { return null; }
    const p = placeOf(u.href, 'index.html', hosts);
    if (p !== (top ? `${top}/${place}` : place) && !(top && p === place)) return null;
    const written = withLast(raw, last, next);
    if (written !== null) return written;
    // Not written at all ("./" on a page inside about/). On the page itself that goes on being right.
    if (on === from || base) return null;
    const [, path, rest] = /^([^?#]*)(.*)$/s.exec(raw);
    return relativeTo(on, isIndex(to) && !isIndex(path) ? to.replace(/index\.html?$/i, '') : to) + rest;
  };
  const cuts = [];
  const set = (n, name, value) => {
    const at = n.sourceCodeLocation?.attrs?.[name] || n.sourceCodeLocation?.startTag?.attrs?.[name];
    if (!at) return;
    const [, lead, q] = /^([^\s=]+\s*=\s*)(["']?)/.exec(html.slice(at.startOffset, at.endOffset)) || [];
    if (lead === undefined) return;
    const quote = q || '"';
    cuts.push({ start: at.startOffset, end: at.endOffset, text: `${lead}${quote}${value.replace(/&/g, '&amp;').replace(quote === '"' ? /"/g : /'/g, quote === '"' ? '&quot;' : '&#39;')}${quote}` });
  };
  walk(doc, n => {
    if (!isEl(n)) return;
    for (const a of n.attrs || []) {
      const name = a.prefix ? `${a.prefix}:${a.name}` : a.name;
      if (['href', 'xlink:href', 'action', 'formaction', 'data-href'].includes(name) || (name === 'src' && ['iframe', 'frame'].includes(n.tagName))) {
        if (n.tagName === 'base') continue;
        const v = anew(a.value);
        if (v !== null && v !== a.value) set(n, name, v);
      } else if (name === 'content' && n.tagName === 'meta') {
        const refresh = /^refresh$/i.test(attrOf(n, 'http-equiv') || '') && /^(\s*\d+\s*[;,]\s*(?:url\s*=\s*)?['"]?)([^'"]+)(['"]?\s*)$/i.exec(a.value);
        const v = refresh ? anew(refresh[2]) : /url$/i.test(attrOf(n, 'property') || attrOf(n, 'name') || '') ? anew(a.value) : null;
        if (v !== null) set(n, name, refresh ? refresh[1] + v + refresh[3] : v);
      }
    }
    // What the page tells search engines about itself: full addresses, in quotes.
    if (n.tagName === 'script' && /ld\+json/i.test(attrOf(n, 'type') || '') && n.sourceCodeLocation?.endTag) {
      const start = n.sourceCodeLocation.startTag.endOffset, end = n.sourceCodeLocation.endTag.startOffset, code = html.slice(start, end);
      const text = code.replace(/"((?:https?:|\/)[^"\\\s]*(?:\\\/[^"\\\s]*)*)"/g, (whole, inside) => {
        const v = anew(inside.replace(/\\\//g, '/'));
        return v === null ? whole : `"${inside.includes('\\/') ? v.replace(/\//g, '\\/') : v}"`;
      });
      if (text !== code) cuts.push({ start, end, text });
    }
  });
  return cuts.length ? cut(html, cuts) : html;
}

/** The page itself at its new address: what it says of itself follows, and what it shows is found from there. */
export function pageItself(html, m) {
  const place = (u) => { try { return placeOf(new URL(u, `https://site.invalid/${m.from}`).href, 'index.html'); } catch { return null; } };
  const own = new Set([placeAt(m.from), placeAt(m.to)]);
  return pageAtNewAddress(linksMoved(html, m.from, m), m.from, m.to, (u) => own.has(place(u)));
}

/**
 * Does this site lead an old address on by lines in `_redirects`? By the host's own answer when there is one. Cloudflare
 * stands in front of many hosts that read no such file, and not all of them leave a mark. So its name alone is not enough
 * here: the page has to come as Cloudflare's own hosting sends one, or the site has the files that hosting reads. Where it
 * is not certain a small page stays at the old address, and that works everywhere.
 */
export function byRules({ files, host = '', heads = null }) {
  if (otherHost(heads)) return readsForwards({ files: null, host, heads });
  if (!readsForwards({ files, host, heads })) return false;
  if (files?.has?.(FORWARDS_FILE) || files?.has?.('_headers') || readsForwards({ files: null, host })) return true;
  const said = (name) => String(heads?.get?.(name) || '');
  return !/cloudflare/i.test(said('server')) || /^public, max-age=0, must-revalidate$/i.test(said('cache-control').trim());
}

/** A template is written for the place its pages go to. */
const readsAs = (rel) => (rel === '_templates/page.html' ? 'page.html' : rel === '_templates/post.html' ? 'blog/post.html' : rel === '_templates/post-card.html' ? 'blog/index.html' : rel);

/** The site read for the question before a move: { why, href, site }. `last` is what was typed. */
export async function askedMove({ gh, repo, branch, root: at0 = '', path, last }) {
  const root = folder(at0), rel = path.slice(root.length), plain = plainAddress(last);
  if (!plain) return { why: 'An address is made of the letters a to z, digits and hyphens.' };
  const to = fileAtNew(rel, plain), site = await lookAtSite({ gh, repo, branch, root });
  return { why: await cannot({ gh, repo, root, rel, to, site }), to: root + to, href: hrefOf(to), many: [...site.files.keys()].filter(isHtml).length > MENU_PAGES_MAX };
}
async function cannot({ gh, repo, root, rel, to, site }) {
  if (!site.whole) return 'This site has too many files for this. Its address can be changed in the repository.';
  if (!site.files.has(rel)) return 'This page is not on the site any more.';
  const rules = site.files.has(FORWARDS_FILE) ? (await readable(gh, repo, root + FORWARDS_FILE, site.head.sha))?.text ?? null : '';
  if (rules === null) return 'The site’s _redirects file could not be read, so nothing was changed.';
  const small = site.moved.includes(to) ? await readable(gh, repo, root + to, site.head.sha) : null;
  return whyNot(rel, to, { site, rules, leadsHere: !!small && placeOf(leadsAway(small.text), to) === placeAt(rel) });
}

/**
 * Give the page at `path` the address of the file `to` (both paths of the
 * repository). `hosts`, `top`: linksMoved; `host`, `heads`: byRules. Answers
 * { commit, href, text, pages, unread }: the page's text now, on how many
 * other pages a link was changed, and how many pages were not looked at.
 * Throws with nothing written; `kilnFriendly` is the sentence when it cannot be done.
 */
export async function movePage({ gh, repo, branch, root: at0 = '', path, to: full, hosts = [], top = '', host = '', heads = null, wait = later, onWait = () => {} }) {
  gh = patient(gh, { onWait, wait });
  const root = folder(at0), rel = path.slice(root.length), to = full.slice(root.length);
  for (let t = 1; ; t++) {
    const site = await lookAtSite({ gh, repo, branch, root });
    const why = await cannot({ gh, repo, root, rel, to, site });
    if (why) throw said(why);
    const read = (p) => readable(gh, repo, root + p, site.head.sha);
    const page = await read(rel);
    if (!page) throw said('This page’s file could not be read, so nothing was changed.');
    // The site's own host, as the page and the home page name it: links are written with that one too.
    const known = new Set(hosts);
    for (const f of [page, await read('index.html')]) { try { const u = new URL(saysOfItself(f?.text).address); if (/^https?:$/.test(u.protocol)) known.add(u.host); } catch { /* it names none */ } }
    for (const h of [...known]) known.add(h.startsWith('www.') ? h.slice(4) : `www.${h}`);
    const m = { from: rel, to, hosts: [...known], top };

    const text = pageItself(page.text, m), whole = (f, s) => (f.bom ? BOM : '') + s;
    const files = new Map([[to, { text: whole(page, text) }]]);
    const byLines = byRules({ files: site.files, host, heads }) && addressesOf(rel).length > 0;
    files.set(rel, byLines ? { gone: true } : { text: forwardingPage(rel, to) });
    if (site.files.has(FORWARDS_FILE) || byLines) {
      const f = site.files.has(FORWARDS_FILE) ? await read(FORWARDS_FILE) : { text: '' };
      const after = withMoved(f.text, rel, to, { leadOn: byLines });
      if (after !== f.text) files.set(FORWARDS_FILE, after.trim() ? { text: whole(f, after) } : { gone: true });
    }
    // The small pages first, so that none of them ever leads to one that leads on; then the site's own pages, then templates and the like.
    const rank = (f) => (site.moved.includes(f) ? 0 : f === 'index.html' ? 1 : site.pages.includes(f) ? 2 : 3);
    const all = [...site.files.keys()].filter(f => isHtml(f) && !files.has(f)).sort((a, b) => rank(a) - rank(b)), look = all.slice(0, MENU_PAGES_MAX + site.moved.length);
    let pages = 0, unread = all.length - look.length;
    for (let i = 0; i < look.length; i += AT_ONCE) {
      await Promise.all(look.slice(i, i + AT_ONCE).map(async (p) => {
        const f = await read(p);
        if (!f) { unread++; return; }
        const small = leadsAway(f.text), after = small ? (placeOf(small, p) === placeAt(rel) ? forwardingPage(p, to) : f.text) : linksMoved(f.text, readsAs(p), m);
        if (after === f.text) return;
        files.set(p, { text: whole(f, after) });
        if (!small) pages++;
      }));
    }
    const { names } = await sitemapFiles({ files: site.files, file: read });
    for (const name of names) {
      const f = await read(name), after = f && movedInSitemap(f.text, rel, to, site.files);
      if (f && after !== f.text) files.set(name, { text: whole(f, after) });
    }
    const message = movedMessage(path, full, pages);
    const done = (commit) => ({ commit, href: hrefOf(to), path: full, text, pages, unread });
    try { return done(await commitFilesOn(gh, repo, branch, site.head, [...files].map(([p, f]) => ({ path: root + p, ...f })), message)); }
    catch (err) {
      if (err instanceof HeadMoved) { if (t >= TRIES) throw err; continue; }   // somebody saved meanwhile: read again
      const isThere = async (sha) => { const f = await readable(gh, repo, full, sha); return !f ? false : f.text === text || null; };
      const there = await wasMade({ gh, repo, branch, head: site.head, err, isThere, wait });
      if (there) return done(err.commit);
      if (there === null) err.unsure = 'We could not tell whether the address was changed, because the site did not answer. Please reload the page in a minute to see.';
      throw err;
    }
  }
}
