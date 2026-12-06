/**
 * Trying the automatic notes on production with nobody real written to:
 * AUTO_NOTES "mine" (only the operator's own accounts left off the list as
 * "mine", each a new person), POST /admin/cloud/notes/try (one note now, as
 * the job sends it, to the operator's inbox or a "mine" account), and the
 * once-a-day alert for one address that keeps failing while nobody else is due.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';
import { runAutoNotes, saveNoteSetting, stopNotesPage, stopNotes, AUTO_KEYS, TRY_TOKEN, TRY_HOUR_MOST } from '../worker/auto-notes.js';
import { autoNotesMode, autoNotesOn } from '../worker/engage.js';
import { autoNotesPeople } from '../worker/cloud.js';
import { POSTAL } from '../worker/mail.js';

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 12, 0);   // a Monday, 12:00 in UTC: inside the hours
const OP = 'op-token', OWNER = 'owner@example.com';
const quiet = (fn) => withFetch(async () => undefined, fn);
const AT = schemaFiles().findIndex(f => /0030_auto_notes\.sql$/.test(f));

/** The operator (GitHub id 4242) and the four sessions that are not the operator; AUTO_NOTES as given; every mail kept. */
async function world({ mode = 'mine', extra = {}, prime = false } = {}) {
  const sent = [], owner = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242',
    CUSTOMER_CARD: 'on', AUTO_NOTES: mode, ACTIVITY_RECORD: 'on', FIRST_QUESTIONS: 'on', LEAVING_QUESTIONS: 'on',
    NOTIFY: { send: async (m) => { (m.to === OWNER ? owner : sent).push(m); } }, NOTIFY_TO: OWNER, OWNER_ALERTS: 'on',
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', OPERATOR_NAME: 'Olive Example', OPERATOR_TIMEZONE: 'UTC',
    HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example', ...extra,
  });
  env.kiln_cloud.exec('DELETE FROM accounts');
  addAccount(env, { id: 'acct-op', github_login: 'operator', github_id: 4242, email: 'op@example.com', created_at: T0 - 400 * DAY });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:cust', JSON.stringify({ account_id: 'acct-ada', login: 'ada', uid: 77, gh: 'gho_ada' }));
  if (prime) await run(env, T0 - 60 * DAY);
  return { env, kv, sent, owner, db: env.kiln_cloud };
}
const run = (env, now) => quiet(() => runAutoNotes(env, { now, people: () => autoNotesPeople(env, { now }), invited: async () => false }));
const only = async (env, ...keys) => { for (const k of AUTO_KEYS) await saveNoteSetting(env, k, { on: keys.includes(k) }, { now: 1 }); };
const mine = (env, id) => env.kiln_cloud.exec('INSERT INTO customer_card (account_id, off_list) VALUES (?, \'mine\')', id);
/** Ada: the operator's throwaway account, left off the list as "mine". Ben: a real person. */
const ada = (env, over = {}) => { addAccount(env, { id: 'acct-ada', github_login: 'ada', email: 'ada@example.com', name: 'Ada Lovelace', created_at: T0 - HOUR, ...over }); mine(env, 'acct-ada'); };
const ben = (env, over = {}) => addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', name: 'Ben Example', created_at: T0 - HOUR, ...over });
async function ask(env, method, path, { token = OP, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env));
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text };
}
const tryIt = (env, body, token = OP) => ask(env, 'POST', '/admin/cloud/notes/try', { token, body });
const tables = (env) => JSON.stringify(['accounts', 'customer_log', 'gates', 'auto_notes', 'auto_notes_since', 'customer_card', 'sites'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
const tablesButTries = (env) => JSON.stringify(['accounts', 'customer_log', 'auto_notes', 'auto_notes_since'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all())
  .concat([env.kiln_cloud.db.prepare("SELECT * FROM gates WHERE key NOT LIKE 'autotry:%' ORDER BY 1").all()]));
const subjectOf = (m) => m.subject || (String(m.raw || '').match(/^Subject: (.*)$/m) || [])[1] || '';

// ─── AUTO_NOTES "mine" ──────────────────────────────────────────────────────

test('AUTO_NOTES: "on", "mine", and anything else is off', () => {
  const base = { kiln_cloud: {}, CUSTOMER_CARD: 'on', NOTIFY: { send() {} }, CUSTOMER_MAIL_FROM: 'hello@example.com', OPERATOR_NAME: 'Olive Example' };
  for (const [v, mode] of [['on', 'on'], [' mine ', 'mine'], ['mine', 'mine'], ['off', 'off'], ['Mine', 'off'], ['ON', 'off'], ['yes', 'off'], ['true', 'off'], ['', 'off'], [undefined, 'off']]) {
    assert.equal(autoNotesMode({ ...base, AUTO_NOTES: v }), mode, String(v));
    assert.equal(autoNotesOn({ ...base, AUTO_NOTES: v }), mode === 'on', String(v));
  }
  assert.equal(autoNotesMode({ ...base, AUTO_NOTES: 'mine', CUSTOMER_CARD: 'off' }), 'off', 'what it stands on is needed in "mine" too');
});

test('a real account and a "mine" account at the same stage: off neither, "mine" only the mine one, on only the real one; the operator\'s own account never', { skip: d1Skip }, async () => {
  for (const [mode, want] of [['off', []], ['mine', ['ada@example.com']], ['on', ['ben@example.com']], ['yes', []]]) {
    const { env, sent, db } = await world({ mode, prime: mode === 'on' });
    await only(env, 'hello');
    ada(env); ben(env);
    // The operator's own account, also new, also left off as "mine": still nothing.
    db.exec('UPDATE accounts SET created_at = ? WHERE id = \'acct-op\'', T0 - HOUR); mine(env, 'acct-op');
    for (let k = 0; k < 3; k++) await run(env, T0 + k * 49 * HOUR);
    assert.deepEqual(sent.map(m => m.to), want, mode);
    if (mode === 'mine') {
      assert.equal((await run(env, T0 + 8 * DAY)).mine, true);
      assert.equal(db.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wrote' AND via = 'auto' AND account_id = 'acct-ada'").n, 1, 'the card line, as for anybody');
    }
    if (mode === 'off' || mode === 'yes') assert.equal(db.row('SELECT COUNT(*) AS n FROM gates').n, 0, `${mode}: nothing written`);
  }
});

test('"mine" treats the account as a new person under the rules: the 48-hour rest, the hours, the once mark, a reply\'s pause, the stop link', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await only(env, 'hello', 'no_site', 'no_site_last');
  ada(env, { created_at: T0 - DAY - HOUR });   // hello and no_site both due
  await run(env, T0 - 4 * HOUR);   // 8:00: outside the hours
  assert.equal(sent.length, 0, 'the hours');
  await run(env, T0); await run(env, T0 + 5 * MIN); await run(env, T0 + 47 * HOUR);
  assert.equal(sent.length, 1, 'one, then the rest');
  db.exec("INSERT INTO customer_log (account_id, at, kind, text, \"by\") VALUES ('acct-ada', ?, 'replied', 'thanks', 'person')", T0 + 48 * HOUR);
  await run(env, T0 + 72 * HOUR);
  assert.equal(sent.length, 1, 'a reply pauses');
  const token = db.row("SELECT notes_token AS t FROM accounts WHERE id = 'acct-ada'").t;
  await stopNotes(new Request('https://kiln.example/notes/stop', { method: 'POST', body: new URLSearchParams({ t: token }) }), env, { now: T0 + 73 * HOUR });
  db.exec("DELETE FROM customer_log WHERE kind = 'replied'");
  await run(env, T0 + 9 * DAY);
  assert.equal(sent.length, 1, 'stopped');
});

test('"mine" writes no switch-on mark: the day the setting becomes "on" is still the day the people already here are counted from', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await only(env, 'hello');
  ada(env); ben(env);
  await run(env, T0);
  assert.deepEqual(sent.map(m => m.to), ['ada@example.com']);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM auto_notes_since').n, 0, 'no mark in "mine"');
  env.AUTO_NOTES = 'on';
  await run(env, T0 + 10 * MIN);   // the switch-on: Ben signed up before it, so no note about getting started
  assert.equal(db.row('SELECT at FROM auto_notes_since WHERE id = 1').at, T0 + 10 * MIN);
  for (let k = 1; k < 3; k++) await run(env, T0 + k * 49 * HOUR);
  assert.deepEqual(sent.map(m => m.to), ['ada@example.com'], 'Ben: none; Ada: off the list again');
});

test('the overview in "mine": auto, next_note and mine: true on the mine accounts only; replies_waiting and kiln_sent only theirs; needs_you as with the notes off', { skip: d1Skip }, async () => {
  const now = Date.now();
  const { env, db } = await world({ mode: 'off' });
  ada(env, { created_at: now - 2 * HOUR }); ben(env, { created_at: now - 30 * HOUR });
  for (const id of ['acct-ada', 'acct-ben']) {
    db.exec('INSERT INTO customer_log (account_id, at, kind, text, "by", via, send_key) VALUES (?, ?, \'wrote\', \'Hello\n\nWords.\', \'kiln\', \'auto\', ?)', id, now - 3 * HOUR, `auto:hello:${id}:-`);
    db.exec('INSERT INTO customer_log (account_id, at, kind, text, "by") VALUES (?, ?, \'replied\', \'Thanks\', \'person\')', id, now - HOUR);
  }
  const off = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  env.AUTO_NOTES = 'mine';
  const r = await ask(env, 'GET', '/admin/cloud/overview');
  assert.equal(r.status, 200);
  const o = r.body, byId = (id) => o.customers.find(c => c.id === id);
  assert.equal(byId('acct-ada').mine, true);
  assert.deepEqual(byId('acct-ada').auto, { state: 'paused', until: now - HOUR + 7 * DAY, by: 'answer' });
  assert.ok('next_note' in byId('acct-ada'));
  for (const k of ['auto', 'next_note', 'mine']) assert.equal(k in byId('acct-ben'), false, `Ben has no ${k}`);
  assert.deepEqual(o.replies_waiting.map(x => [x.account_id, x.mine]), [['acct-ada', true]]);
  assert.deepEqual(o.kiln_sent.map(x => [x.account_id, x.key, x.mine]), [['acct-ada', 'hello', true]]);
  assert.deepEqual(o.needs_you, off.needs_you, 'real people still need the operator');
  env.AUTO_NOTES = 'on';
  const on = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  assert.equal(on.customers.find(c => c.id === 'acct-ada').auto.never, 'off_list');
  assert.equal('mine' in on.customers.find(c => c.id === 'acct-ada'), false);
  assert.equal(on.kiln_sent.length, 2);
  env.AUTO_NOTES = 'mine';
  assert.equal((await ask(env, 'GET', '/admin/cloud/notes')).body.auto_notes, 'mine');
});

// ─── POST /admin/cloud/notes/try ────────────────────────────────────────────

test('try: the mail the binding gets equals the job\'s send for the same person, field by field; it ignores and takes no hours, rest or once mark; the line is a try', { skip: d1Skip }, async () => {
  for (const [key, setUp] of [
    ['hello', (env) => ada(env)],
    ['try_one_change', (env) => { ada(env, { created_at: T0 - 3 * DAY }); addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 2 * DAY, firstpass_at: T0 - DAY }); }],
  ]) {
    const { env, sent, db } = await world();
    await only(env, key);
    setUp(env);
    await run(env, T0);
    assert.equal(sent.length, 1, key);
    const before = tablesButTries(env);
    const r = await tryIt(env, { key, account_id: 'acct-ada' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body, { ok: true, key, to: 'account', subject: sent[0].subject });
    assert.equal(r.text.includes('ada@example.com'), false, 'no address in the answer');
    assert.equal(sent.length, 2);
    for (const f of ['to', 'from', 'replyTo', 'subject', 'text', 'headers']) assert.deepEqual(sent[1][f], sent[0][f], `${key}: ${f}`);
    assert.deepEqual(sent[1], sent[0], key);
    assert.match(sent[1].headers['List-Unsubscribe'], /^<https:\/\/kiln\.example\/notes\/stop\?t=[A-Za-z0-9_-]{32}>$/);
    const lines = db.db.prepare("SELECT via, text, site_id, send_key FROM customer_log WHERE kind = 'wrote' ORDER BY id").all();
    assert.deepEqual(lines.map(l => l.via), ['auto', 'try']);
    assert.equal(lines[1].text, lines[0].text, 'the same line, stop link said, never its token');
    assert.equal(lines[1].site_id, lines[0].site_id);
    assert.match(lines[1].send_key, new RegExp(`^try:${key}:acct-ada:`));
    // Nothing of the job's changed but the try's own line: no once mark, rest, hour or week count taken.
    const after = JSON.parse(tablesButTries(env)), was = JSON.parse(before);
    after[1] = after[1].filter(l => l.via !== 'try');
    assert.deepEqual(after, was);
    const notes = (await ask(env, 'GET', '/admin/cloud/notes')).body.notes;
    assert.equal(notes.find(n => n.key === key).counts.sent, 1, 'a try is not counted');
  }
});

test('try to the operator\'s own inbox: the sample person, a stop link that stops nothing on GET or POST, nothing written; whatever AUTO_NOTES says', { skip: d1Skip }, async () => {
  for (const mode of ['off', 'mine', 'on']) {
    const { env, sent, owner } = await world({ mode });
    ada(env);
    const before = tablesButTries(env);
    const r = await tryIt(env, { key: 'hello' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body, { ok: true, key: 'hello', to: 'operator', subject: owner[0].subject });
    assert.equal(sent.length, 0);
    assert.equal(owner.length, 1);
    const m = owner[0];
    assert.equal(m.to, OWNER);
    assert.deepEqual(m.from, { email: 'hello@example.com', name: 'Olive Example' });
    assert.equal(m.replyTo, 'hello@example.com');
    const link = `https://kiln.example/notes/stop?t=${TRY_TOKEN}`;
    assert.ok(m.text.endsWith(`Stop these emails: ${link}\n${POSTAL}`), m.text.slice(-160));
    assert.match(m.text, /Ada/);
    assert.deepEqual(m.headers, { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    assert.equal(tablesButTries(env), before, `${mode}: nothing written`);
  }
  const { env } = await world();
  ada(env);
  env.kiln_cloud.exec("UPDATE accounts SET notes_token = ? WHERE id = 'acct-ada'", 'A'.repeat(32));
  const before = tables(env);
  const get = stopNotesPage(new URL(`https://kiln.example/notes/stop?t=${TRY_TOKEN}`));
  const page = await get.text();
  assert.equal(get.status, 200);
  assert.match(page, /This was a try/);
  assert.match(page, /nothing to stop/);
  assert.equal(page.includes('<form'), false);
  for (const req of [
    new Request('https://kiln.example/notes/stop', { method: 'POST', body: new URLSearchParams({ t: TRY_TOKEN }) }),
    new Request(`https://kiln.example/notes/stop?t=${TRY_TOKEN}`, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) }),
  ]) {
    const res = await stopNotes(req, env, { now: T0 });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /This was a try/);
  }
  assert.equal(tables(env), before, 'nothing stopped, nothing written');
});

test('try: refused for signed out, a customer, and a Google or email session with the operator\'s GitHub id; nothing sent, nothing changed', { skip: d1Skip }, async () => {
  const { env, kv, sent, owner } = await world();
  ada(env);
  const before = tables(env) + JSON.stringify([...kv.map.keys()].filter(k => !/^(rl|rate|sec)/.test(k)).sort());
  for (const body of [{ key: 'hello' }, { key: 'hello', account_id: 'acct-ada' }]) {
    for (const token of [null, 'cust', 'google', 'email', 'no-such-session']) {
      const r = await tryIt(env, body, token);
      assert.equal(r.status, 403, `as ${token}`);
      assert.deepEqual(r.body, { error: 'forbidden' });
    }
  }
  assert.equal(sent.length + owner.length, 0);
  assert.equal(tables(env) + JSON.stringify([...kv.map.keys()].filter(k => !/^(rl|rate|sec)/.test(k)).sort()), before);
});

test('try: not_mine for a real account or nobody, no_address, stopped, words checked as the preview checks them, come_back without words', { skip: d1Skip }, async () => {
  const { env, sent, owner, db } = await world();
  ada(env); ben(env);
  addAccount(env, { id: 'acct-cy', github_login: 'cy', email: null, created_at: T0 - HOUR }); mine(env, 'acct-cy');
  addAccount(env, { id: 'acct-dee', github_login: 'dee', email: 'dee@example.com', created_at: T0 - HOUR }); mine(env, 'acct-dee');
  db.exec("UPDATE accounts SET notes_stopped_at = 5, notes_stopped_by = 'person' WHERE id = 'acct-dee'");
  db.exec("INSERT INTO customer_card (account_id, off_list, same_as) VALUES ('acct-ben', 'same_person', 'acct-ada')");
  const before = tables(env);
  for (const [body, status, code] of [
    [{ key: 'hello', account_id: 'acct-ben' }, 403, 'not_mine'],
    [{ key: 'hello', account_id: 'acct-op' }, 403, 'not_mine'],
    [{ key: 'hello', account_id: 'acct-nobody' }, 403, 'not_mine'],
    [{ key: 'hello', account_id: 42 }, 403, 'not_mine'],
    [{ key: 'hello', account_id: 'acct-cy' }, 400, 'no_address'],
    [{ key: 'hello', account_id: 'acct-dee' }, 409, 'stopped'],
    [{ key: 'nope' }, 400, 'bad_key'],
    [null, 400, 'bad_request'],
    [{ key: 'hello', subject: 'Hi', text: '<b>hi</b>' }, 400, 'not_plain'],
    [{ key: 'hello', subject: 'Hi' }, 400, 'not_text'],
    [{ key: 'hello', subject: 'Hi', text: 'Hello {name}' }, 400, 'bad_place'],
    [{ key: 'come_back' }, 400, 'brackets'],
    [{ key: 'come_back', account_id: 'acct-ada' }, 400, 'brackets'],
  ]) {
    const r = await tryIt(env, body);
    assert.equal(r.status, status, `${JSON.stringify(body)}: ${r.text}`);
    assert.equal(r.body.code, code, JSON.stringify(body));
    assert.equal(r.text.includes('@example.com'), false);
  }
  assert.equal(sent.length + owner.length, 0);
  assert.equal(tables(env), before, 'a refusal takes no place in the hour and writes nothing');
  const words = await tryIt(env, { key: 'come_back', account_id: 'acct-ada', subject: 'Kiln changed', text: '{hi}\n\nWant another week? Reply.' });
  assert.equal(words.status, 200, words.text);
  assert.equal(sent[0].text.split('\n')[0], 'Hi Ada!');
});

test(`try: ${TRY_HOUR_MOST} an hour for the whole service, 31 presses at once`, { skip: d1Skip }, async () => {
  const { env, owner } = await world();
  const said = await Promise.all(Array.from({ length: 31 }, () => tryIt(env, { key: 'hello' })));
  assert.equal(said.filter(r => r.status === 200).length, TRY_HOUR_MOST);
  const over = said.filter(r => r.status !== 200);
  assert.deepEqual(over.map(r => [r.status, r.body.code]), [[429, 'too_many']]);
  assert.equal(owner.length, TRY_HOUR_MOST);
});

test('try: nothing sent to anyone with no mail binding (503), before migration 0030 (503 not_ready), and a binding that refuses (502, line dropped, place given back)', { skip: d1Skip }, async () => {
  const a = await world({ extra: { NOTIFY: undefined } });
  ada(a.env);
  const before = tables(a.env);
  for (const body of [{ key: 'hello' }, { key: 'hello', account_id: 'acct-ada' }]) {
    const r = await tryIt(a.env, body);
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'no_mail');
  }
  assert.equal(tables(a.env), before);
  const old = await world({ extra: { d1: { upTo: AT } } });
  const r = await tryIt(old.env, { key: 'hello' });
  assert.deepEqual([r.status, r.body.code], [503, 'not_ready']);
  assert.equal(old.owner.length, 0);
  const b = await world();
  ada(b.env);
  b.env.NOTIFY = { send: async () => { throw new Error('refused'); } };
  const c = await tryIt(b.env, { key: 'hello', account_id: 'acct-ada' });
  assert.deepEqual([c.status, c.body.code], [502, 'not_sent']);
  assert.equal(b.db.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wrote'").n, 0);
  assert.equal(b.db.row("SELECT COALESCE(SUM(n), 0) AS n FROM gates WHERE key LIKE 'autotry:%'").n, 0);
});

// ─── One bad address ────────────────────────────────────────────────────────

test('one address that keeps failing while nobody else is due: the operator is told once a day for that note, not once an hour; nothing given up', { skip: d1Skip }, async () => {
  const { env, sent, owner, db } = await world({ mode: 'on', prime: true });
  await only(env, 'hello');
  ben(env);
  env.NOTIFY = { send: async (m) => { if (m.to === OWNER) { owner.push(m); return; } if (m.to === 'ben@example.com') throw new Error('no such mailbox'); sent.push(m); } };
  for (let t = T0; t < T0 + 5 * HOUR; t += 5 * MIN) assert.equal((await run(env, t)).failed, 'hello');
  assert.deepEqual(owner.map(subjectOf), ['Kiln: an automatic note could not be sent'], 'one alert in five hours');
  for (let t = T0 + DAY; t < T0 + DAY + 2 * HOUR; t += 5 * MIN) await run(env, t);
  assert.equal(owner.length, 2, 'and one the next day');
  assert.equal(db.row("SELECT COUNT(*) AS n FROM gates WHERE key LIKE 'auto:hello:%' AND n > 0").n, 0, 'not given up: it is tried while its moment lasts');
  assert.equal(sent.length, 0);
});
