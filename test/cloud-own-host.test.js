/**
 * Bring your own host, the service's first piece (OWN_HOST_MOVE, worker/own-host.js, migration 0035).
 *
 *   · Off (production): a copy that carries `plan` and `host`, even ones that make no sense, gets exactly the
 *     answer a copy without them gets, and nothing more is written; `/cloud/checkout` does not read `plan=`;
 *     Stripe's notice marks no move; `/cloud/me` has no new field.
 *   · On: a copy keeps the plan and host chosen in the wizard and is still made on Kiln Cloud + hosting. A plan
 *     or host that makes no sense is refused before anything is made.
 *   · On: `/cloud/checkout?plan=cloud` sells the Kiln Cloud price for a site we keep whose host publishes from
 *     GitHub, monthly or yearly, and refuses every other site and plan.
 *   · On: a site we keep, paid at the Kiln Cloud price, gets `plan = 'cloud'` as today and `move_state =
 *     'waiting'`; its hosting is not touched, and the operator's note names its host.
 *
 * The real handlers run over a SQLite-backed D1 stand-in with GitHub and Stripe stand-ins. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { ownHostPick, publishesFromGitHub, OWN_HOSTS, GITHUB_HOSTS, checkoutPlan, moveWaitingLine } from '../worker/own-host.js';
import { ownHostMoveOn } from '../worker/engage.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

import { MOVE_SAID } from '../worker/own-move.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const SECRET = 'a-long-random-text-shared-with-the-runner';
const JWT = /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const JOBS = '/repos/kiln-sites/kiln-converter/actions/workflows/convert.yml/dispatches';
const ADA = 'ada-google';
const API = 'https://api.stripe.com/v1';

/** GitHub, as far as starting an empty site and its copying job needs it (as in cloud-set-up-auto.test.js). */
function fakeHub() {
  const hub = { repos: new Map(), made: [], jobs: [], other: [], n: 0, kept: ['index.html'] };   // kept: the files of every site we keep, null for a GitHub that does not answer
  hub.handler = async (url, init) => {
    const u = new URL(url);
    if (u.hostname === 'api.stripe.com' && u.pathname === '/v1/checkout/sessions') return jsonRes({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
    if (u.hostname !== 'api.github.com') { hub.other.push(url); return jsonRes({}, 500); }
    const p = u.pathname, m = init.method, auth = (init.headers && init.headers.Authorization) || '';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if ((p === '/orgs/kiln-sites/installation' && m === 'GET') || (p === '/app/installations/77/access_tokens' && m === 'POST')) {
      if (!JWT.test(auth)) return jsonRes({ message: 'A JSON web token could not be decoded' }, 401);
      return m === 'GET' ? jsonRes({ id: 77 }) : jsonRes({ token: 'keep-token' }, 201);
    }
    if (auth !== 'Bearer keep-token') return jsonRes({ message: 'Bad credentials' }, 401);
    if (p === '/orgs/kiln-sites/repos' && m === 'POST') {
      hub.made.push(`kiln-sites/${body.name}`);
      hub.repos.set(`kiln-sites/${body.name}`, new Map());
      return jsonRes({ full_name: `kiln-sites/${body.name}`, name: body.name, private: body.private === true, default_branch: 'main' }, 201);
    }
    const at = p.match(/^\/repos\/kiln-sites\/site-[^/]+(\/git\/(?:ref|trees)\/.+)?$/);
    if (at && m === 'GET') return !hub.kept ? jsonRes({}, 502) : !at[1] ? jsonRes({ default_branch: 'main' }) : at[1].startsWith('/git/ref/') ? jsonRes({ object: { sha: 'h1' } }) : jsonRes({ truncated: false, tree: hub.kept.map(path => ({ type: 'blob', path, sha: 's1', size: 10, mode: '100644' })) });
    if (p === JOBS && m === 'POST') { hub.jobs.push(body); return new Response(null, { status: 204 }); }
    const hit = p.match(/^\/repos\/(kiln-sites\/[^/]+)\/contents\/(.+)$/);
    const files = hit && hub.repos.get(hit[1]);
    if (files && m === 'GET') { const f = files.get(hit[2]); return f ? jsonRes({ path: hit[2], sha: f }) : jsonRes({ message: 'Not Found' }, 404); }
    if (files && m === 'PUT') { const had = files.get(hit[2]); files.set(hit[2], `sha-${++hub.n}`); return jsonRes({ content: { path: hit[2] } }, had ? 200 : 201); }
    hub.other.push(`${m} ${p}`);
    return jsonRes({ message: 'Not Found' }, 404);
  };
  return hub;
}

/** A service that copies sites in and sells both plans by the month and the year. `on`: OWN_HOST_MOVE. */
function world(on, extra = {}) {
  const hub = fakeHub(), notes = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_DASHBOARD: 'https://app.example', KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '4242', KEEP_APP_KEY: PEM,
    HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: SECRET,
    CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on', SET_UP_FOR_ME: 'on', SET_UP_AUTOMATIC: 'on', OPERATOR_NAME: 'Ada Example', OWNER_ALERTS: 'on',
    CUSTOMER_MAIL_FROM: 'hello@kilncms.com',
    STRIPE_PRICE_MANAGED: 'price_managed', STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_year', STRIPE_PRICE_CLOUD_YEARLY: 'price_cloud_year',
    NOTIFY: { send: async (m) => { if (!(m && m.subject)) notes.push(String(m.raw)); return { messageId: '<1@kilncms.com>' }; } }, NOTIFY_TO: 'ops@example.com',
    ...(on ? { OWN_HOST_MOVE: 'on' } : {}),
    ...extra,
  });
  kv.map.set(`csess:${ADA}`, JSON.stringify({ account_id: 'acct-1', login: null, uid: null, gh: null, google: { sub: 'g-ada', email: 'ada@example.com', name: 'Ada' } }));
  return { hub, env, kv, notes };
}

const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};
const call = (w, method, pathname, body, token = ADA) => hushed(() => withFetch(w.hub.handler, async (calls) => {
  const res = await worker.fetch(new Request(`https://worker.example${pathname}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined,
  }), w.env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json, calls };
}));
const bring = (w, body) => call(w, 'POST', '/cloud/sites/bring', body);
const setUp = (w, body) => call(w, 'POST', '/cloud/account/set-up', body);
const checkout = (w, query) => call(w, 'GET', `/cloud/checkout?${query}`, undefined, 'tok');
const me = (w, token = ADA) => call(w, 'GET', '/cloud/me', undefined, token);
const row = (env, id) => ({ ...env.kiln_cloud.db.prepare('SELECT plan, kept, chosen_plan, own_host, move_state FROM sites WHERE id = ?').get(id) });
const count = (env) => env.kiln_cloud.db.prepare('SELECT COUNT(*) n FROM sites').get().n;
const sold = (calls) => Object.fromEntries(new URLSearchParams(calls.find(c => c.url === `${API}/checkout/sessions`).body));
/** An answer with what differs between two fresh services taken out: the new site's id, its repository and the clock. */
const same = (out) => {
  let t = out.text;
  const s = out.json && out.json.site;
  for (const v of [s?.id, s?.repo, s?.name, s?.origin].filter(Boolean)) t = t.split(v).join('<x>');
  return `${out.status} ${t.replace(/\d{12,}/g, '<t>')}`;
};

/** A site we keep (as a copy is made), with the host chosen for it. */
function keptSite(env, { id = 'site-1', host = 'netlify', plan = 'managed', status = 'trialing' } = {}) {
  addSite(env, { id, plan, status, kept: 1, repo: `kiln-sites/${id}`, origin: `https://${id}.kiln-sites.workers.dev` });
  if (host !== undefined) env.kiln_cloud.exec('UPDATE sites SET own_host = ?, chosen_plan = ? WHERE id = ?', host, host ? 'cloud' : null, id);
  env.KILN.map.set(`itok:kiln-sites/${id}`, 'keep-token');
}

let seq = 0;
/** One signed Stripe notice: the site's subscription is active, paid by `price`. */
async function paid(w, siteId, price, type = 'customer.subscription.created') {
  const now = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    id: `evt_own_${++seq}`, object: 'event', type, created: now,
    data: { object: {
      id: `sub_${siteId}`, object: 'subscription', customer: 'cus_1', status: 'active', cancel_at_period_end: false, cancel_at: null, ended_at: null, created: now,
      metadata: { site_id: siteId }, items: { data: [{ current_period_end: now + 30 * 86400, price: { id: price } }] },
    } },
  });
  const header = `t=${now},v1=${createHmac('sha256', 'whsec').update(`${now}.${body}`).digest('hex')}`;
  return hushed(() => withFetch(w.hub.handler, async () => (await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), w.env)).status));
}
/** The signed notice of a finished payment page, for `plan`; `trial`: a card taken in the free days, nothing due today. */
async function checkoutDone(w, siteId, plan, { trial = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: `evt_co_${++seq}`, object: 'event', type: 'checkout.session.completed', created: now, data: { object: {
    id: `cs_${siteId}`, object: 'checkout.session', mode: 'subscription', subscription: `sub_${siteId}`, customer: 'cus_1', client_reference_id: siteId,
    payment_status: trial ? 'no_payment_required' : 'paid', amount_total: trial ? 0 : 1499, metadata: { site_id: siteId, plan, ...(trial ? { charges_on: String(Date.now() + 3 * 86400e3) } : {}) },
  } } });
  const header = `t=${now},v1=${createHmac('sha256', 'whsec').update(`${now}.${body}`).digest('hex')}`;
  return hushed(() => withFetch(w.hub.handler, async () => (await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), w.env)).status));
}
const decoded = (raw) => raw.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

test('the words and the lists: six hosts, five publish from GitHub, a plan with no host or a host with no plan is refused', () => {
  assert.deepEqual([...OWN_HOSTS], ['netlify', 'cloudflare_pages', 'vercel', 'github_pages', 'other_github', 'plain']);
  assert.deepEqual([...GITHUB_HOSTS], ['netlify', 'cloudflare_pages', 'vercel', 'github_pages', 'other_github']);
  for (const h of GITHUB_HOSTS) assert.equal(publishesFromGitHub(h), true, h);
  for (const h of ['plain', null, undefined, '', 'godaddy', 'NETLIFY']) assert.equal(publishesFromGitHub(h), false, String(h));
  assert.deepEqual(ownHostPick({}), { pick: null });
  assert.deepEqual(ownHostPick(null), { pick: null });
  assert.deepEqual(ownHostPick({ address: 'x' }), { pick: null });
  assert.deepEqual(ownHostPick({ plan: 'cloud', host: 'vercel' }), { pick: { chosen_plan: 'cloud', own_host: 'vercel' } });
  assert.deepEqual(ownHostPick({ plan: 'cloud', host: 'plain' }), { pick: { chosen_plan: 'cloud', own_host: 'plain' } });
  assert.deepEqual(ownHostPick({ plan: 'hosting' }), { pick: { chosen_plan: 'hosting', own_host: null } });
  assert.deepEqual(ownHostPick({ plan: 'managed', host: 'netlify' }), { pick: { chosen_plan: 'hosting', own_host: null } });
  for (const [body, code] of [[{ plan: 'free' }, 'bad_plan'], [{ plan: 3 }, 'bad_plan'], [{ plan: 'cloud', host: 'godaddy' }, 'bad_host'], [{ plan: 'cloud', host: ['netlify'] }, 'bad_host'],
    [{ plan: 'cloud' }, 'needs_host'], [{ host: 'netlify' }, 'needs_plan'], [{ plan: 'hosting', host: 'nope' }, 'bad_host']]) {
    const out = ownHostPick(body);
    assert.equal(out.code, code, JSON.stringify(body));
    assert.doesNotMatch(out.error, /\bKiln\b(?! Cloud)|operator/, out.error);
  }
  assert.equal(checkoutPlan('cloud'), 'cloud'); assert.equal(checkoutPlan('managed'), 'managed'); assert.equal(checkoutPlan('hosting'), 'managed'); assert.equal(checkoutPlan('x'), undefined);
  assert.equal(moveWaitingLine('netlify'), 'Own host: netlify, move waiting');
  // A plain env, not world(): this test needs no database, so it runs on Node 20 too (world() needs node:sqlite).
  assert.equal(ownHostMoveOn({ kiln_cloud: {}, OWN_HOST_MOVE: 'on' }), true);
  assert.equal(ownHostMoveOn({ kiln_cloud: {}, OWN_HOST_MOVE: 'off' }), false);
  assert.equal(ownHostMoveOn({ kiln_cloud: {} }), false);
});

test('off: a copy with a plan and a host, sensible or not, answers byte for byte as one without, and keeps nothing', { skip: d1Skip }, async () => {
  for (const route of [bring, setUp]) {
    const plain = world(false), chose = world(false), nonsense = world(false);
    const a = await route(plain, { address: 'example.com', mine: true });
    const b = await route(chose, { address: 'example.com', mine: true, plan: 'cloud', host: 'netlify' });
    const c = await route(nonsense, { address: 'example.com', mine: true, plan: 'free', host: 'godaddy' });
    assert.equal(a.status, 200, a.text);
    assert.equal(same(b), same(a), route.name);
    assert.equal(same(c), same(a), route.name);
    for (const w of [plain, chose, nonsense]) {
      assert.equal(w.hub.made.length, 1);
      const id = w.env.kiln_cloud.db.prepare('SELECT id FROM sites').get().id;
      assert.deepEqual(row(w.env, id), { plan: 'managed', kept: 1, chosen_plan: null, own_host: null, move_state: null });
    }
    assert.ok(!('chosen_plan' in (b.json.site || {})) && !('own_host' in (b.json.site || {})), 'no new field on the site');
  }
});

test('off: /cloud/me has no own_host_move and no new site field; with a chosen host on the row it is the same answer', { skip: d1Skip }, async () => {
  const w = world(false);
  keptSite(w.env);
  const before = await me(w);
  assert.equal(before.status, 200);
  assert.ok(!('own_host_move' in before.json));
  for (const s of before.json.sites) for (const k of ['chosen_plan', 'own_host', 'move_state']) assert.ok(!(k in s), k);
  w.env.kiln_cloud.exec("UPDATE sites SET own_host = 'plain', move_state = 'waiting'");
  assert.equal((await me(w)).text.replace(/\d{12,}/g, '<t>'), before.text.replace(/\d{12,}/g, '<t>'));
});

test('on: a copy keeps the plan and host chosen, is still made on Kiln Cloud + hosting, and /cloud/me says so', { skip: d1Skip }, async () => {
  const w = world(true);
  const out = await bring(w, { address: 'example.com', mine: true, plan: 'cloud', host: 'cloudflare_pages' });
  assert.equal(out.status, 200, out.text);
  const id = out.json.site.id;
  assert.deepEqual(row(w.env, id), { plan: 'managed', kept: 1, chosen_plan: 'cloud', own_host: 'cloudflare_pages', move_state: null });
  assert.equal(out.json.site.chosen_plan, 'cloud');
  assert.equal(out.json.site.own_host, 'cloudflare_pages');
  const listed = await me(w);
  assert.equal(listed.json.own_host_move, true);
  const s = listed.json.sites.find(x => x.id === id);
  assert.deepEqual([s.plan, s.chosen_plan, s.own_host, s.move_state, s.kept], ['managed', 'cloud', 'cloudflare_pages', null, true]);

  const hosting = world(true);
  const h = await setUp(hosting, { address: 'example.com', mine: true, plan: 'hosting', host: 'netlify' });
  assert.equal(h.status, 200, h.text);
  assert.deepEqual(row(hosting.env, h.json.site.id), { plan: 'managed', kept: 1, chosen_plan: 'hosting', own_host: null, move_state: null });

  // Nothing chosen: nothing kept, as before.
  const none = world(true);
  const n = await bring(none, { address: 'example.com', mine: true });
  assert.equal(n.status, 200);
  assert.deepEqual(row(none.env, n.json.site.id), { plan: 'managed', kept: 1, chosen_plan: null, own_host: null, move_state: null });
  assert.equal(n.json.site.chosen_plan, null);
});

test('on: a plan or host that makes no sense is refused with 400 before anything is made', { skip: d1Skip }, async () => {
  for (const route of [bring, setUp]) {
    for (const [body, code] of [[{ plan: 'free', host: 'netlify' }, 'bad_plan'], [{ plan: 'cloud', host: 'wix' }, 'bad_host'], [{ plan: 'cloud' }, 'needs_host'], [{ host: 'vercel' }, 'needs_plan']]) {
      const w = world(true);
      const out = await route(w, { address: 'example.com', mine: true, ...body });
      assert.equal(out.status, 400, `${route.name} ${JSON.stringify(body)}`);
      assert.equal(out.json.code, code);
      assert.equal(count(w.env), 0);
      assert.equal(w.hub.made.length, 0);
      assert.equal(w.notes.length, 0, 'no line for the operator');
    }
  }
});

test('checkout off: plan= is not read, the plan on the row is sold as today', { skip: d1Skip }, async () => {
  const w = world(false);
  keptSite(w.env);
  addSite(w.env, { id: 'site-gh', plan: 'cloud', status: 'trialing' });
  for (const [site, q, price] of [['site-1', 'plan=cloud', 'price_managed'], ['site-1', 'plan=nonsense', 'price_managed'], ['site-1', 'plan=cloud&period=year', 'price_managed_year'], ['site-gh', 'plan=managed', 'price_cloud']]) {
    const out = await checkout(w, `site=${site}&${q}`);
    assert.equal(out.status, 200, `${site} ${q} ${out.text}`);
    assert.equal(out.text, JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_1' }));
    assert.equal(sold(out.calls)['line_items[0][price]'], price, `${site} ${q}`);
  }
});

test('checkout on: Kiln Cloud for a site we keep whose host publishes from GitHub, by the month or the year; every other ask refused', { skip: d1Skip }, async () => {
  const w = world(true);
  keptSite(w.env, { id: 'site-1', host: 'netlify' });
  keptSite(w.env, { id: 'site-plain', host: 'plain' });
  keptSite(w.env, { id: 'site-none', host: null });
  addSite(w.env, { id: 'site-gh', plan: 'cloud', status: 'trialing' });
  for (const [q, price, plan] of [['plan=cloud', 'price_cloud', 'cloud'], ['plan=cloud&period=year', 'price_cloud_year', 'cloud'], ['plan=managed', 'price_managed', 'managed'], ['', 'price_managed', 'managed']]) {
    const out = await checkout(w, `site=site-1&${q}`);
    assert.equal(out.status, 200, `${q} ${out.text}`);
    const s = sold(out.calls);
    assert.equal(s['line_items[0][price]'], price, q);
    assert.equal(s['metadata[plan]'], plan, q);
    assert.equal(s['metadata[site_id]'], 'site-1');
  }
  assert.equal(row(w.env, 'site-1').plan, 'managed', 'the row is not changed by a checkout');
  for (const [site, q, code] of [['site-plain', 'plan=cloud', 'needs_github_host'], ['site-none', 'plan=cloud', 'needs_github_host'], ['site-gh', 'plan=cloud', 'plan_not_offered'],
    ['site-gh', 'plan=managed', 'plan_not_offered'], ['site-1', 'plan=free', 'bad_plan']]) {
    const out = await checkout(w, `site=${site}&${q}`);
    assert.equal(out.status, 400, `${site} ${q} ${out.text}`);
    assert.equal(out.json.code, code);
    assert.ok(!out.calls.some(c => c.url.startsWith(API)), 'Stripe is not asked');
  }
  // Pages for members only are private on our hosting alone: refused before the payment, by the month, the year, or from
  // the plan on the row. On our hosting it is sold; when GitHub does not say, nothing is sold for a guess.
  addSite(w.env, { id: 'site-again', plan: 'cloud', status: 'trialing', kept: 1, repo: 'kiln-sites/site-again', origin: 'https://again.kiln-sites.workers.dev' });
  w.kv.map.set('itok:kiln-sites/site-again', 'keep-token');
  for (const [files, status, code] of [[['index.html', 'members/index.html'], 409, 'members_area'], [null, 503, 'check_try_again']]) {
    w.hub.kept = files;
    for (const q of ['site=site-1&plan=cloud', 'site=site-1&plan=cloud&period=year', 'site=site-again']) {
      const out = await checkout(w, q);
      assert.deepEqual([out.status, out.json.code, out.json.error], [status, code, MOVE_SAID[code]], q);
      assert.ok(!out.calls.some(c => c.url.startsWith(API)), 'Stripe is not asked');
    }
    assert.equal(sold((await checkout(w, 'site=site-1&plan=managed')).calls)['line_items[0][price]'], 'price_managed');
  }
  // A site not kept, with no plan=, is sold its own plan as today.
  assert.equal(sold((await checkout(w, 'site=site-gh')).calls)['line_items[0][price]'], 'price_cloud');
});

test('the notice on: a kept site paid at the Kiln Cloud price gets plan cloud, kept 1, move waiting, hosting untouched, and the operator hears its host', { skip: d1Skip }, async () => {
  const w = world(true);
  keptSite(w.env, { id: 'site-1', host: 'vercel' });
  const at = Date.now();
  w.env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES ('site-1', 'site-1', 'https://site-1.kiln-sites.workers.dev', 'live', ?, ?)", at, at);
  const hostingBefore = { ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() };
  assert.equal(await paid(w, 'site-1', 'price_cloud'), 200);
  assert.deepEqual(row(w.env, 'site-1'), { plan: 'cloud', kept: 1, chosen_plan: 'cloud', own_host: 'vercel', move_state: 'waiting' });
  assert.deepEqual({ ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() }, hostingBefore);
  assert.ok(!w.hub.other.some(u => /cloudflare/.test(u)), 'nothing asked of the host');
  const said = w.notes.map(decoded).join('\n');
  assert.match(said, /Own host: vercel, move waiting/);
  // A second notice (a renewal) leaves the move where it is.
  w.env.kiln_cloud.exec("UPDATE sites SET move_state = 'waiting'");
  assert.equal(await paid(w, 'site-1', 'price_cloud', 'customer.subscription.updated'), 200);
  assert.equal(row(w.env, 'site-1').move_state, 'waiting');
  const listed = await me(w);
  assert.equal(listed.json.sites.find(s => s.id === 'site-1').move_state, 'waiting');
});

test('the notice on: no move for a kept site paid at the hosting price, nor for a site we do not keep', { skip: d1Skip }, async () => {
  const w = world(true);
  keptSite(w.env, { id: 'site-1', host: 'netlify' });
  addSite(w.env, { id: 'site-gh', plan: 'cloud', status: 'trialing' });
  assert.equal(await paid(w, 'site-1', 'price_managed'), 200);
  assert.equal(await paid(w, 'site-gh', 'price_cloud'), 200);
  assert.deepEqual(row(w.env, 'site-1'), { plan: 'managed', kept: 1, chosen_plan: 'hosting', own_host: 'netlify', move_state: null }, 'they chose hosting by paying for it');
  assert.deepEqual([row(w.env, 'site-gh').move_state, row(w.env, 'site-gh').chosen_plan], [null, null]);
  assert.doesNotMatch(w.notes.map(decoded).join('\n'), /Own host/);
});

test('a site chosen for Kiln Cloud and paid at the hosting price: chosen hosting in the statement that records the payment, whichever notice comes first, also with a card in the free days', { skip: d1Skip }, async () => {
  const seen = (w) => { const db = w.env.kiln_cloud, real = db.prepare, all = []; db.prepare = (sql) => { all.push(sql); return real(sql); }; return all; };
  for (const [name, notice] of [['subscription', (w) => paid(w, 'site-1', 'price_managed')], ['checkout', (w) => checkoutDone(w, 'site-1', 'managed')], ['card', (w) => checkoutDone(w, 'site-1', 'managed', { trial: true })]]) {
    const w = world(true);
    keptSite(w.env, { id: 'site-1', host: 'netlify' });
    const sql = seen(w);
    assert.equal(await notice(w), 200, name);
    assert.deepEqual(row(w.env, 'site-1'), { plan: 'managed', kept: 1, chosen_plan: 'hosting', own_host: 'netlify', move_state: null }, name);
    const wrote = sql.filter(q => /^UPDATE sites SET/.test(q) && q.includes('chosen_plan = CASE'));
    assert.ok(wrote.length && wrote.every(q => /stripe_subscription_id = \?/.test(q)), `${name}: one statement`);
    assert.equal((await me(w)).json.sites.find(s => s.id === 'site-1').chosen_plan, 'hosting');
  }
  // Nothing chosen stays nothing chosen; the Kiln Cloud price leaves the choice; a site we do not keep, and the switch off, are not touched.
  const w = world(true), off = world(false);
  keptSite(w.env, { id: 'site-none', host: null });
  keptSite(w.env, { id: 'site-cloud', host: 'netlify' });
  addSite(w.env, { id: 'site-moved', plan: 'cloud', status: 'active' });
  w.env.kiln_cloud.exec("UPDATE sites SET chosen_plan = 'cloud', own_host = 'netlify', move_state = 'done' WHERE id = 'site-moved'");
  keptSite(off.env, { id: 'site-1', host: 'netlify' });
  await paid(w, 'site-none', 'price_managed'); await checkoutDone(w, 'site-cloud', 'cloud'); await paid(w, 'site-moved', 'price_managed'); await paid(off, 'site-1', 'price_managed');
  assert.deepEqual([row(w.env, 'site-none'), row(w.env, 'site-cloud'), row(w.env, 'site-moved'), row(off.env, 'site-1')].map(r => r.chosen_plan), [null, 'cloud', 'cloud', 'cloud']);
});

test('switched from hosting down to Kiln Cloud later: the choice is Kiln Cloud again with the move waiting, so the dashboard names the host', { skip: d1Skip }, async () => {
  const w = world(true);
  keptSite(w.env, { id: 'site-1', host: 'netlify' });
  await paid(w, 'site-1', 'price_managed');
  await paid(w, 'site-1', 'price_cloud', 'customer.subscription.updated');
  assert.deepEqual(row(w.env, 'site-1'), { plan: 'cloud', kept: 1, chosen_plan: 'cloud', own_host: 'netlify', move_state: 'waiting' });
});

test('a payment is recorded on a database migration 0035 has not reached, with the switch on', { skip: d1Skip }, async () => {
  const w = world(true);
  keptSite(w.env, { id: 'site-1', host: undefined });
  for (const c of ['chosen_plan', 'own_host', 'move_state']) w.env.kiln_cloud.exec(`ALTER TABLE sites DROP COLUMN ${c}`);
  assert.equal(await paid(w, 'site-1', 'price_managed'), 200);
  assert.equal(w.env.kiln_cloud.row("SELECT status FROM sites WHERE id = 'site-1'").status, 'active');
});

test('the notice off: a kept site paid at the Kiln Cloud price is written as today (plan cloud) with no move and no new line', { skip: d1Skip }, async () => {
  const off = world(false), plainOff = world(false);
  keptSite(off.env, { id: 'site-1', host: 'netlify' });
  keptSite(plainOff.env, { id: 'site-1', host: undefined });
  assert.equal(await paid(off, 'site-1', 'price_cloud'), 200);
  assert.equal(await paid(plainOff, 'site-1', 'price_cloud'), 200);
  assert.deepEqual(row(off.env, 'site-1'), { plan: 'cloud', kept: 1, chosen_plan: 'cloud', own_host: 'netlify', move_state: null });
  const strip = (notes) => notes.map(decoded).map(n => n.replace(/^(Date|Message-ID|Content-Type|MIME-Version|Subject): .*$/gm, '').replace(/boundary="?[^"\s]+"?/g, '').replace(/\d{12,}|\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<t>'));
  assert.deepEqual(strip(off.notes), strip(plainOff.notes), 'the operator hears the same as for a site with no host on its row');
  assert.doesNotMatch(off.notes.map(decoded).join('\n'), /Own host/);
});
