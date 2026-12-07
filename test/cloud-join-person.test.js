/**
 * A person joins two Kiln accounts they hold, and manages their ways to sign
 * in (ONE_ACCOUNT, engage.js; cloud.js /cloud/join/start, /cloud/join/finish,
 * /cloud/ways/remove and the `ways` of /cloud/me; joins.js does the join).
 * Signed in to one account, the person signs in to the other by one of its
 * ways in the same browser; the preview says which stays and what moves; the
 * confirm joins them and the kept account gets one email. Every test goes
 * through the real routes over a SQLite-backed D1 stand-in, with a stand-in
 * GitHub and Google.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import worker from '../worker/index.js';
import { POSTAL } from '../worker/mail.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addAccount, addSite, d1Skip } from './d1-fake.js';

const DASH = 'https://app.example';
const ADMIN = '42';
const T = Date.now() - 86400000;
function world(on = true) {
  const kv = fakeKV();
  kv.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec' }));
  const sent = [];
  const env = cloudEnv(kv, {
    CLOUD_DASHBOARD: DASH, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', CLOUD_ADMIN_ID: ADMIN,
    CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async (m) => { sent.push(m); return { messageId: `m-${sent.length}` }; } },
    ...(on ? { ONE_ACCOUNT: 'on' } : {}),
  });
  env.sent = sent;
  return env;
}
const req = (env, p, init = {}) => worker.fetch(new Request(`https://worker.example${p}`, { redirect: 'manual', ...init }), env);
const as = (token, body) => ({ method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: DASH }, body: JSON.stringify(body || {}) });
const me = async (env, token) => { const r = await req(env, '/cloud/me', { headers: { Authorization: `Bearer ${token}`, Origin: DASH } }); return { status: r.status, body: r.status === 200 ? await r.json() : null }; };
const signedIn = (env, token, s) => env.KILN.map.set(`csess:${token}`, JSON.stringify({ login: null, uid: null, gh: null, ...s }));
const row = (env, sql, ...a) => env.kiln_cloud.row(sql, ...a);
const count = (env, t = 'accounts') => row(env, `SELECT COUNT(*) n FROM ${t}`).n;
const snapshot = async (env) => JSON.stringify(await Promise.all(['accounts', 'sites', 'account_joins'].map(async t => (await env.kiln_cloud.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()).results.map(({ last_seen, ...r }) => r))));   // last_seen: a visit to the dashboard

/** Rosa: an account an emailed link made (older), signed in as `rosa`; and her GitHub account with a site. */
function rosa(env) {
  addAccount(env, { id: 'acct-mail', signin_email: 'rosa@gmail.com', created_at: T });
  addAccount(env, { id: 'acct-gh', github_login: 'rosa', github_id: 777, created_at: T + 1000 });
  addSite(env, { id: 'site-gh', account_id: 'acct-gh', repo: 'rosa/bakery', origin: 'https://bakery.example' });
  signedIn(env, 'tok-mail', { account_id: 'acct-mail', byEmail: { email: 'rosa@gmail.com', name: null } });
  signedIn(env, 'tok-gh', { account_id: 'acct-gh', login: 'rosa', uid: 777, gh: 'ghu_x' });
}
// Review L3: each start's second secret, kept as the dashboard keeps it, and sent with its code.
const SECRETS = new Map();
async function start(env, token) {
  const r = await req(env, '/cloud/join/start', as(token));
  assert.equal(r.status, 200);
  const j = await r.json();
  SECRETS.set(j.code, j.secret);
  return j;
}
const pathOf = (u) => { const x = new URL(u); return x.pathname + x.search; };
/** The other sign-in, in the browser that started it: answers where the person went back to. */
async function other(env, ways, way, who, { browser = true } = {}) {
  if (way === 'email') {
    const t = randomBytes(32).toString('hex');
    const join = new URL(ways.email).searchParams.get('join');
    env.KILN.map.set(`elink:${createHash('sha256').update(t).digest('hex')}`, JSON.stringify({ for: 'dashboard', dash: DASH, join, email: who.email, req: null, exp: Date.now() + (who.late ? -1000 : 600000) }));
    const r = await req(env, '/email/open', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ t, for: 'dashboard' }) });
    return r.headers.get('Location') || `page:${r.status}`;
  }
  const begun = await req(env, pathOf(ways[way]));
  assert.equal(begun.status, 302);
  const sent = new URL(begun.headers.get('Location'));
  if (sent.origin === DASH) return sent.toString();   // straight back: the code was no longer good
  const state = sent.searchParams.get('state');
  assert.equal(sent.searchParams.get('prompt'), 'select_account');
  assert.equal(sent.toString().includes(new URL(ways[way]).searchParams.get('join')), false, 'the code never goes to GitHub or Google');
  const cookie = browser ? { Cookie: `__Host-kiln_signin=${state}` } : {};
  const r = await withFetch(async (url) => {
    if (url === 'https://github.com/login/oauth/access_token') return jsonRes({ access_token: 'ghu_other' });
    if (url === 'https://api.github.com/user') return jsonRes({ login: who.login, id: who.id });
    if (url === 'https://oauth2.googleapis.com/token') return jsonRes({ id_token: 'idt' });
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) return jsonRes({ aud: 'gid', sub: who.sub, email: who.email, name: 'Rosa', email_verified: 'true' });
  }, () => req(env, way === 'github' ? `/cloud/callback?code=c1&state=${state}` : `/google/callback?code=c&state=${state}`, { headers: cookie }));
  return r.headers.get('Location') || `page:${r.status}`;
}
const keyOf = (to) => (String(to).match(/#kc_join=([0-9a-f]{64})$/) || [])[1];
const finish = (env, token, key, code, confirm) => req(env, '/cloud/join/finish', as(token, { key, code, secret: SECRETS.get(code), ...(confirm ? { confirm: true } : {}) }));

test('a join started and finished by the same person moves everything and the second account is gone', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  const s = await start(env, 'tok-mail');
  assert.equal(env.KILN.map.has('csess:tok-gh'), true);
  const to = await other(env, s.ways, 'github', { login: 'rosa', id: 777 });
  assert.match(to, /^https:\/\/app\.example\/\?join=confirm#kc_join=[0-9a-f]{64}$/);
  assert.equal(count(env), 3, 'the other sign-in changes nothing and signs nobody in (acct-1 is the harness\'s own)');
  const key = keyOf(to);
  const look = await finish(env, 'tok-mail', key, s.code);
  assert.equal(look.status, 200);
  const { preview } = await look.json();
  assert.deepEqual(preview, {
    stays: 'this', because: 'older',
    this: { ways: [{ kind: 'email', label: 'rosa@gmail.com' }], sites: [], paid_sites: 0, billing: false },
    other: { ways: [{ kind: 'github', label: '@rosa' }], sites: ['rosa/bakery'], paid_sites: 0, billing: false },
  });
  assert.equal(count(env), 3, 'the preview changes nothing');
  const done = await finish(env, 'tok-mail', key, s.code, true);
  assert.equal(done.status, 200);
  const out = await done.json();
  assert.equal(out.kept_here, true);
  assert.equal(out.token, undefined, 'the session that asked goes on');
  assert.equal(count(env), 2);
  assert.equal(row(env, 'SELECT account_id FROM sites WHERE id = ?', 'site-gh').account_id, 'acct-mail');
  assert.deepEqual({ ...row(env, 'SELECT github_id, github_login, signin_email FROM accounts WHERE id = ?', 'acct-mail') }, { github_id: 777, github_login: 'rosa', signin_email: 'rosa@gmail.com' });
  assert.deepEqual({ ...row(env, 'SELECT from_id, into_id, by FROM account_joins') }, { from_id: 'acct-gh', into_id: 'acct-mail', by: 'person' });
  assert.equal(env.KILN.map.has('csess:tok-gh'), false, "the joined account's sessions are signed out");
  const after = await me(env, 'tok-mail');
  assert.equal(after.status, 200);
  assert.deepEqual(after.body.sites.map(x => x.id), ['site-gh']);
  assert.deepEqual(after.body.account.ways, [{ kind: 'github', label: '@rosa', removable: true }, { kind: 'email', label: 'rosa@gmail.com', removable: true, this_session: true }]);
  assert.equal(JSON.stringify(after.body).includes('ghu_'), false, 'never a token');
  const again = await finish(env, 'tok-mail', key, s.code, true);
  assert.equal(again.status, 410, 'the key works once');
});

test('the account with billing stays, and the person goes on in it; Google and our link find only their own way', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'acct-a', github_login: 'max', github_id: 900, created_at: T });
  addAccount(env, { id: 'acct-b', google_sub: 'g-b', google_email: 'max@gmail.com', created_at: T + 1000 });
  addSite(env, { id: 'site-b', account_id: 'acct-b', stripe_subscription_id: 'sub_1', status: 'active' });
  signedIn(env, 'tok-a', { account_id: 'acct-a', login: 'max', uid: 900, gh: 'ghu_a' });
  const s = await start(env, 'tok-a');
  const key = keyOf(await other(env, s.ways, 'google', { sub: 'g-b', email: 'max@gmail.com' }));
  const { preview } = await (await finish(env, 'tok-a', key, s.code)).json();
  assert.deepEqual([preview.stays, preview.because, preview.other.paid_sites], ['other', 'billing', 1]);
  const out = await (await finish(env, 'tok-a', key, s.code, true)).json();
  assert.equal(out.kept_here, false);
  assert.match(out.token, /^[0-9a-f-]{36}$/);
  assert.equal((await me(env, 'tok-a')).status, 401, 'the old session is gone');
  const now = await me(env, out.token);
  assert.equal(now.body.account.id, 'acct-b');
  assert.deepEqual(now.body.account.ways.map(w => w.kind), ['github', 'google']);
  // A Google sign-in whose Google id has no account, and our link to an address no account signs in with, find nothing.
  addAccount(env, { id: 'acct-c', signin_email: 'cy@x.example', created_at: T });
  signedIn(env, 'tok-c', { account_id: 'acct-c', byEmail: { email: 'cy@x.example' } });
  const s2 = await start(env, 'tok-c');
  const k2 = keyOf(await other(env, s2.ways, 'google', { sub: 'g-new', email: 'cy@x.example' }));
  const r2 = await finish(env, 'tok-c', k2, s2.code);
  assert.equal(r2.status, 200);
  assert.deepEqual((await r2.json()).add, { kind: 'google', label: 'cy@x.example' }, 'the same address on a new Google id is not the account: it is offered as a way to add (cloud-join-operator.test.js)');
  const s3 = await start(env, 'tok-c');
  const k3 = keyOf(await other(env, s3.ways, 'email', { email: 'max@gmail.com' }));
  assert.equal((await (await finish(env, 'tok-c', k3, s3.code)).json()).add?.kind, 'email', "an address that is only another account's Google address is not its email way: it is offered as a way to add");
});

test('a join where the second sign-in is a different person is refused', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  addAccount(env, { id: 'acct-eve', github_login: 'eve', github_id: 666, created_at: T });
  signedIn(env, 'tok-eve', { account_id: 'acct-eve', login: 'eve', uid: 666, gh: 'ghu_e' });
  const before = await snapshot(env);
  // Rosa starts and passes the GitHub address on; Eve opens it and signs in as herself. The key lands in Eve's browser.
  const s = await start(env, 'tok-mail');
  const key = keyOf(await other(env, s.ways, 'github', { login: 'eve', id: 666 }));
  assert.ok(key);
  const guess = randomBytes(32).toString('hex');
  assert.equal((await finish(env, 'tok-eve', key, guess, true)).status, 410, "Eve's session and a guessed code");
  assert.equal((await finish(env, 'tok-mail', key, s.code, true)).status, 410, 'a key used wrongly once is gone, even for the right person');
  // Eve with Rosa's code too, but her own session.
  const s2 = await start(env, 'tok-mail');
  const k2 = keyOf(await other(env, s2.ways, 'github', { login: 'eve', id: 666 }));
  assert.equal((await finish(env, 'tok-eve', k2, s2.code, true)).status, 410);
  // The other sign-in finished in a browser that did not start it: nothing is put aside.
  const s3 = await start(env, 'tok-mail');
  assert.equal(await other(env, s3.ways, 'github', { login: 'rosa', id: 777 }, { browser: false }), 'page:400');
  assert.equal([...env.KILN.map.keys()].filter(k => k.startsWith('joinback:')).length, 0);
  assert.equal(await snapshot(env), before, 'nothing changed');
});

test('an expired start, key or link joins nothing', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  const before = await snapshot(env);
  const s = await start(env, 'tok-mail');
  env.KILN.map.delete(`join:${s.code}`);   // ten minutes went by
  assert.equal(await other(env, s.ways, 'github', { login: 'rosa', id: 777 }), `${DASH}/?join=expired`);
  assert.equal(await other(env, s.ways, 'google', { sub: 'g-x', email: 'x@gmail.com' }), `${DASH}/?join=expired`);
  const s2 = await start(env, 'tok-mail');
  const key = keyOf(await other(env, s2.ways, 'github', { login: 'rosa', id: 777 }));
  env.KILN.map.delete(`joinback:${key}`);
  assert.equal((await finish(env, 'tok-mail', key, s2.code, true)).status, 410);
  const s3 = await start(env, 'tok-mail');
  assert.equal(await other(env, s3.ways, 'email', { email: 'rosa@gmail.com', late: true }), 'page:410', 'our link opened too late: the link page says so');
  assert.equal([...env.KILN.map.keys()].filter(k => k.startsWith('joinback:')).length, 0);
  assert.equal(await snapshot(env), before);
});

test('a join where both accounts have billing is refused and nothing changes', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  addSite(env, { id: 'site-mail', account_id: 'acct-mail', repo: 'rosa/shop', stripe_subscription_id: 'sub_a' });
  env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = 'sub_b' WHERE id = 'site-gh'");
  const before = await snapshot(env);
  const s = await start(env, 'tok-mail');
  const key = keyOf(await other(env, s.ways, 'github', { login: 'rosa', id: 777 }));
  for (const confirm of [false, true]) {
    const r = await finish(env, 'tok-mail', key, s.code, confirm);
    assert.equal(r.status, 409);
    assert.deepEqual(await r.json(), { error: "We can't join two accounts that both pay; write to us and we'll sort it out.", code: 'both_billing' });
  }
  assert.equal(await snapshot(env), before);
  assert.equal(env.sent.length, 0);
});

test("the operator's account is never joined, from either side", { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  addAccount(env, { id: 'acct-op', github_login: 'op', github_id: Number(ADMIN), created_at: T });
  signedIn(env, 'tok-op', { account_id: 'acct-op', login: 'op', uid: Number(ADMIN), gh: 'ghu_o' });
  const before = await snapshot(env);
  const r = await req(env, '/cloud/join/start', as('tok-op'));
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, 'operator');
  assert.equal((await me(env, 'tok-op')).body.account.join, false);
  const s = await start(env, 'tok-mail');
  const key = keyOf(await other(env, s.ways, 'github', { login: 'op', id: Number(ADMIN) }));
  for (const confirm of [false, true]) assert.equal((await (await finish(env, 'tok-mail', key, s.code, confirm)).json()).code, 'operator');
  assert.equal(await snapshot(env), before);
});

test('30 confirms at once give one join, and the email goes once with the postal line', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  const s = await start(env, 'tok-mail');
  const key = keyOf(await other(env, s.ways, 'github', { login: 'rosa', id: 777 }));
  const answers = await Promise.all(Array.from({ length: 30 }, () => finish(env, 'tok-mail', key, s.code, true)));
  assert.equal(answers.filter(a => a.status === 200).length, 1);
  assert.equal(count(env), 2);
  assert.equal(count(env, 'account_joins'), 1);
  assert.equal(env.sent.length, 1);
  const [mail] = env.sent;
  assert.equal(mail.to, 'rosa@gmail.com');
  assert.equal(mail.subject, 'Your two Kiln accounts are now one');
  assert.match(mail.text, /Your two Kiln accounts are now one account\. Your sites, your billing and your settings for our emails from both are all in it\./);
  assert.match(mail.text, /You can sign in with GitHub \(@rosa\) or a link sent to rosa@gmail\.com\. Each of them opens the same account\./);
  assert.match(mail.text, /If you didn't ask for this, reply to this email and we'll sort it out\./);
  assert.ok(mail.text.trimEnd().endsWith(POSTAL));
  assert.ok(mail.html.includes(POSTAL));
});

test('ways to sign in: listed, never the last removed, never GitHub on the operator, other sessions of a removed way end', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'acct-w', github_login: 'adah', github_id: 501, google_sub: 'g-1', google_email: 'ada@gmail.com', created_at: T });
  signedIn(env, 'tok-1', { account_id: 'acct-w', login: 'adah', uid: 501, gh: 'ghu_1' });
  signedIn(env, 'tok-1g', { account_id: 'acct-w', google: { sub: 'g-1', email: 'ada@gmail.com' } });
  const listed = (await me(env, 'tok-1')).body.account;
  assert.deepEqual(listed.ways, [{ kind: 'github', label: '@adah', removable: true, this_session: true }, { kind: 'google', label: 'ada@gmail.com', removable: true }]);
  assert.deepEqual([listed.join, listed.other_account], [true, false]);
  assert.equal((await req(env, '/cloud/ways/remove', as('tok-1', { way: 'email' }))).status, 409, 'a way it does not have');
  const off = await req(env, '/cloud/ways/remove', as('tok-1', { way: 'google' }));
  assert.equal(off.status, 200);
  assert.deepEqual((await off.json()).ways, [{ kind: 'github', label: '@adah' }]);
  assert.equal(env.KILN.map.has('csess:tok-1g'), false, 'the Google session is signed out');
  assert.equal(env.KILN.map.has('csess:tok-1'), true, 'the one asking stays');
  assert.deepEqual((await me(env, 'tok-1')).body.account.ways, [{ kind: 'github', label: '@adah', removable: false, this_session: true }]);
  const last = await req(env, '/cloud/ways/remove', as('tok-1', { way: 'github' }));
  assert.equal(last.status, 409);
  assert.deepEqual(await last.json(), { error: 'You need at least one way to sign in, so this one stays.', code: 'last' });
  // Two removes at once on an account with two ways leave one.
  addAccount(env, { id: 'acct-2', google_sub: 'g-2', google_email: 'bo@gmail.com', signin_email: 'bo@gmail.com', created_at: T });
  signedIn(env, 'tok-2', { account_id: 'acct-2', byEmail: { email: 'bo@gmail.com' } });
  const both = await Promise.all(['google', 'email'].map(way => req(env, '/cloud/ways/remove', as('tok-2', { way }))));
  assert.deepEqual(both.map(b => b.status).sort(), [200, 409]);
  assert.equal(row(env, 'SELECT (google_sub IS NOT NULL) + (signin_email IS NOT NULL) n FROM accounts WHERE id = ?', 'acct-2').n, 1);
  // The operator's GitHub stays.
  addAccount(env, { id: 'acct-op', github_login: 'op', github_id: Number(ADMIN), signin_email: 'op@kiln.example', created_at: T });
  signedIn(env, 'tok-op', { account_id: 'acct-op', login: 'op', uid: Number(ADMIN), gh: 'ghu_o' });
  assert.deepEqual((await me(env, 'tok-op')).body.account.ways.map(w => w.removable), [false, true]);
  assert.equal((await (await req(env, '/cloud/ways/remove', as('tok-op', { way: 'github' }))).json()).code, 'operator');
});

test('another account with a proved address is told as a yes, and nothing more about it', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'acct-mail', signin_email: 'rosa@gmail.com', created_at: T });
  addAccount(env, { id: 'acct-google', google_sub: 'g-9', google_email: 'rosa@gmail.com', created_at: T });
  addAccount(env, { id: 'acct-lone', signin_email: 'lone@x.example', created_at: T });
  signedIn(env, 'tok-mail', { account_id: 'acct-mail', byEmail: { email: 'rosa@gmail.com' } });
  signedIn(env, 'tok-lone', { account_id: 'acct-lone', byEmail: { email: 'lone@x.example' } });
  const seen = (await me(env, 'tok-mail')).body;
  assert.equal(seen.account.other_account, true);
  assert.equal(JSON.stringify(seen).includes('acct-google') || JSON.stringify(seen).includes('g-9'), false);
  assert.equal((await me(env, 'tok-lone')).body.account.other_account, false);
  // The operator's account holding the address is never offered.
  addAccount(env, { id: 'acct-op', github_login: 'op', github_id: Number(ADMIN), google_sub: 'g-op', google_email: 'lone@x.example', created_at: T });
  assert.equal((await me(env, 'tok-lone')).body.account.other_account, false);
});

test('ONE_ACCOUNT off: the join and remove routes are not there, and sign-in is as before', { skip: d1Skip }, async () => {
  const env = world(false); rosa(env);
  for (const p of ['/cloud/join/start', '/cloud/join/finish', '/cloud/ways/remove']) assert.equal((await req(env, p, as('tok-mail', { way: 'email' }))).status, 404, p);
  const account = (await me(env, 'tok-mail')).body.account;
  assert.equal('ways' in account || 'other_account' in account || 'join' in account, false);
  // A ?join= on the sign-in addresses is ignored: an ordinary sign-in.
  const code = randomBytes(32).toString('hex');
  const begun = await req(env, `/cloud/login?join=${code}`);
  assert.match(begun.headers.get('Location'), /^https:\/\/github\.com\/login\/oauth\/authorize/);
  const state = new URL(begun.headers.get('Location')).searchParams.get('state');
  assert.equal(env.KILN.map.get(`cstate:${state}`), '1');
  const g = await req(env, `/cloud/login/google?join=${code}`);
  assert.equal(JSON.parse(env.KILN.map.get(`gstate:${new URL(g.headers.get('Location')).searchParams.get('state')}`)).join, undefined);
});

// Review L1 (2026-12-06): the kept account may write to the joined side's Google address after the join, so both
// addresses are read before it and each hears once; the same address is written to once.
test('after a join both accounts\' own addresses hear once, read before the join', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'acct-old', signin_email: 'ana@outlook.example', created_at: T });
  addAccount(env, { id: 'acct-g', google_sub: 'g-ana', google_email: 'ana@gmail.com', created_at: T + 1000 });
  signedIn(env, 'tok-old', { account_id: 'acct-old', byEmail: { email: 'ana@outlook.example' } });
  const s = await start(env, 'tok-old');
  const key = keyOf(await other(env, s.ways, 'google', { sub: 'g-ana', email: 'ana@gmail.com' }));
  assert.equal((await finish(env, 'tok-old', key, s.code)).status, 200);
  const out = await (await finish(env, 'tok-old', key, s.code, true)).json();
  assert.equal(out.kept_here, true);
  assert.equal(row(env, 'SELECT google_sub FROM accounts WHERE id = ?', 'acct-old').google_sub, 'g-ana', 'the kept account took the Google way');
  assert.deepEqual(env.sent.map(m => m.to).sort(), ['ana@gmail.com', 'ana@outlook.example']);
  for (const m of env.sent) assert.equal(m.subject, 'Your two Kiln accounts are now one');
  // Rosa's two accounts: only one of them has an address, so one email.
  const env2 = world(); rosa(env2);
  const s2 = await start(env2, 'tok-mail');
  await finish(env2, 'tok-mail', keyOf(await other(env2, s2.ways, 'github', { login: 'rosa', id: 777 })), s2.code, true);
  assert.deepEqual(env2.sent.map(m => m.to), ['rosa@gmail.com']);
});

test('review L3: the join code alone is not enough: the second secret from the start must come with it', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  const n0 = count(env);
  const s = await start(env, 'tok-mail');
  assert.match(String(s.secret), /^[0-9a-f]{64}$/);
  assert.notEqual(s.secret, s.code);
  for (const u of Object.values(s.ways).filter(Boolean)) assert.equal(u.includes(s.secret), false, 'the secret is in no address');
  assert.equal(JSON.stringify([...env.KILN.map.values()]).includes(s.secret), false, 'the service keeps only its fingerprint');
  const key = keyOf(await other(env, s.ways, 'github', { login: 'rosa', id: 777 }));
  assert.ok(key);
  assert.equal((await req(env, '/cloud/join/finish', as('tok-mail', { key, code: s.code }))).status, 410, 'the code without the secret');
  assert.equal((await finish(env, 'tok-mail', key, s.code)).status, 410, 'a key sent once without its secret is gone');
  const s2 = await start(env, 'tok-mail');
  const k2 = keyOf(await other(env, s2.ways, 'github', { login: 'rosa', id: 777 }));
  assert.equal((await req(env, '/cloud/join/finish', as('tok-mail', { key: k2, code: s2.code, secret: s.secret, confirm: true }))).status, 410, 'another start\'s secret');
  assert.equal(count(env), n0, 'nothing joined');
  const s3 = await start(env, 'tok-mail');
  const k3 = keyOf(await other(env, s3.ways, 'github', { login: 'rosa', id: 777 }));
  assert.equal((await finish(env, 'tok-mail', k3, s3.code)).status, 200, 'code and secret together: the preview');
  assert.equal((await finish(env, 'tok-mail', k3, s3.code, true)).status, 200);
  assert.equal(count(env), n0 - 1);
});

test('review L3: a join started before the second secret existed ends cleanly as one that ran out', { skip: d1Skip }, async () => {
  const env = world(); rosa(env);
  const n0 = count(env);
  const s = await start(env, 'tok-mail');
  const rec = JSON.parse(env.KILN.map.get(`join:${s.code}`));
  delete rec.secret;
  env.KILN.map.set(`join:${s.code}`, JSON.stringify(rec));   // as /cloud/join/start wrote it before
  const to = await other(env, s.ways, 'github', { login: 'rosa', id: 777 });
  assert.equal(keyOf(to), undefined);
  assert.equal(new URL(to).searchParams.get('join'), 'expired');
  assert.equal([...env.KILN.map.keys()].filter(k => k.startsWith('joinback:')).length, 0);
  // A key put aside before (no secret in it): used up like a wrong one.
  const s2 = await start(env, 'tok-mail');
  const k2 = keyOf(await other(env, s2.ways, 'github', { login: 'rosa', id: 777 }));
  const back = JSON.parse(env.KILN.map.get(`joinback:${k2}`));
  delete back.secret;
  env.KILN.map.set(`joinback:${k2}`, JSON.stringify(back));
  assert.equal((await finish(env, 'tok-mail', k2, s2.code)).status, 410);
  assert.equal(env.KILN.map.has(`joinback:${k2}`), false);
  assert.equal(count(env), n0);
});
