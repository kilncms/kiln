/**
 * One thing changed on every page of a plain HTML site: its icon, or the
 * notice across the top.
 *
 * As with the site menu (menu-save.js), the pages are read at one commit and
 * all of them are written as ONE change on exactly that commit: either every
 * page has it or none has. When somebody publishes meanwhile, it is worked out
 * again with their words in place (commitFresh). A site with more pages than
 * one change holds gets several, one after the other, up to ALL_MAX pages.
 *
 * Pure of the page, and tested in node.
 */
import { commitFresh, patient } from '../github.js';
import { MENU_PAGES_MAX } from './menu-save.js';

const AT_ONCE = 6;
/** The most pages looked at: beyond it a site is better served by whoever builds it. */
export const ALL_MAX = 1000;
const BOM = '\ufeff';
// Sign-in pages, and the files other services ask a site to keep.
const NOT_HERE = /^(?:kiln|members-login|google[0-9a-f]{8,}|bingsiteauth|yandex_\w+)\.html?$/i;
const NOT_IN = new Set(['node_modules', 'dist', 'functions', 'assets', 'wp-content', 'wp-includes', 'wp-json', 'wp-admin', 'cdn-cgi']);

/** Is this file (its path from the top of the site) a page of the site? The files new pages are made from are. */
function isPage(rel) {
  const segs = rel.split('/'), file = segs.pop();
  if (!/\.html?$/i.test(file)) return false;
  if (rel.startsWith('_templates/')) return segs.length === 1 && !/^post-card\./i.test(file);
  return !NOT_HERE.test(file) && !/^[_.]/.test(file) && !/^kiln\/index\.html?$/i.test(rel) && !segs.some(s => /^[_.]/.test(s) || NOT_IN.has(s));
}

/**
 * The site's pages, { pages: [{ path, rel, sha }], of }: `of` is how many the
 * site has. The page the person is on comes first (so what is seen can always
 * be changed there), then the home page, the files new pages are made from,
 * and the rest from the top of the site down.
 */
export function everyPage(tree, { root = '', here = '' } = {}) {
  const top = String(root).replace(/^\/+|\/+$/g, ''), lead = top ? `${top}/` : '';
  const all = ((tree && tree.tree) || []).filter(t => t.type === 'blob' && typeof t.path === 'string' && t.path.startsWith(lead) && isPage(t.path.slice(lead.length)));
  const rank = ({ path, rel }) => (path === here ? 0 : /^index\.html?$/i.test(rel) ? 1 : rel.startsWith('_templates/') ? 2 : 2 + rel.split('/').length);
  const pages = all.map(({ path, sha }) => ({ path, rel: path.slice(lead.length), sha })).sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1)).slice(0, ALL_MAX);
  return { pages, of: all.length };
}

/** A page in an old encoding cannot be written back as it is, so it is left alone. */
const readable = (read, p) => read(p.path, p.sha).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });

/**
 * `change(text, rel)` answers a page's new text, the same text when it needs
 * nothing, or null when it is to be left alone. `message(pages)` names the
 * change ("12 pages"); `along` are files written with it, when any page is.
 * Returns
 *   changed  each page written, { path, text }
 *   same     how many needed no change
 *   left     how many were left alone: they could not be read, or `change` said so
 *   of, looked  how many pages the site has, and how many this change looked at
 *   tooMany  GitHub names only a part of this repository's files: nothing was written
 *   commit   the last one made; null when nothing was written
 *   tries    how often one change had to be worked out again, because somebody published meanwhile
 *   err      what stopped it after some pages were written already: the others are as they were
 * Throws what a request threw before anything was written.
 */
export async function changeEveryPage({ gh, repo, branch, root = '', here = '', change, message, along = [], onStep = () => {}, wait }) {
  onStep({ step: 'finding' });
  const sum = { changed: [], same: 0, left: 0, of: 0, looked: 0, tries: 0, commit: null };
  const slow = patient(gh, { onWait: () => onStep({ step: 'waiting' }), wait }), done = new Set();   // by name: somebody may add or delete a page meanwhile
  for (let more = true; more; ) {
    let part;
    try { part = await some({ gh: slow, repo, branch, root, here, change, message, along: sum.commit ? [] : along, onStep, wait, done }); }
    catch (err) { if (!sum.commit) throw err; return { ...sum, err }; }
    if (part.tooMany) return { ...sum, tooMany: true };
    sum.changed.push(...part.changed); sum.same += part.same; sum.left += part.left; sum.looked += part.paths.length; sum.of = Math.max(part.of, sum.looked); sum.tries = Math.max(sum.tries, part.tries || 1);
    sum.commit = part.commit || sum.commit;
    for (const p of part.paths) done.add(p);
    more = part.more;
  }
  return sum;
}

/** One change of them: as many of the pages not `done` as one change holds. */
function some({ gh, repo, branch, root, here, change, message, along, onStep, wait, done }) {
  return commitFresh(gh, repo, branch, async ({ list, read }) => {
    const tree = await list();
    if (tree?.truncated) return { files: [], tooMany: true, changed: [], same: 0, left: 0, of: 0, paths: [] };
    const { pages: all, of } = everyPage(tree, { root, here }), open = all.filter(p => !done.has(p.path)).slice(0, ALL_MAX - done.size), pages = open.slice(0, MENU_PAGES_MAX);
    const files = [], changed = [];
    let same = 0, left = 0;
    for (let i = 0; i < pages.length; i += AT_ONCE) {
      onStep({ step: 'reading', done: done.size + Math.min(i + AT_ONCE, pages.length), of: done.size + open.length });
      const six = pages.slice(i, i + AT_ONCE), got = await Promise.all(six.map(p => readable(read, p)));
      for (const [j, f] of got.entries()) {
        const after = f && change(f.text, six[j].rel);
        if (typeof after !== 'string') { if (!f || /<body[\s>]/i.test(f.text)) left++; continue; }   // a piece of HTML that is no page is not spoken of
        if (after === f.text) { same++; continue; }
        changed.push({ path: six[j].path, text: after });
        files.push({ path: six[j].path, text: (f.bom ? BOM : '') + after });
      }
    }
    if (files.length) { onStep({ step: 'committing', pages: files.length }); files.push(...along); }
    return { files, message: message(`${changed.length} page${changed.length === 1 ? '' : 's'}`), changed, same, left, of, paths: pages.map(p => p.path), more: open.length > pages.length };
  }, wait ? { wait } : {});
}
