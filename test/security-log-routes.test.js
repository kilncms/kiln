/**
 * The security log's writers at their routes (worker/security-log.js): each
 * refusal is made the way a person would meet it, and leaves its one row, with
 * the site where one is named and never an address, a code or a token. The
 * other writers are in security-log.test.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes, call, ORIGIN } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const GH = 'https://api.github.com';
const OTHER = 'https://other.example';
const REPO = 'acme/club';
const ADA = 'ada@example.com';

/** A database with the log on: site-7 is acme/club at ORIGIN, and OTHER belongs to another site. */
function logging(kv) {
  const env = cloudEnv(kv);
  addSite(env, { id: 'site-7', repo: REPO, origin: ORIGIN });
  addSite(env, { id: 'site-8', repo: 'someone/else', origin: OTHER });
  return { kiln_cloud: env.kiln_cloud, SECURITY_LOG: 'on', ALLOWED_ORIGINS: `${ORIGIN},${OTHER}`, KILN: kv };
}
const rows = (env) => env.kiln_cloud.db.prepare('SELECT kind, account_id, site_id, detail, count FROM security_log ORDER BY kind, detail').all().map(r => ({ ...r }));
const row = (kind, detail, { account_id = '', site_id = 'site-7', count = 1 } = {}) => ({ kind, account_id, site_id, detail, count });
const clear = (env) => env.kiln_cloud.exec('DELETE FROM security_log');

/** GitHub as far as these refusals ask it: the repository answers, with or without the right to push. */
const github = ({ push = true } = {}) => async (url) => {
  if (url === `${GH}/user`) return jsonRes({ login: 'rosa', id: 7, email: null });
  if (url === 'https://github.com/login/oauth/access_token') return jsonRes({ access_token: 'ghu_new' });
  if (url.startsWith(`${GH}/repos/`)) return jsonRes({ id: 42, full_name: REPO, default_branch: 'main', permissions: { push } });
};

function emailWorld() {
  const kv = fakeKV({
    [`rid:42`]: { id: 42, name: REPO, at: 1 }, [`rname:${REPO}`]: { id: 42, at: 1 },
    [`people:${REPO}`]: [{ email: ADA, name: 'Ada', role: 'editor', days: 30, paths: [''], keys: [], features: [] }],
  });
  const sent = [];
  const env = { ...logging(kv), CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async (m) => { sent.push(m); return { messageId: 'm' }; } }, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' };
  const post = (path, form) => withFetch(github(), async () => {
    const res = await worker.fetch(new Request(`https://worker.example${path}`, { method: 'POST', body: new URLSearchParams({ origin: ORIGIN, return_to: '/', repo: REPO, ...form }) }), env);
    return { status: res.status, text: await res.text() };
  });
  return { env, sent, post };
}

test('sign-in by email: each wrong code is counted, then the code that was tried too often; never the code or the address', { skip: d1Skip }, async () => {
  const w = emailWorld();
  const asked = await w.post('/email/login', { email: ADA });
  const req = asked.text.match(/name="req" value="([a-f0-9]{64})"/)[1];
  const right = w.sent[0].text.match(/asked for the link: (\d{6})/)[1];
  const wrong = right === '000000' ? '000001' : '000000';
  assert.deepEqual(rows(w.env), [], 'asking for a link refuses nothing');
  await w.post('/email/code', { req, code: wrong });
  assert.deepEqual(rows(w.env), [row('wrong_code', '')]);
  for (let i = 0; i < 4; i++) await w.post('/email/code', { req, code: wrong });
  assert.deepEqual(rows(w.env), [row('rate_limited', 'code_tries'), row('wrong_code', '', { count: 5 })]);
  // The words a row holds (its times and count are numbers, and a time can end in the very digits of a code).
  const kept = JSON.stringify(w.env.kiln_cloud.db.prepare('SELECT kind, account_id, site_id, detail FROM security_log').all());
  assert.ok(!kept.includes(ADA) && !kept.includes(wrong) && !kept.includes(REPO), kept);
});

test('sign-in by email: a fourth link for one address, and a network that asks too often', { skip: d1Skip }, async () => {
  const w = emailWorld();
  for (let i = 0; i < 3; i++) await w.post('/email/login', { email: ADA });
  assert.deepEqual(rows(w.env), []);
  await w.post('/email/login', { email: ADA });
  assert.deepEqual(rows(w.env), [row('rate_limited', 'signin_email')]);
  clear(w.env);
  w.env.RL_MAIL = { limit: async () => ({ success: false }) };
  await w.post('/email/login', { email: 'may@example.com' });
  assert.deepEqual(rows(w.env), [row('rate_limited', 'signin_network')]);
});

test("a sign-in handed to an address that belongs to another site is refused and counted, at each of the three doors", { skip: d1Skip }, async () => {
  const w = emailWorld();
  const refused = [row('cross_account', 'origin_repo')];
  const email = await w.post('/email/login', { origin: OTHER, email: ADA });
  assert.ok(email.text.includes('different site'), 'sign-in by email');
  assert.deepEqual(rows(w.env), refused);
  clear(w.env);
  const google = await worker.fetch(new Request(`https://worker.example/google/login?origin=${encodeURIComponent(OTHER)}&return_to=/&repo=${REPO}`), w.env);
  assert.ok((await google.text()).includes('This sign-in link is for a different site'), 'sign-in with Google');
  assert.deepEqual(rows(w.env), refused);
  clear(w.env);
  const adopt = await withFetch(github(), () => call(w.env, 'POST', '/auth/adopt', { session: null, headers: { Origin: OTHER }, body: { token: 'ghu_live', sid: 'old-1', repo: REPO } }));
  assert.equal(adopt.status, 403);
  assert.equal(adopt.json.code, 'owner_origin');
  assert.deepEqual(rows(w.env), refused);
});

const SESSION = 'b'.repeat(64);
function ownerWorld() {
  const kv = fakeKV({
    'app:creds': { app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec' },
    [`rsee:${REPO}`]: { id: 42, name: REPO }, [`itok:${REPO}`]: 'installation-token',
    [`osess:${SESSION}`]: { v: 1, token: 'ghu_live', token_exp: Date.now() + 3600e3, refresh_token: 'ghr', login: 'rosa', uid: 7, repo: REPO, rid: 42, origin: ORIGIN, created: Date.now() },
  });
  return logging(kv);
}

test("an owner's sign-in used from another address is counted as another site's", { skip: d1Skip }, async () => {
  const env = ownerWorld();
  const res = await withFetch(github(), () => call(env, 'GET', '/auth/session', { session: SESSION, headers: { Origin: OTHER } }));
  assert.equal(res.status, 403);
  assert.deepEqual(rows(env), [row('cross_account', 'other_site')]);
});

test('an owner request GitHub will not let push is counted; one it allows is not', { skip: d1Skip }, async () => {
  const env = ownerWorld();
  const people = (push) => withFetch(github({ push }), () => call(env, 'GET', `/admin/people?repo=${REPO}`, { session: SESSION }));
  assert.equal((await people(true)).status, 200);
  assert.deepEqual(rows(env), []);
  assert.equal((await people(false)).status, 403);
  assert.deepEqual(rows(env), [row('cross_account', 'no_push')]);
});

// Only GitHub answering that this signed-in person cannot push is a reach into another account. These
// refusals keep their 403 and write nothing, so no one can set off the operator's alert with them.
test('a refusal GitHub did not decide is not counted: no sign-in, GitHub down, GitHub refusing the check, an ended sign-in', { skip: d1Skip }, async () => {
  const answering = (status) => async (url) => (url.startsWith(`${GH}/repos/`) ? new Response('{}', { status }) : new Response('{}', { status: 404 }));
  // An ended sign-in is answered as one (401, sign in again), as it was before; the others with the plain 403.
  for (const [label, session, fetcher, status] of [
    ['no sign-in at all', null, github(), 403],
    ['GitHub down (502)', SESSION, answering(502), 403],
    ['GitHub refusing the check (403)', SESSION, answering(403), 403],
    ['the GitHub sign-in has ended (401)', SESSION, answering(401), 401],
  ]) {
    const env = ownerWorld();
    const res = await withFetch(fetcher, () => call(env, 'GET', `/admin/people?repo=${REPO}`, { session }));
    assert.equal(res.status, status, label);
    if (status === 403) assert.deepEqual(res.json, { error: 'forbidden' }, label);
    assert.deepEqual(rows(env), [], label);
  }
});

const dashboard = async (env, path, token) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { redirect: 'manual', headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example', Cookie: '__Host-kiln_signin=s1' } }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
};

test("a site on the asker's account that GitHub says they cannot push to is counted", { skip: d1Skip }, async () => {
  const kv = fakeKV();
  const env = cloudEnv(kv, { SECURITY_LOG: 'on' });
  addAccount(env, { id: 'acct-uma', github_login: 'uma', email: 'uma@example.com' });
  kv.map.set('csess:tok-uma', JSON.stringify({ account_id: 'acct-uma', login: 'uma', uid: 202, gh: 'gho_u' }));
  addSite(env, { id: 'site-9', account_id: 'acct-uma', repo: 'someone/else' });
  const res = await withFetch(github({ push: false }), () => dashboard(env, '/cloud/sites/prepare?site=site-9', 'tok-uma'));
  assert.equal(res.status, 403);
  assert.equal(res.json.code, 'not_yours');
  assert.deepEqual(rows(env), [row('cross_account', 'repo', { account_id: 'acct-uma', site_id: 'site-9' })]);
});

test("the operator's own sign-in to the dashboard is counted, and nobody else's is", { skip: d1Skip }, async () => {
  for (const [operator, expected] of [['rosa', 1], ['ada', 0]]) {
    const kv = fakeKV({ 'app:creds': { app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec' }, 'cstate:s1': '1' });
    const env = cloudEnv(kv, { SECURITY_LOG: 'on', CLOUD_ADMIN: operator, CLOUD_DASHBOARD: 'https://app.example' });
    const res = await withFetch(github(), () => worker.fetch(new Request('https://worker.example/cloud/callback?code=c1&state=s1', { redirect: 'manual', headers: { Cookie: '__Host-kiln_signin=s1' } }), env));
    assert.match(res.headers.get('Location'), /#kc_token=/);
    const seen = rows(env);
    assert.equal(seen.length, expected, operator);
    if (expected) assert.deepEqual({ kind: seen[0].kind, detail: seen[0].detail, site_id: seen[0].site_id, count: seen[0].count }, { kind: 'operator_signin', detail: 'github', site_id: '', count: 1 });
  }
});
