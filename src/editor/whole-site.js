/**
 * The whole site back to an earlier day.
 *
 * History takes one page back at a time. When a menu, a search and replace or
 * a week of changes went wrong, that meant every page by hand, and an owner
 * whose files Kiln keeps has no GitHub to go to. Here the owner picks a day
 * and reads which pages change, come back or go, before anything is written.
 *
 * It is one new change on top of the history, and it names the files it puts
 * back by what the repository already holds (their shas), so not a byte of
 * them passes through here. Nothing is thrown away: "Undo" is the same step
 * again, to how the site was a moment before.
 *
 * What is about the site's workings and not what is on it stays as it is
 * today (staysAsItIs): Kiln's own files, so an old editor never comes back,
 * and the settings of the site's host. Pictures and files added since stay
 * too: nobody is shown them unless a page has them. A day from before Kiln was
 * set up cannot be picked, since its pages could not be edited.
 *
 * The change is made on exactly the site the owner was shown. When somebody
 * publishes meanwhile, nothing is written and they are shown it again.
 *
 * Pure of the page but for the dialog at the end; tested in node
 * (test/whole-site.test.js).
 */
import { branchHead, commitFilesOn, HeadMoved, getFile } from '../github.js';
import { isSitePage } from './deleted-pages.js';
import { FORWARDS_FILE, withoutForward } from './forwarding.js';
import { placeSaid } from './your-pages.js';

export const CHANGES_PER_READ = 100;
const CONFIG = 'assets/kiln-config.js';
const folder = (root) => { const r = String(root || '').replace(/^\/+|\/+$/g, ''); return r ? `${r}/` : ''; };
const oneLine = (s) => String(s ?? '').split('\n')[0].replace(/\s+/g, ' ').trim();

/** Whoever may bring back a deleted page may do this, where the pages are files of their own. */
export function offersWholeSite({ mode, gh, sandbox, generated, source } = {}) {
  return mode === 'admin' && !!gh && !sandbox && !generated && !source;
}

/** A file about how the site works, by its path in the site's folder: Kiln's own, the host's settings, code the host runs, and what is there for developers. */
export function staysAsItIs(rel) {
  const p = String(rel);
  return /^assets\/kiln[^/]*$/i.test(p) || /^kiln(?:\.html$|\/)/i.test(p) || /^members-login\.html$/i.test(p)
    || /^(?:google[0-9a-f]{8,}|yandex_[0-9a-f]+|pinterest-[0-9a-z]+)\.html$/i.test(p)   // the proof that the site is its owner's
    || /(?:^|\/)\./.test(p) || /(?:^|\/)(?:functions|_plugins|node_modules)\//i.test(p) || /(?:^|\/)_worker\.js$/i.test(p)
    || /^(?:_headers|_redirects|_routes\.json|cname|readme[^/]*|licen[cs]e[^/]*|package(?:-lock)?\.json|[^/]*\.(?:toml|ya?ml|lock)|vercel\.json|now\.json|firebase\.json|dockerfile|procfile|gemfile)$/i.test(p);
}

/** The files of a commit's tree: path → sha, or null when GitHub did not list them all. `modes` has the ones that are more than a plain file: a program, a link. */
async function filesAt(gh, repo, tree) {
  const t = await gh.request('GET', `/repos/${repo}/git/trees/${tree}?recursive=1`);
  if (t.truncated) return null;
  const files = (t.tree || []).filter(e => e.type === 'blob'), out = new Map(files.map(e => [e.path, e.sha]));
  out.modes = new Map(files.filter(e => e.mode && e.mode !== '100644').map(e => [e.path, e.mode]));
  return out;
}
/** A file as a commit had it: its contents, and what kind of file it was. */
const asIn = (then, path, sha) => ({ path, sha, ...(then.modes?.has(path) && { mode: then.modes.get(path) }) });

/**
 * What taking the site from `now` to `then` does: { files, changed, back, gone, others }.
 * `files` is what is written; `changed`, `back` and `gone` are pages by their
 * path, and `others` counts the pictures, styles and other files put back.
 */
export function difference(then, now, root = '') {
  const at = folder(root), out = { files: [], changed: [], back: [], gone: [], others: 0 };
  const ours = (p) => p.startsWith(at) && !staysAsItIs(p.slice(at.length));
  for (const [path, sha] of then) {
    if (!ours(path) || now.get(path) === sha) continue;
    out.files.push(asIn(then, path, sha));
    if (isSitePage(path)) out[now.has(path) ? 'changed' : 'back'].push(path); else out.others++;
  }
  for (const path of now.keys()) {
    if (then.has(path) || !ours(path) || !isSitePage(path)) continue;
    out.files.push({ path, gone: true });
    out.gone.push(path);
  }
  return out;
}

/** The site at the change `sha` beside the site as it is now: { ok: true, head, ...difference }, or { ok: false, reason: 'large' | 'before' | 'same' }. */
export async function lookBack({ gh, repo, branch, root = '', sha }) {
  const [head, was] = await Promise.all([branchHead(gh, repo, branch), gh.request('GET', `/repos/${repo}/git/commits/${sha}`)]);
  const [now, then] = await Promise.all([filesAt(gh, repo, head.tree), filesAt(gh, repo, was.tree.sha)]);
  if (!now || !then) return { ok: false, reason: 'large' };
  const at = folder(root);
  if (now.has(at + CONFIG) && !then.has(at + CONFIG)) return { ok: false, reason: 'before' };
  const d = difference(then, now, root);
  if (!d.files.length) return { ok: false, reason: 'same' };
  return { ok: true, head, rules: now.has(at + FORWARDS_FILE) ? at + FORWARDS_FILE : '', ...d };
}

const MESSAGE = /^Whole site back to .* \(via Kiln\)$/;
export const wholeSiteMessage = (when) => `Whole site back to how it was ${oneLine(when)} (via Kiln)`;
/** Did this change take the whole site back? */
export const tookSiteBack = (message) => MESSAGE.test(oneLine(message));

/**
 * Write what lookBack found, on exactly the site it looked at. Answers
 * { ok: true, commit } or { ok: false, reason: 'moved' } when somebody has
 * published since: then nothing is written.
 */
export async function takeSiteBack({ gh, repo, branch, root = '', look, when }) {
  const files = [...look.files];
  // The address of a page that comes back may lead elsewhere since it was deleted (forwarding.js): with those lines nobody could see it.
  if (look.rules && look.back.length) {
    const f = await getFile(gh, repo, look.rules, look.head.sha);
    const text = look.back.reduce((t, p) => withoutForward(t, p.slice(folder(root).length)), f.text);
    if (text !== f.text) files.push(text.trim() ? { path: look.rules, text: (f.bom ? '\ufeff' : '') + text } : { path: look.rules, gone: true });
  }
  if ((await branchHead(gh, repo, branch)).sha !== look.head.sha) return { ok: false, reason: 'moved' };
  try { return { ok: true, commit: await commitFilesOn(gh, repo, branch, look.head, files, wholeSiteMessage(when)) }; }
  catch (err) { if (err instanceof HeadMoved) return { ok: false, reason: 'moved' }; throw err; }
}

/**
 * "Undo", right after: every file is again what it was at `before`, the
 * change it was taken back from. Only while nothing was published on top of
 * `commit`: { ok: false, reason: 'since' } otherwise, with nothing written.
 */
export async function undoSiteBack({ gh, repo, branch, commit, before }) {
  const head = await branchHead(gh, repo, branch);
  if (head.sha !== commit) return { ok: false, reason: 'since' };
  const was = await gh.request('GET', `/repos/${repo}/git/commits/${before}`);
  const [now, then] = await Promise.all([filesAt(gh, repo, head.tree), filesAt(gh, repo, was.tree.sha)]);
  if (!now || !then) return { ok: false, reason: 'large' };
  const files = [...[...then].filter(([p, sha]) => now.get(p) !== sha).map(([path, sha]) => asIn(then, path, sha)),
    ...[...now.keys()].filter(p => !then.has(p)).map(path => ({ path, gone: true }))];
  try { return { ok: true, commit: await commitFilesOn(gh, repo, branch, head, files, 'Undo "Whole site back to an earlier day" (via Kiln)') }; }
  catch (err) { if (err instanceof HeadMoved) return { ok: false, reason: 'since' }; throw err; }
}

// ─── The days ────────────────────────────────────────────────────────────────

/** The commits the branch itself went through, newest first. */
export function onTheLine(commits) {
  let want = null;
  return commits.filter(c => {
    if (want && c.sha !== want) return false;
    want = c.parents?.[0]?.sha || null;
    return true;
  });
}

/**
 * The site's changes as days, newest first: [{ day, changes: [{ sha, at, by, message }] }],
 * the changes of a day newest first too. `unfinished` marks the day of the
 * newest change: its last line is the site before that one, not the day's end.
 * The newest change of all is how the
 * site is now, so it is no way back and is left out (`now`: its sha). GitHub
 * lists the changes of a branch that was merged in, too: the site never looked
 * like one of those, so only the line of first parents counts.
 */
export function daysOf(commits, { now = '' } = {}) {
  const days = [];
  let today = '';   // the day the newest change was made on: what stands before it there is not that day's end
  for (const c of onTheLine(commits)) {
    const at = new Date(c.commit?.committer?.date || c.commit?.author?.date || 0);
    if (Number.isNaN(at.getTime())) continue;
    const day = `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;
    if (c.sha === now) { today = day; continue; }
    if (days.at(-1)?.day !== day) days.push({ day, changes: [], ...(day === today ? { unfinished: true } : {}) });
    days.at(-1).changes.push({ sha: c.sha, at, by: oneLine(c.commit?.author?.name).replace(/\s*\(via Kiln[^)]*\)\s*$/, ''), message: c.commit?.message || '' });
  }
  return days;
}

/**
 * A change of the site in plain words, as somebody looking at the whole site
 * reads it. (History says it for the page it is opened on: "Took out the links
 * to …".) `keyName` turns a part's key into its name; a line written by hand,
 * or outside Kiln, is shown as it is.
 */
export function changeSaid(message, { root = '', keyName = (k) => k } = {}) {
  const line = oneLine(message), at = (p) => placeSaid(p, root), m = (re) => re.exec(line);
  let x;
  if ((x = m(/^Edit ([^:]+): (.+) \(via Kiln\)$/))) {
    const parts = [...new Set(x[2].split(', ').map(keyName))];
    return `Edited ${at(x[1])}: ${parts.slice(0, 3).join(', ')}${parts.length > 3 ? ` and ${parts.length - 3} more` : ''}`;
  }
  if ((x = m(/^Delete (\S.*\.html?) \(via Kiln\)$/))) return `Deleted ${at(x[1])}`;
  if ((x = m(/^Change address: (\S.*?\.html?) -> (\S.*\.html?) \(via Kiln\)/))) return `Changed the address of ${at(x[1])} to ${at(x[2])}`;
  if ((x = m(/^Bring back (.+) \(via Kiln\)$/))) return `Brought back ${at(x[1])}`;
  if ((x = m(/^Page settings: (.+) \(via Kiln\)$/))) return `Page settings of ${at(x[1])}`;
  if ((x = m(/^Restore (\S+) to (.+) \(via Kiln\)$/))) return `Took ${at(x[1])} back to ${x[2]}`;
  return line.replace(/\s*\(via Kiln\)$/, '').slice(0, 90) || 'A change';
}

// ─── The words ───────────────────────────────────────────────────────────────

const yearIf = (d, now) => (d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {});
export const dayName = (d, now = new Date()) => d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...yearIf(d, now) });
export const momentName = (d, now = new Date()) => `on ${d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', ...yearIf(d, now) })} at ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** What is about to happen, as rows for the dialog: [{ says, pages }]. */
export function whatHappens(look, root = '') {
  const home = (s) => !s.startsWith('/');
  const said = (list) => list.map(p => placeSaid(p, root)).sort((a, b) => home(b) - home(a) || (a < b ? -1 : 1));
  return [
    look.changed.length && { says: `${count(look.changed.length, 'page goes', 'pages go')} back to how ${look.changed.length === 1 ? 'it was' : 'they were'}`, pages: said(look.changed) },
    look.back.length && { says: `${count(look.back.length, 'page comes', 'pages come')} back that ${look.back.length === 1 ? 'was' : 'were'} deleted since`, pages: said(look.back) },
    look.gone.length && { says: `${count(look.gone.length, 'page made since comes', 'pages made since come')} off the site`, pages: said(look.gone) },
    look.others && { says: `${count(look.others, 'picture, style or other file goes', 'pictures, styles and other files go')} back too`, pages: [] },
  ].filter(Boolean);
}
export const CANNOT = {
  large: 'This site has too many files for this. History can still take one page back at a time.',
  before: 'That is from before Kiln was set up on this site, so its pages could not be edited. Pick a later day.',
  same: 'The site is just as it was then. There is nothing to take back.',
  since: 'Somebody has published since, so this was not undone. Pick another day in the same list instead.',
  moved: 'Somebody published while you were looking, so nothing was changed yet. This is how it looks now.',
};
const TITLE = 'The whole site, back to an earlier day';
/** Told when it is done, with "Undo" beside the way on. */
export const siteBackCopy = ({ when, look, here }) => ({ title: 'The whole site was taken back',
  body: `It is as it was ${when}. Your site’s host shows it in about a minute.${look.gone.includes(here) ? ' The page you are on was made later, so it is off the site now.' : ''}`,
  ok: look.gone.includes(here) ? 'Go to the home page' : 'Look at this page', other: 'Undo', doing: 'Undoing…', last: true });

/**
 * The dialog. `deps`: gh, repo, branch, root, modal, escapeHtml, stopped,
 * notDone, sending, describe (a change's message in plain words, changeSaid), waiting()
 * (unpublished edits on this page), and done(result) when the site was taken
 * back: { commit, look, when, before }.
 */
export function wholeSitePanel(deps) {
  const { gh, repo, branch, root = '', modal, escapeHtml: esc, stopped, notDone, sending, describe, waiting, done } = deps;
  const m = modal(`
    <h3>${TITLE}</h3>
    <div id="kiln-ws"></div>
    <p class="kiln-np-step" id="kiln-ws-said" role="status"></p>`);
  const box = m.querySelector('#kiln-ws'), said = m.querySelector('#kiln-ws-said');
  const commits = [];
  let page = 0, end = false, now = '';
  const failed = (err, lead) => stopped(err) || notDone(lead, err);

  const days = async () => {
    box.innerHTML = '<p class="kiln-dim">Loading…</p>';
    if (!page) await more();
    draw();
  };
  const more = async () => {
    const got = await gh.request('GET', `/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=${CHANGES_PER_READ}&page=${page + 1}`);
    if (!page) now = got[0]?.sha || '';
    page++;
    end = got.length < CHANGES_PER_READ;
    commits.push(...got.filter(c => !commits.some(x => x.sha === c.sha)));
  };
  const draw = () => {
    const list = daysOf(commits, { now });
    box.innerHTML = list.length ? `<div class="kiln-inv-list">${list.map((d, i) => `
      <div class="kiln-inv-row kiln-ws-day"><span><strong>${esc(dayName(d.changes[0].at))}</strong>
        <small>${esc(describe(d.changes[0].message))}${d.changes.length > 1 ? `, and ${count(d.changes.length - 1, 'change', 'changes')} before it` : ''}</small></span>
        <span class="kiln-hist-acts"><button type="button" class="kiln-btn-ghost" data-at="${i}:0" aria-label="The site as it was ${d.unfinished ? 'before its last change on' : 'at the end of'} ${esc(dayName(d.changes[0].at))}">${d.unfinished ? 'Before the last change' : 'End of this day'}</button></span>
        ${d.changes.length > 1 ? `<details><summary>Another time that day</summary>${d.changes.slice(1).map((c, n) => `<div class="kiln-ws-time"><span>${esc(c.at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))} · ${esc(describe(c.message))}</span>
          <button type="button" class="kiln-btn-ghost" data-at="${i}:${n + 1}" aria-label="The site as it was ${esc(momentName(c.at))}">After this</button></div>`).join('')}</details>` : ''}</div>`).join('')}</div>
      ${end ? '' : '<div class="kiln-hist-more"><button type="button" class="kiln-btn-ghost" id="kiln-ws-more">Show earlier days</button></div>'}`
      : '<p class="kiln-dim">The site has had no change yet that it could go back before.</p>';
    for (const b of box.querySelectorAll('[data-at]')) b.onclick = () => { const [i, n] = b.dataset.at.split(':').map(Number); show(list[i].changes[n]); };
    const btn = box.querySelector('#kiln-ws-more');
    if (btn) btn.onclick = async () => {
      btn.disabled = true;
      said.textContent = '';
      try { await more(); draw(); } catch (err) { btn.disabled = false; said.textContent = failed(err, 'The earlier days could not be read.'); }
    };
  };

  /** What would happen, and the button that does it. */
  const show = async (change, lead = '') => {
    const when = momentName(change.at);
    said.textContent = 'Looking at what would change…';
    for (const b of box.querySelectorAll('button')) b.disabled = true;
    let look;
    try { look = await lookBack({ gh, repo, branch, root, sha: change.sha }); }
    catch (err) { draw(); said.textContent = failed(err, 'The site as it was then could not be read.'); return; }
    if (!look.ok) { draw(); said.textContent = CANNOT[look.reason]; return; }
    said.textContent = lead;
    const edits = waiting();
    box.innerHTML = `
      <p class="kiln-ws-when"><strong>As it was ${esc(when)}</strong></p>
      <ul class="kiln-ws-what">${whatHappens(look, root).map(r => `<li>${esc(r.says)}${r.pages.length ? `<small>${esc(r.pages.slice(0, 12).join(', '))}${r.pages.length > 12 ? ` and ${r.pages.length - 12} more` : ''}</small>` : ''}</li>`).join('')}</ul>
      <div class="kiln-modal-actions">
        <button type="button" class="kiln-btn-ghost" id="kiln-ws-back">Another day</button>
        <button type="button" class="kiln-btn-publish kiln-btn-risky" id="kiln-ws-go"${edits ? ' disabled' : ''}>Take the whole site back</button>
      </div>`;
    if (edits) said.textContent = 'You have changes on this page that are not published. Publish or discard them first.';
    box.querySelector('#kiln-ws-back').onclick = () => { said.textContent = ''; draw(); };
    const go = box.querySelector('#kiln-ws-go');
    go.onclick = async () => {
      go.disabled = true;
      box.querySelector('#kiln-ws-back').disabled = true;
      said.textContent = 'Taking the site back…';
      try {
        const r = await sending(() => takeSiteBack({ gh, repo, branch, root, look, when }));
        if (!r.ok) { await show(change, CANNOT.moved); return; }
        m._kilnClose();
        done({ commit: r.commit, look, when, before: look.head.sha });
      } catch (err) {
        go.disabled = false;
        box.querySelector('#kiln-ws-back').disabled = false;
        said.textContent = stopped(err, 'taken back') || notDone('The site was not taken back.', err);
      }
    };
    box.querySelector('#kiln-ws-back').focus({ preventScroll: true });
  };
  days().catch((err) => { box.textContent = ''; said.textContent = failed(err, 'The site’s changes could not be read.'); });
  return m;
}
