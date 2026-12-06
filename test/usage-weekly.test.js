/**
 * The weekly anonymous ping from a copy of the service someone runs
 * themselves (worker/usage.js weeklyPing, from the five-minute schedule). It
 * goes once a week at a moment each copy picks at random, carries only the id,
 * the version and three buckets, gives up after 1.5 seconds, and never runs
 * where USAGE_PINGS is off, DO_NOT_TRACK is set, or on Kiln's own service (the
 * kiln_cloud database bound, or the receiver on).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { weeklyPing, weeklyPingsOn, weeklyCounts, markPublished, bucket, PING_URL, PING_LIMIT_MS } from '../worker/usage.js';
import { fakeKV } from './worker-harness.js';

const DAY = 86400e3;
const WEEK = 7 * DAY;
const T0 = Date.parse('2026-12-07T12:00:00Z');
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const people = (n, role = 'editor') => Array.from({ length: n }, (_, i) => ({ email: `p${i}@example.com`, name: `Person ${i}`, role }));
function recorder() {
  const sent = [];
  return { sent, fetchImpl: async (url, init) => { sent.push({ url, body: JSON.parse(init.body), init }); return new Response(null, { status: 204 }); } };
}

test('once a week at a random moment, with only the id, the version and the buckets', async () => {
  const kv = fakeKV({
    'people:ada/site-one': people(2).concat(people(3, 'member')),
    'people:ada/site-two': people(1),
    'ebuild:ada/site-three': { build: 'abc', at: T0 },
  });
  const env = { KILN: kv };
  const { sent, fetchImpl } = recorder();
  // First run: an id and a moment within the coming week are chosen; nothing is sent.
  assert.deepEqual(await weeklyPing(env, { now: T0, version: '0.19.3', fetchImpl, random: () => 0.5 }), { ran: false, first: true });
  const mark = JSON.parse(kv.map.get('usage:weekly'));
  assert.match(mark.id, UUID4);
  assert.equal(mark.next, T0 + WEEK / 2);
  // Every five minutes until then: nothing.
  for (let t = T0; t < mark.next; t += 6 * 3600e3) assert.equal((await weeklyPing(env, { now: t, version: '0.19.3', fetchImpl })).ran, false);
  assert.equal(sent.length, 0);
  // The moment comes: one ping, and the next moment a week on.
  await markPublished(env, { now: mark.next - DAY });
  const out = await weeklyPing(env, { now: mark.next + 1000, version: '0.19.3', fetchImpl });
  assert.equal(out.ran, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, PING_URL);
  assert.deepEqual(sent[0].body, { id: mark.id, v: '0.19.3', cmd: 'worker-weekly', sites: '2-5', editors: '2-5', published: true });
  assert.equal(JSON.parse(kv.map.get('usage:weekly')).next, mark.next + WEEK);
  // The rest of that week: nothing more.
  for (let t = mark.next + 1000; t < mark.next + WEEK; t += 6 * 3600e3) await weeklyPing(env, { now: t, version: '0.19.3', fetchImpl });
  assert.equal(sent.length, 1);
  // A copy that was switched off for three weeks pings once, and keeps its weekly moment.
  await weeklyPing(env, { now: mark.next + 3 * WEEK + 5, version: '0.19.3', fetchImpl });
  assert.equal(sent.length, 2);
  assert.equal(JSON.parse(kv.map.get('usage:weekly')).next, mark.next + 4 * WEEK);
  // Nothing in any ping names a site, a person or an address. The id is left out of this scan: it is checked
  // above (the random UUID kept in the mark), and its hex letters can spell "ada" by chance (about 1 run in 140).
  for (const s of sent) assert.equal(s.body.id, mark.id);
  const text = JSON.stringify(sent.map(({ body: { id, ...rest } }) => rest));
  for (const word of ['ada', 'site-', 'example.com', 'Person', '@']) assert.equal(text.includes(word), false, word);
});

test('the buckets: 0, 1, 2-5, 6+; editors only, all sites together; published only within 7 days', async () => {
  assert.deepEqual([0, 1, 2, 5, 6, 40].map(bucket), ['0', '1', '2-5', '2-5', '6+', '6+']);
  assert.deepEqual(await weeklyCounts({ KILN: fakeKV() }), { sites: '0', editors: '0', published: false });
  const many = {};
  for (let i = 0; i < 9; i++) many[`people:o/s${i}`] = people(1).concat(people(2, 'member'));
  assert.deepEqual(await weeklyCounts({ KILN: fakeKV(many) }), { sites: '6+', editors: '6+', published: false });
  assert.deepEqual(await weeklyCounts({ KILN: fakeKV({ 'people:o/a': people(1), 'ebuild:O/A': { build: 'x' } }) }), { sites: '1', editors: '1', published: false });
  // A publish keeps the moment for 8 days.
  const kv = fakeKV();
  await markPublished({ KILN: kv }, { now: T0 });
  assert.equal(kv.map.get('usage:published'), new Date(T0).toISOString());
  assert.equal((await weeklyCounts({ KILN: kv })).published, true);
});

test('the marker: ten publishes in a week make one KV write, a publish 7 days on one more; none when off or on Kiln\'s service', async () => {
  const counted = (extra = {}) => {
    const kv = fakeKV();
    const ops = { get: 0, put: 0 };
    const env = { ...extra, KILN: { ...kv, map: kv.map,
      get: async (...a) => { ops.get++; return kv.get(...a); },
      put: async (k, v, o) => { ops.put++; assert.equal(k, 'usage:published'); assert.equal(o.expirationTtl, 8 * 86400); return kv.put(k, v, o); } } };
    return { env, ops, kv };
  };
  const week = Array.from({ length: 10 }, (_, i) => T0 + Math.floor(i * (WEEK - 3600e3) / 9));   // T0 .. T0 + 6 days 23 hours
  const { env, ops } = counted();
  for (const now of week) await markPublished(env, { now });
  assert.equal(ops.put, 1, 'one write for ten publishes in a week');
  assert.equal(ops.get, 10, 'one read each');
  assert.equal((await weeklyCounts(env)).published, true);
  await markPublished(env, { now: T0 + WEEK });
  assert.equal(ops.put, 2, 'a publish 7 days after the write writes once more');
  await markPublished(env, { now: T0 + WEEK + DAY });
  assert.equal(ops.put, 2);
  // The switch off, DO_NOT_TRACK, or Kiln's own service: no read, no write.
  for (const extra of [{ USAGE_PINGS: 'off' }, { DO_NOT_TRACK: '1' }, { kiln_cloud: {} }, { kiln_cloud: {}, USAGE_RECEIVER: 'on' }]) {
    const c = counted(extra);
    for (const now of [...week, T0 + WEEK]) await markPublished(c.env, { now });
    assert.deepEqual(c.ops, { get: 0, put: 0 }, JSON.stringify(Object.keys(extra)));
  }
});

test('never where USAGE_PINGS is off, DO_NOT_TRACK is set, or on Kiln\'s own service; nothing is read or written there', async () => {
  const offs = [{ USAGE_PINGS: 'off' }, { USAGE_PINGS: '0' }, { USAGE_PINGS: 'false' }, { USAGE_PINGS: 'OFF' }, { DO_NOT_TRACK: '1' },
    { kiln_cloud: {} }, { kiln_cloud: {}, USAGE_RECEIVER: 'on' }];
  for (const extra of offs) {
    const touched = [];
    const kv = new Proxy(fakeKV(), { get: (t, k) => (typeof t[k] === 'function' ? (...a) => { touched.push(k); return t[k](...a); } : t[k]) });
    const env = { KILN: kv, ...extra };
    assert.equal(weeklyPingsOn(env), false, JSON.stringify(Object.keys(extra)));
    const fetchImpl = () => { throw new Error('sent while off'); };
    assert.deepEqual(await weeklyPing(env, { now: T0, version: '0.19.3', fetchImpl }), { ran: false, off: true });
    await markPublished(env, { now: T0 });
    assert.deepEqual(touched, [], `KV touched with ${JSON.stringify(Object.keys(extra))}`);
  }
  assert.equal(weeklyPingsOn({ KILN: fakeKV(), USAGE_PINGS: 'on', DO_NOT_TRACK: '0' }), true);
  // The receiver needs the database (engage.js), so a copy without one is never the receiving service.
  assert.equal(weeklyPingsOn({ KILN: fakeKV(), USAGE_RECEIVER: 'on' }), true);
});

test('a ping that hangs or fails costs at most 1.5 seconds, is not tried again, and never throws', async () => {
  const kv = fakeKV({ 'usage:weekly': { id: '00000000-0000-4000-8000-000000000001', next: T0 } });
  let asked = 0;
  const t0 = Date.now();
  const out = await weeklyPing({ KILN: kv }, { now: T0, version: '0.19.3', fetchImpl: () => { asked++; return new Promise(() => {}); } });
  assert.ok(Date.now() - t0 < PING_LIMIT_MS + 300);
  assert.equal(out.ran, true);
  assert.equal(asked, 1);
  assert.equal(JSON.parse(kv.map.get('usage:weekly')).next, T0 + WEEK, 'moved on before sending');
  await weeklyPing({ KILN: kv }, { now: T0 + 60e3, version: '0.19.3', fetchImpl: () => { asked++; throw new Error('down'); } });
  assert.equal(asked, 1, 'no retry within the week');
  const broken = { KILN: { get: async () => { throw new Error('KV down'); }, put: async () => { throw new Error('KV down'); } } };
  assert.equal((await weeklyPing(broken, { now: T0, version: '0.19.3' })).ran, false);
});

test('the schedule runs it on a self-hosted copy and not on Kiln\'s own service', async () => {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    asked.push({ url, body: init.body });
    return new Response(null, { status: url === PING_URL ? 204 : 404 });
  };
  const said = [];
  const was = [console.log, console.error];
  console.log = console.error = (...a) => said.push(a.join(' '));
  try {
    const kv = fakeKV({ 'usage:weekly': { id: '00000000-0000-4000-8000-000000000002', next: Date.now() - 1000 } });
    await worker.scheduled({}, { KILN: kv });
    const pings = asked.filter(a => a.url === PING_URL);
    assert.equal(pings.length, 1);
    assert.equal(JSON.parse(pings[0].body).cmd, 'worker-weekly');
    assert.ok(said.some(l => l.includes('"job":"usage_weekly"') && l.includes('"ok":true')));
    // Kiln's own service: the database is bound, so the job is not even called.
    asked.length = 0; said.length = 0;
    const own = fakeKV({ 'usage:weekly': { id: '00000000-0000-4000-8000-000000000003', next: Date.now() - 1000 } });
    await worker.scheduled({}, { KILN: own, kiln_cloud: { prepare: () => { throw new Error('D1 down'); } } });
    assert.equal(asked.filter(a => a.url === PING_URL).length, 0);
    assert.equal(said.some(l => l.includes('usage_weekly')), false);
  } finally {
    globalThis.fetch = real;
    [console.log, console.error] = was;
  }
});
