// The notes, next: Kiln's words as a template (`raw`), the words without the
// footer (`body`), one pause for every automatic note, and four small things
// (blank letters in names, the mail log's paging, a waiting next note, the
// paid-up day). Every clock is given, but for the routes, which read the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addAccount, d1Skip } from './d1-fake.js';
import { MOVE_NOTES, SERVICE_NOTES, runAutoNotes, saveNoteSetting, previewNote, rawNote, sendAsked, wordsFor, AUTO_KEYS, FOOTER } from '../worker/auto-notes.js';
import { previewOf } from '../worker/auto-notes-admin.js';
import { answering, addLine } from '../worker/customer-card.js';
import { autoNotesPeople } from '../worker/cloud.js';
import { morningSummary } from '../worker/owner-alerts.js';
import { plainName, draftFor, noteFacts } from '../worker/operator-write.js';
import { POSTAL } from '../worker/mail.js';

const HOUR = 3600e3, DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 12, 0);   // a Monday, 12:00 in UTC: inside the hours
const OP = 'op-token', OWNER = 'owner@example.com', TOKEN = 'B'.repeat(32);
const quiet = (fn) => withFetch(async () => undefined, fn);

async function world({ mode = 'on' } = {}) {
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
  await run(env, T0 - 60 * DAY);   // the switch-on day, long before anybody here signed up
  return { env, kv, sent, owner, db: env.kiln_cloud };
}
const run = (env, now) => quiet(() => runAutoNotes(env, { now, people: () => autoNotesPeople(env, { now }), invited: async () => false }));
const person = (env, id, name, created_at) => { addAccount(env, { id, github_login: id, email: `${id}@example.com`, name, created_at }); env.kiln_cloud.exec(`UPDATE accounts SET notes_token = ? WHERE id = '${id}'`, (id + TOKEN).slice(0, 32)); };
async function ask(env, method, path, { token = OP, body } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env));
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text };
}
const marks = (db) => db.row("SELECT COUNT(*) AS n FROM gates WHERE key GLOB 'auto*'").n;

// ─── 1. raw ─────────────────────────────────────────────────────────────────

test('raw: Kiln\'s words as a template; saved unchanged it passes the save\'s checks and reads exactly as Kiln\'s words for the sample person', { skip: d1Skip }, async () => {
  const { env } = await world();
  const page = await ask(env, 'GET', '/admin/cloud/notes');
  assert.equal(page.status, 200);
  const raws = Object.fromEntries(page.body.notes.map(n => [n.key, n.raw]));
  assert.deepEqual(Object.keys(raws), AUTO_KEYS);
  // The notes about a move (S3b) name the host, the repository and the days, which a template cannot carry: no raw, as come_back.
  // So does the sign-in notice, whose words carry what changed and when.
  assert.deepEqual(AUTO_KEYS.filter(k => raws[k] === null), ['come_back', ...MOVE_NOTES, ...SERVICE_NOTES]);
  for (const key of AUTO_KEYS.filter(k => raws[k])) {
    const raw = raws[key];
    assert.deepEqual(raw, rawNote(key), key);
    assert.match(raw.text, /^\{hi\}[!,]?/, key);
    assert.match(raw.text, /\n\n\{operator\}\nKiln$/, `${key}: signed`);
    assert.doesNotMatch(raw.subject + raw.text, /Ada|Olive|example|Stop these emails|Wilder Idea|\[/, key);
    const before = page.body.notes.find(n => n.key === key).kiln;
    const saved = await ask(env, 'POST', '/admin/cloud/notes/save', { body: { key, subject: raw.subject, text: raw.text } });
    assert.equal(saved.status, 200, `${key}: ${saved.text}`);
    assert.deepEqual(saved.body.note.own, raw, key);
    const p = await ask(env, 'POST', '/admin/cloud/notes/preview', { body: { key } });
    // more_days_given: Kiln's words name the day when it is known, a template cannot, so its raw is the case with no day.
    if (key === 'more_days_given') {
      const noDay = { first: 'Ada', site_label: 'ada.example.com', dashboard: 'https://app.kilncms.com', editors: 'few' };
      assert.deepEqual(previewNote(env, key, raw, noDay), previewNote(env, key, null, noDay), key);
    } else {
      assert.deepEqual({ subject: p.body.subject, text: p.body.body }, before, key);
    }
    await ask(env, 'POST', '/admin/cloud/notes/save', { body: { key, reset: true } });
  }
  assert.match(raws.no_site_last.text, /^\{hi\},\n/);
  assert.match(raws.hello.text, /This is \{operator\}, the founder of Kiln/);
});

// ─── 2. body ────────────────────────────────────────────────────────────────

test('preview body: text is body and the footer; sending body as the words puts out the same mail as sending nothing', { skip: d1Skip }, async () => {
  const { env } = await world();
  const sample = await ask(env, 'POST', '/admin/cloud/notes/preview', { body: { key: 'hello' } });
  assert.equal(sample.body.text, `${sample.body.body}\n\n${FOOTER} https://kiln.example/notes/stop?t=…\n${POSTAL}`);
  assert.ok(sample.body.text.endsWith(`https://kiln.example/notes/stop?t=…\n${POSTAL}`));
  assert.doesNotMatch(sample.body.body, /Stop these emails|Wilder Idea/);
  const mails = [];
  for (const words of [false, true]) {
    const w = await world();
    for (const k of AUTO_KEYS) await saveNoteSetting(w.env, k, { mode: k === 'hello' ? 'ask' : 'off' }, { now: 1 });
    person(w.env, 'acct-ben', 'Ben Example', T0 - 2 * HOUR);
    const p = await previewOf(w.env, { key: 'hello', account_id: 'acct-ben' }, { dashboard: 'https://app.example' });
    assert.equal(p.text, `${p.body}\n\n${FOOTER} https://kiln.example/notes/stop?t=…\n${POSTAL}`);
    assert.doesNotMatch(p.body, /Stop these emails|Wilder Idea/);
    const body = { key: 'hello', account_id: 'acct-ben', send_id: 'press-000000000001', ...(words ? { subject: p.subject, text: p.body } : {}) };
    const r = await quiet(() => answering(() => sendAsked(w.env, body, { now: T0, people: () => autoNotesPeople(w.env, { now: T0 }), origin: 'https://kiln.example', invited: async () => false, dashboard: 'https://app.example' })));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(w.sent.length, 1);
    mails.push(w.sent[0]);
  }
  assert.deepEqual(mails[1], mails[0]);
});

// ─── 3. One pause ───────────────────────────────────────────────────────────

test('pause-all: a run with three people due sends nothing and takes no mark; Resume sends them on the next run; GET notes, the overview and the 8:00 mail say so', { skip: d1Skip }, async () => {
  const { env, db, sent, owner } = await world();
  for (const id of ['acct-a', 'acct-b', 'acct-c']) person(env, id, `${id.slice(5).toUpperCase()} Person`, T0 - 2 * HOUR);
  let r = await ask(env, 'POST', '/admin/cloud/notes/pause-all', { body: { paused: true } });
  assert.equal(r.status, 200);
  assert.equal(r.body.paused, true);
  assert.ok(r.body.paused_at > 0);
  const at = r.body.paused_at;
  r = await ask(env, 'POST', '/admin/cloud/notes/pause-all', { body: { paused: true } });
  assert.equal(r.body.paused_at, at, 'pausing again keeps the first moment');
  const out = await run(env, T0);
  assert.equal(out.reason, 'paused');
  assert.equal(sent.length, 0);
  assert.equal(marks(db), 0, 'no once mark, rest or cap taken');
  assert.equal(db.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'note'").n, 0, 'no line per person');
  const page = await ask(env, 'GET', '/admin/cloud/notes');
  assert.deepEqual([page.body.paused, page.body.paused_at], [true, at]);
  assert.equal((await ask(env, 'GET', '/admin/cloud/overview')).body.notes_paused, true);
  r = await ask(env, 'POST', '/admin/cloud/notes/pause-all', { body: { paused: false } });
  assert.deepEqual(r.body, { ok: true, paused: false, paused_at: null });
  assert.equal((await ask(env, 'GET', '/admin/cloud/overview')).body.notes_paused, undefined);
  await run(env, T0 + 5 * 60e3);
  assert.deepEqual(sent.map(m => m.to).sort(), ['acct-a@example.com', 'acct-b@example.com', 'acct-c@example.com']);
  // The next morning, paused again: the 8:00 mail says so on its first line.
  await ask(env, 'POST', '/admin/cloud/notes/pause-all', { body: { paused: true } });
  const m = await quiet(() => morningSummary(env, { now: Date.UTC(2026, 11, 8, 8, 5) }));
  assert.equal(m.sent, true, JSON.stringify(m));
  const last = owner.at(-1), said = typeof last.raw === 'string' ? last.raw : String(last.text ?? '');
  assert.match(said, /\r?\n\r?\nNotes are paused\.\r?\n/, 'the first line of the mail');
});

test('pause-all: refused for signed out, a customer, and Google or email sessions with the operator\'s GitHub id; a bad body; 503 not_ready without the table, which reads as not paused', { skip: d1Skip }, async () => {
  const { env, db, sent } = await world();
  for (const token of [null, 'cust', 'google', 'email', 'nobody']) {
    const r = await ask(env, 'POST', '/admin/cloud/notes/pause-all', { token, body: { paused: true } });
    assert.equal(r.status, 403, String(token));
    assert.deepEqual(r.body, { error: 'forbidden' }, String(token));
  }
  assert.equal(db.row('SELECT COUNT(*) AS n FROM auto_notes_paused').n, 0);
  for (const body of [{}, { paused: 'yes' }, { paused: 1 }, []]) {
    const r = await ask(env, 'POST', '/admin/cloud/notes/pause-all', { body });
    assert.deepEqual([r.status, r.body.code], [400, 'bad_request'], JSON.stringify(body));
  }
  db.exec('DROP TABLE auto_notes_paused');
  const r = await ask(env, 'POST', '/admin/cloud/notes/pause-all', { body: { paused: true } });
  assert.deepEqual([r.status, r.body.code], [503, 'not_ready']);
  const page = await ask(env, 'GET', '/admin/cloud/notes');
  assert.deepEqual([page.status, page.body.paused, page.body.paused_at], [200, false, null]);
  person(env, 'acct-a', 'Ann Person', T0 - 2 * HOUR);
  await run(env, T0);
  assert.equal(sent.length, 1, 'not paused: the note goes');
});

test('pause-all pressed while a run is sending: the run stops before its next send; the notes not sent keep their once marks free and go after Resume', { skip: d1Skip }, async () => {
  const { env, db, sent } = await world();
  for (const id of ['acct-a', 'acct-b', 'acct-c']) person(env, id, `${id.slice(5).toUpperCase()} Person`, T0 - 2 * HOUR);
  const send = env.NOTIFY.send;
  env.NOTIFY.send = async (m) => { await send(m); if (sent.length === 1) db.exec('INSERT OR IGNORE INTO auto_notes_paused (id, at) VALUES (1, 1)'); };
  const out = await run(env, T0);
  assert.equal(sent.length, 1, 'one mail, then the pause');
  assert.deepEqual([out.sent, out.reason], [1, 'paused']);
  const once = db.db.prepare("SELECT key FROM gates WHERE key GLOB 'auto:*'").all().map(g => g.key);
  assert.equal(once.length, 1, 'only the note that went is marked');
  const first = sent[0].to.split('@')[0];
  assert.ok(once[0].includes(`:${first}:`), once[0]);
  db.exec('DELETE FROM auto_notes_paused');
  await run(env, T0 + 5 * 60e3);
  assert.deepEqual(sent.map(m => m.to).sort(), ['acct-a@example.com', 'acct-b@example.com', 'acct-c@example.com']);
});

test('the operator\'s own words are filled in one pass: a first name that is the text of a place comes back as plain text', () => {
  const facts = (first) => ({ first, site_label: 'their.site', dashboard: 'https://app.example', operator: 'Olive', operator_name: 'Olive Example' });
  const own = { subject: 'A question', text: '{hi}, a question about {site}.\n\n{operator}\nKiln' };
  const plain = { subject: 'Hello', text: '{hi} This is {operator}. Your dashboard: {dashboard}' };
  for (const name of ['{operator}', '{dashboard}', '{site}', '{hi}']) {
    assert.equal(wordsFor('no_site_last', facts(name), own).text, `Hi ${name}, a question about their.site.\n\nOlive Example\nKiln`, name);
    assert.equal(wordsFor('hello', facts(name), plain).text, `Hi ${name}! This is Olive. Your dashboard: https://app.example`, name);
  }
  assert.equal(wordsFor('no_site_last', facts(null), own).text, 'Hi there, a question about their.site.\n\nOlive Example\nKiln');
  assert.equal(wordsFor('no_site_last', facts('Ada'), { subject: 'A', text: 'P.S. {operator} here\n{operator}' }).text, 'P.S. Olive here\nOlive Example');
});

// ─── 4. Small things ────────────────────────────────────────────────────────

test('plainName drops the blank letters U+2800 and U+3164', () => {
  assert.equal(plainName('Ad\u2800a\u3164'), 'Ada');
  assert.equal(plainName('\u2800\u3164 \u3164'), '');
});

test('mail log: two lines with one `at` across a page edge are both shown, with next_before and next_before_id', { skip: d1Skip }, async () => {
  const { env } = await world();
  person(env, 'acct-ben', 'Ben Example', T0 - 10 * DAY);
  const at = Date.now() - HOUR;
  for (const k of ['hello', 'no_site', 'no_site_last']) await addLine(env, { account_id: 'acct-ben', kind: 'wrote', text: `S ${k}\n\nwords`, by: 'kiln', via: 'auto', send_key: `auto:${k}:acct-ben:-`, at });
  const one = await ask(env, 'GET', '/admin/cloud/mail?limit=2');
  assert.equal(one.body.mail.length, 2);
  assert.equal(one.body.next_before, at);
  assert.equal(one.body.next_before_id, one.body.mail[1].id);
  const two = await ask(env, 'GET', `/admin/cloud/mail?limit=2&before=${one.body.next_before}&before_id=${one.body.next_before_id}`);
  assert.equal(two.body.mail.length, 1);
  assert.deepEqual([two.body.next_before, two.body.next_before_id], [null, null]);
  assert.equal(new Set([...one.body.mail, ...two.body.mail].map(l => l.id)).size, 3, 'no line skipped');
  assert.equal((await ask(env, 'GET', `/admin/cloud/mail?before=${at}`)).body.mail.length, 0, 'before alone: older than that moment, as before');
  for (const q of ['before_id=5', `before=${at}&before_id=x`]) assert.deepEqual([(await ask(env, 'GET', `/admin/cloud/mail?${q}`)).status, (await ask(env, 'GET', `/admin/cloud/mail?${q}`)).body.code], [400, 'bad_before'], q);
});

test('next_note names a note that will wait for the operator, with waits: true', { skip: d1Skip }, async () => {
  for (const mode of ['ask', 'auto']) {
    const { env } = await world();
    for (const k of AUTO_KEYS) await saveNoteSetting(env, k, { mode: k === 'hello' ? mode : 'off' }, { now: 1 });
    person(env, 'acct-ben', 'Ben Example', Date.now() - 10 * 60e3);
    const c = (await ask(env, 'GET', '/admin/cloud/overview')).body.customers.find(x => x.id === 'acct-ben');
    assert.equal(c.next_note?.key, 'hello', mode);
    assert.equal(c.next_note.waits, mode === 'ask' ? true : undefined, mode);
  }
});

test('cancel_why for a cancel during the free days, before any charge: no charge was made, the day the free days end, and the closing for a trial', () => {
  const words = (f) => draftFor('cancel_why', { first: 'Ada', site_label: 'shop', operator: 'Olive', operator_name: 'Olive Example', auto: true, ...f }).text;
  const free = words({ free_cancel: true, free_until: 'Friday, December 11' }), paid = words({ paid_until: 'Friday, January 8' });
  assert.match(free, /I saw that you cancelled your Kiln subscription for shop\. No charge was made, and your site will keep working until your free days end on Friday, December 11\./);
  assert.match(free, /Thank you for trying Kiln!/);
  assert.doesNotMatch(free, /paid up|being a Kiln customer/);
  assert.match(paid, /Thank you for being a Kiln customer!/);
  assert.doesNotMatch(paid, /No charge was made|trying Kiln/);
  const rest = (t) => t.split('\n').filter((l) => !/cancelled your Kiln subscription|^Thank you for/.test(l)).join('\n');
  assert.equal(rest(free), rest(paid), 'everything else in the note is the same');
  // The facts: the same never-charged test the take-down uses (a subscription, no paid-until day, an end within the free days).
  const env = { OPERATOR_NAME: 'Olive Example' }, added = Date.UTC(2026, 11, 4, 15), D = 86400000, opts = { trialDays: 7, dashboard: 'https://app.example' };
  const site = { id: 's1', name: 'Shop', status: 'canceled', subscription_id: 'sub_1', paid_until: null, created_at: added, access_until: added + 7 * D };
  const who = { name: 'Ada Example', sites: [site] };
  const f = noteFacts(env, who, site, opts);
  assert.equal(f.free_cancel, true); assert.match(f.free_until, /December 11/); assert.equal(f.paid_until, null);
  assert.match(draftFor('cancel_why', { ...f, auto: true }).text, /No charge was made, and your site will keep working until your free days end on [A-Za-z]+, December 11\.[\s\S]*Thank you for trying Kiln!/);
  // A paid-until day on the row, a month-long end, or no subscription: the paid words, as before.
  for (const s of [{ ...site, paid_until: added + 7 * D }, { ...site, access_until: added + 37 * D }, { ...site, subscription_id: null }]) {
    const g = noteFacts(env, { ...who, sites: [s] }, s, opts);
    assert.equal(g.free_cancel, false); assert.equal(g.free_until, null); assert.ok(g.paid_until);
    assert.match(draftFor('cancel_why', { ...g, auto: true }).text, /You're paid up until [\s\S]*Thank you for being a Kiln customer!/);
  }
});

test('cancel_why says the paid-up day when the site has one, and the end of the billing period when it does not', () => {
  const words = (f) => draftFor('cancel_why', { first: 'Ada', site_label: 'shop', operator: 'Olive', operator_name: 'Olive Example', auto: true, ...f }).text;
  assert.match(words({ paid_until: 'Friday, January 8' }), /You're paid up until Friday, January 8, and everything will keep working until then\./);
  assert.match(words({}), /You're paid up until the end of your billing period, and everything/);
  const env = { OPERATOR_NAME: 'Olive Example' };
  const site = { id: 's1', name: 'Shop', status: 'canceled', access_until: Date.UTC(2027, 0, 8, 15), created_at: Date.UTC(2026, 10, 1) };
  const who = { name: 'Ada Example', sites: [site] };
  const f = noteFacts(env, who, site, { trialDays: 7, dashboard: 'https://app.example' });
  assert.match(f.paid_until, /January 8/);
  assert.equal(noteFacts(env, who, { ...site, status: 'active' }, { trialDays: 7, dashboard: 'https://app.example' }).paid_until, null);
  assert.equal(noteFacts(env, who, { ...site, access_until: null }, { trialDays: 7, dashboard: 'https://app.example' }).paid_until, null);
});

test('every day in a draft is the operator\'s day: the end of the free days, the day editing stops, and the last paid day', () => {
  const evening = Date.UTC(2026, 11, 12, 1, 30), D = 86400000, opts = { trialDays: 7, dashboard: 'https://app.example' };   // the evening of Friday, December 11 in Atlanta
  const base = { id: 's1', name: 'Shop', created_at: evening - 7 * D, access_until: evening };
  const facts = (site, env = {}) => noteFacts({ OPERATOR_NAME: 'Olive Example', ...env }, { name: 'Ada Example', sites: [site] }, site, opts);
  const free = { ...base, status: 'trialing', access_until: null };
  const freeCancel = { ...base, status: 'canceled', subscription_id: 'sub_1', paid_until: null };
  const paid = { ...freeCancel, created_at: evening - 90 * D, paid_until: evening };
  const late = { ...paid, status: 'past_due' };
  for (const [zone, day] of [[undefined, 'Friday, December 11'], ['Europe/London', 'Saturday, December 12']]) {
    const env = zone ? { OPERATOR_TIMEZONE: zone } : {};
    assert.equal(facts(free, env).day, day);
    assert.equal(facts(freeCancel, env).free_until, day);
    assert.equal(facts(paid, env).paid_until, day);
    assert.equal(facts(late, env).stops_day, day);
  }
});
