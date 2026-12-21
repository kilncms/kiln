/**
 * What a new person says on their first visit, before their first site
 * (worker/first-answers.js, migration 0029): where their site is now, who
 * will edit it and how they heard of Kiln. Saved on their own account by
 * POST /cloud/account/welcome, asked for by `welcome` on /cloud/me, and read
 * by the operator on the overview and in the customers' download. All of it
 * only while the service's FIRST_QUESTIONS setting is "on".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addAccount, addSite, schemaFiles, d1Skip } from './d1-fake.js';
import { SITE_NOW, EDITORS, FIRST_ANSWERS, HEARD_MAX, HEARD_LIST_MAX, WELCOME_WRITES_A_DAY, CSV_ANSWERS, answerLabel, saveWelcome, welcomeFor, readAnswers, withAnswers, overviewAnswers } from '../worker/first-answers.js';
import { CSV_COLUMNS, customersCsv } from '../worker/customer-card.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';

const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const AT = schemaFiles().findIndex(f => /0029_engage_b\.sql$/.test(f));

/**
 * Three accounts: the operator ('acct-1', ada, token 'tok'), a new person
 * with no site ('acct-new', token 'tok-new') and a person who has a site
 * ('acct-old', token 'tok-old'). The questions are on unless `extra` says otherwise.
 */
function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', FIRST_QUESTIONS: 'on', ...extra });
  addAccount(env, { id: 'acct-new', github_login: 'ben-example', email: 'ben@example.com', created_at: Date.now() - 60 * 1000 });
  kv.map.set('csess:tok-new', JSON.stringify({ account_id: 'acct-new', login: 'ben-example', uid: 9, gh: 'gho_n' }));
  addAccount(env, { id: 'acct-old', github_login: 'cy-example', email: 'cy@example.com', created_at: Date.now() - 24 * 3600 * 1000 });
  kv.map.set('csess:tok-old', JSON.stringify({ account_id: 'acct-old', login: 'cy-example', uid: 8, gh: 'gho_o' }));
  addSite(env, { id: 'site-old', account_id: 'acct-old', repo: 'cy-example/shop', origin: 'https://shop.example' });
  return { env, kv };
}
const call = (env, path, { method = 'GET', token = 'tok-new', body } = {}) => worker.fetch(new Request(`https://worker.example${path}`, {
  method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
}), env);
const post = (env, body, token = 'tok-new') => call(env, '/cloud/account/welcome', { method: 'POST', token, body });
const me = async (env, token = 'tok-new') => (await call(env, '/cloud/me', { token })).json();
const overview = async (env, token = 'tok') => (await call(env, '/admin/cloud/overview', { token })).json();
const kept = (env, id = 'acct-new') => ({ ...env.kiln_cloud.row('SELECT site_now, editors, heard, welcomed_at FROM accounts WHERE id = ?', id) });
const NOTHING = { site_now: null, editors: null, heard: null, welcomed_at: null };
const counts = (kv) => [...kv.map.keys()].filter(k => k.startsWith('welcomen:'));
/** A refusal: its status and code, a sentence to show, and nothing else. */
async function refused(r, status, code) {
  assert.equal(r.status, status);
  const said = await r.json();
  assert.equal(said.code, code);
  assert.ok(typeof said.error === 'string' && /^[A-Z].*\.$/.test(said.error), 'a plain sentence');
  assert.deepEqual(Object.keys(said).sort(), ['code', 'error']);
}
/** The download, as rows of cells. */
function parseCsv(file) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < file.length; i++) {
    const ch = file[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (file[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && file[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  return rows;
}
const download = async (env) => parseCsv(await (await call(env, '/admin/cloud/customers.csv', { token: 'tok' })).text());

test('the choices are the codes migration 0029 names, each with its words', () => {
  const sql = readFileSync(schemaFiles()[AT], 'utf8');
  // The line above each column names its codes: "-- Where their site is now: github | files | ...".
  const named = (column) => new RegExp(`^-- [^\\n:]+: ([a-z_ |]+)\\nALTER TABLE accounts ADD COLUMN ${column} TEXT;`, 'm').exec(sql)[1].trim().split(/\s*\|\s*/);
  // `web_host` came later (0.19.32); the column is plain text, so it needed no migration of its own.
  assert.deepEqual(SITE_NOW.map(c => c.code).filter(c => c !== 'web_host'), named('site_now'));
  assert.equal(SITE_NOW.find(c => c.code === 'web_host').label, 'On a web host');
  assert.deepEqual(EDITORS.map(c => c.code), named('editors'));
  assert.deepEqual(SITE_NOW.map(c => c.label), ['In a GitHub repository', 'Files on my computer or a server', 'On a web host', 'On a site builder', 'Made with an AI tool', 'On a site builder or made with an AI tool', "I don't have a site yet"]);
  assert.deepEqual(EDITORS.map(c => c.label), ['Just me', 'Me and a few others', 'Someone else (this person is setting it up)']);
  assert.deepEqual(FIRST_ANSWERS, { site_now: SITE_NOW, editors: EDITORS });
  assert.ok(Object.isFrozen(SITE_NOW) && Object.isFrozen(EDITORS) && Object.isFrozen(SITE_NOW[0]) && Object.isFrozen(FIRST_ANSWERS));
  assert.equal(HEARD_MAX, 200);
  assert.equal(WELCOME_WRITES_A_DAY, 20);
  assert.equal(answerLabel('site_now', 'ai'), 'Made with an AI tool');
  assert.equal(answerLabel('editors', 'someone_else'), 'Someone else (this person is setting it up)');
  assert.equal(answerLabel('editors', null), '');
  assert.equal(answerLabel('site_now', 'wix'), 'wix', 'a code nobody knows is shown as it is');
});

test('B1: a new person is asked, answers once, is not asked again, and the operator reads what they said', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    assert.deepEqual((await me(env)).welcome, { ask: true, site_now: null, editors: null, heard: false });
    const before = Date.now();
    const r = await post(env, { site_now: 'ai', editors: 'me', heard: 'a friend', done: true });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, recorded: true, welcome: { ask: false, site_now: 'ai', editors: 'me', heard: true } });
    const row = kept(env);
    assert.deepEqual({ ...row, welcomed_at: null }, { site_now: 'ai', editors: 'me', heard: 'a friend', welcomed_at: null });
    assert.ok(row.welcomed_at >= before && row.welcomed_at <= Date.now());
    assert.deepEqual((await me(env)).welcome, { ask: false, site_now: 'ai', editors: 'me', heard: true });
    const o = await overview(env);
    assert.deepEqual(o.customers.find(c => c.id === 'acct-new').said, { site_now: 'ai', editors: 'me', heard: 'a friend', at: row.welcomed_at });
  });
});

test('B1 fails: an answer that is not one of the choices is refused and nothing is written', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  await quiet(async () => {
    await refused(await post(env, { site_now: 'wix' }), 400, 'bad_answer');
    // One bad field refuses the whole request: the good ones beside it are not kept either.
    await refused(await post(env, { site_now: 'wix', editors: 'me', heard: 'a friend', done: true }), 400, 'bad_answer');
    await refused(await post(env, { editors: 'everyone' }), 400, 'bad_answer');
    await refused(await post(env, { site_now: 7 }), 400, 'bad_answer');
    await refused(await post(env, { site_now: ['ai'] }), 400, 'bad_answer');
    await refused(await post(env, { editors: { code: 'me' } }), 400, 'bad_answer');
    await refused(await post(env, { site_now: 'AI' }), 400, 'bad_answer');
    await refused(await post(env, { site_now: 'ai', heard: 42 }), 400, 'not_text');
    await refused(await post(env, { heard: ['a friend'] }), 400, 'not_text');
    assert.equal((await (await post(env, { site_now: 'wix' })).json()).error, 'That answer is not one of the choices.');
    assert.deepEqual(kept(env), NOTHING);
    assert.deepEqual(counts(kv), [], 'a refusal is not counted as a write');
    assert.equal((await me(env)).welcome.ask, true, 'and they are still asked');
  });
});

test('B2: Skip marks the screen as seen and leaves the three answers empty', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    assert.deepEqual(await (await post(env, { done: true })).json(), { ok: true, recorded: true, welcome: { ask: false, site_now: null, editors: null, heard: false } });
    const first = kept(env);
    assert.deepEqual({ ...first, welcomed_at: null }, NOTHING);
    assert.ok(first.welcomed_at > 0);
    assert.deepEqual((await me(env)).welcome, { ask: false, site_now: null, editors: null, heard: false });
    // Pressing it again changes nothing: the first moment stays.
    env.kiln_cloud.exec('UPDATE accounts SET welcomed_at = 1000 WHERE id = ?', 'acct-new');
    assert.equal((await (await post(env, { done: true })).json()).recorded, true);
    assert.equal(kept(env).welcomed_at, 1000);
    // Only `done: true` marks it: anything else is not Continue or Skip.
    env.kiln_cloud.exec('UPDATE accounts SET welcomed_at = NULL WHERE id = ?', 'acct-new');
    for (const done of [false, 'true', 1, null]) assert.deepEqual(await (await post(env, { done })).json(), { ok: true, recorded: false, reason: 'none' });
    assert.deepEqual(kept(env), NOTHING);
    // The operator sees someone who skipped as having answered nothing, with the moment.
    await post(env, { done: true });
    const said = (await overview(env)).customers.find(c => c.id === 'acct-new').said;
    assert.deepEqual({ ...said, at: null }, { site_now: null, editors: null, heard: null, at: null });
    assert.equal(said.at, kept(env).welcomed_at);
  });
});

test('B2 fails: an account that already has a site is not asked and its answers do not change', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    assert.equal((await me(env, 'tok-old')).welcome.ask, false, 'never asked: they have a site');
    assert.deepEqual(await (await post(env, { site_now: 'ai', editors: 'me', heard: 'a friend' }, 'tok-old')).json(), { ok: true, recorded: false, reason: 'has_site' });
    assert.deepEqual(kept(env, 'acct-old'), NOTHING);
    // `done` is still honoured, and only that.
    assert.deepEqual(await (await post(env, { site_now: 'ai', heard: 'a friend', done: true }, 'tok-old')).json(), { ok: true, recorded: false, reason: 'has_site' });
    const row = kept(env, 'acct-old');
    assert.ok(row.welcomed_at > 0);
    assert.deepEqual({ ...row, welcomed_at: null }, NOTHING);
    // What someone said before their first site stays as it was once they have one.
    await post(env, { site_now: 'github', editors: 'few', heard: 'a talk', done: true });
    const said = kept(env);
    addSite(env, { id: 'site-new', account_id: 'acct-new', repo: 'ben-example/club', origin: 'https://club.example' });
    assert.deepEqual(await (await post(env, { site_now: 'none', editors: null, heard: '' })).json(), { ok: true, recorded: false, reason: 'has_site' });
    assert.deepEqual(kept(env), said);
    assert.deepEqual((await me(env)).welcome, { ask: false, site_now: 'github', editors: 'few', heard: true });
  });
});

test('each field sent is saved over what was there, an empty one clears it, and one not sent stays', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    await post(env, { site_now: 'builder', editors: 'few', heard: 'a podcast' });
    assert.deepEqual(kept(env), { site_now: 'builder', editors: 'few', heard: 'a podcast', welcomed_at: null });
    assert.equal((await me(env)).welcome.ask, true, 'answering without Continue does not close the screen');
    // The choice of a way in, saved as the answer for someone who skipped the question.
    assert.deepEqual((await (await post(env, { site_now: 'builder_or_ai' })).json()).welcome, { ask: true, site_now: 'builder_or_ai', editors: 'few', heard: true });
    assert.deepEqual(kept(env), { site_now: 'builder_or_ai', editors: 'few', heard: 'a podcast', welcomed_at: null });
    await post(env, { editors: null, heard: '' });
    assert.deepEqual(kept(env), { site_now: 'builder_or_ai', editors: null, heard: null, welcomed_at: null });
    await post(env, { site_now: '', heard: '   ' });
    assert.deepEqual(kept(env), NOTHING);
    // Nothing sent, or nothing that can be read: nothing to record.
    for (const body of [{}, [], 'not json', { other: 'ai' }, { site_now: undefined }]) assert.deepEqual(await (await post(env, body)).json(), { ok: true, recorded: false, reason: 'none' });
    assert.deepEqual(kept(env), NOTHING);
  });
});

test('B3: 200 characters of their own words are kept whole, and hostile text is kept and answered as text', { skip: d1Skip }, async () => {
  const { env } = world({ CUSTOMER_CARD: 'on' });
  const whole = 'é'.repeat(100) + '🙂'.repeat(100);   // 200 characters, more than 200 bytes and more than 200 UTF-16 units
  assert.equal(Array.from(whole).length, HEARD_MAX);
  const HOSTILE = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><b>bold</b>', "'; DROP TABLE accounts; --", '=HYPERLINK("https://example.com","x")', '+1+1', '@SUM(A1)', '-2', 'a, b; c d "quoted"'];
  await quiet(async () => {
    for (const text of [whole, ...HOSTILE]) {
      assert.equal((await (await post(env, { heard: text })).json()).recorded, true, text);
      assert.equal(kept(env).heard, text, 'kept as it was typed');
      const o = await overview(env);
      assert.equal(o.customers.find(c => c.id === 'acct-new').said.heard, text);
      assert.equal(o.reasons.heard[0].text, text);
      // The download: one cell, never split, and never read as a formula.
      const rows = await download(env);
      const at = rows[0].indexOf('Heard of Kiln from');
      const row = rows.find(r => r[1] === 'ben@example.com');
      assert.equal(row.length, rows[0].length, 'no cell was split in two');
      assert.equal(row[at], /^[=+\-@]/.test(text) ? `'${text}` : text);
    }
    // Line breaks are one space each, and the ends are trimmed, before it is counted.
    await post(env, { heard: '  a friend\r\n\r\n  told me \n at the market  ' });
    assert.equal(kept(env).heard, 'a friend told me at the market');
    await post(env, { heard: `${'x'.repeat(100)}\n${'y'.repeat(99)}\n` });
    assert.equal(Array.from(kept(env).heard).length, 200);
    // /cloud/me never hands the words back: it says only that there are some.
    assert.equal((await me(env)).welcome.heard, true);
    assert.ok(!JSON.stringify(await me(env)).includes('x'.repeat(100)));
    assert.equal(env.kiln_cloud.row('SELECT COUNT(*) AS n FROM accounts').n, 3, 'the accounts are all still there');
  });
});

test('B3 fails: 201 characters are refused and what was there stays', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    await post(env, { heard: 'a friend' });
    await refused(await post(env, { heard: 'x'.repeat(201) }), 400, 'too_long');
    await refused(await post(env, { heard: '🙂'.repeat(201) }), 400, 'too_long');
    await refused(await post(env, { site_now: 'ai', editors: 'me', heard: `${'x'.repeat(100)} ${'y'.repeat(100)}` }), 400, 'too_long');
    assert.deepEqual(kept(env), { site_now: null, editors: null, heard: 'a friend', welcomed_at: null });
    assert.match((await (await post(env, { heard: 'x'.repeat(201) })).json()).error, /at most 200 characters/);
  });
});

test('B5: with the setting off nothing is asked, answered, read or written', { skip: d1Skip }, async () => {
  for (const FIRST_QUESTIONS of ['off', '', 'ON', 'yes', undefined]) {
    const { env, kv } = world({ FIRST_QUESTIONS, CUSTOMER_CARD: 'on' });
    env.kiln_cloud.exec("UPDATE accounts SET site_now = 'ai', editors = 'me', heard = 'kept from before', welcomed_at = 5 WHERE id = 'acct-old'");
    await quiet(async () => {
      const r = await post(env, { site_now: 'ai', editors: 'me', heard: 'a friend', done: true });
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { ok: true, recorded: false, reason: 'off' });
      // Even what would be refused is not looked at.
      assert.deepEqual(await (await post(env, { site_now: 'wix', heard: 'x'.repeat(500) })).json(), { ok: true, recorded: false, reason: 'off' });
      assert.deepEqual(kept(env), NOTHING);
      assert.deepEqual(counts(kv), []);
      const mine = await me(env);
      assert.ok(!('welcome' in mine), 'the dashboard draws as it did');
      assert.ok('run_by' in mine && Array.isArray(mine.sites));
      const o = await overview(env);
      assert.ok(!('first_answers' in o));
      assert.ok(o.customers.length >= 3 && o.customers.every(c => !('said' in c)));
      assert.deepEqual(Object.keys(o.reasons).sort(), ['asked', 'came_for', 'left', 'left_counts'], 'the card\'s reasons, and no more');
      assert.ok(!JSON.stringify(o).includes('kept from before'), 'what is on the rows is not read while it is off');
      const rows = await download(env);
      assert.deepEqual(rows[0], [...CSV_COLUMNS]);
      assert.ok(!JSON.stringify(rows).includes('kept from before'));
    });
    assert.equal(await welcomeFor(env, 'acct-new'), undefined);
    assert.equal(await readAnswers(env), null);
    assert.deepEqual(await overviewAnswers(env, { customers: [{ id: 'acct-old', who: 'cy' }] }), {});
  }
  // No database: off, whatever the setting says.
  assert.deepEqual(await saveWelcome({ FIRST_QUESTIONS: 'on', KILN: fakeKV() }, 'acct-new', { done: true }), { status: 200, body: { ok: true, recorded: false, reason: 'off' } });
});

test('a database migration 0029 has not reached: nothing is kept, and everything else answers as before', { skip: d1Skip }, async () => {
  const { env, kv } = world({ d1: { upTo: AT }, CUSTOMER_CARD: 'on' });
  await quiet(async () => {
    const r = await post(env, { site_now: 'ai', done: true });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, recorded: false, reason: 'not_ready' });
    assert.deepEqual(counts(kv), []);
    const mine = await me(env);
    assert.ok(!('welcome' in mine) && Array.isArray(mine.sites), 'nobody is asked what cannot be kept');
    const o = await overview(env);
    assert.ok(o.customers.length >= 3 && o.customers.every(c => !('said' in c)));
    assert.ok(!('first_answers' in o) && !('heard' in o.reasons));
    assert.deepEqual((await download(env))[0], [...CSV_COLUMNS]);
  });
});

test('only the signed-in person sets their own answers, and only the operator reads them', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    for (const token of [null, 'nobody']) {
      const r = await post(env, { site_now: 'ai', heard: 'a friend', done: true }, token);
      assert.equal(r.status, 401);
      assert.deepEqual(await r.json(), { error: 'not signed in' });
    }
    assert.deepEqual(kept(env), NOTHING);
    // Nothing in the body says whose answers they are: naming someone else writes one's own row only.
    await post(env, { account_id: 'acct-1', id: 'acct-1', account: 'acct-1', site_now: 'files', editors: 'someone_else', heard: 'mine', done: true });
    assert.deepEqual({ ...kept(env), welcomed_at: null }, { site_now: 'files', editors: 'someone_else', heard: 'mine', welcomed_at: null });
    assert.deepEqual(kept(env, 'acct-1'), NOTHING);
    assert.deepEqual(kept(env, 'acct-old'), NOTHING);
    // The route is a POST: reading it answers nothing of anyone's.
    assert.ok(!JSON.stringify(await (await call(env, '/cloud/account/welcome')).json().catch(() => ({}))).includes('mine'));
    // Another customer never sees them, and is not the operator.
    assert.ok(!JSON.stringify(await me(env, 'tok-old')).includes('mine'));
    for (const token of ['tok-new', 'tok-old', null]) {
      const r = await call(env, '/admin/cloud/overview', { token });
      assert.ok(r.status === 403 || r.status === 401, `the overview is the operator's (${r.status})`);
      assert.ok(!(await r.text()).includes('mine'));
      const csv = await call(env, '/admin/cloud/customers.csv', { token });
      assert.ok(csv.status === 403 || csv.status === 401);
      assert.ok(!(await csv.text()).includes('mine'));
    }
    assert.equal((await overview(env)).customers.find(c => c.id === 'acct-new').said.heard, 'mine');
  });
});

test('no more than 20 writes a day for one account', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  const now = Date.UTC(2026, 11, 3, 12);
  for (let i = 0; i < WELCOME_WRITES_A_DAY; i++) assert.equal((await saveWelcome(env, 'acct-new', { heard: `word ${i}` }, { now })).body.recorded, true, `write ${i + 1}`);
  // Refusals in between were never counted.
  assert.equal((await saveWelcome(env, 'acct-new', { site_now: 'wix' }, { now })).status, 400);
  const over = await saveWelcome(env, 'acct-new', { heard: 'one more', done: true }, { now });
  assert.equal(over.status, 429);
  assert.equal(over.body.code, 'asked_often');
  assert.match(over.body.error, /^[A-Z].*\.$/);
  assert.deepEqual(kept(env), { site_now: null, editors: null, heard: 'word 19', welcomed_at: null });
  assert.deepEqual(counts(kv), ['welcomen:acct-new:2026-12-03']);
  // Someone else is not held up by it, and the next day it is open again.
  assert.equal((await saveWelcome(env, 'acct-1', { heard: 'mine' }, { now })).body.recorded, true);
  assert.equal((await saveWelcome(env, 'acct-new', { heard: 'the next day' }, { now: now + 24 * 3600 * 1000 })).body.recorded, true);
  assert.equal(kept(env).heard, 'the next day');
  // The route answers it as 429.
  kv.map.set(`welcomen:acct-old:${new Date().toISOString().slice(0, 10)}`, kv.map.get('welcomen:acct-new:2026-12-03'));
  await quiet(async () => { await refused(await post(env, { done: true }, 'tok-old'), 429, 'asked_often'); });
  assert.deepEqual(kept(env, 'acct-old'), NOTHING);
  // A count that cannot be read or kept holds nobody up.
  const broken = { ...env, KILN: { get: async () => { throw new Error('down'); }, put: async () => { throw new Error('down'); } } };
  assert.equal((await saveWelcome(broken, 'acct-new', { heard: 'still saved' }, { now })).body.recorded, true);
  assert.equal(kept(env).heard, 'still saved');
});

test('the overview: what each person said, the choices in words, their own words newest first, and a count of each choice', { skip: d1Skip }, async () => {
  const { env } = world({ CUSTOMER_CARD: 'on' });
  addAccount(env, { id: 'acct-quiet', github_login: 'dee-example', email: 'dee@example.com' });
  env.kiln_cloud.exec("UPDATE accounts SET utm_source = 'reddit', utm_campaign = 'ai-sites-1' WHERE id = 'acct-new'");
  await quiet(async () => {
    await post(env, { site_now: 'ai', editors: 'me', heard: 'a friend', done: true });
    await post(env, { site_now: 'github', editors: 'someone_else', heard: 'my own', done: true }, 'tok');   // the operator, asked like anyone
    env.kiln_cloud.exec("UPDATE accounts SET site_now = 'builder', editors = 'me', heard = 'a talk', welcomed_at = 2000 WHERE id = 'acct-old'");   // said before their site
    const o = await overview(env);
    const by = Object.fromEntries(o.customers.map(c => [c.id, c]));
    assert.equal(by['acct-quiet'].said, null, 'neither answered nor skipped');
    assert.deepEqual({ ...by['acct-1'].said, at: null }, { site_now: 'github', editors: 'someone_else', heard: 'my own', at: null });
    assert.equal(by['acct-1'].operator, true);
    assert.deepEqual(o.first_answers, JSON.parse(JSON.stringify(FIRST_ANSWERS)));
    // The operator's own account is in no count and no list.
    assert.deepEqual(o.reasons.site_now_counts, { github: 0, files: 0, web_host: 0, builder: 1, ai: 1, builder_or_ai: 0, none: 0 });
    assert.deepEqual(o.reasons.editors_counts, { me: 2, few: 0, someone_else: 0 });
    assert.deepEqual(o.reasons.heard, [
      { account_id: 'acct-new', who: by['acct-new'].who, text: 'a friend', at: by['acct-new'].said.at, campaign: 'ai-sites-1', landing: null, referrer: null },
      { account_id: 'acct-old', who: by['acct-old'].who, text: 'a talk', at: 2000, campaign: null, landing: null, referrer: null },
    ]);
    // What the card keeps is still there beside it.
    for (const key of ['came_for', 'left', 'left_counts', 'asked']) assert.ok(key in o.reasons, key);
    assert.ok('card' in by['acct-new']);
    // The download: three columns right after the campaign's, the choices in words.
    const rows = await download(env);
    assert.deepEqual(rows[0], [...CSV_COLUMNS.slice(0, 9), 'Site is now', 'Who edits', 'Heard of Kiln from', ...CSV_COLUMNS.slice(9)]);
    assert.equal(CSV_COLUMNS[8], 'Came from: campaign');
    const row = (id) => rows.find(r => r[1] === by[id].address);
    assert.deepEqual(row('acct-new').slice(6, 12), ['reddit', '', 'ai-sites-1', 'Made with an AI tool', 'Just me', 'a friend']);
    assert.deepEqual(row('acct-old').slice(9, 12), ['On a site builder', 'Just me', 'a talk']);
    assert.deepEqual(row('acct-quiet').slice(9, 12), ['', '', '']);
    assert.equal(rows.length, 4, 'the header and three customers: never the operator');
    assert.ok(rows.every(r => r.length === rows[0].length));
  });
  // Without the card the answers are still on the overview, in `reasons` by themselves.
  const bare = world();
  await quiet(async () => {
    await post(bare.env, { site_now: 'none', heard: 'a search' });
    const o = await overview(bare.env);
    assert.deepEqual(Object.keys(o.reasons).sort(), ['editors_counts', 'heard', 'site_now_counts']);
    assert.equal(o.reasons.site_now_counts.none, 1);
    assert.equal(o.reasons.heard[0].text, 'a search');
    assert.equal(o.reasons.heard[0].at, null, 'they have not pressed Continue yet');
  });
});

test('withAnswers: the lists and the counts, with nothing read', () => {
  const customers = [
    { id: 'a', who: 'ada', operator: true, came_from: null },
    { id: 'b', who: 'ben-example', came_from: { source: 'reddit', medium: null, campaign: 'spring', landing: 'example.com/pricing', referrer: 'news.example.com' } },
    { id: 'c', who: 'cy-example', came_from: null },
    { id: 'd', who: 'dee-example' },
    { id: 'e', who: 'eli-example' },
  ];
  const rows = [
    { id: 'a', site_now: 'github', editors: 'me', heard: 'my own', welcomed_at: 900 },
    { id: 'b', site_now: 'ai', editors: 'few', heard: 'older', welcomed_at: 100 },
    { id: 'c', site_now: 'builder_or_ai', editors: null, heard: 'newer', welcomed_at: 300 },
    { id: 'd', site_now: 'ai', editors: 'few', heard: null, welcomed_at: null },
    { id: 'gone', site_now: 'none', editors: 'me', heard: 'nobody', welcomed_at: 1 },
    { id: 'e', site_now: 'not-a-code', editors: null, heard: 'no moment', welcomed_at: null },
  ];
  const said = withAnswers(customers, rows);
  assert.deepEqual(said.customers.map(c => c.said), [
    { site_now: 'github', editors: 'me', heard: 'my own', at: 900 },
    { site_now: 'ai', editors: 'few', heard: 'older', at: 100 },
    { site_now: 'builder_or_ai', editors: null, heard: 'newer', at: 300 },
    { site_now: 'ai', editors: 'few', heard: null, at: null },
    { site_now: 'not-a-code', editors: null, heard: 'no moment', at: null },
  ]);
  assert.deepEqual(said.site_now_counts, { github: 0, files: 0, web_host: 0, builder: 0, ai: 2, builder_or_ai: 1, none: 0 });
  assert.deepEqual(said.editors_counts, { me: 0, few: 2, someone_else: 0 });
  assert.deepEqual(said.heard, [
    { account_id: 'c', who: 'cy-example', text: 'newer', at: 300, campaign: null, landing: null, referrer: null },
    { account_id: 'b', who: 'ben-example', text: 'older', at: 100, campaign: 'spring', landing: 'example.com/pricing', referrer: 'news.example.com' },
    { account_id: 'e', who: 'eli-example', text: 'no moment', at: null, campaign: null, landing: null, referrer: null },
  ]);
  assert.equal(customers[1].said, undefined, 'the customers handed in are left as they were');
  // Nobody answered: every count is there, at 0.
  const none = withAnswers(customers, []);
  assert.deepEqual(none.heard, []);
  assert.ok(Object.values(none.site_now_counts).every(n => n === 0) && Object.keys(none.site_now_counts).length === 7);
  assert.ok(none.customers.every(c => c.said === null));
  // At most 500 lines of people's words, the newest.
  const many = Array.from({ length: HEARD_LIST_MAX + 1 }, (_, i) => ({ id: `p${i}`, who: `p${i}` }));
  const lots = withAnswers(many, many.map((c, i) => ({ id: c.id, site_now: null, editors: null, heard: `said ${i}`, welcomed_at: i + 1 })));
  assert.equal(lots.heard.length, HEARD_LIST_MAX);
  assert.equal(lots.heard[0].text, `said ${HEARD_LIST_MAX}`);
  assert.ok(!lots.heard.some(h => h.text === 'said 0'), 'the oldest is the one left out');
});

test('the download takes columns another piece adds, each right after the column it names', () => {
  const customers = [{ id: 'b', who: 'ben-example', address: 'ben@example.com', stage: 'signed up', sites: [], came_from: null, said: { site_now: 'files', editors: 'someone_else', heard: '=1+1', at: 5 } }, { id: 'a', who: 'ada', operator: true, said: { site_now: 'ai', editors: 'me', heard: 'mine', at: 1 } }];
  const plain = parseCsv(customersCsv(customers));
  assert.deepEqual(plain[0], [...CSV_COLUMNS]);
  assert.deepEqual(parseCsv(customersCsv(customers, {}, { extra: [] })), plain, 'nothing added, nothing changed');
  const rows = parseCsv(customersCsv(customers, {}, { extra: [CSV_ANSWERS] }));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].slice(8, 13), ['Came from: campaign', 'Site is now', 'Who edits', 'Heard of Kiln from', 'Came for']);
  assert.deepEqual(rows[1].slice(9, 12), ['Files on my computer or a server', 'Someone else (this person is setting it up)', "'=1+1"]);
  // Taking the three out again gives exactly the download as it was.
  assert.deepEqual(rows.map(r => [...r.slice(0, 9), ...r.slice(12)]), plain);
  // A second group after another column, and two after the same one, keep their order.
  const two = parseCsv(customersCsv(customers, {}, { extra: [CSV_ANSWERS, { after: 'Who', columns: ['X'], cells: () => ['x'] }, { after: 'Came from: campaign', columns: ['Y'], cells: (c) => [c.id] }] }));
  assert.deepEqual(two[0].slice(0, 2), ['Who', 'X']);
  assert.deepEqual(two[0].slice(9, 14), ['Came from: campaign', 'Site is now', 'Who edits', 'Heard of Kiln from', 'Y']);
  assert.deepEqual([two[1][1], two[1][13]], ['x', 'b']);
  assert.ok(Object.isFrozen(CSV_ANSWERS) && CSV_COLUMNS.includes(CSV_ANSWERS.after));
});

test('removing the account removes the answers: they are on its row and nowhere else', { skip: d1Skip }, async () => {
  const { env, kv } = world({ CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on' });
  const WORDS = 'from the example bakery next door';
  const db = env.kiln_cloud.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(t => t.name);
  const holding = (text) => tables.filter(t => db.prepare(`SELECT * FROM "${t}"`).all().some(r => JSON.stringify(r).includes(text)));
  const lines = () => (tables.includes('activity') ? db.prepare('SELECT COUNT(*) AS n FROM activity').get().n : 0) + (tables.includes('customer_log') ? db.prepare('SELECT COUNT(*) AS n FROM customer_log').get().n : 0);
  await quiet(async () => {
    const before = lines();
    assert.equal((await (await post(env, { site_now: 'builder', editors: 'few', heard: WORDS, done: true })).json()).recorded, true);
    assert.equal(lines(), before, 'no line of the activity record or of a log was written');
    assert.deepEqual(holding(WORDS), ['accounts']);
    assert.ok(![...kv.map.entries()].some(([k, v]) => `${k} ${typeof v === 'string' ? v : JSON.stringify(v)}`.includes(WORDS)), 'and nothing of it is kept outside the database');
    // The by-hand delete of an account (runbook.js) takes the row, and the answers with it.
    assert.match(RUNBOOK_HTML, /DELETE FROM accounts WHERE id = /);
    env.kiln_cloud.exec('DELETE FROM accounts WHERE id = ?', 'acct-new');
    assert.deepEqual(holding(WORDS), []);
    assert.ok(!(await readAnswers(env)).some(r => r.id === 'acct-new'));
    assert.ok(!JSON.stringify(await overview(env)).includes(WORDS));
    assert.ok(!JSON.stringify(await download(env)).includes(WORDS));
  });
});

test('the piece is packed with the service, off unless a service sets it, on for Kiln Cloud and its staging, and asks engage.js whether it is on', () => {
  assert.match(read('cli/prepack.mjs'), /\['worker\/first-answers\.js', 'worker\/first-answers\.js'\]/);
  assert.match(read('cli/index.mjs'), /'first-answers\.js'/);
  const toml = read('worker/wrangler.toml');
  const section = (head) => { const rest = toml.slice(toml.indexOf(`\n${head}\n`) + head.length + 2), end = rest.search(/^\[/m); return end < 0 ? rest : rest.slice(0, end); };
  assert.match(section('[vars]'), /^FIRST_QUESTIONS = "off"$/m);
  assert.match(section('[env.staging.vars]'), /^FIRST_QUESTIONS = "on"$/m);
  assert.match(section('[env.production.vars]'), /^FIRST_QUESTIONS = "on"$/m);
  const piece = read('worker/first-answers.js');
  assert.ok(!/env\??\.FIRST_QUESTIONS/.test(piece), 'the setting is read in engage.js only');
  assert.match(piece, /import \{[^}]*firstQuestionsOn[^}]*\} from '\.\/engage\.js'/);
  // No person's name in the service's code, and nothing of it in the activity record.
  assert.ok(!/noteActivity|addLine|addLog/.test(piece));
});
