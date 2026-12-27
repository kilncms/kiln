/**
 * A payment that comes for a site that is not there any more, or for a plan it no longer has.
 *
 *   · Remove, the customer's own and the operator's, closes a payment page that is still open, and waits while one was
 *     just paid. So does the switch to Kiln Cloud + hosting.
 *   · A new subscription whose site is gone all the same is cancelled, its first charge refunded, and the operator told,
 *     whichever of Stripe's two notices comes first.
 *   · One made more than two days ago is only told, once; one that is over already, and one Kiln did not make, is nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const API = 'https://api.stripe.com/v1', SECRET = 'whsec_x';
const now = () => Math.floor(Date.now() / 1000);

function world() {
  const notes = [];
  const env = cloudEnv(fakeKV(), { STRIPE_SECRET_KEY: 'sk_test_kiln', STRIPE_WEBHOOK_SECRET: SECRET, CLOUD_DASHBOARD: 'https://app.example', CLOUD_ADMIN: 'ada',
    STRIPE_PRICE_CLOUD: 'price_c', STRIPE_PRICE_MANAGED: 'price_m', NOTIFY: { send: async (m) => { notes.push(String(m.raw || m.subject)); } }, NOTIFY_TO: 'ops@example.com' });
  addSite(env, { status: 'trialing' });
  const at = { page: 'open', sub: 'active', charged: true };   // the payment page, the subscription, and whether the first invoice was paid
  const handler = async (url, init) => {
    if (!url.startsWith(API)) return undefined;
    const key = `${init.method} ${url.slice(API.length).replace(/\?.*/, '')}`;
    if (key === 'POST /checkout/sessions') return jsonRes({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
    if (key === 'GET /checkout/sessions/cs_1') return jsonRes({ id: 'cs_1', status: at.page, subscription: at.page === 'complete' ? { id: 'sub_1', status: at.sub } : null });
    if (key === 'POST /checkout/sessions/cs_1/expire') { if (at.page !== 'open') return jsonRes({ error: {} }, 400); at.page = 'expired'; return jsonRes({ id: 'cs_1', status: 'expired' }); }
    if (key === 'GET /subscriptions/sub_1') return jsonRes({ id: 'sub_1', status: at.sub, ended_at: at.sub === 'canceled' ? now() : null });
    if (key === 'DELETE /subscriptions/sub_1') { at.sub = 'canceled'; return jsonRes({ id: 'sub_1', status: 'canceled', ended_at: now() }); }
    if (key === 'GET /invoice_payments') return jsonRes({ data: at.charged ? [{ status: 'paid', payment: { payment_intent: 'pi_1' } }] : [] });
    if (key === 'POST /refunds') return jsonRes({ id: 're_1' });
    return undefined;
  };
  return { env, at, notes, handler };
}
const ask = (env, path, body) => worker.fetch(new Request(`https://worker.example${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer tok', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
let seq = 0;
async function deliver(env, type, object) {
  const body = JSON.stringify({ id: `evt_n${++seq}`, object: 'event', type, created: now(), data: { object } }), t = now();
  const res = await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex')}` }, body }), env);
  assert.equal(res.status, 200);
  return (await res.json()).ignored || null;
}
const TAGS = { site_id: 'site-1', plan: 'cloud', period: 'month' };
const page = (over = {}) => ({ id: 'cs_1', object: 'checkout.session', mode: 'subscription', status: 'complete', payment_status: 'paid', amount_total: 499, created: now(), subscription: 'sub_1', customer: 'cus_1', invoice: 'in_1', client_reference_id: 'site-1', metadata: TAGS, ...over });
const subscription = (over = {}) => ({ id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', created: now(), latest_invoice: 'in_1', metadata: TAGS, items: { data: [{ price: { id: 'price_c' } }] }, ...over });
const did = (calls) => calls.filter((c) => c.url.startsWith(API)).map((c) => `${c.method} ${c.url.slice(API.length).replace(/\?.*/, '')}`);
const count = (list, what) => list.filter((x) => x === what).length;
const site = (env) => env.kiln_cloud.row("SELECT plan, status, stripe_subscription_id FROM sites WHERE id = 'site-1'");

test('Remove closes a payment page that is still open, and waits while one was just paid', { skip: d1Skip }, async () => {
  for (const [path, body] of [['/cloud/sites/remove', { id: 'site-1' }], ['/admin/cloud/remove', { site_id: 'site-1' }]]) {
    const open = world();
    await withFetch(open.handler, async () => {
      assert.equal((await ask(open.env, '/cloud/checkout?site=site-1')).status, 200);
      assert.equal((await ask(open.env, path, body)).status, 200, path);
      assert.equal(open.at.page, 'expired', 'nobody can pay for it any more');
      assert.ok(!site(open.env));
    });
    const paid = world();
    await withFetch(paid.handler, async () => {
      await ask(paid.env, '/cloud/checkout?site=site-1');
      paid.at.page = 'complete';
      const res = await ask(paid.env, path, body);
      assert.equal(res.status, 409, path);
      const said = await res.json();
      assert.equal(said.code, 'payment_confirming');
      assert.match(said.error, /Nothing was changed\. Try again in a minute\.$/);
      assert.ok(site(paid.env), 'the site stays until the payment is on its row');
      // Stripe's notice came: now Remove ends the subscription with the site.
      await deliver(paid.env, 'checkout.session.completed', page());
      assert.equal(site(paid.env).stripe_subscription_id, 'sub_1');
      assert.equal((await ask(paid.env, path, body)).status, 200);
      assert.equal(paid.at.sub, 'canceled');
    });
  }
});

test('a payment for a site that is gone is cancelled and refunded once, whichever notice comes first, and the operator is told', { skip: d1Skip }, async () => {
  const both = [['checkout.session.completed', page], ['customer.subscription.created', subscription]];
  for (const order of [both, [...both].reverse()]) {
    const w = world();
    w.env.kiln_cloud.exec("DELETE FROM sites WHERE id = 'site-1'");
    await withFetch(w.handler, async (calls) => {
      for (const [type, make] of order) assert.match(await deliver(w.env, type, make()), /no such site/);
      const list = did(calls);
      assert.equal(count(list, 'DELETE /subscriptions/sub_1'), 1);
      assert.equal(count(list, 'POST /refunds'), 1);
      assert.equal(w.notes.length, 1, 'told once');
      const later = calls.length;
      await deliver(w.env, 'customer.subscription.deleted', subscription({ status: 'canceled' }));
      assert.equal(calls.length, later, 'its own end asks nothing');
    });
  }
  // A card taken on the free days: cancelled, and there is nothing to refund.
  const free = world();
  free.at.charged = false; free.at.sub = 'trialing';
  free.env.kiln_cloud.exec("DELETE FROM sites WHERE id = 'site-1'");
  await withFetch(free.handler, async (calls) => {
    await deliver(free.env, 'customer.subscription.created', subscription({ status: 'trialing', trial_end: now() + 86400 }));
    assert.equal(free.at.sub, 'canceled');
    assert.equal(count(did(calls), 'POST /refunds'), 0);
    assert.equal(free.notes.length, 1);
  });
});

test('nothing is cancelled or refunded for an old subscription, one that is over, or one Kiln did not make', { skip: d1Skip }, async () => {
  const w = world();
  w.env.kiln_cloud.exec("DELETE FROM sites WHERE id = 'site-1'");
  await withFetch(w.handler, async (calls) => {
    // Made long ago: only said, and once.
    for (let i = 0; i < 2; i++) assert.match(await deliver(w.env, 'customer.subscription.updated', subscription({ created: now() - 40 * 86400 })), /the operator was told/);
    assert.equal(w.notes.length, 1);
    // Another product's subscription in the same Stripe account.
    assert.equal(await deliver(w.env, 'customer.subscription.created', subscription({ metadata: {} })), 'unknown site');
    assert.equal(await deliver(w.env, 'checkout.session.completed', page({ metadata: { site_id: 'x' }, client_reference_id: null })), 'no site or no subscription');
    assert.equal(did(calls).length, 0);
    // Remove cancelled it with the site, and an older notice comes after that: what was paid stays paid.
    w.at.sub = 'canceled';
    assert.match(await deliver(w.env, 'customer.subscription.updated', subscription()), /the subscription is over/);
    assert.deepEqual(did(calls), ['GET /subscriptions/sub_1']);
    assert.equal(w.notes.length, 1);
  });
  // Stripe refuses to cancel: the operator is asked to do it by hand.
  const stuck = world();
  stuck.env.kiln_cloud.exec("DELETE FROM sites WHERE id = 'site-1'");
  await withFetch(async (url, init) => (init.method === 'DELETE' ? jsonRes({ error: {} }, 500) : stuck.handler(url, init)), async () => {
    await deliver(stuck.env, 'customer.subscription.created', subscription());
    assert.equal(stuck.notes.length, 1);
  });
});
