/**
 * The address of a deleted page leads on.
 *
 * A page that is deleted leaves its address behind: in search results, in old
 * emails, on other people's sites. Whoever comes that way read "not found".
 * The question before a delete now asks where they should go instead, and the
 * answer is written into the site's own `_redirects` file, in the same change
 * as the delete.
 *
 * Only a host that reads that file can do this: Kiln's own hosting, Cloudflare
 * and Netlify. On any other the question is not asked (readsForwards), since a
 * promise the host does not keep is worse than none.
 *
 * The lines are written under a comment of Kiln's own, so that they can be
 * found again: when the page is brought back, or a new page is made at that
 * address, they have to go. These hosts look at `_redirects` first and at the
 * files after it, so a page with such a line could never be seen.
 *
 * Pure, tested in node (test/forwarding.test.js).
 */
import { placeOf, withLast } from '../place.js';
import { relativeTo, escAttr } from './page-from-page.js';

export { withoutFromSitemap } from '../sitemap.js';

export const FORWARDS_FILE = '_redirects';

const MARK = '# Kiln: a deleted page. Its address leads on:';
const MOVED = '# Kiln: a page with a new address. The old one leads on:';
const ownLine = (line) => [MARK, MOVED].includes(line.trim());
const fromOf = (line) => { const l = line.trim(); return l && !l.startsWith('#') ? l.split(/\s+/)[0] : ''; };

/** The page at `rel` as every way its address is asked for: /about, /about/ and its file. [] when a line cannot name it. */
export function addressesOf(rel) {
  const place = placeOf('/' + String(rel).split('/').map(encodeURIComponent).join('/'), 'index.html');
  if (!place || /[*:\s]/.test(place)) return [];   // the home page; and what such a file reads as a pattern
  const at = new URL(`/${place.split('/').map(encodeURIComponent).join('/')}`, 'https://site.invalid').pathname;
  return [at, `${at}/`, /(?:^|\/)index\.html?$/i.test(rel) ? `${at}/index.html` : `${at}.html`];
}

/** Does this host read `_redirects`? `files`: the site's files from its top folder; `host`: the address the site is open at; `heads`: what its answer said about itself (a Headers, or anything with get). */
export function readsForwards({ files, host = '', heads = null }) {
  if (files?.has?.(FORWARDS_FILE)) return true;
  if (/\.(?:pages\.dev|netlify\.app|workers\.dev)$/i.test(host)) return true;
  const said = (name) => String(heads?.get?.(name) || '');
  if (/netlify/i.test(said('server')) || said('x-nf-request-id')) return true;
  return /cloudflare/i.test(said('server')) && !otherHost(heads);
}
/** Do these answers carry the mark of a host that does not read `_redirects`? Cloudflare stands in front of other hosts too, and those leave their own marks on what they answer. */
export const otherHost = (heads) => ['x-github-request-id', 'x-vercel-id', 'x-served-by', 'x-amz-request-id', 'x-amz-cf-id', 'x-render-origin-server', 'fly-request-id', 'x-goog-generation', 'x-powered-by', 'x-do-app-origin', 'x-do-orig-status', 'via'].some(name => !!heads?.get?.(name));

/** `_redirects` without Kiln's lines for the page at `rel`, whichever way its file is named (about.html, about/index.html): the page is there again. The same text when it has none. */
export function withoutForward(text, rel) {
  const [at] = addressesOf(rel), own = new Set(at ? [at, `${at}/`, `${at}.html`, `${at}/index.html`] : []), lines = String(text ?? '').split('\n'), out = [];
  if (!own.size) return String(text ?? '');
  for (let i = 0; i < lines.length; i++) {
    if (!ownLine(lines[i])) { out.push(lines[i]); continue; }
    let to = i + 1;
    while (to < lines.length && own.has(fromOf(lines[to]))) to++;
    if (to === i + 1) out.push(lines[i]); else i = to - 1;   // another page's: it stays, with its comment
  }
  return out.join('\n');
}

/** Can the address of the page at `rel` be led on in this `_redirects`? Not when it cannot be written there, or when the site has lines of its own for it. */
export const canForward = (text, rel) => withForward(text, rel, '/') !== null;

/** Does Kiln's own forwarding, and nothing else, hold this page's address? */
export const forwardedByKiln = (text, rel) => withoutForward(text, rel) !== String(text ?? '');

/**
 * `_redirects` with the address of the page at `rel` leading to `to` (an
 * address of this site). They stand at the top: the first line that fits is
 * the one that counts, and a site may end its file with a line for everything.
 * Null when there is nothing to write: an address that cannot be named, one
 * that would lead to itself, or a file that has a line of its own for it.
 */
export function withForward(text, rel, to, mark = MARK) {
  const place = (p) => placeOf(p, 'index.html');
  const had = withoutForward(text, rel);
  const taken = new Set(had.split('\n').map(fromOf).filter(Boolean));
  const mine = addressesOf(rel).filter(a => !taken.has(a));
  if (!mine.length || !/^\/(?!\/)\S*$/.test(String(to)) || place(to) === null || place(to) === placeOf(mine[0], 'index.html')) return null;
  // The page it leads to is itself led somewhere: a visitor could go round in a circle.
  if (place(to) && [to, to.replace(/\/$/, ''), `${to.replace(/\/$/, '')}/`].some(a => taken.has(a))) return null;
  const eol = /\r\n/.test(had) ? '\r\n' : '\n';
  return [mark, ...mine.map(a => `${a} ${to} 301`)].join(eol) + eol + had;
}

/**
 * `_redirects` once the page at `rel` has the address of the file `to`: what
 * led to the page leads to it there, Kiln's lines and the site's own; Kiln's
 * lines for the new address go, since the page is there; and, with `leadOn`,
 * the old address leads to the new one. `check`: only what would be in the way.
 */
export function withMoved(text, rel, to, { leadOn = false, check = false } = {}) {
  const place = (p) => placeOf(p, 'index.html'), at = (r) => place('/' + String(r).split('/').map(encodeURIComponent).join('/'));
  const from = at(rel), last = (p) => p.split('/').pop(), had = String(text ?? '');
  // Lines of Kiln's own for the new address go when they lead to this very page; any other says that the address is taken.
  const lines = had.split('\n'), here = new Set(addressesOf(to)), out = [];
  for (let i = 0; i < lines.length; i++) {
    let n = i + 1;
    if (ownLine(lines[i])) while (n < lines.length && here.has(fromOf(lines[n])) && place(lines[n].trim().split(/\s+/)[1] || '') === from) n++;
    if (ownLine(lines[i]) && n > i + 1) { i = n - 1; continue; }
    out.push(lines[i]);
  }
  if (check) return out.join('\n');
  const led = out.map(line => {
    const m = /^(\s*[^\s#]\S*\s+)(\/(?!\/)\S*)(.*)$/s.exec(line);
    return m && !m[2].includes(':') && place(m[2]) === from ? m[1] + (withLast(m[2], last(from), last(at(to))) ?? m[2]) + m[3] : line;
  }).join('\n');
  const href = '/' + String(to).replace(/(^|\/)index\.html?$/i, '$1').split('/').map(encodeURIComponent).join('/');
  return (leadOn && withForward(led, rel, href, MOVED)) || led;
}

// ─── A small page that leads on, for a host that reads no `_redirects` ───────

const SMALL_MARK = 'kiln-moved';
/** Every small page is this long, so that a list of the site's files is enough to know which few to look into. */
const SMALL_BYTES = 1789;

/** The file for the address of the page at `rel` once it is at `to`. Its addresses are written from where it is, so they hold wherever the site begins. */
export function forwardingPage(rel, to) {
  const at = relativeTo(rel, String(to).replace(/(^|\/)index\.html?$/i, '$1')).split('/').map(s => (s === '..' || s === '.' ? s : encodeURIComponent(s))).join('/');
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>This page has a new address</title>
<meta name="${SMALL_MARK}" content="${escAttr(at)}">
<link rel="canonical" href="${escAttr(at)}">
<script>location.replace(${JSON.stringify(at).replace(/</g, '\\u003c')} + location.search + location.hash)</script>
<meta http-equiv="refresh" content="0; url=${escAttr(at)}">
</head>
<body>
<p><a href="${escAttr(at)}">This page has a new address</a></p>
</body>
</html>
`;
  return page + ' '.repeat(Math.max(0, SMALL_BYTES - 1 - page.length)) + '\n';
}
/** Where a small page leads, as it is written there; '' for any other page. */
export const leadsAway = (html) => new RegExp(`<meta name="${SMALL_MARK}" content="([^"]+)">`).exec(String(html ?? '').slice(0, SMALL_BYTES))?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&') || '';
/** Of a site's files with their sizes, the small pages. `read(rel)` answers a file's text. */
export async function smallPages(files, read) {
  const maybe = [...files].filter(([rel, size]) => Number(size) === SMALL_BYTES && /\.html?$/i.test(rel)).map(([rel]) => rel).slice(0, 60);
  const are = await Promise.all(maybe.map(async rel => !!leadsAway(await read(rel).catch(() => ''))));
  return maybe.filter((rel, i) => are[i]);
}

/** Where visitors may be sent, for the question: the home page first, then the site's other pages. `start` is the one a page like this most likely belongs to: the page of its own folder, or the home page. */
export function forwardChoices(pages, rel, hrefOf) {
  const mine = placeOf(hrefOf(rel), 'index.html');
  const others = pages.filter(p => p !== rel && placeOf(hrefOf(p), 'index.html')).map(p => ({ href: hrefOf(p), place: placeOf(hrefOf(p), 'index.html') }))
    .filter(p => p.place !== mine && !/^(?:404|kiln|members)(?:\/|$)/.test(p.place)).sort((a, b) => (a.href < b.href ? -1 : 1));
  const up = mine.split('/').slice(0, -1).join('/');
  return { places: [{ href: '/', name: 'The home page' }, ...others.map(p => ({ href: p.href, name: readable(p.href) }))], start: (up && others.find(p => p.place === up)?.href) || '/' };
}
const readable = (href) => { try { return decodeURI(href); } catch { return href; } };
