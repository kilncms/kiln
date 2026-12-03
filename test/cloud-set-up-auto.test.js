/**
 * "Set it up for me" that copies by itself (SET_UP_AUTOMATIC, worker/asks.js
 * askedSetUp and setUpCopyFailed).
 *
 *   · One press starts the copy exactly as the person's own copy button does:
 *     the same site, row, job and answer, no line for the operator and no
 *     alert. Thirty presses at once start one copy.
 *   · A start the copy button would refuse is refused with the same code: the
 *     person reads why at once, and one line with the reason reaches the
 *     operator, with one alert. An account with an unpaid site gets no copy.
 *   · A copy it started that fails reaches the operator once, with its reason.
 *   · The switch off answers "off"; the setting off makes a line, as before.
 *   · Hostile addresses are refused before anything is made.
 *
 * The real handlers run over a SQLite-backed D1 stand-in with a GitHub
 * stand-in. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { bringSentence, COPY_MINUTES, MOST_COPIES_OF_ONE } from '../worker/bring.js';
import { sweepBrings } from '../worker/cloud.js';
import { SETUP_SAID, setUpRefusal, setUpWhy, setUpFor } from '../worker/asks.js';
import { SETUP_VIA } from '../worker/customer-card.js';
import { setUpAutomaticOn } from '../worker/engage.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const SECRET = 'a-long-random-text-shared-with-the-runner';
const JWT = /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const JOBS = '/repos/kiln-sites/kiln-converter/actions/workflows/convert.yml/dispatches';
const ADA = 'ada-google';   // ada (acct-1), signed in with Google
const BEN = 'ben-google';   // ben-example (acct-ben)
const MINUTE = 60000;
const DAY = 86400e3;

/** GitHub, as far as starting an empty site and its copying job needs it. */
function fakeHub() {
  const hub = { repos: new Map(), made: [], jobs: [], other: [], fail: null, n: 0 };
  hub.handler = async (url, init) => {
    const u = new URL(url);
    if (u.hostname !== 'api.github.com') { hub.other.push(url); return jsonRes({}, 500); }
    const p = u.pathname, m = init.method, auth = (init.headers && init.headers.Authorization) || '';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if ((p === '/orgs/kiln-sites/installation' && m === 'GET') || (p === '/app/installations/77/access_tokens' && m === 'POST')) {
      if (!JWT.test(auth)) return jsonRes({ message: 'A JSON web token could not be decoded' }, 401);
      return m === 'GET' ? jsonRes({ id: 77 }) : jsonRes({ token: 'keep-token' }, 201);
    }
    if (auth !== 'Bearer keep-token') return jsonRes({ message: 'Bad credentials' }, 401);
    if (p === '/orgs/kiln-sites/repos' && m === 'POST') {
      hub.made.push(`kiln-sites/${body.name}`);
      hub.repos.set(`kiln-sites/${body.name}`, new Map());
      return jsonRes({ full_name: `kiln-sites/${body.name}`, name: body.name, private: body.private === true, default_branch: 'main' }, 201);
    }
    if (p === JOBS && m === 'POST') {
      if (hub.fail === 'job') return jsonRes({ message: 'Workflow does not have a workflow_dispatch trigger' }, 422);
      hub.jobs.push(body);
      return new Response(null, { status: 204 });
    }
    // The settings file the service writes into a copied site.
    const hit = p.match(/^\/repos\/(kiln-sites\/[^/]+)\/contents\/(.+)$/);
    const files = hit && hub.repos.get(hit[1]);
    if (files && m === 'GET') { const f = files.get(hit[2]); return f ? jsonRes({ path: hit[2], sha: f }) : jsonRes({ message: 'Not Found' }, 404); }
    if (files && m === 'PUT') { const had = files.get(hit[2]); files.set(hit[2], `sha-${++hub.n}`); return jsonRes({ content: { path: hit[2] } }, had ? 200 : 201); }
    hub.other.push(`${m} ${p}`);
    return jsonRes({ message: 'Not Found' }, 404);
  };
  return hub;
}

/** A service that copies sites in, with "set it up for me" on and copying by itself. `notes`: what reaches the operator; `sent`: customer mail. */
function world(extra = {}) {
  const hub = fakeHub(), notes = [], sent = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_DASHBOARD: 'https://app.example', KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '4242', KEEP_APP_KEY: PEM,
    HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: SECRET,
    CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on', SET_UP_FOR_ME: 'on', SET_UP_AUTOMATIC: 'on', OPERATOR_NAME: 'Ada Example', OWNER_ALERTS: 'on',
    CUSTOMER_MAIL_FROM: 'hello@kilncms.com',
    NOTIFY: { send: async (m) => { if (m && m.subject) sent.push(m); else notes.push(String(m.raw)); return { messageId: `<${sent.length}@kilncms.com>` }; } }, NOTIFY_TO: 'ops@example.com',
    ...extra,
  });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com' });
  kv.map.set(`csess:${ADA}`, JSON.stringify({ account_id: 'acct-1', login: null, uid: null, gh: null, google: { sub: 'g-ada', email: 'ada@example.com', name: 'Ada' } }));
  kv.map.set(`csess:${BEN}`, JSON.stringify({ account_id: 'acct-ben', login: null, uid: null, gh: null, google: { sub: 'g-ben', email: 'ben@example.com', name: 'Ben' } }));
  return { hub, env, kv, notes, sent };
}

const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};
const call = (w, method, pathname, body, token = ADA) => hushed(() => withFetch(w.hub.handler, async () => {
  const res = await worker.fetch(new Request(`https://worker.example${pathname}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined,
  }), w.env);
  return { status: res.status, json: await res.json().catch(() => null) };
}));
const setUp = (w, body = { address: 'example.com', mine: true }, token = ADA) => call(w, 'POST', '/cloud/account/set-up', body, token);
const bring = (w, body = { address: 'example.com', mine: true }, token = ADA) => call(w, 'POST', '/cloud/sites/bring', body, token);
const sig = (raw) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
const answer = (w, said) => hushed(() => withFetch(w.hub.handler, async () => {
  const raw = JSON.stringify(said);
  const res = await worker.fetch(new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kiln-Signature': sig(raw) }, body: raw }), w.env);
  return { status: res.status, json: await res.json().catch(() => null) };
}));
const all = (env, sql, ...args) => env.kiln_cloud.db.prepare(sql).all(...args).map(r => ({ ...r }));
const sites = (env, account = 'acct-1') => all(env, 'SELECT id, status, kept FROM sites WHERE account_id = ? ORDER BY created_at, id', account);
const tries = (env) => all(env, 'SELECT * FROM conversions ORDER BY created_at, tries');
const setupLines = (env) => all(env, 'SELECT account_id, site_id, text, "by", via FROM customer_log WHERE kind = \'wants_setup\' ORDER BY id');
const subjectOf = (raw) => ((/^Subject: (.*(?:\r\n .*)*)$/m.exec(raw) || [])[1] || '').split('\r\n ')
  .map(x => { const e = /^=\?UTF-8\?B\?(.*)\?=$/.exec(x); return e ? Buffer.from(e[1], 'base64').toString('utf8') : x; }).join('');
/** The operator's alerts: subjects that start "Kiln: ". The technical notes (a new site, a copy that stopped) say "Kiln started", "Kiln's copy". */
const alerts = (w) => w.notes.map(subjectOf).filter(s => s.startsWith('Kiln: '));
const ADDRESS = /^https:\/\/example\.com\/?$/;

test('the setting: on only with "set it up for me" on and exactly "on"', { skip: d1Skip }, () => {
  const env = world().env;
  assert.equal(setUpAutomaticOn(env), true);
  for (const value of [undefined, 'off', 'ON', '', 'yes', 'true']) assert.equal(setUpAutomaticOn({ ...env, SET_UP_AUTOMATIC: value }), false, String(value));
  assert.equal(setUpAutomaticOn({ ...env, SET_UP_FOR_ME: 'off' }), false);
});

test('the words: first person plural, nobody named, and a reason for every code a line may carry', () => {
  // The words: first person plural, nobody named, never the service as the one doing things.
  const words = [...Object.values(SETUP_SAID), ...SETUP_VIA.map(setUpRefusal)];
  for (const s of words) { assert.doesNotMatch(s, /\bKiln\b|Ada|operator/, s); assert.match(s, /\b(We|we|You|This|That)\b/, s); }
  for (const code of SETUP_VIA) assert.ok(setUpWhy(code), code);
});

test('one press starts the copy as the copy button does: same site, row and job, the button\'s answer, no line and no alert', { skip: d1Skip }, async () => {
  const w = world();
  const out = await setUp(w);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  const { site, ...rest } = out.json;
  assert.deepEqual(Object.keys(rest).sort(), ['address', 'message', 'ok', 'started'].concat('free_days' in rest ? ['free_days'] : []).sort());
  assert.deepEqual([rest.ok, rest.started, rest.message], [true, true, SETUP_SAID.started]);
  assert.match(rest.address, ADDRESS);
  assert.deepEqual([site.bring.state, site.kept], ['copying', true]);
  assert.match(site.bring.address, ADDRESS);
  assert.deepEqual([sites(w.env).length, tries(w.env).length, w.hub.jobs.length, w.hub.made.length], [1, 1, 1, 1]);
  assert.deepEqual(setupLines(w.env), [], 'no line for the operator');
  assert.deepEqual(alerts(w), [], 'no alert');
  assert.equal(w.notes.length, 1, 'only the note every new site makes');
  assert.match(subjectOf(w.notes[0]), /^Kiln started a site and keeps its files/);
  assert.equal(w.sent.length, 0, 'the person is written to when the copy is done, not before');
  // The same answer the copy button gives ben for the same press, field for field.
  const own = await bring(w, { address: 'example.com', mine: true }, BEN);
  assert.equal(own.status, 200);
  assert.deepEqual(Object.keys(own.json.site).sort(), Object.keys(site).sort());
  assert.deepEqual(Object.keys(own.json.site.bring).sort(), Object.keys(site.bring).sort());
  // /cloud/me's box: on, copying by itself, no ask outstanding.
  assert.deepEqual(await setUpFor(w.env, 'acct-1'), { on: true, asked_at: null, address: null, automatic: true, why: null });

  // The copy is done: the person gets the "copied" mail, the mark goes with the done copy, still no line.
  const job = tries(w.env)[0].id;
  assert.deepEqual((await answer(w, { job, ok: true, pages: 4, report: '' })).json, { ok: true, state: 'done' });
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].to, 'ada@example.com');
  assert.deepEqual([setupLines(w.env), alerts(w)], [[], []]);
  // A second press of the same address: the copy that is there, no second copy, no line.
  const again = await setUp(w, { address: 'https://example.com/', mine: true });
  assert.deepEqual([again.status, again.json.started, again.json.reason, again.json.message, again.json.bring.state], [200, false, 'already', SETUP_SAID.copied, 'done']);
  assert.deepEqual([tries(w.env).length, setupLines(w.env).length, alerts(w).length], [2, 0, 0], 'ben\'s copy and ada\'s');
});

test('thirty presses at once start one copy, and make no line and no alert', { skip: d1Skip }, async () => {
  const w = world();
  const outs = await Promise.all(Array.from({ length: 30 }, () => setUp(w)));
  const started = outs.filter(o => o.json && o.json.started === true);
  assert.equal(started.length, 1, JSON.stringify(outs.map(o => [o.status, o.json?.code || o.json?.reason || o.json?.started])));
  for (const o of outs) if (o !== started[0]) {
    assert.ok((o.status === 409 && o.json.code === 'busy' && o.json.error === SETUP_SAID.busy) || (o.status === 200 && o.json.reason === 'already' && o.json.message === SETUP_SAID.copying), JSON.stringify(o));
  }
  assert.deepEqual([sites(w.env).length, tries(w.env).length, w.hub.jobs.length, w.hub.made.length], [1, 1, 1, 1]);
  assert.deepEqual([setupLines(w.env), alerts(w)], [[], []]);
});

test('the limits hold as for the copy button: the same refusal, said at once, and one line with the reason and one alert', { skip: d1Skip }, async () => {
  // An unpaid kept site already on the account: nothing is copied.
  const cases = [
    ['one_unpaid', (w) => addSite(w.env, { id: 'site-old', account_id: 'acct-1', repo: 'kiln-sites/old', origin: 'https://old.kiln-sites.example', status: 'trialing', kept: 1 })],
    ['your_limit', (w) => { for (let i = 0; i < 3; i++) w.env.kiln_cloud.exec('INSERT INTO kept_starts (id, account_id, at) VALUES (?, ?, ?)', `ks-${i}`, 'acct-1', Date.now() - (i + 1) * DAY); }],
    ['not_now', (w) => w.kv.map.set('brought:acct-1:example.com', String(Date.now() - DAY))],
    ['copied_often', (w) => w.kv.map.set('copied:example.com', JSON.stringify(Array.from({ length: MOST_COPIES_OF_ONE }, (_, i) => Date.now() - (i + 1) * DAY)))],
  ];
  for (const [code, arrange] of cases) {
    const w = world();
    arrange(w);
    const before = [sites(w.env).length, tries(w.env).length];
    const own = await bring(w);
    assert.equal(own.json.code, code, `the copy button refuses with ${code}: ${JSON.stringify(own.json)}`);
    const out = await setUp(w);
    assert.equal(out.status, 200, JSON.stringify(out.json));
    const { asked_at: at, address, ...rest } = out.json;
    assert.deepEqual(rest, { ok: true, recorded: true, started: false, why: code, message: `${setUpRefusal(code)} ${SETUP_SAID.passed}` }, code);
    assert.match(address, ADDRESS);
    assert.deepEqual([sites(w.env).length, tries(w.env).length, w.hub.jobs.length], [...before, 0], `${code}: nothing copied`);
    assert.deepEqual(setupLines(w.env), [{ account_id: 'acct-1', site_id: null, text: address, by: 'person', via: code }]);
    assert.equal(alerts(w).length, 1, code);
    assert.ok(alerts(w)[0].endsWith(` asked to be set up (${address}) and it did not copy by itself`), alerts(w)[0]);
    const text = w.notes.find(n => subjectOf(n).startsWith('Kiln: '));
    assert.ok(text.includes(`It did not copy by itself: ${setUpWhy(code)}.`), code);
    assert.deepEqual(await setUpFor(w.env, 'acct-1'), { on: true, asked_at: at, address, automatic: true, why: code });
    // Pressed again: no second line, no second alert, and still why.
    const again = await setUp(w);
    assert.deepEqual([again.json.recorded, again.json.reason, again.json.why, again.json.message], [false, 'already', code, `${setUpRefusal(code)} ${SETUP_SAID.passed}`]);
    assert.deepEqual([setupLines(w.env).length, alerts(w).length, w.sent.length], [1, 1, 0], code);
  }
});

test('a copy it started that fails reaches the operator once, with its reason; the person gets the failure mail', { skip: d1Skip }, async () => {
  const w = world();
  assert.equal((await setUp(w)).json.started, true);
  const [row] = tries(w.env);
  await answer(w, { job: row.id, ok: false, reason: 'unreachable' });
  assert.deepEqual(setupLines(w.env), [{ account_id: 'acct-1', site_id: row.site_id, text: row.address, by: 'person', via: 'unreachable' }]);
  assert.equal(alerts(w).length, 1);
  assert.match(alerts(w)[0], /asked to be set up \(https:\/\/example\.com\/?\) and it did not copy by itself$/);
  assert.ok(w.notes.some(n => n.includes(setUpWhy('unreachable'))));
  assert.equal(w.sent.length, 1, 'the failure mail, as for the copy button');
  // The answer again, the sweep, and the person's own Try again that fails too: nothing more reaches the operator.
  await answer(w, { job: row.id, ok: false, reason: 'unreachable' });
  assert.deepEqual(await hushed(() => withFetch(w.hub.handler, () => sweepBrings(w.env, { now: row.asked_at + (COPY_MINUTES + 1) * MINUTE }))), { failed: 0 });
  const retry = await call(w, 'POST', '/cloud/sites/bring/again', { site: row.site_id });
  assert.equal(retry.status, 200, JSON.stringify(retry.json));
  await answer(w, { job: tries(w.env).at(-1).id, ok: false, reason: 'blank' });
  assert.deepEqual([setupLines(w.env).length, alerts(w).length], [1, 1]);
  assert.equal([...w.kv.map.keys()].filter(k => k.startsWith('setupcopy:')).length, 0, 'the mark was taken');

  // A copy that says nothing for 30 minutes: the sweep fails it, and it reaches the operator once.
  const v = world();
  assert.equal((await setUp(v)).json.started, true);
  const [quiet] = tries(v.env);
  assert.deepEqual(await hushed(() => withFetch(v.hub.handler, () => sweepBrings(v.env, { now: quiet.asked_at + (COPY_MINUTES + 1) * MINUTE }))), { failed: 1 });
  assert.deepEqual(setupLines(v.env).map(l => l.via), ['no_answer']);
  assert.equal(alerts(v).length, 1);

  // A copy started by the copy button that fails makes no line: only "set it up for me" asks the operator.
  const u = world();
  assert.equal((await bring(u)).status, 200);
  await answer(u, { job: tries(u.env)[0].id, ok: false, reason: 'unreachable' });
  assert.deepEqual([setupLines(u.env), alerts(u)], [[], []]);
});

test('a job that cannot start: the site stays, the person reads why, the operator gets one line', { skip: d1Skip }, async () => {
  const w = world();
  w.hub.fail = 'job';
  const out = await setUp(w);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.deepEqual([out.json.started, out.json.why, out.json.recorded, out.json.message], [false, 'no_job', true, `${setUpRefusal('no_job')} ${SETUP_SAID.passed}`]);
  assert.equal(out.json.site.bring.state, 'failed');
  assert.deepEqual(setupLines(w.env).map(l => l.via), ['no_job']);
  assert.equal(alerts(w).length, 1);
});

test('the switch off answers "off"; the setting off makes a line for the operator and copies nothing, as before', { skip: d1Skip }, async () => {
  for (const off of [{ SET_UP_FOR_ME: 'off' }, { SET_UP_FOR_ME: undefined }]) {
    const w = world(off);
    assert.deepEqual(await setUp(w), { status: 200, json: { ok: true, recorded: false, reason: 'off' } });
    assert.deepEqual([sites(w.env).length, tries(w.env).length, setupLines(w.env).length, w.notes.length], [0, 0, 0, 0]);
  }
  for (const off of [{ SET_UP_AUTOMATIC: 'off' }, { SET_UP_AUTOMATIC: undefined }, { SET_UP_AUTOMATIC: 'ON' }]) {
    const w = world(off);
    const out = await setUp(w);
    assert.deepEqual(Object.keys(out.json).sort(), ['address', 'asked_at', 'ok', 'recorded']);
    assert.equal(out.json.recorded, true);
    assert.deepEqual([sites(w.env).length, tries(w.env).length, w.hub.jobs.length], [0, 0, 0]);
    assert.deepEqual(setupLines(w.env).map(l => l.via), [null]);
    assert.deepEqual(alerts(w), [`Kiln: ${alerts(w)[0].match(/^Kiln: (.*?) asked/)[1]} asked to be set up (${out.json.address})`]);
    assert.deepEqual(Object.keys(await setUpFor(w.env, 'acct-1')).sort(), ['address', 'asked_at', 'on']);
  }
});

test('hostile input in the address: refused with the copy button\'s sentences, before anything is made', { skip: d1Skip }, async () => {
  const w = world();
  for (const hostile of ['javascript:alert(1)', '<script>alert(1)</script>', 'https://ada:secret@example.com', 'example.com\r\nBcc: someone@example.com',
    'http://127.0.0.1/', 'http://169.254.169.254/latest', 'https://localhost:8080', 'https://app.example', 'file:///etc/passwd', 'x'.repeat(5000), { toString: 'x' }, ['example.com']]) {
    const r = await setUp(w, { address: hostile, mine: true });
    assert.equal(r.status, 400, JSON.stringify(hostile).slice(0, 40));
    assert.equal(r.json.error, bringSentence(r.json.code));
  }
  assert.deepEqual([(await setUp(w, { address: 'example.com' })).json.code, (await setUp(w, { address: 'example.com', mine: 'yes' })).json.code], ['not_mine', 'not_mine']);
  assert.equal((await setUp(w, { address: 'example.com', mine: true }, null)).status, 401);
  assert.deepEqual([sites(w.env).length, tries(w.env).length, w.hub.made.length, w.hub.jobs.length, setupLines(w.env).length, w.notes.length], [0, 0, 0, 0, 0, 0]);
});
