/**
 * The operator joins two accounts of one person, only on that person's
 * written ask (ONE_ACCOUNT; cloud.js GET and POST /admin/cloud/customer/join),
 * and a person adds a Google or emailed-link way to sign in that has no
 * account of its own (the join's other sign-in found none; /cloud/join/finish).
 * Every test goes through the real routes over a SQLite-backed D1 stand-in.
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
    CUSTOMER_MAIL_FROM: 'hello@kiln.example', CUSTOMER_CARD: 'on', NOTIFY: { send: async (m) => { sent.push(m); return { messageId: `m-${sent.length}` }; } },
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

const OP = { Authorization: 'Bearer tok-op', Origin: DASH };
function operator(env) {
  addAccount(env, { id: 'acct-op', github_login: 'op', github_id: Number(ADMIN), created_at: T - 5000 });
  signedIn(env, 'tok-op', { account_id: 'acct-op', login: 'op', uid: Number(ADMIN), gh: 'ghu_o' });
}
/** Rosa's two accounts: an emailed link's (older) and a Google one with a site. */
function twoOfRosa(env, { billing = [] } = {}) {
  addAccount(env, { id: 'acct-mail', signin_email: 'rosa@gmail.com', created_at: T });
  addAccount(env, { id: 'acct-g', google_sub: 'g-rosa', google_email: 'rosa.work@gmail.com', created_at: T + 1000 });
  addSite(env, { id: 'site-g', account_id: 'acct-g', repo: 'rosa/bakery', origin: 'https://bakery.example', ...(billing.includes('g') ? { stripe_subscription_id: 'sub_g' } : {}) });
  if (billing.includes('mail')) addSite(env, { id: 'site-m', account_id: 'acct-mail', repo: 'rosa/shop', origin: 'https://shop.example', stripe_subscription_id: 'sub_m' });
}
const look = (env, a, b, h = OP) => req(env, `/admin/cloud/customer/join?a=${a}&b=${b}`, { headers: h });
const join = (env, body, h = OP) => req(env, '/admin/cloud/customer/join', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test("the operator's join: the preview says which stays, the ask is required, both addresses are emailed once, and the card reads it back", { skip: d1Skip }, async () => {
  const env = world(); operator(env); twoOfRosa(env);
  const p = await look(env, 'acct-g', 'acct-mail');
  assert.equal(p.status, 200);
  const pv = await p.json();
  assert.equal(pv.stays, 'b'); assert.equal(pv.kept, 'acct-mail'); assert.equal(pv.because, 'older');
  assert.deepEqual(pv.a.ways, [{ kind: 'google', label: 'rosa.work@gmail.com' }]);
  assert.deepEqual(pv.a.sites, ['rosa/bakery']);
  assert.deepEqual(pv.b.ways, [{ kind: 'email', label: 'rosa@gmail.com' }]);
  assert.deepEqual(pv.b.notes, { stopped_at: null, paused_until: null });
  const before = await snapshot(env);
  for (const body of [{ a: 'acct-g', b: 'acct-mail', confirm: true }, { a: 'acct-g', b: 'acct-mail', confirm: true, asked_from_a: true, asked_from_b: true, asked: '   ' }, { a: 'acct-g', b: 'acct-mail', asked: 'email of 4 Dec' }]) {
    const r = await join(env, body);
    assert.equal(r.status, 400);
    assert.equal((await r.json()).code, body.confirm ? 'asked' : 'confirm');
  }
  for (const ticks of [{}, { asked_from_a: true }, { asked_from_b: true }, { asked_from_a: 'yes', asked_from_b: true }]) {
    const r = await join(env, { a: 'acct-g', b: 'acct-mail', confirm: true, asked: 'email of 4 Dec', ...ticks });
    assert.equal(r.status, 400, JSON.stringify(ticks));
    assert.equal((await r.json()).code, 'asked_from', 'both ticks are needed: the ask came from each account');
  }
  assert.equal(typeof pv.a.who, 'string'); assert.ok(pv.a.who && pv.b.who, 'the preview names who each account is, for the ticks');
  assert.equal(await snapshot(env), before, 'nothing changes without the ask, the two ticks and the confirm');
  const r = await join(env, { a: 'acct-g', b: 'acct-mail', confirm: true, asked_from_a: true, asked_from_b: true, asked: 'Her email of 4 December: "please make my two logins one"' });
  assert.equal(r.status, 200);
  const done = await r.json();
  assert.equal(done.kept, 'acct-mail');
  assert.equal(row(env, "SELECT COUNT(*) n FROM accounts WHERE id = 'acct-g'").n, 0);
  assert.equal(row(env, "SELECT account_id FROM sites WHERE id = 'site-g'").account_id, 'acct-mail');
  assert.equal(row(env, "SELECT google_sub FROM accounts WHERE id = 'acct-mail'").google_sub, 'g-rosa');
  assert.equal(row(env, "SELECT \"by\" FROM account_joins WHERE from_id = 'acct-g'").by, 'operator');
  const note = row(env, "SELECT kind, text, \"by\" FROM customer_log WHERE account_id = 'acct-mail' AND kind = 'note'");
  assert.equal(note.by, 'operator');
  assert.match(note.text, /^Joined rosa\.work@gmail\.com into this account\. Where they asked: Her email of 4 December.*\. Checked that the ask came from \S+ and from \S+\.$/);
  assert.deepEqual(env.sent.map(m => m.to).sort(), ['rosa.work@gmail.com', 'rosa@gmail.com']);
  for (const m of env.sent) {
    assert.equal(m.subject, 'Your two Kiln accounts are now one');
    assert.match(m.text, /You asked us to join your two Kiln accounts, and we have\./);
    assert.match(m.text, /You can sign in with Google \(rosa\.work@gmail\.com\) or a link sent to rosa@gmail\.com\./);
    assert.ok(m.text.includes(POSTAL), 'the postal line');
  }
  const card = await (await req(env, '/admin/cloud/customer?account=acct-mail', { headers: OP })).json();
  assert.equal(card.joins.can, true);
  assert.deepEqual(card.joins.joined_from.map(j => [j.from_id, j.who, j.by]), [['acct-g', 'rosa.work@gmail.com', 'operator']]);
  assert.equal(typeof card.joins.joined_from[0].at, 'number');
});

test("the operator's join is refused in words: both with billing, its own account, a Google or email session, anyone else", { skip: d1Skip }, async () => {
  const env = world(); operator(env); twoOfRosa(env, { billing: ['mail', 'g'] });
  const before = await snapshot(env);
  const p = await look(env, 'acct-g', 'acct-mail');
  assert.equal(p.status, 409);
  const said = await p.json();
  assert.equal(said.code, 'both_billing'); assert.match(said.error, /^Both accounts have billing/);
  assert.equal((await (await join(env, { a: 'acct-g', b: 'acct-mail', confirm: true, asked_from_a: true, asked_from_b: true, asked: 'their email' })).json()).code, 'both_billing');
  assert.equal((await (await look(env, 'acct-op', 'acct-mail')).json()).code, 'operator');
  assert.equal((await (await join(env, { a: 'acct-mail', b: 'acct-op', confirm: true, asked_from_a: true, asked_from_b: true, asked: 'x' })).json()).code, 'operator');
  assert.equal((await (await look(env, 'acct-mail', 'acct-mail')).json()).code, 'same');
  // The operator's Kiln account signed in with Google or a link is not the operator, whatever GitHub id it carries.
  signedIn(env, 'tok-opg', { account_id: 'acct-op', uid: Number(ADMIN), login: null, google: { sub: 'g-op', email: 'op@gmail.com', name: null } });
  signedIn(env, 'tok-ope', { account_id: 'acct-op', uid: Number(ADMIN), login: null, byEmail: { email: 'op@kiln.example', name: null } });
  signedIn(env, 'tok-rosa', { account_id: 'acct-mail', byEmail: { email: 'rosa@gmail.com', name: null } });
  for (const t of ['tok-opg', 'tok-ope', 'tok-rosa']) {
    const h = { Authorization: `Bearer ${t}`, Origin: DASH };
    assert.equal((await look(env, 'acct-g', 'acct-mail', h)).status, 403, t);
    assert.equal((await join(env, { a: 'acct-g', b: 'acct-mail', confirm: true, asked_from_a: true, asked_from_b: true, asked: 'x' }, h)).status, 403, t);
  }
  assert.equal(await snapshot(env), before);
  assert.equal(env.sent.length, 0);
});

test("30 of the operator's confirms at once give one join, one note and one email to each address", { skip: d1Skip }, async () => {
  const env = world(); operator(env); twoOfRosa(env);
  const rs = await Promise.all(Array.from({ length: 30 }, () => join(env, { a: 'acct-mail', b: 'acct-g', confirm: true, asked_from_a: true, asked_from_b: true, asked: 'her email of 4 Dec' })));
  assert.equal(rs.filter(r => r.status === 200).length, 1);
  assert.equal(count(env, 'account_joins'), 1);
  assert.equal(row(env, "SELECT COUNT(*) n FROM customer_log WHERE kind = 'note'").n, 1);
  assert.equal(env.sent.length, 2);
});

test("ONE_ACCOUNT off: the operator's join answers 404 and the card has no joins", { skip: d1Skip }, async () => {
  const env = world(false); operator(env); twoOfRosa(env);
  assert.equal((await look(env, 'acct-g', 'acct-mail')).status, 404);
  assert.equal((await join(env, { a: 'acct-g', b: 'acct-mail', confirm: true, asked_from_a: true, asked_from_b: true, asked: 'x' })).status, 404);
  const card = await (await req(env, '/admin/cloud/customer?account=acct-mail', { headers: OP })).json();
  assert.equal('joins' in card, false);
});

test('a Google account or an emailed address with no Kiln account of its own is added as a way to sign in, once, with the same proof', { skip: d1Skip }, async () => {
  const env = world();
  addAccount(env, { id: 'acct-gh', github_login: 'rosa', github_id: 777, created_at: T });
  signedIn(env, 'tok-gh', { account_id: 'acct-gh', login: 'rosa', uid: 777, gh: 'ghu_x' });
  // Google: the preview names it, the confirm adds it, the key works once.
  let s = await start(env, 'tok-gh');
  let key = keyOf(await other(env, s.ways, 'google', { sub: 'g-new', email: 'rosa@gmail.com' }));
  assert.ok(key);
  assert.equal(count(env), 2, 'nothing is made by the other sign-in (acct-1 is the harness\'s own)');
  const pv = await (await finish(env, 'tok-gh', key, s.code)).json();
  assert.deepEqual(pv, { ok: true, add: { kind: 'google', label: 'rosa@gmail.com' } });
  const r = await finish(env, 'tok-gh', key, s.code, true);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).ways.map(w => w.kind), ['github', 'google']);
  assert.equal(row(env, "SELECT google_sub FROM accounts WHERE id = 'acct-gh'").google_sub, 'g-new');
  assert.equal((await finish(env, 'tok-gh', key, s.code, true)).status, 410, 'the key works once');
  // Our link opened late adds nothing.
  s = await start(env, 'tok-gh');
  assert.match(await other(env, s.ways, 'email', { email: 'late@example.com', late: true }), /^page:410$|\?join=expired$/);
  assert.equal(row(env, "SELECT signin_email FROM accounts WHERE id = 'acct-gh'").signin_email, null);
  // Another account takes the address between the preview and the confirm: the UNIQUE index refuses, nothing changes.
  s = await start(env, 'tok-gh');
  key = keyOf(await other(env, s.ways, 'email', { email: 'rosa@bakery.example' }));
  assert.deepEqual((await (await finish(env, 'tok-gh', key, s.code)).json()).add, { kind: 'email', label: 'rosa@bakery.example' });
  addAccount(env, { id: 'acct-x', signin_email: 'rosa@bakery.example', created_at: T + 5 });
  assert.equal((await (await finish(env, 'tok-gh', key, s.code, true)).json()).code, 'taken');
  assert.equal(row(env, "SELECT signin_email FROM accounts WHERE id = 'acct-gh'").signin_email, null);
  // Our link opened in time adds the address; a second address is refused (one of each kind).
  s = await start(env, 'tok-gh');
  key = keyOf(await other(env, s.ways, 'email', { email: 'shop@bakery.example' }));
  assert.equal((await finish(env, 'tok-gh', key, s.code, true)).status, 200);
  assert.equal(row(env, "SELECT signin_email FROM accounts WHERE id = 'acct-gh'").signin_email, 'shop@bakery.example');
  s = await start(env, 'tok-gh');
  key = keyOf(await other(env, s.ways, 'email', { email: 'more@bakery.example' }));
  assert.equal((await (await finish(env, 'tok-gh', key, s.code, true)).json()).code, 'has_way');
  // A stranger's session with a guessed code adds nothing.
  s = await start(env, 'tok-gh');
  key = keyOf(await other(env, s.ways, 'email', { email: 'new2@bakery.example' }));
  signedIn(env, 'tok-x', { account_id: 'acct-x', byEmail: { email: 'rosa@bakery.example', name: null } });
  assert.equal((await finish(env, 'tok-x', key, s.code, true)).status, 410);
  assert.equal(row(env, "SELECT signin_email FROM accounts WHERE id = 'acct-x'").signin_email, 'rosa@bakery.example');
});

test('the operator who came in by Google is not a customer in their own lists: their GitHub account is still theirs', { skip: d1Skip }, async () => {
  const env = world(); env.CLOUD_ADMIN_GOOGLE = '111222333444555666777';
  addAccount(env, { id: 'op', github_login: 'boss', github_id: Number(ADMIN) });
  addAccount(env, { id: 'op-g', google_sub: '111222333444555666777', google_email: 'boss@example.com' });
  addAccount(env, { id: 'cus', github_login: 'rosa', github_id: 7 });
  signedIn(env, 'gh', { account_id: 'op', login: 'boss', uid: Number(ADMIN), gh: 'gho_x' });
  signedIn(env, 'goog', { account_id: 'op-g', google: { sub: '111222333444555666777', email: 'boss@example.com', name: 'Boss' } });
  const seen = async (token) => { const r = await withFetch(async () => jsonRes({}, 404), () => req(env, '/admin/cloud/overview', { headers: { Authorization: `Bearer ${token}`, Origin: DASH } })); assert.equal(r.status, 200); return JSON.stringify((await r.json()).customers); };
  const list = JSON.parse(await seen('goog')), own = list.find(c => c.id === 'op' || c.account_id === 'op');
  assert.equal(own?.operator, true, JSON.stringify(own).slice(0, 300));
  assert.equal(await seen('goog'), await seen('gh'), 'the same lists whichever way they came in');
});
