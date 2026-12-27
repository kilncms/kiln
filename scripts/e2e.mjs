#!/usr/bin/env node
/**
 * e2e — the editing loop against a deployed worker and a real repository, as
 * invited editors would drive it: through the worker's /gh proxy with editor
 * sessions, using the same transport and engine the editor bundle ships
 * (src/github.js, src/engine.js).
 *
 *   KILN_E2E_REPO=owner/throwaway GH_TOKEN=$(gh auth token) node scripts/e2e.mjs
 *   node scripts/e2e.mjs --smoke                  only the checks that write nothing
 *   … node scripts/e2e.mjs --rename               the full run, and then: rename the
 *                                                 test repository, check that what the
 *                                                 worker stores for it follows, rename
 *                                                 it back. OFF unless asked for: for a
 *                                                 minute or two the repository answers
 *                                                 to another name, so nothing else may
 *                                                 be using it. GH_TOKEN needs admin
 *                                                 access to it.
 *
 *   KILN_E2E_WORKER   the worker (default: the staging worker)
 *   KILN_E2E_REPO     the test repository, owner/name. Required. It must have
 *                     the worker's GitHub App installed, an index.html with at
 *                     least one data-cms field, and an empty file `.kiln-e2e`
 *                     at its root: that file is what allows this script to
 *                     write to the repository and to reset it afterwards.
 *                     It must also have a starting page for new pages,
 *                     `_templates/page.html`, that holds one script written
 *                     into the page itself (not loaded from a file), as the
 *                     starter site's has for its phone menu. An editor's new
 *                     page is made from it, and the run checks that the page
 *                     may keep that script and may not carry one more. The
 *                     run stops before it writes anything when the file is
 *                     missing or has no such script, and says what to add.
 *   KILN_E2E_BRANCH   the branch the site is published from (default main)
 *   KILN_E2E_SITE     optional: the site's address. When set, the script also
 *                     waits for one edit to appear there.
 *   KILN_E2E_ORIGIN   optional: a site address the worker allows (ALLOWED_ORIGINS),
 *                     for the owner steps: an owner session made from GH_TOKEN
 *                     reads and edits the page through the worker and is refused
 *                     elsewhere. Defaults to KILN_E2E_SITE; with neither, those
 *                     steps are left out and listed to check by hand.
 *   GH_TOKEN          a token with push access to the test repository. Used to
 *                     read the starting state and to put everything back; no
 *                     edit under test goes through it.
 *
 * It WRITES, so it only runs against staging or a local worker; any other
 * worker gets --smoke at most. It never touches the public demo.
 *
 * It leaves the repository as it found it. Before the first write it records
 * the branch head and the page's exact text; at the end, whatever happened,
 * it ends its sessions, deletes the branches and tags it created, and moves
 * the branch back to the recorded head. If someone else committed meanwhile
 * it resets nothing and says so.
 *
 * Editor sessions are normally made by Google sign-in, which a script cannot
 * do. This one writes short-lived sessions (15 minutes) straight into the
 * worker's KV with wrangler, which only a maintainer of that worker can do,
 * and deletes them at the end.
 *
 * What it cannot check, and prints at the end: Google sign-in itself, a
 * member being signed out after removal, and billing.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applyEdits, readValues } from '../src/engine.js';
import { makeGh, getFile, putFile, putBinaryFile, commitFiles, encodeContent } from '../src/github.js';
import { wholePagePass, wholePageWrite, wholePageMessage, markedWords } from '../src/editor/whole-page.js';
import { readyPage, kilnFilesOn } from '../src/editor/new-page.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STAGING_WORKER = 'https://kiln-auth-staging.erikkwilder.workers.dev';
const SENTINEL = '.kiln-e2e';
// The file "New post or page" copies a new page from (src/editor/main.js).
const STARTING_PAGE = '_templates/page.html';
// A script written into the page itself: a script tag with no src and something in it.
const OWN_SCRIPT = /<script\b(?![^>]*\ssrc\s*=)[^>]*>\s*[^\s<]/i;
const SESSION_TTL = 900;
// A 1×1 PNG: a real image, so the worker's check of an upload's leading bytes passes.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export class Stop extends Error {}

export function readConfig(env = process.env, argv = []) {
  const unknown = argv.filter(a => a !== '--smoke' && a !== '--rename');
  if (unknown.length) throw new Stop(`Unknown option ${unknown[0]}. Use: node scripts/e2e.mjs [--smoke] [--rename]`);
  const worker = (env.KILN_E2E_WORKER || STAGING_WORKER).replace(/\/+$/, '');
  const smoke = argv.includes('--smoke');
  const rename = argv.includes('--rename');
  if (smoke && rename) throw new Stop('--rename renames the test repository and back; --smoke writes nothing. Use one or the other.');
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(worker);
  if (!smoke && worker !== STAGING_WORKER && !local) {
    throw new Stop(`This script writes to a repository through the worker, and ${worker} is neither the staging worker nor a local one. Run it against staging (the default), or pass --smoke for the checks that write nothing.`);
  }
  const repo = env.KILN_E2E_REPO || '';
  if (!smoke && !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new Stop('Set KILN_E2E_REPO to the test repository (owner/name). There is no default: this script resets the repository it is pointed at.');
  }
  const token = env.GH_TOKEN || env.GITHUB_TOKEN || '';
  if (!smoke && !token) throw new Stop('Set GH_TOKEN to a token with push access to the test repository (for example GH_TOKEN=$(gh auth token)). It is used to read the starting state and to put everything back.');
  const site = (env.KILN_E2E_SITE || '').replace(/\/+$/, '');
  // The address the owner session is made for: one the worker allows (its
  // ALLOWED_ORIGINS). Without one, the owner steps are left out and named in
  // the list of things to check by hand.
  let origin = '';
  try { origin = new URL(env.KILN_E2E_ORIGIN || site).origin; } catch { /* none given */ }
  if (origin === 'null') origin = '';
  return { worker, repo, branch: env.KILN_E2E_BRANCH || 'main', site, origin, field: env.KILN_E2E_FIELD || '', token, smoke, rename, local };
}

/**
 * What to say when wrangler could not write an editor session into the
 * worker's KV. The usual reason is not a broken worker: wrangler's browser
 * sign-in may read a KV namespace it is not allowed to write to, and
 * Cloudflare answers "Authentication error [code: 10000]". Say what to do.
 */
export function kvFailure(args, output) {
  const text = String(output || '').replace(/\x1b\[[0-9;]*m/g, '').replace(KEY_LIKE, '…');
  const line = text.split('\n').map(l => l.trim()).filter(l => /error|not authori[sz]ed|permission|failed/i.test(l))[0] || text.trim().split('\n').pop() || 'no output';
  const what = `wrangler ${args.slice(0, 3).join(' ')}`;
  if (/authentication error|code: 10000|not authori[sz]ed|permission/i.test(text)) {
    return `${what} was refused by Cloudflare (${line}). Wrangler's browser sign-in can be allowed to read this KV namespace and not to write it. `
      + 'Give wrangler a credential that may write Workers KV for this run and run it again: either CLOUDFLARE_API_TOKEN (a token with "Workers KV Storage: Edit") and CLOUDFLARE_ACCOUNT_ID, '
      + 'or CLOUDFLARE_API_KEY, CLOUDFLARE_EMAIL and CLOUDFLARE_ACCOUNT_ID, in the environment of this command. Nothing was written to the repository';
  }
  return `${what} failed: ${line}`;
}

/**
 * A worker that answers 429 is asking the script to slow down; it is not a
 * failed check. Wait (as long as Retry-After says, else 15 seconds) and ask
 * again, up to six times. The staging limiter allows 20 requests a minute and
 * a full run makes several times that.
 */
export function patient(io, cfg) {
  const once = io.fetch;
  return {
    ...io,
    fetch: async (url, init) => {
      for (let attempt = 0; ; attempt++) {
        const res = await once(url, init);
        if (res.status !== 429 || !String(url).startsWith(cfg.worker) || attempt >= 6) return res;
        const asked = Number(res.headers && res.headers.get && res.headers.get('Retry-After'));
        const wait = Number.isFinite(asked) && asked > 0 && asked <= 120 ? asked * 1000 : 15000;
        io.log(`   the worker asked to slow down (429): waiting ${Math.round(wait / 1000)} seconds`);
        await io.sleep(wait);
      }
    },
  };
}

/** The real network, clock and KV. Tests pass their own. */
export function realIo(cfg) {
  const where = cfg.local ? ['--local'] : ['--env', 'staging', '--remote'];
  const wrangler = (...args) => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), ...args, '--binding', 'KILN', ...where],
      { cwd: path.join(ROOT, 'worker'), encoding: 'utf8', env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' } });
    if (r.status !== 0) throw new Error(kvFailure(args, `${r.stderr || ''}\n${r.stdout || ''}`));
    return r;
  };
  return {
    fetch: (url, init) => fetch(url, init),
    kvGet: (key) => { try { return wrangler('kv', 'key', 'get', key).stdout.trim() || null; } catch (err) { if (/404|not found/i.test(err.message)) return null; throw err; } },
    // By way of a file only this user can read: a session holds a token, and a command line is on show while it runs.
    kvPut: (key, value, ttl) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'kiln-e2e-')), file = path.join(dir, 'value');
      try {
        writeFileSync(file, value, { mode: 0o600 });
        return wrangler('kv', 'key', 'put', key, '--path', file, ...(ttl ? ['--ttl', String(ttl)] : []));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
    kvDelete: (key) => wrangler('kv', 'key', 'delete', key),
    log: (line) => console.log(line),
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    now: () => Date.now(),
    hex: (bytes) => randomBytes(bytes).toString('hex'),
  };
}

/** Anything shaped like a key: GitHub's tokens, a session or API token (64 hex characters), a signed token, a Bearer value. */
const KEY_LIKE = /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|[a-f0-9]{64,}|eyJ[\w-]{10,}\.[\w.-]+)\b|Bearer\s+\S+/gi;
const SERVER_ERROR_BODY_MAX = 300;
/**
 * What to say about an answer of 500 or more: its status, who gave it (host
 * and path, never the query string), and the first 300 characters of its
 * body. Only the answer is looked at, never the request, so no header and no
 * token that was sent can end up in it; anything key-like in the answer
 * itself is hidden too. The answer is read from a copy and stays whole for
 * whoever asked for it.
 */
export async function serverErrorNote(res, url) {
  let from = '';
  try { const u = new URL(String(url)); from = ` from ${u.host}${u.pathname}`.replace(KEY_LIKE, '[hidden]'); } catch { /* not a URL: leave it out */ }
  let body = '';
  try { if (typeof res.clone === 'function') body = await res.clone().text(); } catch { /* an unreadable body is an empty one */ }
  // Hidden first, cut second, so a key is never left half shown at the cut.
  const shown = String(body).slice(0, 4000).replace(KEY_LIKE, '[hidden]').replace(/\s+/g, ' ').trim().slice(0, SERVER_ERROR_BODY_MAX);
  return `an answer of ${res.status}${from} began: ${shown || '(nothing in it)'}`;
}

/**
 * The bookkeeping both end-to-end scripts share (this one and e2e-source.mjs):
 * a list of named checks, steps that must succeed, and requests that must be
 * refused. A failed step or an unrefused request throws Stop, which the caller
 * catches so that its cleanup still runs.
 */
export function checklist(io) {
  const checks = [];
  // The last answer of 500 or more since the check before this one. When the
  // check it happened in fails, the start of its body goes on the failure
  // line, so GitHub's own 500 can be told from the service's.
  let serverError = '';
  if (typeof io.fetch === 'function') {
    const send = io.fetch;
    io.fetch = async (url, init) => {
      const res = await send(url, init);
      if (res && res.status >= 500) serverError = await serverErrorNote(res, url);
      return res;
    };
  }
  const record = (name, ok, detail = '') => {
    if (!ok && serverError) detail = `${detail}${detail ? ' — ' : ''}${serverError}`;
    serverError = '';
    checks.push({ name, ok, detail });
    io.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
  };
  /** A step that must succeed. A failure is recorded and ends the run (cleanup still happens). */
  const step = async (name, fn) => {
    try { const detail = await fn(); record(name, true, detail || ''); }
    catch (err) { record(name, false, err.message); throw new Stop(name); }
  };
  /** A request that must be refused with this status (and this code, if given). Being let through is the failure. */
  const refused = async (name, send, status, code) => {
    let got;
    try { const res = await send(); got = { status: res.status, body: await res.json().catch(() => ({})) }; }
    catch (err) { got = { status: err.status || 0, body: err.data || {} }; }
    const statuses = [].concat(status);
    const ok = statuses.includes(got.status) && (!code || got.body.code === code || new RegExp(code).test(got.body.error || ''));
    record(name, ok, ok ? `${got.status}${got.body.code ? ` ${got.body.code}` : ''}` : `expected ${statuses.join(' or ')}${code ? ` ${code}` : ''}, got ${got.status} ${JSON.stringify(got.body).slice(0, 160)}`);
    if (!ok) throw new Stop(name);
  };
  return { checks, record, step, refused };
}

/**
 * The four things that must hold before either script writes anything: the
 * worker has its App, the App is installed on the repository, the token can
 * push to it, and the repository carries the marker file. Returns the
 * maintainer's transport (direct to GitHub with GH_TOKEN).
 */
export async function repoReady(cfg, io, { step }) {
  const W = cfg.worker;
  const R = cfg.repo;
  const getJson = async (url) => { const res = await io.fetch(url, {}); return { status: res.status, body: await res.json().catch(() => ({})) }; };
  await step('worker has its GitHub App', async () => {
    const s = await getJson(`${W}/setup/status`);
    if (!s.body.configured) throw new Error(`no App registered: open ${W}/setup once and click the button`);
    return s.body.slug || '';
  });
  await step(`the App is installed on ${R}`, async () => {
    const s = await getJson(`${W}/setup/install-check?repo=${R}`);
    if (!s.body.installed) throw new Error('not installed: install the App on this repository, then run this again');
  });
  const owner = makeGh({ mode: 'direct', token: () => cfg.token, fetchImpl: io.fetch });
  await step('the token can push to the test repository', async () => {
    const r = await owner.request('GET', `/repos/${R}`);
    if (!(r.permissions && (r.permissions.push || r.permissions.admin))) throw new Error('GH_TOKEN has no push access to it');
  });
  await step(`the repository is marked as a test repository (${SENTINEL})`, async () => {
    try { await owner.request('GET', `/repos/${R}/contents/${SENTINEL}?ref=${encodeURIComponent(cfg.branch)}`); }
    catch { throw new Error(`there is no ${SENTINEL} file at its root, so this script will not write to it. Add an empty file with that name to a repository you are happy to have reset, then run this again`); }
  });
  return owner;
}

/**
 * Short-lived editor sessions, written straight into the worker's KV (see the
 * note at the top of this file). `make(label, extra)` returns the editor's
 * transport through the worker; `keys` is what cleanup must delete.
 *
 * A session opens only what the repository's People list lets that person do,
 * so `seats` ({ label: what they may do }) names everyone the run will sign in.
 * They are added to the list once, before the first session: KV can go on
 * answering an old list for a minute after it changes. `unseat()` puts the
 * list back as it was.
 */
export function editorSessions(cfg, io, seats = {}) {
  const keys = [];
  const LIST = `people:${cfg.repo}`, OURS = '@kilncms.invalid';
  let before;   // the list as it was, once it has been read
  const seat = async () => {
    if (before !== undefined) return;
    const was = await io.kvGet(LIST);
    const theirs = was ? JSON.parse(was).filter(p => !String(p.email).endsWith(OURS)) : [];
    await io.kvPut(LIST, JSON.stringify([...theirs, ...Object.entries(seats).map(([label, may]) => ({ email: `e2e-${label}${OURS}`, name: `Kiln E2E ${label}`, role: 'editor', days: 1, paths: [''], ...may }))]), theirs.length ? undefined : SESSION_TTL);
    before = theirs;
  };
  const unseat = async () => {
    if (before === undefined) return;
    if (before.length) await io.kvPut(LIST, JSON.stringify(before)); else await io.kvDelete(LIST);
  };
  const make = async (label) => {
    if (!seats[label]) throw new Error(`no seat for the editor "${label}"`);
    await seat();
    const id = io.hex(32);
    const key = `esess:${id}`;
    keys.push(key);
    await io.kvPut(key, JSON.stringify({ repo: cfg.repo, name: `Kiln E2E ${label}`, role: 'editor', email: `e2e-${label}@kilncms.invalid`, paths: [''], keys: [], features: null, mode: null, exp: io.now() + SESSION_TTL * 1000, ...seats[label] }), SESSION_TTL);
    const headers = { 'X-Kiln-Session': id, 'Content-Type': 'application/json' };
    return {
      id, name: `Kiln E2E ${label}`,
      gh: makeGh({ mode: 'proxy', worker: cfg.worker, session: id, fetchImpl: io.fetch }),
      /** A raw request through the /gh proxy. */
      raw: (method, p, body) => io.fetch(`${cfg.worker}/gh${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      /** A POST to one of the worker's own routes, as this editor. */
      post: (route, body) => io.fetch(`${cfg.worker}${route}`, { method: 'POST', headers, body: JSON.stringify(body) }),
    };
  };
  /**
   * An owner session, as a sign-in with keep=server makes one, from the
   * maintainer's GH_TOKEN: the token stays in the worker's KV and every call
   * goes through the worker's /gh proxy with the session id, from `origin`
   * (the worker holds an owner session to the address it was made for).
   */
  const makeOwner = async (origin) => {
    const id = io.hex(32);
    const key = `osess:${id}`;
    keys.push(key);
    await io.kvPut(key, JSON.stringify({ v: 1, token: cfg.token, token_exp: null, refresh_token: null, login: 'kiln-e2e', uid: null, repo: cfg.repo, rid: null, origin, created: io.now() }), SESSION_TTL);
    const headers = { 'X-Kiln-Session': id, 'Content-Type': 'application/json', Origin: origin };
    const fromSite = (url, init = {}) => io.fetch(url, { ...init, headers: { ...(init.headers || {}), Origin: origin } });
    return {
      id, name: 'Kiln E2E owner',
      gh: makeGh({ mode: 'proxy', worker: cfg.worker, session: id, fetchImpl: fromSite }),
      /** A raw request through the /gh proxy, from the site's address unless `from` says another. */
      raw: (method, p, body, from = origin) => io.fetch(`${cfg.worker}/gh${p}`, { method, headers: { ...headers, Origin: from }, body: body === undefined ? undefined : JSON.stringify(body) }),
      get: (route) => io.fetch(`${cfg.worker}${route}`, { headers }),
    };
  };
  /** KV may take a moment to show a new key at the edge: wait until the worker knows this session. */
  const settle = async (editor) => {
    for (let i = 0; i < 50; i++) {
      const res = await editor.raw('GET', `/repos/${cfg.repo}`);
      if (res.status !== 401) return;
      await io.sleep(1500);
    }
    throw new Error('the worker still does not know the session after 75 seconds');
  };
  return { make, makeOwner, settle, keys, unseat };
}

/**
 * Put everything back, whatever happened: end the sessions, delete the
 * branches and tags the run made, and move the branch back to where it
 * started, provided its head is a commit this run made. `same()` is the
 * caller's own last look (is the content what it was?).
 */
export async function putBack({ cfg, io, record, owner, sessions, unseat = async () => {}, refsMade = [], start, lastOurs, wrote, run, same = async () => true }) {
  const R = cfg.repo;
  for (const key of sessions) {
    try { await io.kvDelete(key); } catch (err) { record(`cleanup: end session ${key.slice(0, 14)}…`, false, `${err.message}; it expires by itself within 15 minutes`); }
  }
  try { await unseat(); } catch (err) { record('cleanup: the People list is as it was', false, err.message); }
  if (sessions.length) io.log(`   ended ${sessions.length} editor session${sessions.length > 1 ? 's' : ''}`);
  if (!(owner && start)) return;
  for (const ref of refsMade) {
    try { await owner.request('DELETE', `/repos/${R}/git/refs/${ref.split('/').map(encodeURIComponent).join('/')}`); }
    catch (err) { record(`cleanup: delete ${ref}`, false, err.message); }
  }
  const name = 'cleanup: the repository is as it was found';
  try {
    const headRef = `/repos/${R}/git/ref/${encodeURIComponent('heads/' + cfg.branch)}`;
    const now = (await owner.request('GET', headRef)).object.sha;
    if (now === start) record(name, true, wrote ? '' : 'nothing had been written');
    else if (now !== lastOurs) record(name, false, `${cfg.branch} is at ${now.slice(0, 7)}, which this run did not put there: someone else committed meanwhile, so nothing was reset. This run's commits are the ones whose message starts "E2E ${run}"`);
    else {
      await owner.request('PATCH', `/repos/${R}/git/refs/${encodeURIComponent('heads/' + cfg.branch)}`, { sha: start, force: true });
      // GitHub can answer a read with the old state for a moment after a
      // write. Look again a few times before calling the reset a failure, or
      // a release stops on a repository that is in fact back where it was.
      let back = false;
      for (let attempt = 0; attempt < 6 && !back; attempt++) {
        if (attempt && io.sleep) await io.sleep(1500);
        back = (await owner.request('GET', headRef)).object.sha === start && await same();
      }
      record(name, back, back ? `${cfg.branch} back at ${start.slice(0, 7)}; ${refsMade.length} branch${refsMade.length === 1 ? '' : 'es'} and tags removed` : 'the reset did not take');
    }
  } catch (err) { record(name, false, err.message); }
}

/**
 * --rename: does what the worker stores for a site follow its repository to a
 * new name, on real GitHub? Stores one of each kind under the name the
 * repository has, renames it, asks the worker under the new name and under
 * the old one, and renames it back in a `finally`, whatever happened. Then it
 * removes what it stored. Never part of a run unless --rename was given.
 *
 * `suggest` is the suggest-only editor made earlier in the run (a suggestion
 * cannot be made with the owner's token); `sessions` is the list of session
 * keys cleanup will delete, from which the ones the move ended are taken off.
 */
export async function followsARename({ cfg, io, owner, step, record, run, field, value, suggest, sessions }) {
  const W = cfg.worker;
  const R = cfg.repo;
  const [, oldName] = R.split('/');
  const asOwner = { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' };
  const ask = async (route, body) => {
    const res = await io.fetch(`${W}${route}`, body === undefined ? { headers: asOwner } : { method: 'POST', headers: asOwner, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const made = {};          // what this step stored: thread, suggestion, schedule, token (id and secret)
  let tried = false;        // a rename was asked of GitHub (so its name has to be looked at afterwards)
  let renamed = '';         // what GitHub called it after the rename
  /** Which of the four the worker does NOT show when asked as `repo`. */
  const missingUnder = async (repo) => {
    const missing = [];
    const c = await ask(`/comments?repo=${repo}&path=index.html`);
    if (!(c.body.threads || []).some(t => t.id === made.thread)) missing.push(`the comment (${c.status})`);
    const s = await ask(`/suggestions?repo=${repo}`);
    if (!(s.body.suggestions || []).some(x => x.id === made.suggestion)) missing.push(`the suggestion (${s.status})`);
    const d = await ask(`/schedules?repo=${repo}`);
    if (!(d.body.schedules || []).some(x => x.id === made.schedule)) missing.push(`the scheduled post (${d.status})`);
    const t = await ask(`/admin/api-tokens?repo=${repo}`);
    if (!(t.body.tokens || []).some(x => x.id === made.token)) missing.push(`the API token (${t.status})`);
    return missing;
  };
  /** KV may take a moment to show a change at the edge: look a few times before calling something missing. */
  const allUnder = async (repo) => {
    for (let i = 0; ; i++) {
      const missing = await missingUnder(repo);
      if (!missing.length) return;
      // This asks for a minute and a half before it calls a moved record missing: a KV listing can be a
      // minute behind a write, and the scheduled post is found by listing. Until 0.10.0 a second run within
      // a few minutes failed on the scheduled post (pass, fail, pass, fail over six runs on 2026-11-23): the
      // move took a listing that did not show the post yet as "no schedules", finished at once, and left the
      // post under the old name. A move now waits two minutes before it believes such a listing
      // (MOVE_LIST_LAG_MS in worker/index.js). A release still runs these checks once (KILN_E2E_RENAME=1 is
      // set on the staging step only).
      if (i >= 22) throw new Error(`the worker does not show ${missing.join(', ')}`);
      await io.sleep(4000);
    }
  };
  try {
    await step('rename: the token may rename the test repository, and it has the name the run was given', async () => {
      const r = await owner.request('GET', `/repos/${R}`);
      if (r.full_name !== R) throw new Error(`GitHub calls it ${r.full_name}, not ${R}: rename it back before running this`);
      if (!(r.permissions && r.permissions.admin)) throw new Error('GH_TOKEN has no admin access to it, which renaming takes');
    });
    await step('rename: a comment, a suggestion, a scheduled post and an API token are stored under the name it has now', async () => {
      const c = await ask('/comments', { repo: R, path: 'index.html', text: `E2E ${run}: does this follow a rename?` });
      if (c.status !== 200) throw new Error(`the comment was not stored: ${c.status} ${JSON.stringify(c.body).slice(0, 160)}`);
      made.thread = c.body.thread.id;
      const sres = await suggest.post('/suggestions', { repo: R, path: 'index.html', edits: [{ key: field, html: `suggested ${run}` }], note: `E2E ${run}` });
      const s = await sres.json().catch(() => ({}));
      if (sres.status !== 200) throw new Error(`the suggestion was not stored: ${sres.status} ${JSON.stringify(s).slice(0, 160)}`);
      made.suggestion = s.suggestion.id;
      // A month away, and it would set the field to what it already says: should cleanup ever fail, nothing changes.
      const d = await ask('/schedule', { repo: R, path: 'index.html', branch: cfg.branch, edits: [{ key: field, html: value }], at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(), desc: `E2E ${run}` });
      if (d.status !== 200) throw new Error(`the scheduled post was not stored: ${d.status} ${JSON.stringify(d.body).slice(0, 160)}`);
      made.schedule = d.body.id;
      const t = await ask('/admin/api-tokens', { repo: R, name: `E2E ${run}`, readonly: true, days: 1 });
      if (t.status !== 200) throw new Error(`the API token was not made: ${t.status} ${JSON.stringify(t.body).slice(0, 160)}`);
      made.token = t.body.record.id;
      made.secret = t.body.token;
      await allUnder(R);
    });
    await step('rename: the repository is renamed on GitHub', async () => {
      tried = true;
      const r = await owner.request('PATCH', `/repos/${R}`, { name: `${oldName}-renamed-${run}` });
      renamed = r.full_name || '';
      if (!renamed || renamed === R) throw new Error('GitHub did not rename it');
      return renamed;
    });
    await step('rename: asked under the new name, the worker shows the comment, the suggestion, the scheduled post and the token', () => allUnder(renamed));
    await step('rename: a page that still has the old name is shown the same four', () => allUnder(R));
    await step('rename: the API token made before the rename still reads the page', async () => {
      const res = await io.fetch(`${W}/api/v1/fields?path=/`, { headers: { Authorization: `Bearer ${made.secret}` } });
      if (res.status !== 200) throw new Error(`answered ${res.status}`);
    });
    await step('rename: the editor sessions from before the rename are ended (editors sign in once more)', async () => {
      for (let i = 0; ; i++) {
        const res = await suggest.raw('GET', `/repos/${R}`);
        if (res.status === 401) return;
        if (i >= 8) throw new Error(`a session made under the old name still answers ${res.status}`);
        await allUnder(renamed);      // each ask carries the move a step further
        await io.sleep(4000);
      }
    });
  } finally {
    if (tried) {
      const name = 'rename: the repository has its own name back';
      let now = '';
      try {
        // GitHub answers to the old name with the current one, so this finds it whatever it is called.
        now = (await owner.request('GET', `/repos/${R}`)).full_name || '';
        if (now && now !== R) await owner.request('PATCH', `/repos/${now}`, { name: oldName });
        const back = (await owner.request('GET', `/repos/${R}`)).full_name === R;
        record(name, back, back ? R : `GitHub still calls it ${now}. Rename it back by hand: gh api -X PATCH repos/${now} -f name=${oldName}`);
      } catch (err) {
        const guess = now && now !== R ? now : renamed || `${R}-renamed-${run}`;
        record(name, false, `${err.message}. Look at the repository on GitHub; if it is not called ${R}, rename it back by hand: gh api -X PATCH repos/${guess} -f name=${oldName}`);
      }
      // The worker remembers what it last heard about a name for ten minutes.
      // Dropping that lets the next ask see that the old name is current again.
      for (const n of new Set([R, renamed].filter(Boolean))) { try { await io.kvDelete(`rsee:${n.toLowerCase()}`); } catch { /* it expires by itself */ } }
    }
    // Remove what was stored, under whichever name the worker has it filed.
    const left = [];
    const gone = async (what, send) => {
      try { const r = await send(); if (r.status !== 200 && r.status !== 404) left.push(`${what} (${r.status})`); }
      catch (err) { left.push(`${what} (${err.message})`); }
    };
    if (made.thread) await gone('the comment', () => ask('/comments/delete', { repo: R, path: 'index.html', thread: made.thread }));
    if (made.schedule) await gone('the scheduled post', () => ask('/schedule/cancel', { repo: R, id: made.schedule }));
    if (made.token) await gone('the API token', () => ask('/admin/api-tokens/revoke', { repo: R, id: made.token }));
    if (made.suggestion) {
      // A suggestion is kept as a record of the review; there is no route that removes one.
      for (const n of new Set([R, renamed].filter(Boolean))) { try { await io.kvDelete(`sug:${n}:${made.suggestion}`); } catch { /* not under this name */ } }
    }
    if (made.thread || made.schedule || made.token) {
      record('rename: what this step stored in the worker is removed again', left.length === 0, left.length ? `still there: ${left.join(', ')}. They are named "E2E ${run}"` : '');
    }
    if (renamed) { try { await io.kvDelete(`people:${renamed}`); } catch { /* not under this name */ } }
    // Sessions the move ended are not there for cleanup to delete.
    if (tried && sessions) {
      for (const key of [...sessions]) {
        try {
          const res = await io.fetch(`${W}/gh/repos/${R}`, { headers: { 'X-Kiln-Session': key.slice('esess:'.length) } });
          if (res.status === 401) sessions.splice(sessions.indexOf(key), 1);
        } catch { /* cleanup will try it */ }
      }
    }
  }
}

export async function run(cfg, rawIo) {
  const io = patient(rawIo, cfg);
  const { checks, record, step, refused } = checklist(io);
  const W = cfg.worker;
  const R = cfg.repo;
  const json = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const getJson = async (url, headers = {}) => { const res = await io.fetch(url, { headers }); return { status: res.status, body: await res.json().catch(() => ({})) }; };

  const run = io.hex(4);
  const editors = editorSessions(cfg, io, {   // their KV keys are deleted at the end
    default: {},
    granted: { features: ['newpost', 'theme', 'draft', 'pagesettings', 'history', 'makeeditable'] },
    suggest: { mode: 'suggest' },
    parts: { keys: ['kiln_e2e_no_such_part_'] },
  });
  const refsMade = [];       // 'heads/x' | 'tags/y' this run created
  let owner = null;          // direct transport with the maintainer's token
  let start = null;          // branch head before the first write
  let original = null;       // the page's exact text before the first write
  let lastOurs = null;       // the newest commit this run put on the branch
  let wrote = false;

  try {
    // ── The worker answers, and says what it is ──
    await step('worker answers /healthz', async () => {
      const h = await getJson(`${W}/healthz`);
      if (h.status !== 200 || h.body.ok !== true) throw new Error(`${W}/healthz answered ${h.status}`);
      return `version ${h.body.version || '?'}, build ${h.body.build || 'not reported'}`;
    });

    // ── Nothing works without a session or a token (these write nothing) ──
    const probe = R || 'kilncms/kiln';
    await refused('proxy refuses a request with no session', () => io.fetch(`${W}/gh/repos/${probe}/contents/index.html`), 401);
    await refused('proxy refuses an unknown session', () => io.fetch(`${W}/gh/repos/${probe}/contents/index.html`, { headers: { 'X-Kiln-Session': 'f'.repeat(64) } }), 401);
    await refused('API refuses a request with no token', () => io.fetch(`${W}/api/v1/pages`), 401);
    await refused('API refuses an unknown token', () => io.fetch(`${W}/api/v1/pages`, { headers: { Authorization: `Bearer ${'f'.repeat(64)}` } }), 401);
    await refused('comments refuse an anonymous reader', () => io.fetch(`${W}/comments?repo=${probe}&path=index.html`), 401);
    await refused('suggestions refuse an anonymous reader', () => io.fetch(`${W}/suggestions?repo=${probe}`), [401, 403]);
    await refused('AI assist refuses an anonymous caller', () => io.fetch(`${W}/ai/assist`, json({ repo: probe, kind: 'improve', text: 'hi' })), [401, 403]);
    await refused('API tokens cannot be made without push access', () => io.fetch(`${W}/admin/api-tokens`, json({ repo: probe, name: 'nope' })), [401, 403]);
    await refused('people cannot be listed without push access', () => io.fetch(`${W}/admin/people?repo=${probe}`), [401, 403]);
    await refused('member check refuses a malformed id', () => io.fetch(`${W}/members/check`, json({ sid: '../people', origin: 'https://x.example' })), 400);
    await step('member check says no for a sign-in it does not know', async () => {
      const res = await io.fetch(`${W}/members/check`, json({ sid: 'e'.repeat(32), origin: 'https://x.example' }));
      const body = await res.json();
      if (res.status !== 200 || body.ok !== false) throw new Error(`answered ${res.status} ${JSON.stringify(body)}`);
    });
    if (cfg.smoke) return finish();

    // ── The test repository is ready, and is a test repository ──
    owner = await repoReady(cfg, io, { step });
    let field;
    await step('starting state recorded', async () => {
      start = (await owner.request('GET', `/repos/${R}/git/ref/${encodeURIComponent('heads/' + cfg.branch)}`)).object.sha;
      original = (await getFile(owner, R, 'index.html', cfg.branch)).text;
      const values = readValues(original);
      field = cfg.field || Object.keys(values).find(k => typeof values[k] === 'string' && values[k].trim() && !/</.test(values[k]));
      if (!field || values[field] === undefined) throw new Error('index.html has no plain-text data-cms field to edit (set KILN_E2E_FIELD to one)');
      return `${cfg.branch} at ${start.slice(0, 7)}; editing the field "${field}"`;
    });
    let startingPage;
    await step(`the test repository has a starting page for new pages that holds a script of its own (${STARTING_PAGE})`, async () => {
      const example = 'for example <script>document.documentElement.classList.add("js")</script> before its </body>';
      try { startingPage = (await getFile(owner, R, STARTING_PAGE, cfg.branch)).text; }
      catch { throw new Error(`there is no ${STARTING_PAGE} on ${cfg.branch}. Add one to the test repository: a whole page with a heading marked data-cms="page_title" and one script written into the page itself, ${example}. Nothing was written`); }
      if (!OWN_SCRIPT.test(startingPage)) throw new Error(`${STARTING_PAGE} holds no script written into the page itself, so a new page made from it would not show whether an editor's page may keep the site's own script. Add one, ${example}. Nothing was written`);
    });

    // ── Three editors, as People & access would make them ──
    let plain, granted, suggest;
    await step('three short-lived editor sessions made (default tools; New page + Theme; suggest-only)', async () => {
      plain = await editors.make('default');
      granted = await editors.make('granted');
      suggest = await editors.make('suggest');
      await editors.settle(plain);
    });
    const head = async () => (await owner.request('GET', `/repos/${R}/git/ref/${encodeURIComponent('heads/' + cfg.branch)}`)).object.sha;
    // GitHub can answer a read with the old state for a moment after a write.
    // After a write that succeeded, the branch is read again until it has
    // moved, and a file until it says what was just written, so a slow answer
    // is not taken for "the edit did not land" or, at clean-up, for somebody
    // else's commit.
    const noted = async () => {
      const before = lastOurs || start;
      let now = await head();
      for (let i = 0; i < 6 && now === before; i++) { if (io.sleep) await io.sleep(1500); now = await head(); }
      lastOurs = now; wrote = true;
    };
    const pageWhen = async (gh, ok) => {
      let f = await getFile(gh, R, 'index.html', cfg.branch);
      for (let i = 0; i < 6 && !ok(f.text); i++) { if (io.sleep) await io.sleep(1500); f = await getFile(gh, R, 'index.html', cfg.branch); }
      return f;
    };
    const P = `/repos/${R}`;

    // ── An editor with the default tools ──
    await step('editor reads the page through the worker', async () => {
      const seen = await getFile(plain.gh, R, 'index.html', cfg.branch);
      if (seen.text !== original) throw new Error('what the proxy returned is not what the repository holds');
    });
    const marker = `Kiln e2e ${run} at ${new Date(io.now()).toISOString()}`;
    await step('editor publishes a text edit', async () => {
      const cur = await getFile(plain.gh, R, 'index.html', cfg.branch);
      const next = applyEdits(cur.text, [{ key: field, html: marker }]);
      if (next.applied.length !== 1) throw new Error(`the field "${field}" could not be edited`);
      await putFile(plain.gh, R, 'index.html', { text: next.html, sha: cur.sha, branch: cfg.branch, message: `E2E ${run}: edit ${field} (via Kiln)` });
      await noted();
      if (!(await pageWhen(owner, t => t.includes(marker))).text.includes(marker)) throw new Error('the repository does not hold the edit');
      return lastOurs.slice(0, 7);
    });
    if (cfg.site) {
      await step(`the edit appears on ${cfg.site}`, async () => {
        for (let i = 0; i < 40; i++) {
          try { if ((await (await io.fetch(`${cfg.site}/?e2e=${io.now()}`, { headers: { 'Cache-Control': 'no-cache' } })).text()).includes(marker)) return `after about ${i * 7} seconds`; } catch { /* keep waiting */ }
          await io.sleep(7000);
        }
        throw new Error('not there after 280 seconds: is the site deploying from this repository?');
      });
    }
    await step('editor puts the page back, byte for byte', async () => {
      const cur = await pageWhen(plain.gh, t => t.includes(marker));
      await putFile(plain.gh, R, 'index.html', { text: original, sha: cur.sha, branch: cfg.branch, message: `E2E ${run}: restore ${field} (via Kiln)` });
      await noted();
      if ((await pageWhen(owner, t => t === original)).text !== original) throw new Error('the page is not what it was');
    });
    await step('editor publishes two pictures in one commit (the staged-upload path: blobs, tree, commit, branch move)', async () => {
      const c = await commitFiles(plain.gh, R, cfg.branch, [
        { path: `assets/uploads/kiln-e2e-${run}-a.png`, base64: PNG },
        { path: `assets/uploads/kiln-e2e-${run}-b.png`, base64: PNG },
      ], `E2E ${run}: upload 2 files (via Kiln)`);
      await noted();
      if (lastOurs !== c.sha) throw new Error('the branch is not at the commit that was made');
      return c.sha.slice(0, 7);
    });
    await step('editor saves a draft (a new kiln-drafts branch, then a write to it)', async () => {
      let exists = true;
      try { await plain.gh.request('GET', `${P}/git/ref/${encodeURIComponent('heads/kiln-drafts')}`); } catch { exists = false; }
      if (!exists) { await plain.gh.request('POST', `${P}/git/refs`, { ref: 'refs/heads/kiln-drafts', sha: await head() }); refsMade.push('heads/kiln-drafts'); }
      let sha;
      try { sha = (await getFile(plain.gh, R, 'index.html', 'kiln-drafts')).sha; } catch { /* a new draft */ }
      await putFile(plain.gh, R, 'index.html', { text: applyEdits(original, [{ key: field, html: `draft ${run}` }]).html, sha, branch: 'kiln-drafts', message: `E2E ${run}: draft (via Kiln)` });
      return exists ? 'the branch was already there; left in place' : 'branch created';
    });
    await step('editor names a version (a tag on an earlier commit)', async () => {
      const name = `kiln/${Math.floor(io.now() / 1000)}-e2e-${run}`;
      await plain.gh.request('POST', `${P}/git/refs`, { ref: `refs/tags/${name}`, sha: start });
      refsMade.push(`tags/${name}`);
    });

    // ── What that editor must NOT be able to do. Each is tried for real. ──
    const b64 = (text) => encodeContent(text);
    await refused('refused: an SVG upload', () => plain.raw('PUT', `${P}/contents/assets/uploads/kiln-e2e-${run}.svg`, { message: 'x', branch: cfg.branch, content: b64('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>') }), 403, 'file_active');
    await refused('refused: a script added to a page', async () => {
      const cur = await getFile(plain.gh, R, 'index.html', cfg.branch);
      return plain.raw('PUT', `${P}/contents/index.html`, { message: 'x', branch: cfg.branch, sha: cur.sha, content: b64(cur.text.replace(/<\/body>/i, '<script>alert(1)</script></body>')) });
    }, 403, 'scripts or executable markup');
    await refused('refused: a workflow file', () => plain.raw('PUT', `${P}/contents/.github/workflows/kiln-e2e.yml`, { message: 'x', branch: cfg.branch, content: b64('on: push\n') }), 403, 'forbidden path');
    await refused('refused: deleting a file (a tree entry with no content)', () => plain.raw('POST', `${P}/git/trees`, { base_tree: start, tree: [{ path: 'index.html', mode: '100644', type: 'blob', sha: null }] }), 403, 'no_delete');
    await refused('refused: moving the branch back to an earlier commit', () => plain.raw('PATCH', `${P}/git/refs/heads/${cfg.branch}`, { sha: start }), 403, 'ref_not_direct');
    await refused('refused: a forced branch update', () => plain.raw('PATCH', `${P}/git/refs/heads/${cfg.branch}`, { sha: start, force: true }), 403, 'force');
    await refused('refused: a new branch at a commit the repository does not have', () => plain.raw('POST', `${P}/git/refs`, { ref: `refs/heads/kiln/e2e-${run}-x`, sha: 'f'.repeat(40) }), 403, 'ref_not_ancestor');
    await refused('refused: a stylesheet, without the Theme tool', () => plain.raw('PUT', `${P}/contents/assets/kiln-e2e-${run}.css`, { message: 'x', branch: cfg.branch, content: b64('h1{color:red}') }), 403, 'grant_required');
    await refused('refused: a new page, without the New page tool', () => plain.raw('PUT', `${P}/contents/kiln-e2e-${run}.html`, { message: 'x', branch: cfg.branch, content: b64('<!doctype html><title>x</title><p>x</p>') }), 403, 'grant_required');
    await refused('refused: an editor limited to some parts of a page changing words outside them', async () => {
      // As People & access makes one who may edit only the named parts. No part of the test page has this name, so every change is outside it.
      const limited = await editors.make('parts');
      await editors.settle(limited);
      const cur = await getFile(limited.gh, R, 'index.html', cfg.branch);
      return limited.raw('PUT', `${P}/contents/index.html`, { message: 'x', branch: cfg.branch, sha: cur.sha, content: b64(cur.text.replace(/<\/body>/i, '<p>kiln e2e</p></body>')) });
    }, 403, 'section_scope');
    await step('none of the refused requests changed the branch', async () => {
      if (await head() !== lastOurs) throw new Error('the branch moved');
    });

    // ── An editor who was given New page and Theme ──
    await step('granted editor publishes a new page and a picture in one commit', async () => {
      const c = await commitFiles(granted.gh, R, cfg.branch, [
        { path: `kiln-e2e-${run}.html`, text: `<!doctype html>\n<html><head><title>E2E ${run}</title></head>\n<body>\n<h1 data-cms="t">E2E ${run}</h1>\n<h2>What nobody has marked yet</h2>\n<p>A paragraph the first pass should find.</p>\n</body></html>\n` },
        { path: `assets/uploads/kiln-e2e-${run}-c.png`, base64: PNG },
      ], `E2E ${run}: new page (via Kiln)`);
      await noted();
      return c.sha.slice(0, 7);
    });
    await step('granted editor makes that whole page editable (the first pass the editor makes: marks added, nothing else, one commit)', async () => {
      // What "Make this whole page editable" does in the editor (src/editor/whole-page.js), through the same write.
      const file = `kiln-e2e-${run}.html`;
      const read = async (gh, ok) => {
        let f = null;
        for (let i = 0; i < 6; i++) {
          try { f = await getFile(gh, R, file, cfg.branch); } catch { f = null; }
          if (f && ok(f.text)) break;
          if (io.sleep) await io.sleep(1500);
        }
        return f;
      };
      const cur = await read(granted.gh, () => true);
      if (!cur) throw new Error(`the new page ${file} could not be read through the worker`);
      const pass = wholePagePass(cur.text);
      if (pass.state !== 'ready' || pass.counts.fields !== 2) throw new Error(`the first pass over the new page said ${pass.state} ${JSON.stringify(pass.counts || {})}; it should find the heading and the paragraph`);
      const write = wholePageWrite(cur.text, pass.counts);
      if (!write.html) throw new Error(`nothing to write: ${write.why}`);
      await putFile(granted.gh, R, file, { text: write.html, sha: cur.sha, branch: cfg.branch, message: wholePageMessage(file, pass.counts) });
      await noted();
      if ((await read(owner, t => t === write.html))?.text !== write.html) throw new Error('the repository does not hold the page with its marks');
      return markedWords(pass.counts);
    });
    // What "New post or page" does for a page (src/editor/main.js): the
    // starting page with the title put in, the character set named and Kiln
    // loaded from where the site's pages load it.
    const fromStartingPage = (title) => {
      const filled = applyEdits(startingPage, [{ key: 'page_title', html: title }]).html.replaceAll('{{title}}', title);
      const loads = [...original.matchAll(/<script\b[^>]*\ssrc\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
      return readyPage(filled, kilnFilesOn(loads)).html;
    };
    await step("granted editor makes a new page from the site's starting page, which holds a script of the owner's (in one commit, as New post or page does, and again as one file)", async () => {
      const text = fromStartingPage(`E2E ${run} from the starting page`);
      // The worker's own reason, when it says no: the transport's message leaves it out.
      const said = (how) => (err) => { throw new Error(`${how}, the worker answered ${err.status || 'nothing'}: ${(err.data && err.data.error) || err.message}${err.data && err.data.detail ? ` (${String(err.data.detail).slice(0, 80)})` : ''}`); };
      const c = await commitFiles(granted.gh, R, cfg.branch, [{ path: `kiln-e2e-${run}-made.html`, text }], `E2E ${run}: new page from the starting page (via Kiln)`).catch(said('made in one commit'));
      await noted();
      if (lastOurs !== c.sha) throw new Error('the branch is not at the commit that was made');
      await putFile(granted.gh, R, `kiln-e2e-${run}-made-2.html`, { text, branch: cfg.branch, message: `E2E ${run}: new page from the starting page, as one file (via Kiln)` }).catch(said('written as one file'));
      await noted();
      return c.sha.slice(0, 7);
    });
    await refused('refused: the same new page with one script more than the starting page has', () => {
      const text = fromStartingPage(`E2E ${run} one script more`).replace(/<\/body>/i, '<script>alert(1)</script></body>');
      return granted.raw('PUT', `${P}/contents/kiln-e2e-${run}-more.html`, { message: 'x', branch: cfg.branch, content: b64(text) });
    }, 403, 'scripts or executable markup');
    await step('granted editor writes a stylesheet', async () => {
      await putFile(granted.gh, R, `assets/kiln-e2e-${run}.css`, { text: 'h1 { color: inherit; }\n', branch: cfg.branch, message: `E2E ${run}: stylesheet (via Kiln)` });
      await noted();
    });

    // ── A suggest-only editor ──
    await refused('refused: a suggest-only editor publishing straight to the site', async () => {
      const cur = await getFile(suggest.gh, R, 'index.html', cfg.branch);
      return suggest.raw('PUT', `${P}/contents/index.html`, { message: 'x', branch: cfg.branch, sha: cur.sha, content: b64(applyEdits(cur.text, [{ key: field, html: 'nope' }]).html) });
    }, 403, 'suggest-mode');
    await step('suggest-only editor writes its preview to its own scratch branch', async () => {
      const name = `kiln/suggest-e2e-${run}`;
      await suggest.gh.request('POST', `${P}/git/refs`, { ref: `refs/heads/${name}`, sha: await head() });
      refsMade.push(`heads/${name}`);
      const cur = await getFile(suggest.gh, R, 'index.html', name);
      await putFile(suggest.gh, R, 'index.html', { text: applyEdits(cur.text, [{ key: field, html: `suggested ${run}` }]).html, sha: cur.sha, branch: name, message: `E2E ${run}: suggestion preview (via Kiln)` });
    });

    // ── The owner, signed in with the GitHub token kept on the worker ──
    if (cfg.origin) {
      let site;
      await step('an owner session made from GH_TOKEN, as a sign-in with keep=server makes one', async () => {
        site = await editors.makeOwner(cfg.origin);
        await editors.settle(site);
        const me = await site.get('/auth/session');
        const body = await me.json().catch(() => ({}));
        if (me.status !== 200 || body.role !== 'owner' || String(body.repo).toLowerCase() !== R.toLowerCase()) throw new Error(`/auth/session answered ${me.status} ${JSON.stringify(body).slice(0, 160)}`);
      });
      await step('owner reads the page through the worker', async () => {
        if ((await getFile(site.gh, R, 'index.html', cfg.branch)).text !== original) throw new Error('what the proxy returned is not what the repository holds');
      });
      const ownerMark = `Kiln e2e ${run} owner at ${new Date(io.now()).toISOString()}`;
      await step('owner publishes a text edit through the worker', async () => {
        const cur = await getFile(site.gh, R, 'index.html', cfg.branch);
        const next = applyEdits(cur.text, [{ key: field, html: ownerMark }]);
        if (next.applied.length !== 1) throw new Error(`the field "${field}" could not be edited`);
        await putFile(site.gh, R, 'index.html', { text: next.html, sha: cur.sha, branch: cfg.branch, message: `E2E ${run}: owner edit ${field}` });
        await noted();
        if (!(await pageWhen(owner, t => t.includes(ownerMark))).text.includes(ownerMark)) throw new Error('the repository does not hold the edit');
        return lastOurs.slice(0, 7);
      });
      await step('owner puts the page back, byte for byte', async () => {
        const cur = await pageWhen(site.gh, t => t.includes(ownerMark));
        await putFile(site.gh, R, 'index.html', { text: original, sha: cur.sha, branch: cfg.branch, message: `E2E ${run}: owner restore ${field}` });
        await noted();
        if ((await pageWhen(owner, t => t === original)).text !== original) throw new Error('the page is not what it was');
      });
      await refused('refused: the owner session on another repository', () => site.raw('GET', `/repos/${R.split('/')[0]}/kiln-e2e-not-this-one-${run}/contents/index.html`), 403, 'owner_scope');
      await refused('refused: the owner session climbing out of its repository', () => site.raw('GET', `${P}/contents/%2e%2e/%2e%2e/kilncms/kiln/contents/README.md`), [400, 403]);
      await refused('refused: the owner session from another address', () => site.raw('GET', `${P}/contents/index.html`, undefined, 'https://kiln-e2e-elsewhere.invalid'), 403, 'owner_origin');
    }

    // ── Only with --rename: does what the worker stores follow the repository to a new name? ──
    if (cfg.rename) {
      await followsARename({ cfg, io, owner, step, record, run, field, value: readValues(original)[field], suggest, sessions: editors.keys });
    }
  } catch (err) {
    if (!(err instanceof Stop)) record('the run itself', false, err.message);
  } finally {
    // ── Put everything back, whatever happened ──
    await putBack({ cfg, io, record, owner, sessions: editors.keys, unseat: editors.unseat, refsMade, start, lastOurs, wrote, run,
      same: async () => (await getFile(owner, R, 'index.html', cfg.branch)).text === original });
  }
  return finish();

  function finish() {
    const failed = checks.filter(c => !c.ok);
    io.log(`\n${checks.length - failed.length}/${checks.length} checks passed${cfg.smoke ? ' (smoke: nothing was written)' : ''}`);
    if (!cfg.smoke) {
      io.log(`\nNot covered here, check by hand on staging:
  · Google sign-in as an invited editor and as a member
  · a member is signed out within five minutes of being removed in People & access
  · Kiln Cloud with billing in test mode: cancel keeps editing until the period ends; Remove cancels the subscription
  · npx github:kilncms/kiln#release doctor in the test site prints the versions line${cfg.origin ? '' : `
  · an owner session (set KILN_E2E_ORIGIN, or KILN_E2E_SITE, to an address the worker allows to run those steps here)`}`);
    }
    return { ok: failed.length === 0, checks };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const cfg = readConfig(process.env, process.argv.slice(2));
    console.log(`Kiln e2e against ${cfg.worker}${cfg.smoke ? ' (smoke)' : `, repository ${cfg.repo}`}\n`);
    const result = await run(cfg, realIo(cfg));
    process.exit(result.ok ? 0 : 1);
  } catch (err) {
    console.error(err instanceof Stop ? err.message : `✗ ${err.stack || err.message}`);
    process.exit(2);
  }
}
