/**
 * What the operator hears about customers (worker/owner-alerts.js): four
 * things as they happen, and one list a morning.
 *
 *   · Each is said once for its happening: a notice from Stripe that arrives
 *     twice, the second notice about the same subscription, a second publish.
 *   · None is said while OWNER_ALERTS is anything but "on", and nothing is
 *     marked then.
 *   · The mark is in the store before the mail goes, and a send that fails is
 *     not tried again.
 *   · The morning list goes once a day, at the first run inside its hours:
 *     not before the hour, not from noon on, not twice. An empty list sends
 *     nothing and the day is marked all the same. A line the operator hid is
 *     left out. It is the list the admin page shows.
 *   · Every mail goes to the operator's own address and to nobody else.
 *
 * The real handlers run over a SQLite-backed D1 stand-in; the mail binding is
 * a stand-in that records what it was given. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { notePublish, needsYouToday } from '../worker/cloud.js';
import { ownerAlertsOn, morningSummary, summaryHour } from '../worker/owner-alerts.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400e3, HOUR = 3600e3;
const SECRET = 'whsec_stripe_endpoint';
const DASH = 'https://app.example';
const OPS = 'ops@example.com';
const ADMIN = `${DASH}/admin`;
const PRICES = { STRIPE_PRICE_CLOUD: 'price_cloud_m', STRIPE_PRICE_CLOUD_YEARLY: 'price_cloud_y', STRIPE_PRICE_MANAGED: 'price_managed_m', STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_y' };

const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};

/** The mail binding: what it was handed (`tried`) and what went (`out`). The first `fail` sends throw. */
const mailbox = ({ fail = 0, onSend = null } = {}) => {
  const out = [], tried = [];
  return { out, tried, binding: { send: async (m) => {
    tried.push({ to: m.to, raw: String(m.raw || '') });
    if (onSend) onSend(m);
    if (tried.length <= fail) throw new Error('quota');
    out.push({ to: m.to, raw: String(m.raw || '') });
  } } };
};
/** A message's Subject as a mail program shows it: a header with letters outside ASCII is encoded (RFC 2047), one word to a line. */
const subject = (m) => ((/^Subject: (.*(?:\r\n .*)*)$/m.exec(m.raw) || [])[1] || '').split('\r\n ')
  .map(w => { const e = /^=\?UTF-8\?B\?(.*)\?=$/.exec(w); return e ? Buffer.from(e[1], 'base64').toString('utf8') : w; }).join('');
const body = (m) => m.raw.split('\r\n\r\n').slice(1).join('\r\n\r\n').trimEnd().split('\r\n');
/** The operator's alerts among what went: their subjects start "Kiln: " (the technical notes start "Kiln billing: "). */
const alerts = (mail, list = mail.out) => list.filter(m => subject(m).startsWith('Kiln: '));
const subjects = (mail) => alerts(mail).map(subject);
const marks = (kv) => [...kv.map.keys()].filter(k => k.startsWith('oalert:')).sort();
/** Nothing that was handed to the binding is addressed to anybody but the operator. */
function onlyToOperator(mail) {
  for (const m of mail.tried) {
    assert.equal(m.to, OPS, 'the envelope is the operator\'s');
    assert.deepEqual(m.raw.split('\r\n\r\n')[0].split('\r\n').filter(h => /^(to|cc|bcc):/i.test(h)), [`To: <${OPS}>`], 'and so is the only address in the headers');
  }
}

/** A service that sells through Stripe, with one customer (ben-example) whose site is on free days. */
function shop(extra = {}, box = mailbox()) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { STRIPE_SECRET_KEY: 'sk_test_kiln', STRIPE_WEBHOOK_SECRET: SECRET, CLOUD_DASHBOARD: DASH, ...PRICES, NOTIFY: box.binding, NOTIFY_TO: OPS, OWNER_ALERTS: 'on', ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com' });
  return { env, kv, mail: box };
}
const club = (env, over = {}) => addSite(env, { id: 'site-1', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', name: 'Rowing Club', status: 'trialing', ...over });
const paidClub = (env, over = {}) => {
  club(env, { status: 'active', ...over });
  env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = 'sub_1', stripe_customer_id = 'cus_1' WHERE id = 'site-1'");
};

const sign = (text, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${text}`).digest('hex')}`;
let seq = 0, tick = Math.floor(Date.now() / 1000) - 600;
/** A notice from Stripe, each made a second after the one before. */
const event = (type, object, { id = `evt_oa_${++seq}` } = {}) => JSON.stringify({ id, object: 'event', type, created: ++tick, data: { object } });
async function deliver(env, text) {
  const res = await quiet(() => worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': sign(text) }, body: text }), env));
  assert.equal(res.status, 200);
  return res.json();
}
const END = Math.floor((Date.now() + 30 * DAY) / 1000);
const subscription = (over = {}) => ({
  id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', cancel_at_period_end: false, cancel_at: null, ended_at: null,
  metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: END, price: { id: 'price_cloud_m' } }] }, ...over,
});
const checkout = (over = {}) => ({ id: 'cs_1', object: 'checkout.session', mode: 'subscription', subscription: 'sub_1', customer: 'cus_1', payment_status: 'paid', client_reference_id: 'site-1', metadata: { site_id: 'site-1' }, ...over });
const invoice = (id = 'in_1') => ({ id, object: 'invoice', subscription: 'sub_1', parent: { subscription_details: { subscription: 'sub_1', metadata: { site_id: 'site-1' } } } });
const dayWords = (ms, timeZone = 'America/New_York') => new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone });

test('the switch: on only when OWNER_ALERTS is exactly "on" and there is a store for the marks', () => {
  const KILN = fakeKV();
  assert.equal(ownerAlertsOn({ OWNER_ALERTS: 'on', KILN }), true);
  for (const v of [undefined, '', 'off', 'On', 'yes', '1', 'true']) assert.equal(ownerAlertsOn({ OWNER_ALERTS: v, KILN }), false, String(v));
  assert.equal(ownerAlertsOn({ OWNER_ALERTS: 'on' }), false, 'no store, no marks, no alerts');
  assert.equal(ownerAlertsOn(undefined), false);
});

test('subscribed: said once, whichever of Stripe\'s two notices comes first and however often they come', { skip: d1Skip }, async () => {
  const { env, kv, mail } = shop();
  club(env);
  const paid = event('checkout.session.completed', checkout());
  await deliver(env, paid);
  assert.deepEqual(subjects(mail), ['Kiln: @ben-example subscribed (Kiln Cloud, Rowing Club)']);
  const said = body(alerts(mail)[0]);
  assert.match(said[0], /^@ben-example now pays for Rowing Club: Kiln Cloud\b(?! \+)/);
  assert.equal(said.at(-1), `Write and say thank you while it is fresh: ${ADMIN}`, 'the last line says what to do and gives the admin page');
  assert.deepEqual(marks(kv), ['oalert:subscribed:site-1:sub_1']);
  assert.ok(Math.abs(kv.expires.get('oalert:subscribed:site-1:sub_1') - (Date.now() / 1000 + 400 * 86400)) < 120, 'the mark is kept 400 days');
  // The same notice again, the same checkout in a new notice, and the subscription's own notice: nothing more.
  await deliver(env, paid);
  await deliver(env, event('checkout.session.completed', checkout()));
  await deliver(env, event('customer.subscription.created', subscription()));
  await deliver(env, event('customer.subscription.updated', subscription()));
  assert.equal(alerts(mail).length, 1, 'once');
  // A renewal is not a subscription that began, even long after the mark is gone.
  kv.map.delete('oalert:subscribed:site-1:sub_1');
  const later = END + 30 * 86400;
  await deliver(env, event('customer.subscription.updated', subscription({ items: { data: [{ current_period_end: later, price: { id: 'price_cloud_m' } }] } })));
  assert.equal(alerts(mail).length, 1, 'a renewal says nothing');
  onlyToOperator(mail);

  // The other order: the subscription's notice first, then the checkout.
  const other = shop();
  club(other.env);
  await deliver(other.env, event('customer.subscription.created', subscription()));
  assert.deepEqual(subjects(other.mail), ['Kiln: @ben-example subscribed (Kiln Cloud, Rowing Club)']);
  await deliver(other.env, event('checkout.session.completed', checkout()));
  assert.equal(alerts(other.mail).length, 1, 'once');
  // The technical note is still sent, as before.
  assert.ok(other.mail.out.some(m => subject(m).startsWith('Kiln billing: customer.subscription.created')), 'the billing note stays');
  onlyToOperator(other.mail);
});

test('cancelling: said once when a subscription is set to end, with the day it is paid until, and not when that is undone', { skip: d1Skip }, async () => {
  const { env, kv, mail } = shop();
  paidClub(env);
  const ending = () => subscription({ cancel_at_period_end: true, cancel_at: END });
  await deliver(env, event('customer.subscription.updated', ending()));
  const day = dayWords(END * 1000);
  assert.deepEqual(subjects(mail), [`Kiln: @ben-example is cancelling Rowing Club (paid until ${day})`]);
  const said = body(alerts(mail)[0]);
  assert.equal(said[0], `@ben-example set the subscription for Rowing Club to end. It is paid until ${day}, and editing stops then.`);
  assert.equal(said.at(-1), `Write and ask why, and keep the answer on their card: ${ADMIN}`);
  assert.deepEqual(marks(kv), [`oalert:cancelling:site-1:sub_1:${END * 1000}`]);
  await deliver(env, event('customer.subscription.updated', ending()));
  assert.equal(alerts(mail).length, 1, 'the notice again says nothing');
  // Set back: nothing is said. Set to end again in the same period: it was said already.
  await deliver(env, event('customer.subscription.updated', subscription()));
  assert.equal(alerts(mail).length, 1, 'an undo says nothing');
  await deliver(env, event('customer.subscription.updated', ending()));
  assert.equal(alerts(mail).length, 1, 'the same ending is said once');
  onlyToOperator(mail);
});

test('a payment that failed: said once for an invoice, and again for the next invoice', { skip: d1Skip }, async () => {
  const { env, kv, mail } = shop();
  paidClub(env);
  await deliver(env, event('invoice.payment_failed', invoice('in_1')));
  assert.deepEqual(subjects(mail), ['Kiln: a payment failed for Rowing Club']);
  const said = body(alerts(mail)[0]);
  assert.match(said[0], /^The last charge for Rowing Club \(@ben-example\) did not go through\. Editing stops on [A-Z][a-z]+ \d+ unless a later one does\.$/);
  assert.equal(said.at(-1), `Look at the subscription in Stripe, or write to them: ${ADMIN}`);
  assert.deepEqual(marks(kv), ['oalert:payment_failed:site-1:in_1']);
  await deliver(env, event('invoice.payment_failed', invoice('in_1')));
  assert.equal(alerts(mail).length, 1, 'Stripe trying the same invoice again says nothing more');
  await deliver(env, event('invoice.payment_failed', invoice('in_2')));
  assert.equal(alerts(mail).length, 2, 'the next invoice is another happening');
  assert.ok(mail.out.some(m => subject(m) === 'Kiln billing: invoice.payment_failed → past_due'), 'the billing note stays');
  onlyToOperator(mail);
});

test('a payment that failed: Stripe\'s "past due" coming first tells the operator, once for the invoice whichever notice is first', { skip: d1Skip }, async () => {
  const pastDue = (over = {}) => event('customer.subscription.updated', subscription({ status: 'past_due', latest_invoice: 'in_1', ...over }));
  // Made before the "past due" and delivered after it: older than the last change, so it says nothing by itself.
  const failedEarlier = event('invoice.payment_failed', invoice('in_1'));
  const { env, kv, mail } = shop();
  paidClub(env);
  await deliver(env, pastDue());
  assert.deepEqual(subjects(mail), ['Kiln: a payment failed for Rowing Club']);
  assert.match(body(alerts(mail)[0])[0], /^The last charge for Rowing Club \(@ben-example\) did not go through\. Editing stops on [A-Z][a-z]+ \d+ unless a later one does\.$/);
  assert.equal(body(alerts(mail)[0]).at(-1), `Look at the subscription in Stripe, or write to them: ${ADMIN}`, 'CARD_FAILED_NOTE off: nobody is emailed by itself');
  assert.equal((await deliver(env, failedEarlier)).ignored, 'older than the last change');
  await deliver(env, pastDue());
  assert.equal(alerts(mail).length, 1, 'said once');
  assert.deepEqual(marks(kv), ['oalert:payment_failed:site-1:in_1']);
  onlyToOperator(mail);
  // The other order: still one.
  const other = shop();
  paidClub(other.env);
  await deliver(other.env, event('invoice.payment_failed', invoice('in_1')));
  await deliver(other.env, pastDue());
  assert.equal(alerts(other.mail).length, 1);
  // A subscription that is only paused has no failed charge; an unpaid one was past due before.
  for (const status of ['paused', 'unpaid']) {
    const quietOne = shop();
    paidClub(quietOne.env);
    await deliver(quietOne.env, pastDue({ status }));
    assert.deepEqual(subjects(quietOne.mail), [], status);
  }
  // Where Kiln emails the customer about it by itself, the alert says so, as it does from the failed charge.
  const told = shop({ CARD_FAILED_NOTE: 'on', CUSTOMER_MAIL_FROM: 'hello@example.com' });
  paidClub(told.env);
  await deliver(told.env, pastDue());
  assert.match(body(alerts(told.mail)[0]).at(-1), /^Kiln emails them about it by itself, once\./);
});

test('the first change published on free days: said once, and only for a site that is on free days and had no publish before', { skip: d1Skip }, async () => {
  const { env, kv, mail } = shop();
  club(env);
  const now = Date.now();
  await notePublish(env, 'ben-example/club', { now });
  assert.deepEqual(subjects(mail), ['Kiln: first change published on Rowing Club (on free days)']);
  const said = body(alerts(mail)[0]);
  assert.equal(said[0], '@ben-example published a first change on Rowing Club. The site is on free days and nobody pays for it yet.');
  assert.equal(said.at(-1), `A good moment to write and ask how it is going: ${ADMIN}`);
  assert.deepEqual(marks(kv), ['oalert:first_publish:site-1']);
  await notePublish(env, 'ben-example/club', { now: now + 5 * 60e3 });
  await notePublish(env, 'Ben-Example/Club', { now: now + 10 * 60e3 });
  assert.equal(alerts(mail).length, 1, 'a second publish says nothing');
  onlyToOperator(mail);

  // A site that is paid for, one whose free days are over, and one that was published to before: nothing.
  for (const over of [{ status: 'active', stripe_subscription_id: 'sub_1' }, { status: 'canceled' }, { last_publish: now - DAY }, { stripe_subscription_id: 'sub_1' }]) {
    const w = shop();
    club(w.env, over);
    await notePublish(w.env, 'ben-example/club', { now });
    assert.deepEqual(subjects(w.mail), [], JSON.stringify(over));
    assert.deepEqual(marks(w.kv), []);
  }
});

test('the mark is written before the mail goes, and a send that fails is not tried again', { skip: d1Skip }, async () => {
  let kv;
  const seen = [];
  const box = mailbox({ fail: 1, onSend: (m) => { if (/^Subject: Kiln: /m.test(String(m.raw))) seen.push(kv.map.has('oalert:first_publish:site-1')); } });
  const w = shop({}, box);
  kv = w.kv;
  club(w.env);
  const now = Date.now();
  await hushed(() => notePublish(w.env, 'ben-example/club', { now }));
  assert.equal(box.tried.length, 1, 'handed to the binding once');
  assert.equal(box.out.length, 0, 'and it did not go');
  assert.deepEqual(seen, [true], 'the mark was there before the send');
  // What a retry would be: the site still has no mail about it, and still none is tried.
  w.env.kiln_cloud.exec("UPDATE sites SET last_publish = NULL WHERE id = 'site-1'");
  await hushed(() => notePublish(w.env, 'ben-example/club', { now: now + 5 * 60e3 }));
  assert.equal(box.tried.length, 1, 'not tried twice');
  onlyToOperator(box);
});

test('while OWNER_ALERTS is off nothing is said and nothing is marked; the billing notes go as before', { skip: d1Skip }, async () => {
  for (const setting of [undefined, 'off', 'On']) {
    const { env, kv, mail } = shop({ OWNER_ALERTS: setting });
    club(env);
    await notePublish(env, 'ben-example/club');
    await deliver(env, event('checkout.session.completed', checkout()));
    await deliver(env, event('customer.subscription.updated', subscription()));
    await deliver(env, event('customer.subscription.updated', subscription({ cancel_at_period_end: true, cancel_at: END })));
    await deliver(env, event('customer.subscription.updated', subscription()));
    await deliver(env, event('invoice.payment_failed', invoice('in_1')));
    assert.deepEqual(await morningSummary(env, { now: Date.parse('2026-12-02T14:00:00Z') }), { sent: false, why: 'off' });
    assert.deepEqual(subjects(mail), [], String(setting));
    assert.deepEqual(marks(kv), [], String(setting));
    assert.ok(mail.out.some(m => subject(m).startsWith('Kiln billing: ')), 'the billing notes are not part of the switch');
    onlyToOperator(mail);
  }
});

/** A service whose operator is ada (acct-1, with a site of her own on free days) and one customer whose last charge failed. */
function morning(extra = {}, { customer = true } = {}) {
  const mail = mailbox(), kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', CLOUD_DASHBOARD: DASH, NOTIFY: mail.binding, NOTIFY_TO: OPS, OWNER_ALERTS: 'on', ...extra });
  const now = Date.now();
  addSite(env, { id: 'site-own', repo: 'ada/own', origin: 'https://own.example', status: 'trialing', created_at: now - 5.5 * DAY, kept: 1, last_publish: now - DAY });
  if (customer) {
    addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', created_at: now - 60 * DAY, last_seen: now - HOUR });
    addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', name: 'Rowing Club', status: 'past_due', stripe_subscription_id: 'sub_ben', access_until: now + 3 * DAY, created_at: now - 50 * DAY, kept: 1, last_publish: now - DAY });
  }
  return { env, kv, mail };
}
const at = (iso) => ({ now: Date.parse(iso) });   // 13:00Z is 8:00 in New York in December
const overview = async (env) => (await quiet(() => worker.fetch(new Request('https://worker.example/admin/cloud/overview', { headers: { Authorization: 'Bearer tok' } }), env))).json();

test('the morning list is the admin page\'s list: the same lines, the operator\'s own account left out', { skip: d1Skip }, async () => {
  const { env } = morning();
  const list = await needsYouToday(env);
  assert.deepEqual(list.map(n => [n.kind, n.account_id, n.who]), [['payment_failed', 'acct-ben', '@ben-example']], 'the operator\'s own site on free days is nobody to write to');
  assert.deepEqual(JSON.parse(JSON.stringify(list)), (await overview(env)).needs_you);
});

test('the morning list: once a day at the first run inside its hours, not before the hour, not from noon on', { skip: d1Skip }, async () => {
  const { env, kv, mail } = morning();
  assert.deepEqual(await morningSummary(env, at('2026-12-02T12:55:00Z')), { sent: false, why: 'not the hour' });
  assert.deepEqual([mail.tried.length, marks(kv)], [0, []], 'before 8:00 nothing is sent or marked');
  assert.deepEqual(await morningSummary(env, at('2026-12-02T13:00:00Z')), { sent: true, people: 1, lines: 1 });
  assert.deepEqual(subjects(mail), ['Kiln: 1 person to write to today']);
  const [line] = await needsYouToday(env);
  assert.deepEqual(body(mail.out[0]), [`- ${line.label}: @ben-example. ${line.detail}`, '', `Write to them from the admin page: ${ADMIN}`]);
  assert.match(line.detail, /Rowing Club/);
  assert.deepEqual(marks(kv), ['oalert:summary:2026-12-02']);
  for (const again of ['2026-12-02T13:05:00Z', '2026-12-02T16:55:00Z']) assert.deepEqual(await morningSummary(env, at(again)), { sent: false, why: 'sent today' });
  assert.equal(mail.tried.length, 1, 'not twice');
  // The next day: a first run at noon is too late and marks nothing; one at 11:55 sends.
  assert.deepEqual(await morningSummary(env, at('2026-12-03T17:00:00Z')), { sent: false, why: 'not the hour' });
  assert.deepEqual(await morningSummary(env, at('2026-12-03T23:30:00Z')), { sent: false, why: 'not the hour' });
  assert.equal(mail.tried.length, 1);
  assert.deepEqual(await morningSummary(env, at('2026-12-03T16:55:00Z')), { sent: true, people: 1, lines: 1 });
  assert.deepEqual(marks(kv), ['oalert:summary:2026-12-02', 'oalert:summary:2026-12-03']);
  assert.equal(mail.tried.length, 2);
  onlyToOperator(mail);
});

test('the morning list: with nobody to write to nothing is sent, and the day is marked all the same', { skip: d1Skip }, async () => {
  const { env, kv, mail } = morning({}, { customer: false });
  assert.deepEqual(await morningSummary(env, at('2026-12-02T14:00:00Z')), { sent: false, why: 'nobody' });
  assert.deepEqual([mail.tried.length, marks(kv)], [0, ['oalert:summary:2026-12-02']]);
  // Somebody to write to turns up later that morning: the day has had its look.
  const now = Date.now();
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', created_at: now - 60 * DAY, last_seen: now - HOUR });
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/club', status: 'past_due', stripe_subscription_id: 'sub_ben', access_until: now + 3 * DAY, created_at: now - 50 * DAY, kept: 1, last_publish: now - DAY });
  assert.equal((await needsYouToday(env)).length, 1);
  assert.deepEqual(await morningSummary(env, at('2026-12-02T15:00:00Z')), { sent: false, why: 'sent today' });
  assert.equal(mail.tried.length, 0);
});

test('the morning list leaves out a line the operator hid', { skip: d1Skip }, async () => {
  const { env, kv, mail } = morning();
  const now = Date.now();
  addAccount(env, { id: 'acct-two', email: 'two@example.com', created_at: now - 60 * DAY, last_seen: now - HOUR });
  addSite(env, { id: 'site-two', account_id: 'acct-two', repo: 'ben-example/two', origin: 'https://two.example', name: 'Chess Club', status: 'past_due', stripe_subscription_id: 'sub_two', access_until: now + 2 * DAY, created_at: now - 50 * DAY, kept: 1, last_publish: now - DAY });
  const both = await needsYouToday(env);
  assert.equal(both.length, 2);
  const hidden = both.find(n => n.account_id === 'acct-ben');
  await kv.put(`nhide:${hidden.key}`, JSON.stringify({ at: now, until: now + 30 * DAY }));
  assert.deepEqual(await morningSummary(env, at('2026-12-02T13:00:00Z')), { sent: true, people: 1, lines: 1 });
  assert.deepEqual(subjects(mail), ['Kiln: 1 person to write to today']);
  assert.doesNotMatch(mail.out[0].raw, /Rowing Club|ben-example\./);
  assert.match(body(mail.out[0])[0], /^- .+: two@example\.com\. .*Chess Club/);
  // Shown again, both are listed the next day, counted as two people.
  kv.map.delete(`nhide:${hidden.key}`);
  assert.deepEqual(await morningSummary(env, at('2026-12-03T13:00:00Z')), { sent: true, people: 2, lines: 2 });
  assert.equal(subject(mail.out[1]), 'Kiln: 2 people to write to today');
  onlyToOperator(mail);
});

test('the morning list keeps the operator\'s hour and time zone', { skip: d1Skip }, async () => {
  assert.deepEqual(['', ' ', 'x', '12', '13', '-1', '7.5', undefined].map(v => summaryHour({ OPERATOR_SUMMARY_HOUR: v })), Array(8).fill(8));
  assert.deepEqual(['0', '7', ' 10 ', '11'].map(v => summaryHour({ OPERATOR_SUMMARY_HOUR: v })), [0, 7, 10, 11]);
  const ten = morning({ OPERATOR_SUMMARY_HOUR: '10' });
  assert.equal((await morningSummary(ten.env, at('2026-12-02T14:30:00Z'))).sent, false, '9:30 is before 10');
  assert.equal((await morningSummary(ten.env, at('2026-12-02T15:00:00Z'))).sent, true);
  const berlin = morning({ OPERATOR_TIMEZONE: 'Europe/Berlin' });
  assert.equal((await morningSummary(berlin.env, at('2026-12-02T06:59:00Z'))).sent, false, '7:59 in Berlin');
  assert.equal((await morningSummary(berlin.env, at('2026-12-02T07:00:00Z'))).sent, true, '8:00 in Berlin');
  assert.equal((await morningSummary(berlin.env, at('2026-12-02T13:00:00Z'))).sent, false, 'and not again at 8:00 in New York');
  // A day is the operator's day: 23:30 UTC on the 2nd is already the 3rd in Tokyo, 8:30 in the morning.
  const tokyo = morning({ OPERATOR_TIMEZONE: 'Asia/Tokyo' });
  assert.equal((await morningSummary(tokyo.env, at('2026-12-02T23:30:00Z'))).sent, true);
  assert.deepEqual(marks(tokyo.kv), ['oalert:summary:2026-12-03']);
});

test('the five-minute job sends the morning list, once, and not while the switch is off', { skip: d1Skip }, async () => {
  // A time zone where it is five in the morning now, and a summary hour of 0: inside the hours whenever this runs.
  const utc = new Date().getUTCHours();
  const behind = utc - 5 <= 12 ? utc - 5 : utc - 29;   // hours behind UTC, -14 to 12
  const zone = behind === 0 ? 'Etc/GMT' : `Etc/GMT${behind > 0 ? '+' : '-'}${Math.abs(behind)}`;
  const run = (env) => hushed(() => quiet(() => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env)));
  const on = morning({ OPERATOR_TIMEZONE: zone, OPERATOR_SUMMARY_HOUR: '0' });
  await run(on.env);
  assert.deepEqual(subjects(on.mail), ['Kiln: 1 person to write to today']);
  await run(on.env);
  assert.equal(alerts(on.mail).length, 1, 'the next run says nothing more');
  onlyToOperator(on.mail);
  const off = morning({ OPERATOR_TIMEZONE: zone, OPERATOR_SUMMARY_HOUR: '0', OWNER_ALERTS: 'off' });
  await run(off.env);
  assert.deepEqual([subjects(off.mail), marks(off.kv)], [[], []]);
});

test('the morning list: a person with a follow-up due is one line that says what else is so, a failed payment stays its own line, and an account left off the list is nobody', { skip: d1Skip }, async () => {
  const { env, mail } = morning({ CUSTOMER_CARD: 'on' });
  // One clock for the whole test: the list and the mail are both read at 8:00 in New York, and cy's free days are counted from then.
  const now = Date.parse('2026-12-02T13:00:00Z');
  // cy: free days that end within two days, and a next step that is due. ben, whose payment failed, has one due too.
  addAccount(env, { id: 'acct-cy', github_login: 'cy-example', email: 'cy@example.com', created_at: now - 61 * DAY, last_seen: now - HOUR });   // older than ben, so listed after him
  addSite(env, { id: 'site-cy', account_id: 'acct-cy', repo: 'cy-example/shop', origin: 'https://shop.example', name: 'Corner Shop', status: 'trialing', created_at: now - 7 * DAY + 5 * HOUR, kept: 1, last_publish: now - DAY });
  for (const id of ['acct-cy', 'acct-ben']) env.kiln_cloud.exec('INSERT INTO customer_card (account_id, next_step, next_step_on, updated_at) VALUES (?, ?, ?, ?)', id, 'ask about the menu', '2026-01-01', 1);
  // The operator's test sign-up from another address: somebody to say hello to, until it is left off the list.
  addAccount(env, { id: 'acct-test', email: 'op@example.org', created_at: now - 2 * DAY });
  assert.ok((await needsYouToday(env, { now })).some(n => n.account_id === 'acct-test'));
  env.kiln_cloud.exec('INSERT INTO customer_card (account_id, off_list, updated_at) VALUES (?, ?, ?)', 'acct-test', 'mine', 1);

  const list = await needsYouToday(env, { now });
  assert.deepEqual(list.map(n => [n.kind, n.account_id, n.also?.length]), [['payment_failed', 'acct-ben', undefined], ['follow_up_due', 'acct-ben', undefined], ['follow_up_due', 'acct-cy', 1]]);
  assert.deepEqual(await morningSummary(env, { now }), { sent: true, people: 2, lines: 3 });
  assert.deepEqual(subjects(mail), ['Kiln: 2 people to write to today']);
  const said = body(mail.out[0]);
  assert.deepEqual(said.slice(0, 3), [
    `- Payment failed: @ben-example. ${list[0].detail}`,
    `- Follow-up due: @ben-example. ${list[1].detail}`,
    `- Follow-up due (also: ${list[2].also[0]}): @cy-example. ${list[2].detail}`,
  ]);
  assert.match(list[2].also[0], /^Trial ends (today|tomorrow)$/);
  assert.equal(said.some(l => /Corner Shop end on/.test(l)), false, 'the folded line is not said a second time');
  assert.equal(said.some(l => /op@example\.org/.test(l)), false, 'and the account left off the list is not in it');
});
