/**
 * The email a customer gets when a charge fails (CARD_FAILED_NOTE).
 *
 * Stripe says a bill could not be charged (cloud.js stripePaymentFailed). The
 * notice only puts the bill down as waiting for its email, and is answered;
 * the five-minute job sends the email. So a mail that fails never holds up
 * Stripe, Stripe's other notices of the same minute have been read by then,
 * and an email that could not go is tried again.
 *
 * It is a service mail about the person's own bill, sent like the ones about
 * their free days and their hosting (mail.js sendOnce: the same sender, the
 * same reply address, the same `email_sent` line on the customer's page). The
 * automatic notes' hours, rest, caps, pause and stop link are not asked.
 *
 * One email for one failed bill. The bill is one row of `gates` (gates.js),
 * `cardfail:<site>:<Stripe's invoice id>`, kept KEEP_DAYS:
 *   n = 1  it waits. Stripe's next try of the same bill, or the same notice
 *          again, finds the row and adds nothing;
 *   n = 2  its email went; `until` is KEEP_DAYS after that moment.
 * A bill that needs no email any more has its row removed, so only a notice
 * of a new failure can bring it back.
 *
 * Nothing goes when, at the moment of sending, the bill is paid, the
 * subscription is over, the account has no address Kiln may write to, or the
 * account is the operator's own or left off the list. The operator's list
 * (needs.js) keeps its line about the failed payment for all of these.
 *
 * An email that does not go is tried again an hour later, for TRY_DAYS. Each
 * miss is a line in the log and in the problem tally (mail.js sendMail), and
 * the operator's list goes on asking for a note until the email has gone.
 */
import { take } from './gates.js';
import { cardFailedNoteOn, notReady } from './engage.js';
import { addressSql, accountAddress, mailAddress, sendOnce, cardFailedMail } from './mail.js';
import { stripeBillOwed, PAST_DUE_GRACE_DAYS } from './billing.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
const WAIT = 'cardfail:', HOLD = 'cardhold:';
const LISTED = "g.key >= 'cardfail:' AND g.key < 'cardfail;'";   // by the key's own index
/** A bill is remembered this long: longer than Stripe goes on trying one. */
export const KEEP_DAYS = 400;
/** An email that does not go is tried for this long, an hour between the tries. */
export const TRY_DAYS = 7;
/** Bills one run of the job looks at (each is a few requests). */
export const BILLS_A_RUN = 10;

const say = (evt, e) => console.warn(JSON.stringify({ evt, detail: String(e?.message || e).slice(0, 160) }));

/**
 * The site and the address its email goes to, or null when nobody is written
 * to: no such site, no address, the operator's own account (or another of
 * theirs, known by the same confirmed address, as buildCustomers knows it),
 * or an account left off the list. Throws what the database throws.
 */
async function whoFor(env, siteId, operatorId) {
  const db = env.kiln_cloud;
  const site = await db.prepare('SELECT * FROM sites WHERE id = ?').bind(siteId).first();
  if (!site) return null;
  if (operatorId && site.account_id === operatorId) return null;
  const account = await db.prepare('SELECT * FROM accounts WHERE id = ?').bind(site.account_id).first();
  if (!account) return null;
  const to = mailAddress((await db.prepare(`SELECT ${await addressSql(env)} FROM accounts a WHERE a.id = ?`).bind(site.account_id).first())?.email);
  if (!to) return null;
  if (operatorId && (account.google_sub || account.signin_email)) {
    const theirs = mailAddress(await accountAddress(env, operatorId));
    if (theirs && theirs.toLowerCase() === to.toLowerCase()) return null;
  }
  let off = null;
  try { off = (await db.prepare('SELECT off_list FROM customer_card WHERE account_id = ?').bind(site.account_id).first())?.off_list || null; }
  catch (e) { if (!notReady(e)) throw e; }
  return off ? null : { site, to };
}

/**
 * A charge failed: its bill waits for the job. True when Kiln writes to the
 * customer about it by itself (or has), so nobody is asked to. The first
 * payment of a new subscription is left out: whoever makes it is on Stripe's
 * page and reads there that the card was declined.
 */
export async function cardFailed(env, { site, invoice, operatorId = null, now = Date.now() } = {}) {
  if (!cardFailedNoteOn(env) || !site?.id) return false;
  const id = typeof invoice?.id === 'string' && /^[\w-]{1,120}$/.test(invoice.id) ? invoice.id : null;
  if (!id) { say('card_failed_no_invoice', 'the notice names no invoice'); return false; }
  if (invoice.billing_reason === 'subscription_create') return false;
  try {
    if (!await whoFor(env, site.id, operatorId)) return false;
    await take(env.kiln_cloud, `${WAIT}${site.id}:${id}`, { until: now + KEEP_DAYS * DAY, now });
    return true;
  } catch (e) {
    if (notReady(e)) { say('card_failed_not_ready', e); return false; }
    throw e;   // the notice is not marked as read, so Stripe sends it again
  }
}

/** One waiting bill: 'sent', 'waiting' (looked at again) or 'dropped' (no email is needed). */
async function one(env, key, since, { now, operatorId, dashboard }) {
  const [siteId, invoice] = key.slice(WAIT.length).split(':');
  const who = await whoFor(env, siteId, operatorId);
  if (!who || who.site.status !== 'past_due' || !who.site.stripe_subscription_id) return 'dropped';
  // Stripe knows of a payment or an ending before its notice of it is read here. While it does not answer, the
  // email waits an hour; after that the site's own record is enough.
  const owed = await stripeBillOwed(env, invoice, who.site.stripe_subscription_id);
  if (owed === 'not_owed') return 'dropped';
  if (owed !== 'owed' && now - since < HOUR) return 'waiting';
  // One try an hour, and never two at once.
  if (!await take(env.kiln_cloud, `${HOLD}${siteId}:${invoice}`, { until: now + HOUR, now })) return 'waiting';
  const until = Number(who.site.access_until) || 0;
  const sent = await sendOnce(env, `card-failed:${siteId}:${invoice}`, who.to, cardFailedMail({ origin: who.site.origin, stopsAt: until > now ? until : null, dashboard }), { site_id: siteId, repo: who.site.repo });
  return sent.ok || sent.reason === 'already sent' ? 'sent' : 'waiting';
}

/** The five-minute job: the email of each bill that waits for one. Answers how many went, wait on and were dropped. */
export async function sendCardFailed(env, { now = Date.now(), operatorId = null } = {}) {
  const out = { sent: 0, waiting: 0, dropped: 0 };
  if (!cardFailedNoteOn(env)) return out;
  const db = env.kiln_cloud;
  const dashboard = env.CLOUD_DASHBOARD || 'https://app.kilncms.com';
  let rows;
  try {
    rows = (await db.prepare(`SELECT g.key, g.until FROM gates g WHERE ${LISTED} AND g.n = 1 AND g.until > ?
      AND NOT EXISTS (SELECT 1 FROM gates h WHERE h.key = '${HOLD}' || substr(g.key, ${WAIT.length + 1}) AND h.until > ?) ORDER BY g.until, g.key LIMIT ?`).bind(now, now, BILLS_A_RUN).all())?.results || [];
  } catch (e) { if (notReady(e)) return out; throw e; }
  for (const r of rows) {
    const since = Number(r.until) - KEEP_DAYS * DAY;
    try {
      let how = await one(env, r.key, since, { now, operatorId, dashboard });
      if (how === 'waiting' && now - since >= TRY_DAYS * DAY) { say('card_failed_given_up', r.key); how = 'dropped'; }
      if (how === 'sent') await db.prepare('UPDATE gates SET n = 2, until = ? WHERE key = ?').bind(now + KEEP_DAYS * DAY, r.key).run();
      if (how === 'dropped') await db.prepare('DELETE FROM gates WHERE key = ? AND n = 1').bind(r.key).run();
      out[how]++;
    } catch (e) { say('card_failed_not_looked_at', e); out.waiting++; }   // the row stays: the next run looks again
  }
  return out;
}

/** When the newest of these emails went, by site: { site id: ms }. Empty while the setting is off. Never throws. */
export async function cardNotesSent(env) {
  if (!cardFailedNoteOn(env)) return {};
  try {
    const rows = (await env.kiln_cloud.prepare(`SELECT g.key, g.until FROM gates g WHERE ${LISTED} AND g.n = 2`).all())?.results || [];
    const out = {};
    for (const r of rows) {
      const id = r.key.slice(WAIT.length).split(':')[0], at = Number(r.until) - KEEP_DAYS * DAY;
      if (at > (out[id] || 0)) out[id] = at;
    }
    return out;
  } catch (e) { say('card_notes_not_read', e); return {}; }
}

/** The moment Kiln emailed about the failed payment a site stands in now, or null. An email about one before it is not about this one. */
export function cardNoteAt(site, sent) {
  const at = Number(sent?.[site?.id]) || 0, until = Number(site?.access_until) || 0;
  return site?.status === 'past_due' && at && until && at >= until - PAST_DUE_GRACE_DAYS * DAY ? at : null;
}
