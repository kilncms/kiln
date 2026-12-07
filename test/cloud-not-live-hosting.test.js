// "My site is not live anywhere yet" on the GitHub path. On Kiln Cloud + hosting
// a site needs no address of its own: it is added with the temporary address
// our hosting will give it, and that address is then its address, for the
// duplicate check, the free days and the row. On Kiln Cloud the person's own
// host publishes the site, so an address is still needed, and the refusal says
// why and names the hosting plan. Nothing is written on a refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { NOT_LIVE_ON_CLOUD } from '../worker/cloud.js';
import { siteName, siteAddress } from '../worker/hosting.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const DAY = 86400e3;
const HOSTING = { HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
/** GitHub, as far as adding a site asks it: the repository (which the person can push to) and its installation. */
const github = async (url) => {
  const m = /^https:\/\/api\.github\.com\/repos\/([\w.-]+\/[\w.-]+?)(\/installation)?$/.exec(url);
  if (!m) return undefined;
  return m[2] ? jsonRes({ id: 1 }) : jsonRes({ id: 4343, full_name: m[1], permissions: { push: true } });
};
const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const world = (extra = HOSTING) => {
  const env = cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', STRIPE_SECRET_KEY: '', ...extra });
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  return env;
};
const add = (env, body, answer = github) => withFetch(answer, async (calls) => {
  const res = await worker.fetch(new Request('https://worker.example/cloud/sites', { method: 'POST', headers: { Authorization: 'Bearer tok', Origin: 'https://app.example', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env);
  return { status: res.status, body: await res.json(), calls };
});
const rows = (env) => env.kiln_cloud.db.prepare('SELECT id, repo, origin, plan, status FROM sites ORDER BY created_at, id').all().map(r => ({ ...r }));

test('not live yet, on Kiln Cloud + hosting: the site is added at the temporary address our hosting gives it', { skip: d1Skip }, async () => {
  const env = world();
  const r = await add(env, { repo: 'ada/shop', plan: 'managed', not_live: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const site = r.body.site;
  // The address is the one putting the site up gives its Worker (hosted.js publishSite names it the same way).
  assert.equal(site.origin, siteAddress(env, siteName(env, { repo: 'ada/shop', id: site.id })));
  assert.match(site.origin, /^https:\/\/shop-[a-z0-9]{8}\.kiln-sites\.workers\.dev$/);
  assert.equal(site.plan, 'managed');
  assert.equal(site.status, 'trialing');
  assert.deepEqual(rows(env), [{ id: site.id, repo: 'ada/shop', origin: site.origin, plan: 'managed', status: 'trialing' }]);
  // Its address is marked for the free days, as a typed one is.
  assert.ok(Number(env.KILN.map.get(`firstseen:${site.origin}`)) > 0, 'the temporary address was not marked');
  // The temporary address counts for the duplicate check: nobody can add another site at it.
  addSite(env, { id: 'site-bo', account_id: 'acct-1', repo: 'ada/other', origin: 'https://other.example', status: 'trialing' });
  const again = await add(env, { repo: 'ada/other2', origin: site.origin, plan: 'cloud' });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already on Kiln Cloud/);
});

test('not live yet does not start the free days again: a repository seen before still counts', { skip: d1Skip }, async () => {
  const env = world();
  env.KILN.map.set('firstseen:repo:4343', String(Date.now() - 10 * DAY));
  const r = await add(env, { repo: 'ada/shop', plan: 'managed', not_live: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.site.status, 'canceled', 'a new temporary address gave the repository new free days');
  assert.ok(r.body.free_days, 'no sentence says why there are no free days');
});

test('not live yet, on Kiln Cloud: refused with the reason and the hosting plan named, before GitHub is asked, nothing written', { skip: d1Skip }, async () => {
  const env = world();
  const r = await add(env, { repo: 'ada/shop', plan: 'cloud', not_live: true });
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { error: NOT_LIVE_ON_CLOUD, code: 'not_live_on_cloud' });
  assert.match(NOT_LIVE_ON_CLOUD, /Kiln Cloud \+ hosting/);
  assert.equal(r.calls.length, 0, 'GitHub was asked');
  assert.deepEqual(rows(env), []);
  assert.equal([...env.KILN.map.keys()].filter(k => k.startsWith('firstseen:')).length, 0);
});

test('not live yet where this service cannot host: refused, nothing written', { skip: d1Skip }, async () => {
  const env = world({});
  const r = await add(env, { repo: 'ada/shop', plan: 'managed', not_live: true });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'not_set_up');
  assert.equal(r.calls.length, 0);
  assert.deepEqual(rows(env), []);
});

test('without "not live yet" an address is still needed, on either plan; a typed address wins over the flag', { skip: d1Skip }, async () => {
  const env = world();
  for (const plan of ['managed', 'cloud']) {
    const r = await add(env, { repo: 'ada/shop', plan });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Enter both the repository and the live site address.');
  }
  const typed = await add(env, { repo: 'ada/shop', plan: 'managed', origin: 'https://www.oakbakery.com', not_live: true });
  assert.equal(typed.status, 200, JSON.stringify(typed.body));
  assert.equal(typed.body.site.origin, 'https://www.oakbakery.com');
});
