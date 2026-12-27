/**
 * The jobs that copy sites, as GitHub sees them (worker/copy-jobs.js): which
 * ones are over without a word, and how much of the month's free minutes the
 * copies have used. GitHub is a stand-in; nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FREE_MINUTES, LOOK_EVERY_MS, QUIET_MS, monthMinutes, overJobs, runMinutes, watchMinutes } from '../worker/copy-jobs.js';
import { fakeKV, jsonRes } from './worker-harness.js';

const NOW = Date.UTC(2026, 11, 27, 12), iso = (t) => new Date(t).toISOString();
const run = (id, { from = NOW - 6 * 60000, secs = 2, ...over } = {}) => ({ id: id.charCodeAt(0), display_title: `copy ${id}`, status: 'completed', conclusion: 'failure', run_started_at: iso(from), updated_at: iso(from + secs * 1000), ...over });
const answers = (runs) => async () => jsonRes({ workflow_runs: runs });

test('a copy whose job is over at GitHub without a word is found: never begun, or begun and stopped', async () => {
  const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, asked_at: NOW - 6 * 60000 }));
  const list = answers([
    run('a', { secs: 28 }),                                         // refused: its jobs have no steps
    run('b', { secs: 20 }),                                         // began, and stopped soon
    run('c', { status: 'in_progress', conclusion: null }),          // at work
    run('d', { status: 'completed', conclusion: 'success', secs: 200 }),   // well done: its answer is on the way
    run('e', { from: NOW - 200000, secs: 190 }),                    // over ten seconds ago: its answer may be on the way
    run('somebody-else'),
  ]);
  const steps = { a: [[], []], b: [[{ name: 'Set up job' }], []] };
  const jobs = async (path) => { const m = /^\/actions\/runs\/(\d+)\/jobs$/.exec(path); return m ? jsonRes({ jobs: steps[String.fromCharCode(m[1])].map(s => ({ steps: s })) }) : list(path); };
  assert.deepEqual([...await overJobs(rows, { now: NOW, ask: jobs })], [['a', 'no_job'], ['b', 'tool']]);
  // jobs that cannot be read: the copy is over all the same, and nothing is said about why
  assert.deepEqual([...await overJobs(rows, { now: NOW, ask: async (path) => /jobs$/.test(path) ? jsonRes({}, 500) : list(path) })], [['a', 'tool'], ['b', 'tool']]);
});

test('GitHub is not asked while every copy is young, and an answer that is no list changes nothing', async () => {
  let asked = 0;
  const ask = async () => { asked++; return jsonRes({}, 502); };
  assert.equal((await overJobs([{ id: 'a', asked_at: NOW - QUIET_MS + 1 }], { now: NOW, ask })).size, 0);
  assert.equal((await overJobs([], { now: NOW, ask })).size, 0);
  assert.equal(asked, 0);
  assert.equal((await overJobs([{ id: 'a', asked_at: NOW - QUIET_MS }], { now: NOW, ask })).size, 0);
  assert.equal(asked, 1);
  assert.equal((await overJobs([{ id: 'a', asked_at: 1 }], { now: NOW, ask: async () => { throw new Error('away'); } })).size, 0);
});

test('a run counts its minutes rounded up and one more, and the month has GitHub\'s free ones unless the setting says otherwise', () => {
  assert.deepEqual([runMinutes(run('a')), runMinutes(run('a', { secs: 60 })), runMinutes(run('a', { secs: 61 })), runMinutes({})], [2, 2, 3, 1]);
  assert.deepEqual([undefined, {}, { CONVERT_MONTH_MINUTES: 'many' }, { CONVERT_MONTH_MINUTES: '-3' }, { CONVERT_MONTH_MINUTES: ' 12000 ' }].map(monthMinutes), [FREE_MINUTES, FREE_MINUTES, FREE_MINUTES, FREE_MINUTES, 12000]);
});

test('the operator is told once when the month\'s minutes run short, and once more near the end; the next month starts anew', async () => {
  const env = { KILN: fakeKV() }, notes = [], paths = [];
  let used = 100, now = NOW;
  const ask = async (path) => { paths.push(path); const page = Number(/&page=(\d+)/.exec(path)[1]), full = Math.floor(used / 1000); return jsonRes({ workflow_runs: page <= full ? Array.from({ length: 100 }, () => run('x', { secs: 540 })) : used % 1000 ? [run('x', { secs: (used % 1000 - 1) * 60 })] : [] }); };
  const look = () => watchMinutes(env, { ask, repo: 'kiln-sites/kiln-converter', note: async (subject, lines) => notes.push([subject, ...lines]), now });
  assert.deepEqual(await look(), { looked: true, used: 100, of: 2000 });
  assert.match(decodeURIComponent(paths[0]), /created=>=2026-12-01&/);
  used = 1300;
  assert.deepEqual([(await look()).looked, notes.length], [false, 0], 'not before six hours have passed');
  now += LOOK_EVERY_MS;
  assert.deepEqual([await look(), notes.length], [{ looked: true, used: 1300, of: 2000 }, 1]);
  assert.equal(notes[0][0], "Copying sites has used 1,300 of this month's 2,000 GitHub minutes");
  assert.match(notes[0].join('\n'), /about 140 more copies[\s\S]*organizations\/kiln-sites\/settings\/billing/);
  now += LOOK_EVERY_MS; used = 1500; await look(); assert.equal(notes.length, 1, 'once');
  now += LOOK_EVERY_MS; used = 1900; await look(); assert.equal(notes.length, 2, 'and once more near the end');
  now += LOOK_EVERY_MS; used = 2100; await look(); assert.equal(notes.length, 2);
  now = Date.UTC(2027, 0, 1, 6); used = 1900; await look();
  assert.equal(notes.length, 3, 'a new month: whoever passes both marks at once is told once');
  now += LOOK_EVERY_MS; await look(); assert.equal(notes.length, 3);
});

test('a count that cannot be made is tried again, a note that fails is not sent every five minutes, and nothing is thrown', async () => {
  const env = { KILN: fakeKV() };
  assert.equal((await watchMinutes(env, { ask: async () => jsonRes({}, 403), now: NOW })).looked, false);
  assert.equal((await watchMinutes(env, { ask: async () => { throw new Error('away'); }, now: NOW })).looked, false);
  let tried = 0;
  const args = { ask: answers([run('x', { secs: 1900 * 60 })]), repo: 'o/r', note: async () => { tried++; throw new Error('no mail'); } };
  assert.equal((await watchMinutes(env, { ...args, now: NOW })).used, 1901);
  await watchMinutes(env, { ...args, now: NOW + LOOK_EVERY_MS });
  assert.equal(tried, 1);
  assert.equal((await watchMinutes({}, args)).looked, false);
});
