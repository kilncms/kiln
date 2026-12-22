/**
 * After the move (design v2, "What happens to the copy on Kiln's hosting, and when"; migration 0037): a site that
 * moved to its own host (own-move.js, `own_moves.done_at`) keeps its temporary address on Kiln's hosting
 *
 *   for 7 days as it is (the overlap: nothing goes dark while the person checks their host and points their domain),
 *   then for 30 days that address sends visitors to the address the move verified (hosting.js redirectSite),
 *   then the temporary address comes down and its hosting row goes.
 *
 * A moved site without access any more (its subscription ended, or it was cancelled and its paid time is over) has
 * no overlap left: the redirect starts at once, or the address comes down at once when the 37 days are over. It gets
 * no 30 days of Kiln's hosting after its plan ends and no email from the hosting path: it is not hosted by Kiln.
 *
 * The editor at the temporary address answers until the overlap ends (hosted.js siteForHostingAddress, from the
 * same clock), and never once the site has no access.
 *
 * Every five minutes (index.js). Safe to run twice: each step is marked (`redirect_at`, `down_at`) only after it
 * went through, a step that is marked is not done again, and one site's failure is logged and never stops the
 * others. Only rows of moves that are `done` and whose hosting row is `moved` (or already gone) are read, so a site
 * that has not moved is never looked at, and of those only the rows with something due now (review M1): a redirect
 * whose day came (or whose site lost its access), or a take-down whose day came (a failed one is tried again until
 * it goes through). The rows tried longest ago go first (`tried_at`), so a row that keeps failing never holds up
 * the others.
 *
 * A site whose own domain is live on Kiln is held (review M2): its temporary address is neither redirected nor taken
 * down, so the domain keeps showing the site. The move refuses to start, and to finish, while the site has one
 * (own-move.js), so only a domain connected some other way after the move is held here, and the log says so. The repository Kiln kept the files in is not touched here: the operator's
 * note at the move (own-move.js afterDone) says it may go by hand after 30 days, as for a kept site that is removed.
 */
import { hostingOn, redirectSite, removeSite, movedTarget, kilnAddress, siteAddress, siteName, hostingSentence, membersAreaIn } from './hosting.js';
import { domainComesDown, forgetPreviews, MOVED_OVERLAP_MS, PARKED, hostingRow, publishSite } from './hosted.js';
import { domainRow } from './domain.js';
import { refusedAddress } from './sitecheck.js';
import { ownHostMoveMode, ownHostMoveFor } from './engage.js';
import { noteActivity } from './activity.js';
import { billingProvider, subscriptionOf, subscriptionSql, stripePrice, stripeYearlyOn, stripeCloudYearlyOn, stripeChangePrice, stripePreviewChange, sitePrice } from './billing.js';
import { publishesFromGitHub, ownHostName, MOVE_WAIT_DAYS, MOVE_OVERLAP_DAYS } from './own-host.js';
import { domainOnKilnRow, domainOnKiln, domainWaiting, ownHostAddress, hostServes, MOVE_SAID } from './own-move.js';
import { accountAddress, mailAddress, sendOnce, moveStopsMail, dateWords } from './mail.js';
import { moveNoteFacts, operatorName, firstName } from './operator-write.js';
import { operatorTimeZone } from './customer-card.js';
import { notifyOwner } from './cloud.js';   // cloud.js imports this file too: only functions cross, and they are called later

const DAY_MS = 86400 * 1000;
export const OVERLAP_MS = MOVED_OVERLAP_MS;   // 7 days, one clock with the editor's (hosted.js)
export const OVERLAP_DAYS = OVERLAP_MS / DAY_MS;
export const REDIRECT_DAYS = 30;
export const REDIRECT_MS = REDIRECT_DAYS * DAY_MS;
/** Rows read in one run. A take-down is about 5 to 15 calls to Cloudflare, well inside one run's budget. */
export const SITES_A_RUN = 20;
/** The hosting row's state after a move (own-move.js HOSTING_MOVED). */
const MOVED = 'moved';

/** When the overlap of a site moved at `doneAt` ends, and when its temporary address comes down. */
export function movedWindows(doneAt) {
  const at = Number(doneAt) || 0;
  return { redirectAt: at + OVERLAP_MS, downAt: at + OVERLAP_MS + REDIRECT_MS };
}

/**
 * What is due for one moved site now: 'overlap' (nothing), 'redirect' or 'down'. `access`: the site may be edited
 * now (cloud.js siteHasAccess); without it the overlap is over.
 */
export function movedPhase({ doneAt, now = Date.now(), access = true }) {
  const { redirectAt, downAt } = movedWindows(doneAt);
  if (now >= downAt) return 'down';
  if (now >= redirectAt || !access) return 'redirect';
  return 'overlap';
}

/**
 * The scheduled job. `hasAccess(site)` is cloud.js siteHasAccess. Answers { redirected, down, failed }; never
 * throws (a database without migration 0037 answers zeros).
 */
/**
 * cloud.js siteHasAccess written in SQL (it reads only `status` and `access_until`), so the rows read are only the
 * ones with something due. The JavaScript check stays the one that decides.
 */
const ACCESS_SQL = `(COALESCE(s.status, '') IN ('active', 'trialing') OR (COALESCE(s.status, '') IN ('canceled', 'past_due') AND COALESCE(s.access_until, 0) > ?))`;
/** A domain on Kiln that still shows the site: while there is one, the job leaves the site's temporary address as it is. */
const LIVE_DOMAIN = 'live';

export async function afterMoves(env, { hasAccess = () => true, now = Date.now(), limit = SITES_A_RUN } = {}) {
  const out = { redirected: 0, down: 0, failed: 0 };
  if (!env?.kiln_cloud || !hostingOn(env)) return out;
  let rows = [];
  try {
    rows = (await env.kiln_cloud.prepare(
      `SELECT m.site_id, m.repo AS moved_repo, m.host_origin, m.done_at, m.redirect_at, s.status, s.access_until, h.name, h.state
       FROM own_moves m JOIN sites s ON s.id = m.site_id LEFT JOIN hosting h ON h.site_id = m.site_id
       WHERE m.step = 'done' AND m.done_at IS NOT NULL AND m.down_at IS NULL AND s.move_state = 'done' AND (h.site_id IS NULL OR h.state = '${MOVED}')
         AND (m.done_at <= ? OR (m.redirect_at IS NULL AND (m.done_at <= ? OR NOT ${ACCESS_SQL})))
         AND NOT EXISTS (SELECT 1 FROM domains d WHERE d.site_id = m.site_id AND d.state = '${LIVE_DOMAIN}')
       ORDER BY COALESCE(m.tried_at, 0), m.done_at LIMIT ?`)
      .bind(now - OVERLAP_MS - REDIRECT_MS, now - OVERLAP_MS, now, Math.max(1, Math.min(SITES_A_RUN, Number(limit) || SITES_A_RUN))).all())?.results || [];
  } catch { return out; }   // migration 0037 has not reached this database: nothing has moved there
  const tried = (siteId) => env.kiln_cloud.prepare('UPDATE own_moves SET tried_at = ? WHERE site_id = ?').bind(now, siteId).run();
  // S3a review L7: the rows held for a live domain are left out above, so they are named here instead, each at most once
  // a day (`tried_at`, which nothing else writes for a held row), so the operator can see a hold that never ends.
  try {
    const held = (await env.kiln_cloud.prepare(
      `SELECT m.site_id FROM own_moves m JOIN sites s ON s.id = m.site_id LEFT JOIN hosting h ON h.site_id = m.site_id
       WHERE m.step = 'done' AND m.done_at IS NOT NULL AND m.down_at IS NULL AND s.move_state = 'done' AND (h.site_id IS NULL OR h.state = '${MOVED}')
         AND m.done_at <= ? AND COALESCE(m.tried_at, 0) <= ?
         AND EXISTS (SELECT 1 FROM domains d WHERE d.site_id = m.site_id AND d.state = '${LIVE_DOMAIN}')
       ORDER BY COALESCE(m.tried_at, 0), m.done_at LIMIT ?`)
      .bind(now - OVERLAP_MS, now - DAY_MS, SITES_A_RUN).all())?.results || [];
    for (const r of held) {
      console.warn(JSON.stringify({ evt: 'own_moved_domain_held', site: r.site_id }));
      await tried(r.site_id);
    }
  } catch { /* the job itself goes on: the held rows are named on a later run */ }
  // Kiln's own addresses are never a target either (review L4): a preview, another hosted site, kilncms.com.
  const refused = (href) => refusedAddress(href) || kilnAddress(env, href);
  for (const r of rows) {
    try {
      const phase = movedPhase({ doneAt: r.done_at, now, access: !!hasAccess(r, now) });
      if (phase === 'overlap') continue;
      if (!r.name) {
        // Nothing of Kiln's hosting is left for it: marked, so it is not read again.
        await env.kiln_cloud.prepare('UPDATE own_moves SET redirect_at = COALESCE(redirect_at, ?), down_at = ?, tried_at = ? WHERE site_id = ? AND down_at IS NULL').bind(now, now, now, r.site_id).run();
        continue;
      }
      if (phase === 'redirect' && r.redirect_at) continue;
      // Belt and braces for review M2: a domain that went live on Kiln since the rows were read is never redirected
      // or taken off. The row goes to the back of the line and is held until the domain has moved away.
      const domain = await domainRow(env, r.site_id);
      if (domain && domain.state === LIVE_DOMAIN) {
        await tried(r.site_id);
        console.warn(JSON.stringify({ evt: 'own_moved_domain_held', site: r.site_id }));
        continue;
      }
      if (phase === 'redirect') {
        const target = movedTarget(r.host_origin, refused);
        if (target) await redirectSite(env, { name: r.name, target, repo: r.moved_repo || '' });
        // An address that is no longer a safe target is never redirected to: the temporary address keeps its last
        // files until it comes down, and the editor there stopped answering with the overlap all the same.
        else console.warn(JSON.stringify({ evt: 'own_moved_no_target', site: r.site_id }));
        await env.kiln_cloud.prepare('UPDATE own_moves SET redirect_at = ?, tried_at = ? WHERE site_id = ? AND redirect_at IS NULL').bind(now, now, r.site_id).run();
        console.log(JSON.stringify({ evt: 'own_moved_redirect', site: r.site_id, redirected: !!target }));
        out.redirected++;
        continue;
      }
      // Down: a domain that was only waiting (its name servers never came to Kiln) first, while the Worker its names
      // are attached to is still there. `strict`: a detach that fails stops here and is tried again next run (review
      // L3). `removed: true`, so the site's address on record (its own host's now) is never set back.
      await domainComesDown(env, r.site_id, { reason: 'hosting_ended', removed: true, strict: true });
      await forgetPreviews(env, r.site_id, 'site_moved');
      await removeSite(env, r.name);
      await env.kiln_cloud.batch([
        env.kiln_cloud.prepare(`DELETE FROM hosting WHERE site_id = ? AND state = '${MOVED}'`).bind(r.site_id),
        env.kiln_cloud.prepare('UPDATE own_moves SET redirect_at = COALESCE(redirect_at, ?), down_at = ?, tried_at = ? WHERE site_id = ? AND down_at IS NULL').bind(now, now, now, r.site_id),
      ]);
      console.log(JSON.stringify({ evt: 'own_moved_down', site: r.site_id }));
      out.down++;
    } catch (e) {
      out.failed++;
      try { await tried(r.site_id); } catch { /* the log line below is what the operator goes on */ }
      console.warn(JSON.stringify({ evt: 'own_moved_failed', site: r.site_id, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
    }
  }
  return out;
}

// ─── The unfinished move (S3b, migration 0038) ──────────────────────────────────────────────────────────────────────
//
// A site we keep, paid at the Kiln Cloud price ($4.99), waits for its move to the person's own host (`move_state =
// 'waiting'`, cloud.js stripeSubscriptionChanged). Its copy stays up at its temporary address for WAIT_DAYS from the
// moment the service first saw it waiting (`move_waiting_at`). The automatic notes (auto-notes.js) remind on day 3 and
// day 10 and give notice on day 14; on day 21 the temporary address comes down. Nothing is deleted: the files stay in
// the repository Kiln keeps them in (and in the person's own repository if the copy ran), the zip download on the
// site's row works as before, and the move can be finished at any time. The subscription is never changed by itself:
// switching to Kiln Cloud + hosting (switchPlan below) puts the site back up.

/** Days from the moment a move was seen waiting: the two reminders, the notice, and the temporary address coming down. */
export const REMIND_DAYS = Object.freeze([3, 10]);
export const NOTICE_DAY = 14;
export const WAIT_DAYS = MOVE_WAIT_DAYS;
export const WAIT_MS = WAIT_DAYS * DAY_MS;
/** Review H1: the temporary address comes down only this long, or longer, after the day-14 notice went out. */
export const NOTICE_LEAD_DAYS = 7;
export const NOTICE_LEAD_MS = NOTICE_LEAD_DAYS * DAY_MS;
/** The hosting row's reason while it is parked (hosting.js hostingSentence). */
export const PARKED_REASON = 'move_unfinished';
const NOT_PARKABLE = `('removing', '${MOVED}', '${PARKED}', 'ended')`;

/** When the reminders, the notice and the take-down of a move seen waiting at `waitingAt` are due. */
export function waitingWindows(waitingAt) {
  const at = Number(waitingAt) || 0;
  return { remind: REMIND_DAYS.map(d => at + d * DAY_MS), notice: at + NOTICE_DAY * DAY_MS, downAt: at + WAIT_MS };
}

/**
 * The scheduled job's second part (index.js, with afterMoves). Reads nothing while OWN_HOST_MOVE is off, and only
 * sites whose move is waiting, of accounts the switch is on for. A waiting site with no moment yet gets one now. A
 * site 21 days on, with access, whose own domain is not live on Kiln (that would take the domain down with it: held,
 * as afterMoves holds one), comes down: previews, Worker, and the hosting row marked `parked`, which the sweep, the
 * push notices and publishing all leave alone (hosted.js). Safe to run twice: a parked row is not read again. One
 * site's failure is logged and never stops the others. Answers { started, parked, failed }; never throws.
 */
export async function unfinishedMoves(env, { hasAccess = () => true, now = Date.now(), limit = SITES_A_RUN } = {}) {
  const out = { started: 0, told: 0, parked: 0, failed: 0 };
  if (!env?.kiln_cloud || !hostingOn(env) || ownHostMoveMode(env) === 'off') return out;
  let rows = [];
  // Under "test" only the accounts marked mine on the customer card are read at all (as ownHostMoveFor): the job
  // neither reads nor writes a row of anyone else.
  const mineOnly = ownHostMoveMode(env) === 'test'
    ? " AND EXISTS (SELECT 1 FROM customer_card c WHERE c.account_id = s.account_id AND c.off_list = 'mine')" : '';
  try {
    // Something due: a clock to start, the notice (day 14), or the take-down (day 21, and 7 days after the notice went).
    // A site the job could not act on goes to the back of the line (`move_tried_at`), so it never holds up the others.
    rows = (await env.kiln_cloud.prepare(
      `SELECT s.id AS site_id, s.account_id, s.status, s.access_until, s.move_waiting_at, s.move_notice_at, s.own_host, s.name AS site_name, s.origin, h.name, h.state,
         h.reason AS hosting_reason, h.deployed_at, h.wanted_sha
       FROM sites s JOIN hosting h ON h.site_id = s.id
       WHERE s.move_state = 'waiting'${mineOnly} AND s.kept = 1 AND s.plan = 'cloud' AND h.state NOT IN ${NOT_PARKABLE}
         AND (s.move_waiting_at IS NULL OR (s.move_waiting_at <= ? AND ${ACCESS_SQL}
           AND NOT EXISTS (SELECT 1 FROM domains d WHERE d.site_id = s.id AND d.state = '${LIVE_DOMAIN}')
           AND (s.move_notice_at IS NULL OR (s.move_notice_at <= ? AND s.move_waiting_at <= ?))))
       ORDER BY COALESCE(s.move_tried_at, 0), COALESCE(s.move_waiting_at, 0), s.id LIMIT ?`)
      .bind(now - NOTICE_DAY * DAY_MS, now, now - NOTICE_LEAD_MS, now - WAIT_MS, Math.max(1, Math.min(SITES_A_RUN, Number(limit) || SITES_A_RUN))).all())?.results || [];
  } catch { return out; }   // migrations 0038 and 0039 have not reached this database: no move waits there
  const tried = (siteId) => env.kiln_cloud.prepare('UPDATE sites SET move_tried_at = ? WHERE id = ?').bind(now, siteId).run();
  for (const r of rows) {
    try {
      if (!(await ownHostMoveFor(env, r.account_id))) continue;   // taken off "mine" since the read: left as it is
      const waitingAt = Number(r.move_waiting_at) || 0;
      if (!waitingAt) {
        await env.kiln_cloud.prepare("UPDATE sites SET move_waiting_at = ? WHERE id = ? AND move_state = 'waiting' AND move_waiting_at IS NULL").bind(now, r.site_id).run();
        out.started++;
        continue;
      }
      if (now < waitingAt + NOTICE_DAY * DAY_MS || !hasAccess(r, now)) { await tried(r.site_id); continue; }
      // Read again right before anything goes out or comes down: a move that finished, or a domain that went live, since the read.
      const fresh = await env.kiln_cloud.prepare('SELECT move_state, move_notice_at FROM sites WHERE id = ?').bind(r.site_id).first();
      if (fresh?.move_state !== 'waiting') continue;
      const domain = await domainRow(env, r.site_id);
      if (domain && domain.state === LIVE_DOMAIN) { console.warn(JSON.stringify({ evt: 'own_waiting_domain_held', site: r.site_id })); await tried(r.site_id); continue; }
      const toldAt = Number(fresh.move_notice_at) || 0;
      if (!toldAt) {
        if (await moveNotice(env, r, { now, waitingAt })) out.told++;
        else await tried(r.site_id);
        continue;
      }
      // Review H1: the address comes down only 7 days or more after the notice went out, and never before day 21.
      if (now < waitingAt + WAIT_MS || now < toldAt + NOTICE_LEAD_MS) continue;
      // S3c (re-check RL1): the row is marked parked first, and only while the site still waits on the Kiln Cloud price, all
      // in one statement. A hosting-price notice or the price switch (endMoveWait) that lands after the read then finds
      // either nothing parked and nothing taken down (this write changes nothing, and the address stays up), or the row
      // parked, which it puts back for the sweep to publish. Only after the mark does the address come down.
      const marked = await env.kiln_cloud.batch([
        env.kiln_cloud.prepare(`UPDATE hosting SET state = '${PARKED}', reason = '${PARKED_REASON}', deployed_at = NULL, wanted_sha = NULL, updated_at = ? WHERE site_id = ? AND state NOT IN ${NOT_PARKABLE} AND EXISTS (SELECT 1 FROM sites WHERE id = ? AND move_state = 'waiting' AND plan = 'cloud')`).bind(now, r.site_id, r.site_id),
        env.kiln_cloud.prepare("UPDATE sites SET move_parked_at = ? WHERE id = ? AND move_state = 'waiting' AND plan = 'cloud'").bind(now, r.site_id),
      ]);
      if (!(Number(marked?.[0]?.meta?.changes ?? 1) > 0)) { console.warn(JSON.stringify({ evt: 'own_waiting_not_parked', site: r.site_id })); continue; }
      try {
        await forgetPreviews(env, r.site_id, 'hosting_ended');
        await removeSite(env, r.name);
      } catch (e) {
        // The address did not come down: the mark is taken back, so the next run tries again (a parked row is not read).
        // Only this run's own mark: a row endMoveWait has put back since is left as it is.
        await env.kiln_cloud.batch([
          env.kiln_cloud.prepare(`UPDATE hosting SET state = ?, reason = ?, deployed_at = ?, wanted_sha = ?, updated_at = ? WHERE site_id = ? AND state = '${PARKED}' AND reason = '${PARKED_REASON}' AND updated_at = ?`).bind(r.state, r.hosting_reason ?? null, r.deployed_at ?? null, r.wanted_sha ?? null, now, r.site_id, now),
          env.kiln_cloud.prepare('UPDATE sites SET move_parked_at = NULL WHERE id = ? AND move_parked_at = ?').bind(r.site_id, now),
        ]).catch(() => {});
        throw e;
      }
      await noteActivity(env, { site_id: r.site_id, kind: 'hosting_down', by: 'kiln', detail: { reason: PARKED_REASON } });
      console.log(JSON.stringify({ evt: 'own_waiting_parked', site: r.site_id }));
      out.parked++;
    } catch (e) {
      out.failed++;
      try { await tried(r.site_id); } catch { /* the log line below is what the operator goes on */ }
      console.warn(JSON.stringify({ evt: 'own_waiting_failed', site: r.site_id, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
    }
  }
  return out;
}

/**
 * Review H1: the day-14 notice is a service mail, as the trial-ending mails are (mail.js moveStopsMail, sent once by
 * sendOnce, with their footer and the postal address, and an activity line on the site). The notes' rules do not hold
 * it: not Ask, not the stop link, not a reply's pause, not the 48-hour rest. The day it names is the day the address
 * really comes down: day 21, or 7 days after the notice when it goes later than day 14. With no address on record it
 * cannot go, so the address never comes down by itself: the operator is told once for that wait. Answers whether the
 * notice is on record as sent.
 */
async function moveNotice(env, r, { now, waitingAt }) {
  const to = await accountAddress(env, r.account_id);
  if (!mailAddress(to)) {
    const mark = `ownwait-noaddress:${r.site_id}:${waitingAt}`;
    let told = null;
    try { told = await env.KILN?.get(mark); } catch { told = null; }
    if (!told) {
      await notifyOwner(env, 'Kiln: an unfinished move cannot be given notice', [
        'A site paid at the Kiln Cloud price has not finished its move to its own host, and its account has no email address on record, so the notice that its temporary address stops cannot be sent.',
        'Its temporary address stays up until you write to them some other way, or until the move is finished or the plan changes.',
        '', `Site: ${r.site_id}`]);
      try { await env.KILN?.put(mark, String(now), { expirationTtl: 60 * 86400 }); } catch { /* at worst the operator hears twice */ }
    }
    console.warn(JSON.stringify({ evt: 'own_waiting_no_address', site: r.site_id }));
    return false;
  }
  let m = null;
  try { m = await env.kiln_cloud.prepare('SELECT step, repo, copy_commit FROM own_moves WHERE site_id = ?').bind(r.site_id).first(); } catch { m = null; }
  const facts = moveNoteFacts({ own_host: r.own_host, move_state: 'waiting', move_waiting_at: waitingAt }, m);
  let first = null;
  try { first = firstName((await env.kiln_cloud.prepare('SELECT name FROM accounts WHERE id = ?').bind(r.account_id).first())?.name) || null; } catch { first = null; }
  // S3c (re-check RL2): a subscription set to end (cancelled, still paid up) cannot switch plans (PLAN_SAID.ending), so its notice says to resume the subscription first.
  const mail = moveStopsMail({ origin: r.origin, site: r.site_name || null, stopsAt: Math.max(waitingAt + WAIT_MS, now + NOTICE_LEAD_MS), filesMoved: facts.files_moved, repo: facts.repo, ending: r.status === 'canceled',
    dashboard: env.CLOUD_DASHBOARD || 'https://app.kilncms.com', operator: operatorName(env) || null, first, timeZone: operatorTimeZone(env) });
  // Keyed by the wait, so a later wait (switched to hosting and back) gets its own notice.
  const sent = await sendOnce(env, `move-stops:${r.site_id}:${waitingAt}`, to, mail, { site_id: r.site_id });
  if (!sent.ok && sent.reason !== 'already sent') { console.warn(JSON.stringify({ evt: 'own_waiting_notice_not_sent', site: r.site_id, reason: sent.reason || null })); return false; }
  await env.kiln_cloud.prepare("UPDATE sites SET move_notice_at = ? WHERE id = ? AND move_state = 'waiting' AND move_notice_at IS NULL").bind(now, r.site_id).run();
  console.log(JSON.stringify({ evt: 'own_waiting_told', site: r.site_id }));
  return true;
}

/**
 * The end of a wait (review H2): the site's plan became Kiln Cloud + hosting, by the price switch or by any other path
 * Stripe's notice reports (subscribing again at the hosting price, a price changed in Stripe). The move stops waiting,
 * its clocks are cleared, and a temporary address that came down is marked `failed`, which the five-minute sweep
 * publishes again from the files we keep (`ended` instead, for switchPlan, which publishes at once). Only a site whose
 * move waits is touched. Answers whether its address had come down.
 *
 * When the wait began, when its notice went, and when it ended (`move_tried_at`) stay on the row of a site that waits no
 * more: a later wait goes on from there (waitFrom).
 */
export async function endMoveWait(env, siteId, { now = Date.now(), parkedTo = 'failed' } = {}) {
  const parked = (await hostingRow(env, siteId).catch(() => null))?.state === PARKED;
  const res = await env.kiln_cloud.batch([
    env.kiln_cloud.prepare("UPDATE sites SET move_state = NULL, chosen_plan = 'hosting', move_parked_at = NULL, move_tried_at = ? WHERE id = ? AND kept = 1 AND move_state = 'waiting'").bind(now, siteId),
    env.kiln_cloud.prepare(`UPDATE hosting SET state = ?, reason = NULL, updated_at = ? WHERE site_id = ? AND state = '${PARKED}' AND EXISTS (SELECT 1 FROM sites WHERE id = ? AND move_state IS NULL AND chosen_plan = 'hosting')`).bind(parkedTo, now, siteId, siteId),
  ]);
  return parked && Number(res?.[1]?.meta?.changes ?? 1) > 0;
}

/**
 * Where a wait that begins at `now` starts to count: { waitingAt, noticeAt }, both null for a site that never waited. The
 * WAIT_DAYS are given once: a site that went up to our hosting and comes down again goes on from the day its last wait
 * had reached, and each day it was on our hosting in between gives one back. Up and straight down again gives nothing.
 */
export function waitFrom(site, now) {
  const ended = Number(site?.move_tried_at) || 0;
  const counted = (since, most) => (Number(since) > 0 && ended >= Number(since) ? Math.min(ended - Number(since), most) - Math.max(0, now - ended) : 0);
  const waited = counted(site?.move_waiting_at, WAIT_MS), told = counted(site?.move_notice_at, NOTICE_LEAD_MS);
  return waited > 0 ? { waitingAt: now - waited, noticeAt: told > 0 ? now - told : null } : { waitingAt: null, noticeAt: null };
}
/** When the address of a wait that starts at `now` comes down: day 21, and 7 days after the notice, which goes on day 14 or now. */
function waitStops({ waitingAt, noticeAt }, now) {
  if (!waitingAt) return now + WAIT_MS;
  return Math.max(now, waitingAt + WAIT_MS, (noticeAt || Math.max(now, waitingAt + NOTICE_DAY * DAY_MS)) + NOTICE_LEAD_MS);
}
/** The last wait of a site that does not wait now. A database without its columns (0038, 0039) has none. */
async function lastWait(env, siteId) {
  try { return await env.kiln_cloud.prepare('SELECT move_waiting_at, move_notice_at, move_tried_at FROM sites WHERE id = ?').bind(siteId).first() || null; }
  catch (e) { if (/no such column/i.test(String(e?.message || e))) return null; throw e; }
}
/**
 * The statement that starts the wait of a site we keep, paid at the Kiln Cloud price: the change below and Stripe's
 * notice (cloud.js) both run it, and whichever comes second changes nothing.
 */
export async function moveWaits(env, siteId, now = Date.now()) {
  const last = await lastWait(env, siteId), w = waitFrom(last, now);
  const clocks = last ? ', move_waiting_at = ?, move_notice_at = ?, move_parked_at = NULL, move_tried_at = NULL' : '';
  return env.kiln_cloud.prepare(`UPDATE sites SET move_state = 'waiting', chosen_plan = 'cloud'${clocks} WHERE id = ? AND kept = 1 AND move_state IS NULL`)
    .bind(...(last ? [w.waitingAt, w.noticeAt] : []), siteId);
}

// ─── Change plan: the price switch on a running subscription (S3b, and Change plan in the dashboard) ────────────────
//
// Between Kiln Cloud ($4.99) and Kiln Cloud + hosting ($14.99), by the period the site is paid by now. Four ways:
//
//   put_up    the files are in the person's own repository, their own host shows the site → our hosting. The site goes
//             up at an address of ours; its own host and its address are left alone, so it is never offline.
//   wait_ends a site we keep whose move to its own host waits → our hosting. The wait ends, and an address that came
//             down goes back up.
//   move      a site we keep on our hosting → Kiln Cloud. Its move to its own host starts to wait (own-move.js); the
//             address stays up for WAIT_DAYS, with the reminders and the notice above.
//   own_host  the files are in the person's own repository, on our hosting → Kiln Cloud. Only once their own host is seen
//             to show this very site; then it is a moved site, with the overlap and the redirect of the top of this file.
//
// The money first, then the row. Stripe refusing, or a card declined, changes nothing anywhere. Once Stripe has made the
// change the row is written at once; if that fails, Stripe's notice (stripeSubscriptionChanged) writes the same plan
// when it comes, and Stripe sends it again until it is taken. The notice writes the plan and starts or ends a wait; what
// else put_up and own_host write is left to the operator, who is told what (leftToWrite). Nothing here takes a site down
// or deletes a file.
//
// A site with pages for its members only does not leave our hosting (membersAreaIn): the sign-in in front of them is ours.

/** The words a refusal of POST /cloud/sites/plan carries. */
export const PLAN_SAID = Object.freeze({
  not_found: 'That site is not one of yours.',
  bad_plan: 'Please choose Kiln Cloud or Kiln Cloud + hosting.',
  not_subscribed: 'This site has no subscription to change. Please press Subscribe on the site\'s page instead.',
  ending: 'This subscription is cancelled and runs to the end of the time you have paid for. Please resume it under Manage billing first, then change the plan here.',
  past_due: 'The last payment for this site did not go through. Please pay with a new card first, then change the plan here.',
  same: 'The site is on that plan already. Nothing was changed.',
  catching_up: 'Stripe has this change already, and this page has not caught up yet. Please load it again in a minute.',
  no_price: 'That plan is not sold by the year here, so nothing was changed. Please write to hello@kilncms.com and we will change it for you.',
  github_host: 'On Kiln Cloud your own host publishes the site, and it needs to be one that publishes from GitHub. Please choose your host.',
  needs_address: 'We host this site now, so on Kiln Cloud it needs a host of its own first. Please connect its GitHub repository to your host, then give us the address your host shows for the site.',
  not_yet_there: 'We looked at that address and the site is not there yet. Please check that your host publishes this site\'s GitHub repository, then try again.',
  other_site: 'That address shows a site made with Kiln, but not this one. Please check the address, and that your host publishes this site\'s GitHub repository.',
  has_new_domain: 'This site\'s yearly plan came with a domain name that we registered for you, so its plan cannot be changed here. Please write to hello@kilncms.com and we will sort it out with you.',
  billing_try_again: 'We could not reach Stripe just now. Nothing was changed. Please try again in a minute.',
  // The subscription is paid by the card it was bought with; one that is only added in Stripe's pages is not used for it (seen in Stripe's sandbox).
  charge_failed: 'The payment for the change did not go through, so nothing was charged and the plan was not changed. To pay with another card, press Manage billing, open the plan under Overview, press Change payment method, choose the card and press Save: a card that is only added there is not used.',
  needs_bank: 'Your bank asks you to confirm this payment, and that step cannot be done here. Nothing was charged and the plan was not changed. Please write to hello@kilncms.com and we will find another way with you.',
  check_try_again: 'We could not check your site just now. Nothing was changed. Please try again in a minute.',
  look_again: 'The figures you saw are from a while ago. Please look at the new ones first.',
  not_known: 'We asked Stripe for the change and do not know yet whether it was made. Please load this page again in a few minutes: it shows the plan the site is on. You are not charged twice for the same change.',
  address_taken: 'Another site already has the address our hosting would give this one. Please write to hello@kilncms.com and we will sort it out.',
  refused: 'Stripe did not accept the change, so nothing was changed. Please write to hello@kilncms.com and we will sort it out.',
});
const planRefused = (code, status, extra = {}) => ({ status, body: { error: PLAN_SAID[code] || MOVE_SAID[code], code, ...extra } });
/** What Stripe's own answers mean for the person. */
const STRIPE_SAID = Object.freeze({ billing_unreachable: ['billing_try_again', 503], charge_failed: ['charge_failed', 402], needs_bank: ['needs_bank', 402], not_known: ['not_known', 503], ending: ['ending', 409], past_due: ['past_due', 409], look_again: ['look_again', 409], not_running: ['not_subscribed', 409] });
const stripeRefused = (state) => planRefused(...(STRIPE_SAID[state] || ['refused', 502]));
/** How long a preview's figures may be used for the change. */
export const PREVIEW_MS = 30 * 60 * 1000;
const PLAN_NAMES = Object.freeze({ cloud: 'Kiln Cloud', managed: 'Kiln Cloud + hosting' });
const bare = (address) => String(address || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
/** An amount in the currency Stripe charges it in (somebody abroad may pay in their own). */
export function moneyWords(cents, currency = 'usd') {
  const code = String(currency || 'usd').toUpperCase();
  try {
    const f = new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
    return f.format(Number(cents) / 10 ** f.resolvedOptions().maximumFractionDigits);
  } catch { return `${(Number(cents) / 100).toFixed(2)} ${code}`; }
}

/** The name of a domain that came with the site's yearly plan (register.js), or null. A database without the table has none. */
async function newDomainOf(env, siteId) {
  try { return (await env.kiln_cloud.prepare("SELECT name FROM registrations WHERE site_id = ? AND state NOT IN ('failed', 'ran_out') LIMIT 1").bind(siteId).first())?.name || null; }
  catch (e) { if (/no such table/i.test(String(e?.message || e))) return null; throw e; }
}

/** Everything settled before Stripe is asked for anything: { refused } or { site, sub, want, period, price, way, host, to, temp }. */
async function planChange(env, { accountId, siteId, plan, host = null, address = null, appToken = null, now }) {
  const no = (...a) => ({ refused: planRefused(...a) });
  const want = plan === 'managed' || plan === 'hosting' ? 'managed' : plan === 'cloud' ? 'cloud' : null;
  if (!want) return no('bad_plan', 400);
  let site = null;
  if (typeof siteId === 'string' && siteId && siteId.length <= 120) {
    try { site = await env.kiln_cloud.prepare(`SELECT id, account_id, repo, origin, name, plan, status, access_until, kept, own_host, move_state, billing_period, ${await subscriptionSql(env)} AS subscription_id FROM sites WHERE id = ? AND account_id = ?`).bind(siteId, String(accountId)).first() || null; }
    catch { site = null; }
  }
  if (!site) return no('not_found', 404);
  const sub = subscriptionOf(site);
  if (billingProvider(env) !== 'stripe' || !sub) return no('not_subscribed', 409);
  if (site.status === 'canceled' && Number(site.access_until) > now) return no('ending', 409);
  if (site.status === 'past_due') return no('past_due', 409);
  if (!['active', 'trialing'].includes(site.status)) return no('not_subscribed', 409);
  if (site.plan === want) return no('same', 409);
  const kept = Number(site.kept) === 1;
  const way = want === 'managed' ? (kept ? 'wait_ends' : 'put_up') : kept ? 'move' : 'own_host';
  const period = site.billing_period === 'year' ? 'year' : 'month';
  if (period === 'year' && !(want === 'managed' ? stripeYearlyOn(env) : stripeCloudYearlyOn(env))) return no('no_price', 409);
  const price = stripePrice(env, want, period);
  if (!price) return no('no_price', 409);
  const out = { site, sub, want, period, price, way, host: null, to: null, temp: null };
  if (want === 'cloud') {
    // Review M3: not while a domain of the site is on Kiln (it would stop showing the site), in the move's words.
    let d = null, came = null;
    try { d = await domainOnKilnRow(env, site.id); came = await newDomainOf(env, site.id); } catch { return no('check_try_again', 503); }
    const named = ownHostNamed(host) || site.own_host;
    if (came) return no('has_new_domain', 409, { domain: came });
    if (d) return { refused: { status: 409, body: d.state === 'live' ? { error: domainOnKiln(d.name, named), code: 'has_domain', domain: d.name } : { error: domainWaiting(d.name), code: 'domain_waiting', domain: d.name } } };
    // Pages for members only are private on our hosting and nowhere else. Not known is not no.
    const token = await filesToken(appToken, site.repo);
    const area = token ? await membersAreaIn({ token, repo: site.repo }) : 'unknown';
    if (area === 'yes') return no('members_area', 409);
    if (area !== 'no') return !token && !kept ? { refused: { status: 409, body: { error: hostingSentence('no_access'), code: 'no_access' } } } : no('check_try_again', 503);
  }
  if (way === 'move') {
    out.host = ownHostNamed(host) || site.own_host;
    if (!publishesFromGitHub(out.host)) return no('github_host', 409);
  }
  if (way === 'own_host') {
    // Their own host is the one given, or the address on record when that is not ours (a site that came to our hosting
    // from a host of its own, and still has it).
    let ours = false;
    try { const h = await hostingRow(env, site.id); ours = !!(h && h.url && bare(h.url) === bare(site.origin)) || kilnAddress(env, site.origin); } catch { return no('check_try_again', 503); }
    const typed = typeof address === 'string' && address.trim() ? address : null;
    if (!typed && ours) return no('needs_address', 409, { repo: site.repo });
    const to = await ownHostAddress(env, { siteId: site.id, repo: site.repo }, typed || site.origin).catch(() => null);
    if (!to) return no('check_try_again', 503);
    if (to.code) return { refused: { status: 409, body: { error: to.error, code: to.code, repo: site.repo } } };
    const seen = await hostServes(to.where, site.repo).catch(() => 'not_yet');
    if (seen !== 'yes') return no(seen === 'other' ? 'other_site' : 'not_yet_there', 409, { repo: site.repo, address: to.where });
    out.to = to;
  }
  if (way === 'put_up') {
    // Nothing is charged for a site we could not put up: our hosting is on, its address is free, our app reaches the files.
    try { out.temp = await addressWithUs(env, site); } catch { return no('check_try_again', 503); }
    if (!out.temp) return { refused: { status: 503, body: { error: hostingSentence('not_set_up'), code: 'not_set_up' } } };
    let other = null;
    try { other = await env.kiln_cloud.prepare('SELECT id FROM sites WHERE origin = ? AND id <> ?').bind(out.temp, site.id).first(); } catch { return no('check_try_again', 503); }
    if (other) return no('address_taken', 409);
    if (!(await filesToken(appToken, site.repo))) return { refused: { status: 409, body: { error: hostingSentence('no_access'), code: 'no_access' } } };
  }
  return out;
}
/** Our app's key to a repository, or null when it cannot reach it. */
async function filesToken(appToken, repo) {
  try { return typeof appToken === 'function' ? await appToken(repo) || null : null; } catch { return null; }
}
/** The address of ours a site goes up at: the one it has (a moved site keeps the name it had with us), or the one it would get. Null when we host nothing. */
async function addressWithUs(env, site) {
  if (!hostingOn(env)) return null;
  const h = await hostingRow(env, site.id);
  return (h && h.url) || siteAddress(env, siteName(env, { repo: site.repo, id: site.id }));
}
const ownHostNamed = (host) => (typeof host === 'string' && host ? host : null);

/** The days a site we keep stays up at our address while it is moved, in a sentence: counted on from a wait it had before. */
async function waitSaid(env, site, now) {
  const w = waitFrom(await lastWait(env, site.id).catch(() => null), now), at = bare(site.origin);
  if (!w.waitingAt) return `The site stays up at ${at} for ${WAIT_DAYS} days while you do that. After that the address stops showing it until the move is finished. We write to you before that, and the files stay with us.`;
  const stops = waitStops(w, now);
  if (stops - now < DAY_MS) return `The ${WAIT_DAYS} days we keep the site up for a move were used before, so ${at} stops showing it within a day, until the move is finished. The files stay with us.`;
  return `The site stays up at ${at} until ${dateWords(stops, operatorTimeZone(env))} while you do that, because some of the ${WAIT_DAYS} days for a move were used before. After that the address stops showing it until the move is finished. The files stay with us.`;
}

/** What changes for the site, in sentences, for each way. */
async function changesFor(env, c, now) {
  const { site, way, to, temp, host } = c;
  if (way === 'put_up') return [
    `We put ${site.repo} up on our hosting, at ${bare(temp)}. Each change you publish in Kiln goes there as well.`,
    `${bare(site.origin)} and your own host are not changed. When you are ready, you can connect your own domain to our hosting under Domain & hosting.`,
    `To host it we may commit what is missing to ${site.repo}, as we do for every site we host: Kiln's files, a line saying which character set a page is written in, and the marks for the text you can edit.`,
  ];
  if (way === 'wait_ends') {
    const down = (await hostingRow(env, site.id).catch(() => null))?.state === PARKED;
    return [down ? `We host the site again, and ${bare(site.origin)} goes back up.` : `We go on hosting the site at ${bare(site.origin)}, and that address no longer stops.`,
      'We keep the site\'s files. The move to your own host ends, and nothing we copied into your GitHub is deleted.'];
  }
  if (way === 'move') return [
    `${host === 'other_github' ? 'Your own host' : ownHostName(host)} publishes the site. We move its files into your GitHub account and you connect your host to them. The steps are on the site's page after the change.`,
    await waitSaid(env, site, now),
  ];
  const h = await hostingRow(env, site.id).catch(() => null);
  return [
    `Your own host publishes the site from ${site.repo}, at ${bare(to.where)}. We looked, and it shows the site now.`,
    ...(h && h.url ? [`We stop publishing it. ${bare(h.url)} keeps showing the site as it is now for ${MOVE_OVERLAP_DAYS} days, then sends visitors to ${bare(to.where)} for ${Math.round(REDIRECT_MS / DAY_MS)} days, then comes down.`] : []),
  ];
}

/** Stripe charges no less than $0.50: it takes nothing for a smaller bill and adds it to the next one. */
const tooSmall = (seen) => seen.currency === 'usd' && !!seen.charge && seen.charge.cents > 0 && seen.charge.cents < 50;

/** The money in one or two sentences, from Stripe's own figures. A charge always has one (previewPlan); a credit without one is said with no guess. */
function moneySaid({ want, seen, price, period, timeZone }) {
  // Tax comes on top of our prices, where there is any.
  const every = price ? `${moneyWords(price.cents)} a ${period}, plus any tax` : null, day = seen.renews ? dateWords(seen.renews, timeZone) : null, name = PLAN_NAMES[want];
  const then = every && day ? ` From ${day} it is ${every}.` : '';
  const left = seen.waiting ? ` Your credit of ${moneyWords(seen.waiting.cents, seen.currency)} from the last change stays, and comes off your next payments.` : '';
  if (seen.trialing) return `Nothing is charged today.${every && day ? ` Your first payment is on ${day}, and it is ${every}.` : ''}`;
  if (want === 'managed') {
    if (tooSmall(seen)) return `Nothing is charged today. ${moneyWords(seen.charge.cents, seen.currency)} for ${name}${day ? ` until ${day}` : ' for the days left'} is too little to charge by itself, so it is added to your next payment.${then}${left}`;
    return seen.charge.cents > 0 ? `We charge ${moneyWords(seen.charge.cents, seen.currency)} to your card when you press the button${seen.paysIn ? `, in ${seen.paysIn.toUpperCase()} at the exchange rate of the day` : ''}. That is ${name}${day ? ` until ${day}` : ''}, less what you have already paid for those days.${then}${left}` : `Nothing is charged today.${then}${left}`;
  }
  // The credit can be more than one payment, so the new price is not promised for a day.
  const later = every ? ` Once the credit is used up, it is ${every}.` : '';
  if (!seen.credit) return `Nothing is charged today. What you have already paid for the days left is a credit: it comes off your next payments, and is not paid back to your card.${later}`;
  const next = seen.next ? ` The next one is ${moneyWords(seen.next.cents, seen.currency)} on ${dateWords(seen.next.on, timeZone)}.` : '';
  return `Nothing is charged today. ${moneyWords(seen.credit.cents, seen.currency)} that you have paid for the days left comes off your next payments, and is not paid back to your card.${next}${later}`;
}

/**
 * POST /cloud/sites/plan {site, plan, preview: true} (cloud.js): what the change would do and cost. Changes nothing,
 * here or at Stripe. Answers { ok, preview: { from, to, period, at, today, credit, next, renews, say, changes } }, with
 * `today` { cents, currency, text }, or a refusal { error, code }: also when something is to be charged and Stripe gave no
 * figure for it, so nobody presses without having seen it. `prices` is what this service sells (knownPrices).
 */
export async function previewPlan(env, { accountId, siteId, plan, host = null, address = null, appToken = null, prices = [], now = Date.now() } = {}) {
  const c = await planChange(env, { accountId, siteId, plan, host, address, appToken, now });
  if (c.refused) return c.refused;
  const at = Math.floor(now / 1000) * 1000;
  const seen = await stripePreviewChange(env, c.sub, c.price, { up: c.want === 'managed', at });
  if (!seen.ok) return stripeRefused(seen.state);
  if (seen.state === 'same') return planRefused('catching_up', 409);
  if (c.want === 'managed' && !seen.trialing && !seen.charge) {
    console.warn(JSON.stringify({ evt: 'plan_preview_no_figure', site: c.site.id }));
    return planRefused('billing_try_again', 503);
  }
  const money = (cents) => ({ cents, currency: seen.currency, text: moneyWords(cents, seen.currency) });
  const price = sitePrice(prices, c.want, c.period);
  const today = money(seen.trialing || c.want === 'cloud' || tooSmall(seen) ? 0 : seen.charge.cents);
  return { status: 200, body: { ok: true, preview: {
    from: { plan: c.site.plan, name: PLAN_NAMES[c.site.plan] || null, price: sitePrice(prices, c.site.plan, c.period) },
    to: { plan: c.want, name: PLAN_NAMES[c.want], price },
    period: c.period, at, today, credit: seen.credit ? money(seen.credit.cents) : null, next: seen.next ? { ...money(seen.next.cents), on: seen.next.on } : null, renews: seen.renews,
    say: moneySaid({ want: c.want, seen, price, period: c.period, timeZone: operatorTimeZone(env) }), changes: await changesFor(env, c, now),
    ...(c.host ? { host: c.host } : {}), ...(c.to ? { address: c.to.where } : {}),
  } } };
}

/** The row after Stripe made the change, one batch: the plan, and what the way asks for. */
async function recordPlan(env, c, now) {
  const db = env.kiln_cloud, id = c.site.id, on = 'WHERE id = ? AND account_id = ?', mine = [id, c.site.account_id];
  if (c.way === 'wait_ends') return db.prepare(`UPDATE sites SET plan = 'managed' ${on}`).bind(...mine).run();
  // A site back from its own host: no longer a moved one, and its address of ours is put up anew.
  if (c.way === 'put_up') return db.batch([
    db.prepare(`UPDATE hosting SET state = 'ended', reason = NULL, deployed_at = NULL, updated_at = ? WHERE site_id = ? AND state = '${MOVED}'`).bind(now, id),
    db.prepare(`UPDATE sites SET plan = 'managed', move_state = NULL ${on} AND kept = 0`).bind(...mine)]);
  if (c.way === 'move') return db.batch([await moveWaits(env, id, now), db.prepare(`UPDATE sites SET plan = 'cloud', chosen_plan = 'cloud', own_host = ? ${on} AND kept = 1`).bind(c.host, ...mine)]);
  return db.batch([
    db.prepare(`UPDATE sites SET plan = 'cloud', origin = ?, move_state = 'done' ${on} AND kept = 0`).bind(c.to.origin, ...mine),
    db.prepare(`UPDATE hosting SET state = '${MOVED}', reason = NULL, wanted_sha = NULL, updated_at = ? WHERE site_id = ? AND state <> 'removing'`).bind(now, id),   // 'ended' too: a site that came back and never went up again still has its old copy there, and only a moved row is taken down
    db.prepare(`INSERT INTO own_moves (site_id, account_id, step, repo, host_origin, seen_at, started_at, updated_at, done_at) VALUES (?, ?, 'done', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(site_id) DO UPDATE SET step = 'done', stop = NULL, files_done = 0, files_all = 0, repo = excluded.repo, host_origin = excluded.host_origin, seen_at = excluded.seen_at, updated_at = excluded.updated_at, done_at = excluded.done_at, redirect_at = NULL, down_at = NULL, tried_at = NULL`)
      .bind(id, c.site.account_id, c.site.repo, c.to.where, now, now, now, now)]);
}

/**
 * POST /cloud/sites/plan {site, plan, at?, host?, address?} (cloud.js; the signed-in owner, only while OWN_HOST_MOVE is on
 * for the account): the change itself. Up is charged now (Stripe invoices the days left at once, and makes the change only
 * when that charge goes through); down is a credit on the next invoices; in a trial nothing is charged either way (review
 * M4). `at` is the preview's, so what is charged is what was shown: without one nothing is charged and the answer is
 * `look_again`. `putUp(site)` puts a site up on our hosting (cloud.js putOnHosting). Answers { status, body: { ok, plan,
 * period, back_up, stripe, recorded, charged?, hosting? } }, with `charged` { cents, currency, text } as Stripe's invoice has it.
 */
export async function switchPlan(env, { accountId, siteId, plan, host = null, address = null, at = null, installationToken = null, putUp = null, now = Date.now() } = {}) {
  const from = at === null || at === undefined ? null : Number(at);
  if (from !== null && !(Number.isFinite(from) && from <= now + 60000 && from > now - PREVIEW_MS)) return planRefused('look_again', 409);
  const appToken = typeof installationToken === 'function' ? (repo) => installationToken(env, repo) : null;
  const c = await planChange(env, { accountId, siteId, plan, host, address, appToken, now });
  if (c.refused) return c.refused;
  const { site, sub, want, period } = c;
  const changed = await stripeChangePrice(env, sub, c.price, want, { chargeNow: want === 'managed', at: from });
  if (!changed.ok) {
    console.warn(JSON.stringify({ evt: 'plan_switch_refused', site: site.id, state: changed.state }));
    // The same press sent twice at once: the first one is being made, and tells the operator itself if it has to.
    if (changed.state === 'not_known' && !changed.running) await tellOperator(env, c, 'Kiln: a plan change with no answer from Stripe', [
      `Stripe was asked to change the plan from ${PLAN_NAMES[site.plan] || site.plan} to ${PLAN_NAMES[want]}, and we do not know whether it did.`,
      'Please look at the subscription in Stripe in a few minutes. If it still has the old price, nothing was changed and nothing is left to do.', 'If it has the new price:', ...leftToWrite(c)]);
    return stripeRefused(changed.state);
  }
  // From here the money is settled, so nothing below may answer that nothing was changed.
  let recorded = true;
  try {
    // A move that finished while Stripe was asked made this site one with its own repository: read again, never assumed.
    if (c.way === 'wait_ends') {
      const fresh = await env.kiln_cloud.prepare('SELECT kept, repo, origin, move_state FROM sites WHERE id = ?').bind(site.id).first();
      if (fresh && Number(fresh.kept) !== 1) { Object.assign(site, fresh); c.way = 'put_up'; c.temp = await addressWithUs(env, site).catch(() => null); }
    }
    await recordPlan(env, c, now);
  } catch (e) {
    recorded = false;
    console.warn(JSON.stringify({ evt: 'plan_switch_not_recorded', site: site.id, detail: String(e?.message || e).slice(0, 200) }));
  }
  let backUp = false, hosting = null;
  if (recorded && c.way === 'wait_ends' && site.move_state === 'waiting') {
    try {
      const parked = await endMoveWait(env, site.id, { now, parkedTo: 'ended' });
      if (parked) {
        let token = null;
        try { token = appToken ? await appToken(site.repo) : null; } catch { token = null; }
        const out = token ? await publishSite(env, { site: { ...site, plan: 'managed' }, token }) : null;
        backUp = out?.state === 'live';
        // No token, or the publish did not go through: marked failed, so the five-minute sweep tries it again.
        if (!backUp) await env.kiln_cloud.prepare("UPDATE hosting SET state = 'failed', updated_at = ? WHERE site_id = ? AND state = 'ended'").bind(now, site.id).run().catch(() => {});
      }
    } catch (e) { console.warn(JSON.stringify({ evt: 'move_wait_not_ended', site: site.id, detail: String(e?.message || e).slice(0, 160) })); }   // Stripe's notice ends it
  }
  if (recorded && c.way === 'put_up') {
    let put = null;
    try { put = typeof putUp === 'function' ? await putUp({ id: site.id, repo: site.repo, origin: site.origin, plan: 'managed', status: site.status, access_until: site.access_until }) : null; } catch { put = null; }
    backUp = put?.status === 200 && put.body?.ok === true;
    // Not up yet: its own host still shows the site, and the site's page says why and has the button to put it up.
    hosting = { up: backUp, address: put?.body?.hosting?.url || c.temp || null, ...(backUp ? {} : { error: put?.body?.error || null }) };
  }
  await tellOperator(env, c, `Kiln: a plan was changed to ${PLAN_NAMES[want]}`, [
    `From ${PLAN_NAMES[site.plan] || site.plan} to ${PLAN_NAMES[want]}, paid by the ${period}.`,
    ...(recorded ? [] : ['Stripe made the change and the site\'s row could not be written.', ...leftToWrite(c)]),
    ...(hosting && !hosting.up ? [`It is not up on our hosting yet: ${hosting.error || 'no answer'}`] : [])]);
  const charged = changed.paid ? { ...changed.paid, text: moneyWords(changed.paid.cents, changed.paid.currency) } : null;
  return { status: 200, body: { ok: true, plan: want, period, back_up: backUp, stripe: changed.state, recorded, ...(charged ? { charged } : {}), ...(hosting ? { hosting } : {}) } };
}
/**
 * For the operator, when Stripe has the new price and our row was not written by the change: what Stripe's notice writes
 * by itself, and what is left to do by hand. The notice writes the plan and starts or ends a wait, and nothing else.
 */
function leftToWrite(c) {
  const { way, site } = c, button = 'Put it on Kiln\'s hosting';
  if (way === 'wait_ends') return ['Stripe\'s notice writes the plan, ends the wait and puts the address back up. Nothing is left to do but to look at the site in a few minutes.'];
  if (way === 'move') return ['Stripe\'s notice writes the plan and marks the move as waiting. It does not write the host they chose.', `What to do: if own_host on the site's row is not ${c.host}, please write it there. Without it the move does not start.`];
  if (way === 'put_up') return site.move_state === 'done'
    ? ['Stripe\'s notice writes the plan and nothing else. The site would then pay for our hosting and still count as moved away: the button to host it does nothing, and its address with us comes down 37 days after it moved.',
      `What to do: in the database, set move_state to NULL on the site's row in sites, and state to 'ended' on its row in hosting. Then ask them to press ${button} on the site's page.`]
    : ['Stripe\'s notice writes the plan and nothing else. The site would then pay for our hosting and not be on it.', `What to do: when the site's row says managed, ask them to press ${button} on the site's page.`];
  return ['Stripe\'s notice writes the plan and nothing else. The site would then stay on our hosting for good at the Kiln Cloud price.',
    `What to do: in the database, set origin to ${c.to.origin} and move_state to 'done' on the site's row in sites, and state to '${MOVED}' on its row in hosting. Then add its row to own_moves: step 'done', repo ${site.repo}, host_origin ${c.to.where}, and done_at the moment you do it.`];
}
async function tellOperator(env, c, subject, lines) {
  try { await notifyOwner(env, subject, [...lines, `Site: ${c.site.repo || c.site.id} (${c.site.origin || 'origin unknown'})`]); } catch { /* the change stands either way */ }
}

// ─── The admin's count (S3b): moved, then cancelled within 35 days ──────────────────────────────────────────────────

export const CANCELLED_WITHIN_DAYS = 35;
/**
 * Of the sites that moved to their own host, how many had their subscription set to end, or ended, within 35 days of
 * the move: { label, moved, cancelled }. Accounts in `leftOff` (the operator's list, as Insights counts) are not
 * counted. Null on a database without the move's table.
 */
export async function movedThenCancelled(env, { leftOff = new Set() } = {}) {
  try {
    const rows = (await env.kiln_cloud.prepare(
      `SELECT m.site_id, m.account_id, m.done_at,
         (SELECT MIN(a.at) FROM activity a WHERE a.site_id = m.site_id AND a.kind IN ('subscription_ending', 'subscription_ended') AND a.at >= m.done_at) AS left_at
       FROM own_moves m WHERE m.step = 'done' AND m.done_at IS NOT NULL`).all())?.results || [];
    const counted = rows.filter(r => !leftOff.has(r.account_id));
    const cancelled = counted.filter(r => Number(r.left_at) > 0 && Number(r.left_at) - Number(r.done_at) <= CANCELLED_WITHIN_DAYS * DAY_MS).length;
    return { label: `Moved, then cancelled within ${CANCELLED_WITHIN_DAYS} days`, moved: counted.length, cancelled };
  } catch { return null; }
}
