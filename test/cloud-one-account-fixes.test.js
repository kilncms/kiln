/**
 * ONE_ACCOUNT: the gaps a security read found, each through the real routes
 * over the SQLite-backed D1 stand-in.
 *   An emailed link adds an email way to a Google-begun account only when the
 *   account was found by a Gmail address (Google is the authority for no other).
 *   The operator's account is never a join target, also on a service that knows
 *   the operator only by login (CLOUD_ADMIN, no CLOUD_ADMIN_ID).
 *   A session whose own way to sign in was taken off ends at its next request,
 *   also when the KV sweep at removal missed it.
 *   A session that came in by Google or by email is never the operator, also
 *   after it connected GitHub.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addAccount, d1Skip } from './d1-fake.js';

const DASH = 'https://app.example';
const world = (on = true, extra = {}) => {
  const kv = fakeKV();
  kv.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec' }));
  return cloudEnv(kv, { CLOUD_DASHBOARD: DASH, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', CLOUD_ADMIN_ID: '42', ...(on ? { ONE_ACCOUNT: 'on' } : {}), ...extra });
};
const req = (env, p, init = {}) => worker.fetch(new Request(`https://worker.example${p}`, { redirect: 'manual', ...init }), env);
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
const as = (token, body) => ({ method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: DASH }, body: JSON.stringify(body || {}) });
const me = async (env, token) => (await req(env, '/cloud/me', { headers: { Authorization: `Bearer ${token}`, Origin: DASH } })).status;
const signedIn = (env, token, s) => env.KILN.map.set(`csess:${token}`, JSON.stringify({ login: null, uid: null, gh: null, ...s }));
const adminLook = (env, token) => req(env, '/admin/cloud/customer/join?a=x&b=y', { headers: { Authorization: `Bearer ${token}`, Origin: DASH } });
async function googleIn(env, who, over = {}) {
  const start = await req(env, '/cloud/login/google');
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  return withFetch(async (url) => {
    if (url === 'https://oauth2.googleapis.com/token') return jsonRes({ id_token: 'idt' });
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) return jsonRes({ aud: 'gid', sub: who.sub, email: who.email, name: 'X', email_verified: 'true', ...over });
  }, () => req(env, `/google/callback?code=c&state=${state}`, { headers: { Cookie: `__Host-kiln_signin=${state}` } }));
}
async function emailIn(env, email) {
  const t = randomBytes(32).toString('hex');
  env.KILN.map.set(`elink:${createHash('sha256').update(t).digest('hex')}`, JSON.stringify({ for: 'dashboard', dash: DASH, email, req: null, exp: Date.now() + 600000 }));
  return req(env, '/email/open', form({ t, for: 'dashboard' }));
}
const tokenIn = (s) => (String(s || '').match(/#kc_token=([0-9a-f-]{36})/) || [])[1];
async function landed(env, res) {
  const body = res.status === 200 ? await res.text() : '';
  const token = res.status === 302 ? tokenIn(res.headers.get('Location')) : tokenIn(body);
  assert.ok(token, `a sign-in (${res.status})`);
  return { joined: res.status === 200, account: JSON.parse(env.KILN.map.get(`csess:${token}`)).account_id, token, body };
}
const ways = (env, id) => ({ ...env.kiln_cloud.row('SELECT github_id, github_login, google_sub, google_email, signin_email FROM accounts WHERE id = ?', id) });

test('an emailed link adds an email way to a Google account only when it was found by a Gmail address', { skip: d1Skip }, async () => {
  for (const on of [false, true]) {
    const env = world(on);
    // The old holder of alice@co.example signed in with a personal Google account registered with that outside address.
    const g = await landed(env, await googleIn(env, { sub: 'g-old', email: 'alice@co.example' }));
    // The mailbox now belongs to somebody new, who signs in with our emailed link: signed in to that account, as with the switch off, and nothing written.
    const e = await landed(env, await emailIn(env, 'alice@co.example'));
    assert.equal(e.account, g.account, `as before (switch ${on ? 'on' : 'off'})`);
    assert.equal(e.joined, false, 'no page says a way was added');
    assert.equal(ways(env, g.account).signin_email, null, 'the outside address does not become a way into that account');
    // Once the old holder's Google address changes, the link no longer reaches that account.
    await landed(env, await googleIn(env, { sub: 'g-old', email: 'old.alice@gmail.com' }));
    const again = await landed(env, await emailIn(env, 'alice@co.example'));
    assert.notEqual(again.account, g.account, 'the reach ends with the Google address');
  }
  // A Gmail address, which Google is the authority for, still joins.
  const env = world(true);
  const g = await landed(env, await googleIn(env, { sub: 'g-2', email: 'bea@gmail.com' }));
  const e = await landed(env, await emailIn(env, 'bea@gmail.com'));
  assert.equal(e.account, g.account); assert.equal(e.joined, true);
  assert.equal(ways(env, g.account).signin_email, 'bea@gmail.com');
  // An account that began with GitHub and holds an outside Google address (an earlier Add Google) is not reached by that address.
  const env2 = world(true);
  addAccount(env2, { id: 'gh1', github_login: 'cy', github_id: 9, google_sub: 'g-cy', google_email: 'cy@co.example', created_at: 1 });
  const c = await landed(env2, await emailIn(env2, 'cy@co.example'));
  assert.notEqual(c.account, 'gh1'); assert.equal(ways(env2, 'gh1').signin_email, null);
});

test("the operator's account is never joined, also when the service knows the operator only by login", { skip: d1Skip }, async () => {
  for (const id of ['42', '']) {
    const env = world(true, { CLOUD_ADMIN_ID: id, CLOUD_ADMIN: 'erik' });
    addAccount(env, { id: 'op', github_login: 'erik', github_id: 42, signin_email: 'erik@gmail.com', created_at: 1 });
    const g = await landed(env, await googleIn(env, { sub: 'g-op', email: 'erik@gmail.com' }));
    assert.notEqual(g.account, 'op', `a Gmail Google sign-in does not join it (CLOUD_ADMIN_ID "${id}")`);
    assert.equal(ways(env, 'op').google_sub, null);
    const e = await landed(env, await emailIn(env, 'erik@gmail.com'));
    assert.equal(e.account, 'op', 'its own email way still signs in to it');
    assert.equal((await adminLook(env, e.token)).status, 403, 'and that session is not the operator');
  }
  for (const id of ['42', '']) {
    const env = world(true, { CLOUD_ADMIN_ID: id, CLOUD_ADMIN: 'erik' });
    addAccount(env, { id: 'op', github_login: 'erik', github_id: 42, google_sub: 'g-op', google_email: 'erik.g@gmail.com', created_at: 1 });
    const e = await landed(env, await emailIn(env, 'erik.g@gmail.com'));
    assert.notEqual(e.account, 'op', `an emailed link to its Gmail Google address does not join it (CLOUD_ADMIN_ID "${id}")`);
    assert.equal(ways(env, 'op').signin_email, null);
  }
});

test('a session whose own way was taken off ends at its next request, also when the sweep missed it', { skip: d1Skip }, async () => {
  const env = world(true);
  addAccount(env, { id: 'a1', github_login: 'dee', github_id: 7, google_sub: 'g-1', google_email: 'dee@gmail.com', signin_email: 'dee@example.org', created_at: 1 });
  signedIn(env, 'tok-mail', { account_id: 'a1', byEmail: { email: 'dee@example.org', name: null } });
  signedIn(env, 'tok-g', { account_id: 'a1', google: { sub: 'g-1', email: 'dee@gmail.com', name: 'D' } });
  signedIn(env, 'tok-gh', { account_id: 'a1', login: 'dee', uid: 7, gh: 'ghu_x' });
  for (const t of ['tok-mail', 'tok-g', 'tok-gh']) assert.equal(await me(env, t), 200, t);
  for (const [way, token, asker] of [['google', 'tok-g', 'tok-mail'], ['github', 'tok-gh', 'tok-mail']]) {
    const saved = env.KILN.map.get(`csess:${token}`);
    assert.equal((await req(env, '/cloud/ways/remove', as(asker, { way }))).status, 200, way);
    env.KILN.map.set(`csess:${token}`, saved);   // as if the sweep's listing had missed it (KV lists are eventually consistent)
    assert.equal(await me(env, token), 401, `the ${way} session is signed out`);
    assert.equal(env.KILN.map.has(`csess:${token}`), false, 'and its key is tidied away');
    assert.equal(await me(env, asker), 200, 'the asking session stays');
  }
  // A Google session whose Google id is no longer the account's, and an emailed link's session whose address is no longer its way.
  addAccount(env, { id: 'a2', google_sub: 'g-new', google_email: 'eve@gmail.com', signin_email: 'eve@example.org', created_at: 2 });
  signedIn(env, 'tok-oldg', { account_id: 'a2', google: { sub: 'g-old', email: 'eve@gmail.com', name: 'E' } });
  signedIn(env, 'tok-oldmail', { account_id: 'a2', byEmail: { email: 'eve.old@example.org', name: null } });
  signedIn(env, 'tok-gmail', { account_id: 'a2', byEmail: { email: 'Eve@gmail.com', name: null } });
  assert.equal(await me(env, 'tok-oldg'), 401);
  assert.equal(await me(env, 'tok-oldmail'), 401);
  assert.equal(await me(env, 'tok-gmail'), 200, 'an emailed link to its Google address signs in as it always has');
  // With the switch off, sessions that match their account keep working.
  const off = world(false);
  addAccount(off, { id: 'b1', github_login: 'fay', github_id: 8, created_at: 1 });
  signedIn(off, 'tok-b', { account_id: 'b1', login: 'fay', uid: 8, gh: 'ghu_y' });
  assert.equal(await me(off, 'tok-b'), 200);
});

test('a session that came in by Google or by email is never the operator, also after it connected GitHub', { skip: d1Skip }, async () => {
  const env = world(true);
  addAccount(env, { id: 'op', github_login: 'erik', github_id: 42, google_sub: 'g-op', google_email: 'erik@gmail.com', signin_email: 'erik@example.org', created_at: 1 });
  signedIn(env, 'tok-gh', { account_id: 'op', login: 'erik', uid: 42, gh: 'ghu_o' });
  signedIn(env, 'tok-linked-g', { account_id: 'op', login: 'erik', uid: 42, gh: 'ghu_o', google: { sub: 'g-op', email: 'erik@gmail.com', name: 'E' } });
  signedIn(env, 'tok-linked-mail', { account_id: 'op', login: 'erik', uid: 42, gh: 'ghu_o', byEmail: { email: 'erik@example.org', name: null } });
  assert.notEqual((await adminLook(env, 'tok-gh')).status, 403, 'the GitHub sign-in is the operator');
  assert.equal((await adminLook(env, 'tok-linked-g')).status, 403);
  assert.equal((await adminLook(env, 'tok-linked-mail')).status, 403);
});
