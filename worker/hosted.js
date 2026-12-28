/**
 * The sites Kiln hosts: what the service remembers about each, and the three
 * ways one is published.
 *
 *   publishSite     the owner switches hosting on, or presses Publish again
 *   pushNotice      GitHub says the repository changed (the App's push webhook)
 *   previewNotice   GitHub says a branch the editor writes suggestions or shared
 *                   drafts to changed, or was deleted: its preview goes up
 *                   as a Worker of its own, or comes down
 *   publishOwed     every minute: a change that came while a copy of the site ran and that the copy could not take along
 *   sweepHosting    every five minutes: finish what could not be done at once,
 *                   look whether a repository moved without a notice, take
 *                   down a site whose time on Kiln's hosting is over (a trial
 *                   nobody subscribed for, or a plan that ended), and
 *                   bring a hosted site's editor up to the released one
 *                   (lookafter.js)
 *
 * hosting.js does the copying; this file keeps the record (the `hosting` table,
 * migration 0005) and makes sure one site is copied by one thing at a time:
 * the lock is a row of `gates` (gates.js hold), `hostcopy:<site id>`, and for a
 * preview `pvcopy:<site id>:<alias>`. They were keys of KV, which goes on
 * answering what it held for up to a minute after it was written or deleted: a
 * change published seconds after a copy had ended was told that the copy still
 * ran and waited for the five-minute job, and two copies could begin together.
 * cloud.js decides who may ask, and passes in `hasAccess` (may this site be
 * edited right now) and the App's token.
 *
 * A preview is on record in the `previews` table (migration 0010). A database
 * that migration has not reached has no previews, and nothing here fails.
 *
 * KV:
 *   pvcount:<site id>:<hour>     how many copies of previews the site got in that hour (TTL 2 hours)
 *   copyform                     {form,since}  since when this service makes copies of COPY_FORM: a site copied before that is copied again (kept for good)
 */

import { noteSecurity } from './security-log.js';
import { noteProblem } from './problems.js';
import { hold, noteUntil } from './gates.js';
import { readBodyCapped } from './body.js';
import { hostingOn, siteName, siteAddress, deploySite, removeSite, hostingSentence, HostingError, isPreviewBranch, previewAlias, previewName, BUILT_BRANCH, buildShown, buildFailed, leftOutShown } from './hosting.js';
import { closingsOwed, finishClosing, forgetClosing, gateAnswers, shut, shutSince } from './members-area.js';
import { gh, refPath, VIA_KILN } from './prepare.js';
import { keepEditorsCurrent, finishCare, setPreviews } from './lookafter.js';
import { domainRow, saveDomain, forgetDomain, detachDomain, removeWaitingDomain, domainStatus, prepareDomain } from './domain.js';
import { forwardRow, saveForward, forgetForward, forgetInboxesOf, stopForwarding, MailError } from './domain-mail.js';
import { subscriptionSql } from './billing.js';
import { noteActivity } from './activity.js';

/** The hosting row of a site that moved to its own host (own-move.js HOSTING_MOVED): every job here leaves it alone. */
const MOVED = 'moved';
/** S3b (own-moved.js unfinishedMoves): a site we keep, paid at the Kiln Cloud price, whose move to its own host was not
 * finished in 21 days: its temporary address is down and nothing is published there until it is switched to hosting. */
export const PARKED = 'parked';

const COPY_LOCK_MS = 2 * 60 * 1000;          // a copy holds its site this long from its last sign of life
const PREVIEW_LOCK_MS = 5 * 60 * 1000;       // and a preview's its preview
// One publish goes on to a newer change this many times at most. After GitHub's notice is answered Cloudflare lets the
// work run about 30 seconds more, and every file sent is a request of the run's, so no copy begins late or after much.
const COPIES_AT_ONCE = 4;
const COPY_AGAIN_MS = 14 * 1000;
const COPY_AGAIN_SENT = 200;
const NEWEST = 'newest';                     // in `wanted_sha`: the branch has moved past what is up, wherever it stands by now
const OWED_A_MINUTE = 5;                     // sites publishOwed copies in one run at most
const COPY_FORM = 1;                         // raise it when what we add to every copy changes (1: the page for an address that is not there)
const RETRY_AFTER_MS = 2 * 60 * 1000;        // a failed copy is tried again this long after it failed
const ORPHAN_AFTER_MS = 10 * 60 * 1000;      // a hosting record with no site is cleared away when nothing has changed it for this long
const SWEEP_PUBLISH = 5;                     // copies one sweep makes at most
const SWEEP_BUILDS = 10;                     // built sites that wait for a build, looked at in one sweep at most
const SWEEP_LOOK = 20;                       // repositories one sweep looks at for a change nobody announced
const PREVIEWS_PER_SITE = 5;                  // previews one site has at most
const PREVIEW_KEPT_MS = 30 * 24 * 60 * 60 * 1000;   // a preview nobody changed for this long comes down
const SWEEP_PREVIEWS = 5;                    // previews one sweep takes down at most
const PREVIEW_COPIES_PER_HOUR = 60;          // copies of previews one site gets in one hour at most
const HOUR_MS = 60 * 60 * 1000;
const SUGGESTION_AHEAD = 50;                 // commits a preview's branch is ahead of the site's own branch at most
const SUGGESTION_BEHIND = 20;                // and behind it at most
const copyKey = (id) => `hostcopy:${id}`;
const previewKey = (id, alias) => `pvcopy:${id}:${alias}`;
const previewWant = (id, alias) => `pvwant:${id}:${alias}`;   // a mark in `gates`: a notice came while that copy ran
const previewCount = (id, now = Date.now()) => `pvcount:${id}:${Math.floor(now / HOUR_MS)}`;

const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function hostingRow(env, siteId) {
  try { return await env.kiln_cloud.prepare('SELECT * FROM hosting WHERE site_id = ?').bind(siteId).first(); }
  catch { return null; }   // a database migration 0005 has not reached: nothing is hosted
}

/** Every hosted site of one account, by site id. Never fails the page that asks. */
export async function hostingForAccount(env, accountId) {
  try {
    const rows = await env.kiln_cloud.prepare('SELECT h.* FROM hosting h JOIN sites s ON s.id = h.site_id WHERE s.account_id = ?').bind(accountId).all();
    return Object.fromEntries((rows?.results || []).map(r => [r.site_id, r]));
  } catch { return {}; }
}

/**
 * What the dashboard is shown of a hosted site. `endsAt` (ms) is the moment a
 * site that may not be edited any more comes down: it is passed on as
 * `ends_at` while the site is still there. `planEnded` (ms) is when its plan
 * ended, for the sentence that says why it was taken down, and `timeZone` the
 * operator's, which its day is counted in. `kept`: Kiln
 * keeps the site's files, so that sentence does not speak of a repository.
 */
export function publicHosting(row, { repo, endsAt = null, planEnded = null, timeZone = 'UTC', kept = false, paid = false } = {}) {
  if (!row || row.state === 'removing') return null;
  const out = { state: row.state, url: row.url, commit: row.commit_sha || null, files: row.files ?? null, deployed_at: row.deployed_at || null };
  if (row.state !== 'live' && row.reason) { out.reason = row.reason; out.error = hostingSentence(row.reason, { repo, planEnded, timeZone, kept, paid }); }
  // A site that was live and whose last copy failed still serves what it served.
  if (row.state !== 'live' && row.deployed_at) out.serving = true;
  if (endsAt && row.state !== 'ended') out.ends_at = endsAt;
  // A site Astro builds: where its build stands (hosting.js). A site that waits
  // for its first build reads the same sentence in `error`, for a dashboard
  // that does not know `build` yet.
  if (row.built && row.state !== 'ended') {
    out.build = buildShown(row, { repo });
    if (out.error && out.build.sentence && (row.reason === 'needs_build_file' || row.reason === 'building')) out.error = out.build.sentence;
  }
  // What the site's last copy left out: files, and lines of its _redirects and _headers (hosting.js leftOutShown).
  if (row.rules_out && row.state !== 'ended') {
    try { const left = leftOutShown(JSON.parse(row.rules_out)); if (left.length) out.left_out = left; } catch { /* nothing to show */ }
  }
  return out;
}
/** What is kept of that, from deploySite's answer: of each kind how many, and the first five, none longer than a person reads. */
function leftOutKept({ skipped = [], left_out: left = {} }) {
  const kinds = { ...left, ...(skipped.length ? { files: { out: skipped.map(f => ({ line: f.path, why: f.why })) } } : {}) };
  const kept = Object.entries(kinds).map(([what, { whole, out = [] }]) => [what, whole ? { whole } : { n: out.length, lines: out.slice(0, 5).map(l => ({ ...l, line: l.line.slice(0, 300) })) }]);
  return kept.length ? JSON.stringify(Object.fromEntries(kept)) : null;
}

async function save(env, siteId, fields) {
  const cols = Object.keys(fields);
  await env.kiln_cloud.prepare(`UPDATE hosting SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE site_id = ?`)
    .bind(...cols.map(c => fields[c]), Date.now(), siteId).run();
}

/** The columns of migration 0014, for a query that names its columns. */
const BUILT_COLUMNS = ', h.built, h.built_sha, h.build_state, h.build_wanted_sha, h.build_wanted_at';
/** What is on record about a build, for a site that is not a built one (any more). */
const NOT_BUILT = { built: 0, built_sha: null, build_tool: null, build_state: null, build_wanted_sha: null, build_wanted_at: null };

/**
 * `save`, with what is on record about a site's build beside it. On a database
 * migration 0014 has not reached, the rest is saved without it.
 */
async function saveBuilt(env, siteId, fields, build) {
  if (!build) return save(env, siteId, fields);
  try { await save(env, siteId, { ...fields, ...build }); }
  catch { await save(env, siteId, fields); }
}

/**
 * What to record about a built site's build after one look (`out` is
 * deploySite's answer, `row` the record before it). The owner's newest commit
 * is waited for until the pages that are up were built from it: the commit and
 * the moment Kiln first saw it are kept, and a later look at the same commit
 * keeps that moment (and a failure that was learned of).
 */
function buildFields(row, out, now) {
  const b = out.built;
  const base = { built: 1, build_tool: b.tool };
  if (out.state === 'needs_build_file') return { ...base, build_state: 'needs_file', build_wanted_sha: null, build_wanted_at: null };
  if (out.state !== 'live' && out.state !== 'same' && out.state !== 'building') return row.build_state === 'needs_file' ? { ...base, build_state: null } : base;
  if (out.state === 'live') base.built_sha = b.head;
  // The source commit of the pages that are up. Pages whose commit does not say are taken as built from the newest.
  const from = out.state === 'live' ? (b.from || b.source) : out.state === 'same' ? row.commit_sha : null;
  if (from && from === b.source) return { ...base, build_state: null, build_wanted_sha: null, build_wanted_at: null };
  const known = row.build_wanted_sha === b.source && !!row.build_wanted_at;
  return { ...base, build_state: known && row.build_state === 'failed' ? 'failed' : null, build_wanted_sha: b.source, build_wanted_at: known ? row.build_wanted_at : now };
}

/** The lock of one site's copying, or null while another copy holds it (gates.js hold). */
const takeCopy = (env, siteId) => hold(env.kiln_cloud, copyKey(siteId), COPY_LOCK_MS);

/**
 * After a look at a site (`out` is deploySite's answer): is there something newer to copy? `asked` is the commit a
 * notice named, if one did. Answers 'yes', 'no', or 'unknown' when GitHub did not say.
 *
 * The branch is asked where it stands now. A commit that was asked for and is neither that nor what was copied is an
 * older one whose notice came late, unless GitHub says the copy is behind it: then the branch was answered from before
 * the push.
 */
async function newerThan(out, { token, repo, asked }) {
  const built = out.built || null;
  const head = built ? built.head : out.head || out.commit || null;
  const branch = built ? BUILT_BRANCH : out.branch;
  if (!branch) return out.state === 'github' ? 'unknown' : 'no';
  try {
    const ref = await gh(token, 'GET', `/repos/${repo}/git/ref/heads/${refPath(branch)}`);
    const now = ref.ok ? (await ref.json())?.object?.sha || null : null;
    if (!now && ref.status !== 404 && ref.status !== 409) return 'unknown';
    if (now && now !== head) return 'yes';
    if (!asked || !head || asked === head || asked === NEWEST) return 'no';
    // A built site: the commit named is one of its source, whose build is waited for (buildFields).
    if (built) {
      if (asked === built.source) return 'no';
      const from = await gh(token, 'GET', `/repos/${repo}/git/ref/heads/${refPath(out.branch)}`);
      return !from.ok ? 'unknown' : (await from.json())?.object?.sha === built.source ? 'no' : 'yes';
    }
    const res = await gh(token, 'GET', `/repos/${repo}/compare/${asked}...${head}`);
    if (!res.ok) return res.status === 404 ? 'no' : 'unknown';
    return (await res.json())?.status === 'behind' ? 'yes' : 'no';
  } catch { return 'unknown'; }
}

/** What the site's owner calls it, for our page at an address that is not there. '' when no name is on record. */
async function siteCalled(env, siteId) {
  try { return (await env.kiln_cloud.prepare('SELECT name FROM sites WHERE id = ?').bind(siteId).first())?.name || ''; }
  catch { return ''; }   // a database migration 0008 has not reached
}

/**
 * Copy a site's repository to its Worker now, and record how it went. One at
 * a time for a site: while another copy runs, the answer is { state: 'busy' }.
 * Never throws. `wanted` is the commit a push notice named, when there was one.
 *
 * No change is left behind. The commit a notice names is put on record before
 * the lock is asked for, so either this call gets the lock, or the copy that
 * holds it finds the commit there. A copy that ends asks whether the branch
 * has moved on and goes again at once if it has, and it looks at the record
 * once more after letting go, for a notice that came in between. It goes again
 * a few times at most and never late in its time (COPIES_AT_ONCE and what
 * follows it); what is left then stays on record, and publishOwed makes that
 * copy within the minute.
 *
 * And none goes up out of order: a copy is always of where the branch stands
 * when it begins, one runs at a time, and one whose lock ran out and was taken
 * by another, or whose members area was shut meanwhile, stops before its
 * deploy (hosting.js, `still`).
 *
 * A site Astro builds is copied from its built branch (hosting.js).
 * `onlyNew` is for a look nobody pressed a button for (a notice, the sweep,
 * "Build again"): the pages are then sent only when the branch they come from
 * has moved since the copy that is up, and otherwise only the record is
 * brought up to date.
 */
export async function publishSite(env, { site, token, wanted = null, onlyNew = false }) {
  if (!hostingOn(env)) return { state: 'failed', reason: 'not_set_up', error: hostingSentence('not_set_up') };
  let row = await hostingRow(env, site.id);
  // A site that moved to its own host (own-move.js): its temporary address keeps the last files it had, and nothing is copied there again.
  if (row?.state === MOVED || row?.state === PARKED) return publicHosting(row, { repo: site.repo });
  const began = Date.now();
  let lock = null, sent = 0;
  try {
    if (row && wanted && wanted !== row.commit_sha) await save(env, site.id, { wanted_sha: wanted });
    lock = await takeCopy(env, site.id);
    if (!lock) return { state: 'busy' };
    row = await hostingRow(env, site.id);   // read again: a copy may have ended between the first look and the lock
    if (!row) {
      const name = siteName(env, { repo: site.repo, id: site.id });
      const now = Date.now();
      await env.kiln_cloud.prepare('INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES (?,?,?,?,?,?)')
        .bind(site.id, name, siteAddress(env, name), 'starting', now, now).run();
      row = await hostingRow(env, site.id);
    }
    const called = await siteCalled(env, site.id);
    for (let n = 1; ; n++) {
      const up = row.deployed_at ? (row.built ? row.built_sha : row.commit_sha) || null : null, round = Date.now();
      // Asked for the last time just before the deploy: not when the site's members area was shut meanwhile either.
      const still = async (sure) => await lock.still(sure) && !(sure && await shutSince(env, site.id, round));
      let out;
      try {
        out = await deploySite(env, { token, repo: site.repo, name: row.name, first: !row.deployed_at, siteId: site.id, have: onlyNew || n > 1 ? up : null, up, called, still });
      } catch (e) {
        const reason = e instanceof HostingError ? e.code : 'cloudflare';
        console.warn(JSON.stringify({ evt: 'hosting_failed', repo: site.repo, name: row.name, reason, detail: e instanceof HostingError ? e.detail : String(e?.message || e).slice(0, 300) }));
        if (reason === 'overtaken') return { state: 'busy' };   // the copy that has the lock now records how the site stands; after a shut gate the one that closes the area does (publishOwed, finishClosing)
        await noteProblem(env, { kind: 'hosting_failed', site_id: site.id, detail: reason });   // the problem tally (problems.js)
        await save(env, site.id, { state: 'failed', reason, checked_at: Date.now(), ...(wanted && !row.wanted_sha ? { wanted_sha: wanted } : {}) });   // looked at: the sweep takes the others first
        break;
      }
      // Removed while its copy ran: what has just gone up comes down again, and nothing is written down for it.
      if (!(await stillASite(env, site.id))) return await comesDownAgain(env, { site, name: row.name });
      await record(env, { site, row, out });
      // Shut in the very moment this copy, which has the pages, went up: its gate is shut as well, and the copy without them comes next.
      if (out.state === 'live' && out.members === 'on' && await shutSince(env, site.id, round)) await shut(env, site);
      sent += out.sent || 0;
      const name = row.name;
      row = await hostingRow(env, site.id);
      if (!row || (row.state === 'removing' && !(await stillASite(env, site.id)))) return await comesDownAgain(env, { site, name });
      if (row.state === MOVED || row.state === PARKED || row.state === 'removing') break;
      const asked = row.wanted_sha || null;
      const newer = await newerThan(out, { token, repo: site.repo, asked });
      const again = n < COPIES_AT_ONCE && Date.now() - began < COPY_AGAIN_MS && sent <= COPY_AGAIN_SENT;
      if (newer === 'yes') {
        if (again && await lock.still(true)) continue;
        // Left for publishOwed. What is on record may name the very commit that has just gone up, so it is written anew.
        await save(env, site.id, { wanted_sha: NEWEST });
        break;
      }
      if (newer === 'unknown' && asked) break;   // stays on record: publishOwed asks again
      // Only what was read above is taken off the record. A commit named since then stays, and is seen below.
      if (asked) await env.kiln_cloud.prepare('UPDATE hosting SET wanted_sha = NULL WHERE site_id = ? AND wanted_sha = ?').bind(site.id, asked).run();
      await lock.drop();
      lock = null;
      row = await hostingRow(env, site.id);
      if (!row?.wanted_sha || !again) break;
      lock = await takeCopy(env, site.id);
      if (!lock) break;   // whoever has it sees to it
      row = await hostingRow(env, site.id);
      if (!row) break;
    }
    return publicHosting(await hostingRow(env, site.id), { repo: site.repo });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'hosting_failed', repo: site.repo, reason: 'record', detail: String(e?.message || e).slice(0, 300) }));
    await noteProblem(env, { kind: 'hosting_failed', site_id: site.id, detail: 'record' });   // the problem tally (problems.js)
    return { state: 'failed', reason: 'cloudflare', error: hostingSentence('cloudflare') };
  } finally {
    try { if (lock) await lock.drop(); } catch { /* it runs out by itself */ }
  }
}
/** Is the site still on Kiln? Remove takes its hosting down first and its row a moment later, so both are looked at. */
async function stillASite(env, siteId) {
  const row = await env.kiln_cloud.prepare('SELECT s.id, h.state FROM sites s JOIN hosting h ON h.site_id = s.id WHERE s.id = ?').bind(siteId).first();
  return !!row && row.state !== 'removing';
}
/** A site that was removed while its copy went up: no Worker stays public with nobody who could take it down. The sweep does it when Cloudflare does not answer now. */
async function comesDownAgain(env, { site, name }) {
  try {
    await removeSite(env, name);
    await env.kiln_cloud.prepare('DELETE FROM hosting WHERE site_id = ?').bind(site.id).run();
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'hosting_remove_failed', name, why: 'removed_meanwhile', detail: String(e?.detail || e?.message || e).slice(0, 200) }));
    const now = Date.now();
    try {
      await env.kiln_cloud.prepare("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES (?,?,?,'removing',?,?) ON CONFLICT(site_id) DO UPDATE SET state = 'removing', updated_at = excluded.updated_at")
        .bind(site.id, name, siteAddress(env, name), now, now).run();
    } catch { /* the log line above is what is left */ }
  }
  console.log(JSON.stringify({ evt: 'hosting_not_up', repo: site.repo, name, reason: 'site_removed' }));
  return { state: 'failed', reason: 'site_removed', error: hostingSentence('site_removed') };
}

/** Write down how one look at a site went (`out` is deploySite's answer, `row` the record before it). What was asked for is not touched here. */
async function record(env, { site, row, out }) {
  // What is on record about the build of a site Astro builds. A site that is
  // no longer one (or that Kiln's hosting refuses) has that record cleared.
  const build = out.built ? buildFields(row, out, Date.now()) : row.built ? NOT_BUILT : null;
  if (out.state === 'same') return saveBuilt(env, site.id, { state: 'live', reason: null, branch: out.branch, checked_at: Date.now() }, build);   // the pages that are up are the newest there are
  if (out.state !== 'live') return saveBuilt(env, site.id, { state: 'waiting', reason: out.state, branch: out.branch || row.branch || null, checked_at: Date.now() }, build);
  // The site has pages under members/ and this service cannot guard them
  // (hosting.js: membersGateOn). The owner reads it in "Check this site".
  if (out.members === 'left_out') console.warn(JSON.stringify({ evt: 'hosting_members_left_out', repo: site.repo, name: row.name }));
  await saveBuilt(env, site.id, { state: 'live', reason: null, branch: out.branch, commit_sha: out.commit, files: out.files, deployed_at: Math.max(Date.now(), Number(row.deployed_at || 0) + 1), checked_at: Date.now() }, build);   // never the moment of the copy before: a caller tells a new copy by it
  // Written only when it is another answer than the copy before gave. A database migration 0044 has not reached goes without.
  const rules = leftOutKept(out);
  if (rules !== (row.rules_out ?? null)) { try { await save(env, site.id, { rules_out: rules }); } catch { /* nobody is told */ } }
  if (row.state === 'ended') await noteActivity(env, { site_id: site.id, kind: 'hosting_up', by: 'kiln' });   // its hosting had come down, and this put it up again
}

/** The hosted sites of a repository that may be edited now (so: that are paid for or on trial). */
async function hostedSitesOf(env, repo, hasAccess) {
  // `h.built` is of migration 0014: on a database it has not reached, the question is asked again without it.
  const ask = async (more) => env.kiln_cloud.prepare(
    `SELECT s.id, s.repo, s.status, s.access_until, s.plan, h.commit_sha, h.state, h.deployed_at${more} FROM sites s JOIN hosting h ON h.site_id = s.id
     WHERE lower(s.repo) = lower(?) AND h.state NOT IN ('removing', '${MOVED}', '${PARKED}')`).bind(String(repo)).all();
  const rows = await ask(', h.built').catch(() => ask(''));
  return (rows?.results || []).filter(s => hasAccess(s));
}

/**
 * GitHub says a repository's branch moved to `sha`. Publishes every hosted
 * site of that repository that does not serve that commit yet. Returns how
 * many it published. Never throws.
 *
 * A site Astro builds is not published by a push to its default branch: that
 * push is what its build starts from, so the commit is put on record as waited
 * for (publishSite, `onlyNew`). `built` says the branch that moved is the one a
 * build pushes the pages to: then only the built sites of the repository are
 * looked at, and the new pages go up.
 */
export async function pushNotice(env, { repo, sha, built = false }, { installationToken, hasAccess }) {
  let published = 0;
  try {
    const sites = await hostedSitesOf(env, repo, hasAccess);
    for (const site of sites) {
      if (built ? !site.built : (sha && site.commit_sha === sha)) continue;
      const token = await installationToken(env, site.repo);
      if (!token) { if (!built) await save(env, site.id, { wanted_sha: sha || null }); continue; }   // the sweep tries again once the App can read it
      const out = await publishSite(env, { site, token, wanted: sha || null, onlyNew: true });
      if (out.state === 'live' && out.deployed_at !== site.deployed_at) published++;
    }
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'push_notice_failed', repo, detail: String(e?.message || e).slice(0, 300) }));
  }
  return published;
}

// ── Previews ───────────────────────────────────────────────────────────────

/** Rows of the `previews` table, or none on a database migration 0010 has not reached. */
async function previewRows(env, sql, ...args) {
  try { return (await env.kiln_cloud.prepare(sql).bind(...args).all())?.results || []; }
  catch { return []; }
}

/** A site's previews, the one changed longest ago first. */
export const previewsOf = (env, siteId) => previewRows(env, 'SELECT * FROM previews WHERE site_id = ? ORDER BY updated_at, alias', siteId);

/**
 * Take one preview down: its Worker, then its row. When Cloudflare does not
 * answer, the row stays, with `updated_at` set to 0 so the next sweep tries
 * again (a push to its branch meanwhile makes it a preview like any other
 * again). Never throws.
 */
async function removePreview(env, row, why) {
  try {
    await removeSite(env, row.name);
    await env.kiln_cloud.prepare('DELETE FROM previews WHERE site_id = ? AND alias = ?').bind(row.site_id, row.alias).run();
    console.log(JSON.stringify({ evt: 'preview_removed', site: row.site_id, name: row.name, why }));
    return true;
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'preview_remove_failed', site: row.site_id, name: row.name, why, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
    // Marked as the oldest there is, so the next sweep takes it down whatever the reason was.
    try { await env.kiln_cloud.prepare('UPDATE previews SET updated_at = 0 WHERE site_id = ? AND alias = ?').bind(row.site_id, row.alias).run(); } catch { /* the row is as it was */ }
    return false;
  }
}

/** Every preview of a site comes down. Returns how many did. Never throws. */
export async function forgetPreviews(env, siteId, why = 'site_removed') {
  let removed = 0;
  for (const row of await previewsOf(env, siteId)) if (await removePreview(env, row, why)) removed++;
  return removed;
}

/**
 * Is this branch what its name says: a suggestion, or the shared drafts, that
 * people wrote in Kiln's editor on top of the site's own branch? A preview has
 * a public address, and a person who may only suggest can point such a branch
 * at any commit of the repository: an old one that still holds a page the
 * owner has since removed, or the head of somebody's unfinished working
 * branch. So a branch goes up only when it is ahead of the site's default
 * branch by one to fifty commits, behind it by twenty at most, and every
 * commit it is ahead by has an author name Kiln wrote (it ends with VIA_KILN).
 *
 * Answers { ok: true, head } with the commit that was looked at, which is the
 * one to copy; { ok: false, why, ahead, behind } for a branch that is not a
 * suggestion; { ok: false, silent: true } when GitHub did not answer. Never
 * throws.
 */
async function suggestion({ token, repo, branch }) {
  try {
    const meta = await gh(token, 'GET', `/repos/${repo}`);
    const main = meta.ok ? (await meta.json())?.default_branch : null;
    const ref = main ? await gh(token, 'GET', `/repos/${repo}/git/ref/heads/${refPath(branch)}`) : null;
    const head = ref?.ok ? (await ref.json())?.object?.sha : null;
    if (!head) return { ok: false, silent: true };
    const res = await gh(token, 'GET', `/repos/${repo}/compare/${refPath(main)}...${head}`);
    const diff = res.ok ? await res.json() : null;
    const ahead = diff?.ahead_by, behind = diff?.behind_by;
    if (!Number.isInteger(ahead) || !Number.isInteger(behind)) return { ok: false, silent: true };
    const no = (why) => ({ ok: false, why, ahead, behind });
    if (ahead < 1) return no('nothing_new');
    if (ahead > SUGGESTION_AHEAD) return no('too_far_ahead');
    if (behind > SUGGESTION_BEHIND) return no('too_far_behind');
    const commits = Array.isArray(diff.commits) ? diff.commits : [];
    if (commits.length !== ahead) return no('commits_not_listed');
    if (!commits.every(c => typeof c?.commit?.author?.name === 'string' && c.commit.author.name.endsWith(VIA_KILN))) return no('not_written_in_kiln');
    return { ok: true, head };
  } catch { return { ok: false, silent: true }; }
}

/**
 * Put one branch of a hosted site up as its preview, and record it. One copy
 * at a time for a preview: a notice that arrives while a copy runs leaves a
 * mark, and the running copy goes round once more for it. The row
 * is written before the first copy, so no Worker is ever up without one. A
 * site that has five previews already loses the one changed longest ago
 * first, and the database itself refuses a sixth row, so branches pushed at
 * the same moment cannot each count "fewer than five" and all go up. Every
 * copy is a whole copy of the site, so one site gets sixty copies of previews
 * in one hour and no more. Only a branch that is a suggestion written in
 * Kiln goes up (`suggestion` above), and the copy is of the very commit that
 * was looked at. A branch that is not one is left out, and a preview of it
 * that was up before stays as it was. Never throws.
 */
async function putPreview(env, { site, token, branch, sha = null }) {
  const want = previewWant(site.id, previewAlias(branch));
  /** Has a notice come since this was last asked? The mark is taken away with the asking. */
  const wanted = async () => { try { return !!(await env.kiln_cloud.prepare('DELETE FROM gates WHERE key = ? AND until > ?').bind(want, Date.now()).run())?.meta?.changes; } catch { return false; } };
  const out = await copyPreview(env, { site, token, branch, sha, want, wanted });
  // One that came after the copy last asked and before its lock was let go, or while a copy ran that failed. A mark this
  // call left for a copy that is still running stays for that copy.
  if (out.state === 'busy' || !(await wanted())) return out;
  const next = await copyPreview(env, { site, token, branch, want, wanted });
  return next.state === 'live' ? next : out;
}
async function copyPreview(env, { site, token, branch, sha = null, want, wanted }) {
  const alias = previewAlias(branch), name = previewName(env, site, branch);
  // The mark is left before the lock is asked for, so either this call gets the lock, or the copy that holds it finds the mark.
  let lock = null;
  try {
    if (sha) { try { await noteUntil(env.kiln_cloud, want, Date.now() + PREVIEW_LOCK_MS); } catch { /* a database without `gates` */ } }
    lock = await hold(env.kiln_cloud, previewKey(site.id, alias), PREVIEW_LOCK_MS);
    if (!lock) return { state: 'busy' };
  } catch { return { state: 'failed' }; }
  try {
    await wanted();   // what was asked for until now is what the copy below reads
    const one = env.kiln_cloud.prepare('SELECT * FROM previews WHERE site_id = ? AND alias = ?').bind(site.id, alias);
    let row;
    try { row = await one.first(); } catch { return { state: 'off' }; }   // migration 0010 has not reached this database: no previews
    if (row && row.deployed_at && sha && row.commit_sha === sha && row.branch === branch) return { state: 'live', url: siteAddress(env, name), commit: sha };
    const countKey = previewCount(site.id);
    const copies = async () => Number(await env.KILN.get(countKey)) || 0;
    const tooMany = () => {
      console.log(JSON.stringify({ evt: 'preview_too_many', site: site.id, repo: site.repo, branch, most: PREVIEW_COPIES_PER_HOUR }));
      return { state: 'busy' };
    };
    // Asked before anything is taken down to make room, so a copy that will not be made costs nobody their preview.
    if (await copies() >= PREVIEW_COPIES_PER_HOUR) return tooMany();
    // A Worker's name belongs to one thing only. When a site's own Worker has this name, or another site's preview
    // does, a copy would overwrite what that one serves and a clean-up here would take it down: nothing is put up.
    const taken = async () => !!(await env.kiln_cloud.prepare('SELECT site_id FROM hosting WHERE name = ? UNION ALL SELECT site_id FROM previews WHERE name = ? AND site_id <> ? LIMIT 1').bind(name, name, site.id).first());
    const nameTaken = () => {
      console.warn(JSON.stringify({ evt: 'preview_name_taken', site: site.id, repo: site.repo, branch, name }));
      return { state: 'failed' };
    };
    if (await taken()) return nameTaken();
    // Looked at before anything is taken down to make room, and again for a commit that comes while the copy runs.
    const refused = (c) => {
      if (c.silent) console.warn(JSON.stringify({ evt: 'preview_not_up', repo: site.repo, branch, name, reason: 'github' }));   // the next push tries again
      else console.log(JSON.stringify({ evt: 'preview_not_a_suggestion', repo: site.repo, branch, why: c.why, ahead: c.ahead, behind: c.behind }));
      return { state: c.silent ? 'github' : 'not_a_suggestion' };
    };
    let checked = await suggestion({ token, repo: site.repo, branch });
    if (!checked.ok) return refused(checked);
    if (!row) {
      const others = await previewsOf(env, site.id);
      for (const old of others.slice(0, Math.max(0, others.length - (PREVIEWS_PER_SITE - 1)))) {
        // Five is the most a site has: when the oldest cannot be taken down just now, the new one waits for the next push.
        if (!(await removePreview(env, old, 'room_for_another'))) return { state: 'full' };
      }
      // The count is part of the write: of many notices that arrive together, the database lets five write a row.
      let put;
      try {
        put = await env.kiln_cloud.prepare('INSERT INTO previews (site_id, alias, branch, name, commit_sha, deployed_at, updated_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM previews WHERE site_id = ?) < ?')
          .bind(site.id, alias, branch, name, null, null, Date.now(), site.id, PREVIEWS_PER_SITE).run();
      } catch (e) {
        // Another site wrote a preview of this name in the same moment, and the database refused the second (migration 0013).
        if (await taken()) return nameTaken();
        throw e;
      }
      if (!put?.meta?.changes) return { state: 'full' };
      row = await one.first();
      if (!row) return { state: 'full' };   // taken away again already, to make room for another
    }
    let out = null;
    for (let round = 0; round < 2; round++) {
      if (round) {
        checked = await suggestion({ token, repo: site.repo, branch });
        if (!checked.ok) { refused(checked); break; }   // what went up a moment ago was looked at and stays
        if (checked.head === out.commit) break;         // the notice was of the very commit that is up
      }
      const made = await copies();
      if (made >= PREVIEW_COPIES_PER_HOUR) {
        if (round) break;   // the copy made a moment ago stays up; the commit that came meanwhile waits for the next hour's push
        if (!row.deployed_at) await env.kiln_cloud.prepare('DELETE FROM previews WHERE site_id = ? AND alias = ?').bind(site.id, alias).run();
        return tooMany();
      }
      await env.KILN.put(countKey, String(made + 1), { expirationTtl: 2 * 60 * 60 });
      out = await deploySite(env, { token, repo: site.repo, name, first: !row.deployed_at, siteId: site.id, branch, commit: checked.head, preview: true });
      if (out.state !== 'live') {
        // Nothing was put up (no home page on that branch, say). A preview that was up keeps what it served.
        if (!row.deployed_at) await env.kiln_cloud.prepare('DELETE FROM previews WHERE site_id = ? AND alias = ?').bind(site.id, alias).run();
        console.log(JSON.stringify({ evt: 'preview_not_up', repo: site.repo, branch, name, reason: out.state }));
        return { state: out.state };
      }
      const now = Date.now();
      const kept = await env.kiln_cloud.prepare('UPDATE previews SET branch = ?, name = ?, commit_sha = ?, deployed_at = ?, updated_at = ? WHERE site_id = ? AND alias = ?')
        .bind(branch, name, out.commit, now, now, site.id, alias).run();
      if (!kept?.meta?.changes) {
        // Its row was taken away while the copy ran (the branch was deleted, or the room went to a newer preview),
        // so what was just put up comes down again: no Worker stays up without a row.
        try { await removeSite(env, name); }
        catch (e) { console.warn(JSON.stringify({ evt: 'preview_remove_failed', site: site.id, name, why: 'row_gone', detail: String(e?.detail || e?.message || e).slice(0, 200) })); }
        console.log(JSON.stringify({ evt: 'preview_not_up', repo: site.repo, branch, name, reason: 'row_gone' }));
        return { state: 'full' };
      }
      row = { ...row, branch, name, commit_sha: out.commit, deployed_at: now };
      if (!(await wanted())) break;
    }
    return { state: 'live', url: out.url, commit: out.commit };
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'preview_failed', repo: site.repo, branch, name, reason: e instanceof HostingError ? e.code : 'record', detail: e instanceof HostingError ? e.detail : String(e?.message || e).slice(0, 300) }));
    await noteProblem(env, { kind: 'hosting_failed', site_id: site.id, detail: 'preview' });   // the problem tally (problems.js)
    return { state: 'failed' };
  } finally {
    try { await lock.drop(); } catch { /* it runs out by itself */ }
  }
}

/**
 * A suggestion was approved or declined, so what its branch's preview showed
 * is settled: the preview comes down. The branch is left where it is (the
 * editor writes that person's next suggestion to it, and a preview goes up
 * again then). Whoever calls this has made sure that no other suggestion on
 * the same branch still waits. Answers how many previews came down. Never
 * throws.
 */
export async function previewDecided(env, { repo, branch }) {
  let gone = 0;
  try {
    if (!hostingOn(env) || !env.kiln_cloud || !isPreviewBranch(branch) || !previewAlias(branch)) return 0;
    const rows = await previewRows(env, 'SELECT p.* FROM previews p JOIN sites s ON s.id = p.site_id WHERE lower(s.repo) = lower(?) AND p.alias = ? AND p.branch = ?', String(repo), previewAlias(branch), branch);
    for (const row of rows) if (await removePreview(env, row, 'decided')) gone++;
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'preview_decided_failed', repo, branch, detail: String(e?.message || e).slice(0, 300) }));
  }
  return gone;
}

/**
 * GitHub says a branch the editor writes suggestions or shared drafts to moved
 * (to `sha`) or was deleted. A branch that moved goes up as the preview of
 * every hosted site of that repository whose hosting is up and that may be
 * edited now; a deleted branch's preview comes down, whoever may edit.
 * Returns how many previews went up or came down. Never throws.
 */
export async function previewNotice(env, { repo, branch, sha = null, deleted = false }, { installationToken, hasAccess }) {
  let changed = 0;
  try {
    if (!isPreviewBranch(branch) || !previewAlias(branch)) return 0;
    if (deleted) {
      const rows = await previewRows(env, 'SELECT p.* FROM previews p JOIN sites s ON s.id = p.site_id WHERE lower(s.repo) = lower(?) AND p.alias = ? AND p.branch = ?', String(repo), previewAlias(branch), branch);
      for (const row of rows) if (await removePreview(env, row, 'branch_deleted')) changed++;
      return changed;
    }
    const sites = (await hostedSitesOf(env, repo, hasAccess)).filter(s => s.state !== 'ended' && !s.built);   // a site that was taken down has no previews, and neither has a site Astro builds: its branches hold source, not pages
    for (const site of sites) {
      const token = await installationToken(env, site.repo);
      if (!token) continue;   // the next push to the branch tries again
      if ((await putPreview(env, { site, token, branch, sha })).state === 'live') changed++;
    }
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'preview_notice_failed', repo, branch, detail: String(e?.message || e).slice(0, 300) }));
  }
  return changed;
}

/**
 * The sweep's part: previews that should be gone come down, five a run at
 * most. Those are the previews of a site that is no longer hosted (removed,
 * or taken down) which Cloudflare did not take away at the time, and the
 * previews nobody changed for thirty days. Never throws.
 */
async function sweepPreviews(env, now) {
  const rows = await previewRows(env,
    `SELECT p.site_id, p.alias, p.name, p.updated_at, h.site_id AS hosted, h.state FROM previews p LEFT JOIN hosting h ON h.site_id = p.site_id
     WHERE h.site_id IS NULL OR h.state IN ('removing', 'ended') OR p.updated_at < ? ORDER BY p.updated_at LIMIT ?`, now - PREVIEW_KEPT_MS, SWEEP_PREVIEWS);
  let removed = 0;
  const why = (row) => (!row.hosted || row.state === 'removing' ? 'site_removed' : row.state === 'ended' ? 'hosting_ended' : Number(row.updated_at) === 0 ? 'left_from_an_earlier_try' : 'not_changed_for_30_days');
  for (const row of rows) if (await removePreview(env, row, why(row))) removed++;
  return removed;
}

/**
 * The App's webhook. Only a delivery signed with the webhook secret is acted
 * on, and only a push to a repository's default branch (the site) or to a
 * branch the editor writes suggestions or shared drafts to (its preview; such
 * a branch being deleted takes the preview down). The answer goes back at
 * once (GitHub waits ten seconds at most); the copying carries on after it.
 */
export async function handleGithubWebhook(request, env, ctx, tools) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  // With no secret set, nothing can be verified: the route does not exist.
  if (!env.GH_WEBHOOK_SECRET) return json({ error: 'not found' }, 404);
  // GitHub sends 25 MB at most. Read with that cap, since who sent it is known only once all of it is here.
  const got = await readBodyCapped(request, 25 * 1024 * 1024);
  if (got.tooLarge) return json({ error: 'too large' }, 413);
  const body = got.text;
  const given = String(request.headers.get('X-Hub-Signature-256') || '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.GH_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = `sha256=${hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))}`;
  let diff = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
  if (diff !== 0) {
    console.warn(JSON.stringify({ evt: 'github_webhook_rejected', bytes: body.length }));
    await noteSecurity(env, { kind: 'bad_signature', detail: 'github' });   // the security log (security-log.js)
    return json({ error: 'bad signature' }, 401);
  }
  const event = request.headers.get('X-GitHub-Event') || '';
  if (event !== 'push') return json({ ok: true, ignored: event || 'no event' });
  let p = null;
  try { p = JSON.parse(body); } catch { return json({ error: 'not json' }, 400); }
  const repo = p?.repository?.full_name;
  const branch = p?.repository?.default_branch;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return json({ ok: true, ignored: 'no repository' });
  const pushed = typeof p.ref === 'string' && p.ref.startsWith('refs/heads/') ? p.ref.slice('refs/heads/'.length) : null;
  if (pushed && pushed !== branch && isPreviewBranch(pushed)) {
    if (!hostingOn(env) || !env.kiln_cloud) return json({ ok: true, ignored: 'hosting is off' });
    const preview = previewNotice(env, { repo, branch: pushed, sha: typeof p.after === 'string' ? p.after : null, deleted: !!p.deleted }, tools);
    if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(preview); return json({ ok: true, accepted: true }, 202); }
    return json({ ok: true, previews: await preview });
  }
  // The branch a build pushes a site's finished pages to (hosting.js). Only the
  // sites of this repository that are built ones are published from it.
  if (pushed === BUILT_BRANCH && pushed !== branch && !p.deleted) {
    if (!hostingOn(env) || !env.kiln_cloud) return json({ ok: true, ignored: 'hosting is off' });
    const pages = pushNotice(env, { repo, sha: typeof p.after === 'string' ? p.after : null, built: true }, tools);
    if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(pages); return json({ ok: true, accepted: true }, 202); }
    return json({ ok: true, published: await pages });
  }
  if (p.deleted || !branch || p.ref !== `refs/heads/${branch}`) return json({ ok: true, ignored: 'not the default branch' });
  if (!hostingOn(env) || !env.kiln_cloud) return json({ ok: true, ignored: 'hosting is off' });
  const work = pushNotice(env, { repo, sha: typeof p.after === 'string' ? p.after : null }, tools);
  if (ctx && typeof ctx.waitUntil === 'function') { ctx.waitUntil(work); return json({ ok: true, accepted: true }, 202); }
  return json({ ok: true, published: await work });
}

/**
 * Every minute: the changes that came while a copy of their site ran and that
 * the copy could not take along (publishSite), or whose copy was cut off. A
 * site whose last copy failed waits for the five-minute job. While another
 * copy of a site runs, nothing is done for it. Never throws.
 */
export async function publishOwed(env, { installationToken, hasAccess }) {
  let published = 0;
  if (!hostingOn(env) || !env.kiln_cloud) return { published };
  try {
    const rows = (await env.kiln_cloud.prepare(
      `SELECT s.id, s.repo, s.status, s.access_until, s.plan, h.deployed_at FROM hosting h JOIN sites s ON s.id = h.site_id
       WHERE h.wanted_sha IS NOT NULL AND h.wanted_sha <> COALESCE(h.commit_sha, '') AND h.state IN ('starting', 'live', 'waiting') ORDER BY h.updated_at LIMIT 50`).all())?.results || [];
    for (const site of rows.filter(r => hasAccess(r)).slice(0, OWED_A_MINUTE)) {
      const token = await installationToken(env, site.repo);
      if (!token) continue;
      const out = await publishSite(env, { site, token, onlyNew: true });
      if (out.state === 'live' && out.deployed_at !== site.deployed_at) published++;
    }
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'hosting_owed_failed', detail: String(e?.message || e).slice(0, 300) }));
  }
  return { published };
}

/**
 * What we add to every copy has changed (COPY_FORM), and a site gets it with
 * its next copy. A site nobody edits would wait for the next update of its
 * editor, or for ever where that is not kept current, so the five-minute job
 * copies one such site a run, the one copied longest ago. Nothing of the site
 * itself is sent again. Answers whether a site went up. Never throws.
 */
async function renewOneCopy(env, sites, { installationToken, now }) {
  try {
    const kept = await env.KILN.get('copyform', 'json');
    // The first run with this form only notes the time: every copy from here on has it.
    if (kept?.form !== COPY_FORM) { await env.KILN.put('copyform', JSON.stringify({ form: COPY_FORM, since: now })); return false; }
    const before = sites.filter(s => Number(s.deployed_at) > 0 && Number(s.deployed_at) < Number(kept.since)).sort((a, b) => a.deployed_at - b.deployed_at);
    for (const site of before) {
      const token = await installationToken(env, site.repo);
      if (!token) continue;
      const out = await publishSite(env, { site, token });
      return out.state === 'live' && out.deployed_at !== site.deployed_at;
    }
  } catch (e) { console.warn(JSON.stringify({ evt: 'hosting_renew_failed', detail: String(e?.message || e).slice(0, 200) })); }
  return false;
}

/**
 * Every five minutes. First what is owed: a copy that failed, a first copy
 * that never finished, a commit a notice named that is not up, a Worker of a
 * removed site that is still there. Then the editor of a site or two is
 * brought up to the released one (lookafter.js), and then a look at the
 * repositories checked longest ago, in case one moved and no notice came:
 * that look is also what publishes an editor that was just updated, when
 * GitHub's notice has not done so first. Sites that may not be edited any
 * more are not published again, and come down when `endsAt` says their time
 * is over; `endReason` names why, for the record the dashboard reads.
 *
 * A members area that was switched off, or closed because it was open, and whose
 * copy without the pages is not up yet (members-area.js closingsOwed) is owed one
 * before anything else, also on a site that may not be edited any more: closing
 * is never put off for money. `closed` is told of one that had failed before.
 */
export async function sweepHosting(env, { installationToken, hasAccess, endsAt = () => null, endReason = () => 'trial_ended', ended = null, closed = null, care = {} }) {
  if (!hostingOn(env) || !env.kiln_cloud) return { published: 0, looked: 0, editors: 0, cared: 0 };
  const now = Date.now();
  let published = 0, looked = 0, editors = 0, cared = 0;
  let rows = [];
  try {
    // The columns of migration 0014 are asked for, and left out on a database it has not reached.
    const paidBy = await subscriptionSql(env, 's.');
    const ask = async (more) => env.kiln_cloud.prepare(
      `SELECT s.id, s.repo, s.status, s.access_until, s.plan, s.created_at, ${paidBy} AS subscription_id, s.firstpass_at, h.name, h.state, h.branch, h.commit_sha, h.wanted_sha, h.checked_at, h.updated_at, h.deployed_at${more}
       FROM hosting h LEFT JOIN sites s ON s.id = h.site_id ORDER BY COALESCE(h.checked_at, 0)`).all();
    rows = (await ask(BUILT_COLUMNS).catch(() => ask('')))?.results || [];
    // (`h.deployed_at` is read with the rest: a site that was never up needs no notice before it is cleared away.)
  } catch { return { published, looked, editors, cared }; }   // migration 0005 has not reached this database

  for (const r of rows) {
    // Marked for removal, or left with no site at all (one removed while its first copy was still going up).
    if (r.state !== 'removing' && (r.id || now - Number(r.updated_at) < ORPHAN_AFTER_MS)) continue;
    try { await removeSite(env, r.name); await env.kiln_cloud.prepare('DELETE FROM hosting WHERE name = ?').bind(r.name).run(); }
    catch (e) { console.warn(JSON.stringify({ evt: 'hosting_remove_failed', name: r.name, detail: String(e?.detail || e?.message || e).slice(0, 200) })); }
  }
  const done = new Set();
  for (const c of (await closingsOwed(env)).slice(0, SWEEP_PUBLISH)) {
    const r = rows.find(x => x.id === c.id);
    // Nothing of ours shows its pages any more, or nothing is copied there: there is nothing to close.
    if (!r || ['removing', 'ended', MOVED, PARKED].includes(r.state)) { await forgetClosing(env, c.id); continue; }
    try {
      const address = siteAddress(env, r.name);
      // That copy is up already, and an area that had been found open answers a stranger no more.
      let up = !!c.sha && r.state === 'live' && r.commit_sha === c.sha && !(c.open && await gateAnswers([address]) === 'open');
      if (up) await forgetClosing(env, c.id, { up: r.deployed_at, owed: c });
      else {
        const token = await installationToken(env, r.repo);
        if (!token) continue;
        done.add(r.id);
        up = await finishClosing(env, { token, site: r, owed: c, address, publish: (sha) => publishSite(env, { site: r, token, wanted: sha }) });
        if (up) published++;
      }
      if (up && c.late && typeof closed === 'function') { try { await closed(r); } catch { /* the operator's note is not what closes it */ } }
    } catch (e) { console.warn(JSON.stringify({ evt: 'members_close_failed', site: r.id, detail: String(e?.detail || e?.message || e).slice(0, 200) })); }
  }
  // A site whose time on Kiln's hosting is over comes down. `endsAt` says
  // when: a free trial nobody subscribed for, a few days after it ran out
  // (`trial_ended`), or a site that was paid for, thirty days after its plan
  // ended (`plan_ended`). Its record stays, so the dashboard can say why, and
  // subscribing puts it back (below, and at once with the button on its row):
  // `deployed_at` is cleared so its address is switched on again then.
  for (const r of rows) {
    if (r.state === 'removing' || r.state === 'ended' || r.state === MOVED || r.state === PARKED || !r.id || hasAccess(r)) continue;   // a moved site: own-moved.js takes its temporary address down, with no email
    // `endsAt` answers with a time, or with { at, ready }: a site whose owner
    // has not yet had the last notice for a week is not ready to come down.
    const end = await endsAt(r);
    const at = end && typeof end === 'object' ? end.at : end;
    if (!at || now < at || (typeof end === 'object' && end.ready === false)) continue;
    try {
      // Its own domain first, while the Worker the two names are attached to is still there.
      const domain = await domainComesDown(env, r.id, { reason: 'hosting_ended' });
      await removeSite(env, r.name);
      const reason = endReason(r) || 'trial_ended';
      await save(env, r.id, { state: 'ended', reason, deployed_at: null, wanted_sha: null });
      await forgetPreviews(env, r.id, 'hosting_ended');   // its previews come down with it
      console.log(JSON.stringify({ evt: 'hosting_ended', repo: r.repo, name: r.name, reason, ...(domain ? { domain: domain.name } : {}) }));
      await noteActivity(env, { site_id: r.id, kind: 'hosting_down', by: 'kiln', detail: { reason } });
      if (typeof ended === 'function') { try { await ended(r, reason, domain); } catch { /* the operator's note is not what takes a site down */ } }
    } catch (e) { console.warn(JSON.stringify({ evt: 'hosting_end_failed', name: r.name, detail: String(e?.detail || e?.message || e).slice(0, 200) })); }
  }
  // Previews that should be gone: those Cloudflare did not take away when their site came down, and the old ones.
  await sweepPreviews(env, now);
  // Not a site that moved to its own host: nothing is published for it, and nothing is committed into its repository.
  const live = rows.filter(r => r.state !== 'removing' && r.state !== MOVED && r.state !== PARKED && r.id && hasAccess(r));
  // A site that was taken down, and that its owner has paid for since (or that was given more days), is put up again by itself.
  const back = (r) => r.state === 'ended' && r.plan === 'managed';
  const owed = live.filter(r => !done.has(r.id) && (back(r) || (r.wanted_sha && r.wanted_sha !== r.commit_sha) || ((r.state === 'failed' || r.state === 'starting') && now - Number(r.updated_at) > RETRY_AFTER_MS)));
  // A site Kiln cannot reach has had its turn all the same: those looked at longest ago come first, so it goes to the back.
  const turnTaken = async (r) => { try { await env.kiln_cloud.prepare('UPDATE hosting SET checked_at = ? WHERE site_id = ?').bind(now, r.id).run(); } catch { /* the next run comes to it first again */ } };
  for (const r of owed.slice(0, SWEEP_PUBLISH)) {
    const token = await installationToken(env, r.repo);
    if (!token) { await turnTaken(r); continue; }
    const out = await publishSite(env, { site: r, token, onlyNew: true });
    done.add(r.id);
    if (out.state === 'live' && out.deployed_at !== r.deployed_at) published++;
  }
  await domainsComeBack(env, new Set(live.map(r => r.id)), now);
  // A step that could not be done when a site was put up (GitHub did not
  // answer, say) is tried again for one site. Like the editor below, this only
  // moves the repository's branch; the look below, or GitHub's notice, publishes it.
  cared = (await finishCare(env, live.filter(x => x.state !== 'ended'), { installationToken, record: care, now })).finished;
  // A hosted site's editor is kept current for its owner.
  editors = (await keepEditorsCurrent(env, live.filter(x => x.state === 'live'), { installationToken, now })).updated;
  // A site that was hosted before Kiln wrote the preview line of the settings file is given it, once.
  // (Not a site Astro builds: it has no previews, and its settings file is not where this step looks.)
  await setPreviews(env, live.filter(x => x.state === 'live' && !x.built), { installationToken, now });
  // Built sites that wait for a build: the pages go up when the build has
  // pushed them and no notice came, and a build that stopped is put on record.
  for (const r of live.filter(x => x.built && x.build_wanted_sha && x.state !== 'ended' && !done.has(x.id)).slice(0, SWEEP_BUILDS)) {
    const token = await installationToken(env, r.repo);
    if (!token) continue;
    looked++;
    done.add(r.id);
    const out = await lookAgain(env, { site: r, token });
    if (out.state === 'live' && out.deployed_at !== r.deployed_at) published++;
  }
  for (const r of live.filter(x => !done.has(x.id) && (x.state === 'live' || x.state === 'waiting')).slice(0, SWEEP_LOOK)) {   // not 'ended': that one is owed a copy, above
    if (published >= SWEEP_PUBLISH) break;
    const token = await installationToken(env, r.repo);
    if (!token) { await turnTaken(r); continue; }
    looked++;
    let head = null;
    try {
      let branch = r.branch;
      if (!branch) { const meta = await gh(token, 'GET', `/repos/${r.repo}`); branch = meta.ok ? (await meta.json()).default_branch : null; }
      const ref = branch ? await gh(token, 'GET', `/repos/${r.repo}/git/ref/heads/${refPath(branch)}`) : null;
      head = ref && ref.ok ? (await ref.json())?.object?.sha : null;
    } catch { head = null; }
    if (head && head !== r.commit_sha) { done.add(r.id); const out = await publishSite(env, { site: r, token, onlyNew: true }); if (out.state === 'live' && out.deployed_at !== r.deployed_at) published++; }
    else await save(env, r.id, { checked_at: Date.now() });
  }
  if (published < SWEEP_PUBLISH && await renewOneCopy(env, live.filter(x => !done.has(x.id) && x.state === 'live'), { installationToken, now })) published++;
  return { published, looked, editors, cared };
}

/**
 * Look at a built site's build now: the same look the five-minute job takes,
 * and what "Build again" in the dashboard asks for (Kiln cannot start a build
 * itself: its App has no right to). The pages go up when the built branch has
 * moved, and when the commit that is waited for carries the build's own mark
 * of failure, that is put on record. Answers what the dashboard is shown, or
 * { state: 'busy' } while a copy of the site runs. Never throws.
 */
export async function lookAgain(env, { site, token }) {
  const out = await publishSite(env, { site, token, onlyNew: true });
  try {
    const row = await hostingRow(env, site.id);
    if (row?.built && row.build_wanted_sha && row.build_state !== 'failed' && await buildFailed({ token, repo: site.repo, sha: row.build_wanted_sha })) {
      await save(env, site.id, { build_state: 'failed' });
      return publicHosting(await hostingRow(env, site.id), { repo: site.repo });
    }
  } catch { /* the next look asks again */ }
  return out;
}

/**
 * A site is removed from Kiln: its forwarded email address is switched off
 * (forwardComesDown), its own domain comes down (domainComesDown) and its row
 * is forgotten once the domain is put away, and its Worker is taken down, and
 * so is every preview of it. If Cloudflare does not answer for the Worker, the
 * record stays, marked, and the sweep takes it down later. Answers { domain,
 * forward }: what domainComesDown and forwardComesDown answered.
 */
export async function forgetHosting(env, siteId) {
  // Its forwarded address first, while the domain's row still names the zone the address's rule is in.
  const forward = await forwardComesDown(env, siteId);
  // Its own domain next, while the Worker the two names are attached to is still there.
  const domain = await domainComesDown(env, siteId, { reason: 'site_removed', removed: true });
  // The site goes, so nothing is left to show the row to: it is forgotten once the domain is put away. The zone and its
  // other records stay at Cloudflare as before. A row that could not be put away is left, and its log line says so.
  if (domain) {
    let now = null;
    try { now = await domainRow(env, siteId); } catch { now = null; }
    if (now && now.state !== 'waiting' && now.state !== 'live') await forgetDomain(env, siteId);
  }
  if (hostingOn(env)) await forgetPreviews(env, siteId, 'site_removed');
  const row = await hostingRow(env, siteId);
  if (!row) return { domain, forward };
  try { await removeSite(env, row.name); await env.kiln_cloud.prepare('DELETE FROM hosting WHERE site_id = ?').bind(siteId).run(); }
  catch (e) {
    console.warn(JSON.stringify({ evt: 'hosting_remove_failed', name: row.name, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
    try { await save(env, siteId, { state: 'removing' }); } catch { /* the sweep has nothing to go on; the operator's log line above does */ }
  }
  return { domain, forward };
}

/**
 * A site is removed from Kiln, and its forwarded email address
 * (domain-mail.js) is switched off with it, as the dashboard's Stop does: the
 * rule that passes the address's mail on is deleted from the domain's zone,
 * the row is forgotten, and an inbox no other site forwards to or waits for is
 * taken off Cloudflare's list. The domain's mail records stay, so nothing
 * bounces differently by surprise. A site with no domain row has no zone of
 * Kiln's to hold a rule, and only its row is forgotten.
 * When Cloudflare does not let go of the rule, the row stays, marked `failed`
 * with reason `site_removed` (no part of Kiln counts such a row as forwarding
 * any more), and the answer has `left: true`, so the operator is told once and
 * deletes the rule by hand. The removal goes on all the same.
 * Answers null for a site that forwarded nothing, or { address, left }.
 * Never throws.
 */
export async function forwardComesDown(env, siteId) {
  let row = null;
  try { row = await forwardRow(env, siteId); } catch { row = null; }
  if (!row) return null;
  let zoneId = null;
  try { zoneId = (await domainRow(env, siteId))?.zone_id || null; } catch { zoneId = null; }
  if (zoneId) {
    try { await stopForwarding(env, { zoneId, ruleId: row.rule_id || null }); }
    catch (e) {
      console.warn(JSON.stringify({ evt: 'forward_left', site: siteId, address: row.address, detail: e instanceof MailError ? `${e.code}: ${e.detail || ''}`.trim() : String(e?.message || e).slice(0, 200) }));
      try { await saveForward(env, siteId, { state: 'failed', reason: 'site_removed' }); }
      catch { /* the row stays as it was; the operator is told all the same */ }
      return { address: row.address, left: true };
    }
  }
  // With the rule and the row gone, an inbox nobody else forwards to or waits for leaves Cloudflare's list. Best effort, as for Stop.
  if (await forgetForward(env, siteId)) { try { await forgetInboxesOf(env, row); } catch { /* logged inside; never throws */ } }
  console.log(JSON.stringify({ evt: 'forward_stopped', site: siteId, address: row.address, by: 'site_removed' }));
  return { address: row.address, left: false };
}

/**
 * What becomes of a site's own domain when the site comes down from Kiln's
 * hosting (`reason` 'hosting_ended') or is removed from Kiln ('site_removed',
 * with `removed`):
 *   waiting  nothing of the owner's depends on the zone yet, so it is removed
 *            (domain.js removeWaitingDomain) and the row is forgotten. A zone
 *            that turns out to be active by now is treated as a live one;
 *   live     the bare name and `www` are detached from the site's Worker and
 *            the row is put away with `reason`. The zone and every other
 *            record STAY: the owner's email may be answered from them;
 *   put away or failed: left as it is.
 * A forwarded email address at the domain (domain-mail.js) is not touched
 * here, its row and its rule: when hosting ends, mail for the address keeps
 * arriving for as long as the zone answers for the domain, and its owner can
 * still stop it from the dashboard. A removed site's address is switched off
 * before this runs (forgetHosting, forwardComesDown).
 * A site that stays on Kiln gets its temporary address back as the address on
 * record, as when a domain is moved away. Never throws: what Cloudflare or
 * the database refuses is logged, and the take-down or the removal goes on.
 * Returns null for a site with no domain, or { name, row, live }: `live`
 * is true when the domain was live, now or when an earlier try at the same
 * take-down put it away.
 */
export async function domainComesDown(env, siteId, { reason = 'hosting_ended', removed = false, strict = false } = {}) {
  const warn = (evt, row, e) => console.warn(JSON.stringify({ evt, site: siteId, name: row?.name, zone: row?.zone_id, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
  let row = null;
  try { row = await domainRow(env, siteId); } catch { row = null; }
  if (!row) return null;
  const out = { name: row.name, row, live: row.state === 'live' || (row.state === 'put_away' && row.reason === reason) };
  if (row.state !== 'waiting' && row.state !== 'live') return out;
  // The two names come off the site's Worker first, whatever becomes of the zone.
  // `strict` (own-moved.js): a step that fails throws before the row is put away, so the caller tries again later.
  try { if (row.zone_id) await detachDomain(env, { zoneId: row.zone_id, name: row.name }); }
  catch (e) { warn('domain_detach_failed', row, e); if (strict) throw e; }
  if (row.state === 'waiting') {
    let gone = true;
    try { if (row.zone_id) gone = (await removeWaitingDomain(env, { zoneId: row.zone_id })).removed; }
    catch (e) { warn('domain_remove_failed', row, e); if (strict) throw e; }
    if (gone) { await forgetDomain(env, siteId); return out; }
    out.live = true;   // the name servers have changed since the last look: the zone may answer for email, so it stays
  }
  try { await saveDomain(env, siteId, { state: 'put_away', reason }); }
  catch (e) { warn('domain_not_put_away', row, e); }
  if (!removed) {
    try {
      // Which of its two names the site went by, for the day it comes back (domainsComeBack, cloud.js domainTookHold).
      const at = await env.kiln_cloud.prepare('SELECT origin FROM sites WHERE id = ?').bind(siteId).first();
      if (at?.origin === `https://www.${row.name}`) await env.KILN.put(wwwKey(siteId), row.name, { expirationTtl: 400 * 86400 });
    } catch (e) { warn('domain_www_not_kept', row, e); }
    try {
      const h = await hostingRow(env, siteId);
      if (h?.url) await env.kiln_cloud.prepare('UPDATE sites SET origin = ? WHERE id = ? AND origin IN (?, ?)').bind(h.url, siteId, `https://${row.name}`, `https://www.${row.name}`).run();
    } catch (e) { warn('domain_address_not_set', row, e); }
  }
  return out;
}

/** Kept while a site is down: its owner's domain, when the site went by its `www` name. */
export const wwwKey = (siteId) => `domainwww:${siteId}`;

const DOMAINS_BACK = 5;   // domains one sweep takes up again at most

/**
 * The five-minute run's part for an own domain whose site was taken down and is up again: the domain was put away
 * with its zone (domainComesDown), and its name servers still point here, so its two names go onto the site's Worker
 * again and the row waits. sweepDomains then makes it live, once a visitor's browser gets an answer there. A zone
 * that is gone, or whose owner pointed the domain elsewhere meanwhile, is left alone and not asked about again. What
 * Cloudflare will not do now is tried on the next run. `paid`: the ids of the sites that may be edited. Another may
 * still count as up while it is half taken down. Never throws.
 */
export async function domainsComeBack(env, paid, now = Date.now()) {
  let rows = [], back = 0;
  try {
    rows = (await env.kiln_cloud.prepare(
      `SELECT d.site_id, d.name, d.zone_id, d.registered, h.name AS worker FROM domains d JOIN hosting h ON h.site_id = d.site_id
        WHERE d.state = 'put_away' AND d.reason = 'hosting_ended' AND d.zone_id IS NOT NULL AND h.state = 'live'
        ORDER BY COALESCE(d.checked_at, 0)`).all())?.results || [];
    rows = rows.filter(r => paid.has(r.site_id)).slice(0, DOMAINS_BACK);
  } catch { return back; }   // a database without the table, or without the column
  for (const r of rows) {
    try {
      const { status } = await domainStatus(env, { zoneId: r.zone_id });
      if (status !== 'active') { await saveDomain(env, r.site_id, { ...(status === 'gone' || status === 'moved' ? { reason: status } : {}), checked_at: now }); continue; }
      const made = await prepareDomain(env, { name: r.name, worker: r.worker, earlier: r.zone_id });
      await saveDomain(env, r.site_id, { state: 'waiting', zone_id: made.zoneId, ns1: made.nameServers[0], ns2: made.nameServers[1], records: made.records, registered: r.registered ? 1 : 0 });
      console.log(JSON.stringify({ evt: 'domain_back', site: r.site_id, name: r.name }));
      back++;
    } catch (e) {
      console.warn(JSON.stringify({ evt: 'domain_not_back', site: r.site_id, name: r.name, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
      try { await saveDomain(env, r.site_id, { checked_at: now }); } catch { /* the next run comes to it first again */ }
    }
  }
  return back;
}

/**
 * How long a site that moved to its own host keeps its temporary address as it was (own-moved.js): 7 days from the
 * move. After that the address sends visitors to the new one, and the editor there no longer answers.
 */
export const MOVED_OVERLAP_MS = 7 * 86400 * 1000;

/**
 * The site whose temporary address this is, when it may be edited now. A site that moved to its own host answers
 * here only during the overlap after its move (own_moves.done_at); a site that has not moved is read as always.
 */
export async function siteForHostingAddress(env, origin, hasAccess, now = Date.now()) {
  try {
    const row = await env.kiln_cloud.prepare(
      `SELECT s.repo, s.status, s.access_until, h.site_id, h.state FROM hosting h JOIN sites s ON s.id = h.site_id WHERE h.url = ? AND h.state != 'removing' LIMIT 1`).bind(origin).first();
    if (!row || !hasAccess(row) || row.state === PARKED) return null;
    if (row.state === MOVED && await movedOverlapOver(env, row.site_id, now)) return null;
    return { repo: row.repo, status: row.status, access_until: row.access_until };
  } catch { return null; }
}
async function movedOverlapOver(env, siteId, now) {
  try {
    const m = await env.kiln_cloud.prepare('SELECT done_at FROM own_moves WHERE site_id = ?').bind(String(siteId)).first();
    return !m || !Number(m.done_at) || now >= Number(m.done_at) + MOVED_OVERLAP_MS;
  } catch { return true; }
}
