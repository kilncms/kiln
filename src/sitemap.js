/**
 * A site's sitemap, read and written as text.
 *
 * A sitemap is the list of a site's pages that search engines read. Kiln adds
 * the page that was just made to it, takes out one that is deleted or hidden,
 * and writes the new address of one that moved. Whatever else the file holds
 * stays byte for byte.
 *
 * A file is only touched when all of it is understood (readSitemap): one list,
 * of entries with an address each, and nothing between them but space and
 * comments. A template that a program fills in, a file cut short, or one with
 * parts we do not know is left as it is.
 *
 * An entry is written the way the file's others are: the same address (with
 * or without .html, a slash at the end), the same lines and indentation, and
 * a date only when the others have one.
 *
 * Pure text, without a parser: the service runs it too, to see that an invited
 * editor's change of the sitemap is this one and nothing else (addsOnly).
 * Tested in node (test/sitemap.test.js).
 */
import { placeOf, withLast } from './place.js';

export const SITEMAP = 'sitemap.xml';
/** The files that are a sitemap by their name: what the service lets an invited editor's new page add itself to. */
export const isSitemapPath = (path) => /(?:^|\/)[\w.-]*sitemap[\w.-]*\.xml$/i.test(String(path));

const TEXT_MAX = 10 * 1024 * 1024;
export const ENTRIES_MAX = 50000;   // the most a sitemap may hold
const ENTRY_TEXT_MAX = 8000;         // no address is longer than 2,048 letters
const LOOKED_AT = 500;              // entries that tell how the others are written

/** Comments and <?…?> as spaces, so that every place in the text stays where it is. */
const quiet = (xml) => xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, m => ' '.repeat(m.length));
const plain = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e]));
const inXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const LOC = /<loc\s*>(\s*(?:<!\[CDATA\[\s*)?)([^<\]]+?)(\s*(?:\]\]>\s*)?)<\/loc\s*>/;
const isIndex = (rel) => /(?:^|\/)index\.html?$/i.test(rel);
const folderOf = (rel) => rel.split('/').slice(0, isIndex(rel) ? -2 : -1).join('/');
const placeIs = (rel) => placeOf('/' + String(rel).split('/').map(encodeURIComponent).join('/'), 'index.html');

/**
 * The file as { kind, from, entries }, or null when it is not one we can be
 * sure of. `kind` is 'pages', or 'index' for a list of sitemaps. An entry is
 * { start, end, loc, url }; `url` is null for an address that is none.
 */
export function readSitemap(xml) {
  const text = String(xml ?? '');
  if (!text || text.length > TEXT_MAX) return null;
  const q = quiet(text);
  if (/<!--|<!(?!\[CDATA\[)|<\?/.test(q)) return null;   // an unclosed comment, a document type with rules of its own
  const root = /^\s*<(urlset|sitemapindex)(?:\s[^<>]*)?>/.exec(q);
  const end = root && !root[0].endsWith('/>') && new RegExp(`</${root[1]}\\s*>\\s*$`).exec(q);
  if (!end) return null;
  const item = root[1] === 'urlset' ? 'url' : 'sitemap';
  const re = new RegExp(`<${item}(?:\\s[^<>]*)?>([\\s\\S]*?)</${item}\\s*>`, 'g');
  re.lastIndex = root[0].length;
  const entries = [];
  let at = root[0].length;
  for (let m; (m = re.exec(q)) && m.index < end.index; at = re.lastIndex) {
    const loc = LOC.exec(m[1]);
    if (q.slice(at, m.index).trim() || !loc || new RegExp(`<${item}[\\s>]`).test(m[1])) return null;
    let url = null;
    try { url = new URL(plain(loc[2])); } catch { /* not an address: the entry stays, and tells nothing */ }
    entries.push({ start: m.index, end: re.lastIndex, loc: plain(loc[2]), url: url && /^https?:$/.test(url.protocol) ? url : null });
  }
  if (q.slice(at, end.index).trim()) return null;
  return { kind: root[1] === 'urlset' ? 'pages' : 'index', from: root[0].length, entries };
}

/**
 * How this sitemap writes the site's pages: { origin, top, known }, or null
 * when none of its addresses is a page of the site (it is another site's, or
 * its pages are made some other way). `top` is where the site begins on its
 * address, '' or '/repo'; `known` the entries with the file each is.
 */
function waysOf(map, files) {
  const by = new Map();
  for (const f of files.keys()) if (/\.html?$/i.test(f) && !by.has(placeIs(f))) by.set(placeIs(f), f);
  const urls = map.entries.filter(e => e.url).slice(-LOOKED_AT);
  const origins = new Map();
  for (const e of urls) origins.set(e.url.origin, (origins.get(e.url.origin) || 0) + 1);
  const origin = [...origins].sort((a, b) => b[1] - a[1])[0]?.[0];
  const mine = urls.filter(e => e.url.origin === origin);
  if (!mine.length) return null;
  // The folders all of them are in: the site may begin at any of these.
  let shared = mine[0].url.pathname.split('/').slice(1, -1);
  for (const e of mine) { const s = e.url.pathname.split('/').slice(1, -1); let i = 0; while (i < shared.length && shared[i] === s[i]) i++; shared = shared.slice(0, i); }
  let best = null;
  for (let i = 0; i <= shared.length; i++) {
    const top = i ? `/${shared.slice(0, i).join('/')}` : '';
    const known = mine.map(e => ({ ...e, rel: by.get(placeOf(e.url.pathname.slice(top.length) || '/', 'index.html')) })).filter(e => e.rel);
    if (known.length > (best?.known.length || 0)) best = { origin, top, known };
  }
  return best;
}

/** How the address of a page's file is written: 'file' (/about.html), 'bare' (/about) or 'slash' (/about/). */
const formOf = (pathname) => (/\.html?$/i.test(pathname) ? 'file' : pathname.endsWith('/') ? 'slash' : 'bare');
/** The page at `rel` as a path from the top of the site, in that form. */
export function pathIn(form, rel) {
  const file = String(rel).split('/').map(encodeURIComponent).join('/');
  const bare = isIndex(rel) ? file.replace(/\/?index\.html?$/i, '') : file.replace(/\.html?$/i, '');
  if (!bare) return '/';
  return `/${form === 'file' ? file : form === 'slash' ? `${bare}/` : bare}`;
}
const most = (list) => { const n = new Map(); for (const x of list) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };

const CHILD = /(\s*)<([\w:.-]+)(?:\s[^<>]*)?(?:\/>|>([\s\S]*?)<\/\2\s*>)/g;
const childrenOf = (entry) => [...quiet(entry).replace(/^<url(?:\s[^<>]*)?>|<\/url\s*>$/g, '').matchAll(CHILD)].map(([, lead, name, value = '']) => ({ lead, name, value: value.trim() }));

/** Today, written as the file writes its dates. */
function dateLike(sample, now) {
  const iso = now.toISOString();
  if (/T.*\.\d{3}Z$/.test(sample)) return iso;
  if (/T.*Z$/.test(sample)) return iso.replace(/\.\d{3}Z$/, 'Z');
  if (/T.*[+-]\d\d:?\d\d$/.test(sample)) return iso.replace(/\.\d{3}Z$/, '+00:00');
  return iso.slice(0, 10);
}

/**
 * The sitemap with an entry for the page at `rel`, or the same text when it
 * is in it, when the file cannot be read for certain, or is not of this site.
 *   files     the site's files (a Map or Set of their paths)
 *   lastmod   the date to write, when it is not `now` in the file's own way
 */
export function withPageInSitemap(xml, rel, { files, now = new Date(), lastmod = null }) {
  const text = String(xml ?? ''), map = readSitemap(text);
  if (map?.kind !== 'pages' || !map.entries.length || map.entries.length >= ENTRIES_MAX) return text;
  const ways = waysOf(map, files), place = placeIs(rel);
  if (!ways || !place) return text;
  if (map.entries.some(e => e.url && e.url.pathname.startsWith(ways.top) && placeOf(e.url.pathname.slice(ways.top.length) || '/', 'index.html') === place)) return text;

  // Its neighbours say how its address is written: files like it, those of its own folder first.
  const alike = ways.known.filter(e => isIndex(e.rel) === isIndex(rel) && placeIs(e.rel));
  const beside = alike.filter(e => folderOf(e.rel) === folderOf(rel));
  const form = most((beside.length ? beside : alike).map(e => formOf(e.url.pathname))) || (isIndex(rel) ? 'slash' : 'file');
  const loc = inXml(ways.origin + ways.top + pathIn(form, rel));

  // And how the entry is: what most of the others say beside the address. The home page is a case of its own.
  const others = ways.known.filter(e => placeIs(e.rel)).map(e => ({ ...e, parts: childrenOf(text.slice(e.start, e.end)) }));
  const seen = others.length ? others : ways.known.map(e => ({ ...e, parts: childrenOf(text.slice(e.start, e.end)) }));
  const has = (e, name) => e.parts.some(c => c.name === name);
  const wanted = (others.length ? ['lastmod', 'changefreq', 'priority'] : ['lastmod']).filter(name => seen.filter(e => has(e, name)).length * 2 >= seen.length);
  const near = (e) => (folderOf(e.rel) === folderOf(rel) ? 1 : 0) + (wanted.every(name => has(e, name)) ? 2 : 0);
  const model = seen.reduce((a, b) => (near(b) >= near(a) ? b : a));
  const valueOf = (name) => most(seen.flatMap(e => e.parts.filter(c => c.name === name).map(c => c.value)));
  const raw = text.slice(model.start, model.end);
  const lines = model.parts.filter(c => c.name === 'loc' || wanted.includes(c.name)).map(c => `${c.lead}<${c.name}>${
    c.name === 'loc' ? loc : c.name === 'lastmod' ? lastmod || dateLike(c.value, now) : valueOf(c.name)}</${c.name}>`);
  const entry = `<url>${lines.join('')}${/(\s*)<\/url\s*>$/.exec(quiet(raw))[1]}</url>`;

  const last = map.entries.at(-1), before = map.entries.at(-2);
  const gap = /\s*$/.exec(text.slice(before ? before.end : map.from, last.start))[0];
  const out = text.slice(0, last.end) + gap + entry + text.slice(last.end);
  return readSitemap(out)?.entries.length === map.entries.length + 1 ? out : text;
}

/** How well the page at `rel` fits into this sitemap: how many pages of its own folder it lists; -1 when the page is in it already, null when nothing can be added to it. */
export function neighbours(xml, rel, files) {
  const map = readSitemap(xml), ways = map?.kind === 'pages' ? waysOf(map, files) : null;
  if (!ways) return null;
  const named = namesPage(map, rel, files);
  if (map.entries.some(e => e.url && named(e.url.href))) return -1;
  return ways.known.filter(e => placeIs(e.rel) && folderOf(e.rel) === folderOf(rel)).length;
}

/** Does this address of a sitemap name the page at `rel`? With `files`, a site that begins further down its address is known too. */
function namesPage(map, rel, files) {
  const place = placeIs(rel), top = (files && map?.kind === 'pages' && waysOf(map, files)?.top) || '';
  return (address) => { try { const p = new URL(address).pathname; return !!place && p.startsWith(top) && placeOf(p.slice(top.length) || '/', 'index.html') === place; } catch { return false; } };
}

/** A sitemap without the page at `rel`. The same text when it is not in it. */
export function withoutFromSitemap(xml, rel, files = null) {
  if (!placeIs(rel)) return xml;
  const map = readSitemap(xml), named = namesPage(map, rel, files);
  if (map?.kind !== 'pages') return xml;
  let out = '', at = 0;
  for (const e of map.entries) {
    if (!named(e.loc)) continue;
    // Its own line goes with it.
    const before = /[ \t]*$/.exec(xml.slice(at, e.start))[0].length, after = /^[ \t]*\r?\n?/.exec(xml.slice(e.end))[0].length;
    out += xml.slice(at, e.start - before);
    at = e.end + after;
  }
  return out + xml.slice(at);
}

/** A sitemap that names the page at `rel` by its new address, that of the file `to`, wherever it names it. The same text when it does not, or cannot be read for certain. */
export function movedInSitemap(xml, rel, to, files = null) {
  const map = readSitemap(xml);
  if (map?.kind !== 'pages' || !placeIs(rel) || !placeIs(to)) return xml;
  const named = namesPage(map, rel, files), last = (r) => placeIs(r).split('/').pop();
  return String(xml).replace(/(<loc\s*>\s*(?:<!\[CDATA\[\s*)?|<xhtml:link\b[^<>]*?\shref\s*=\s*["'])([^<\]"'\s]+)/g,
    (all, lead, address) => (named(plain(address)) ? lead + (withLast(address, last(rel), last(to)) ?? address) : all));
}

/** The text of a new sitemap for these addresses. */
export const newSitemap = (addresses) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
  addresses.map(a => `  <url>\n    <loc>${inXml(a)}</loc>\n  </url>\n`).join('')}</urlset>\n`;

/**
 * Did this change do nothing to the sitemap but add pages that are new in it?
 * `added` are the pages the same change makes, `files` the site's files before
 * it, all as paths of the repository. What Kiln would write is worked out here
 * again and compared, so nothing else can come in with it. The day an entry
 * says has to be about now. `fits` says whether a page of the site is one to
 * list at all, by its path from the top of the site.
 */
export function addsOnly({ path, before, after, added, files: all, now = Date.now(), fits = () => true }) {
  // First what costs nothing: the file as it was, with one piece put in, and a short one.
  const more = after.length - before.length, files = [...all];
  if (!(more > 0 && more <= ENTRY_TEXT_MAX * added.length)) return false;
  let same = 0;
  while (same < before.length && before[same] === after[same]) same++;
  if (!after.endsWith(before.slice(same))) return false;
  const dirs = String(path).split('/').slice(0, -1);
  for (let i = 0; i <= dirs.length; i++) {   // the site may be in a folder of the repository, and its sitemap in one of the site's
    const root = i ? `${dirs.slice(0, i).join('/')}/` : '';
    const inside = (list) => [...list].filter(f => f.startsWith(root)).map(f => f.slice(root.length));
    const mine = new Set(inside(files));
    let text = before;
    for (const rel of inside(added).filter(rel => fits(rel)).sort()) {
      const map = readSitemap(after), named = map && namesPage(map, rel, mine), entry = map?.entries.find(e => e.url && named(e.url.href));
      if (!entry) continue;
      const lastmod = childrenOf(after.slice(entry.start, entry.end)).find(c => c.name === 'lastmod')?.value || null;
      if (lastmod && (!/^[\dT:.Z+-]{10,30}$/.test(lastmod) || !(Math.abs(Date.parse(lastmod) - now) < 3 * 86400000))) return false;
      text = withPageInSitemap(text, rel, { files: mine, lastmod });
    }
    if (text !== before && text === after) return true;
  }
  return false;
}

/** Does robots.txt keep every search engine out of the whole site? */
export function shutsOut(robots) {
  let mine = false, open = false, shut = false, named = false;
  for (const raw of String(robots || '').split(/\r?\n/)) {
    const [, field, value] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(raw) || [];
    if (!field) continue;
    const v = value.trim(), k = field.toLowerCase();
    if (k === 'user-agent') { mine = named ? mine || v === '*' : v === '*'; named = true; continue; }
    named = false;
    if (!mine) continue;
    if (k === 'disallow' && (v === '/' || v === '/*')) shut = true;
    if (k === 'allow' && v) open = true;
  }
  return shut && !open;
}
