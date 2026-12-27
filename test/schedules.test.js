/**
 * Scheduled publishing, with many sites on one service (worker/schedules.js):
 *
 *   · A look at the schedules reads the ones it is about, by the note beside each, and none of anybody else's.
 *   · On Kiln Cloud only a site there can schedule, and it holds a hundred at a time.
 *   · A run publishes one of each site in turn and stops at its limit; the rest go out in the next run.
 *   · Somebody taken off the repository on GitHub does not publish by what they left waiting.
 *   · Two accounts made one: what the first had scheduled still goes out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { inTurns, stillMayPush, SCHEDULES_A_RUN, SCHEDULES_A_SITE } from '../worker/schedules.js';
import { editorEnv, fakeKV, withFetch, jsonRes, call, REPO, ORIGIN, b64 } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const PAGE = '<!doctype html><html><body><h1 data-cms="t">Old</h1></body></html>';
const hushed = async (fn) => { const was = [console.log, console.warn, console.error]; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { [console.log, console.warn, console.error] = was; } };
const run = (env) => hushed(() => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env));
const record = (repo, at, more = {}) => ({ repo, path: 'index.html', branch: 'main', edits: [{ key: 't', html: 'New' }], content: null, message: 'm', at, desc: 'Home', by: 'Sam', ...more });
const put = (env, id, v, note = true) => env.KILN.put(`sched:${id}`, JSON.stringify(v), note ? { metadata: { repo: v.repo, at: v.at, ...(v.byEmail && { by: v.byEmail }) } } : {});

/** GitHub for any repository: one page each, who may push (`may`), and what was written. */
function github({ may = {}, users = {}, me = { id: 7, login: 'ada' } } = {}) {
  const wrote = [];
  const handler = async (url, init) => {
    const u = new URL(url), p = decodeURIComponent(u.pathname); let m;
    if (p === '/user') return me ? jsonRes(me) : jsonRes({}, 502);
    if ((m = p.match(/^\/user\/(\d+)$/))) return users[m[1]] ? jsonRes({ id: Number(m[1]), login: users[m[1]] }) : undefined;
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/collaborators\/([^/]+)\/permission$/))) { const a = may[m[2]]; return a === undefined ? undefined : typeof a === 'number' ? jsonRes({}, a) : jsonRes(a); }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/))) {
      if (init.method !== 'PUT') return jsonRes({ sha: 'cur', content: b64(PAGE) });
      wrote.push(m[1]); return jsonRes({ commit: { sha: 'c0ffee' } }, 200);
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)$/))) return jsonRes({ id: 500, full_name: m[1], permissions: { push: true } });
    return undefined;
  };
  return { handler, wrote };
}
const counting = (kv) => { const read = []; const get = kv.get.bind(kv); kv.get = (k, t) => { if (k.startsWith('sched:')) read.push(k); return get(k, t); }; return read; };
const itoks = (...repos) => Object.fromEntries(repos.map(r => [`itok:${r}`, 'installation-token']));

test('a thousand schedules of somebody else\'s are neither read by a run nor by another site\'s list', async () => {
  const env = editorEnv({ features: ['schedule'] }, { [`people:${REPO}`]: [{ email: 'sam@example.com', name: 'Sam', role: 'editor', paths: [''], features: ['schedule'] }] });
  for (let i = 0; i < 1500; i++) await put(env, `f${String(i).padStart(31, '0')}`, record('mallory/many', Date.now() + 9e7));
  await put(env, 'a'.repeat(32), record(REPO, Date.now() - 1000, { byEmail: 'sam@example.com', admin: false }));
  const gh = github(), read = counting(env.KILN);
  const list = await withFetch(gh.handler, () => call(env, 'GET', `/schedules?repo=${REPO}`));
  assert.deepEqual(list.json.schedules.map(s => s.id), ['a'.repeat(32)]);
  assert.equal(read.length, 1);
  read.length = 0;
  await withFetch(gh.handler, () => run(env));
  assert.deepEqual(gh.wrote, [REPO]);
  assert.deepEqual(read, [`sched:${'a'.repeat(32)}`]);
  assert.equal([...env.KILN.map.keys()].filter(k => k.startsWith('sched:')).length, 1500, 'the others wait as they were');
});

test('schedules stored before the note existed are still listed and still go out', async () => {
  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV(itoks(REPO)) };
  await put(env, 'b'.repeat(32), record(REPO, Date.now() - 1000), false);
  const gh = github();
  await withFetch(gh.handler, () => run(env));
  assert.deepEqual(gh.wrote, [REPO]);
  assert.equal(env.KILN.map.has(`sched:${'b'.repeat(32)}`), false);
});

test('one of each site in turn, earliest first, and a run stops at its limit and goes on in the next', async () => {
  const s = (repo, at) => ({ repo, at }), a = [3, 1, 2].map(n => s('a/a', n)), b = [s('b/b', 9)], c = [s('c/c', 5), s('c/c', 4)];
  const order = inTurns([...a, ...b, ...c], () => 0.5).map(x => `${x.repo[0]}${x.at}`);
  assert.deepEqual(order.slice(0, 3).sort(), ['a1', 'b9', 'c4']);
  assert.deepEqual(order.slice(3), ['a2', 'c5', 'a3']);

  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV(itoks('mallory/many', REPO)) };
  const many = SCHEDULES_A_RUN + 5;
  for (let i = 0; i < many; i++) await put(env, `0${String(i).padStart(31, '0')}`, record('mallory/many', Date.now() - 60000));
  await put(env, 'f'.repeat(32), record(REPO, Date.now() - 1000));
  const gh = github();
  await withFetch(gh.handler, () => run(env));
  assert.equal(gh.wrote.length, SCHEDULES_A_RUN);
  assert.ok(gh.wrote.slice(0, 2).includes(REPO), 'the other site did not have to wait behind them');
  await withFetch(gh.handler, () => run(env));
  assert.equal(gh.wrote.length, many + 1);
});

test('on Kiln Cloud: only a site there can schedule, not one whose plan has ended, and a site holds a hundred', { skip: d1Skip }, async () => {
  const kv = fakeKV(), env = cloudEnv(kv, { ALLOWED_ORIGINS: ORIGIN });
  addSite(env, { id: 's1', repo: 'ada/shop', status: 'active', plan: 'cloud', origin: 'https://shop.example' });
  addSite(env, { id: 's2', repo: 'ada/old', status: 'canceled', plan: 'cloud', origin: 'https://old.example' });
  const gh = github();
  const make = (repo) => withFetch(gh.handler, () => call(env, 'POST', '/schedule', { session: null, headers: { Authorization: 'token person' }, body: { repo, path: 'index.html', edits: [{ key: 't', html: 'x' }], at: new Date(Date.now() + 36e5).toISOString() } }));
  const ok = await make('ada/shop');
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(JSON.parse(kv.map.get(`sched:${ok.json.id}`)).gh, { id: 7, login: 'ada' });
  assert.equal(kv.noted.get(`sched:${ok.json.id}`).repo, 'ada/shop');
  assert.deepEqual([(await make('ada/old')).json.code, (await make('stranger/thing')).json.code], ['plan_ended', 'not_on_cloud']);
  for (let i = 1; i < SCHEDULES_A_SITE; i++) await put(env, `e${String(i).padStart(31, '0')}`, record('ada/shop', Date.now() + 9e6));
  const over = await make('ada/shop');
  assert.deepEqual([over.status, over.json.code], [409, 'too_many_waiting']);
  assert.match(over.json.error, /100 changes waiting/);
});

test('GitHub does not say who is asking: nothing is scheduled', async () => {
  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV() };
  const r = await withFetch(github({ me: null }).handler, () => call(env, 'POST', '/schedule', { session: null, headers: { Authorization: 'token person' }, body: { repo: REPO, path: 'index.html', edits: [{ key: 't', html: 'x' }], at: new Date(Date.now() + 36e5).toISOString() } }));
  assert.deepEqual([r.status, r.json.code], [503, 'try_again']);
  assert.equal([...env.KILN.map.keys()].some(k => k.startsWith('sched:')), false);
});

test('taken off the repository on GitHub since: what they left waiting does not go out; when GitHub cannot say, it waits', async () => {
  const gone = async (may, users) => {
    const env = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV(itoks(REPO)) };
    await put(env, 'c'.repeat(32), record(REPO, Date.now() - 1000, { admin: true, gh: { id: 7, login: 'ada' } }));
    const gh = github({ may, users });
    await withFetch(gh.handler, () => run(env));
    return [gh.wrote.length, env.KILN.map.has(`sched:${'c'.repeat(32)}`)];
  };
  const is = (permission, id = 7) => ({ permission, user: { id } });
  assert.deepEqual(await gone({ ada: is('admin') }), [1, false], 'still an owner');
  assert.deepEqual(await gone({ ada: is('write') }), [1, false]);
  assert.deepEqual(await gone({ ada: is('read') }), [0, false], 'anybody can read a public one');
  assert.deepEqual(await gone({ ada: is('none') }), [0, false]);
  assert.deepEqual(await gone({ ada: 502 }), [0, true], 'waits');
  assert.deepEqual(await gone({}), [0, false], 'no such person');
  assert.deepEqual(await gone({ 'ada-new': is('write') }, { 7: 'ada-new' }), [1, false], 'changed their name');
  assert.deepEqual(await gone({ ada: is('admin', 8) }), [0, false], 'the name is somebody else\'s now');
  assert.equal(await withFetch(async () => jsonRes({}, 403), () => stillMayPush({}, REPO, { id: 7, login: 'ada' })), null);
});

test('two accounts made one: what the first had scheduled for a kept site still goes out', { skip: d1Skip }, async () => {
  const kept = 'kiln-sites/oak', kv = fakeKV(itoks(kept)), env = cloudEnv(kv, { ALLOWED_ORIGINS: ORIGIN, KEEP_ORG: 'kiln-sites' });
  addAccount(env, { id: 'acct-new' });
  addSite(env, { id: 's1', account_id: 'acct-new', repo: kept, status: 'active', plan: 'cloud', kept: 1, origin: 'https://oak.example' });
  env.kiln_cloud.exec(`INSERT INTO account_joins (from_id, into_id, from_row, at, "by") VALUES ('acct-gone', 'acct-new', '{}', 1, 'person')`);
  await put(env, 'd'.repeat(32), record(kept, Date.now() - 1000, { admin: true, kept: 'acct-gone', byEmail: 'ada@example.com' }));
  await put(env, 'e'.repeat(32), record(kept, Date.now() - 1000, { admin: true, kept: 'acct-stranger', byEmail: 'm@example.com' }));
  const gh = github();
  await withFetch(gh.handler, () => run(env));
  assert.equal(gh.wrote.length, 1);
  assert.equal([...kv.map.keys()].some(k => k.startsWith('sched:')), false, 'the stranger\'s is dropped');
});

test('a schedule whose page no run gets past is given up on, and everybody else\'s go out', async () => {
  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV(itoks('mallory/bomb', 'mallory/odd', REPO)) };
  await put(env, 'b'.repeat(32), record('mallory/bomb', Date.now() - 9000));
  await put(env, 'c'.repeat(32), record('mallory/odd', Date.now() - 8000));
  await put(env, 'd'.repeat(32), record(REPO, Date.now() - 1000));
  await env.KILN.put(`schedbegun:sched:${'c'.repeat(32)}`, '2');   // begun twice, and the run never came back
  const bomb = '<body><p>' + Array.from({ length: 3000 }, (_, i) => `<b id=${i}>`).join('') + '<p>x'.repeat(3000) + '<h1 data-cms="t">Old</h1>';
  const gh = github();
  const handler = (url, init) => (/bomb\/contents/.test(url) && init?.method !== 'PUT' ? jsonRes({ sha: 'cur', content: b64(bomb) }) : gh.handler(url, init));
  await withFetch(handler, () => run(env));
  assert.deepEqual(gh.wrote, [REPO]);
  assert.deepEqual([...env.KILN.map.keys()].filter(k => /^sched(begun)?:/.test(k)), [], 'neither is tried again, and no mark is left behind');
});
