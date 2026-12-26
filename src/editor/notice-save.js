/**
 * Putting the notice on every page of the site, changing it, or taking it off
 * (the panel is notice-panel.js, the notice itself src/site-notice.js).
 *
 * As with the site menu (menu-save.js), every page is read at one commit and
 * all of them are written as ONE change on exactly that commit: either every
 * page has the notice or none has. When somebody publishes meanwhile, it is
 * worked out again with their words in place (commitFresh).
 *
 * Pure of the page, and tested in node (test/site-notice.test.js).
 */
import { commitFresh } from '../github.js';
import { noticeHtml, withNotice } from '../site-notice.js';
import { MENU_PAGES_MAX } from './menu-save.js';

const AT_ONCE = 6;
const BOM = '\ufeff';
// Sign-in pages, and the files other services ask a site to keep.
const NOT_HERE = /^(?:kiln|members-login|google[0-9a-f]{8,}|bingsiteauth|yandex_\w+)\.html?$/i;
const NOT_IN = new Set(['node_modules', 'dist', 'functions', 'assets', 'wp-content', 'wp-includes', 'wp-json', 'wp-admin', 'cdn-cgi']);

/** Is this file (its path from the top of the site) one that has the notice? The files new pages are made from are. */
function hasNotice(rel) {
  const segs = rel.split('/'), file = segs.pop();
  if (!/\.html?$/i.test(file)) return false;
  if (rel.startsWith('_templates/')) return segs.length === 1 && !/^post-card\./i.test(file);
  return !NOT_HERE.test(file) && !/^[_.]/.test(file) && !/^kiln\/index\.html?$/i.test(rel) && !segs.some(s => /^[_.]/.test(s) || NOT_IN.has(s));
}

/**
 * The pages one change writes, { pages: [{ path, sha }], of }: `of` is how
 * many the site has. On a site with more than one change may hold, the page
 * the person is on comes first (so a notice that is seen can always be taken
 * off there), then the home page, the files new pages are made from, and the
 * rest from the top of the site down.
 */
export function noticePages(tree, { root = '', here = '' } = {}) {
  const top = String(root).replace(/^\/+|\/+$/g, ''), lead = top ? `${top}/` : '';
  const all = ((tree && tree.tree) || []).filter(t => t.type === 'blob' && typeof t.path === 'string' && t.path.startsWith(lead) && hasNotice(t.path.slice(lead.length)));
  const rank = ({ path }) => { const rel = path.slice(lead.length); return path === here ? 0 : /^index\.html?$/i.test(rel) ? 1 : rel.startsWith('_templates/') ? 2 : 2 + rel.split('/').length; };
  const pages = all.map(({ path, sha }) => ({ path, sha })).sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1)).slice(0, MENU_PAGES_MAX);
  return { pages, of: all.length };
}

/** A page in an old encoding cannot be written back as it is, so it is left alone. */
const readable = (read, p) => read(p.path, p.sha).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });

/**
 * `notice` as { text, href, until, color }, or null to take it off. Returns
 *   changed  each page written, { path, text }
 *   same     how many needed no change
 *   left     how many were left alone: they could not be read, or their notice was changed by hand
 *   of, looked  how many pages the site has, and how many this change looked at
 *   tooMany  GitHub names only a part of this repository's files: nothing was written
 *   commit   null when nothing was written
 * Throws what a request threw; nothing has been written then.
 */
export async function saveNoticeEverywhere({ gh, repo, branch, root = '', here = '', notice, onStep = () => {}, wait }) {
  onStep({ step: 'finding' });
  const piece = notice ? noticeHtml(notice) : '';
  return commitFresh(gh, repo, branch, async ({ list, read }) => {
    const tree = await list();
    if (tree?.truncated) return { files: [], tooMany: true, changed: [], same: 0, left: 0, of: 0, looked: 0 };
    const { pages, of } = noticePages(tree, { root, here });
    const files = [], changed = [];
    let same = 0, left = 0;
    for (let i = 0; i < pages.length; i += AT_ONCE) {
      onStep({ step: 'reading', done: Math.min(i + AT_ONCE, pages.length), of: pages.length });
      const some = pages.slice(i, i + AT_ONCE), read6 = await Promise.all(some.map(p => readable(read, p)));
      for (const [j, f] of read6.entries()) {
        const after = f && withNotice(f.text, piece);
        if (typeof after !== 'string') { if (!f || /<body[\s>]/i.test(f.text)) left++; continue; }   // a piece of HTML that is no page is not spoken of
        if (after === f.text) { same++; continue; }
        changed.push({ path: some[j].path, text: after });
        files.push({ path: some[j].path, text: (f.bom ? BOM : '') + after });
      }
    }
    if (files.length) onStep({ step: 'committing', pages: files.length });
    const n = `${files.length} page${files.length === 1 ? '' : 's'}`;
    return { files, message: notice ? `Put a notice on ${n} (via Kiln)\n\n${notice.text}` : `Take the notice off ${n} (via Kiln)`, changed, same, left, of, looked: pages.length };
  }, wait ? { wait } : {});
}
