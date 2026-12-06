/**
 * Anonymous usage counts from `create` and `update` (cli/telemetry.mjs,
 * docs/telemetry.md). Nothing is sent when any switch says off, in a CI build,
 * or after `telemetry off`; when on, the note holds exactly the designed
 * fields; a server that never answers costs at most 1.5 seconds and one that
 * fails prints nothing; the notice shows once, before the first note; the
 * debug variable prints the note and sends nothing. No test touches the
 * network or the real config folder.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, command, whyOff, configFile, readState, PING_URL, LIMIT_MS, NOTICE } from '../cli/telemetry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'cli', 'index.mjs');
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function scratch() {
  const dir = mkdtempSync(path.join(tmpdir(), 'kiln-telemetry-'));
  return { dir, file: path.join(dir, 'kiln', 'telemetry.json'), done: () => rmSync(dir, { recursive: true, force: true }) };
}
/** start() with everything recorded: what was fetched, said and printed, in order. */
function run(over = {}) {
  const events = [];
  const fetchImpl = over.fetchImpl || (async (url, init) => { events.push({ fetch: url, init }); return new Response(null, { status: 204 }); });
  const p = start({ cmd: 'update', adapter: 'html', version: '0.19.3', env: {}, platform: 'darwin', nodeVersion: '22.11.0',
    say: (s) => events.push({ say: s }), debug: (s) => events.push({ debug: s }), ...over, fetchImpl });
  return { p, events };
}

test('nothing is sent, said or written when any switch says off, in a CI build, or after telemetry off', async () => {
  const offs = [{ KILN_TELEMETRY: '0' }, { KILN_TELEMETRY: 'off' }, { KILN_TELEMETRY: 'false' }, { KILN_TELEMETRY: 'OFF' }, { DO_NOT_TRACK: '1' }, { DO_NOT_TRACK: 'true' },
    { CI: 'true' }, { CI: '1' }, { GITHUB_ACTIONS: 'true' }, { GITLAB_CI: 'true' }, { CF_PAGES: '1' }];
  for (const env of offs) {
    const s = scratch();
    const fetchImpl = () => { throw new Error(`fetched with ${JSON.stringify(env)}`); };
    const { p, events } = run({ env, file: s.file, fetchImpl });
    await p;
    assert.deepEqual(events, [], JSON.stringify(env));
    assert.equal(existsSync(s.file), false, `no file written with ${JSON.stringify(env)}`);
    s.done();
  }
  // DO_NOT_TRACK=0 and CI=false are not switches.
  assert.equal(whyOff({ DO_NOT_TRACK: '0', CI: 'false' }, {}), null);
  // After `telemetry off`: nothing, and the file says so.
  const s = scratch();
  assert.equal(command('off', { env: {}, file: s.file }).code, 0);
  assert.equal(readState(s.file).enabled, false);
  const { p, events } = run({ file: s.file, fetchImpl: () => { throw new Error('fetched after telemetry off'); } });
  await p;
  assert.deepEqual(events, []);
  assert.match(command('status', { env: {}, file: s.file }).text, /off: you turned them off/);
  assert.match(command('status', { env: { DO_NOT_TRACK: '1' }, file: s.file }).text, /off: DO_NOT_TRACK/);
  assert.equal(command('on', { env: {}, file: s.file }).code, 0);
  assert.match(command('status', { env: {}, file: s.file }).text, /are on/);
  assert.equal(command('maybe', { env: {}, file: s.file }).code, 2);
  s.done();
});

test('when on, the note holds exactly the designed fields, the notice shows once and before it, and the id stays', async () => {
  const s = scratch();
  const first = run({ file: s.file });
  await first.p;
  assert.equal(first.events.length, 2);
  assert.deepEqual(Object.keys(first.events[0]), ['say'], 'the notice comes before anything is sent');
  for (const line of NOTICE) assert.ok(first.events[0].say.includes(line));
  const sent = first.events[1];
  assert.equal(sent.fetch, PING_URL);
  assert.equal(sent.init.method, 'POST');
  const body = JSON.parse(sent.init.body);
  assert.match(body.id, UUID4);
  assert.deepEqual(body, { id: body.id, v: '0.19.3', cmd: 'update', adapter: 'html', node: 22, os: 'darwin' });
  assert.deepEqual(readState(s.file), { id: body.id, enabled: true, noticeShown: true });

  const second = run({ file: s.file, cmd: 'create', adapter: 'astro', platform: 'freebsd', nodeVersion: '24.0.0' });
  await second.p;
  assert.equal(second.events.length, 1, 'the notice is not shown again');
  assert.deepEqual(JSON.parse(second.events[0].init.body), { id: body.id, v: '0.19.3', cmd: 'create', adapter: 'astro', node: 24, os: 'other' });
  // No adapter known (update --worker): the field is left out, not guessed.
  const third = run({ file: s.file, adapter: undefined });
  await third.p;
  assert.deepEqual(Object.keys(JSON.parse(third.events[0].init.body)).sort(), ['cmd', 'id', 'node', 'os', 'v']);
  s.done();
});

test('a server that never answers costs at most 1.5 seconds; one that fails or a fetch that hangs prints nothing', async () => {
  const sockets = new Set();
  const server = createServer(() => { /* never answers */ });
  server.on('connection', (c) => { sockets.add(c); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  let reached = 0;
  try {
    const s = scratch();
    writeFileSync(path.join(s.dir, 'x'), '');
    const t0 = Date.now();
    const { p, events } = run({ file: s.file, fetchImpl: (url, init) => { reached++; return fetch(`http://127.0.0.1:${port}/usage/ping`, init); } });
    await p;
    const took = Date.now() - t0;
    assert.equal(reached, 1);
    assert.ok(took < LIMIT_MS + 300, `took ${took} ms`);
    assert.deepEqual(events.filter(e => !e.say), [], 'nothing printed on failure');
    // A fetch that ignores its signal and never settles: the cap still ends the wait.
    const t1 = Date.now();
    await run({ file: s.file, fetchImpl: () => new Promise(() => {}) }).p;
    assert.ok(Date.now() - t1 < LIMIT_MS + 300);
    // A fetch that throws, and one that rejects: the promise settles, nothing is printed.
    for (const fetchImpl of [() => { throw new Error('boom'); }, async () => { throw new TypeError('fetch failed'); }]) {
      const r = run({ file: s.file, fetchImpl });
      await r.p;
      assert.deepEqual(r.events, []);
    }
    s.done();
  } finally {
    for (const c of sockets) c.destroy();
    await new Promise(r => server.close(r));
  }
});

test('KILN_TELEMETRY_DEBUG prints the note and sends nothing; a config folder that cannot be written sends nothing', async () => {
  const s = scratch();
  const { p, events } = run({ file: s.file, env: { KILN_TELEMETRY_DEBUG: '1' }, fetchImpl: () => { throw new Error('sent in debug'); } });
  await p;
  const printed = events.find(e => e.debug)?.debug;
  assert.match(printed, /^\[kiln telemetry\] \{/);
  assert.deepEqual(Object.keys(JSON.parse(printed.slice('[kiln telemetry] '.length))), ['id', 'v', 'cmd', 'adapter', 'node', 'os']);
  // The config "folder" is a file: no id can be kept, so nothing is sent (a new id each run would count one person many times).
  writeFileSync(path.join(s.dir, 'blocked'), '');
  const blocked = run({ file: path.join(s.dir, 'blocked', 'kiln', 'telemetry.json'), fetchImpl: () => { throw new Error('sent without a kept id'); } });
  await blocked.p;
  assert.deepEqual(blocked.events, []);
  // A version that is not one: nothing is sent.
  const odd = run({ file: s.file, version: 'unknown', fetchImpl: () => { throw new Error('sent without a version'); } });
  await odd.p;
  assert.deepEqual(odd.events, []);
  assert.equal(configFile({ XDG_CONFIG_HOME: '/x' }, 'linux'), path.join('/x', 'kiln', 'telemetry.json'));
  assert.equal(configFile({ HOME: '/h' }, 'darwin'), path.join('/h', '.config', 'kiln', 'telemetry.json'));
  assert.equal(configFile({ APPDATA: 'C:\\A' }, 'win32'), path.join('C:\\A', 'kiln', 'telemetry.json'));
  s.done();
});

test('the real CLI: update starts one note with the notice, telemetry off stops it, and status says why', () => {
  const s = scratch();
  const site = path.join(s.dir, 'site');
  mkdirSync(path.join(site, 'assets'), { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<html><body><h1>Hi</h1><script src="assets/kiln.js" defer></script></body></html>');
  // A _headers file already there: the one question left is whether to commit (readline takes one piped answer per question asked).
  writeFileSync(path.join(site, '_headers'), '/*\n  X-Frame-Options: DENY\n');
  const env = { ...process.env, NO_COLOR: '1', XDG_CONFIG_HOME: s.dir, HOME: s.dir, KILN_TELEMETRY_DEBUG: '1' };
  for (const k of ['KILN_TELEMETRY', 'DO_NOT_TRACK', 'CI', 'CONTINUOUS_INTEGRATION', 'GITHUB_ACTIONS', 'GITLAB_CI', 'CIRCLECI', 'BUILDKITE', 'TF_BUILD', 'JENKINS_URL', 'CODEBUILD_BUILD_ID', 'CF_PAGES', 'NETLIFY', 'VERCEL']) delete env[k];
  const cli = (args, input = '') => spawnSync(process.execPath, [CLI, ...args], { cwd: site, encoding: 'utf8', input, env, timeout: 60_000 });

  const first = cli(['update'], 'n\n');
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(first.stdout.includes(NOTICE[0]), 'the notice is shown');
  const line = first.stderr.split('\n').find(l => l.startsWith('[kiln telemetry] '));
  assert.ok(line, first.stderr);
  const body = JSON.parse(line.slice('[kiln telemetry] '.length));
  assert.equal(body.cmd, 'update');
  assert.equal(body.adapter, 'html');
  assert.match(body.v, /^\d+\.\d+\.\d+/);
  assert.match(body.id, UUID4);
  const again = cli(['update'], 'n\n');
  assert.equal(again.stdout.includes(NOTICE[0]), false, 'the notice shows once');

  assert.equal(cli(['telemetry', 'off']).status, 0);
  assert.equal(JSON.parse(readFileSync(path.join(s.dir, 'kiln', 'telemetry.json'), 'utf8')).enabled, false);
  const off = cli(['update'], 'n\n');
  assert.equal(off.status, 0);
  assert.equal(off.stderr.includes('[kiln telemetry]'), false, 'nothing after telemetry off');
  assert.match(cli(['telemetry', 'status']).stdout, /off: you turned them off/);
  assert.equal(cli(['telemetry', 'sideways']).status, 2);
  s.done();
});
