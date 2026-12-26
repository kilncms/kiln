/**
 * A site's own facts in /cloud/me (`billing_period`, `paid_until`,
 * `last_publish`, `price`), and its recent changes
 * (GET /cloud/sites/changes?site=): the last ten commits on its branch, read
 * from GitHub when asked, with nothing kept.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip, schemaFiles } from './d1-fake.js';
import { publicChange } from '../worker/cloud.js';
import { PRICES_KEY } from '../worker/billing.js';

const DAY = 86400 * 1000;
const PRICES = { price_cloud: [499, 'month'], price_cloud_year: [4999, 'year'], price_managed: [1499, 'month'], price_managed_year: [14999, 'year'] };
/** Stripe, holding the four prices above; anything else is not found. */
const stripe = (url) => {
  const m = /^https:\/\/api\.stripe\.com\/v1\/prices\/([^/?]+)$/.exec(url);
  if (!m || !PRICES[m[1]]) return undefined;
  const [unit_amount, interval] = PRICES[m[1]];
  return Response.json({ id: m[1], object: 'price', active: true, currency: 'usd', unit_amount, recurring: { interval } });
};
const ALL_PRICES = { STRIPE_PRICE_CLOUD_YEARLY: 'price_cloud_year', STRIPE_PRICE_MANAGED: 'price_managed', STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_year' };

const meRequest = () => new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok' } });
/** The dashboard loads twice: the first load has Stripe's prices read after it answers (waitUntil), the second is answered from them. */
async function me(env) {
  for (let i = 0; i < 2; i++) { const waits = []; await worker.fetch(meRequest(), env, { waitUntil: (w) => waits.push(w) }); await Promise.all(waits); }
  const res = await worker.fetch(meRequest(), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  return { body, text: JSON.stringify(body), site: (id) => body.sites.find(s => s.id === id) };
}
const facts = (s) => { assert.equal('billing_period' in s, false, 'the period is told by `yearly` only'); return { paid_until: s.paid_until, last_publish: s.last_publish, price: s.price }; };

test('/cloud/me: a paid site by the month says when it is paid until, when it was last published, and its price', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV(), ALL_PRICES);
  const until = Date.now() + 20 * DAY, published = Date.now() - 3 * DAY;
  addSite(env, { status: 'active', stripe_subscription_id: 'sub_1', billing_period: 'month', paid_until: until, last_publish: published });
  await withFetch(stripe, async () => {
    const { site, text } = await me(env);
    assert.deepEqual(facts(site('site-1')), { paid_until: until, last_publish: published, price: { cents: 499, period: 'month' } });
    assert.equal(site('site-1').yearly, undefined);
    for (const id of ['sub_1', 'price_cloud', 'cus_']) assert.equal(text.includes(id), false, `no Stripe id (${id}) in the answer`);
  });
});

test('/cloud/me: a site on its free days has nothing paid and nothing published, and says what it would pay', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV(), ALL_PRICES);
  addSite(env, { status: 'trialing' });
  addSite(env, { id: 'site-2', repo: 'ada/shop', origin: 'https://shop.example', plan: 'managed', status: 'trialing', created_at: Date.now() - DAY });
  await withFetch(stripe, async () => {
    const { site } = await me(env);
    assert.deepEqual(facts(site('site-1')), { paid_until: null, last_publish: null, price: { cents: 499, period: 'month' } });
    assert.deepEqual(site('site-2').price, { cents: 1499, period: 'month' });
    assert.ok(site('site-1').trial_ends > Date.now(), 'the free days are told as before');
  });
});

test('/cloud/me: a cancelled site keeps the day it was paid until, and the price it would pay again', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV(), ALL_PRICES);
  const until = Date.now() - 2 * DAY;
  addSite(env, { status: 'canceled', billing_period: 'month', paid_until: until, access_until: until, last_publish: until - DAY });
  await withFetch(stripe, async () => {
    const { site } = await me(env);
    assert.deepEqual(facts(site('site-1')), { paid_until: until, last_publish: until - DAY, price: { cents: 499, period: 'month' } });
    assert.equal(site('site-1').editable, false);
  });
});

test('/cloud/me: a site paid by the year gives the year\'s price as its own figure, on both plans', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV(), ALL_PRICES);
  const until = Date.now() + 300 * DAY;
  addSite(env, { plan: 'managed', status: 'active', stripe_subscription_id: 'sub_1', billing_period: 'year', paid_until: until });
  addSite(env, { id: 'site-2', repo: 'ada/shop', origin: 'https://shop.example', plan: 'cloud', status: 'active', stripe_subscription_id: 'sub_2', billing_period: 'year', paid_until: until });
  await withFetch(stripe, async () => {
    const { site } = await me(env);
    assert.deepEqual(facts(site('site-1')), { paid_until: until, last_publish: null, price: { cents: 14999, period: 'year' } });
    assert.equal(site('site-1').yearly, true);
    assert.deepEqual(site('site-2').price, { cents: 4999, period: 'year' });
  });
  // Where the plan is not sold by the year here, a yearly site's price is not known: never the month figure in its place.
  const monthOnly = cloudEnv(fakeKV());
  addSite(monthOnly, { status: 'active', billing_period: 'year', paid_until: until });
  await withFetch(stripe, async () => assert.equal((await me(monthOnly)).site('site-1').price, null));
});

test('/cloud/me: with billing off every price is null and Stripe is not asked', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV(), { STRIPE_SECRET_KEY: undefined });
  const until = Date.now() + 9 * DAY;
  addSite(env, { status: 'active', billing_period: 'month', paid_until: until });
  await withFetch(stripe, async (calls) => {
    const { site, body } = await me(env);
    assert.equal(body.billing, false);
    assert.deepEqual(facts(site('site-1')), { paid_until: until, last_publish: null, price: null });
    assert.deepEqual(calls.filter(c => c.url.includes('stripe.com')), []);
  });
});

test('/cloud/me: the prices are read from Stripe once and kept an hour; a price Stripe does not give is null and read again sooner', { skip: d1Skip }, async () => {
  const kv = fakeKV();
  const env = cloudEnv(kv, ALL_PRICES);
  addSite(env, { status: 'active', billing_period: 'month' });
  await withFetch(stripe, async (calls) => {
    // Nothing kept yet, and no waitUntil to read it after: the answer has no price, and Stripe is not asked while it is made.
    const bare = await (await worker.fetch(meRequest(), env)).json();
    assert.equal(bare.sites[0].price, null);
    assert.equal(calls.length, 0);
    await me(env); await me(env);
    assert.equal(calls.filter(c => c.url.includes('stripe.com')).length, 4, 'four prices, read once');
    assert.equal(calls.every(c => c.method === 'GET'), true);
  });
  assert.ok(kv.map.has(PRICES_KEY));
  assert.equal(/acct|ada|site-1|club/.test(String(kv.map.get(PRICES_KEY))), false, 'the kept prices name nobody');
  // A price set to a new id is read anew.
  env.STRIPE_PRICE_CLOUD = 'price_gone';
  await withFetch(stripe, async (calls) => {
    assert.equal((await me(env)).site('site-1').price, null, 'Stripe does not have it: not known');
    assert.equal(calls.filter(c => c.url.includes('/prices/price_gone')).length, 1);
  });
  // Stripe not answering at all: the dashboard still loads, every price null.
  const down = cloudEnv(fakeKV(), ALL_PRICES);
  addSite(down, { status: 'trialing' });
  await withFetch(async (u) => (u.includes('stripe.com') ? new Response('nope', { status: 500 }) : undefined), async () => {
    assert.equal((await me(down)).site('site-1').price, null);
  });
});

test('/cloud/me: an older database without the columns still answers, each new fact null', { skip: d1Skip }, async () => {
  const at = (name) => schemaFiles().findIndex(f => f.includes(name));
  // Before migration 0016: no billing_period, no paid_until, no last_publish.
  const old = cloudEnv(fakeKV(), { ...ALL_PRICES, d1: { upTo: at('0016_') } });
  addSite(old, { status: 'active', billing_period: 'year', paid_until: 5, last_publish: 6 });
  // Between 0016 and 0020: the billing columns, but no last_publish.
  const middle = cloudEnv(fakeKV(), { ...ALL_PRICES, d1: { upTo: at('0020_') } });
  addSite(middle, { status: 'active', billing_period: 'month', paid_until: 7, last_publish: 8 });
  await withFetch(stripe, async () => {
    assert.deepEqual(facts((await me(old)).site('site-1')), { paid_until: null, last_publish: null, price: { cents: 499, period: 'month' } });
    assert.deepEqual(facts((await me(middle)).site('site-1')), { paid_until: 7, last_publish: null, price: { cents: 499, period: 'month' } });
  });
});

test('/cloud/me: another account\'s sites and facts are in no answer', { skip: d1Skip }, async () => {
  const kv = fakeKV();
  const env = cloudEnv(kv, ALL_PRICES);
  addSite(env, { status: 'active', billing_period: 'year', paid_until: 123456789, last_publish: 987654321 });
  addAccount(env, { id: 'acct-eve', github_login: 'eve' });
  kv.map.set('csess:tok-eve', JSON.stringify({ account_id: 'acct-eve', login: 'eve', gh: 'gho_eve' }));
  await withFetch(stripe, async () => {
    const res = await worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok-eve' } }), env);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text).sites, []);
    for (const t of ['123456789', '987654321', 'site-1', 'ada/club']) assert.equal(text.includes(t), false, t);
  });
});

// ─── GET /cloud/sites/changes ────────────────────────────────────────────────

const commit = (i, name, more = {}) => ({
  sha: `c${i}`, html_url: `https://github.com/ada/club/commit/c${i}`,
  commit: { author: { name, email: `${i}@example.com`, date: new Date(Date.UTC(2026, 10, 30 - i)).toISOString() }, committer: { name: 'GitHub', email: 'noreply@github.com', date: new Date(Date.UTC(2026, 10, 30 - i, 1)).toISOString() }, message: `secret message ${i}` },
  author: { login: `login${i}`, id: i }, ...more,
});
const TWELVE = Array.from({ length: 12 }, (_, i) => commit(i, i % 3 === 0 ? 'Ana (via Kiln)' : i % 3 === 1 ? 'Ben (via Kiln, scheduled)' : 'Cara Ortiz'));

function changesWorld(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, extra);
  addSite(env, { id: 'site-ada', repo: 'ada/club', status: 'active' });
  addSite(env, { id: 'kept-ada', repo: 'kiln-sites/ada-kept', origin: 'https://ada-kept.example', plan: 'managed', status: 'trialing', kept: 1 });
  addSite(env, { id: 'ended-ada', repo: 'ada/old', origin: 'https://old.example', status: 'canceled', access_until: Date.now() - DAY });
  // The app's token for each repository, as installationToken keeps it.
  for (const repo of ['ada/club', 'kiln-sites/ada-kept', 'ada/old']) kv.map.set(`itok:${repo}`, `ghs_${repo.replace(/\W/g, '_')}`);
  return { env, kv };
}
const changes = async (env, site, token = 'tok') => {
  const res = await worker.fetch(new Request(`https://worker.example/cloud/sites/changes?site=${encodeURIComponent(site)}`, { headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example' } }), env);
  return { status: res.status, json: await res.clone().json().catch(() => null), text: await res.text(), cache: res.headers.get('Cache-Control') };
};
const github = (list, status = 200) => (u) => (u.startsWith('https://api.github.com/repos/') && u.includes('/commits') ? Response.json(list, { status }) : undefined);

test('changes: the last ten commits, newest first, with when, who, whether Kiln made it and the address; nothing else of them', { skip: d1Skip }, async () => {
  const { env, kv } = changesWorld();
  const keys = [...kv.map.keys()].sort();
  const rows = JSON.stringify(env.kiln_cloud.db.prepare('SELECT * FROM sites ORDER BY id').all());
  await withFetch(github(TWELVE), async (calls) => {
    const r = await changes(env, 'site-ada');
    assert.equal(r.status, 200);
    assert.equal(r.cache, 'no-store');
    assert.equal(r.json.changes.length, 10);
    assert.deepEqual(r.json.changes.slice(0, 3), [
      { at: Date.UTC(2026, 10, 30, 1), author: 'Ana', kiln: true, who: null, did: null, url: 'https://github.com/ada/club/commit/c0' },
      { at: Date.UTC(2026, 10, 29, 1), author: 'Ben', kiln: true, who: null, did: null, url: 'https://github.com/ada/club/commit/c1' },
      { at: Date.UTC(2026, 10, 28, 1), author: 'Cara Ortiz', kiln: false, who: null, did: null, url: 'https://github.com/ada/club/commit/c2' },
    ]);
    for (const t of ['@example.com', 'secret message', 'login', 'noreply']) assert.equal(r.text.includes(t), false, t);
    // One read of the site's own repository, with the app's token for it.
    assert.deepEqual(calls.map(c => `${c.method} ${c.url}`), ['GET https://api.github.com/repos/ada/club/commits?per_page=10']);
    assert.equal(calls[0].headers.Authorization, 'Bearer ghs_ada_club');
  });
  // Nothing kept: no new key, no row changed.
  assert.deepEqual([...kv.map.keys()].sort(), keys);
  assert.equal(JSON.stringify(env.kiln_cloud.db.prepare('SELECT * FROM sites ORDER BY id').all()), rows);
});

test('changes: a site whose files Kiln keeps is read from Kiln\'s repository; a site whose plan ended is still read', { skip: d1Skip }, async () => {
  const { env } = changesWorld();
  await withFetch(github(TWELVE.slice(0, 2)), async (calls) => {
    const kept = await changes(env, 'kept-ada');
    assert.equal(kept.status, 200);
    assert.equal(kept.json.changes.length, 2);
    assert.equal(calls[0].url, 'https://api.github.com/repos/kiln-sites/ada-kept/commits?per_page=10');
    assert.equal(calls[0].headers.Authorization, 'Bearer ghs_kiln_sites_ada_kept');
    const ended = await changes(env, 'ended-ada');
    assert.equal(ended.status, 200, ended.text);
  });
});

test('changes: an empty repository has none; GitHub not answering is said so; a repository the app cannot reach asks for the app', { skip: d1Skip }, async () => {
  const { env, kv } = changesWorld();
  await withFetch(github({ message: 'Git Repository is empty.' }, 409), async () => {
    assert.deepEqual((await changes(env, 'site-ada')).json, { ok: true, changes: [] });
  });
  await withFetch(github({ message: 'Server Error' }, 500), async () => {
    const r = await changes(env, 'site-ada');
    assert.equal(r.status, 502);
    assert.equal(r.json.code, 'github');
  });
  kv.map.delete('itok:ada/club');
  await withFetch(github(TWELVE), async (calls) => {
    const r = await changes(env, 'site-ada');
    assert.equal(r.status, 409);
    assert.equal(r.json.code, 'no_access');
    assert.deepEqual(calls.filter(c => c.url.includes('/commits')), []);
  });
});

test('changes: refused to nobody signed in, and to another account in the same words whether the site is theirs or does not exist', { skip: d1Skip }, async () => {
  const { env, kv } = changesWorld();
  addAccount(env, { id: 'acct-eve', github_login: 'eve' });
  kv.map.set('csess:tok-eve', JSON.stringify({ account_id: 'acct-eve', login: 'eve', gh: 'gho_eve' }));
  await withFetch(github(TWELVE), async (calls) => {
    assert.equal((await changes(env, 'site-ada', 'nobody')).status, 401);
    const theirs = await changes(env, 'site-ada', 'tok-eve');
    const none = await changes(env, 'no-such-site', 'tok-eve');
    assert.equal(theirs.status, 404);
    assert.equal(theirs.text, none.text);
    assert.equal(theirs.text.includes('ada'), false);
    assert.deepEqual(calls, [], 'GitHub was not asked');
  });
});

test('changes: counted for each account, and refused past the count with the account in the security log', { skip: d1Skip }, async () => {
  const counted = new Map();
  const RL_LOOK = { async limit({ key }) { counted.set(key, (counted.get(key) || 0) + 1); return { success: counted.get(key) <= 10 }; } };
  const { env } = changesWorld({ RL_LOOK, SECURITY_LOG: 'on' });
  await withFetch(github(TWELVE), async () => {
    for (let i = 0; i < 10; i++) assert.equal((await changes(env, 'site-ada')).status, 200);
    const r = await changes(env, 'site-ada');
    assert.equal(r.status, 429);
    assert.equal(r.json.code, 'too_often');
  });
  assert.equal(counted.get('changes:acct-1'), 11);
  assert.equal(counted.has('look:acct-1'), false, 'a count of its own, not the looks\'');
});

test('publicChange: a commit with missing parts gives nulls, never another address', () => {
  assert.deepEqual(publicChange({}), { at: null, author: null, kiln: false, who: null, did: null, url: null });
  assert.deepEqual(publicChange({ html_url: 'https://evil.example/x', commit: { author: { name: ' (via Kiln)', date: '2026-01-01T00:00:00Z' } } }), { at: Date.UTC(2026, 0, 1), author: null, kiln: true, who: null, did: null, url: null });
});

test('publicChange: an owner\'s own save says "(via Kiln)" at the end of its message\'s first line; it counts as made through Kiln, and the message is never given out', () => {
  const by = (message, name = 'Ada Moss') => publicChange({ commit: { message, author: { name, date: '2026-01-01T00:00:00Z' } } });
  const said = { at: Date.UTC(2026, 0, 1), author: 'Ada Moss', who: null, did: null, url: null };
  for (const [yes, did] of [['Edit index.html: hero (via Kiln)', 'changed the home page'], ['Publish 3 pages together (via Kiln)\n\nabout.html\nindex.html', 'changed 3 pages'], ['New opening hours (via Kiln)\r\n\r\nmore', null], ['Scheduled publish (via Kiln, scheduled)', null]]) {
    assert.deepEqual(by(yes), { ...said, did, kiln: true }, yes);
  }
  for (const no of ['Fix the menu', 'Fix the menu\n\nEdit index.html: hero (via Kiln)', 'Revert "Edit index.html: hero (via Kiln)"', '(via Kiln) in the middle', '', undefined]) {
    assert.deepEqual(by(no), { ...said, kiln: false }, String(no));
  }
  assert.equal(by('Edit index.html', 'Ben (via Kiln)').kiln, true, 'the author\'s name still says it');
});

test('publicChange: who did it and what, for a copied site whose owner signed in by email: "us" for the copy and for getting it ready, though those commits carry the owner\'s own name, and "you" for the owner\'s edits', () => {
  // An address that begins with the word Kiln is still a person's.
  for (const name of ['rosa', 'kiln-fan-90de']) {
    const me = { login: null, name, email: `${name}@example.com` };
    const by = (message, over = {}) => { const { who, did } = publicChange({ commit: { message, author: { name: `${name} (via Kiln)`, email: 'kiln-editor@users.noreply.github.com', date: '2026-12-21T20:00:00Z', ...over } } }, { me, kept: true }); return { who, did }; };
    for (const [message, did] of [['Your site, copied from https://old.example', 'copied the site'], ["This site's Kiln settings", 'got the editor ready'], ['Add Kiln to this site\n\n5 pages now load the editor.', 'added the editor'],
      ['Mark a first pass of what can be edited\n\n40 pieces', 'marked what can be edited'], ['Say which character set each page is written in\n\n5 pages', 'made sure accents and quotes show right'], ['Update the Kiln editor', 'updated the editor']]) {
      assert.deepEqual(by(message), { who: 'us', did }, message);
      assert.deepEqual(by(message, { email: me.email }), { who: 'us', did }, `${message}, with the owner's own address`);
    }
    for (const [message, did] of [['Edit index.html: title (via Kiln)', 'changed the home page'], ['Edit opening-hours.html: intro, hours (via Kiln)', 'changed the \u201copening hours\u201d page'], ['Edit services/index.html: intro (via Kiln)', 'changed the \u201cservices\u201d page'],
      ['Publish 1 page together (via Kiln)', 'changed one page'], ['Update menu on 5 pages (via Kiln)', 'changed the menu'], ['Put a notice on 5 pages (via Kiln)\n\nClosed on Monday', 'put a notice on the site'], ['Take the notice off 1 page (via Kiln)', 'took the notice off the site'], ['Upload 2 files (via Kiln)', 'added 2 files'], ['New page: Our team (via Kiln)', 'added a page'],
      ['Delete old.html (via Kiln)', 'deleted the \u201cold\u201d page'], ['Undo "Edit index.html: title" (via Kiln)', 'undid a change'], ['Restore about.html to December 1 (via Kiln)', 'put back an earlier version of the \u201cabout\u201d page'], ['Something I typed myself (via Kiln)', null]]) {
      assert.deepEqual(by(message), { who: 'you', did }, message);
    }
    // Somebody the owner invited is named, never "you" or "us".
    assert.deepEqual(by('Edit index.html: title (via Kiln)', { name: 'Ben (via Kiln)' }), { who: null, did: 'changed the home page' });
  }
});

test('publicChange: on a site in the owner\'s own GitHub, their commits are theirs by their GitHub account; the App and the name Kiln are us; with nobody asking, nobody is "you"', () => {
  const c = (login, name, message = 'Fix the menu') => ({ author: login ? { login } : null, commit: { message, author: { name, date: '2026-12-21T20:00:00Z' } } });
  const me = { login: 'Ada', name: 'Ada Moss', email: null };
  assert.equal(publicChange(c('ada', 'A. Moss'), { me }).who, 'you');
  assert.equal(publicChange(c('ben', 'Ada Moss'), { me }).who, null, 'a name alone, outside the editor, is not proof');
  assert.equal(publicChange(c('ada', 'A. Moss')).who, null);
  assert.equal(publicChange(c('kiln-cms[bot]', 'kiln-cms[bot]'), { me }).who, 'us');
  assert.equal(publicChange(c(null, 'Kiln'), { me }).who, 'us');
});

test('changes: the person asking reads "you" on their own commits', { skip: d1Skip }, async () => {
  const { env } = changesWorld();
  await withFetch(github([commit(0, 'Ada', { author: { login: 'ada' } }), commit(1, 'Ben')]), async () => {
    assert.deepEqual((await changes(env, 'site-ada')).json.changes.map(c => c.who), ['you', null]);
  });
});
