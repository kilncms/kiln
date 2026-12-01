/**
 * People from the dashboard: GET /cloud/sites/people?site=, POST
 * /cloud/sites/people and POST /cloud/sites/people/remove. The editor's own
 * People list and code (index.js getPeople, savePerson, dropPerson), allowed
 * only to the account that owns the site row and, for a site in its owner's
 * GitHub repository, only while GitHub says that person can still push to it.
 * Also sitting 1's three small things: no commit address for a kept site, the
 * App's own commits marked as Kiln's, and the five-minute job's price copy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { publicChange, publicPerson, appBot } from '../worker/cloud.js';
import { keepPricesFresh, PRICES_KEY } from '../worker/billing.js';

const DAY = 86400 * 1000;
const PAT = { email: 'pat@example.org', name: 'Pat', role: 'editor', days: 30, paths: ['blog'], keys: ['hero'], features: ['history'], mode: 'suggest', note: 'stored by an older version' };
const MEL = { email: 'mel@example.org', name: 'mel', role: 'member', days: 0 };

function peopleWorld(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { SECURITY_LOG: 'on', ...extra });
  addSite(env, { id: 'site-ada', repo: 'ada/club', origin: 'https://club.example', status: 'active' });
  addSite(env, { id: 'kept-ada', repo: 'kiln-sites/ada-kept', origin: 'https://ada-kept.example', plan: 'managed', status: 'trialing', kept: 1 });
  addSite(env, { id: 'ended-ada', repo: 'ada/old', origin: 'https://old.example', status: 'canceled', access_until: Date.now() - DAY });
  kv.map.set('people:ada/club', JSON.stringify([PAT, MEL]));
  kv.map.set('people:kiln-sites/ada-kept', JSON.stringify([{ email: 'kim@example.org', name: 'Kim', role: 'editor', days: 30, paths: [''] }]));
  kv.map.set('people:ada/old', JSON.stringify([{ ...MEL }]));
  addAccount(env, { id: 'acct-eve', github_login: 'eve' });
  kv.map.set('csess:tok-eve', JSON.stringify({ account_id: 'acct-eve', login: 'eve', gh: 'gho_eve' }));
  addAccount(env, { id: 'acct-gus', google_sub: 'g-gus', google_email: 'gus@example.com' });
  kv.map.set('csess:tok-gus', JSON.stringify({ account_id: 'acct-gus', login: null, gh: null, google: { sub: 'g-gus', email: 'gus@example.com' } }));
  return { env, kv };
}

async function ask(env, method, path, { token = 'tok', site = 'site-ada', body = {} } = {}) {
  const url = method === 'GET' ? `https://worker.example${path}?site=${encodeURIComponent(site)}` : `https://worker.example${path}`;
  const init = { method, headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example', 'Content-Type': 'application/json' } };
  if (method === 'POST') init.body = JSON.stringify({ id: site, ...body });
  const res = await worker.fetch(new Request(url, init), env);
  return { status: res.status, json: await res.clone().json().catch(() => null), text: await res.text(), cache: res.headers.get('Cache-Control') };
}
const list = (env, o) => ask(env, 'GET', '/cloud/sites/people', o);
const invite = (env, body, o = {}) => ask(env, 'POST', '/cloud/sites/people', { ...o, body });
const remove = (env, email, o = {}) => ask(env, 'POST', '/cloud/sites/people/remove', { ...o, body: { email } });

/** GitHub answering whether the asker may push to a repository. */
const pushes = (push, status = 200) => (u) => (/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+$/.test(u) ? Response.json(status === 200 ? { full_name: u.split('/repos/')[1], permissions: { push, pull: true } } : { message: 'x' }, { status }) : undefined);
/** GitHub answering as it does: with the repository's id and its own spelling of the name, or a refusal with headers. */
const answers = ({ push = true, status = 200, id, name, headers = {} } = {}) => (u) => (/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+$/.test(u)
  ? (status === 200 ? Response.json({ id, full_name: name || u.split('/repos/')[1], permissions: { push, pull: true } }) : Response.json({ message: 'x' }, { status, headers }))
  : undefined);
const stored = (kv, repo) => JSON.parse(kv.map.get(`people:${repo}`) || '[]');
const securityRows = (env) => env.kiln_cloud.db.prepare('SELECT kind, account_id, site_id, detail FROM security_log ORDER BY kind, detail').all().map(r => ({ ...r }));

test('people: the owner who can push sees the site\'s people as the editor shows them, and nothing else stored with them', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  const keys = [...kv.map.keys()].sort();
  await withFetch(pushes(true), async (calls) => {
    const r = await list(env);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.cache, 'no-store');
    assert.deepEqual(r.json, { ok: true, people: [
      { email: 'pat@example.org', name: 'Pat', role: 'editor', days: 30, paths: ['blog'], keys: ['hero'], features: ['history'], mode: 'suggest' },
      { email: 'mel@example.org', name: 'mel', role: 'member', days: 0, paths: [''], keys: [], features: null, mode: null },
    ] });
    assert.equal(r.text.includes('older version'), false);
    // Asked of GitHub with the person's own token, even for a repository under their own name.
    assert.deepEqual(calls.map(c => `${c.method} ${c.url} ${c.headers.Authorization}`), ['GET https://api.github.com/repos/ada/club Bearer gho_x']);
  });
  assert.deepEqual([...kv.map.keys()].sort(), keys, 'nothing kept');
});

test('people: invite one person with the editor\'s default tools, stored exactly as the editor\'s own invite stores one', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  await withFetch(pushes(true), async () => {
    const r = await invite(env, { email: ' New@Example.org ' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json, { ok: true, person: { email: 'new@example.org', name: 'new', role: 'editor', days: 30, paths: [''], keys: [], features: null, mode: null } });
    // The editor's own route, asked by the same owner, for a second person.
    const res = await worker.fetch(new Request('https://worker.example/admin/people', { method: 'POST', headers: { Authorization: 'Bearer gho_x', Origin: 'https://club.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: 'ada/club', email: 'two@example.org', role: 'editor' }) }), env);
    assert.equal(res.status, 200, await res.clone().text());
  });
  const people = stored(kv, 'ada/club');
  const mine = people.find(p => p.email === 'new@example.org');
  const theirs = people.find(p => p.email === 'two@example.org');
  assert.deepEqual(mine, { email: 'new@example.org', name: 'new', role: 'editor', days: 30, paths: [''] });
  assert.deepEqual({ ...theirs, email: mine.email, name: mine.name }, mine, 'the same person the editor stores');
  assert.equal(people.length, 4, 'the others are kept');
});

test('people: change what one person may do; what is left out stays, and their sessions end', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  kv.map.set('esess:pat1', JSON.stringify({ repo: 'ada/club', email: 'pat@example.org' }));
  kv.map.set('esess:kim1', JSON.stringify({ repo: 'ada/club', email: 'kim@example.org' }));
  await withFetch(pushes(true), async () => {
    const r = await invite(env, { email: 'pat@example.org', features: ['history', 'theme', 'not-a-tool'], secret: 'never read' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.person, { email: 'pat@example.org', name: 'Pat', role: 'editor', days: 30, paths: ['blog'], keys: ['hero'], features: ['history', 'theme'], mode: 'suggest' });
  });
  const pat = stored(kv, 'ada/club').find(p => p.email === 'pat@example.org');
  assert.equal('secret' in pat, false);
  assert.equal(kv.map.has('esess:pat1'), false, 'their old session ended');
  assert.equal(kv.map.has('esess:kim1'), true, 'nobody else\'s');
  await withFetch(pushes(true), async () => {
    const bad = await invite(env, { email: 'not an address' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.code, 'bad_email');
    assert.equal((await invite(env, { email: 'a@b.org', role: 'owner' })).json.code, 'bad_role');
  });
  assert.equal(stored(kv, 'ada/club').length, 2, 'nothing added by a refused invite');
});

test('people: remove one person; their sessions and their scheduled changes go, nobody else\'s', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  kv.map.set('esess:pat1', JSON.stringify({ repo: 'ada/club', email: 'pat@example.org' }));
  kv.map.set('sched:1', JSON.stringify({ repo: 'ada/club', byEmail: 'pat@example.org' }));
  kv.map.set('sched:2', JSON.stringify({ repo: 'ada/club', byEmail: 'mel@example.org' }));
  await withFetch(pushes(true), async () => {
    const r = await remove(env, 'PAT@example.org');
    assert.deepEqual([r.status, r.json], [200, { ok: true }]);
    assert.equal((await remove(env, '')).json.code, 'bad_email');
  });
  assert.deepEqual(stored(kv, 'ada/club').map(p => p.email), ['mel@example.org']);
  assert.equal(kv.map.has('esess:pat1'), false);
  assert.equal(kv.map.has('sched:1'), false);
  assert.equal(kv.map.has('sched:2'), true);
});

test('people: an owner GitHub says can no longer push is refused, in the security log with the account; nothing changed', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  const before = kv.map.get('people:ada/club');
  await withFetch(pushes(false), async () => {
    for (const r of [await list(env), await invite(env, { email: 'x@example.org' }), await remove(env, 'pat@example.org')]) {
      assert.equal(r.status, 403, r.text);
      assert.equal(r.json.code, 'not_yours');
      assert.equal(r.text.includes('pat@'), false);
    }
  });
  assert.equal(kv.map.get('people:ada/club'), before);
  assert.deepEqual(securityRows(env), [{ kind: 'cross_account', account_id: 'acct-1', site_id: 'site-ada', detail: 'people' }]);
});

test('people: refused when GitHub cannot be asked (down, at its own limit, throwing), told to sign in again when the token ran out; nothing is logged as a reach', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  addSite(env, { id: 'site-org', repo: 'club-org/site', origin: 'https://org.example', status: 'active' });
  kv.map.set('people:club-org/site', JSON.stringify([PAT]));
  const before = JSON.stringify([...kv.map.entries()].filter(([k]) => k.startsWith('people:')));
  const all = async (o) => [await list(env, o), await invite(env, { email: 'x@example.org' }, o), await remove(env, 'pat@example.org', o)];
  const limits = [{ 'x-ratelimit-remaining': '0' }, { 'retry-after': '60' }];
  const silent = [pushes(true, 500), pushes(true, 429), ...limits.map(h => answers({ status: 403, headers: h })), () => { throw new Error('offline'); }];
  for (const github of silent) {
    await withFetch(github, async (calls) => {
      // A repository under the owner's own login, and one under an organisation (not asked twice either).
      for (const site of ['site-ada', 'site-org']) {
        for (const r of await all({ site })) assert.deepEqual([r.status, r.json.code], [503, 'github'], r.text);
      }
      assert.equal(calls.length, 6, 'GitHub asked once a request');
    });
  }
  await withFetch(pushes(true, 401), async () => {
    for (const site of ['site-ada', 'site-org']) {
      for (const r of await all({ site })) {
        assert.deepEqual([r.status, r.json.code], [401, 'signin_ended'], r.text);
        assert.match(r.json.error, /Sign in with GitHub again/);
      }
    }
  });
  // GitHub refusing for another reason, or not knowing the repository for this person: not theirs, not logged.
  for (const status of [403, 404]) {
    await withFetch(pushes(true, status), async () => {
      for (const site of ['site-ada', 'site-org']) assert.equal((await list(env, { site })).json.code, 'not_yours');
    });
  }
  assert.equal(JSON.stringify([...kv.map.entries()].filter(([k]) => k.startsWith('people:'))), before);
  assert.deepEqual(securityRows(env), []);
});

test('people: the site row spelling its repository Ada/Club while the editor\'s list is under ada/club, with no record linking them: the editor\'s list is read and written', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  env.kiln_cloud.db.prepare("UPDATE sites SET repo = 'Ada/Club' WHERE id = 'site-ada'").run();
  assert.equal(kv.map.has('rid:42'), false);
  await withFetch(answers({ id: 42, name: 'Ada/Club' }), async () => {
    assert.deepEqual((await list(env)).json.people.map(p => p.email), ['pat@example.org', 'mel@example.org']);
    assert.equal((await invite(env, { email: 'new@example.org' })).status, 200);
    assert.deepEqual([(await remove(env, 'pat@example.org')).status], [200]);
    // The editor, whose kiln-config.js says ada/club, reads that same list.
    const res = await worker.fetch(new Request('https://worker.example/admin/people?repo=ada/club', { headers: { Authorization: 'Bearer gho_x', Origin: 'https://club.example' } }), env);
    assert.deepEqual((await res.json()).people.map(p => p.email), ['mel@example.org', 'new@example.org']);
  });
  assert.deepEqual(stored(kv, 'ada/club').map(p => p.email), ['mel@example.org', 'new@example.org']);
  assert.equal(kv.map.has('people:Ada/Club'), false, 'no second list');
  assert.equal(JSON.parse(kv.map.get('rid:42')).name, 'ada/club', 'put on record under the name the list is filed under');
  // Once on record, the next request goes by the record.
  await withFetch(answers({ id: 42, name: 'Ada/Club' }), async () => {
    assert.deepEqual((await list(env)).json.people.map(p => p.email), ['mel@example.org', 'new@example.org']);
  });
});

test('people: a list under another letter case of the row\'s name than GitHub\'s or all lower case is found by its key; two lists are refused', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  kv.map.delete('people:ada/club');
  kv.map.set('people:ADA/Club', JSON.stringify([PAT]));
  for (let i = 0; i < 1500; i++) kv.map.set(`people:a${i}/x`, '[]');   // more than one page of keys under the first letter
  await withFetch(answers({ id: 42, name: 'ada/club' }), async () => {
    assert.deepEqual((await list(env)).json.people.map(p => p.email), ['pat@example.org']);
    assert.equal((await remove(env, 'pat@example.org')).status, 200);
  });
  assert.deepEqual(stored(kv, 'ADA/Club'), []);
  assert.equal(kv.map.has('people:ada/club'), false, 'no second list');
  // Two lists under two spellings, with no record to say which the editor reads: refused, nothing changed.
  const two = peopleWorld();
  two.kv.map.set('people:Ada/Club', JSON.stringify([MEL]));
  const before = JSON.stringify([...two.kv.map.entries()].filter(([k]) => k.startsWith('people:')));
  await withFetch(answers({ id: 42, name: 'ada/club' }), async () => {
    for (const r of [await list(two.env), await invite(two.env, { email: 'x@example.org' }), await remove(two.env, 'pat@example.org')]) {
      assert.deepEqual([r.status, r.json.code], [409, 'two_lists'], r.text);
      assert.equal(r.text.includes('pat@'), false);
    }
  });
  assert.equal(JSON.stringify([...two.kv.map.entries()].filter(([k]) => k.startsWith('people:'))), before);
});

test('people: a new list, with nothing on record, is filed under the row\'s name and put on record for the editor to follow', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  kv.map.delete('people:ada/club');
  await withFetch(answers({ id: 42, name: 'Ada/Club' }), async () => {
    assert.deepEqual((await list(env)).json.people, []);
    assert.equal((await invite(env, { email: 'new@example.org' })).status, 200);
  });
  assert.deepEqual(stored(kv, 'ada/club').map(p => p.email), ['new@example.org']);
  assert.equal(JSON.parse(kv.map.get('rid:42')).name, 'ada/club');
  assert.deepEqual([...kv.map.keys()].filter(k => k.startsWith('people:ada/') || k.startsWith('people:Ada/')).sort(), ['people:ada/club', 'people:ada/old']);
});

test('people: removing an address that is not on the list says so, and changes nobody\'s access', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  const before = kv.map.get('people:ada/club');
  await withFetch(pushes(true), async () => {
    const r = await remove(env, 'nobody@example.org');
    assert.deepEqual([r.status, r.json.code], [404, 'not_listed']);
    assert.match(r.json.error, /not on this site's people/);
    assert.equal((await remove(env, 'nobody@example.org', { site: 'kept-ada' })).json.code, 'not_listed');
  });
  assert.deepEqual(JSON.parse(kv.map.get('people:ada/club')), JSON.parse(before));
});

test('people: a name now held by a different repository than the one its people were added to is refused (repo_changed), nothing changed', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  kv.map.set('rname:ada/club', JSON.stringify({ id: 3, at: 1 }));
  kv.map.set('rid:3', JSON.stringify({ id: 3, name: 'ada/club', at: 1 }));
  const before = JSON.stringify([...kv.map.entries()].filter(([k]) => /^(people|rname|rid):/.test(k)).sort());
  await withFetch(answers({ id: 7, name: 'ada/club' }), async () => {
    for (const r of [await list(env), await invite(env, { email: 'x@example.org' }), await remove(env, 'pat@example.org')]) {
      assert.deepEqual([r.status, r.json.code], [403, 'repo_changed'], r.text);
      assert.equal(r.text.includes('pat@'), false);
    }
  });
  assert.equal(JSON.stringify([...kv.map.entries()].filter(([k]) => /^(people|rname|rid):/.test(k)).sort()), before);
  assert.deepEqual(securityRows(env), []);
  // The same repository (its id on record): let through.
  await withFetch(answers({ id: 3, name: 'ada/club' }), async () => assert.equal((await list(env)).status, 200));
});

test('people: a site Kiln keeps is its row\'s account\'s, GitHub not asked; a site whose plan ended can be seen and cleared, not added to', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  await withFetch(pushes(true), async (calls) => {
    assert.deepEqual((await list(env, { site: 'kept-ada' })).json.people.map(p => p.email), ['kim@example.org']);
    assert.equal((await invite(env, { email: 'lee@example.org' }, { site: 'kept-ada' })).status, 200);
    assert.deepEqual(calls, [], 'GitHub not asked for a kept site');
    assert.equal((await list(env, { site: 'ended-ada' })).status, 200);
    const add = await invite(env, { email: 'lee@example.org' }, { site: 'ended-ada' });
    assert.deepEqual([add.status, add.json.code], [403, 'plan_ended']);
    assert.equal((await remove(env, 'mel@example.org', { site: 'ended-ada' })).status, 200);
  });
  assert.deepEqual(stored(kv, 'kiln-sites/ada-kept').map(p => p.email), ['kim@example.org', 'lee@example.org']);
  assert.deepEqual(stored(kv, 'ada/old'), []);
});

test('people: nobody signed in, another account, a made-up site and a Google sign-in are refused, GitHub not asked', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  const before = JSON.stringify([...kv.map.entries()].filter(([k]) => k.startsWith('people:')));
  await withFetch(pushes(true), async (calls) => {
    for (const go of [list, (e, o) => invite(e, { email: 'x@example.org' }, o), (e, o) => remove(e, 'pat@example.org', o)]) {
      assert.equal((await go(env, { token: 'nobody' })).status, 401);
      const theirs = await go(env, { token: 'tok-eve' });
      const none = await go(env, { token: 'tok-eve', site: 'no-such-site' });
      assert.equal(theirs.status, 404);
      assert.equal(theirs.text, none.text, 'the same words for not yours and not there');
      assert.equal((await go(env, { token: 'tok-gus' })).json.code, 'needs_github');
    }
    assert.deepEqual(calls, []);
  });
  assert.equal(JSON.stringify([...kv.map.entries()].filter(([k]) => k.startsWith('people:'))), before);
  assert.deepEqual(securityRows(env).map(r => `${r.kind} ${r.account_id} ${r.detail}`), ['cross_account acct-eve site']);
});

test('people: counted for each account, and refused past the count with the account in the security log', { skip: d1Skip }, async () => {
  const counted = new Map();
  const RL_LOOK = { async limit({ key }) { counted.set(key, (counted.get(key) || 0) + 1); return { success: counted.get(key) <= 10 }; } };
  const { env } = peopleWorld({ RL_LOOK });
  await withFetch(pushes(true), async () => {
    for (let i = 0; i < 10; i++) assert.equal((await list(env)).status, 200);
    const r = await invite(env, { email: 'x@example.org' });
    assert.deepEqual([r.status, r.json.code], [429, 'too_often']);
  });
  assert.equal(counted.get('people:acct-1'), 11);
  assert.deepEqual(securityRows(env), [{ kind: 'rate_limited', account_id: 'acct-1', site_id: '', detail: 'people' }]);
});

test('publicPerson: a person with missing parts gives the editor\'s defaults', () => {
  assert.deepEqual(publicPerson({ email: 'a@b.org' }), { email: 'a@b.org', name: null, role: 'editor', days: null, paths: [''], keys: [], features: null, mode: null });
});

// ─── Sitting 1's small things ────────────────────────────────────────────────

test('changes: a site whose files Kiln keeps sends no commit address; the App\'s own commits are marked as Kiln\'s', { skip: d1Skip }, async () => {
  const { env, kv } = peopleWorld();
  kv.map.set('app:creds', JSON.stringify({ slug: 'kiln-test', app_id: 1 }));
  for (const repo of ['ada/club', 'kiln-sites/ada-kept']) kv.map.set(`itok:${repo}`, 'ghs_x');
  const c = (i, name, login) => ({ html_url: `https://github.com/x/y/commit/c${i}`, commit: { author: { name, date: '2026-11-30T00:00:00Z' } }, author: login ? { login, type: login.endsWith('[bot]') ? 'Bot' : 'User' } : null });
  const commits = [c(0, 'kiln-test[bot]', 'kiln-test[bot]'), c(1, 'kiln-test[bot]', 'someone'), c(2, 'Ana', 'ana'), c(3, 'other[bot]', 'other[bot]')];
  await withFetch((u) => (u.includes('/commits') ? Response.json(commits) : undefined), async () => {
    const get = async (site) => (await worker.fetch(new Request(`https://worker.example/cloud/sites/changes?site=${site}`, { headers: { Authorization: 'Bearer tok', Origin: 'https://app.example' } }), env)).json();
    const own = await get('site-ada');
    assert.deepEqual(own.changes.map(x => x.kiln), [true, false, false, false], 'only the App\'s own account, exactly');
    assert.equal(own.changes[0].url, 'https://github.com/x/y/commit/c0');
    const kept = await get('kept-ada');
    assert.deepEqual(kept.changes.map(x => x.url), [null, null, null, null]);
    kv.map.delete('app:creds');
    assert.deepEqual((await get('site-ada')).changes.map(x => x.kiln), [false, false, false, false], 'not marked when the App is not known');
  });
  assert.equal(appBot({ slug: 'bad slug' }), null);
  assert.equal(publicChange(commits[0], { bot: null }).kiln, false);
});

test('the five-minute job keeps the price copy fresh: read when missing or old, not when fresh, never throwing', async () => {
  const kv = fakeKV();
  const env = { KILN: kv, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_CLOUD: 'price_cloud' };
  const stripe = (u) => (u.startsWith('https://api.stripe.com/v1/prices/price_cloud') ? Response.json({ id: 'price_cloud', unit_amount: 499, recurring: { interval: 'month' } }) : undefined);
  await withFetch(stripe, async (calls) => {
    await keepPricesFresh(env);
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(kv.map.get(PRICES_KEY)).prices, [{ plan: 'cloud', period: 'month', cents: 499, interval: 'month' }]);
    await keepPricesFresh(env);
    assert.equal(calls.length, 1, 'a fresh copy is not read again');
    await keepPricesFresh(env, { now: Date.now() + 2 * 3600 * 1000 });
    assert.equal(calls.length, 2, 'an hour-old copy is');
  });
  await withFetch(() => { throw new Error('offline'); }, async () => { await keepPricesFresh(env, { now: Date.now() + 9 * 3600 * 1000 }); });
  await withFetch(stripe, async (calls) => { await keepPricesFresh({ KILN: fakeKV() }); assert.deepEqual(calls, [], 'billing off: Stripe not asked'); });
});
