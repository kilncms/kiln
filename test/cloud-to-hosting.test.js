// A GitHub site still in its free days on Kiln Cloud (no subscription yet) moves to Kiln Cloud + hosting
// (POST /cloud/sites/to-hosting): without `confirm` it answers what would change and changes nothing; with it the plan
// becomes managed and the site goes up at the temporary address our hosting gives it. Owner only; nothing else changes.
import { test } from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { siteName, siteAddress } from '../worker/hosting.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const HOSTING = { HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
const world = (extra = HOSTING) => {
  const env = cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', STRIPE_SECRET_KEY: '', ...extra });
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  addSite(env, { id: 'site-1', repo: 'ada/shop', origin: 'https://shop.example', plan: 'cloud', status: 'trialing', created_at: Date.now() - 86400e3 });
  return env;
};
const github = async (url) => {
  if (/\/access_tokens$/.test(url)) return jsonRes({ token: 'ghs_x', expires_at: new Date(Date.now() + 3600e3).toISOString() });
  if (/^https:\/\/api\.github\.com\/repos\/ada\/shop\/installation$/.test(url)) return jsonRes({ id: 1 });
  if (/^https:\/\/api\.github\.com\/repos\/ada\/shop$/.test(url)) return jsonRes({ id: 4343, full_name: 'ada/shop', permissions: { push: true } });
  return undefined;
};
const ask = (env, body, token = 'tok') => withFetch(github, async () => {
  const res = await worker.fetch(new Request('https://worker.example/cloud/sites/to-hosting', { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env);
  return { status: res.status, body: await res.json() };
});
const row = (env) => ({ ...env.kiln_cloud.db.prepare("SELECT plan, origin FROM sites WHERE id = 'site-1'").get() });

test('the preview says every change, with the temporary address and the commits, and changes nothing', { skip: d1Skip }, async () => {
  const env = world();
  const r = await ask(env, { site: 'site-1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const temp = siteAddress(env, siteName(env, { repo: 'ada/shop', id: 'site-1' }));
  assert.equal(r.body.preview.address, temp);
  assert.equal(r.body.preview.old_address, 'https://shop.example');
  assert.equal(r.body.preview.changes.length, 4);
  assert.match(r.body.preview.changes[0], /^Your plan changes from Kiln Cloud to Kiln Cloud \+ hosting\. Your free days stay as they are, and nothing is charged until you subscribe\.$/);
  assert.ok(r.body.preview.changes[1].includes(temp.replace('https://', '')));
  assert.match(r.body.preview.changes[2], /^To do that we may commit to ada\/shop, as we do for every site we host: /);
  assert.ok(r.body.preview.commits.length >= 1);
  assert.ok(r.body.preview.free_until);
  assert.deepEqual(row(env), { plan: 'cloud', origin: 'https://shop.example' });
});

test('refused, with nothing changed: a site on hosting already, one with a subscription, one we keep, another person\'s', { skip: d1Skip }, async () => {
  const env = world();
  env.kiln_cloud.db.prepare("UPDATE sites SET stripe_subscription_id = 'sub_1', status = 'active' WHERE id = 'site-1'").run();
  assert.equal((await ask(env, { site: 'site-1', confirm: true })).body.code, 'subscribed');
  env.kiln_cloud.db.prepare("UPDATE sites SET stripe_subscription_id = NULL, status = 'trialing', plan = 'managed' WHERE id = 'site-1'").run();
  assert.equal((await ask(env, { site: 'site-1', confirm: true })).body.code, 'not_cloud');
  env.kiln_cloud.db.prepare("UPDATE sites SET plan = 'cloud' WHERE id = 'site-1'").run();
  env.KILN.map.set('csess:tok-eve', JSON.stringify({ account_id: 'acct-eve', login: 'eve', uid: 9, gh: 'ghu_e' }));
  assert.notEqual((await ask(env, { site: 'site-1', confirm: true }, 'tok-eve')).status, 200);
  assert.deepEqual(row(env), { plan: 'cloud', origin: 'https://shop.example' });
  const off = world({});
  assert.equal((await ask(off, { site: 'site-1', confirm: true })).body.code, 'not_set_up');
  assert.deepEqual(row(off), { plan: 'cloud', origin: 'https://shop.example' });
});

test('confirmed, but refused by the hosting before anything went up (the free days\' hosted sites): plan and address go back', { skip: d1Skip }, async () => {
  const env = world();
  for (const n of [2, 3]) {
    addSite(env, { id: `site-${n}`, repo: `ada/s${n}`, origin: `https://s${n}.example`, plan: 'managed', status: 'trialing' });
    env.kiln_cloud.db.prepare('INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(`site-${n}`, `s${n}`, `https://s${n}.kiln-sites.workers.dev`, 'live', Date.now(), Date.now());
  }
  const r = await ask(env, { site: 'site-1', confirm: true });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(r.body.code, 'free_limit');
  assert.deepEqual(row(env), { plan: 'cloud', origin: 'https://shop.example' });
});

test('a payment page opened before the switch is closed, and one just paid holds the switch', { skip: d1Skip }, async () => {
  for (const [state, status, plan] of [['open', 200, 'managed'], ['complete', 409, 'cloud']]) {
    const env = world({ ...HOSTING, STRIPE_SECRET_KEY: 'sk_test_x' });
    env.KILN.map.set('checkoutopen:site-1', 'cs_1');
    let page = state;
    const answered = await withFetch(async (url, init) => {
      if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/cs_1/expire')) { page = 'expired'; return jsonRes({ id: 'cs_1', status: page }); }
      if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/cs_1')) return jsonRes({ id: 'cs_1', status: page, subscription: page === 'complete' ? { id: 'sub_1', status: 'active' } : null });
      return (await github(url)) || (/api\.cloudflare\.com|api\.github\.com/.test(url) ? jsonRes({ success: false, errors: [], message: 'Not Found' }, 404) : undefined);
    }, async () => {
      const res = await worker.fetch(new Request('https://worker.example/cloud/sites/to-hosting', { method: 'POST', headers: { Authorization: 'Bearer tok', Origin: 'https://app.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ site: 'site-1', confirm: true }) }), env);
      return { status: res.status, body: await res.json() };
    });
    assert.equal(row(env).plan, plan, `${state}: ${JSON.stringify(answered)}`);
    if (status === 409) { assert.equal(answered.status, 409); assert.equal(answered.body.code, 'payment_confirming'); }
    else assert.equal(page, 'expired');
  }
});
