/**
 * What a customer meets on the way to paying, and after.
 *
 *   · The payment page is opened with the account's email filled in, when Kiln
 *     has an address for the account that it may use.
 *   · The plan on record follows the plan that is paid for, and the operator
 *     is told of it only when the two differed.
 *   · The dashboard is told when a free trial runs out, so it can say so, and
 *     whether a site is subscribed, never the subscription's id.
 *
 * What the Checkout Session itself asks for (one price, the way back to the
 * dashboard, no trial of Stripe's own) is pinned in cloud-stripe.test.js.
 *
 * The real handlers run over a SQLite-backed D1 stand-in; Stripe is a fetch
 * stand-in that records every call. The real billing API is never called.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const API = 'https://api.stripe.com/v1';
const DAY = 86400e3;
const get = (env, path, token = 'tok') => worker.fetch(new Request(`https://worker.example${path}`, { headers: { Authorization: `Bearer ${token}` } }), env);
/** Stripe answering a request for a Checkout Session with the page's address. */
const stripe = async (url, init) => {
  if (url === `${API}/checkout/sessions` && init.method === 'POST') return jsonRes({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
};
const sent = (calls) => Object.fromEntries(new URLSearchParams(calls.find(c => c.url === `${API}/checkout/sessions`).body));

let seq = 0;
/** One signed notice that the site's subscription is active, paid for by `price` (none when left out). */
async function hook(env, price) {
  const now = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    id: `evt_pay_${++seq}`, object: 'event', type: 'customer.subscription.created', created: now,
    data: { object: {
      id: 'sub_77', object: 'subscription', customer: 'cus_1', status: 'active', cancel_at_period_end: false, cancel_at: null, ended_at: null,
      metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: now + 30 * 86400, ...(price ? { price: { id: price } } : {}) }] },
    } },
  });
  const header = `t=${now},v1=${createHmac('sha256', 'whsec').update(`${now}.${body}`).digest('hex')}`;
  const res = await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), env);
  return res.status;
}
/** A NOTIFY binding that keeps what it is asked to send. */
const mailbox = () => { const out = []; return { out, binding: { send: async (m) => { out.push(String(m.raw || '')); } } }; };

test('checkout: the account\'s email is filled in when there is one, and left out when there is none or it is no address', { skip: d1Skip }, async () => {
  for (const [stored, expected] of [['ada@example.com', 'ada@example.com'], [null, undefined], ['not an address', undefined]]) {
    const env = cloudEnv(fakeKV());
    env.kiln_cloud.exec('UPDATE accounts SET email = ?', stored);
    addSite(env, { status: 'trialing' });
    await withFetch(stripe, async (calls) => {
      const res = await get(env, '/cloud/checkout?site=site-1');
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { url: 'https://checkout.stripe.com/c/pay/cs_1' });
      assert.equal(sent(calls).customer_email, expected, String(stored));
      assert.equal(sent(calls)['line_items[0][price]'], 'price_cloud');
    });
  }
});

test('webhook: a plan that already matches, a price this service does not sell and a missing price leave the plan alone and say nothing of it', { skip: d1Skip }, async () => {
  for (const price of ['price_cloud', 'price_unknown', undefined]) {
    const mail = mailbox();
    const env = cloudEnv(fakeKV(), { STRIPE_PRICE_MANAGED: 'price_managed', NOTIFY: mail.binding, NOTIFY_TO: 'owner@example.com' });
    addSite(env, { status: 'trialing', plan: 'cloud' });
    assert.equal(await hook(env, price), 200);
    assert.deepEqual({ ...env.kiln_cloud.row('SELECT plan, status FROM sites WHERE id = ?', 'site-1') }, { plan: 'cloud', status: 'active' }, String(price));
    assert.equal(mail.out.length, 1);
    assert.doesNotMatch(mail.out[0], /Plan:/, String(price));
  }
  // The other way round, for contrast: paid for with the hosting plan's price, the plan changes and the note says so.
  const mail = mailbox();
  const env = cloudEnv(fakeKV(), { STRIPE_PRICE_MANAGED: 'price_managed', NOTIFY: mail.binding, NOTIFY_TO: 'owner@example.com' });
  addSite(env, { status: 'trialing', plan: 'cloud' });
  assert.equal(await hook(env, 'price_managed'), 200);
  assert.equal(env.kiln_cloud.row('SELECT plan FROM sites WHERE id = ?', 'site-1').plan, 'managed');
  assert.match(mail.out[0], /Plan: now managed \(was cloud\)/);
});

test('dashboard list: a free trial says when it runs out; a subscription says it exists and never shows its id', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  const added = Date.now() - 2 * DAY;
  addSite(env, { id: 'trial', origin: 'https://one.example', status: 'trialing', created_at: added });
  addSite(env, { id: 'paid', origin: 'https://two.example', status: 'active', stripe_subscription_id: 'sub_77' });
  addSite(env, { id: 'ended', origin: 'https://three.example', status: 'canceled', created_at: Date.now() - 30 * DAY });
  const res = await get(env, '/cloud/me');
  assert.equal(res.status, 200);
  const text = await res.text();
  const by = Object.fromEntries(JSON.parse(text).sites.map(s => [s.id, s]));
  assert.equal(by.trial.trial_ends, added + 7 * DAY);
  assert.equal(by.trial.subscribed, false);
  assert.equal(by.trial.editable, true);
  assert.equal(by.paid.trial_ends, null);
  assert.equal(by.paid.subscribed, true);
  assert.equal(by.ended.trial_ends, null);
  assert.equal(by.ended.editable, false);
  for (const s of Object.values(by)) assert.equal('stripe_subscription_id' in s || 'subscription_id' in s, false, 'the subscription id stays on the server');
  assert.equal(text.includes('sub_77'), false);
});

// A second payment page for one site. Stripe tells Kiln of a payment a moment after it is made; until then the site's row
// has no subscription, so the service itself remembers the last page it opened for the site (KV checkoutopen:<site>).
/**
 * Stripe: each new page is cs_<n>; the last page opened is in the state `state` (complete pages carry `subscription`,
 * whose status is `subState`). `state` may be a list: each read of a page takes the next one (the last one stays).
 */
const stripePages = (state, { subscription = 'sub_new', subState = 'active', expire = true } = {}) => {
  let n = 0, reads = 0;
  const states = Array.isArray(state) ? state : [state];
  return async (url, init) => {
    if (url === `${API}/checkout/sessions` && init.method === 'POST') { n += 1; return jsonRes({ id: `cs_${n}`, url: `https://checkout.stripe.com/c/pay/cs_${n}` }); }
    const m = /\/checkout\/sessions\/(cs_\d+)(\/expire)?(\?.*)?$/.exec(url);
    if (m && m[2]) return expire ? jsonRes({ id: m[1], status: 'expired' }) : jsonRes({ error: { code: 'checkout_session_not_open' } }, 400);
    const now = m ? states[Math.min(reads++, states.length - 1)] : null;
    if (m && now === 'down') return jsonRes({ error: { message: 'down' } }, 500);
    if (m) return jsonRes({ id: m[1], status: now, subscription: now === 'complete' ? { id: subscription, status: subState } : null });
  };
};
const posts = (calls) => calls.filter(c => c.url === `${API}/checkout/sessions` && c.method === 'POST').length;

test('checkout: a page paid for whose confirmation has not reached Kiln yet stops a second payment page for the site', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  await withFetch(stripePages('complete'), async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    const again = await get(env, '/cloud/checkout?site=site-1&period=year');
    assert.equal(again.status, 409);
    const said = await again.json();
    assert.equal(said.code, 'payment_confirming');
    assert.match(said.error, /being confirmed/);
    assert.equal(posts(calls), 1, 'no second payment page was asked of Stripe');
  });
});

test('checkout: an earlier page still open is closed at Stripe when a new one opens, so only the newest can take a payment', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  await withFetch(stripePages('open'), async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    const again = await get(env, '/cloud/checkout?site=site-1&period=year');
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), { url: 'https://checkout.stripe.com/c/pay/cs_2' });
    assert.ok(calls.some(c => c.url === `${API}/checkout/sessions/cs_1/expire` && c.method === 'POST'), 'the first page was expired');
    assert.equal(posts(calls), 2);
  });
});

test('checkout: Stripe not answering about the earlier page, or a page paid for a subscription that has since ended, does not stop a new one', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  await withFetch(stripePages('down'), async () => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
  });
  // The site was paid for by cs_1 (sub_old), and that subscription ended with nothing paid left: a new one may start.
  const ended = cloudEnv(fakeKV());
  addSite(ended, { status: 'trialing' });
  await withFetch(stripePages('complete', { subscription: 'sub_old' }), async (calls) => {
    assert.equal((await get(ended, '/cloud/checkout?site=site-1')).status, 200);
    ended.kiln_cloud.exec('UPDATE sites SET status = ?, stripe_subscription_id = ?, access_until = ?', 'canceled', 'sub_old', Date.now() - DAY);
    assert.equal((await get(ended, '/cloud/checkout?site=site-1')).status, 200);
    assert.equal(posts(calls), 2);
  });
});

test('checkout: closing the earlier page fails because it was paid that same moment: it is read again, and no second page opens', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  await withFetch(stripePages(['open', 'complete'], { expire: false }), async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    const again = await get(env, '/cloud/checkout?site=site-1');
    assert.equal(again.status, 409);
    assert.equal((await again.json()).code, 'payment_confirming');
    assert.equal(posts(calls), 1);
  });
});

test('checkout: a returning customer whose old subscription ended has paid again, and Stripe\'s notice has not come: no second page', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'canceled', stripe_subscription_id: 'sub_old', access_until: Date.now() - DAY });
  await withFetch(stripePages('complete', { subscription: 'sub_new' }), async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 409);
    assert.equal(posts(calls), 1);
  });
});

test('checkout: a paid page whose subscription was cancelled as a second one, or has ended, stops nothing', { skip: d1Skip }, async () => {
  for (const subState of ['canceled', 'incomplete_expired']) {
    const env = cloudEnv(fakeKV());
    addSite(env, { status: 'canceled', stripe_subscription_id: 'sub_first', access_until: Date.now() - DAY });
    await withFetch(stripePages('complete', { subscription: 'sub_dup', subState }), async (calls) => {
      assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
      assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200, subState);
      assert.equal(posts(calls), 2);
    });
  }
});

test('checkout: the page\'s state is read with its subscription expanded, and a KV that cannot be read or written stops nothing', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  await withFetch(stripePages('open'), async (calls) => {
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    assert.equal((await get(env, '/cloud/checkout?site=site-1')).status, 200);
    assert.ok(calls.some(c => c.url === `${API}/checkout/sessions/cs_1?expand%5B%5D=subscription` && c.method === 'GET'));
  });
  const broken = cloudEnv(fakeKV());
  addSite(broken, { status: 'trialing' });
  const kv = broken.KILN, get0 = kv.get.bind(kv), put0 = kv.put.bind(kv);
  kv.get = async (k, ...a) => { if (String(k).startsWith('checkoutopen:')) throw new Error('kv down'); return get0(k, ...a); };
  kv.put = async (k, ...a) => { if (String(k).startsWith('checkoutopen:')) throw new Error('kv down'); return put0(k, ...a); };
  await withFetch(stripePages('complete'), async (calls) => {
    assert.equal((await get(broken, '/cloud/checkout?site=site-1')).status, 200);
    assert.equal((await get(broken, '/cloud/checkout?site=site-1')).status, 200);
    assert.equal(posts(calls), 2);
  });
});
