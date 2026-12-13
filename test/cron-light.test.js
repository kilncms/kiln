/**
 * The five-minute run on a copy of Kiln someone runs themselves (no Kiln Cloud
 * database) is kept light in KV (worker/index.js, "The five-minute run, kept
 * light"). Cloudflare's free plan allows 1,000 KV listings and 1,000 writes a
 * day for the whole account; listing the scheduled publishes and the moves on
 * every run used 864 listings a day and 288 writes with nothing scheduled, and
 * the account's other workers ran out of KV.
 *
 * Here: a day with nothing scheduled, one post scheduled and published, a post
 * that cannot go out yet, a post stored before the update, and Kiln Cloud's
 * run, which lists every time as before.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { editorEnv, fakeKV, withFetch, call, REPO, b64 } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';

const at = (h, m) => Date.UTC(2026, 11, 12, h, m);
const GRANTED = { features: ['schedule'] };
const PEOPLE = { [`people:${REPO}`]: [{ email: 'sam@example.com', name: 'Sam', role: 'editor', paths: [''], features: GRANTED.features }] };
// The weekly usage ping (usage.js), on as the setup tool makes it, picks a random time in the week for its
// first ping and lists KV then. Set well after these tests' runs, so the counts below are the schedules' own.
const WEEKLY = { 'usage:weekly': { id: '0b6c7a52-6f53-4b1e-9d0e-2d7f4c3a9e11', next: at(9, 0) + 30 * 864e5 } };

/** Count every KV call made through `kv` from here on, by kind. */
function counted(kv) {
  const n = { get: 0, put: 0, delete: 0, list: 0 };
  for (const op of Object.keys(n)) {
    const f = kv[op].bind(kv);
    kv[op] = async (...a) => { n[op]++; return f(...a); };
  }
  return {
    n,
    since() { const was = { ...n }; return () => Object.fromEntries(Object.keys(n).map(k => [k, n[k] - was[k]])); },
  };
}

/** Run `fn` with Date.now() answering `clock.now`, and the run's log lines kept out of the test output. */
async function onClock(clock, fn) {
  const real = Date.now;
  const was = [console.log, console.warn, console.error];
  Date.now = () => clock.now;
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { Date.now = real; [console.log, console.warn, console.error] = was; }
}

const run = (env, when) => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: when }, env);
/** The schedules' notes that are written (cron:note:0 to 3), in key order. */
const notes = (env) => [...env.KILN.map.keys()].filter(k => k.startsWith('cron:note:')).sort().map(k => JSON.parse(env.KILN.map.get(k)));
const schedule = (env, when, html, file = 'index.html') => call(env, 'POST', '/schedule', { body: { repo: REPO, path: file, branch: 'main', edits: [{ key: 't', html }], at: new Date(when).toISOString(), desc: 'Home' } });

test('a self-hosted copy with nothing scheduled: a day of five-minute runs lists KV once an hour and writes about once an hour, not every run', async () => {
  // As the setup tool makes it: usage pings on. This copy's weekly ping falls due at noon (usage.js), and lists twice then.
  const env = { ALLOWED_ORIGINS: 'https://site.example', USAGE_PINGS: 'on', KILN: fakeKV({ 'usage:weekly': { id: '0b6c7a52-6f53-4b1e-9d0e-2d7f4c3a9e11', next: at(12, 0) } }) };
  const kv = counted(env.KILN);
  const clock = { now: at(0, 0) };
  const per = [];
  await withFetch(async () => new Response('{}', { status: 200 }), () => onClock(clock, async () => {
    for (let i = 0; i < 288; i++) {
      clock.now = at(0, 0) + i * 5 * 60e3;
      const d = kv.since();
      await run(env, clock.now);
      per.push({ minute: new Date(clock.now).getUTCMinutes(), ...d() });
    }
  }));
  // A run that is not the hourly one reads a little (cron:next, the four notes, the weekly ping's date) and lists and writes nothing.
  for (const r of per.filter(r => r.minute !== 0)) {
    assert.equal(r.list, 0, `no listing at minute ${r.minute}`);
    assert.equal(r.put + r.delete, 0, `no write at minute ${r.minute}`);
    assert.ok(r.get <= 6, `at most six reads at minute ${r.minute}`);
  }
  // The day: three listings an hour (was 864 a day) and one heartbeat an hour (was 288), well inside the
  // free plan; and the weekly ping's two listings and one write.
  assert.equal(kv.n.list, 72 + 2);
  assert.ok(kv.n.put + kv.n.delete <= 24 + 1 + 1, `writes in the day: ${kv.n.put + kv.n.delete}`);
  assert.ok(kv.n.get <= 6 * 288 + 5, `reads in the day: ${kv.n.get} (the free plan allows 100,000)`);
  assert.deepEqual(JSON.parse(env.KILN.map.get('cron:next')), { at: null, listed: at(0, 0) }, 'written once, by the first run');
});

test('one post scheduled on a self-hosted copy: nothing is listed until it is due, it goes out on time, and nothing is listed after', async () => {
  const gh = fakeGitHub({ repo: REPO, files: { 'index.html': '<h1 data-cms="t">Now</h1>' } });
  const env = editorEnv(GRANTED, { ...PEOPLE, ...WEEKLY });
  const kv = counted(env.KILN);
  const clock = { now: at(9, 0) };
  await withFetch(gh.handler, () => onClock(clock, async () => {
    await run(env, clock.now);   // the first run lists: nothing waits
    assert.deepEqual(JSON.parse(env.KILN.map.get('cron:next')), { at: null, listed: at(9, 0) });
    clock.now = at(9, 2);
    const made = await call(env, 'POST', '/schedule', { body: { repo: REPO, path: 'index.html', branch: 'main', edits: [{ key: 't', html: 'Soon' }], at: new Date(at(9, 30)).toISOString(), desc: 'Home' } });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    assert.deepEqual(notes(env), [{ at: at(9, 30), wrote: at(9, 2) }], 'the schedule notes when it is due');
    assert.deepEqual(JSON.parse(env.KILN.map.get('cron:next')), { at: null, listed: at(9, 0) }, 'and leaves cron:next to the run');
    for (let m = 5; m < 30; m += 5) {
      clock.now = at(9, m);
      const d = kv.since();
      await run(env, clock.now);
      assert.deepEqual(d(), { get: 6, put: 0, delete: 0, list: 0 }, `9:${m}: a look at cron:next and the notes (and the weekly ping's date), nothing listed`);
    }
    assert.equal(gh.read('index.html'), '<h1 data-cms="t">Now</h1>', 'not before its time');
    clock.now = at(9, 30);
    const due = kv.since();
    await run(env, clock.now);
    assert.equal(gh.read('index.html'), '<h1 data-cms="t">Soon</h1>', 'published when due');
    assert.equal([...env.KILN.map.keys()].some(k => k.startsWith('sched:')), false);
    assert.equal(due().list, 3, 'the run that is due lists as before');
    assert.deepEqual(JSON.parse(env.KILN.map.get('cron:next')), { at: null, listed: at(9, 30) }, 'nothing waits any more, and the note is settled');
    for (const m of [35, 40, 45]) {
      clock.now = at(9, m);
      const d = kv.since();
      await run(env, clock.now);
      assert.equal(d().list, 0, `9:${m}: nothing listed after it went out`);
    }
  }));
});

test('a post that cannot go out yet is tried every run for an hour after it was due, then at the hourly run', async () => {
  const id = 'f'.repeat(32);
  const env = { ALLOWED_ORIGINS: 'https://site.example', KILN: fakeKV({
    ...WEEKLY,
    'cron:next': { at: at(9, 0) },
    [`sched:${id}`]: { repo: REPO, path: 'index.html', branch: 'main', edits: null, content: b64('<h1>Soon</h1>'), message: 'Scheduled', at: at(9, 0), desc: 'Home', by: 'Sam' },
  }) };
  const kv = counted(env.KILN);
  const clock = { now: at(9, 5) };
  const listed = [];
  // GitHub cannot be reached: no installation token, nothing published.
  await withFetch(async () => new Response('{}', { status: 503 }), () => onClock(clock, async () => {
    for (let t = at(9, 5); t <= at(11, 5); t += 5 * 60e3) {
      clock.now = t;
      const d = kv.since();
      await run(env, t);
      if (d().list) listed.push(new Date(t).toISOString().slice(11, 16));
    }
  }));
  assert.ok(env.KILN.map.has(`sched:${id}`), 'still waiting to go out');
  assert.deepEqual(listed, ['09:05', '09:10', '09:15', '09:20', '09:25', '09:30', '09:35', '09:40', '09:45', '09:50', '09:55', '10:00', '11:00']);
});

test('a post stored before the update (no cron:next yet) goes out on the first run, whatever the minute', async () => {
  const gh = fakeGitHub({ repo: REPO, files: { 'index.html': '<h1>Now</h1>' } });
  const env = editorEnv(GRANTED, {
    ...PEOPLE,
    ...WEEKLY,
    'sched:0123': { repo: REPO, path: 'index.html', branch: 'main', edits: null, content: b64('<h1>Soon</h1>'), message: 'Scheduled', at: at(9, 0), desc: 'Home', by: 'Sam' },
  });
  await withFetch(gh.handler, () => onClock({ now: at(9, 25) }, () => run(env, at(9, 25))));
  assert.equal(gh.read('index.html'), '<h1>Soon</h1>');
  assert.deepEqual(JSON.parse(env.KILN.map.get('cron:next')), { at: null, listed: at(9, 25) });
});

test('Kiln Cloud: every run lists the schedules and the moves as before, and cron:next and the notes are never read or written', async () => {
  const d1 = { prepare: () => ({ first: async () => null, bind() { return this; }, run: async () => ({}), all: async () => ({ results: [] }) }) };
  const env = { ALLOWED_ORIGINS: 'https://site.example', KILN: fakeKV(), kiln_cloud: d1 };
  const seen = [];
  const { list, get, put } = env.KILN;
  env.KILN.list = async (o) => { seen.push(`list ${o.prefix}`); return list(o); };
  env.KILN.get = async (k, t) => { seen.push(`get ${k}`); return get(k, t); };
  env.KILN.put = async (k, v, o) => { seen.push(`put ${k}`); return put(k, v, o); };
  await withFetch(async () => undefined, () => onClock({ now: at(9, 10) }, async () => {
    await run(env, at(9, 10));
    await run(env, at(9, 15));
  }));
  assert.equal(seen.filter(s => s === 'list sched:').length, 2);
  assert.equal(seen.filter(s => s === 'list rmove:').length, 4);
  assert.equal(seen.filter(s => s === 'put hb:cron').length, 2, 'the heartbeat every run');
  assert.equal(seen.some(s => / cron:(next|note)/.test(s)), false);
});

test('a post scheduled while a run is listing (its listing does not show it yet) still goes out on time', async () => {
  const gh = fakeGitHub({ repo: REPO, files: { 'index.html': '<h1 data-cms="t">Now</h1>', 'about.html': '<h1 data-cms="t">About</h1>' } });
  const env = editorEnv(GRANTED, { ...PEOPLE, ...WEEKLY });
  const clock = { now: at(9, 0) };
  await withFetch(gh.handler, () => onClock(clock, async () => {
    await run(env, clock.now);
    clock.now = at(9, 1);
    assert.equal((await schedule(env, at(9, 30), 'Soon')).status, 200);
    // 9:30: the run lists the schedules, and while it does, someone in another place schedules a second
    // post for 9:40. The run's place is a minute behind: its listing does not show the new post, and its
    // reads of the cron: keys still answer what they held when the run began.
    const { list, get } = env.KILN;
    const held = new Map([...env.KILN.map].filter(([k]) => k.startsWith('cron:')));
    let made = null, inRun = false;
    env.KILN.list = async (o) => {
      const page = await list.call(env.KILN, o);
      if (o?.prefix === 'sched:' && !made) { inRun = false; made = await schedule(env, at(9, 40), 'Later', 'about.html'); inRun = true; }
      return page;
    };
    env.KILN.get = async (k, t) => {
      if (!inRun || !k.startsWith('cron:')) return get.call(env.KILN, k, t);
      const v = held.get(k);
      return v === undefined ? null : t === 'json' ? JSON.parse(v) : v;
    };
    clock.now = at(9, 30);
    inRun = true;
    await run(env, clock.now);
    inRun = false;
    Object.assign(env.KILN, { list, get });
    assert.equal(made?.status, 200);
    assert.equal(gh.read('index.html'), '<h1 data-cms="t">Soon</h1>', 'the first post went out at 9:30');
    for (const m of [35, 40]) { clock.now = at(9, m); await run(env, clock.now); }
    assert.equal(gh.read('about.html'), '<h1 data-cms="t">Later</h1>', 'the second went out at 9:40, not at the hourly run');
  }));
});

test('two posts scheduled a minute apart both go out on time, whichever notes they share', async () => {
  const gh = fakeGitHub({ repo: REPO, files: { 'index.html': '<h1 data-cms="t">Now</h1>', 'about.html': '<h1 data-cms="t">About</h1>' } });
  const env = editorEnv(GRANTED, { ...PEOPLE, ...WEEKLY });
  const clock = { now: at(9, 0) };
  const out = {};
  await withFetch(gh.handler, () => onClock(clock, async () => {
    await run(env, clock.now);
    clock.now = at(9, 1); await schedule(env, at(9, 50), 'Later', 'about.html');
    clock.now = at(9, 2); await schedule(env, at(9, 20), 'Soon');
    for (let m = 5; m <= 55; m += 5) {
      clock.now = at(9, m);
      await run(env, clock.now);
      for (const f of ['index.html', 'about.html']) if (!out[f] && !/Now|About/.test(gh.read(f))) out[f] = m;
    }
  }));
  assert.deepEqual(out, { 'index.html': 20, 'about.html': 50 });
});

test('a self-hosted copy whose listings fail all day (the account has used its 1,000): every run tries again, and cron:next is written once, not every run', async () => {
  const env = { ALLOWED_ORIGINS: 'https://site.example', KILN: fakeKV({ ...WEEKLY }) };
  env.KILN.list = async () => { throw new Error('KV list limit exceeded for the day'); };
  const kv = counted(env.KILN);
  let nextWrites = 0;
  const put = env.KILN.put;
  env.KILN.put = async (k, v, o) => { if (k === 'cron:next') nextWrites++; return put(k, v, o); };
  const clock = { now: at(9, 5) };
  await withFetch(async () => new Response('{}', { status: 200 }), () => onClock(clock, async () => {
    for (let t = at(9, 5); t <= at(11, 55); t += 5 * 60e3) { clock.now = t; await run(env, t); }
  }));
  assert.equal(nextWrites, 1, 'the first run says "look again"; the runs after find that already said');
  assert.ok(kv.n.list >= 35, `every run tried to list: ${kv.n.list}`);
});
