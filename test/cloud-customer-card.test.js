/**
 * The customer card and log (worker/customer-card.js, migration 0028): what
 * the operator keeps about a person. The card (what they came for, why they
 * left, the next step and its day), the log (notes, replies, calls, what they
 * asked for and whether they were told about it), the
 * routes under /admin/cloud/ that read and write them, the customers as a
 * file for a spreadsheet, and what the overview adds. Every route is for the
 * operator only; nothing here sends anything to anyone; with CUSTOMER_CARD
 * anything but "on" nothing is read or written.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';
import { ACTIVITY_KINDS, noteActivity } from '../worker/activity.js';
import { LEFT_REASONS, CSV_COLUMNS, LOG_PAGE_MAX, LOG_KINDS, addLine, cardOn, csvCell, customersCsv, dayIn, isDay, withCards } from '../worker/customer-card.js';

const DAY = 86400 * 1000;
const OP = 'op-token';
const HOSTILE = '<script>alert(1)</script><img src=x onerror=alert(1)>"><b>';
const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers

/**
 * The operator (acct-op, and acct-op2: the same person signed in with Google
 * at the same confirmed address), and two customers: ada (acct-1, one site)
 * and ben-example (acct-ben, one site on free days).
 */
function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', CUSTOMER_CARD: 'on', ...extra });
  const now = Date.now();
  addAccount(env, { id: 'acct-op', github_login: 'operator', email: 'op@example.com', created_at: now - 90 * DAY });
  addAccount(env, { id: 'acct-op2', google_sub: 'g-op', google_email: 'op@example.com', name: 'Op Erator', created_at: now - 80 * DAY });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', name: 'Ben Example', created_at: now - 4 * DAY, last_seen: now - DAY });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  // Everyone who is not the operator: the operator's own GitHub id on a Google or an email sign-in, the
  // operator's old login under another GitHub id, and a customer as GitHub knows her.
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:renamed', JSON.stringify({ account_id: 'acct-ben', login: 'operator', uid: 999, gh: 'gho_x' }));
  kv.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_ada' }));
  addSite(env, { id: 'site-1', repo: 'ada/club', origin: 'https://club.example', status: 'active', created_at: now - 20 * DAY });
  addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/shop', origin: 'https://shop.example', status: 'trialing', created_at: now - 3 * DAY });
  return { env, kv, now };
}

async function call(env, method, path, { body, token = OP } = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  const text = await res.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: res.status, body: parsed, text, headers: res.headers };
}
const get = (env, path, token = OP) => call(env, 'GET', path, { token });
const post = (env, path, body, token = OP) => call(env, 'POST', path, { body, token });
const card = (env, body, token) => post(env, '/admin/cloud/customer/card', body, token);
const log = (env, body, token) => post(env, '/admin/cloud/customer/log', body, token);
const page = (env, account = 'acct-1', token) => get(env, `/admin/cloud/customer?account=${account}`, token);
const tables = (env) => JSON.stringify(['customer_card', 'customer_log'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
const lines = (env, account = 'acct-1') => env.kiln_cloud.db.prepare('SELECT kind, text, "by", via, site_id FROM customer_log WHERE account_id = ? ORDER BY id').all(account).map(r => ({ ...r }));
const count = (env, table) => env.kiln_cloud.row(`SELECT COUNT(*) n FROM ${table}`).n;
/** Every statement that names one of the two tables, as the service asks it. */
function watched(env) {
  const asked = [];
  const prepare = env.kiln_cloud.prepare;
  env.kiln_cloud.prepare = (sql) => { if (/customer_(card|log)/.test(sql)) asked.push(sql); return prepare(sql); };
  return asked;
}
/** A file of comma-separated values read back into rows of cells. */
function readCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  assert.equal(cell, '', 'the file ends with a line ending');
  assert.equal(row.length, 0);
  return rows;
}

const ROUTES = [
  ['GET', '/admin/cloud/customer?account=acct-1'],
  ['POST', '/admin/cloud/customer/card', { account_id: 'acct-1', came_for: 'to look around', left_reason: 'price' }],
  ['POST', '/admin/cloud/customer/log', { account_id: 'acct-1', kind: 'replied', text: 'a word', save_as: 'came_for' }],
  ['POST', '/admin/cloud/customer/log/remove', { id: 1 }],
  ['POST', '/admin/cloud/customer/log/told', { id: 1 }],
  ['GET', '/admin/cloud/customers.csv'],
];

// ─── What needs no database ──────────────────────────────────────────────────

test('customer card: the switch is on only when CUSTOMER_CARD is exactly "on" and there is a database', () => {
  for (const CUSTOMER_CARD of [undefined, 'off', 'ON', '', 'yes', 'on ']) assert.equal(cardOn({ kiln_cloud: {}, CUSTOMER_CARD }), CUSTOMER_CARD === 'on ', `CUSTOMER_CARD=${CUSTOMER_CARD}`);
  assert.equal(cardOn({ kiln_cloud: {}, CUSTOMER_CARD: 'on' }), true);
  assert.equal(cardOn({ CUSTOMER_CARD: 'on' }), false);
  assert.equal(cardOn(undefined), false);
});

test('customer card: a day is a real day written YYYY-MM-DD, and a moment falls on the operator\'s day', () => {
  for (const day of ['2026-12-10', '2028-02-29', '2026-01-01']) assert.equal(isDay(day), true, day);
  for (const not of ['2026-02-30', '2026-13-01', '2026-00-10', '12/10/2026', '2026-12-10T00:00', ' 2026-12-10', '2026-1-5', '0000-01-01', '', null, undefined, 20261210, {}]) assert.equal(isDay(not), false, String(not));
  const lateEvening = Date.UTC(2026, 11, 3, 3, 30);   // 03:30 UTC on December 3 is still December 2 in New York
  assert.equal(dayIn(lateEvening, 'America/New_York'), '2026-12-02');
  assert.equal(dayIn(lateEvening, 'UTC'), '2026-12-03');
  assert.equal(dayIn(lateEvening), '2026-12-02');
  assert.equal(dayIn(lateEvening, 'Not/AZone'), '2026-12-03', 'a zone nobody knows is read as UTC');
});

test('customer card: a cell a spreadsheet would run is made text, quotes are doubled, and rows end with CRLF', () => {
  assert.equal(csvCell('plain words'), '"plain words"');
  assert.equal(csvCell(null), '""'); assert.equal(csvCell(undefined), '""'); assert.equal(csvCell(0), '"0"');
  for (const formula of ['=1+1', '+1', '-1', '@SUM(A1)', '\tx']) assert.equal(csvCell(formula), `"'${formula}"`, formula);
  assert.equal(csvCell('=HYPERLINK("http://evil.example","x")'), '"\'=HYPERLINK(""http://evil.example"",""x"")"');
  assert.equal(csvCell('\r=1+1'), '"\'\r=1+1"');
  assert.equal(csvCell('a, b'), '"a, b"');
  assert.equal(csvCell('said "no"'), '"said ""no"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell('1-2=3 @ +'), '"1-2=3 @ +"', 'only the first character matters');
  // Where a spreadsheet splits on semicolons or tabs, a quoted cell still stays one cell.
  assert.equal(csvCell('a;=HYPERLINK("http://evil.example")'), '"a;=HYPERLINK(""http://evil.example"")"');
  assert.equal(csvCell('a\t=1+1'), '"a\t=1+1"');
  const customers = [
    { id: 'a', who: '@ada', address: 'ada@example.com', created_at: Date.UTC(2026, 10, 1, 12), last_seen: null, stage: 'paying', operator: false, came_from: { source: 'news', medium: null, campaign: '=launch' }, sites: [{ label: 'ada/club', status: 'active' }, { label: 'Shop, "the" one', status: 'canceled' }] },
    { id: 'op', who: '@operator', address: 'op@example.com', created_at: 5, last_seen: 5, stage: 'signed up', operator: true, came_from: null, sites: [] },
  ];
  const facts = {
    cards: [{ account_id: 'a', came_for: '+1 for the club', left_reason: 'chose_other', left_note: 'said "no"', next_step: '-call', next_step_on: '2026-12-10' }, { account_id: 'op', came_for: 'OPERATOR-ONLY' }],
    lines: [{ account_id: 'a', at: Date.UTC(2026, 10, 2, 12), kind: 'note', text: '=first\n  note' }, { account_id: 'a', at: Date.UTC(2026, 10, 3, 12), kind: 'call', text: null }, { account_id: 'a', at: Date.UTC(2026, 10, 4, 12), kind: 'replied', text: 'a | b' }, { account_id: 'op', at: 9, kind: 'note', text: 'OPERATOR-ONLY' }],
  };
  const file = customersCsv(customers, facts, { timeZone: 'UTC' });
  assert.equal(file.includes('OPERATOR-ONLY'), false, 'the operator\'s own account is not in the file');
  assert.equal(file.replace(/\r\n/g, '').includes('\r'), false);
  assert.ok(file.endsWith('\r\n'));
  const rows = readCsv(file);
  assert.deepEqual(rows[0], [...CSV_COLUMNS]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1], ['\'@ada', 'ada@example.com', '2026-11-01', '', 'paying', 'ada/club (active); Shop, "the" one (canceled)', 'news', '', '\'=launch', '\'+1 for the club', 'Chose something else', 'said "no"', '\'-call', '2026-12-10', '2026-11-04 replied', '', '2026-11-02 note: =first note | 2026-11-03 call | 2026-11-04 replied: a | b']);   // the empty cell: nobody here is left off the list
  for (const cell of rows.flat()) assert.doesNotMatch(cell, /^[=+\-@\t\r\n]/, cell);
  // Every cell of every row is quoted, the empty ones and the heading too.
  for (const line of file.split('\r\n').filter(Boolean)) assert.match(line, /^"(?:[^"]|"")*"(?:,"(?:[^"]|"")*")*$/, line);
  assert.equal(file.split('\r\n')[0], CSV_COLUMNS.map(c => `"${c}"`).join(','));
});

test('customer card: the overview\'s cards and reasons leave the operator\'s own accounts out of every list and count', () => {
  const customers = [
    { id: 'a', who: '@ada', operator: false, came_from: { campaign: 'launch' } },
    { id: 'b', who: 'Ben Example', operator: false, came_from: null },
    { id: 'c', who: 'nobody yet', operator: false, came_from: null },
    { id: 'op', who: '@operator', operator: true, came_from: null },
  ];
  const out = withCards(customers, {
    cards: [
      { account_id: 'a', came_for: 'the club page', left_reason: null, left_note: null, next_step: 'Write again', next_step_on: '2026-12-10', updated_at: 50 },
      { account_id: 'b', came_for: HOSTILE, left_reason: 'price', left_note: 'too much', next_step: null, next_step_on: null, updated_at: 70 },
      { account_id: 'op', came_for: 'a test', left_reason: 'price', left_note: null, next_step: null, next_step_on: null, updated_at: 90 },
    ],
    newest: [{ account_id: 'a', kind: 'came_for', at: 40 }, { account_id: 'a', kind: 'wrote', at: 60 }, { account_id: 'a', kind: 'replied', at: 65 }, { account_id: 'a', kind: 'note', at: 99 }, { account_id: 'a', kind: 'asked', at: 98 }, { account_id: 'b', kind: 'left_reason', at: 80 }, { account_id: 'b', kind: 'call', at: 30 }],
    asked: [{ id: 3, account_id: 'a', text: 'A way to add a form', at: 98, told_at: null }, { id: 9, account_id: 'op', text: 'OPERATOR-ONLY', at: 97, told_at: null }, { id: 2, account_id: 'b', text: HOSTILE, at: 98, told_at: 120 }, { id: 1, account_id: 'gone', text: 'nobody\'s', at: 99, told_at: null }],
  });
  assert.deepEqual(out.customers.map(c => c.id), ['a', 'b', 'c', 'op']);
  assert.deepEqual(out.customers[0].card, { came_for: 'the club page', left_reason: null, left_note: null, next_step: 'Write again', next_step_on: '2026-12-10', last_contact_at: 65, last_contact_kind: 'replied', written: true });
  assert.deepEqual(out.customers[1].card, { came_for: HOSTILE, left_reason: 'price', left_note: 'too much', next_step: null, next_step_on: null, last_contact_at: 30, last_contact_kind: 'call', written: false });
  assert.deepEqual(out.customers[2].card, { came_for: null, left_reason: null, left_note: null, next_step: null, next_step_on: null, last_contact_at: null, last_contact_kind: null, written: false });
  assert.equal(out.customers[3].card.came_for, 'a test', 'the operator\'s own card is still theirs to read');
  assert.equal(customers[0].card, undefined, 'what it was given is left as it was');
  assert.deepEqual(out.reasons.came_for, [{ account_id: 'b', who: 'Ben Example', text: HOSTILE, at: 70, campaign: null }, { account_id: 'a', who: '@ada', text: 'the club page', at: 40, campaign: 'launch' }]);
  assert.deepEqual(out.reasons.left, [{ account_id: 'b', who: 'Ben Example', reason: 'price', note: 'too much', at: 80 }]);
  assert.deepEqual(out.reasons.left_counts, { price: 1, missing_feature: 0, too_hard_to_set_up: 0, not_now: 0, chose_other: 0, got_what_i_needed: 0, no_answer: 0, something_broke: 0, other: 0 });
  // What people asked for: newest first, each with when they were told; neither the operator's own nor an account that is no customer's.
  assert.deepEqual(out.reasons.asked, [{ id: 3, account_id: 'a', who: '@ada', text: 'A way to add a form', at: 98, told_at: null }, { id: 2, account_id: 'b', who: 'Ben Example', text: HOSTILE, at: 98, told_at: 120 }]);
  assert.deepEqual(out.customers[0].card.last_contact_kind, 'replied', 'what they asked for is not contact by itself');
  assert.deepEqual(withCards(customers, { cards: [], newest: [] }).reasons, { came_for: [], left: [], left_counts: { price: 0, missing_feature: 0, too_hard_to_set_up: 0, not_now: 0, chose_other: 0, got_what_i_needed: 0, no_answer: 0, something_broke: 0, other: 0 }, asked: [] });
});

test('customer card: the reasons a person left are the nine on the list, each with its words', () => {
  assert.deepEqual(LEFT_REASONS.map(r => [r.code, r.label]), [['price', 'Price'], ['missing_feature', 'Missing something they needed'], ['too_hard_to_set_up', 'Too hard to set up'], ['not_now', 'Not now'], ['chose_other', 'Chose something else'], ['got_what_i_needed', 'Got what they needed'], ['no_answer', 'No answer'], ['something_broke', 'Something broke or was confusing'], ['other', 'Other']]);
});

// ─── Who may ask (A3) ────────────────────────────────────────────────────────

test('customer card: every route is refused to the signed out, a customer, a Google or email sign-in with the operator\'s GitHub id, and an unknown session, and nothing is read or written', { skip: d1Skip }, async () => {
  for (const CUSTOMER_CARD of ['on', 'off']) {
    const { env } = world({ CUSTOMER_CARD });
    env.kiln_cloud.exec("INSERT INTO customer_card (account_id, came_for, updated_at) VALUES ('acct-1', 'SEEDED-WORDS', 5)");
    env.kiln_cloud.exec("INSERT INTO customer_log (account_id, at, kind, text, \"by\") VALUES ('acct-1', 5, 'note', 'SEEDED-WORDS', 'operator')");
    const before = tables(env);
    const asked = watched(env);
    await quiet(async (calls) => {
      for (const [method, path, body] of ROUTES) {
        for (const token of [null, 'tok', 'ada', 'google', 'email', 'renamed', 'no-such-session']) {
          const r = await call(env, method, path, { body, token });
          assert.equal(r.status, 403, `${method} ${path} as ${token}`);
          assert.deepEqual(r.body, { error: 'forbidden' }, `${method} ${path} as ${token}`);
          for (const t of ['SEEDED', 'acct-1', 'ada', 'club', 'recording']) assert.equal(r.text.includes(t), false, `${method} ${path} as ${token} says ${t}`);
        }
      }
      assert.equal(calls.length, 0, 'nothing outside the service is asked');
    });
    assert.deepEqual(asked, [], 'neither table is read or written for anyone but the operator');
    assert.equal(tables(env), before);
  }
});

// ─── The switch ──────────────────────────────────────────────────────────────

test('customer card: with the switch anything but "on", every route answers that nothing is recorded, the overview carries no card, and nothing is read or written', { skip: d1Skip }, async () => {
  for (const CUSTOMER_CARD of [undefined, 'off', 'ON', '', 'yes']) {
    const { env } = world({ CUSTOMER_CARD, ACTIVITY_RECORD: 'on' });
    const asked = watched(env);
    await quiet(async () => {
      for (const [method, path, body] of ROUTES) {
        const r = await call(env, method, path, { body });
        assert.equal(r.status, 200, `${method} ${path}`);
        assert.deepEqual(r.body, { ok: true, recording: false }, `${method} ${path} with CUSTOMER_CARD=${CUSTOMER_CARD}`);
      }
      const o = (await get(env, '/admin/cloud/overview')).body;
      assert.equal(o.customers.length, 4);
      for (const c of o.customers) assert.equal('card' in c, false);
      assert.equal('reasons' in o, false);
      assert.equal('left_reasons' in o, false);
      // Free days given by the operator are given as before, with their line of the activity record and no note.
      const given = await post(env, '/admin/cloud/grant', { site_id: 'site-ben', more_days: true });
      assert.equal(given.status, 200);
      assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM activity WHERE kind = 'free_days_given'").n, 1);
    });
    assert.deepEqual(asked, [], `CUSTOMER_CARD=${CUSTOMER_CARD}`);
    assert.equal(count(env, 'customer_card') + count(env, 'customer_log'), 0);
  }
});

test('customer card: on a database the migration has not reached, the routes say so, and the overview and free days go on as before', { skip: d1Skip }, async () => {
  const { env } = world();
  env.kiln_cloud.db.exec('DROP TABLE customer_card; DROP TABLE customer_log;');
  const warn = console.warn; console.warn = () => {};
  try {
    await quiet(async () => {
      for (const [method, path, body] of ROUTES) {
        const r = await call(env, method, path, { body });
        assert.equal(r.status, 503, `${method} ${path}`);
        assert.equal(r.body.code, 'card_not_available');
        assert.match(r.body.error, /^The customers? .*just now\.$/);
      }
      const o = (await get(env, '/admin/cloud/overview')).body;
      assert.equal(o.customers.length, 4);
      for (const c of o.customers) assert.equal('card' in c, false);
      assert.equal('reasons' in o, false);
      assert.ok(Array.isArray(o.needs_you) && o.funnel);
      assert.equal((await post(env, '/admin/cloud/grant', { site_id: 'site-ben', more_days: true })).status, 200);
    });
  } finally { console.warn = warn; }
});

// ─── The card ────────────────────────────────────────────────────────────────

test('customer card: a field is set, cleared by null or nothing, and left when it is not sent; what they came for and why they left each get a line when they change', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    const empty = await page(env);
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body, { ok: true, recording: true, card: { came_for: null, left_reason: null, left_note: null, next_step: null, next_step_on: null, last_contact: null, written: false }, log: [] });
    assert.equal(count(env, 'customer_card'), 0, 'reading keeps nothing');

    const one = await card(env, { account_id: 'acct-1', came_for: '  A site for the club  ', next_step: 'Send the guide', next_step_on: '2026-12-10' });
    assert.equal(one.status, 200);
    assert.deepEqual(one.body, { ok: true, card: { came_for: 'A site for the club', left_reason: null, left_note: null, next_step: 'Send the guide', next_step_on: '2026-12-10', last_contact: null, written: false } });
    assert.deepEqual(lines(env), [{ kind: 'came_for', text: 'A site for the club', by: 'operator', via: null, site_id: null }]);

    // The same words again write no second line; the reason they left writes one, with its note.
    const two = await card(env, { account_id: 'acct-1', came_for: 'A site for the club', left_reason: 'price', left_note: 'Too much for a hobby' });
    assert.deepEqual([two.body.card.came_for, two.body.card.left_reason, two.body.card.left_note, two.body.card.next_step], ['A site for the club', 'price', 'Too much for a hobby', 'Send the guide']);
    assert.deepEqual(lines(env).map(l => [l.kind, l.text]), [['came_for', 'A site for the club'], ['left_reason', 'price: Too much for a hobby']]);

    // null and nothing-but-spaces clear; what is not sent stays.
    const three = await card(env, { account_id: 'acct-1', next_step: null, next_step_on: '  ' });
    assert.deepEqual(three.body.card, { came_for: 'A site for the club', left_reason: 'price', left_note: 'Too much for a hobby', next_step: null, next_step_on: null, last_contact: null, written: false });
    assert.equal(lines(env).length, 2, 'a next step is no line');

    // A new note on the same reason, then another reason with no note: a line each.
    await card(env, { account_id: 'acct-1', left_note: 'Would pay half' });
    await card(env, { account_id: 'acct-1', left_reason: 'not_now', left_note: '' });
    assert.deepEqual(lines(env).slice(2).map(l => [l.kind, l.text, l.by]), [['left_reason', 'price: Would pay half', 'operator'], ['left_reason', 'not_now', 'operator']]);

    // Cleared: no line says so, and the lines already written stay.
    const four = await card(env, { account_id: 'acct-1', came_for: null, left_reason: null });
    assert.deepEqual([four.body.card.came_for, four.body.card.left_reason], [null, null]);
    assert.equal(lines(env).length, 4);

    // Nothing sent but the account: nothing is written.
    const before = tables(env);
    assert.equal((await card(env, { account_id: 'acct-1' })).status, 200);
    assert.equal(tables(env), before);
    assert.equal((await card(env, { account_id: 'acct-ben' })).body.card.came_for, null);
    assert.equal(count(env, 'customer_card'), 1, 'an account nothing was said about has no row');

    // The longest each field may be, and text a page must show as text, kept exactly as typed.
    const long = await card(env, { account_id: 'acct-ben', came_for: 'c'.repeat(280), left_reason: 'other', left_note: '😀'.repeat(280), next_step: 'n'.repeat(120), next_step_on: '2028-02-29' });
    assert.equal(long.status, 200);
    const hostile = await card(env, { account_id: 'acct-ben', came_for: HOSTILE, left_note: HOSTILE, next_step: HOSTILE });
    assert.equal(hostile.headers.get('Content-Type'), 'application/json');
    assert.deepEqual([hostile.body.card.came_for, hostile.body.card.left_note, hostile.body.card.next_step], [HOSTILE, HOSTILE, HOSTILE]);
    const read = await page(env, 'acct-ben');
    assert.equal(read.headers.get('Content-Type'), 'application/json');
    assert.equal(read.body.card.came_for, HOSTILE);
    assert.equal(read.body.log[0].text, `other: ${HOSTILE}`);
  });
});

test('customer card: an unknown account, a reason not on the list, a day that is not a day, text too long or not text are each refused in a plain sentence, and nothing is written', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    await card(env, { account_id: 'acct-1', came_for: 'kept', left_reason: 'price' });
    const before = tables(env);
    const refusals = [
      [undefined, 'no_such_account'], [{}, 'no_such_account'], [[], 'no_such_account'], [{ account_id: 'acct-nobody', came_for: 'x' }, 'no_such_account'], [{ account_id: 7, came_for: 'x' }, 'no_such_account'], [{ account_id: null }, 'no_such_account'],
      [{ account_id: 'acct-1', left_reason: 'cheap' }, 'bad_reason'], [{ account_id: 'acct-1', left_reason: 'Price' }, 'bad_reason'], [{ account_id: 'acct-1', left_reason: 3 }, 'bad_reason'],
      [{ account_id: 'acct-1', next_step_on: '2026-02-30' }, 'bad_day'], [{ account_id: 'acct-1', next_step_on: '12/10/2026' }, 'bad_day'], [{ account_id: 'acct-1', next_step_on: 'tomorrow' }, 'bad_day'], [{ account_id: 'acct-1', next_step_on: '2026-12-10T09:00' }, 'too_long'], [{ account_id: 'acct-1', next_step_on: 20261210 }, 'not_text'],
      [{ account_id: 'acct-1', came_for: 'c'.repeat(281) }, 'too_long'], [{ account_id: 'acct-1', left_note: 'n'.repeat(281) }, 'too_long'], [{ account_id: 'acct-1', next_step: 's'.repeat(121) }, 'too_long'],
      [{ account_id: 'acct-1', came_for: 5 }, 'not_text'], [{ account_id: 'acct-1', left_note: ['a'] }, 'not_text'], [{ account_id: 'acct-1', next_step: { a: 1 } }, 'not_text'],
      // One bad field refuses the whole request: the good one beside it is not written.
      [{ account_id: 'acct-1', came_for: 'new words', next_step_on: 'never' }, 'bad_day'],
    ];
    for (const [body, code] of refusals) {
      const r = await card(env, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.body.code, code, JSON.stringify(body));
      assert.match(r.body.error, /^[A-Z][^<>{}]+\.$/, 'a plain sentence');
      assert.equal(tables(env), before, JSON.stringify(body));
    }
    for (const account of ['', 'acct-nobody']) {
      const r = await get(env, `/admin/cloud/customer?account=${account}`);
      assert.equal(r.status, 400);
      assert.deepEqual(r.body, { error: 'There is no such account.', code: 'no_such_account' });
    }
    assert.equal((await get(env, '/admin/cloud/customer')).status, 400);
    assert.equal(tables(env), before);
  });
});

// ─── The log ─────────────────────────────────────────────────────────────────

test('customer card: a note and a call are the operator\'s, a reply is the person\'s; a reply saved as why they came or left sets the card; the last contact is the newest of wrote, replied and call', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    const note = await log(env, { account_id: 'acct-1', kind: 'note', text: '  Met at the fair  ' });
    assert.equal(note.status, 200);
    assert.deepEqual({ ...note.body.line, id: 0, at: 0 }, { id: 0, at: 0, kind: 'note', text: 'Met at the fair', by: 'operator', via: null, site_id: null, told_at: null });
    assert.ok(Number.isInteger(note.body.line.id) && Math.abs(note.body.line.at - Date.now()) < 5000);
    assert.deepEqual(note.body.card, { came_for: null, left_reason: null, left_note: null, next_step: null, next_step_on: null, last_contact: null, written: false }, 'a note is not contact');

    const rang = await log(env, { account_id: 'acct-1', kind: 'call', site_id: 'site-1' });
    assert.deepEqual([rang.body.line.kind, rang.body.line.text, rang.body.line.by, rang.body.line.site_id], ['call', null, 'operator', 'site-1']);
    assert.deepEqual([rang.body.card.last_contact.kind, rang.body.card.last_contact.via, rang.body.card.written], ['call', null, false]);

    const came = await log(env, { account_id: 'acct-1', kind: 'replied', text: 'I want the members to edit the events page', save_as: 'came_for', site_id: 'site-1' });
    assert.equal(came.status, 200);
    assert.deepEqual([came.body.line.kind, came.body.line.by, came.body.line.text], ['replied', 'person', 'I want the members to edit the events page']);
    assert.equal(came.body.card.came_for, 'I want the members to edit the events page');
    assert.equal(came.body.card.last_contact.kind, 'replied');

    const left = await log(env, { account_id: 'acct-1', kind: 'replied', text: 'It could not do forms', save_as: 'left_reason', reason: 'missing_feature' });
    assert.deepEqual([left.body.card.left_reason, left.body.card.left_note, left.body.card.came_for], ['missing_feature', 'It could not do forms', 'I want the members to edit the events page']);
    assert.deepEqual(lines(env).map(l => [l.kind, l.by, l.text, l.site_id]), [
      ['note', 'operator', 'Met at the fair', null], ['call', 'operator', null, 'site-1'],
      ['replied', 'person', 'I want the members to edit the events page', 'site-1'], ['came_for', 'person', 'I want the members to edit the events page', 'site-1'],
      ['replied', 'person', 'It could not do forms', null], ['left_reason', 'person', 'missing_feature: It could not do forms', null],
    ]);

    // A reply with nothing to save, the longest line, and text a page must show as text.
    assert.equal((await log(env, { account_id: 'acct-1', kind: 'replied', text: '😀'.repeat(2000), save_as: null })).status, 200);
    const hostile = await log(env, { account_id: 'acct-1', kind: 'note', text: HOSTILE });
    assert.equal(hostile.body.line.text, HOSTILE);

    // The operator wrote (the line a sent note leaves): written, and the last contact with its way.
    await addLine(env, { account_id: 'acct-1', kind: 'wrote', text: 'Question\n\nHi Ada', by: 'operator', via: 'mail', at: Date.now() + 1000 });
    const read = await page(env);
    assert.deepEqual([read.body.card.written, read.body.card.last_contact.kind, read.body.card.last_contact.via], [true, 'wrote', 'mail']);
    assert.deepEqual(read.body.log.map(l => l.kind), ['wrote', 'note', 'replied', 'left_reason', 'replied', 'came_for', 'replied', 'call', 'note'], 'newest first');
    assert.deepEqual(Object.keys(read.body.log[0]).sort(), ['at', 'by', 'id', 'kind', 'site_id', 'text', 'told_at', 'via']);
    assert.equal((await page(env, 'acct-ben')).body.log.length, 0, 'another account reads none of them');

    // The overview says the same of this person.
    const o = (await get(env, '/admin/cloud/overview')).body;
    const ada = o.customers.find(c => c.id === 'acct-1');
    assert.deepEqual({ ...ada.card, last_contact_at: 0 }, { came_for: 'I want the members to edit the events page', left_reason: 'missing_feature', left_note: 'It could not do forms', next_step: null, next_step_on: null, last_contact_at: 0, last_contact_kind: 'wrote', written: true });
    assert.equal(ada.card.last_contact_at, read.body.card.last_contact.at);
  });
});

test('customer card: a line that is no note, reply or call, has no words, is too long, names another account\'s site, or is saved as something it cannot be is refused, and nothing is written', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    await log(env, { account_id: 'acct-1', kind: 'note', text: 'kept' });
    const before = tables(env);
    const refusals = [
      [undefined, 'no_such_account'], [{ kind: 'note', text: 'x' }, 'no_such_account'], [{ account_id: 'acct-nobody', kind: 'note', text: 'x' }, 'no_such_account'],
      [{ account_id: 'acct-1', text: 'x' }, 'bad_kind'], [{ account_id: 'acct-1', kind: 'wrote', text: 'x' }, 'bad_kind'], [{ account_id: 'acct-1', kind: 'came_for', text: 'x' }, 'bad_kind'], [{ account_id: 'acct-1', kind: 'left_reason', text: 'x' }, 'bad_kind'], [{ account_id: 'acct-1', kind: 'email', text: 'x' }, 'bad_kind'],
      [{ account_id: 'acct-1', kind: 'note' }, 'no_text'], [{ account_id: 'acct-1', kind: 'asked' }, 'no_text'], [{ account_id: 'acct-1', kind: 'asked', text: ' ' }, 'no_text'], [{ account_id: 'acct-1', kind: 'asked', text: 'x'.repeat(2001) }, 'too_long'], [{ account_id: 'acct-1', kind: 'note', text: '   ' }, 'no_text'], [{ account_id: 'acct-1', kind: 'replied', text: null }, 'no_text'],
      [{ account_id: 'acct-1', kind: 'note', text: 'x'.repeat(2001) }, 'too_long'], [{ account_id: 'acct-1', kind: 'call', text: 'x'.repeat(2001) }, 'too_long'], [{ account_id: 'acct-1', kind: 'note', text: 12 }, 'not_text'],
      [{ account_id: 'acct-1', kind: 'note', text: 'x', site_id: 'site-ben' }, 'not_their_site'], [{ account_id: 'acct-1', kind: 'note', text: 'x', site_id: 'site-nowhere' }, 'not_their_site'], [{ account_id: 'acct-1', kind: 'note', text: 'x', site_id: 4 }, 'not_their_site'],
      [{ account_id: 'acct-1', kind: 'note', text: 'x', save_as: 'came_for' }, 'bad_save_as'], [{ account_id: 'acct-1', kind: 'note', text: 'x', save_as: 'asked' }, 'bad_save_as'], [{ account_id: 'acct-1', kind: 'asked', text: 'x', save_as: 'asked' }, 'bad_save_as'], [{ account_id: 'acct-1', kind: 'call', text: 'x', save_as: 'left_reason', reason: 'price' }, 'bad_save_as'], [{ account_id: 'acct-1', kind: 'replied', text: 'x', save_as: 'next_step' }, 'bad_save_as'],
      [{ account_id: 'acct-1', kind: 'replied', text: 'x', save_as: 'left_reason' }, 'bad_reason'], [{ account_id: 'acct-1', kind: 'replied', text: 'x', save_as: 'left_reason', reason: 'cheap' }, 'bad_reason'],
      // A reply too long for the card is refused whole: the reply is not kept without it.
      [{ account_id: 'acct-1', kind: 'replied', text: 'x'.repeat(281), save_as: 'came_for' }, 'too_long'], [{ account_id: 'acct-1', kind: 'replied', text: 'x'.repeat(281), save_as: 'left_reason', reason: 'price' }, 'too_long'],
    ];
    for (const [body, code] of refusals) {
      const r = await log(env, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.body.code, code, JSON.stringify(body));
      assert.match(r.body.error, /^[A-Z][^<>{}]+\.$/, 'a plain sentence');
      assert.equal(tables(env), before, JSON.stringify(body));
    }
  });
});

test('customer card: any line can be removed and the card stays; the page answers the newest two hundred lines', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    const came = await log(env, { account_id: 'acct-1', kind: 'replied', text: 'For the club', save_as: 'came_for' });
    const ids = (await page(env)).body.log.map(l => l.id);
    assert.equal(ids.length, 2);
    for (const id of ids) assert.deepEqual((await post(env, '/admin/cloud/customer/log/remove', { id })).body, { ok: true });
    assert.equal((await post(env, '/admin/cloud/customer/log/remove', { id: String(came.body.line.id) })).status, 200, 'a line already gone is no trouble');
    const after = (await page(env)).body;
    assert.deepEqual(after.log, []);
    assert.equal(after.card.came_for, 'For the club', 'the card keeps what it was told');
    assert.equal(after.card.last_contact, null);
    const o = (await get(env, '/admin/cloud/overview')).body;
    assert.equal(o.reasons.came_for.length, 1, 'and the overview still lists it');
    assert.ok(o.reasons.came_for[0].at > 0, 'dated by when the card was last saved');

    const before = tables(env);
    for (const id of [undefined, null, 'abc', '', 0, -1, 1.5, true, '1 OR 1=1', [1]]) {
      const r = await post(env, '/admin/cloud/customer/log/remove', { id });
      assert.equal(r.status, 400, String(id));
      assert.deepEqual(r.body, { error: 'That is not a line of the log.', code: 'bad_line' });
    }
    assert.equal((await post(env, '/admin/cloud/customer/log/remove', undefined)).status, 400);
    assert.equal(tables(env), before);

    for (let i = 0; i < LOG_PAGE_MAX + 5; i++) await addLine(env, { account_id: 'acct-ben', kind: 'note', text: `line ${i}`, by: 'operator', at: 1000 + i });
    const many = (await page(env, 'acct-ben')).body.log;
    assert.equal(many.length, LOG_PAGE_MAX);
    assert.deepEqual([many[0].text, many[many.length - 1].text], [`line ${LOG_PAGE_MAX + 4}`, 'line 5']);
  });
});

test('customer card: what a person asked for is a line of its own, from the operator or from a reply; it is told and untold; the overview lists it without the operator\'s own accounts; the file carries it', { skip: d1Skip }, async () => {
  assert.ok(LOG_KINDS.includes('asked'));
  const { env } = world({ OPERATOR_TIMEZONE: 'UTC' });
  await quiet(async () => {
    // Written down by the operator (heard on a call, say): theirs, about one of the person's sites.
    const heard = await log(env, { account_id: 'acct-1', kind: 'asked', text: '  A way to add a form  ', site_id: 'site-1' });
    assert.equal(heard.status, 200);
    assert.deepEqual({ ...heard.body.line, id: 0, at: 0 }, { id: 0, at: 0, kind: 'asked', text: 'A way to add a form', by: 'operator', via: null, site_id: 'site-1', told_at: null });
    assert.equal('asked' in heard.body, false);
    assert.equal(heard.body.card.last_contact, null, 'what they asked for is not contact by itself');
    // From a reply: the reply is kept as a reply, and its words once more as what they asked for, both the person's.
    const reply = await log(env, { account_id: 'acct-ben', kind: 'replied', text: HOSTILE, save_as: 'asked' });
    assert.equal(reply.status, 200);
    assert.deepEqual([reply.body.line.kind, reply.body.line.by, reply.body.line.text], ['replied', 'person', HOSTILE]);
    assert.deepEqual({ ...reply.body.asked, id: 0, at: 0 }, { id: 0, at: 0, kind: 'asked', text: HOSTILE, by: 'person', via: null, site_id: null, told_at: null });
    assert.deepEqual(lines(env, 'acct-ben').map(l => [l.kind, l.by]), [['replied', 'person'], ['asked', 'person']]);
    assert.deepEqual([reply.body.card.came_for, reply.body.card.left_reason, reply.body.card.last_contact.kind], [null, null, 'replied'], 'the card is not touched');
    assert.equal(count(env, 'customer_card'), 0);
    // The operator's own accounts can have such lines too; they are in no list.
    await log(env, { account_id: 'acct-op', kind: 'asked', text: 'OPERATOR-ONLY' });
    await log(env, { account_id: 'acct-op2', kind: 'replied', text: 'OPERATOR-ONLY', save_as: 'asked' });
    env.kiln_cloud.exec("UPDATE customer_log SET at = at - 5000 WHERE account_id = 'acct-1'");

    // Told: the line says when; told again, the first time stays; told: false takes it back.
    const told = (body, token) => post(env, '/admin/cloud/customer/log/told', body, token);
    const id = reply.body.asked.id;
    const one = await told({ id });
    assert.equal(one.status, 200);
    assert.deepEqual({ ...one.body.line, told_at: 0 }, { ...reply.body.asked, told_at: 0 });
    assert.ok(Math.abs(one.body.line.told_at - Date.now()) < 5000);
    env.kiln_cloud.exec('UPDATE customer_log SET told_at = 777 WHERE id = ?', id);
    assert.equal((await told({ id: String(id), told: true })).body.line.told_at, 777, 'the first time stays');
    const o = (await get(env, '/admin/cloud/overview')).body;
    assert.deepEqual(o.reasons.asked.map(x => [x.account_id, x.who, x.text, x.told_at]), [['acct-ben', '@ben-example', HOSTILE, 777], ['acct-1', '@ada', 'A way to add a form', null]]);
    assert.deepEqual(Object.keys(o.reasons.asked[0]).sort(), ['account_id', 'at', 'id', 'text', 'told_at', 'who']);
    assert.equal(o.reasons.asked[0].id, id);
    assert.equal(JSON.stringify(o.reasons).includes('OPERATOR-ONLY'), false);
    assert.equal((await page(env, 'acct-ben')).body.log.find(l => l.kind === 'asked').told_at, 777);
    assert.deepEqual((await told({ id, told: false })).body.line.told_at, null);
    assert.equal(env.kiln_cloud.row('SELECT told_at FROM customer_log WHERE id = ?', id).told_at, null);

    // Only a line of what a person asked for can be told; anything else is refused and nothing changes.
    const before = tables(env);
    const replied = reply.body.line.id;
    for (const [body, code] of [[undefined, 'bad_line'], [{}, 'bad_line'], [{ id: 'abc' }, 'bad_line'], [{ id: 0 }, 'bad_line'], [{ id: -3 }, 'bad_line'], [{ id: 1.5 }, 'bad_line'], [{ id: 99999 }, 'bad_line'], [{ id: replied }, 'bad_line'], [{ id, told: 'yes' }, 'bad_told'], [{ id, told: 1 }, 'bad_told'], [{ id, told: null }, 'bad_told']]) {
      const r = await told(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.body.code, code, JSON.stringify(body));
      assert.match(r.body.error, /^[A-Z][^<>{}]+\.$/, 'a plain sentence');
      assert.equal(tables(env), before, JSON.stringify(body));
    }

    // The file's log carries it like any line, and it can be removed like any line.
    const rows = readCsv((await get(env, '/admin/cloud/customers.csv')).text);
    const today = dayIn(Date.now(), 'UTC');
    assert.equal(rows.find(r => r[0] === '\'@ada')[16], `${dayIn(Date.now() - 5000, 'UTC')} asked: A way to add a form`);
    assert.equal(rows.find(r => r[0] === '\'@ben-example')[16], `${today} replied: ${HOSTILE} | ${today} asked: ${HOSTILE}`);
    assert.deepEqual((await post(env, '/admin/cloud/customer/log/remove', { id })).body, { ok: true });
    assert.deepEqual((await get(env, '/admin/cloud/overview')).body.reasons.asked.map(x => x.account_id), ['acct-1']);
    assert.equal((await told({ id })).status, 400, 'a line that is gone cannot be told');
  });
});

// ─── Free days, the overview, the file ───────────────────────────────────────

test('customer card: free days the operator gives are noted in the person\'s log by Kiln, beside the line of the activity record', { skip: d1Skip }, async () => {
  const { env } = world({ ACTIVITY_RECORD: 'on' });
  await quiet(async () => {
    assert.equal((await post(env, '/admin/cloud/grant', { site_id: 'site-ben', more_days: true })).status, 200);
    assert.deepEqual(lines(env, 'acct-ben'), [{ kind: 'note', text: 'Gave 7 more free days for ben-example/shop', by: 'kiln', via: null, site_id: 'site-ben' }]);
    assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM activity WHERE kind = 'free_days_given' AND \"by\" = 'operator'").n, 1);
    assert.equal((await page(env, 'acct-ben')).body.card.last_contact, null, 'a note is not contact');
    // A site with a subscription gets no days and no note.
    env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = 'sub_1' WHERE id = 'site-1'");
    assert.equal((await post(env, '/admin/cloud/grant', { site_id: 'site-1', more_days: true })).status, 409);
    assert.deepEqual(lines(env, 'acct-1'), []);
  });
});

test('customer card: the overview gives each customer a card and a name, lists what people came for and left for without the operator\'s own accounts, and the reasons with their words', { skip: d1Skip }, async () => {
  const { env } = world();
  env.kiln_cloud.exec("UPDATE accounts SET utm_campaign = 'launch' WHERE id = 'acct-ben'");
  await quiet(async () => {
    await card(env, { account_id: 'acct-1', came_for: 'The club page', left_reason: 'price', left_note: HOSTILE });
    await card(env, { account_id: 'acct-ben', came_for: 'A shop', next_step: 'Write again', next_step_on: '2026-12-10' });
    await card(env, { account_id: 'acct-op', came_for: 'OPERATOR-ONLY', left_reason: 'price' });
    await card(env, { account_id: 'acct-op2', came_for: 'OPERATOR-ONLY', left_reason: 'other' });
    env.kiln_cloud.exec("UPDATE customer_log SET at = at - 5000 WHERE account_id = 'acct-1'");
    const r = await get(env, '/admin/cloud/overview');
    assert.equal(r.status, 200);
    const o = r.body;
    assert.deepEqual(o.customers.map(c => [c.id, c.operator, c.name]).sort(), [['acct-1', false, null], ['acct-ben', false, 'Ben Example'], ['acct-op', true, null], ['acct-op2', true, 'Op Erator']]);
    const ben = o.customers.find(c => c.id === 'acct-ben');
    assert.deepEqual(ben.card, { came_for: 'A shop', left_reason: null, left_note: null, next_step: 'Write again', next_step_on: '2026-12-10', last_contact_at: null, last_contact_kind: null, written: false });
    assert.equal(o.customers.find(c => c.id === 'acct-op').card.came_for, 'OPERATOR-ONLY');
    assert.deepEqual(o.reasons.came_for.map(x => [x.account_id, x.who, x.text, x.campaign]), [['acct-ben', '@ben-example', 'A shop', 'launch'], ['acct-1', '@ada', 'The club page', null]]);
    assert.ok(o.reasons.came_for.every(x => x.at > 0));
    assert.deepEqual(o.reasons.left.map(x => [x.account_id, x.who, x.reason, x.note]), [['acct-1', '@ada', 'price', HOSTILE]]);
    assert.deepEqual(o.reasons.left_counts, { price: 1, missing_feature: 0, too_hard_to_set_up: 0, not_now: 0, chose_other: 0, got_what_i_needed: 0, no_answer: 0, something_broke: 0, other: 0 });
    assert.equal(JSON.stringify(o.reasons).includes('OPERATOR-ONLY'), false);
    assert.deepEqual(o.left_reasons, LEFT_REASONS.map(x => ({ ...x })));
    // Everything the overview answered before is still there.
    assert.equal(o.accounts, 4);
    assert.ok(Array.isArray(o.needs_you) && o.funnel && o.insights && o.needs_hidden);
  });
});

test('customer card: the customers as a file: one row a customer, the operator\'s own accounts left out, formulas made text, quotes doubled, rows ended with CRLF', { skip: d1Skip }, async () => {
  const { env } = world({ OPERATOR_TIMEZONE: 'UTC' });
  env.kiln_cloud.exec("UPDATE accounts SET utm_source = 'news', utm_campaign = 'launch' WHERE id = 'acct-ben'");
  await quiet(async () => {
    await card(env, { account_id: 'acct-1', came_for: '=HYPERLINK("http://evil.example","x")', left_reason: 'price', left_note: 'She said "no", twice', next_step: '+1 call', next_step_on: '2026-12-10' });
    await log(env, { account_id: 'acct-1', kind: 'note', text: '-5 off?\nsecond line' });
    await log(env, { account_id: 'acct-1', kind: 'replied', text: '@mention, with a comma' });
    await log(env, { account_id: 'acct-1', kind: 'call' });
    await card(env, { account_id: 'acct-op', came_for: 'OPERATOR-ONLY', next_step: 'OPERATOR-ONLY' });
    await log(env, { account_id: 'acct-op2', kind: 'note', text: 'OPERATOR-ONLY' });
    const before = tables(env);
    const r = await get(env, '/admin/cloud/customers.csv');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Content-Type'), 'text/csv; charset=utf-8');
    assert.equal(r.headers.get('Content-Disposition'), `attachment; filename="kiln-customers-${dayIn(Date.now(), 'UTC')}.csv"`);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.equal(r.headers.get('Access-Control-Expose-Headers'), 'Content-Disposition', 'the admin page, on another address, may read the file\'s name');
    assert.equal(tables(env), before, 'reading the file keeps nothing');
    assert.equal(r.text.includes('OPERATOR-ONLY'), false);
    for (const own of ['op@example.com', '@operator', 'Op Erator']) assert.equal(r.text.includes(own), false, own);
    assert.equal(r.text.replace(/\r\n/g, '').includes('\r'), false);
    assert.equal(r.text.replace(/\r\n/g, '').includes('\n'), false, 'no line break but the ones that end a row');
    const rows = readCsv(r.text);
    assert.deepEqual(rows[0], [...CSV_COLUMNS]);
    assert.deepEqual(rows.slice(1).map(x => x[0]), ['\'@ben-example', '\'@ada'], 'newest customer first');
    const today = dayIn(Date.now(), 'UTC');
    const [ben, ada] = rows.slice(1);
    assert.deepEqual(ben, ['\'@ben-example', 'ben@example.com', dayIn(Date.now() - 4 * DAY, 'UTC'), dayIn(Date.now() - DAY, 'UTC'), 'added a site', 'ben-example/shop (trialing)', 'news', '', 'launch', '', '', '', '', '', '', '', '']);
    assert.deepEqual(ada.slice(0, 2), ['\'@ada', 'ada@example.com']);
    assert.deepEqual(ada.slice(4, 15), ['added a site', 'ada/club (active)', '', '', '', '\'=HYPERLINK("http://evil.example","x")', 'Price', 'She said "no", twice', '\'+1 call', '2026-12-10', `${today} call`]);
    assert.equal(ada[16], [`${today} came_for: =HYPERLINK("http://evil.example","x")`, `${today} left_reason: price: She said "no", twice`, `${today} note: -5 off? second line`, `${today} replied: @mention, with a comma`, `${today} call`].join(' | '));
    for (const cell of rows.flat()) assert.doesNotMatch(cell, /^[=+\-@\t\r\n]/, cell);
    assert.ok(r.text.includes('"\'=HYPERLINK(""http://evil.example"",""x"")"'), 'as the file holds it');
  });
});

// ─── Removed with the account; the activity record ───────────────────────────

test('customer card: the playbook\'s by-hand delete of an account removes its card and its log and nobody else\'s, and the deleting guide names both', { skip: d1Skip }, async () => {
  const { env } = world();
  await quiet(async () => {
    for (const account_id of ['acct-1', 'acct-ben']) {
      await card(env, { account_id, came_for: 'words', left_reason: 'price' });
      await log(env, { account_id, kind: 'note', text: 'a note' });
    }
  });
  const command = RUNBOOK_HTML.match(/"(DELETE FROM activity WHERE account_id = 'ACCOUNT_ID';[^"]+)"/)?.[1];
  assert.ok(command, 'the playbook has the command');
  assert.ok(command.includes("DELETE FROM customer_log WHERE account_id = 'ACCOUNT_ID';") && command.includes("DELETE FROM customer_card WHERE account_id = 'ACCOUNT_ID';"));
  assert.ok(command.indexOf('customer_card') < command.indexOf('DELETE FROM accounts'), 'the account goes last');
  // As the playbook says: the account's sites are removed first, then the command is run.
  env.kiln_cloud.exec("DELETE FROM sites WHERE account_id = 'acct-ben'");
  env.kiln_cloud.db.exec(command.replaceAll('ACCOUNT_ID', 'acct-ben'));
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM accounts WHERE id = 'acct-ben'").n, 0);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM customer_card WHERE account_id = 'acct-ben'").n, 0);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM customer_log WHERE account_id = 'acct-ben'").n, 0);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM customer_card WHERE account_id = 'acct-1'").n, 1);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) n FROM customer_log WHERE account_id = 'acct-1'").n, 3);
  const guide = readFileSync(new URL('../docs/deleting-data.md', import.meta.url), 'utf8');
  for (const words of ['`customer_card`, `customer_log`', "DELETE FROM customer_log WHERE account_id = '<id>'", "customer_card WHERE account_id = '<id>'"]) assert.ok(guide.includes(words), words);
  // A site's removal leaves both: they are about the person.
  env.kiln_cloud.exec("DELETE FROM sites WHERE account_id = 'acct-1'");
  assert.equal(count(env, 'customer_card'), 1);
});

test('customer card: the activity record can say the operator wrote, and never what was written', { skip: d1Skip }, async () => {
  assert.ok(ACTIVITY_KINDS.includes('operator_wrote'));
  const { env } = world({ ACTIVITY_RECORD: 'on' });
  assert.equal(await noteActivity(env, { account_id: 'acct-1', kind: 'operator_wrote', by: 'operator', detail: { mail: 'personal', way: 'kiln', text: 'Hi Ada, what made you sign up?', subject: 'Question' } }), true);
  const row = { ...env.kiln_cloud.row("SELECT account_id, kind, \"by\", detail FROM activity WHERE kind = 'operator_wrote'") };
  assert.deepEqual({ ...row, detail: JSON.parse(row.detail) }, { account_id: 'acct-1', kind: 'operator_wrote', by: 'operator', detail: { way: 'kiln', mail: 'personal' } });
  assert.equal(JSON.stringify(env.kiln_cloud.db.prepare('SELECT * FROM activity').all()).includes('Hi Ada'), false);
});
