/**
 * Saving the site menu to every page (the Site menu tool in main.js).
 *
 * The menu is written into each page's own file, so a save reads every page,
 * puts the new menu into the ones that carry it, and commits them all as ONE
 * change: either every page has the new menu or none has. Nothing is written
 * until every page has been read, so a refusal part-way (the service or
 * GitHub saying "asked too often", a page that cannot be read) leaves the site
 * exactly as it was.
 *
 * It asks as little as it can, because every request counts towards what the
 * Kiln service and GitHub allow in a minute: two to see where the site is,
 * one to list the files, one to read each page, and three to commit, however
 * many pages changed (the pages' new text rides in the request that builds
 * the tree, see commitFilesOn). For a site of N pages that is N + 6 requests,
 * where it used to be 2N + 6.
 *
 * A page whose menu comes out as it already is, is not written at all: its
 * file is not in the commit, and a save that changes nothing makes no commit.
 *
 * Pure of the page: everything it needs is handed in, so it is tested in node
 * (test/menu-save.test.js).
 */
import { indexHtml } from '../engine.js';
import { commitFresh, patient, WAITS } from '../github.js';

/** No more pages than this go into one change of the site. A larger site gets several, one after the other. */
export const MENU_PAGES_MAX = 100;
/** The most pages a save looks at. */
const LOOKED_MAX = 1000;

/** The pages of a repository's file listing that one change of the menu looks at: as many as it holds of those not in `done`. */
export function menuPages(tree, done = new Set()) {
  return ((tree && tree.tree) || [])
    .filter(t => t.type === 'blob' && typeof t.path === 'string' && t.path.endsWith('.html'))
    .map(t => t.path)
    .filter(p => !done.has(p))
    .slice(0, Math.max(0, Math.min(MENU_PAGES_MAX, LOOKED_MAX - done.size)));
}

/** How many requests one save of the menu makes on a site of `pages` pages. */
export const menuSaveRequests = (pages) => pages + 6;

/** The line the dialog shows for each step of a save. */
export function menuStepText(step) {
  if (step.step === 'finding') return 'Step 1 of 3 · Finding the site’s pages…';
  if (step.step === 'reading') return `Step 1 of 3 · Reading the site’s pages… ${step.done}/${step.of}`;
  if (step.step === 'waiting') return WAITS;
  if (step.step === 'committing') return `Saving the menu on ${step.pages} page${step.pages === 1 ? '' : 's'} as one change…`;
  return '';
}

/** Said when a save finds every page's menu already as the dialog has it. */
export const MENU_SAME = 'The menu is already like this on every page, so nothing was saved.';

/** The inside of the menu `menuKey` as a page's text holds it, or null when the page has no such menu. */
export function menuInner(text, menuKey) {
  const field = indexHtml(text).fields.get(menuKey);
  return field && field.inner ? text.slice(field.inner.start, field.inner.end) : null;
}

/**
 * Put the menu `menuKey` on every page that has it, as one commit. The new
 * inside of each page's menu is `rewrite(inside now, path)`, worked out from
 * that page's own text (menu-links.js), or `newInner` for every page alike
 * when no `rewrite` is given. Returns { changed, skipped, same, commit }:
 * `changed` is each page with its new text, `skipped` how many pages had no
 * such menu, `same` how many had it and needed no change (they are not
 * written), and `commit` is null when no page changed (nothing was written).
 * Throws what a request threw; nothing has been written unless the commit
 * itself was made. On a site of more pages than one change holds, an error
 * after the first change leaves those pages written, and says so (`partly`:
 * how many): the same save again goes on with the rest.
 *
 * Every page is read at the commit the change is made on. When somebody
 * publishes while the pages are being read, nothing is written and it is done
 * again with their words in place (commitFresh): a menu save never puts a
 * page's older words back.
 *
 * `applyEdits` is the engine's own; `onStep` is told
 * { step: 'finding' | 'reading' | 'committing' }; `wait` is for the tests.
 */
export async function saveMenuEverywhere({ gh, repo, branch, menuKey, newInner, rewrite, applyEdits, onStep = () => {}, wait }) {
  onStep({ step: 'finding' });
  const sum = { changed: [], skipped: 0, same: 0, commit: null };
  const slow = patient(gh, { onWait: () => onStep({ step: 'waiting' }), wait }), done = new Set();   // by name: somebody may add or delete a page meanwhile
  for (let more = true; more; ) {
    let part;
    try { part = await oneChange({ gh: slow, repo, branch, menuKey, newInner, rewrite, applyEdits, onStep, wait, done }); }
    catch (err) { if (sum.commit) err.partly = sum.changed.length; throw err; }
    sum.changed.push(...part.changed); sum.skipped += part.skipped; sum.same += part.same; sum.commit = part.commit || sum.commit;
    for (const p of part.pages) done.add(p);
    more = part.more;
  }
  return sum;
}

function oneChange({ gh, repo, branch, menuKey, newInner, rewrite, applyEdits, onStep, wait, done }) {
  return commitFresh(gh, repo, branch, async ({ list, read }) => {
    const tree = await list();
    const shas = new Map(((tree && tree.tree) || []).map(t => [t.path, t.sha]));
    const pages = menuPages(tree, done), more = menuPages(tree, new Set([...done, ...pages])).length > 0;
    const changed = [], marked = new Set();   // a file that begins with a byte order mark keeps it
    let skipped = 0, same = 0;
    for (let i = 0; i < pages.length; i++) {
      onStep({ step: 'reading', done: done.size + i + 1, of: done.size + pages.length });
      // A page in an older encoding is not written, here as elsewhere: it keeps the menu it has, and the others are saved.
      const file = await read(pages[i], shas.get(pages[i])).catch((err) => { if (err.code === 'NOT_UTF8') return null; throw err; });
      if (!file) { skipped++; continue; }
      if (file.bom) marked.add(pages[i]);
      let inner = newInner;
      if (rewrite) {
        const now = menuInner(file.text, menuKey);
        if (now === null) { skipped++; continue; }
        inner = rewrite(now, pages[i]);
        if (inner === now) { same++; continue; }
      }
      const result = applyEdits(file.text, [{ key: menuKey, html: inner }]);
      if (!result.applied.length) skipped++;
      else if (result.html === file.text) same++;
      else changed.push({ path: pages[i], text: result.html });
    }
    if (changed.length) onStep({ step: 'committing', pages: changed.length });
    return { files: changed.map(c => (marked.has(c.path) ? { ...c, text: '\ufeff' + c.text } : c)), message: `Update menu on ${changed.length} page${changed.length === 1 ? '' : 's'} (via Kiln)`, changed, skipped, same, pages, more };
  }, wait ? { wait } : {});
}
