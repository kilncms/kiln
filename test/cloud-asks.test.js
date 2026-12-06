/**
 * What a customer asks or answers from the dashboard, and what they told
 * Stripe on its cancel page (worker/asks.js), with their lines on the
 * operator's list (needs.js), the drafts (operator-write.js) and the
 * operator's alerts (owner-alerts.js).
 *
 *   · Why they stopped: asked for a site whose free days ran out with nobody
 *     subscribing, answered once for that end, a second answer rewriting the
 *     first. Their note is kept and handed on as text.
 *   · "7 more days" and "set it up for me" make a line on the operator's list
 *     and one alert. Nothing is given, copied or sent to the person.
 *   · A person answers and asks for their own sites only.
 *   · Each piece off reads, writes and says nothing.
 *   · Stripe's reason is taken from whichever signed notice carries it, once
 *     for the subscription, and can never change what the notice does.
 *
 * The real handlers run over a SQLite-backed D1 stand-in; the mail binding
 * records what it was given. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';
import { needsFor, NEEDS } from '../worker/needs.js';
import { draftFor, DRAFT_KINDS } from '../worker/operator-write.js';
import { STRIPE_REASONS, STOPPED_REASONS, setUpFor } from '../worker/asks.js';
import { LEFT_REASONS } from '../worker/customer-card.js';
import { bringSentence } from '../worker/bring.js';

const DAY = 86400e3;
const SECRET = 'whsec_stripe_endpoint';
const DASH = 'https://app.example';
const OPS = 'ops@example.com';
const ADMIN = `${DASH}/admin`;
const PRICES = { STRIPE_PRICE_CLOUD: 'price_cloud_m', STRIPE_PRICE_CLOUD_YEARLY: 'price_cloud_y', STRIPE_PRICE_MANAGED: 'price_managed_m', STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_y' };
/** What a service needs before a site can be copied in, which "set it up for me" stands on. */
const BRING = { KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '1', KEEP_APP_KEY: 'k', HOSTING_ACCOUNT_ID: 'a', HOSTING_API_TOKEN: 't', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: 's3cret' };
const OFF = { ok: true, recorded: false, reason: 'off' };
const label = (code) => LEFT_REASONS.find(r => r.code === code).label;

const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};
const mailbox = () => { const out = []; return { out, binding: { send: async (m) => { out.push({ to: m.to, raw: String(m.raw || '') }); } } }; };
const subject = (m) => ((/^Subject: (.*(?:\r\n .*)*)$/m.exec(m.raw) || [])[1] || '').split('\r\n ')
  .map(w => { const e = /^=\?UTF-8\?B\?(.*)\?=$/.exec(w); return e ? Buffer.from(e[1], 'base64').toString('utf8') : w; }).join('');
const body = (m) => m.raw.split('\r\n\r\n').slice(1).join('\r\n\r\n').trimEnd().split('\r\n');
/** The operator's alerts among what went: their subjects start "Kiln: " (the technical notes start "Kiln billing: "). */
const alerts = (mail) => mail.out.filter(m => subject(m).startsWith('Kiln: '));
const subjects = (mail) => alerts(mail).map(subject);
const marks = (kv, prefix = 'oalert:') => [...kv.map.keys()].filter(k => k.startsWith(prefix)).sort();
/** Everything that went, went to the operator: nothing here writes to a customer. */
const onlyToOperator = (mail) => { for (const m of mail.out) assert.equal(m.to, OPS); };

/** A service with every piece on. ada (acct-1, session "tok") runs it; ben-example (session "tok-ben") is a customer with an address. */
function world(extra = {}) {
  const kv = fakeKV(), mail = mailbox();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', CLOUD_DASHBOARD: DASH, CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on', LEAVING_QUESTIONS: 'on', SET_UP_FOR_ME: 'on', OPERATOR_NAME: 'Ada Example',
    OWNER_ALERTS: 'on', NOTIFY: mail.binding, NOTIFY_TO: OPS, STRIPE_SECRET_KEY: 'sk_test_kiln', STRIPE_WEBHOOK_SECRET: SECRET, ...PRICES, ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', created_at: Date.now() - 40 * DAY });
  kv.map.set('csess:tok-ben', JSON.stringify({ account_id: 'acct-ben', login: 'ben-example', uid: 7, gh: 'gho_b' }));
  return { env, kv, mail };
}
const club = (env, over = {}) => addSite(env, { id: 'site-1', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', name: 'Rowing Club', status: 'trialing', ...over });
/** ben's site, its free days over since yesterday and nobody subscribed. */
const ended = (env, over = {}) => club(env, { status: 'canceled', created_at: Date.now() - 8 * DAY, ...over });

const send = (env, method, path, data, token = 'tok-ben') => quiet(() => worker.fetch(new Request(`https://worker.example${path}`, {
  method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, ...(data === undefined ? {} : { body: JSON.stringify(data) }),
}), env));
const post = async (env, path, data, token) => { const r = await send(env, 'POST', path, data, token); return { status: r.status, body: await r.json() }; };
const get = async (env, path, token = 'tok-ben') => (await send(env, 'GET', path, undefined, token)).json();
const rows = (env, sql, ...args) => env.kiln_cloud.db.prepare(sql).all(...args).map(r => ({ ...r }));
const lines = (env, account = 'acct-ben') => rows(env, 'SELECT kind, text, "by", via, site_id FROM customer_log WHERE account_id = ? ORDER BY id', account);
const card = (env, account = 'acct-ben') => ({ ...env.kiln_cloud.row('SELECT left_reason, left_note FROM customer_card WHERE account_id = ?', account) });
const siteNow = (env) => ({ ...env.kiln_cloud.row("SELECT status, access_until, created_at, paid_until, billing_period, plan FROM sites WHERE id = 'site-1'") });
const activity = (env, kind) => rows(env, 'SELECT * FROM activity').filter(r => r.kind === kind);
const listed = async (env, kind) => (await get(env, '/admin/cloud/overview', 'tok')).needs_you.filter(n => n.kind === kind);
const stoppedOf = async (env) => (await get(env, '/cloud/me')).sites.find(s => s.id === 'site-1').stopped;

// ─── Why they stopped ─────────────────────────────────────────────────────────

test('B13 why they stopped: asked for a site whose free days ended, one tap sets the card, writes one line by the person and tells the operator once; a site still on free days is refused and nothing is written', { skip: d1Skip }, async () => {
  const { env, kv, mail } = world();
  ended(env);
  const asked = await stoppedOf(env);
  const end = asked.ended_at;
  assert.ok(Math.abs(end - (Date.now() - DAY)) < 60e3, 'the days ended a day ago');
  assert.deepEqual(asked, { ask: true, reason: null, days_asked_at: null, ended_at: end });
  assert.deepEqual(await post(env, '/cloud/sites/stopped', { site: 'site-1', reason: 'price' }), { status: 200, body: { ok: true, recorded: true } });
  assert.deepEqual(card(env), { left_reason: 'price', left_note: null });
  assert.deepEqual(lines(env), [{ kind: 'left_reason', text: 'price', by: 'person', via: 'screen', site_id: 'site-1' }]);
  assert.deepEqual(subjects(mail), [`Kiln: @ben-example said why they stopped (${label('price')})`]);
  assert.equal(body(alerts(mail)[0]).at(-1), `The answer is on their card. Write back while it is fresh: ${ADMIN}`, 'the alert ends with what to do and the admin page');
  assert.deepEqual(marks(kv), [`oalert:said_why:site-1:${end}`]);
  assert.deepEqual(await stoppedOf(env), { ask: false, reason: 'price', days_asked_at: null, ended_at: end });
  assert.deepEqual(activity(env, 'said_why').map(a => JSON.parse(a.detail)), [{ reason: 'price', way: 'screen' }]);
  assert.deepEqual(siteNow(env).status, 'canceled', 'answering changes nothing about the site');
  onlyToOperator(mail);

  // Still on free days, or paid for once: there is nothing to answer.
  for (const over of [{ status: 'trialing', created_at: Date.now() - 2 * DAY }, { status: 'canceled', created_at: Date.now() - 60 * DAY, stripe_subscription_id: 'sub_old' }]) {
    const other = world();
    club(other.env, over);
    assert.equal((await stoppedOf(other.env)).ask, false);
    for (const [path, data] of [['/cloud/sites/stopped', { site: 'site-1', reason: 'price' }], ['/cloud/sites/more-days', { site: 'site-1' }]]) {
      assert.deepEqual(await post(other.env, path, data), { status: 409, body: { error: 'This site\'s free days have not ended.', code: 'not_ended' } });
    }
    assert.deepEqual([lines(other.env), card(other.env), other.mail.out.length, marks(other.kv), activity(other.env, 'said_why').length], [[], {}, 0, [], 0]);
  }
  // The question is asked for 90 days after the end, and no longer.
  const old = world();
  ended(old.env, { created_at: Date.now() - 98 * DAY });
  assert.equal((await stoppedOf(old.env)).ask, false);
  const recent = world();
  ended(recent.env, { created_at: Date.now() - 96 * DAY });
  assert.equal((await stoppedOf(recent.env)).ask, true);
});

test('B14 their note: 280 characters of hostile text are kept and handed on as text; 281 is refused, and so is anything about a site that is not theirs', { skip: d1Skip }, async () => {
  const HOSTILE = '<script>alert("x")</script><img src=x onerror=alert(1)> \'; DROP TABLE customer_log; -- ${7*7} {{7*7}} =cmd|\' /C calc\'!A0 ';
  const note = Array.from(HOSTILE + '😀'.repeat(300)).slice(0, 280).join('');
  assert.equal(Array.from(note).length, 280);
  const { env, mail } = world();
  ended(env);
  assert.deepEqual(await post(env, '/cloud/sites/stopped', { site: 'site-1', reason: 'missing_feature', note }), { status: 200, body: { ok: true, recorded: true } });
  assert.deepEqual(card(env), { left_reason: 'missing_feature', left_note: note });
  assert.deepEqual(lines(env).map(l => l.text), [`missing_feature: ${note}`]);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'customer_log'").n, 1, 'the table is still there');
  // The operator's pages get it as the same text, in JSON.
  const page = JSON.stringify(await get(env, '/admin/cloud/customer?account=acct-ben', 'tok'));
  assert.ok(page.includes(JSON.stringify(note).slice(1, -1)), 'the card and the log hand the note on as it was typed');
  // Their words never reach the activity record.
  assert.ok(!JSON.stringify(rows(env, 'SELECT * FROM activity')).includes('DROP TABLE'));
  onlyToOperator(mail);
  // In the alert it is a line of plain text. Line breaks in a note become one space.
  const plain = world();
  ended(plain.env);
  await post(plain.env, '/cloud/sites/stopped', { site: 'site-1', reason: 'other', note: '  <b>too</b>\r\n\r\nhard\tto <a href="https://evil.example">start</a>  ' });
  assert.equal(card(plain.env).left_note, '<b>too</b> hard to <a href="https://evil.example">start</a>');
  assert.ok(body(alerts(plain.mail)[0]).includes('They wrote: <b>too</b> hard to <a href="https://evil.example">start</a>'));

  // Refused, with nothing written: too long, not text, not an answer on the list, no answer at all.
  const strict = world();
  ended(strict.env);
  const no = async (data, status, code, token) => { const r = await post(strict.env, '/cloud/sites/stopped', data, token); assert.deepEqual([r.status, r.body.code], [status, code], JSON.stringify(data).slice(0, 80)); assert.equal(typeof r.body.error, 'string'); };
  await no({ site: 'site-1', reason: 'price', note: `${note}!` }, 400, 'too_long');
  await no({ site: 'site-1', reason: 'price', note: 5 }, 400, 'not_text');
  await no({ site: 'site-1', reason: 'chose_other' }, 400, 'bad_reason');   // a reason the operator can pick, not one of the six a person is offered
  await no({ site: 'site-1', reason: '<script>' }, 400, 'bad_reason');
  await no({ site: 'site-1' }, 400, 'bad_reason');
  // Not theirs: ada is signed in, the site is ben's. And a site that does not exist.
  await no({ site: 'site-1', reason: 'price' }, 404, 'no_such_site', 'tok');
  await no({ site: 'nope', reason: 'price' }, 404, 'no_such_site');
  await no({ site: { id: 'site-1' }, reason: 'price' }, 404, 'no_such_site');
  assert.deepEqual((await post(strict.env, '/cloud/sites/more-days', { site: 'site-1' }, 'tok')).body.code, 'no_such_site');
  assert.deepEqual([lines(strict.env), lines(strict.env, 'acct-1'), card(strict.env), card(strict.env, 'acct-1'), strict.mail.out.length], [[], [], {}, {}, 0]);
  assert.ok(STOPPED_REASONS.every(code => LEFT_REASONS.some(r => r.code === code)), 'each of the six is a reason the card knows');
});

test('a second answer for the same end rewrites the card and the same line, with no second alert; a note alone goes as "other"; the eleventh of a day is refused', { skip: d1Skip }, async () => {
  const { env, mail } = world();
  ended(env);
  await post(env, '/cloud/sites/stopped', { site: 'site-1', reason: 'price' });
  assert.deepEqual(await post(env, '/cloud/sites/stopped', { site: 'site-1', note: 'the monthly price' }), { status: 200, body: { ok: true, recorded: true } });
  assert.deepEqual(card(env), { left_reason: 'price', left_note: 'the monthly price' });
  assert.deepEqual(lines(env).map(l => l.text), ['price: the monthly price'], 'the note went with the answer already given');
  await post(env, '/cloud/sites/stopped', { site: 'site-1', reason: 'not_now' });
  assert.deepEqual(card(env), { left_reason: 'not_now', left_note: 'the monthly price' });
  assert.deepEqual(lines(env).map(l => [l.kind, l.text, l.via]), [['left_reason', 'not_now: the monthly price', 'screen']], 'still one line');
  assert.equal(alerts(mail).length, 1, 'one alert for that end of the free days');
  assert.deepEqual(activity(env, 'said_why').map(a => JSON.parse(a.detail).reason), ['price', 'not_now'], 'the record has the words, not the note');
  // The person's answer replaces one the operator picked.
  const picked = world();
  ended(picked.env);
  picked.env.kiln_cloud.exec("INSERT INTO customer_card (account_id, left_reason, left_note, updated_at) VALUES ('acct-ben', 'chose_other', 'a guess', 1)");
  await post(picked.env, '/cloud/sites/stopped', { site: 'site-1', reason: 'got_what_i_needed' });
  assert.deepEqual(card(picked.env), { left_reason: 'got_what_i_needed', left_note: null });
  // A note sent with no answer tapped.
  const alone = world();
  ended(alone.env);
  await post(alone.env, '/cloud/sites/stopped', { site: 'site-1', note: 'I moved the site elsewhere' });
  assert.deepEqual(card(alone.env), { left_reason: 'other', left_note: 'I moved the site elsewhere' });
  // Ten a day for an account.
  for (let i = 0; i < 9; i++) assert.equal((await post(alone.env, '/cloud/sites/stopped', { site: 'site-1', reason: 'price' })).status, 200);
  const eleventh = await post(alone.env, '/cloud/sites/stopped', { site: 'site-1', reason: 'not_now' });
  assert.deepEqual([eleventh.status, eleventh.body.code], [429, 'asked_often']);
  assert.equal(card(alone.env).left_reason, 'price', 'and it changed nothing');
});

// ─── Seven more days ──────────────────────────────────────────────────────────

test('B15 B16 asking for 7 more days: one line, one alert, a line on the operator\'s list and no days; a second press is "already"; the line leaves when the operator gives the days', { skip: d1Skip }, async () => {
  const { env, kv, mail } = world();
  ended(env);
  const before = siteNow(env);
  const end = (await stoppedOf(env)).ended_at;
  const out = await post(env, '/cloud/sites/more-days', { site: 'site-1' });
  const at = out.body.asked_at;
  assert.deepEqual(out, { status: 200, body: { ok: true, recorded: true, asked_at: at } });
  assert.ok(Math.abs(at - Date.now()) < 60e3);
  assert.deepEqual(lines(env), [{ kind: 'wants_days', text: null, by: 'person', via: null, site_id: 'site-1' }]);
  assert.deepEqual(subjects(mail), ['Kiln: @ben-example asked for 7 more days for Rowing Club']);
  assert.equal(body(alerts(mail)[0]).at(-1), `Give them with "7 more days" on the list, or write to them: ${ADMIN}`);
  assert.deepEqual(marks(kv), [`oalert:wants_days:site-1:${end}`]);
  assert.deepEqual(activity(env, 'asked_operator').map(a => JSON.parse(a.detail)), [{ step: 'more_days' }]);
  assert.deepEqual(siteNow(env), before, 'no days were given: the site is as it was');
  assert.deepEqual(await stoppedOf(env), { ask: true, reason: null, days_asked_at: at, ended_at: end }, 'asking for days is not an answer to the question');
  const [line, ...rest] = await listed(env, 'wants_days');
  assert.equal(rest.length, 0);
  assert.deepEqual([line.key, line.label, line.draft, line.more_days, line.asked_at, line.site_id], [`wants_days:acct-ben:site-1:${at}`, 'Asked for 7 more days', 'more_days_given', true, at, 'site-1']);
  assert.match(line.detail, /^Asked for 7 more free days for Rowing Club on [A-Z][a-z]+ \d+: give them with 7 more days, or write to them at ben@example\.com\.$/);

  // A second press: no second line, no second alert.
  assert.deepEqual(await post(env, '/cloud/sites/more-days', { site: 'site-1' }), { status: 200, body: { ok: true, recorded: false, reason: 'already', asked_at: at } });
  assert.deepEqual([lines(env).length, alerts(mail).length, (await listed(env, 'wants_days')).length], [1, 1, 1]);

  // The operator presses 7 more days: the line leaves the list, and the site is on free days again.
  const given = await post(env, '/admin/cloud/grant', { site_id: 'site-1', more_days: true }, 'tok');
  assert.equal(given.status, 200);
  assert.equal(siteNow(env).status, 'trialing');
  assert.deepEqual(await listed(env, 'wants_days'), []);
  assert.deepEqual(await stoppedOf(env), { ask: false, reason: null, days_asked_at: null, ended_at: null });
  // Neither route, nor the days being given, wrote to the customer.
  onlyToOperator(mail);
  assert.equal(alerts(mail).length, 1);
});

test('B17 the leaving questions off, or no card kept: both routes answer "off", nothing is read or written, and /cloud/me says nothing of it', { skip: d1Skip }, async () => {
  for (const off of [{ LEAVING_QUESTIONS: 'off' }, { LEAVING_QUESTIONS: undefined }, { LEAVING_QUESTIONS: 'On' }, { CUSTOMER_CARD: 'off' }]) {
    const { env, kv, mail } = world(off);
    ended(env);
    for (const [path, data] of [['/cloud/sites/stopped', { site: 'site-1', reason: 'price', note: 'x' }], ['/cloud/sites/more-days', { site: 'site-1' }], ['/cloud/sites/stopped', { site: 'nope', reason: 'nothing' }]]) {
      assert.deepEqual(await post(env, path, data), { status: 200, body: OFF }, JSON.stringify(off));
    }
    const me = await get(env, '/cloud/me');
    assert.equal('stopped' in me.sites[0], false, 'the site row reads as it did');
    assert.deepEqual([lines(env), card(env), mail.out.length, marks(kv), marks(kv, 'asks:'), activity(env, 'said_why').length, activity(env, 'asked_operator').length], [[], {}, 0, [], [], 0, 0]);
  }
  // Nobody signed in.
  const { env } = world({ ...BRING });
  for (const path of ['/cloud/sites/stopped', '/cloud/sites/more-days', '/cloud/account/set-up']) {
    assert.deepEqual(await post(env, path, { site: 'site-1', reason: 'price', address: 'example.com', mine: true }, null), { status: 401, body: { error: 'not signed in' } });
  }
  // A database the card's tables have not reached: "not ready", and the page goes on.
  const early = world({ d1: { upTo: schemaFiles().findIndex(f => /0028_customer_card\.sql$/.test(f)) } });
  ended(early.env);
  for (const [path, data] of [['/cloud/sites/stopped', { site: 'site-1', reason: 'price' }], ['/cloud/sites/more-days', { site: 'site-1' }]]) {
    assert.deepEqual(await post(early.env, path, data), { status: 200, body: { ok: true, recorded: false, reason: 'not_ready' } });
  }
  assert.equal('stopped' in (await get(early.env, '/cloud/me')).sites[0], false);
});

// ─── Set it up for me ─────────────────────────────────────────────────────────

test('B29 B30 "send me your site\'s link": one line, one alert, a line on the operator\'s list, and no copy and no site; refusals are bring\'s own; the line leaves once a site is on the account', { skip: d1Skip }, async () => {
  const { env, kv, mail } = world({ ...BRING });
  assert.deepEqual(await setUpFor(env, 'acct-ben'), { on: true, asked_at: null, address: null });
  const out = await post(env, '/cloud/account/set-up', { address: 'example.com', mine: true });
  const { asked_at: at, address } = out.body;
  assert.deepEqual(out, { status: 200, body: { ok: true, recorded: true, asked_at: at, address } });
  assert.match(address, /^https:\/\/example\.com\/?$/);
  assert.deepEqual(lines(env), [{ kind: 'wants_setup', text: address, by: 'person', via: null, site_id: null }]);
  const id = env.kiln_cloud.row('SELECT id FROM customer_log').id;
  assert.deepEqual(subjects(mail), [`Kiln: @ben-example asked to be set up (${address})`]);
  assert.equal(body(alerts(mail)[0]).at(-1), `Copy it in for them, or write to them: ${ADMIN}`);
  assert.deepEqual(marks(kv), [`oalert:wants_setup:acct-ben:${id}`]);
  assert.deepEqual(activity(env, 'asked_operator').map(a => JSON.parse(a.detail)), [{ step: 'set_up' }]);
  assert.deepEqual([env.kiln_cloud.row('SELECT COUNT(*) AS n FROM conversions').n, env.kiln_cloud.row('SELECT COUNT(*) AS n FROM sites').n], [0, 0], 'no copy was started and no site made');
  assert.deepEqual(await setUpFor(env, 'acct-ben'), { on: true, asked_at: at, address });
  const [line, ...rest] = await hushed(() => listed(env, 'wants_setup'));
  assert.equal(rest.length, 0);
  assert.deepEqual([line.key, line.label, line.draft, line.site_address, line.asked_at, line.site_id], [`wants_setup:acct-ben:-:${at}`, 'Asked to be set up', 'blank', address, at, null]);
  assert.match(line.detail, new RegExp(`^Sent ${address.replace(/[.\\/]/g, '\\$&')} on [A-Z][a-z]+ \\d+ and asked to have it set up: copy it in for them, or write to them at ben@example\\.com\\.$`));

  // Refused with bring's own sentences, and nothing more is written.
  const no = async (data, status, code) => { const r = await post(env, '/cloud/account/set-up', data); assert.deepEqual([r.status, r.body.code, r.body.error], [status, code, bringSentence(code)], JSON.stringify(data)); };
  await no({ address: 'example.com' }, 400, 'not_mine');
  await no({ address: 'example.com', mine: 'yes' }, 400, 'not_mine');
  await no({ address: 'app.example', mine: true }, 400, 'kiln_own');
  await no({ mine: true }, 400, 'no_address');
  for (const hostile of ['javascript:alert(1)', '<script>alert(1)</script>', 'https://ada:secret@example.com', 'example.com\r\nBcc: someone@example.com']) {
    const r = await post(env, '/cloud/account/set-up', { address: hostile, mine: true });
    assert.equal(r.status, 400, hostile);
    assert.equal(r.body.error, bringSentence(r.body.code), 'one of bring\'s sentences');
  }
  // The same address again is not a second ask.
  assert.deepEqual(await post(env, '/cloud/account/set-up', { address: 'https://example.com', mine: true }), { status: 200, body: { ok: true, recorded: false, reason: 'already', asked_at: at } });
  assert.deepEqual([lines(env).length, alerts(mail).length], [1, 1]);
  // Three a day: the fourth is refused.
  for (const next of ['two.example.com', 'three.example.com']) assert.equal((await post(env, '/cloud/account/set-up', { address: next, mine: true })).body.recorded, true);
  const fourth = await post(env, '/cloud/account/set-up', { address: 'four.example.com', mine: true });
  assert.deepEqual([fourth.status, fourth.body.code], [429, 'asked_often']);
  assert.deepEqual([lines(env).length, alerts(mail).length, (await hushed(() => listed(env, 'wants_setup'))).length], [3, 3, 1]);
  onlyToOperator(mail);

  // A site is on the account (the operator copied it in): the line leaves the list.
  club(env, { created_at: Date.now() + 1000 });
  assert.deepEqual(await hushed(() => listed(env, 'wants_setup')), []);
  onlyToOperator(mail);
});

test('"set it up for me" off, or without what it stands on: the route answers "off" and writes nothing', { skip: d1Skip }, async () => {
  for (const off of [{ ...BRING, SET_UP_FOR_ME: 'off' }, { ...BRING, SET_UP_FOR_ME: undefined }, { ...BRING, OPERATOR_NAME: '' }, { ...BRING, CUSTOMER_CARD: 'off' }, { ...BRING, CONVERT_SECRET: '' }, {}]) {
    const { env, kv, mail } = world(off);
    assert.deepEqual(await post(env, '/cloud/account/set-up', { address: 'example.com', mine: true }), { status: 200, body: OFF }, JSON.stringify(off));
    assert.deepEqual(await post(env, '/cloud/account/set-up', { address: 'javascript:alert(1)' }), { status: 200, body: OFF });
    assert.equal(await setUpFor(env, 'acct-ben'), null);
    assert.deepEqual([lines(env), mail.out.length, marks(kv), activity(env, 'asked_operator').length], [[], 0, [], 0]);
  }
  // With no way to copy a site in, /cloud/me says nothing of it.
  const { env } = world();
  assert.equal('set_up' in (await get(env, '/cloud/me')), false);
});

// ─── What they told Stripe ────────────────────────────────────────────────────

const sign = (text, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${text}`).digest('hex')}`;
let seq = 0, tick = Math.floor(Date.now() / 1000) - 600;
/** A notice from Stripe, each made a second after the one before. */
const event = (type, object, { id = `evt_asks_${++seq}` } = {}) => JSON.stringify({ id, object: 'event', type, created: ++tick, data: { object } });
const webhook = (env, text, signature = sign(text)) => quiet(() => worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: signature ? { 'Stripe-Signature': signature } : {}, body: text }), env));
async function deliver(env, text) {
  const res = await webhook(env, text);
  assert.equal(res.status, 200);
  return res.json();
}
const END = Math.floor((Date.now() + 30 * DAY) / 1000);
const subscription = (over = {}) => ({
  id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', cancel_at_period_end: false, cancel_at: null, ended_at: null,
  metadata: { site_id: 'site-1' }, items: { data: [{ current_period_end: END, price: { id: 'price_cloud_m' } }] }, ...over,
});
const cancelling = (details) => subscription({ cancel_at_period_end: true, cancel_at: END, cancellation_details: details });
const WHY = { reason: 'cancellation_requested', feedback: 'too_expensive', comment: 'too much for one page' };
const NO_WHY = { reason: null, feedback: null, comment: null };
const ADDED = Date.now() - 30 * DAY;
/** ben pays for his site. */
function paying(extra = {}) {
  const w = world(extra);
  club(w.env, { status: 'active', created_at: ADDED });   // the same moment in every world, so two worlds' sites can be compared whole
  w.env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = 'sub_1', stripe_customer_id = 'cus_1' WHERE id = 'site-1'");
  return w;
}

test('Stripe\'s words: each standard reason is one of the card\'s, and nothing else is', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(STRIPE_REASONS).map(([word, [code]]) => [word, code])), {
    too_expensive: 'price', missing_features: 'missing_feature', switched_service: 'chose_other', unused: 'got_what_i_needed',
    too_complex: 'too_hard_to_set_up', low_quality: 'something_broke', customer_service: 'other', other: 'other',
  });
  for (const [code] of Object.values(STRIPE_REASONS)) assert.ok(LEFT_REASONS.some(r => r.code === code), code);
});

test('B19 a cancel that carries the reason: the card says it with their comment, one line "via stripe", and the one "is cancelling" alert carries it; with no reason the cancel is recorded as before', { skip: d1Skip }, async () => {
  const { env, kv, mail } = paying();
  await deliver(env, event('customer.subscription.updated', cancelling(WHY)));
  assert.deepEqual(card(env), { left_reason: 'price', left_note: 'too much for one page' });
  assert.deepEqual(lines(env), [{ kind: 'left_reason', text: 'price: too much for one page', by: 'person', via: 'stripe', site_id: 'site-1' }]);
  assert.equal(alerts(mail).length, 1);
  assert.match(subject(alerts(mail)[0]), /^Kiln: @ben-example is cancelling Rowing Club \(paid until .+\)$/);
  const said = body(alerts(mail)[0]);
  assert.ok(said.includes('They told Stripe: It\'s too expensive. too much for one page'), said.join(' | '));
  assert.equal(said.at(-1), `Their answer is on their card: ${ADMIN}`);
  assert.deepEqual(marks(kv).map(k => k.split(':').slice(0, 4).join(':')), ['oalert:cancelling:site-1:sub_1', 'oalert:said_why:site-1:sub_1']);
  assert.match(kv.map.get('cancelwhy:site-1:sub_1'), /^price:[0-9a-f]{16}$/, 'the mark holds the reason and a hash, not their words');
  assert.ok(Math.abs(kv.expires.get('cancelwhy:site-1:sub_1') - (Date.now() / 1000 + 400 * 86400)) < 120, 'kept 400 days');
  assert.deepEqual(activity(env, 'said_why').map(a => JSON.parse(a.detail)), [{ reason: 'price', way: 'stripe' }]);
  assert.ok(!JSON.stringify(rows(env, 'SELECT * FROM activity')).includes('too much'), 'the comment is not in the activity record');
  onlyToOperator(mail);

  // The same notice with the three fields empty: the cancel as it always was, and no reason.
  const plain = paying();
  await deliver(plain.env, event('customer.subscription.updated', cancelling(NO_WHY)));
  assert.deepEqual([card(plain.env), lines(plain.env), marks(plain.kv, 'cancelwhy:'), activity(plain.env, 'said_why').length], [{}, [], [], 0]);
  assert.equal(body(alerts(plain.mail)[0]).at(-1), `Write and ask why, and keep the answer on their card: ${ADMIN}`);
  assert.ok(!alerts(plain.mail)[0].raw.includes('They told Stripe'));
  assert.deepEqual(siteNow(plain.env), siteNow(env), 'the site stands the same either way');
  assert.equal(siteNow(env).status, 'canceled');
  assert.equal(siteNow(env).access_until, END * 1000);
});

test('B20 the reason in a later notice: kept then, with one "said why" alert and no second "is cancelling"; the same answer again writes nothing; a changed one adds a line; resuming clears the card', { skip: d1Skip }, async () => {
  const { env, kv, mail } = paying();
  await deliver(env, event('customer.subscription.updated', cancelling({ ...NO_WHY, reason: 'cancellation_requested' })));
  assert.deepEqual([card(env), lines(env), alerts(mail).length], [{}, [], 1]);
  const second = event('customer.subscription.updated', cancelling(WHY));
  await deliver(env, second);
  assert.deepEqual(card(env), { left_reason: 'price', left_note: 'too much for one page' });
  assert.equal(lines(env).length, 1);
  assert.deepEqual(subjects(mail).map(s => s.replace(/ \(paid until .+\)$/, '')), ['Kiln: @ben-example is cancelling Rowing Club', 'Kiln: @ben-example said why they cancelled (It\'s too expensive)']);
  assert.ok(body(alerts(mail)[1]).includes('They wrote: too much for one page'));
  // Delivered twice, said again in a new notice, and said once more when the subscription ends: one line, two alerts.
  assert.equal((await deliver(env, second)).replayed, true);
  await deliver(env, event('customer.subscription.updated', cancelling(WHY)));
  await deliver(env, event('customer.subscription.deleted', subscription({ status: 'canceled', ended_at: END, cancellation_details: WHY })));
  assert.deepEqual([lines(env).length, alerts(mail).length, activity(env, 'said_why').length], [1, 2, 1]);
  onlyToOperator(mail);

  // A changed answer rewrites the card and adds a line. The operator is not told a second time.
  const changed = paying();
  await deliver(changed.env, event('customer.subscription.updated', cancelling(WHY)));
  await deliver(changed.env, event('customer.subscription.updated', cancelling({ ...WHY, feedback: 'missing_features', comment: 'no shop' })));
  assert.deepEqual(card(changed.env), { left_reason: 'missing_feature', left_note: 'no shop' });
  assert.deepEqual(lines(changed.env).map(l => [l.text, l.via]), [['price: too much for one page', 'stripe'], ['missing_feature: no shop', 'stripe']]);
  assert.equal(alerts(changed.mail).length, 1);
  // They resume before the end: the card's reason from this cancel is cleared, the lines stay, the mark goes.
  await deliver(changed.env, event('customer.subscription.updated', subscription()));
  assert.deepEqual(card(changed.env), { left_reason: null, left_note: null });
  assert.equal(lines(changed.env).length, 2);
  assert.deepEqual(marks(changed.kv, 'cancelwhy:'), []);
  assert.equal(siteNow(changed.env).status, 'active');
  // A reason the operator has since written over is theirs to keep.
  const kept = paying();
  await deliver(kept.env, event('customer.subscription.updated', cancelling(WHY)));
  kept.env.kiln_cloud.exec("UPDATE customer_card SET left_reason = 'not_now', left_note = 'back in spring' WHERE account_id = 'acct-ben'");
  await deliver(kept.env, event('customer.subscription.updated', subscription()));
  assert.deepEqual(card(kept.env), { left_reason: 'not_now', left_note: 'back in spring' });
  assert.deepEqual(marks(kept.kv, 'cancelwhy:'), []);
});

test('B21 a subscription that ends over a failed payment says nothing; a word Stripe sends that Kiln does not know is kept as "other", never as it came; a comment is kept as text, cut to 280', { skip: d1Skip }, async () => {
  const told = async (details, extra) => { const w = paying(extra); await deliver(w.env, event('customer.subscription.updated', cancelling(details))); return w; };
  for (const details of [{ reason: 'payment_failed', feedback: null, comment: null }, { reason: 'payment_failed', feedback: 'too_expensive', comment: 'card expired' }, { reason: 'cancellation_requested', feedback: '', comment: '   ' }, null, 'cancellation_requested']) {
    const w = await told(details);
    assert.deepEqual([card(w.env), lines(w.env), marks(w.kv, 'cancelwhy:')], [{}, [], []], JSON.stringify(details));
  }
  for (const word of ['weird_new_word', 'constructor', '__proto__', '<script>alert(1)</script>']) {
    const w = await told({ reason: 'cancellation_requested', feedback: word, comment: null });
    assert.deepEqual(card(w.env), { left_reason: 'other', left_note: null }, word);
    assert.deepEqual(lines(w.env).map(l => l.text), ['other']);
    const everything = JSON.stringify([rows(w.env, 'SELECT * FROM customer_log'), rows(w.env, 'SELECT * FROM customer_card'), rows(w.env, 'SELECT * FROM activity'), [...w.kv.map.entries()].filter(([k]) => !k.startsWith('stripeevt:')), w.mail.out]);
    assert.ok(!everything.includes(word), `${word} is kept nowhere`);
  }
  // A comment with no reason picked, hostile, with line breaks and too long.
  const HOSTILE = '<img src=x onerror=alert(1)>\n\'; DROP TABLE customer_card; --';
  const long = await told({ reason: 'cancellation_requested', feedback: null, comment: `${HOSTILE} ${'x'.repeat(400)}` });
  const note = card(long.env).left_note;
  assert.equal(card(long.env).left_reason, 'other');
  assert.equal(note.length, 280);
  assert.ok(note.startsWith('<img src=x onerror=alert(1)> \'; DROP TABLE customer_card; -- xxx'), 'kept as text, its line break one space');
  assert.equal(long.env.kiln_cloud.row("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'customer_card'").n, 1);
  assert.ok(!JSON.stringify(rows(long.env, 'SELECT * FROM activity')).includes('DROP TABLE'));
  // The piece off: the cancel goes through and nothing of the reason is kept or said.
  const off = await told(WHY, { LEAVING_QUESTIONS: 'off' });
  assert.deepEqual([card(off.env), lines(off.env), marks(off.kv, 'cancelwhy:'), marks(off.kv).map(k => k.split(':')[1])], [{}, [], [], ['cancelling']]);
  assert.ok(!alerts(off.mail)[0].raw.includes('They told Stripe'));
  assert.equal(siteNow(off.env).status, 'canceled');
});

test('B22 the recorder failing changes nothing about the cancel; a notice that is not signed, or comes twice, changes nothing', { skip: d1Skip }, async () => {
  // No table to keep the reason in: Stripe is answered and the site stands exactly as it does with the piece off.
  const broken = paying(), control = paying({ LEAVING_QUESTIONS: 'off' });
  broken.env.kiln_cloud.exec('DROP TABLE customer_card');
  const answered = await hushed(() => deliver(broken.env, event('customer.subscription.updated', cancelling(WHY))));
  await deliver(control.env, event('customer.subscription.updated', cancelling(WHY)));
  assert.equal(answered.ok, true);
  assert.deepEqual(siteNow(broken.env), siteNow(control.env));
  assert.equal(siteNow(broken.env).status, 'canceled');
  assert.deepEqual(marks(broken.kv, 'cancelwhy:'), []);
  assert.equal(alerts(broken.mail).length, 1, 'the cancel is still said');
  assert.ok(!alerts(broken.mail)[0].raw.includes('They told Stripe'));

  // Not signed by Stripe, signed with another secret, or with no signature: refused, and nothing is kept.
  const { env, kv } = paying();
  const text = event('customer.subscription.updated', cancelling(WHY));
  for (const signature of [`t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`, `t=1,v1=${createHmac('sha256', 'whsec_other').update(`1.${text}`).digest('hex')}`, null]) {
    const res = await hushed(() => webhook(env, text, signature));
    assert.equal(res.status, 400);
  }
  assert.deepEqual([card(env), lines(env), marks(kv, 'cancelwhy:'), siteNow(env).status], [{}, [], [], 'active']);
  // The real one, then the same notice again: once.
  await deliver(env, text);
  assert.equal((await deliver(env, text)).replayed, true);
  assert.deepEqual([lines(env).length, activity(env, 'said_why').length], [1, 1]);
});

// ─── The operator's list, as pure conditions ──────────────────────────────────

const NOW = Date.UTC(2026, 11, 3, 15);
const ben = (over = {}) => ({ id: 'acct-ben', who: '@ben-example', address: 'ben@example.com', login: 'ben-example', since: NOW - 40 * DAY, last_seen: NOW - DAY, sites: [], ...over });
const stopped = (over = {}) => ({ id: 'site-1', label: 'Rowing Club', status: 'canceled', trial_ends: null, trial_ended: NOW - 2 * DAY, added: NOW - 9 * DAY, set_up: 'ready to edit', last_publish: null, ...over });
const need = (p, kind, opts = {}) => needsFor(p, { now: NOW, timeZone: 'UTC', recorded: true, ...opts }).map(l => l.row).filter(r => r.kind === kind);
const asksOf = (over = {}) => ({ days: [], setup: null, given: new Map(), ...over });

test('the list: an ask for 7 more days shows until the days are given, the site is paid for or the operator writes; it says when days were given before', () => {
  const at = NOW - DAY;
  const days = [{ site_id: 'site-1', at }];
  const [line] = need(ben({ sites: [stopped()] }), 'wants_days', { asks: asksOf({ days }) });
  assert.deepEqual(line, { kind: 'wants_days', account_id: 'acct-ben', site_id: 'site-1', key: `wants_days:acct-ben:site-1:${at}`, who: '@ben-example', label: 'Asked for 7 more days',
    detail: 'Asked for 7 more free days for Rowing Club on December 2: give them with 7 more days, or write to them at ben@example.com.', draft: 'more_days_given', more_days: true, asked_at: at });
  // It shows beside the line about the trial that ended.
  assert.deepEqual(needsFor(ben({ sites: [stopped()] }), { now: NOW, recorded: true, asks: asksOf({ days }) }).map(l => l.kind), ['wants_days', 'trial_ended']);
  assert.equal(need(ben({ sites: [stopped()] }), 'wants_days', { asks: asksOf({ days, given: new Map([['site-1', NOW - 10 * DAY]]) }) })[0].detail,
    'Asked for 7 more free days for Rowing Club on December 2: give them with 7 more days, or write to them at ben@example.com. They were given 7 more days on November 23 already.');
  assert.match(need(ben({ address: null, sites: [stopped()] }), 'wants_days', { asks: asksOf({ days }) })[0].detail, /: give them with 7 more days, or reach them on GitHub as @ben-example\.$/);
  assert.match(need(ben({ address: null, login: null, sites: [stopped()] }), 'wants_days', { asks: asksOf({ days }) })[0].detail, /: give them with 7 more days\.$/);
  // No line: nothing asked, asked before this end (the days were given and ran out again), on free days again, paid for, written to or called since, another person's site.
  const none = (p, opts) => assert.deepEqual(need(p, 'wants_days', opts), []);
  none(ben({ sites: [stopped()] }), {});
  none(ben({ sites: [stopped()] }), { asks: null });
  none(ben({ sites: [stopped()] }), { asks: asksOf({ days: [{ site_id: 'site-1', at: NOW - 3 * DAY }] }) });
  none(ben({ sites: [stopped({ status: 'trialing', trial_ended: null, trial_ends: NOW + 6 * DAY })] }), { asks: asksOf({ days }) });
  none(ben({ sites: [stopped({ status: 'active', trial_ended: null, paying: true })] }), { asks: asksOf({ days }) });
  none(ben({ sites: [stopped()] }), { asks: asksOf({ days }), at: { wrote: at + 1 } });
  none(ben({ sites: [stopped()] }), { asks: asksOf({ days }), at: { call: at + 1 } });
  none(ben({ sites: [stopped()] }), { asks: asksOf({ days: [{ site_id: 'site-9', at }] }) });
  // Written to before the ask: the ask still stands.
  assert.equal(need(ben({ sites: [stopped()] }), 'wants_days', { asks: asksOf({ days }), at: { wrote: at - 1 } }).length, 1);
});

test('the list: an ask to be set up shows for a month, until a site is on the account or the operator writes', () => {
  const at = NOW - DAY;
  const setup = { at, address: 'https://example.com/' };
  const [line] = need(ben(), 'wants_setup', { asks: asksOf({ setup }) });
  assert.deepEqual(line, { kind: 'wants_setup', account_id: 'acct-ben', site_id: null, key: `wants_setup:acct-ben:-:${at}`, who: '@ben-example', label: 'Asked to be set up',
    detail: 'Sent https://example.com/ on December 2 and asked to have it set up: copy it in for them, or write to them at ben@example.com.', draft: 'blank', asked_at: at, site_address: 'https://example.com/' });
  assert.match(need(ben({ address: null, login: null }), 'wants_setup', { asks: asksOf({ setup }) })[0].detail, /asked to have it set up: copy it in for them\.$/);
  // A site they had before the ask does not answer it.
  assert.equal(need(ben({ sites: [stopped()] }), 'wants_setup', { asks: asksOf({ setup }) }).length, 1);
  assert.equal(need(ben(), 'wants_setup', { asks: asksOf({ setup: { ...setup, at: NOW - 30 * DAY + 1000 } }) }).length, 1, 'the last day of the month');
  const none = (p, opts) => assert.deepEqual(need(p, 'wants_setup', opts), []);
  none(ben(), {});
  none(ben(), { asks: asksOf({ setup: { ...setup, at: NOW - 30 * DAY } }) });
  none(ben({ sites: [stopped({ added: at + 1000, status: 'trialing', trial_ended: null, trial_ends: NOW + 6 * DAY })] }), { asks: asksOf({ setup }) });
  none(ben(), { asks: asksOf({ setup }), at: { wrote: at + 1 } });
  none(ben(), { asks: asksOf({ setup }), at: { call: at + 1 } });
});

test('the list: "not set up" says where their site is when they said, and "nothing published" says whether the editor was ever opened, where that is counted', () => {
  const fresh = (over = {}) => ben({ since: NOW - 5 * DAY, ...over });
  const base = 'Signed up 5 days ago and has not added a site: write to them at ben@example.com and ask what stopped them.';
  const said = (site_now) => need(fresh(site_now === undefined ? {} : { site_now }), 'not_set_up')[0].detail;
  assert.equal(said(undefined), base);
  assert.equal(said(null), base);
  assert.equal(said('weird'), base);
  assert.equal(said('constructor'), base);
  assert.equal(said('github'), `${base} They said their site is in a GitHub repository.`);
  assert.equal(said('files'), `${base} They said their site is files on their computer or a server.`);
  assert.equal(said('builder'), `${base} They said their site is on a site builder.`);
  assert.equal(said('ai'), `${base} They said their site is made with an AI tool.`);
  assert.equal(said('builder_or_ai'), `${base} They said their site is on a site builder or made with an AI tool.`);
  assert.equal(said('none'), `${base} They said they do not have a site yet.`);

  const open = (over = {}) => stopped({ status: 'trialing', trial_ended: null, trial_ends: NOW + 4 * DAY, added: NOW - 3 * DAY, ...over });
  const quietly = (over) => need(ben({ sites: [open(over)] }), 'not_published')[0].detail;
  assert.equal(quietly({}), 'Rowing Club was added 3 days ago and can be edited, but no change has been published: write to them at ben@example.com and suggest one small change.');
  assert.equal(quietly({ editor_days: 0 }), 'Rowing Club was added 3 days ago and can be edited, but the editor has never been opened: write to them at ben@example.com and show them where to start.');
  assert.equal(quietly({ editor_days: 3, editor_seen: NOW - DAY }), 'Rowing Club was added 3 days ago. The editor was opened on 3 days, last on December 2, and no change has been published: write to them at ben@example.com and ask where it got stuck.');
  assert.equal(quietly({ editor_days: 1 }), 'Rowing Club was added 3 days ago. The editor was opened on 1 day, and no change has been published: write to them at ben@example.com and ask where it got stuck.');
  // Opened once, more than 30 days ago: not "never", and no count to give.
  assert.equal(quietly({ editor_days: 0, editor_first: NOW - 40 * DAY }), 'Rowing Club was added 3 days ago and can be edited, but no change has been published: write to them at ben@example.com and suggest one small change.');
});

// ─── The drafts ───────────────────────────────────────────────────────────────

test('the drafts: "7 more days added" and "your site is copied in" exist, the list opens the first for an ask for days, and three drafts ask about the person who will edit', () => {
  assert.deepEqual(NEEDS.find(([kind]) => kind === 'wants_days'), ['wants_days', 'Asked for 7 more days', 'more_days_given']);
  for (const kind of ['more_days_given', 'copied_for_you']) assert.ok(DRAFT_KINDS.includes(kind), kind);
  for (const [, , draft] of NEEDS) assert.ok(DRAFT_KINDS.includes(draft), draft);
  assert.deepEqual(draftFor('more_days_given', { first: 'Ben', site_label: 'Rowing Club', day: 'December 10', operator: 'Ada' }), { subject: 'Your trial has been extended',
    text: 'Hi Ben!\n\nAs you asked, I\'ve switched your free trial for Rowing Club back on. It now runs until December 10, and you can edit your site again.\n\nIf there\'s anything I can help with while you try it, please reply to this email and let me know.\n\nThanks again for taking the time to explore Kiln!\n\nAda\nKiln' });
  assert.equal(draftFor('more_days_given', {}).text, 'Hi there!\n\nAs you asked, I\'ve switched your free trial for your site back on. It now runs for another week, and you can edit your site again.\n\nIf there\'s anything I can help with while you try it, please reply to this email and let me know.\n\nThanks again for taking the time to explore Kiln!');
  assert.deepEqual(draftFor('copied_for_you', { first: 'Ben', site_label: 'Rowing Club', copied_from: 'https://example.com/', dashboard: DASH, operator: 'Ada' }), { subject: 'Your site is in Kiln',
    text: `Hi Ben,\n\nI've copied https://example.com/ into Kiln for you. It is on your dashboard: ${DASH}\n\nOpen it, click any outlined words, change them and press Publish. If anything came across wrong, reply and tell me.\n\nAda` });
  const ASK = 'You said someone else will edit the site. Is anything waiting on them?';
  for (const kind of DRAFT_KINDS) {
    const paragraphs = draftFor(kind, { first: 'Ben', site_label: 'Rowing Club', editors: 'someone_else', operator: 'Ada' }).text.split('\n\n');
    const asks = ['say_hello', 'not_set_up', 'check_in'].includes(kind);
    assert.equal(paragraphs.includes(ASK), asks, kind);
    if (asks) assert.deepEqual(paragraphs.slice(-3), [ASK, kind === 'check_in' ? 'Thank you for being a Kiln customer!' : 'Thanks again for taking the time to explore Kiln!', 'Ada\nKiln'], 'it ends the body, above the closing line and the name');
    // A note that goes by itself keeps to its own words: the question is the compose dialog's.
    assert.ok(!draftFor(kind, { site_label: 'Rowing Club', editors: 'someone_else', auto: true }).text.includes(ASK), kind);
    for (const editors of ['me', 'few', undefined]) assert.ok(!draftFor(kind, { editors }).text.includes(ASK), kind);
  }
  const opened = draftFor('not_published', { first: 'Ben', site_label: 'Rowing Club', editor_days: 2, dashboard: DASH }).text.split('\n\n');
  assert.equal(opened[1], 'I can see the editor was opened on Rowing Club, and nothing was published. Where did it get stuck? One line is plenty.');
  assert.deepEqual(opened.slice(-2), ['If anything doesn\'t look right, or you\'re not sure where to start, please reply and let me know. I\'m glad to help!', 'Thanks again for taking the time to explore Kiln!']);
  for (const editor_days of [0, undefined, null]) assert.match(draftFor('not_published', { site_label: 'Rowing Club', editor_days }).text.split('\n\n')[1], /^Rowing Club is set up in Kiln and ready to edit\.$/);
  // The automatic note says the same to everybody, whether or not the editor was opened.
  assert.match(draftFor('not_published', { site_label: 'Rowing Club', editor_days: 2, auto: true }).text.split('\n\n')[1], /^Rowing Club is set up in Kiln and ready to edit\.$/);
});

test('the compose page: its facts carry what the person said at first sign-in and the editor\'s days only while those pieces are on', { skip: d1Skip }, async () => {
  const on = world({ FIRST_QUESTIONS: 'on', EDITOR_DAYS: 'on' });
  club(on.env, { created_at: Date.now() - 3 * DAY, firstpass_at: Date.now() - 3 * DAY });
  on.env.kiln_cloud.exec("UPDATE accounts SET site_now = 'ai', editors = 'someone_else' WHERE id = 'acct-ben'");
  for (const [day, ago] of [['2026-12-01', 2], ['2026-12-02', 1]]) on.env.kiln_cloud.exec('INSERT INTO editor_days (site_id, day, at) VALUES (?, ?, ?)', 'site-1', day, Date.now() - ago * DAY);
  on.env.kiln_cloud.exec('INSERT INTO editor_days (site_id, day, at) VALUES (?, ?, ?)', 'site-1', '2026-10-01', Date.now() - 60 * DAY);
  const hello = await get(on.env, '/admin/cloud/write?account=acct-ben&kind=say_hello', 'tok');
  assert.deepEqual([hello.facts.site_now, hello.facts.editors, hello.facts.editor_days, hello.facts.publishes], ['ai', 'someone_else', 2, 0]);
  assert.ok(JSON.stringify(hello).includes('You said someone else will edit the site. Is anything waiting on them?'));
  const stuck = await get(on.env, '/admin/cloud/write?account=acct-ben&site=site-1&kind=not_published', 'tok');
  assert.ok(JSON.stringify(stuck).includes('I can see the editor was opened on Rowing Club, and nothing was published.'));
  const days = await get(on.env, '/admin/cloud/write?account=acct-ben&site=site-1&kind=more_days_given', 'tok');
  assert.ok(JSON.stringify(days).includes("I've switched your free trial for Rowing Club back on"));
  // Both off: the facts are what they were, whatever the columns hold.
  const off = world();
  club(off.env);
  off.env.kiln_cloud.exec("UPDATE accounts SET site_now = 'ai', editors = 'someone_else' WHERE id = 'acct-ben'");
  const plain = await get(off.env, '/admin/cloud/write?account=acct-ben&kind=say_hello', 'tok');
  for (const key of ['site_now', 'editors', 'editor_days', 'publishes', 'copied_from']) assert.equal(key in plain.facts, false, key);
  assert.ok(!JSON.stringify(plain).includes('someone else will edit'));
});

test('the operator\'s list repeats where a person with no site said their site is, read from their account by the overview: only while the first questions are on, and a database before 0029 still answers', { skip: d1Skip }, async () => {
  const base = 'Signed up 3 days ago and has not added a site: write to them at ben@example.com and ask what stopped them.';
  /** ben signed up three days ago, has no site, and said (or did not say) where his site is. */
  const detail = async (extra, site_now, change = "UPDATE accounts SET created_at = ?, site_now = ? WHERE id = 'acct-ben'") => {
    const { env } = world(extra);
    env.kiln_cloud.db.prepare(change).run(...[Date.now() - 3 * DAY - 60e3, site_now].slice(0, change.split('?').length - 1));
    const found = await listed(env, 'not_set_up');
    assert.equal(found.length, 1);
    return found[0].detail;
  };
  assert.equal(await detail({ FIRST_QUESTIONS: 'on' }, 'builder'), `${base} They said their site is on a site builder.`);
  assert.equal(await detail({ FIRST_QUESTIONS: 'on' }, 'none'), `${base} They said they do not have a site yet.`);
  assert.equal(await detail({ FIRST_QUESTIONS: 'on', CAMPAIGN_TAGS: 'on', CAME_FROM_PAGES: 'on' }, 'github'), `${base} They said their site is in a GitHub repository.`, 'with the pages read in the same statement');
  assert.equal(await detail({ FIRST_QUESTIONS: 'on' }, null), base, 'someone who said nothing: no sentence');
  // Off: what is on the account is not read, and the line is what it was.
  assert.equal(await detail({}, 'builder'), base);
  assert.equal(await detail({ FIRST_QUESTIONS: 'off' }, 'builder'), base);
  // On over a database that migration 0029 has not reached: the list is drawn without the sentence.
  const before = { d1: { upTo: schemaFiles().findIndex(f => /0029_engage_b\.sql$/.test(f)) } };
  assert.equal(await detail({ FIRST_QUESTIONS: 'on', ...before }, null, "UPDATE accounts SET created_at = ? WHERE id = 'acct-ben'"), base);
});
