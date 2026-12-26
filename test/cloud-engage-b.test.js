/**
 * The groundwork of what a customer is asked and what Kiln records by itself
 * (migration 0029, worker/engage.js): the columns and the table, the
 * publishes there already were, the seven settings and what each stands on,
 * the lists the pieces share, who runs Kiln on /cloud/me, and the by-hand
 * delete. The pieces themselves have their own tests.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { fakeD1, cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';
import { ACTIVITY_KINDS, smallDetail } from '../worker/activity.js';
import { LEFT_REASONS, LOG_KINDS, LOG_VIA, CONTACT_KINDS, ADD_KINDS, addLine } from '../worker/customer-card.js';
import { NEEDS, ALWAYS, NEED_KEY_RE } from '../worker/needs.js';
import { DRAFT_KINDS } from '../worker/operator-write.js';
import * as engage from '../worker/engage.js';

const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const columns = (d1, table) => d1.db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
/** `BEFORE` is a database migration 0029 has not reached, `WITH` one it has just reached. */
const AT = schemaFiles().findIndex(f => /0029_engage_b\.sql$/.test(f));
const BEFORE = { upTo: AT }, WITH = { upTo: AT + 1 };
const file0029 = () => schemaFiles()[AT];
/** One row, as a plain object. */
const got = (d1, sql) => ({ ...d1.row(sql) });

test('migration 0029: nine columns on accounts, two on sites, one on conversions, two on the customer\'s card, and the table of editor days', { skip: d1Skip }, () => {
  assert.ok(AT > 0, 'the file is there');
  const before = fakeD1(BEFORE), after = fakeD1(WITH);
  const added = (table) => columns(after, table).filter(c => !columns(before, table).includes(c));
  assert.deepEqual(added('accounts'), ['site_now', 'editors', 'heard', 'welcomed_at', 'email_pending', 'email_pending_at', 'email_confirmed_at', 'landing_page', 'referrer']);
  assert.deepEqual(added('sites'), ['publishes', 'first_publish']);
  assert.deepEqual(added('conversions'), ['by_operator']);
  assert.deepEqual(added('customer_card'), ['off_list', 'same_as']);   // why an account is left off the operator's list, and the person's other account
  assert.deepEqual(columns(before, 'editor_days'), []);
  assert.deepEqual(columns(after, 'editor_days'), ['site_id', 'day', 'at']);
  // One row for a site and a day, however often its editor was opened that day.
  after.exec("INSERT INTO editor_days (site_id, day, at) VALUES ('site-1', '2026-12-01', 1)");
  after.exec("INSERT INTO editor_days (site_id, day, at) VALUES ('site-1', '2026-12-02', 2)");
  assert.throws(() => after.exec("INSERT INTO editor_days (site_id, day, at) VALUES ('site-1', '2026-12-01', 3)"), /UNIQUE|PRIMARY/i);
  after.exec("INSERT OR IGNORE INTO editor_days (site_id, day, at) VALUES ('site-1', '2026-12-01', 3)");
  assert.deepEqual(got(after, "SELECT COUNT(*) AS n, MIN(at) AS first FROM editor_days WHERE day = '2026-12-01'"), { n: 1, first: 1 });
  // Everything new is empty until its piece writes it.
  const env = { kiln_cloud: after };
  addAccount(env, { id: 'acct-1', github_login: 'ada' }); addSite(env);
  assert.deepEqual(got(after, "SELECT site_now, editors, heard, welcomed_at, email_pending, email_pending_at, email_confirmed_at, landing_page, referrer FROM accounts WHERE id = 'acct-1'"),
    { site_now: null, editors: null, heard: null, welcomed_at: null, email_pending: null, email_pending_at: null, email_confirmed_at: null, landing_page: null, referrer: null });
  assert.deepEqual(got(after, "SELECT publishes, first_publish FROM sites WHERE id = 'site-1'"), { publishes: null, first_publish: null });
});

test('migration 0029: counts the publishes there already were, and run a second time by hand stops at its first line', { skip: d1Skip }, () => {
  const d1 = fakeD1(BEFORE), env = { kiln_cloud: d1 };
  addAccount(env, { id: 'acct-1', github_login: 'ada' });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example' });
  addSite(env, { id: 'site-lines', last_publish: 900 });                                             // three published lines
  addSite(env, { id: 'site-before', repo: 'ada/shop', origin: 'https://shop.example', last_publish: 700 });   // published before the record was kept
  addSite(env, { id: 'site-never', repo: 'ada/new', origin: 'https://new.example' });               // never published
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/shop', origin: 'https://ben.example' });
  const line = (at, site_id, kind, account_id = 'acct-1') => d1.exec('INSERT INTO activity (at, account_id, site_id, kind, "by") VALUES (?, ?, ?, ?, ?)', at, account_id, site_id, kind, 'person');
  line(500, 'site-lines', 'published'); line(300, 'site-lines', 'published'); line(900, 'site-lines', 'published');
  line(100, 'site-lines', 'site_added'); line(200, 'site-never', 'site_added'); line(250, null, 'published');
  line(400, 'site-ben', 'published', 'acct-ben');
  const sql = readFileSync(file0029(), 'utf8');
  d1.db.exec(sql);
  const counted = () => Object.fromEntries(d1.db.prepare('SELECT id, publishes, first_publish FROM sites').all().map(s => [s.id, [s.publishes, s.first_publish]]));
  assert.deepEqual(counted(), { 'site-lines': [3, 300], 'site-before': [1, 700], 'site-never': [null, null], 'site-ben': [1, 400] });
  // By hand a second time, after the service has counted on: the first line fails and nothing after it runs.
  d1.exec("UPDATE sites SET publishes = 9 WHERE id = 'site-lines'");
  d1.exec("UPDATE sites SET last_publish = 950 WHERE id = 'site-never'");
  assert.throws(() => d1.db.exec(sql), /duplicate column name: site_now/);
  assert.deepEqual(counted(), { 'site-lines': [9, 300], 'site-before': [1, 700], 'site-never': [null, null], 'site-ben': [1, 400] });
});

const KEEPS = { KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '1', KEEP_APP_KEY: 'k', HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: 's3cret' };
/** Everything a setting stands on, with every setting itself unset. */
const STANDING = Object.freeze({ kiln_cloud: {}, ...KEEPS, NOTIFY: { send: async () => {} }, CUSTOMER_MAIL_FROM: 'kiln@example.com', CUSTOMER_CARD: 'on', CAMPAIGN_TAGS: 'on', OPERATOR_NAME: 'Olive Example', FORMS_TURNSTILE_SITE_KEY: '0xSITE', FORMS_TURNSTILE_SECRET: 'fts' });
/** Each setting: what reads it, and what it does not work without. */
const READERS = {
  FIRST_QUESTIONS: [engage.firstQuestionsOn, []],
  ADDRESS_CONFIRM: [engage.addressConfirmOn, ['CUSTOMER_MAIL_FROM', 'NOTIFY']],
  LEAVING_QUESTIONS: [engage.leavingQuestionsOn, ['CUSTOMER_CARD']],
  CAME_FROM_PAGES: [engage.cameFromPagesOn, ['CAMPAIGN_TAGS']],
  EDITOR_DAYS: [engage.editorDaysOn, []],
  SET_UP_FOR_ME: [engage.setUpForMeOn, ['CUSTOMER_CARD', 'OPERATOR_NAME', 'CONVERT_SECRET', 'KEEP_ORG']],
  OPERATOR_COPY: [engage.operatorCopyOn, ['CONVERT_SECRET', 'KEEP_ORG']],
  AUTO_NOTES: [engage.autoNotesOn, ['CUSTOMER_CARD', 'NOTIFY', 'CUSTOMER_MAIL_FROM', 'OPERATOR_NAME']],
  REPLIES_IN: [engage.repliesInOn, ['CUSTOMER_CARD']],
  PROSPECTS: [engage.prospectsOn, ['NOTIFY', 'CUSTOMER_MAIL_FROM', 'OPERATOR_NAME']],
  CARD_EARLY: [engage.cardEarlyOn, []],
  USAGE_RECEIVER: [engage.usageReceiverOn, []],
  ONE_ACCOUNT: [engage.oneAccountOn, []],
  OWN_HOST_MOVE: [engage.ownHostMoveOn, []],
  FORMS: [engage.formsOn, ['NOTIFY', 'CUSTOMER_MAIL_FROM', 'FORMS_TURNSTILE_SITE_KEY', 'FORMS_TURNSTILE_SECRET']],
  CARD_FAILED_NOTE: [engage.cardFailedNoteOn, ['NOTIFY', 'CUSTOMER_MAIL_FROM']],
  WAITING_NOTICES: [engage.waitingNoticesOn, []],
};

test('the seventeen settings: each is on only when it is exactly "on", there is a database and what it stands on is there, and none turns another on', () => {
  assert.deepEqual([...engage.ENGAGE_SWITCHES], ['FIRST_QUESTIONS', 'ADDRESS_CONFIRM', 'LEAVING_QUESTIONS', 'CAME_FROM_PAGES', 'EDITOR_DAYS', 'SET_UP_FOR_ME', 'OPERATOR_COPY', 'AUTO_NOTES', 'REPLIES_IN', 'PROSPECTS', 'CARD_EARLY', 'USAGE_RECEIVER', 'ONE_ACCOUNT', 'OWN_HOST_MOVE', 'FORMS', 'CARD_FAILED_NOTE', 'WAITING_NOTICES']);
  assert.deepEqual(Object.keys(READERS), [...engage.ENGAGE_SWITCHES]);
  for (const [name, [isOn, needs]] of Object.entries(READERS)) {
    assert.equal(isOn({ ...STANDING, [name]: 'on' }), true, `${name} on`);
    for (const value of [undefined, 'off', 'ON', '', 'yes', '1', 'true']) assert.equal(isOn({ ...STANDING, [name]: value }), false, `${name}=${value}`);
    assert.equal(isOn({ ...STANDING, [name]: 'on', kiln_cloud: undefined }), false, `${name} with no database`);
    assert.equal(isOn(undefined), false);
    for (const need of needs) assert.equal(isOn({ ...STANDING, [name]: 'on', [need]: undefined }), false, `${name} without ${need}`);
    for (const [other, [otherOn]] of Object.entries(READERS)) if (other !== name) assert.equal(otherOn({ ...STANDING, [name]: 'on' }), false, `${name} does not turn ${other} on`);
  }
});

test('the ten settings: off in the configuration, said in each environment, and written down', () => {
  const toml = read('worker/wrangler.toml');
  const section = (head) => {
    const at = toml.indexOf(`\n${head}\n`);
    assert.ok(at >= 0, head);
    const rest = toml.slice(at + head.length + 2), end = rest.search(/^\[/m);
    return end < 0 ? rest : rest.slice(0, end);
  };
  const guide = read('ENVIRONMENTS.md');
  for (const name of engage.ENGAGE_SWITCHES) {
    assert.match(section('[vars]'), new RegExp(`^${name} = "off"$`, 'm'), `${name} at the top`);
    // AUTO_NOTES has a third value, "mine": the notes go only to the operator's own accounts; OWN_HOST_MOVE's "test" is the same idea.
    const third = { AUTO_NOTES: '|mine', OWN_HOST_MOVE: '|test' }[name] || '';
    for (const env of ['staging', 'production']) assert.match(section(`[env.${env}.vars]`), new RegExp(`^${name} = "(on|off${third})"$`, 'm'), `${name} in ${env}`);
    assert.match(guide, new RegExp('^\\| `' + name + '` \\| var \\| the switch for ', 'm'), `${name} in ENVIRONMENTS.md`);
    // Read in one place: a piece asks engage.js, never the environment.
    for (const f of ['worker/cloud.js', 'worker/index.js', 'worker/mail.js', 'worker/billing.js']) assert.ok(!read(f).includes(`env.${name}`), `${f} reads ${name} itself`);
  }
});

test('the answers of a piece that is off or not ready, and the sign of a database 0029 has not reached', { skip: d1Skip }, () => {
  assert.deepEqual(engage.OFF, { ok: true, recorded: false, reason: 'off' });
  assert.deepEqual(engage.NOT_READY, { ok: true, recorded: false, reason: 'not_ready' });
  assert.deepEqual(engage.NOT_RECORDING, { ok: true, recording: false });
  for (const answer of [engage.OFF, engage.NOT_READY, engage.NOT_RECORDING]) assert.ok(Object.isFrozen(answer));
  const old = fakeD1(BEFORE), now = fakeD1(WITH);
  const tried = (d1, sql) => { try { d1.row(sql); return null; } catch (e) { return e; } };
  for (const sql of ['SELECT welcomed_at FROM accounts LIMIT 1', 'SELECT publishes FROM sites LIMIT 1', 'SELECT day FROM editor_days LIMIT 1', 'SELECT by_operator FROM conversions LIMIT 1']) {
    assert.equal(engage.notReady(tried(old, sql)), true, sql);
    assert.equal(tried(now, sql), null, sql);
  }
  assert.equal(engage.notReady(new Error('UNIQUE constraint failed: editor_days.site_id, editor_days.day')), false);
  assert.equal(engage.notReady(undefined), false);
});

test('the lists the pieces share hold what the plan names, and nothing else was added', () => {
  assert.deepEqual([...LOG_KINDS], ['note', 'wrote', 'replied', 'call', 'came_for', 'left_reason', 'asked', 'wants_setup', 'wants_days']);
  // What a person asked for is not contact with them, and the operator cannot add it by hand.
  for (const kind of ['wants_setup', 'wants_days']) assert.ok(!CONTACT_KINDS.includes(kind) && !ADD_KINDS.includes(kind), kind);
  // wants_setup: why "set it up for me" did not copy by itself (SET_UP_AUTOMATIC): a refusal of the start, or why the copy failed.
  assert.deepEqual(LOG_VIA, { wrote: ['kiln', 'mail', 'auto', 'try', 'approved'], replied: ['mail'], left_reason: ['screen', 'stripe'],
    wants_setup: ['not_now', 'copied_often', 'one_unpaid', 'your_limit', 'too_many', 'no_job', 'not_started', 'half_made', 'not_set_up', 'bad_name', 'unreachable', 'blank', 'nothing', 'tool', 'no_answer'] });
  assert.deepEqual(LEFT_REASONS.map(r => r.code), ['price', 'missing_feature', 'too_hard_to_set_up', 'not_now', 'chose_other', 'got_what_i_needed', 'no_answer', 'something_broke', 'other']);
  assert.equal(LEFT_REASONS.find(r => r.code === 'something_broke').label, 'Something broke or was confusing');
  assert.deepEqual(ACTIVITY_KINDS.slice(-4), ['address_confirmed', 'said_why', 'asked_operator', 'operator_copied']);
  assert.equal(new Set(ACTIVITY_KINDS).size, ACTIVITY_KINDS.length);
  // Their details are words the record keeps as they are.
  for (const detail of [{ reason: 'something_broke', way: 'screen' }, { reason: 'price', way: 'stripe' }, { step: 'set_up' }, { step: 'more_days' }, { way: 'new' }, { way: 'again' }]) assert.deepEqual(JSON.parse(smallDetail(detail)), detail);
  assert.deepEqual(NEEDS.slice(0, 4).map(n => [...n]), [
    ['payment_failed', 'Payment failed', 'payment_failed'],
    ['wants_setup', 'Asked to be set up', 'blank'],
    ['wants_days', 'Asked for 7 more days', 'more_days_given'],
    ['follow_up_due', 'Follow-up due', 'blank'],
  ]);
  assert.equal(NEEDS.length, 15);
  assert.deepEqual([...ALWAYS], ['payment_failed', 'wants_setup', 'wants_days', 'follow_up_due', 'say_thanks']);
  for (const [, , draft] of NEEDS) assert.ok(DRAFT_KINDS.includes(draft), draft);
  for (const key of ['wants_days:acct-1:site-1:1764700000000', 'wants_setup:acct-1:-:1764700000000']) assert.match(key, NEED_KEY_RE);
});

test('the log: why a person left may say it came by the screen or by Stripe, what a person asked for is a line, and no other way is taken', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV(), { CUSTOMER_CARD: 'on' });
  addSite(env);
  for (const via of ['screen', 'stripe']) {
    const line = await addLine(env, { account_id: 'acct-1', site_id: 'site-1', kind: 'left_reason', text: 'price', by: 'person', via });
    assert.deepEqual([line.kind, line.by, line.via, line.site_id], ['left_reason', 'person', via, 'site-1']);
  }
  assert.equal((await addLine(env, { account_id: 'acct-1', kind: 'left_reason', text: 'not_now', by: 'operator' })).via, null);   // the operator filled it in
  for (const kind of ['wants_setup', 'wants_days']) assert.equal((await addLine(env, { account_id: 'acct-1', site_id: 'site-1', kind, text: kind === 'wants_setup' ? 'example.com' : null, by: 'person' })).kind, kind);
  for (const [kind, via] of [['left_reason', 'kiln'], ['left_reason', 'mail'], ['left_reason', 'email'], ['wrote', 'screen'], ['wrote', 'stripe'], ['note', 'stripe'], ['wants_days', 'screen'], ['asked', 'kiln']]) {
    await assert.rejects(addLine(env, { account_id: 'acct-1', kind, text: 'x', by: 'person', via }), /not a way a line of that kind comes/, `${kind} via ${via}`);
  }
  assert.equal(env.kiln_cloud.row('SELECT COUNT(*) AS n FROM customer_log').n, 5);
});

const me = async (env) => { const r = await worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok' } }), env); return { status: r.status, body: await r.json() }; };

test('/cloud/me says who runs Kiln by first name, null when nobody is named, and answers the same on a database 0029 has not reached', { skip: d1Skip }, async () => {
  await quiet(async () => {
    for (const [OPERATOR_NAME, first] of [['Olive Example', 'Olive'], ['Olive', 'Olive'], ['', null], [undefined, null]]) {
      const env = cloudEnv(fakeKV(), { OPERATOR_NAME });
      addSite(env);
      const { status, body } = await me(env);
      assert.equal(status, 200);
      assert.ok('run_by' in body);
      assert.equal(body.run_by, first, `OPERATOR_NAME=${OPERATOR_NAME}`);
      // No piece is built yet and every setting is off: none of their fields is there.
      for (const field of ['welcome', 'address', 'set_up']) assert.ok(!(field in body), field);
      for (const field of ['stopped', 'publishes']) assert.ok(!(field in body.sites[0]), field);
    }
    const env = cloudEnv(fakeKV(), { OPERATOR_NAME: 'Olive Example', d1: BEFORE });
    addSite(env);
    const { status, body } = await me(env);
    assert.deepEqual([status, body.run_by, body.sites.length, body.account.id], [200, 'Olive', 1, 'acct-1']);
  });
});

test('an account deleted by hand: the runbook\'s command leaves no row of 0029 behind, and nobody else\'s goes', { skip: d1Skip }, () => {
  const env = cloudEnv(fakeKV());   // ada, acct-1
  const d1 = env.kiln_cloud;
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com' });
  addSite(env);
  addSite(env, { id: 'site-2', repo: 'ada/shop', origin: 'https://shop.example' });
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/shop', origin: 'https://ben.example' });
  d1.exec("UPDATE accounts SET site_now = 'github', editors = 'few', heard = 'A friend said so', welcomed_at = 5, email_pending = 'ada@example.com', email_pending_at = 6, email_confirmed_at = 7, landing_page = 'example.com/pricing', referrer = 'news.example.com'");
  d1.exec('UPDATE sites SET publishes = 4, first_publish = 9');
  const opened = () => { for (const site of ['site-1', 'site-2', 'site-ben']) for (const day of ['2026-12-01', '2026-12-02']) d1.exec('INSERT OR IGNORE INTO editor_days (site_id, day, at) VALUES (?, ?, 1)', site, day); };
  const days = () => Object.fromEntries(d1.db.prepare('SELECT site_id, COUNT(*) AS n FROM editor_days GROUP BY site_id').all().map(r => [r.site_id, r.n]));
  opened();
  const command = RUNBOOK_HTML.match(/--command "(DELETE FROM activity[^"]*editor_days[^"]*)"/)[1];
  assert.ok(command.includes(" DELETE FROM editor_days WHERE site_id IN (SELECT id FROM sites WHERE account_id = 'ACCOUNT_ID'); DELETE FROM editor_days WHERE site_id NOT IN (SELECT id FROM sites); "));
  assert.ok(command.endsWith("DELETE FROM accounts WHERE id = 'ACCOUNT_ID' AND NOT EXISTS (SELECT 1 FROM sites WHERE account_id = 'ACCOUNT_ID'); UPDATE customer_card SET off_list = NULL, same_as = NULL WHERE same_as = 'ACCOUNT_ID' AND NOT EXISTS (SELECT 1 FROM accounts WHERE id = 'ACCOUNT_ID');"));
  const run = () => d1.db.exec(command.replaceAll('ACCOUNT_ID', 'acct-1'));
  // While a site remains: its days go, and the account and its sites stay.
  run();
  assert.deepEqual(days(), { 'site-ben': 2 });
  assert.equal(d1.row("SELECT COUNT(*) AS n FROM sites WHERE account_id = 'acct-1'").n, 2);
  assert.equal(d1.row("SELECT heard FROM accounts WHERE id = 'acct-1'").heard, 'A friend said so');
  // The order the runbook gives: the sites are removed first, and their days are no longer tied to any account.
  opened();
  d1.exec("DELETE FROM sites WHERE account_id = 'acct-1'");
  run();
  assert.deepEqual(days(), { 'site-ben': 2 });
  assert.equal(d1.row("SELECT COUNT(*) AS n FROM accounts WHERE id = 'acct-1'").n, 0);   // and with the row, the nine columns
  assert.deepEqual(got(d1, "SELECT heard, referrer FROM accounts WHERE id = 'acct-ben'"), { heard: 'A friend said so', referrer: 'news.example.com' });
  assert.deepEqual(got(d1, "SELECT publishes, first_publish FROM sites WHERE id = 'site-ben'"), { publishes: 4, first_publish: 9 });
  // The guide for people who run their own says the same statements.
  const guide = read('docs/deleting-data.md').replace(/\s+/g, ' ');
  for (const words of ["DELETE FROM editor_days WHERE site_id IN (SELECT id FROM sites WHERE account_id = '<id>');", 'DELETE FROM editor_days WHERE site_id NOT IN (SELECT id FROM sites);', 'D1 `editor_days`']) assert.ok(guide.includes(words), words);
});
