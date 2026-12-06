/**
 * The operator's side of the automatic notes (worker/auto-notes-admin.js):
 * what /admin/cloud/overview adds while AUTO_NOTES is on (replies waiting,
 * what Kiln sent and what each person did after, each customer's notes and
 * the next one, the write-to list without what a note covers), the notes
 * page, saving, the preview that sends and keeps nothing, pause, resume and
 * stop for one person and what the scheduler does after each, the operator
 * gate on all four routes, hostile words kept as text, the morning mail, the
 * two reply relaxations, the one-press unsubscribe, and the by-hand delete.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { runAutoNotes, saveNoteSetting, noteSettings, stopNotes, AUTO_KEYS, STOP_LINK_SAID } from '../worker/auto-notes.js';
import { POSTAL } from '../worker/mail.js';
import { customerAuto, yesterdayStart } from '../worker/auto-notes-admin.js';
import { autoNotesPeople } from '../worker/cloud.js';
import { morningSummary } from '../worker/owner-alerts.js';
import { emailIn } from '../worker/replies-in.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 12, 0);   // a Monday, 12:00 in UTC: inside the hours
const OP = 'op-token', OWNER = 'owner@example.com', CRLF = '\r\n';
const HOSTILE = '<script>alert(1)</script> <img src=x onerror=alert(1)> "><b>bold</b>';
const quiet = (fn) => withFetch(async () => undefined, fn);

/** The operator (GitHub id 4242), the four sessions that are not the operator, the notes on or off, every mail kept. */
async function world({ on = true, extra = {} } = {}) {
  const sent = [], alerts = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242',
    CUSTOMER_CARD: 'on', AUTO_NOTES: on ? 'on' : 'off', ACTIVITY_RECORD: 'on', FIRST_QUESTIONS: 'on', LEAVING_QUESTIONS: 'on', REPLIES_IN: 'on',
    NOTIFY: { send: async (m) => { if (m.to === OWNER) alerts.push(m); else sent.push(m); } }, NOTIFY_TO: OWNER, OWNER_ALERTS: 'on',
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', OPERATOR_NAME: 'Olive Example', OPERATOR_TIMEZONE: 'UTC',
    HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example', ...extra,
  });
  env.kiln_cloud.exec('DELETE FROM accounts');
  addAccount(env, { id: 'acct-op', github_login: 'operator', created_at: T0 - 400 * DAY });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:cust', JSON.stringify({ account_id: 'acct-ada', login: 'ada', uid: 77, gh: 'gho_ada' }));
  if (on) await run(env, T0 - 60 * DAY);   // the notes first ran 60 days before T0
  return { env, kv, sent, alerts, db: env.kiln_cloud };
}
const run = (env, now) => quiet(() => runAutoNotes(env, { now, people: () => autoNotesPeople(env, { now }), invited: async () => false }));
const only = async (env, ...keys) => { for (const k of AUTO_KEYS) await saveNoteSetting(env, k, { on: keys.includes(k) }, { now: 1 }); };
const ada = (env, over = {}) => addAccount(env, { id: 'acct-ada', github_login: 'ada', email: 'ada@example.com', name: 'Ada Lovelace', created_at: T0 - 10 * DAY, ...over });
const ben = (env, over = {}) => addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', name: 'Ben Example', created_at: T0 - 10 * DAY, ...over });
/** An automatic note as the scheduler writes it on the card. */
const wrote = (db, account_id, key, at, site_id = null) => db.exec('INSERT INTO customer_log (account_id, site_id, at, kind, text, "by", via, send_key) VALUES (?, ?, ?, \'wrote\', ?, \'kiln\', \'auto\', ?)', account_id, site_id, at, `Subject of ${key}\n\nWords.`, `auto:${key}:${account_id}:${site_id || '-'}`);
const line = (db, account_id, kind, at, { text = null, by = 'person', via = null, site_id = null } = {}) => db.exec('INSERT INTO customer_log (account_id, site_id, at, kind, text, "by", via) VALUES (?, ?, ?, ?, ?, ?, ?)', account_id, site_id, at, kind, text, by, via);
async function ask(env, method, path, { token = OP, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env));
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text, type: res.headers.get('Content-Type') || '' };
}
const overview = async (env) => { const r = await ask(env, 'GET', '/admin/cloud/overview'); assert.equal(r.status, 200, r.text.slice(0, 300)); return r; };
const snapshot = (env, kv) => JSON.stringify([[...kv.map.entries()].filter(([k]) => !/^(rl|rate|sec)/.test(k)).sort(), ['accounts', 'customer_log', 'gates', 'auto_notes', 'sites'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all())]);
const subjectOf = (raw) => (String(raw).match(/^Subject: (.*)$/m) || [])[1] || '';
const bodyOf = (raw) => String(raw).split('\r\n\r\n').slice(1).join('\r\n\r\n');

// ─── The overview ───────────────────────────────────────────────────────────

test('overview: a reply with no note or call from the operator since is waiting, newest per person, its words as text; one the operator answered, one older than 30 days, are not', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  const NOW = Date.now();
  ada(env, { created_at: NOW - 20 * DAY }); ben(env, { created_at: NOW - 20 * DAY });
  addAccount(env, { id: 'acct-cy', github_login: 'cy-example', email: 'cy@example.com', created_at: NOW - 60 * DAY });
  wrote(db, 'acct-ada', 'try_one_change', NOW - 3 * DAY);
  line(db, 'acct-ada', 'replied', NOW - 2 * DAY, { text: 'first', via: 'mail' });
  line(db, 'acct-ada', 'replied', NOW - HOUR, { text: HOSTILE, via: 'mail' });
  line(db, 'acct-ben', 'replied', NOW - 2 * HOUR, { text: 'answered already' });
  line(db, 'acct-ben', 'wrote', NOW - HOUR, { by: 'operator', text: 'Hi Ben\n\nThanks.' });
  line(db, 'acct-cy', 'replied', NOW - 31 * DAY, { text: 'long ago' });
  let r = await overview(env);
  assert.match(r.type, /^application\/json/);
  assert.deepEqual(r.body.replies_waiting.map(x => [x.account_id, x.words, x.count, x.via]), [['acct-ada', HOSTILE, 2, 'mail']]);
  const [w] = r.body.replies_waiting;
  assert.deepEqual({ key: w.answered.key, label: w.answered.label, subject: w.answered.subject }, { key: 'try_one_change', label: 'Try one change', subject: 'Subject of try_one_change' });
  assert.equal(r.text.includes('&lt;'), false, 'the words are not turned into HTML: they are the same text');
  // A call from the operator answers it too.
  line(db, 'acct-ada', 'call', NOW - 10 * MIN, { by: 'operator' });
  r = await overview(env);
  assert.deepEqual(r.body.replies_waiting, []);
});

test('overview: what Kiln sent, yesterday and today only, newest first, each with what the person did after it', { skip: d1Skip }, async () => {
  const { env, kv, db } = await world();
  const NOW = Date.now(), Y = yesterdayStart(NOW, 'UTC'), ACT = NOW - 2 * MIN;
  const people = ['site', 'editor', 'pub', 'paid', 'rep', 'stop', 'none'];
  people.forEach((p, i) => {
    addAccount(env, { id: `acct-${p}`, github_login: `${p}-example`, email: `${p}@example.com`, name: p === 'none' ? HOSTILE : null, created_at: NOW - 40 * DAY });
    if (p !== 'site') addSite(env, { id: `site-${p}`, account_id: `acct-${p}`, repo: `${p}-example/club`, origin: `https://${p}.example`, status: 'trialing', created_at: NOW - 30 * DAY });
    wrote(db, `acct-${p}`, 'try_one_change', NOW - (10 + i) * MIN, p === 'site' ? null : `site-${p}`);
  });
  addSite(env, { id: 'site-site', account_id: 'acct-site', repo: 'site-example/club', origin: 'https://site.example', status: 'trialing', created_at: ACT });
  kv.map.set('ebuild:editor-example/club', JSON.stringify({ build: 'b1', at: ACT }));
  db.exec('UPDATE sites SET last_publish = ? WHERE id = ?', ACT, 'site-pub');
  db.exec('INSERT INTO activity (at, account_id, site_id, kind, "by") VALUES (?, ?, ?, ?, ?)', ACT, 'acct-paid', 'site-paid', 'subscription_started', 'stripe');
  line(db, 'acct-rep', 'replied', ACT, { text: 'thanks' });
  db.exec('UPDATE accounts SET notes_stopped_at = ?, notes_stopped_by = \'person\' WHERE id = ?', ACT, 'acct-stop');
  // Before yesterday began: not listed. Just after: listed.
  wrote(db, 'acct-none', 'hello', Y - MIN);
  wrote(db, 'acct-none', 'no_site', Y + MIN);
  const r = await overview(env);
  assert.deepEqual(r.body.kiln_sent.map(s => [s.account_id, s.key, s.after]), [
    ['acct-site', 'try_one_change', ['added_site']], ['acct-editor', 'try_one_change', ['opened_editor']], ['acct-pub', 'try_one_change', ['published']],
    ['acct-paid', 'try_one_change', ['paid']], ['acct-rep', 'try_one_change', ['replied']], ['acct-stop', 'try_one_change', ['stopped']],
    ['acct-none', 'try_one_change', []], ['acct-none', 'no_site', []],
  ]);
  const pub = r.body.kiln_sent.find(s => s.account_id === 'acct-pub');
  assert.deepEqual([pub.label, pub.site_id, pub.site, pub.at], ['Try one change', 'site-pub', 'pub-example/club', NOW - 12 * MIN]);
  // An account's hostile name comes back as the same text wherever it is named.
  const none = r.body.customers.find(c => c.id === 'acct-none');
  for (const s of r.body.kiln_sent.filter(x => x.account_id === 'acct-none')) assert.equal(s.who, none.who);
  assert.equal(r.text.includes('&lt;'), false);
});

test('overview: each customer\'s notes (on, stopped, paused by the operator or by an answer, never for the operator) and the next one', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  const NOW = Date.now();
  ada(env, { created_at: NOW - 10 * MIN });
  ben(env, { created_at: NOW - 10 * MIN });
  addAccount(env, { id: 'acct-cy', github_login: 'cy-example', email: 'cy@example.com', created_at: NOW - 10 * MIN });
  addAccount(env, { id: 'acct-di', github_login: 'di-example', email: 'di@example.com', created_at: NOW - 10 * DAY });
  await customerAuto(env, { account_id: 'acct-ben', stop: true }, { now: NOW - MIN });
  await customerAuto(env, { account_id: 'acct-cy', pause_days: 3 }, { now: NOW });
  line(db, 'acct-di', 'replied', NOW - DAY, { text: 'ok' });
  const { body } = await overview(env);
  const c = (id) => body.customers.find(x => x.id === id);
  assert.deepEqual(c('acct-ada').auto, { state: 'on' });
  assert.deepEqual(c('acct-ada').next_note, { key: 'hello', label: 'Hello', site_id: null, at: NOW - 10 * MIN + HOUR });
  assert.deepEqual(c('acct-ben').auto, { state: 'stopped', by: 'operator', at: NOW - MIN });
  assert.equal(c('acct-ben').next_note, null);
  assert.deepEqual(c('acct-cy').auto, { state: 'paused', until: NOW + 3 * DAY, by: 'operator' });
  assert.ok(c('acct-cy').next_note === null || c('acct-cy').next_note.at >= NOW + 3 * DAY, 'nothing comes before the pause ends');
  assert.deepEqual(c('acct-di').auto, { state: 'paused', until: NOW - DAY + 7 * DAY, by: 'answer' });
  assert.equal(c('acct-op').auto.never, 'operator');
  assert.equal(c('acct-op').next_note, null);
});

test('overview: "write to these people" drops exactly the lines an automatic note that is on covers, keeps the rest; with AUTO_NOTES off it is whole and nothing is added', { skip: d1Skip }, async () => {
  const { env } = await world();
  const NOW = Date.now();
  ada(env, { created_at: NOW - DAY });   // signed up yesterday, never written to: "say hello"
  ben(env, { created_at: NOW - 60 * DAY, last_seen: NOW - HOUR });
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', status: 'past_due', stripe_subscription_id: 'sub_ben', access_until: NOW + 3 * DAY, created_at: NOW - 50 * DAY, kept: 1, last_publish: NOW - DAY });
  const kinds = async () => (await overview(env)).body.needs_you.map(n => `${n.kind}:${n.account_id}`);
  let k = await kinds();
  assert.equal(k.includes('say_hello:acct-ada'), false, 'the Hello note covers it');
  assert.ok(k.includes('payment_failed:acct-ben'), 'no note covers a failed payment');
  await saveNoteSetting(env, 'hello', { on: false }, { now: NOW });
  k = await kinds();
  assert.ok(k.includes('say_hello:acct-ada'), 'Hello is off: the operator says hello');
  assert.ok(k.includes('payment_failed:acct-ben'));
  await saveNoteSetting(env, 'hello', { on: true }, { now: NOW });
  env.AUTO_NOTES = 'off';
  const r = await overview(env);
  assert.ok(r.body.needs_you.some(n => n.kind === 'say_hello' && n.account_id === 'acct-ada'));
  for (const f of ['replies_waiting', 'kiln_sent', 'auto_notes_not_read']) assert.equal(f in r.body, false, f);
  for (const c of r.body.customers) assert.equal('auto' in c || 'next_note' in c, false, c.id);
});

// ─── The notes page, saving, the preview ────────────────────────────────────

test('GET /admin/cloud/notes: every note in order with its keys, Kiln\'s words, and the counts from what was sent', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  const NOW = Date.now();
  ada(env, { created_at: NOW - 6 * DAY }); ben(env, { created_at: NOW - 6 * DAY });
  wrote(db, 'acct-ada', 'hello', NOW - 5 * DAY);
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: NOW - 4 * DAY });
  line(db, 'acct-ada', 'replied', NOW - 4 * DAY, { text: 'done' });
  wrote(db, 'acct-ben', 'hello', NOW - 3 * DAY);
  addAccount(env, { id: 'acct-cy', github_login: 'cy-example', email: 'cy@example.com', created_at: NOW - 21 * DAY });
  wrote(db, 'acct-cy', 'hello', NOW - 20 * DAY);   // nothing after, ever
  const r = await ask(env, 'GET', '/admin/cloud/notes');
  assert.equal(r.status, 200);
  assert.equal(r.body.auto_notes, 'on');
  assert.deepEqual(r.body.places, ['{hi}', '{site}', '{dashboard}', '{operator}']);
  assert.equal(r.body.next_within_days, 7);
  assert.deepEqual(r.body.notes.map(n => n.key), AUTO_KEYS);
  for (const n of r.body.notes) assert.deepEqual(Object.keys(n), ['key', 'label', 'when', 'about_site', 'mode', 'on', 'kiln', 'raw', 'own', 'counts', 'next_thing', 'next_words'], n.key);
  const by = Object.fromEntries(r.body.notes.map(n => [n.key, n]));
  assert.deepEqual(by.hello.counts, { sent: 3, answered: 1, next: 1 });
  assert.deepEqual(by.try_one_change.counts, { sent: 0, answered: 0, next: 0 });
  assert.equal(by.hello.next_thing, 'added_site');
  assert.match(by.hello.when, /\.$/);
  assert.equal(by.come_back.kiln, null, 'come_back cannot go until the operator writes its words');
  assert.equal(by.come_back.on, false);
  assert.ok(by.hello.kiln.subject && by.hello.kiln.text && !/notes\/stop/.test(by.hello.kiln.text), 'Kiln\'s words, without the footer');
  assert.equal(by.hello.own, null);
});

test('POST /admin/cloud/notes/save: on and off, the operator\'s words used by the next scheduled send, reset; too long, an unknown {place} and an HTML tag each refused with its sentence', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await only(env, 'hello');
  const save = (body) => ask(env, 'POST', '/admin/cloud/notes/save', { body });
  let r = await save({ key: 'hello', on: false });
  assert.deepEqual([r.status, r.body], [200, { ok: true, note: { key: 'hello', label: 'Hello', mode: 'off', on: false, own: null } }]);
  r = await save({ key: 'hello', on: true, subject: 'A hello in my words', text: '{hi}\n\nMy own words, "quoted" & plain.' });
  assert.deepEqual(r.body.note, { key: 'hello', label: 'Hello', mode: 'auto', on: true, own: { subject: 'A hello in my words', text: '{hi}\n\nMy own words, "quoted" & plain.' } });
  // Refused, each with its sentence, and nothing changes.
  const before = JSON.stringify(await noteSettings(env));
  for (const [body, code, says] of [
    [{ key: 'hello', subject: 'S', text: 'x'.repeat(2001) }, 'too_long', null],
    [{ key: 'hello', subject: 's'.repeat(201), text: 'Fine.' }, 'too_long', null],
    [{ key: 'hello', subject: 'S', text: 'Hi {foo}' }, 'bad_place', 'Kiln cannot fill {foo}: a note can name only {hi}, {site}, {dashboard}, {operator}.'],
    [{ key: 'hello', subject: 'S', text: 'Hi <b>there</b>' }, 'not_plain', null],
    [{ key: 'hello', subject: 'S', text: '<script>alert(1)</script>' }, 'not_plain', null],
    [{ key: 'nope', on: true }, 'bad_key', null],
  ]) {
    r = await save(body);
    assert.equal(r.status, 400, code);
    assert.equal(r.body.code, code);
    assert.ok(typeof r.body.error === 'string' && r.body.error.length > 10 && !/[<>]/.test(r.body.error.replace(/\{\w+\}/g, '')), `${code}: a sentence`);
    if (says) assert.equal(r.body.error, says);
  }
  assert.equal(JSON.stringify(await noteSettings(env)), before);
  // The next scheduled send uses the operator's words.
  ada(env, { created_at: T0 - HOUR });
  await run(env, T0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'A hello in my words');
  assert.match(sent[0].text, /^Hi Ada!\n\nMy own words, "quoted" & plain\.\n\n/);
  const token = (await db.prepare('SELECT notes_token FROM accounts WHERE id = ?').bind('acct-ada').first()).notes_token;
  assert.ok(sent[0].text.includes(`https://kiln.example/notes/stop?t=${token}`));
  // reset: Kiln's words back.
  r = await save({ key: 'hello', reset: true });
  assert.deepEqual(r.body.note, { key: 'hello', label: 'Hello', mode: 'auto', on: true, own: null });
  assert.equal((await save({ key: 'hello', reset: true, subject: 'x', text: 'y' })).status, 400);
});

test('POST /admin/cloud/notes/preview: for a real account and for the sample person; sends nothing and keeps nothing', { skip: d1Skip }, async () => {
  const { env, kv, sent, alerts } = await world();
  ben(env);
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', name: 'Rowing Club', status: 'trialing', created_at: T0 - 2 * DAY, firstpass_at: T0 - DAY });
  const before = snapshot(env, kv);
  const preview = (body) => ask(env, 'POST', '/admin/cloud/notes/preview', { body });
  let r = await preview({ key: 'hello' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.key, r.body.sample, r.body.can_send], ['hello', true, true]);
  assert.match(r.body.text, /Ada/);
  assert.ok(r.body.text.endsWith('https://kiln.example/notes/stop?t=…') || r.body.text.includes('https://kiln.example/notes/stop?t=…'), 'the footer with a sample stop link');
  r = await preview({ key: 'try_one_change', account_id: 'acct-ben' });
  assert.deepEqual([r.status, r.body.sample, r.body.account_id, r.body.address, r.body.can_send], [200, false, 'acct-ben', true, true]);
  assert.match(r.body.text, /Ben/);
  assert.equal(/Ada/.test(r.body.text), false, 'that person\'s facts, not the sample\'s');
  r = await preview({ key: 'try_one_change', account_id: 'acct-ben', subject: 'Mine', text: '{hi}\n\nTry {site} today.' });
  assert.equal(r.body.subject, 'Mine');
  assert.match(r.body.text, /^Hi Ben!\n\nTry Rowing Club today\./);
  r = await preview({ key: 'hello', subject: 'S', text: 'Hi {foo}' });
  assert.deepEqual([r.status, r.body.code], [400, 'bad_place']);
  r = await preview({ key: 'hello', account_id: 'acct-nobody' });
  assert.deepEqual([r.status, r.body.code], [404, 'no_account']);
  assert.deepEqual([sent.length, alerts.length], [0, 0], 'nothing is sent');
  assert.equal(snapshot(env, kv), before, 'nothing is written');
});

// ─── Pause, resume, stop ────────────────────────────────────────────────────

test('customer/auto: the operator\'s pause holds the next run; Resume lets it go', { skip: d1Skip }, async () => {
  const { env, sent } = await world();
  await only(env, 'hello');
  ada(env, { created_at: T0 - HOUR });
  const r = await customerAuto(env, { account_id: 'acct-ada', pause_days: 1 }, { now: T0 - 30 * MIN });
  assert.deepEqual(r, { ok: true, account_id: 'acct-ada', auto: { state: 'paused', until: T0 - 30 * MIN + DAY, by: 'operator' } });
  await run(env, T0);
  assert.equal(sent.length, 0, 'paused');
  assert.deepEqual((await customerAuto(env, { account_id: 'acct-ada', resume: true }, { now: T0 + MIN })).auto, { state: 'on' });
  await run(env, T0 + 2 * MIN);
  assert.deepEqual(sent.map(m => m.to), ['ada@example.com']);
});

test('customer/auto: the operator\'s stop holds every run; Resume turns the notes back on', { skip: d1Skip }, async () => {
  const { env, sent } = await world();
  await only(env, 'hello');
  ada(env, { created_at: T0 - HOUR });
  assert.deepEqual((await customerAuto(env, { account_id: 'acct-ada', stop: true }, { now: T0 - 30 * MIN })).auto, { state: 'stopped', by: 'operator', at: T0 - 30 * MIN });
  await run(env, T0);
  assert.equal(sent.length, 0, 'stopped');
  assert.deepEqual((await customerAuto(env, { account_id: 'acct-ada', resume: true }, { now: T0 + MIN })).auto, { state: 'on' });
  await run(env, T0 + 2 * MIN);
  assert.equal(sent.length, 1);
});

test('customer/auto: Resume lifts the 7-day pause after an answer, because the operator pressed it on purpose', { skip: d1Skip }, async () => {
  const { env, sent } = await world();
  await only(env, 'try_one_change');
  ada(env, { created_at: T0 - 3 * DAY });
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 2 * DAY, firstpass_at: T0 - DAY });
  line(env.kiln_cloud, 'acct-ada', 'replied', T0 - 2.5 * DAY, { text: 'Looking now.' });
  await run(env, T0);
  assert.equal(sent.length, 0, 'their answer pauses the notes');
  const r = await customerAuto(env, { account_id: 'acct-ada', resume: true }, { now: T0 + MIN });
  assert.deepEqual(r.auto, { state: 'on' });
  await run(env, T0 + 2 * MIN);
  assert.equal(sent.length, 1, 'Resume lifted it');
  // A new answer after the Resume pauses again.
  line(env.kiln_cloud, 'acct-ada', 'replied', T0 + 3 * MIN, { text: 'Thanks' });
  assert.deepEqual((await customerAuto(env, { account_id: 'acct-ada', pause_days: 1 }, { now: T0 + 4 * MIN })).auto.state, 'paused');
});

test('customer/auto: a stop the person pressed (the one-press unsubscribe too) is never lifted by Resume', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await only(env, 'hello');
  ada(env, { created_at: T0 - HOUR });
  const token = 'Ab3_' + 'x'.repeat(28);
  db.exec('UPDATE accounts SET notes_token = ? WHERE id = ?', token, 'acct-ada');
  // A mail program's own button: List-Unsubscribe=One-Click posted to the link in the header.
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example/notes/stop?t=${token}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }), env));
  assert.equal(res.status, 200);
  const row = () => db.prepare('SELECT notes_stopped_at, notes_stopped_by, notes_paused_until, notes_resumed_at FROM accounts WHERE id = ?').bind('acct-ada').first();
  const stopped = await row();
  assert.equal(stopped.notes_stopped_by, 'person');
  await assert.rejects(customerAuto(env, { account_id: 'acct-ada', resume: true }, { now: T0 }), (e) => e.code === 'stopped_by_person' && e.status === 409 && /themselves/.test(e.message));
  const r = await ask(env, 'POST', '/admin/cloud/customer/auto', { body: { account_id: 'acct-ada', resume: true } });
  assert.deepEqual([r.status, r.body.code], [409, 'stopped_by_person']);
  assert.deepEqual(await row(), stopped, 'nothing changed');
  await run(env, T0);
  assert.equal(sent.length, 0);
  // A wrong token in the link stops nothing.
  const bad = await quiet(() => worker.fetch(new Request(`https://worker.example/notes/stop?t=${'z'.repeat(32)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }), env));
  assert.equal(bad.status, 404);
});

test('customer/auto: exactly one of pause_days (1 to 90, whole), resume or stop; an unknown account is 404; the card says what the operator did', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  ada(env);
  for (const [body, code, status] of [
    [{ account_id: 'acct-ada', pause_days: 0 }, 'bad_days', 400], [{ account_id: 'acct-ada', pause_days: 91 }, 'bad_days', 400], [{ account_id: 'acct-ada', pause_days: 1.5 }, 'bad_days', 400],
    [{ account_id: 'acct-ada', pause_days: 2, stop: true }, 'bad_request', 400], [{ account_id: 'acct-ada' }, 'bad_request', 400], [{ account_id: 'acct-ada', resume: 'yes' }, 'bad_request', 400],
    [{ account_id: 'acct-nobody', stop: true }, 'no_account', 404],
  ]) {
    const r = await ask(env, 'POST', '/admin/cloud/customer/auto', { body });
    assert.deepEqual([r.status, r.body.code], [status, code], JSON.stringify(body));
  }
  const r = await ask(env, 'POST', '/admin/cloud/customer/auto', { body: { account_id: 'acct-ada', pause_days: 90 } });
  assert.deepEqual([r.status, r.body.auto.state, r.body.auto.by], [200, 'paused', 'operator']);
  const lines = (await db.prepare('SELECT kind, "by", text FROM customer_log WHERE account_id = ?').bind('acct-ada').all()).results;
  assert.deepEqual(lines.map(l => ({ ...l })), [{ kind: 'note', by: 'operator', text: 'Paused Kiln\'s automatic notes for 90 days' }]);
});

// ─── The gate ───────────────────────────────────────────────────────────────

test('all four routes: refused to the signed out, a customer, a Google or email session with the operator\'s GitHub id, and an unknown session; nothing changes', { skip: d1Skip }, async () => {
  const { env, kv, sent } = await world();
  ada(env);
  line(env.kiln_cloud, 'acct-ada', 'replied', T0, { text: 'private words' });
  const before = snapshot(env, kv);
  for (const [method, path, body] of [
    ['GET', '/admin/cloud/notes'], ['POST', '/admin/cloud/notes/save', { key: 'hello', on: false }],
    ['POST', '/admin/cloud/notes/preview', { key: 'hello', account_id: 'acct-ada' }], ['POST', '/admin/cloud/customer/auto', { account_id: 'acct-ada', stop: true }],
  ]) {
    for (const token of [null, 'cust', 'google', 'email', 'no-such-session']) {
      const r = await ask(env, method, path, { token, body });
      assert.equal(r.status, 403, `${path} as ${token}`);
      assert.deepEqual(r.body, { error: 'forbidden' }, `${path} as ${token}`);
      for (const t of ['ada', 'Lovelace', 'private words', 'acct-ada']) assert.equal(r.text.includes(t), false, `${path} as ${token} says ${t}`);
    }
  }
  assert.equal(sent.length, 0);
  assert.equal(snapshot(env, kv), before);
});

// ─── The morning mail ───────────────────────────────────────────────────────

const MON = Date.UTC(2026, 11, 7, 8, 30);   // Monday 8:30 in UTC: the summary's hour
/** Ada replied two hours ago to a note Kiln sent her yesterday; Ben's payment failed. */
function morningWorld(env, db, now) {
  ada(env, { created_at: now - 3 * DAY });
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', repo: 'ada/club', origin: 'https://club.example', status: 'trialing', created_at: now - 3 * DAY, firstpass_at: now - 2 * DAY });
  wrote(db, 'acct-ada', 'try_one_change', now - 20 * HOUR, 'site-ada');
  line(db, 'acct-ada', 'replied', now - 2 * HOUR, { text: `${HOSTILE}\u0007 thanks`, via: 'mail' });
  ben(env, { created_at: now - 60 * DAY, last_seen: now - HOUR });
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://row.example', status: 'past_due', stripe_subscription_id: 'sub_ben', access_until: now + 3 * DAY, created_at: now - 50 * DAY, kept: 1, last_publish: now - DAY });
}

test('morning mail: replies first, then what Kiln sent yesterday, then who to write to, and on Monday the week; only ever to the operator', { skip: d1Skip }, async () => {
  const { env, db, sent, alerts } = await world();
  morningWorld(env, db, MON);
  const r = await quiet(() => morningSummary(env, { now: MON }));
  assert.equal(r.sent, true);
  assert.deepEqual([r.replies, r.kiln_sent, r.week], [1, 1, true], 'the answer counts what it said');
  assert.deepEqual([alerts.length, sent.length], [1, 0]);
  assert.equal(alerts[0].to, OWNER);
  const raw = String(alerts[0].raw);
  assert.deepEqual(raw.split('\r\n\r\n')[0].split('\r\n').filter(h => /^(to|cc|bcc):/i.test(h)), [`To: <${OWNER}>`]);
  assert.match(subjectOf(raw), /^Kiln: your week/);
  const body = bodyOf(raw);
  const at = (s) => { const i = body.indexOf(s); assert.ok(i >= 0, `the mail says ${s}`); return i; };
  const a = at('Replies waiting for you (1):'), b = at('What Kiln sent yesterday (1):'), c = at('Write to these people today'), d = at('The last seven days:');
  assert.ok(a < b && b < c && c < d, 'in that order');
  assert.ok(body.includes(`${HOSTILE} thanks`), 'their words as text, the control character taken out');
  assert.match(body, /Try one change to /);
});

test('morning mail: a Tuesday has no week; nothing to say sends nothing', { skip: d1Skip }, async () => {
  const TUE = MON + DAY;
  const one = await world();
  morningWorld(one.env, one.db, TUE);
  await quiet(() => morningSummary(one.env, { now: TUE }));
  assert.equal(one.alerts.length, 1);
  assert.equal(bodyOf(one.alerts[0].raw).includes('The last seven days:'), false);
  assert.doesNotMatch(subjectOf(one.alerts[0].raw), /your week/);
  assert.match(subjectOf(one.alerts[0].raw), /^Kiln: 1 reply waiting|^Kiln: 1 replies waiting/);
  const none = await world();
  assert.deepEqual(await quiet(() => morningSummary(none.env, { now: MON })), { sent: false, why: 'nobody' });
  assert.deepEqual([none.alerts.length, none.sent.length], [0, 0]);
});

test('morning mail: with AUTO_NOTES off it is exactly the mail it was before: the write-to list only', { skip: d1Skip }, async () => {
  const { env, db, alerts } = await world({ on: false });
  morningWorld(env, db, MON);
  const r = await quiet(() => morningSummary(env, { now: MON }));
  assert.deepEqual(Object.keys(r), ['sent', 'people', 'lines']);
  assert.equal(alerts.length, 1);
  assert.match(subjectOf(alerts[0].raw), /^Kiln: \d+ (person|people) to write to today$/);
  const body = bodyOf(alerts[0].raw);
  for (const s of ['Replies waiting', 'What Kiln sent', 'The last seven days', 'Write to these people today']) assert.equal(body.includes(s), false, s);
});

// ─── Replies: the two relaxations ───────────────────────────────────────────

const authOf = ({ spf = 'fail', dkim = 'fail', dmarc = 'fail', mailfrom = 'ada@example.com', d = 'example.com' } = {}) => `Authentication-Results: mx.cloudflare.net; dkim=${dkim} header.d=${d} header.s=s1 header.b=abc; spf=${spf} smtp.mailfrom=${mailfrom}; dmarc=${dmarc} header.from=example.com`;
function rawMail({ auth, body = 'Thanks, I will publish today.', type = 'text/plain; charset="UTF-8"', id = '<a1@mail.example.com>' }) {
  return [auth, 'From: Ada Lovelace <ada@example.com>', 'To: Olive Example <hello@example.com>', 'Subject: Re: Try one change', 'Date: Mon, 7 Dec 2026 12:00:00 +0000', `Message-ID: ${id}`, 'MIME-Version: 1.0', `Content-Type: ${type}`, 'Content-Transfer-Encoding: 7bit', '', body].join(CRLF);
}
function message(raw) {
  const bytes = new TextEncoder().encode(raw);
  const m = { from: 'ada@example.com', to: 'hello@example.com', rawSize: bytes.length, headers: new Headers(), forwarded: [], rejected: [] };
  Object.defineProperty(m, 'raw', { get() { return new Response(bytes).body; } });
  m.forward = async (rcpt) => { m.forwarded.push(rcpt); };
  m.setReject = (why) => { m.rejected.push(why); };
  m.reply = async () => {};
  return m;
}
const replies = async (db) => (await db.prepare("SELECT text FROM customer_log WHERE kind = 'replied' ORDER BY id").all()).results.map(r => r.text);

test('replies: SPF or DKIM alone for the sender\'s domain is kept and pauses the notes, but gives no days; SPF for another domain is not kept', { skip: d1Skip }, async () => {
  const NOW = Date.now();
  for (const [what, auth, kept] of [
    ['SPF alone', authOf({ spf: 'pass' }), true], ['DKIM alone', authOf({ dkim: 'pass' }), true],
    ['SPF for another domain', authOf({ spf: 'pass', mailfrom: 'x@other.example' }), false], ['DKIM for another domain', authOf({ dkim: 'pass', d: 'other.example' }), false],
  ]) {
    const { env, db } = await world();
    ada(env, { created_at: NOW - 3 * DAY });
    await quiet(() => emailIn(message(rawMail({ auth })), env, {}, { now: NOW - HOUR }));
    assert.deepEqual(await replies(db), kept ? ['Thanks, I will publish today.'] : [], what);
    if (kept) {
      const c = (await overview(env)).body.customers.find(x => x.id === 'acct-ada');
      assert.deepEqual(c.auto, { state: 'paused', until: NOW - HOUR + 7 * DAY, by: 'answer' }, `${what}: the reply pauses the notes`);
    }
  }
  // "More time" with SPF alone: the line is kept, no day is given (that still needs DMARC).
  const { env, db } = await world();
  ada(env, { created_at: NOW - 6 * DAY });
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: NOW - 6 * DAY, access_until: NOW + DAY });
  wrote(db, 'acct-ada', 'try_one_change', NOW - DAY, 'site-ada');
  await quiet(() => emailIn(message(rawMail({ auth: authOf({ spf: 'pass' }), body: 'More time, please!' })), env, {}, { now: NOW - HOUR }));
  assert.deepEqual(await replies(db), ['More time, please!']);
  assert.equal(Number((await db.prepare('SELECT access_until FROM sites WHERE id = ?').bind('site-ada').first()).access_until), NOW + DAY, 'no days given');
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wants_days'").first()).n, 0);
});

test('replies: a signature picture sent inline is passed over and the words kept; a real attachment is still not kept', { skip: d1Skip }, async () => {
  const B = 'b1';
  const multipart = (part) => ['--' + B, 'Content-Type: text/plain; charset="UTF-8"', '', 'Yes, the club page.', '--' + B, ...part, '', 'iVBORw0KGgo=', '--' + B + '--', ''].join(CRLF);
  const inline = ['Content-Type: image/png; name="image001.png"', 'Content-Disposition: inline; filename="image001.png"', 'Content-ID: <image001.png@01DA>', 'Content-Transfer-Encoding: base64'];
  const attached = ['Content-Type: image/png; name="photo.png"', 'Content-Disposition: attachment; filename="photo.png"', 'Content-Transfer-Encoding: base64'];
  for (const [what, part, want] of [['inline', inline, ['Yes, the club page.']], ['attachment', attached, []]]) {
    const { env, db } = await world();
    ada(env);
    await quiet(() => emailIn(message(rawMail({ auth: authOf({ spf: 'pass', dkim: 'pass', dmarc: 'pass' }), type: `multipart/related; boundary="${B}"`, body: multipart(part) })), env, {}, { now: T0 }));
    assert.deepEqual(await replies(db), want, what);
  }
});

// ─── The one-press unsubscribe header ───────────────────────────────────────

test('automatic notes carry List-Unsubscribe and List-Unsubscribe-Post naming the stop link; with no HTTPS link they carry neither', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await only(env, 'hello');
  ada(env, { created_at: T0 - HOUR });
  await run(env, T0);
  const token = (await db.prepare('SELECT notes_token FROM accounts WHERE id = ?').bind('acct-ada').first()).notes_token;
  assert.deepEqual(sent[0].headers, { 'List-Unsubscribe': `<https://kiln.example/notes/stop?t=${token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  assert.ok(sent[0].text.includes(`https://kiln.example/notes/stop?t=${token}`), 'the footer names the same link');
  // A link that is not HTTPS (Cloudflare refuses it in List-Unsubscribe): the footer alone.
  const plain = await world();
  await only(plain.env, 'hello');
  ada(plain.env, { created_at: T0 - HOUR });
  await quiet(() => runAutoNotes(plain.env, { now: T0, people: async () => ({ ...(await autoNotesPeople(plain.env, { now: T0 })), origin: 'http://kiln.example' }), invited: async () => false }));
  assert.equal(plain.sent.length, 1);
  assert.equal('headers' in plain.sent[0], false, 'Cloudflare refuses an http List-Unsubscribe link');
});

// ─── The by-hand delete ─────────────────────────────────────────────────────

test('the by-hand delete removes every row and mark the notes wrote for the account, the rest and week marks too, and nobody else\'s', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  await only(env, 'hello');
  ada(env, { created_at: T0 - HOUR }); ben(env, { created_at: T0 - HOUR });
  await run(env, T0);
  await customerAuto(env, { account_id: 'acct-ada', pause_days: 2 }, { now: T0 + MIN });
  line(db, 'acct-ada', 'replied', T0 + 2 * MIN, { text: 'ok' });
  const cols = db.db.prepare('PRAGMA table_info(gates)').all().map(c => c.name);
  const copy = cols.map(c => (c === 'key' ? "'autofail:' || key" : c)).join(', ');
  db.db.prepare(`INSERT INTO gates (${cols.join(', ')}) SELECT ${copy} FROM gates WHERE key = 'auto:hello:acct-ada:-'`).run();
  const marks = () => db.db.prepare('SELECT key FROM gates ORDER BY key').all().map(r => r.key);
  for (const k of ['auto:hello:acct-ada:-', 'autofail:auto:hello:acct-ada:-', 'autorest:acct-ada', 'autoweek:acct-ada', 'autorest:acct-ben', 'autoweek:acct-ben']) assert.ok(marks().includes(k), k);
  const pre = RUNBOOK_HTML.match(/--command "([^"]*DELETE FROM gates[^"]*)"/);
  assert.ok(pre, 'the runbook has the delete command');
  db.db.exec(pre[1].replace(/ACCOUNT_ID/g, 'acct-ada'));
  assert.deepEqual(marks().filter(k => k.includes('acct-ada')), []);
  assert.deepEqual(marks().filter(k => k.includes('acct-ben')), ['auto:hello:acct-ben:-', 'autorest:acct-ben', 'autoweek:acct-ben']);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM customer_log WHERE account_id = 'acct-ada'").get().n, 0);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE id = 'acct-ada'").get().n, 0, 'the token, stop, pause and Resume columns go with the row');
  assert.ok(db.db.prepare("SELECT COUNT(*) AS n FROM customer_log WHERE account_id = 'acct-ben'").get().n > 0);
});

// ─── The security read's findings ───────────────────────────────────────────

test('L2: the stop link is kept nowhere but the mail: the card line and customers.csv say "(stop link)", never the token', { skip: d1Skip }, async () => {
  const { env, sent, db } = await world();
  await only(env, 'hello');
  ada(env, { created_at: T0 - HOUR });
  await run(env, T0);
  assert.equal(sent.length, 1);
  const tok = (await db.prepare("SELECT notes_token FROM accounts WHERE id = 'acct-ada'").first()).notes_token;
  assert.match(tok, /^[A-Za-z0-9_-]{32}$/);
  assert.ok(sent[0].text.includes(`/notes/stop?t=${tok}`), 'the mail carries the link');
  const card = (await db.prepare("SELECT text FROM customer_log WHERE kind = 'wrote' AND account_id = 'acct-ada'").first()).text;
  assert.ok(card.endsWith(`${STOP_LINK_SAID}\n${POSTAL}`), 'the stop line says (stop link), then the postal line ends the card');
  assert.ok(!card.includes(tok));
  const csv = await ask(env, 'GET', '/admin/cloud/customers.csv');
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes(STOP_LINK_SAID), 'the note is in the file');
  assert.ok(!csv.text.includes(tok), 'the token is not');
});

test('L3: a person\'s own press after the operator\'s stop is recorded as theirs, and Resume then refuses', { skip: d1Skip }, async () => {
  const { env, db } = await world();
  ada(env);
  const tok = 'Ab_-'.repeat(8);
  db.exec("UPDATE accounts SET notes_token = ? WHERE id = 'acct-ada'", tok);
  await customerAuto(env, { account_id: 'acct-ada', stop: true }, { now: T0 });
  assert.equal((await db.prepare("SELECT notes_stopped_by AS b FROM accounts WHERE id = 'acct-ada'").first()).b, 'operator');
  const res = await stopNotes(new Request('https://worker.example/notes/stop', { method: 'POST', body: new URLSearchParams({ t: tok }) }), env, { now: T0 + MIN });
  assert.equal(res.status, 200);
  assert.equal((await db.prepare("SELECT notes_stopped_by AS b FROM accounts WHERE id = 'acct-ada'").first()).b, 'person');
  await assert.rejects(customerAuto(env, { account_id: 'acct-ada', resume: true }, { now: T0 + 2 * MIN }), (e) => e.code === 'stopped_by_person');
});
