// Host signals (host-signals.js): what a person's own host left on GitHub for the commits it publishes, read with
// fakes of each host's shape. Then the two routes that answer with it: the look before a GitHub site is added
// (`publishing`, still writing nothing), and GET /cloud/sites/publish-signal for the waiting step.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { markPrepared, markFirstPass } from '../worker/cloud.js';
import { publishingLook, publishSignal, safeLink, forgetHostSignals, noteMade, madeFor, HOST_GUIDES, QUIET_AFTER_MS, STALLED_AFTER_MS } from '../worker/host-signals.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const SHAS = ['a1a1a1a', 'b2b2b2b', 'c3c3c3c', 'd4d4d4d', 'e5e5e5e'];
const NOW = 1_800_000_000_000;
const iso = (ms) => new Date(ms).toISOString();

/**
 * A GitHub that knows a repository's last commits, its deployments (with their statuses) and the commit statuses.
 * `refuse` names what it answers 403 to: commits, deployments, statuses, depstatuses. `down` throws for everything.
 */
function github({ shas = SHAS, deployments = [], depStatuses = {}, statuses = {}, refuse = [], down = false } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (down) throw new Error('network');
    const no = () => new Response('{"message":"Resource not accessible by integration"}', { status: 403 });
    let m;
    if (/\/commits\?per_page=5$/.test(url)) return refuse.includes('commits') ? no() : jsonRes(shas.map(sha => ({ sha })));
    if (/\/deployments\?per_page=50$/.test(url)) return refuse.includes('deployments') ? no() : jsonRes(deployments);
    if ((m = /\/deployments\/(\d+)\/statuses\?per_page=1$/.exec(url))) return refuse.includes('depstatuses') ? no() : jsonRes(depStatuses[m[1]] || []);
    if ((m = /\/commits\/([0-9a-f]+)\/status$/.exec(url))) return refuse.includes('statuses') ? no() : jsonRes({ state: 'pending', statuses: statuses[m[1]] || [] });
    return new Response('{"message":"Not Found"}', { status: 404 });
  };
  return { fetchImpl, calls };
}

// Each host's shape, as GitHub shows it.
const netlify = {
  deployments: [{ id: 11, sha: SHAS[0], environment: 'Production', creator: { login: 'netlify[bot]' }, created_at: iso(NOW - 60000) }],
  depStatuses: { 11: [{ state: 'success', created_at: iso(NOW - 30000), log_url: 'https://app.netlify.com/sites/oak/deploys/abc', environment_url: 'https://oak.netlify.app' }] },
  statuses: { [SHAS[0]]: [
    { context: 'netlify/oak/deploy-preview', state: 'success', target_url: 'https://app.netlify.com/sites/oak/deploys/abc', updated_at: iso(NOW - 20000) },
    { context: 'ci/tests', state: 'failure', target_url: 'https://ci.example/run/1', updated_at: iso(NOW - 10000) },
  ] },
};
const vercel = {
  deployments: [{ id: 21, sha: SHAS[1], environment: 'Production', creator: { login: 'vercel[bot]' }, created_at: iso(NOW - 90000) }],
  depStatuses: { 21: [{ state: 'success', created_at: iso(NOW - 80000), target_url: 'https://oak-git-main-ada.vercel.app', log_url: 'https://vercel.com/ada/oak/xyz' }] },
};
const pages = {
  deployments: [{ id: 31, sha: SHAS[0], environment: 'github-pages', creator: { login: 'github-actions[bot]' }, created_at: iso(NOW - 40000) }],
  depStatuses: { 31: [{ state: 'in_progress', created_at: iso(NOW - 30000), log_url: 'https://github.com/ada/oak/actions/runs/7', environment_url: 'https://ada.github.io/oak/' }] },
};

beforeEach(() => forgetHostSignals());

test('Netlify: its deployment and its commit status name it; a test run on the same commit is not a host', async () => {
  const g = github(netlify);
  const out = await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW });
  assert.equal(out.state, 'seen');
  assert.deepEqual(out.hosts.map(h => [h.host, h.state]), [['netlify', 'success']]);
  assert.equal(out.hosts[0].url, 'https://app.netlify.com/sites/oak/deploys/abc');
  assert.equal(out.hosts[0].at, NOW - 20000);
  assert.equal(g.calls.length, 4, 'the commits, the deployments, one deployment status, the newest commit status: nothing more once a host is seen');
});

test('Vercel: a deployment on an older commit of the five is seen, with its log on vercel.com', async () => {
  const g = github(vercel);
  const out = await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW });
  assert.equal(out.state, 'seen');
  assert.deepEqual(out.hosts, [{ host: 'vercel', state: 'success', at: NOW - 80000, url: 'https://vercel.com/ada/oak/xyz', via: 'deployment', name: 'Production' }]);
});

test('GitHub Pages: a deployment to the github-pages environment, still in progress, with its log on github.com', async () => {
  const out = await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: github(pages).fetchImpl, now: NOW });
  assert.deepEqual(out.hosts.map(h => [h.host, h.state, h.url]), [['github_pages', 'in_progress', 'https://github.com/ada/oak/actions/runs/7']]);
});

test('nothing at all on the last five commits: none, and Cloudflare is named as a host Kiln cannot see', async () => {
  const g = github({ statuses: { [SHAS[2]]: [{ context: 'ci/tests', state: 'success', target_url: 'https://ci.example/x' }] } });
  const out = await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW });
  assert.deepEqual(out, { state: 'none', hosts: [], cannot_see: ['cloudflare'] });
  assert.equal(g.calls.length, 7, 'the commits, the deployments, and the five commit statuses');
});

test('GitHub refusing or down is unknown, never an error; a refusal of one source with a host seen on the other is still seen', async () => {
  for (const g of [github({ refuse: ['commits'] }), github({ refuse: ['deployments'] }), github({ refuse: ['statuses'] }), github({ down: true }), github({ shas: [] })]) {
    forgetHostSignals();
    assert.deepEqual(await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW }), { state: 'unknown', hosts: [] });
  }
  const half = await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: github({ ...netlify, refuse: ['deployments'] }).fetchImpl, now: NOW });
  assert.deepEqual(half.hosts.map(h => [h.host, h.via]), [['netlify', 'status']]);
  const noState = await publishingLook({ token: 't', repo: 'ada/two', fetchImpl: github({ ...vercel, refuse: ['depstatuses'] }).fetchImpl, now: NOW });
  assert.deepEqual(noState.hosts.map(h => [h.host, h.state, h.url]), [['vercel', 'unknown', null]], 'the app made it known; its state is not');
  assert.deepEqual(await publishingLook({ token: null, repo: 'ada/oak', now: NOW }), { state: 'unknown', hosts: [] });
});

test('a log address on an odd domain, or not https, is dropped; a host nobody knows is other', async () => {
  const g = github({
    deployments: [{ id: 41, sha: SHAS[0], environment: 'live', creator: { login: 'someapp[bot]' }, created_at: iso(NOW) }],
    depStatuses: { 41: [{ state: 'failure', created_at: iso(NOW), log_url: 'https://netlify.app.evil.example/log', target_url: 'http://deploys.example/x' }] },
  });
  const out = await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW });
  assert.deepEqual(out.hosts.map(h => [h.host, h.state, h.url]), [['other', 'failure', null]]);
  assert.equal(safeLink('https://app.netlify.com/sites/a'), 'https://app.netlify.com/sites/a');
  assert.equal(safeLink('https://x.pages.dev/'), 'https://x.pages.dev/');
  for (const bad of ['http://app.netlify.com/', 'https://evilnetlify.app/', 'https://u:p@github.com/', 'https://github.com:444/', 'javascript:alert(1)', 'https://example.com/', '', null]) {
    assert.equal(safeLink(bad), null, String(bad));
  }
});

test('a look is kept for a minute: asked again, GitHub is not asked again', async () => {
  const g = github(netlify);
  await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW });
  const n = g.calls.length;
  await publishingLook({ token: 't', repo: 'Ada/Oak', fetchImpl: g.fetchImpl, now: NOW + 30000 });
  assert.equal(g.calls.length, n);
  await publishingLook({ token: 't', repo: 'ada/oak', fetchImpl: g.fetchImpl, now: NOW + 61000 });
  assert.ok(g.calls.length > n, 'asked again after the minute');
});

test('the waiting step: what each answer says', async () => {
  const made = (ago, sha = SHAS[0]) => [{ sha, at: NOW - ago, step: 'kiln_added' }];
  const say = async (shape, m, extra = {}) => { forgetHostSignals(); return publishSignal({ token: 't', repo: 'ada/oak', made: m, fetchImpl: github(shape).fetchImpl, now: NOW, ...extra }); };

  const done = await say(netlify, made(60000));
  assert.equal(done.say, 'published');
  assert.equal(done.state, 'seen');
  assert.equal(done.since, 60);
  assert.deepEqual(done.commit, { sha: SHAS[0], url: `https://github.com/ada/oak/commit/${SHAS[0]}`, step: 'kiln_added', at: NOW - 60000 });

  assert.equal((await say(pages, made(60000))).say, 'publishing');
  assert.equal((await say(pages, made(STALLED_AFTER_MS + 1000))).say, 'stalled');
  const failed = await say({ ...pages, depStatuses: { 31: [{ state: 'failure', created_at: iso(NOW), log_url: 'https://github.com/ada/oak/actions/runs/8' }] } }, made(60000));
  assert.equal(failed.say, 'failed');
  assert.equal(failed.hosts[0].url, 'https://github.com/ada/oak/actions/runs/8');

  assert.equal((await say({}, made(60000))).say, 'waiting', 'nothing yet, a minute after');
  const quiet = await say({}, made(QUIET_AFTER_MS + 1000));
  assert.equal(quiet.say, 'no_signs');
  assert.equal(quiet.state, 'none');
  assert.deepEqual(quiet.cannot_see, ['cloudflare']);
  assert.equal((await say({}, made(QUIET_AFTER_MS + 1000), { said: 'cloudflare_pages' })).say, 'cannot_see');

  // Kiln made two commits; the host published the older one and has not reached the newest yet.
  const two = [{ sha: SHAS[1], at: NOW - 5 * 60000, step: 'first_pass' }, { sha: SHAS[0], at: NOW - 6 * 60000, step: 'kiln_added' }];
  const behind = await say(netlify, two);
  assert.deepEqual([behind.say, behind.connected, behind.hosts.length], ['waiting', true, 0]);

  assert.equal((await say({ refuse: ['deployments'] }, made(QUIET_AFTER_MS + 1000))).say, 'unknown');
  assert.equal((await say({ down: true }, made(60000))).say, 'unknown');
  assert.deepEqual(await publishSignal({ token: 't', repo: 'ada/oak', made: [], now: NOW }), { state: 'unknown', say: 'unknown', hosts: [], connected: false, commit: null, since: null });
});

test("Kiln's own commits are recorded, newest first, three at most; without a record the site's row answers", { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { id: 'site-9' });
  assert.deepEqual(await madeFor(env, 'site-9'), []);
  await markPrepared(env, 'site-9', 'aaaa111');
  await noteMade(env, 'site-9', 'bbbb222', 'charset');
  await markFirstPass(env, 'site-9', 'cccc333');
  await noteMade(env, 'site-9', 'dddd444', 'charset');
  await noteMade(env, 'site-9', 'not a sha', 'charset');
  assert.deepEqual((await madeFor(env, 'site-9')).map(m => [m.sha, m.step]), [['dddd444', 'charset'], ['cccc333', 'first_pass'], ['bbbb222', 'charset']]);
  env.KILN.map.delete('kilnmade:site-9');
  assert.deepEqual((await madeFor(env, 'site-9')).map(m => [m.sha, m.step]), [['cccc333', 'first_pass'], ['aaaa111', 'kiln_added']]);
});

// ─── The routes ───────────────────────────────────────────────────────────────

const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');

/** Ada (token 'ada') with the app installed on ada/club, and a GitHub that also answers with `shape`. */
function world(shape = {}) {
  const env = cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', STRIPE_SECRET_KEY: '' });
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  env.KILN.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_a' }));
  env.kiln_cloud.exec("INSERT INTO accounts (id, github_login, email, created_at) VALUES ('acct-2', 'bo', 'bo@example.com', 1)");
  const gh = github(shape);
  const handler = async (url, init = {}) => {
    if (/\/app\/installations\/\d+\/access_tokens$/.test(url)) return jsonRes({ token: 'ghs_t' }, 201);
    if (/\/repos\/ada\/club\/installation$/.test(url)) return jsonRes({ id: 1 });
    if (/\/repos\/ada\/club$/.test(url)) return jsonRes({ id: 4242, full_name: 'ada/club', default_branch: 'main', permissions: { push: true } });
    if (/\/commits\?per_page=5$|\/deployments|\/commits\/[0-9a-f]+\/status$/.test(url)) return gh.fetchImpl(url, init);
    return undefined;
  };
  return { env, handler };
}
const ask = (w, path) => withFetch(w.handler, async (calls) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { headers: { Authorization: 'Bearer ada', Origin: 'https://app.example' } }), w.env);
  return { status: res.status, body: await res.json(), calls };
});
const snapshot = (env) => {
  const db = env.kiln_cloud.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(t => t.name);
  return tables.map(t => `${t}: ${JSON.stringify(db.prepare(`SELECT * FROM "${t}"`).all())}`).join('\n') + JSON.stringify([...env.KILN.map.entries()].sort());
};

test('the look before adding a GitHub site says whether a host publishes from it, and still writes nothing', { skip: d1Skip }, async () => {
  const w = world(netlify);
  const before = snapshot(w.env);
  const r = await ask(w, '/cloud/sites/look?repo=ada/club&origin=https://club.example');
  assert.equal(r.status, 200);
  assert.equal(r.body.add.ok, true);
  assert.equal(r.body.publishing.state, 'seen');
  assert.deepEqual(r.body.publishing.hosts.map(h => h.host), ['netlify']);
  assert.equal(snapshot(w.env), before, 'no row, no KV key');
  forgetHostSignals();
  const none = await ask(world({}), '/cloud/sites/look?repo=ada/club&origin=https://club2.example');
  assert.equal(none.body.publishing.state, 'none');
  assert.deepEqual(none.body.publishing.guides, HOST_GUIDES, 'with no host seen, each host\'s own how-to goes with it');
  assert.equal(r.body.publishing.guides, undefined);
  forgetHostSignals();
  const refused = await ask(world({ refuse: ['commits'] }), '/cloud/sites/look?repo=ada/club&origin=https://club3.example');
  assert.deepEqual([refused.status, refused.body.add.ok, refused.body.publishing.state], [200, true, 'unknown'], 'a refusal never blocks the look');
});

test('GET /cloud/sites/publish-signal: the owner is told what the host did with Kiln\'s newest commit; others are refused', { skip: d1Skip }, async () => {
  const w = world(netlify);
  addSite(w.env, { id: 'site-1', repo: 'ada/club' });
  addSite(w.env, { id: 'site-bo', account_id: 'acct-2', repo: 'bo/shop', origin: 'https://shop.example' });
  w.env.KILN.map.set('kilnmade:site-1', JSON.stringify([{ sha: SHAS[0], at: Date.now() - 90000, step: 'kiln_added' }]));
  const before = snapshot(w.env);
  const r = await ask(w, '/cloud/sites/publish-signal?site=site-1');
  assert.equal(r.status, 200);
  assert.equal(r.body.signal.say, 'published');
  assert.deepEqual(r.body.signal.hosts.map(h => [h.host, h.state]), [['netlify', 'success']]);
  assert.ok(r.body.signal.since >= 89 && r.body.signal.since <= 120);
  assert.deepEqual(r.body.guides, HOST_GUIDES);
  assert.ok(r.calls.every(c => c.method === 'GET' || /access_tokens$/.test(c.url)), 'GitHub is only read');
  assert.equal(snapshot(w.env).split('\n').slice(0, -1).join('\n'), before.split('\n').slice(0, -1).join('\n'), 'no row written');
  const newKeys = [...w.env.KILN.map.keys()].filter(k => !before.includes(JSON.stringify(k)));
  assert.deepEqual(newKeys.filter(k => !/^(itok|rid|rname|rsee):/.test(k)), [], 'no KV key but the caches every owner route keeps (the app token, the repository number)');

  const theirs = await ask(w, '/cloud/sites/publish-signal?site=site-bo');
  assert.equal(theirs.status, 404);
  const nobody = await withFetch(w.handler, async () => (await worker.fetch(new Request('https://worker.example/cloud/sites/publish-signal?site=site-1', { headers: { Origin: 'https://app.example' } }), w.env)).status);
  assert.equal(nobody, 401);

  forgetHostSignals();
  const fresh = world({});
  addSite(fresh.env, { id: 'site-1', repo: 'ada/club' });
  const nothing = await ask(fresh, '/cloud/sites/publish-signal?site=site-1');
  assert.deepEqual([nothing.status, nothing.body.signal.say, nothing.body.signal.commit], [200, 'unknown', null], 'no commit of Kiln known: unknown');
});
