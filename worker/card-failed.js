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
 *   n = 1  it waits. The same notice again finds the row and adds nothing;
 *   n = 2  its email went; `until` is KEEP_DAYS after that moment.
 * A bill that needs no email any more has its row removed.
 *
 * Only the notice of a bill's first failed try puts it down (Stripe's own
 * count, `attempt_count`). A bill that first failed while the setting was off
 * is so never written about at a later try: by then the operator was asked to.
 *
 * Nothing goes when, at the moment of sending, Stripe does not say the bill is
 * owed (billing.js stripeBillOwed: paid, unknown to Stripe, the subscription
 * over or set to end), the site is paid by another subscription, the account
 * has no address Kiln may write to, or the account is the operator's own or
 * left off the list. The operator's list (needs.js) keeps its line about the
 * failed payment for all of these.
 *
 * What could not be done is tried again an hour later: an email that did not
 * go and a bill Stripe did not answer about for TRY_DAYS, a bill that could
 * not be looked up here for LOOK_DAYS. Nothing goes on a guess because time
 * has passed. Each miss is a line in the log (an email's in the problem tally
 * too, mail.js sendMail), and the operator's list goes on asking for a note
 * until the email has gone. A key that may not read bills is said to the
 * operator once, and again only after it had worked.
 */
import { take } from './gates.js';
import { cardFailedNoteOn, notReady } from './engage.js';
import { addressSql, accountAddress, mailAddress, sendOnce, cardFailedMail } from './mail.js';
import { stripeBillOwed, PAST_DUE_GRACE_DAYS } from './billing.js';
import { operatorTimeZone } from './customer-card.js';
import { hostingOn } from './hosting.js';
import { notifyOwner, hostingDownAt } from './cloud.js';   // cloud.js imports this file too: only functions cross, and they are called later

const HOUR = 3600e3, DAY = 24 * HOUR;
const WAIT = 'cardfail:', HOLD = 'cardhold:', KEY_REFUSED = 'cardkey:refused';
const LISTED = "g.key >= 'cardfail:' AND g.key < 'cardfail;'";   // by the key's own index
/** A bill is remembered this long: longer than Stripe goes on trying one. */
export const KEEP_DAYS = 400;
/** An email that does not go, or that Stripe does not answer about, is tried for this long, an hour between the tries. */
export const TRY_DAYS = 7;
/** A bill whose look-up here fails every time is given up after this long. */
export const LOOK_DAYS = 1;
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

/** Whether Kiln emails this site's owner about a failed payment by itself: the setting is on and there is somebody to write to (whoFor). Never throws. */
export async function writesAboutCard(env, siteId, { operatorId = null } = {}) {
  if (!cardFailedNoteOn(env)) return false;
  try { return !!(await whoFor(env, siteId, operatorId)); } catch (e) { say('card_failed_who_not_read', e); return false; }
}

/**
 * A charge failed: its bill waits for the job. True when Kiln writes to the
 * customer about it by itself, so nobody is asked to. Only the bill's first
 * failed try counts (see the top). The first payment of a new subscription is
 * left out: whoever makes it is on Stripe's page and reads there that the card
 * was declined. Never throws: a bill that could not be put down answers false,
 * so Stripe is answered, and the operator's alert asks for a note as before.
 */
export async function cardFailed(env, { site, invoice, operatorId = null, now = Date.now() } = {}) {
  if (!cardFailedNoteOn(env) || !site?.id) return false;
  const id = typeof invoice?.id === 'string' && /^[\w-]{1,120}$/.test(invoice.id) ? invoice.id : null;
  if (!id) { say('card_failed_no_invoice', 'the notice names no invoice'); return false; }
  if (invoice.billing_reason === 'subscription_create' || Number(invoice.attempt_count) !== 1) return false;
  try {
    if (!await whoFor(env, site.id, operatorId)) return false;
    await take(env.kiln_cloud, `${WAIT}${site.id}:${id}`, { until: now + KEEP_DAYS * DAY, now });
    return true;
  } catch (e) { say(notReady(e) ? 'card_failed_not_ready' : 'card_failed_not_put_down', e); return false; }
}

/** The hour one bill rests after a try. True when this call got it, so two runs at once never try the same bill. */
const rest = (env, key, now) => take(env.kiln_cloud, `${HOLD}${key.slice(WAIT.length)}`, { until: now + HOUR, now });

/** Stripe's key may not read bills, so no email can go: said to the operator once, until it has worked again (`one`). Never throws. */
async function tellKeyRefused(env, now) {
  try {
    if (!await take(env.kiln_cloud, KEY_REFUSED, { until: now + KEEP_DAYS * DAY, now })) return;
    await notifyOwner(env, 'Kiln: the Stripe key may not read bills', [
      'Before Kiln emails a customer about a failed payment, it asks Stripe whether the bill is still open. Stripe refused to answer, because the key Kiln has may not read it.',
      'Until that is put right, no customer is emailed about a failed payment. They stay on the admin page\'s list of people to write to.',
      '',
      'What to do. In Stripe, under Developers and API keys, give the key Read on Invoices and on Subscriptions, or set a new STRIPE_SECRET_KEY. You are told once.',
    ]);
  } catch (e) { say('card_key_refused_not_told', e); }
}

/**
 * What the email says of the hosting once editing is off, for a site Kiln hosts: { downAt } the day it comes down, or
 * { isDown }. Empty for any other site. Throws what the database throws.
 */
async function hostingFacts(env, site, now) {
  if (!hostingOn(env)) return {};
  let h = null;
  try { h = await env.kiln_cloud.prepare("SELECT state, deployed_at FROM hosting WHERE site_id = ? AND state NOT IN ('removing','moved','parked')").bind(site.id).first(); }
  catch (e) { if (!notReady(e)) throw e; }
  if (!h) return {};
  if (h.state === 'ended') return { isDown: true };
  if (!h.deployed_at) return {};   // it never went up
  const down = await hostingDownAt(env, site, { now });
  return !down ? {} : down.at > now ? { downAt: down.at } : { isDown: true };   // its day has come: the same job takes it down
}

/** One waiting bill: 'sent', 'waiting' (looked at again an hour later) or 'dropped' (no email is needed). */
async function one(env, key, { now, operatorId, dashboard }) {
  const [siteId, invoice] = key.slice(WAIT.length).split(':');
  const who = await whoFor(env, siteId, operatorId);
  if (!who || who.site.status !== 'past_due' || !who.site.stripe_subscription_id) return 'dropped';
  // Stripe knows of a payment or an ending before its notice of it is read here, so it is asked, and nothing goes until it says the bill is owed.
  const owed = await stripeBillOwed(env, invoice, who.site.stripe_subscription_id);
  if (owed === 'not_owed') return 'dropped';
  if (owed === 'refused') await tellKeyRefused(env, now);
  if (!await rest(env, key, now) || owed !== 'owed') return 'waiting';
  await env.kiln_cloud.prepare('DELETE FROM gates WHERE key = ?').bind(KEY_REFUSED).run();   // the key reads bills: if it is refused later, that is said again
  const until = Number(who.site.access_until) || 0;
  const when = until > now ? { stopsAt: until } : await hostingFacts(env, who.site, now);
  const sent = await sendOnce(env, `card-failed:${siteId}:${invoice}`, who.to, cardFailedMail({ origin: who.site.origin, ...when, dashboard, timeZone: operatorTimeZone(env) }), { site_id: siteId, repo: who.site.repo });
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
  const drop = (key) => db.prepare('DELETE FROM gates WHERE key = ? AND n = 1').bind(key).run();
  for (const r of rows) {
    const age = now - (Number(r.until) - KEEP_DAYS * DAY);
    try {
      // Too old is not looked at any more, so a setting switched on again sends nothing about bills from before.
      const how = age >= TRY_DAYS * DAY ? 'dropped' : await one(env, r.key, { now, operatorId, dashboard });
      if (age >= TRY_DAYS * DAY) say('card_failed_given_up', r.key);
      if (how === 'sent') await db.prepare('UPDATE gates SET n = 2, until = ? WHERE key = ?').bind(now + KEEP_DAYS * DAY, r.key).run();
      if (how === 'dropped') await drop(r.key);
      out[how]++;
    } catch (e) {
      say('card_failed_not_looked_at', e);
      let how = 'waiting';
      try {
        // It rests an hour like the others, and is given up after LOOK_DAYS, so it cannot keep the place of a bill that can be looked up.
        if (age >= LOOK_DAYS * DAY) { await drop(r.key); how = 'dropped'; say('card_failed_given_up', r.key); }
        else await rest(env, r.key, now);
      } catch { /* the row stays: the next run looks again */ }
      out[how]++;
    }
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
