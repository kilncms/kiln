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
import { gitBlobSha, MOVE_SAID, copyStopped, notThisOne, GITHUB_OWN_FILES, MOVE_MESSAGE, FIRST_MESSAGE, HOSTING_MOVED, TURN_EVERY_MS, domainOnKiln, domainWaiting } from '../worker/own-move.js';
import { sweepHosting, pushNotice, publishSite, siteForHostingAddress } from '../worker/hosted.js';
import { afterMoves, movedPhase, OVERLAP_MS, REDIRECT_MS } from '../worker/own-moved.js';
import { movedTarget, MOVED_MODULE, kilnAddress } from '../worker/hosting.js';
import { refusedAddress } from '../worker/sitecheck.js';
import { siteHasAccess, noticeEndingHosting } from '../worker/cloud.js';
import { keepEditorsCurrent, setPreviews, finishCare } from '../worker/lookafter.js';
import { KILN_TAGS } from '../worker/prepare.js';
import { otherDay, fakeKV, withFetch, jsonRes } from './worker-harness.js';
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
  const hub = { repos: new Map(), writes: [], other: [], blobPosts: 0, failBlobAfter: Infinity, waitAfter: Infinity, host: null, users: new Map([[7, 'ada']]), cf: [] };
  // Stripe as the move asks it (billing.js stripeMovePaid): every subscription active, its latest invoice paid by
  // one charge of $4.99, unless a test says otherwise. `down` makes Stripe not answer.
  hub.stripe = { down: false, calls: [], sub: {}, invoice: {}, invoices: {}, charge: {}, disputes: {} };
  hub.add = (r) => { hub.repos.set(r.full.toLowerCase(), r); return r; };
  const stripe = (u) => {
    hub.stripe.calls.push(`${u.pathname}${u.search}`);
    if (hub.stripe.down) return jsonRes({ error: { message: 'down' } }, 500);
    let x = u.pathname.match(/^\/v1\/subscriptions\/(sub_\w+)$/);
    if (x) {
      const id = x[1], over = hub.stripe.sub[id] || {};
      if (over.missing) return jsonRes({ error: { message: 'No such subscription' } }, 404);
      const inv = { id: `in_${id}`, status: 'paid', amount_paid: 499, ...(hub.stripe.invoice[id] || {}) };
      return jsonRes({ id, status: 'active', cancel_at_period_end: false, cancel_at: null, ...over, latest_invoice: u.searchParams.get('expand[]') === 'latest_invoice' ? inv : inv.id });
    }
    if (u.pathname === '/v1/invoice_payments') {
      const id = String(u.searchParams.get('invoice') || '').replace(/^in_/, '');
      const ch = { id: `ch_${id}`, amount: 499, amount_refunded: 0, refunded: false, disputed: false, ...(hub.stripe.charge[id] || {}) };
      const expanded = u.searchParams.getAll('expand[]').includes('data.payment.payment_intent.latest_charge');
      return jsonRes({ data: [{ status: 'paid', payment: { type: 'payment_intent', payment_intent: { id: `pi_${id}`, latest_charge: expanded ? ch : ch.id } } }] });
    }
    if (u.pathname === '/v1/disputes') return jsonRes({ data: hub.stripe.disputes[u.searchParams.get('charge')] || [] });
    if (u.pathname === '/v1/invoices') return jsonRes({ data: hub.stripe.invoices[u.searchParams.get('subscription')] || [], has_more: false });
    return jsonRes({ error: { message: 'Unrecognized request URL' } }, 404);
  };
  hub.handler = async (url, init = {}) => {
    const u = new URL(url);
    const m = init.method || 'GET', auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
    if (u.origin === HOST || u.origin === TEMP) {
      const page = hub.host && hub.host(u.origin, u.pathname);
      return page ? new Response(page, { status: 200, headers: { 'Content-Type': u.pathname.endsWith('.js') ? 'text/javascript' : 'text/html' } }) : new Response('Not found', { status: 404 });
    }
    if (u.hostname === 'api.stripe.com') return stripe(u);
    if (u.hostname === 'api.cloudflare.com') {
      const form = init.body && typeof init.body.get === 'function' ? init.body : null;
      const meta = form && form.get('metadata'), mod = form && form.get('moved.js');
      hub.cf.push({ m, path: u.pathname.replace(/^\/client\/v4\/accounts\/[^/]+/, '') + u.search, meta: meta ? JSON.parse(meta) : null, module: mod ? await mod.text() : null });
      return jsonRes({ success: true, result: {} });
    }
    if (u.hostname !== 'api.github.com') { hub.other.push(url); return jsonRes({}, 500); }
    const p = u.pathname;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    const who = p.match(/^\/user\/(\d+)$/);
    if (who && m === 'GET') { hub.lookedUpUser = (hub.lookedUpUser || 0) + 1; if (auth !== 'Bearer keep-token') return jsonRes({}, 401); return hub.users.has(Number(who[1])) ? jsonRes({ id: Number(who[1]), login: hub.users.get(Number(who[1])) }) : jsonRes({ message: 'Not Found' }, 404); }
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
      if (++hub.blobPosts > hub.waitAfter) return new Response(JSON.stringify({ message: 'You have exceeded a secondary rate limit.' }), { status: 403, headers: { 'Content-Type': 'application/json', 'retry-after': '60', 'x-ratelimit-remaining': '4808' } });
      if (hub.blobPosts > hub.failBlobAfter) return jsonRes({ message: 'Server Error' }, 500);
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
/** The time between two turns of the copy has passed, and any wait GitHub asked for is over. */
const later = (w, ms = TURN_EVERY_MS) => { w.env.kiln_cloud.exec('UPDATE own_moves SET updated_at = updated_at - ?', ms); w.kv.map.delete('ownmovewait:site-1'); };
/** Copies until the step is not `copying` any more (a big site takes more than one turn). */
async function copyAll(w) { let out = await go(w); for (let i = 0; i < 20 && out.json?.move?.step === 'copying' && out.status === 200; i++) { later(w); out = await go(w); } return out; }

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

test('cut off right after the site moved: the five-minute job brings what was left behind, and a scheduled publish waits for it', { skip: d1Skip }, async () => {
  const w = world('on'), tok = `atok:${'a'.repeat(64)}`, kept = async (k) => JSON.parse(await w.kv.get(k));
  const due = Date.now() - 1000;
  await w.kv.put(tok, JSON.stringify({ id: 'tok1', repo: FROM, name: 'Menu helper', kind: 'suggest', readonly: true, created: 1, exp: null }), { metadata: { repo: FROM } });
  await w.kv.put(`sug:${FROM}:aaaaaaaaaaaa`, JSON.stringify({ id: 'aaaaaaaaaaaa', page: 'index.html', status: 'open' }));
  await w.kv.put('sched:one', JSON.stringify({ repo: FROM, path: 'index.html', branch: 'main', kept: 'acct-1', at: due, edits: [] }));
  await start(w);
  await name(w);
  const list = w.env.KILN.list;
  w.env.KILN.list = async (o) => { if (o.prefix === 'atok:') throw new Error('cut off'); return list.call(w.env.KILN, o); };
  assert.equal((await host(w)).json.move.step, 'done', 'the move itself is done');
  assert.equal((await kept(tok)).repo, FROM);
  assert.deepEqual({ ...(await kept(`carry:${FROM}`)), at: 0 }, { to: TO, branch: 'main', was: 'main', at: 0 });

  const run = () => hushed(() => withFetch(w.hub.handler, () => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, w.env)));
  await run();   // still cut off: the publish that is due is not taken for one of a site that is gone
  assert.equal((await kept('sched:one')).repo, FROM);
  w.env.KILN.list = list;
  await run();
  assert.equal((await kept(tok)).repo, TO);
  assert.equal((await kept(`sug:${TO}:aaaaaaaaaaaa`)).page, 'index.html');
  assert.equal(await w.kv.get(`carry:${FROM}`), null);

  // A move that never got as far as the row leaves its note for a day, and touches nothing.
  await w.kv.put(`atok:${'c'.repeat(64)}`, JSON.stringify({ id: 'tok3', repo: 'kiln-sites/stays', created: 1 }));
  await w.kv.put('carry:kiln-sites/stays', JSON.stringify({ to: 'ada/not-there', branch: 'main', was: 'main', at: Date.now() }));
  await run();
  assert.equal((await kept(`atok:${'c'.repeat(64)}`)).repo, 'kiln-sites/stays');
  assert.ok(await w.kv.get('carry:kiln-sites/stays'));
  await w.kv.put('carry:kiln-sites/stays', JSON.stringify({ to: 'ada/not-there', branch: 'main', was: 'main', at: Date.now() - 25 * 3600e3 }));
  await run();
  assert.equal(await w.kv.get('carry:kiln-sites/stays'), null);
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
  w.env.OPERATOR_TIMEZONE = otherDay();
  w.kv.map.set(`people:${FROM}`, JSON.stringify([{ email: 'bo@example.com', name: 'Bo', role: 'editor', days: 30 }]));
  // What waited on the site, and an assistant that may write to it: all of it by the old repository's name.
  const tok = 'a'.repeat(64), other = 'b'.repeat(64);
  await w.kv.put(`atok:${tok}`, JSON.stringify({ id: 'tok1', repo: FROM, rid: 1, name: 'Menu helper', paths: [''], keys: [], kind: 'suggest', readonly: true, created: 1, exp: null }), { metadata: { repo: FROM } });
  await w.kv.put(`atok:${other}`, JSON.stringify({ id: 'tok2', repo: 'eve/shop', rid: 9, name: 'Other', paths: [''], keys: [], readonly: false, created: 1, exp: null }), { metadata: { repo: 'eve/shop' } });
  await w.kv.put(`sug:${FROM}:aaaaaaaaaaaa`, JSON.stringify({ id: 'aaaaaaaaaaaa', page: 'index.html' }));
  await w.kv.put('sched:one', JSON.stringify({ repo: FROM, path: 'index.html', branch: 'main', kept: 'acct', admin: true, at: Date.now() + 9e7, edits: [] }));
  await w.kv.put('sched:draft', JSON.stringify({ repo: FROM, path: 'index.html', branch: 'draft', kept: 'acct', at: Date.now() + 9e7, edits: [] }));
  await w.kv.put('sched:two', JSON.stringify({ repo: 'eve/shop', path: 'index.html', branch: 'live', at: Date.now() + 9e7, edits: [] }));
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
  const kept = async (k) => JSON.parse(await w.kv.get(k));
  const moved = await kept(`atok:${tok}`);
  assert.deepEqual([moved.repo, moved.rid, moved.kind, moved.name], [TO, undefined, 'suggest', 'Menu helper'], 'an assistant goes on with the site, not with the old files');
  assert.deepEqual((await kept(`atok:${other}`)).repo, 'eve/shop', 'and no other site’s token is touched');
  assert.equal((await kept(`sug:${TO}:aaaaaaaaaaaa`)).page, 'index.html', 'what waits for a yes comes along');
  assert.equal(await w.kv.get(`sug:${FROM}:aaaaaaaaaaaa`), null);
  const post = await kept('sched:one');
  assert.deepEqual([post.repo, post.branch, post.kept], [TO, 'main', undefined], 'a scheduled publish goes to the new files');
  const draft = await kept('sched:draft');
  assert.deepEqual([draft.repo, draft.branch], [TO, 'draft'], 'one for another branch does not go live by moving');
  assert.equal((await kept('sched:two')).repo, 'eve/shop');
  assert.equal(await w.kv.get(`carry:${FROM}`), null, 'and nothing is left to bring');
  for (const k of [`firstseen:${HOST}`, 'firstseen:repo:600', 'firstseen:gh:7']) assert.ok(w.kv.map.get(k), k);
  const hostingAfter = { ...w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').get() };
  assert.equal(hostingAfter.state, HOSTING_MOVED, "Kiln's hosting jobs leave the moved site alone");
  for (const k of ['name', 'url', 'commit_sha', 'files', 'deployed_at']) assert.equal(hostingAfter[k], hostingBefore[k], `the temporary address stays up with its last files (${k})`);
  const said = w.notes.map(decoded).join('\n');
  assert.match(said, /has moved to ada\/oak-bakery, and Netlify publishes it at https:\/\/oak-bakery\.netlify\.app/);
  assert.match(said, /Kiln did not touch it/);
  // The days in it are the operator's.
  const dayThere = (days) => new Intl.DateTimeFormat('en-CA', { timeZone: w.env.OPERATOR_TIMEZONE }).format(m.done_at + days * 86400e3);
  assert.ok(said.includes(`keeps the copy up until ${dayThere(7)}, then`) && said.includes(`which is from ${dayThere(30)}.`), said);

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
  later(w);
  const third = await go(w);
  assert.equal(third.json.move.step, 'host');
  assert.equal(w.dest.head, head);
  assert.equal(writesTo(w, TO).length, writes, 'nothing written at all');
  assert.equal(moveRow(w.env).copy_commit, head);
});

test('another repository named while the first is being checked: nothing of the first one\'s checks counts for the second, and a site never takes a repository that is somebody else\'s', { skip: d1Skip }, async () => {
  const VIC = 'vic/cafe', page = `<!doctype html><head>${TAGS}</head><h1 data-cms="t">Vic's cafe</h1>`;
  // At every place in the first request where GitHub is asked about Ada's repository or the kept one, in turn, the second request comes in.
  for (let nth = 1; nth <= 12; nth++) {
    const w = world('on');
    const vic = w.hub.add(repoOf(VIC, { id: 700, ownerId: 99, files: { 'index.html': page } }));
    addAccount(w.env, { id: 'acct-vic', github_id: 99, github_login: 'vic' });
    addSite(w.env, { id: 'site-vic', account_id: 'acct-vic', plan: 'cloud', status: 'active', repo: VIC, origin: 'https://cafe.example', stripe_subscription_id: 'sub_2' });
    w.kv.map.set(`people:${FROM}`, JSON.stringify([{ email: 'mallory@example.com', name: 'M', role: 'editor', days: 30, paths: [''] }]));
    await start(w);
    assert.equal((await name(w, VIC)).json.code, 'not_yours', 'named plainly it is refused');
    const base = w.hub.handler;
    let seen = 0, second = null;
    w.hub.handler = async (url, init = {}) => {
      const u = new URL(url);
      if (u.hostname === 'api.github.com' && (u.pathname.startsWith(`/repos/${TO}`) || u.pathname.startsWith(`/repos/${FROM}`)) && ++seen === nth) {
        second = await worker.fetch(new Request('https://worker.example/cloud/sites/move/repo', {
          method: 'POST', headers: { Authorization: `Bearer ${ADA}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ site: 'site-1', repo: VIC }) }), w.env);
      }
      return base(url, init);
    };
    await name(w, TO);
    assert.ok(second, `the second request came in at call ${nth}`);
    const row = moveRow(w.env);
    assert.ok(!(row.repo === VIC && (row.repo_id !== null || row.copy_commit || row.checked_head)), `call ${nth}: ${JSON.stringify(row)}`);
    // Whatever the row says now, her own host names the other customer's repository, and she carries on.
    w.hub.host = (origin, path) => (path === '/' ? `<!doctype html><head>${TAGS}</head>` : `window.KILN = { repo: "${VIC}" };`);
    later(w); await go(w); later(w); await host(w); lookAgain(w); await go(w);
    assert.equal(siteRow(w.env).repo, FROM, `call ${nth}: her site is where it was`);
    assert.equal(w.kv.map.get(`people:${VIC}`), undefined, 'nobody of hers is on the other customer\'s list');
    assert.equal(vic.read('index.html'), page);
    assert.deepEqual(writesTo(w, VIC), []);
  }
});

test('a row that already holds somebody else\'s name beside a finished copy does not finish: whose repository it is, is asked again right before the site takes its name', { skip: d1Skip }, async () => {
  const VIC = 'vic/cafe', w = world('on');
  w.hub.add(repoOf(VIC, { id: 700, ownerId: 99, files: { 'index.html': 'x' } }));
  await start(w); await name(w); later(w); await copyAll(w);
  w.env.kiln_cloud.exec('UPDATE own_moves SET repo = ?', VIC);
  w.hub.host = (origin, path) => (path === '/' ? `<!doctype html><head>${TAGS}</head>` : `window.KILN = { repo: "${VIC}" };`);
  const out = await host(w);
  assert.equal(out.json.code || out.json.move?.stop, 'not_yours', out.text);
  assert.equal(siteRow(w.env).repo, FROM);
  // Nor when it is hers but another one than the copy went into.
  w.hub.add(repoOf('ada/other', { id: 601, files: { 'index.html': 'x' } }));
  w.env.kiln_cloud.exec("UPDATE own_moves SET repo = 'ada/other', stop = NULL");
  w.hub.host = (origin, path) => (path === '/' ? `<!doctype html><head>${TAGS}</head>` : 'window.KILN = { repo: "ada/other" };');
  lookAgain(w);
  const next = await host(w);
  assert.equal(siteRow(w.env).repo, FROM, next.text);
});

test('a big site is copied in turns, each carrying on where the last stopped, and no sooner than GitHub can take it', { skip: d1Skip }, async () => {
  const w = world('on', { files: keptFiles(60) });
  await start(w);
  const first = await name(w);
  assert.equal(first.status, 200, first.text);
  assert.deepEqual([first.json.move.step, first.json.move.files.done, first.json.move.files.all], ['copying', 24, 60]);
  assert.ok(first.json.wait > 15 && first.json.wait <= 20, `the answer says when the next turn may start (${first.json.wait})`);
  // Asked sooner, the service asks GitHub nothing and says how long is left.
  const blobs = w.hub.blobPosts, soon = await go(w);
  assert.equal(soon.status, 200);
  assert.deepEqual([soon.json.move.step, soon.json.move.files.done, soon.json.move.stop], ['copying', 24, null]);
  assert.ok(soon.json.wait > 0);
  assert.equal(w.hub.blobPosts, blobs);
  assert.equal(soon.calls.length, 0, 'nothing asked of GitHub');
  later(w);
  const second = await go(w);
  assert.deepEqual([second.json.move.step, second.json.move.files.done], ['copying', 48]);
  later(w);
  const last = await go(w);
  assert.deepEqual([last.json.move.step, last.json.move.files.done, last.json.wait], ['host', 60, undefined]);
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, 'first']);
  assert.equal(w.dest.paths().length, 62);
});

test('a page opened after a stop reads its sentence, for every stop kept on the row', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  w.hub.failBlobAfter = 5;
  await name(w);
  assert.equal((await read(w)).json.move.said, copyStopped(5, 14));
  for (const code of ['changed', 'too_big', 'file_too_big', 'not_empty']) {
    w.env.kiln_cloud.exec('UPDATE own_moves SET stop = ?', code);
    assert.equal((await read(w)).json.move.said, MOVE_SAID[code], code);
  }
  w.env.kiln_cloud.exec("UPDATE own_moves SET stop = 'constructor'");
  assert.equal((await read(w)).json.move.said, null, 'a code with no sentence says nothing');
  w.env.kiln_cloud.exec('UPDATE own_moves SET stop = NULL');
  assert.equal((await read(w)).json.move.said, null);
});

test('GitHub not answering while the files are copied: the sentence says the files copied so far are kept, now and to a page opened later', { skip: d1Skip }, async () => {
  const KEPT = 'GitHub did not answer just now. The files copied so far are kept. Please carry on in a minute.';
  const w = world('on', { files: keptFiles(60) });
  await start(w);
  assert.equal((await name(w)).json.move.files.done, 24);
  later(w);
  const real = w.hub.handler;
  w.hub.handler = (url, init) => (/\/git\/ref\/heads\//.test(String(url)) ? Promise.reject(new Error('socket hang up')) : real(url, init));
  const r = await go(w);
  assert.deepEqual([r.status, r.json.code, r.json.error], [503, 'try_again', KEPT]);
  assert.deepEqual([r.json.move.files.done, r.json.move.said], [24, KEPT]);
  assert.equal((await read(w)).json.move.said, KEPT);
  w.hub.handler = real;
  later(w);
  assert.equal((await go(w)).json.move.files.done, 48);
  // At any other step nothing was changed, and it says so.
  w.env.kiln_cloud.exec("UPDATE own_moves SET step = 'install', stop = 'try_again'");
  assert.equal((await read(w)).json.move.said, MOVE_SAID.try_again);
});

test('Carry on after a stop, and GitHub asks for time: the old stop is gone from the row', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  w.hub.failBlobAfter = 5;
  assert.equal((await name(w)).json.code, 'copy_stopped');
  w.hub.failBlobAfter = Infinity; w.hub.waitAfter = w.hub.blobPosts;   // the very next file is refused with retry-after 60
  const held = await go(w);
  assert.equal(held.status, 200, held.text);
  assert.equal(held.json.wait, 60);
  assert.deepEqual([held.json.move.stop, held.json.move.said], [null, null]);
  assert.equal(moveRow(w.env).stop, null);
  assert.equal((await read(w)).json.move.stop, null);
});

test('two tabs ask for the next turn at once: one copies, the other is told to wait and stops nothing', { skip: d1Skip }, async () => {
  const w = world('on', { files: keptFiles(60) });
  await start(w);
  await name(w);
  later(w);
  const before = w.hub.blobPosts;
  const both = await Promise.all([go(w), go(w)]);
  assert.deepEqual(both.map(r => r.status), [200, 200]);
  assert.equal(w.hub.blobPosts - before, 24, 'one turn of files, not two');
  assert.deepEqual(both.map(r => r.json.move.stop), [null, null]);
  assert.ok(both.every(r => r.json.wait > 0));
  later(w);
  assert.equal((await go(w)).json.move.step, 'host');
});

test('GitHub asks for a wait while the files are copied: no stop, the answer says how long, and the copy carries on from there', { skip: d1Skip }, async () => {
  const w = world('on');
  await start(w);
  w.hub.waitAfter = 5;   // GitHub's own words, met by a real move on 21 December: 403, retry-after 60
  const held = await name(w);
  assert.equal(held.status, 200, held.text);
  assert.deepEqual([held.json.move.step, held.json.move.files.done, held.json.move.stop, held.json.wait], ['copying', 5, null, 60]);
  assert.equal(held.json.code, undefined);
  assert.equal((await read(w)).json.move.stop, null, 'coming back to the page shows no stop');
  // A minute has not passed: nothing is asked of GitHub, even once the time between two turns is over.
  w.env.kiln_cloud.exec('UPDATE own_moves SET updated_at = updated_at - ?', TURN_EVERY_MS);
  const soon = await go(w);
  assert.equal(soon.calls.length, 0);
  assert.ok(soon.json.wait > 50);
  w.hub.waitAfter = Infinity; later(w);
  const on = await go(w);
  assert.equal(on.json.move.step, 'host', on.text);
  assert.deepEqual(w.dest.history(), [MOVE_MESSAGE, 'first'], 'one commit');
  assert.equal(w.dest.paths().length, 16, "14 files, GitHub's README and the settings file");
});

test('files already in the repository cost no turn: carrying an edit across after the copy is one turn, however big the site', { skip: d1Skip }, async () => {
  const w = world('on', { files: keptFiles(60) });
  await start(w); await name(w); later(w);
  assert.equal((await copyAll(w)).json.move.step, 'host');
  w.source.write({ 'page-07.html': '<!doctype html><p>Changed</p>' }, 'an edit');
  const h = await host(w);
  assert.equal(h.status, 200, h.text);
  assert.notEqual(h.json.move.step, 'copying');
  assert.equal(w.dest.read('page-07.html'), '<!doctype html><p>Changed</p>');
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
  for (const [repo, code] of [['nonsense', 'bad_repo'], ['a/b/c', 'bad_repo'], ['../x', 'bad_repo'], [42, 'bad_repo'], [FROM, 'in_keep_org']]) {
    const r = await name(v, repo);
    assert.equal(r.json.code, code, String(repo));
    assert.equal(r.calls.length, 0, 'GitHub is not asked');
  }
  // Whose it is comes first (review L7): a repository of another GitHub account gets one answer, whether it exists,
  // has Kiln's app on it, or is used by a site on Kiln, and Kiln's app is never asked about it.
  addSite(v.env, { id: 'site-7', account_id: 'acct-2', repo: 'bob/used', origin: 'https://bob.example' });
  v.hub.add(repoOf('bob/installed', { id: 710, ownerId: 70, files: { 'README.md': '#' } }));
  for (const repo of ['bob/used', 'bob/nothing-here', 'bob/installed']) {
    const r = await name(v, repo);
    assert.equal(r.json.code, 'not_yours', repo);
    assert.equal(r.json.error, MOVE_SAID.not_yours, repo);
    assert.deepEqual(r.calls.map(c => new URL(c.url).pathname).filter(x => x.startsWith('/repos/')), [], `Kiln's app is not asked about ${repo}`);
  }
  // A login renamed since it was connected: GitHub's number says whose it is.
  v.env.kiln_cloud.exec("UPDATE accounts SET github_login = 'ada-old' WHERE id = 'acct-1'");
  assert.equal((await name(v, 'ada/NAMED')).json.code, 'not_installed', 'still the person\'s, so the next check speaks');
  v.env.kiln_cloud.exec("UPDATE accounts SET github_login = 'ada' WHERE id = 'acct-1'");
  // The person's own repository that another site uses, or another move holds: said once it is known to be theirs.
  for (const full of ['ada/named', 'ada/used']) v.hub.add(repoOf(full, { id: full.length + 800, files: { 'README.md': '#' } }));
  for (const repo of ['ada/NAMED', 'Ada/Used']) assert.equal((await name(v, repo)).json.code, 'repo_taken', repo);
  assert.deepEqual(writesTo(v, 'ada/named').concat(writesTo(v, 'ada/used')), []);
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
  w.hub.users.set(99, 'bea');
  await start(w);
  const squat = await name(w, 'bea/site');
  assert.equal(squat.json.code, 'not_yours', 'somebody else\'s repository is refused');
  assert.deepEqual(writesTo(w, 'bea/site'), []);
  assert.equal((await start(w, 'site-b', 'bea-google')).status, 200);
  const mine = await call(w, 'POST', '/cloud/sites/move/repo', { site: 'site-b', repo: 'bea/site' }, 'bea-google');
  assert.equal(mine.status, 200, mine.text);
  assert.equal(mine.json.move.step, 'host', 'the owner moves into their own repository');
  const again = await name(w, 'bea/site');
  assert.equal(again.json.code, 'not_yours', 'to anybody else it is somebody else\'s, with no hint that a site uses it (review L7)');
  assert.deepEqual(again.calls.map(c => new URL(c.url).pathname).filter(x => x.startsWith('/repos/')), []);
  assert.equal(moveRow(w.env, 'site-b').step, 'host', 'and the owner\'s move holds it');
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

test('paid is asked of Stripe at the start and before the last step: refunded in full, disputed, cancelling or unpaid is not paid; Stripe down is "try again"; no mark is kept', { skip: d1Skip }, async () => {
  // At the start: two calls to Stripe, only on the first press; reading where the move stands asks nothing.
  const w = world('on');
  w.hub.stripe.charge.sub_1 = { amount_refunded: 100 };
  const first = await start(w);
  assert.equal(first.status, 200, 'a partial refund leaves it paid');
  // S3a review L9: the subscription's paid invoices are always listed, so every charge of the period paid now is checked.
  assert.deepEqual(w.hub.stripe.calls, ['/v1/subscriptions/sub_1?expand[]=latest_invoice', '/v1/invoices?subscription=sub_1&status=paid&limit=100', '/v1/invoice_payments?invoice=in_sub_1&expand[]=data.payment.payment_intent.latest_charge&expand[]=data.payment.charge']);
  await start(w); await read(w);
  assert.equal(w.hub.stripe.calls.length, 3, 'asked once, as the move starts');
  // Refunded in full after the start: the copy may go across, but the row never changes.
  await name(w);
  assert.equal(w.hub.stripe.calls.length, 3, 'the checks and the copy ask Stripe nothing');
  w.hub.stripe.charge.sub_1 = { refunded: true, amount_refunded: 499 };
  const late = await host(w);
  assert.equal(late.status, 403);
  assert.equal(late.json.code, 'paid_first');
  assert.equal(moveRow(w.env).step, 'checking');
  assert.equal(siteRow(w.env).kept, 1, 'the row did not change');
  assert.equal({ ...w.env.kiln_cloud.db.prepare('SELECT state FROM hosting').get() }.state, 'live');
  // Paid again (the operator's mistake undone at Stripe): nothing to clear here, the move finishes.
  w.hub.stripe.charge.sub_1 = {};
  lookAgain(w);
  assert.equal((await go(w)).json.move.step, 'done');

  const refusedAtStart = async (set, why) => {
    const x = world('on');
    set(x.hub.stripe);
    const r = await start(x);
    assert.equal(r.status, 403, why);
    assert.equal(r.json.code, 'paid_first', why);
    assert.equal(r.json.error, MOVE_SAID.paid_first, why);
    assert.equal(moveRow(x.env), null, why);
    return x;
  };
  await refusedAtStart((st) => { st.charge.sub_1 = { refunded: true, amount_refunded: 499 }; }, 'refunded in full');
  await refusedAtStart((st) => { st.charge.sub_1 = { disputed: true }; st.disputes.ch_sub_1 = [{ id: 'dp_1', status: 'needs_response' }]; }, 'an open dispute');
  await refusedAtStart((st) => { st.charge.sub_1 = { disputed: true }; st.disputes.ch_sub_1 = [{ id: 'dp_1', status: 'lost' }]; }, 'a lost dispute');
  await refusedAtStart((st) => { st.charge.sub_1 = { disputed: true }; st.disputes.ch_sub_1 = [{ id: 'dp_1', status: 'warning_needs_response' }]; }, 'an open inquiry');
  // Review N2: refunded in full, then disputed, then the dispute won: still refunded, so still not paid.
  await refusedAtStart((st) => { st.charge.sub_1 = { refunded: true, amount_refunded: 499, disputed: true }; st.disputes.ch_sub_1 = [{ id: 'dp_1', status: 'won' }]; }, 'refunded, then a dispute won');
  await refusedAtStart((st) => { st.sub.sub_1 = { cancel_at_period_end: true }; }, 'set to end');
  await refusedAtStart((st) => { st.sub.sub_1 = { status: 'past_due' }; }, 'past due at Stripe');
  await refusedAtStart((st) => { st.invoice.sub_1 = { status: 'open' }; }, 'latest invoice not paid');
  // Review L1: a $0 latest invoice does not hide an earlier refund or dispute: the last invoice that charged is checked.
  await refusedAtStart((st) => { st.invoice.sub_1 = { amount_paid: 0 }; st.invoices.sub_1 = [{ id: 'in_zero', amount_paid: 0 }, { id: 'in_before', amount_paid: 499 }]; st.charge.before = { refunded: true, amount_refunded: 499 }; }, 'a $0 invoice after a refund in full');
  await refusedAtStart((st) => { st.invoice.sub_1 = { amount_paid: 0 }; st.invoices.sub_1 = [{ id: 'in_before', amount_paid: 499 }]; st.charge.before = { disputed: true }; st.disputes.ch_before = [{ id: 'dp_1', status: 'lost' }]; }, 'a $0 invoice after a lost dispute');
  await refusedAtStart((st) => { st.sub.sub_1 = { missing: true }; }, 'no such subscription');
  for (const [set, why] of [[(st) => { st.charge.sub_1 = { disputed: true }; st.disputes.ch_sub_1 = [{ id: 'dp_1', status: 'won' }]; }, 'a dispute Kiln won'],
    [(st) => { st.charge.sub_1 = { disputed: true }; st.disputes.ch_sub_1 = [{ id: 'dp_1', status: 'warning_closed' }]; }, 'an inquiry that closed'],
    [(st) => { st.invoice.sub_1 = { amount_paid: 0 }; }, 'paid in full by a discount'],
    [(st) => { st.invoice.sub_1 = { amount_paid: 0 }; st.invoices.sub_1 = [{ id: 'in_before', amount_paid: 499 }]; }, 'a $0 invoice after a charge that stands']]) {
    const x = world('on');
    set(x.hub.stripe);
    assert.equal((await start(x)).status, 200, why);
  }

  // Review N1: the account's Stripe customer pays for two sites; the subscription is asked, not the customer.
  const two = world('on');
  two.env.kiln_cloud.exec("UPDATE sites SET stripe_customer_id = 'cus_1' WHERE id = 'site-1'");
  addSite(two.env, { id: 'site-2', plan: 'managed', status: 'active', repo: 'ada/second', origin: 'https://second.example', stripe_subscription_id: 'sub_2' });
  two.env.kiln_cloud.exec("UPDATE sites SET stripe_customer_id = 'cus_1' WHERE id = 'site-2'");
  two.hub.stripe.charge.sub_1 = { refunded: true, amount_refunded: 499 };
  assert.equal((await start(two)).json.code, 'paid_first');

  // Stripe not answering: a calm "try again", nothing written, at the start and at the last step.
  const down = world('on');
  down.hub.stripe.down = true;
  const r = await start(down);
  assert.equal(r.status, 503);
  assert.equal(r.json.code, 'billing_try_again');
  assert.equal(r.json.error, MOVE_SAID.billing_try_again);
  assert.equal(moveRow(down.env), null);
  down.hub.stripe.down = false;
  await start(down); await name(down);
  down.hub.stripe.down = true;
  const stuck = await host(down);
  assert.equal(stuck.status, 503);
  assert.equal(stuck.json.code, 'billing_try_again');
  assert.equal(siteRow(down.env).kept, 1);
  down.hub.stripe.down = false;
  lookAgain(down);
  assert.equal((await go(down)).json.move.step, 'done');

  // A refund or dispute notice from Stripe leaves no mark behind (nothing to clear by hand).
  const n = world('on');
  n.env.kiln_cloud.exec("UPDATE sites SET stripe_customer_id = 'cus_1' WHERE id = 'site-1'");
  const body = JSON.stringify({ id: 'evt_move_1', object: 'event', type: 'charge.refunded', created: Math.floor(Date.now() / 1000), data: { object: { id: 'ch_1', object: 'charge', customer: 'cus_1', amount: 499, currency: 'usd', refunded: true, amount_refunded: 499 } } });
  const t = Math.floor(Date.now() / 1000);
  const header = `t=${t},v1=${createHmac('sha256', 'whsec').update(`${t}.${body}`).digest('hex')}`;
  assert.equal((await hushed(() => worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), n.env))).status, 200);
  assert.deepEqual([...n.kv.map.keys()].filter(k => k.startsWith('movepaidback:')), []);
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

// ─── After the move (own-moved.js, migration 0037): 7 days as it is, 30 days of redirect, then down ─────────────

const DAY = 86400 * 1000;
/** A world whose site-1 has moved, beside site-2: a hosted site that has not moved, and site-3: one whose plan ended long ago. */
async function movedWorld() {
  const w = world('on');
  await start(w); await name(w);
  assert.equal((await host(w)).json.move.step, 'done');
  addSite(w.env, { id: 'site-2', plan: 'managed', status: 'active', repo: 'ada/second', origin: 'https://second.kiln-sites.workers.dev' });
  addSite(w.env, { id: 'site-3', plan: 'managed', status: 'canceled', repo: 'ada/third', origin: 'https://third.kiln-sites.workers.dev' });
  w.env.kiln_cloud.exec("UPDATE sites SET access_until = 1 WHERE id = 'site-3'");
  for (const [id, n] of [['site-2', 'second'], ['site-3', 'third']]) w.env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, commit_sha, created_at, updated_at) VALUES (?, ?, ?, 'live', 'abc', 1, 1)", id, n, `https://${n}.kiln-sites.workers.dev`);
  return { ...w, doneAt: moveRow(w.env).done_at };
}
const rowsOf = (env, ids = ['site-2', 'site-3']) => ids.map(id => [{ ...env.kiln_cloud.db.prepare('SELECT * FROM sites WHERE id = ?').get(id) }, { ...env.kiln_cloud.db.prepare('SELECT * FROM hosting WHERE site_id = ?').get(id) }]);
const job = (w, now) => hushed(() => withFetch(w.hub.handler, () => afterMoves(w.env, { hasAccess: siteHasAccess, now })));
const editorAt = (w, origin, now) => siteForHostingAddress(w.env, origin, (s) => siteHasAccess(s, now), now);

test('after the move: 7 days as it is, then the temporary address sends visitors to the verified address for 30 days, then it comes down; a site that has not moved sees nothing; a rerun changes nothing', { skip: d1Skip }, async () => {
  const w = await movedWorld();
  const others = rowsOf(w.env), notes = w.notes.length, writes = w.hub.writes.length;
  // The overlap: nothing is done, and the editor at the temporary address still answers.
  assert.deepEqual(await job(w, w.doneAt + 7 * DAY - 1), { redirected: 0, down: 0, failed: 0 });
  assert.deepEqual(w.hub.cf, []);
  assert.equal((await editorAt(w, TEMP, w.doneAt + 7 * DAY - 1))?.repo, TO);
  // Day 7: one upload, the redirect program alone, the verified address as a setting.
  assert.deepEqual(await job(w, w.doneAt + 7 * DAY), { redirected: 1, down: 0, failed: 0 });
  assert.equal(w.hub.cf.length, 1);
  const put = w.hub.cf[0];
  assert.equal(put.m, 'PUT');
  assert.equal(put.path, '/workers/scripts/oak-bakery');
  assert.equal(put.meta.main_module, 'moved.js');
  assert.deepEqual(put.meta.bindings, [{ type: 'plain_text', name: 'KILN_MOVED_TO', text: `${HOST}/` }]);
  assert.equal(put.meta.assets, undefined, 'no files: the copy is no longer served');
  assert.equal(put.module, MOVED_MODULE);
  assert.ok(moveRow(w.env).redirect_at);
  assert.equal(await editorAt(w, TEMP, w.doneAt + 7 * DAY), null, 'the editor at the temporary address stops with the overlap');
  // What the program answers: the same path at the verified address, and never anywhere else.
  const program = (await import(`data:text/javascript,${encodeURIComponent(put.module)}`)).default;
  for (const [path, want] of [['/', `${HOST}/`], ['/about.html?x=1', `${HOST}/about.html?x=1`], ['//evil.example/a', `${HOST}/evil.example/a`], ['/\\evil.example', `${HOST}/evil.example`]]) {
    const res = program.fetch(new Request(`${TEMP}${path}`), { KILN_MOVED_TO: put.meta.bindings[0].text });
    assert.equal(res.status, 301, path);
    assert.equal(res.headers.get('location'), want, path);
    assert.equal(new URL(res.headers.get('location')).origin, HOST, path);
  }
  // A rerun changes nothing.
  const after = moveRow(w.env);
  assert.deepEqual(await job(w, w.doneAt + 20 * DAY), { redirected: 0, down: 0, failed: 0 });
  assert.equal(w.hub.cf.length, 1);
  assert.deepEqual(moveRow(w.env), after);
  // Day 37: the Worker goes, then the hosting row; the site's row is untouched.
  assert.deepEqual(await job(w, w.doneAt + 37 * DAY), { redirected: 0, down: 1, failed: 0 });
  assert.deepEqual(w.hub.cf.slice(1).map(c => `${c.m} ${c.path}`), ['DELETE /workers/scripts/oak-bakery?force=true']);
  assert.equal(w.env.kiln_cloud.db.prepare("SELECT COUNT(*) n FROM hosting WHERE site_id = 'site-1'").get().n, 0);
  assert.ok(moveRow(w.env).down_at);
  assert.deepEqual(siteRow(w.env), { kept: 0, repo: TO, origin: HOST, plan: 'cloud', move_state: 'done', own_host: 'netlify' });
  assert.deepEqual(await job(w, w.doneAt + 60 * DAY), { redirected: 0, down: 0, failed: 0 });
  assert.equal(w.hub.cf.length, 2);
  // Beside it, the hosted site and the ended one that have not moved: not one byte changed, not one call made for them, no email.
  assert.deepEqual(rowsOf(w.env), others);
  assert.ok(!w.hub.cf.some(c => /second|third/.test(c.path)));
  assert.equal(w.notes.length, notes);
  assert.equal(w.hub.writes.length, writes, 'nothing written into any repository by the job');
});

test('the redirect target is only ever the verified https address', { skip: d1Skip }, async () => {
  assert.equal(movedTarget('https://oak-bakery.netlify.app'), 'https://oak-bakery.netlify.app/');
  assert.equal(movedTarget('https://ada.github.io/oak-bakery/'), 'https://ada.github.io/oak-bakery/');
  for (const bad of ['http://oak.example', 'https://u:p@oak.example', 'https://oak.example/x', 'https://oak.example/?q=1', 'https://oak.example/#x', 'javascript:alert(1)', 'https://ada.github.io/a/b/', '', null, 'https://127.0.0.1', 'https://localhost']) {
    assert.equal(movedTarget(bad, refusedAddress), null, String(bad));
  }
  // An address on record that is no longer a safe target: never redirected to; the address still comes down at day 37.
  const w = await movedWorld();
  w.env.kiln_cloud.exec("UPDATE own_moves SET host_origin = 'http://evil.example' WHERE site_id = 'site-1'");
  assert.deepEqual(await job(w, w.doneAt + 8 * DAY), { redirected: 1, down: 0, failed: 0 });
  assert.deepEqual(w.hub.cf, [], 'no upload');
  assert.deepEqual(await job(w, w.doneAt + 38 * DAY), { redirected: 0, down: 1, failed: 0 });
  // Cloudflare failing: logged, not marked, tried again next run; the other sites go on.
  const f = await movedWorld();
  const real = f.hub.handler;
  f.hub.handler = async (url, init) => (new URL(url).hostname === 'api.cloudflare.com' ? jsonRes({ success: false, errors: [{ code: 1, message: 'down' }] }, 500) : real(url, init));
  assert.deepEqual(await job(f, f.doneAt + 8 * DAY), { redirected: 0, down: 0, failed: 1 });
  assert.equal(moveRow(f.env).redirect_at, null);
  f.hub.handler = real;
  assert.deepEqual(await job(f, f.doneAt + 8 * DAY), { redirected: 1, down: 0, failed: 0 });
});

test('review N4: a moved site whose subscription ends has no overlap left and gets no take-down email from the hosting path', { skip: d1Skip }, async () => {
  const w = await movedWorld();
  const notes = w.notes.length;
  w.env.kiln_cloud.exec("UPDATE sites SET status = 'canceled', access_until = ? WHERE id = 'site-1'", w.doneAt + DAY);
  // Cancelled with paid time left: as any moved site.
  assert.equal(movedPhase({ doneAt: w.doneAt, now: w.doneAt + DAY - 1, access: true }), 'overlap');
  assert.deepEqual(await job(w, w.doneAt + DAY - 1), { redirected: 0, down: 0, failed: 0 });
  // Its paid time over on day 2: the redirect at once, and the editor there does not answer.
  assert.deepEqual(await job(w, w.doneAt + 2 * DAY), { redirected: 1, down: 0, failed: 0 });
  assert.equal(await editorAt(w, TEMP, w.doneAt + 2 * DAY), null);
  // The hosting path: no "hosting ends" notice, no take-down, no email.
  await hushed(() => withFetch(w.hub.handler, async () => {
    await noticeEndingHosting(w.env);
    await sweepHosting(w.env, { installationToken: async () => 'x', hasAccess: () => false, endsAt: () => 1, ended: () => { throw new Error('no take-down note for a moved site'); } });
  }));
  assert.equal(w.notes.length, notes, 'no email');
  assert.equal({ ...w.env.kiln_cloud.db.prepare("SELECT state FROM hosting WHERE site_id = 'site-1'").get() }.state, HOSTING_MOVED);
  // Down on day 37, as any moved site: no 30 days of Kiln's hosting after its plan ended.
  assert.deepEqual(await job(w, w.doneAt + 37 * DAY), { redirected: 0, down: 1, failed: 0 });
  assert.equal(movedPhase({ doneAt: 0, now: OVERLAP_MS + REDIRECT_MS, access: false }), 'down');
});

test('switch off: the job reads nothing it can act on, makes no call and changes no row; a site that has not moved answers at its temporary address exactly as before', { skip: d1Skip }, async () => {
  const w = world('off');
  addSite(w.env, { id: 'site-2', plan: 'managed', status: 'active', repo: 'ada/second', origin: 'https://second.kiln-sites.workers.dev' });
  w.env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES ('site-2', 'second', 'https://second.kiln-sites.workers.dev', 'live', 1, 1)");
  const before = rowsOf(w.env, ['site-1', 'site-2']);
  const calls = await hushed(() => withFetch(w.hub.handler, async (seen) => { assert.deepEqual(await afterMoves(w.env, { hasAccess: siteHasAccess, now: Date.now() + 400 * DAY }), { redirected: 0, down: 0, failed: 0 }); return seen; }));
  assert.deepEqual(calls, []);
  assert.deepEqual(rowsOf(w.env, ['site-1', 'site-2']), before);
  assert.deepEqual(await editorAt(w, 'https://second.kiln-sites.workers.dev', Date.now()), { repo: 'ada/second', status: 'active', access_until: null });
  assert.deepEqual(await editorAt(w, TEMP, Date.now()), { repo: FROM, status: 'active', access_until: null });
});

// ─── Review fixes (kiln-review-own-host-s3a: M1, M2, L1, L3, L4) ────────────────────────────────────────────────

/** A site that moved at `doneAt`, written straight into the tables, with its hosting row `moved`. */
function movedRowFor(env, id, { doneAt, redirectAt = null, status = 'active', accessUntil = null }) {
  addSite(env, { id, plan: 'cloud', status, repo: `ada/${id}`, origin: `https://${id}.netlify.app` });
  env.kiln_cloud.exec("UPDATE sites SET move_state = 'done', access_until = ? WHERE id = ?", accessUntil, id);
  env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, repo, host_origin, done_at, redirect_at, started_at, updated_at) VALUES (?, 'acct-1', 'done', ?, ?, ?, ?, 1, 1)", id, `ada/${id}`, `https://${id}.netlify.app`, doneAt, redirectAt);
  env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES (?, ?, ?, 'moved', 1, 1)", id, `mv-${id}`, `https://mv-${id}.kiln-sites.workers.dev`);
}
/** Every set of rows the job's query handed back, one list of site ids per run. */
function spyReads(env) {
  const runs = [], real = env.kiln_cloud.prepare;
  runs.held = [];   // S3a review L7: the read of the rows held for a live domain, kept apart from the job's own read
  env.kiln_cloud.prepare = (sql) => {
    const st = real(sql);
    if (!/FROM own_moves m JOIN sites/.test(sql)) return st;
    const into = /AND EXISTS \(SELECT 1 FROM domains/.test(sql) ? runs.held : runs;
    const wrap = (x) => ({ ...x, bind: (...a) => wrap(x.bind(...a)), all: async () => { const r = await x.all(); into.push(r.results.map(row => row.site_id)); return r; } });
    return wrap(st);
  };
  return runs;
}
const cfDown = (real, match) => async (url, init = {}) => { const u = new URL(url); return u.hostname === 'api.cloudflare.com' && match(u, init) ? jsonRes({ success: false, errors: [{ code: 1, message: 'down' }] }, 500) : real(url, init); };
const liveDomain = (env, siteId, name, state = 'live') => env.kiln_cloud.exec('INSERT INTO domains (site_id, name, zone_id, state, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)', siteId, name, `zone-${siteId}`, state);

test('review M1: of 29 moves only the 4 with something due are read; the 21st move\'s redirect starts on time; a row that keeps failing goes to the back of the line', { skip: d1Skip }, async () => {
  const w = world('on');
  const T = Date.now() + 100 * DAY;
  for (let i = 1; i <= 20; i++) movedRowFor(w.env, `old${i}`, { doneAt: T - (10 + i) * DAY, redirectAt: T - (3 + i) * DAY });   // redirected, waiting for their day 37
  for (let i = 1; i <= 3; i++) movedRowFor(w.env, `fresh${i}`, { doneAt: T - i * DAY });                                      // in their 7 days
  movedRowFor(w.env, 'paidleft', { doneAt: T - 2 * DAY, status: 'canceled', accessUntil: T + DAY });                           // cancelled, paid time left: in its 7 days
  movedRowFor(w.env, 'withdomain', { doneAt: T - 10 * DAY });                                                                  // redirect due, but its own domain is live on Kiln
  liveDomain(w.env, 'withdomain', 'withdomain.example');
  movedRowFor(w.env, 'new21', { doneAt: T - 10 * DAY });                                                                       // the 21st: its redirect is due
  movedRowFor(w.env, 'lapsed', { doneAt: T - 2 * DAY, status: 'canceled', accessUntil: T - DAY });                             // no access: its redirect is due at once
  movedRowFor(w.env, 'gone1', { doneAt: T - 40 * DAY, redirectAt: T - 33 * DAY });                                              // its take-down is due
  movedRowFor(w.env, 'failing', { doneAt: T - 45 * DAY, redirectAt: T - 38 * DAY });                                            // its take-down is due; Cloudflare refuses it
  assert.equal(w.env.kiln_cloud.row('SELECT COUNT(*) n FROM own_moves').n, 29);
  const runs = spyReads(w.env);
  const real = w.hub.handler;
  w.hub.handler = cfDown(real, (u) => u.pathname.includes('mv-failing'));
  assert.deepEqual(await job(w, T), { redirected: 2, down: 1, failed: 1 });
  assert.deepEqual(runs[0], ['failing', 'gone1', 'new21', 'lapsed'], 'only the rows with something due, the oldest first');
  assert.equal(moveRow(w.env, 'new21').redirect_at, T, 'the 21st move is redirected on its day');
  assert.ok(w.hub.cf.some(c => c.m === 'PUT' && c.path === '/workers/scripts/mv-new21'));
  assert.ok(w.hub.cf.some(c => c.m === 'PUT' && c.path === '/workers/scripts/mv-lapsed'));
  assert.ok(w.hub.cf.some(c => c.m === 'DELETE' && c.path === '/workers/scripts/mv-gone1?force=true'));
  assert.ok(!w.hub.cf.some(c => /mv-(old|fresh|paidleft|withdomain)/.test(c.path)), 'nothing for a row that is not due, nor for the one whose domain is live');
  assert.equal(moveRow(w.env, 'withdomain').redirect_at, null);
  // S3a review L7: the row held for its live domain is named (the log line), at most once a day.
  assert.deepEqual(runs.held[0], ['withdomain']);
  assert.equal(moveRow(w.env, 'withdomain').tried_at, T);
  assert.equal(moveRow(w.env, 'failing').down_at, null);
  assert.equal(moveRow(w.env, 'failing').tried_at, T);
  // Two more moves come due: they go before the failing row, although its day came long before theirs.
  movedRowFor(w.env, 'late1', { doneAt: T - 9 * DAY });
  movedRowFor(w.env, 'late2', { doneAt: T - 8 * DAY });
  assert.deepEqual(await hushed(() => withFetch(w.hub.handler, () => afterMoves(w.env, { hasAccess: siteHasAccess, now: T + 60000, limit: 2 }))), { redirected: 2, down: 0, failed: 0 });
  assert.deepEqual(runs[1], ['late1', 'late2']);
  assert.deepEqual(runs.held[1], [], 'named once a day, not every run');
  // The domain moved away and Cloudflare answers again: the held row and the failing one are done.
  w.env.kiln_cloud.exec("UPDATE domains SET state = 'put_away', reason = 'gone' WHERE site_id = 'withdomain'");
  w.hub.handler = real;
  assert.deepEqual(await job(w, T + 120000), { redirected: 1, down: 1, failed: 0 });
  // Both were tried at T (the held row named by L7's log line), so the older day goes first.
  assert.deepEqual(runs[2], ['failing', 'withdomain']);
  assert.ok(moveRow(w.env, 'failing').down_at);
  assert.deepEqual(await job(w, T + 180000), { redirected: 0, down: 0, failed: 0 });
  assert.deepEqual(runs[3], [], 'nothing due, nothing read');
});

test('S3a review L8: a database error in the move\'s domain check stops it with "try again" (503) and writes nothing; only a missing table reads as no domain', { skip: d1Skip }, async () => {
  const w = world('on');
  const real = w.env.kiln_cloud.prepare;
  const failWith = (message) => { w.env.kiln_cloud.prepare = (sql) => { if (/FROM domains WHERE site_id = \? AND state IN/.test(sql)) throw new Error(message); return real(sql); }; };
  failWith('D1_ERROR: overloaded');
  const r = await start(w);
  assert.deepEqual([r.status, r.json.code, r.json.error], [503, 'check_try_again', MOVE_SAID.check_try_again]);
  assert.equal(moveRow(w.env), null);
  failWith('D1_ERROR: no such table: domains');
  assert.equal((await start(w)).status, 200);
  w.env.kiln_cloud.prepare = real;
});

test('review M2: a site whose own domain is on Kiln does not start its move, nor finish it; the job never redirects or takes off a live domain', { skip: d1Skip }, async () => {
  const w = world('on');
  liveDomain(w.env, 'site-1', 'oakbakery.example');
  const r = await start(w);
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'has_domain');
  assert.equal(r.json.error, domainOnKiln('oakbakery.example', 'netlify'));
  assert.equal(r.json.error, "Your own domain, oakbakery.example, is connected to Kiln. Please move your domain to Netlify first, using the steps under Moving away on the site's row, then come back here.");
  assert.equal(moveRow(w.env), null);
  assert.deepEqual(w.hub.stripe.calls, [], 'Stripe is not asked');
  w.env.kiln_cloud.exec("UPDATE domains SET state = 'waiting' WHERE site_id = 'site-1'");
  const waiting = await start(w);
  assert.equal(waiting.json.code, 'domain_waiting');
  assert.equal(waiting.json.error, domainWaiting('oakbakery.example'));
  assert.equal(moveRow(w.env), null);
  // The domain gone where the site goes: the move starts. A domain connected meanwhile stops it before the row changes.
  w.env.kiln_cloud.exec("DELETE FROM domains WHERE site_id = 'site-1'");
  assert.equal((await start(w)).status, 200);
  await name(w);
  liveDomain(w.env, 'site-1', 'oakbakery.example');
  const late = await host(w);
  assert.equal(late.json.code, 'has_domain');
  assert.equal(siteRow(w.env).kept, 1, 'the row did not change');
  assert.equal({ ...w.env.kiln_cloud.db.prepare("SELECT state FROM hosting WHERE site_id = 'site-1'").get() }.state, 'live');
  w.env.kiln_cloud.exec("DELETE FROM domains WHERE site_id = 'site-1'");
  lookAgain(w);
  assert.equal((await go(w)).json.move.step, 'done');
  // A domain that went live on Kiln after the move: the temporary address is held as it is, at day 7 and at day 37.
  const doneAt = moveRow(w.env).done_at;
  liveDomain(w.env, 'site-1', 'oakbakery.example');
  const cf = w.hub.cf.length;
  assert.deepEqual(await job(w, doneAt + 8 * DAY), { redirected: 0, down: 0, failed: 0 });
  assert.deepEqual(await job(w, doneAt + 40 * DAY), { redirected: 0, down: 0, failed: 0 });
  assert.equal(w.hub.cf.length, cf, 'no call to Cloudflare: not redirected, nothing detached');
  assert.equal(moveRow(w.env).redirect_at, null);
  assert.equal({ ...w.env.kiln_cloud.db.prepare("SELECT state FROM domains WHERE site_id = 'site-1'").get() }.state, 'live');
  assert.equal({ ...w.env.kiln_cloud.db.prepare("SELECT state FROM hosting WHERE site_id = 'site-1'").get() }.state, HOSTING_MOVED);
});

test('review L3: at the take-down, a domain detach that fails is tried again, and nothing is put away or deleted until it goes through', { skip: d1Skip }, async () => {
  const w = await movedWorld();
  liveDomain(w.env, 'site-1', 'oakbakery.example', 'waiting');   // set up, its name servers never came to Kiln
  const real = w.hub.handler;
  w.hub.handler = cfDown(real, (u) => u.pathname.includes('/workers/domains'));
  assert.deepEqual(await job(w, w.doneAt + 38 * DAY), { redirected: 0, down: 0, failed: 1 });
  assert.equal({ ...w.env.kiln_cloud.db.prepare("SELECT state FROM domains WHERE site_id = 'site-1'").get() }.state, 'waiting', 'not put away');
  assert.equal(w.env.kiln_cloud.row("SELECT COUNT(*) n FROM hosting WHERE site_id = 'site-1'").n, 1);
  assert.ok(!w.hub.cf.some(c => c.m === 'DELETE' && c.path.startsWith('/workers/scripts/')), 'the Worker is not deleted');
  assert.equal(moveRow(w.env).down_at, null);
  // Cloudflare answers: no names attached, the zone gone. The take-down goes through.
  w.hub.handler = async (url, init = {}) => { const u = new URL(url); return u.hostname === 'api.cloudflare.com' && /\/workers\/domains|\/zones\//.test(u.pathname) ? jsonRes({ success: false, errors: [{ code: 7003, message: 'not found' }] }, 404) : real(url, init); };
  assert.deepEqual(await job(w, w.doneAt + 38 * DAY + 60000), { redirected: 0, down: 1, failed: 0 });
  assert.equal(w.env.kiln_cloud.row("SELECT COUNT(*) n FROM domains WHERE site_id = 'site-1' AND state IN ('live', 'waiting')").n, 0);
  assert.equal(w.env.kiln_cloud.row("SELECT COUNT(*) n FROM hosting WHERE site_id = 'site-1'").n, 0);
  assert.ok(moveRow(w.env).down_at);
});

test('review L4: Kiln\'s own addresses are never the host\'s address, nor where the temporary address sends visitors', { skip: d1Skip }, async () => {
  const env = { HOSTING_SUBDOMAIN: 'kiln-sites', HOSTING_SERVICE_URL: 'https://kiln-auth.acct-name.workers.dev' };
  for (const a of ['https://oak-bakery-pv-12345678-main.kiln-sites.workers.dev', 'https://second.kiln-sites.workers.dev/', 'https://kilncms.com', 'https://app.kilncms.com/x', 'https://KILNCMS.COM.', 'https://kiln-auth.acct-name.workers.dev', 'https://other.acct-name.workers.dev']) assert.equal(kilnAddress(env, a), true, a);
  for (const a of ['https://oak-bakery.netlify.app', 'https://ada.github.io/oak/', 'https://mine.someone.workers.dev', 'https://kilncms.com.evil.example', 'https://notkilncms.com', 'nonsense', '']) assert.equal(kilnAddress(env, a), false, a);
  // At the host's step.
  const w = world('on');
  await start(w); await name(w);
  for (const a of ['https://oak-bakery-pv-12345678-main.kiln-sites.workers.dev', 'https://kilncms.com']) {
    const r = await host(w, a);
    assert.equal(r.status, 400, a);
    assert.equal(r.json.code, 'kiln_address', a);
    assert.equal(r.json.error, MOVE_SAID.kiln_address, a);
  }
  assert.equal(moveRow(w.env).host_origin, null);
  // In the job: an address on record that is one of Kiln's own is never redirected to.
  const m = await movedWorld();
  m.env.kiln_cloud.exec("UPDATE own_moves SET host_origin = 'https://oak-bakery-pv-1.kiln-sites.workers.dev' WHERE site_id = 'site-1'");
  assert.deepEqual(await job(m, m.doneAt + 8 * DAY), { redirected: 1, down: 0, failed: 0 });
  assert.deepEqual(m.hub.cf, [], 'no upload');
});

test('a site with pages for its members: not one file is copied, whenever the pages came, and the stop says why', { skip: d1Skip }, async () => {
  const w = world('on', { files: { ...keptFiles(), 'members/index.html': '<h1>Members</h1>' } });
  await start(w);
  const out = await name(w);
  assert.deepEqual([out.status, out.json.code, out.json.error], [409, 'members_area', MOVE_SAID.members_area]);
  assert.deepEqual([writesTo(w, TO), siteRow(w.env).kept, siteRow(w.env).origin], [[], 1, TEMP]);
  assert.equal((await read(w)).json.move.said, MOVE_SAID.members_area, 'a page opened later reads why too');
  // Given such pages after the copy: the move does not finish.
  const w2 = world();
  await start(w2); await name(w2); await copyAll(w2);
  w2.source.write({ 'members/index.html': '<h1>Members</h1>' }, 'a members page');
  const end = await host(w2);
  assert.deepEqual([end.status, end.json.code, siteRow(w2.env).kept, w2.dest.read('members/index.html')], [409, 'members_area', 1, null]);
});
