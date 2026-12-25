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
import { placeOf } from './post-list.js';

export const FORWARDS_FILE = '_redirects';

const MARK = '# Kiln: a deleted page. Its address leads on:';
const ownLine = (line) => line.trim() === MARK;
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
  // Cloudflare stands in front of other hosts too, and those leave their own marks on what they answer.
  const others = ['x-github-request-id', 'x-vercel-id', 'x-served-by', 'x-amz-request-id', 'x-amz-cf-id', 'x-render-origin-server', 'fly-request-id', 'x-goog-generation', 'x-powered-by', 'via'];
  return /cloudflare/i.test(said('server')) && !others.some(said);
}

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
export function withForward(text, rel, to) {
  const place = (p) => placeOf(p, 'index.html');
  const had = withoutForward(text, rel);
  const taken = new Set(had.split('\n').map(fromOf).filter(Boolean));
  const mine = addressesOf(rel).filter(a => !taken.has(a));
  if (!mine.length || !/^\/(?!\/)\S*$/.test(String(to)) || place(to) === null || place(to) === placeOf(mine[0], 'index.html')) return null;
  // The page it leads to is itself led somewhere: a visitor could go round in a circle.
  if (place(to) && [to, to.replace(/\/$/, ''), `${to.replace(/\/$/, '')}/`].some(a => taken.has(a))) return null;
  const eol = /\r\n/.test(had) ? '\r\n' : '\n';
  return [MARK, ...mine.map(a => `${a} ${to} 301`)].join(eol) + eol + had;
}

/** A sitemap without the page at `rel`. The same text when it is not in it. */
export function withoutFromSitemap(xml, rel) {
  const place = placeOf('/' + String(rel).split('/').map(encodeURIComponent).join('/'), 'index.html');
  if (!place) return xml;
  return String(xml).replace(/[ \t]*<url>(?:(?!<\/url>)[\s\S])*<\/url>[ \t]*\r?\n?/gi, (entry) => {
    const loc = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/i.exec(entry)?.[1].replace(/&amp;/g, '&');
    let at = null;
    try { at = loc && placeOf(new URL(loc).pathname, 'index.html'); } catch { /* not an address: left */ }
    return at === place ? '' : entry;
  });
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
