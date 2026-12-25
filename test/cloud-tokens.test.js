/**
 * AI assistants from the dashboard: GET /cloud/sites/tokens?site=, POST
 * /cloud/sites/tokens and POST /cloud/sites/tokens/revoke. The code of the
 * API tokens (index.js makeToken, listTokens, endToken), for the account a
 * site's People are for (cloud.js peopleSite).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400 * 1000;
const hash = (secret) => createHash('sha256').update(secret).digest('hex');
const OLD = { id: 'abcd1234', repo: 'ada/club', name: 'newsletter', paths: [''], keys: [], readonly: false, created: 5, exp: null };

function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { SECURITY_LOG: 'on', FEATURE_USE: 'on', ...extra });
  addSite(env, { id: 'site-ada', repo: 'ada/club', origin: 'https://club.example', status: 'active' });
  addSite(env, { id: 'kept-ada', repo: 'kiln-sites/ada-kept', origin: 'https://ada-kept.example', plan: 'managed', status: 'trialing', kept: 1 });
  addSite(env, { id: 'ended-ada', repo: 'ada/old', origin: 'https://old.example', status: 'canceled', access_until: Date.now() - DAY });
  kv.map.set('itok:ada/club', 'installation-token');
  addAccount(env, { id: 'acct-eve', github_login: 'eve' });
  kv.map.set('csess:tok-eve', JSON.stringify({ account_id: 'acct-eve', login: 'eve', gh: 'gho_eve' }));
  addAccount(env, { id: 'acct-gus', google_sub: 'g-gus', google_email: 'gus@example.com' });
  kv.map.set('csess:tok-gus', JSON.stringify({ account_id: 'acct-gus', login: null, gh: null, google: { sub: 'g-gus', email: 'gus@example.com' } }));
  return { env, kv };
}

async function ask(env, method, path, { token = 'tok', site = 'site-ada', body = {}, headers = {} } = {}) {
  const url = method === 'GET' ? `https://worker.example${path}?site=${encodeURIComponent(site)}` : `https://worker.example${path}`;
  const init = { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), Origin: 'https://app.example', 'Content-Type': 'application/json', ...headers } };
  if (method === 'POST') init.body = JSON.stringify({ site, ...body });
  const res = await worker.fetch(new Request(url, init), env);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json, headers: res.headers };
}
const list = (env, o) => ask(env, 'GET', '/cloud/sites/tokens', o);
const connect = (env, body = {}, o = {}) => ask(env, 'POST', '/cloud/sites/tokens', { ...o, body: { name: 'Claude for the menu', ...body } });
const stop = (env, id, o = {}) => ask(env, 'POST', '/cloud/sites/tokens/revoke', { ...o, body: { id } });
/** The API itself, as an assistant asks it. */
const uses = async (env, secret) => (await worker.fetch(new Request('https://worker.example/api/v1/pages', { headers: { Authorization: `Bearer ${secret}` } }), env)).status;

/** GitHub: whether the asker may push, and one page in the repository. */
const github = (push = true, status = 200) => (u) => {
  if (/\/git\/trees\//.test(u)) return Response.json({ tree: [{ type: 'blob', path: 'index.html' }] });
  if (!/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+$/.test(u)) return undefined;
  return Response.json(status === 200 ? { full_name: u.split('/repos/')[1], default_branch: 'main', permissions: { push, pull: true } } : { message: 'x' }, { status });
};
const tokensIn = (kv) => [...kv.map].filter(([k]) => k.startsWith('atok:')).map(([k, v]) => ({ key: k, ...JSON.parse(v) }));
const securityRows = (env) => env.kiln_cloud.db.prepare('SELECT kind, account_id, detail FROM security_log ORDER BY kind, detail').all().map(r => `${r.kind} ${r.account_id} ${r.detail}`);

test('assistants: one is connected; it suggests and has 90 days unless the owner says otherwise, and only its hash is kept', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  await withFetch(github(), async () => {
    const r = await connect(env);
    assert.equal(r.status, 200, r.text);
    assert.match(r.json.token, /^[a-f0-9]{64}$/);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    const { made } = r.json;
    assert.deepEqual({ ...made, id: '', created: 0, exp: 0 }, { id: '', name: 'Claude for the menu', kind: 'suggest', paths: [''], keys: [], created: 0, exp: 0 });
    assert.equal(made.exp - made.created, 90 * DAY);
    const [kept] = tokensIn(kv);
    assert.equal(kept.key, `atok:${hash(r.json.token)}`);
    assert.equal(JSON.stringify([...kv.map]).includes(r.json.token), false, 'the token itself is stored nowhere');
    assert.equal(kv.expires.has(kept.key), true, 'and its hash goes with its days');
    assert.equal(await uses(env, r.json.token), 200);

    // The list never holds it, nor the hash it is stored under.
    const seen = await list(env);
    assert.deepEqual(seen.json, { ok: true, tokens: [made] });
    assert.equal(seen.text.includes(r.json.token) || seen.text.includes(hash(r.json.token)), false);
  });
  assert.deepEqual(env.kiln_cloud.db.prepare("SELECT feature, count FROM feature_use WHERE feature = 'api_token'").all().map(r => ({ ...r })), [{ feature: 'api_token', count: 1 }]);
});

test('assistants: the owner chooses what it may do, for how long and where', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  await withFetch(github(), async () => {
    const never = await connect(env, { kind: 'publish', days: 0, paths: ['/menu/'] });
    assert.deepEqual([never.json.made.kind, never.json.made.exp, never.json.made.paths], ['publish', null, ['menu']]);
    assert.equal(kv.expires.size, 0, 'no end');
    assert.equal((await connect(env, { kind: 'read', days: 365 })).json.made.kind, 'read');
    const before = tokensIn(kv).length;
    for (const [body, code] of [[{ name: '  ' }, 'no_name'], [{ name: 'pat@example.org' }, 'bad_name'], [{ kind: 'admin' }, 'bad_kind'], [{ days: 4000 }, 'bad_days'], [{ days: -1 }, 'bad_days'], [{ days: '90' }, 'bad_days']]) {
      const r = await connect(env, body);
      assert.deepEqual([r.status, r.json.code], [400, code], r.text);
      assert.equal(/token|kind|—|!/.test(r.json.error), false, `in plain words: ${r.json.error}`);
    }
    assert.equal(tokensIn(kv).length, before, 'nothing made by a refused one');
  });
});

test('assistants: access ends when the owner stops it, and nobody else’s does', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  await withFetch(github(), async () => {
    const one = (await connect(env)).json, two = (await connect(env, { name: 'The newsletter' })).json;
    assert.equal(await uses(env, one.token), 200);
    const r = await stop(env, one.made.id);
    assert.deepEqual([r.status, r.json], [200, { ok: true }]);
    assert.equal(await uses(env, one.token), 401, 'the very next call is refused');
    assert.equal(await uses(env, two.token), 200);
    assert.deepEqual((await list(env)).json.tokens.map(t => t.name), ['The newsletter']);
    // Not found is said as that, never as done: KV can be a minute behind.
    for (const id of [one.made.id, '', 'atok:', 'site-ada']) assert.deepEqual([(await stop(env, id)).status, (await stop(env, id)).json.code], [404, 'not_listed']);
    // One of another site of the same owner is not this site's to stop.
    const other = (await connect(env, {}, { site: 'kept-ada' })).json;
    assert.equal((await stop(env, other.made.id)).status, 404);
    assert.equal(tokensIn(kv).length, 2);
  });
});

test('assistants: a token from before there were kinds is listed with what it does, and one that ran out is not listed', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('atok:1', JSON.stringify(OLD));
  kv.map.set('atok:2', JSON.stringify({ ...OLD, id: 'abcd1235', name: 'reader', readonly: true, created: 6 }));
  kv.map.set('atok:3', JSON.stringify({ ...OLD, id: 'abcd1236', name: 'over', exp: Date.now() - DAY }));
  kv.map.set('atok:4', JSON.stringify({ ...OLD, id: 'abcd1237', name: 'elsewhere', repo: 'eve/shop' }));
  await withFetch(github(), async () => {
    assert.deepEqual((await list(env)).json.tokens.map(t => [t.name, t.kind]), [['reader', 'read'], ['newsletter', 'publish']]);
    assert.equal((await stop(env, 'abcd1237')).status, 404);
  });
  assert.equal(kv.map.has('atok:4'), true);
});

test('assistants: a list reads this site’s tokens and not every other site’s', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  for (let i = 0; i < 40; i++) await kv.put(`atok:x${i}`, JSON.stringify({ ...OLD, repo: `eve/shop-${i}` }), { metadata: { repo: `eve/shop-${i}` } });
  await withFetch(github(), async () => {
    await connect(env);
    const read = [], get = kv.get;
    kv.get = (k, type) => { if (k.startsWith('atok:')) read.push(k); return get.call(kv, k, type); };
    assert.equal((await list(env)).json.tokens.length, 1);
    assert.equal(read.length, 1);
  });
});

test('assistants: twenty on one site at once, from the dashboard and from the API alike', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  for (let i = 0; i < 19; i++) kv.map.set(`atok:${i}`, JSON.stringify({ ...OLD, id: `abcd12${10 + i}`, name: `script ${i}` }));
  kv.map.set('atok:other', JSON.stringify({ ...OLD, repo: 'eve/shop' }));
  await withFetch(github(), async () => {
    assert.equal((await connect(env)).status, 200, 'the twentieth');
    const full = await connect(env);
    assert.deepEqual([full.status, full.json.code], [409, 'too_many']);
    assert.match(full.json.error, /20 assistants connected/);
    const api = await worker.fetch(new Request('https://worker.example/admin/api-tokens', { method: 'POST', headers: { Authorization: 'Bearer gho_x', 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: 'ada/club', name: 'one more' }) }), env);
    assert.deepEqual([api.status, (await api.json()).code], [409, 'too_many']);
    assert.equal(tokensIn(kv).filter(t => t.repo === 'ada/club').length, 20);
    assert.equal((await stop(env, 'abcd1210')).status, 200);
    assert.equal((await connect(env)).status, 200, 'there is room again');
  });
});

test('assistants: nobody signed in, another account, a made-up site and a Google sign-in are refused, GitHub not asked', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('atok:1', JSON.stringify(OLD));
  const before = JSON.stringify(tokensIn(kv));
  await withFetch(github(), async (calls) => {
    for (const go of [list, (e, o) => connect(e, {}, o), (e, o) => stop(e, OLD.id, o)]) {
      assert.equal((await go(env, { token: 'nobody' })).status, 401);
      const theirs = await go(env, { token: 'tok-eve' });
      assert.equal(theirs.status, 404);
      assert.equal(theirs.text, (await go(env, { token: 'tok-eve', site: 'no-such-site' })).text, 'the same words for not yours and not there');
      assert.equal((await go(env, { token: 'tok-gus' })).json.code, 'needs_github');
    }
    assert.deepEqual(calls, []);
  });
  assert.equal(JSON.stringify(tokensIn(kv)), before);
  assert.deepEqual(securityRows(env), ['cross_account acct-eve site']);
});

test('assistants: a request that another website makes in the owner’s browser is nobody’s', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('atok:1', JSON.stringify(OLD));
  // The dashboard's sign-in travels in a header only its own page can set. Another site's page can send no more than cookies.
  const from = { token: null, headers: { Origin: 'https://elsewhere.example', Cookie: 'csess=tok; session=tok', 'Content-Type': 'text/plain' } };
  await withFetch(github(), async () => {
    for (const r of [await list(env, from), await connect(env, {}, from), await stop(env, OLD.id, from)]) {
      assert.equal(r.status, 401);
      assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
    }
    const asked = await worker.fetch(new Request('https://worker.example/cloud/sites/tokens', { method: 'OPTIONS', headers: { Origin: 'https://elsewhere.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' } }), env);
    assert.equal(asked.headers.get('Access-Control-Allow-Origin'), null, 'and may not ask with that header');
  });
  assert.equal(tokensIn(kv).length, 1);
});

test('assistants: an owner GitHub says can no longer push is refused and logged; when GitHub cannot be asked nothing is shown', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('atok:1', JSON.stringify(OLD));
  const all = async () => [await list(env), await connect(env), await stop(env, OLD.id)];
  await withFetch(github(false), async () => { for (const r of await all()) assert.deepEqual([r.status, r.json.code, r.text.includes('newsletter')], [403, 'not_yours', false]); });
  assert.deepEqual(securityRows(env), ['cross_account acct-1 assistants']);
  await withFetch(github(true, 500), async () => { for (const r of await all()) { assert.deepEqual([r.status, r.json.code], [503, 'github']); assert.match(r.json.error, /its AI assistants are not shown or changed/); } });
  assert.equal(tokensIn(kv).length, 1);
});

test('assistants: with no plan none is connected, and those there are can be seen and stopped', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('atok:1', JSON.stringify({ ...OLD, repo: 'ada/old' }));
  const at = { site: 'ended-ada' };
  await withFetch(github(), async () => {
    const r = await connect(env, {}, at);
    assert.deepEqual([r.status, r.json.code], [403, 'plan_ended']);
    assert.equal((await list(env, at)).json.tokens.length, 1);
    assert.equal((await stop(env, OLD.id, at)).status, 200);
  });
  assert.equal(tokensIn(kv).length, 0);
});

test('assistants: counted for each account apart from People, and refused past the count', { skip: d1Skip }, async () => {
  const counted = new Map();
  const RL_LOOK = { async limit({ key }) { counted.set(key, (counted.get(key) || 0) + 1); return { success: counted.get(key) <= 10 }; } };
  const { env, kv } = world({ RL_LOOK });
  await withFetch(github(), async () => {
    for (let i = 0; i < 10; i++) assert.equal((await list(env)).status, 200);
    const r = await connect(env);
    assert.deepEqual([r.status, r.json.code], [429, 'too_often']);
    assert.equal((await ask(env, 'GET', '/cloud/sites/people')).status, 200);
  });
  assert.equal(tokensIn(kv).length, 0);
  assert.deepEqual(securityRows(env), ['rate_limited acct-1 assistants']);
});

test('assistants: the dashboard is told that this service has them', { skip: d1Skip }, async () => {
  const { env } = world();
  await withFetch(github(), async () => { assert.equal((await ask(env, 'GET', '/cloud/me')).json.assistants, true); });
});
