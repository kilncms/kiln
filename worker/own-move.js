/**
 * Bring your own host, the move (migration 0036, design v2 "With a host: from payment to live"): a site we keep,
 * paid at the Kiln Cloud price, moves its files into a repository the person made in their own GitHub account,
 * and their own host publishes it from there. Only while OWN_HOST_MOVE is on for the site's account
 * (engage.js ownHostMoveFor); cloud.js gives the routes and everything this file needs to reach GitHub.
 *
 * The steps, each stored in `own_moves.step`, each safe to run twice and able to carry on where it stopped:
 *
 *   github    the account has no GitHub connected yet (today's connect routes do it)
 *   repo      waiting for the person to name the empty repository they made on GitHub's form
 *   install   named; Kiln's app must be on it, the repository must belong to their GitHub account, and it must
 *             be empty (GitHub's own README, LICENSE or .gitignore at most). Anything else: refused, nothing written
 *   copying   the kept repository's files go across with Kiln's app: in a repository with no commit, the first
 *             file by the plain contents call; the rest as one commit. `.github/workflows/` is left out, and
 *             `assets/kiln-config.js` is written fresh, naming the new repository, without the `preview:` line
 *   host      copied; waiting for the address their host shows for the site
 *   checking  that address is looked at until it serves this site (Kiln's script tags, and a settings file that
 *             names the new repository)
 *   done      the site's row changed in one statement: kept 0, repo, origin = the host's address, plan 'cloud',
 *             move_state 'done'. Then invited editors are copied to the new repository's list (`people:<repo>`)
 *             and the new address and repository are marked for free days
 *
 * Until `done` the site's row is exactly what it was, so its temporary address on Kiln's hosting stays up and a
 * move that stops leaves a working site. The temporary address stays up after `done` too, serving the last files
 * it had: in the same batch as the row, its hosting row is marked `moved`, and every job of Kiln's hosting
 * (hosted.js, lookafter.js) leaves a `moved` site alone: nothing is published to the temporary address again and
 * nothing is committed into the person's repository. The 7-day overlap, the redirect after it and the take-down are
 * own-moved.js, counted from `done_at`.
 *
 * Nothing here deletes, renames or transfers a repository, writes to the kept repository, or writes anywhere in
 * the person's repository but its default branch. The only writes into the person's repository are one contents
 * call (when it has no commit at all) and one commit, both after the empty check passed.
 */
import { gh, refPath, kilnConfigFile, withKilnTags } from './prepare.js';
import { visit, refusedAddress } from './sitecheck.js';
import { inKeepOrg, KEPT_REPO_DAYS } from './keeps.js';
import { publishesFromGitHub, OWN_HOSTS, OWN_HOST_SAID } from './own-host.js';
import { OVERLAP_MS, REDIRECT_MS } from './own-moved.js';
import { kilnAddress, publishedFiles, hasMembersArea } from './hosting.js';
import { waitAsked } from './files-in.js';
import { dayIn, operatorTimeZone } from './customer-card.js';

export const CONFIG_FILE = 'assets/kiln-config.js';
/** What GitHub's own form may put in a new repository. Anything else in it, and the repository is not empty. */
export const GITHUB_OWN_FILES = Object.freeze(['README.md', 'LICENSE', '.gitignore']);
export const MOST_FILES = 400;         // as many as a kept site starts with at most (keeps.js)
/**
 * GitHub takes about 80 requests a minute that make content, then answers 403 with `retry-after` (a real move of 276
 * files, 21 Dec: the first 186 went in 27 seconds, then every one was refused). So a turn is FILES_A_TURN files, and
 * turns start TURN_EVERY_MS apart: 72 files a minute. Whoever asks sooner is told how long to wait (`wait`, seconds).
 */
export const FILES_A_TURN = 24;
export const TURN_EVERY_MS = 20000;
const AT_ONCE = 6;
const BIG_FILE = 8 * 1024 * 1024;   // a file bigger than this goes across alone, so a few big ones are never held at once
/** A file bigger than this is not carried at all (it is held as text several times over, and a Worker has 128 MB). */
export const HUGE_FILE = 20 * 1024 * 1024;
/** The hosting row of a site that moved to its own host (finish): Kiln's hosting jobs leave it alone. */
export const HOSTING_MOVED = 'moved';
export const LOOK_EVERY_MS = 10000;    // the host's address is looked at once in ten seconds at most, whoever asks
export const STEPS = Object.freeze(['github', 'repo', 'install', 'copying', 'host', 'checking', 'done']);
const REPO_NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
export const FIRST_MESSAGE = "Kiln's settings for this site";
export const MOVE_MESSAGE = "This site's files, moved from Kiln";

const HOST_NAMES = Object.freeze({ netlify: 'Netlify', cloudflare_pages: 'Cloudflare Pages', vercel: 'Vercel', github_pages: 'GitHub Pages', other_github: 'your host' });
export const hostName = (host) => HOST_NAMES[host] || 'your host';

/** The words a stop carries. The service gives the facts and these sentences; the dashboard draws them. */
export const MOVE_SAID = Object.freeze({
  check_try_again: 'We could not check your site just now. Nothing was changed. Please try again in a minute.',
  paid_first: "We move a site's files into your own GitHub once the site has been paid for. Please subscribe on the site's row first.",
  not_kept: "Only a site we keep the files of moves this way. This site's files are already in a GitHub repository of its own.",
  not_cloud: 'This site is paid on Kiln Cloud + hosting, where we host it for you. Moving it to a host of your own is not ready yet.',
  github_host: OWN_HOST_SAID.github_host,
  needs_github: 'Please connect your GitHub account first, so we can find the repository you made.',
  bad_repo: 'The repository should look like owner/name, for example ada/oak-bakery.',
  in_keep_org: 'That is where we keep the site\'s files now. Please make a repository in your own GitHub account.',
  repo_taken: 'That repository is already used by a site on Kiln. Please make a new, empty one.',
  not_installed: 'Please add our app on GitHub, choose this repository there, then come back to this page.',
  not_yours: 'That repository belongs to a different GitHub account than the one connected here. Please make the repository in your own GitHub account.',
  not_empty: 'This repository already has files in it. Please choose an empty one, so nothing of yours is changed.',
  too_big: `This site has more than ${MOST_FILES} files, which is more than this move can carry. Please write to hello@kilncms.com and we will help.`,
  file_too_big: 'One of this site\'s files is larger than 20 MB, which is more than this move can carry. Please write to hello@kilncms.com and we will help.',
  bad_address: 'Please give the full address your host shows for the site, starting with https://.',
  same_address: 'That is the temporary address where we host the copy. Please give the address your host shows for the site.',
  kiln_address: 'That is an address of Kiln\'s own, which goes away with our hosting. Please give the address your host shows for the site.',
  address_taken: 'That address is already used by another site on Kiln. Please check the address your host shows.',
  pages_shared: 'GitHub Pages shows all of your project sites at one address, and another of your sites on Kiln already uses it. Please give this site a domain of its own in its repository\'s Pages settings, then give that address here.',
  not_yet: 'Please finish the step before this one first.',
  started: 'The move has started, so the host can no longer be changed here.',
  try_again: 'GitHub did not answer just now. Nothing was changed. Please try again in a minute.',
  billing_try_again: 'We could not check the payment with Stripe just now. Nothing was changed. Please try again in a minute.',
  changed: 'Your repository changed while we were copying, so we stopped and changed nothing more in it. Your site is still up at its temporary address. Please write to hello@kilncms.com and we will help.',
  members_area: 'Some of this site\'s pages are only for its members, and a host of your own would show them to everybody. On Kiln Cloud + hosting they stay private. If you would like the site on your own host, please write to hello@kilncms.com.',
  not_found: 'That site is not one of yours.',
});
/**
 * Review M2: a site whose own domain is on Kiln does not move until the domain has gone where the site goes, or the
 * domain would stop showing the site when the temporary address comes down. Said in the words of Moving away on the
 * site's row, where the steps for the domain are.
 */
export const domainOnKiln = (domain, host) => `Your own domain, ${domain}, is connected to Kiln. Please move your domain to ${hostName(host)} first, using the steps under Moving away on the site's row, then come back here.`;
export const domainWaiting = (domain) => `Your own domain, ${domain}, is still being connected to Kiln. Please remove it on the site's row first, then come back here.`;
/** `try_again` while the files are being copied, where "nothing was changed" would be false beside the count of files. */
export const COPY_TRY_AGAIN = 'GitHub did not answer just now. The files copied so far are kept. Please carry on in a minute.';
export const copyStopped = (done, all) => `The move stopped while copying (${done} of ${all} files). Your site is still up at its temporary address.`;
export const notThisOne = (address, host, repo) => `We found a site at ${address}, but not this one yet. Please check that ${hostName(host)} is connected to ${repo}.`;

const STATUS = { paid_first: 403, not_kept: 409, not_cloud: 409, github_host: 409, needs_github: 409, bad_repo: 400, in_keep_org: 400, repo_taken: 409, not_installed: 409,
  not_yours: 403, has_domain: 409, domain_waiting: 409, kiln_address: 400, not_empty: 409, too_big: 409, file_too_big: 409, pages_shared: 409, billing_try_again: 503, bad_address: 400, same_address: 400, address_taken: 409, not_yet: 409, started: 409, try_again: 503, copy_stopped: 502, not_found: 404, bad_host: 400, not_this_one: 409, changed: 409, check_try_again: 503, members_area: 409 };

class Stop extends Error {
  constructor(code, error, extra = {}) { super(code); this.code = code; this.said = error || MOVE_SAID[code] || MOVE_SAID.try_again; this.extra = extra; }
}

// ─── The stored move ──────────────────────────────────────────────────────────

export async function moveRow(env, siteId) {
  try { return await env.kiln_cloud.prepare('SELECT * FROM own_moves WHERE site_id = ?').bind(String(siteId)).first() || null; }
  catch { return null; }
}
/**
 * Another request changed this move since its row was read here (a second tab, or somebody naming another repository
 * while this one was being checked). Nothing was written: what this request found out was about a row that is gone.
 */
class Overtaken extends Stop { constructor() { super('try_again'); } }

/**
 * Writes to the row only while it is still the one that was read: the same repository, at the same step. Without that,
 * two requests at once could leave one repository's name beside the checks another one passed, and the move would
 * finish with a repository that is somebody else's.
 */
async function save(env, j, fields, now) {
  const keys = Object.keys(fields);
  const out = await env.kiln_cloud.prepare(`UPDATE own_moves SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE site_id = ? AND repo IS ? AND repo_id IS ? AND step = ?`)
    .bind(...keys.map(k => fields[k]), now, j.site_id, j.repo ?? null, j.repo_id ?? null, j.step).run();
  if (out?.meta?.changes === 0) throw new Overtaken();
  Object.assign(j, fields, { updated_at: now });
  return j;
}

/** The sentence of the stop kept on the row, for a page opened after it happened. */
function stopSaid(site, j) {
  if (j.stop === 'copy_stopped') return copyStopped(Number(j.files_done) || 0, Number(j.files_all) || 0);
  if (j.stop === 'try_again' && j.step === 'copying') return COPY_TRY_AGAIN;
  if (j.stop === 'not_this_one') return notThisOne(j.host_origin || '', site.own_host, j.repo || '');
  return Object.hasOwn(MOVE_SAID, j.stop) ? MOVE_SAID[j.stop] : null;
}

/** Where the move of one site stands, as the dashboard draws it. */
export function moveFacts(site, j) {
  return {
    step: site.move_state === 'done' ? 'done' : j ? j.step : site.move_state === 'waiting' ? 'start' : null,
    stop: j?.stop || null,
    said: j?.stop ? stopSaid(site, j) : null,
    host: site.own_host || null,
    repo: j?.repo || null,
    branch: j?.branch || null,
    files: { done: Number(j?.files_done) || 0, all: Number(j?.files_all) || 0 },
    address: j?.host_origin || null,
    temporary: site.move_state === 'done' ? null : site.origin || null,
    done_at: j?.done_at ?? null,
  };
}

// ─── Checks before any step ───────────────────────────────────────────────────

/** Null, or the code that stops a move of this site before anything is read: the site must be kept, on Kiln Cloud, paid, with a host that publishes from GitHub. */
export function moveRefusal(site, { paid }) {
  if (!site) return 'not_found';
  if (Number(site.kept) !== 1 && site.move_state !== 'done') return 'not_kept';
  if (!paid) return 'paid_first';
  if (site.plan !== 'cloud' || !['waiting', 'done'].includes(site.move_state)) return 'not_cloud';
  if (!publishesFromGitHub(site.own_host)) return 'github_host';
  return null;
}

/** GitHub asked for a wait of `seconds`. While the files are copied the move waits and carries on by itself; at any other step it is "try again". */
class Wait extends Stop { constructor(seconds) { super('try_again'); this.seconds = Math.max(1, Math.ceil(seconds)); } }
const waitKey = (siteId) => `ownmovewait:${siteId}`;   // KV: until when GitHub asked this move to wait (ms)
/** Seconds until the next turn of the copy may start: GitHub's own wait, or what is left of TURN_EVERY_MS since the last turn started. */
async function turnWait(env, j, now, { asked = true } = {}) {
  const until = asked ? Number(await env.KILN.get(waitKey(j.site_id))) || 0 : 0;
  const next = !j.stop && Number(j.files_done) > 0 ? Number(j.updated_at) + TURN_EVERY_MS : 0;
  return Math.max(0, Math.ceil((Math.max(until, next) - now) / 1000));
}

const answer = (status, body) => ({ status, body });
const facts = (site, j, more = {}) => answer(200, { ok: true, ...more, move: moveFacts(site, j) });
const stopped = (site, j, s) => answer(STATUS[s.code] || 409, { error: s.code === 'try_again' && j?.step === 'copying' ? COPY_TRY_AGAIN : s.said, code: s.code, ...s.extra, move: moveFacts(site, j) });

/** The site's own domain while it is on Kiln (live, or waiting for its name servers), or null. */
export async function domainOnKilnRow(env, siteId) {
  try { return await env.kiln_cloud.prepare("SELECT name, state FROM domains WHERE site_id = ? AND state IN ('live', 'waiting')").bind(String(siteId)).first() || null; }
  catch (e) {
    // S3a review L8: only a database migration 0006 has not reached (no domains table) means no domain. Any other
    // error stops the step with "try again": a hiccup is never read as "this site has no domain".
    if (/no such table/i.test(String(e?.message || e))) return null;
    throw new Stop('check_try_again');
  }
}
/**
 * The site's own domain while it is live on Kiln, or null (S3b review M3: the price switch and the payment page refuse
 * Kiln Cloud while there is one). Throws on a database error, as the move's own check does.
 */
export async function liveDomainOnKiln(env, siteId) {
  const d = await domainOnKilnRow(env, siteId);
  return d && d.state === 'live' ? d : null;
}
/** Throws the stop for a site whose own domain is on Kiln (review M2). Asked as the move starts and before its last step. */
async function noDomainOnKiln(env, site) {
  const d = await domainOnKilnRow(env, site.id);
  if (!d) return;
  throw d.state === 'live' ? new Stop('has_domain', domainOnKiln(d.name, site.own_host), { domain: d.name }) : new Stop('domain_waiting', domainWaiting(d.name), { domain: d.name });
}

// ─── GitHub ───────────────────────────────────────────────────────────────────

async function ask(token, method, path, body) {
  let r;
  try { r = await gh(token, method, path, body); } catch { throw new Stop('try_again'); }
  const s = waitAsked(r);
  if (s != null) throw new Wait(s);
  return r;
}
async function okJson(r, status = null) {
  if (!(status ? r.status === status : r.ok)) throw new Stop('try_again', null, { github: r.status });
  return r.json();
}
/** The commit at the tip of a branch, or null when the repository has no commit at all (GitHub answers 409, or 404 for the branch). */
async function headOf(token, repo, branch) {
  const r = await ask(token, 'GET', `/repos/${repo}/git/ref/heads/${refPath(branch)}`);
  if (r.status === 404 || r.status === 409) return null;
  return (await okJson(r))?.object?.sha || null;
}
/** Every entry of a commit's tree: [{ path, mode, type, sha }]. */
async function treeOf(token, repo, sha) {
  const t = await okJson(await ask(token, 'GET', `/repos/${repo}/git/trees/${sha}?recursive=1`));
  return { entries: Array.isArray(t.tree) ? t.tree : [], truncated: !!t.truncated };
}
const b64 = (text) => { const bytes = new TextEncoder().encode(text); let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
/** Git's own name for a file's content: the same sha GitHub gives the blob, so a file already there is known by it. */
export async function gitBlobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length); all.set(head); all.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const githubOwn = (e) => e.type === 'blob' && GITHUB_OWN_FILES.includes(e.path);
const sameEntry = (want, e) => want && want.sha === e.sha && want.mode === e.mode;

/**
 * Paid, as Stripe says it at this moment (cloud.js passes billing.js stripeMovePaid): active, its latest invoice
 * paid, and that money not refunded in full or disputed. Asked only as the move starts and before its last step.
 * Stripe not answering, or no way to ask it, stops the step with a calm "try again": never a move on a guess.
 */
async function paidAtStripe(ctx) {
  const said = typeof ctx.paidAtStripe === 'function' ? await ctx.paidAtStripe().catch(() => null) : null;
  if (said && said.state === 'paid') return;
  throw new Stop(said && said.state === 'not_paid' ? 'paid_first' : 'billing_try_again');
}

// ─── The steps ────────────────────────────────────────────────────────────────

/**
 * Starts the move, or answers where it stands. ctx: { site, account, paid, now }.
 * Writes one row of own_moves the first time; never touches the site's row.
 */
export async function moveStart(env, ctx) {
  const { site, account, now = Date.now() } = ctx;
  const no = moveRefusal(site, ctx);
  if (no) return stopped(site, null, new Stop(no));
  let j = await moveRow(env, site.id);
  if (!j && site.move_state !== 'done') {
    // The site's own domain must not be on Kiln (review M2). Then Stripe itself is asked once, as the move starts:
    // the money must still be Kiln's.
    try { await noDomainOnKiln(env, site); await paidAtStripe(ctx); } catch (e) { if (e instanceof Stop) return stopped(site, null, e); throw e; }
    const step = account?.github_id ? 'repo' : 'github';
    await env.kiln_cloud.prepare('INSERT OR IGNORE INTO own_moves (site_id, account_id, step, started_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(site.id, site.account_id, step, now, now).run();
    j = await moveRow(env, site.id);
  }
  return facts(site, j);
}

/** The repository the person made. ctx as moveStart, plus { appToken, installUrl, canPush }. Then its checks run at once. */
export async function moveNameRepo(env, ctx, name) {
  const { site, now = Date.now() } = ctx;
  const no = moveRefusal(site, ctx);
  if (no) return stopped(site, null, new Stop(no));
  const j = await moveRow(env, site.id);
  if (!j) return stopped(site, j, new Stop('not_yet'));
  // A repository may be named again only while nothing has been written into the one named before. One that had no
  // commit at all may hold Kiln's settings file as soon as the copy reached its first file (`files_all` is set just
  // before it), even when the answer never came back.
  const free = ['github', 'repo', 'install'].includes(j.step)
    || (j.step === 'copying' && !j.first_commit && !j.copy_commit && (j.checked_head || !Number(j.files_all)));
  if (!free) return stopped(site, j, new Stop('started'));
  const repo = typeof name === 'string' ? name.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '') : '';
  if (!REPO_NAME.test(repo) || repo.includes('..')) return stopped(site, j, new Stop('bad_repo'));
  if (inKeepOrg(env, repo)) return stopped(site, j, new Stop('in_keep_org'));
  try {
    if (!ctx.account?.github_id) { await save(env, j, { step: 'github', stop: 'needs_github' }, now); return stopped(site, j, new Stop('needs_github')); }
    // Whether another site uses the repository is said only after it is known to be the person's (repoChecks).
    await save(env, j, { step: 'install', stop: null, repo, repo_id: null, branch: null, checked_head: null, source_sha: null, files_done: 0, files_all: 0, first_commit: null, copy_commit: null }, now);
  } catch (e) {
    if (!(e instanceof Overtaken)) throw e;
    return stopped(site, await moveRow(env, site.id), e);
  }
  return moveGo(env, ctx);
}

/**
 * Another site uses the repository, or another site's move holds it. A move holds a repository only once its checks
 * passed (Kiln's app on it, the person's own, empty): a name that was only typed, or refused, holds nothing, so
 * nobody can keep a repository from its owner by naming it first.
 */
async function repoTaken(env, repo, siteId) {
  return !!(await env.kiln_cloud.prepare('SELECT id FROM sites WHERE lower(repo) = lower(?) AND id <> ?').bind(repo, siteId).first())
    || !!(await env.kiln_cloud.prepare("SELECT site_id FROM own_moves WHERE lower(repo) = lower(?) AND site_id <> ? AND step IN ('copying', 'host', 'checking', 'done')").bind(repo, siteId).first());
}

/**
 * Carries on with whatever the move's step needs: the GitHub connection, the repository's checks, one turn of the
 * copy, one look at the host's address, or the last touches after the row changed. Safe to call at any time.
 * ctx: { site, account, paid, now, sess, worker, appToken, keepToken, installUrl, canPush, freeDays, note }.
 */
export async function moveGo(env, ctx) {
  const { site, now = Date.now() } = ctx;
  const no = moveRefusal(site, ctx);
  if (no) return stopped(site, null, new Stop(no));
  const j = await moveRow(env, site.id);
  if (!j) return stopped(site, j, new Stop('not_yet'));
  try {
    if (j.step === 'github') {
      if (ctx.account?.github_id) await save(env, j, { step: 'repo', stop: null }, now);
      else throw new Stop('needs_github');
    } else if (j.step === 'install') {
      await repoChecks(env, ctx, j);
      if (j.step === 'copying') await copyTurn(env, ctx, j);
    } else if (j.step === 'copying') {
      const wait = await turnWait(env, j, now);
      if (wait) return facts(site, j, { wait });
      // One turn at a time, whoever asks: a second tab that read the same row changes nothing here and is told to wait.
      const mine = await env.kiln_cloud.prepare("UPDATE own_moves SET updated_at = ? WHERE site_id = ? AND step = 'copying' AND updated_at = ?").bind(now, j.site_id, j.updated_at).run();
      if (mine?.meta?.changes === 0) return facts(site, j, { wait: Math.ceil(TURN_EVERY_MS / 1000) });
      j.updated_at = now;
      await copyTurn(env, ctx, j);
    } else if (j.step === 'checking') {
      await look(env, ctx, j);
    } else if (j.step === 'done') {
      await afterDone(env, ctx, j, { first: false });
    }
    // More turns to go: when the next one may start, so the dashboard asks again then.
    return facts(site, j, j.step === 'copying' ? { wait: await turnWait(env, j, Date.now(), { asked: false }) } : {});
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    // The other request carries the move on. This one says where it stands now and leaves no stop on a row that is not its own.
    if (e instanceof Overtaken) return facts(site, await moveRow(env, site.id));
    if (e instanceof Wait && j.step === 'copying') {
      // Not a stop: how far it got is on the row, and the next turn starts when GitHub said.
      try { await env.KILN.put(waitKey(j.site_id), String(Date.now() + e.seconds * 1000), { expirationTtl: Math.max(60, e.seconds) }); } catch { /* the next turn asks GitHub again */ }
      // A stop from before (Carry on was pressed, and GitHub asked for time) is over too, or a page opened now would read it.
      if (j.stop) {
        try { await env.kiln_cloud.prepare("UPDATE own_moves SET stop = NULL WHERE site_id = ? AND step = 'copying'").bind(j.site_id).run(); j.stop = null; } catch { /* the next turn clears it */ }
      }
      console.log(JSON.stringify({ evt: 'own_move_github_wait', site: j.site_id, seconds: e.seconds, files_done: j.files_done }));
      return facts(site, j, { wait: e.seconds });
    }
    // Written only while the move is still at the step that stopped: a second carry-on that lost a race to one that
    // moved the step on does not leave a stop behind it.
    if (e.code !== 'try_again' || j.step === 'copying') {
      try {
        await env.kiln_cloud.prepare('UPDATE own_moves SET stop = ?, updated_at = ? WHERE site_id = ? AND step = ?').bind(e.code, now, j.site_id, j.step).run();
        j.stop = e.code;
      } catch { /* the answer still says it */ }
    }
    return stopped(site, j, e);
  }
}

/** The address their host shows for the site. Then it is looked at once. */
export async function moveGiveHost(env, ctx, address) {
  const { site, now = Date.now() } = ctx;
  const no = moveRefusal(site, ctx);
  if (no) return stopped(site, null, new Stop(no));
  const j = await moveRow(env, site.id);
  if (!j || !['host', 'checking'].includes(j.step) || !j.copy_commit) return stopped(site, j, new Stop('not_yet'));
  const given = await ownHostAddress(env, { siteId: site.id, repo: j.repo, not: site.origin }, address);
  if (given.code) return stopped(site, j, new Stop(given.code));
  const { where } = given;
  try { await save(env, j, { step: 'checking', stop: null, host_origin: where, seen_at: null }, now); }
  catch (e) { if (e instanceof Overtaken) return facts(site, await moveRow(env, site.id)); throw e; }
  return moveGo(env, ctx);
}

/**
 * GitHub Pages publishes a project repository under a path of its owner's address (https://ada.github.io/oak/).
 * Such an address keeps its path, so the look finds the site there; the site's origin stays the bare address.
 * Any other address is its origin alone.
 */
function pagesProjectAddress(u, repo) {
  const project = String(repo || '').split('/')[1] || '';
  const first = u.pathname.split('/')[1] || '';
  if (!/\.github\.io$/i.test(u.hostname) || !project || first.toLowerCase() !== project.toLowerCase()) return null;
  return `${u.origin}/${project}/`;   // as GitHub spells the repository's name
}
/** The origin of the address the move looks at (a GitHub Pages project address carries a path). */
const originOf = (address) => { try { return new URL(address).origin; } catch { return address; } };
const sameHost = (a, b) => { try { return new URL(a).host.toLowerCase() === new URL(b).host.toLowerCase(); } catch { return false; } };
async function hostingAddress(env, siteId, origin) {
  try {
    const h = await env.kiln_cloud.prepare('SELECT url FROM hosting WHERE site_id = ?').bind(siteId).first();
    return !!(h && h.url && sameHost(h.url, origin));
  } catch { return false; }
}

/**
 * The repository is the person's own and has Kiln's app on it: { token, about, repo }, or a stop. Asked when it is
 * named, and once more right before the site's row is given its name (finish), whatever the move's row says by then.
 */
async function theirRepository(env, ctx, j) {
  // Whose it is, before Kiln's app is asked anything about it: a repository of another GitHub account gets one answer
  // whether or not it exists, has Kiln's app on it, or is used by a site on Kiln.
  if (!(await ownerIsTheirs(ctx, j.repo.split('/')[0])) && !(ctx.canPush && await ctx.canPush(j.repo))) throw new Stop('not_yours');
  const token = await ctx.appToken(j.repo).catch(() => null);
  if (!token) throw new Stop('not_installed', null, { install_url: await ctx.installUrl() });
  const r = await ask(token, 'GET', `/repos/${j.repo}`);
  if (r.status === 404) throw new Stop('not_installed', null, { install_url: await ctx.installUrl() });
  const about = await okJson(r);
  const repo = typeof about.full_name === 'string' && REPO_NAME.test(about.full_name) ? about.full_name : j.repo;
  if (inKeepOrg(env, repo)) throw new Stop('in_keep_org');
  // Whose it is: GitHub's number for the owner, which a renamed login cannot fake, against the account's own.
  // An organisation's repository only when the person's own GitHub sign-in can push to it.
  const ownerId = about.owner && about.owner.id;
  const theirs = (ownerId != null && String(ownerId) === String(ctx.account.github_id))
    || (about.owner?.type === 'Organization' && ctx.canPush && await ctx.canPush(repo));
  if (!theirs) throw new Stop('not_yours');
  // Asked again as the checks pass (another move of the same person may have passed meanwhile), and only of the owner.
  if (await repoTaken(env, repo, j.site_id)) throw new Stop('repo_taken');
  return { token, about, repo };
}

/** Kiln's app on the repository, the repository the person's own, and empty. On a pass the step is `copying`. */
async function repoChecks(env, ctx, j) {
  const { now = Date.now() } = ctx;
  const { token, about, repo } = await theirRepository(env, ctx, j);
  if (about.archived) throw new Stop('not_empty');
  const branch = typeof about.default_branch === 'string' && about.default_branch ? about.default_branch : 'main';
  const head = await headOf(token, repo, branch);
  if (head) {
    const t = await treeOf(token, repo, head);
    if (t.truncated || t.entries.some(e => e.type !== 'tree' && !githubOwn(e)) || t.entries.some(e => e.type === 'tree')) throw new Stop('not_empty');
  }
  await save(env, j, { step: 'copying', stop: null, repo, repo_id: Number.isInteger(about.id) ? about.id : null, branch, checked_head: head }, now);
}

/**
 * The owner part of a repository's name is the GitHub account connected here: the login on record, or, when that
 * differs (a login can be renamed), the login GitHub gives now for the account's number, asked with the keep app.
 */
async function ownerIsTheirs(ctx, owner) {
  const want = String(owner || '').toLowerCase();
  if (!want || !ctx.account?.github_id) return false;
  if (String(ctx.account.github_login || '').toLowerCase() === want) return true;
  const keep = await ctx.keepToken().catch(() => null);
  if (!keep) throw new Stop('try_again');
  const r = await ask(keep, 'GET', `/user/${encodeURIComponent(String(ctx.account.github_id))}`);
  if (r.status === 404) return false;
  const who = await okJson(r);
  return String(who?.login || '').toLowerCase() === want && String(who?.id) === String(ctx.account.github_id);
}

/** The files of the kept repository at the pinned commit, as they go across: no workflow, no settings file (written fresh). */
async function sourceFiles(keep, from, sha) {
  const t = await treeOf(keep, from, sha);
  if (t.truncated) throw new Stop('too_big');
  // Pages for members only are kept private by our hosting alone. Refused before the payment (cloud.js /cloud/checkout, own-moved.js);
  // here too, before a file is copied and again when files changed since, for a site paid for or given such pages after that.
  if (hasMembersArea(publishedFiles(t.entries).files)) throw new Stop('members_area');
  const files = t.entries.filter(e => e.type === 'blob' && (e.mode === '100644' || e.mode === '100755') && e.path !== CONFIG_FILE && !e.path.startsWith('.github/workflows/'))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (files.length > MOST_FILES) throw new Stop('too_big');
  if (files.some(f => Number(f.size) > HUGE_FILE)) throw new Stop('file_too_big');
  return files;
}

/**
 * One turn of the copy (at most FILES_A_TURN files). Safe to cut off anywhere: the files are blobs until the one
 * commit, a blob is named by its content, and a repository that already holds exactly the copy gets no new commit.
 */
async function copyTurn(env, ctx, j) {
  const { site, now = Date.now() } = ctx;
  const from = site.repo;
  if (!inKeepOrg(env, from)) throw new Stop('not_kept');
  const keep = await ctx.keepToken().catch(() => null);
  if (!keep) throw new Stop('try_again');
  if (!j.source_sha) {
    const about = await okJson(await ask(keep, 'GET', `/repos/${from}`));
    const sha = await headOf(keep, from, about.default_branch || 'main');
    if (!sha) throw new Stop('try_again');
    await save(env, j, { source_sha: sha, files_done: 0 }, now);
  }
  const files = await sourceFiles(keep, from, j.source_sha);
  const config = kilnConfigFile({ repo: j.repo, branch: j.branch, worker: ctx.worker, siteName: site.name || '' });
  const configSha = await gitBlobSha(config);
  const want = new Map(files.map(f => [f.path, { mode: f.mode, sha: f.sha }]));
  want.set(CONFIG_FILE, { mode: '100644', sha: configSha });

  const token = await ctx.appToken(j.repo).catch(() => null);
  if (!token) { await save(env, j, { step: 'install' }, now); throw new Stop('not_installed', null, { install_url: await ctx.installUrl() }); }
  let head = await headOf(token, j.repo, j.branch);
  let there = head ? (await treeOf(token, j.repo, head)) : { entries: [], truncated: false };
  // Only what was there when it was found empty, or what this move wrote, may be there now.
  let ours = head && [j.checked_head, j.first_commit, j.copy_commit].includes(head);
  // A cut-off right after the first file of a repository that had no commit: Kiln's settings file alone is there and
  // was never put on record. It is this move's, so the repository can no longer be swapped for another.
  if (head && !ours && !j.checked_head && !j.first_commit && !j.copy_commit && !there.truncated) {
    const only = there.entries.filter(e => e.type === 'blob');
    if (only.length === 1 && only[0].path === CONFIG_FILE && only[0].sha === configSha) { await save(env, j, { first_commit: head }, now); ours = true; }
  }
  if (head && !ours && (there.truncated || there.entries.some(e => e.type === 'tree' ? false : !(githubOwn(e) || sameEntry(want.get(e.path), e))))) {
    // Nothing of this move in it yet: the person names another repository. Once something of ours is there, the move stops where it is.
    if (j.first_commit || j.copy_commit) throw new Stop('changed');
    await save(env, j, { step: 'repo' }, now);
    throw new Stop('not_empty');
  }
  const blobs = there.entries.filter(e => e.type === 'blob');
  const complete = head && [...want].every(([p, w]) => blobs.some(e => e.path === p && sameEntry(w, e)))
    && blobs.every(e => want.has(e.path) || githubOwn(e));
  if (complete) {
    await save(env, j, { step: j.host_origin ? 'checking' : 'host', stop: null, copy_commit: head, files_done: files.length, files_all: files.length }, now);
    return;
  }
  if (j.files_all !== files.length) await save(env, j, { files_all: files.length }, now);

  // A repository with no commit at all takes no blob: its first file goes by the plain contents call.
  if (!head) {
    const put = await ask(token, 'PUT', `/repos/${j.repo}/contents/${CONFIG_FILE}`, { message: FIRST_MESSAGE, content: b64(config), branch: j.branch });
    const made = await okJson(put, 201);
    head = made?.commit?.sha || null;
    if (!head) throw new Stop('try_again');
    // Somebody's commit landed between the look and the file, so the file went on top of it: the repository was not
    // empty after all. Not put on record, so the next turn finds it not empty and changes nothing more.
    if (Array.isArray(made.commit.parents) && made.commit.parents.length) throw new Stop('changed');
    await save(env, j, { first_commit: head }, now);
    there = await treeOf(token, j.repo, head);
  }

  // The files, a few at a time; how far it got is kept after each few, so a cut-off copy carries on from there.
  const has = (f) => there.entries.some(e => e.path === f.path && sameEntry(f, e));
  let at = Math.min(Number(j.files_done) || 0, files.length);
  let wrote = 0;   // a file already in the repository costs GitHub nothing, so only the ones written count towards the turn
  const big = (f) => Number(f.size) > BIG_FILE;
  while (at < files.length && wrote < FILES_A_TURN) {
    let end = at + 1;
    if (!big(files[at])) while (end < Math.min(files.length, at + AT_ONCE) && !big(files[end])) end++;
    const part = files.slice(at, end);
    let asked = null;
    const done = await Promise.all(part.map(f => has(f) ? true : copyBlob(keep, from, token, j.repo, f).catch((e) => { if (e instanceof Wait) asked = e; return false; })));
    const lead = done.indexOf(false) === -1 ? done.length : done.indexOf(false);
    at += lead; wrote += part.filter(f => !has(f)).length;
    await save(env, j, { files_done: at, ...(j.stop && lead ? { stop: null } : {}) }, now);
    if (asked) throw asked;
    if (lead < done.length) throw new Stop('copy_stopped', copyStopped(at, files.length));
  }
  if (at < files.length) return;   // more turns to go: the dashboard carries on

  // Every file is there as a blob: one tree with the whole copy (and GitHub's own files the copy has none of), one commit.
  const entries = [...want].map(([path, w]) => ({ path, mode: w.mode, type: 'blob', sha: w.sha }));
  for (const e of blobs) if (githubOwn(e) && !want.has(e.path)) entries.push({ path: e.path, mode: e.mode, type: 'blob', sha: e.sha });
  const config64 = await ask(token, 'POST', `/repos/${j.repo}/git/blobs`, { content: b64(config), encoding: 'base64' });
  if ((await okJson(config64, 201))?.sha !== configSha) throw new Stop('copy_stopped', copyStopped(at, files.length));
  const treeRes = await ask(token, 'POST', `/repos/${j.repo}/git/trees`, { tree: entries });
  if (treeRes.status === 422) { await save(env, j, { files_done: 0 }, now); throw new Stop('copy_stopped', copyStopped(0, files.length)); }
  const tree = await okJson(treeRes, 201);
  const commit = await okJson(await ask(token, 'POST', `/repos/${j.repo}/git/commits`, { message: MOVE_MESSAGE, tree: tree.sha, parents: [head] }), 201);
  const moved = await ask(token, 'PATCH', `/repos/${j.repo}/git/refs/heads/${refPath(j.branch)}`, { sha: commit.sha, force: false });
  if (!moved.ok) throw new Stop('copy_stopped', copyStopped(at, files.length));
  await save(env, j, { step: j.host_origin ? 'checking' : 'host', stop: null, copy_commit: commit.sha, files_done: files.length }, now);
}

/** One file across, checked by its name: GitHub must give the new blob the same sha the kept one has. */
async function copyBlob(keep, from, token, to, f) {
  const src = await okJson(await ask(keep, 'GET', `/repos/${from}/git/blobs/${f.sha}`));
  const content = src.encoding === 'base64' ? String(src.content || '').replace(/\s/g, '') : b64(String(src.content || ''));
  const made = await okJson(await ask(token, 'POST', `/repos/${to}/git/blobs`, { content, encoding: 'base64' }), 201);
  if (made?.sha !== f.sha) throw new Stop('copy_stopped');
  return true;
}

const repoIn = (text) => { const m = String(text || '').match(/\brepo\s*:\s*(["'`])([^"'`\n]{1,201})\1/); return m ? m[2] : null; };

/**
 * Does this address serve the site that lives in `repo`? 'yes': it answers with Kiln's script tags, and the settings
 * file there names the repository. 'not_yet': no answer, or a page without the tags. 'other': a site on Kiln, another one.
 */
export async function hostServes(address, repo) {
  const home = await visit(address, { read: true });
  if (!home || home.status !== 200 || withKilnTags(home.text || '').state !== 'already') return 'not_yet';
  let named = null;
  try {
    // Under the path of a GitHub Pages project address; at the top of any other.
    const at = address.endsWith('/') ? new URL(CONFIG_FILE, address) : new URL(`/${CONFIG_FILE}`, home.url || address);
    if (!refusedAddress(at.href)) { const c = await visit(at.href, { read: true }); if (c && c.status === 200) named = repoIn(c.text); }
  } catch { named = null; }
  return named && named.toLowerCase() === String(repo).toLowerCase() ? 'yes' : 'other';
}

/**
 * An address a person gives for their own host, checked before anything looks at it: { origin, where } (`where` keeps
 * the path of a GitHub Pages project address), or { code, error } in the move's words. Asked by the move and by a site
 * that leaves our hosting for its own host (own-moved.js switchPlan).
 */
export async function ownHostAddress(env, { siteId, repo, not = null }, address) {
  const no = (code) => ({ code, error: MOVE_SAID[code] });
  let origin, where;
  try {
    const u = new URL(String(address || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password || refusedAddress(u.href)) throw new Error('refused');
    origin = u.origin;
    where = pagesProjectAddress(u, repo) || origin;
  } catch { return no('bad_address'); }
  if ((not && sameHost(origin, not)) || await hostingAddress(env, siteId, origin)) return no('same_address');
  if (kilnAddress(env, where)) return no('kiln_address');
  if (await env.kiln_cloud.prepare('SELECT id FROM sites WHERE lower(origin) = lower(?) AND id <> ?').bind(origin, siteId).first()) return no(where !== origin ? 'pages_shared' : 'address_taken');
  return { origin, where };
}

/** One look at the host's address. When it serves this site, the move finishes. */
async function look(env, ctx, j) {
  const { site, now = Date.now() } = ctx;
  if (!j.seen_at) {
    const key = `ownmovelook:${site.id}`;
    const last = Number(await env.KILN.get(key)) || 0;
    if (now - last < LOOK_EVERY_MS) return;
    await env.KILN.put(key, String(now), { expirationTtl: 60 });
    const seen = await hostServes(j.host_origin, j.repo);
    if (seen === 'not_yet') { await save(env, j, { stop: 'waiting_host' }, now); return; }
    if (seen !== 'yes') throw new Stop('not_this_one', notThisOne(j.host_origin, site.own_host, j.repo));
    await save(env, j, { seen_at: now, stop: null }, now);
  }
  await finish(env, ctx, j);
}

/**
 * The last step. An edit saved to the kept repository since the copy is carried across first. Then the site's row
 * changes in ONE statement, and the move is marked done with it (one batch: both or neither).
 */
async function finish(env, ctx, j) {
  const { site, now = Date.now() } = ctx;
  const keep = await ctx.keepToken().catch(() => null);
  if (!keep) throw new Stop('try_again');
  const about = await okJson(await ask(keep, 'GET', `/repos/${site.repo}`));
  const tip = await headOf(keep, site.repo, about.default_branch || 'main');
  if (!tip) throw new Stop('try_again');
  if (tip !== j.source_sha) {
    await save(env, j, { step: 'copying', source_sha: tip, files_done: 0, seen_at: null }, now);
    await copyTurn(env, ctx, j);
    return;
  }
  const from = site.repo;
  const origin = originOf(j.host_origin);
  // Another site may have taken the address since it was given: said as such, not as a failure of the service.
  if (await env.kiln_cloud.prepare('SELECT id FROM sites WHERE lower(origin) = lower(?) AND id <> ?').bind(origin, site.id).first()) throw new Stop(j.host_origin !== origin && j.host_origin !== `${origin}/` ? 'pages_shared' : 'address_taken');
  // A domain connected to Kiln since the start stops the move here too (review M2), as it would have at the start.
  await noDomainOnKiln(env, site);
  // Whose repository it is, asked of GitHub once more, and that it is the very one the copy went into: the site, its
  // people, its assistants' tokens and its scheduled changes all go to the name written below.
  const { about: theirs } = await theirRepository(env, ctx, j);
  if (j.repo_id == null || theirs.id !== Number(j.repo_id)) throw new Stop('changed');
  // Stripe once more before the row changes: money refunded in full or disputed since the start stops the move here.
  await paidAtStripe(ctx);
  // The row, its hosting row (marked moved, so Kiln's hosting jobs leave the site and the person's repository alone)
  // and the move: one batch, all or none.
  const was = about.default_branch || 'main';
  // Noted first, so that an answer cut off right after the row changes leaves nothing behind (index.js continueCarries).
  if (ctx.carryOver) await env.KILN.put(`carry:${from}`, JSON.stringify({ to: j.repo, branch: j.branch, was, at: now }));
  let out;
  try {
    out = await env.kiln_cloud.batch([
      env.kiln_cloud.prepare("UPDATE sites SET kept = 0, repo = ?, origin = ?, plan = 'cloud', move_state = 'done' WHERE id = ? AND account_id = ? AND kept = 1 AND move_state = 'waiting' AND repo = ? AND EXISTS (SELECT 1 FROM own_moves WHERE site_id = sites.id AND step = 'checking' AND repo = ? AND repo_id = ? AND copy_commit = ?)")
        .bind(j.repo, origin, site.id, site.account_id, from, j.repo, j.repo_id, j.copy_commit),
      env.kiln_cloud.prepare(`UPDATE hosting SET state = '${HOSTING_MOVED}', reason = NULL, wanted_sha = NULL, updated_at = ? WHERE site_id = ? AND state != 'removing' AND EXISTS (SELECT 1 FROM sites WHERE id = ? AND move_state = 'done' AND kept = 0 AND repo = ?)`)
        .bind(now, site.id, site.id, j.repo),
      env.kiln_cloud.prepare("UPDATE own_moves SET step = 'done', stop = NULL, done_at = ?, updated_at = ? WHERE site_id = ? AND step = 'checking' AND EXISTS (SELECT 1 FROM sites WHERE id = ? AND move_state = 'done' AND kept = 0 AND repo = ?)")
        .bind(now, now, site.id, site.id, j.repo),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message || e))) throw new Stop('address_taken');
    throw e;
  }
  const changed = Number(out?.[0]?.meta?.changes) === 1;
  // An edit saved to the kept repository between the look at its tip and the batch is only there: the operator hears of it.
  let late = false;
  if (changed) { try { const again = await headOf(keep, from, about.default_branch || 'main'); late = !!again && again !== tip; } catch { late = false; } }
  const fresh = await moveRow(env, site.id);
  if (!fresh || fresh.step !== 'done') throw new Stop('try_again');
  Object.assign(j, fresh);
  await afterDone(env, { ...ctx, site: { ...site, kept: 0, repo: j.repo, origin, move_state: 'done' } }, j, { first: changed, from, late, was });
}

/** What follows the row: the editors' list and what waited on the site under the new repository's name, the free-day marks, and the operator's note. Each is safe to run again. */
async function afterDone(env, ctx, j, { first, from = null, late = false, was = null }) {
  const old = from || null;
  if (old) {
    try {
      const list = await env.KILN.get(`people:${old}`);
      if (list !== null && (await env.KILN.get(`people:${j.repo}`)) === null) await env.KILN.put(`people:${j.repo}`, list);
    } catch (e) { console.warn(JSON.stringify({ evt: 'own_move_people', site: j.site_id, err: String(e?.message || e).slice(0, 200) })); }
  }
  // Its suggestions, comments, assistants' tokens and scheduled publishes (index.js carryOver). What does not come along now, the five-minute job brings.
  if (first && old && ctx.carryOver) {
    try { await ctx.carryOver(old, { to: j.repo, branch: j.branch, was }); }
    catch (e) { console.warn(JSON.stringify({ evt: 'own_move_carry', site: j.site_id, err: String(e?.message || e).slice(0, 200) })); }
  }
  try { if (ctx.freeDays) await ctx.freeDays({ origin: originOf(j.host_origin), repoId: Number.isInteger(j.repo_id) ? j.repo_id : null, ghId: Number(ctx.account?.github_id) || null }); }
  catch (e) { console.warn(JSON.stringify({ evt: 'own_move_free_days', site: j.site_id, err: String(e?.message || e).slice(0, 200) })); }
  if (first && old && ctx.note) {
    const done = Number(j.done_at || Date.now()), dayOf = (ms) => dayIn(done + ms, operatorTimeZone(env));
    const day = dayOf(KEPT_REPO_DAYS * 86400 * 1000);
    try {
      await ctx.note(`Moved to its own host: ${j.repo}`, [
        `The site whose files Kiln kept in ${old} has moved to ${j.repo}, and ${hostName(ctx.site.own_host)} publishes it at ${j.host_origin}.`,
        `Its temporary address on Kiln's hosting keeps the copy up until ${dayOf(OVERLAP_MS)}, then sends visitors to ${j.host_origin} until ${dayOf(OVERLAP_MS + REDIRECT_MS)}, then comes down by itself.`,
        `No site uses ${old} now. Kiln did not touch it.`,
        `It may be removed by hand after ${KEPT_REPO_DAYS} days, which is from ${day}.`,
        ...(late ? [`An edit was saved to ${old} at the moment the site moved, so it is only there. Please copy it across to ${j.repo} by hand before removing ${old}.`] : []),
      ]);
    } catch { /* the move is done either way */ }
  }
}

/**
 * D1's "Change host": the host of a site we keep, before its move starts. The same choices as the wizard's;
 * a site already paid at the Kiln Cloud price can only choose a host that publishes from GitHub.
 */
export async function changeOwnHost(env, { site, now = Date.now() }, host) {
  if (!site) return answer(404, { error: MOVE_SAID.not_found, code: 'not_found' });
  if (Number(site.kept) !== 1) return answer(409, { error: MOVE_SAID.not_kept, code: 'not_kept' });
  if (typeof host !== 'string' || !OWN_HOSTS.includes(host)) return answer(400, { error: OWN_HOST_SAID.host, code: 'bad_host' });
  const j = await moveRow(env, site.id);
  if (site.move_state === 'done' || (j && !['github', 'repo'].includes(j.step))) return answer(409, { error: MOVE_SAID.started, code: 'started' });
  if (site.move_state === 'waiting' && !publishesFromGitHub(host)) return answer(400, { error: OWN_HOST_SAID.github_host, code: 'needs_github_host' });
  await env.kiln_cloud.prepare("UPDATE sites SET own_host = ?, chosen_plan = 'cloud' WHERE id = ? AND account_id = ? AND kept = 1").bind(host, site.id, site.account_id).run();
  return answer(200, { ok: true, own_host: host, chosen_plan: 'cloud', at: now });
}
