// One person, one account (worker/joins.js, migration 0034): the join of two
// accounts in one batch, which account stays, the key-value store afterwards,
// a joined account's sign-ins and stop links, and the rule for which addresses
// prove a person by themselves. Nothing calls the join from a route yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { keptAccount, joinAccounts, afterJoin, joinedAway, accountByOldToken, provedAddress, cleanAddress, mayAddWay } from '../worker/joins.js';
import { stopNotes } from '../worker/auto-notes.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';
import { fakeKV } from './worker-harness.js';
import { fakeD1, cloudEnv, addAccount, schemaFiles, d1Skip } from './d1-fake.js';

const K = 'acct-kept', J = 'acct-join', T = 1_800_000_000_000;
const TOKEN_J = 'j'.repeat(32), TOKEN_K = 'k'.repeat(32);

/** A row in any table: the NOT NULL columns a test does not give are filled with a placeholder. */
function seed(d1, table, values) {
  const row = { ...values };
  for (const c of d1.db.prepare(`PRAGMA table_info(${table})`).all()) {
    if (row[c.name] !== undefined || !c.notnull || c.dflt_value !== null || (c.pk && c.type === 'INTEGER')) continue;
    row[c.name] = /INT/i.test(c.type) ? 1 : 'x';
  }
  const cols = Object.keys(row);
  d1.exec(`INSERT INTO ${table} (${cols.map(c => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map(c => row[c]));
}
const account = (d1, id, over = {}) => seed(d1, 'accounts', { id, created_at: T, ...over });
const count = (d1, sql, ...a) => d1.row(sql, ...a).n;
const world = () => ({ kiln_cloud: fakeD1(), KILN: fakeKV() });

/** Every row of every table, to show that nothing changed. */
function snapshot(d1) {
  const tables = d1.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
  return Object.fromEntries(tables.map(t => [t, d1.db.prepare(`SELECT * FROM ${t}`).all().map(r => JSON.stringify(r)).sort()]));
}
const ACCOUNT_TABLES = ['sites', 'forwards', 'registrations', 'kept_starts', 'conversions', 'activity', 'security_log', 'customer_log', 'customer_card', 'uploads'];

/** The kept account pays (Google, a Stripe customer, a site with a subscription); the joined one is older and free (GitHub, an emailed-link address). */
function pair(env) {
  const d = env.kiln_cloud;
  account(d, K, { created_at: T, google_sub: 'g-1', google_email: 'ada@gmail.com', stripe_customer_id: 'cus_1', notes_token: TOKEN_K });
  account(d, J, { created_at: T - 1000, github_id: 42, github_login: 'ada', signin_email: 'ada@example.com', notes_token: TOKEN_J, notes_stopped_at: T - 50, notes_stopped_by: 'person', notes_paused_until: T + 500 });
  account(d, 'acct-3', { created_at: T });
  seed(d, 'sites', { id: 'site-k', account_id: K, repo: 'ada/paid', origin: 'https://paid.example', plan: 'cloud', status: 'active', created_at: T, stripe_subscription_id: 'sub_1' });
  seed(d, 'sites', { id: 'site-j', account_id: J, repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', status: 'active', created_at: T });
  seed(d, 'forwards', { site_id: 'site-j', account_id: J });
  seed(d, 'registrations', { id: 'reg-j', site_id: 'site-j', account_id: J, name: 'club.example', state: 'registered' });
  seed(d, 'kept_starts', { id: 'ks-j', account_id: J, at: T, site_id: 'site-j' });
  seed(d, 'uploads', { site_id: 'site-j', account_id: J, ukey: 'k-j-0123456789abcdef', created_at: T, updated_at: T });
  seed(d, 'conversions', { id: 'cv-j', site_id: 'site-j', account_id: J });
  seed(d, 'activity', { at: T, account_id: J, kind: 'signed_up', by: 'person' });
  seed(d, 'customer_log', { account_id: J, at: T, kind: 'note', text: 'a note', by: 'operator' });
  // One security-log line both have (added together), one only the joined account has (moved).
  seed(d, 'security_log', { hour: 5, kind: 'refused', account_id: J, site_id: 'site-j', detail: 'd', count: 2, first_at: 1, last_at: 2 });
  seed(d, 'security_log', { hour: 5, kind: 'refused', account_id: K, site_id: 'site-j', detail: 'd', count: 3, first_at: 1, last_at: 2 });
  seed(d, 'security_log', { hour: 6, kind: 'refused', account_id: J, site_id: 'site-j', detail: 'e', count: 1, first_at: 1, last_at: 2 });
  seed(d, 'customer_card', { account_id: K, came_for: 'from k' });
  seed(d, 'customer_card', { account_id: J, came_for: 'from j', left_note: 'note j', off_list: 'same_person', same_as: K });
  seed(d, 'customer_card', { account_id: 'acct-3', off_list: 'same_person', same_as: J });
  d.exec(`INSERT INTO gates (key, n, until) VALUES
    ('auto:hello:${J}:-', 1, 900), ('auto:hello:${K}:-', 1, 800), ('autoweek:${J}', 2, 100), ('autoweek:${K}', 1, 200),
    ('autorest:${J}', 1, 300), ('autofailed:${J}', 1, 300), ('autofail:auto:hello:${J}:-', 1, 300), ('asks:more_days:${J}:2026-12-05', 1, 300),
    ('oalert:auto_gave_up:auto:hello:${J}:-', 1, 300), ('auto:hello:acct-3:-', 1, 300)`);
  const kv = env.KILN.map;
  for (const [k, v] of [[`brought:${J}:old.example`, 'job'], [`keptup:${J}:ada/club`, '1'], [`keeplock:${J}`, '1'], [`welcomen:${J}:2026-12-05`, '1'],
    [`cghn:${J}:123`, '["x"]'], [`linkn:${J}:5`, '1'], [`addr-asks:${J}:2026-12-05`, '1'], [`nhide:send:${J}:site-j`, '1'], ['brought:acct-3:x', 'job'],
    ['csess:s-j', JSON.stringify({ account_id: J, login: 'ada', uid: 42 })], ['csess:s-k', JSON.stringify({ account_id: K, login: null, google: { sub: 'g-1' } })]]) kv.set(k, v);
}

// How many migration files up to and including 0034 (a later one may follow it).
const joinsAt = () => schemaFiles().findIndex(f => /0034_account_joins\.sql$/.test(f)) + 1;

test('join moves every kind of row and key, and leaves a record that reads back', { skip: d1Skip }, async () => {
  const env = world(); pair(env);
  const d = env.kiln_cloud;
  assert.deepEqual(await keptAccount(env, J, K), { ok: true, kept: K, joined: J }, 'the account with billing stays, though the other is older');
  const r = await joinAccounts(env, K, J, 'person', { now: T + 1 });
  assert.deepEqual(r, { ok: true, kept: K, joined: J });
  const swept = await afterJoin(env, K, J);
  assert.equal(swept.sessions, 1);

  assert.equal(count(d, 'SELECT COUNT(*) n FROM accounts WHERE id = ?', J), 0);
  const k = d.row('SELECT * FROM accounts WHERE id = ?', K);
  assert.equal(k.github_id, 42); assert.equal(k.github_login, 'ada'); assert.equal(k.linked_at, T + 1);
  assert.equal(k.google_sub, 'g-1'); assert.equal(k.google_email, 'ada@gmail.com'); assert.equal(k.signin_email, 'ada@example.com');
  assert.equal(k.stripe_customer_id, 'cus_1'); assert.equal(k.notes_token, TOKEN_K);
  for (const t of ACCOUNT_TABLES) {
    assert.equal(count(d, `SELECT COUNT(*) n FROM ${t} WHERE account_id = ?`, J), 0, `${t}: nothing left on the joined account`);
    assert.equal(count(d, `SELECT COUNT(*) n FROM ${t} WHERE account_id NOT IN (SELECT id FROM accounts)`), 0, `${t}: no orphan rows`);
  }
  assert.deepEqual(Object.fromEntries(['sites', 'forwards', 'registrations', 'kept_starts', 'conversions', 'customer_log', 'security_log', 'uploads'].map(t => [t, count(d, `SELECT COUNT(*) n FROM ${t} WHERE account_id = ?`, K)])),
    { sites: 2, forwards: 1, registrations: 1, kept_starts: 1, conversions: 1, customer_log: 1, security_log: 2, uploads: 1 });
  assert.equal(d.row("SELECT count FROM security_log WHERE account_id = ? AND hour = 5", K).count, 5, 'a line both had is added together');
  assert.deepEqual(d.db.prepare('SELECT kind, "by", detail FROM activity WHERE account_id = ? ORDER BY id').all(K).map(x => ({ ...x })),
    [{ kind: 'signed_up', by: 'person', detail: null }, { kind: 'accounts_joined', by: 'person', detail: null }]);
  // The card: the kept card's fields stay, a blank one takes the other's; the same-person mark between the two goes; a mark elsewhere follows.
  assert.deepEqual({ ...d.row('SELECT came_for, left_note, off_list, same_as FROM customer_card WHERE account_id = ?', K) }, { came_for: 'from k', left_note: 'note j', off_list: null, same_as: null });
  assert.equal(d.row("SELECT same_as FROM customer_card WHERE account_id = 'acct-3'").same_as, K);
  // Gates: once marks stay once, counts take the higher, other accounts' marks are untouched.
  assert.deepEqual(d.db.prepare('SELECT key, n, until FROM gates ORDER BY key').all().map(x => [x.key, x.n, x.until]), [
    [`asks:more_days:${K}:2026-12-05`, 1, 300], ['auto:hello:acct-3:-', 1, 300], [`auto:hello:${K}:-`, 1, 900], [`autofail:auto:hello:${K}:-`, 1, 300],
    [`autofailed:${K}`, 1, 300], [`autorest:${K}`, 1, 300], [`autoweek:${K}`, 2, 200], [`oalert:auto_gave_up:auto:hello:${K}:-`, 1, 300]]);
  // The record reads back: who, into whom, when, by whom, and the joined row as it was.
  const rec = d.row('SELECT * FROM account_joins WHERE from_id = ?', J);
  assert.equal(rec.into_id, K); assert.equal(rec.at, T + 1); assert.equal(rec.by, 'person');
  const was = JSON.parse(rec.from_row);
  assert.equal(was.github_login, 'ada'); assert.equal(was.signin_email, 'ada@example.com'); assert.equal(was.notes_token, TOKEN_J);
  // The key-value store: marks copied, counters, lock, hidden lines and the sign-in gone; nothing else touched.
  const keys = [...env.KILN.map.keys()].sort();
  assert.deepEqual(keys, ['brought:acct-3:x', `brought:${K}:old.example`, 'csess:s-k', `keptup:${K}:ada/club`]);
  assert.equal(await joinedAway(env, J), true); assert.equal(await joinedAway(env, K), false);
});

test('a join where both accounts have billing is refused and changes nothing, also when billing arrives during the join', { skip: d1Skip }, async () => {
  const env = world(); pair(env);
  const d = env.kiln_cloud;
  d.exec("UPDATE sites SET stripe_subscription_id = 'sub_2' WHERE id = 'site-j'");
  const before = snapshot(d);
  assert.deepEqual(await keptAccount(env, K, J), { ok: false, refused: 'both_billing' });
  assert.deepEqual(await joinAccounts(env, K, J, 'operator'), { ok: false, refused: 'both_billing' });
  assert.deepEqual(snapshot(d), before);
  // The rule is checked again inside the batch: a checkout that lands between the look and the join stops it whole.
  d.exec("UPDATE sites SET stripe_subscription_id = NULL WHERE id = 'site-j'");
  const batch = d.batch;
  d.batch = async (list) => { d.exec("UPDATE accounts SET ls_customer_id = 'ls_9' WHERE id = ?", J); return batch(list); };
  const mid = snapshot(d);
  assert.deepEqual(await joinAccounts(env, K, J, 'person'), { ok: false, refused: 'changed' });
  d.exec('UPDATE accounts SET ls_customer_id = NULL WHERE id = ?', J);
  assert.deepEqual(snapshot(d), mid);
});

test('30 joins of the same pair at once give one result', { skip: d1Skip }, async () => {
  const env = world(); pair(env);
  const d = env.kiln_cloud;
  const out = await Promise.all(Array.from({ length: 30 }, () => joinAccounts(env, K, J, 'person', { now: T + 1 })));
  assert.equal(out.filter(r => r.ok).length, 1);
  assert.ok(out.filter(r => !r.ok).every(r => ['already_joined', 'missing'].includes(r.refused)), JSON.stringify(out.filter(r => !r.ok)[0]));
  assert.equal(count(d, 'SELECT COUNT(*) n FROM account_joins'), 1);
  assert.equal(count(d, "SELECT COUNT(*) n FROM activity WHERE kind = 'accounts_joined'"), 1);
  assert.equal(count(d, 'SELECT COUNT(*) n FROM sites WHERE account_id = ?', K), 2);
  assert.equal(d.row("SELECT n FROM gates WHERE key = ?", `autoweek:${K}`).n, 2);
});

test('two opposite joins at once: one goes through, the other finds its account gone, no orphan rows', { skip: d1Skip }, async () => {
  const env = world();
  const d = env.kiln_cloud;
  account(d, 'a-1', { google_sub: 'g-a' }); account(d, 'a-2', { github_id: 7, github_login: 'bo' });   // same moment, no billing: either order may stay
  seed(d, 'sites', { id: 's-1', account_id: 'a-1', repo: 'x/1', origin: 'https://1.example', plan: 'cloud', status: 'active', created_at: T });
  seed(d, 'sites', { id: 's-2', account_id: 'a-2', repo: 'x/2', origin: 'https://2.example', plan: 'cloud', status: 'active', created_at: T });
  const out = await Promise.all([joinAccounts(env, 'a-1', 'a-2', 'person'), joinAccounts(env, 'a-2', 'a-1', 'person')]);
  assert.equal(out.filter(r => r.ok).length, 1, JSON.stringify(out));
  assert.equal(count(d, 'SELECT COUNT(*) n FROM accounts'), 1);
  assert.equal(count(d, 'SELECT COUNT(*) n FROM account_joins'), 1);
  assert.equal(count(d, 'SELECT COUNT(*) n FROM sites WHERE account_id NOT IN (SELECT id FROM accounts)'), 0);
  const left = d.row('SELECT * FROM accounts');
  assert.equal(left.google_sub, 'g-a'); assert.equal(left.github_login, 'bo');
});

test('a stop on either account survives the join, and the joined account\'s old stop link still stops', { skip: d1Skip }, async () => {
  // The stop on the joined account (earlier) wins over none.
  let env = world(); pair(env);
  await joinAccounts(env, K, J, 'person');
  let k = env.kiln_cloud.row('SELECT notes_stopped_at, notes_stopped_by, notes_paused_until FROM accounts WHERE id = ?', K);
  assert.deepEqual({ ...k }, { notes_stopped_at: T - 50, notes_stopped_by: 'person', notes_paused_until: T + 500 });
  // A stop on the kept account stays when the joined one had none.
  env = world(); pair(env);
  env.kiln_cloud.exec("UPDATE accounts SET notes_stopped_at = NULL, notes_stopped_by = NULL WHERE id = ?", J);
  env.kiln_cloud.exec("UPDATE accounts SET notes_stopped_at = ?, notes_stopped_by = 'operator' WHERE id = ?", T - 10, K);
  await joinAccounts(env, K, J, 'person');
  k = env.kiln_cloud.row('SELECT notes_stopped_at, notes_stopped_by FROM accounts WHERE id = ?', K);
  assert.deepEqual({ ...k }, { notes_stopped_at: T - 10, notes_stopped_by: 'operator' });
  // Neither stopped: the kept account keeps its token, and the joined account's token, from an older note, stops the kept account.
  env = world(); pair(env);
  env.kiln_cloud.exec("UPDATE accounts SET notes_stopped_at = NULL, notes_stopped_by = NULL WHERE id = ?", J);
  await joinAccounts(env, K, J, 'person');
  assert.equal(await accountByOldToken(env, TOKEN_J), K);
  const res = await stopNotes(new Request('https://kiln.example/notes/stop', { method: 'POST', body: new URLSearchParams({ t: TOKEN_J }) }), env, { now: T + 9 });
  assert.equal(res.status, 200);
  k = env.kiln_cloud.row('SELECT notes_stopped_at, notes_stopped_by, notes_token FROM accounts WHERE id = ?', K);
  assert.deepEqual({ ...k }, { notes_stopped_at: T + 9, notes_stopped_by: 'person', notes_token: TOKEN_K });
  const nobody = await stopNotes(new Request('https://kiln.example/notes/stop', { method: 'POST', body: new URLSearchParams({ t: 'z'.repeat(32) }) }), env, { now: T + 9 });
  assert.equal(nobody.status, 404, 'a token nobody held stops nothing');
  // The kept account had no token: it takes the joined one's, and that link works as it always did.
  env = world(); pair(env);
  env.kiln_cloud.exec('UPDATE accounts SET notes_token = NULL WHERE id = ?', K);
  await joinAccounts(env, K, J, 'person');
  assert.equal(env.kiln_cloud.row('SELECT notes_token FROM accounts WHERE id = ?', K).notes_token, TOKEN_J);
});

test('a join fails as a whole when one statement fails', { skip: d1Skip }, async () => {
  const env = world(); pair(env);
  const d = env.kiln_cloud;
  d.db.exec("CREATE TRIGGER no_delete BEFORE DELETE ON accounts BEGIN SELECT RAISE(ABORT, 'refused here'); END");
  const before = snapshot(d);
  assert.deepEqual(await joinAccounts(env, K, J, 'person'), { ok: false, refused: 'changed' });
  assert.deepEqual(snapshot(d), before);
});

test('which account stays, and the joins that are refused before anything is written', { skip: d1Skip }, async () => {
  const env = world();
  const d = env.kiln_cloud;
  account(d, 'old', { created_at: 1, google_sub: 'g-o' }); account(d, 'new', { created_at: 2, github_id: 42, github_login: 'op' });
  account(d, 'same-1', { created_at: 5, signin_email: 'a@x.example' }); account(d, 'same-2', { created_at: 5, google_sub: 'g-s' });
  account(d, 'gh-2', { created_at: 3, github_id: 9, github_login: 'other' });
  assert.deepEqual(await keptAccount(env, 'new', 'old'), { ok: true, kept: 'old', joined: 'new' }, 'two free accounts: the older stays');
  assert.deepEqual(await keptAccount(env, 'same-2', 'same-1'), { ok: true, kept: 'same-2', joined: 'same-1' }, 'the same moment: the first named stays');
  assert.deepEqual(await joinAccounts(env, 'new', 'old', 'person'), { ok: false, refused: 'other_stays', stays: 'old' });
  assert.deepEqual(await keptAccount(env, 'new', 'gh-2'), { ok: false, refused: 'both_github' });
  assert.deepEqual(await keptAccount(env, 'old', 'same-2'), { ok: false, refused: 'both_google' });
  assert.deepEqual(await keptAccount(env, 'old', 'old'), { ok: false, refused: 'same' });
  assert.deepEqual(await keptAccount(env, 'old', 'gone'), { ok: false, refused: 'missing' });
  assert.deepEqual(await keptAccount(env, 'old', 'new', { by: 'operator', adminId: '42' }), { ok: false, refused: 'operator' }, 'never the operator\'s own account from the admin');
  assert.deepEqual(await joinAccounts(env, 'old', 'new', 'robot'), { ok: false, refused: 'bad_by' });
  assert.equal(count(d, 'SELECT COUNT(*) n FROM account_joins'), 0);
  assert.deepEqual(await keptAccount({ kiln_cloud: fakeD1({ upTo: joinsAt() - 1 }) }, 'a', 'b'), { ok: false, refused: 'missing' });
  const early = fakeD1({ upTo: joinsAt() - 1 });
  account(early, 'a', { created_at: 1 }); account(early, 'b', { created_at: 2 });
  assert.deepEqual(await joinAccounts({ kiln_cloud: early }, 'a', 'b', 'person'), { ok: false, refused: 'not_ready' }, 'a database without 0034 joins nothing');
  assert.equal(count(early, 'SELECT COUNT(*) n FROM accounts'), 2);
});

test('a database without migration 0040 (uploads) joins as before', { skip: d1Skip }, async () => {
  const env = world(); pair(env);
  env.kiln_cloud.db.exec('DROP TABLE uploads');
  assert.deepEqual(await joinAccounts(env, K, J, 'person', { now: T + 1 }), { ok: true, kept: K, joined: J });
  assert.equal(count(env.kiln_cloud, 'SELECT COUNT(*) n FROM sites WHERE account_id = ?', K), 2);
});

test('a sign-in that still names a joined account is signed out, and the other keeps working', { skip: d1Skip }, async () => {
  const kv = fakeKV();
  const env = cloudEnv(kv);
  addAccount(env, { id: 'acct-2', created_at: 5, google_sub: 'g-2', google_email: 'ada@gmail.com' });
  assert.equal((await joinAccounts(env, 'acct-1', 'acct-2', 'person')).ok, true);
  kv.map.set('csess:tok2', JSON.stringify({ account_id: 'acct-2', login: null, uid: null, gh: null, google: { sub: 'g-2' } }));   // one the sweep missed
  const me = (token) => worker.fetch(new Request('https://kiln.example/cloud/me', { headers: { Authorization: `Bearer ${token}`, Origin: 'https://app.example' } }), env, { waitUntil() {} });
  assert.equal((await me('tok2')).status, 401);
  assert.equal(kv.map.has('csess:tok2'), false, 'and the sign-in is deleted');
  assert.equal((await me('tok')).status, 200);
});

test('migration 0034 only adds a table, and runs twice; the by-hand delete removes an account\'s joins both ways', { skip: d1Skip }, () => {
  const n = joinsAt();
  assert.match(schemaFiles()[n - 1], /0034_account_joins\.sql$/);
  const before = fakeD1({ upTo: n - 1 }), after = fakeD1({ upTo: n });
  const tables = (d1) => d1.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
  assert.deepEqual(tables(after).filter(t => !tables(before).includes(t)), ['account_joins']);
  for (const t of tables(before)) assert.deepEqual(after.db.prepare(`PRAGMA table_info(${t})`).all(), before.db.prepare(`PRAGMA table_info(${t})`).all(), t);
  after.db.exec(readFileSync(schemaFiles()[n - 1], 'utf8'));
  const command = RUNBOOK_HTML.match(/--command "(DELETE FROM activity[^"]*)"/)[1];
  assert.ok(command.indexOf('account_joins') < command.indexOf('DELETE FROM accounts'));
  const whole = fakeD1();   // the command names every table there is today
  whole.exec("INSERT INTO account_joins VALUES ('gone-1', 'acct-1', '{}', 1, 'person'), ('acct-1', 'other', '{}', 2, 'operator'), ('gone-2', 'other', '{}', 3, 'person')");
  whole.db.exec(command.replaceAll('ACCOUNT_ID', 'acct-1'));
  assert.deepEqual(whole.db.prepare('SELECT from_id FROM account_joins').all().map(r => r.from_id), ['gone-2']);
  assert.match(readFileSync(new URL('../docs/deleting-data.md', import.meta.url), 'utf8'), /DELETE FROM account_joins WHERE from_id = '<id>' OR into_id = '<id>';/);
});

// ─── Which addresses prove a person by themselves (no database) ─────────────

test('Google proves a Gmail address, and a Workspace address only when hd is its own domain', () => {
  assert.equal(provedAddress('google', { email: 'ada@gmail.com', email_verified: 'true' }), 'ada@gmail.com');
  assert.equal(provedAddress('google', { email: 'ada@googlemail.com', email_verified: true }), 'ada@googlemail.com');
  assert.equal(provedAddress('google', { email: 'ada@gmail.com', email_verified: 'false' }), null, 'not verified: nothing');
  assert.equal(provedAddress('google', { email: 'ada@gmail.com' }), null);
  assert.equal(provedAddress('google', { email: 'ada@co.example', email_verified: 'true', hd: 'co.example' }), 'ada@co.example');
  assert.equal(provedAddress('google', { email: 'ada@co.example', email_verified: 'true', hd: 'CO.example ' }), 'ada@co.example');
  assert.equal(provedAddress('google', { email: 'ada@second.example', email_verified: 'true', hd: 'co.example' }), null, 'a secondary domain gets our link, the safe side');
});

test('an outside address on a personal Google account proves nothing (a mailbox since given to somebody else)', () => {
  assert.equal(provedAddress('google', { email: 'ada@oldjob.example', email_verified: 'true' }), null);
  assert.equal(provedAddress('google', { email: 'ada@oldjob.example', email_verified: 'true', hd: '' }), null);
});

test('a recycled Workspace address: Google proves it, but it never replaces the old holder\'s Google id', () => {
  const proved = provedAddress('google', { email: 'alice@co.example', email_verified: 'true', hd: 'co.example' });
  assert.equal(proved, 'alice@co.example');
  assert.equal(mayAddWay({ id: 'old-alice', google_sub: 'sub-old', signin_email: null }, 'google'), false);
  assert.equal(mayAddWay({ id: 'email-made', google_sub: null, signin_email: 'alice@co.example' }, 'google'), true, 'an emailed-link account with no Google id: the new holder controls the mailbox now');
});

test('GitHub proves nothing by itself, its public email above all', () => {
  assert.equal(provedAddress('github', { email: 'ada@gmail.com' }), null);
  assert.equal(provedAddress('github', { email: 'ada@gmail.com', email_verified: true }), null, 'even an address GitHub calls verified');
  assert.equal(provedAddress('github', { email: 'victim@example.com', byOurLink: true }), null);
  assert.equal(provedAddress(undefined, { email: 'ada@gmail.com', email_verified: 'true' }), null);
});

test('our emailed link proves its address, only when opened just now', () => {
  assert.equal(provedAddress('email', { email: ' Ada@Example.COM ', byOurLink: true }), 'ada@example.com');
  assert.equal(provedAddress('email', { email: 'ada@example.com' }), null);
  assert.equal(provedAddress('email', { email: 'ada@example.com', byOurLink: 'yes' }), null);
});

test('case and spaces are folded; dots and +tags are left as typed, so variants stay separate accounts', () => {
  assert.equal(provedAddress('google', { email: '  ADA@Gmail.com', email_verified: 'true' }), 'ada@gmail.com');
  assert.equal(provedAddress('google', { email: 'a.da@gmail.com', email_verified: 'true' }), 'a.da@gmail.com');
  assert.equal(provedAddress('google', { email: 'ada+kiln@gmail.com', email_verified: 'true' }), 'ada+kiln@gmail.com');
  assert.notEqual(cleanAddress('a.da@gmail.com'), cleanAddress('ada@gmail.com'));
  assert.notEqual(cleanAddress('ada+kiln@gmail.com'), cleanAddress('ada@gmail.com'));
  for (const bad of ['', null, undefined, 'ada', 'ada@', '@gmail.com', 'a b@gmail.com', 'ada@gmail']) assert.equal(cleanAddress(bad), null, String(bad));
});

test('a new way joins only an account with none of that kind, and never the operator\'s account', () => {
  assert.equal(mayAddWay({ github_id: 42, github_login: 'op' }, 'google', { adminId: '42' }), false, 'the operator\'s account is never a target');
  assert.equal(mayAddWay({ github_id: 42, github_login: 'op' }, 'google', { adminId: '' }), true);
  assert.equal(mayAddWay({ github_id: null, github_login: 'pre-0012' }, 'github'), false);
  assert.equal(mayAddWay({ github_id: null, github_login: null }, 'github'), true);
  assert.equal(mayAddWay({ signin_email: 'a@x.example' }, 'email'), false);
  assert.equal(mayAddWay({ signin_email: null }, 'email'), true);
  assert.equal(mayAddWay(null, 'google'), false);
  assert.equal(mayAddWay({}, 'fax'), false);
});

// D1 refuses a GLOB pattern longer than 50 bytes ("LIKE or GLOB pattern too complex"); local SQLite does not, so the
// fake gets the same limit here, and the join runs with real-length account ids (36 characters, as the service makes).
function d1GlobLimit(db) {
  const re = (p) => new RegExp('^' + p.replace(/\[(\^?)([^\]]*)\]|[*?]|[\\^$.|+(){}]/g, (m, neg, set) =>
    m === '*' ? '[\\s\\S]*' : m === '?' ? '[\\s\\S]' : set !== undefined ? `[${neg}${set.replace(/\\/g, '\\\\')}]` : '\\' + m) + '$');
  db.function('glob', { deterministic: true }, (p, s) => {
    if (p == null || s == null) return null;
    if (Buffer.byteLength(String(p)) > 50) throw new Error('LIKE or GLOB pattern too complex');
    return re(String(p)).test(String(s)) ? 1 : 0;
  });
}

test('the join keeps every GLOB pattern within D1\'s 50 bytes with real-length account ids', { skip: d1Skip }, async () => {
  const env = world(); const d = env.kiln_cloud; d1GlobLimit(d.db);
  const UK = '0b6f3c1e-2d4a-4e8b-9c7d-1a2b3c4d5e6f', UJ = '9f8e7d6c-5b4a-4c3d-8e2f-a1b2c3d4e5f6';
  account(d, UK); account(d, UJ);
  d.exec(`INSERT INTO gates (key, n, until) VALUES
    ('auto:hello:${UJ}:-', 1, 900), ('autoweek:${UJ}', 2, 100), ('asks:more_days:${UJ}:2026-12-05', 1, 300),
    ('oalert:auto_gave_up:auto:hello:${UJ}:-', 1, 300), ('oalert:auto_paused:${UJ}', 1, 300), ('auto:hello:other-acct:-', 1, 300)`);
  assert.throws(() => d.db.prepare(`SELECT COUNT(*) n FROM gates WHERE key GLOB 'oalert:auto_*:' || ? || ':*'`).get(UJ), /too complex/, 'the limit is in force');
  assert.deepEqual(await joinAccounts(env, UK, UJ, 'person', { now: T + 1 }), { ok: true, kept: UK, joined: UJ });
  assert.deepEqual(d.db.prepare('SELECT key FROM gates ORDER BY key').all().map(x => x.key), [
    `asks:more_days:${UK}:2026-12-05`, 'auto:hello:other-acct:-', `auto:hello:${UK}:-`, `autoweek:${UK}`,
    `oalert:auto_gave_up:auto:hello:${UK}:-`, `oalert:auto_paused:${UK}`].sort());
});

test('a join keeps the stops pressed on either account\'s forms, and the forms counts, under the kept account', { skip: d1Skip }, async () => {
  const env = world(); pair(env); const d = env.kiln_cloud;
  const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64);
  d.exec(`INSERT INTO form_stops (account_id, email_hash, stopped_at, reasked_at) VALUES
    ('${J}', '${A}', ${T - 900}, NULL), ('${J}', '${B}', ${T - 800}, ${T - 100}), ('${K}', '${B}', ${T - 700}, NULL), ('${K}', '${C}', NULL, ${T - 50}), ('${J}', '${C}', ${T - 40}, NULL)`);
  d.exec(`INSERT INTO gates (key, n, until) VALUES
    ('frcpt-month:${J}:${A}:0', 1, ${T + 9000}), ('frcpt-month:${K}:${A}:0', 1, ${T + 5000}), ('frcpt-asks:${J}:2026-12-05', 7, ${T + 100}),
    ('fmail:acct:${J}', 40, ${T + 60}), ('frcpt-again:form-j:${A}', 1, ${T + 60})`);
  assert.deepEqual(await joinAccounts(env, K, J, 'person', { now: T + 1 }), { ok: true, kept: K, joined: J });
  assert.deepEqual(d.db.prepare('SELECT account_id, email_hash, stopped_at, reasked_at FROM form_stops ORDER BY email_hash').all().map(r => ({ ...r })), [
    { account_id: K, email_hash: A, stopped_at: T - 900, reasked_at: null },
    // The earlier stop, and the once-more ask either account made: both stay.
    { account_id: K, email_hash: B, stopped_at: T - 800, reasked_at: T - 100 },
    // Confirmed again on the kept account after its once-more ask, stopped on the joined one's: stopped, and final.
    { account_id: K, email_hash: C, stopped_at: T - 40, reasked_at: T - 50 }]);
  const gate = (k) => d.db.prepare('SELECT n, until FROM gates WHERE key = ?').get(k);
  assert.deepEqual({ ...gate(`frcpt-month:${K}:${A}:0`) }, { n: 1, until: T + 9000 });
  assert.deepEqual({ ...gate(`frcpt-asks:${K}:2026-12-05`) }, { n: 7, until: T + 100 });
  assert.deepEqual({ ...gate(`fmail:acct:${K}`) }, { n: 40, until: T + 60 });
  assert.ok(gate(`frcpt-again:form-j:${A}`), 'a per-form mark is left as it is');
  assert.equal(count(d, `SELECT COUNT(*) n FROM gates WHERE instr(key, '${J}') > 0`), 0);
});

test('a database without migration 0042 (form_stops) joins as before', { skip: d1Skip }, async () => {
  const env = world(); pair(env);
  env.kiln_cloud.db.exec('DROP TABLE form_stops');
  assert.deepEqual(await joinAccounts(env, K, J, 'person', { now: T + 1 }), { ok: true, kept: K, joined: J });
  assert.equal(count(env.kiln_cloud, 'SELECT COUNT(*) n FROM sites WHERE account_id = ?', K), 2);
});
