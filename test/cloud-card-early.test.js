/**
 * The card asked for after the first published change (CARD_EARLY, engage.js).
 *
 *   · Checkout for a site on its own free days asks Stripe for a trial that
 *     ends when the free days end, so the first charge falls then; when that
 *     end is less than Stripe's 48 hours (and a margin) away, no trial: the
 *     charge is at once, as before.
 *   · Only Stripe's signed notice marks the card. The site stays `trialing`,
 *     now with its subscription, and from then on no free-days reminder, no
 *     expiry and no "trial ended" mail touch it, even past the end.
 *   · A first charge that fails takes the failed-payment path.
 *   · Off, Checkout and the dashboard's list are what they were.
 *
 * The real handlers run over a SQLite-backed D1 stand-in; Stripe is a fetch
 * stand-in that records every call. The real billing API is never called.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { expireStaleTrials, remindEndingTrials } from '../worker/cloud.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const API = 'https://api.stripe.com/v1';
const DAY = 86400e3;
const get = (env, path, token = 'tok') => worker.fetch(new Request(`https://worker.example${path}`, { headers: { Authorization: `Bearer ${token}` } }), env);
const stripe = async (url, init) => {
  if (url === `${API}/checkout/sessions` && init.method === 'POST') return jsonRes({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
};
const sent = (calls) => Object.fromEntries(new URLSearchParams(calls.find(c => c.url === `${API}/checkout/sessions`).body));
const on = (extra = {}) => cloudEnv(fakeKV(), { CARD_EARLY: 'on', ...extra });
const row = (env, id = 'site-1') => env.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', id);
const me = async (env) => Object.fromEntries((await (await get(env, '/cloud/me')).json()).sites.map(s => [s.id, s]));

let seq = 0;
const event = (type, object) => JSON.stringify({ id: `evt_ce_${++seq}`, object: 'event', type, created: Math.floor(Date.now() / 1000), data: { object } });
const sign = (body, secret = 'whsec') => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`; };
const deliver = async (env, body, header = sign(body)) => (await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), env)).status;
const cardTaken = (chargesOn) => event('checkout.session.completed', {
  id: 'cs_1', object: 'checkout.session', mode: 'subscription', payment_status: 'no_payment_required', client_reference_id: 'site-1',
  metadata: { site_id: 'site-1', charges_on: String(chargesOn) }, customer: 'cus_1', subscription: 'sub_1', customer_details: { email: 'ada@example.com' },
});
const mailbox = () => { const out = []; return { out, binding: { send: async (m) => { out.push(m); } } }; };

test('checkout: on free days the trial ends when the free days end; too close to the end, no trial', { skip: d1Skip }, async () => {
  for (const [ago, trial] of [[1 * DAY, true], [4.9 * DAY, true], [5.2 * DAY, false], [6.9 * DAY, false]]) {
    const env = on();
    const created = Date.now() - ago;
    addSite(env, { status: 'trialing', created_at: created });
    await withFetch(stripe, async (calls) => {
      assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
      const p = sent(calls);
      const end = Math.floor((created + 7 * DAY) / 1000);
      if (trial) {
        assert.equal(p['subscription_data[trial_end]'], String(end), `${ago / DAY} days in`);
        assert.equal(p['subscription_data[trial_settings][end_behavior][missing_payment_method]'], 'cancel');
        assert.equal(p.payment_method_collection, 'always');
        assert.equal(p['subscription_data[metadata][charges_on]'], String(end * 1000));
        assert.equal(p['metadata[charges_on]'], String(end * 1000));
      } else {
        for (const k of Object.keys(p)) assert.ok(!/trial|charges_on|payment_method_collection/.test(k), `${ago / DAY} days in: ${k}`);
      }
    });
  }
});

test('checkout: a site already paid for, or one whose free days are over, gets no trial', { skip: d1Skip }, async () => {
  const env = on();
  addSite(env, { status: 'canceled', created_at: Date.now() - 30 * DAY });
  await withFetch(stripe, async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    for (const k of Object.keys(sent(calls))) assert.ok(!/trial|charges_on/.test(k), k);
  });
});

test('off: Checkout asks for exactly what it asked for before, and the list has no card fields', { skip: d1Skip }, async () => {
  for (const value of [undefined, 'off', 'ON']) {
    const env = cloudEnv(fakeKV(), value === undefined ? {} : { CARD_EARLY: value });
    addSite(env, { status: 'trialing', created_at: Date.now() - DAY, last_publish: Date.now() });
    await withFetch(stripe, async (calls) => {
      await get(env, '/cloud/checkout?site=site-1');
      assert.deepEqual(Object.keys(sent(calls)).sort(), ['cancel_url', 'client_reference_id', 'customer_email', 'line_items[0][price]', 'line_items[0][quantity]', 'managed_payments[enabled]',
        'metadata[period]', 'metadata[plan]', 'metadata[site_id]', 'mode', 'subscription_data[metadata][period]', 'subscription_data[metadata][plan]', 'subscription_data[metadata][site_id]', 'success_url']);
    });
    const s = (await me(env))['site-1'];
    for (const k of ['card_added', 'card_ask', 'charges_on']) assert.equal(k in s, false, `${value}: ${k}`);
  }
});

test('the list: the bar is asked for after the first published change, not before, and not when the end is too close', { skip: d1Skip }, async () => {
  const env = on();
  const now = Date.now();
  addSite(env, { id: 'published', origin: 'https://a.example', status: 'trialing', created_at: now - DAY, last_publish: now - 60e3 });
  addSite(env, { id: 'quiet', origin: 'https://b.example', status: 'trialing', created_at: now - DAY });
  addSite(env, { id: 'late', origin: 'https://c.example', status: 'trialing', created_at: now - 6 * DAY, last_publish: now - 60e3 });
  addSite(env, { id: 'paid', origin: 'https://d.example', status: 'active', stripe_subscription_id: 'sub_9', created_at: now - 40 * DAY, last_publish: now });
  const by = await me(env);
  assert.deepEqual([by.published.card_ask, by.published.card_added, by.published.charges_on], [true, false, now - DAY + 7 * DAY]);
  assert.deepEqual([by.quiet.card_ask, by.quiet.charges_on], [false, now - DAY + 7 * DAY]);
  assert.deepEqual([by.late.card_ask, by.late.charges_on], [false, null]);
  assert.deepEqual([by.paid.card_ask, by.paid.card_added, by.paid.charges_on], [false, false, null]);
});

test('webhook: the card is marked from Stripe\'s signed notice alone; a forged notice, Checkout itself or the way back change nothing', { skip: d1Skip }, async () => {
  const env = on();
  const created = Date.now() - DAY, end = created + 7 * DAY;
  addSite(env, { status: 'trialing', created_at: created, last_publish: Date.now() });
  const body = cardTaken(end);
  for (const header of [sign(body, 'whsec_other'), '', 't=1,v1=zz']) assert.equal(await deliver(env, body, header), 400);
  await withFetch(stripe, async () => { await get(env, '/cloud/checkout?site=site-1'); });
  await get(env, '/cloud/me?subscribed=site-1');
  assert.equal(row(env).stripe_subscription_id, null);
  let s = (await me(env))['site-1'];
  assert.deepEqual([s.card_added, s.card_ask, s.subscribed], [false, true, false]);

  assert.equal(await deliver(env, body), 200);
  assert.deepEqual([row(env).status, row(env).stripe_subscription_id, row(env).access_until], ['trialing', 'sub_1', null]);
  s = (await me(env))['site-1'];
  assert.deepEqual([s.card_added, s.card_ask, s.charges_on, s.subscribed, s.editable, s.trial_ends], [true, false, end, true, true, null]);
  assert.equal(JSON.stringify(s).includes('sub_1'), false);

  // Stripe's own word on the subscription keeps it trialing, and its trial_end is the day shown.
  const stripeEnd = Math.floor(end / 1000) + 60;
  assert.equal(await deliver(env, event('customer.subscription.created', {
    id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'trialing', trial_end: stripeEnd, cancel_at_period_end: false, cancel_at: null, ended_at: null,
    metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: stripeEnd, price: { id: 'price_cloud' } }] },
  })), 200);
  assert.equal(row(env).status, 'trialing');
  assert.equal((await me(env))['site-1'].charges_on, stripeEnd * 1000);
});

test('webhook: a paid checkout without the service\'s day (a card taken at once) is active, as before', { skip: d1Skip }, async () => {
  const env = on();
  addSite(env, { status: 'trialing', created_at: Date.now() - 6 * DAY });
  const body = event('checkout.session.completed', { id: 'cs_2', object: 'checkout.session', mode: 'subscription', payment_status: 'paid', client_reference_id: 'site-1', metadata: { site_id: 'site-1' }, customer: 'cus_1', subscription: 'sub_2' });
  assert.equal(await deliver(env, body), 200);
  assert.equal(row(env).status, 'active');
});

test('with a card: no "ends in two days" mail, no expiry, no "trial ended" mail, and editing stays on past the end', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, CUSTOMER_MAIL_FROM: 'kiln@example.com' });
  const now = Date.now();
  // Two days before the end (the reminder's window), with a card and without one.
  addSite(env, { id: 'site-1', origin: 'https://card.example', status: 'trialing', created_at: now - 5.5 * DAY });
  addSite(env, { id: 'bare', origin: 'https://bare.example', status: 'trialing', created_at: now - 5.5 * DAY });
  assert.equal(await deliver(env, cardTaken(now + 1.5 * DAY)), 200);
  assert.equal(await remindEndingTrials(env, now), 1, 'only the site without a card');
  // The clock moved past the end of both sites' free days.
  env.kiln_cloud.exec('UPDATE sites SET created_at = ?', now - 8 * DAY);
  mail.out.length = 0;
  await expireStaleTrials(env);
  assert.equal(row(env).status, 'trialing', 'the site with a card keeps editing');
  assert.equal(row(env, 'bare').status, 'canceled');
  const toCard = mail.out.filter(m => JSON.stringify(m).includes('card.example'));
  assert.equal(toCard.length, 0, 'nothing about the site with a card');
  assert.ok(mail.out.some(m => JSON.stringify(m).includes('bare.example')), 'the site without one was told');
  assert.equal((await me(env))['site-1'].editable, true);
});

test('with a card: a first charge that fails takes the failed-payment path', { skip: d1Skip }, async () => {
  const env = on();
  addSite(env, { status: 'trialing', created_at: Date.now() - 7.5 * DAY });
  assert.equal(await deliver(env, cardTaken(Date.now() - 0.5 * DAY)), 200);
  assert.equal(await deliver(env, event('invoice.payment_failed', { id: 'in_1', object: 'invoice', parent: { subscription_details: { subscription: 'sub_1', metadata: { site_id: 'site-1' } } } })), 200);
  const r = row(env);
  assert.equal(r.status, 'past_due');
  assert.ok(Number(r.access_until) > Date.now(), 'grace days, while Stripe tries the card again');
  const s = (await me(env))['site-1'];
  assert.deepEqual([s.card_added, s.editable], [false, true]);
});

// The security read (M1, M2): two payment pages finished for one site, and a card cancelled during the trial.
const stripeRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const withStripe = async (answers, fn) => {
  const calls = [], was = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const call = { method: init.method || 'GET', url: String(url), body: init.body ? String(init.body) : '' };
    calls.push(call);
    const hit = answers[`${call.method} ${call.url}`];
    return hit ? stripeRes(hit) : stripeRes({ error: { message: 'not stubbed' } }, 404);
  };
  try { await fn(); } finally { globalThis.fetch = was; }
  return calls;
};
const nowS = () => Math.floor(Date.now() / 1000);
const subEvent = (type, id, extra = {}) => event(type, {
  id, object: 'subscription', customer: 'cus_1', status: 'trialing', cancel_at_period_end: false, cancel_at: null, ended_at: null, created: nowS(),
  metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: nowS() + 5 * 86400, price: { id: 'price_cloud' } }] }, ...extra,
});
const session = (sub, extra = {}) => event('checkout.session.completed', {
  id: `cs_${sub}`, object: 'checkout.session', mode: 'subscription', client_reference_id: 'site-1', customer: 'cus_1', subscription: sub, invoice: `in_${sub}`, ...extra,
});
const toldOperator = (mail, re) => mail.out.filter(m => m.to === 'op@example.com' && re.test(m.raw));

test('M1: a second payment page finished in the trial is cancelled at once, free; the first subscription stays (the sessions come first)', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com' });
  const created = Date.now() - DAY, end = created + 7 * DAY, endS = Math.floor(end / 1000);
  addSite(env, { status: 'trialing', created_at: created, last_publish: Date.now() });
  assert.equal(await deliver(env, cardTaken(end)), 200);
  const calls = await withStripe({
    [`GET ${API}/subscriptions/sub_9`]: { id: 'sub_9', status: 'trialing' },
    [`DELETE ${API}/subscriptions/sub_9`]: { id: 'sub_9', status: 'canceled', ended_at: nowS() },
  }, async () => {
    assert.equal(await deliver(env, session('sub_9', { payment_status: 'no_payment_required', metadata: { site_id: 'site-1', charges_on: String(end) } })), 200);
    // The newcomer's own notices after it: nothing more is cancelled, nothing is recorded.
    assert.equal(await deliver(env, subEvent('customer.subscription.created', 'sub_9', { trial_end: endS })), 200);
    assert.equal(await deliver(env, subEvent('customer.subscription.deleted', 'sub_9', { status: 'canceled', ended_at: nowS() })), 200);
    // The first one's own notice still lands.
    assert.equal(await deliver(env, subEvent('customer.subscription.updated', 'sub_1', { trial_end: endS })), 200);
  });
  assert.deepEqual(calls.filter(c => c.method === 'DELETE').map(c => c.url), [`${API}/subscriptions/sub_9`]);
  assert.equal(calls.some(c => c.url.includes('/refunds') || c.url.includes('/invoice_payments')), false, 'nothing was charged, so nothing is refunded');
  assert.deepEqual([row(env).status, row(env).stripe_subscription_id], ['trialing', 'sub_1']);
  const told = toldOperator(mail, /second subscription/);
  assert.equal(told.length, 1);
  assert.match(told[0].raw, /sub_9, cancel: cancelled/);
  assert.equal((await me(env))['site-1'].card_added, true);
});

test('M1: the newcomer\'s subscription notice comes first; one charged at once is cancelled and its charge refunded, once', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com' });
  addSite(env, { status: 'trialing', created_at: Date.now() - 6 * DAY });
  assert.equal(await deliver(env, session('sub_2', { payment_status: 'paid', metadata: { site_id: 'site-1' } })), 200);
  assert.deepEqual([row(env).status, row(env).stripe_subscription_id], ['active', 'sub_2']);
  const calls = await withStripe({
    [`GET ${API}/subscriptions/sub_3`]: { id: 'sub_3', status: 'active' },
    [`DELETE ${API}/subscriptions/sub_3`]: { id: 'sub_3', status: 'canceled', ended_at: nowS() },
    [`GET ${API}/invoice_payments?invoice=in_sub_3`]: { data: [{ status: 'paid', payment: { type: 'payment_intent', payment_intent: 'pi_3' } }] },
    [`POST ${API}/refunds`]: { id: 're_3', status: 'succeeded' },
  }, async () => {
    assert.equal(await deliver(env, subEvent('customer.subscription.created', 'sub_3', { status: 'active', latest_invoice: 'in_sub_3' })), 200);
    assert.equal(await deliver(env, session('sub_3', { payment_status: 'paid', metadata: { site_id: 'site-1' } })), 200);
    assert.equal(await deliver(env, subEvent('customer.subscription.updated', 'sub_3', { status: 'active', latest_invoice: 'in_sub_3' })), 200);
  });
  assert.equal(calls.filter(c => c.method === 'DELETE').length, 1);
  const refunds = calls.filter(c => c.url === `${API}/refunds`);
  assert.equal(refunds.length, 1);
  assert.equal(new URLSearchParams(refunds[0].body).get('payment_intent'), 'pi_3');
  assert.deepEqual([row(env).status, row(env).stripe_subscription_id], ['active', 'sub_2']);
  const told = toldOperator(mail, /second subscription/);
  assert.equal(told.length, 1);
  assert.match(told[0].raw, /refund of its first invoice: refunded/);
});

test('M1: a subscription that cannot be cancelled is not recorded, and the operator is asked to do it by hand', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com' });
  addSite(env, { status: 'trialing', created_at: Date.now() - 6 * DAY });
  assert.equal(await deliver(env, session('sub_2', { payment_status: 'paid', metadata: { site_id: 'site-1' } })), 200);
  await withStripe({}, async () => { assert.equal(await deliver(env, subEvent('customer.subscription.created', 'sub_4', { status: 'trialing' })), 200); });
  assert.equal(row(env).stripe_subscription_id, 'sub_2');
  assert.match(toldOperator(mail, /could NOT be cancelled/)[0].raw, /by hand in Stripe/);
});

test('M2: a card cancelled during the trial reads as cancelled, open until the trial end; no "first charge" day, and the operator hears it', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com', OWNER_ALERTS: 'on' });
  const created = Date.now() - DAY, end = created + 7 * DAY, endS = Math.floor(end / 1000);
  addSite(env, { status: 'trialing', created_at: created, last_publish: Date.now() });
  assert.equal(await deliver(env, cardTaken(end)), 200);
  const set = { trial_end: endS, cancel_at_period_end: true, cancel_at: endS, items: { data: [{ current_period_end: endS, price: { id: 'price_cloud' } }] } };
  assert.equal(await deliver(env, subEvent('customer.subscription.updated', 'sub_1', set)), 200);
  assert.deepEqual([row(env).status, row(env).access_until, row(env).stripe_subscription_id], ['canceled', endS * 1000, 'sub_1']);
  assert.equal(row(env).paid_until ?? null, null, 'nothing was paid, so no paid-until day');
  const s = (await me(env))['site-1'];
  assert.deepEqual([s.card_added, s.card_ask, s.editable], [false, false, true]);
  const told = toldOperator(mail, /during the free days/);
  assert.equal(told.length, 1, 'the operator hears of the cancel once, as a cancel during the free days');
  assert.match(told[0].raw, /No charge was made\./);
  assert.match(told[0].raw, /The free days end .+, and editing stops then\./);
  assert.equal(toldOperator(mail, /paid until|is cancelling/i).length, 0, 'nothing was paid, so no "paid until" and no paid cancel');
  // At the trial end Stripe ends it without a charge, and editing stops.
  assert.equal(await deliver(env, subEvent('customer.subscription.deleted', 'sub_1', { ...set, status: 'canceled', ended_at: nowS() })), 200);
  assert.equal(row(env).status, 'canceled');
  assert.equal((await me(env))['site-1'].editable, false);
});

// Stripe's real shape for a trial Checkout (seen in the sandbox under Managed Payments, December 2026): the session is
// `paid` with an amount of 0, never `no_payment_required`, because Stripe pays the trial's $0 first invoice.
const cardTakenAsStripeSends = (chargesOn, sub = 'sub_1') => session(sub, { payment_status: 'paid', amount_total: 0, metadata: { site_id: 'site-1', charges_on: String(chargesOn) } });

test('webhook: Stripe\'s real trial session (paid, amount 0) keeps the site trialing with its card and day; "subscribed" waits for the first charge', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com', OWNER_ALERTS: 'on' });
  const created = Date.now() - DAY, end = created + 7 * DAY, endS = Math.floor(end / 1000);
  addSite(env, { status: 'trialing', created_at: created, last_publish: Date.now() });
  const subscribed = () => toldOperator(mail, / subscribed \(/).length;
  const calls = await withStripe({}, async () => {
    assert.equal(await deliver(env, cardTakenAsStripeSends(end)), 200);
    assert.deepEqual([row(env).status, row(env).stripe_subscription_id, row(env).access_until], ['trialing', 'sub_1', null]);
    const s = (await me(env))['site-1'];
    assert.deepEqual([s.card_added, s.card_ask, s.charges_on, s.subscribed, s.editable], [true, false, end, true, true]);
    assert.equal(await deliver(env, subEvent('customer.subscription.created', 'sub_1', { trial_end: endS })), 200);
    assert.equal(row(env).status, 'trialing');
    assert.equal((await me(env))['site-1'].charges_on, endS * 1000);
  });
  assert.equal(calls.filter(c => c.url.startsWith(API)).length, 0, 'nothing asked of Stripe: no cancel, no refund');
  assert.equal(subscribed(), 0, 'a card for the trial is not a subscription paid for yet');
  // The first charge at the free-days end: now the site is paid for, and the operator hears it once.
  const paidEnd = endS + 30 * 86400;
  assert.equal(await deliver(env, subEvent('customer.subscription.updated', 'sub_1', { status: 'active', trial_end: endS, items: { data: [{ current_period_end: paidEnd, price: { id: 'price_cloud' } }] } })), 200);
  assert.deepEqual([row(env).status, row(env).paid_until], ['active', paidEnd * 1000]);
  assert.equal(subscribed(), 1);
});

test('M1: a second trial session in Stripe\'s real shape (paid, amount 0) is cancelled at once and refunds nothing', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com' });
  const created = Date.now() - DAY, end = created + 7 * DAY;
  addSite(env, { status: 'trialing', created_at: created, last_publish: Date.now() });
  const calls = await withStripe({
    [`GET ${API}/subscriptions/sub_9`]: { id: 'sub_9', status: 'trialing' },
    [`DELETE ${API}/subscriptions/sub_9`]: { id: 'sub_9', status: 'canceled', ended_at: nowS() },
  }, async () => {
    assert.equal(await deliver(env, cardTakenAsStripeSends(end)), 200);
    assert.equal(await deliver(env, cardTakenAsStripeSends(end, 'sub_9')), 200);
  });
  assert.deepEqual(calls.filter(c => c.method === 'DELETE').map(c => c.url), [`${API}/subscriptions/sub_9`]);
  assert.equal(calls.some(c => c.url.includes('/refunds') || c.url.includes('/invoice_payments')), false, 'a $0 session charged nothing, so nothing is refunded');
  assert.deepEqual([row(env).status, row(env).stripe_subscription_id], ['trialing', 'sub_1']);
  const told = toldOperator(mail, /second subscription/);
  assert.equal(told.length, 1);
  assert.doesNotMatch(told[0].raw, /refund/);
  assert.equal((await me(env))['site-1'].card_added, true);
});

test('L4: Stripe refusing the trial on a payment page: the page opens once more without it, and the operator is told once a day', { skip: d1Skip }, async () => {
  const mail = mailbox();
  const env = on({ NOTIFY: mail.binding, NOTIFY_TO: 'op@example.com' });
  addSite(env, { status: 'trialing', created_at: Date.now() - DAY });
  const refusing = async (url, init) => {
    if (url !== `${API}/checkout/sessions` || init.method !== 'POST') return undefined;
    return /trial_end/.test(String(init.body)) ? jsonRes({ error: { code: 'parameter_invalid', message: 'no trial here' } }, 400) : jsonRes({ id: 'cs_2', url: 'https://checkout.stripe.com/c/pay/cs_2' });
  };
  await withFetch(refusing, async (calls) => {
    for (let i = 0; i < 2; i++) {
      const res = await get(env, '/cloud/checkout?site=site-1');
      assert.equal(res.status, 200);
      assert.match(JSON.stringify(await res.json()), /cs_2/);
    }
    const pages = calls.filter(c => c.url === `${API}/checkout/sessions`).map(c => String(c.body));
    assert.equal(pages.length, 4, 'each press: one page with the trial, refused, and one without');
    assert.deepEqual(pages.map(b => /trial_end/.test(b)), [true, false, true, false]);
    for (const b of [pages[1], pages[3]]) assert.ok(!/trial|charges_on|payment_method_collection/.test(decodeURIComponent(b)), b);
  });
  const told = mail.out.filter(m => m.to === 'op@example.com' && /refused the free-days trial/.test(m.raw));
  assert.equal(told.length, 1, 'once a day, not once a press');
  assert.match(told[0].raw, /400 \(parameter_invalid\)/);
});

test('L4: a refusal of a page without the trial is not tried again', { skip: d1Skip }, async () => {
  const env = on({ CARD_EARLY: 'off' });
  addSite(env, { status: 'trialing', created_at: Date.now() - DAY });
  const refusing = async (url, init) => (url === `${API}/checkout/sessions` && init.method === 'POST' ? jsonRes({ error: { code: 'parameter_invalid' } }, 400) : undefined);
  await withFetch(refusing, async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 503);
    assert.equal(calls.filter(c => c.url === `${API}/checkout/sessions`).length, 1);
  });
});
