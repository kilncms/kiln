/**
 * The email a customer gets when a charge fails (worker/card-failed.js,
 * CARD_FAILED_NOTE).
 *
 *   · Stripe's notice is answered at once and only puts the bill down; the
 *     five-minute job sends the email, so a mail that fails costs Stripe
 *     nothing and is tried again an hour later.
 *   · One email for one failed bill, however often Stripe tries it or says it.
 *     A bill of a later month gets its own.
 *   · None once the bill is paid or the subscription is over, none without an
 *     address, none to the operator's own account or one left off the list.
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

/** What Stripe answers when it is asked: `bills` by invoice id, `subs` by subscription id. `down`: it answers nobody. */
const stripeSide = () => ({ bills: { in_1: 'open', in_2: 'open' }, subs: { sub_1: 'past_due' }, down: false, asked: [] });
const answering = (side) => async (url) => {
  if (!String(url).startsWith('https://api.stripe.com/v1')) return undefined;
  side.asked.push(String(url));
  if (side.down) throw new Error('no answer');
  const [, kind, id] = /\/v1\/(invoices|subscriptions)\/([^/?]+)/.exec(String(url)) || [];
  const status = kind === 'invoices' ? side.bills[id] : side.subs[id];
  if (!status) return jsonRes({ error: { message: 'none' } }, 404);
  return jsonRes({ id, status, ...(kind === 'invoices' ? { parent: { subscription_details: { subscription: 'sub_1' } } } : {}) });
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
  const failed = (invoice = 'in_1', { over = {}, ...how } = {}) => say('invoice.payment_failed', { id: invoice, object: 'invoice', billing_reason: 'subscription_cycle', parent: { subscription_details: { subscription: 'sub_1', metadata: { site_id: 'site-1' } } }, ...over }, how);
  const sub = (status, how = {}, over = {}) => say(status === 'canceled' ? 'customer.subscription.deleted' : 'customer.subscription.updated', { id: 'sub_1', object: 'subscription', status, customer: 'cus_1', metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000), price: { id: 'price_cloud' } }] }, ...over }, how);
  /** The part of the five-minute job this is about, at a moment. */
  const job = (now = Date.now()) => during(() => sendCardFailed(env, { now, operatorId: 'acct-1' }));
  const bills = () => env.kiln_cloud.all("SELECT key, n FROM gates WHERE key LIKE 'cardfail:%' ORDER BY key").map(r => [r.key, r.n]);
  const row = () => env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  return { env, kv, mail, side, say, failed, sub, job, bills, row, during };
}
const NONE = { sent: 0, waiting: 0, dropped: 0 };

// ─── The words ──────────────────────────────────────────────────────────────

test('card failed: the email names the site, says what has not been switched off, the day editing stops and the one place to update the card', () => {
  const m = cardFailedMail({ origin: 'https://club.example', stopsAt: Date.UTC(2026, 11, 28, 15), dashboard: 'https://app.kilncms.com' });
  assert.equal(m.subject, 'Your Kiln payment for club.example didn\'t go through');
  assert.equal(m.text, `Hello,

The last charge for club.example didn't go through. Nothing has been switched off yet, and you can keep editing. If no payment has gone through by Monday, December 28, editing stops until one does.

To update your card, open your Kiln account page and press Update the card on the site's row:
https://app.kilncms.com

If something else is going on, reply to this email and tell us.

Kiln
You are getting this because club.example was added to Kiln Cloud with this email address. Reply to this email to reach a person.
${POSTAL}
`);
  assert.match(m.html, /<a href="https:\/\/app\.kilncms\.com"/);
  // A bill that fails after an earlier one was never paid: editing has stopped by then, and it says so.
  const later = cardFailedMail({ origin: 'https://club.example', stopsAt: null, dashboard: 'https://app.kilncms.com' });
  assert.match(later.text, /The last charge for club\.example didn't go through\. Editing is off for now, and it comes back as soon as a payment goes through\./);
  assert.doesNotMatch(later.text, /Nothing has been switched off|keep editing/);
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
  assert.ok(m.text.includes(`by ${dayWords(s.row().access_until)}, editing stops`), 'the day on the site\'s own row');
  assert.ok(Math.abs(s.row().access_until - Date.now() - PAST_DUE_GRACE_DAYS * DAY) < 60e3);
  assert.ok(m.text.includes(`row:\n${DASH}\n`));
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
  for (const days of [3, 5, 12]) await s.failed('in_1', { created: t + days * 86400 });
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

test('card failed: while Stripe cannot be asked the email waits an hour, then goes by the site\'s own record', { skip: d1Skip }, async () => {
  const s = shop();
  const now = Date.now();
  await s.failed();
  s.side.down = true;
  assert.deepEqual(await s.job(now + 5 * 60e3), { ...NONE, waiting: 1 });
  assert.equal(s.mail.tried, 0);
  assert.deepEqual(await s.job(now + HOUR + 60e3), { ...NONE, sent: 1 });
  assert.equal(await hushed(() => withFetch(answering(s.side), () => stripeBillOwed(s.env, 'in_1', 'sub_1'))), 'unknown');
  s.side.down = false;
  const owed = (inv, sub) => withFetch(answering(s.side), () => stripeBillOwed(s.env, inv, sub));
  assert.equal(await owed('in_1', 'sub_1'), 'owed');
  assert.equal(await owed('in_1', 'sub_other'), 'not_owed', 'another subscription\'s bill');
  for (const status of ['paid', 'void', 'uncollectible']) { s.side.bills.in_1 = status; assert.equal(await owed('in_1', 'sub_1'), 'not_owed', status); }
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
  assert.ok(page.text.includes(`We emailed you on ${dayWords(now)} because the last charge for ben/club didn't go through. It still hasn't, and editing stops on ${dayWords(s.row().access_until)} unless a later one does.`), page.text);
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
