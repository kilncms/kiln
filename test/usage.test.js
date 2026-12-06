/**
 * Anonymous usage from copies of Kiln that people run themselves, and the
 * daily public npm and GitHub numbers (worker/usage.js, migration 0033).
 * Switched off, the ping route answers 404 and nothing is read, written or
 * fetched. Switched on, a ping keeps only its fixed fields, one row per
 * install per day, and no address anywhere; the connection and the install
 * are each counted; the daily job asks each source once a day, goes on when
 * one fails, and stores each day once; only the operator reads the figures;
 * rows older than 400 days go.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { readPing, receivePing, runPublicNumbers, prunePings, usagePage, utcDay, PINGS_PER_INSTALL_DAY, SOURCES } from '../worker/usage.js';
import { fakeKV } from './worker-harness.js';
import { cloudEnv, addAccount, d1Skip, schemaFiles } from './d1-fake.js';

const DAY = 86400e3;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const good = (over = {}) => ({ id: id(1), v: '0.19.2', cmd: 'update', adapter: 'html', node: 22, os: 'darwin', ...over });
const IP = '203.0.113.77';

function world({ on = true, ...extra } = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', ...(on ? { USAGE_RECEIVER: 'on' } : {}), ...extra });
  return { env, kv };
}
const ping = async (env, body, { method = 'POST', ip = IP } = {}) => {
  const res = await worker.fetch(new Request('https://worker.example/usage/ping', {
    method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
};
const call = async (env, path, token) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
};
const rows = (env) => env.kiln_cloud.db.prepare('SELECT * FROM usage_pings ORDER BY install_id, day').all().map(r => ({ ...r }));
/** Every row of every table, as text: what a search for a leaked value reads. */
const everything = (env, kv) => {
  const db = env.kiln_cloud.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
  return JSON.stringify(tables.map(t => db.prepare(`SELECT * FROM "${t}"`).all())) + JSON.stringify([...kv.map]);
};
const quietly = async (fn) => {
  const was = [console.log, console.warn, console.error];
  const said = [];
  console.log = console.warn = console.error = (...a) => said.push(a.map(String).join(' '));
  try { return { out: await fn(), said }; } finally { [console.log, console.warn, console.error] = was; }
};
/** Replaces fetch: `answer(url)` gives [status, body] or nothing (404). Records every url and its headers. */
async function withAnswers(answer, fn) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    asked.push({ url, headers: init.headers || {} });
    const got = await answer(url);
    if (got instanceof Error) throw got;
    const [status, body] = got || [404, { message: 'Not Found' }];
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  try { return { out: await fn(), asked }; } finally { globalThis.fetch = real; }
}

test('readPing keeps the fixed fields only, each on its list, and refuses a ping without a right id, version and command', () => {
  const kept = readPing(JSON.stringify(good({ cmd: 'worker-weekly', adapter: 'astro', os: 'linux', sites: '2-5', editors: '6+', published: true,
    site: 'https://club.example', email: 'ada@example.com', repo: 'ada/club', ip: IP, name: 'Ada' })));
  assert.deepEqual(kept, { ping: { id: id(1), version: '0.19.2', command: 'worker-weekly', adapter: 'astro', node: 22, os: 'linux', sites: '2-5', editors: '6+', published: 1 } });
  // A known field with a value off its list is left out; buckets come only with the weekly service ping.
  assert.deepEqual(readPing(JSON.stringify(good({ adapter: 'next', node: 22.5, os: 'Windows 11 Pro', sites: '1', editors: '1', published: false }))).ping,
    { id: id(1), version: '0.19.2', command: 'update', adapter: null, node: null, os: null, sites: null, editors: null, published: null });
  assert.equal(readPing(JSON.stringify(good({ cmd: 'worker-weekly', sites: '7', editors: 3, published: 'yes', node: 200 }))).ping.sites, null);
  for (const [body, error] of [
    ['not json', 'not_json'], ['[1]', 'not_an_object'], ['null', 'not_an_object'], ['"text"', 'not_an_object'],
    [JSON.stringify(good({ id: undefined })), 'id'], [JSON.stringify(good({ id: 'abcdef00-0000-4000-8000-00000000000a'.toUpperCase() })), 'id'],
    [JSON.stringify(good({ id: 'ada-macbook' })), 'id'], [JSON.stringify(good({ id: '00000000-0000-1000-8000-000000000001' })), 'id'],
    [JSON.stringify(good({ v: 'latest' })), 'v'], [JSON.stringify(good({ v: '0.19.2-' + 'x'.repeat(40) })), 'v'],
    [JSON.stringify(good({ cmd: 'deploy' })), 'cmd'], [JSON.stringify(good({ cmd: undefined })), 'cmd'],
  ]) assert.equal(readPing(body).error, error, body);
  assert.deepEqual(readPing(JSON.stringify(good({ pad: 'x'.repeat(1100) }))), { error: 'too_large', status: 413 });
});

test('switched off, the ping route answers 404 and reads, writes and fetches nothing', async () => {
  const asked = [];
  const db = { prepare: (sql) => { asked.push(sql); throw new Error('asked'); } };
  for (const USAGE_RECEIVER of [undefined, 'off', 'ON', '', 'yes']) {
    const env = { kiln_cloud: db, KILN: fakeKV(), ...(USAGE_RECEIVER === undefined ? {} : { USAGE_RECEIVER }) };
    assert.equal((await ping(env, good())).status, 404);
    assert.equal((await ping(env, null, { method: 'GET' })).status, 404);
    assert.deepEqual(await receivePing(env, readPing(JSON.stringify(good())).ping), { status: 404 });
    const { out, asked: fetched } = await withAnswers(() => [200, {}], () => runPublicNumbers(env, { now: Date.UTC(2026, 11, 5, 12) }));
    assert.deepEqual(out, { ran: false });
    assert.deepEqual(fetched, []);
  }
  assert.deepEqual(asked, []);
});

test('a valid ping is stored once per install per day: a second updates it, create stays the day\'s command, buckets are kept', { skip: d1Skip }, async () => {
  const { env } = world();
  assert.equal((await ping(env, good({ cmd: 'create' }))).status, 204);
  assert.equal((await ping(env, good({ cmd: 'update', v: '0.19.3', os: 'linux' }))).status, 204);
  assert.equal((await ping(env, good({ cmd: 'worker-weekly', v: '0.19.3', adapter: undefined, node: undefined, os: undefined, sites: '1', editors: '2-5', published: true }))).status, 204);
  assert.equal((await ping(env, good({ cmd: 'update', v: '0.19.3' }))).status, 204);
  const today = utcDay(Date.now());
  assert.deepEqual(rows(env), [{ install_id: id(1), day: today, version: '0.19.3', command: 'create', adapter: 'html', node_major: 22, os: 'darwin', sites: '1', editors: '2-5', published: 1, pings: 4 }]);
  // The next day is a row of its own.
  const tomorrow = Date.now() + DAY;
  assert.deepEqual(await receivePing(env, readPing(JSON.stringify(good())).ping, { now: tomorrow }), { status: 204 });
  assert.deepEqual(rows(env).map(r => [r.day, r.command, r.pings]), [[today, 'create', 4], [utcDay(tomorrow), 'update', 1]]);
  // Another install is another row.
  assert.equal((await ping(env, good({ id: id(2) }))).status, 204);
  assert.equal(rows(env).length, 3);
});

test('an oversized body, a bad field or a wrong method is refused and stores nothing; unknown fields are never stored', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  assert.equal((await ping(env, good({ pad: 'x'.repeat(2000) }))).status, 413);
  assert.deepEqual((await ping(env, 'not json')), { status: 400, json: { error: 'not_json' } });
  assert.equal((await ping(env, good({ id: 'ada@example.com' }))).status, 400);
  assert.equal((await ping(env, good({ cmd: 'build' }))).status, 400);
  assert.equal((await ping(env, null, { method: 'GET' })).status, 405);
  assert.deepEqual(rows(env), []);
  assert.equal((await ping(env, good({ site: 'https://leak.example', email: 'pinger@leak.example', repo: 'leaker/club', name: 'Lee Leaker', content: '<h1>Hi</h1>', adapter: 'leaker/club' }))).status, 204);
  const all = everything(env, kv);
  for (const leak of ['leak.example', 'leaker/club', 'Lee Leaker', '<h1>']) assert.ok(!all.includes(leak), leak);
  assert.equal(rows(env)[0].adapter, null);
});

test('no address is stored in any row of any table or in the store: the connection is counted only by the limiter', { skip: d1Skip }, async () => {
  const keys = [];
  const RL = { limit: async ({ key }) => { keys.push(key); return { success: true }; } };
  const { env, kv } = world({ RL });
  assert.equal((await ping(env, good())).status, 204);
  assert.equal((await ping(env, good({ id: id(2), cmd: 'worker-weekly', sites: '1', editors: '1', published: false }))).status, 204);
  assert.deepEqual(keys, [`usage:${IP}`, `usage:${IP}`]);
  assert.ok(!everything(env, kv).includes(IP));
  assert.ok(!everything(env, kv).includes('203.0.113'));
});

test('the rate limits: per connection by the limiter, and per install at most 24 a day; a refused ping stores nothing', { skip: d1Skip }, async () => {
  // Per connection: the limiter says no after two.
  const counted = new Map();
  const RL = { limit: async ({ key }) => { counted.set(key, (counted.get(key) || 0) + 1); return { success: counted.get(key) <= 2 }; } };
  const a = world({ RL });
  assert.equal((await ping(a.env, good({ id: id(1) }))).status, 204);
  assert.equal((await ping(a.env, good({ id: id(2) }))).status, 204);
  const third = await ping(a.env, good({ id: id(3) }));
  assert.equal(third.status, 429);
  assert.equal(third.json.code, 'too_often');
  assert.deepEqual(rows(a.env).map(r => r.install_id), [id(1), id(2)]);
  assert.equal((await ping(a.env, good({ id: id(3) }), { ip: '198.51.100.4' })).status, 204);   // another connection is counted apart
  // Per install: 24 a day, then 429; the row counts the 24; another install still gets in.
  const b = world();
  for (let k = 0; k < PINGS_PER_INSTALL_DAY; k++) assert.equal((await ping(b.env, good())).status, 204, `ping ${k + 1}`);
  assert.equal((await ping(b.env, good())).status, 429);
  assert.equal(rows(b.env)[0].pings, PINGS_PER_INSTALL_DAY);
  assert.equal((await ping(b.env, good({ id: id(9) }))).status, 204);
  // The next day the install starts again.
  assert.deepEqual(await receivePing(b.env, readPing(JSON.stringify(good())).ping, { now: Date.now() + DAY }), { status: 204 });
});

test('on a database migration 0033 has not reached, a ping is not kept and nothing breaks', { skip: d1Skip }, async () => {
  const kv = fakeKV();
  const env = cloudEnv(kv, { USAGE_RECEIVER: 'on', d1: { upTo: schemaFiles().findIndex(f => /(^|\/)0033_[^/]*$/.test(f)) } });   // every migration before 0033, whatever comes after it
  assert.equal((await ping(env, good())).status, 404);
  assert.deepEqual(await prunePings(env), { ran: false });
  assert.deepEqual((await withAnswers(() => [200, {}], () => runPublicNumbers(env, { now: Date.UTC(2026, 11, 5, 12) }))).out, { ran: false, not_ready: true });
});

const NOON = Date.UTC(2026, 11, 5, 12, 3);
const npm = (p, days) => ({ start: days[0][0], end: days.at(-1)[0], package: p, downloads: days.map(([day, downloads]) => ({ day, downloads })) });
const traffic = (kind, days) => ({ count: 0, uniques: 0, [kind]: days.map(([d, count, uniques]) => ({ timestamp: `${d}T00:00:00Z`, count, uniques })) });
const answers = (over = {}) => (url) => {
  if (url in over) return over[url];
  if (url === 'https://api.npmjs.org/downloads/range/last-week/@kilncms/create') return [200, npm('@kilncms/create', [['2026-12-03', 5], ['2026-12-04', 7]])];
  if (url === 'https://api.npmjs.org/downloads/range/last-week/kiln-mcp') return [200, npm('kiln-mcp', [['2026-12-03', 1], ['2026-12-04', 2]])];
  if (url === 'https://api.github.com/repos/kilncms/kiln') return [200, { stargazers_count: 40, forks_count: 5, open_issues_count: 2, owner: { login: 'kilncms' } }];
  if (url === 'https://api.github.com/repos/kilncms/kiln/traffic/views?per=day') return [200, traffic('views', [['2026-12-04', 80, 30], ['2026-12-05', 10, 4]])];
  if (url === 'https://api.github.com/repos/kilncms/kiln/traffic/clones?per=day') return [200, traffic('clones', [['2026-12-04', 9, 6]])];
};
const numbers = (env) => env.kiln_cloud.db.prepare('SELECT day, source, n FROM public_numbers ORDER BY day, source').all().map(r => `${r.day} ${r.source} ${r.n}`);
const TOKEN = 'github_pat_test_value_never_printed';

test('the daily job stores each source once a day, every day of each answer once, and asks nothing before 08:00 UTC', { skip: d1Skip }, async () => {
  const { env } = world({ GITHUB_STATS_TOKEN: TOKEN });
  const early = await withAnswers(answers(), () => runPublicNumbers(env, { now: Date.UTC(2026, 11, 5, 7, 55) }));
  assert.deepEqual(early.out, { ran: true, due: false });
  assert.deepEqual(early.asked, []);
  const first = await withAnswers(answers(), () => quietly(() => runPublicNumbers(env, { now: NOON })));
  assert.deepEqual(first.out.out.sources, { 'npm:@kilncms/create': 2, 'npm:kiln-mcp': 2, 'github:repo': 3, 'github:traffic': 6 });
  assert.equal(first.asked.length, 5);
  assert.ok(first.asked.filter(a => a.url.startsWith('https://api.github.com/')).every(a => a.headers.Authorization === `Bearer ${TOKEN}`));
  assert.ok(first.asked.filter(a => a.url.startsWith('https://api.npmjs.org/')).every(a => !a.headers.Authorization));
  assert.deepEqual(numbers(env), [
    '2026-12-03 npm:@kilncms/create 5', '2026-12-03 npm:kiln-mcp 1',
    '2026-12-04 github:cloners 6', '2026-12-04 github:clones 9', '2026-12-04 github:viewers 30', '2026-12-04 github:views 80', '2026-12-04 npm:@kilncms/create 7', '2026-12-04 npm:kiln-mcp 2',
    '2026-12-05 github:forks 5', '2026-12-05 github:issues 2', '2026-12-05 github:stars 40', '2026-12-05 github:viewers 4', '2026-12-05 github:views 10',
  ]);
  // Later runs that day ask nothing.
  const again = await withAnswers(answers(), () => runPublicNumbers(env, { now: NOON + 5 * 3600e3 }));
  assert.deepEqual(again.asked, []);
  assert.deepEqual(Object.values(again.out.sources), SOURCES.map(() => 'done'));
  // The next day, a day read again is corrected in place, not stored twice.
  const next = NOON + DAY;
  await withAnswers(answers({ 'https://api.github.com/repos/kilncms/kiln/traffic/views?per=day': [200, traffic('views', [['2026-12-05', 25, 9], ['2026-12-06', 3, 1]])] }), () => quietly(() => runPublicNumbers(env, { now: next })));
  const views = numbers(env).filter(l => l.includes('github:views'));
  assert.deepEqual(views, ['2026-12-04 github:views 80', '2026-12-05 github:views 25', '2026-12-06 github:views 3']);
});

test('the daily job survives one source failing, says so without the token, and asks it again only the next hour', { skip: d1Skip }, async () => {
  const { env } = world({ GITHUB_STATS_TOKEN: TOKEN });
  const broken = answers({ 'https://api.npmjs.org/downloads/range/last-week/@kilncms/create': [500, { error: 'down' }], 'https://api.github.com/repos/kilncms/kiln': new Error(`network down for ${'https://api.github.com/repos/kilncms/kiln'}`) });
  const run = await withAnswers(broken, () => quietly(() => runPublicNumbers(env, { now: NOON })));
  assert.deepEqual(run.out.out.sources, { 'npm:@kilncms/create': 'failed', 'npm:kiln-mcp': 2, 'github:repo': 'failed', 'github:traffic': 6 });
  assert.equal(run.out.said.filter(s => s.includes('public_numbers_failed')).length, 2);
  assert.ok(!run.out.said.join('\n').includes(TOKEN));
  assert.ok(numbers(env).some(l => l.includes('npm:kiln-mcp')));
  // The same hour: the failed ones are not asked again, the stored ones are done.
  const sameHour = await withAnswers(answers(), () => runPublicNumbers(env, { now: NOON + 20 * 60e3 }));
  assert.deepEqual(sameHour.asked, []);
  assert.deepEqual(sameHour.out.sources, { 'npm:@kilncms/create': 'tried', 'npm:kiln-mcp': 'done', 'github:repo': 'tried', 'github:traffic': 'done' });
  // The next hour they are, and stored.
  const later = await withAnswers(answers(), () => runPublicNumbers(env, { now: NOON + 3600e3 }));
  assert.deepEqual(later.asked.map(a => a.url), ['https://api.npmjs.org/downloads/range/last-week/@kilncms/create', 'https://api.github.com/repos/kilncms/kiln']);
  assert.ok(numbers(env).includes('2026-12-05 github:stars 40'));
  // An answer with a number Kiln cannot read is a failure too, and stores nothing of that source.
  const odd = world();
  const r = await withAnswers(answers({ 'https://api.github.com/repos/kilncms/kiln': [200, { stargazers_count: 'many' }] }), () => quietly(() => runPublicNumbers(odd.env, { now: NOON })));
  assert.equal(r.out.out.sources['github:repo'], 'failed');
  assert.ok(!numbers(odd.env).some(l => l.includes('github:')));
});

test('without GITHUB_STATS_TOKEN, traffic is not asked for and the repository numbers are read without a token', { skip: d1Skip }, async () => {
  const { env } = world();
  const run = await withAnswers(answers(), () => runPublicNumbers(env, { now: NOON }));
  assert.equal(run.out.sources['github:traffic'], 'no_token');
  assert.ok(!run.asked.some(a => a.url.includes('/traffic/')));
  assert.ok(run.asked.every(a => !a.headers.Authorization));
  assert.ok(numbers(env).includes('2026-12-05 github:stars 40'));
  // It is not asked again that day.
  assert.equal((await withAnswers(answers(), () => runPublicNumbers(env, { now: NOON + 2 * 3600e3 }))).out.sources['github:traffic'], 'done');
});

test('the 400-day clean-up: older rows go, the rest stay, from the schedule too and also while the switch is off', { skip: d1Skip }, async () => {
  const { env } = world({ on: false });
  const now = Date.now();
  const put = env.kiln_cloud.db.prepare("INSERT INTO usage_pings (install_id, day, version, command) VALUES (?, ?, '0.19.2', 'update')");
  put.run(id(1), utcDay(now - 401 * DAY));
  put.run(id(2), utcDay(now - 400 * DAY));
  put.run(id(3), utcDay(now));
  const { said } = await quietly(() => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: now }, env));
  assert.ok(said.some(s => s.includes('"job":"usage_prune","ok":true')));
  assert.ok(!said.some(s => s.includes('"job":"public_numbers"')));
  assert.deepEqual(rows(env).map(r => r.install_id), [id(2), id(3)]);
  assert.deepEqual(await prunePings(env, { now: now + DAY }), { ran: true, removed: 1 });
  assert.deepEqual(await prunePings({}), { ran: false });
});

test('the operator route: refused signed out, to a customer, and to a Google or email session carrying the operator\'s GitHub id', { skip: d1Skip }, async () => {
  const { env, kv } = world({ CLOUD_ADMIN: undefined, CLOUD_ADMIN_ID: '101' });
  kv.map.set('csess:tok-op', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_x' }));
  kv.map.set('csess:tok-uma', JSON.stringify({ account_id: 'acct-uma', login: 'uma', uid: 202, gh: 'gho_u' }));
  kv.map.set('csess:tok-google', JSON.stringify({ account_id: 'acct-1', uid: 101, google: { email: 'ada@example.com', name: 'Ada' } }));
  kv.map.set('csess:tok-email', JSON.stringify({ account_id: 'acct-1', uid: 101, byEmail: { email: 'ada@example.com' } }));
  addAccount(env, { id: 'acct-uma', github_login: 'uma', email: 'uma@example.com' });
  const signedOut = await call(env, '/admin/cloud/usage');
  assert.ok([401, 403].includes(signedOut.status), String(signedOut.status));
  for (const token of ['tok-uma', 'tok-google', 'tok-email']) {
    const r = await call(env, '/admin/cloud/usage', token);
    assert.equal(r.status, 403, token);
    assert.equal(r.json.installs, undefined, token);
  }
  assert.equal((await call(env, '/admin/cloud/usage', 'tok-op')).status, 200);
  // Switched off, the operator is told it is not recording, and nothing is read.
  const off = world({ on: false });
  assert.deepEqual((await call(off.env, '/admin/cloud/usage', 'tok')).json, { ok: true, recording: false });
});

test('the operator\'s figures: 90 days of numbers, installs this week and last, new installs a week, versions, adapters and buckets', { skip: d1Skip }, async () => {
  const { env } = world();
  const now = Date.now();
  const db = env.kiln_cloud.db;
  const put = db.prepare('INSERT INTO usage_pings (install_id, day, version, command, adapter, node_major, os, sites, editors, published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const d = (k) => utcDay(now - k * DAY);
  put.run(id(1), d(0), '0.19.2', 'update', 'html', 22, 'darwin', null, null, null);
  put.run(id(1), d(3), '0.19.1', 'worker-weekly', null, null, null, '2-5', '1', 1);
  put.run(id(1), d(30), '0.18.0', 'create', 'html', 22, 'darwin', null, null, null);
  put.run(id(2), d(1), '0.19.2', 'create', 'astro', 20, 'linux', null, null, null);
  put.run(id(3), d(2), '0.19.1', 'worker-weekly', null, null, null, '1', '1', 0);
  put.run(id(4), d(9), '0.18.0', 'update', 'html', 22, 'win32', null, null, null);
  put.run(id(4), d(200), '0.10.0', 'create', 'html', 22, 'win32', null, null, null);
  const num = db.prepare('INSERT INTO public_numbers (day, source, n, at) VALUES (?, ?, ?, 1)');
  num.run(d(0), 'github:stars', 40); num.run(d(0), 'npm:kiln-mcp', 3); num.run(d(1), 'npm:kiln-mcp', 4); num.run(d(95), 'npm:kiln-mcp', 9);
  const r = await call(env, '/admin/cloud/usage', 'tok');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.recording, true);
  assert.equal(j.today, d(0));
  assert.deepEqual(j.public, [{ day: d(0), 'github:stars': 40, 'npm:kiln-mcp': 3 }, { day: d(1), 'npm:kiln-mcp': 4 }]);
  assert.equal(j.installs.this_week, 3);
  assert.equal(j.installs.last_week, 1);
  assert.equal(j.installs.new_by_week.length, 12);
  assert.deepEqual(j.installs.new_by_week.slice(0, 5).map(w => w.n), [2, 0, 0, 0, 1]);   // id 2 and 3 this week; id 1 thirty days ago
  assert.deepEqual(j.installs.versions, [{ version: '0.19.2', n: 2 }, { version: '0.19.1', n: 1 }]);
  assert.deepEqual(j.installs.adapters, [{ adapter: 'astro', n: 1 }, { adapter: 'html', n: 1 }]);
  assert.deepEqual(j.installs.commands, [{ command: 'create', n: 1 }, { command: 'update', n: 1 }, { command: 'worker-weekly', n: 1 }]);
  assert.deepEqual(j.installs.sites, [{ bucket: '1', n: 1 }, { bucket: '2-5', n: 1 }]);
  assert.deepEqual(j.installs.editors, [{ bucket: '1', n: 2 }]);
  assert.deepEqual(j.installs.published, { yes: 1, no: 1 });
  assert.deepEqual(await usagePage(env, { now }), (({ ok, recording, ...rest }) => rest)(j));
});
