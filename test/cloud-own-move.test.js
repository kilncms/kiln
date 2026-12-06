/**
 * Bring your own host, the move (OWN_HOST_MOVE, worker/own-move.js, migration 0036): a paid site we keep moves its
 * files into the empty repository the person made in their own GitHub, and their own host publishes it.
 *
 *   · Off, and "test" for an account that is not a test account: the move's paths answer as any path the service
 *     does not have, nothing is read or written, and S1's answers are as before.
 *   · Every step: start, connect GitHub, name the repository, Kiln's app on it, the empty check, the copy (one
 *     commit, no workflow, a fresh settings file), the host's address, the look at it, and the one statement.
 *   · Cut off after file 5 of 14 and run again: the same end, one commit. A repository with anything in it: refused,
 *     nothing written. Unpaid: refused. Somebody else's site: refused.
 *   · An edit saved while the move waits still reaches the temporary address.
 *
 * The real handlers run over a SQLite-backed D1 stand-in, an in-memory GitHub of several repositories and an
 * in-memory host. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash, createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { ownHostMoveMode, ownHostMoveFor, ownHostMoveOn } from '../worker/engage.js';
import { gitBlobSha, MOVE_SAID, copyStopped, notThisOne, GITHUB_OWN_FILES, MOVE_MESSAGE, FIRST_MESSAGE, HOSTING_MOVED } from '../worker/own-move.js';
import { sweepHosting, pushNotice, publishSite } from '../worker/hosted.js';
import { keepEditorsCurrent, setPreviews, finishCare } from '../worker/lookafter.js';
import { KILN_TAGS } from '../worker/prepare.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const PEM = keys.export({ type: 'pkcs8', format: 'pem' });
const PK8 = keys.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const JWT = /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const ADA = 'ada-google';
const FROM = 'kiln-sites/oak-bakery';
const TO = 'ada/oak-bakery';
const TEMP = 'https://oak-bakery.kiln-sites.workers.dev';
const HOST = 'https://oak-bakery.netlify.app';
const TAGS = KILN_TAGS.join('\n');

const sha1 = (b) => createHash('sha1').update(b).digest('hex');
const blobSha = (buf) => sha1(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf]));

/** One repository with a real git object model: blobs named as git names them, trees, commits, one branch. */
function repoOf(full, { id, ownerId = 7, ownerType = 'User', files = null, installed = true, archived = false } = {}) {
  const r = { full, id, owner: { id: ownerId, login: full.split('/')[0], type: ownerType }, installed, archived, branch: 'main', blobs: new Map(), trees: new Map(), commits: new Map(), head: null, n: 0 };
  r.putBlob = (buf) => { const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf); const s = blobSha(b); r.blobs.set(s, b); return s; };
  r.putTree = (map) => { const s = sha1(`tree ${JSON.stringify([...map].sort())}`); r.trees.set(s, new Map(map)); return s; };
  r.putCommit = (tree, parents, message) => { const s = sha1(`commit ${full} ${++r.n} ${tree} ${message}`); r.commits.set(s, { tree, parents, message }); return s; };
  r.treeAt = (ref) => (r.trees.get(ref) || (r.commits.get(ref) && r.trees.get(r.commits.get(ref).tree)) || null);
  r.write = (changes, message = 'outside change') => {
    const map = new Map(r.head ? r.treeAt(r.head) : []);
    for (const [p, text] of Object.entries(changes)) { if (text === null) map.delete(p); else map.set(p, { mode: '100644', sha: r.putBlob(text) }); }
    r.head = r.putCommit(r.putTree(map), r.head ? [r.head] : [], message);
    return r.head;
  };
  r.paths = () => [...(r.head ? r.treeAt(r.head).keys() : [])].sort();
  r.read = (p) => { const e = r.head && r.treeAt(r.head).get(p); return e ? r.blobs.get(e.sha).toString('utf8') : null; };
  r.history = () => { const out = []; let c = r.head; while (c) { out.push(r.commits.get(c).message); c = r.commits.get(c).parents[0]; } return out; };
  if (files) r.write(files, 'first');
  return r;
}

/** GitHub as the move meets it: the keep app on kiln-sites, Kiln's app per repository, and the host's address. */
function fakeHub() {
  const hub = { repos: new Map(), writes: [], other: [], blobPosts: 0, failBlobAfter: Infinity, host: null };
  hub.add = (r) => { hub.repos.set(r.full.toLowerCase(), r); return r; };
  hub.handler = async (url, init = {}) => {
    const u = new URL(url);
    const m = init.method || 'GET', auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
    if (u.origin === HOST || u.origin === TEMP) {
      const page = hub.host && hub.host(u.origin, u.pathname);
      return page ? new Response(page, { status: 200, headers: { 'Content-Type': u.pathname.endsWith('.js') ? 'text/javascript' : 'text/html' } }) : new Response('Not found', { status: 404 });
    }
    if (u.hostname !== 'api.github.com') { hub.other.push(url); return jsonRes({}, 500); }
    const p = u.pathname;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (p === '/orgs/kiln-sites/installation' && m === 'GET') return JWT.test(auth) ? jsonRes({ id: 77 }) : jsonRes({}, 401);
    if (p === '/app/installations/77/access_tokens' && m === 'POST') return JWT.test(auth) ? jsonRes({ token: 'keep-token' }, 201) : jsonRes({}, 401);
    let hit = p.match(/^\/repos\/([^/]+\/[^/]+)\/installation$/);
    if (hit && m === 'GET') {
      const r = hub.repos.get(hit[1].toLowerCase());
      if (!JWT.test(auth)) return jsonRes({}, 401);
      return r && r.installed && !r.full.startsWith('kiln-sites/') ? jsonRes({ id: 9000 + r.id }) : jsonRes({ message: 'Not Found' }, 404);
    }
    hit = p.match(/^\/app\/installations\/(\d+)\/access_tokens$/);
    if (hit && m === 'POST') {
      const r = [...hub.repos.values()].find(x => 9000 + x.id === Number(hit[1]));
      return r && JWT.test(auth) ? jsonRes({ token: `app:${r.full}` }, 201) : jsonRes({}, 404);
    }
    hit = p.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    const r = hit && hub.repos.get(hit[1].toLowerCase());
    if (!r) { hub.other.push(`${m} ${p}`); return jsonRes({ message: 'Not Found' }, 404); }
    const kept = r.full.startsWith('kiln-sites/');
    if (auth !== (kept ? 'Bearer keep-token' : `Bearer app:${r.full}`)) return jsonRes({ message: 'Bad credentials' }, 401);
    const rest = hit[2] || '';
    if (m !== 'GET') hub.writes.push({ repo: r.full, m, path: rest });
    if (rest === '' && m === 'GET') return jsonRes({ id: r.id, full_name: r.full, owner: r.owner, default_branch: r.branch, archived: r.archived, private: false });
    if (rest === `/git/ref/heads/${r.branch}` && m === 'GET') return r.head ? jsonRes({ object: { sha: r.head } }) : jsonRes({ message: 'Git Repository is empty.' }, 409);
    let x = rest.match(/^\/git\/trees\/([0-9a-f]{40})$/);
    if (x && m === 'GET') {
      const t = r.treeAt(x[1]);
      return t ? jsonRes({ sha: x[1], truncated: false, tree: [...t].sort().map(([path, e]) => ({ path, mode: e.mode, type: 'blob', sha: e.sha })) }) : jsonRes({ message: 'Not Found' }, 404);
    }
    x = rest.match(/^\/git\/blobs\/([0-9a-f]{40})$/);
    if (x && m === 'GET') { const b = r.blobs.get(x[1]); return b ? jsonRes({ sha: x[1], encoding: 'base64', content: b.toString('base64').replace(/(.{60})/g, '$1\n') }) : jsonRes({ message: 'Not Found' }, 404); }
    if (r.archived && m !== 'GET') return jsonRes({ message: 'Repository was archived so is read-only.' }, 403);
    if (rest === '/git/blobs' && m === 'POST') {
      if (!r.head) return jsonRes({ message: 'Git Repository is empty.' }, 409);
      if (++hub.blobPosts > hub.failBlobAfter) return jsonRes({ message: 'Server Error' }, 500);
      return jsonRes({ sha: r.putBlob(Buffer.from(body.content, 'base64')) }, 201);
    }
    if (rest === '/git/trees' && m === 'POST') {
      const map = new Map();
      for (const e of body.tree) { if (!r.blobs.has(e.sha)) return jsonRes({ message: 'Invalid tree info' }, 422); map.set(e.path, { mode: e.mode, sha: e.sha }); }
      return jsonRes({ sha: r.putTree(map) }, 201);
    }
    if (rest === '/git/commits' && m === 'POST') return jsonRes({ sha: r.putCommit(body.tree, body.parents, body.message) }, 201);
    if (rest === `/git/refs/heads/${r.branch}` && m === 'PATCH') {
      if (!r.commits.get(body.sha)?.parents.includes(r.head) && body.force !== true) return jsonRes({ message: 'Update is not a fast forward' }, 422);
      r.head = body.sha; return jsonRes({ object: { sha: body.sha } });
    }
    x = rest.match(/^\/contents\/(.+)$/);
    if (x && m === 'PUT') {
      if (r.head && r.treeAt(r.head).has(x[1]) && !body.sha) return jsonRes({ message: '"sha" wasn\'t supplied.' }, 422);
      const c = r.write({ [x[1]]: Buffer.from(body.content, 'base64').toString('utf8') }, body.message);
      return jsonRes({ content: { path: x[1] }, commit: { sha: c, parents: r.commits.get(c).parents.map(sha => ({ sha })) } }, 201);
    }
    hub.other.push(`${m} ${p}`);
    return jsonRes({ message: 'Not Found' }, 404);
  };
  return hub;
}

/** The kept site's files: 14 that go across, plus a workflow and the old settings file, which do not. */
function keptFiles(n = 14) {
  const files = { 'index.html': `<!doctype html><head>${TAGS}</head><h1>Oak Bakery</h1>`, '.github/workflows/convert.yml': 'on: push', 'assets/kiln-config.js': `window.KILN = {\n  repo:   "${FROM}",\n  preview: "https://x-pv-12345678-{branch}.kiln-sites.workers.dev",\n};\n` };
  for (let i = 1; i < n; i++) files[`page-${String(i).padStart(2, '0')}.html`] = `<!doctype html><p>Page ${i}</p>`;
  return files;
}

/**
 * A service with OWN_HOST_MOVE `mode`, one paid kept site (site-1) on Kiln Cloud with Netlify as its host, waiting
 * for its move, and Ada signed in with Google, her account connected to GitHub (number 7) unless `github: false`.
 */
function world(mode = 'on', { status = 'active', github = true, test: isTest = false, target = { files: { 'README.md': '# oak-bakery' } }, files = keptFiles() } = {}) {
  const hub = fakeHub(), notes = [], kv = fakeKV();
  kv.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: PK8 }));
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_DASHBOARD: 'https://app.example', KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '4242', KEEP_APP_KEY: PEM,
    HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CUSTOMER_CARD: 'on',
    NOTIFY: { send: async (m) => { if (!(m && m.subject)) notes.push(String(m.raw)); return { messageId: '<1@kilncms.com>' }; } }, NOTIFY_TO: 'ops@example.com',
    ...(mode ? { OWN_HOST_MOVE: mode } : {}),
  });
  kv.map.set(`csess:${ADA}`, JSON.stringify({ account_id: 'acct-1', login: null, uid: null, gh: null, google: { sub: 'g-ada', email: 'ada@example.com', name: 'Ada' } }));
  if (github) env.kiln_cloud.exec('UPDATE accounts SET github_id = 7 WHERE id = ?', 'acct-1');
  if (isTest) env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list, updated_at) VALUES ('acct-1', 'mine', 1)");
  addSite(env, { id: 'site-1', plan: 'cloud', status, kept: 1, name: 'Oak Bakery', repo: FROM, origin: TEMP, stripe_subscription_id: 'sub_1' });
  env.kiln_cloud.exec("UPDATE sites SET own_host = 'netlify', chosen_plan = 'cloud', move_state = 'waiting' WHERE id = 'site-1'");
  const at = Date.now();
  env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES ('site-1', 'oak-bakery', ?, 'live', ?, ?)", TEMP, at, at);
  const source = hub.add(repoOf(FROM, { id: 500, ownerId: 1, ownerType: 'Organization', files }));
  const dest = target ? hub.add(repoOf(TO, { id: 600, ...target })) : null;
  // The host publishes the person's repository as it is; the temporary address serves the kept one.
  hub.host = (origin, path) => {
    const r = origin === TEMP ? source : dest;
    return r && r.read(path === '/' ? 'index.html' : path.slice(1));
  };
  return { hub, env, kv, notes, source, dest };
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
const start = (w, site = 'site-1', token) => call(w, 'POST', '/cloud/sites/move', { site }, token);
const read = (w, site = 'site-1', token) => call(w, 'GET', `/cloud/sites/move?site=${site}`, undefined, token);
const name = (w, repo = TO, site = 'site-1') => call(w, 'POST', '/cloud/sites/move/repo', { site, repo });
const go = (w, site = 'site-1') => call(w, 'POST', '/cloud/sites/move/go', { site });
const host = (w, address = HOST, site = 'site-1') => call(w, 'POST', '/cloud/sites/move/host', { site, address });
const lookAgain = (w) => w.kv.map.delete('ownmovelook:site-1');
const siteRow = (env, id = 'site-1') => ({ ...env.kiln_cloud.db.prepare('SELECT kept, repo, origin, plan, move_state, own_host FROM sites WHERE id = ?').get(id) });
const moveRow = (env, id = 'site-1') => { const r = env.kiln_cloud.db.prepare('SELECT * FROM own_moves WHERE site_id = ?').get(id); return r ? { ...r } : null; };
const writesTo = (w, repo) => w.hub.writes.filter(x => x.repo === repo);
const decoded = (raw) => raw.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
/** Copies until the step is not `copying` any more (a big site takes more than one turn). */
async function copyAll(w) { let out = await go(w); for (let i = 0; i < 20 && out.json?.move?.step === 'copying' && out.status === 200; i++) out = await go(w); return out; }

test('the switch: "on" for everybody, "test" only for the operator\'s own accounts, anything else off; off reads nothing', async () => {
  let asked = 0;
  const db = (offList) => ({ prepare: () => ({ bind: () => ({ first: async () => { asked++; return offList === undefined ? null : { off_list: offList }; } }) }) });
  for (const [v, mode] of [['on', 'on'], [' test ', 'test'], ['off', 'off'], ['', 'off'], ['ON', 'off'], ['mine', 'off'], [undefined, 'off']]) assert.equal(ownHostMoveMode({ kiln_cloud: {}, OWN_HOST_MOVE: v }), mode, String(v));
  assert.equal(ownHostMoveMode({ OWN_HOST_MOVE: 'test' }), 'off', 'no database, no move');
  assert.equal(ownHostMoveOn({ kiln_cloud: {}, OWN_HOST_MOVE: 'test' }), false, '"on for everybody" stays exactly "on"');
  assert.equal(await ownHostMoveFor({ kiln_cloud: db('mine'), OWN_HOST_MOVE: 'test' }, 'a'), true);
  for (const off of ['same_person', null, undefined]) assert.equal(await ownHostMoveFor({ kiln_cloud: db(off), OWN_HOST_MOVE: 'test' }, 'a'), false, String(off));
  assert.equal(await ownHostMoveFor({ kiln_cloud: { prepare: () => { throw new Error('no such table: customer_card'); } }, OWN_HOST_MOVE: 'test' }, 'a'), false);
  asked = 0;
  assert.equal(await ownHostMoveFor({ kiln_cloud: db('mine'), OWN_HOST_MOVE: 'off' }, 'a'), false);
  assert.equal(await ownHostMoveFor({ kiln_cloud: db('mine'), OWN_HOST_MOVE: 'on' }, 'a'), true);
  assert.equal(asked, 0, 'off and on read no card');
  assert.equal(await gitBlobSha('hello\n'), blobSha(Buffer.from('hello\n')), 'the sha GitHub gives a blob');
  assert.deepEqual([...GITHUB_OWN_FILES], ['README.md', 'LICENSE', '.gitignore']);
});

test('off, and "test" for an account that is not a test account: the move\'s paths answer as paths the service does not have, and nothing is read or written', { skip: d1Skip }, async () => {
  for (const [mode, isTest] of [[null, false], ['off', false], ['test', false]]) {
    const w = world(mode, { test: isTest });
    const none = await call(w, 'POST', '/cloud/sites/no-such-path', { site: 'site-1' });
    const noneGet = await call(w, 'GET', '/cloud/sites/no-such-path?site=site-1');
    for (const out of [await start(w), await name(w), await go(w), await host(w), await call(w, 'POST', '/cloud/sites/own-host', { site: 'site-1', host: 'vercel' })]) {
      assert.equal(`${out.status} ${out.text}`, `${none.status} ${none.text}`, String(mode));
      assert.equal(out.calls.length, 0, 'nothing asked of GitHub or the host');
    }
    const r = await read(w);
    assert.equal(`${r.status} ${r.text}`, `${noneGet.status} ${noneGet.text}`);
    assert.equal(moveRow(w.env), null);
    assert.deepEqual(siteRow(w.env), { kept: 1, repo: FROM, origin: TEMP, plan: 'cloud', move_state: 'waiting', own_host: 'netlify' });
    const me = await call(w, 'GET', '/cloud/me');
    assert.ok(!('own_host_move' in me.json), String(mode));
    for (const s of me.json.sites) for (const k of ['chosen_plan', 'own_host', 'move_state']) assert.ok(!(k in s), k);
  }
  // "test" for a test account: on, and /cloud/me says so.
  const t = world('test', { test: true });
  assert.equal((await call(t, 'GET', '/cloud/me')).json.own_host_move, true);
  assert.equal((await start(t)).status, 200);
  assert.equal(moveRow(t.env).step, 'repo');
});

test('"test": a copy, a checkout and a notice for an account that is not a test account are as with the switch off', { skip: d1Skip }, async () => {
  const off = world('off'), notTest = world('test'), isTest = world('test', { test: true });
  for (const w of [off, notTest, isTest]) addSite(w.env, { id: 'site-2', plan: 'managed', status: 'trialing', kept: 1, repo: 'kiln-sites/two', origin: 'https://two.kiln-sites.workers.dev' });
  const ask = (w) => call(w, 'GET', '/cloud/checkout?site=site-2&plan=nonsense');
  const a = await ask(off), b = await ask(notTest), c = await ask(isTest);
  assert.equal(`${b.status} ${b.text}`, `${a.status} ${a.text}`, 'plan= is not read for an account that is not a test account');
  assert.equal(c.status, 400, 'and is read for a test account');
  assert.equal(c.json.code, 'bad_plan');
});

test('every step: start, name the repository, the checks, the copy, the host, the look, and the one statement', { skip: d1Skip }, async () => {
  const w = world('on');
  w.kv.map.set(`people:${FROM}`, JSON.stringify([{ email: 'bo@example.com', name: 'Bo', role: 'editor', days: 30 }]));
  const hostingBefore = { ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() };

  const before = await read(w);
  assert.equal(before.status, 200);
  assert.equal(before.json.move.step, 'start');
  assert.equal(before.json.move.temporary, TEMP);
  const s = await start(w);
  assert.equal(s.status, 200, s.text);
  assert.deepEqual([s.json.move.step, s.json.move.host], ['repo', 'netlify']);
  assert.equal((await start(w)).json.move.step, 'repo', 'starting twice is one move');
  assert.equal(w.env.kiln_cloud.db.prepare('SELECT COUNT(*) n FROM own_moves').get().n, 1);

  // Naming the repository runs its checks and the first turn of the copy at once (14 files, one turn).
  const n = await name(w, `https://github.com/${TO}.git`);
  assert.equal(n.status, 200, n.text);
  assert.equal(n.json.move.step, 'host');
  assert.equal(n.json.move.repo, TO);
  assert.deepEqual(n.json.move.files, { done: 14, all: 14 });
  assert.deepEqual(siteRow(w.env), { kept: 1, repo: FROM, origin: TEMP, plan: 'cloud', move_state: 'waiting', own_host: 'netlify' }, 'the row has not changed');
  const want = Object.keys(keptFiles()).filter(p => !p.startsWith('.github/') && p !== 'assets/kiln-config.js');
  assert.deepEqual(w.dest.paths(), [...want, 'README.md', 'assets/kiln-config.js'].sort());
  for (const p of want) assert.equal(w.dest.read(p), w.source.read(p), p);
  assert.equal(w.dest.read('README.md'), '# oak-bakery', "GitHub's own README stays");
  const config = w.dest.read('assets/kiln-config.js');
  assert.match(config, /repo: {3}'ada\/oak-bakery'/);
  assert.match(config, /branch: 'main'/);
  assert.match(config, /siteName: 'Oak Bakery'/);
  assert.doesNotMatch(config, /preview/);
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, 'first'], 'one commit on top of what GitHub made');
  assert.deepEqual(writesTo(w, FROM), [], 'the kept repository is only read');
  assert.ok(!w.hub.writes.some(x => /workflows/.test(x.path)));

  // The host's address, looked at once: it serves this site, so the row changes.
  const h = await host(w, `${HOST}/some/page?x=1`);
  assert.equal(h.status, 200, h.text);
  assert.equal(h.json.move.step, 'done');
  assert.equal(h.json.move.address, HOST);
  assert.deepEqual(siteRow(w.env), { kept: 0, repo: TO, origin: HOST, plan: 'cloud', move_state: 'done', own_host: 'netlify' });
  const m = moveRow(w.env);
  assert.equal(m.step, 'done');
  assert.ok(m.done_at > 0 && m.seen_at > 0);
  assert.equal(w.kv.map.get(`people:${TO}`), w.kv.map.get(`people:${FROM}`), 'the editors come along');
  assert.ok(w.kv.map.get(`people:${FROM}`), 'and the old list stays');
  for (const k of [`firstseen:${HOST}`, 'firstseen:repo:600', 'firstseen:gh:7']) assert.ok(w.kv.map.get(k), k);
  const hostingAfter = { ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() };
  assert.equal(hostingAfter.state, HOSTING_MOVED, "Kiln's hosting jobs leave the moved site alone");
  for (const k of ['name', 'url', 'commit_sha', 'files', 'deployed_at']) assert.equal(hostingAfter[k], hostingBefore[k], `the temporary address stays up with its last files (${k})`);
  const said = w.notes.map(decoded).join('\n');
  assert.match(said, /has moved to ada\/oak-bakery, and Netlify publishes it at https:\/\/oak-bakery\.netlify\.app/);
  assert.match(said, /Kiln did not touch it/);

  // Again: nothing more is written, no second note, the same answer.
  const writes = w.hub.writes.length, notes = w.notes.length;
  const again = await go(w);
  assert.equal(again.status, 200);
  assert.equal(again.json.move.step, 'done');
  assert.equal(w.hub.writes.length, writes);
  assert.equal(w.notes.length, notes);
  assert.equal((await start(w)).json.move.step, 'done');
  assert.equal((await name(w, 'ada/other')).status, 409, 'a done move takes no new repository');
});

test('a repository with no commit at all: the settings file by the contents call first, then the rest as one commit', { skip: d1Skip }, async () => {
  const w = world('on', { target: { files: null } });
  await start(w);
  const n = await name(w);
  assert.equal(n.status, 200, n.text);
  assert.equal(n.json.move.step, 'host');
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, "Kiln's settings for this site"]);
  assert.equal(w.dest.paths().length, 15);
  assert.ok(!w.dest.paths().includes('README.md'));
});

test('connect GitHub first: an account without GitHub waits at that step, and carries on once connected', { skip: d1Skip }, async () => {
  const w = world('on', { github: false });
  assert.equal((await start(w)).json.move.step, 'github');
  const early = await name(w);
  assert.equal(early.status, 409);
  assert.equal(early.json.code, 'needs_github');
  const still = await go(w);
  assert.equal(still.json.code, 'needs_github');
  w.env.kiln_cloud.exec("UPDATE accounts SET github_id = 7 WHERE id = 'acct-1'");
  assert.equal((await go(w)).json.move.step, 'repo');
  assert.equal((await name(w)).json.move.step, 'host');
});

test('cut off after file 5 of 14 and run again: the same end, one commit, nothing doubled', { skip: d1Skip }, async () => {
  const w = world('on'), whole = world('on');
  for (const x of [w, whole]) await start(x);
  w.hub.failBlobAfter = 5;
  const cut = await name(w);
  assert.equal(cut.status, 502, cut.text);
  assert.equal(cut.json.code, 'copy_stopped');
  assert.equal(cut.json.error, copyStopped(5, 14));
  assert.equal(cut.json.error, 'The move stopped while copying (5 of 14 files). Your site is still up at its temporary address.');
  assert.deepEqual(cut.json.move.files, { done: 5, all: 14 });
  assert.deepEqual(w.dest.history(), ['first'], 'no commit yet');
  assert.equal(siteRow(w.env).kept, 1);
  assert.equal((await read(w)).json.move.stop, 'copy_stopped');
  w.hub.failBlobAfter = Infinity;
  const on = await go(w);
  assert.equal(on.status, 200, on.text);
  assert.equal(on.json.move.step, 'host');
  assert.equal(on.json.move.stop, null);
  await name(whole);
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, 'first']);
  assert.deepEqual(w.dest.paths(), whole.dest.paths());
  for (const p of w.dest.paths()) assert.equal(w.dest.read(p), whole.dest.read(p), p);
  // Cut off after the commit landed but before it was written down: the repository already holds the copy, so no new commit.
  w.env.kiln_cloud.exec("UPDATE own_moves SET step = 'copying', copy_commit = NULL, files_done = 3 WHERE site_id = 'site-1'");
  const head = w.dest.head, writes = writesTo(w, TO).length;
  const third = await go(w);
  assert.equal(third.json.move.step, 'host');
  assert.equal(w.dest.head, head);
  assert.equal(writesTo(w, TO).length, writes, 'nothing written at all');
  assert.equal(moveRow(w.env).copy_commit, head);
});

test('a big site is copied in turns, each carrying on where the last stopped', { skip: d1Skip }, async () => {
  const w = world('on', { files: keptFiles(130) });
  await start(w);
  const first = await name(w);
  assert.equal(first.status, 200, first.text);
  assert.deepEqual([first.json.move.step, first.json.move.files.done, first.json.move.files.all], ['copying', 60, 130]);
  const second = await go(w);
  assert.deepEqual([second.json.move.step, second.json.move.files.done], ['copying', 120]);
  const last = await go(w);
  assert.deepEqual([last.json.move.step, last.json.move.files.done], ['host', 130]);
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, 'first']);
  assert.equal(w.dest.paths().length, 132);
});

test('a repository with anything but GitHub\'s own README, LICENSE or .gitignore is refused, and nothing is written to it', { skip: d1Skip }, async () => {
  for (const files of [{ 'index.html': '<p>mine</p>' }, { 'README.md': '# x', 'docs/a.md': 'a' }, { 'readme.md': 'x' }, { LICENSE: 'MIT', 'CNAME': 'oak.example' }]) {
    const w = world('on', { target: { files } });
    await start(w);
    const out = await name(w);
    assert.equal(out.status, 409, JSON.stringify(files));
    assert.equal(out.json.code, 'not_empty');
    assert.equal(out.json.error, 'This repository already has files in it. Please choose an empty one, so nothing of yours is changed.');
    assert.deepEqual(writesTo(w, TO), [], 'nothing written');
    assert.deepEqual(siteRow(w.env).kept, 1);
    assert.equal(moveRow(w.env).step, 'install');
  }
  // GitHub's own three are fine.
  const ok = world('on', { target: { files: { 'README.md': '# a', LICENSE: 'MIT', '.gitignore': 'node_modules' } } });
  await start(ok);
  assert.equal((await name(ok)).json.move.step, 'host');
  assert.equal(ok.dest.read('LICENSE'), 'MIT');
  // Something pushed into the repository after it was found empty and before the copy: refused, nothing written.
  const raced = world('on');
  await start(raced);
  raced.hub.failBlobAfter = 0;
  await name(raced);
  raced.dest.write({ 'index.html': '<p>theirs</p>' }, 'theirs');
  raced.hub.failBlobAfter = Infinity;
  const writes = writesTo(raced, TO).length;
  const out = await go(raced);
  assert.equal(out.json.code, 'not_empty');
  assert.equal(writesTo(raced, TO).length, writes);
  assert.equal(raced.dest.read('index.html'), '<p>theirs</p>');
});

test('the repository must be the person\'s, with Kiln\'s app on it; names that make no sense are refused before GitHub is asked', { skip: d1Skip }, async () => {
  const w = world('on', { target: { files: { 'README.md': '#' }, installed: false } });
  await start(w);
  const out = await name(w);
  assert.equal(out.status, 409);
  assert.equal(out.json.code, 'not_installed');
  assert.equal(out.json.install_url, 'https://github.com/apps/kiln-cms/installations/new');
  assert.equal(moveRow(w.env).repo, TO);
  w.dest.installed = true;
  assert.equal((await go(w)).json.move.step, 'host', 'once added, carry on goes on');

  const theirs = world('on', { target: { files: { 'README.md': '#' }, ownerId: 99 } });
  await start(theirs);
  const t = await name(theirs);
  assert.equal(t.status, 403);
  assert.equal(t.json.code, 'not_yours');
  assert.deepEqual(writesTo(theirs, TO), []);
  const org = world('on', { target: { files: { 'README.md': '#' }, ownerId: 55, ownerType: 'Organization' } });
  await start(org);
  assert.equal((await name(org)).json.code, 'not_yours', 'an organisation needs the person\'s own GitHub sign-in with push');

  const v = world('on');
  await start(v);
  addSite(v.env, { id: 'site-9', account_id: 'acct-2', repo: 'ada/used', origin: 'https://used.example' });
  v.env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, repo, started_at, updated_at) VALUES ('site-8', 'acct-1', 'copying', 'ada/named', 1, 1)");
  for (const [repo, code] of [['ada/NAMED', 'repo_taken'], ['nonsense', 'bad_repo'], ['a/b/c', 'bad_repo'], ['../x', 'bad_repo'], [42, 'bad_repo'], [FROM, 'in_keep_org'], ['Ada/Used', 'repo_taken']]) {
    const r = await name(v, repo);
    assert.equal(r.json.code, code, String(repo));
    assert.equal(r.calls.length, 0, 'GitHub is not asked');
  }
});

test('unpaid, not on Kiln Cloud, a host without GitHub, or somebody else\'s site: refused, and no move is made', { skip: d1Skip }, async () => {
  const trial = world('on', { status: 'trialing' });
  const out = await start(trial);
  assert.equal(out.status, 403);
  assert.equal(out.json.code, 'paid_first');
  assert.equal(out.json.error, MOVE_SAID.paid_first);
  assert.equal(moveRow(trial.env), null);
  for (const [sql, code] of [["UPDATE sites SET stripe_subscription_id = NULL", 'paid_first'], ["UPDATE sites SET plan = 'managed'", 'not_cloud'], ["UPDATE sites SET move_state = NULL", 'not_cloud'],
    ["UPDATE sites SET own_host = 'plain'", 'github_host'], ["UPDATE sites SET kept = 0", 'not_kept']]) {
    const w = world('on');
    w.env.kiln_cloud.exec(sql);
    const r = await start(w);
    assert.equal(r.json.code, code, sql);
    assert.equal(moveRow(w.env), null, sql);
  }
  // Paid, started, then the subscription ended: every step stops.
  const ended = world('on');
  await start(ended);
  ended.env.kiln_cloud.exec("UPDATE sites SET status = 'canceled'");
  assert.equal((await name(ended)).json.code, 'paid_first');
  assert.deepEqual(writesTo(ended, TO), []);

  // Somebody else's site, and a site that is not there: 404, nothing read.
  const w = world('on');
  addAccount(w.env, { id: 'acct-2', github_id: 8 });
  addSite(w.env, { id: 'site-b', account_id: 'acct-2', plan: 'cloud', status: 'active', kept: 1, repo: 'kiln-sites/bee', origin: 'https://bee.kiln-sites.workers.dev', stripe_subscription_id: 'sub_b' });
  w.env.kiln_cloud.exec("UPDATE sites SET own_host = 'netlify', move_state = 'waiting' WHERE id = 'site-b'");
  for (const out of [await start(w, 'site-b'), await read(w, 'site-b'), await name(w, TO, 'site-b'), await go(w, 'site-b'), await host(w, HOST, 'site-b'),
    await call(w, 'POST', '/cloud/sites/own-host', { site: 'site-b', host: 'vercel' }), await start(w, 'nope')]) {
    assert.equal(out.status, 404, out.text);
    assert.equal(out.json.code, 'not_found');
    assert.equal(out.calls.length, 0);
  }
  assert.equal(moveRow(w.env, 'site-b'), null);
  assert.equal(siteRow(w.env, 'site-b').own_host, 'netlify');
  // Not signed in: the paths are not read at all, as for a path the service does not have.
  const unsigned = await start(w, 'site-1', null);
  const nowhere = await call(w, 'POST', '/cloud/sites/no-such-path', { site: 'site-1' }, null);
  assert.equal(`${unsigned.status} ${unsigned.text}`, `${nowhere.status} ${nowhere.text}`);
  assert.equal(moveRow(w.env), null);
});

test('the host\'s address: refused when it is not one, the temporary address, or another site\'s; "not this one yet" until it serves the new repository', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  assert.equal((await host(w)).json.code, 'not_yet', 'not before the copy');
  await name(w);
  addSite(w.env, { id: 'site-z', account_id: 'acct-1', repo: 'ada/z', origin: 'https://z.example' });
  for (const [address, code] of [['oak-bakery.netlify.app', 'bad_address'], ['http://oak-bakery.netlify.app', 'bad_address'], ['https://127.0.0.1', 'bad_address'], ['https://localhost', 'bad_address'],
    ['https://user:pw@oak.example', 'bad_address'], [TEMP, 'same_address'], [`${TEMP}/about.html`, 'same_address'], ['https://z.example', 'address_taken'], [null, 'bad_address']]) {
    const out = await host(w, address);
    assert.equal(out.json.code, code, String(address));
    assert.equal(out.calls.length, 0, String(address));
  }
  assert.equal(moveRow(w.env).step, 'host');
  // The host serves the old copy (connected to the wrong repository): a site, but not this one yet.
  const real = w.hub.host;
  w.hub.host = (origin, path) => real(TEMP, path);
  const wrong = await host(w);
  assert.equal(wrong.status, 409);
  assert.equal(wrong.json.code, 'not_this_one');
  assert.equal(wrong.json.error, notThisOne(HOST, 'netlify', TO));
  assert.equal(wrong.json.error, 'We found a site at https://oak-bakery.netlify.app, but not this one yet. Please check that Netlify is connected to ada/oak-bakery.');
  assert.equal(siteRow(w.env).kept, 1);
  // Nothing there yet: waiting, no error. Asked again within ten seconds: not looked at again.
  w.hub.host = () => null;
  lookAgain(w);
  const nothing = await go(w);
  assert.equal(nothing.status, 200);
  assert.deepEqual([nothing.json.move.step, nothing.json.move.stop], ['checking', 'waiting_host']);
  const soon = await go(w);
  assert.ok(!soon.calls.some(c => c.url.startsWith(HOST)), 'one look in ten seconds');
  // Published: the next look finishes the move.
  w.hub.host = real;
  lookAgain(w);
  const done = await go(w);
  assert.equal(done.json.move.step, 'done', done.text);
  assert.equal(siteRow(w.env).origin, HOST);
});

test('an edit saved to the kept repository during the move is carried across before the row changes', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  await name(w);
  w.source.write({ 'page-03.html': '<p>Edited while moving</p>', 'page-04.html': null }, 'An edit from the editor');
  const h = await host(w);
  assert.equal(h.status, 200, h.text);
  assert.equal(h.json.move.step, 'checking', 'copied again, so the host is looked at again');
  assert.equal(siteRow(w.env).kept, 1);
  assert.equal(w.dest.read('page-03.html'), '<p>Edited while moving</p>');
  assert.equal(w.dest.read('page-04.html'), null);
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, MOVE_MESSAGE, 'first']);
  lookAgain(w);
  const done = await go(w);
  assert.equal(done.json.move.step, 'done', done.text);
  assert.deepEqual(siteRow(w.env), { kept: 0, repo: TO, origin: HOST, plan: 'cloud', move_state: 'done', own_host: 'netlify' });
});

test('Change host: any of the six before paying, only one that publishes from GitHub once paid, none once the copy started', { skip: d1Skip }, async () => {
  const change = (w, hostName, site = 'site-1') => call(w, 'POST', '/cloud/sites/own-host', { site, host: hostName });
  const w = world('on');
  w.env.kiln_cloud.exec("UPDATE sites SET move_state = NULL, plan = 'managed', status = 'trialing', own_host = NULL, chosen_plan = NULL");
  for (const h of ['plain', 'vercel']) {
    const out = await change(w, h);
    assert.equal(out.status, 200, out.text);
    assert.equal(siteRow(w.env).own_host, h);
  }
  for (const bad of ['godaddy', 'NETLIFY', null, ['netlify']]) assert.equal((await change(w, bad)).json.code, 'bad_host', String(bad));
  const paid = world('on');
  assert.equal((await change(paid, 'plain')).json.code, 'needs_github_host');
  assert.equal((await change(paid, 'cloudflare_pages')).status, 200);
  await start(paid);
  assert.equal((await change(paid, 'vercel')).status, 200, 'still before the repository is named');
  await name(paid);
  const late = await change(paid, 'netlify');
  assert.equal(late.status, 409);
  assert.equal(late.json.code, 'started');
  assert.equal(siteRow(paid.env).own_host, 'vercel');
  const notKept = world('on');
  addSite(notKept.env, { id: 'site-gh', plan: 'cloud', status: 'active' });
  assert.equal((await change(notKept, 'vercel', 'site-gh')).json.code, 'not_kept');
});

// ─── The security review's findings ────────────────────────────────────────────

test('a refused repository name holds nothing: its real owner can still move into it, and only a name whose checks passed is taken', { skip: d1Skip }, async () => {
  const w = world('on');
  addAccount(w.env, { id: 'acct-2', github_id: 99 });
  addSite(w.env, { id: 'site-b', account_id: 'acct-2', plan: 'cloud', status: 'active', kept: 1, name: 'Bee', repo: 'kiln-sites/bee', origin: 'https://bee.kiln-sites.workers.dev', stripe_subscription_id: 'sub_b' });
  w.env.kiln_cloud.exec("UPDATE sites SET own_host = 'netlify', chosen_plan = 'cloud', move_state = 'waiting' WHERE id = 'site-b'");
  w.kv.map.set('csess:bea-google', JSON.stringify({ account_id: 'acct-2', login: null, uid: null, gh: null, google: { sub: 'g-bea', email: 'bea@example.com', name: 'Bea' } }));
  w.hub.add(repoOf('kiln-sites/bee', { id: 501, ownerId: 1, ownerType: 'Organization', files: keptFiles(3) }));
  w.hub.add(repoOf('bea/site', { id: 700, ownerId: 99, files: { 'README.md': '# site' } }));
  await start(w);
  const squat = await name(w, 'bea/site');
  assert.equal(squat.json.code, 'not_yours', 'somebody else\'s repository is refused');
  assert.deepEqual(writesTo(w, 'bea/site'), []);
  assert.equal((await start(w, 'site-b', 'bea-google')).status, 200);
  const mine = await call(w, 'POST', '/cloud/sites/move/repo', { site: 'site-b', repo: 'bea/site' }, 'bea-google');
  assert.equal(mine.status, 200, mine.text);
  assert.equal(mine.json.move.step, 'host', 'the owner moves into their own repository');
  const again = await name(w, 'bea/site');
  assert.equal(again.json.code, 'repo_taken', 'once the owner\'s checks passed, the name is held');
  assert.equal(again.calls.length, 0);
});

test('after the move, Kiln\'s hosting jobs leave the site alone: nothing is published to the temporary address and nothing is written into the person\'s repository', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  await name(w);
  assert.equal((await host(w)).json.move.step, 'done');
  const kept = { ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() };
  assert.equal(kept.state, HOSTING_MOVED);
  // Everything that would make a job act: a commit asked for, a copy that failed long ago, a look that is due, a new commit in the person's repository.
  w.env.kiln_cloud.exec("UPDATE hosting SET wanted_sha = 'feed', checked_at = 0, updated_at = 0");
  w.dest.write({ 'page-01.html': '<p>Edited on their own host</p>' }, 'their edit');
  const writes = w.hub.writes.length, other = w.hub.other.length;
  const tools = { installationToken: async (env, repo) => `app:${repo}`, hasAccess: () => true };
  const calls = await hushed(() => withFetch(w.hub.handler, async (seen) => {
    await sweepHosting(w.env, tools);
    await sweepHosting(w.env, { ...tools, hasAccess: () => false, endsAt: () => 1 });
    assert.equal(await pushNotice(w.env, { repo: TO, sha: w.dest.head }, tools), 0, 'a push to the person\'s repository publishes nothing to Kiln\'s hosting');
    assert.equal((await publishSite(w.env, { site: { id: 'site-1', repo: TO }, token: `app:${TO}` })).state, HOSTING_MOVED, 'nor does a direct publish');
    const rows = [{ ...kept, id: 'site-1', repo: TO, status: 'active', plan: 'cloud' }];
    assert.equal((await keepEditorsCurrent(w.env, rows, tools)).updated, 0);
    assert.equal((await setPreviews(w.env, rows, tools)).added, 0);
    assert.equal((await finishCare(w.env, rows, tools)).finished, 0);
    return seen;
  }));
  assert.deepEqual(calls.map(c => c.url), [], 'no job asked GitHub or Cloudflare anything');
  assert.equal(w.hub.writes.length, writes);
  assert.equal(w.hub.other.length, other);
  const after = { ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() };
  for (const k of ['state', 'name', 'url', 'commit_sha', 'deployed_at']) assert.equal(after[k], kept[k], k);
  assert.doesNotMatch(w.dest.read('assets/kiln-config.js'), /preview/, 'no preview line is written back');
});

test('a commit that lands between the look and the first file: the move stops, nothing of the person\'s is dropped, and the repository counts as not empty', { skip: d1Skip }, async () => {
  const w = world('on', { target: { files: null } });
  await start(w);
  const base = w.hub.handler;
  let raced = false;
  w.hub.handler = async (url, init = {}) => {
    if (!raced && init.method === 'PUT' && String(url).includes('/contents/')) { raced = true; w.dest.write({ 'notes.txt': 'mine' }, 'their own commit'); }
    return base(url, init);
  };
  const out = await name(w);
  assert.equal(out.json.code, 'changed', out.text);
  assert.equal(moveRow(w.env).first_commit, null, 'not put on record as the move\'s');
  const again = await go(w);
  assert.equal(again.json.code, 'not_empty', again.text);
  assert.equal(moveRow(w.env).step, 'repo');
  assert.equal(w.dest.read('notes.txt'), 'mine');
  assert.ok(!w.dest.history().includes(MOVE_MESSAGE), 'no copy commit');
});

test('cut off right after the first file: that file is the move\'s, so the repository cannot be swapped, and carrying on finishes with one commit', { skip: d1Skip }, async () => {
  const w = world('on', { target: { files: null } });
  await start(w);
  const base = w.hub.handler;
  let cut = false;
  w.hub.handler = async (url, init = {}) => {
    const res = await base(url, init);
    if (!cut && init.method === 'PUT' && String(url).includes('/contents/')) { cut = true; throw new Error('cut off'); }
    return res;
  };
  const out = await name(w);
  assert.equal(out.status, 503, out.text);
  assert.equal(moveRow(w.env).first_commit, null);
  assert.equal((await name(w, 'ada/other')).json.code, 'started', 'the settings file may be in it: no other repository now');
  const on = await go(w);
  assert.equal(on.json.move.step, 'host', on.text);
  assert.ok(moveRow(w.env).first_commit, 'the lone settings file was taken as the move\'s');
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, FIRST_MESSAGE]);
  assert.equal(w.dest.paths().length, 15);
});

test('a GitHub Pages project address keeps its path: the look goes there, the move finishes, and the site\'s origin is the bare address', { skip: d1Skip }, async () => {
  const PAGES = 'https://ada.github.io';
  const w = world('on');
  w.env.kiln_cloud.exec("UPDATE sites SET own_host = 'github_pages'");
  await start(w);
  await name(w);
  const base = w.hub.handler;
  w.hub.handler = async (url, init = {}) => {
    const u = new URL(url);
    if (u.origin !== PAGES) return base(url, init);
    const under = u.pathname.startsWith('/oak-bakery/') ? u.pathname.slice('/oak-bakery'.length) : null;
    const page = under && w.dest.read(under === '/' ? 'index.html' : under.slice(1));
    return page ? new Response(page, { status: 200 }) : new Response('Not found', { status: 404 });
  };
  const elsewhere = await host(w, `${PAGES}/about.html`);
  assert.equal(elsewhere.json.move.address, PAGES, 'a page of the user\'s own site is not a project path');
  assert.equal(elsewhere.json.move.stop, 'waiting_host');
  lookAgain(w);
  const h = await host(w, `${PAGES}/Oak-Bakery/index.html`);
  assert.equal(h.json.move.step, 'done', h.text);
  assert.equal(h.json.move.address, `${PAGES}/oak-bakery/`, 'the path as GitHub spells the repository');
  assert.ok(h.calls.some(c => c.url === `${PAGES}/oak-bakery/assets/kiln-config.js`), 'the settings file is looked for under the path');
  assert.equal(siteRow(w.env).origin, PAGES);
  assert.ok(w.kv.map.get(`firstseen:${PAGES}`), 'free days are counted by the origin');
});

test('an address another site took meanwhile is said as such at the last step, not as a failure of the service', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  await name(w);
  const real = w.hub.host;
  w.hub.host = () => null;
  assert.equal((await host(w)).json.move.stop, 'waiting_host');
  addSite(w.env, { id: 'site-q', account_id: 'acct-2', repo: 'ada/q', origin: HOST });
  w.hub.host = real;
  lookAgain(w);
  const out = await go(w);
  assert.equal(out.status, 409, out.text);
  assert.equal(out.json.code, 'address_taken');
  assert.deepEqual(siteRow(w.env), { kept: 1, repo: FROM, origin: TEMP, plan: 'cloud', move_state: 'waiting', own_host: 'netlify' });
  assert.equal(w.env.kiln_cloud.db.prepare('SELECT state FROM hosting').get().state, 'live');
});

test('a first payment refunded in full, or disputed, is not paid; a partial refund is, and so is a dispute Kiln won', { skip: d1Skip }, async () => {
  const w = world('on');
  w.env.kiln_cloud.exec("UPDATE sites SET stripe_customer_id = 'cus_1' WHERE id = 'site-1'");
  let n = 0;
  const notice = (type, object) => hushed(async () => {
    const body = JSON.stringify({ id: `evt_move_${++n}`, object: 'event', type, created: Math.floor(Date.now() / 1000), data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const header = `t=${t},v1=${createHmac('sha256', 'whsec').update(`${t}.${body}`).digest('hex')}`;
    return (await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), w.env)).status;
  });
  const charge = { id: 'ch_1', object: 'charge', customer: 'cus_1', amount: 499, currency: 'usd' };
  assert.equal(await notice('charge.refunded', { ...charge, refunded: false, amount_refunded: 100 }), 200);
  assert.equal((await start(w)).status, 200, 'a partial refund leaves it paid');
  assert.equal(await notice('charge.refunded', { ...charge, refunded: true, amount_refunded: 499 }), 200);
  const refunded = await name(w);
  assert.equal(refunded.json.code, 'paid_first');
  assert.deepEqual(writesTo(w, TO), []);

  const d = world('on');
  d.env.kiln_cloud.exec("UPDATE sites SET stripe_customer_id = 'cus_1' WHERE id = 'site-1'");
  const dispute = (type, status) => hushed(async () => {
    const body = JSON.stringify({ id: `evt_move_d_${++n}`, object: 'event', type, created: Math.floor(Date.now() / 1000), data: { object: { id: 'dp_1', object: 'dispute', charge, status } } });
    const t = Math.floor(Date.now() / 1000);
    const header = `t=${t},v1=${createHmac('sha256', 'whsec').update(`${t}.${body}`).digest('hex')}`;
    return (await worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), d.env)).status;
  });
  assert.equal(await dispute('charge.dispute.created', 'needs_response'), 200);
  assert.equal((await start(d)).json.code, 'paid_first');
  assert.equal(await dispute('charge.dispute.closed', 'won'), 200);
  assert.equal((await start(d)).status, 200, 'a dispute Kiln won leaves it paid');
});

// ─── The wait: an edit still reaches the temporary address ─────────────────────

test('while the move waits, an edit saved to the kept repository still reaches the temporary address', { skip: d1Skip }, async () => {
  const pages = { 'index.html': '<!doctype html><h1>Home</h1>', 'about.html': '<!doctype html><h1>About</h1>' };
  const gh = fakeGitHub({ repo: 'kiln-sites/oak', files: pages });
  const cf = fakeCloudflare();
  const env = cloudEnv(fakeKV({ 'itok:kiln-sites/oak': 'inst-token' }), {
    HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites', GH_WEBHOOK_SECRET: 'whsec-github', OWN_HOST_MOVE: 'on',
  });
  addSite(env, { id: 'site1', plan: 'managed', status: 'trialing', repo: 'kiln-sites/oak', origin: 'https://oak.example', kept: 1 });
  try { env.kiln_cloud.exec("UPDATE sites SET firstpass_at = 1 WHERE id = 'site1'"); } catch { /* before 0004 */ }
  const handler = async (url, init) => (await cf.handler(url, init)) || gh.handler(url, init);
  const ask = (method, pathname, body) => worker.fetch(new Request(`https://worker.example${pathname}`, { method, headers: { Authorization: 'Bearer tok', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
  const notice = () => {
    const body = JSON.stringify({ ref: 'refs/heads/main', after: gh.head(), deleted: false, repository: { full_name: 'kiln-sites/oak', default_branch: 'main' } });
    const sig = `sha256=${createHmac('sha256', 'whsec-github').update(body).digest('hex')}`;
    return worker.fetch(new Request('https://worker.example/gh/webhook', { method: 'POST', headers: { 'X-GitHub-Event': 'push', 'X-Hub-Signature-256': sig, 'Content-Type': 'application/json' }, body }), env);
  };
  await hushed(() => withFetch(handler, async () => {
    assert.equal((await ask('POST', '/cloud/sites/hosting', { id: 'site1' })).status, 200);
    const name = env.kiln_cloud.row("SELECT name FROM hosting WHERE site_id = 'site1'").name;
    // Paid at the Kiln Cloud price, waiting for its move: the row as S1's notice leaves it.
    env.kiln_cloud.exec("UPDATE sites SET plan = 'cloud', status = 'active', stripe_subscription_id = 'sub_1', own_host = 'netlify', chosen_plan = 'cloud', move_state = 'waiting' WHERE id = 'site1'");
    gh.commit({ 'about.html': '<!doctype html><h1>About us, edited while waiting</h1>' });
    const res = await notice();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, published: 1 });
    assert.equal(cf.serve(name, '/about.html')?.bytes.toString(), '<!doctype html><h1>About us, edited while waiting</h1>');
    assert.equal(env.kiln_cloud.row("SELECT commit_sha FROM hosting WHERE site_id = 'site1'").commit_sha, gh.head());
  }));
});
