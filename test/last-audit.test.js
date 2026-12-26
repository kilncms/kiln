/**
 * The faults the audit of 26 December 2026 found, each as the attack it was: a stranger with a free trial in front of
 * another customer's members pages, a sign-in code guessed by many requests at once, a removed editor on a service with
 * many sessions, and code for a site's build slipped into a page.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes, b64 } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { checkDocumentWrite, checkNewPageWrite } from '../worker/sanitize-guard.js';
import { atHome, get as copierGet, getPatiently, leadsHome } from '../cli/rescue.mjs';
import { addressOfAnother, siteAnswersFor } from '../worker/whose-address.js';
import { onRequest as gate } from '../templates/functions/members/_middleware.js';
import { onRequestPost as redeem } from '../templates/functions/api/member-redeem-google.js';

const SERVICE = 'https://worker.example';
const PK8 = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** Ada's club has members pages; Mallory has a trial, and has typed `address` for a site of their own. */
async function strangerAt(address, { prepare = () => {}, says = 'ada/club' } = {}) {
  const env = cloudEnv(fakeKV({
    'people:ada/club': [{ email: 'ada@example.com', name: 'Ada', role: 'member', days: 30 }],
    'people:mallory/x': [{ email: 'mallory@example.com', name: 'M', role: 'member', days: 0 }],
    'csess:tok-m': { account_id: 'acct-m', login: 'mallory', uid: 666, gh: 'gho_m' },
  }), { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gs', HOSTING_ACCOUNT_ID: 'a', HOSTING_API_TOKEN: 't', HOSTING_SUBDOMAIN: 'kiln-sites' });
  addSite(env, { id: 'site-ada', repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', status: 'active', stripe_subscription_id: 'sub_ada' });
  prepare(env);
  addAccount(env, { id: 'acct-m', github_login: 'mallory', github_id: 666 });
  addSite(env, { id: 'site-m', account_id: 'acct-m', repo: 'mallory/x', origin: 'https://mallory.example', plan: 'cloud', status: 'trialing', created_at: Date.now() });
  const ask = (method, path, body, headers = {}) => worker.fetch(new Request(SERVICE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'manual' }), env);
  return withFetch(async (url, init) => {
    if (url.startsWith(SERVICE)) return worker.fetch(new Request(url, init), env);
    if (url.includes('tokeninfo')) return jsonRes({ aud: 'gid', email_verified: 'true', email: 'mallory@example.com', sub: '9', name: 'M' });
    if (url.includes('oauth2.googleapis.com/token')) return jsonRes({ id_token: 'x' });
    if (url === `${address}/assets/kiln-config.js` && says) return new Response(`window.KILN_CONFIG = {\n  repo: '${says}',\n};`, { status: 200 });
    return new Response('', { status: 404 });
  }, async () => {
    const typed = await ask('POST', '/cloud/sites/address', { id: 'site-m', origin: address }, { Authorization: 'Bearer tok-m' });
    const begun = await ask('GET', `/google/login?${new URLSearchParams({ origin: address, repo: 'mallory/x', return_to: '/members/' })}`);
    const state = new URL(begun.headers.get('location') || 'https://x.example/').searchParams.get('state');
    const back = await ask('GET', `/google/callback?code=1&state=${state}`);
    const code = /kiln-gcode=([a-f0-9]{32})/.exec(back.headers.get('location') || '')?.[1];
    const site = { KILN_WORKER: SERVICE, KILN_MEMBER_SECRET: 'the-secret-of-that-site' };
    const got = await redeem({ request: new Request(`${address}/api/member-redeem-google`, { method: 'POST', body: JSON.stringify({ code }) }), env: site });
    const cookie = (got.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    const page = await gate({ request: new Request(`${address}/members/`, { headers: { Cookie: cookie } }), env: site, next: () => new Response('members only') });
    return { typed: typed.status, code: !!code, redeemed: got.status, page: page.status };
  });
}

test('members: typing another address of a customer\'s site for a trial of one\'s own opens none of its members pages', { skip: d1Skip }, async () => {
  const r = await strangerAt('https://club.pages.dev');
  assert.equal(r.code, true, 'the sign-in itself is for their own repository, so it is given');
  assert.deepEqual([r.redeemed, r.page], [403, 302]);
});

test('members: a site that does not say whose it is lets nobody in on a stranger\'s word', { skip: d1Skip }, async () => {
  const r = await strangerAt('https://club.pages.dev', { says: null });
  assert.deepEqual([r.redeemed, r.page], [403, 302]);
});

test('members: on a site of one\'s own the same steps work', { skip: d1Skip }, async () => {
  const r = await strangerAt('https://www.mallory.example', { says: 'mallory/x' });
  assert.deepEqual(r, { typed: 200, code: true, redeemed: 200, page: 200 });
});

test('an address Kiln\'s hosting gave a site, or a site\'s own live domain, cannot be typed for another', { skip: d1Skip }, async () => {
  const hosted = (env) => {
    env.kiln_cloud.exec('INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES (?,?,?,?,?,?)', 'site-ada', 'club-12345678', 'https://club-12345678.kiln-sites.workers.dev', 'live', 1, 1);
    env.kiln_cloud.exec('INSERT INTO domains (site_id, name, state, live_at, created_at, updated_at) VALUES (?,?,?,?,?,?)', 'site-ada', 'club.org', 'live', 1, 1, 1);
  };
  for (const address of ['https://club-12345678.kiln-sites.workers.dev', 'https://club.org', 'https://www.club.org', 'https://made-up.kiln-sites.workers.dev', 'https://npu-i-site.pages.dev']) {
    const r = await strangerAt(address, { prepare: hosted });
    assert.deepEqual([r.typed, r.page], [409, 302], address);
  }
});

const ORIGIN = 'https://site.example', REPO = 'acme/site';

/** Guesses sent together, to a store that answers a while later and takes one write a second for a key, as KV does. */
async function guess(count, make) {
  const req = 'b'.repeat(64), code = '424242';
  const base = fakeKV({ [`people:${REPO}`]: [{ email: 'owner@x.example', name: 'O', role: 'editor', days: 30, paths: [''] }],
    [`ecode:${sha(req)}`]: { origin: ORIGIN, returnTo: '/', repo: REPO, email: 'owner@x.example', code: sha(`${req}:${code}`), link: null, tries: 0, exp: Date.now() + 9e5 } });
  const last = new Map();
  const KILN = { ...base, get: async (k, t) => { await new Promise(r => setTimeout(r, 3)); return base.get(k, t); },
    put: async (k, v, o) => { await new Promise(r => setTimeout(r, 10)); if (Date.now() - (last.get(k) || 0) < 1000) throw new Error('KV PUT failed: 429 Too Many Requests'); last.set(k, Date.now()); return base.put(k, v, o); } };
  const env = make(KILN);
  const guesses = Array.from({ length: count }, (_, i) => String(100000 + i)); guesses[count - 7] = code;
  const send = (g, i) => worker.fetch(new Request(`${SERVICE}/email/code`, { method: 'POST', headers: { 'CF-Connecting-IP': `2001:db8:${i.toString(16)}::1` }, body: new URLSearchParams({ origin: ORIGIN, return_to: '/', repo: REPO, req, code: g }) }), env);
  const told = console.error; console.error = () => {};
  try { return await withFetch(() => jsonRes({}), async () => ({ all: await Promise.all(guesses.map(send)), send, code })); } finally { console.error = told; }
}

test('the code of a sign-in email: guesses sent side by side get five tries between them, from however many connections', { skip: d1Skip }, async () => {
  const { all } = await guess(400, (KILN) => { const env = cloudEnv(KILN); env.ALLOWED_ORIGINS = ORIGIN; return env; });
  assert.equal(all.some(r => r.status === 302), false, 'nobody is signed in');
});

test('the code of a sign-in email, on a service with no database: the limiter counts the window', async () => {
  const seen = new Map();
  const RL_MAIL = { limit: async ({ key }) => { seen.set(key, (seen.get(key) || 0) + 1); return { success: seen.get(key) <= 5 }; } };
  const { all } = await guess(400, (KILN) => ({ ALLOWED_ORIGINS: ORIGIN, KILN, RL_MAIL }));
  assert.equal(all.some(r => r.status === 302), false);
  assert.equal([...seen.keys()].filter(k => k.startsWith('code:')).length, 1, 'one count for the window, whoever asks');
});

const github = (url) => (/\/repos\/acme\/site$/.test(url) ? jsonRes({ id: 7, full_name: REPO, permissions: { push: true } }) : /contents\/index\.html/.test(url) ? jsonRes({ sha: '1', content: b64('<p>hi') }) : undefined);

test('a removed editor is out at once, also where the service holds more sessions than one request may read', async () => {
  const SESSION = 'f'.repeat(64);
  const seed = { [`people:${REPO}`]: [{ email: 'bad@x.example', name: 'B', role: 'editor', days: 0, paths: [''] }], 'itok:acme/site': 't', [`esess:${SESSION}`]: { repo: REPO, name: 'B', role: 'editor', email: 'bad@x.example', paths: [''], keys: [] } };
  const base = fakeKV(seed);
  for (let i = 0; i < 1100; i++) base.map.set(`esess:${String(i).padStart(64, '0')}`, JSON.stringify({ repo: `other/site${i}`, name: 'x', role: 'editor', email: `e${i}@y.example`, paths: [''] }));
  let asked = 0;
  const cap = (f) => async (...a) => { if (++asked > 1000) throw new Error('Too many API requests by single worker invocation.'); return f.apply(base, a); };
  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: { get: cap(base.get), put: cap(base.put), delete: cap(base.delete), list: cap(base.list) } };
  const read = async () => { asked = 0; return (await worker.fetch(new Request(`${SERVICE}/gh/repos/acme/site/contents/index.html`, { headers: { Origin: ORIGIN, 'X-Kiln-Session': SESSION } }), env)).status; };
  await withFetch(github, async () => {
    assert.equal(await read(), 200);
    asked = 0;
    const r = await worker.fetch(new Request(`${SERVICE}/admin/people/remove`, { method: 'POST', headers: { Origin: ORIGIN, Authorization: 'Bearer gho_x' }, body: JSON.stringify({ repo: REPO, email: 'bad@x.example' }) }), env);
    assert.equal(r.status, 200);
    assert.equal(await read(), 401);
  });
});

test('an editor kept to fewer pages is held to them by the session they already have', async () => {
  const SESSION = 'e'.repeat(64);
  const kv = fakeKV({ [`people:${REPO}`]: [{ email: 'ed@x.example', name: 'Ed', role: 'editor', days: 30, paths: ['blog/'] }], 'itok:acme/site': 't', [`esess:${SESSION}`]: { repo: REPO, name: 'Ed', role: 'editor', email: 'ed@x.example', paths: [''], keys: [] } });
  await withFetch(github, async () => {
    const r = await worker.fetch(new Request(`${SERVICE}/gh/repos/acme/site/contents/index.html`, { method: 'PUT', headers: { Origin: ORIGIN, 'X-Kiln-Session': SESSION }, body: JSON.stringify({ message: 'm', content: b64('<p>new'), sha: '1' }) }), { ALLOWED_ORIGINS: ORIGIN, KILN: kv });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error, 'outside your editing scope');
  });
});

test('what a site\'s build would run or fill in is not an editor\'s to add, and stays where it is', () => {
  const page = (h1, top = '---\ntitle: Hi\n---\n') => `${top}<!doctype html><html><body><h1>${h1}</h1><p>{{ site.name }}</p></body></html>`;
  assert.equal(checkDocumentWrite(page('Hi'), page('Hello')), null, 'words around a tag that was there');
  for (const tag of ['{{ x }}', '{% include "x" %}', '<%= process.env %>', '<?php system("id") ?>', '{{ x']) assert.match(String(checkDocumentWrite(page('Hi'), page(tag))), /^build tag:/, tag);
  assert.match(checkDocumentWrite(page('Hi'), page('Hi', '---js\n{ a: 1 }\n---\n')), /^code block:/);
  assert.match(checkDocumentWrite(page('Hi', '---js\n{ a: 1 }\n---\n'), page('Hi', '---js\n{ a: 2 }\n---\n')), /^code block:/);
  assert.match(checkDocumentWrite(null, '---js\n{ a: 1 }\n---\n<h1>x</h1>'), /^code block:/);
  assert.equal(checkNewPageWrite(page('New page'), [page('Title')]), null, 'a new page may have what its template has');
});

test('a repository under a GitHub name that has changed hands is not its last owner\'s to add', { skip: d1Skip }, async () => {
  const look = async (accountId) => {
    const env = cloudEnv(fakeKV({ 'csess:tok-a': { account_id: 'acct-b', login: 'bea', uid: 7, gh: 'gho_a' },
      'app:creds': { slug: 'kiln-cms', app_id: 1, client_id: 'cid', client_secret: 's', pk8: PK8 } }));
    addAccount(env, { id: 'acct-b', github_login: 'bea', github_id: 7 });
    return withFetch(async (url) => {
      if (/\/repos\/bea\/club\/installation$/.test(url)) return jsonRes({ id: 77, account: { id: accountId, login: 'bea' } });
      if (/\/repos\/bea\/club$/.test(url)) return jsonRes({ id: 31, full_name: 'bea/club', permissions: { push: false } });
      return jsonRes({ message: 'Not Found' }, 404);
    }, async () => (await (await worker.fetch(new Request(`${SERVICE}/cloud/sites/look?${new URLSearchParams({ repo: 'bea/club', origin: 'https://club.example' })}`, { headers: { Authorization: 'Bearer tok-a' } }), env)).json()));
  };
  assert.equal((await look(7)).add.error, undefined, 'the person\'s own');
  assert.equal((await look(8)).add.status, 403, 'somebody else has the name now');
});

test('copying a website: a site on the internet cannot send the copier to an address at home', async () => {
  for (const u of ['http://localhost:8080/', 'http://127.0.0.1/', 'http://10.0.0.1/', 'http://192.168.1.1/admin', 'http://172.20.0.4/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://[fd00::1]/', 'http://[::ffff:7f00:1]/', 'http://2130706433/', 'https://nas.local/', 'http://printer.lan/']) assert.equal(atHome(u), true, u);
  for (const u of ['https://example.com/', 'https://172.15.0.1/', 'https://8.8.8.8/', 'https://10.example.com/', 'https://localhost.example.com/']) assert.equal(atHome(u), false, u);
  const asked = [];
  const site = async (url) => { asked.push(url);
    if (url.endsWith('/old')) return new Response(null, { status: 301, headers: { location: '/new' } });
    if (url.endsWith('/round')) return new Response(null, { status: 302, headers: { location: '/round' } });
    if (url.endsWith('/trick.png')) return new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin' } });
    return new Response('here'); };
  await withFetch(site, async () => {
    assert.equal(await (await copierGet('https://club.example/old')).text(), 'here', 'an address that has moved is followed');
    await assert.rejects(copierGet('https://club.example/trick.png'), /private network/);
    await assert.rejects(copierGet('http://127.0.0.1:8080/'), /private network/);
    await assert.rejects(getPatiently('https://club.example/trick.png', [60000, 60000]), /private network/, 'and it is not asked again');
    await assert.rejects(copierGet('https://club.example/round'), /circle/);
  });
  assert.equal(asked.some(u => /192\.168|127\.0/.test(u)), false);
});

// ─── What the second reader found (2026-12-26) ──────────────────────────────

test('ordinary pages whose scripts and addresses look like a build tag are edited as before', () => {
  const page = (rest, h1) => `<!doctype html><html><head>${rest}</head><body><h1>${h1}</h1><style>.a{width:100%}</style><script>var o={a:{b:1}}</script></body></html>`;
  for (const rest of ['<link rel="x" href="/s?q={%22a%22:1}">', '<script>function a(){{let b=1;c(b)}return 2}</script>', '<script>var open="<%";</script>', '<script>var t="{{";</script><!-- never closed -->']) {
    const old = rest.includes('"{{"') ? `<html><body>${rest}<h1>Hi</h1></body></html>` : page(rest, 'Hi');
    assert.equal(checkDocumentWrite(old, old.replace('<h1>Hi', '<h1>Hello')), null, rest);
  }
  const open = '<html><body><p>{{ x</p><h1>Hi</h1></body></html>';
  assert.equal(checkDocumentWrite(open, open.replace('Hi', 'Hello')), null, 'an opener nobody closes');
  assert.match(String(checkDocumentWrite(open, open.replace('Hi', '}}'))), /^build tag:/, 'closing it makes a tag');
  assert.match(String(checkDocumentWrite(open, open.replace('Hi', '{{ y'))), /^build tag:/, 'one more is one too many');
  assert.match(String(checkDocumentWrite(page('<link href="/s?q={%22a%22:1}">', 'Hi'), page('<link href="/s?q={% x %}">', 'Hi'))), /^build tag:/);
  assert.match(String(checkDocumentWrite('<?php a(); <h1>Hi</h1>', '<?php a(); <h1>b()</h1>')), /^build tag:/, 'PHP runs to the end of the file');
  const many = `<html><body>${'{{ '.repeat(200000)}<h1>Hi</h1></body></html>`, start = Date.now();
  checkDocumentWrite(many, many.replace('<h1>Hi', '<h1>Hello'));
  assert.ok(Date.now() - start < 8000, 'a page full of openers is read in one go');
});

test('a domain that has left Kiln\'s hosting is its owner\'s to use elsewhere', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV({}), { HOSTING_SUBDOMAIN: 'kiln-sites' });
  addSite(env, { id: 'old', repo: 'ada/old', origin: 'https://club-1.kiln-sites.workers.dev', plan: 'managed', status: 'canceled' });
  env.kiln_cloud.exec('INSERT INTO domains (site_id, name, state, reason, live_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', 'old', 'club.org', 'put_away', 'moved', 1, 1, 1);
  assert.equal(await addressOfAnother(env, 'https://club.org', { repo: 'ada/new' }), false);
  for (const says of ["window.KILN = { repo: 'ada/new' }", 'window.KILN = {"repo": "ada/new"}', "// repo: 'owner/name' is yours\nwindow.KILN = { repo: 'ada/new' } // http://a.example"]) {
    await withFetch(async (u) => (u === 'https://club.org/assets/kiln-config.js' ? new Response(says) : new Response('', { status: 404 })), async () => {
      assert.equal(await siteAnswersFor(env, 'https://club.org', 'ada/new'), true, says);
      assert.equal(await siteAnswersFor(env, 'https://club.org', 'ada/old'), false, says);
    });
  }
});

test('asking for somebody else\'s sign-in emails from a connection that has had its share does not use up theirs', { skip: d1Skip }, async () => {
  const sent = [], minute = new Map();
  const env = cloudEnv(fakeKV({}));
  env.RL_MAIL = { limit: async ({ key }) => { minute.set(key, (minute.get(key) || 0) + 1); return { success: minute.get(key) <= 5 }; } };
  env.CUSTOMER_MAIL_FROM = 'kiln@worker.example'; env.NOTIFY = { send: async (m) => { sent.push(m.to); return { messageId: '1' }; } };
  const ask = (email, ip) => worker.fetch(new Request(`${SERVICE}/email/login`, { method: 'POST', headers: { 'CF-Connecting-IP': ip }, body: new URLSearchParams({ for: 'dashboard', email }) }), env);
  await withFetch(async () => jsonRes({}), async () => {
    for (let i = 0; i < 5; i++) assert.equal((await ask(`w${i}@x.example`, '198.51.100.9')).status, 200);
    for (let i = 0; i < 4; i++) assert.equal((await ask('ada@x.example', '198.51.100.9')).status, 429);
    assert.equal((await ask('ada@x.example', '203.0.113.5')).status, 200, 'the person, from their own connection');
  });
  assert.equal(sent.filter(to => String(to).includes('ada@')).length, 1);
});

test('a scheduled publish is cancelled by whoever may schedule that page, and by nobody else but an owner', async () => {
  const people = (mode, more = {}) => ({ email: 'ed@x.example', name: 'Ed', role: 'editor', days: 30, paths: [''], features: ['posts', 'schedule'], ...(mode ? { mode } : {}), ...more });
  const cancel = async (person) => {
    const SESSION = 'c'.repeat(64), id = 'd'.repeat(32);
    const kv = fakeKV({ [`people:${REPO}`]: [person], 'itok:acme/site': 't', [`sched:${id}`]: { repo: REPO, path: 'index.html', at: Date.now() + 9e6, by: 'Ada' },
      [`esess:${SESSION}`]: { repo: REPO, name: 'Ed', role: 'editor', email: 'ed@x.example', paths: [''], exp: Date.now() + 9e6 } });
    return withFetch(github, async () => {
      const r = await worker.fetch(new Request(`${SERVICE}/schedule/cancel`, { method: 'POST', headers: { Origin: ORIGIN, 'X-Kiln-Session': SESSION }, body: JSON.stringify({ repo: REPO, id }) }), { ALLOWED_ORIGINS: ORIGIN, KILN: kv });
      return [r.status, !!(await kv.get(`sched:${id}`, 'json'))];
    });
  };
  assert.deepEqual(await cancel(people('review')), [403, true], 'comments only');
  assert.deepEqual(await cancel(people('suggest')), [403, true], 'suggestions only');
  assert.deepEqual(await cancel(people(null, { features: ['posts'] })), [403, true], 'not allowed to schedule');
  assert.deepEqual(await cancel(people(null, { paths: ['blog/'] })), [403, true], 'another page than theirs');
  assert.deepEqual(await cancel(people(null)), [200, false]);
});

test('copying a website: a public name that points at an address at home counts as one at home', async () => {
  const names = { 'trick.example': [{ address: '127.0.0.1', family: 4 }], 'six.example': [{ address: 'fd00::1', family: 6 }], 'club-two.example': [{ address: '93.184.216.34', family: 4 }] };
  const ask = async (host) => { if (!names[host]) throw new Error('ENOTFOUND'); return names[host]; };
  assert.equal(await leadsHome('http://trick.example/', { ask }), true);
  assert.equal(await leadsHome('http://six.example/', { ask }), true);
  assert.equal(await leadsHome('http://club-two.example/', { ask }), false);
  assert.equal(await leadsHome('http://nowhere.example/', { ask }), false);
});
