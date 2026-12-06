/**
 * One person, one account, at sign-in (ONE_ACCOUNT, engage.js; cloud.js
 * googleAccount, confirmedAccounts, emailAccount; the address rule in
 * joins.js). A Google sign-in whose address Google runs (Gmail, or a Workspace
 * account of the address's own domain), or a link we emailed opened in time,
 * that belongs to exactly one account signs in to that account and adds the
 * way, with a page that says so once and a quiet "Make a separate account
 * instead". Everything else finds or makes its account as before. Every test
 * goes through the real sign-in routes over a SQLite-backed D1 stand-in, a
 * stand-in Google and a stand-in GitHub.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import worker from '../worker/index.js';
import { emailDashboardSignIn, isCloudAdmin } from '../worker/cloud.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addAccount, addSite, d1Skip } from './d1-fake.js';

const DASH = 'https://app.example';
const ADMIN = '42';
const world = (on = true, extra = {}) => {
  const kv = fakeKV();
  kv.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec' }));
  return cloudEnv(kv, { CLOUD_DASHBOARD: DASH, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', CLOUD_ADMIN_ID: ADMIN, ...(on ? { ONE_ACCOUNT: 'on' } : {}), ...extra });
};
const req = (env, p, init = {}) => worker.fetch(new Request(`https://worker.example${p}`, { redirect: 'manual', ...init }), env);
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });

/** Presses "Sign in with Google": answers the state the browser holds. */
async function startGoogle(env) {
  const start = await req(env, '/cloud/login/google');
  assert.equal(start.status, 302);
  return new URL(start.headers.get('Location')).searchParams.get('state');
}
/** Google, as it answers for `who` (`over` laid on its claims, e.g. hd). */
const google = (who, over = {}) => async (url) => {
  if (url === 'https://oauth2.googleapis.com/token') return jsonRes({ id_token: 'idt' });
  if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) return jsonRes({ aud: 'gid', sub: who.sub, email: who.email, name: who.name || 'Rosa', email_verified: 'true', ...over });
};
const back = (env, state) => req(env, `/google/callback?code=c&state=${state}`, { headers: { Cookie: `__Host-kiln_signin=${state}` } });
async function googleIn(env, who, over = {}) {
  const state = await startGoogle(env);
  return withFetch(google(who, over), () => back(env, state));
}
/** Opens a link we emailed to `email` for the dashboard (the record /email/login keeps), `late` = after it ran out. */
async function emailIn(env, email, { late = false } = {}) {
  const t = randomBytes(32).toString('hex');
  env.KILN.map.set(`elink:${createHash('sha256').update(t).digest('hex')}`, JSON.stringify({ for: 'dashboard', dash: DASH, email, req: null, exp: Date.now() + (late ? -1000 : 600000) }));
  return req(env, '/email/open', form({ t, for: 'dashboard' }));
}
/** GitHub signs in `user` at the dashboard. */
async function githubIn(env, user) {
  env.KILN.map.set('cstate:s1', '1');
  return withFetch(async (url) => {
    if (url === 'https://github.com/login/oauth/access_token') return jsonRes({ access_token: 'ghu_new' });
    if (url === 'https://api.github.com/user') return jsonRes(user);
  }, () => req(env, '/cloud/callback?code=c1&state=s1', { headers: { Cookie: '__Host-kiln_signin=s1' } }));
}
const tokenIn = (s) => (String(s || '').match(/#kc_token=([0-9a-f-]{36})/) || [])[1];
const sessionOf = (env, token) => JSON.parse(env.KILN.map.get(`csess:${token}`) || 'null');
const row = (env, sql, ...a) => env.kiln_cloud.row(sql, ...a);
const count = (env) => row(env, 'SELECT COUNT(*) n FROM accounts').n;
const ofAccount = (env, id) => ({ ...row(env, 'SELECT google_sub, google_email, signin_email, github_id FROM accounts WHERE id = ?', id) });
/** Where a sign-in landed: { joined: the page was shown, account, token, body }. */
async function landed(env, res) {
  const body = res.status === 200 ? await res.text() : '';
  const token = res.status === 302 ? tokenIn(res.headers.get('Location')) : tokenIn(body);
  assert.ok(token, `a sign-in (${res.status})`);
  return { joined: res.status === 200, account: sessionOf(env, token).account_id, token, body };
}
const separate = (env, body) => req(env, '/cloud/signin/separate', form({ c: (body.match(/name="c" value="([a-f0-9]{64})"/) || [])[1] || '' }));

test('a Gmail Google sign-in joins the one account an emailed link made, and says so once', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'mail-1', signin_email: 'rosa@gmail.com' });
  const n = count(env);
  const first = await landed(env, await googleIn(env, { sub: 'g-1', email: 'rosa@gmail.com' }));
  assert.equal(first.joined, true);
  assert.equal(first.account, 'mail-1');
  assert.equal(count(env), n, 'no second account');
  assert.deepEqual(ofAccount(env, 'mail-1'), { google_sub: 'g-1', google_email: 'rosa@gmail.com', signin_email: 'rosa@gmail.com', github_id: null });
  assert.match(first.body, /<h1[^>]*>You already have a Kiln account<\/h1>/);
  assert.match(first.body, /This address already has a Kiln account, so we signed you in to it\. You can now sign in with Google too\./);
  assert.match(first.body, />Go to your dashboard<\/a>/);
  assert.match(first.body, />Make a separate account instead<\/button>/);
  assert.equal(/Rosa|rosa@/.test(first.body), false, 'no name or address on the page');
  const again = await landed(env, await googleIn(env, { sub: 'g-1', email: 'rosa@gmail.com' }));
  assert.deepEqual([again.joined, again.account], [false, 'mail-1'], 'the next Google sign-in goes straight in');
});

test('a Workspace Google sign-in joins only when hd is the address\'s own domain', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'mail-1', signin_email: 'rosa@co.example' });
  addAccount(env, { id: 'mail-2', signin_email: 'max@co.example' });
  const other = await landed(env, await googleIn(env, { sub: 'g-2', email: 'max@co.example' }, { hd: 'parent.example' }));
  assert.equal(other.joined, false);
  assert.notEqual(other.account, 'mail-2', 'a secondary domain of the Workspace proves nothing');
  const own = await landed(env, await googleIn(env, { sub: 'g-1', email: 'rosa@co.example' }, { hd: 'Co.Example' }));
  assert.deepEqual([own.joined, own.account], [true, 'mail-1']);
});

test('an outside address on a personal Google account joins nothing (a mailbox since given to somebody else)', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'new-holder', signin_email: 'sam@work.example' });
  const n = count(env);
  const s = await landed(env, await googleIn(env, { sub: 'g-old', email: 'sam@work.example' }));
  assert.equal(s.joined, false);
  assert.notEqual(s.account, 'new-holder');
  assert.equal(count(env), n + 1, 'a separate account, as for anybody new');
  assert.deepEqual(ofAccount(env, 'new-holder'), { google_sub: null, google_email: null, signin_email: 'sam@work.example', github_id: null });
});

test('a recycled Workspace address never takes the old holder\'s account', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'old-al', google_sub: 'g-old', google_email: 'al@co.example' });
  const s = await landed(env, await googleIn(env, { sub: 'g-new', email: 'al@co.example' }, { hd: 'co.example' }));
  assert.equal(s.joined, false);
  assert.notEqual(s.account, 'old-al');
  assert.equal(ofAccount(env, 'old-al').google_sub, 'g-old');
});

test('a Gmail dotted or +tag variant does not join a different account; upper case finds the account', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'jd', signin_email: 'j.doe@gmail.com' });
  for (const [sub, email] of [['g-a', 'jdoe@gmail.com'], ['g-b', 'j.doe+kiln@gmail.com']]) {
    const s = await landed(env, await googleIn(env, { sub, email }));
    assert.equal(s.joined, false, email);
    assert.notEqual(s.account, 'jd', email);
  }
  assert.equal(ofAccount(env, 'jd').google_sub, null);
  const upper = await landed(env, await googleIn(env, { sub: 'g-c', email: 'J.Doe@GMAIL.com' }));
  assert.deepEqual([upper.joined, upper.account], [true, 'jd']);
  const env2 = world();
  addAccount(env2, { id: 'jd', signin_email: 'j.doe@gmail.com' });
  assert.equal((await landed(env2, await emailIn(env2, 'J.DOE@Gmail.com'))).account, 'jd', 'an emailed link in upper case too');
});

test('GitHub\'s public email never joins an account', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'mail-1', signin_email: 'rosa@gmail.com' });
  const n = count(env);
  const res = await githubIn(env, { login: 'rosa', id: 7, email: 'rosa@gmail.com' });
  assert.equal(res.status, 302);
  const s = sessionOf(env, tokenIn(res.headers.get('Location')));
  assert.notEqual(s.account_id, 'mail-1');
  assert.equal(count(env), n + 1);
  assert.deepEqual(ofAccount(env, 'mail-1'), { google_sub: null, google_email: null, signin_email: 'rosa@gmail.com', github_id: null });
});

test('an emailed link opened in time joins the one Google account that has the address, and reaches an account that began with GitHub by its own address', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'goo', google_sub: 'g-1', google_email: 'rosa@gmail.com' });
  const n = count(env);
  const s = await landed(env, await emailIn(env, 'rosa@gmail.com'));
  assert.deepEqual([s.joined, s.account], [true, 'goo']);
  assert.match(s.body, /so we signed you in to it\. You can now sign in with a link sent to this address too\./);
  assert.equal(ofAccount(env, 'goo').signin_email, 'rosa@gmail.com');
  assert.equal(count(env), n);
  assert.equal((await landed(env, await emailIn(env, 'rosa@gmail.com'))).joined, false, 'once');
  env.kiln_cloud.exec("UPDATE accounts SET signin_email = 'ada@gmail.com' WHERE id = 'acct-1'");   // began with GitHub (a join gave it the address)
  const ada = await landed(env, await emailIn(env, 'ada@gmail.com'));
  assert.deepEqual([ada.joined, ada.account], [false, 'acct-1']);
  assert.equal(isCloudAdmin(sessionOf(env, ada.token), env), false);
});

test('an emailed link opened later than allowed proves nothing and joins nothing', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'goo', google_sub: 'g-1', google_email: 'rosa@gmail.com' });
  const n = count(env), keys = env.KILN.map.size;
  const res = await emailIn(env, 'rosa@gmail.com', { late: true });
  assert.equal(res.status, 410);
  assert.equal(count(env), n);
  assert.equal(ofAccount(env, 'goo').signin_email, null);
  assert.equal([...env.KILN.map.keys()].filter(k => k.startsWith('csess:') || k.startsWith('separate:')).length, 1, 'nobody signed in');
  assert.ok(env.KILN.map.size <= keys);
  // Handed a run-out link all the same, the sign-in proves nothing: it lands as before, adding no way.
  const stale = await emailDashboardSignIn(env, { email: 'rosa@gmail.com', exp: Date.now() - 1 });
  assert.equal(stale.status, 302);
  assert.equal(sessionOf(env, tokenIn(stale.headers.get('Location'))).account_id, 'goo');
  assert.equal(ofAccount(env, 'goo').signin_email, null);
});

test('the operator\'s account is never joined', { skip: d1Skip }, async () => {
  const env = world();
  env.kiln_cloud.exec(`UPDATE accounts SET github_id = ${ADMIN}, google_sub = 'g-op', google_email = 'op@gmail.com' WHERE id = 'acct-1'`);
  const byLink = await landed(env, await emailIn(env, 'op@gmail.com'));
  assert.equal(byLink.joined, false);
  assert.notEqual(byLink.account, 'acct-1', 'an emailed link never reaches it by its Google address');
  assert.equal(ofAccount(env, 'acct-1').signin_email, null);
  const env2 = world();
  env2.kiln_cloud.exec(`UPDATE accounts SET github_id = ${ADMIN}, signin_email = 'boss@gmail.com' WHERE id = 'acct-1'`);
  const byGoogle = await landed(env2, await googleIn(env2, { sub: 'g-x', email: 'boss@gmail.com' }));
  assert.equal(byGoogle.joined, false);
  assert.notEqual(byGoogle.account, 'acct-1');
  assert.equal(ofAccount(env2, 'acct-1').google_sub, null);
  const own = await landed(env2, await emailIn(env2, 'boss@gmail.com'));
  assert.deepEqual([own.joined, own.account], [false, 'acct-1'], 'its own email way still signs it in');
  assert.equal(isCloudAdmin(sessionOf(env2, own.token), env2), false, 'and that sign-in is not the operator');
});

test('30 sign-ins at once by the same new way make one account', { skip: d1Skip }, async () => {
  const env = world();
  const n = count(env);
  const links = await Promise.all(Array.from({ length: 30 }, () => emailIn(env, 'new@gmail.com')));
  const byLink = new Set(await Promise.all(links.map(async r => (await landed(env, r)).account)));
  assert.equal(byLink.size, 1);
  assert.equal(count(env), n + 1);
  addAccount(env, { id: 'mail-1', signin_email: 'rosa@gmail.com' });
  const states = [];
  for (let i = 0; i < 30; i++) states.push(await startGoogle(env));
  const res = await withFetch(google({ sub: 'g-1', email: 'rosa@gmail.com' }), () => Promise.all(states.map(s => back(env, s))));
  const byGoogle = new Set(await Promise.all(res.map(async r => (await landed(env, r)).account)));
  assert.deepEqual([...byGoogle], ['mail-1']);
  assert.equal(count(env), n + 2);
  assert.equal(row(env, "SELECT COUNT(*) n FROM accounts WHERE google_sub = 'g-1'").n, 1);
});

test('ONE_ACCOUNT off: every sign-in finds or makes its account exactly as before', { skip: d1Skip }, async () => {
  for (const value of [undefined, 'off', 'ON']) {
    const env = world(false, value === undefined ? {} : { ONE_ACCOUNT: value });
    addAccount(env, { id: 'mail-1', signin_email: 'rosa@gmail.com' });
    addAccount(env, { id: 'outside', signin_email: 'sam@work.example' });
    addAccount(env, { id: 'goo', google_sub: 'g-9', google_email: 'lee@gmail.com' });
    env.kiln_cloud.exec("UPDATE accounts SET signin_email = 'ada@gmail.com' WHERE id = 'acct-1'");
    const gmail = await landed(env, await googleIn(env, { sub: 'g-1', email: 'rosa@gmail.com' }));
    assert.deepEqual([gmail.joined, gmail.account], [false, 'mail-1'], `${value}: joins without a page, as before`);
    const outside = await landed(env, await googleIn(env, { sub: 'g-2', email: 'sam@work.example' }));
    assert.equal(outside.account, 'outside', `${value}: any verified address, as before`);
    const link = await landed(env, await emailIn(env, 'lee@gmail.com'));
    assert.deepEqual([link.joined, link.account], [false, 'goo']);
    assert.equal(ofAccount(env, 'goo').signin_email, null, `${value}: no way added`);
    const n = count(env);
    // An account that began with GitHub is not reached; its address cannot make a second account either, so the sign-in stops, as before.
    assert.equal((await emailIn(env, 'ada@gmail.com')).status, 503, `${value}: not reached`);
    assert.equal(count(env), n);
    assert.equal([...env.KILN.map.keys()].some(k => k.startsWith('separate:')), false);
    assert.equal((await req(env, '/cloud/signin/separate', form({ c: 'a'.repeat(64) }))).status, 410);
  }
});

test('"Make a separate account instead" makes a separate account, once', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'mail-1', signin_email: 'rosa@gmail.com' });
  const n = count(env);
  const joined = await landed(env, await googleIn(env, { sub: 'g-1', email: 'rosa@gmail.com' }));
  const res = await separate(env, joined.body);
  assert.equal(res.status, 302);
  const mine = sessionOf(env, tokenIn(res.headers.get('Location')));
  assert.notEqual(mine.account_id, 'mail-1');
  assert.equal(count(env), n + 1);
  assert.deepEqual(ofAccount(env, 'mail-1'), { google_sub: null, google_email: null, signin_email: 'rosa@gmail.com', github_id: null });
  assert.deepEqual(ofAccount(env, mine.account_id), { google_sub: 'g-1', google_email: 'rosa@gmail.com', signin_email: null, github_id: null });
  assert.equal(sessionOf(env, joined.token), null, 'the sign-in to the joined account is gone');
  assert.equal((await separate(env, joined.body)).status, 410, 'once');
  assert.equal((await landed(env, await googleIn(env, { sub: 'g-1', email: 'rosa@gmail.com' }))).account, mine.account_id);
  assert.equal((await landed(env, await emailIn(env, 'rosa@gmail.com'))).account, 'mail-1', 'each way keeps its own account');
  // The same by an emailed link.
  const env2 = world();
  addAccount(env2, { id: 'goo', google_sub: 'g-1', google_email: 'rosa@gmail.com' });
  const viaLink = await landed(env2, await emailIn(env2, 'rosa@gmail.com'));
  const res2 = await separate(env2, viaLink.body);
  assert.equal(res2.status, 302);
  const own = sessionOf(env2, tokenIn(res2.headers.get('Location'))).account_id;
  assert.notEqual(own, 'goo');
  assert.equal(ofAccount(env2, 'goo').signin_email, null);
  assert.equal((await landed(env2, await emailIn(env2, 'rosa@gmail.com'))).account, own, 'the next link lands on the separate account');
  assert.equal((await landed(env2, await googleIn(env2, { sub: 'g-1', email: 'rosa@gmail.com' }))).account, 'goo');
});

// Review L2 (2026-12-06): "Make a separate account instead" never leaves the joined account with no way in.
test('"Make a separate account instead" after the other way was removed changes nothing and the choice has run out', { skip: d1Skip }, async () => {
  const env = world();
  const g = await landed(env, await googleIn(env, { sub: 'g-9', email: 'gee@gmail.com' }));
  addSite(env, { id: 'site-gee', account_id: g.account, repo: 'gee/site', origin: 'https://gee.example' });
  const e = await landed(env, await emailIn(env, 'gee@gmail.com'));   // the link joins: the Google account takes the email way
  const rm = await worker.fetch(new Request('https://worker.example/cloud/ways/remove', { method: 'POST', headers: { Authorization: `Bearer ${e.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ way: 'google' }) }), env);
  assert.equal(rm.status, 200);
  const n = count(env);
  const sep = await separate(env, e.body);
  assert.equal(sep.status, 410);
  assert.match(await sep.text(), /This choice has run out/);
  assert.equal(count(env), n, 'no account is made');
  assert.equal(ofAccount(env, g.account).signin_email, 'gee@gmail.com', 'the account with the site keeps its one way in');
  assert.equal(row(env, 'SELECT account_id FROM sites WHERE id = ?', 'site-gee').account_id, g.account);
});
