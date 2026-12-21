/**
 * The operator's alerts: the few things that cannot wait, mailed to the
 * operator (notifyOwner in cloud.js) with a subject that starts "Kiln alert:",
 * so one mail filter can make a phone ring for them. Each says what happened,
 * what it affects and the first thing to do.
 *
 * They are switched off until the service's ALERTS setting is exactly "on",
 * and each works only while the recording it reads is on. Nothing here is sent
 * more than once an hour for its kind: the time it was sent is kept in KV
 * ("alert:<kind>"). The alerts a request sets off never throw: one that cannot
 * be sent is said in one log line, and the request goes on as before.
 *
 *   sendAlert           one alert, unless its kind was sent within the hour
 *   alertPayments       two or more payments failed within 24 hours (ACTIVITY_RECORD)
 *   alertStripeRefused  a message with the shape of Stripe's own was refused (SECURITY_LOG; a kind of its own)
 *   alertSecurity       a burst of refused requests, or a reach into another account, in the last hour
 *                       (SECURITY_LOG; the five-minute schedule)
 *   alertPublishes      three publishes failed within an hour (PROBLEM_TALLY)
 *   alertTest           the operator's own test, asked for by hand: one alert marked TEST, by the same way
 */

import { notifyOwner } from './cloud.js';   // cloud.js imports this file too: only functions cross, and they are called later
import { activityOn } from './activity.js';
import { securityOn } from './security-log.js';
import { problemsOn, easternDay } from './problems.js';
import { cardFailedNoteOn } from './engage.js';

export const PAYMENT_FAILURES = 2;     // within 24 hours
export const REFUSALS_BURST = 100;     // more than this many refusals of one kind in an hour
export const WRONG_CODES = 30;         // this many wrong sign-in codes in an hour
export const PUBLISH_FAILURES = 3;     // within an hour
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const LIST_MAX = 20;
const PUBLISH_TIMES = 'alert:publish_times';
const TIMES_MAX = 100;

export const alertsOn = (env) => String(env?.ALERTS || '').trim() === 'on' && !!env?.KILN;

const EASTERN = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const when = (ms) => `${EASTERN.format(new Date(Number(ms))).replace(/ /g, ' ')} Eastern`;
const times = (n) => (Number(n) === 1 ? 'once' : `${Number(n)} times`);
const listed = (rows, line) => [...rows.slice(0, LIST_MAX).map(r => `- ${line(r)}`), ...(rows.length > LIST_MAX ? [`- and ${rows.length - LIST_MAX} more`] : [])];
const rowsOf = async (env, sql, ...args) => (await env.kiln_cloud.prepare(sql).bind(...args).all())?.results || [];

function notSent(kind, e) {
  try { console.warn(JSON.stringify({ evt: 'alert_not_sent', kind: String(kind || '').slice(0, 40), detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ }
}

const sending = new WeakMap();   // KV → Map(kind → when this isolate began sending one), so two at once send one

/**
 * One alert of `kind`, unless one was sent within the hour. The mark is written
 * before the mail goes: when KV cannot be read or written nothing is sent,
 * since it could then be sent without end. Answers true when it was handed to
 * notifyOwner (which says in its own log line when the mail fails). Never throws.
 */
export async function sendAlert(env, kind, subject, lines, { now = Date.now() } = {}) {
  if (!alertsOn(env)) return false;
  let begun = sending.get(env.KILN);
  if (!begun) sending.set(env.KILN, begun = new Map());
  if (begun.get(kind) > Date.now() - 60 * 1000) return false;
  begun.set(kind, Date.now());
  try {
    const mark = `alert:${kind}`;
    const last = Number(await env.KILN.get(mark));
    if (last > 0 && now - last < HOUR) return false;
    await env.KILN.put(mark, String(now), { expirationTtl: 3600 });
    await notifyOwner(env, `Kiln alert: ${subject}`, lines);
    return true;
  } catch (e) { notSent(kind, e); return false; }
  finally { begun.delete(kind); }
}

/** After a failed payment is noted: an alert when two or more failed within 24 hours. */
export async function alertPayments(env, { now = Date.now() } = {}) {
  if (!alertsOn(env) || !activityOn(env)) return false;
  try {
    const failed = await rowsOf(env, `SELECT a.at, a.site_id, s.repo FROM activity a LEFT JOIN sites s ON s.id = a.site_id
      WHERE a.kind = 'payment_failed' AND a.at >= ? ORDER BY a.at DESC LIMIT 200`, now - DAY);
    if (failed.length < PAYMENT_FAILURES) return false;
    const sites = new Set(failed.map(r => r.site_id)).size;
    return await sendAlert(env, 'payments', `payments failing, ${failed.length} in 24 hours`, [
      `What happened. ${failed.length} payments did not go through in the last 24 hours:`,
      ...listed(failed, r => `${r.repo || r.site_id || 'a site no longer on Kiln'}, ${when(r.at)}`),
      '',
      `What it affects. ${sites} ${sites === 1 ? 'site' : 'sites'}, now past due. Editing stops when the days of grace run out, unless a later charge goes through.`,
      '',
      `First thing to do. Check Stripe's status page, and that Kiln's Stripe signing secret has not changed, before writing to anyone. If Stripe is well, ${cardFailedNoteOn(env) ? 'Kiln emails each owner about their failed payment by itself, once, and whoever it cannot email is on the admin page\'s list of people to write to' : 'write to the owners with the Manage billing link'}.`,
    ], { now });
  } catch (e) { notSent('payments', e); return false; }
}

/**
 * After a message is refused for its signature although it has the shape of one
 * Stripe sends now (billing.js stripeSignatureShaped; cloud.js calls this for
 * those only). A bare request to the address is anyone's to make and is not an
 * alert. Someone who forges the shape gets one mail an hour sent at most, and
 * the kind is its own, so that never uses up the hour of "payments failing".
 */
export async function alertStripeRefused(env, { now = Date.now() } = {}) {
  if (!alertsOn(env) || !securityOn(env)) return false;
  return sendAlert(env, 'stripe_refused', 'a message from Stripe was refused', [
    `What happened. Kiln refused a message that claimed to come from Stripe, because its signature is wrong (${when(now)}).`,
    '',
    "What it affects. Nothing was done with the message. If it was Stripe's, Kiln is not hearing about new subscriptions, renewals or failed payments.",
    '',
    "First thing to do. Check that Kiln's Stripe signing secret is the one Stripe shows for the webhook, and look at Stripe's status page. If both are well, someone else sent it.",
  ], { now });
}

const REFUSALS = {
  rate_limited: 'requests that asked too often',
  wrong_code: 'sign-in codes typed wrong',
  cross_account: "requests for a site or account that is not the asker's",
  bad_signature: "messages with a wrong signature, said to be Stripe's or GitHub's",
};

/**
 * The five-minute run: what the security log counted in the last hour. Its rows
 * are clock hours, so a row seen within the hour brings its whole clock hour. It
 * throws when the log cannot be read; the schedule's cronJob says so.
 */
export async function alertSecurity(env, { now = Date.now() } = {}) {
  if (!alertsOn(env) || !securityOn(env)) return { ran: false };
  const since = now - HOUR;   // a row seen since then began its clock hour less than an hour before that
  const totals = await rowsOf(env, 'SELECT kind, SUM(count) AS count FROM security_log WHERE hour >= ? AND last_at >= ? GROUP BY kind ORDER BY count DESC, kind', since - HOUR, since);
  if (totals.some(r => r.count > REFUSALS_BURST || (r.kind === 'wrong_code' && r.count >= WRONG_CODES))) {
    await sendAlert(env, 'security', 'many refused requests in the last hour', [
      'What happened. In the last hour Kiln counted:',
      ...listed(totals, r => `${r.count} ${REFUSALS[r.kind] || r.kind}`),
      '',
      'What it affects. Signing in, and anyone sharing a limit with whoever is doing this: they may be refused for a while.',
      '',
      "First thing to do. Look at Cloudflare's security events, and switch on Cloudflare's challenge page for the sign-in pages while it lasts. The rows are in the security log (/admin/cloud/security).",
    ], { now });
  }
  // Only a refusal to someone signed in is a reach from one account into another's. A request with no account behind
  // it (a sign-in link naming a site the address does not serve, an admin route after the operator's session ended) is
  // anyone's to send, and is counted by the burst alert above when there are many.
  const reaches = await rowsOf(env, `SELECT l.detail, l.account_id, l.site_id, s.repo, l.count, l.last_at FROM security_log l LEFT JOIN sites s ON s.id = l.site_id
    WHERE l.hour >= ? AND l.last_at >= ? AND l.kind = 'cross_account' AND l.account_id != '' ORDER BY l.last_at DESC LIMIT 200`, since - HOUR, since);
  if (reaches.length) {
    await sendAlert(env, 'cross_account', 'a refused reach into another account', [
      "What happened. Kiln refused requests for a site or account that is not the asker's:",
      ...listed(reaches, r => `${r.detail || 'no detail'}: account ${r.account_id || 'not named'}, site ${r.repo || r.site_id || 'not named'}, ${times(r.count)}, last ${when(r.last_at)}`),
      '',
      'What it affects. Each request was refused. It may be someone probing, a fault in Kiln, or a person whose access on GitHub has changed.',
      '',
      'First thing to do. Read the security log line (/admin/cloud/security), and decide today whether it is a fault in Kiln or someone probing.',
    ], { now });
  }
  return { ran: true };
}

export const TEST_ASK = 'alert:test:ask';

/**
 * The operator's test of the alerts. An alert that has never arrived is not
 * known to arrive, and every real one would read as an alarm, so there is this
 * one: when the key "alert:test:ask" is in the store, put there by hand (the
 * runbook, section 04, has the command; only someone with the Cloudflare
 * account can), the five-minute run sends one alert marked TEST through the
 * same sendAlert and the same mail as a real one, and removes the key. Like
 * the others it is sent at most once an hour. It throws when the store cannot
 * be read; the schedule's cronJob says so.
 */
export async function alertTest(env, { now = Date.now() } = {}) {
  if (!alertsOn(env)) return { ran: false };
  if (!(await env.KILN.get(TEST_ASK))) return { ran: true, asked: false };
  await env.KILN.delete(TEST_ASK);
  const sent = await sendAlert(env, 'test', 'TEST, no action needed', [
    `What happened. Nothing. You asked Kiln to send a test of its alerts (${when(now)}).`,
    '',
    'What it affects. Nothing. It shows that an alert from this service reaches you.',
    '',
    'First thing to do. Nothing, if this reached your inbox and your phone told you. If it was filed away or marked as spam, make a mail rule for subjects that start "Kiln alert:" so that a real one is seen.',
  ], { now });
  return { ran: true, asked: true, sent };
}

const counted = new WeakMap();   // KV → the failed publishes this isolate counted, which KV may not show yet

/**
 * After a failed publish is written in the problem tally: its time is kept for
 * an hour in KV, and three within an hour are an alert. The count is a floor:
 * two failures at once in different places can be counted as one.
 */
export async function alertPublishes(env, { now = Date.now() } = {}) {
  if (!alertsOn(env) || !problemsOn(env)) return false;
  try {
    const lately = (list) => (Array.isArray(list) ? list : []).filter(t => Number(t) > now - HOUR).slice(-TIMES_MAX);
    const here = lately([...(counted.get(env.KILN) || []), now]);
    counted.set(env.KILN, here);
    const there = lately([...lately(await env.KILN.get(PUBLISH_TIMES, 'json')), now]);
    const failed = here.length > there.length ? here : there;
    await env.KILN.put(PUBLISH_TIMES, JSON.stringify(failed), { expirationTtl: 3600 });
    if (failed.length < PUBLISH_FAILURES) return false;
    const rows = await rowsOf(env, `SELECT p.detail, p.site_id, s.repo, p.count, p.last_at FROM problem_tally p LEFT JOIN sites s ON s.id = p.site_id
      WHERE p.day >= ? AND p.kind = 'publish_failed' AND p.last_at >= ? ORDER BY p.last_at DESC LIMIT 200`, easternDay(now - HOUR), now - HOUR);
    return await sendAlert(env, 'publishes', `publishing is failing, ${failed.length} in an hour`, [
      `What happened. ${failed.length} publishes failed within an hour:`,
      ...listed(rows, r => `${r.repo || r.site_id || 'no site on record'} (${r.detail || 'no detail'}): ${times(r.count)} today, last ${when(r.last_at)}`),
      '',
      'What it affects. Those changes were not published, and their owners may not know.',
      '',
      "First thing to do. Check GitHub's status page. When it is back, tell the owners whose changes did not go out.",
    ], { now });
  } catch (e) { notSent('publishes', e); return false; }
}
