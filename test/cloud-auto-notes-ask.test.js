// The automatic notes in three states (auto, ask, off), the operator's Send and
// Skip for a note in ask, the "Waiting for your Send" lines and morning section,
// and the one mail log (GET /admin/cloud/mail). Every clock is given, but for
// the routes, which read the real one: those tests seed from Date.now().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { runAutoNotes, saveNoteSetting, noteSettings, notesWaiting, sendAsked, skipNote, AUTO_KEYS } from '../worker/auto-notes.js';
import { kilnSent } from '../worker/auto-notes-admin.js';
import { answering } from '../worker/customer-card.js';
import { autoNotesPeople } from '../worker/cloud.js';
import { morningSummary } from '../worker/owner-alerts.js';
import { POSTAL } from '../worker/mail.js';

const HOUR = 3600e3, DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 12, 0);   // a Monday, 12:00 in UTC: inside the hours
const OP = 'op-token', OWNER = 'owner@example.com', TOKEN = 'B'.repeat(32);
const quiet = (fn) => withFetch(async () => undefined, fn);

/** The operator (GitHub id 4242), the sessions that are not the operator, AUTO_NOTES as given; every mail kept. */
async function world({ mode = 'on', prime = true } = {}) {
  const sent = [], owner = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242',
    CUSTOMER_CARD: 'on', AUTO_NOTES: mode, ACTIVITY_RECORD: 'on', FIRST_QUESTIONS: 'on', LEAVING_QUESTIONS: 'on',
    NOTIFY: { send: async (m) => { (m.to === OWNER ? owner : sent).push(m); } }, NOTIFY_TO: OWNER, OWNER_ALERTS: 'on',
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', OPERATOR_NAME: 'Olive Example', OPERATOR_TIMEZONE: 'UTC',
    HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example',
  });
  env.kiln_cloud.exec('DELETE FROM accounts');
  addAccount(env, { id: 'acct-op', github_login: 'operator', github_id: 4242, email: 'op@example.com', created_at: T0 - 400 * DAY });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:cust', JSON.stringify({ account_id: 'acct-ben', login: 'ben-example', uid: 77, gh: 'gho_ben' }));
  if (prime) await run(env, T0 - 60 * DAY);   // the switch-on day, long before anybody here signed up
  return { env, kv, sent, owner, db: env.kiln_cloud };
}
const run = (env, now) => quiet(() => runAutoNotes(env, { now, people: () => autoNotesPeople(env, { now }), invited: async () => false }));
/** Each note in the state given, every other off. */
const modes = async (env, set) => { for (const k of AUTO_KEYS) await saveNoteSetting(env, k, { mode: set[k] || 'off' }, { now: 1 }); };
/** Ben: a real person who signed up `ago` before `at`, with a fixed stop token so two worlds write the same mail. */
const ben = (env, created_at) => { addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', name: 'Ben Example', created_at }); env.kiln_cloud.exec('UPDATE accounts SET notes_token = ? WHERE id = \'acct-ben\'', TOKEN); };
const benSite = (env) => addSite(env, { id: 'site-ben', account_id: 'acct-ben', status: 'trialing', created_at: T0 - 2 * DAY, firstpass_at: T0 - DAY });
const waitingAt = async (env, now) => (await notesWaiting(env, (await autoNotesPeople(env, { now })).people, { now, invited: async () => false })).map(w => [w.key, w.account_id, w.site_id]);
const press = (env, body, now = T0) => quiet(() => answering(() => sendAsked(env, { send_id: 'press-000000000001', ...body }, { now, people: () => autoNotesPeople(env, { now }), origin: 'https://kiln.example', invited: async () => false })));
const skip = (env, body, now = T0) => quiet(() => answering(() => skipNote(env, body, { now, people: () => autoNotesPeople(env, { now }), invited: async () => false })));
async function ask(env, method, path, { token = OP, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env));
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text };
}
const tables = (env) => JSON.stringify(['accounts', 'customer_log', 'gates', 'auto_notes', 'customer_card'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
const wrote = (db) => db.db.prepare("SELECT account_id, site_id, kind, text, \"by\", via, send_key FROM customer_log WHERE kind = 'wrote' ORDER BY id").all();

// ─── The three states ───────────────────────────────────────────────────────

test('each state at the note\'s moment: auto sends it, ask sends nothing and lists the person, off does neither', { skip: d1Skip }, async () => {
  for (const mode of ['auto', 'ask', 'off']) {
    const { env, sent, db } = await world();
    await modes(env, { hello: mode });
    ben(env, T0 - 2 * HOUR);
    for (let k = 0; k < 4; k++) await run(env, T0 + k * HOUR);
    assert.equal(sent.length, mode === 'auto' ? 1 : 0, mode);
    assert.deepEqual(await waitingAt(env, T0 + 3 * HOUR), mode === 'ask' ? [['hello', 'acct-ben', null]] : [], mode);
    if (mode !== 'auto') assert.equal(db.row("SELECT COUNT(*) AS n FROM gates WHERE key GLOB 'auto:*'").n, 0, `${mode}: no once mark`);
  }
});

test('a row saved with only on reads as auto or off; save takes mode; GET notes says each note\'s mode; bad modes refused', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  db.exec("INSERT INTO auto_notes (key, state) VALUES ('hello', 'on'), ('no_site', 'off')");
  const s = await noteSettings(env);
  assert.deepEqual([s.hello.mode, s.hello.on, s.no_site.mode, s.no_site.on, s.come_back.mode, s.invite.mode], ['auto', true, 'off', false, 'off', 'auto']);
  let r = await ask(env, 'POST', '/admin/cloud/notes/save', { body: { key: 'hello', mode: 'ask' } });
  assert.deepEqual([r.status, r.body.note.mode, r.body.note.on], [200, 'ask', false]);
  assert.equal(db.row("SELECT state FROM auto_notes WHERE key = 'hello'").state, 'ask');
  r = await ask(env, 'POST', '/admin/cloud/notes/save', { body: { key: 'no_site', on: true } });
  assert.deepEqual([r.body.note.mode, db.row("SELECT state FROM auto_notes WHERE key = 'no_site'").state], ['auto', 'on'], 'on: true is stored as before');
  const notes = (await ask(env, 'GET', '/admin/cloud/notes')).body.notes;
  assert.deepEqual(notes.filter(n => ['hello', 'no_site', 'come_back'].includes(n.key)).map(n => [n.key, n.mode, n.on]), [['hello', 'ask', false], ['no_site', 'auto', true], ['come_back', 'off', false]]);
  for (const body of [{ key: 'hello', mode: 'later' }, { key: 'hello', mode: 'ask', on: true }, { key: 'hello', mode: true }]) {
    r = await ask(env, 'POST', '/admin/cloud/notes/save', { body });
    assert.deepEqual([r.status, r.body.code], [400, 'bad_state'], JSON.stringify(body));
  }
  assert.equal(db.row("SELECT state FROM auto_notes WHERE key = 'hello'").state, 'ask', 'refusals change nothing');
});

// ─── Send ───────────────────────────────────────────────────────────────────

test('Send: the mail equals the job\'s for the same person, field by field; the line is approved, by kiln, the once mark taken', { skip: d1Skip }, async () => {
  for (const [key, setUp, site] of [['hello', (env) => ben(env, T0 - 2 * HOUR), null], ['try_one_change', (env) => { ben(env, T0 - 3 * DAY); benSite(env); }, 'site-ben']]) {
    const a = await world(); await modes(a.env, { [key]: 'auto' }); setUp(a.env); await run(a.env, T0);
    const b = await world(); await modes(b.env, { [key]: 'ask' }); setUp(b.env);
    assert.deepEqual(await waitingAt(b.env, T0), [[key, 'acct-ben', site]]);
    // The draft the operator sees for that person: the preview with their account, their real facts.
    const seen = await ask(b.env, 'POST', '/admin/cloud/notes/preview', { body: { key, account_id: 'acct-ben' } });
    assert.deepEqual([seen.status, seen.body.sample, seen.body.can_send, seen.body.subject], [200, false, true, a.sent[0].subject]);
    // Everything but the stop link's token is the same, the postal line under it included.
    assert.equal(seen.body.text.replace(/Stop these emails: \S+/, 'Stop these emails: (link)'), a.sent[0].text.replace(/Stop these emails: \S+/, 'Stop these emails: (link)'));
    const r = await press(b.env, { key, account_id: 'acct-ben', ...(site ? { site_id: site } : {}) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, { ok: true, key, account_id: 'acct-ben', site_id: site, subject: a.sent[0].subject, line: r.body.line });
    assert.equal(JSON.stringify(r.body).includes('ben@example.com'), false, 'no address in the answer');
    assert.equal(a.sent.length, 1); assert.equal(b.sent.length, 1);
    for (const f of ['to', 'from', 'replyTo', 'subject', 'text', 'headers']) assert.deepEqual(b.sent[0][f], a.sent[0][f], `${key}: ${f}`);
    assert.deepEqual(b.sent[0], a.sent[0]);
    const [la] = wrote(a.db), [lb] = wrote(b.db);
    assert.deepEqual({ ...lb, via: 'auto' }, { ...la }, 'the same line as the job writes, but its via');
    assert.deepEqual([lb.via, lb.by, lb.send_key], ['approved', 'kiln', `auto:${key}:acct-ben:${site || '-'}`]);
    assert.equal(lb.text.includes(TOKEN), false, 'stop link said, never its token');
    assert.deepEqual(await waitingAt(b.env, T0), [], 'the line leaves the list');
    for (const g of ['autoweek:acct-ben', 'autorest:acct-ben', `autohour:${Math.floor(T0 / HOUR)}`]) assert.equal(b.db.row('SELECT n FROM gates WHERE key = ?', g)?.n, 1, g);
  }
});

test('Send: edited words go out filled and are stored; a second press with the same send_id sends nothing more', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await modes(env, { hello: 'ask' });
  ben(env, T0 - 2 * HOUR);
  const body = { key: 'hello', account_id: 'acct-ben', subject: 'Welcome, from me', text: '{hi}\n\nMy own words for {dashboard}.' };
  const r = await press(env, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(sent[0].subject, 'Welcome, from me');
  assert.ok(sent[0].text.startsWith("Hi Ben!\n\nMy own words for https://app.example.\n\nYou're receiving this because you have a Kiln account. Stop these emails: https://kiln.example/notes/stop?t="), sent[0].text);
  assert.ok(sent[0].text.endsWith(`\n${POSTAL}`), sent[0].text);
  assert.equal(wrote(db)[0].text, `Welcome, from me\n\nHi Ben!\n\nMy own words for https://app.example.\n\nYou're receiving this because you have a Kiln account. Stop these emails: (stop link)\n${POSTAL}`);
  assert.equal((await noteSettings(env)).hello.subject, null, 'the saved words are not changed by a Send');
  for (const again of [body, { ...body, send_id: 'press-000000000002' }]) {
    const r2 = await press(env, again);
    assert.deepEqual([r2.status, r2.body.code], [409, 'already_sent']);
  }
  assert.equal(sent.length, 1);
  assert.equal(wrote(db).length, 1);
});

test('Send: 30 presses at once send one', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await modes(env, { hello: 'ask' });
  ben(env, T0 - 2 * HOUR);
  const said = await Promise.all(Array.from({ length: 30 }, () => press(env, { key: 'hello', account_id: 'acct-ben' })));
  assert.equal(said.filter(r => r.status === 200).length, 1);
  assert.ok(said.filter(r => r.status !== 200).every(r => r.status === 409 && ['already_sent', 'not_ready_now'].includes(r.body.code)), JSON.stringify(said.map(r => r.body.code)));
  assert.equal(sent.length, 1);
  assert.equal(wrote(db).length, 1);
  assert.equal(db.row("SELECT n FROM gates WHERE key = 'autoweek:acct-ben'").n, 1, 'the week counted once');
});

test('Send: the 48-hour rest and the caps count it, and no 7-day pause follows', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await modes(env, { hello: 'ask', no_site: 'auto' });
  ben(env, T0 - 2 * HOUR);
  assert.equal((await press(env, { key: 'hello', account_id: 'acct-ben' })).status, 200);
  await run(env, T0 + 26 * HOUR);   // no_site is due (a day after sign-up), but the approved note rests them
  assert.equal(sent.length, 1, 'rule 1 counts the approved note');
  await run(env, T0 + 49 * HOUR);
  assert.deepEqual(sent.map(m => m.subject).length, 2, 'two days on it goes: no 7-day pause after an approved note');
  assert.equal(wrote(db)[1].send_key, 'auto:no_site:acct-ben:-');
  const counts = kilnSent(env, { from: T0 - DAY, rows: [] });
  assert.deepEqual((await counts).map(s => s.key), ['no_site', 'hello'], 'What Kiln sent has both');
  const notes = (await ask(env, 'GET', '/admin/cloud/notes')).body.notes;
  assert.equal(notes.find(n => n.key === 'hello').counts.sent, 1, 'the notes page counts it');
  // The caps: a person at 3 this week, and a full hour, each refuse with nothing sent and nothing held.
  for (const [gate, n] of [['autoweek:acct-cy', 3], [`autohour:${Math.floor((T0 + 10 * DAY) / HOUR)}`, 20]]) {
    const w = await world();
    await modes(w.env, { hello: 'ask' });
    addAccount(w.env, { id: 'acct-cy', github_login: 'cy', email: 'cy@example.com', name: 'Cy Example', created_at: T0 + 10 * DAY - 2 * HOUR });
    w.db.exec('INSERT INTO gates (key, n, until) VALUES (?, ?, ?)', gate, n, T0 + 20 * DAY);
    const r = await press(w.env, { key: 'hello', account_id: 'acct-cy' }, T0 + 10 * DAY);
    assert.deepEqual([r.status, r.body.code], [429, 'too_many'], gate);
    assert.equal(w.sent.length + w.owner.length, 0, `${gate}: nothing sent, the operator is not alerted`);
    assert.deepEqual(await waitingAt(w.env, T0 + 10 * DAY), [['hello', 'acct-cy', null]], 'it still waits');
  }
});

test('Send: refused not_ready_now when the person added a site meanwhile, while resting, when the note left ask or the notes are off; stopped; no address; bad send_id; hostile words', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await modes(env, { hello: 'ask' });
  ben(env, T0 - 2 * HOUR);
  const before = tables(env);
  const refused = async (body, status, code, label) => { const r = await press(env, { key: 'hello', account_id: 'acct-ben', ...body }); assert.deepEqual([r.status, r.body.code], [status, code], label); };
  for (const [words, code] of [[{ subject: 'Hi <b>there</b>', text: 'x' }, 'not_plain'], [{ subject: 'Hi', text: 'a\u0007b' }, 'not_plain'], [{ subject: 'Hi', text: 'See {foo}' }, 'bad_place'], [{ subject: 'Hi', text: '' }, 'half']]) await refused(words, 400, code, code);
  await refused({ send_id: 'x' }, 400, 'bad_send_id', 'send_id');
  await refused({ key: 'nope' }, 400, 'bad_key', 'key');
  await refused({ account_id: 'acct-nobody' }, 404, 'no_account', 'account');
  assert.equal(tables(env), before, 'nothing written by a refusal');
  await saveNoteSetting(env, 'hello', { mode: 'auto' }); await refused({}, 409, 'not_ready_now', 'auto now');
  await saveNoteSetting(env, 'hello', { mode: 'ask' });
  env.AUTO_NOTES = 'off'; await refused({}, 409, 'not_ready_now', 'notes off'); env.AUTO_NOTES = 'on';
  db.exec("INSERT INTO customer_log (account_id, at, kind, text, \"by\", via, send_key) VALUES ('acct-ben', ?, 'wrote', 'x', 'kiln', 'auto', 'auto:thank_you:acct-ben:-')", T0 - HOUR);
  const r = await press(env, { key: 'hello', account_id: 'acct-ben' });
  assert.deepEqual([r.status, r.body.code], [409, 'not_ready_now']); assert.match(r.body.error, /48 hours/);
  db.exec("DELETE FROM customer_log WHERE send_key = 'auto:thank_you:acct-ben:-'");
  addSite(env, { id: 'site-new', account_id: 'acct-ben', status: 'trialing', created_at: T0 - 10 * 60e3 });
  await refused({}, 409, 'not_ready_now', 'added a site meanwhile');
  db.exec("DELETE FROM sites WHERE id = 'site-new'");
  db.exec('UPDATE accounts SET email = NULL WHERE id = \'acct-ben\''); await refused({}, 400, 'no_address', 'no address');
  db.exec('UPDATE accounts SET email = \'ben@example.com\', notes_stopped_at = ?, notes_stopped_by = \'person\' WHERE id = \'acct-ben\'', T0 - HOUR);
  await refused({}, 409, 'stopped', 'stopped');
  assert.equal(sent.length, 0);
  assert.equal(db.row("SELECT COUNT(*) AS n FROM gates WHERE key GLOB 'auto:*' OR key GLOB 'autoweek:*' OR key GLOB 'autorest:*'").n, 0, 'nothing held');
});

// ─── Skip ───────────────────────────────────────────────────────────────────

test('Skip: the note never goes, its line leaves the list, the card says so, no undo; a second skip is refused', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await modes(env, { hello: 'ask' });
  ben(env, T0 - 2 * HOUR);
  const r = await skip(env, { key: 'hello', account_id: 'acct-ben' });
  assert.deepEqual([r.status, r.body], [200, { ok: true, key: 'hello', account_id: 'acct-ben', site_id: null }]);
  assert.deepEqual(await waitingAt(env, T0), []);
  const line = db.row("SELECT kind, text, \"by\" FROM customer_log WHERE account_id = 'acct-ben'");
  assert.deepEqual({ ...line }, { kind: 'note', text: 'Skipped Kiln\'s note "Hello": it will not go to them', by: 'operator' });
  await saveNoteSetting(env, 'hello', { mode: 'auto' });
  for (let k = 0; k < 5; k++) await run(env, T0 + k * 13 * HOUR);
  assert.equal(sent.length, 0, 'no mail ever, even with the note in auto');
  await saveNoteSetting(env, 'hello', { mode: 'ask' });
  const again = await skip(env, { key: 'hello', account_id: 'acct-ben' });
  assert.deepEqual([again.status, again.body.code], [409, 'not_ready_now']);
});

// ─── The list, the morning mail, "mine" ─────────────────────────────────────

test('the overview\'s needs_you carries a note_ready line (and not the line the note covers), hidden and shown again like the others; "mine" lists only the mine accounts', { skip: d1Skip }, async () => {
  const now = Date.now();
  const { env, db } = await world();
  await modes(env, { hello: 'ask' });
  ben(env, now - 2 * HOUR);
  let o = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  const lines = o.needs_you.filter(n => n.account_id === 'acct-ben');
  assert.equal(lines.length, 1, JSON.stringify(lines));
  const l = lines[0];
  assert.deepEqual(Object.keys(l), ['kind', 'key', 'note', 'label', 'account_id', 'who', 'site_id', 'site', 'since']);
  assert.deepEqual({ ...l, who: typeof l.who }, { kind: 'note_ready', key: 'note_ready:acct-ben:-:hello', note: 'hello', label: 'Hello', account_id: 'acct-ben', who: 'string', site_id: null, site: null, since: now - HOUR });
  let h = await ask(env, 'POST', '/admin/cloud/needs/hide', { body: { key: l.key } });
  assert.equal(h.status, 200);
  o = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  assert.equal(o.needs_you.some(n => n.kind === 'note_ready'), false);
  assert.deepEqual(o.needs_hidden.lines.map(x => x.kind), ['note_ready']);
  h = await ask(env, 'POST', '/admin/cloud/needs/hide', { body: { key: l.key, undo: true } });
  assert.equal(h.status, 200);
  o = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  assert.deepEqual(o.needs_you.filter(n => n.kind === 'note_ready').map(n => n.key), [l.key]);
  // "mine": only an account the operator left off the list as his own gets a line.
  env.AUTO_NOTES = 'mine';
  addAccount(env, { id: 'acct-ada', github_login: 'ada', email: 'ada@example.com', name: 'Ada Lovelace', created_at: now - 2 * HOUR });
  db.exec('INSERT INTO customer_card (account_id, off_list) VALUES (\'acct-ada\', \'mine\')');
  o = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  assert.deepEqual(o.needs_you.filter(n => n.kind === 'note_ready').map(n => n.account_id), ['acct-ada']);
  env.AUTO_NOTES = 'off';
  o = (await ask(env, 'GET', '/admin/cloud/overview')).body;
  assert.equal(o.needs_you.some(n => n.kind === 'note_ready'), false, 'off: none');
});

test('the 8:00 mail: "Waiting for your Send (n)", counted in the subject; only while the notes are on', { skip: d1Skip }, async () => {
  const at = Date.UTC(2026, 11, 8, 8, 30);   // a Tuesday morning: no week section
  for (const mode of ['on', 'mine']) {
    const { env, owner } = await world({ mode });
    await modes(env, { hello: 'ask' });
    ben(env, at - 2 * HOUR);
    const r = await quiet(() => morningSummary(env, { now: at }));
    const raw = owner.map(m => String(m.raw || m.text || '')).join('\n');
    if (mode === 'mine') { assert.equal(/Waiting for your Send/.test(raw), false, 'mine: the mail stays as with the notes off'); continue; }
    assert.equal(r.sent, true, JSON.stringify(r));
    assert.equal(r.waiting, 1);
    assert.match((raw.match(/^Subject: (.*)$/m) || [])[1] || '', /1 note waiting for your Send/);
    const body = raw.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n/g, '\n');
    assert.match(body, /Waiting for your Send \(1\):\n- Hello to [^\n]+, since /);
    assert.equal(/Write to these people today/.test(body), false, 'the note_ready line is not also a line to write');
  }
});

// ─── The mail log ───────────────────────────────────────────────────────────

test('GET /admin/cloud/mail: notes and replies newest first, paging by before, the two kinds, off-list and own accounts left out unless mine=1, tries marked', { skip: d1Skip }, async () => {
  const { env, db } = await world({ mode: 'off', prime: false });
  ben(env, T0 - 10 * DAY);
  addAccount(env, { id: 'acct-ada', github_login: 'ada', email: 'ada@example.com', name: 'Ada Lovelace', created_at: T0 - 10 * DAY });
  db.exec('INSERT INTO customer_card (account_id, off_list) VALUES (\'acct-ada\', \'mine\')');
  const put = (id, at, kind, text, by, via = null, key = null) => db.exec('INSERT INTO customer_log (account_id, at, kind, text, "by", via, send_key) VALUES (?, ?, ?, ?, ?, ?, ?)', id, at, kind, text, by, via, key);
  put('acct-ben', 1000, 'wrote', 'Hello\n\nHi Ben,\n\nWords.\n\nYou get these notes... (stop link)', 'kiln', 'auto', 'auto:hello:acct-ben:-');
  put('acct-ben', 2000, 'replied', 'Thanks!\nSecond line <b>kept</b>', 'person', 'mail');
  put('acct-ben', 3000, 'wrote', 'From me\n\nA word.', 'operator', 'kiln', 'send-id-0000000001');
  put('acct-ben', 3500, 'note', 'Not mail', 'operator');
  put('acct-ben', 4000, 'wrote', 'No site\n\nWords.', 'kiln', 'approved', 'auto:no_site:acct-ben:-');
  put('acct-ada', 5000, 'wrote', 'Hello\n\nTry words.', 'kiln', 'try', 'try:hello:acct-ada:5000:abcd1234');
  put('acct-op', 6000, 'wrote', 'To myself\n\nx', 'operator', 'mail', 'send-id-0000000002');
  let r = await ask(env, 'GET', '/admin/cloud/mail');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.mail.map(m => [m.at, m.kind, m.via, m.key]), [[4000, 'wrote', 'approved', 'no_site'], [3000, 'wrote', 'kiln', null], [2000, 'replied', 'mail', null], [1000, 'wrote', 'auto', 'hello']]);
  assert.equal(r.body.next_before, null);
  const [approved, mine, reply, auto] = r.body.mail;
  assert.deepEqual(Object.keys(auto), ['id', 'at', 'account_id', 'who', 'kind', 'via', 'by', 'key', 'label', 'site_id', 'site', 'subject', 'text']);
  assert.deepEqual([auto.subject, auto.text, auto.label, auto.by], ['Hello', 'Hi Ben,\n\nWords.\n\nYou get these notes... (stop link)', 'Hello', 'kiln']);
  assert.deepEqual([approved.label, approved.by], ['No site after a day', 'kiln']);
  assert.deepEqual([mine.label, mine.by, mine.subject, mine.text], ['A note from you', 'operator', 'From me', 'A word.']);
  assert.deepEqual([reply.subject, reply.text, reply.label], [null, 'Thanks!\nSecond line <b>kept</b>', 'A reply']);
  r = await ask(env, 'GET', '/admin/cloud/mail?limit=2');
  assert.deepEqual([r.body.mail.map(m => m.at), r.body.next_before], [[4000, 3000], 3000]);
  r = await ask(env, 'GET', '/admin/cloud/mail?limit=2&before=3000');
  assert.deepEqual([r.body.mail.map(m => m.at), r.body.next_before], [[2000, 1000], null]);
  r = await ask(env, 'GET', '/admin/cloud/mail?mine=1');
  assert.deepEqual(r.body.mail.map(m => m.at), [6000, 5000, 4000, 3000, 2000, 1000]);
  assert.equal(r.body.mail[1].try, true);
  assert.equal('try' in r.body.mail[2], false);
  r = await ask(env, 'GET', '/admin/cloud/mail?account=acct-ada&mine=1');
  assert.deepEqual(r.body.mail.map(m => m.at), [5000]);
  r = await ask(env, 'GET', '/admin/cloud/mail?limit=5000');
  assert.equal(r.status, 200);
  for (const [q, code] of [['limit=x', 'bad_limit'], ['before=soon', 'bad_before'], ['mine=yes', 'bad_request']]) {
    r = await ask(env, 'GET', `/admin/cloud/mail?${q}`);
    assert.deepEqual([r.status, r.body.code], [400, code], q);
  }
});

// ─── The gate ───────────────────────────────────────────────────────────────

test('send, skip and the mail log: refused for signed out, a customer, and a Google or email session with the operator\'s GitHub id; nothing sent, nothing changed', { skip: d1Skip }, async () => {
  const { env, kv, sent, owner } = await world();
  await modes(env, { hello: 'ask' });
  ben(env, Date.now() - 2 * HOUR);
  const before = tables(env) + JSON.stringify([...kv.map.keys()].filter(k => !/^(rl|rate|sec)/.test(k)).sort());
  for (const [method, path, body] of [['POST', '/admin/cloud/notes/send', { key: 'hello', account_id: 'acct-ben', send_id: 'press-000000000001' }], ['POST', '/admin/cloud/notes/skip', { key: 'hello', account_id: 'acct-ben' }], ['GET', '/admin/cloud/mail', undefined]]) {
    for (const token of [null, 'cust', 'google', 'email', 'no-such-session']) {
      const r = await ask(env, method, path, { token, body });
      assert.equal(r.status, 403, `${path} as ${token}`);
      assert.deepEqual(r.body, { error: 'forbidden' });
    }
  }
  assert.equal(sent.length + owner.length, 0);
  assert.equal(tables(env) + JSON.stringify([...kv.map.keys()].filter(k => !/^(rl|rate|sec)/.test(k)).sort()), before);
  const r = await ask(env, 'POST', '/admin/cloud/notes/send', { body: { key: 'hello', account_id: 'acct-ben', send_id: 'press-000000000001' } });
  assert.equal(r.status, 200, `the operator can: ${r.text}`);
  assert.equal(sent.length, 1);
});
