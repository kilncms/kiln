/**
 * The email a customer gets when a charge fails (worker/card-failed.js,
 * CARD_FAILED_NOTE).
 *
 *   · Stripe's notice is answered at once and only puts the bill down; the
 *     five-minute job sends the email, so a mail that fails costs Stripe
 *     nothing and is tried again an hour later.
 *   · One email for one failed bill, however often Stripe tries it or says it.
 *     A bill of a later month gets its own.
 *   · Only the first failure of a bill is written about, so a bill that first
 *     failed before the setting was on is not.
 *   · None once the bill is paid or the subscription is over, set to end or
 *     not the one the site is paid by now, none without an address, none to
 *     the operator's own account or one left off the list.
 *   · None on a guess: while Stripe does not say how the bill stands, it waits.
 *   · The pauses, the rest and the stop link of the automatic notes do not
 *     hold it.
 *   · With the setting off or missing nothing of it is written or sent.
 *   · The operator is not asked to send the same thing: the list rests for
 *     three days, then says the email went, and the draft follows it up.
 *
 * The real handlers and the real job run over a SQLite-backed D1 stand-in.
 * Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { needsYouToday, PAST_DUE_GRACE_DAYS } from '../worker/cloud.js';
import { cardFailedMail, dayWords, POSTAL } from '../worker/mail.js';
import { sendCardFailed, cardNoteAt, KEEP_DAYS, TRY_DAYS } from '../worker/card-failed.js';
import { stripeBillOwed } from '../worker/billing.js';
import { draftFor, writePage } from '../worker/operator-write.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400e3, HOUR = 3600e3;
const SECRET = 'whsec_stripe_endpoint';
const DASH = 'https://app.example';
const ZONE = 'America/New_York';   // the operator's, unless OPERATOR_TIMEZONE says another
const FROM = 'hello@kiln.example', REPLIES = 'replies@kiln.example', OPS = 'ops@example.com';

const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};

/** Customers' mails are kept apart from the operator's notes (which are raw messages). `fail` counts down: that many customer mails throw. */
function mailbox() {
  const box = { sent: [], operator: [], tried: 0, fail: 0 };
  box.binding = { send: async (m) => {
    if (m.raw !== undefined) { box.operator.push({ to: m.to, raw: String(m.raw) }); return {}; }
    box.tried++;
    if (box.fail > 0) { box.fail--; throw new Error('quota'); }
    box.sent.push(m);
    return { messageId: 'm' };
  } };
  return box;
}

/** What Stripe answers when it is asked: `bills` by invoice id, `subs` by subscription id (with `more` on each). `down`: it answers nobody. `code`: it answers this and nothing else. */
const stripeSide = () => ({ bills: { in_1: 'open', in_2: 'open' }, subs: { sub_1: 'past_due' }, more: {}, down: false, code: null, asked: [] });
const answering = (side) => async (url) => {
  if (!String(url).startsWith('https://api.stripe.com/v1')) return undefined;
  side.asked.push(String(url));
  if (side.down) throw new Error('no answer');
  if (side.code) return jsonRes({ error: { message: 'no' } }, side.code);
  const [, kind, id] = /\/v1\/(invoices|subscriptions)\/([^/?]+)/.exec(String(url)) || [];
  const status = kind === 'invoices' ? side.bills[id] : side.subs[id];
  if (!status) return jsonRes({ error: { message: 'none' } }, 404);
  return jsonRes({ id, status, ...(kind === 'invoices' ? { parent: { subscription_details: { subscription: 'sub_1' } } } : side.more) });
};

/** A service that sells through Stripe with the email on, and Ben, who pays for one site. */
function shop(extra = {}, { site = {}, account = {} } = {}) {
  const mail = mailbox(), side = stripeSide(), kv = fakeKV();
  const env = cloudEnv(kv, { STRIPE_SECRET_KEY: 'sk_test_kiln', STRIPE_WEBHOOK_SECRET: SECRET, CLOUD_DASHBOARD: DASH, NOTIFY: mail.binding, NOTIFY_TO: OPS, CUSTOMER_MAIL_FROM: FROM, CUSTOMER_MAIL_REPLY_TO: REPLIES,
    CARD_FAILED_NOTE: 'on', ACTIVITY_RECORD: 'on', CUSTOMER_CARD: 'on', OWNER_ALERTS: 'on', OPERATOR_NAME: 'Olive Tester', CLOUD_ADMIN: 'ada', ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', ...account });
  addSite(env, { id: 'site-1', account_id: 'acct-ben', repo: 'ben/club', origin: 'https://club.example', status: 'active', stripe_subscription_id: 'sub_1', ...site });
  const during = (fn) => hushed(() => withFetch(answering(side), fn));
  let seq = 0;
  const say = (type, object, { created = Math.floor(Date.now() / 1000), id = `evt_${++seq}` } = {}) => {
    const body = JSON.stringify({ id, object: 'event', type, created, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const headers = { 'Stripe-Signature': `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex')}` };
    return during(async () => { const r = await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers, body }), env); return { status: r.status, json: await r.json().catch(() => null) }; });
  };
  const failed = (invoice = 'in_1', { over = {}, ...how } = {}) => say('invoice.payment_failed', { id: invoice, object: 'invoice', billing_reason: 'subscription_cycle', attempt_count: 1, parent: { subscription_details: { subscription: 'sub_1', metadata: { site_id: 'site-1' } } }, ...over }, how);
  const sub = (status, how = {}, over = {}) => say(status === 'canceled' ? 'customer.subscription.deleted' : 'customer.subscription.updated', { id: 'sub_1', object: 'subscription', status, customer: 'cus_1', metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000), price: { id: 'price_cloud' } }] }, ...over }, how);
  /** The part of the five-minute job this is about, at a moment. */
  const job = (now = Date.now()) => during(() => sendCardFailed(env, { now, operatorId: 'acct-1' }));
  const bills = () => env.kiln_cloud.all("SELECT key, n FROM gates WHERE key LIKE 'cardfail:%' ORDER BY key").map(r => [r.key, r.n]);
  const row = () => env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  return { env, kv, mail, side, say, failed, sub, job, bills, row, during };
}
const NONE = { sent: 0, waiting: 0, dropped: 0 };

// ─── The words ──────────────────────────────────────────────────────────────

test('card failed: the email names the site, says what has not been switched off, the day editing stops, and where the open bill is paid', () => {
  const m = cardFailedMail({ origin: 'https://club.example', stopsAt: Date.UTC(2026, 11, 28, 15), dashboard: 'https://app.kilncms.com' });
  assert.equal(m.subject, 'Your Kiln payment for club.example didn\'t go through');
  assert.equal(m.text, `Hello,

The last charge for club.example didn't go through. Nothing has been switched off yet, and you can keep editing. Editing stops on Monday, December 28 unless a payment goes through before then.

To pay, open your Kiln account page and press Update the card on the site's row:
https://app.kilncms.com

On Stripe's page, press your plan, then Update payment method. Add your card and press Pay and save. That pays the open bill, and the new card is used from then on.

If something else is going on, reply to this email and tell us.

Kiln
You are getting this because club.example was added to Kiln Cloud with this email address. Reply to this email to reach a person.
${POSTAL}
`);
  assert.match(m.html, /<a href="https:\/\/app\.kilncms\.com"/);
  // A bill that fails after an earlier one was never paid: editing has stopped by then, and it says so.
  const second = (over = {}) => cardFailedMail({ origin: 'https://club.example', stopsAt: null, dashboard: 'https://app.kilncms.com', ...over }).text.split('\n\n')[1];
  const off = 'The last charge for club.example didn\'t go through. Editing is off for now, and it comes back once a payment goes through.';
  assert.equal(second(), off, 'a site on a host of its own: nothing about its hosting');
  // A site we host: the day it comes down, or that it is down.
  assert.equal(second({ downAt: Date.UTC(2027, 0, 26, 15) }), `${off} We still host the site. It comes down on Tuesday, January 26 unless a payment goes through before then.`);
  assert.equal(second({ isDown: true }), `${off} The site is offline too. Once a payment goes through, press Put it back up on the site's row on your Kiln account page.`);
});

test('card failed: the day is the operator\'s, as in the operator\'s own alert, never the day after', { skip: d1Skip }, async () => {
  const evening = Date.UTC(2026, 11, 22, 1, 30);   // Monday, December 21, 8:30 pm in New York
  const at = (zone) => cardFailedMail({ origin: 'https://club.example', stopsAt: evening + 7 * DAY, dashboard: DASH, timeZone: zone }).text;
  assert.match(at('America/New_York'), /Editing stops on Monday, December 28 unless/);
  assert.match(at('Europe/Paris'), /Editing stops on Tuesday, December 29 unless/);
  assert.match(at('not a zone'), /Editing stops on Tuesday, December 29 unless/, 'a zone that is none: UTC');
  const s = shop({ OPERATOR_TIMEZONE: 'America/New_York' });
  await s.failed('in_1', { created: evening / 1000 });
  await s.job(evening + 5 * 60e3);
  assert.equal(s.row().access_until, evening + 7 * DAY);
  assert.match(s.mail.sent[0].text, /Editing stops on Monday, December 28 unless/);
  assert.match(s.mail.operator.find(m => /a payment failed for/.test(m.raw)).raw, /Editing stops on December 28 unless/);
});

// ─── Once for a failed bill ─────────────────────────────────────────────────

test('card failed: Stripe is answered first, the five-minute job sends one email with the real day, and it is on the customer\'s page', { skip: d1Skip }, async () => {
  const s = shop();
  assert.equal((await s.failed()).status, 200);
  assert.equal(s.mail.sent.length, 0, 'nothing is sent while Stripe waits');
  assert.deepEqual(s.bills(), [['cardfail:site-1:in_1', 1]]);
  // The whole job, as the schedule runs it.
  await s.during(() => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, s.env));
  assert.equal(s.mail.sent.length, 1);
  const [m] = s.mail.sent;
  assert.deepEqual([m.to, m.from, m.replyTo], ['ben@example.com', { email: FROM, name: 'Kiln' }, REPLIES], 'the sender and reply address of every other email to a customer');
  assert.ok(m.text.includes(`Editing stops on ${dayWords(s.row().access_until, ZONE)} unless`), 'the day on the site\'s own row');
  assert.ok(Math.abs(s.row().access_until - Date.now() - PAST_DUE_GRACE_DAYS * DAY) < 60e3);
  assert.ok(m.text.includes(`press Update the card on the site's row:\n${DASH}\n`));
  assert.deepEqual(s.bills(), [['cardfail:site-1:in_1', 2]]);
  const line = s.env.kiln_cloud.row("SELECT account_id, site_id, \"by\", detail FROM activity WHERE kind = 'email_sent'");
  assert.deepEqual({ ...line }, { account_id: 'acct-ben', site_id: 'site-1', by: 'kiln', detail: '{"mail":"card-failed"}' });
});

test('card failed: one email however often Stripe tries the bill or says it again, and the day it named stays true', { skip: d1Skip }, async () => {
  const s = shop();
  const t = Math.floor(Date.now() / 1000);
  await s.failed('in_1', { created: t, id: 'evt_a' });
  assert.equal((await s.failed('in_1', { created: t, id: 'evt_a' })).json.replayed, true);
  await s.failed('in_1', { created: t + 1 });
  assert.deepEqual(await s.job(), { ...NONE, sent: 1 });
  const day = s.row().access_until;
  for (const [tries, days] of [[2, 3], [3, 5], [4, 12]]) await s.failed('in_1', { created: t + days * 86400, over: { attempt_count: tries } });
  assert.equal(s.row().access_until, day);
  assert.deepEqual(await s.job(), NONE);
  assert.deepEqual(await s.job(Date.now() + 30 * DAY), NONE);
  assert.equal(s.mail.tried, 1);
});

test('card failed: two runs of the job at the same moment send one email', { skip: d1Skip }, async () => {
  const s = shop();
  await s.failed();
  await s.during(() => Promise.all([sendCardFailed(s.env, { operatorId: 'acct-1' }), sendCardFailed(s.env, { operatorId: 'acct-1' })]));
  assert.equal(s.mail.tried, 1);
});

test('card failed: a bill that fails in a later month gets an email of its own', { skip: d1Skip }, async () => {
  const s = shop();
  const t = Math.floor(Date.now() / 1000);
  await s.failed('in_1', { created: t });
  await s.job();
  await s.sub('active', { created: t + 100 });
  assert.equal(s.row().status, 'active');
  await s.failed('in_2', { created: t + 200 });
  assert.deepEqual(await s.job(), { ...NONE, sent: 1 });
  assert.equal(s.mail.sent.length, 2);
  // And one that fails while the bill before it is still not paid, after editing has stopped: said as it is.
  s.side.bills.in_3 = 'open';
  s.env.kiln_cloud.exec("UPDATE sites SET access_until = ? WHERE id = 'site-1'", Date.now() - DAY);
  await s.failed('in_3', { created: t + 300 });
  assert.deepEqual(await s.job(), { ...NONE, sent: 1 });
  assert.match(s.mail.sent[2].text, /Editing is off for now/);
});

// ─── Nobody is written to ───────────────────────────────────────────────────

test('card failed: no email once the bill is paid, whether Stripe\'s notice of it was read here or not', { skip: d1Skip }, async () => {
  const s = shop();
  const t = Math.floor(Date.now() / 1000);
  await s.failed('in_1', { created: t });
  await s.sub('active', { created: t + 60 });
  assert.deepEqual(await s.job(), { ...NONE, dropped: 1 });
  assert.deepEqual(s.bills(), [], 'the bill waits no longer');
  const late = shop();
  await late.failed();
  late.side.bills.in_1 = 'paid';   // paid at Stripe; its notice is still on the way
  assert.deepEqual(await late.job(), { ...NONE, dropped: 1 });
  // The notice of the failure that comes after the payment's changes nothing and sends nothing.
  const old = shop();
  await old.sub('active', { created: t });
  assert.match((await old.failed('in_1', { created: t - 60 })).json.ignored, /older/);
  assert.deepEqual(await old.job(), { ...NONE, dropped: 1 });
  for (const x of [s, late, old]) assert.equal(x.mail.tried, 0);
});

test('card failed: Stripe\'s "past due" getting here before its notice of the failure costs the customer nothing', { skip: d1Skip }, async () => {
  const s = shop();
  const t = Math.floor(Date.now() / 1000);
  await s.sub('past_due', { created: t + 1 });
  assert.match((await s.failed('in_1', { created: t })).json.ignored, /older/);
  assert.deepEqual(await s.job(), { ...NONE, sent: 1 });
});

test('card failed: no email once the subscription is over', { skip: d1Skip }, async () => {
  const s = shop();
  const t = Math.floor(Date.now() / 1000);
  await s.failed('in_1', { created: t });
  await s.sub('canceled', { created: t + 60 });
  assert.deepEqual(await s.job(), { ...NONE, dropped: 1 });
  const late = shop();
  await late.failed();
  late.side.subs.sub_1 = 'canceled';
  assert.deepEqual(await late.job(), { ...NONE, dropped: 1 });
  assert.equal(s.mail.tried + late.mail.tried, 0);
});

test('card failed: no email without an address, to the operator, to another account of theirs, or to an account left off the list; the operator\'s line stays', { skip: d1Skip }, async () => {
  const none = shop({}, { account: { email: null } });
  await none.failed();
  assert.deepEqual([none.bills(), none.mail.tried], [[], 0]);
  assert.deepEqual((await none.during(() => needsYouToday(none.env))).filter(n => n.kind === 'payment_failed').map(n => n.account_id), ['acct-ben']);

  const own = shop({}, { site: { account_id: 'acct-1' } });
  await own.failed();
  const other = shop({}, { account: { github_login: null, email: null, google_sub: 'g-1', google_email: 'Ada@example.com' } });
  await other.failed();
  for (const s of [own, other]) { await s.job(); assert.deepEqual([s.bills(), s.mail.tried], [[], 0]); }

  for (const [reason, same] of [['mine', null], ['same_person', 'acct-1']]) {
    const s = shop();
    s.env.kiln_cloud.exec('INSERT INTO customer_card (account_id, off_list, same_as, updated_at) VALUES (?, ?, ?, 1)', 'acct-ben', reason, same);
    await s.failed();
    await s.job();
    assert.deepEqual([s.bills(), s.mail.tried], [[], 0], reason);
    assert.ok((await s.during(() => needsYouToday(s.env))).some(n => n.kind === 'payment_failed'), `${reason}: the failed payment still shows`);
  }
  // Left off the list between the notice and the job.
  const s = shop();
  await s.failed();
  s.env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list, updated_at) VALUES ('acct-ben', 'mine', 1)");
  assert.deepEqual(await s.job(), { ...NONE, dropped: 1 });
  assert.equal(s.mail.tried, 0);
});

test('card failed: the first payment of a new subscription is not written about: the person is on Stripe\'s page and reads it there', { skip: d1Skip }, async () => {
  const s = shop();
  await s.failed('in_1', { over: { billing_reason: 'subscription_create' } });
  assert.deepEqual([s.bills(), await s.job()], [[], NONE]);
});

test('card failed: a bill that first failed before the setting was on gets no email at a later try', { skip: d1Skip }, async () => {
  for (const until of [Date.now() + 3 * DAY, Date.now() - 3 * DAY]) {
    const s = shop({}, { site: { status: 'past_due', access_until: until } });
    await s.failed('in_1', { over: { attempt_count: 3 } });
    assert.deepEqual([s.bills(), await s.job(), s.mail.tried], [[], NONE, 0]);
    const alert = s.mail.operator.find(m => /a payment failed for/.test(m.raw));
    assert.match(alert.raw, /or write to them/, 'the operator is not told Kiln writes');
    assert.equal((await s.during(() => needsYouToday(s.env))).filter(n => n.kind === 'payment_failed').length, 1);
  }
});

test('card failed: a subscription the site has left behind changes nothing on the site, writes to nobody and tells nobody, with the setting on or off', { skip: d1Skip }, async () => {
  for (const value of ['on', 'off', undefined]) {
    const s = shop({ CARD_FAILED_NOTE: value }, { site: { stripe_subscription_id: 'sub_new' } });
    s.side.subs = { sub_1: 'past_due', sub_new: 'active' };
    const before = { ...s.row() };
    const r = await s.failed();   // sub_1's bill
    assert.deepEqual([r.status, r.json.ignored], [200, 'not the subscription this site is paid by now']);
    assert.deepEqual({ ...s.row() }, before, 'still paid by the new one');
    assert.deepEqual([s.bills(), await s.job(), s.mail.tried, s.mail.operator.length], [[], NONE, 0, 0]);
    assert.equal(s.env.kiln_cloud.row('SELECT COUNT(*) AS n FROM activity').n, 0);
  }
  // Paid again by another one between the notice and the job.
  const s = shop();
  await s.failed();
  s.env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = 'sub_new' WHERE id = 'site-1'");
  assert.deepEqual([await s.job(), s.mail.tried], [{ ...NONE, dropped: 1 }, 0]);
});

test('card failed: only a subscription that is past due or unpaid owes, and none that is set to end is written about', { skip: d1Skip }, async () => {
  const owed = async (status, more = {}) => { const s = shop(); s.side.subs.sub_1 = status; s.side.more = more; return withFetch(answering(s.side), () => stripeBillOwed(s.env, 'in_1', 'sub_1')); };
  for (const status of ['past_due', 'unpaid']) assert.equal(await owed(status), 'owed', status);
  for (const status of ['active', 'trialing', 'paused', 'incomplete', 'incomplete_expired', 'canceled', 'a new word']) assert.equal(await owed(status), 'not_owed', status);
  assert.equal(await owed('past_due', { cancel_at_period_end: true }), 'not_owed');
  assert.equal(await owed('past_due', { cancel_at: Math.floor(Date.now() / 1000) + 86400 }), 'not_owed');
  const s = shop();
  await s.failed();
  s.side.more = { cancel_at_period_end: true };
  assert.deepEqual([await s.job(), s.mail.tried], [{ ...NONE, dropped: 1 }, 0]);
});

// ─── A site we host ─────────────────────────────────────────────────────────

test('card failed: once editing is off, a site we host is told the day it comes down, or that it is down', { skip: d1Skip }, async () => {
  const at = Date.UTC(2026, 11, 21, 17);
  const hosted = async (state, { until = at - 2 * DAY, deployed = at - 90 * DAY } = {}) => {
    const s = shop({ HOSTING_ACCOUNT_ID: 'h', HOSTING_API_TOKEN: 't', HOSTING_SUBDOMAIN: 'sites' }, { site: { plan: 'managed', status: 'past_due', access_until: until, created_at: at - 200 * DAY } });
    if (state) s.env.kiln_cloud.exec('INSERT INTO hosting (site_id, name, url, state, deployed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)', 'site-1', 'club', 'https://club.sites.example', state, deployed);
    await s.failed('in_1', { created: at / 1000 });
    await s.job(at + 60e3);
    return s.mail.sent[0].text.split('\n\n')[1];
  };
  const down = dayWords(at - 2 * DAY + 30 * DAY, ZONE);
  assert.match(await hosted('live'), new RegExp(`Editing is off for now.* It comes down on ${down} unless a payment goes through before then\\.$`));
  assert.match(await hosted('ended', { deployed: null }), /Editing is off for now.* The site is offline too\./);
  // Its day has passed and its owner was never told: it stays up a week from now, so the email names that day.
  assert.match(await hosted('live', { until: at - 40 * DAY }), new RegExp(`It comes down on ${dayWords(at + 60e3 + 7 * DAY, ZONE)} unless`));
  for (const state of [null, 'moved', 'parked', 'removing']) assert.doesNotMatch(await hosted(state), /host the site|offline|comes down/, String(state));
  // While editing is still on, nothing is said about the hosting.
  assert.doesNotMatch(await hosted('live', { until: at + 5 * DAY }), /host the site|comes down/);
});

// ─── A send that fails ──────────────────────────────────────────────────────

test('card failed: a send that fails leaves Stripe answered, is counted, keeps the operator\'s line, and is tried again an hour later', { skip: d1Skip }, async () => {
  const s = shop({ PROBLEM_TALLY: 'on' });
  const now = Date.now();
  s.mail.fail = 1;
  assert.equal((await s.failed()).status, 200);
  assert.deepEqual(await s.job(now), { ...NONE, waiting: 1 });
  assert.deepEqual(s.bills(), [['cardfail:site-1:in_1', 1]], 'it still waits');
  assert.ok(s.env.kiln_cloud.row("SELECT * FROM problem_tally WHERE kind = 'email_not_sent'"), 'the miss is in the problem tally');
  assert.ok((await s.during(() => needsYouToday(s.env))).some(n => n.kind === 'payment_failed'), 'and the operator is still asked');
  assert.equal(s.env.kiln_cloud.row("SELECT COUNT(*) AS n FROM activity WHERE kind = 'email_sent'").n, 0, 'nothing says it went');
  assert.deepEqual(await s.job(now + 5 * 60e3), NONE, 'not every five minutes');
  assert.deepEqual(await s.job(now + HOUR + 1), { ...NONE, sent: 1 });
  assert.equal(s.mail.sent.length, 1);
  // One that never goes is given up after a week, and the operator's line is what is left.
  const never = shop();
  never.mail.fail = Infinity;
  await never.failed();
  await never.job(now + (TRY_DAYS - 1) * DAY);
  assert.equal(never.bills().length, 1);
  await never.job(now + TRY_DAYS * DAY + HOUR);
  assert.equal(never.bills().length, 0);
});

test('card failed: until Stripe says the bill is owed nothing goes, however long that takes; it is asked once an hour', { skip: d1Skip }, async () => {
  const now = Date.now();
  for (const [how, set] of [['no answer', { down: true }], ['too many requests', { code: 429 }], ['may not read', { code: 403 }], ['Stripe\'s own trouble', { code: 500 }]]) {
    const s = shop();
    await s.failed();
    Object.assign(s.side, set);
    assert.deepEqual(await s.job(now + 60e3), { ...NONE, waiting: 1 }, how);
    const asked = s.side.asked.length;
    assert.deepEqual(await s.job(now + 6 * 60e3), NONE, `${how}: not asked every five minutes`);
    assert.equal(s.side.asked.length, asked);
    for (const hours of [2, 30, 100]) assert.deepEqual(await s.job(now + hours * HOUR), { ...NONE, waiting: 1 }, how);
    assert.equal(s.mail.tried, 0, how);
    Object.assign(s.side, { down: false, code: null });
    assert.deepEqual(await s.job(now + 102 * HOUR), { ...NONE, sent: 1 }, `${how}: it goes once Stripe says so`);
  }
  // A bill Stripe does not know is no bill to write about.
  const gone = shop();
  await gone.failed();
  gone.side.code = 404;
  assert.deepEqual([await gone.job(now), gone.bills(), gone.mail.tried], [{ ...NONE, dropped: 1 }, [], 0]);
  const s = shop();
  const owed = (inv, sub) => withFetch(answering(s.side), () => stripeBillOwed(s.env, inv, sub));
  assert.equal(await owed('in_1', 'sub_1'), 'owed');
  assert.equal(await owed('in_1', 'sub_other'), 'not_owed', 'another subscription\'s bill');
  assert.equal(await owed('in_9', 'sub_1'), 'not_owed', 'no such bill');
  for (const status of ['paid', 'void', 'uncollectible']) { s.side.bills.in_1 = status; assert.equal(await owed('in_1', 'sub_1'), 'not_owed', status); }
  for (const [code, says] of [[401, 'refused'], [403, 'refused'], [429, 'unknown'], [500, 'unknown']]) { s.side.code = code; assert.equal(await owed('in_1', 'sub_1'), says, String(code)); }
});

test('card failed: a key that may not read bills is said to the operator once, and again only after it had worked', { skip: d1Skip }, async () => {
  const s = shop();
  const now = Date.now();
  const told = () => s.mail.operator.filter(m => /Subject: Kiln: the Stripe key may not read bills/.test(m.raw));
  s.env.kiln_cloud.exec("INSERT INTO sites (id, account_id, repo, origin, plan, status, created_at, access_until, stripe_subscription_id) VALUES ('site-2', 'acct-ben', 'ben/two', 'https://two.example', 'cloud', 'active', 1, NULL, 'sub_2')");
  await s.failed();
  await s.failed('in_2', { over: { parent: { subscription_details: { subscription: 'sub_2', metadata: { site_id: 'site-2' } } } } });
  s.side.code = 429;
  await s.job(now);
  assert.equal(told().length, 0, 'too many requests is not a key that may not read');
  s.side.code = 403;
  for (const hours of [2, 4, 50]) await s.job(now + hours * HOUR);
  assert.equal(told().length, 1);
  assert.match(told()[0].raw, /Invoices/);
  assert.match(told()[0].raw, /Subscriptions/);
  assert.equal(s.mail.tried, 0);
  s.side.code = null;
  s.side.subs.sub_2 = 'past_due';
  await s.job(now + 52 * HOUR);
  assert.ok(s.mail.sent.length >= 1);
  await s.sub('active', { created: Math.floor(now / 1000) + 10 });
  await s.failed('in_3', { created: Math.floor(now / 1000) + 20 });
  s.side.code = 403;
  await s.job(now + 60 * HOUR);
  assert.equal(told().length, 2);
});

test('card failed: a bill whose lookup always throws takes a place once an hour and is given up after a day', { skip: d1Skip }, async () => {
  const s = shop();
  const now = Date.now();
  await s.failed();
  const prepare = s.env.kiln_cloud.prepare.bind(s.env.kiln_cloud);
  s.env.kiln_cloud.prepare = (q) => { if (/SELECT \* FROM accounts/.test(q)) throw new Error('boom'); return prepare(q); };
  assert.deepEqual(await s.job(now), { ...NONE, waiting: 1 });
  assert.deepEqual(await s.job(now + 5 * 60e3), NONE);
  assert.deepEqual(await s.job(now + 23 * HOUR), { ...NONE, waiting: 1 });
  assert.equal(s.bills().length, 1);
  assert.deepEqual(await s.job(now + 25 * HOUR), { ...NONE, dropped: 1 });
  assert.deepEqual([s.bills(), s.mail.tried], [[], 0]);
});

test('card failed: marks that cannot be written cost Stripe no error and the operator neither the alert nor the line in the record, with the setting on or off', { skip: d1Skip }, async () => {
  for (const value of ['on', 'off']) {
    const s = shop({ CARD_FAILED_NOTE: value });
    const prepare = s.env.kiln_cloud.prepare.bind(s.env.kiln_cloud);
    s.env.kiln_cloud.prepare = (q) => { if (/INSERT INTO gates/.test(q)) throw new Error('D1_ERROR: overloaded'); return prepare(q); };
    const t = Math.floor(Date.now() / 1000);
    assert.equal((await s.failed('in_1', { created: t })).status, 200, value);
    assert.equal(s.row().status, 'past_due');
    assert.deepEqual(s.env.kiln_cloud.all('SELECT kind FROM activity').map(r => r.kind), ['payment_failed']);
    const alerts = () => s.mail.operator.filter(m => /Subject: Kiln: a payment failed for/.test(m.raw));
    assert.equal(alerts().length, 1);
    assert.match(alerts()[0].raw, /or write to them/, 'the bill was not put down, so Kiln does not write');
    // Stripe's next try, the marks back: the alert is not said twice.
    s.env.kiln_cloud.prepare = prepare;
    await s.failed('in_1', { created: t + 100, over: { attempt_count: 2 } });
    assert.equal(alerts().length, 1);
  }
});

// ─── What does not hold it, and the setting ─────────────────────────────────

test('card failed: the notes\' pauses, rest and stop link do not hold a notice about a bill', { skip: d1Skip }, async () => {
  const s = shop();
  const now = Date.now();
  s.env.kiln_cloud.exec("UPDATE accounts SET notes_stopped_at = ?, notes_paused_until = ? WHERE id = 'acct-ben'", now - DAY, now + 5 * DAY);
  s.env.kiln_cloud.exec('INSERT INTO auto_notes_paused (id, at) VALUES (1, ?)', now);
  s.kv.map.set('mail:added:site-1', String(now));
  await s.failed();
  assert.deepEqual(await s.job(), { ...NONE, sent: 1 });
  assert.doesNotMatch(s.mail.sent[0].text, /Stop these emails/);
});

test('card failed: with the setting off or missing nothing is written, read or sent, and the operator\'s notes read as before', { skip: d1Skip }, async () => {
  for (const value of [undefined, 'off', 'yes']) {
    const s = shop({ CARD_FAILED_NOTE: value });
    assert.equal((await s.failed()).status, 200);
    assert.equal(s.row().status, 'past_due');
    assert.deepEqual([s.bills(), await s.job(), s.mail.tried, s.side.asked], [[], NONE, 0, []]);
    const alert = s.mail.operator.find(m => /a payment failed for/.test(m.raw));
    assert.match(alert.raw, /or write to them: https:\/\/app\.example\/admin/);
  }
  // Without a sender there is nothing to send with.
  const mute = shop({ CUSTOMER_MAIL_FROM: undefined });
  await mute.failed();
  assert.deepEqual([mute.bills(), await mute.job()], [[], NONE]);
});

// ─── The operator is not asked to say it again ──────────────────────────────

test('card failed: the operator\'s alert says Kiln emails them, the list rests three days, then says the email went and the draft follows it up', { skip: d1Skip }, async () => {
  const s = shop();
  await s.failed();
  const alert = s.mail.operator.find(m => /a payment failed for/.test(m.raw));
  assert.match(alert.raw.replace(/\r\n/g, ' '), /Kiln emails them about it by itself, once\./);
  assert.doesNotMatch(alert.raw, /write to them/);
  const asked = async (now) => (await s.during(() => needsYouToday(s.env, { now }))).filter(n => n.kind === 'payment_failed');
  const now = Date.now();
  assert.equal((await asked(now)).length, 1, 'until the email has gone the line is there');
  await s.job(now);
  assert.deepEqual(await asked(now + HOUR), []);
  assert.deepEqual(await asked(now + 3 * DAY - 60e3), []);
  const [line] = await asked(now + 3 * DAY + 60e3);
  assert.match(line.detail, /^The last charge for ben\/club did not go through and editing stops on \w+ \d+ unless a later one does\. Kiln emailed them about it on \w+ \d+, and it is still not paid: write to them at ben@example\.com/);
  assert.match((await asked(now + 8 * DAY))[0].detail, /editing stopped on \w+ \d+\. Kiln emailed them/);
  // The draft its Write button opens.
  const { body: page } = await s.during(() => writePage(s.env, new URLSearchParams({ account: 'acct-ben', site: 'site-1', kind: 'payment_failed' }), { dashboard: DASH }));
  assert.equal(page.subject, 'Your Kiln payment still hasn\'t gone through');
  assert.ok(page.text.includes(`We emailed you on ${dayWords(now, ZONE)} because the last charge for ben/club didn't go through. It still hasn't, and editing stops on ${dayWords(s.row().access_until, ZONE)} unless a later one does.`), page.text);
  assert.match(draftFor('payment_failed', { site_label: 'Club', card_note_day: 'Monday, December 21', editing_off: true }).text, /It still hasn't, and editing is off until a payment goes through\./);
});

test('card failed: an email about last month\'s bill does not quiet this month\'s', () => {
  const now = Date.now(), until = now + PAST_DUE_GRACE_DAYS * DAY;
  assert.equal(cardNoteAt({ id: 's', status: 'past_due', access_until: until }, { s: now }), now);
  assert.equal(cardNoteAt({ id: 's', status: 'past_due', access_until: until }, { s: now - 30 * DAY }), null);
  assert.equal(cardNoteAt({ id: 's', status: 'active', access_until: until }, { s: now }), null);
  assert.equal(cardNoteAt({ id: 's', status: 'past_due', access_until: until }, {}), null);
  assert.ok(KEEP_DAYS > 60, 'longer than Stripe goes on trying a bill');
});
