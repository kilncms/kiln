/**
 * Change plan (POST /cloud/sites/plan; worker/own-moved.js previewPlan and switchPlan, worker/billing.js
 * stripePreviewChange and stripeChangePrice): every state a paid site can be in, each way between Kiln Cloud and Kiln
 * Cloud + hosting, what Stripe is asked for and when, and what becomes of the site when either half fails.
 *
 * Over a SQLite-backed D1 stand-in and a Stripe stand-in that keeps one subscription for each id and counts what it
 * charged. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { switchPlan, previewPlan, afterMoves, unfinishedMoves, moneyWords, PLAN_SAID, PREVIEW_MS } from '../worker/own-moved.js';
import { domainOnKiln, domainWaiting, MOVE_SAID } from '../worker/own-move.js';
import { PARKED, siteForHostingAddress } from '../worker/hosted.js';
import { siteHasAccess } from '../worker/cloud.js';
import { siteName, siteAddress, hostingSentence } from '../worker/hosting.js';
import { stripeChangePrice } from '../worker/billing.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const DAY = 86400 * 1000;
const T0 = Date.UTC(2026, 11, 21, 15, 0, 0);
const START = T0 - 15 * DAY, END = T0 + 15 * DAY;   // half of the paid month is left
const HOSTING = { HOSTING_ACCOUNT_ID: 'acct-hosting', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const CENTS = { price_cloud: 499, price_managed: 1499, price_cloud_year: 4999, price_managed_year: 14999 };
const PRICES = [['cloud', 'month', 499], ['managed', 'month', 1499], ['cloud', 'year', 4999], ['managed', 'year', 14999]].map(([plan, period, cents]) => ({ plan, period, cents, interval: period }));
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};
function world(extra = {}) {
  const sent = [];
  const env = cloudEnv(fakeKV(), { OWN_HOST_MOVE: 'on', ...HOSTING, STRIPE_PRICE_MANAGED: 'price_managed', STRIPE_PRICE_CLOUD_YEARLY: 'price_cloud_year', STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_year',
    NOTIFY: { send: async (m) => { sent.push(m); } }, NOTIFY_TO: 'owner@kiln.example', CUSTOMER_MAIL_FROM: 'hello@kiln.example', CLOUD_DASHBOARD: 'https://app.example', ...extra });
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  env.sent = sent;
  return env;
}
/** The site's four shapes: `own` (own repository, own host), `hosted` (own repository, our hosting), `kept`, `moving`. */
function put(env, shape, over = {}) {
  const id = over.id || 'site-1', temp = siteAddress(env, siteName(env, { repo: 'ada/oak', id }));
  const base = {
    own: { plan: 'cloud', kept: 0, origin: 'https://www.oak.example', repo: 'ada/oak' },
    hosted: { plan: 'managed', kept: 0, origin: temp, repo: 'ada/oak' },
    kept: { plan: 'managed', kept: 1, origin: temp, repo: 'kiln-sites/oak' },
    moving: { plan: 'cloud', kept: 1, origin: temp, repo: 'kiln-sites/oak' },
  }[shape];
  const { own_host = null, move_state = shape === 'moving' ? 'waiting' : null, hosting = shape === 'own' ? null : 'live', ...cols } = over;
  addSite(env, { id, account_id: 'acct-1', status: 'active', stripe_subscription_id: `sub_${id}`, billing_period: 'month', created_at: T0 - 60 * DAY, ...base, ...cols });
  env.kiln_cloud.exec('UPDATE sites SET own_host = ?, move_state = ?, chosen_plan = ? WHERE id = ?', own_host ?? (shape === 'moving' ? 'netlify' : null), move_state, shape === 'moving' ? 'cloud' : null, id);
  if (hosting) env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, commit_sha, deployed_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'abc', 5, 1, 1)", id, temp.replace(/^https:\/\//, '').split('.')[0], temp, hosting);
  return temp;
}
const row = (env, id = 'site-1') => ({ ...env.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', id) });
const host = (env, id = 'site-1') => { const h = env.kiln_cloud.row('SELECT * FROM hosting WHERE site_id = ?', id); return h ? { ...h } : null; };
const everything = (env) => JSON.stringify([env.kiln_cloud.db.prepare('SELECT * FROM sites').all(), env.kiln_cloud.db.prepare('SELECT * FROM hosting').all(), env.kiln_cloud.db.prepare('SELECT * FROM own_moves').all()]);

/** Stripe: one subscription, which counts what it charged and what it credited, by the second as Stripe does. */
function stripe({ price = 'price_cloud', status = 'active', ending = false, currency = 'usd', post = null, preview = null, down = false, pages = {}, trialEnd = null, start = START, end = END } = {}) {
  const s = { price, charged: [], credited: [], calls: [], keys: new Set(), gets: 0 };
  const sub = () => ({ id: 'sub_site-1', status, currency, cancel_at_period_end: ending, trial_end: trialEnd ? trialEnd / 1000 : null, metadata: { site_id: 'site-1' }, customer: 'cus_1',
    items: { data: [{ id: 'si_1', price: { id: s.price }, current_period_start: start / 1000, current_period_end: end / 1000 }] } });
  const split = (to, at) => { const left = (end / 1000 - at) / ((end - start) / 1000); return [-Math.round(CENTS[s.price] * left), Math.round(CENTS[to] * left)]; };
  s.sub = sub;
  s.handler = async (url, init = {}) => {
    const u = new URL(String(url)), m = init.method || 'GET', body = init.body && typeof init.body === 'string' ? new URLSearchParams(init.body) : init.body instanceof URLSearchParams ? init.body : null;
    if (u.hostname !== 'api.stripe.com') {
      if (pages[u.href] !== undefined) return new Response(pages[u.href], { status: 200, headers: { 'Content-Type': 'text/html' } });
      if (u.hostname.endsWith('.example')) return new Response('nothing', { status: 404 });
      return jsonRes({ success: true, result: {} });
    }
    s.calls.push({ m, path: u.pathname, body: body ? Object.fromEntries(body) : null, key: new Headers(init.headers || {}).get('Idempotency-Key') });
    if (down) throw new Error('unreachable');
    if (m === 'GET') { s.gets++; return jsonRes(sub()); }
    if (u.pathname === '/v1/invoices/create_preview') {
      if (preview) return preview();
      const [credit, debit] = split(body.get('subscription_details[items][0][price]'), Number(body.get('subscription_details[proration_date]')));
      const line = (amount, proration) => ({ amount, taxes: [], parent: { type: 'subscription_item_details', subscription_item_details: { proration } } });
      const lines = [line(credit, true), line(debit, true)], to = CENTS[body.get('subscription_details[items][0][price]')];
      if (body.get('subscription_details[proration_behavior]') === 'create_prorations') lines.push(line(to, false));
      return jsonRes({ currency, amount_due: Math.max(0, lines.reduce((n, l) => n + l.amount, 0)), lines: { data: lines, has_more: false } });
    }
    const key = new Headers(init.headers || {}).get('Idempotency-Key');
    if (key && s.keys.has(key)) return jsonRes(sub());
    if (post) { const out = await post(s, body); if (out) return out; }
    if (key) s.keys.add(key);
    const to = body.get('items[0][price]');
    if (status !== 'trialing') {
      const [credit, debit] = split(to, Number(body.get('proration_date')) || T0 / 1000);
      (body.get('proration_behavior') === 'always_invoice' ? s.charged : s.credited).push(credit + debit);
    }
    s.price = to;
    return jsonRes(sub());
  };
  s.changes = () => s.calls.filter(c => c.m === 'POST' && c.path.startsWith('/v1/subscriptions/'));
  return s;
}
const token = async () => 'ghs_app';
const ask = (env, s, o) => hushed(() => withFetch(s.handler, () => previewPlan(env, { accountId: 'acct-1', siteId: 'site-1', prices: PRICES, appToken: token, now: T0, ...o })));
const press = (env, s, o) => hushed(() => withFetch(s.handler, () => switchPlan(env, { accountId: 'acct-1', siteId: 'site-1', installationToken: token, putUp: async () => ({ status: 200, body: { ok: true } }), now: T0, ...o })));
const TAGS = '<!doctype html><html><head><title>Oak</title></head><body><h1>Oak</h1><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js"></script></body></html>';
const oakAt = (at, repo = 'ada/oak') => ({ [`${at}/`]: TAGS, [`${at}/assets/kiln-config.js`]: `window.KILN_CONFIG = { repo: "${repo}", branch: "main" };` });
/** Stripe's signed notice of the subscription as it stands. */
async function notice(env, s, at) {
  const text = JSON.stringify({ id: `evt_${at}`, type: 'customer.subscription.updated', created: Math.floor(at / 1000), data: { object: s.sub() } });
  const t = Math.floor(Date.now() / 1000), v1 = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${t}.${text}`).digest('hex');
  return hushed(() => withFetch(s.handler, () => worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${v1}` }, body: text }), env)));
}

test('up, a site on its own host: the preview says today\'s charge to the cent and changes nothing; the change charges that once, writes the plan, puts the site up, and leaves its own host and address alone', { skip: d1Skip }, async () => {
  const env = world(), s = stripe();
  put(env, 'own');
  const before = everything(env);
  const seen = await ask(env, s, { plan: 'managed' });
  assert.equal(seen.status, 200);
  const p = seen.body.preview;
  assert.deepEqual([p.from, p.to, p.period, p.at], [{ plan: 'cloud', name: 'Kiln Cloud', price: { cents: 499, period: 'month' } }, { plan: 'managed', name: 'Kiln Cloud + hosting', price: { cents: 1499, period: 'month' } }, 'month', T0]);
  assert.deepEqual(p.today, { cents: 500, currency: 'usd', text: '$5.00' }, 'half a month of $14.99 less half a month of $4.99');
  assert.equal(p.say, 'That is Kiln Cloud + hosting from today to January 5, 2027, less what you have already paid for those days. From January 5, 2027 it is $14.99 a month.');
  assert.equal(p.changes.length, 3);
  assert.match(p.changes[0], /^We put ada\/oak up on our hosting, at .+\.kiln-sites\.workers\.dev\./);
  assert.match(p.changes[1], /^www\.oak\.example and your own host are not changed\./);
  assert.equal(everything(env), before, 'a preview writes nothing');
  assert.deepEqual([s.changes(), s.charged], [[], []]);
  const asked = s.calls.find(c => c.path === '/v1/invoices/create_preview').body;
  assert.deepEqual(asked, { subscription: 'sub_site-1', 'subscription_details[items][0][id]': 'si_1', 'subscription_details[items][0][price]': 'price_managed', 'subscription_details[proration_behavior]': 'always_invoice', 'subscription_details[proration_date]': String(T0 / 1000) });
  const up = [];
  const out = await press(env, s, { plan: 'managed', at: p.at, now: T0 + 5 * 60e3, putUp: async (site) => { up.push(site); return { status: 200, body: { ok: true } }; } });
  assert.deepEqual([out.status, out.body.ok, out.body.plan, out.body.recorded, out.body.hosting.up], [200, true, 'managed', true, true]);
  assert.deepEqual(s.charged, [p.today.cents], 'what was shown is what was charged, five minutes later too');
  assert.equal(s.changes()[0].body.proration_date, String(T0 / 1000));
  assert.deepEqual(up.map(x => [x.id, x.plan, x.repo]), [['site-1', 'managed', 'ada/oak']]);
  assert.deepEqual([row(env).plan, row(env).origin, row(env).move_state], ['managed', 'https://www.oak.example', null], 'its own address stays the one on record');
  // Pressed again, and Stripe's notice after it: one charge, the same plan.
  assert.equal((await press(env, s, { plan: 'managed', at: p.at })).body.code, 'same');
  assert.equal((await notice(env, s, T0 + 6 * 60e3)).status, 200);
  assert.deepEqual([row(env).plan, s.charged.length], ['managed', 1]);
});

test('up: nothing is charged for a site we could not put up, and one that does not go up after the charge says so and still has its own host', { skip: d1Skip }, async () => {
  let env = world(), s = stripe();
  put(env, 'own');
  const before = everything(env);
  for (const [o, code, words] of [[{ installationToken: async () => null }, 'no_access', hostingSentence('no_access')], [{ installationToken: async () => { throw new Error('GitHub'); } }, 'no_access', hostingSentence('no_access')]]) {
    const out = await press(env, s, { plan: 'managed', ...o });
    assert.deepEqual([out.body.code, out.body.error], [code, words]);
  }
  addSite(env, { id: 'other', account_id: 'acct-1', repo: 'ada/other', origin: siteAddress(env, siteName(env, { repo: 'ada/oak', id: 'site-1' })), plan: 'cloud', status: 'active' });
  assert.equal((await press(env, s, { plan: 'managed' })).body.code, 'address_taken');
  env.kiln_cloud.exec("DELETE FROM sites WHERE id = 'other'");
  delete env.HOSTING_API_TOKEN;
  assert.deepEqual([(await press(env, s, { plan: 'managed' })).status, s.calls, everything(env)], [503, [], before]);
  env = world(); s = stripe(); put(env, 'own');
  const out = await press(env, s, { plan: 'managed', putUp: async () => ({ status: 502, body: { error: 'Cloudflare did not answer.' } }) });
  assert.deepEqual([out.status, out.body.ok, out.body.hosting.up, out.body.hosting.error], [200, true, false, 'Cloudflare did not answer.']);
  assert.deepEqual([row(env).plan, row(env).origin, s.charged.length], ['managed', 'https://www.oak.example', 1]);
  assert.ok(env.sent.some(m => /not up on our hosting yet/.test(m.raw)), 'the operator hears of it');
});

test('up, a move that waits, has begun, or whose address came down: the wait ends and the site stays on our hosting', { skip: d1Skip }, async () => {
  for (const [name, over, begun] of [['waiting', {}, false], ['begun', {}, true], ['down', { hosting: PARKED }, false]]) {
    const env = world(), s = stripe();
    put(env, 'moving', over);
    if (begun) env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, repo, started_at, updated_at) VALUES ('site-1', 'acct-1', 'copying', 'ada/oak', 1, 1)");
    const seen = await ask(env, s, { plan: 'managed' });
    assert.equal(seen.body.preview.today.cents, 500, name);
    assert.match(seen.body.preview.changes[0], name === 'down' ? /goes back up\.$/ : /and that address no longer stops\.$/);
    const out = await press(env, s, { plan: 'managed', at: seen.body.preview.at, installationToken: async () => null });
    assert.equal(out.status, 200, name);
    assert.deepEqual([row(env).plan, row(env).move_state, row(env).kept, row(env).chosen_plan], ['managed', null, 1, 'hosting'], name);
    assert.equal(host(env).state, name === 'down' ? 'failed' : 'live', 'a site that was down is put up by the five-minute job when it could not go up now');
    assert.deepEqual((await hushed(() => unfinishedMoves(env, { hasAccess: siteHasAccess, now: T0 + 40 * DAY }))).parked, 0);
  }
});

test('up, after the move finished: the site comes back to our hosting from its own repository, also while the old address sends visitors on, and nothing takes it down later', { skip: d1Skip }, async () => {
  for (const redirected of [false, true]) {
    const env = world(), s = stripe();
    put(env, 'own', { move_state: 'done', own_host: 'netlify', hosting: 'moved' });
    env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, repo, host_origin, started_at, updated_at, done_at, redirect_at) VALUES ('site-1', 'acct-1', 'done', 'ada/oak', 'https://www.oak.example', 1, 1, ?, ?)", T0 - 10 * DAY, redirected ? T0 - 3 * DAY : null);
    let seenState = null;
    const out = await press(env, s, { plan: 'managed', putUp: async () => { seenState = host(env).state; return { status: 200, body: { ok: true } }; } });
    assert.equal(out.status, 200);
    assert.deepEqual([row(env).plan, row(env).move_state, seenState, host(env).deployed_at], ['managed', null, 'ended', null]);
    assert.deepEqual(await hushed(() => withFetch(s.handler, () => afterMoves(env, { now: T0 + 60 * DAY }))), { redirected: 0, down: 0, failed: 0 });
  }
});

test('down, a site we keep: its host is asked for first; then it waits for its move with its address up, and the days left are a credit', { skip: d1Skip }, async () => {
  const env = world(), s = stripe({ price: 'price_managed' });
  const temp = put(env, 'kept');
  let out = await ask(env, s, { plan: 'cloud' });
  assert.deepEqual([out.status, out.body.code, out.body.error, s.calls.length], [409, 'github_host', PLAN_SAID.github_host, 0]);
  assert.equal((await ask(env, s, { plan: 'cloud', host: 'plain' })).body.code, 'github_host');
  const before = everything(env);
  const p = (await ask(env, s, { plan: 'cloud', host: 'netlify' })).body.preview;
  assert.equal(everything(env), before);
  assert.deepEqual([p.host, p.today.cents, p.credit, p.next], ['netlify', 0, { cents: 500, currency: 'usd', text: '$5.00' }, { cents: 0, currency: 'usd', text: '$0.00', on: END }]);
  assert.equal(p.say, 'Nothing is charged today. $5.00 that you have paid for the days left comes off your next payments, and is not paid back to your card. The next one is $0.00 on January 5, 2027. After that it is $4.99 a month.');
  assert.match(p.changes[0], /^Netlify publishes the site\./);
  assert.match(p.changes[1], /stays up at .+ for 21 days/);
  out = await press(env, s, { plan: 'cloud', host: 'netlify', at: p.at });
  assert.equal(out.status, 200);
  assert.deepEqual([s.charged, s.credited], [[], [-500]]);
  const r = row(env);
  assert.deepEqual([r.plan, r.chosen_plan, r.own_host, r.move_state, r.kept, r.origin], ['cloud', 'cloud', 'netlify', 'waiting', 1, temp]);
  assert.equal(host(env).state, 'live', 'its address stays up');
  await notice(env, s, T0 + 60e3);
  assert.deepEqual([row(env).plan, row(env).move_state], ['cloud', 'waiting']);
  // And back up again the same day.
  assert.equal((await press(env, s, { plan: 'managed', at: T0 })).status, 200);
  assert.deepEqual([row(env).plan, row(env).move_state, host(env).state], ['managed', null, 'live']);
});

test('down, a site in its own repository on our hosting: only once its own host shows this very site; then its old address overlaps, sends visitors on, and comes down', { skip: d1Skip }, async () => {
  const env = world(), url = 'https://oak-bakery.netlify.example';
  const temp = put(env, 'hosted');
  let s = stripe({ price: 'price_managed' });
  const before = everything(env);
  for (const [address, code, pages] of [[null, 'needs_address', {}], ['', 'needs_address', {}], ['http://oak.example', 'bad_address', {}], [temp, 'same_address', {}], ['https://kilncms.com', 'kiln_address', {}],
    [url, 'not_yet_there', {}], [url, 'not_yet_there', { [`${url}/`]: '<h1>Coming soon</h1>' }], [url, 'other_site', oakAt(url, 'ada/another')]]) {
    s = stripe({ price: 'price_managed', pages });
    for (const out of [await ask(env, s, { plan: 'cloud', address }), await press(env, s, { plan: 'cloud', address })]) {
      assert.deepEqual([out.status, out.body.code, out.body.error], [409, code, PLAN_SAID[code] || MOVE_SAID[code]], String(address));
      assert.deepEqual(s.calls, [], 'Stripe is not asked');
    }
  }
  assert.equal(everything(env), before);
  s = stripe({ price: 'price_managed', pages: oakAt(url) });
  const p = (await ask(env, s, { plan: 'cloud', address: `${url}/index.html` })).body.preview;
  assert.equal(p.address, url);
  assert.match(p.changes[0], /at oak-bakery\.netlify\.example\. We looked, and it shows the site now\.$/);
  assert.match(p.changes[1], /for 7 days, then sends visitors to oak-bakery\.netlify\.example for 30 days, then comes down\.$/);
  const out = await press(env, s, { plan: 'cloud', address: p.address, at: p.at });
  assert.equal(out.status, 200);
  assert.deepEqual([s.charged, s.credited], [[], [-500]]);
  assert.deepEqual([row(env).plan, row(env).origin, row(env).move_state, row(env).repo, host(env).state], ['cloud', url, 'done', 'ada/oak', 'moved']);
  assert.ok(await siteForHostingAddress(env, temp, siteHasAccess, T0 + DAY), 'the old address still opens the editor in the overlap');
  const jobs = [];
  const job = (now) => hushed(() => withFetch((u, i = {}) => { jobs.push(`${i.method || 'GET'} ${new URL(String(u)).pathname.split('/').pop()}`); return s.handler(u, i); }, () => afterMoves(env, { now })));
  assert.deepEqual(await job(T0 + 6 * DAY), { redirected: 0, down: 0, failed: 0 });
  assert.deepEqual(await job(T0 + 7 * DAY + 1), { redirected: 1, down: 0, failed: 0 });
  assert.deepEqual(await job(T0 + 38 * DAY), { redirected: 0, down: 1, failed: 0 });
  assert.equal(host(env), null);
});

test('down, a site that came to our hosting and still has its own host: nothing to type, its own address is looked at', { skip: d1Skip }, async () => {
  const env = world(), s = stripe({ price: 'price_managed', pages: oakAt('https://www.oak.example') });
  put(env, 'hosted', { origin: 'https://www.oak.example' });
  const p = (await ask(env, s, { plan: 'cloud' })).body.preview;
  assert.equal(p.address, 'https://www.oak.example');
  assert.equal((await press(env, s, { plan: 'cloud', at: p.at })).status, 200);
  assert.deepEqual([row(env).plan, row(env).origin, row(env).move_state], ['cloud', 'https://www.oak.example', 'done']);
  // The host went away since: not changed, not credited.
  const env2 = world(), s2 = stripe({ price: 'price_managed' });
  put(env2, 'hosted', { origin: 'https://www.oak.example' });
  assert.equal((await press(env2, s2, { plan: 'cloud' })).body.code, 'not_yet_there');
  assert.deepEqual([row(env2).plan, s2.calls], ['managed', []]);
});

test('refused, each with why and nothing changed: a domain on our hosting, a domain that came with the plan, cancelled but paid up, a failed payment, no subscription, the same plan, somebody else\'s site', { skip: d1Skip }, async () => {
  const cases = [
    ['live domain', 'kept', { own_host: 'netlify' }, 'cloud', (env) => env.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-1', 'oak.example', 'live', 1, 1)"), 409, 'has_domain', domainOnKiln('oak.example', 'netlify')],
    ['live domain, own repository', 'hosted', {}, 'cloud', (env) => env.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-1', 'oak.example', 'live', 1, 1)"), 409, 'has_domain', domainOnKiln('oak.example', null)],
    ['waiting domain', 'kept', { own_host: 'netlify' }, 'cloud', (env) => env.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-1', 'oak.example', 'waiting', 1, 1)"), 409, 'domain_waiting', domainWaiting('oak.example')],
    ['a domain that came with it', 'kept', { own_host: 'netlify', billing_period: 'year' }, 'cloud', (env) => env.kiln_cloud.exec("INSERT INTO registrations (id, site_id, account_id, subscription_id, name, state, created_at, updated_at) VALUES ('r1', 'site-1', 'acct-1', 'sub_site-1', 'oak.example', 'registered', 1, 1)"), 409, 'has_new_domain'],
    ['cancelled, paid up', 'own', { status: 'canceled', access_until: T0 + 9 * DAY }, 'managed', null, 409, 'ending'],
    ['ended', 'own', { status: 'canceled', access_until: T0 - DAY }, 'managed', null, 409, 'not_subscribed'],
    ['past due', 'own', { status: 'past_due', access_until: T0 + 5 * DAY }, 'managed', null, 409, 'past_due'],
    ['past due, down', 'kept', { status: 'past_due', access_until: T0 + 5 * DAY, own_host: 'netlify' }, 'cloud', null, 409, 'past_due'],
    ['free days, no card', 'own', { status: 'trialing', stripe_subscription_id: null }, 'managed', null, 409, 'not_subscribed'],
    ['same, up', 'kept', {}, 'managed', null, 409, 'same'],
    ['same, down', 'own', {}, 'cloud', null, 409, 'same'],
    ['not a plan', 'own', {}, 'free', null, 400, 'bad_plan'],
    ['somebody else\'s', 'own', { account_id: 'acct-9' }, 'managed', null, 404, 'not_found'],
  ];
  for (const [name, shape, over, plan, more, status, code, words] of cases) {
    const env = world(), s = stripe({ price: shape === 'own' ? 'price_cloud' : 'price_managed' });
    put(env, shape, over);
    if (more) more(env);
    const before = everything(env);
    for (const out of [await ask(env, s, { plan }), await press(env, s, { plan })]) {
      assert.deepEqual([out.status, out.body.code, out.body.error], [status, code, words || PLAN_SAID[code]], name);
    }
    assert.deepEqual([s.calls, everything(env)], [[], before], name);
  }
});

test('Stripe counts, not the row: set to end, or a payment that failed a moment ago, is refused there too', { skip: d1Skip }, async () => {
  for (const [set, code] of [[{ ending: true }, 'ending'], [{ status: 'past_due' }, 'past_due'], [{ status: 'canceled' }, 'not_subscribed']]) {
    const env = world(), s = stripe(set);
    put(env, 'own');
    for (const out of [await ask(env, s, { plan: 'managed' }), await press(env, s, { plan: 'managed' })]) assert.equal(out.body.code, code);
    assert.deepEqual([row(env).plan, s.changes()], ['cloud', []]);
  }
  // Stripe has the change and the row does not yet: the preview says so, and the press writes the row without a second charge.
  const env = world(), s = stripe({ price: 'price_managed' });
  put(env, 'own');
  assert.equal((await ask(env, s, { plan: 'managed' })).body.code, 'catching_up');
  assert.equal((await press(env, s, { plan: 'managed' })).status, 200);
  assert.deepEqual([row(env).plan, s.changes(), s.charged], ['managed', [], []]);
});

test('free days with a card in: nothing is charged or credited either way, and the first payment is the new plan\'s', { skip: d1Skip }, async () => {
  for (const [shape, plan, price, words] of [['own', 'managed', 'price_cloud', '$14.99'], ['kept', 'cloud', 'price_managed', '$4.99']]) {
    const env = world(), s = stripe({ price, status: 'trialing', trialEnd: T0 + 4 * DAY });
    put(env, shape, { status: 'trialing', own_host: 'netlify' });
    const p = (await ask(env, s, { plan })).body.preview;
    assert.deepEqual([p.today.cents, p.say], [0, `Nothing is charged today. Your first payment is on December 25, 2026, and it is ${words} a month.`]);
    assert.ok(!s.calls.some(c => c.path.includes('create_preview')));
    assert.equal((await press(env, s, { plan, at: p.at })).status, 200);
    assert.deepEqual([s.changes()[0].body.proration_behavior, s.changes()[0].body.proration_date, s.charged, s.credited], ['create_prorations', undefined, [], []]);
    assert.equal(row(env).plan, plan);
  }
});

test('by the year stays by the year, with a credit bigger than the next payment said as it is; a year that is not sold is refused', { skip: d1Skip }, async () => {
  const start = T0 - 73 * DAY, end = T0 + 292 * DAY;
  let env = world(), s = stripe({ price: 'price_managed_year', start, end });
  put(env, 'kept', { billing_period: 'year', own_host: 'netlify' });
  let p = (await ask(env, s, { plan: 'cloud' })).body.preview;
  assert.deepEqual([p.period, p.credit.cents, p.next.cents], ['year', 8000, 0]);
  assert.match(p.say, /\$80\.00 that you have paid for the days left comes off your next payments, and is not paid back to your card\. The next one is \$0\.00 on October 9, 2027\. After that it is \$49\.99 a year\.$/);
  await press(env, s, { plan: 'cloud', at: p.at });
  assert.equal(s.price, 'price_cloud_year');
  env = world(); s = stripe({ price: 'price_cloud_year', start, end }); put(env, 'own', { billing_period: 'year' });
  p = (await ask(env, s, { plan: 'managed' })).body.preview;
  assert.equal(p.today.text, '$80.00');
  delete env.STRIPE_PRICE_MANAGED_YEARLY;
  assert.equal((await press(env, s, { plan: 'managed' })).body.code, 'no_price');
  assert.deepEqual(s.charged, []);
});

test('a figure Stripe did not give is never made up; a payment abroad is said in its own currency', { skip: d1Skip }, async () => {
  for (const preview of [() => jsonRes({ error: { message: 'no' } }, 400), () => jsonRes({}), () => jsonRes({ currency: 'usd', amount_due: 1999, lines: { data: [{ amount: -250, proration: true }, { amount: 1499, proration: false }] } })]) {
    const env = world(), s = stripe({ preview });
    put(env, 'own');
    const p = (await ask(env, s, { plan: 'managed' })).body.preview;
    assert.equal(p.today, null);
    assert.equal(p.say, 'You pay for Kiln Cloud + hosting from today to January 5, 2027, and Stripe takes off what you have already paid. From January 5, 2027 it is $14.99 a month.');
  }
  const env = world(), s = stripe({ price: 'price_managed', preview: () => jsonRes({ error: {} }, 500) });
  put(env, 'kept', { own_host: 'netlify' });
  const p = (await ask(env, s, { plan: 'cloud' })).body.preview;
  assert.deepEqual([p.credit, p.next, p.say], [null, null, 'Nothing is charged today. Stripe takes what you have already paid for the days left off your next payments. From January 5, 2027 it is $4.99 a month.']);
  const env2 = world(), s2 = stripe({ currency: 'eur' });
  put(env2, 'own');
  assert.equal((await ask(env2, s2, { plan: 'managed' })).body.preview.today.text, '€5.00');
  assert.deepEqual([moneyWords(500, 'jpy'), moneyWords(1499)], ['¥500', '$14.99']);
});

test('a declined card, Stripe refusing and Stripe away change nothing; two presses at once are one charge; old figures are not used', { skip: d1Skip }, async () => {
  for (const [set, code, status] of [[{ post: () => jsonRes({ error: { type: 'card_error' } }, 402) }, 'charge_failed', 402], [{ post: () => jsonRes({ error: {} }, 400) }, 'refused', 502], [{ down: true }, 'billing_try_again', 503]]) {
    const env = world(), s = stripe(set);
    put(env, 'own');
    const before = everything(env);
    const out = await press(env, s, { plan: 'managed', at: T0 });
    assert.deepEqual([out.status, out.body.code, out.body.error, everything(env)], [status, code, PLAN_SAID[code], before]);
  }
  const env = world(), s = stripe();
  put(env, 'own');
  const both = await hushed(() => withFetch(s.handler, () => Promise.all([1, 2].map(() => switchPlan(env, { accountId: 'acct-1', siteId: 'site-1', plan: 'managed', at: T0, installationToken: token, putUp: async () => ({ status: 200, body: { ok: true } }), now: T0 })))));
  assert.ok(both.every(o => o.status === 200 || o.body.code === 'same'));
  assert.equal(s.charged.length, 1);
  assert.equal(new Set(s.changes().map(c => c.key)).size, 1, 'the same Idempotency-Key');
  const env2 = world(), s2 = stripe();
  put(env2, 'own');
  for (const at of [T0 - PREVIEW_MS - 1, T0 + 10 * 60e3, 'x', {}]) assert.equal((await press(env2, s2, { plan: 'managed', at })).body.code, 'look_again');
  // A new month began since the preview.
  const s3 = stripe({ start: T0 - 60e3 });
  assert.equal((await press(env2, s3, { plan: 'managed', at: T0 - 5 * 60e3 })).body.code, 'look_again');
  assert.deepEqual([s2.changes(), s3.changes(), row(env2).plan], [[], [], 'cloud']);
});

test('no answer from Stripe to the change: it is asked what became of it, and "nothing was changed" is said only when that is so', { skip: d1Skip }, async () => {
  // It was made: the row is written.
  let env = world(), s = stripe({ post: (me, body) => { me.price = body.get('items[0][price]'); me.charged.push(500); throw new Error('timeout'); } });
  put(env, 'own');
  assert.equal((await press(env, s, { plan: 'managed', at: T0 })).status, 200);
  assert.deepEqual([row(env).plan, s.charged.length], ['managed', 1]);
  // It was not made.
  env = world(); s = stripe({ post: () => jsonRes({}, 500) }); put(env, 'own');
  assert.deepEqual([(await press(env, s, { plan: 'managed', at: T0 })).body.code, row(env).plan], ['billing_try_again', 'cloud']);
  // Nobody can say: not called unchanged, the operator is told, and Stripe's notice writes the row when it comes.
  env = world(); s = stripe({ post: (me, body) => { me.price = body.get('items[0][price]'); me.gone = true; throw new Error('timeout'); } }); put(env, 'own');
  const real = s.handler;
  s.handler = (u, i = {}) => { if (s.gone && String(u).includes('api.stripe.com') && (i.method || 'GET') === 'GET') throw new Error('away'); return real(u, i); };
  const out = await press(env, s, { plan: 'managed', at: T0 });
  assert.deepEqual([out.status, out.body.code, out.body.error, row(env).plan], [503, 'not_known', PLAN_SAID.not_known, 'cloud']);
  assert.doesNotMatch(out.body.error, /[Nn]othing was changed/);
  assert.ok(env.sent.some(m => /no answer from Stripe/.test(m.raw)));
  s.gone = false;
  await notice(env, s, T0 + 60e3);
  assert.equal(row(env).plan, 'managed');
  assert.deepEqual(await hushed(() => withFetch(real, () => stripeChangePrice(env, 'sub_site-1', 'price_managed', 'managed'))), { ok: true, state: 'same' });
});

test('Stripe made the change and the row could not be written: said as done, the operator told, and Stripe\'s notice puts the row right', { skip: d1Skip }, async () => {
  for (const [shape, plan, price] of [['own', 'managed', 'price_cloud'], ['kept', 'cloud', 'price_managed'], ['hosted', 'cloud', 'price_managed']]) {
    const env = world(), s = stripe({ price, pages: oakAt('https://www.oak.example') });
    put(env, shape, { own_host: 'netlify', ...(shape === 'hosted' ? { origin: 'https://www.oak.example' } : {}) });
    const real = env.kiln_cloud.prepare;
    env.kiln_cloud.prepare = (sql) => { if (/^UPDATE sites SET plan/.test(sql)) throw new Error('D1_ERROR: overloaded'); return real.call(env.kiln_cloud, sql); };
    const out = await press(env, s, { plan, at: T0 });
    env.kiln_cloud.prepare = real;
    assert.deepEqual([out.status, out.body.ok, out.body.recorded, row(env).plan !== plan], [200, true, false, true], shape);
    assert.ok(env.sent.some(m => /could not be written/.test(m.raw)));
    if (shape !== 'own') assert.equal(host(env).state, 'live', 'the site is up all the while');
    assert.equal((await notice(env, s, T0 + 60e3)).status, 200);
    assert.equal(row(env).plan, plan, shape);
    if (shape === 'kept') assert.equal(row(env).move_state, 'waiting');
  }
});

test('the route: a preview, a change, and another account\'s site; a site in its own repository needs somebody who can save to it', { skip: d1Skip }, async () => {
  const call = (env, s, body, who = 'tok') => hushed(() => withFetch(async (u, i = {}) => {
    const url = new URL(String(u));
    if (url.hostname === 'api.github.com') {
      if (/access_tokens$/.test(url.pathname)) return jsonRes({ token: 'ghs_x', expires_at: new Date(Date.now() + 3600e3).toISOString() }, 201);
      if (/installation$/.test(url.pathname)) return jsonRes({ id: 7 });
      if (url.pathname === '/repos/bob/oak') return jsonRes({ full_name: 'bob/oak', permissions: { push: false } });
      return jsonRes({ id: 5, login: 'ada', default_branch: 'main' });
    }
    return s.handler(u, i);
  }, async () => {
    const res = await worker.fetch(new Request('https://worker.example/cloud/sites/plan', { method: 'POST', headers: { Authorization: `Bearer ${who}`, 'Content-Type': 'application/json', Origin: 'https://app.example' }, body: JSON.stringify(body) }), env);
    return { status: res.status, body: await res.json() };
  }));
  const live = { start: Date.now() - 15 * DAY, end: Date.now() + 15 * DAY };
  const env = world(), s = stripe({ price: 'price_managed', ...live });
  put(env, 'kept', { own_host: 'netlify' });
  let out = await call(env, s, { site: 'site-1', plan: 'cloud', preview: true });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.deepEqual([out.body.preview.to.plan, s.changes().length, row(env).plan], ['cloud', 0, 'managed']);
  out = await call(env, s, { site: 'site-1', plan: 'cloud', at: out.body.preview.at });
  assert.deepEqual([out.status, out.body.ok, row(env).plan], [200, true, 'cloud']);
  put(env, 'own', { id: 'site-9', account_id: 'acct-9' });
  assert.equal((await call(env, s, { site: 'site-9', plan: 'managed', preview: true })).status, 404);
  put(env, 'own', { id: 'site-2', repo: 'bob/oak', origin: 'https://bob.example' });
  out = await call(env, s, { site: 'site-2', plan: 'managed', preview: true });
  assert.deepEqual([out.status, out.body.code], [403, 'not_yours']);
});
