// GET /cloud/sites/look: what adding a repository, or copying a site in, would
// answer, read only. Each answer is checked here, and so is the promise that a
// look writes nothing: every table of the database and every KV key are the
// same after a look as before it, and nothing but GitHub is asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { daysLeft } from '../worker/cloud.js';
import { hostingLook } from '../worker/hosting.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const DAY = 86400 * 1000;
const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const NOT_YOURS = 'The GitHub account you signed in with cannot change that repository. Check the spelling, or sign in with the account that owns it.';
const KEEPS = { KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '1', KEEP_APP_KEY: 'k', HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: 's3cret' };

/** Ada (GitHub's number 101, token 'ada') and Bo (202, token 'bo'), a service that keeps and copies sites, and a GitHub that knows `numbers`. */
function world({ numbers = { 'ada/club': 4242, 'ada/new': 4343 }, installed = ['ada/club', 'ada/new'], files = ['index.html', 'about.html'], extra = {} } = {}) {
  const env = cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', STRIPE_SECRET_KEY: '', ...KEEPS, ...extra });
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  env.kiln_cloud.exec("INSERT INTO accounts (id, github_login, email, created_at) VALUES ('acct-2', 'bo', 'bo@example.com', 1)");
  env.KILN.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_a' }));
  env.KILN.map.set('csess:bo', JSON.stringify({ account_id: 'acct-2', login: 'bo', uid: 202, gh: 'gho_b' }));
  env.KILN.map.set('csess:gus', JSON.stringify({ account_id: 'acct-2', login: null, uid: null, gh: null, google: { sub: 'g', email: 'gus@example.com', name: 'Gus' } }));
  const handler = async (url, init = {}) => {
    const auth = JSON.stringify(init.headers || {});
    if (/\/app\/installations\/\d+\/access_tokens$/.test(url)) return jsonRes({ token: 'ghs_look' }, 201);
    const m = /^https:\/\/api\.github\.com\/repos\/([\w.-]+\/[\w.-]+?)(\/installation)?$/.exec(url);
    if (m) {
      if (m[2]) return installed.includes(m[1]) ? jsonRes({ id: 1 }) : undefined;
      return m[1] in numbers ? jsonRes({ id: numbers[m[1]], full_name: m[1], default_branch: 'main', permissions: { push: !auth.includes('gho_b') } }) : undefined;
    }
    if (/\/git\/ref\/heads\/main$/.test(url)) return jsonRes({ object: { sha: 'c0ffee' } });
    if (/\/git\/trees\/c0ffee\?recursive=1$/.test(url)) return jsonRes({ tree: files.map(path => ({ path, type: 'blob', mode: '100644', sha: `b${path.length}` })) });
    return undefined;
  };
  return { env, handler };
}

/** Every table and every KV key, as text. */
function everything(env, { skip = /^$/ } = {}) {
  const db = env.kiln_cloud.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(t => t.name).filter(t => !skip.test(t));
  const rows = tables.map(t => `${t}: ${JSON.stringify(db.prepare(`SELECT * FROM "${t}"`).all())}`);
  return `${rows.join('\n')}\n${JSON.stringify([...env.KILN.map.entries()].sort())}`;
}

async function look(w, token, query) {
  return withFetch(w.handler, async (calls) => {
    const res = await worker.fetch(new Request(`https://worker.example/cloud/sites/look?${query}`, { headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example' } }), w.env);
    return { status: res.status, body: await res.json(), calls };
  });
}

test('the free days a look counts: all seven from now, part of a day is a day, none once they are over', () => {
  const now = 1_800_000_000_000;
  assert.equal(daysLeft(null, now), 7);
  assert.equal(daysLeft(now, now), 7);
  assert.equal(daysLeft(now - 2.5 * DAY, now), 5);
  assert.equal(daysLeft(now - 7 * DAY, now), 0);
});

test('a repository that would be added: every answer, and nothing written anywhere', { skip: d1Skip }, async () => {
  const w = world();
  const before = everything(w.env);
  const r = await look(w, 'ada', 'repo=ada/new&origin=https://new.example');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.look, 'repo');
  assert.deepEqual(r.body.add, { ok: true });
  assert.equal(r.body.repo, 'ada/new');
  assert.equal(r.body.origin, 'https://new.example');
  assert.equal(r.body.already_added, false);
  assert.equal(r.body.free_days, 7);
  assert.equal(r.body.free_days_sentence, null);
  assert.deepEqual(r.body.hosting, { can: true, needs_build_file: false });
  assert.equal(typeof r.body.prepare.state, 'string');
  assert.equal(everything(w.env), before, 'no row, no KV key, no first sighting');
  assert.deepEqual(r.calls.filter(c => !c.url.startsWith('https://api.github.com/')).map(c => `${c.method} ${c.url}`), ['GET https://new.example/'], 'nothing but GitHub and the live home page (live-match.js) was asked: no mail, no Stripe');
  assert.deepEqual(r.calls.filter(c => c.method !== 'GET').map(c => `${c.method} ${c.url}`), ['POST https://api.github.com/app/installations/1/access_tokens', 'DELETE https://api.github.com/installation/token'], 'the one thing asked for at GitHub is a token, which is not kept and is handed back');
  assert.equal(w.env.KILN.map.has('itok:ada/new'), false);
});

test('a look hands its new token back once, last, however it ends; a kept token, which other requests share, is left alone', { skip: d1Skip }, async () => {
  const handedBack = (r) => r.calls.filter(c => c.method === 'DELETE' && c.url === 'https://api.github.com/installation/token');
  const w = world();
  const r = await look(w, 'ada', 'repo=ada/new');
  const back = handedBack(r);
  assert.equal(back.length, 1, 'handed back once');
  assert.match(JSON.stringify(back[0].headers), /Bearer ghs_look/, 'the token the look was given');
  assert.equal(r.calls.at(-1), back[0], 'after everything else the look asked GitHub');
  // A thrown error after the token was given (the free-day clock's read fails): the token still goes back.
  const broken = world();
  const get = broken.env.KILN.get.bind(broken.env.KILN);
  broken.env.KILN.get = async (key, ...rest) => { if (String(key).startsWith('firstseen:')) throw new Error('KV away'); return get(key, ...rest); };
  const failed = await look(broken, 'ada', 'repo=ada/new');
  assert.equal(failed.status >= 500, true, 'the look failed');
  assert.equal(failed.calls.filter(c => /access_tokens$/.test(c.url)).length, 1, 'after a token was given');
  assert.equal(handedBack(failed).length, 1, 'and it went back all the same');
  // The refusals all come before a token is asked for: none is given, none goes back.
  const refused = await look(world({ installed: [] }), 'ada', 'repo=ada/new');
  assert.equal(refused.body.add.status, 409);
  assert.equal(refused.calls.some(c => /access_tokens$/.test(c.url)), false);
  assert.equal(handedBack(refused).length, 0);
  // A token kept for the repository (itok:) is used as it is: no new one is asked for, and it is not handed back.
  const kept = world();
  kept.env.KILN.map.set('itok:ada/new', 'ghs_kept');
  const k = await look(kept, 'ada', 'repo=ada/new');
  assert.equal(k.body.add.ok, true);
  assert.equal(k.calls.some(c => /access_tokens$/.test(c.url)), false, 'no new token');
  assert.equal(handedBack(k).length, 0, 'the kept token is left alone');
  assert.equal(kept.env.KILN.map.get('itok:ada/new'), 'ghs_kept');
});

test('the clock already ran for the repository: no free days, the sentence adding would give, and still no mark written', { skip: d1Skip }, async () => {
  const w = world();
  w.env.KILN.map.set('firstseen:repo:4343', String(Date.now() - 10 * DAY));
  const before = everything(w.env);
  const r = await look(w, 'ada', 'repo=ada/new&origin=https://other.example');
  assert.equal(r.body.free_days, 0);
  assert.match(r.body.free_days_sentence, /repository has had its free days/);
  assert.equal(everything(w.env), before);
  assert.equal(w.env.KILN.map.has('firstseen:https://other.example'), false);
});

test('a repository that is already a Kiln site says only "already added"; an address that is taken is refused as adding refuses it', { skip: d1Skip }, async () => {
  const w = world();
  addSite(w.env, { id: 'site-club', repo: 'ada/club', origin: 'https://club.example', plan: 'managed', status: 'active' });
  const r = await look(w, 'ada', 'repo=ada/club');
  assert.equal(r.body.already_added, true);
  assert.equal(JSON.stringify(r.body).includes('site-club'), false);
  const taken = await look(w, 'ada', 'repo=ada/new&origin=https://club.example');
  assert.equal(taken.body.add.status, 409);
  assert.match(taken.body.add.error, /already on Kiln Cloud/);
});

test('what adding would refuse is the whole answer, with the same sentence and status', { skip: d1Skip }, async () => {
  const w = world({ installed: ['ada/club'] });
  const cases = [
    ['bo', 'repo=ada/club', 403, NOT_YOURS],
    ['ada', 'repo=not a name', 400, /owner\/name/],
    ['ada', 'repo=kiln-sites/ada-kept', 403, /one Kiln keeps/],
    ['ada', 'repo=ada/new&origin=not-an-address', 400, /not a web address/],
    ['ada', 'repo=ada/new', 409, /not installed/],
    ['gus', 'repo=ada/club', 403, /needs a GitHub sign-in/],
  ];
  for (const [token, q, status, error] of cases) {
    const r = await look(w, token, q);
    assert.equal(r.status, 200, q);
    assert.equal(r.body.add.status, status, q);
    if (typeof error === 'string') assert.equal(r.body.add.error, error, q); else assert.match(r.body.add.error, error, q);
    assert.deepEqual(Object.keys(r.body).sort(), ['add', 'free_days', 'look', 'ok'], `${q}: nothing more`);
    assert.equal(r.body.free_days, 0);
  }
});

test('Kiln\'s hosting: a site with no home page is not taken, and an Astro site without its build file needs one', { skip: d1Skip }, async () => {
  const plain = world({ files: ['about.html'] });
  const r = await look(plain, 'ada', 'repo=ada/new');
  assert.equal(r.body.hosting.can, false);
  assert.equal(r.body.hosting.code, 'no_home');
  await withFetch(plain.handler, async () => {
    assert.equal((await hostingLook({ token: 't', repo: 'ada/new' })).code, 'no_home');
  });
});

test('copying a site in: Kiln\'s own address and a private one are refused as the copy refuses them, one unpaid kept site refuses, and the free days are the account\'s', { skip: d1Skip }, async () => {
  const w = world();
  const before = everything(w.env);
  const own = await look(w, 'ada', 'origin=demo.kilncms.com');
  assert.deepEqual(own.body.copy, { status: 400, error: "That address is one of Kiln's own, so there is nothing to bring in. Type the address of the site you have somewhere else.", code: 'kiln_own' });
  assert.equal(own.body.free_days, 0);
  assert.equal((await look(w, 'ada', 'origin=https://bakery.example')).body.copy.code, 'not_public');
  const fine = await look(w, 'ada', 'origin=www.example.com');
  assert.deepEqual(fine.body.copy, { ok: true, address: 'https://www.example.com' });
  assert.equal(fine.body.free_days, 7);
  assert.equal(fine.body.free_days_sentence, null);
  assert.equal(everything(w.env), before, 'a copy look writes nothing either');
  w.env.kiln_cloud.exec(`INSERT INTO kept_starts (id, account_id, at, site_id) VALUES ('ks-1', 'acct-1', ${Date.now() - 3 * DAY}, 'gone')`);
  const later = await look(w, 'ada', 'origin=www.example.com');
  assert.equal(later.body.free_days, 4);
  assert.match(later.body.free_days_sentence, /4 free days left/);
  addSite(w.env, { id: 'kept-1', repo: 'kiln-sites/kept-1', origin: 'https://kept-1.kiln-sites.workers.dev', plan: 'managed', status: 'trialing', kept: 1 });
  const unpaid = await look(w, 'ada', 'origin=www.example.com');
  assert.equal(unpaid.body.copy.code, 'one_unpaid');
  assert.equal(unpaid.body.copy.status, 409);
  assert.equal(unpaid.body.free_days, 0);
});

test('the look has a rate limit of its own, counted for the account, and a refusal goes in the security log and nowhere else', { skip: d1Skip }, async () => {
  const keys = [];
  const w = world({ extra: { SECURITY_LOG: 'on', RL_LOOK: { limit: async ({ key }) => { keys.push(key); return { success: false }; } } } });
  const before = everything(w.env, { skip: /security/ });
  const r = await look(w, 'ada', 'repo=ada/new');
  assert.equal(r.status, 429);
  assert.equal(r.body.code, 'too_often');
  assert.deepEqual(keys, ['look:acct-1']);
  assert.equal(r.calls.length, 0, 'GitHub is not asked');
  assert.equal(everything(w.env, { skip: /security/ }), before);
  const logged = w.env.kiln_cloud.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%security%'").all()
    .flatMap(t => w.env.kiln_cloud.db.prepare(`SELECT * FROM "${t.name}"`).all());
  assert.equal(logged.length, 1);
  assert.equal(logged[0].kind, 'rate_limited');
  assert.equal(logged[0].detail, 'look');
  assert.equal(logged[0].account_id, 'acct-1', 'the account the look was counted for');
});

test('/cloud/me says the look is here; nobody signed in gets nothing; a look that asks for nothing is told what to ask', { skip: d1Skip }, async () => {
  const w = world();
  await withFetch(w.handler, async () => {
    const me = await worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer ada', Origin: 'https://app.example' } }), w.env);
    assert.equal((await me.json()).looks, true);
    const nobody = await worker.fetch(new Request('https://worker.example/cloud/sites/look?repo=ada/new'), w.env);
    assert.equal(nobody.status, 401);
  });
  const empty = await look(w, 'ada', '');
  assert.equal(empty.status, 400);
  assert.equal(empty.body.code, 'nothing_asked');
});
