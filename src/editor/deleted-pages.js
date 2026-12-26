/**
 * Bringing a deleted page back.
 *
 * Deleting a page said "History keeps it recoverable", and nothing in the
 * editor did it: History is opened from a page, and the page was gone. An
 * owner whose files Kiln keeps has no GitHub to go to either.
 *
 * Two places offer it now, to whoever may delete a page: "Deleted pages",
 * after the site's pages in Search & jump, and the dialog right after a delete.
 *
 * Which pages were deleted is read from the site's own changes, a bounded
 * piece at a time (deletedPager):
 *   - a delete made in Kiln names its page ("Delete about.html (via Kiln)"),
 *     so the list of changes is enough;
 *   - a page deleted some other way is one that was there at the oldest change
 *     read and is not there now, or that a change says it deleted. Each of
 *     those costs one question more: which change touched it last.
 * A page that is there again is not listed: its earlier versions are in its
 * own History. A page moved to another address, as it was, is not one either.
 *
 * Bringing one back (bringBack) is one ordinary change that adds one file: the
 * bytes the repository has for it from before the delete, never read as text,
 * so nothing in them can change. The write names no earlier file, which GitHub
 * refuses when there is one, so it can never go over a page made since.
 *
 * Everything but the dialog at the end runs in node (test/deleted-pages.test.js).
 */
import { getFile, putBinaryFile, decodeContent, encodeContent, branchHead, commitFilesOn, HeadMoved } from '../github.js';
import { linksBack } from './page-links.js';
import { keepNotice } from '../site-notice.js';
import { sitemapChanges } from './site-map.js';
import { blobSha, lastChangeUrl } from './draft-state.js';
import { movedIn } from './older-versions.js';
import { placeSaid } from './your-pages.js';
import { scheduledWhenLong } from './scheduled-changes.js';

export const COMMITS_PER_READ = 100;   // the most GitHub gives in one answer
export const READS_AT_ONCE = 3;        // one press reads this many answers at most: 300 changes
export const ASKED_AT_ONCE = 10;       // pages deleted some other way, looked up at one press
const OUTSIDE_AT_ONCE = 10;   // changes not made in Kiln whose pages are read at one press: the newest ones, and no more

/** The pages of a site by their files, as the editor's list of pages has them (main.js listSitePages). */
export function isSitePage(path) {
  return /\.html$/.test(path) && !/^_(templates|blocks)\//.test(path);
}

const firstLine = (message) => String(message ?? '').split('\n')[0].trim();
const named = (re, message) => { const m = re.exec(firstLine(message)); return m && isSitePage(m[1]) ? m[1] : ''; };

/** The page a change made in Kiln deleted, or ''. */
export const deletedPath = (message) => named(/^Delete (.+) \(via Kiln\)$/, message);
/** The page a change brought back, or ''. */
export const broughtBackPath = (message) => named(/^Bring back (.+) \(via Kiln\)$/, message);
export const bringBackMessage = (path) => `Bring back ${path} (via Kiln)`;

/** What a change in one page's own History did to the page `path` as a whole: 'gone', 'back' or ''. (The delete of another page may have taken a link out of it: '') */
export function pageEvent(message, path = '') {
  const gone = deletedPath(message), back = broughtBackPath(message);
  return path && (gone || back) !== path ? '' : gone ? 'gone' : back ? 'back' : '';
}

/** Whoever may delete a page (Page settings offers it to the owner only) may bring one back, where pages are files. */
export function offersDeletedPages({ mode, gh, sandbox, generated } = {}) {
  return mode === 'admin' && !!gh && !sandbox && !generated;
}

// ─── Which pages were deleted ────────────────────────────────────────────────

async function pagesAt(gh, repo, sha) {
  const t = await gh.request('GET', `/repos/${repo}/git/trees/${encodeURIComponent(sha)}?recursive=1`);
  const pages = new Map((t.tree || []).filter(e => e.type === 'blob' && isSitePage(e.path)).map(e => [e.path, e.sha]));
  return { pages, whole: !t.truncated };
}

const rowOf = (path, c) => ({
  path,
  sha: c.sha,
  from: (c.parents || []).map(p => p.sha),   // the change before the delete: the file is there
  by: String(c.commit?.author?.name || '').replace(/\s*\(via Kiln[^)]*\)\s*$/, '').trim(),
  when: c.commit?.author?.date || '',
});

/**
 * The deleted pages, newest first, a bounded piece of the site's changes at a time.
 *   next()  the next ones: [{ path, sha, from, by, when }]. May be none while there is more to read.
 *           A read that fails throws, and asking again goes on from there with nothing lost.
 *   done    true once the first change of the site has been read.
 *   read    how many changes have been read.
 */
export function deletedPager({ gh, repo, branch }) {
  let page = 0, read = 0, end = false, now = null;
  let oldest = null;           // read, and the pages it had not compared with today's yet
  const settled = new Set();   // listed already, or there again
  const ask = [];              // deleted some other way: by which change is still to be asked
  const outside = [];          // the changes before ones not made in Kiln: a page may have come and gone between two of them
  let rows = [];
  const maybe = (path) => {
    if (settled.has(path) || now.pages.has(path)) return;
    settled.add(path);
    ask.push(path);
  };
  return {
    get done() { return end && !ask.length && !oldest && !outside.length; },
    get read() { return read; },
    async next() {
      for (let i = 0, many = ask.length || oldest || outside.length ? 0 : READS_AT_ONCE; i < many && !end; i++) {
        const list = await gh.request('GET', `/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=${COMMITS_PER_READ}&page=${page + 1}`);
        // The site as it is at the newest change read, so that the two agree
        // even in the seconds after a delete, when GitHub may answer for the
        // branch with how it was.
        if (!now) now = list.length ? await pagesAt(gh, repo, list[0].sha) : { pages: new Map(), whole: true };
        page += 1;
        read += list.length;
        if (list.length < COMMITS_PER_READ) end = true;
        for (const c of list) {
          const message = c.commit?.message;
          const back = broughtBackPath(message);
          if (back) { if (now.whole) maybe(back); else settled.add(back); }   // (not there now: deleted again since, some other way)
          const moved = movedIn(message);
          if (moved) settled.add(moved.from);   // it is a page of the site still, at another address
          const gone = deletedPath(message);
          if (gone && !settled.has(gone) && !now.pages.has(gone)) { settled.add(gone); rows.push(rowOf(gone, c)); }
          else if (!gone) { const said = named(/^Delete (.+)$/, message); if (said) maybe(said); }
          // (the whole site taken back to an earlier day takes the pages made since off, and names none: whole-site.js)
          if ((!/\(via Kiln\)$/.test(firstLine(message)) || /^Whole site back to /.test(firstLine(message))) && c.parents?.[0]) outside.push(c.parents[0].sha);
        }
        oldest = list[list.length - 1] || oldest;
      }
      // Pages of the oldest change read that are not there now. One whose very
      // file is at an address that was not there then was moved.
      if (oldest && !now.whole) oldest = null;
      const compare = (then) => {
        const added = new Set([...now.pages].filter(([p]) => !then.pages.has(p)).map(([, sha]) => sha));
        for (const [path, sha] of then.pages) if (!added.has(sha)) maybe(path);
      };
      if (oldest) {
        compare(await pagesAt(gh, repo, oldest.sha));
        oldest = null;
      }
      // And the pages just before each change that came from elsewhere, a push or
      // GitHub itself: one that was added and removed by such changes is in none
      // of the above. The newest few of each press, so a site made by pushes is
      // not read for ever; a page this misses is still in the site's history.
      outside.length = now.whole ? Math.min(outside.length, OUTSIDE_AT_ONCE) : 0;
      const before = await Promise.all(outside.map(sha => pagesAt(gh, repo, sha)));
      outside.length = 0;
      before.forEach(compare);
      const some = ask.slice(0, ASKED_AT_ONCE);
      const last = await Promise.all(some.map(path => gh.request('GET', lastChangeUrl(repo, path, branch))));
      ask.splice(0, some.length);
      some.forEach((path, i) => { if (last[i]?.[0]) rows.push(rowOf(path, last[i][0])); });
      const out = rows.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));
      rows = [];
      return out;
    },
  };
}

// ─── Bringing one back ───────────────────────────────────────────────────────

const contents = (repo, path, ref, fresh = false) => `/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`
  + `?ref=${encodeURIComponent(ref)}${fresh ? `&cb=${Date.now().toString(36)}` : ''}`;
const ifThere = (asking) => asking.catch((err) => { if (err.status === 404) return null; throw err; });

/** The other file a host answers the same address with: about.html and about/index.html. '' when there is none. */
export function besideIt(path, root = '') {
  const r = String(root || '').replace(/^\/+|\/+$/g, '');
  if (path === (r ? `${r}/index.html` : 'index.html') || !isSitePage(path)) return '';
  return /\/index\.html$/.test(path) ? path.replace(/\/index\.html$/, '.html') : path.replace(/\.html$/, '/index.html');
}

/**
 * Put a deleted page's file back as it was. A row of the list (`sha` the
 * delete, `when`, and `from` the changes to read the file at), or `blob`: the
 * very file, when it was deleted a moment ago (`sha` is then the delete too,
 * when it took the page's links out). The links a delete took out come back in
 * the same change (page-links.js).
 *   { ok: true, commit, base64 }
 *   { ok: false, reason: 'taken', by }   there is a page at that address now, in the file `by`
 *   { ok: false, reason: 'back' }        the same page is there again already
 * Throws when it cannot be read or GitHub refuses for another reason. Nothing is written then.
 */
export async function bringBack({ gh, repo, branch, path, root = '', sha: gone = '', when = '', from = [], blob = '', hosts = [], today = '', wait = (ms) => new Promise(r => setTimeout(r, ms)), attempts = 4 }) {
  let sha = blob, base64 = '';
  if (gone && !blob) {
    // Made anew after this delete and then deleted some other way (a push):
    // that later delete is the one to go back to before.
    const last = (await gh.request('GET', lastChangeUrl(repo, path, branch)))[0];
    if (last && last.sha !== gone && !(Date.parse(last.commit?.author?.date) < Date.parse(when))
      && !(await ifThere(gh.request('GET', contents(repo, path, last.sha))))) from = rowOf(path, last).from;
  }
  for (const ref of sha ? [] : from) {
    const was = await ifThere(gh.request('GET', contents(repo, path, ref)));
    if (!was) continue;
    ({ sha } = was);
    base64 = was.content || '';
    // A page beside it since, at the same address: a visitor would get one of the two.
    const beside = besideIt(path, root);
    if (beside && await ifThere(gh.request('GET', contents(repo, beside, branch, true)))
      && !(await ifThere(gh.request('GET', contents(repo, beside, ref))))) return { ok: false, reason: 'taken', by: beside };
    break;
  }
  if (!sha) throw Object.assign(new Error('the page is not in the change before its delete'), { status: 404 });
  // (GitHub leaves a file over a megabyte out of the first answer)
  if (!base64) base64 = (await gh.request('GET', `/repos/${repo}/git/blobs/${sha}`)).content;
  base64 = base64.replace(/\s/g, '');
  // The notice on every page (site-notice.js) is the one of `today`, a page as it is now, not the one of the day this was deleted.
  let file = { path, sha };
  try {
    const was = decodeContent(base64), now = today ? keepNotice(today, was) : was;
    if (now !== was) { const text = (/^77u\//.test(base64) ? '\ufeff' : '') + now; base64 = encodeContent(text); sha = await blobSha(text); file = { path, base64 }; }
  } catch { /* a page in an old encoding comes back as it was */ }

  let left = 0;
  if (gone) {
    for (let t = 1; ; t++) {
      const head = await branchHead(gh, repo, branch);
      const links = await linksBack({ gh, repo, root, path, gone, head, hosts });
      if (links === null && t < attempts) { await wait(500 * t * t); continue; }
      left = links?.left || 0;
      const maps = await intoSitemap({ gh, repo, root, path, head, base64, links: links || [] });
      if (!links?.length && !maps.length) break;   // the page alone, below
      const is = await ifThere(gh.request('GET', contents(repo, path, head.sha)));
      if (is) return is.sha === sha ? { ok: false, reason: 'back' } : { ok: false, reason: 'taken', by: path };
      try { return { ok: true, commit: await commitFilesOn(gh, repo, branch, head, [file, ...(links || []), ...maps], bringBackMessage(path)), base64, left }; }
      catch (err) { if (!(err instanceof HeadMoved) || t >= attempts) throw err; }
    }
  }

  let refused = null, there = null;
  for (let i = 0; i < attempts; i++) {
    if (i) await wait(500 * i * i);
    try {
      const res = await putBinaryFile(gh, repo, path, { base64, branch, message: bringBackMessage(path) });
      return { ok: true, commit: res.commit || null, base64, left };
    } catch (err) {
      if (err.status !== 422 && err.status !== 409) throw err;
      refused = err;
    }
    // Refused because a file is there. Another one was made since, and stays.
    // The same one may be GitHub still answering with how things were a moment
    // ago (right after the delete), so that is asked again.
    there = await ifThere(gh.request('GET', contents(repo, path, branch, true)));
    if (there && there.sha !== sha) return { ok: false, reason: 'taken', by: path };
  }
  if (there) return { ok: false, reason: 'back' };
  throw refused;
}

/** The sitemap's entry of a page that comes back, when the change that brings it (`links`) does not hold the sitemap as it was. */
async function intoSitemap({ gh, repo, root: at, path, head, base64, links }) {
  const bare = String(at || '').replace(/^\/+|\/+$/g, ''), root = bare ? `${bare}/` : '', rel = path.slice(root.length);
  let html;
  try { html = decodeContent(base64); } catch { return []; }
  const tree = await gh.request('GET', `/repos/${repo}/git/trees/${head.tree}?recursive=1`);
  if (tree.truncated) return [];
  const files = new Map((tree.tree || []).filter(e => e.type === 'blob' && e.path.startsWith(root)).map(e => [e.path.slice(root.length), Number(e.size) || 0]));
  const file = (name) => getFile(gh, repo, root + name, head.sha).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });
  const changes = await sitemapChanges({ files, file, add: [{ rel, html }] });
  return changes.filter(c => !links.some(l => l.path === root + c.rel)).map(c => ({ path: root + c.rel, text: (c.bom ? '\ufeff' : '') + c.after }));
}

// ─── The words ───────────────────────────────────────────────────────────────

/** "Deleted by Rosa · Dec 3, 10:00 AM", with the year when it is not this one. */
export function deletedWho(row, { now = Date.now() } = {}) {
  const d = new Date(row.when);
  const known = !!row.when && !Number.isNaN(d.getTime());
  const year = known && d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {};
  return [`Deleted${row.by ? ` by ${row.by}` : ''}`, known ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', ...year, hour: 'numeric', minute: '2-digit' }) : '']
    .filter(Boolean).join(' · ');
}

export function takenWords(r, root = '') {
  return r.reason === 'back' ? 'This page is on the site again already.'
    : `There is a page at ${addressOf(r.by, root)} now, so this one was not brought back.`;
}

/** The address of a page's file on the site. */
const addressOf = (path, root = '') => { const said = placeSaid(path, root); return said.startsWith('/') ? said : '/'; };

/**
 * What was scheduled for the page stays scheduled while the page is gone (the
 * service waits for the page, up to 14 days past the time), so the row says it
 * before the page is brought back.
 */
export function scheduledNote(schedules, path, now = Date.now()) {
  const mine = (schedules || []).filter(s => s.path === path && Number(s.at)).sort((a, b) => a.at - b.at);
  if (!mine.length) return '';
  if (mine[0].at <= now) return 'A change to it was due while it was deleted, and goes out soon after the page comes back.';
  return `A change to it is still scheduled for ${scheduledWhenLong(mine[0].at, { now })}.`;
}

export const NOT_BROUGHT_BACK_LEAD = 'The page was not brought back.';
/** How long until the site has it again, said the same in both places: mostly some seconds, now and then a minute or two. */
export const BACK_WITHIN = 'usually in under a minute';
export const BROUGHT_BACK = `Brought back. It is going live, ${BACK_WITHIN}.`;
/** Said after it when the page is back and a link to it is not: a page was changed at that place since. */
export const leftWords = (n) => (n ? ` Its link is not back on ${n === 1 ? 'one page, which was' : `${n} pages, which were`} changed since. Add it there in Site menu or on the page.` : '');
const NONE = 'No deleted page was found.';
const OLDER = 'Show older';
const OLDER_READING = 'Reading…';

/**
 * The press of "Bring it back", in both places: the write, then the site is
 * watched for the page as after a publish (`watch`). `at`: the address the
 * page is being looked at, when it was deleted a moment ago. Answers '' when it is
 * back, or the sentence that says why it is not. Throws what bringBack throws.
 */
export async function bringPageBack(deps, row) {
  const { gh, repo, branch, root = '', hosts = [], sending, watch, wait, at = '', today = '' } = deps;
  const r = await sending(() => bringBack({ gh, repo, branch, root, hosts, today, ...row, ...(wait ? { wait } : {}) }));
  if (!r.ok) return takenWords(r, root);
  row.left = r.left || 0;
  let text = null;
  try { text = decodeContent(r.base64); } catch { /* a page that is not UTF-8: watched by its address alone */ }
  watch({ path: row.path, url: at || encodeURI(addressOf(row.path, root)), text, sha: r.commit?.sha, still: !!at || Date.now() - (Date.parse(row.when) || 0) < 180000 });
  return '';
}

/** "Deleted pages". `deps`: what bringPageBack takes, with modal, escapeHtml, stopped, notDone and schedules. */
export async function deletedPagesPanel(deps) {
  const { modal, escapeHtml, stopped, notDone, schedules, root } = deps;
  const m = modal(`
    <h3>Deleted pages</h3>
    <div id="kiln-dp" class="kiln-inv-list"><p class="kiln-dim">Loading…</p></div>
    <div class="kiln-hist-more" id="kiln-dp-more" style="display:none"><button type="button" class="kiln-btn-ghost">${OLDER}</button></div>
    <p class="kiln-np-step" id="kiln-dp-said" role="status"></p>`);
  const list = m.querySelector('#kiln-dp');
  const more = m.querySelector('#kiln-dp-more');
  const said = m.querySelector('#kiln-dp-said');
  const pager = deletedPager(deps);
  const waiting = Promise.resolve().then(schedules).catch(() => []);   // not known: nothing is said of them
  let shown = 0;

  const addRow = (row, scheduled) => {
    const url = addressOf(row.path, root);
    const note = scheduledNote(scheduled, row.path);
    const el = document.createElement('div');
    el.className = 'kiln-inv-row';
    el.innerHTML = `<span><strong>${escapeHtml(url)}</strong><small>${escapeHtml(deletedWho(row))}</small>${note ? `<small class="kiln-dp-note">${escapeHtml(note)}</small>` : ''}</span>
      <span class="kiln-hist-acts"><button type="button" class="kiln-btn-ghost" aria-label="Bring back ${escapeHtml(url)}">Bring it back</button></span>`;
    const btn = el.querySelector('button');
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Bringing it back…';
      said.textContent = '';
      let why = '';
      try { why = await bringPageBack(deps, row); }
      catch (err) {
        btn.disabled = false;
        btn.textContent = 'Bring it back';
        said.textContent = stopped(err, 'brought back') || notDone(NOT_BROUGHT_BACK_LEAD, err);
        return;
      }
      el.querySelector('.kiln-dp-note')?.remove();
      el.querySelector('small').textContent = why || BROUGHT_BACK + leftWords(row.left);
      el.querySelector('.kiln-hist-acts').remove();
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
    };
    list.append(el);
    shown++;
  };

  const read = async () => {
    const [rows, scheduled] = [await pager.next(), await waiting];
    if (!shown) list.textContent = '';
    rows.forEach(r => addRow(r, scheduled));
    if (!shown) list.innerHTML = `<p class="kiln-dim">${pager.done ? NONE : `No deleted page was found in the site’s last ${pager.read} changes.`}</p>`;
    more.style.display = pager.done ? 'none' : '';
  };
  const failed = (err) => stopped(err) || notDone('The deleted pages could not be read.', err);
  const btn = more.querySelector('button');
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = OLDER_READING;
    said.textContent = '';
    try { await read(); } catch (err) { said.textContent = failed(err); }
    btn.disabled = false;
    btn.textContent = OLDER;
  };
  try { await read(); } catch (err) { list.textContent = ''; more.style.display = ''; said.textContent = failed(err); }
}
