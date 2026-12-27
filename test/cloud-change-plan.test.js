/**
 * Change plan (POST /cloud/sites/plan; worker/own-moved.js previewPlan and switchPlan, worker/billing.js
 * stripePreviewChange and stripeChangePrice): every state a paid site can be in, each way between Kiln Cloud and Kiln
 * Cloud + hosting, what Stripe is asked for and when, and what becomes of the site when either half fails.
 *
 * Over a SQLite-backed D1 stand-in and a Stripe stand-in that keeps one subscription for each id, counts what it charged,
 * and treats an Idempotency-Key as Stripe's docs say: the first answer is saved and sent again, and while the first request
 * still runs the second is told 409. Nothing is sent anywhere.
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
import { otherDay, fakeKV, withFetch, jsonRes } from './worker-harness.js';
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
function stripe({ pending = null, price = 'price_cloud', status = 'active', ending = false, currency = 'usd', post = null, preview = null, down = false, pages = {}, trialEnd = null, start = START, end = END, files = ['index.html'], slow = 0, over = {} } = {}) {
  const s = { price, charged: [], credited: [], calls: [], saved: new Map(), running: new Set(), gets: 0, invoice: null };
  const sub = () => ({ id: 'sub_site-1', status, currency, cancel_at_period_end: ending, trial_end: trialEnd ? trialEnd / 1000 : null, metadata: { site_id: 'site-1' }, customer: 'cus_1',
    items: { data: [{ id: 'si_1', price: { id: s.price }, current_period_start: start / 1000, current_period_end: end / 1000 }] }, ...over });
  const answer = (status, body, more = {}) => new Response(body, { status, headers: { 'Content-Type': 'application/json', ...more } });
  const split = (to, at) => { const left = (end / 1000 - at) / ((end - start) / 1000); return [-Math.round(CENTS[s.price] * left), Math.round(CENTS[to] * left)]; };
  s.sub = sub;
  s.handler = async (url, init = {}) => {
    const u = new URL(String(url)), m = init.method || 'GET', body = init.body && typeof init.body === 'string' ? new URLSearchParams(init.body) : init.body instanceof URLSearchParams ? init.body : null;
    if (u.hostname === 'api.github.com') {
      if (!files) return jsonRes({ message: 'Server Error' }, 500);
      if (/\/git\/ref\//.test(u.pathname)) return jsonRes({ object: { sha: 'h1' } });
      if (/\/git\/trees\//.test(u.pathname)) return jsonRes({ tree: files.map(path => ({ type: 'blob', path, sha: 's1', size: 10, mode: '100644' })), truncated: false });
      return jsonRes({ default_branch: 'main' });
    }
    if (u.hostname !== 'api.stripe.com') {
      if (pages[u.href] !== undefined) return new Response(pages[u.href], { status: 200, headers: { 'Content-Type': 'text/html' } });
      if (u.hostname.endsWith('.example')) return new Response('nothing', { status: 404 });
      return jsonRes({ success: true, result: {} });
    }
    s.calls.push({ m, path: u.pathname, body: body ? Object.fromEntries(body) : null, key: new Headers(init.headers || {}).get('Idempotency-Key') });
    if (down) throw new Error('unreachable');
    if (u.pathname === '/v1/invoiceitems') return pending ? jsonRes(pending(u)) : jsonRes({ data: [], has_more: false });
    if (m === 'GET') { s.gets++; return jsonRes({ ...sub(), ...(u.searchParams.getAll('expand[]').includes('latest_invoice') ? { latest_invoice: s.invoice } : {}) }); }
    if (u.pathname === '/v1/invoices/create_preview') {
      if (preview) return preview();
      const [credit, debit] = split(body.get('subscription_details[items][0][price]'), Number(body.get('subscription_details[proration_date]')));
      const line = (amount, proration) => ({ amount, taxes: [], parent: { type: 'subscription_item_details', subscription_item_details: { proration } } });
      const lines = [line(credit, true), line(debit, true)], to = CENTS[body.get('subscription_details[items][0][price]')];
      if (body.get('subscription_details[proration_behavior]') === 'create_prorations') lines.push(line(to, false));
      return jsonRes({ currency, amount_due: Math.max(0, lines.reduce((n, l) => n + l.amount, 0)), lines: { data: lines, has_more: false } });
    }
    const key = new Headers(init.headers || {}).get('Idempotency-Key');
    if (key && s.running.has(key)) return jsonRes({ error: { type: 'invalid_request_error', code: 'idempotency_key_in_use' } }, 409);
    if (key && s.saved.has(key)) { const [status, text] = s.saved.get(key); return answer(status, text, { 'Idempotent-Replayed': 'true' }); }
    if (key) s.running.add(key);
    try {
      if (slow) await new Promise(r => setTimeout(r, slow));
      const res = await change(body), text = await res.text();
      if (key) s.saved.set(key, [res.status, text]);
      return answer(res.status, text);
    } finally { s.running.delete(key); }
  };
  const change = async (body) => {
    if (post) { const out = await post(s, body); if (out) return out; }
    const to = body.get('items[0][price]');
    if (status !== 'trialing') {
      const [credit, debit] = split(to, Number(body.get('proration_date')) || T0 / 1000);
      const now = body.get('proration_behavior') === 'always_invoice';
      (now ? s.charged : s.credited).push(credit + debit);
      if (now) s.invoice = { id: `in_${s.charged.length}`, status: 'paid', billing_reason: 'subscription_update', created: (Number(body.get('proration_date')) || T0 / 1000) + 5, amount_paid: currency === 'usd' && credit + debit < 50 ? 0 : credit + debit, currency };
    }
    s.price = to;
    return jsonRes(sub());
  };
  s.changes = () => s.calls.filter(c => c.m === 'POST' && c.path.startsWith('/v1/subscriptions/'));
  return s;
}
const token = async () => 'ghs_app';
const ask = (env, s, o) => hushed(() => withFetch(s.handler, () => previewPlan(env, { accountId: 'acct-1', siteId: 'site-1', prices: PRICES, appToken: token, now: T0, ...o })));
const press = (env, s, o) => hushed(() => withFetch(s.handler, () => switchPlan(env, { accountId: 'acct-1', siteId: 'site-1', installationToken: token, putUp: async () => ({ status: 200, body: { ok: true } }), now: T0, at: T0, ...o })));
const TAGS = '<!doctype html><html><head><title>Oak</title></head><body><h1>Oak</h1><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js"></script></body></html>';
const oakAt = (at, repo = 'ada/oak') => ({ [`${at}/`]: TAGS, [`${at}/assets/kiln-config.js`]: `window.KILN_CONFIG = { repo: "${repo}", branch: "main" };` });
/** Stripe's signed notice of the subscription as it stands, or of `object`. */
async function notice(env, s, at, type = 'customer.subscription.updated', object = s.sub()) {
  const text = JSON.stringify({ id: `evt_${type}_${at}`, type, created: Math.floor(at / 1000), data: { object } });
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
  assert.equal(p.say, 'We charge $5.00 to your card when you press the button. That is Kiln Cloud + hosting until January 5, 2027, less what you have already paid for those days. From January 5, 2027 it is $14.99 a month, plus any tax.');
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
  assert.deepEqual(out.body.charged, { cents: 500, currency: 'usd', text: '$5.00' }, 'said again from the invoice Stripe made');
  assert.equal(s.changes()[0].body.proration_date, String(T0 / 1000));
  assert.deepEqual(up.map(x => [x.id, x.plan, x.repo]), [['site-1', 'managed', 'ada/oak']]);
  assert.deepEqual([row(env).plan, row(env).origin, row(env).move_state], ['managed', 'https://www.oak.example', null], 'its own address stays the one on record');
  // Pressed again, and Stripe's notice after it: one charge, the same plan.
  assert.equal((await press(env, s, { plan: 'managed', at: p.at })).body.code, 'same');
  assert.equal((await notice(env, s, T0 + 6 * 60e3)).status, 200);
  assert.deepEqual([row(env).plan, s.charged.length], ['managed', 1]);
});

test('up, with a credit from an earlier change still waiting: the preview says it stays, and what is charged is the same', { skip: d1Skip }, async () => {
  const item = (amount, over = {}) => ({ amount, currency: 'usd', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_site-1', subscription_item: 'si_1' } }, ...over });
  const said = async (data, more = false) => {
    const env = world(), s = stripe({ pending: (u) => { assert.deepEqual([u.searchParams.get('customer'), u.searchParams.get('pending')], ['cus_1', 'true']); return { data, has_more: more }; }, pages: oakAt('https://www.oak.example') });
    put(env, 'own');
    const r = await ask(env, s, { plan: 'managed' });
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.preview.today.cents, 500);
    return r.body.preview.say;
  };
  const credit = [item(-1499), item(500)];
  assert.match(await said(credit), /plus any tax\. Your credit of \$9\.99 from the last change stays, and comes off your next payments\.$/);
  // Another subscription of the same person, a list that is not whole, and nothing waiting: not a word.
  assert.doesNotMatch(await said(credit.map(i => ({ ...i, parent: { subscription_details: { subscription: 'sub_other' } } }))), /credit/);
  assert.doesNotMatch(await said(credit, true), /credit/);
  assert.doesNotMatch(await said([]), /credit/);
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
  assert.equal(p.say, 'Nothing is charged today. $5.00 that you have paid for the days left comes off your next payments, and is not paid back to your card. The next one is $0.00 on January 5, 2027. Once the credit is used up, it is $4.99 a month, plus any tax.');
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

test('up on the last day: a difference Stripe is too small to charge is called that, before and after', { skip: d1Skip }, async () => {
  const env = world(), day = 86400e3, s = stripe({ start: T0 - 29.1 * day, end: T0 + 0.9 * day });
  put(env, 'own');
  const p = (await ask(env, s, { plan: 'managed' })).body.preview;
  assert.equal(p.today.cents, 0);
  assert.match(p.say, /^Nothing is charged today\. \$0\.30 for Kiln Cloud \+ hosting until .+ is too little to charge by itself, so it is added to your next payment\. From .+ it is \$14\.99 a month, plus any tax\.$/);
  const out = await press(env, s, { plan: 'managed', at: p.at });
  assert.deepEqual([out.status, out.body.plan, out.body.charged], [200, 'managed', { cents: 0, currency: 'usd', text: '$0.00' }], 'the bill was read, and it took nothing');
});

test('free days with a card in: nothing is charged or credited either way, and the first payment is the new plan\'s', { skip: d1Skip }, async () => {
  for (const [shape, plan, price, words] of [['own', 'managed', 'price_cloud', '$14.99'], ['kept', 'cloud', 'price_managed', '$4.99']]) {
    const env = world(), s = stripe({ price, status: 'trialing', trialEnd: T0 + 4 * DAY });
    put(env, shape, { status: 'trialing', own_host: 'netlify' });
    const p = (await ask(env, s, { plan })).body.preview;
    assert.deepEqual([p.today.cents, p.say], [0, `Nothing is charged today. Your first payment is on December 25, 2026, and it is ${words} a month, plus any tax.`]);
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
  assert.match(p.say, /\$80\.00 that you have paid for the days left comes off your next payments, and is not paid back to your card\. The next one is \$0\.00 on October 9, 2027\. Once the credit is used up, it is \$49\.99 a year, plus any tax\.$/);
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
    const before = everything(env), out = await ask(env, s, { plan: 'managed' });
    assert.deepEqual([out.status, out.body.code, out.body.error], [503, 'billing_try_again', PLAN_SAID.billing_try_again], 'a charge with no figure is not offered');
    assert.deepEqual([s.changes(), everything(env)], [[], before]);
  }
  const env = world(), s = stripe({ price: 'price_managed', preview: () => jsonRes({ error: {} }, 500) });
  put(env, 'kept', { own_host: 'netlify' });
  const p = (await ask(env, s, { plan: 'cloud' })).body.preview;
  assert.deepEqual([p.credit, p.next, p.say], [null, null, 'Nothing is charged today. What you have already paid for the days left is a credit: it comes off your next payments, and is not paid back to your card. Once the credit is used up, it is $4.99 a month, plus any tax.']);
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
  assert.ok(both.every(o => o.status === 200 || ['same', 'not_known'].includes(o.body.code)), JSON.stringify(both));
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
  // The old price is still there, and the change may still be on its way: neither made nor not made is said.
  for (const post of [() => jsonRes({}, 500), () => { throw new Error('timeout'); }, () => jsonRes({ error: { type: 'invalid_request_error', code: 'lock_timeout' } }, 429), () => jsonRes({ error: { type: 'idempotency_error' } }, 400)]) {
    env = world(); s = stripe({ post }); put(env, 'own');
    const out = await press(env, s, { plan: 'managed', at: T0 });
    assert.deepEqual([out.status, out.body.code, row(env).plan], [503, 'not_known', 'cloud']);
  }
  // Too many requests: refused before anything was done.
  env = world(); s = stripe({ post: () => jsonRes({ error: { type: 'invalid_request_error', code: 'rate_limit' } }, 429) }); put(env, 'own');
  assert.equal((await press(env, s, { plan: 'managed', at: T0 })).body.code, 'billing_try_again');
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
  let out = await call(env, s, { site: 'site-1', to: 'cloud', preview: true });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.deepEqual([out.body.preview.to.plan, s.changes().length, row(env).plan], ['cloud', 0, 'managed']);
  assert.equal((await call(env, s, { site: 'site-1', preview: true })).body.code, 'bad_plan');
  assert.equal((await call(env, s, { site: 'site-1', plan: 'cloud', preview: true })).status, 200, 'the plan under its older name is read too');
  out = await call(env, s, { site: 'site-1', to: 'cloud', at: out.body.preview.at });
  assert.deepEqual([out.status, out.body.ok, row(env).plan], [200, true, 'cloud']);
  put(env, 'own', { id: 'site-9', account_id: 'acct-9' });
  assert.equal((await call(env, s, { site: 'site-9', plan: 'managed', preview: true })).status, 404);
  put(env, 'own', { id: 'site-2', repo: 'bob/oak', origin: 'https://bob.example' });
  out = await call(env, s, { site: 'site-2', plan: 'managed', preview: true });
  assert.deepEqual([out.status, out.body.code], [403, 'not_yours']);
  // Another site of theirs named beside it is not the one asked about, and a database that does not answer is not "no such site".
  for (const id of ['site-1', 'site-9']) {
    out = await call(env, s, { site: 'site-2', id, plan: 'managed' });
    assert.deepEqual([out.status, out.body.code, row(env, 'site-2')?.plan ?? 'cloud'], [403, 'not_yours', 'cloud'], id);
  }
});

// ─── The strict review of 21 December 2026 ──────────────────────────────────────────────────────────────────────────

test('/cloud/me says change_plan only where a preview changes nothing: with the switch on and Stripe there', { skip: d1Skip }, async () => {
  const says = async (extra, drop) => {
    const env = world(extra), s = stripe();
    if (drop) delete env[drop];
    put(env, 'own');
    const res = await hushed(() => withFetch(s.handler, () => worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok', Origin: 'https://app.example' } }), env)));
    const body = await res.json();
    return [body.own_host_move, body.change_plan];
  };
  assert.deepEqual(await says({}), [true, true]);
  assert.deepEqual(await says({ OWN_HOST_MOVE: 'off' }), [undefined, undefined]);
  assert.deepEqual(await says({}, 'STRIPE_SECRET_KEY'), [true, undefined]);
});

test('a declined card on the way up: Stripe\'s notice of that bill does not touch the site; a renewal that fails still does', { skip: d1Skip }, async () => {
  const NOW = Date.now(), env = world({ CARD_FAILED_NOTE: 'on', ACTIVITY_RECORD: 'on' });
  const s = stripe({ start: NOW - 15 * DAY, end: NOW + 15 * DAY, post: () => jsonRes({ error: { type: 'card_error', code: 'card_declined' } }, 402) });
  put(env, 'own');
  const before = everything(env);
  assert.equal((await press(env, s, { plan: 'managed', at: NOW, now: NOW })).body.code, 'charge_failed');
  const bill = (billing_reason) => ({ id: 'in_9', billing_reason, status: 'open', parent: { subscription_details: { subscription: 'sub_site-1', metadata: { site_id: 'site-1' } } } });
  const told = env.sent.length;
  assert.equal((await notice(env, s, NOW + 1000, 'invoice.payment_failed', bill('subscription_update'))).status, 200);
  assert.deepEqual([everything(env), env.sent.length], [before, told], 'still active, nobody is written to');
  assert.equal((await ask(env, s, { plan: 'managed', now: NOW + 60e3 })).status, 200, 'and the change can be tried again');
  await notice(env, s, NOW + 2000, 'invoice.payment_failed', bill('subscription_cycle'));
  assert.equal(row(env).status, 'past_due');
});

test('a press from before a later change is answered by Stripe from memory: what stands at Stripe counts, and the person sees new figures', { skip: d1Skip }, async () => {
  // Up, down, and the first press once more: hosting is not had at the Kiln Cloud price.
  let env = world(), s = stripe({ pages: oakAt('https://www.oak.example') });
  put(env, 'own');
  assert.equal((await press(env, s, { plan: 'managed', at: T0 })).status, 200);
  assert.equal((await press(env, s, { plan: 'cloud', at: T0 + 60e3, now: T0 + 60e3 })).status, 200);
  let out = await press(env, s, { plan: 'managed', at: T0, now: T0 + 5 * 60e3 });
  assert.deepEqual([out.status, out.body.code, row(env).plan, s.price, s.charged.length], [409, 'look_again', 'cloud', 'price_cloud', 1]);
  out = await press(env, s, { plan: 'managed', at: T0 + 5 * 60e3, now: T0 + 5 * 60e3 });
  assert.deepEqual([out.status, row(env).plan, s.price, s.charged.length], [200, 'managed', 'price_managed', 2], 'new figures, and it is charged');
  // The reverse, a site we keep: not said to be on Kiln Cloud while hosting is paid.
  env = world(); s = stripe({ price: 'price_managed' });
  put(env, 'kept', { own_host: 'netlify' });
  await press(env, s, { plan: 'cloud', at: T0 });
  await press(env, s, { plan: 'managed', at: T0 + 60e3, now: T0 + 60e3 });
  out = await press(env, s, { plan: 'cloud', at: T0, now: T0 + 5 * 60e3 });
  assert.deepEqual([out.body.code, row(env).plan, row(env).move_state, s.price], ['look_again', 'managed', null, 'price_managed']);
  // A yes from memory, and Stripe away right after it: not called done.
  env = world(); s = stripe(); put(env, 'own');
  s.saved.set(`plan:sub_site-1:price_managed:${T0 / 1000}`, [200, JSON.stringify({ id: 'sub_site-1' })]);
  const real = s.handler; let gets = 0;
  s.handler = (u, i = {}) => { if (String(u).includes('api.stripe.com') && (i.method || 'GET') === 'GET' && ++gets > 1) throw new Error('away'); return real(u, i); };
  assert.deepEqual([(await press(env, s, { plan: 'managed', at: T0 })).body.code, row(env).plan], ['not_known', 'cloud']);
});

test('the same press twice at once: one charge, and the second is not told that nothing was changed', { skip: d1Skip }, async () => {
  const env = world(), s = stripe({ slow: 30 });
  put(env, 'own');
  const [a, b] = await hushed(() => withFetch(s.handler, () => Promise.all([1, 2].map(() => switchPlan(env, { accountId: 'acct-1', siteId: 'site-1', plan: 'managed', at: T0, installationToken: token, putUp: async () => ({ status: 200, body: { ok: true } }), now: T0 })))));
  assert.equal(a.status, 200);
  assert.deepEqual([b.status, b.body.code, b.body.error], [503, 'not_known', PLAN_SAID.not_known]);
  assert.deepEqual([s.charged, row(env).plan], [[500], 'managed']);
  assert.ok(!env.sent.some(m => /no answer from Stripe/.test(m.raw)), 'the operator has nothing to look into');
});

test('nobody is charged an amount they were not shown: up without the moment of a preview looks again; in the free days, and down, nothing is charged and it goes through', { skip: d1Skip }, async () => {
  const env = world(), s = stripe();
  put(env, 'own');
  for (const at of [null, undefined]) {
    const out = await press(env, s, { plan: 'managed', at });
    assert.deepEqual([out.status, out.body.code, s.changes(), row(env).plan], [409, 'look_again', [], 'cloud']);
  }
  const env2 = world(), s2 = stripe({ status: 'trialing', trialEnd: T0 + 4 * DAY });
  put(env2, 'own', { status: 'trialing' });
  assert.deepEqual([(await press(env2, s2, { plan: 'managed', at: null })).status, s2.charged], [200, []]);
  const env3 = world(), s3 = stripe({ price: 'price_managed' });
  put(env3, 'kept', { own_host: 'netlify' });
  assert.deepEqual([(await press(env3, s3, { plan: 'cloud', at: null })).status, s3.charged], [200, []]);
});

test('a declined card that was put right: the same press gets the saved decline from Stripe, so new figures are asked for, and they go through', { skip: d1Skip }, async () => {
  let good = false;
  const env = world(), s = stripe({ post: () => (good ? null : jsonRes({ error: { type: 'card_error', code: 'card_declined', decline_code: 'generic_decline' } }, 402)) });
  put(env, 'own');
  const out = await press(env, s, { plan: 'managed', at: T0 });
  assert.deepEqual([out.status, out.body.code, out.body.error], [402, 'charge_failed', PLAN_SAID.charge_failed]);
  assert.match(PLAN_SAID.charge_failed, /Manage billing.+Overview.+Change payment method.+Save/);
  good = true;
  const again = await press(env, s, { plan: 'managed', at: T0, now: T0 + 60e3 });
  assert.deepEqual([again.status, again.body.code, s.charged, row(env).plan], [409, 'look_again', [], 'cloud'], 'not called declined: nothing was tried');
  const p = (await ask(env, s, { plan: 'managed', now: T0 + 60e3 })).body.preview;
  assert.notEqual(p.at, T0);
  assert.equal((await press(env, s, { plan: 'managed', at: p.at, now: T0 + 70e3 })).status, 200);
  assert.deepEqual([s.charged, row(env).plan], [[p.today.cents], 'managed']);
});

test('somebody who pays in another currency than our prices is told so before the press', { skip: d1Skip }, async () => {
  for (const [presentment_details, said] of [[{ presentment_currency: 'eur' }, 'We charge $5.00 to your card when you press the button, in EUR at the exchange rate of the day. That is'], [{ presentment_currency: 'usd' }, 'We charge $5.00 to your card when you press the button. That is'], [null, 'We charge $5.00 to your card when you press the button. That is']]) {
    const env = world(), s = stripe({ over: { presentment_details } });
    put(env, 'own');
    assert.ok((await ask(env, s, { plan: 'managed' })).body.preview.say.startsWith(said), said);
  }
});

test('a card the bank wants confirmed: said as that, and not as a card to check', { skip: d1Skip }, async () => {
  // The first is what Stripe's sandbox answers for a card that needs the bank, with no decline_code.
  for (const error of [{ type: 'card_error', code: 'subscription_payment_intent_requires_action' }, { type: 'card_error', code: 'card_declined', decline_code: 'authentication_required' }]) {
    const env = world(), s = stripe({ post: () => jsonRes({ error }, 402) });
    put(env, 'own');
    const out = await press(env, s, { plan: 'managed' });
    assert.deepEqual([out.status, out.body.code, out.body.error, row(env).plan], [402, 'needs_bank', PLAN_SAID.needs_bank, 'cloud']);
  }
});

test('a site that moved and comes back keeps the address it had with us: in the preview, in the answer, and in the check that it is free', { skip: d1Skip }, async () => {
  const env = world(), s = stripe(), had = 'https://robin-bakes-site1.kiln-sites.workers.dev';
  put(env, 'own', { move_state: 'done', own_host: 'netlify', repo: 'ada/my-new-site', hosting: 'moved' });
  env.kiln_cloud.exec("UPDATE hosting SET name = 'robin-bakes-site1', url = ?", had);
  assert.match((await ask(env, s, { plan: 'managed' })).body.preview.changes[0], /^We put ada\/my-new-site up on our hosting, at robin-bakes-site1\.kiln-sites\.workers\.dev\./);
  addSite(env, { id: 'other', account_id: 'acct-1', repo: 'ada/other', origin: had, plan: 'cloud', status: 'active' });
  assert.equal((await ask(env, s, { plan: 'managed' })).body.code, 'address_taken');
  env.kiln_cloud.exec("DELETE FROM sites WHERE id = 'other'");
  assert.deepEqual((await press(env, s, { plan: 'managed' })).body.hosting, { up: true, address: had });
  assert.equal(host(env).url, had);
});

test('a site with pages for its members does not leave our hosting: refused in the preview and in the change, before Stripe is asked; not known is not no', { skip: d1Skip }, async () => {
  const pages = oakAt('https://www.oak.example'), over = { kept: { own_host: 'netlify' }, hosted: { origin: 'https://www.oak.example' } };
  for (const shape of ['kept', 'hosted']) {
    for (const [files, appToken, status, code, words] of [[['index.html', 'members/index.html'], token, 409, 'members_area', MOVE_SAID.members_area], [null, token, 503, 'check_try_again', PLAN_SAID.check_try_again],
      [['index.html'], async () => null, ...(shape === 'kept' ? [503, 'check_try_again', PLAN_SAID.check_try_again] : [409, 'no_access', hostingSentence('no_access')])]]) {
      const env = world(), s = stripe({ price: 'price_managed', pages, files });
      put(env, shape, over[shape]);
      const before = everything(env);
      for (const out of [await ask(env, s, { plan: 'cloud', appToken }), await press(env, s, { plan: 'cloud', installationToken: appToken })]) assert.deepEqual([out.status, out.body.code, out.body.error], [status, code, words], shape);
      assert.deepEqual([s.calls, everything(env)], [[], before]);
    }
    // A file that only looks like it is no members area, and up is never held up by one.
    const env = world(), s = stripe({ price: 'price_managed', pages, files: ['index.html', 'members.html', 'blog/members/index.html'] });
    put(env, shape, over[shape]);
    assert.equal((await ask(env, s, { plan: 'cloud' })).status, 200);
  }
  const env = world(), s = stripe({ files: ['index.html', 'members/index.html'] });
  put(env, 'own');
  assert.equal((await ask(env, s, { plan: 'managed' })).status, 200);
});

test('the 21 days are given once: up and straight down again goes on from where the wait stopped, and a day on our hosting gives one back', { skip: d1Skip }, async () => {
  const run = (env, s, now) => hushed(() => withFetch(s.handler, () => unfinishedMoves(env, { hasAccess: siteHasAccess, now })));
  const env = world(), s = stripe({ price: 'price_managed', start: T0 - DAY, end: T0 + 400 * DAY });
  put(env, 'kept', { own_host: 'netlify' });
  env.kiln_cloud.exec("UPDATE accounts SET email = 'ada@oak.example'");
  let now = T0;
  const down = async () => {
    const p = (await ask(env, s, { plan: 'cloud', now })).body.preview;
    assert.equal((await press(env, s, { plan: 'cloud', at: p.at, now })).status, 200);
    await notice(env, s, now + 1000);
    return p.changes[1];
  };
  const up = async () => { assert.equal((await press(env, s, { plan: 'managed', at: now, now })).status, 200); };
  assert.match(await down(), /for 21 days while you do that\./);
  let live = 0;
  for (let d = 0; d < 120; d++) {
    now = T0 + d * DAY + 3600e3;
    await run(env, s, now);
    if (host(env).state === 'live') live++;
    if (d % 20 === 19) { await up(); now += 60e3; await down(); }
  }
  assert.ok(live <= 22, `live ${live} of 120 days`);
  // Its days are used up: the dialog says so, and a new month on our hosting gives them back.
  env.kiln_cloud.exec("UPDATE hosting SET state = 'live'");
  await up(); now += 60e3;
  assert.match(await down(), /^The 21 days we keep the site up for a move were used before, so .+ stops showing it within a day, until the move is finished\./);
  await up(); now += 5 * DAY;
  // The day in it is the operator's: of these three zones, one or two are always on another day than UTC.
  const inZone = async (zone) => { env.OPERATOR_TIMEZONE = zone; return (await ask(env, s, { plan: 'cloud', now })).body.preview.changes[1]; };
  const days = [await inZone('UTC'), await inZone('Pacific/Kiritimati'), await inZone('Pacific/Pago_Pago')];
  delete env.OPERATOR_TIMEZONE;
  assert.ok(new Set(days).size > 1, days.join(' '));
  assert.match(await down(), /^The site stays up at .+ until .+, 2027 while you do that, because some of the 21 days for a move were used before\./);
  const half = { ...row(env) };
  assert.equal(Math.round((now - half.move_waiting_at) / DAY), 16, 'five days on our hosting, five days back');
  await up(); now += 40 * DAY;
  assert.match(await down(), /for 21 days while you do that\./);
  assert.deepEqual([row(env).move_waiting_at, row(env).move_notice_at, row(env).move_tried_at, row(env).move_state], [null, null, null, 'waiting']);
});

test('a site that came back and did not go up, then left again: its old copy comes down after all', { skip: d1Skip }, async () => {
  const env = world(), s = stripe({ pages: oakAt('https://www.oak.example') });
  put(env, 'own', { move_state: 'done', own_host: 'netlify', hosting: 'moved' });
  env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, repo, host_origin, started_at, updated_at, done_at) VALUES ('site-1', 'acct-1', 'done', 'ada/oak', 'https://www.oak.example', 1, 1, ?)", T0 - 2 * DAY);
  await press(env, s, { plan: 'managed', putUp: async () => ({ status: 409, body: { error: 'busy', code: 'busy' } }) });
  assert.equal(host(env).state, 'ended');
  assert.equal((await press(env, s, { plan: 'cloud', at: T0 + 60e3, now: T0 + 60e3 })).status, 200);
  assert.equal(host(env).state, 'moved');
  const job = (d) => hushed(() => withFetch(s.handler, () => afterMoves(env, { hasAccess: siteHasAccess, now: T0 + d * DAY })));
  assert.equal((await job(8)).redirected, 1);
  assert.equal((await job(38)).down, 1);
  assert.equal(host(env), null);
});

test('the operator is told what Stripe\'s notice puts right and what it does not, and it is so', { skip: d1Skip }, async () => {
  const cases = [
    ['moving', {}, 'managed', 'price_cloud', /ends the wait and puts the address back up/, (r, h) => r.move_state === null],
    ['kept', { own_host: 'netlify' }, 'cloud', 'price_managed', /own_host on the site's row is not netlify/, (r) => r.move_state === 'waiting'],
    ['own', { move_state: 'done', hosting: 'moved' }, 'managed', 'price_cloud', /writes the plan and nothing else.+set move_state to NULL .+state to 'ended'/, (r, h) => r.move_state === 'done' && h.state === 'moved'],
    ['own', {}, 'managed', 'price_cloud', /writes the plan and nothing else.+ask them to press Put it on Kiln's hosting/, (r, h) => h === null],
    ['hosted', { origin: 'https://www.oak.example' }, 'cloud', 'price_managed', /writes the plan and nothing else.+stay on our hosting for good.+move_state to 'done'/, (r, h) => r.move_state === null && h.state === 'live'],
  ];
  const words = (env) => String(env.sent.at(-1).raw).replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\s+/g, ' ');
  for (const [shape, over, plan, price, said, stands] of cases) for (const how of ['row', 'silent']) {
    const env = world(), s = stripe({ price, pages: oakAt('https://www.oak.example') });
    put(env, shape, over);
    const real = env.kiln_cloud.prepare, answers = s.handler;
    let sent = false;
    if (how === 'row') env.kiln_cloud.prepare = (sql) => { if (/^UPDATE sites SET plan/.test(sql)) throw new Error('D1_ERROR: overloaded'); return real.call(env.kiln_cloud, sql); };
    else s.handler = async (u, i = {}) => { const stripeHere = String(u).includes('api.stripe.com'); if (stripeHere && sent) throw new Error('away'); const out = await answers(u, i); if (stripeHere && i.method === 'POST') { sent = true; throw new Error('timeout'); } return out; };
    const out = await press(env, s, { plan });
    env.kiln_cloud.prepare = real; s.handler = answers;
    assert.equal(how === 'row' ? out.body.recorded : out.body.code, how === 'row' ? false : 'not_known', `${shape} ${how}`);
    assert.match(words(env), said, `${shape} ${how}`);
    if (how === 'silent') assert.match(words(env), /If it still has the old price, nothing was changed/);
    await notice(env, s, T0 + 60e3);
    assert.ok(row(env).plan === plan && stands(row(env), host(env)), `${shape} ${how}: as the email says`);
  }
});

test('every day the dialog names is the operator\'s day, as in our emails: the next payment, and how long a site we keep stays up', { skip: d1Skip }, async () => {
  const say = async (zone) => {
    const env = world({ OPERATOR_TIMEZONE: zone }), s = stripe({ price: 'price_managed' });
    put(env, 'kept');
    return (await ask(env, s, { plan: 'cloud', host: 'netlify' })).body.preview.say;
  };
  const there = otherDay(END), dated = (zone) => new Date(END).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });
  assert.ok((await say('UTC')).includes(` on ${dated('UTC')}.`));
  assert.ok((await say(there)).includes(` on ${dated(there)}.`));
  assert.notEqual(dated(there), dated('UTC'));
});
