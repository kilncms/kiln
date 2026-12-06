// The address a site is live at. Adding a repository once took the word
// "cloudflare" and saved it as https://cloudflare, and the wizard then waited
// for that address to show Kiln, for ever. An address must be one people can
// visit: a host name with a dot and an ending of letters. Adding, the look
// before adding, and the owner's own change of the address all refuse
// anything else with one sentence, and write nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { liveOrigin, LIVE_ADDRESS_SAY } from '../worker/cloud.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

test('a web address people can visit is taken, with https:// added when it was left out', () => {
  assert.equal(liveOrigin('https://www.oakbakery.com'), 'https://www.oakbakery.com');
  assert.equal(liveOrigin('oakbakery.com'), 'https://oakbakery.com');
  assert.equal(liveOrigin('  www.OakBakery.com/about  '), 'https://www.oakbakery.com');
  assert.equal(liveOrigin('http://shop.oakbakery.co.uk'), 'http://shop.oakbakery.co.uk');
  assert.equal(liveOrigin('https://oak-bakery.pages.dev'), 'https://oak-bakery.pages.dev');
  assert.equal(liveOrigin('https://xn--bcher-kva.example'), 'https://xn--bcher-kva.example');
});

test('a word, words with spaces, a name only a home network knows, a number address or another kind of link is refused', () => {
  for (const t of ['cloudflare', 'Cloudflare', 'https://cloudflare', 'netlify', 'my site', 'www.my site.com', 'localhost', 'https://localhost:8787',
    'oak.local', 'https://intranet.corp', 'printer.lan', '192.168.1.10', 'https://10.0.0.1', '[::1]', 'ftp://oakbakery.com', 'mailto:ada@oakbakery.com',
    'https://ada:pw@oakbakery.com', 'oakbakery.c0m', 'oakbakery.', '.com', '', '   ', null, undefined, 42]) {
    assert.equal(liveOrigin(t), null, String(t));
  }
});

const world = () => {
  const env = cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', STRIPE_SECRET_KEY: '' });
  env.kiln_cloud.exec("INSERT INTO accounts (id, github_login, email, created_at) VALUES ('acct-2', 'bo', 'bo@example.com', 1)");
  env.KILN.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_a' }));
  env.KILN.map.set('csess:bo', JSON.stringify({ account_id: 'acct-2', login: 'bo', uid: 202, gh: 'gho_b' }));
  return env;
};
const call = (env, token, method, path, body) => withFetch(async () => jsonRes({}), async (calls) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { method, headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
  return { status: res.status, body: await res.json(), calls };
});
const sites = (env) => env.kiln_cloud.db.prepare('SELECT id, origin FROM sites ORDER BY id').all().map(r => `${r.id} ${r.origin}`).join(', ');

test('adding a repository at "cloudflare" is refused with the sentence, before GitHub is asked, and no site is made', { skip: d1Skip }, async () => {
  const env = world();
  for (const origin of ['cloudflare', 'https://cloudflare', 'my site']) {
    const r = await call(env, 'ada', 'POST', '/cloud/sites', { repo: 'ada/club', origin, plan: 'cloud' });
    assert.equal(r.status, 400, origin);
    assert.deepEqual(r.body, { error: LIVE_ADDRESS_SAY, code: 'not_an_address' });
    assert.equal(r.calls.length, 0, 'GitHub was asked');
  }
  assert.equal(sites(env), '');
});

test('the look before adding refuses the same address with the same sentence', { skip: d1Skip }, async () => {
  const env = world();
  const r = await call(env, 'ada', 'GET', '/cloud/sites/look?repo=ada/club&origin=cloudflare');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.add, { status: 400, error: LIVE_ADDRESS_SAY, code: 'not_an_address' });
  assert.equal(r.body.free_days, 0);
});

test('the owner changes the live address of a Kiln Cloud site; the rule, another account, a hosted site and a taken address are refused', { skip: d1Skip }, async () => {
  const env = world();
  addSite(env, { id: 'site-1', origin: 'https://cloudflare', status: 'trialing' });
  addSite(env, { id: 'site-2', repo: 'ada/shop', origin: 'https://shop.oakbakery.com', status: 'trialing' });
  addSite(env, { id: 'site-3', repo: 'ada/kept', origin: 'https://kept.kiln-sites.workers.dev', plan: 'managed', status: 'trialing', kept: 1 });
  let r = await call(env, 'ada', 'POST', '/cloud/sites/address', { id: 'site-1', origin: 'cloudflare' });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'not_an_address'); assert.equal(r.body.error, LIVE_ADDRESS_SAY);
  r = await call(env, 'bo', 'POST', '/cloud/sites/address', { id: 'site-1', origin: 'https://www.oakbakery.com' });
  assert.equal(r.status, 404); assert.equal(r.body.code, 'no_such_site');
  r = await call(env, 'ada', 'POST', '/cloud/sites/address', { id: 'site-3', origin: 'https://www.oakbakery.com' });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'hosted');
  r = await call(env, 'ada', 'POST', '/cloud/sites/address', { id: 'site-1', origin: 'shop.oakbakery.com' });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'taken');
  assert.equal(sites(env), 'site-1 https://cloudflare, site-2 https://shop.oakbakery.com, site-3 https://kept.kiln-sites.workers.dev');
  r = await call(env, 'ada', 'POST', '/cloud/sites/address', { id: 'site-1', origin: 'www.oakbakery.com' });
  assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true, origin: 'https://www.oakbakery.com' });
  assert.equal(sites(env), 'site-1 https://www.oakbakery.com, site-2 https://shop.oakbakery.com, site-3 https://kept.kiln-sites.workers.dev');
  r = await call(env, 'nobody', 'POST', '/cloud/sites/address', { id: 'site-1', origin: 'www.oakbakery.com' });
  assert.equal(r.status, 401);
});
