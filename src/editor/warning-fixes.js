/**
 * What a warning in the publish sheet can do about itself.
 *
 * The sheet said "This picture has no description" or "The link goes nowhere"
 * and offered "Show me": the sheet closed, the page scrolled, and the person
 * had to find the control and then press Publish again. Most of these are one
 * answer or one press. The answer is given in the sheet, and is an edit like
 * any other: it is in the before and after above it, and Undo takes it back.
 *
 * These are the changes to a part's HTML and the guesses at what was meant.
 * They count pictures and links exactly as publish-sheet.js does when it
 * finds the trouble (imageSources, linkProblems), so the one that is changed
 * is the one that was named. Pure, tested in node.
 */

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** One attribute of a tag: its name, and its value in any of the three ways to write one. */
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
/** The tag with this attribute, in the place of the one it has. Read one attribute after the other, so that the same word inside another's value ("Photo alt view") is not taken for it. */
function setAttr(tag, name, value) {
  const [, start, body, end] = /^(<[a-z][^\s\/>]*)([\s\S]*?)(\s*\/?>)$/i.exec(tag) || [];
  if (start === undefined) return tag;
  const put = `${name}="${esc(value)}"`;
  let had = false;
  const now = body.replace(ATTR, (one, n) => { if (had || n.toLowerCase() !== name) return one; had = true; return put; });
  return had ? `${start}${now}${end}` : `${start}${body.trimEnd()} ${put}${end.trim() === '/>' ? ' />' : '>'}`;
}
const nth = (html, re, n, fn) => { let i = -1; return String(html ?? '').replace(re, (...m) => (++i === n ? fn(...m) : m[0])); };

const IMG = () => /<img\b[^>]*>/gi, LINK = () => /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

/** The picture at place `n` described. */
export const withAlt = (html, n, alt) => nth(html, IMG(), n, (tag) => setAttr(tag, 'alt', String(alt).replace(/\s+/g, ' ').trim()));
/** The link at place `n` taken off; its words stay. */
export const withoutLink = (html, n) => nth(html, LINK(), n, (m, attrs, inner) => inner);
/** The link at place `n` with another address. */
export const withHref = (html, n, href) => nth(html, LINK(), n, (m) => m.replace(/^<a\b[^>]*>/i, (tag) => setAttr(tag, 'href', href)));

/** How many single letters apart two words are, up to `cap` (then `cap + 1`). */
function apart(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(row[b.length], cap + 1);
}
const plain = (s) => { let t = String(s); try { t = decodeURIComponent(t); } catch { /* as it is */ } return t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''); };
/** The one `name` in `names` that was surely meant, or null: the same but for case, dashes or an ending, else a slip of a letter or two. */
function meant(name, names) {
  const bare = (s) => plain(s).replace(/[^\p{L}\p{N}]+/gu, '');
  const want = bare(name);
  if (!want) return null;
  const same = names.filter(n => bare(n) === want);
  if (same.length) return same.length === 1 ? same[0] : null;
  const cap = want.length < 4 ? 0 : want.length < 8 ? 1 : 2;
  const near = names.map(n => [apart(want, bare(n), cap), n]).filter(([d]) => d <= cap).sort((a, b) => a[0] - b[0]);
  return near.length && (near.length === 1 || near[0][0] < near[1][0]) ? near[0][1] : null;
}

/**
 * The page of the site a dead address was surely meant to be, as
 * { path, tries }: its file, and the addresses it may have, the one written
 * like the dead address first (with .html or without). null when no page, or
 * more than one, is close. `pages` are the site's files ("about/index.html"),
 * `root` the folder the site is served from.
 */
export function meantPage(pathname, pages, root = '') {
  const lead = root ? root.replace(/\/+$/, '') + '/' : '';
  const nameOf = (p) => p.replace(/\/index\.html?$/i, '').replace(/\.html?$/i, '');
  const list = pages.filter(p => p.startsWith(lead) && /\.html?$/i.test(p)).map(p => ({ path: p, name: nameOf(p.slice(lead.length)) })).filter(p => p.name && p.name !== 'index');
  const want = nameOf(pathname.replace(/^\/+|\/+$/g, ''));
  if (!want) return null;
  const last = (s) => s.split('/').pop();
  const name = meant(want, list.map(p => p.name))
    // the same page in another folder: /menu for /food/menu
    ?? (() => { const l = meant(last(want), [...new Set(list.map(p => last(p.name)))]); const at = list.filter(p => last(p.name) === l); return at.length === 1 ? at[0].name : null; })();
  if (!name) return null;
  const { path } = list.find(p => p.name === name);
  const file = '/' + path.slice(lead.length), code = (s) => s.split('/').map(encodeURIComponent).join('/');
  const full = /\/index\.html?$/i.test(file) ? file.replace(/index\.html?$/i, '') : file;
  const short = '/' + name;
  return { path, tries: [...new Set((/\.html?$/i.test(pathname) || full.endsWith('/') ? [full] : [short, full]).map(code))] };
}

/** The part of the page a dead "#name" was surely meant to be, or null. */
export function meantPart(id, ids) {
  return meant(id, [...new Set(ids)].filter(i => i && i !== id));
}
