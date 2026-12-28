/**
 * Does the live site come from the files Kiln would change?
 *
 * Before a GitHub site is added, the look reads the live home page (with the
 * same care as "Check this site": sitecheck.js `visit`) and the files Kiln's
 * first commit would change, and says whether the live page's words are in
 * those files. When they are not, Kiln's two lines would go into files the
 * live site does not use: the live site may be built from another folder,
 * another branch or work that was never committed. The wizard says so before
 * anything is made. This informs only; it never refuses anything.
 *
 *   liveMatch   { state: 'match' | 'differs' | 'unknown', address, file, why, found, checked }
 *
 * What is compared: the live page's title and up to 12 longer lines of its
 * words (headings, paragraphs, links, list items), against the text of the
 * pages Kiln would add its lines to. For a site Astro builds, Kiln changes the
 * layout files, and the home page's own words are in src/pages, so the home
 * page's source file is read too (one to three requests to GitHub).
 *
 *   match     the title or at least two of the lines are in those files, or
 *             the live page loads Kiln already
 *   differs   three or more lines were read, none of them and not the title
 *             are in those files, and Kiln read every page it would change
 *   unknown   anything else: no address, the page did not answer, there was
 *             too little to compare, nothing would be changed, GitHub did not
 *             answer (`why` says which)
 */
import { kilnScript } from '../src/page-tags.js';
import { visit } from './sitecheck.js';
import { gh, refPath } from './prepare.js';

const MAX_LINES = 12;
const MAX_FILES = 60;       // files compared at most, the shallowest first
const MIN_LINE = 20;        // characters: shorter lines ("Home", "Read more") prove nothing
const MAX_LINE = 240;
const ASTRO_HOME = ['src/pages/index.astro', 'src/pages/index.md', 'src/pages/index.mdx', 'src/pages/index.html'];

const BLOCK = /^<\/?(?:p|h[1-6]|li|ul|ol|div|section|header|footer|nav|main|article|aside|br|hr|td|th|tr|table|title|button|figcaption|blockquote|dt|dd|dl|form|label|option|a)\b/i;
/** The words with the tags taken out, a new line where a block begins or ends. One walk: text full of "<p=" and no ">" cost seconds before. */
function untagged(src, instead = (tag) => (BLOCK.test(tag) ? '\n' : '')) {
  const out = [];
  let at = 0, from = 0;
  for (;;) {
    const i = src.indexOf('<', from);
    if (i < 0) break;
    if (!/[a-z/!?]/i.test(src[i + 1] || '')) { from = i + 1; continue; }   // "a < b" is no tag
    const end = src.indexOf('>', i);
    if (end < 0) break;
    out.push(src.slice(at, i), instead(src.slice(i, i + 14)));
    at = from = end + 1;
  }
  out.push(src.slice(at));
  return out.join('');
}
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', copy: '©', middot: '\u00b7', bull: '\u2022', laquo: '\u00ab', raquo: '\u00bb', reg: '\u00ae', trade: '\u2122', times: '\u00d7' };

/** Entities written out, so "Tom &amp; Ann" in a file and "Tom & Ann" on a page are the same words. */
function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return all; }
    }
    return NAMED[e.toLowerCase()] ?? all;
  });
}
/** Lower case, curly quotes made straight, every run of space one space. */
const plain = (text) => decode(text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
/** Code, drawings and comments taken out. One walk: a page full of "<style " with no end cost two seconds before. */
function withoutCode(html) {
  const src = String(html).replace(/<!--[\s\S]*?(?:-->|$)/g, ' ');
  const open = /<(script|style|noscript|svg|template)\b/gi, endless = new Set(), out = [];
  let at = 0;
  for (let m; (m = open.exec(src));) {
    const name = m[1].toLowerCase();
    if (endless.has(name)) continue;
    const close = new RegExp(`</${name}\\s*>`, 'gi');
    close.lastIndex = open.lastIndex;
    if (!close.exec(src)) { endless.add(name); continue; }
    out.push(src.slice(at, m.index), ' ');
    at = open.lastIndex = close.lastIndex;
  }
  out.push(src.slice(at));
  return out.join('');
}

/** The live page's title and its longer lines of words, in the order they come. */
export function livePieces(html) {
  const src = withoutCode(html);
  const title = plain((/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(src) || [])[1] || '');
  const body = untagged(src.replace(/<head\b[\s\S]*?<\/head\s*>/i, ' '));
  const seen = new Set(), lines = [];
  for (const raw of body.split('\n')) {
    const line = plain(raw);
    if (line.length < MIN_LINE || line.length > MAX_LINE || line.split(' ').length < 3 || seen.has(line) || line === title) continue;
    seen.add(line);
    lines.push(line);
    if (lines.length >= MAX_LINES) break;
  }
  return { title: title.length >= 4 ? title : '', lines };
}

/** A file's words two ways: as written (a title in an attribute, words in a script) and with its tags taken out. */
function wordsOf(text) {
  const src = withoutCode(text).replace(/<(script|style)\b[^>]*>/gi, ' ');
  return [plain(String(text)), plain(untagged(src, () => ' ')), plain(untagged(src, () => ''))];
}

/**
 * Compares a live page with files: `files` is [{ path, text }]. Answers
 * { state, file, found, checked, title_found }; `file` is the file that holds
 * the most of the live page's words, or (differs) the home page Kiln would change.
 */
export function compareLive(html, files, { complete = true } = {}) {
  if (kilnScript(html) !== null) return { state: 'match', why: 'kiln_live', file: null, found: 0, checked: 0, title_found: false };
  const { title, lines } = livePieces(html);
  const read = files.map(f => ({ path: f.path, words: wordsOf(f.text || '') }));
  const has = (piece) => read.filter(f => f.words.some(w => w.includes(piece))).map(f => f.path);
  const titleIn = title ? has(title) : [];
  const tally = new Map();
  let found = 0;
  for (const l of lines) {
    const where = has(l);
    if (where.length) found++;
    for (const p of where) tally.set(p, (tally.get(p) || 0) + 1);
  }
  for (const p of titleIn) tally.set(p, (tally.get(p) || 0) + 1);
  const best = [...tally.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] || null;
  const out = { file: best, found, checked: lines.length, title_found: titleIn.length > 0 };
  if (titleIn.length || found >= Math.min(2, lines.length) && found > 0) return { state: 'match', ...out };
  if (lines.length >= 3 && found === 0 && complete) return { state: 'differs', ...out, file: homeOf(files.map(f => f.path)) };
  return { state: 'unknown', why: lines.length < 3 && !title ? 'too_little' : 'unsure', ...out };
}

/** The file that most likely makes the home page: the shallowest index.html, or else the shallowest file. */
export function homeOf(paths) {
  const depth = (p) => p.split('/').length;
  const byDepth = [...paths].sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1));
  return byDepth.find(p => /(^|\/)index\.html?$/i.test(p)) || byDepth.find(p => /(^|\/)index\.[a-z]+$/i.test(p)) || byDepth[0] || null;
}

const unknown = (address, why) => ({ state: 'unknown', address, why, file: null, found: 0, checked: 0 });

/** Starts reading the live home page; the look starts this before it reads the repository, and hands the promise on. */
export function readLive(origin, { visitImpl = visit } = {}) {
  if (!origin) return null;
  return visitImpl(`${origin}/`, { read: true }).catch(() => ({ problem: 'no_answer' }));
}

/**
 * The look's `live_match`. `page` is what readLive answered, `plan` what
 * planPrepare answered for the repository. Never throws.
 */
export async function liveMatch({ origin, page, plan, token, repo }) {
  if (!origin) return unknown(null, 'no_address');
  if (!plan || plan.state !== 'ready' || !Array.isArray(plan.changes) || !plan.changes.length) return unknown(origin, 'nothing_to_change');
  let got;
  try { got = await page; } catch { got = null; }
  if (!got || got.problem || got.status !== 200 || typeof got.text !== 'string') return unknown(origin, 'not_reachable');
  // The shallowest pages first, and at most MAX_FILES of them: the home page is among the first.
  const depth = (p) => p.split('/').length;
  const changed = [...plan.changes].sort((a, b) => depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : 1));
  const files = changed.slice(0, MAX_FILES).map(c => ({ path: c.path, text: c.text }));
  // A site Astro builds: Kiln changes the layout, and the home page's own words are in its source page.
  if (plan.astro) {
    for (const path of ASTRO_HOME) {
      try {
        const r = await gh(token, 'GET', `/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${refPath(plan.branch || 'main')}`, null, 'application/vnd.github.raw');
        if (r.status === 404) continue;
        if (!r.ok) return unknown(origin, 'github');
        files.push({ path, text: await r.text() });
        break;
      } catch { return unknown(origin, 'github'); }
    }
  }
  // Pages that have Kiln already were not read again for the plan; without them, "not there" is not certain.
  // An app React draws holds its words in many components, which are not read here: its title can match, but nothing can be ruled out.
  const complete = !plan.react && changed.length <= MAX_FILES && !(plan.pages && plan.pages.already > 0) && !(plan.astro && plan.astro.already > 0);
  const out = compareLive(got.text, files, { complete });
  const home = homeOf(plan.changes.map(c => c.path));
  return { state: out.state, address: origin, file: out.state === 'differs' ? home : (out.file || home),
    ...(out.why ? { why: out.why } : {}), found: out.found, checked: out.checked, title_found: out.title_found };
}
