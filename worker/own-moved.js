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
import { hostingOn, redirectSite, removeSite, movedTarget, kilnAddress } from './hosting.js';
import { domainComesDown, forgetPreviews, MOVED_OVERLAP_MS, PARKED, hostingRow, publishSite } from './hosted.js';
import { domainRow } from './domain.js';
import { refusedAddress } from './sitecheck.js';
import { ownHostMoveMode, ownHostMoveFor } from './engage.js';
import { noteActivity } from './activity.js';
import { billingProvider, subscriptionOf, subscriptionSql, stripePrice, stripeYearlyOn, stripeCloudYearlyOn, stripeChangePrice } from './billing.js';
import { publishesFromGitHub, MOVE_WAIT_DAYS } from './own-host.js';
import { liveDomainOnKiln, domainOnKiln } from './own-move.js';
import { accountAddress, mailAddress, sendOnce, moveStopsMail } from './mail.js';
import { moveNoteFacts, operatorName, firstName } from './operator-write.js';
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
  // S3c (re-check RL2): a subscription set to end (cancelled, still paid up) cannot switch plans (switchPlan's
  // not_subscribed), so its notice says to resume the subscription first.
  const mail = moveStopsMail({ origin: r.origin, site: r.site_name || null, stopsAt: Math.max(waitingAt + WAIT_MS, now + NOTICE_LEAD_MS), filesMoved: facts.files_moved, repo: facts.repo, ending: r.status === 'canceled',
    dashboard: env.CLOUD_DASHBOARD || 'https://app.kilncms.com', operator: operatorName(env) || null, first });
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
 */
export async function endMoveWait(env, siteId, { now = Date.now(), parkedTo = 'failed' } = {}) {
  const parked = (await hostingRow(env, siteId).catch(() => null))?.state === PARKED;
  const res = await env.kiln_cloud.batch([
    env.kiln_cloud.prepare("UPDATE sites SET move_state = NULL, chosen_plan = 'hosting', move_waiting_at = NULL, move_parked_at = NULL, move_notice_at = NULL, move_tried_at = NULL WHERE id = ? AND kept = 1 AND move_state = 'waiting'").bind(siteId),
    env.kiln_cloud.prepare(`UPDATE hosting SET state = ?, reason = NULL, updated_at = ? WHERE site_id = ? AND state = '${PARKED}' AND EXISTS (SELECT 1 FROM sites WHERE id = ? AND move_state IS NULL AND chosen_plan = 'hosting')`).bind(parkedTo, now, siteId, siteId),
  ]);
  return parked && Number(res?.[1]?.meta?.changes ?? 1) > 0;
}

// ─── The price switch on a running subscription (S3b) ───────────────────────────────────────────────────────────────

/** The words a refusal of POST /cloud/sites/plan carries. */
export const PLAN_SAID = Object.freeze({
  not_found: 'That site is not one of yours.',
  bad_plan: 'Please choose Kiln Cloud or Kiln Cloud + hosting.',
  not_subscribed: "This site has no subscription to change yet. Please press Subscribe on the site's row instead.",
  same: 'The site is on that plan already. Nothing was changed.',
  no_price: 'That plan is not sold by the year here, so nothing was changed.',
  not_kept: 'Kiln Cloud without hosting is offered here only for a site we keep for you.',
  github_host: "Kiln Cloud needs a host that publishes from GitHub. Please choose your host on the site's row first.",
  billing_try_again: 'We could not reach Stripe just now. Nothing was changed. Please try again in a minute.',
  moved: 'This site has moved to your own host, which publishes it now, so there is nothing for us to host. Nothing was changed. If you would like us to host it again, please write to hello@kilncms.com.',
  charge_failed: 'The payment for the change did not go through, so nothing was charged and the plan was not changed. Please check your card under Manage billing on your Kiln account page, then try again.',
  check_try_again: 'We could not check your site just now. Nothing was changed. Please try again in a minute.',
  refused: 'Stripe did not accept the change, so nothing was changed. Please write to hello@kilncms.com and we will sort it out.',
});
const planRefused = (code, status) => ({ status, body: { error: PLAN_SAID[code], code } });

/**
 * POST /cloud/sites/plan {site, plan} (cloud.js; the signed-in owner, only while OWN_HOST_MOVE is on for the account):
 * changes a running Stripe subscription between Kiln Cloud ($4.99) and Kiln Cloud + hosting ($14.99), monthly or
 * yearly as it is paid now, with Stripe's usual proration. The plan on record is written by Stripe's notice
 * (stripeSubscriptionChanged), as for any price change. Kiln Cloud is offered only to a site we keep whose host
 * publishes from GitHub (the notice then marks its move waiting). Switching a waiting site to hosting ends its wait
 * and, if its temporary address came down, puts it back up from the files we keep (a publish that fails is left to
 * the sweep, which tries a failed row again). `installationToken(env, repo)`: cloud.js's. Answers { status, body }.
 */
export async function switchPlan(env, { accountId, siteId, plan, installationToken = null, now = Date.now() } = {}) {
  const want = plan === 'managed' || plan === 'hosting' ? 'managed' : plan === 'cloud' ? 'cloud' : null;
  if (!want) return planRefused('bad_plan', 400);
  let site = null;
  if (typeof siteId === 'string' && siteId && siteId.length <= 120) {
    try { site = await env.kiln_cloud.prepare(`SELECT id, account_id, repo, plan, status, access_until, kept, own_host, move_state, billing_period, ${await subscriptionSql(env)} AS subscription_id FROM sites WHERE id = ? AND account_id = ?`).bind(siteId, String(accountId)).first() || null; }
    catch { site = null; }
  }
  if (!site) return planRefused('not_found', 404);
  const sub = subscriptionOf(site);
  if (billingProvider(env) !== 'stripe' || !sub || !['active', 'trialing', 'past_due'].includes(site.status)) return planRefused('not_subscribed', 409);
  if (site.plan === want) return planRefused('same', 409);
  // Review M2: a site that has moved is published by the person's own host; there is nothing for us to host.
  if (want === 'managed' && site.move_state === 'done') return planRefused('moved', 409);
  if (want === 'cloud' && !site.kept) return planRefused('not_kept', 409);
  if (want === 'cloud' && !publishesFromGitHub(site.own_host)) return planRefused('github_host', 409);
  // Review M3: not while the site's own domain is live on Kiln (the move would take it down), in the move's words.
  if (want === 'cloud') {
    let live = null;
    try { live = await liveDomainOnKiln(env, site.id); } catch { return planRefused('check_try_again', 503); }
    if (live) return { status: 409, body: { error: domainOnKiln(live.name, site.own_host), code: 'has_domain', domain: live.name } };
  }
  const period = site.billing_period === 'year' ? 'year' : 'month';
  if (period === 'year' && !(want === 'managed' ? stripeYearlyOn(env) : stripeCloudYearlyOn(env))) return planRefused('no_price', 409);
  const price = stripePrice(env, want, period);
  if (!price) return planRefused('no_price', 409);
  // Review M4 (Erik's default): moving up to hosting is charged now (Stripe invoices the difference at once, and the
  // change is made only when that charge goes through); moving down is a credit on the next invoice. In a trial
  // nothing has been charged yet, so nothing is invoiced now either.
  const chargeNow = want === 'managed' && site.status !== 'trialing';
  const changed = await stripeChangePrice(env, sub, price, want, { chargeNow });
  if (!changed.ok) {
    console.warn(JSON.stringify({ evt: 'plan_switch_refused', site: site.id, state: changed.state }));
    return changed.state === 'billing_unreachable' ? planRefused('billing_try_again', 503) : changed.state === 'charge_failed' ? planRefused('charge_failed', 402) : planRefused('refused', 502);
  }
  let backUp = false;
  if (want === 'managed' && site.kept && site.move_state === 'waiting') {
    const parked = await endMoveWait(env, site.id, { now, parkedTo: 'ended' });
    if (parked) {
      let token = null;
      try { token = typeof installationToken === 'function' ? await installationToken(env, site.repo) : null; } catch { token = null; }
      const out = token ? await publishSite(env, { site, token }) : null;
      backUp = out?.state === 'live';
      // No token, or the publish did not go through: marked failed, so the five-minute sweep tries it again.
      if (!backUp) await env.kiln_cloud.prepare("UPDATE hosting SET state = 'failed', updated_at = ? WHERE site_id = ? AND state = 'ended'").bind(now, site.id).run().catch(() => {});
    }
  }
  return { status: 200, body: { ok: true, plan: want, period, back_up: backUp, stripe: changed.state } };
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
