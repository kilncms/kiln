/**
 * The site's sitemap goes along with its pages: a new page is added to it in
 * the same change, and a site that has none gets one.
 *
 *   sitemapChanges   what a change that makes pages does to it
 *   sitemapFiles     the files that are this site's sitemap
 *
 * Which files: `sitemap.xml`, or the one `robots.txt` names. One that lists
 * other sitemaps is followed to those that are files of the site.
 *
 * A new one is only made when the site's own public address is known for
 * certain: from what its home page says of itself, or from the address it is
 * open at, never one a host lends (workers.dev, github.io and the like). An
 * invited editor adds a page to the sitemap there is and makes none: the
 * service refuses them any other change of such a file.
 *
 * Pure of the page, and tested in node (test/site-map.test.js).
 */
import { parse } from 'parse5';
import { SITEMAP, isSitemapPath, readSitemap, neighbours, withPageInSitemap, withoutFromSitemap, newSitemap, pathIn, shutsOut } from '../sitemap.js';
import { placeOf } from '../place.js';
import { attrOf, find, findAll } from './page-from-page.js';
import { isOwnPage, hrefOf } from './new-from-site.js';
import { hidesPage } from '../engine.js';

export const ROBOTS = 'robots.txt';
export const SITEMAP_PAGES_MAX = 100;   // a new sitemap reads this many pages, and lists no page it has not read
const AT_ONCE = 6;
const OTHER_NAMES = ['sitemap_index.xml', 'sitemap-index.xml'];
const placeAt = (rel) => placeOf(hrefOf(rel), 'index.html');
const isHtml = (rel) => /\.html?$/i.test(rel);

/** What a page's head says to search engines: { hidden, canonical, address }. `address` is its own, as og:url or the canonical link say it. */
export function saysOfItself(html) {
  const doc = parse(String(html ?? ''));
  const metas = findAll(doc, n => n.tagName === 'meta');
  const hidden = metas.some(n => /^(?:robots|googlebot)$/i.test(attrOf(n, 'name') || '') && hidesPage(attrOf(n, 'content')));
  const canonical = String(attrOf(find(doc, n => n.tagName === 'link' && /(?:^|\s)canonical(?:\s|$)/i.test(attrOf(n, 'rel') || '')) || {}, 'href') || '').trim();
  return { hidden, canonical, address: canonical || String(attrOf(metas.find(n => /^og:url$/i.test(attrOf(n, 'property') || attrOf(n, 'name') || '')) || {}, 'content') || '').trim() };
}

/** May search engines be told of this page? Not of the sign-in page, a template, "not found", a page for members, or one that says it is hidden. */
export const isPublic = (rel, html) => isOwnPage(rel) && !saysOfItself(html).hidden;

const LENT = /(?:^|\.)(?:workers\.dev|pages\.dev|netlify\.(?:app|com)|vercel\.app|now\.sh|github\.io|gitlab\.io|web\.app|firebaseapp\.com|onrender\.com|surge\.sh|herokuapp\.com|azurestaticapps\.net|cloudfront\.net|amazonaws\.com|ts\.net|localhost|local|test|invalid)$/i;
/** Is this an address of the site's own, and not one a host lends for a while, or this computer's? */
export const ownHost = (host) => { const h = String(host || '').replace(/:\d+$/, ''); return h.includes('.') && !/^[\d.]+$/.test(h) && !h.includes('[') && !LENT.test(h); };

const sameHost = (a, b) => a.replace(/^www\./i, '').toLowerCase() === b.replace(/^www\./i, '').toLowerCase();
/**
 * The site's own public address, { origin, top }, or null when it is not
 * certain. `home` is the text of its home page; `here` the address the site is
 * open at, and `at` the page (its file) that is open there. When the two name
 * different sites, neither is taken.
 */
export function publicAddress({ home = '', here = '', at = '' }) {
  const url = (s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && ownHost(u.host) ? u : null; } catch { return null; } };
  const said = url(saysOfItself(home).address), open = url(here);
  if (said && open && !sameHost(said.host, open.host)) return null;
  // The folder the site is in, as the page that is open shows it: null when its address does not end in its file's name.
  const openTop = open && at ? folderOf(open, at) : null;
  if (said) {
    const top = said.pathname.replace(/\/index\.html?$/i, '/').replace(/\/+$/, '');
    return openTop !== null && openTop !== top ? null : { origin: said.origin, top };   // a home page that calls itself "/home" is in no folder of that name
  }
  return openTop === null ? null : { origin: open.origin, top: openTop };
}

function folderOf(open, at) {
  const is = placeOf(open.pathname, 'index.html'), want = placeAt(at);
  if (is === want) return '';
  const tail = want ? `/${want}` : '';
  return is.endsWith(tail) ? `/${is.slice(0, is.length - tail.length)}` : null;
}

/** The site's file a full address names: { name } or null. */
function fileNamed(address, files) {
  let path;
  try { path = decodeURIComponent(new URL(address, 'https://site.invalid/').pathname); } catch { return null; }
  const parts = path.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) if (files.has(parts.slice(i).join('/'))) return parts.slice(i).join('/');
  return null;
}

/**
 * The files that list this site's pages: { names, some }. `some` is false only
 * when the site has no sitemap at all, by any name it goes by.
 * `file(rel)` reads one: { text, sha, bom }, or null.
 */
export async function sitemapFiles({ files, file }) {
  let first = [SITEMAP, ...OTHER_NAMES].find(n => files.has(n)) || null;
  if (!first && files.has(ROBOTS)) {
    const lines = [...String((await file(ROBOTS))?.text || '').matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map(m => m[1]);
    if (!lines.length) return { names: [], some: false };
    first = lines.map(l => fileNamed(l, files)).find(Boolean);
    if (!first) return { names: [], some: true };   // made by the host, or kept elsewhere
  }
  if (!first) return { names: [], some: false };
  const map = readSitemap((await file(first))?.text);
  if (map?.kind !== 'index') return { names: [first], some: true };
  return { names: [...new Set(map.entries.map(e => fileNamed(e.loc, files)).filter(n => n && n !== first))].slice(0, 10), some: true };
}

const POSTS = /(?:^|[/_-])(?:blog|news|posts?|journal|articles?)(?=[/_.-]|\d|$)/i;
/** Of the site's sitemaps, the one a page like this belongs in: the one that holds its neighbours, or is named for its kind. Null when one has it, or none can take it. */
async function mapFor(rel, { names, read, files }) {
  const fit = [];
  for (const name of names) {
    const near = neighbours(await read(name), rel, files);
    if (near === -1) return null;
    if (near !== null) fit.push({ name, near: near + (POSTS.test(name) === POSTS.test(rel) ? 0.5 : 0) });
  }
  return fit.sort((a, b) => b.near - a.near)[0]?.name || null;
}

/** robots.txt with a line that names the sitemap; the same text when it has one, or keeps search engines out. */
export function withSitemapLine(robots, address) {
  const text = String(robots ?? '');
  if (/^\s*sitemap\s*:/im.test(text) || shutsOut(text)) return text;
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  return `${text}${text && !text.endsWith('\n') ? eol : ''}${text.trim() ? eol : ''}Sitemap: ${address}${eol}`;
}

/**
 * What a change that makes the pages `add` ([{ rel, html }]) does to the
 * sitemap: the files to write along with it, [{ rel, before, sha, bom, after }]
 * (`before` undefined for a new file), or [].
 *   files, file   the site's files, and one of them read ({ text, sha, bom } or null)
 *   make          make one when the site has none: { here, at, bare } (publicAddress; `bare`: this site shows its pages without .html)
 *   editor        an invited editor makes the change
 */
export async function sitemapChanges({ files, file, add, make = null, editor = false, now = new Date() }) {
  const pages = add.filter(p => isHtml(p.rel) && isPublic(p.rel, p.html)).sort((a, b) => (a.rel < b.rel ? -1 : 1));
  if (!pages.length) return [];
  const { names, some } = await sitemapFiles({ files, file });
  const out = new Map();
  if (some) {
    const read = async (name) => out.get(name)?.after ?? (await file(name))?.text;
    for (const { rel } of pages) {
      const name = await mapFor(rel, { names, read, files });
      if (!name || (editor && !isSitemapPath(name))) continue;
      const f = await file(name), had = await read(name), after = withPageInSitemap(had, rel, { files, now });
      if (after !== had) out.set(name, { rel: name, before: f.text, sha: f.sha, bom: !!f.bom, after });
    }
    return [...out.values()];
  }
  if (!make || editor || !files.has('index.html')) return [];
  const robots = files.has(ROBOTS) ? await file(ROBOTS) : null;
  if (robots && shutsOut(robots.text)) return [];   // it keeps every search engine out
  const site = publicAddress({ home: (await file('index.html'))?.text, ...make });
  if (!site) return [];
  const fresh = new Map(pages.map(p => [p.rel, p.html]));
  const depth = (rel) => (rel === 'index.html' ? 0 : rel.split('/').length);
  const all = [...new Set([...fresh.keys(), ...[...files.keys()].filter(f => isOwnPage(f, Number(files.get?.(f)) || 1))])].sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1));
  const listed = [...all.filter(f => fresh.has(f)), ...all.filter(f => !fresh.has(f))].slice(0, SITEMAP_PAGES_MAX), read = new Map();
  for (let i = 0; i < listed.length; i += AT_ONCE) await Promise.all(listed.slice(i, i + AT_ONCE).map(async rel => read.set(rel, fresh.get(rel) ?? (await file(rel))?.text)));
  const addresses = [], places = new Set();
  for (const rel of all.filter(f => read.get(f))) {
    const says = saysOfItself(read.get(rel)), place = placeAt(rel);
    if (says.hidden || places.has(place)) continue;
    let own = null;
    if (says.canonical) {
      try { own = new URL(says.canonical, `${site.origin}${site.top}${hrefOf(rel)}`); } catch { /* unreadable: its file says where it is */ }
      // A page that names another as the one to show is not one to list.
      if (own && (!sameHost(own.host, new URL(site.origin).host) || placeOf(own.pathname, 'index.html') !== placeOf(site.top + hrefOf(rel), 'index.html'))) continue;
    }
    places.add(place);
    addresses.push(own ? `${site.origin}${own.pathname}` : site.origin + site.top + pathIn(/(?:^|\/)index\.html?$/i.test(rel) ? 'slash' : make.bare ? 'bare' : 'file', rel));
  }
  if (!addresses.length) return [];
  const changes = [{ rel: SITEMAP, after: newSitemap(addresses) }];
  const line = robots && withSitemapLine(robots.text, `${site.origin}${site.top}/${SITEMAP}`);
  if (robots && line !== robots.text) changes.push({ rel: ROBOTS, before: robots.text, sha: robots.sha, bom: !!robots.bom, after: line });
  return changes;
}

/** The site's own files in a repository: { files, file }, by their place in the site. */
function inFolder(there, read, root) {
  const files = new Map([...there].filter(([p]) => p.startsWith(root)).map(([p, sha]) => [p.slice(root.length), sha]));
  return { files, file: async (rel) => (files.has(rel) ? read(root + rel, files.get(rel)).catch(err => { if (err.code === 'NOT_UTF8') return null; throw err; }) : null) };
}

/**
 * The same for a change commitFresh works out: the files to write along,
 * [{ path, text }]. `there` is every file of the repository with its version
 * (a Map), `read(path, sha)` reads one, `root` is the site's folder ('site/').
 */
export async function sitemapAlong({ there, read, root = '', add, make = null, editor = false, now }) {
  const { files, file } = inFolder(there, read, root);
  return (await sitemapChanges({ files, file, add, make, editor, ...(now ? { now } : {}) })).map(c => ({ path: root + c.rel, text: (c.bom ? '\ufeff' : '') + c.after }));
}

/** And for a page that is kept out of search engines from now on: the site's sitemaps without it, [{ path, text }]. */
export async function sitemapWithout({ there, read, root = '', rel }) {
  const { files, file } = inFolder(there, read, root), out = [];
  for (const name of (await sitemapFiles({ files, file })).names) {
    const f = await file(name), text = f && withoutFromSitemap(f.text, rel, files);
    if (f && text !== f.text) out.push({ path: root + name, text: (f.bom ? '\ufeff' : '') + text });
  }
  return out;
}
