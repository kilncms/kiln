/**
 * The automatic notes (worker/auto-notes.js, migration 0030): each note of the
 * table at its moment and not a minute before, none once its condition
 * changed, and every rule: one in 48 hours, an answer pauses, stop, never to
 * some, the hours, once, the caps, the card line, the switches. Every run is
 * given its moment; nothing here waits for the clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeKV, withFetch } from './worker-harness.js';
import { fakeD1, cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';
import { MOVE_NOTES, SERVICE_NOTES, ASK_BY_DEFAULT, runAutoNotes, autoMoreDays, notesDue, saveNoteSetting, noteSettings, checkWords, previewNote, wordsFor, stopNotesPage, stopNotes, inHours, AUTO_NOTES, AUTO_KEYS, ONBOARDING, FOOTER } from '../worker/auto-notes.js';
import { autoNotesPeople } from '../worker/cloud.js';
import { askedMoreDays } from '../worker/asks.js';
import { draftFor, DRAFT_KINDS, firstName, noteFacts, plainName } from '../worker/operator-write.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';
import { POSTAL } from '../worker/mail.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 12, 0);   // a Monday, 12:00 in UTC: inside the hours
const quiet = (fn) => withFetch(async () => undefined, fn);
const AT = schemaFiles().findIndex(f => /0030_auto_notes\.sql$/.test(f));

/** A service with the notes on (or off), its sends kept in `sent`, and no account yet. The notes first ran 60 days before T0. */
async function world({ on = true, extra = {}, prime = true } = {}) {
  const sent = [], alerts = [];
  const env = cloudEnv(fakeKV(), {
    CUSTOMER_CARD: 'on', AUTO_NOTES: on ? 'on' : 'off', ACTIVITY_RECORD: 'on', FIRST_QUESTIONS: 'on', LEAVING_QUESTIONS: 'on',
    NOTIFY: { send: async (m) => { if (m.to === 'owner@example.com') alerts.push(alertOf(m)); else sent.push(m); } }, NOTIFY_TO: 'owner@example.com', OWNER_ALERTS: 'on',
    CUSTOMER_MAIL_FROM: 'hello@example.com', OPERATOR_NAME: 'Olive Example', OPERATOR_TIMEZONE: 'UTC',
    HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example', ...extra,
  });
  env.kiln_cloud.exec('DELETE FROM accounts');
  if (prime && on) await run(env, T0 - 60 * DAY);
  return { env, sent, alerts, d1: env.kiln_cloud };
}
const run = (env, now, invited = async () => false) => quiet(() => runAutoNotes(env, { now, people: () => autoNotesPeople(env, { now }), invited }));
/** Every note off but these. */
const only = async (env, ...keys) => { for (const k of AUTO_KEYS) await saveNoteSetting(env, k, { on: keys.includes(k) }, { now: 1 }); };
const person = (env, over = {}) => addAccount(env, { id: 'acct-ada', github_login: 'ada', email: 'ada@example.com', name: 'Ada Lovelace', created_at: T0 - 10 * DAY, ...over });
const site = (env, over = {}) => addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 2 * DAY, ...over });
const activity = (env, kind, at, over = {}) => env.kiln_cloud.exec('INSERT INTO activity (at, account_id, site_id, kind, "by") VALUES (?, ?, ?, ?, ?)', at, over.account_id || 'acct-ada', over.site_id ?? 'site-ada', kind, over.by || 'stripe');
const line = (env, kind, at, over = {}) => env.kiln_cloud.exec('INSERT INTO customer_log (account_id, site_id, at, kind, text, "by", via) VALUES (?, ?, ?, ?, ?, ?, ?)', over.account_id || 'acct-ada', over.site_id ?? null, at, kind, over.text ?? null, over.by || 'person', over.via ?? null);
const keys = (sent) => sent.map(m => m.subject);
/** An alert to the operator, as the fake binding gets it: its subject. */
const alertOf = (m) => ({ subject: (String(m.raw || '').match(/^Subject: (.*)$/m) || [])[1] || '' });

/**
 * Each note of the table: how to set a person up so it is due at `at`, and
 * one change after which it is not. Each runs with every other note off.
 */
const ROWS = {
  hello: { at: T0, set: (env) => person(env, { created_at: T0 - HOUR }), change: (env) => site(env) },
  no_site: { at: T0, set: (env) => person(env, { created_at: T0 - DAY }), change: (env) => site(env) },
  no_site_last: { at: T0, set: (env) => person(env, { created_at: T0 - 4 * DAY }), change: (env) => site(env) },
  finish_setup: { at: T0, set: (env) => { person(env, { created_at: T0 - 3 * DAY }); site(env, { created_at: T0 - DAY }); }, change: (env) => env.kiln_cloud.exec('UPDATE sites SET firstpass_at = ?', T0 - HOUR) },
  try_one_change: { at: T0, set: (env) => { person(env, { created_at: T0 - 3 * DAY }); site(env, { created_at: T0 - 2 * DAY, firstpass_at: T0 - DAY }); }, change: (env) => env.kiln_cloud.exec('UPDATE sites SET last_publish = ?', T0 - HOUR) },
  first_publish: { at: T0, set: (env) => { person(env); site(env, { last_publish: T0 - 20 * MIN }); }, change: (env) => env.kiln_cloud.exec("UPDATE sites SET status = 'active', stripe_subscription_id = 'sub_1'") },
  invite: { at: T0, set: (env) => { person(env); site(env, { created_at: T0 - 4 * DAY, last_publish: T0 - DAY }); env.kiln_cloud.exec("UPDATE accounts SET editors = 'few'"); }, change: (env) => env.kiln_cloud.exec("UPDATE accounts SET editors = 'me'") },
  what_stopped_you: { at: T0, set: (env) => { person(env); site(env, { status: 'canceled', created_at: T0 - 9 * DAY }); }, change: (env) => line(env, 'left_reason', T0 - HOUR, { site_id: 'site-ada', text: 'price', via: 'screen', at: T0 - 9 * DAY }) },
  thank_you: { at: T0, set: (env) => { person(env); site(env, { status: 'active', stripe_subscription_id: 'sub_1' }); activity(env, 'subscription_started', T0 - HOUR); }, change: (env) => env.kiln_cloud.exec("UPDATE sites SET status = 'past_due'") },
  month_in: { at: T0, set: (env) => { person(env, { created_at: T0 - 40 * DAY, last_seen: T0 - DAY }); site(env, { status: 'active', stripe_subscription_id: 'sub_1' }); activity(env, 'subscription_started', T0 - 30 * DAY); }, change: (env) => env.kiln_cloud.exec("UPDATE sites SET status = 'past_due'") },
  quiet_paying: { at: T0, set: (env) => { person(env, { created_at: T0 - 100 * DAY, last_seen: T0 - 45 * DAY }); site(env, { status: 'active', stripe_subscription_id: 'sub_1', created_at: T0 - 99 * DAY }); }, change: (env) => env.kiln_cloud.exec('UPDATE accounts SET last_seen = ?', T0 - 2 * MIN) },
  cancel_why: { at: T0, set: (env) => { person(env); site(env, { status: 'canceled', stripe_subscription_id: 'sub_1', access_until: T0 + 20 * DAY }); activity(env, 'subscription_ending', T0 - HOUR); }, change: (env) => line(env, 'left_reason', T0 - 30 * MIN, { site_id: 'site-ada', text: 'price', via: 'stripe' }) },
  took_site_off: { at: T0, set: (env) => { person(env); activity(env, 'site_removed', T0 - DAY, { by: 'person', site_id: 'site-gone' }); }, change: (env) => site(env) },
  come_back: { at: T0, set: async (env) => { person(env); site(env, { status: 'canceled', created_at: T0 - 37 * DAY }); await saveNoteSetting(env, 'come_back', { on: true, subject: 'Kiln changed', text: '{hi}\n\nKiln changed since your trial. Want another week? Reply and say so.' }, { now: 1 }); }, change: (env) => line(env, 'replied', T0 - 25 * DAY, { text: 'no thanks' }) },
};

test('the table: nineteen notes, come_back off by default, the three about a move and the sign-in notice waiting for Send (the day-14 notice is a service mail), the five about getting started', () => {
  assert.equal(AUTO_KEYS.length, 19);
  // Review L6: the sign-in notice is a service mail listed with the notes for its setting, Ask until the operator turns it to Auto.
  assert.deepEqual([...SERVICE_NOTES], ['signin_changed']);
  assert.deepEqual([...ASK_BY_DEFAULT], ['move_step_left', 'move_step_left_again', 'move_done', 'signin_changed']);
  // The three about a move to the person's own host (S3b) have their own tests (cloud-own-host-s3b.test.js).
  assert.deepEqual([...MOVE_NOTES], ['move_step_left', 'move_step_left_again', 'move_done']);
  assert.ok(!AUTO_KEYS.includes('move_stops') && !DRAFT_KINDS.includes('move_stops'), 'S3b review H1: the day-14 notice is not a note');
  assert.deepEqual(Object.keys(ROWS), AUTO_KEYS.filter(k => k !== 'more_days_given' && !MOVE_NOTES.includes(k) && !SERVICE_NOTES.includes(k)));
  for (const [key, draft] of AUTO_NOTES) assert.ok(DRAFT_KINDS.includes(draft), `${key}: ${draft}`);
  assert.deepEqual([...ONBOARDING], ['hello', 'no_site', 'no_site_last', 'finish_setup', 'try_one_change']);
  // The three new drafts, in the words on the operator's page.
  assert.match(draftFor('no_site_last', {}).text, /^Hi there,\n\nI wanted to follow up one last time about adding your site to Kiln\. If you'd still like to try it, everything is ready for you on your Kiln account page\./);
  assert.match(draftFor('cancel_why', {}).text, /Would you tell me what led you to cancel\? A short answer is plenty, and it helps me understand what to improve\./);
  assert.match(draftFor('invite', { site_label: 'club.example' }).text, /People & access/);
});

for (const [key, row] of Object.entries(ROWS)) {
  test(`${key}: one note at its moment, none a minute early, none once its condition changed`, { skip: d1Skip }, async () => {
    for (const [when, change, want] of [[row.at, false, 1], [row.at - MIN, false, 0], [row.at, true, 0]]) {
      const { env, sent, d1 } = await world();
      await only(env, key);
      await row.set(env);
      if (change) await row.change(env);
      const out = await run(env, when);
      assert.equal(sent.length, want, `${key} ${when === row.at ? 'at its moment' : 'a minute early'}${change ? ', changed' : ''}: ${JSON.stringify(out)}`);
      if (want) {
        const [m] = sent;
        assert.equal(m.to, 'ada@example.com');
        assert.deepEqual(m.from, { email: 'hello@example.com', name: 'Olive Example' });
        // The stop line, then the postal line, end the note.
        assert.match(m.text, new RegExp(`\\n\\n${esc(FOOTER)} https://kiln\\.example/notes/stop\\?t=[A-Za-z0-9_-]{32}\\n${esc(POSTAL)}$`));
        assert.ok(!/\[/.test(m.text), 'nothing left in brackets');
        // Rule 8: the card line, via auto with its key; an activity line naming the note and nothing typed.
        const l = d1.row("SELECT kind, \"by\", via, send_key, text FROM customer_log WHERE kind = 'wrote'");
        assert.equal(l.via, 'auto'); assert.equal(l.by, 'kiln'); assert.match(l.send_key, new RegExp(`^auto:${key}:acct-ada:`));
        assert.ok(l.text.startsWith(m.subject));
        const a = d1.row("SELECT detail FROM activity WHERE kind = 'operator_wrote'");
        assert.deepEqual(JSON.parse(a.detail), { mail: 'auto', step: key });
        // Once: the next run sends nothing more.
        await run(env, when + 10 * MIN);
        assert.equal(sent.length, 1);
      }
    }
  });
}

test('come_back: off by default, and Kiln\'s own words for it are never sent, since they wait for a person to fill them', { skip: d1Skip }, async () => {
  assert.equal((await noteSettings((await world({ prime: false })).env)).come_back?.on, false);
  const { env, sent } = await world();
  await only(env, 'come_back');
  person(env); site(env, { status: 'canceled', created_at: T0 - 37 * DAY });
  await run(env, T0);
  assert.equal(sent.length, 0);
  assert.equal(wordsFor('come_back', {}), null);
});

test('rule 1: one note in 48 hours; a note due meanwhile goes when the rest ends if it still holds, and Kiln\'s mails about the site count', { skip: d1Skip }, async () => {
  const { env, sent } = await world();
  const S = T0 - 2 * HOUR;
  person(env, { created_at: S });
  await run(env, S + HOUR + MIN);              // hello
  assert.deepEqual(keys(sent), ['Welcome to Kiln!']);
  await run(env, S + 25 * HOUR);              // no_site is due, but the rest holds it
  assert.equal(sent.length, 1);
  await run(env, S + HOUR + MIN + 48 * HOUR - MIN);
  assert.equal(sent.length, 1);
  await run(env, S + HOUR + MIN + 48 * HOUR + MIN);
  assert.deepEqual(keys(sent), ['Welcome to Kiln!', 'Adding your site to Kiln']);
  // A note held until its window closed is dropped: here the person added a site meanwhile.
  const b = await world();
  await only(b.env, 'finish_setup');
  person(b.env, { created_at: T0 - 3 * DAY }); site(b.env, { created_at: T0 - DAY });
  await b.env.KILN.put('mail:added:site-ada', String(T0 - DAY));   // "your site is added", a day ago
  await run(b.env, T0);
  assert.equal(b.sent.length, 0);
  await run(b.env, T0 + DAY + MIN);
  assert.equal(b.sent.length, 1);
});

test('rule 2: an answer pauses every note for 7 days and cancels the note of the stage it answered', { skip: d1Skip }, async () => {
  for (const [what, at, want] of [['replied', T0 - 6 * DAY, 0], ['call', T0 - DAY, 0], ['wants_days', T0 - DAY, 0], ['replied', T0 - 8 * DAY, 0], ['replied', T0 - 12 * DAY, 1]]) {
    const { env, sent } = await world();
    await only(env, 'try_one_change');
    person(env, { created_at: T0 - 20 * DAY }); site(env, { created_at: T0 - 11 * DAY, firstpass_at: T0 - 10 * DAY });   // ready ten days ago
    line(env, what, at, { by: what === 'call' ? 'operator' : 'person' });
    await run(env, T0);
    assert.equal(sent.length, want, `${what} ${(T0 - at) / DAY} days ago`);
  }
  // The operator's own note pauses too, and so does a pause set on the account.
  const { env, sent } = await world();
  await only(env, 'hello');
  person(env, { created_at: T0 - 2 * HOUR });
  env.kiln_cloud.exec('UPDATE accounts SET notes_paused_until = ?', T0 + DAY);
  await run(env, T0);
  assert.equal(sent.length, 0);
});

test('rule 3: the stop link: the page changes nothing and names nobody, the press stops every note for good, a made-up token stops nothing', { skip: d1Skip }, async () => {
  const { env, sent, d1 } = await world();
  await only(env, 'hello', 'no_site');
  person(env, { created_at: T0 - 2 * HOUR });
  await run(env, T0);
  const t = sent[0].text.match(new RegExp(`t=([A-Za-z0-9_-]{32})\\n${esc(POSTAL)}$`))[1];
  const got = stopNotesPage(new URL(`https://kiln.example/notes/stop?t=${t}`));
  const html = await got.text();
  assert.equal(got.status, 200);
  assert.match(html, /Stop these notes\?/);
  assert.ok(!/ada|Ada|example\.com/.test(html), 'nothing about the account');
  assert.match(got.headers.get('Cache-Control'), /no-store/);
  assert.equal(d1.row('SELECT notes_stopped_at AS s FROM accounts').s, null);
  const press = (token) => stopNotes(new Request('https://kiln.example/notes/stop', { method: 'POST', body: new URLSearchParams({ t: token }) }), env, { now: T0 + HOUR });
  assert.equal((await press('x'.repeat(32))).status, 404);
  assert.equal(d1.row('SELECT notes_stopped_at AS s FROM accounts').s, null);
  assert.equal((await press(t)).status, 200);
  assert.equal((await press(t)).status, 200);   // twice: the same page
  assert.equal(d1.row('SELECT notes_stopped_at AS s FROM accounts').s, T0 + HOUR);
  assert.equal(d1.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'note' AND text LIKE 'Stopped%'").n, 1);   // the card shows it
  await run(env, T0 + 3 * DAY);
  assert.equal(sent.length, 1);
  assert.equal(stopNotesPage(new URL('https://kiln.example/notes/stop?t=short')).status, 404);
});

test('rule 4: never to an account left off the list, with no address, of the operator\'s, and no note about getting started to the four who signed up before the switch-on', { skip: d1Skip }, async () => {
  for (const setUp of [
    (env) => { person(env, { created_at: T0 - 2 * HOUR }); env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list) VALUES ('acct-ada', 'mine')"); },
    (env) => person(env, { created_at: T0 - 2 * HOUR, email: null }),
    (env) => person(env, { created_at: T0 - 2 * HOUR, github_id: 42 }),
  ]) {
    const { env, sent } = await world({ extra: { CLOUD_ADMIN_ID: '42' } });
    await only(env, 'hello');
    setUp(env);
    await run(env, T0);
    assert.equal(sent.length, 0);
  }
  // The notes first run at T0 - 5 days; four people signed up before that, one after.
  const { env, sent } = await world({ prime: false });
  await run(env, T0 - 5 * DAY);
  const ids = ['ada', 'ben-example', 'cy', 'dee'];
  ids.forEach((n, i) => addAccount(env, { id: `acct-${n}`, github_login: n, email: `${n}@example.com`, created_at: T0 - 5 * DAY - (i + 1) * HOUR }));
  addAccount(env, { id: 'acct-new', github_login: 'eve', email: 'eve@example.com', created_at: T0 - DAY });
  for (const n of ids) addSite(env, { id: `site-${n}`, account_id: `acct-${n}`, repo: `${n}/club`, origin: `https://${n}.example`, status: 'trialing', created_at: T0 - 3 * DAY });
  for (let h = 0; h < 6; h++) await run(env, T0 + h * 49 * HOUR);
  assert.deepEqual([...new Set(sent.map(m => m.to))], ['eve@example.com']);
});

test('rule 5: between 9:00 and 18:00 in the operator\'s time zone; a note due outside waits for 9:00', { skip: d1Skip }, async () => {
  assert.equal(inHours(Date.UTC(2026, 11, 7, 13, 59), 'America/New_York'), false);   // 8:59 in New York
  assert.equal(inHours(Date.UTC(2026, 11, 7, 14, 0), 'America/New_York'), true);
  assert.equal(inHours(Date.UTC(2026, 11, 7, 22, 59), 'America/New_York'), true);    // 17:59
  assert.equal(inHours(Date.UTC(2026, 11, 7, 23, 0), 'America/New_York'), false);
  const { env, sent } = await world({ extra: { OPERATOR_TIMEZONE: 'America/New_York' } });
  await only(env, 'hello');
  person(env, { created_at: Date.UTC(2026, 11, 7, 3, 0) });
  await run(env, Date.UTC(2026, 11, 7, 13, 59));
  assert.equal(sent.length, 0);
  await run(env, Date.UTC(2026, 11, 7, 14, 0));
  assert.equal(sent.length, 1);
});

test('rule 6: 30 runs at once send each due note once; a failed send ends the run and is tried again; it is given up only after failing in two runs in which other notes went', { skip: d1Skip }, async () => {
  const { env, sent, d1 } = await world();
  person(env, { created_at: T0 - 2 * HOUR });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', created_at: T0 - 2 * HOUR });
  await Promise.all(Array.from({ length: 30 }, () => run(env, T0)));
  assert.deepEqual(sent.map(m => m.to).sort(), ['ada@example.com', 'ben@example.com']);
  assert.equal(d1.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wrote'").n, 2);
  // Failing twice with nobody else due: one alert, nothing given up, sent once the binding works.
  const b = await world();
  await only(b.env, 'hello');
  person(b.env, { created_at: T0 - 2 * HOUR });
  b.env.NOTIFY.send = async (m) => { if (m.to === 'owner@example.com') b.alerts.push(alertOf(m)); else throw new Error('down'); };
  await run(b.env, T0);
  assert.equal(b.d1.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wrote'").n, 0);   // the line went with the failure
  await run(b.env, T0 + 5 * MIN);
  assert.equal(b.alerts.filter(m => /could not be sent/.test(m.subject)).length, 1);
  b.env.NOTIFY.send = async (m) => { b.sent.push(m); };
  await run(b.env, T0 + 10 * MIN);
  assert.equal(b.sent.filter(m => m.to === 'ada@example.com').length, 1);   // not given up
  // One address that always fails while others go: it goes last after its first failure, and is given up after two runs with other notes.
  const d = await world();
  await only(d.env, 'hello');
  person(d.env, { created_at: T0 - 2 * HOUR });
  for (const who of ['ben', 'cy']) addAccount(d.env, { id: `acct-${who}`, github_login: who, email: `${who}@example.com`, created_at: T0 - 2 * HOUR });
  d.env.NOTIFY.send = async (m) => { if (m.to === 'owner@example.com') d.alerts.push(alertOf(m)); else if (m.to === 'ada@example.com') throw new Error('refused'); else d.sent.push(m); };
  for (let k = 0; k < 3; k++) await run(d.env, T0 + k * 5 * MIN);
  assert.deepEqual(d.sent.map(m => m.to).sort(), ['ben@example.com', 'cy@example.com']);
  assert.equal(d.alerts.filter(m => /gave|given up/i.test(m.subject) || m.subject === 'Kiln: an automatic note could not be sent').length, 0, 'one run with others: not given up yet');
  addAccount(d.env, { id: 'acct-dee', github_login: 'dee', email: 'dee@example.com', created_at: T0 - HOUR });
  await run(d.env, T0 + 20 * MIN);
  assert.ok(d.sent.some(m => m.to === 'dee@example.com'));
  assert.equal(d.alerts.filter(m => m.subject === 'Kiln: an automatic note could not be sent').length, 1, 'given up, and the operator told');
  d.env.NOTIFY.send = async (m) => { d.sent.push(m); };
  await run(d.env, T0 + 25 * MIN);
  assert.equal(d.sent.filter(m => m.to === 'ada@example.com').length, 0, 'given up for good');
  // Failing once: sent on the next run.
  const c = await world();
  await only(c.env, 'hello');
  person(c.env, { created_at: T0 - 2 * HOUR });
  const ok = c.env.NOTIFY.send; let first = true;
  c.env.NOTIFY.send = async (m) => { if (first) { first = false; throw new Error('down'); } return ok(m); };
  await run(c.env, T0);
  await run(c.env, T0 + 5 * MIN);
  assert.equal(c.sent.length, 1);
});

test('rule 7: at most 20 an hour across the service and 3 a week to a person; over that nothing goes and the operator is told once', { skip: d1Skip }, async () => {
  const { env, sent, alerts } = await world();
  await only(env, 'hello');
  for (let i = 0; i < 23; i++) addAccount(env, { id: `acct-${i}`, github_login: `p${i}`, email: `p${i}@example.com`, created_at: T0 - 2 * HOUR });
  await run(env, T0);
  await run(env, T0 + 5 * MIN);
  assert.equal(sent.length, 20);
  assert.equal(alerts.filter(m => /this hour/.test(m.subject)).length, 1);
  await run(env, T0 + HOUR);
  assert.equal(sent.length, 23);
  const b = await world();
  await only(b.env, 'hello');
  person(b.env, { created_at: T0 - 2 * HOUR });
  for (let i = 0; i < 3; i++) b.d1.exec("INSERT INTO gates (key, n, until) VALUES ('autoweek:acct-ada', 3, ?) ON CONFLICT(key) DO NOTHING", T0 + DAY);
  await run(b.env, T0);
  assert.equal(b.sent.length, 0);
  assert.equal(b.alerts.filter(m => /this week/.test(m.subject)).length, 1);
});

test('rule 9: with AUTO_NOTES off not one note is sent and nothing is written; a note turned off is not sent', { skip: d1Skip }, async () => {
  const { env, sent, d1 } = await world({ on: false });
  person(env, { created_at: T0 - 2 * HOUR });
  for (const v of ['off', 'ON', 'yes', undefined]) {
    env.AUTO_NOTES = v;
    assert.deepEqual(await run(env, T0), { ran: false, reason: 'off' });
  }
  assert.equal(sent.length, 0);
  for (const table of ['auto_notes_since', 'auto_notes', 'gates', 'customer_log']) assert.equal(d1.row(`SELECT COUNT(*) AS n FROM ${table}`).n, 0, table);
  assert.equal(d1.row('SELECT notes_token AS t FROM accounts').t, null);
  // On, but without a database 0030 reached: nothing.
  const old = await world({ prime: false, extra: { d1: { upTo: AT } } });
  old.env.kiln_cloud.exec("INSERT INTO accounts (id, github_login, email, created_at) VALUES ('acct-ada', 'ada', 'ada@example.com', ?)", T0 - 2 * HOUR);
  assert.deepEqual(await run(old.env, T0), { ran: false, reason: 'not_ready' });
  const b = await world();
  await saveNoteSetting(b.env, 'hello', { on: false }, { now: 1 });
  await only(b.env);
  person(b.env, { created_at: T0 - 2 * HOUR });
  await run(b.env, T0);
  assert.equal(b.sent.length, 0);
});

test('the words: the operator\'s own where saved, checked as plain text within limits, with a preview; Kiln\'s otherwise', { skip: d1Skip }, async () => {
  const { env, sent } = await world();
  await only(env, 'hello');
  await saveNoteSetting(env, 'hello', { on: true, subject: 'Welcome', text: '{hi}\n\nGlad you are here. {operator}' }, { now: 1 });
  person(env, { created_at: T0 - 2 * HOUR });
  await run(env, T0);
  assert.equal(sent[0].subject, 'Welcome');
  assert.match(sent[0].text, /^Hi Ada!\n\nGlad you are here\. Olive\n\n/);
  for (const [w, code] of [[{ subject: 'a\nb', text: 'x' }, 'too_long'], [{ subject: 'S', text: 'x'.repeat(2001) }, 'too_long'], [{ subject: 'S', text: 'Fill [this]' }, 'brackets'],
    [{ subject: 'S', text: 'Hi {name}' }, 'bad_place'], [{ subject: 'S', text: 'a\u0007b' }, 'not_plain'], [{ subject: 'S', text: '' }, 'half'], [{ subject: 1, text: 'x' }, 'not_text']]) {
    assert.throws(() => checkWords(w), (e) => e.code === code, JSON.stringify(w));
  }
  assert.deepEqual(checkWords({ subject: '', text: '' }), { subject: null, text: null });   // back to Kiln's words
  const p = previewNote(env, 'cancel_why');
  assert.match(p.text, /what led you to cancel\?[\s\S]*\nThank you for being a Kiln customer!\n\nOlive[^\n]*\nKiln\n\nYou're receiving this because you have a Kiln account\. Stop these emails: /);
  assert.equal(previewNote(env, 'come_back'), null);
  assert.equal(previewNote(env, 'nope'), null);
});

test('every note, filled for the sample person with a name and without: nothing left to fill, the greeting, the signature, the footer, stop link and postal line, plain text within the limits', () => {
  const env = { OPERATOR_NAME: 'Olive Example' };
  const NAMELESS = { site_label: 'ada.example.com', dashboard: 'https://app.kilncms.com', day: 'Friday, December 12', editors: 'few',
    move: { host: 'Netlify', repo: 'ada/oak-bakery', step: 'connecting Netlify to the repository ada/oak-bakery', files_moved: false, stops_day: 'Sunday, December 27', address: 'oak-bakery.netlify.app', until_day: 'Wednesday, December 16' } };
  for (const key of AUTO_KEYS) {
    for (const [sample, hi] of [[undefined, /^Hi Ada[!,]\n\n/], [NAMELESS, /^Hi there[!,]\n\n/]]) {
      const p = previewNote(env, key, null, sample);
      // come_back has parts only a person can fill: it waits for the operator's own words, and goes with them.
      if (key === 'come_back') { assert.equal(p, null); continue; }
      // A service mail (review L6): its words need what happened, and it ends with the postal line, no stop link.
      if (SERVICE_NOTES.includes(key)) {
        const q = previewNote(env, key, null, sample ? { ...sample, signin: { changes: [{ change: 'removed', way: 'GitHub (@ada)', when: 'Monday, December 7, 2026 at 4:05 PM EST' }] } } : undefined);
        assert.match(q.text, hi, key);
        assert.ok(q.text.endsWith(`\n\nOlive Example\nKiln\n\n${POSTAL}`), key);
        assert.equal(q.text.includes(FOOTER) || /\[[^\]\n]*\]|undefined|null/.test(q.text), false, key);
        continue;
      }
      assert.ok(p, key);
      assert.equal(/\{[^{}\n]*\}|\[[^\]\n]*\]|undefined|null/.test(`${p.subject}\n${p.text}`), false, `${key}: nothing left to fill`);
      assert.match(p.text, hi, `${key}: the greeting`);
      const [words, foot, ...rest] = p.text.split(`\n\n${FOOTER} `);
      assert.equal(rest.length, 0, key);
      assert.ok(words.endsWith('\n\nOlive Example\nKiln'), `${key}: signed with the operator's name, and Kiln below it`);
      assert.match(foot, new RegExp(`^https://kiln\\.example/notes/stop\\?t=\\S+\\n${esc(POSTAL)}$`), `${key}: the stop line, then the postal line, end the note`);
      // Plain text within the limits a note is held to (exclamation marks are part of the voice), and no line longer than a mail line may be.
      assert.deepEqual(checkWords(p), { subject: p.subject, text: p.text }, key);
      for (const line of p.text.split('\n')) assert.ok(line.length <= 998, `${key}: ${line.slice(0, 40)}`);
    }
  }
  assert.match(FOOTER, /^You're receiving this because you have a Kiln account\. Stop these emails:$/);
  assert.equal(POSTAL, 'Kiln, Wilder Idea LLC, 1445 Woodmont Ln NW #603, Atlanta, GA 30318');
  const own = previewNote(env, 'come_back', { subject: 'Kiln changed', text: '{hi}\n\nWant another week? Reply.\n\n{operator}' });
  assert.equal(own.text.split(`\n\n${FOOTER} `)[0], 'Hi Ada!\n\nWant another week? Reply.\n\nOlive Example');   // {operator} on a line of its own is the signature: the full name
});

test('seven more days on the first ask, once for a site and only once, with the note; a second ask is the operator\'s', { skip: d1Skip }, async () => {
  const { env, sent, alerts } = await world();
  person(env); site(env, { status: 'canceled', created_at: T0 - 10 * DAY });
  const given = [];
  const grant = async (id) => { given.push(id); env.kiln_cloud.exec("UPDATE sites SET status = 'trialing', created_at = ? WHERE id = ?", T0, id); return { status: 200, body: { trial_ends: T0 + 7 * DAY } }; };
  const ask = () => autoMoreDays(env, 'acct-ada', 'site-ada', { now: T0, grant, origin: 'https://kiln.example' });
  const answers = await Promise.all(Array.from({ length: 30 }, ask));
  assert.equal(answers.filter(a => a.given).length, 1);
  assert.deepEqual(given, ['site-ada']);
  assert.deepEqual(keys(sent), ['Your trial has been extended']);
  assert.equal((await ask()).given, false);
  // Through the dashboard's ask: the line, the days, and the operator told that they were given.
  const b = await world();
  person(b.env); site(b.env, { status: 'canceled', created_at: T0 - 10 * DAY });
  const out = await askedMoreDays(b.env, 'acct-ada', { site: 'site-ada' }, { now: T0, endedAt: (s) => Number(s.created_at) + 7 * DAY,
    autoGrant: (s) => autoMoreDays(b.env, 'acct-ada', s.id, { now: T0, grant, origin: 'https://kiln.example' }) });
  assert.equal(out.body.given, true);
  assert.equal(b.sent.length, 1);
  assert.equal(b.alerts.filter(m => /was given 7 more days/.test(m.subject)).length, 1);
  // Off: nothing given.
  const c = await world({ on: false });
  assert.deepEqual(await autoMoreDays(c.env, 'acct-ada', 'site-ada', { now: T0, grant }), { given: false });
});

test('migration 0030, the by-hand delete, and the worker\'s file lists', { skip: d1Skip }, () => {
  assert.ok(AT > 0);
  const before = fakeD1({ upTo: AT }), after = fakeD1({ upTo: AT + 1 });
  const cols = (d1, t) => d1.db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  assert.deepEqual(cols(after, 'accounts').filter(c => !cols(before, 'accounts').includes(c)), ['notes_token', 'notes_stopped_at', 'notes_paused_until', 'notes_stopped_by', 'notes_resumed_at']);
  assert.deepEqual(cols(after, 'auto_notes'), ['key', 'state', 'subject', 'text', 'updated_at']);
  assert.throws(() => after.db.exec(readFileSync(schemaFiles()[AT], 'utf8')), /duplicate column name: notes_token/);
  const command = RUNBOOK_HTML.match(/--command "(DELETE FROM activity[^"]*)"/)[1];
  // The command as it stands now runs on a database with every migration (a later one added account_joins, 0034).
  const full = fakeD1();
  full.exec("INSERT INTO gates (key, n, until) VALUES ('auto:hello:acct-1:-', 1, 9), ('autofail:auto:hello:acct-1:-', 1, 9), ('auto:hello:acct-2:-', 1, 9), ('oalert:auto_send_failed_one:auto:hello:acct-1:-:2026-12-07', 1, 9), ('oalert:auto_gave_up:auto:hello:acct-1:-', 1, 9), ('oalert:auto_send_failed_one:auto:hello:acct-2:-:2026-12-07', 1, 9)");
  full.db.exec(command.replaceAll('ACCOUNT_ID', 'acct-1'));
  assert.deepEqual(full.db.prepare('SELECT key FROM gates ORDER BY key').all().map(r => r.key), ['auto:hello:acct-2:-', 'oalert:auto_send_failed_one:auto:hello:acct-2:-:2026-12-07'], 'the account\'s alert marks go too (N4)');
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('cli/prepack.mjs'), /'worker\/auto-notes\.js'/);
  assert.match(read('cli/index.mjs'), /'auto-notes\.js'/);
  assert.match(read('docs/deleting-data.md'), /DELETE FROM gates WHERE key GLOB/);
  assert.match(read('docs/deleting-data.md'), /key GLOB 'oalert:auto_\*:<id>:\*'/);
  assert.match(RUNBOOK_HTML, /list <code>oalert:auto_<\/code>/);
  assert.match(read('docs/deleting-data.md'), /list `oalert:auto_`/);
});

test('notesDue is a function of what it is given: the same facts and moment give the same notes', () => {
  const entry = { p: { id: 'a', since: T0 - HOUR, sites: [] }, at: {} };
  assert.deepEqual(notesDue(entry, { now: T0 }), [{ key: 'hello', site_id: null, base: T0 - HOUR, due: T0 }]);
  assert.deepEqual(notesDue(entry, { now: T0 - 1 }), []);
  assert.deepEqual(notesDue(entry, { now: T0 + 3 * DAY - HOUR }).map(n => n.key), ['no_site']);   // hello's window closed
});

// ─── The security read's findings ───────────────────────────────────────────

test('L1: a binding that fails every send, 12 people due: each run stops at the first failure, one alert, no note given up; once it works, all 12 go', { skip: d1Skip }, async () => {
  const { env, sent, alerts } = await world();
  await only(env, 'hello');
  for (let i = 1; i <= 12; i++) addAccount(env, { id: `acct-${i}`, github_login: `p${i}`, email: `p${i}@example.com`, name: `P ${i}`, created_at: T0 - HOUR });
  let failing = true, tries = 0;
  env.NOTIFY = { send: async (m) => { if (m.to === 'owner@example.com') { alerts.push(alertOf(m)); return; } tries++; if (failing) throw new Error('the binding refused it'); sent.push(m); } };
  for (let k = 0; k < 6; k++) {
    const r = await run(env, T0 + k * 5 * MIN);
    assert.equal(r.sent, 0);
    assert.equal(r.failed, 'hello');
  }
  assert.equal(tries, 6, 'one try a run');
  assert.deepEqual(alerts.map(a => a.subject), ['Kiln: automatic notes could not be sent'], 'one alert');
  assert.deepEqual((await env.kiln_cloud.prepare("SELECT key FROM gates WHERE key LIKE 'auto:hello:%' AND n > 0").all()).results, [], 'no once mark held: nothing given up');
  assert.equal((await env.kiln_cloud.prepare("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wrote'").first()).n, 0);
  failing = false;
  const r = await run(env, T0 + 40 * MIN);
  assert.equal(r.sent, 12);
  assert.equal(new Set(sent.map(m => m.to)).size, 12, 'no note lost');
});

test('L4: no automatic days for a site the operator already gave days to', { skip: d1Skip }, async () => {
  const { env } = await world();
  person(env);
  site(env, { status: 'canceled', created_at: T0 - 9 * DAY });
  line(env, 'note', T0 - 20 * DAY, { site_id: 'site-ada', text: 'Gave 7 more free days for site-ada', by: 'kiln' });
  let calls = 0;
  const r = await autoMoreDays(env, 'acct-ada', 'site-ada', { now: T0, grant: async () => { calls++; return { status: 200, body: {} }; }, origin: 'https://kiln.example' });
  assert.deepEqual(r, { given: false, reason: 'operator_gave' });
  assert.equal(calls, 0);
  assert.equal(Number((await env.kiln_cloud.prepare("SELECT n FROM gates WHERE key = 'autodays:site-ada'").first())?.n || 0), 0, 'the once mark is given back');
});

test('N3: a first name and a site name are filled in as plain letters on one line: a name of only zero-width characters greets "Hi there!"; a direction override and a line break are taken out; an accent or an apostrophe is unchanged', () => {
  const env = { OPERATOR_NAME: 'Olive Example' }, opts = { trialDays: 7, dashboard: 'https://app.example' };
  const facts = (name, siteName = 'Club') => noteFacts(env, { name, sites: [] }, { id: 'site-1', name: siteName }, opts);
  const said = (f) => wordsFor('hello', f, { subject: 'Hello', text: '{hi} About {site}.' }).text;
  const zw = '​‌‍‎‏⁠⁤﻿';
  assert.equal(facts(zw).first, null);
  assert.equal(said(facts(zw)), 'Hi there! About Club.');
  assert.match(wordsFor('hello', facts(zw)).text, /Hi there!/);
  assert.doesNotMatch(wordsFor('hello', facts(zw)).text, /[​-‏⁠-⁤﻿]/);
  assert.equal(said(facts('‮Ada‬\nLovelace', 'Club‮ Page\r\nTwo⁦\u0085⁩')), 'Hi Ada! About Club Page Two.');
  assert.equal(plainName('‮Ada‬\nLovelace⁧'), 'Ada Lovelace');
  assert.equal(firstName('‪Ada\u0085Lovelace'), 'Ada');
  assert.equal(said(facts("Zoë O'Brien", "Café d'Amélie")), "Hi Zoë! About Café d'Amélie.");
  for (const same of ["Renée D'Arcy", 'D’Arcy', 'Zoë', 'José']) assert.equal(plainName(same), same, same);
  assert.equal(firstName('D’Arcy Smith'), 'D’Arcy');
  assert.equal(facts('Ada', null).site_label, 'site-1', 'no name: the site\'s id, as before');
});
