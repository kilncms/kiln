/**
 * The operator's facts for the admin pages: what /admin/cloud/overview adds
 * (editor_latest, prices, each site's hosting and domain summary and the way
 * it was added, the hidden lines of Needs you), GET /admin/cloud/site and
 * GET /admin/cloud/payments, and while the activity record is on its newest
 * lines. Every route is for the operator only, refused to
 * everyone else with nothing of any customer in the refusal; nothing is kept.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { monthFigures, hostingSummary, publicPayment } from '../worker/cloud.js';
import { PRICES_KEY } from '../worker/billing.js';

const DAY = 86400 * 1000;
const OP = 'op-token';

/** A world with the operator, the customer ada (acct-1) and her three sites: from GitHub, started, and copied in. */
function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', ...extra });
  addAccount(env, { id: 'acct-op', github_login: 'operator', created_at: Date.now() - 90 * DAY });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  // The operator's own GitHub id, signed in with Google or by email: never the operator.
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  addSite(env, { id: 'site-1', repo: 'ada/club', origin: 'https://club.example', status: 'active' });
  addSite(env, { id: 'site-2', repo: 'kiln-sites/ada-start', origin: 'https://start.example', plan: 'managed', status: 'trialing', kept: 1, name: 'Bakery' });
  addSite(env, { id: 'site-3', repo: 'kiln-sites/ada-copy', origin: 'https://copy.example', plan: 'managed', status: 'trialing', kept: 1 });
  const db = env.kiln_cloud;
  db.exec("UPDATE sites SET stripe_customer_id = 'cus_ada' WHERE id = 'site-1'");
  db.exec("INSERT INTO conversions (id, site_id, account_id, address, state, tries, created_at, updated_at) VALUES ('cv1', 'site-3', 'acct-1', 'https://old.example', 'done', 1, 1, 1)");
  db.exec("INSERT INTO hosting (site_id, name, url, state, deployed_at, created_at, updated_at) VALUES ('site-2', 'ada-start', 'https://ada-start.kiln.site', 'live', ?, 1, 1)", Date.now() - DAY);
  db.exec("INSERT INTO domains (site_id, name, state, ns1, ns2, live_at, created_at, updated_at) VALUES ('site-2', 'bakery.example', 'live', 'a.ns', 'b.ns', 5, 1, 1)");
  return { env, kv };
}
const ask = async (env, path, token = OP) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), env);
  const text = await res.text();
  let body = null; try { body = JSON.parse(text); } catch { body = null; }
  return { status: res.status, body, text, cache: res.headers.get('Cache-Control') };
};
const snapshot = (env, kv) => JSON.stringify([[...kv.map.entries()].sort(), ['sites', 'accounts', 'hosting', 'domains', 'conversions'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all())]);

const CHARGES = [
  { id: 'ch_1', object: 'charge', created: 1700000300, amount: 499, amount_refunded: 0, currency: 'usd', status: 'succeeded', paid: true, refunded: false, customer: 'cus_ada',
    billing_details: { email: 'ada@example.com', name: 'Ada Lovelace', address: { line1: '1 Secret St' } }, payment_method_details: { card: { brand: 'visa', last4: '4242', exp_year: 2031 } }, receipt_email: 'ada@example.com', description: 'Subscription', metadata: { note: 'private' } },
  { id: 'ch_2', object: 'charge', created: 1700000200, amount: 1499, amount_refunded: 0, currency: 'usd', status: 'failed', paid: false, refunded: false, customer: 'cus_other', failure_code: 'card_declined', failure_message: 'Your card was declined.',
    billing_details: { email: 'eve@example.com' }, payment_method_details: { card: { last4: '7319' } } },
  { id: 'ch_3', object: 'charge', created: 1700000100, amount: 499, amount_refunded: 499, currency: 'usd', status: 'succeeded', paid: true, refunded: true, customer: 'cus_ada' },
];
/** Stripe holding the charges above; `down` makes it unreachable. */
const stripe = ({ down = false } = {}) => (u) => {
  if (!u.startsWith('https://api.stripe.com/v1/charges')) return undefined;
  if (down) throw new Error('unreachable');
  const customer = new URL(u).searchParams.get('customer');
  return Response.json({ object: 'list', has_more: false, data: customer ? CHARGES.filter(c => c.customer === customer) : CHARGES });
};
const NOT_OF_ANY_CARD = ['4242', '7319', 'last4', 'exp_year', 'ada@example.com', 'eve@example.com', 'Ada Lovelace', 'Secret St', 'private', 'Your card was declined', 'sk_test_key', 'Subscription'];

// ─── Refusals ────────────────────────────────────────────────────────────────

test('operator facts: every route is refused to the signed out, a customer, and a Google or email sign-in, with nothing of any customer', { skip: d1Skip }, async () => {
  const { env, kv } = world({ ACTIVITY_RECORD: 'on' });
  kv.map.set('people:ada/club', JSON.stringify([{ email: 'friend@example.com', role: 'editor' }]));
  // The activity record holds lines the overview carries to the operator: none of them reaches anyone else.
  env.kiln_cloud.exec("INSERT INTO activity (at, account_id, site_id, kind, \"by\", detail) VALUES (?, 'acct-1', 'site-1', 'published', 'person', NULL), (?, 'acct-1', 'site-2', 'setup_step', 'kiln', '{\"step\":\"kiln_added\"}')", Date.now() - DAY, Date.now());
  const before = snapshot(env, kv).replace(/"security_log"[^]*$/, '');
  const lines = () => JSON.stringify(env.kiln_cloud.db.prepare('SELECT * FROM activity ORDER BY id').all());
  const linesBefore = lines();
  await withFetch(stripe(), async (calls) => {
    for (const path of ['/admin/cloud/overview', '/admin/cloud/site?site=site-1', '/admin/cloud/payments', '/admin/cloud/payments?account=acct-1']) {
      for (const token of [null, 'tok', 'google', 'email', 'no-such-session']) {
        const r = await ask(env, path, token);
        assert.equal(r.status, 403, `${path} as ${token}`);
        assert.deepEqual(r.body, { error: 'forbidden' }, `${path} as ${token}`);
        for (const t of ['site-1', 'ada', 'club', 'cus_', 'friend@', 'bakery', 'acct-1', 'activity', 'published', 'setup_step', 'kiln_added']) assert.equal(r.text.includes(t), false, `${path} as ${token} says ${t}`);
      }
    }
    assert.equal(calls.length, 0, 'neither Stripe nor GitHub is asked for anyone but the operator');
  });
  assert.equal(snapshot(env, kv).replace(/"security_log"[^]*$/, ''), before);
  assert.equal(lines(), linesBefore, 'no line of the activity record is added or taken away');
});

test('operator facts: the operator\'s old GitHub login under another GitHub id, and a customer with her own GitHub id, are refused, each refusal with its security-log line', { skip: d1Skip }, async () => {
  const { env, kv } = world({ SECURITY_LOG: 'on' });
  // Someone who took the operator's GitHub login after a rename (another GitHub id), and the customer ada as GitHub knows her.
  kv.map.set('csess:renamed', JSON.stringify({ account_id: 'acct-other', login: 'operator', uid: 999, gh: 'gho_x' }));
  kv.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_ada' }));
  const paths = ['/admin/cloud/overview', '/admin/cloud/site?site=site-1', '/admin/cloud/payments', '/admin/cloud/payments?account=acct-1'];
  await withFetch(stripe(), async (calls) => {
    for (const path of paths) {
      for (const token of ['renamed', 'ada']) {
        const r = await ask(env, path, token);
        assert.equal(r.status, 403, `${path} as ${token}`);
        assert.deepEqual(r.body, { error: 'forbidden' }, `${path} as ${token}`);
        for (const t of ['site-1', 'club', 'cus_', 'bakery']) assert.equal(r.text.includes(t), false, `${path} as ${token} says ${t}`);
      }
    }
    assert.equal(calls.length, 0, 'neither Stripe nor GitHub is asked');
  });
  const rows = env.kiln_cloud.db.prepare('SELECT kind, account_id, site_id, detail, count FROM security_log').all().map(r => ({ ...r }));
  assert.ok(rows.length > 0, 'the refusals are in the security log');
  for (const r of rows) assert.deepEqual({ kind: r.kind, detail: r.detail }, { kind: 'cross_account', detail: 'admin' });
  const counted = (account) => rows.filter(r => r.account_id === account).reduce((n, r) => n + r.count, 0);
  assert.equal(counted('acct-other'), paths.length, 'one line for each refusal of the old login');
  assert.equal(counted('acct-1'), paths.length, 'one line for each refusal of the customer');
});

// ─── /admin/cloud/overview ───────────────────────────────────────────────────

test('overview adds the released editor, the month figure of each price, each site\'s hosting, domain and way in, and the hidden lines', { skip: d1Skip }, async () => {
  const { env, kv } = world({ STRIPE_PRICE_CLOUD_YEARLY: 'price_cloud_year', STRIPE_PRICE_MANAGED: 'price_managed' });
  kv.map.set(PRICES_KEY, JSON.stringify({ ids: 'price_cloud,price_cloud_year,price_managed', at: Date.now(), prices: [
    { plan: 'cloud', period: 'month', cents: 499, interval: 'month' }, { plan: 'cloud', period: 'year', cents: 4999, interval: 'year' }, { plan: 'managed', period: 'month', cents: 1499, interval: 'month' }] }));
  kv.map.set('ebuild:ada/club', JSON.stringify({ build: '0.15.0', at: 1 }));
  kv.map.set('elatest', JSON.stringify({ stamp: '0.15.1', at: Date.now() }));
  // Two lines of Needs you (accounts with no site yet), one of them hidden by the operator when its kind was still called no_site: it stays hidden.
  addAccount(env, { id: 'acct-new', github_login: 'newbie', created_at: Date.now() - 5 * DAY });
  addAccount(env, { id: 'acct-new2', github_login: 'newbie2', created_at: Date.now() - 6 * DAY });
  const until = Date.now() + 20 * DAY;
  kv.map.set('nhide:no_site:acct-new:-', JSON.stringify({ at: Date.now(), until }));
  const r = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
  assert.equal(r.status, 200);
  assert.equal(r.body.editor_latest, '0.15.1');
  assert.deepEqual(r.body.prices, [
    { plan: 'cloud', period: 'month', cents: 499, interval: 'month', month: 4.99 },
    { plan: 'cloud', period: 'year', cents: 4999, interval: 'year', month: 4.17 },
    { plan: 'managed', period: 'month', cents: 1499, interval: 'month', month: 14.99 },
  ]);
  const site = (id) => r.body.sites.find(s => s.id === id);
  assert.equal(site('site-1').added_way, 'github');
  assert.equal(site('site-2').added_way, 'starter');
  assert.equal(site('site-3').added_way, 'copied');
  assert.equal(site('site-1').hosting_summary, null);
  assert.equal(site('site-1').domain_summary, null);
  assert.deepEqual({ ...site('site-2').hosting_summary, deployed_at: 'x' }, { served_at: 'https://ada-start.kiln.site', state: 'live', up: true, deployed_at: 'x', built: false });
  assert.deepEqual(site('site-2').domain_summary, { name: 'bakery.example', state: 'live', live_at: 5 });
  assert.deepEqual(r.body.needs_hidden, { count: 1, lines: [{ kind: 'not_set_up', until }] });
  assert.ok(r.body.needs_you.some(n => n.key === 'not_set_up:acct-new2:-'));
  assert.equal(r.body.needs_you.some(n => n.account_id === 'acct-new'), false);
  // Every field the overview had is still there as it was.
  for (const k of ['accounts', 'sites', 'active', 'mrr', 'store', 'insights', 'customers', 'needs_you', 'funnel']) assert.ok(k in r.body, k);
  assert.equal(site('site-1').editor_build, '0.15.0');
});

test('overview carries the activity record\'s newest lines to the operator: the last 90 days, at most 200, newest first, as the activity route sends them', { skip: d1Skip }, async () => {
  const { env } = world({ ACTIVITY_RECORD: 'on' });
  const db = env.kiln_cloud, now = Date.now();
  const insert = (at, kind, site, detail = null) => db.exec('INSERT INTO activity (at, account_id, site_id, kind, "by", detail) VALUES (?, ?, ?, ?, ?, ?)', at, 'acct-1', site, kind, 'person', detail);
  // Lines older than 90 days, written first, are never carried.
  for (let i = 0; i < 5; i++) insert(now - 120 * DAY + i, 'published', 'site-1');
  insert(now - 3 * DAY, 'setup_step', 'site-2', JSON.stringify({ step: 'kiln_added' }));
  insert(now - 2 * DAY, 'published', 'site-1');
  insert(now - DAY, 'subscription_started', 'site-1', JSON.stringify({ period: 'year' }));
  const few = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
  assert.equal(few.status, 200);
  assert.deepEqual(few.body.activity.map(({ id, ...l }) => l), [
    { at: now - DAY, account_id: 'acct-1', site_id: 'site-1', kind: 'subscription_started', by: 'person', detail: { period: 'year' } },
    { at: now - 2 * DAY, account_id: 'acct-1', site_id: 'site-1', kind: 'published', by: 'person', detail: null },
    { at: now - 3 * DAY, account_id: 'acct-1', site_id: 'site-2', kind: 'setup_step', by: 'person', detail: { step: 'kiln_added' } },
  ], 'the fields the admin\'s What happened and the funnel read, newest first, none older than 90 days');
  // The same lines as GET /admin/cloud/activity answers with.
  const route = await ask(env, '/admin/cloud/activity?limit=3');
  assert.deepEqual(few.body.activity, route.body.activity);
  // Many lines: at most 200, the newest.
  for (let i = 0; i < 250; i++) insert(now - 60 * DAY + i * 1000, 'published', 'site-1');
  const lots = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
  assert.equal(lots.body.activity.length, 200);
  assert.equal(lots.body.activity[0].at, now - 60 * DAY + 249 * 1000, 'the newest first');
  assert.ok(lots.body.activity.every(l => l.at >= now - 90 * DAY));
  for (const l of lots.body.activity) assert.deepEqual(Object.keys(l).sort(), ['account_id', 'at', 'by', 'detail', 'id', 'kind', 'site_id']);
  // Every field the overview had is still there; nothing is written.
  for (const k of ['accounts', 'sites', 'active', 'mrr', 'store', 'insights', 'customers', 'needs_you', 'funnel', 'editor_latest', 'prices']) assert.ok(k in lots.body, k);
  assert.equal(db.row('SELECT COUNT(*) n FROM activity').n, 258, 'no line is added or taken away');
});

test('overview: with the activity record off, or its table not read, there is no activity field and the rest answers as before', { skip: d1Skip }, async () => {
  for (const ACTIVITY_RECORD of [undefined, 'off', 'ON']) {
    const { env } = world(ACTIVITY_RECORD === undefined ? {} : { ACTIVITY_RECORD });
    env.kiln_cloud.exec("INSERT INTO activity (at, account_id, site_id, kind, \"by\") VALUES (?, 'acct-1', 'site-1', 'published', 'person')", Date.now());
    const r = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
    assert.equal(r.status, 200, String(ACTIVITY_RECORD));
    assert.equal('activity' in r.body, false, `ACTIVITY_RECORD=${ACTIVITY_RECORD}`);
  }
  const { env } = world({ ACTIVITY_RECORD: 'on' });
  env.kiln_cloud.exec('DROP TABLE activity');
  const r = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
  assert.equal(r.status, 200);
  assert.equal('activity' in r.body, false, 'left out when it cannot be read, so the admin goes on with the dates it has');
  for (const k of ['accounts', 'sites', 'active', 'mrr', 'store', 'insights', 'customers', 'needs_you', 'funnel', 'editor_latest', 'prices']) assert.ok(k in r.body, k);
});

test('overview: with no kept prices and no hosting tables read, the new fields say not known, never wrong', { skip: d1Skip }, async () => {
  const { env } = world();
  env.kiln_cloud.exec('DROP TABLE conversions');
  env.kiln_cloud.exec('DROP TABLE hosting');
  const r = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.prices, []);
  assert.equal(r.body.editor_latest, null);
  const site = (id) => r.body.sites.find(s => s.id === id);
  assert.equal(site('site-1').added_way, 'github');
  assert.equal('added_way' in site('site-2'), false, 'a kept site cannot be told started or copied without the table');
  assert.equal('hosting_summary' in site('site-2'), false);
  assert.deepEqual(site('site-2').domain_summary, { name: 'bakery.example', state: 'live', live_at: 5 });
  assert.deepEqual(r.body.needs_hidden, { count: 0, lines: [] });
});

test('overview: the released editor is read once, however many sites there are, and nothing more is read for each site', { skip: d1Skip }, async () => {
  const reads = async (n) => {
    const { env, kv } = world();
    for (let i = 0; i < n; i++) {
      addSite(env, { id: `site-x${i}`, repo: `ada/x${i}`, origin: `https://x${i}.example` });
      kv.map.set(`ebuild:ada/x${i}`, JSON.stringify({ build: '0.15.0', at: 1 }));
    }
    kv.map.set('elatest', JSON.stringify({ stamp: '0.15.1', at: Date.now() }));
    const got = [];
    const get = kv.get.bind(kv);
    kv.get = (key, type) => { got.push(key); return get(key, type); };
    const r = await withFetch(() => undefined, () => ask(env, '/admin/cloud/overview'));
    assert.equal(r.status, 200);
    assert.equal(r.body.editor_latest, '0.15.1');
    const count = (re) => got.filter(k => re.test(k)).length;
    return { sites: r.body.sites.length, latest: count(/^elatest$/), held: count(/^erepo:/), said: count(/^ebuild:/), other: got.filter(k => !/^(ebuild:|erepo:|elatest$)/.test(k)).length };
  };
  const few = await reads(2);
  const lots = await reads(200);
  for (const t of [few, lots]) {
    assert.equal(t.latest, 1, 'the released editor, once');
    assert.equal(t.held, 0);
    assert.equal(t.said, t.sites, 'each site\'s own editor record, once');
  }
  assert.equal(lots.other, few.other, 'nothing else that is read grows with the sites');
});

test('monthFigures and hostingSummary: product prices only, a yearly price a twelfth a month; a site being taken off is not hosted', () => {
  assert.deepEqual(monthFigures([{ plan: 'managed', period: 'year', cents: 14999, interval: 'year' }, { plan: 'other', period: 'month', cents: 1, interval: 'month' }, { plan: 'cloud', cents: 'x' }, null]),
    [{ plan: 'managed', period: 'year', cents: 14999, interval: 'year', month: 12.5 }]);
  assert.deepEqual(monthFigures(null), []);
  assert.equal(hostingSummary({ state: 'removing', url: 'u' }), null);
  assert.deepEqual(hostingSummary({ state: 'failed', url: 'u', deployed_at: 0, built: 1, build_state: 'needs_file' }), { served_at: 'u', state: 'failed', up: false, deployed_at: null, built: true, build_state: 'needs_file' });
});

// ─── GET /admin/cloud/site ───────────────────────────────────────────────────

const commits = Array.from({ length: 12 }, (_, i) => ({ sha: `c${i}`, html_url: `https://github.com/ada/club/commit/c${i}`, author: { login: `l${i}` },
  commit: { author: { name: i % 2 ? 'Ana (via Kiln)' : 'Cara', email: `${i}@mail.example`, date: new Date(Date.UTC(2026, 10, 20 - i)).toISOString() }, committer: { date: new Date(Date.UTC(2026, 10, 20 - i)).toISOString() }, message: `hidden message ${i}` } }));
const github = (status = 200) => (u) => (u.startsWith('https://api.github.com/repos/') && u.includes('/commits') ? Response.json(status === 200 ? commits : { message: 'down' }, { status }) : undefined);

test('site: the people count and roles (never who), the recent commits, hosting, domain and what Kiln did; with the App\'s token already kept, nothing is written', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('people:kiln-sites/ada-start', JSON.stringify([{ email: 'friend@example.com', name: 'Friend', role: 'editor' }, { email: 'member@example.com', role: 'member' }, { email: 'two@example.com', role: 'editor' }]));
  kv.map.set('itok:kiln-sites/ada-start', 'ghs_kept');
  kv.map.set('hostcare:site-2', JSON.stringify({ steps: [{ step: 'charset', done: true }] }));
  const before = snapshot(env, kv);
  const r = await withFetch(github(), async (calls) => {
    const got = await ask(env, '/admin/cloud/site?site=site-2');
    assert.ok(calls.every(c => c.url.startsWith('https://api.github.com/repos/kiln-sites/ada-start/commits')), 'GitHub is asked for the commits only');
    return got;
  });
  assert.equal(r.status, 200);
  assert.equal(r.cache, 'no-store');
  assert.equal(r.body.id, 'site-2');
  assert.equal(r.body.added_way, 'starter');
  assert.deepEqual(r.body.people, { count: 3, roles: { editor: 2, member: 1 } });
  assert.equal(r.body.commits.length, 10);
  assert.deepEqual(Object.keys(r.body.commits[0]).sort(), ['at', 'author', 'did', 'kiln', 'url', 'who']);
  assert.equal(r.body.commits[1].kiln, true);
  assert.equal(r.body.hosting.state, 'live');
  assert.equal(r.body.hosting.url, 'https://ada-start.kiln.site');
  assert.equal(r.body.domain.name, 'bakery.example');
  assert.equal('records' in r.body.domain, false);
  assert.deepEqual(r.body.looked_after, [{ step: 'charset', done: true }]);
  for (const t of ['friend@', 'member@', 'two@', 'Friend', 'mail.example', 'hidden message', 'ghs_']) assert.equal(r.text.includes(t), false, t);
  assert.equal(snapshot(env, kv), before, 'nothing is written');
});

test('site: with no token kept, the App\'s token for the repository is fetched and kept as on every route, and nothing else is written', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  const pk8 = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  kv.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8 }));
  const before = snapshot(env, kv);
  const keys = new Set(kv.map.keys());
  const gh = (u) => {
    if (u === 'https://api.github.com/repos/kiln-sites/ada-start/installation') return Response.json({ id: 77 });
    if (u === 'https://api.github.com/app/installations/77/access_tokens') return Response.json({ token: 'ghs_new' }, { status: 201 });
    if (u === 'https://api.github.com/repos/kiln-sites/ada-start') return Response.json({ id: 555, full_name: 'kiln-sites/ada-start' });
    return github()(u);
  };
  const r = await withFetch(gh, async (calls) => {
    const got = await ask(env, '/admin/cloud/site?site=site-2');
    const commitsAsked = calls.filter(c => c.url.startsWith('https://api.github.com/repos/kiln-sites/ada-start/commits'));
    assert.equal(commitsAsked.length, 1);
    assert.ok(JSON.stringify(commitsAsked[0].headers).includes('ghs_new'), 'the commits are read with the new token');
    return got;
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.commits.length, 10);
  assert.equal(r.text.includes('ghs_'), false, 'the token never leaves');
  const written = [...kv.map.keys()].filter(k => !keys.has(k)).sort();
  assert.deepEqual(written, ['itok:kiln-sites/ada-start', 'rid:555', 'rname:kiln-sites/ada-start', 'rsee:kiln-sites/ada-start'], 'the token and the repository\'s identity, as for any request');
  assert.equal(kv.map.get('itok:kiln-sites/ada-start'), 'ghs_new');
  for (const k of written) kv.map.delete(k);
  assert.equal(snapshot(env, kv), before, 'nothing else is written');
});

test('site: GitHub down, or no way into the repository, leaves the commits not read and the rest answered; an unknown site is not found', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('people:ada/club', JSON.stringify([{ email: 'a@example.com', role: 'editor' }]));
  kv.map.set('itok:ada/club', 'ghs_club');
  const down = await withFetch(github(500), () => ask(env, '/admin/cloud/site?site=site-1'));
  assert.equal(down.status, 200);
  assert.equal(down.body.commits, null);
  assert.equal(down.body.commits_not_read, 'github');
  assert.deepEqual(down.body.people, { count: 1, roles: { editor: 1, member: 0 } });
  assert.equal(down.body.added_way, 'github');
  assert.equal(down.body.hosting, null);
  assert.equal(down.body.domain, null);
  kv.map.delete('itok:ada/club');
  const none = await withFetch(() => undefined, () => ask(env, '/admin/cloud/site?site=site-1'));
  assert.equal(none.status, 200);
  assert.equal(none.body.commits_not_read, 'no_access');
  const copied = await withFetch(github(500), () => ask(env, '/admin/cloud/site?site=site-3'));
  assert.equal(copied.body.added_way, 'copied');
  assert.equal((await ask(env, '/admin/cloud/site?site=nope')).status, 404);
  assert.equal((await ask(env, '/admin/cloud/site')).status, 404);
});

// ─── GET /admin/cloud/payments ───────────────────────────────────────────────

test('payments: the latest and the failed ones, each joined to its Kiln account, with nothing of the card or the person', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  const before = snapshot(env, kv);
  const r = await withFetch(stripe(), async (calls) => {
    const got = await ask(env, '/admin/cloud/payments');
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /^https:\/\/api\.stripe\.com\/v1\/charges\?limit=100$/);
    return got;
  });
  assert.equal(r.status, 200);
  assert.equal(r.cache, 'no-store');
  assert.equal(r.body.billing, true);
  assert.deepEqual(r.body.payments.map(p => [p.id, p.state, p.cents, p.account_id, p.site_id]), [['ch_1', 'paid', 499, 'acct-1', 'site-1'], ['ch_2', 'failed', 1499, null, null], ['ch_3', 'refunded', 499, 'acct-1', 'site-1']]);
  assert.deepEqual(r.body.failed.map(p => [p.id, p.failure]), [['ch_2', 'card_declined']]);
  assert.deepEqual(Object.keys(r.body.payments[0]).sort(), ['account_id', 'at', 'cents', 'currency', 'failure', 'id', 'refunded_cents', 'site_id', 'state']);
  for (const t of NOT_OF_ANY_CARD) assert.equal(r.text.includes(t), false, t);
  assert.equal(snapshot(env, kv), before, 'nothing is kept');
});

test('payments ?account=: what one customer has paid so far, refunds taken off; a customer with no Stripe customer has paid nothing', { skip: d1Skip }, async () => {
  const { env } = world();
  const r = await withFetch(stripe(), async (calls) => {
    const got = await ask(env, '/admin/cloud/payments?account=acct-1');
    assert.deepEqual(calls.map(c => c.url), ['https://api.stripe.com/v1/charges?customer=cus_ada&limit=100']);
    return got;
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.account, 'acct-1');
  assert.deepEqual(r.body.paid, [{ currency: 'usd', cents: 499, payments: 2 }]);
  assert.deepEqual(r.body.payments.map(p => p.id), ['ch_1', 'ch_3']);
  for (const t of NOT_OF_ANY_CARD) assert.equal(r.text.includes(t), false, t);
  const none = await withFetch(stripe(), async (calls) => { const got = await ask(env, '/admin/cloud/payments?account=acct-op'); assert.equal(calls.length, 0); return got; });
  assert.deepEqual(none.body, { ok: true, billing: true, account: 'acct-op', paid: [], payments: [] });
  assert.equal((await ask(env, '/admin/cloud/payments?account=nobody')).status, 404);
  assert.equal((await ask(env, '/admin/cloud/payments?account=a%20b')).status, 400);
});

test('payments ?account=: a total over part of the charges says partial, when there are more lists of charges or more Stripe customers than are read', { skip: d1Skip }, async () => {
  const { env } = world();
  // Stripe holding `n` paid charges of 4.99 for cus_ada, newest first, answered a list of `limit` at a time.
  const many = (n) => (u) => {
    if (!u.startsWith('https://api.stripe.com/v1/charges')) return undefined;
    const q = new URL(u).searchParams;
    const all = q.get('customer') === 'cus_ada' ? Array.from({ length: n }, (_, i) => ({ id: `ch_m${i}`, created: 1700000000 - i, amount: 499, amount_refunded: 0, currency: 'usd', status: 'succeeded', paid: true, refunded: false, customer: 'cus_ada' })) : [];
    const from = q.get('starting_after') ? all.findIndex(c => c.id === q.get('starting_after')) + 1 : 0;
    const data = all.slice(from, from + Number(q.get('limit')));
    return Response.json({ object: 'list', has_more: from + data.length < all.length, data });
  };
  // Two lists: both read, and the total is whole.
  const two = await withFetch(many(150), async (calls) => {
    const got = await ask(env, '/admin/cloud/payments?account=acct-1');
    assert.deepEqual(calls.map(c => c.url), ['https://api.stripe.com/v1/charges?customer=cus_ada&limit=100', 'https://api.stripe.com/v1/charges?customer=cus_ada&limit=100&starting_after=ch_m99']);
    return got;
  });
  assert.deepEqual(two.body.paid, [{ currency: 'usd', cents: 150 * 499, payments: 150 }]);
  assert.equal('partial' in two.body, false);
  // More than five lists: five are read, and the total says it is partial.
  const lots = await withFetch(many(650), async (calls) => { const got = await ask(env, '/admin/cloud/payments?account=acct-1'); assert.equal(calls.length, 5); return got; });
  assert.deepEqual(lots.body.paid, [{ currency: 'usd', cents: 500 * 499, payments: 500 }]);
  assert.equal(lots.body.partial, true);
  assert.equal(lots.body.payments.length, 25);
  // Six Stripe customers on the account: five are read, and the total says it is partial.
  addSite(env, { id: 'site-4', repo: 'ada/four', origin: 'https://four.example' });
  addSite(env, { id: 'site-5', repo: 'ada/five', origin: 'https://five.example' });
  for (const [id, cus] of [['site-2', 'cus_b'], ['site-3', 'cus_c'], ['site-4', 'cus_d'], ['site-5', 'cus_e']]) env.kiln_cloud.exec('UPDATE sites SET stripe_customer_id = ? WHERE id = ?', cus, id);
  env.kiln_cloud.exec("UPDATE accounts SET stripe_customer_id = 'cus_f' WHERE id = 'acct-1'");
  const six = await withFetch(stripe(), async (calls) => { const got = await ask(env, '/admin/cloud/payments?account=acct-1'); assert.equal(calls.length, 5); return got; });
  assert.equal(six.status, 200);
  assert.equal(six.body.partial, true);
});

test('payments: Stripe down is said so, never an empty list that looks read; with billing off Stripe is not asked', { skip: d1Skip }, async () => {
  const { env } = world();
  for (const path of ['/admin/cloud/payments', '/admin/cloud/payments?account=acct-1']) {
    const r = await withFetch(stripe({ down: true }), () => ask(env, path));
    assert.equal(r.status, 200);
    assert.equal(r.body.not_read, true, path);
    assert.deepEqual(r.body.payments, []);
    assert.equal(r.text.includes('sk_test_key'), false);
  }
  const refused = await withFetch((u) => (u.startsWith('https://api.stripe.com/') ? Response.json({ error: { message: 'Invalid API Key provided: sk_test_key' } }, { status: 401 }) : undefined), () => ask(env, '/admin/cloud/payments'));
  assert.equal(refused.body.not_read, true);
  assert.equal(refused.text.includes('sk_test_key'), false, 'Stripe\'s own words are not passed on');
  const off = world({ STRIPE_SECRET_KEY: undefined });
  await withFetch(stripe(), async (calls) => {
    const r = await ask(off.env, '/admin/cloud/payments');
    assert.deepEqual(r.body, { ok: true, billing: false, payments: [], failed: [] });
    assert.equal(calls.length, 0);
  });
});

test('publicPayment keeps only its own fields, whatever Stripe sends', () => {
  const p = publicPayment({ id: 'ch_9', created: 2, amount: 100, amount_refunded: 0, currency: 'usd', status: 'succeeded', paid: true, customer: 'cus_x', billing_details: { email: 'x@example.com' }, payment_method_details: { card: { last4: '1111' } } }, { account_id: 'a', site_id: 's' });
  assert.deepEqual(p, { id: 'ch_9', at: 2000, cents: 100, refunded_cents: 0, currency: 'usd', state: 'paid', failure: null, account_id: 'a', site_id: 's' });
  assert.equal(publicPayment({ id: 'not an id', currency: 'US DOLLARS', status: 'failed', failure_code: 'x y' }).id, null);
  assert.equal(publicPayment({ status: 'failed', failure_code: '<script>' }).failure, 'failed');
});
