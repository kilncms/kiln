// The caps and the "once" marks when requests arrive at the same moment.
//
// The stand-ins the other tests use answer every key-value and database call in the same turn of the event loop,
// so two requests never overlap there and a cap that is read and then written looks sound. Here each call takes
// one turn, as a network round trip does, and thirty requests are sent together from one account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { take, giveBack, pruneGates } from '../worker/gates.js';
import { alertWantsDays, alertPaymentFailed } from '../worker/owner-alerts.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addAccount, addSite, d1Skip } from './d1-fake.js';

const DAY = 86400e3, SELF = 'https://worker.example', N = 30;
const BRING = { KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '1', KEEP_APP_KEY: 'k', HOSTING_ACCOUNT_ID: 'a', HOSTING_API_TOKEN: 't', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: 's3cret' };
const ASKS = { CUSTOMER_CARD: 'on', LEAVING_QUESTIONS: 'on', SET_UP_FOR_ME: 'on', OPERATOR_NAME: 'Ada Example', OWNER_ALERTS: 'on', NOTIFY_TO: 'ops@example.com' };

const tick = () => new Promise(r => setImmediate(r));
const latentKV = (kv) => new Proxy(kv, { get(t, k) { const v = t[k]; return typeof v === 'function' ? async (...a) => { await tick(); return v.apply(t, a); } : v; } });
const latentStatement = (st) => new Proxy(st, { get(t, k) {
  if (k === 'bind') return (...a) => latentStatement(t.bind(...a));
  if (k === 'first' || k === 'all' || k === 'run') return async (...a) => { await tick(); return t[k](...a); };
  const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
} });
const latentD1 = (db) => new Proxy(db, { get(t, k) { if (k === 'prepare') return (sql) => latentStatement(t.prepare(sql)); const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
const quietly = async (fn) => { const was = [console.log, console.warn, console.error]; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { [console.log, console.warn, console.error] = was; } };

/** One account, ben, signed in. `raw` is the database as the other tests have it, for counting what was written. */
function world(extra = {}, { slow = true, site = false } = {}) {
  const kv = fakeKV(), sent = [];
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', CLOUD_DASHBOARD: 'https://app.example', ACTIVITY_RECORD: 'on', CUSTOMER_MAIL_FROM: 'kiln@example.com',
    NOTIFY: { send: async (m) => { sent.push(m); return { messageId: 'm1' }; } }, ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: null, created_at: Date.now() - 40 * DAY });
  kv.map.set('csess:tok-ben', JSON.stringify({ account_id: 'acct-ben', login: 'ben-example', uid: 7, gh: 'gho_b' }));
  if (site) addSite(env, { id: 'site-1', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', name: 'Rowing Club', status: 'canceled', created_at: Date.now() - 8 * DAY });
  const raw = env.kiln_cloud;
  if (slow) { env.KILN = latentKV(kv); env.kiln_cloud = latentD1(raw); }
  return { env, kv, sent, raw };
}
const post = (env, path, data) => worker.fetch(new Request(`${SELF}${path}`, { method: 'POST', headers: { Authorization: 'Bearer tok-ben', 'Content-Type': 'application/json' }, body: JSON.stringify(data) }), env);
/** Sends them all at the same moment. Answers how many came back of each kind: { '200:ok': 1, '429:just_sent': 29 }. */
const burst = (env, path, datas) => quietly(() => withFetch(async () => undefined, async () => {
  const out = {};
  for (const r of await Promise.all(datas.map(d => post(env, path, d)))) {
    const b = await r.json().catch(() => ({}));
    const k = `${r.status}:${b.code || b.reason || 'ok'}`;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}));
const lines = (w, kind) => Number(w.raw.row('SELECT COUNT(*) AS n FROM customer_log WHERE kind = ?', kind).n);
const thirty = (make) => Array.from({ length: N }, (_, i) => make(i));

test('a mark or a count is taken by one statement: no more than `most` in a window, a new window after it, and one given back can be taken again', { skip: d1Skip }, async () => {
  const { raw } = world({}, { slow: false });
  const now = Date.now();
  assert.deepEqual([await take(raw, 'mark:a', { until: now + 1000, now }), await take(raw, 'mark:a', { until: now + 1000, now })], [true, false]);
  assert.equal(await take(raw, 'mark:a', { until: now + 5000, now: now + 1000 }), true, 'the window ended, so this is the first of a new one');
  const got = [];
  for (let i = 0; i < 5; i++) got.push(await take(raw, 'count:b', { most: 3, until: now + DAY, now }));
  assert.deepEqual(got, [true, true, true, false, false]);
  await giveBack(raw, 'count:b');
  assert.deepEqual([await take(raw, 'count:b', { most: 3, until: now + DAY, now }), await take(raw, 'count:b', { most: 3, until: now + DAY, now })], [true, false]);
  assert.deepEqual(await pruneGates({ kiln_cloud: raw }, { now: now + 3 * DAY }), { ran: true, removed: 2 });
  assert.equal(raw.row('SELECT COUNT(*) AS n FROM gates').n, 0);
});

test('thirty requests at once for one stranger\'s address: one email, and the rest are told it was just sent', { skip: d1Skip }, async () => {
  const w = world({ ADDRESS_CONFIRM: 'on' });
  const out = await burst(w.env, '/cloud/account', thirty(() => ({ email: 'stranger@example.org' })));
  assert.equal(w.sent.length, 1);
  assert.deepEqual(out, { '200:ok': 1, '429:just_sent': N - 1 });
});

test('thirty requests at once for thirty addresses: five emails, the day\'s count for an account', { skip: d1Skip }, async () => {
  const w = world({ ADDRESS_CONFIRM: 'on' });
  const out = await burst(w.env, '/cloud/account', thirty(i => ({ email: `stranger${i}@example.org` })));
  assert.equal(w.sent.length, 5);
  assert.deepEqual(out, { '200:ok': 5, '429:asked_often': N - 5 });
  // The ones refused gave their ten minutes' wait back: nothing is held for an address nothing was sent to.
  assert.equal(Number(w.raw.row("SELECT COALESCE(SUM(n), 0) AS n FROM gates WHERE key LIKE 'addr-again:%'").n), 5);
});

test('thirty asks to be set up at once, each with another address: three lines and three emails to the operator', { skip: d1Skip }, async () => {
  const w = world({ ...ASKS, ...BRING });
  const out = await burst(w.env, '/cloud/account/set-up', thirty(i => ({ address: `https://site-${i}.example.org`, mine: true })));
  assert.deepEqual([lines(w, 'wants_setup'), w.sent.length], [3, 3]);
  assert.deepEqual(out, { '200:ok': 3, '429:asked_often': N - 3 });
});

test('thirty asks to be set up at once with the same address: one line, one email to the operator', { skip: d1Skip }, async () => {
  const w = world({ ...ASKS, ...BRING });
  const out = await burst(w.env, '/cloud/account/set-up', thirty(() => ({ address: 'https://club.example.org', mine: true })));
  assert.deepEqual([lines(w, 'wants_setup'), w.sent.length], [1, 1]);
  assert.deepEqual(out, { '200:ok': 1, '200:already': N - 1 });
});

test('thirty asks for more days at once for one site: one line, one email to the operator', { skip: d1Skip }, async () => {
  const w = world(ASKS, { site: true });
  const out = await burst(w.env, '/cloud/sites/more-days', thirty(() => ({ site: 'site-1' })));
  assert.deepEqual([lines(w, 'wants_days'), w.sent.length], [1, 1]);
  assert.equal(out['200:ok'], 1);
});

test('thirty answers at once to "what stopped you" for one site: one line, one email to the operator, and no more than ten counted in the day', { skip: d1Skip }, async () => {
  const w = world(ASKS, { site: true });
  const out = await burst(w.env, '/cloud/sites/stopped', thirty(() => ({ site: 'site-1', reason: 'price', note: 'x' })));
  assert.deepEqual([lines(w, 'left_reason'), w.sent.length], [1, 1]);
  assert.deepEqual(out, { '200:ok': 10, '429:asked_often': N - 10 });
  assert.equal(w.raw.row("SELECT text FROM customer_log WHERE kind = 'left_reason'").text, 'price: x');
});

test('the same alert asked for thirty times at the same moment is sent once, whichever alert it is', { skip: d1Skip }, async () => {
  const w = world(ASKS, { site: true });
  const site = { id: 'site-1' };
  const went = await quietly(() => Promise.all(thirty(() => alertWantsDays(w.env, site, { end: 1700000000000 }))));
  assert.deepEqual([went.filter(Boolean).length, w.sent.length], [1, 1]);
  const failed = await quietly(() => Promise.all(thirty(() => alertPaymentFailed(w.env, site, { invoice: 'in_1', at: Date.now() }))));
  assert.deepEqual([failed.filter(Boolean).length, w.sent.length], [1, 2]);
  // A mark from before the marks were in the database still holds: the key-value store is read first.
  w.kv.map.set('oalert:wants_days:site-1:1800000000000', '1');
  assert.equal(await alertWantsDays(w.env, site, { end: 1800000000000 }), false);
  assert.equal(w.sent.length, 2);
});

test('what a person sends about their own account is counted on the limiter, and giving an address on the mail limiter while it sends a link', { skip: d1Skip }, async () => {
  const none = { limit: async () => ({ success: false }) }, asked = [];
  const any = (name) => ({ limit: async () => { asked.push(name); return { success: true }; } });
  const routes = [['/cloud/account', { email: 'ben@example.org' }], ['/cloud/account/set-up', { address: 'https://club.example.org', mine: true }], ['/cloud/account/welcome', { done: true }], ['/cloud/account/came-from', { source: 'a' }]];
  let w = world({ ADDRESS_CONFIRM: 'on', ...ASKS, ...BRING, RL: none }, { slow: false });
  for (const [path, body] of routes) assert.equal((await quietly(() => post(w.env, path, body))).status, 429, path);
  assert.deepEqual([w.sent.length, lines(w, 'wants_setup')], [0, 0]);
  w = world({ ADDRESS_CONFIRM: 'on', RL: any('RL'), RL_MAIL: none }, { slow: false });
  assert.equal((await quietly(() => post(w.env, '/cloud/account', { email: 'ben@example.org' }))).status, 429);
  assert.deepEqual([w.sent.length, asked], [0, ['RL']]);
  // With the confirming off nothing is sent, so the mail limiter is not asked.
  asked.length = 0;
  w = world({ RL: any('RL'), RL_MAIL: any('RL_MAIL') }, { slow: false });
  assert.equal((await quietly(() => post(w.env, '/cloud/account', { email: 'ben@example.org' }))).status, 200);
  assert.deepEqual(asked, ['RL']);
});
