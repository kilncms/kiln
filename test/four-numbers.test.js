/**
 * The four numbers (worker/four-numbers.js): first change, free days to paid,
 * cancellations, money per paying customer; the operator's fixed monthly
 * costs (KV ops:costs, GET and POST /admin/cloud/costs, operator only); and
 * the money part of Monday's mail. Every test has a fixed clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fourNumbers, weekMoney, readCosts, checkCosts, payingAt, endedIn, monthStarts, paidLines, COSTS_KEY, COSTS_MAX, easternMidnight, easternDayStart, windows, feeWindows, feeParts, readStripeFees, keptStripeFees, keepStripeFeesFresh, FEES_KEY } from '../worker/four-numbers.js';
import { moneyLines, moneyToSay, morningSummary } from '../worker/owner-alerts.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400e3;
const NOW = Date.UTC(2026, 11, 7, 8, 30);   // Monday 7 December 2026, 8:30 in UTC
const OWNER = 'owner@example.com';
const price = (plan) => (plan === 'managed' ? 14.99 : 4.99);
const quiet = (fn) => withFetch(async () => undefined, async () => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
});
const act = (env, at, site_id, account_id, kind, detail = null) => env.kiln_cloud.exec('INSERT INTO activity (at, account_id, site_id, kind, "by", detail) VALUES (?, ?, ?, ?, \'stripe\', ?)', at, account_id, site_id, kind, detail ? JSON.stringify(detail) : null);

/**
 * The operator 'ada' (acct-1, paying for a site of her own), and six customers:
 *   a  signed up 10 days ago, published, free days ended 3 days ago and paid (cloud)
 *   b  signed up 20 days ago, never published, free days ran out unpaid
 *   c  signed up 5 days ago, published, still on free days
 *   d  signed up 100 days ago, paid for the hosted plan from day 7, cancelled 10 days ago
 *   e  signed up 90 days ago, paying for Kiln Cloud since day 7
 *   f  signed up 15 days ago, held a card for the free days and was never charged
 * and one more, g, paying but left off the list, so in none of the four.
 */
function world(extra = {}) {
  const kv = fakeKV(), sent = [];
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', ACTIVITY_RECORD: 'on', DAILY_TOTALS: 'on', ...extra });
  env.kiln_cloud.exec('UPDATE accounts SET created_at = ? WHERE id = ?', NOW - 400 * DAY, 'acct-1');
  addSite(env, { id: 'site-op', account_id: 'acct-1', status: 'active', stripe_subscription_id: 'sub_op', created_at: NOW - 300 * DAY, last_publish: NOW - DAY });
  act(env, NOW - 200 * DAY, 'site-op', 'acct-1', 'subscription_started', { plan: 'cloud', period: 'month' });
  const who = (id, ago) => addAccount(env, { id: `acct-${id}`, github_login: `person-${id}`, email: `${id}@example.com`, created_at: NOW - ago * DAY });
  who('a', 10); who('b', 20); who('c', 5); who('d', 100); who('e', 90); who('f', 15); who('g', 12);
  addSite(env, { id: 'site-a', account_id: 'acct-a', repo: 'a/site', origin: 'https://a.example', status: 'active', stripe_subscription_id: 'sub_a', created_at: NOW - 10 * DAY, last_publish: NOW - 8 * DAY });
  act(env, NOW - 3 * DAY, 'site-a', 'acct-a', 'subscription_started', { plan: 'cloud', period: 'month' });
  addSite(env, { id: 'site-b', account_id: 'acct-b', repo: 'b/site', origin: 'https://b.example', status: 'canceled', created_at: NOW - 20 * DAY });
  addSite(env, { id: 'site-c', account_id: 'acct-c', repo: 'c/site', origin: 'https://c.example', status: 'trialing', created_at: NOW - 5 * DAY, last_publish: NOW - DAY });
  addSite(env, { id: 'site-d', account_id: 'acct-d', repo: 'd/site', origin: 'https://d.example', plan: 'managed', status: 'canceled', stripe_subscription_id: 'sub_d', created_at: NOW - 100 * DAY });
  act(env, NOW - 93 * DAY, 'site-d', 'acct-d', 'subscription_started', { plan: 'managed', period: 'month' });
  act(env, NOW - 10 * DAY, 'site-d', 'acct-d', 'subscription_ended', { plan: 'managed', period: 'month' });
  addSite(env, { id: 'site-e', account_id: 'acct-e', repo: 'e/site', origin: 'https://e.example', status: 'active', stripe_subscription_id: 'sub_e', created_at: NOW - 90 * DAY });
  act(env, NOW - 83 * DAY, 'site-e', 'acct-e', 'subscription_started', { plan: 'cloud', period: 'month' });
  addSite(env, { id: 'site-f', account_id: 'acct-f', repo: 'f/site', origin: 'https://f.example', status: 'canceled', stripe_subscription_id: 'sub_f', created_at: NOW - 15 * DAY, access_until: NOW - 8 * DAY });
  act(env, NOW - 8 * DAY, 'site-f', 'acct-f', 'subscription_ended', { plan: 'cloud', period: 'month' });
  addSite(env, { id: 'site-g', account_id: 'acct-g', repo: 'g/site', origin: 'https://g.example', status: 'active', stripe_subscription_id: 'sub_g', created_at: NOW - 12 * DAY, last_publish: NOW - DAY });
  act(env, NOW - 5 * DAY, 'site-g', 'acct-g', 'subscription_started', { plan: 'cloud', period: 'month' });
  // Seven days ago the paying sites brought in $9.98 a month (the operator's and e's).
  env.kiln_cloud.exec('INSERT INTO daily_totals (day, at, accounts, sites, paying, mrr_cents, trialing) VALUES (?, ?, 8, 8, 2, 998, 2)', '2026-11-30', NOW - 7 * DAY);
  return { env, kv, sent };
}
const rowsOf = (env) => env.kiln_cloud.db.prepare('SELECT s.*, a.github_login, a.email FROM sites s JOIN accounts a ON a.id = s.account_id').all().map(r => ({ ...r }));
const customersOf = (env) => env.kiln_cloud.db.prepare('SELECT id, created_at FROM accounts').all().map(r => ({ id: r.id, created_at: r.created_at, operator: r.id === 'acct-1' }));

test('the paying record: who was paying at a moment, and which paying subscriptions ended (a card held for free days never paid, so its end is none)', () => {
  const lines = [
    { at: 10, site_id: 's1', account_id: 'x', kind: 'subscription_started', plan: 'managed', period: 'month' },
    { at: 20, site_id: 's2', account_id: 'y', kind: 'subscription_ended', plan: 'cloud', period: 'month' },
    { at: 30, site_id: 's1', account_id: 'x', kind: 'subscription_renewed', plan: 'cloud', period: 'year' },
    { at: 40, site_id: 's1', account_id: 'x', kind: 'subscription_ended', plan: null, period: null },
  ];
  assert.deepEqual([...payingAt(lines, 10).keys()], []);
  assert.deepEqual(payingAt(lines, 35).get('s1'), { account_id: 'x', plan: 'cloud', period: 'year' });
  assert.deepEqual([...payingAt(lines, 41).keys()], []);
  assert.deepEqual(endedIn(lines, 0, 100).map(l => [l.site_id, l.plan, l.period]), [['s1', 'cloud', 'year']]);
  assert.deepEqual(endedIn(lines, 41, 100), []);
  assert.deepEqual(monthStarts(NOW).map(m => new Date(m).toISOString().slice(0, 7)), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
});

test('the four numbers, last 30 days, the 30 before, and month by month; the operator and the people left off the list are in none', { skip: d1Skip }, async () => {
  const { env } = world();
  const n = await fourNumbers(env, { now: NOW, rows: rowsOf(env), customers: customersOf(env), leftOff: new Set(['acct-g']), price });
  // a, b and f's first seven days ended in the last 30 days (c's have not; g is left off); a published on day 2.
  assert.deepEqual(n.last30.first_change, { n: 1, of: 3, pc: 33, within_days: 7 });
  // Free days ended: a (paid), b (ran out), f (a card held, never charged). c's end is still to come.
  assert.deepEqual(n.last30.trial_to_paid, { n: 1, of: 3, pc: 33 });
  // Paying 30 days ago: d and e (the operator's own is not counted); a began inside. d ended; f's end was never a paying one.
  assert.deepEqual(n.last30.cancellations, { n: 1, of: 3, pc: 33 });
  // Paying now, by the activity record: a and e on Kiln Cloud.
  assert.deepEqual(n.last30.per_customer, { money: 9.98, accounts: 2, each: 4.99, not_known: 0 });
  assert.deepEqual(n.prev30.first_change, { n: 0, of: 0, pc: null, within_days: 7 });
  assert.deepEqual(n.prev30.cancellations, { n: 0, of: 2, pc: 0 });
  assert.deepEqual(n.prev30.per_customer, { money: 19.98, accounts: 2, each: 9.99, not_known: 0 }, 'd on the hosted plan and e, 30 days ago');
  assert.deepEqual(n.months.map(m => m.month), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  const nov = n.months[4], dec = n.months[5];
  assert.deepEqual([nov.first_change, dec.first_change], [{ n: 0, of: 2, pc: 0, within_days: 7 }, { n: 1, of: 1, pc: 100, within_days: 7 }]);
  assert.deepEqual([nov.cancellations, dec.cancellations], [{ n: 1, of: 2, pc: 50 }, { n: 0, of: 2, pc: 0 }]);
  assert.deepEqual(n.months[0].per_customer, { money: 0, accounts: 0, each: null, not_known: 0 });
  assert.equal(n.activity, true);
  // With the activity record off, what it alone can tell is not known, and the rest is counted as before.
  const { env: off } = world({ ACTIVITY_RECORD: 'off' });
  const m = await fourNumbers(off, { now: NOW, rows: rowsOf(off), customers: customersOf(off), leftOff: new Set(['acct-g']), price });
  assert.deepEqual(m.last30.cancellations, { n: null, of: null, pc: null });
  // Without dated publishes, first change keeps its older count: signed up in the window, published at any time.
  assert.deepEqual(m.last30.first_change, { n: 2, of: 4, pc: 50 });
  assert.deepEqual(m.last30.per_customer, { money: null, accounts: null, each: null, not_known: null });
});

test('the week\'s money: now, seven days ago from the daily totals, new and cancelled from the activity record, the costs', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set(COSTS_KEY, JSON.stringify([{ name: 'Cloudflare', monthly: 5 }, { name: 'Mail', monthly: 3.5 }]));
  const w = await weekMoney(env, { now: NOW, rows: rowsOf(env), price });
  // Now: the operator's, a, e and g, $4.99 each. New: a and g. Cancelled in the week: nobody (d ended 10 days ago).
  assert.deepEqual(w, { now: 19.96, before: 9.98, fresh: { n: 2, money: 9.98, not_known: 0 }, ended: { n: 0, money: 0, not_known: 0 }, other: 0, record: 'on', costs: 8.5, after_costs: 11.46, fees: { state: 'not_read_yet' } });
  const n = await fourNumbers(env, { now: NOW, rows: rowsOf(env), customers: customersOf(env), leftOff: new Set(['acct-g']), price });
  const lines = moneyLines({ ...w, numbers: n.last30 });
  assert.deepEqual(lines, [
    'Money:',
    '- Money a month: $19.96 now, $9.98 seven days ago',
    '- What moved it: 2 new (+$9.98), 0 cancelled',
    '- Fixed costs: $8.50 a month, so $11.46 a month after costs',
    "- Stripe's fees: not known (not read from Stripe yet)",
    'In the last 30 days:',
    '- Of those whose first 7 days ended, published a first change in them: 1 of 3 (33%)',
    '- Of sites whose free days ended, paid: 1 of 3 (33%)',
    '- Of subscriptions paying at some point, cancelled: 1 of 3 (33%)',
    '- Money a month per paying customer: $4.99 (2 customers)',
  ]);
  assert.match(moneyLines({ ...w, before: null, fresh: null, ended: null, other: null, numbers: {} }).join('\n'), /not known seven days ago[\s\S]*What moved it: not known/);
  assert.equal(moneyToSay({ now: 0, before: 0, costs: 0, fresh: { n: 0 }, ended: { n: 0 }, numbers: { first_change: { of: 0 }, per_customer: { accounts: 0 } } }), false);
  assert.equal(moneyToSay({ now: 0, costs: 12, numbers: {} }), true);
});

test('the week\'s money leaves the operator\'s own paid sites out, and says so where their share a week ago was not kept', { skip: d1Skip }, async () => {
  const own = ['acct-1'];
  const { env, kv } = world();
  // A second site of the operator's own began this week, and a third ended.
  addSite(env, { id: 'site-op2', account_id: 'acct-1', repo: 'ada/try', origin: 'https://try.example', plan: 'managed', status: 'active', created_at: NOW - 2 * DAY });
  act(env, NOW - 2 * DAY, 'site-op2', 'acct-1', 'subscription_started', { plan: 'managed', period: 'month' });
  act(env, NOW - 100 * DAY, 'site-op3', 'acct-1', 'subscription_started', { plan: 'cloud', period: 'month' });
  act(env, NOW - DAY, 'site-op3', 'acct-1', 'subscription_ended', { plan: 'cloud', period: 'month' });
  const week = () => weekMoney(env, { now: NOW, rows: rowsOf(env), price, own });
  const moved = { fresh: { n: 2, money: 9.98, not_known: 0 }, ended: { n: 0, money: 0, not_known: 0 }, other: 0 };
  const part = ({ now, before, before_own, fresh, ended, other }) => ({ now, before, before_own, fresh, ended, other });
  // Not kept that day: the line holds every site, so what customers paid then is not known, and is not guessed.
  assert.deepEqual(part(await week()), { now: 14.97, before: null, before_own: true, ...moved });
  assert.equal(moneyLines(await week())[1], '- Money a month: $14.97 now, not known seven days ago (what your own sites added that day was not kept yet)');
  kv.map.set('totals:own', JSON.stringify({ '2026-11-30': 499 }));
  assert.deepEqual(part(await week()), { now: 14.97, before: 4.99, before_own: undefined, ...moved });
  // An operator with no paid site of their own: the line is the customers' money as it stands, kept share or not.
  const none = world();
  none.env.kiln_cloud.exec("DELETE FROM activity WHERE account_id = 'acct-1'");
  none.env.kiln_cloud.exec("DELETE FROM sites WHERE account_id = 'acct-1'");
  assert.equal((await weekMoney(none.env, { now: NOW, rows: rowsOf(none.env), price, own })).before, 9.98);
});

test('fixed costs: only the operator reads or writes them; a bad list is refused in plain words and keeps nothing', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set('csess:tok-a', JSON.stringify({ account_id: 'acct-a', login: 'person-a', gh: 'gho_a' }));
  const call = async (method, path, { token = 'tok', body } = {}) => {
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env));
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  assert.deepEqual((await call('GET', '/admin/cloud/costs')).json, { ok: true, lines: [], total: 0 });
  const saved = await call('POST', '/admin/cloud/costs', { body: { costs: [{ name: '  Cloudflare\n Workers ', monthly: 5 }, { name: 'Mail', monthly: '$3.50' }] } });
  assert.deepEqual(saved.json, { ok: true, lines: [{ name: 'Cloudflare Workers', monthly: 5 }, { name: 'Mail', monthly: 3.5 }], total: 8.5 });
  assert.deepEqual(JSON.parse(kv.map.get(COSTS_KEY)), [{ name: 'Cloudflare Workers', monthly: 5 }, { name: 'Mail', monthly: 3.5 }]);
  for (const costs of [[{ name: '', monthly: 1 }], [{ name: 'X', monthly: -1 }], [{ name: 'X', monthly: 'lots' }], [{ name: 'X', monthly: '0x10' }], [{ name: 'X', monthly: '1e3' }], [{ name: 'X', monthly: 'Infinity' }], 'nope', Array.from({ length: COSTS_MAX + 1 }, () => ({ name: 'X', monthly: 1 }))]) {
    const r = await call('POST', '/admin/cloud/costs', { body: { costs } });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /^[A-Z][^<>]*\.$/);
  }
  assert.equal(JSON.parse(kv.map.get(COSTS_KEY)).length, 2, 'a refused list keeps the one before');
  for (const [method, body] of [['GET'], ['POST', { costs: [] }]]) assert.equal((await call(method, '/admin/cloud/costs', { token: 'tok-a', body })).status, 403);
  assert.equal(JSON.parse(kv.map.get(COSTS_KEY)).length, 2);
  // Removing every line is a list too.
  assert.deepEqual((await call('POST', '/admin/cloud/costs', { body: { costs: [] } })).json, { ok: true, lines: [], total: 0 });
  assert.deepEqual(await readCosts(env), { lines: [], total: 0 });
  assert.deepEqual(checkCosts([{ name: 'A', monthly: 1.239 }]).lines, [{ name: 'A', monthly: 1.24 }]);
  // Letters that turn the direction of text are taken out of a name; "$1,200.50" is a plain amount.
  assert.deepEqual(checkCosts([{ name: 'Mail\u202e lanruoJ', monthly: '$1,200.50' }]).lines, [{ name: 'Mail lanruoJ', monthly: 1200.5 }]);
  // The overview carries the costs and the four numbers.
  await call('POST', '/admin/cloud/costs', { body: { costs: [{ name: 'Cloudflare', monthly: 5 }] } });
  const o = (await call('GET', '/admin/cloud/overview')).json;
  assert.deepEqual(o.costs, { lines: [{ name: 'Cloudflare', monthly: 5 }], total: 5 });
  assert.ok(o.insights.numbers && o.insights.numbers.last30 && o.insights.numbers.months.length === 6);
  assert.equal(o.insights.numbers.last30.per_customer.accounts, 3, 'a, e and g pay; the operator is not a customer (no card keeps g off the list here)');
});

test('Monday\'s mail has the money part after the week; a Tuesday has none', { skip: d1Skip }, async () => {
  const alerts = [];
  const extra = {
    CUSTOMER_CARD: 'on', AUTO_NOTES: 'on', OWNER_ALERTS: 'on', OPERATOR_TIMEZONE: 'UTC', OPERATOR_NAME: 'Olive Example',
    NOTIFY: { send: async (m) => { alerts.push(m); } }, NOTIFY_TO: OWNER, CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com',
    HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example',
  };
  const { env, kv } = world(extra);
  kv.map.set(COSTS_KEY, JSON.stringify([{ name: 'Cloudflare', monthly: 5 }]));
  kv.map.set('totals:own', JSON.stringify({ '2026-11-30': 499 }));   // what the operator's own site added that day
  addSite(env, { id: 'site-op2', account_id: 'acct-1', name: 'My Own Try', repo: 'ada/try', origin: 'https://try.example', status: 'active', stripe_subscription_id: 'sub_op2', created_at: NOW - 2 * DAY });
  act(env, NOW - DAY, 'site-op2', 'acct-1', 'subscription_started', { plan: 'cloud', period: 'month' });
  const r = await quiet(() => morningSummary(env, { now: NOW }));
  assert.equal(r.sent, true);
  assert.equal(r.week, true);
  const raw = String(alerts[0].raw);
  const body = raw.slice(raw.indexOf('\r\n\r\n') + 4).replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const week = body.indexOf('The last seven days:'), money = body.indexOf('Money:');
  assert.ok(week >= 0 && money > week, 'the money part follows the week');
  // a, e and g now, e alone a week ago: neither of the operator's two sites is in it, nor among those who began to pay.
  assert.ok(body.includes('- Money a month: $14.97 now, $4.99 seven days ago'), body);
  assert.ok(body.includes('- What moved it: 2 new (+$9.98), 0 cancelled'));
  assert.ok(body.includes('- Fixed costs: $5.00 a month, so $9.97 a month after costs'));
  assert.equal(body.includes('My Own Try'), false);
  // g has no card here, so g is counted: d and e paying as the 30 days began, a and g began inside them; d ended.
  assert.ok(body.includes('- Of subscriptions paying at some point, cancelled: 1 of 4 (25%)'));
  const tue = world(extra);
  alerts.length = 0;
  await quiet(() => morningSummary(tue.env, { now: NOW + DAY }));
  for (const m of alerts) assert.equal(String(m.raw).includes('Money:'), false);
});

// ─── Review fixes: one test for each finding ────────────────────────────────

const callAs = async (env, method, path, { token = 'tok', body } = {}) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env));
  return { status: res.status, json: await res.json().catch(() => null) };
};
const counted = (env, extra = {}) => fourNumbers(env, { now: NOW, rows: rowsOf(env), customers: customersOf(env), leftOff: new Set(['acct-g']), price, ...extra });
const person = (env, id, ago) => addAccount(env, { id: `acct-${id}`, github_login: `person-${id}`, email: `${id}@example.com`, created_at: NOW - ago * DAY });

test('finding 1, cancelled: the sites that began paying inside the window are in the share, so it is never "1 of 0"', { skip: d1Skip }, async () => {
  // Only one customer, who began paying and stopped inside the last 30 days: 1 of 1, where the share before said 1 of 0.
  const env = cloudEnv(fakeKV(), { CLOUD_ADMIN: 'ada', ACTIVITY_RECORD: 'on' });
  person(env, 'h', 25);
  addSite(env, { id: 'site-h', account_id: 'acct-h', repo: 'h/site', origin: 'https://h.example', status: 'canceled', stripe_subscription_id: 'sub_h', created_at: NOW - 25 * DAY, paid_until: NOW - 5 * DAY });
  act(env, NOW - 18 * DAY, 'site-h', 'acct-h', 'subscription_started', { plan: 'cloud', period: 'month' });
  act(env, NOW - 6 * DAY, 'site-h', 'acct-h', 'subscription_ended', { plan: 'cloud', period: 'month' });
  assert.deepEqual((await counted(env)).last30.cancellations, { n: 1, of: 1, pc: 100 });
  // In the full world: d and e paying as the window began, a and h began inside it; d and h ended.
  const { env: w } = world();
  person(w, 'h', 25);
  addSite(w, { id: 'site-h', account_id: 'acct-h', repo: 'h/site', origin: 'https://h.example', status: 'canceled', stripe_subscription_id: 'sub_h', created_at: NOW - 25 * DAY, paid_until: NOW - 5 * DAY });
  act(w, NOW - 18 * DAY, 'site-h', 'acct-h', 'subscription_started', { plan: 'cloud', period: 'month' });
  act(w, NOW - 6 * DAY, 'site-h', 'acct-h', 'subscription_ended', { plan: 'cloud', period: 'month' });
  const n = await counted(w);
  assert.deepEqual(n.last30.cancellations, { n: 2, of: 4, pc: 50 });
  for (const s of [n.last30, n.prev30, ...n.months]) assert.ok(s.cancellations.n <= s.cancellations.of, 'never more cancelled than paying');
});

test('finding 2, a paying site removed by its owner stops paying then, and counts as cancelled then (Stripe\'s notice found no site)', { skip: d1Skip }, async () => {
  const { env } = world();
  person(env, 'r', 60);
  act(env, NOW - 60 * DAY, 'site-r', 'acct-r', 'site_added');
  act(env, NOW - 50 * DAY, 'site-r', 'acct-r', 'subscription_started', { plan: 'cloud', period: 'month' });
  act(env, NOW - 6 * DAY, 'site-r', 'acct-r', 'site_removed');   // the row is gone; no subscription_ended line came
  const n = await counted(env);
  assert.deepEqual(n.last30.per_customer, { money: 9.98, accounts: 2, each: 4.99, not_known: 0 }, 'r is not paying now');
  assert.deepEqual(n.prev30.per_customer, { money: 24.97, accounts: 3, each: 8.32, not_known: 0 }, 'd, e and r paying 30 days ago');
  assert.deepEqual(n.last30.cancellations, { n: 2, of: 4, pc: 50 }, 'd ended and r was removed, of d, e, r and a');
  const w = await weekMoney(env, { now: NOW, rows: rowsOf(env), price });
  assert.deepEqual(w.ended, { n: 1, money: 4.99, not_known: 0 });
});

test('finding 3, money per paying customer is counted one way for every window, now too: the activity record, past due paying until it ends', { skip: d1Skip }, async () => {
  const { env } = world();
  // p is behind on a payment, after paying since 43 days ago; q was set active by hand, with no subscription.
  person(env, 'p', 50); person(env, 'q', 40);
  addSite(env, { id: 'site-p', account_id: 'acct-p', repo: 'p/site', origin: 'https://p.example', status: 'past_due', stripe_subscription_id: 'sub_p', created_at: NOW - 50 * DAY, paid_until: NOW - 2 * DAY });
  act(env, NOW - 43 * DAY, 'site-p', 'acct-p', 'subscription_started', { plan: 'cloud', period: 'month' });
  addSite(env, { id: 'site-q', account_id: 'acct-q', repo: 'q/site', origin: 'https://q.example', status: 'active', created_at: NOW - 40 * DAY });
  const n = await counted(env);
  assert.deepEqual(n.last30.per_customer, { money: 14.97, accounts: 3, each: 4.99, not_known: 0 }, 'a, e and p now; q is not on record as paying');
  assert.deepEqual(n.prev30.per_customer, { money: 24.97, accounts: 3, each: 8.32, not_known: 0 }, 'd, e and p 30 days ago');
});

test('finding 4, money is never priced from a checkout line: the subscription\'s own line, else the site as it is, else not known', { skip: d1Skip }, async () => {
  const byPeriod = (plan, period) => (plan === 'managed' ? (period === 'year' ? 12.5 : 14.99) : (period === 'year' ? 4.5 : 4.99));
  const env = cloudEnv(fakeKV(), { CLOUD_ADMIN: 'ada', ACTIVITY_RECORD: 'on' });
  person(env, 'y', 30); person(env, 'z', 30); person(env, 'x', 60); person(env, 'v', 10);
  // y: the checkout line names Kiln Cloud alone; the site is on the hosted plan by the year now.
  addSite(env, { id: 'site-y', account_id: 'acct-y', repo: 'y/site', origin: 'https://y.example', plan: 'managed', billing_period: 'year', status: 'active', stripe_subscription_id: 'sub_y', created_at: NOW - 30 * DAY });
  act(env, NOW - 20 * DAY, 'site-y', 'acct-y', 'subscription_started', { plan: 'cloud' });
  // z: its own started line says Kiln Cloud by the year, whatever the row says.
  addSite(env, { id: 'site-z', account_id: 'acct-z', repo: 'z/site', origin: 'https://z.example', billing_period: 'month', status: 'active', stripe_subscription_id: 'sub_z', created_at: NOW - 30 * DAY });
  act(env, NOW - 20 * DAY, 'site-z', 'acct-z', 'subscription_started', { plan: 'cloud', period: 'year' });
  // x: a checkout line only, and the site removed since: its money 30 days ago is not known.
  act(env, NOW - 50 * DAY, 'site-x', 'acct-x', 'subscription_started', { plan: 'managed' });
  act(env, NOW - 20 * DAY, 'site-x', 'acct-x', 'site_removed');
  // v: began this week at checkout and was removed: not known either way.
  act(env, NOW - 3 * DAY, 'site-v', 'acct-v', 'subscription_started', { plan: 'managed' });
  act(env, NOW - DAY, 'site-v', 'acct-v', 'site_removed');
  const n = await counted(env, { price: byPeriod });
  assert.deepEqual(n.last30.per_customer, { money: 17, accounts: 2, each: 8.5, not_known: 0 });
  assert.deepEqual(n.prev30.per_customer, { money: null, accounts: null, each: null, not_known: 1 }, 'x was paying, its money not known: "not known", not "nobody"');
  assert.match(moneyLines({ ...(await weekMoney(env, { now: NOW, rows: rowsOf(env), price: byPeriod })), numbers: n.prev30 }).join('\n'), /Money a month per paying customer: not known/);
  const w = await weekMoney(env, { now: NOW, rows: rowsOf(env), price: byPeriod });
  assert.deepEqual([w.fresh, w.ended], [{ n: 1, money: 0, not_known: 1 }, { n: 1, money: 0, not_known: 1 }]);
  assert.equal(w.now, 17.49, 'the Money page\'s own figure stays as it is: the sites as they are now ($12.50 and $4.99)');
  const said = moneyLines({ ...w, numbers: n.last30 }).join('\n');
  assert.match(said, /What moved it: 1 new \(money not known\), 1 cancelled \(money not known\)/);
  assert.match(moneyLines({ ...w, fresh: { n: 2, money: 4.99, not_known: 1 } }).join('\n'), /2 new \(\+\$4\.99, money of 1 site not known\)/);
});

test('finding 5, paid after free days counts removed sites whose free days had ended, and past due only after a charge', { skip: d1Skip }, async () => {
  const { env } = world();
  person(env, 'k', 25); person(env, 'n', 12); person(env, 'm', 20);
  // Removed after the free days ended, never paid (b's second site); removed after paying (k); removed during the free days (not counted).
  act(env, NOW - 20 * DAY, 'site-r1', 'acct-b', 'site_added'); act(env, NOW - 5 * DAY, 'site-r1', 'acct-b', 'site_removed');
  act(env, NOW - 25 * DAY, 'site-r2', 'acct-k', 'site_added'); act(env, NOW - 18 * DAY, 'site-r2', 'acct-k', 'subscription_started', { plan: 'cloud', period: 'month' });
  act(env, NOW - 4 * DAY, 'site-r2', 'acct-k', 'site_removed');
  act(env, NOW - 20 * DAY, 'site-r3', 'acct-b', 'site_added'); act(env, NOW - 16 * DAY, 'site-r3', 'acct-b', 'site_removed');
  // Past due: n's first charge failed (never charged); m was charged once and is behind on the next.
  addSite(env, { id: 'site-n', account_id: 'acct-n', repo: 'n/site', origin: 'https://n.example', status: 'past_due', stripe_subscription_id: 'sub_n', created_at: NOW - 12 * DAY });
  addSite(env, { id: 'site-m', account_id: 'acct-m', repo: 'm/site', origin: 'https://m.example', status: 'past_due', stripe_subscription_id: 'sub_m', created_at: NOW - 20 * DAY, paid_until: NOW + 5 * DAY });
  const n = await counted(env);
  // a, b, f as before (1 of 3), with r1 (not paid), r2 (paid), n (not paid), m (paid).
  assert.deepEqual(n.last30.trial_to_paid, { n: 3, of: 7, pc: 43 });
});

test('finding 6, what cannot be read is said as not known, never as none: the costs, and the activity record', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set(COSTS_KEY, JSON.stringify([{ name: 'Cloudflare', monthly: 5 }]));
  const get = kv.get.bind(kv);
  kv.get = async (key, type) => { if (key === COSTS_KEY) throw new Error('KV down'); return get(key, type); };
  assert.equal(await quiet(() => readCosts(env)), null);
  assert.equal((await callAs(env, 'GET', '/admin/cloud/costs')).status, 503);
  const refused = await callAs(env, 'POST', '/admin/cloud/costs', { body: { costs: [{ name: 'Mail', monthly: 3 }] } });
  assert.equal(refused.status, 503);
  assert.match(refused.json.error, /Try again\.$/);
  assert.deepEqual(JSON.parse(kv.map.get(COSTS_KEY)), [{ name: 'Cloudflare', monthly: 5 }], 'the kept list is not replaced');
  const o = (await callAs(env, 'GET', '/admin/cloud/overview')).json;
  assert.equal(o.costs, null);
  assert.ok(o.insights.numbers, 'the numbers are still counted');
  const w = await quiet(() => weekMoney(env, { now: NOW, rows: rowsOf(env), price }));
  assert.deepEqual([w.costs, w.after_costs], [null, null]);
  assert.ok(moneyLines(w).includes('- Fixed costs: not known (they could not be read)'));
  kv.get = get;
  // The activity record: a missing table is the record being off; any other error is an error.
  const prep = env.kiln_cloud.prepare.bind(env.kiln_cloud);
  const failing = (message) => { env.kiln_cloud.prepare = (sql) => { if (/FROM activity WHERE kind IN \(\?/.test(sql) || /kind = 'published'/.test(sql)) throw new Error(message); return prep(sql); }; };
  failing('D1_ERROR: no such table: activity: SQLITE_ERROR');
  assert.equal(await paidLines(env), null);
  failing('D1_ERROR: Network connection lost.');
  await assert.rejects(() => paidLines(env), /Network connection lost/);
  await assert.rejects(() => counted(env), /Network connection lost/);
  const o2 = (await callAs(env, 'GET', '/admin/cloud/overview')).json;
  assert.equal(o2.insights.numbers, undefined, 'the overview leaves the numbers out');
  const w2 = await quiet(() => weekMoney(env, { now: NOW, rows: rowsOf(env), price }));
  assert.deepEqual([w2.record, w2.fresh, w2.ended], ['not_read', null, null]);
  const said = moneyLines({ ...w2, numbers: null }).join('\n');
  assert.match(said, /What moved it: not known \(the activity record could not be read\)/);
  assert.doesNotMatch(said, /is off|In the last 30 days/);
  env.kiln_cloud.prepare = prep;
});

test('finding 7, the week starts at the daily totals line\'s own moment, so a start between that and seven days ago is not counted twice', { skip: d1Skip }, async () => {
  const { env } = world();
  // The line for 30 November was written 20 hours after exactly seven days ago; k began paying between the two,
  // so k is in its money ($14.97: the operator's, e's and k's).
  env.kiln_cloud.exec('UPDATE daily_totals SET at = ?, mrr_cents = 1497 WHERE day = ?', NOW - 7 * DAY + 20 * 3600e3, '2026-11-30');
  person(env, 'k', 14);
  addSite(env, { id: 'site-k', account_id: 'acct-k', repo: 'k/site', origin: 'https://k.example', status: 'active', stripe_subscription_id: 'sub_k', created_at: NOW - 14 * DAY });
  act(env, NOW - 7 * DAY + 2 * 3600e3, 'site-k', 'acct-k', 'subscription_started', { plan: 'cloud', period: 'month' });
  const w = await weekMoney(env, { now: NOW, rows: rowsOf(env), price });
  assert.deepEqual([w.now, w.before, w.fresh, w.other], [24.95, 14.97, { n: 2, money: 9.98, not_known: 0 }, 0]);
});

test('the week\'s leftover is counted in the activity record too: a subscription already behind on a payment when the week began, and cancelled in it, is no "plan change"', { skip: d1Skip }, async () => {
  const { env } = world();
  // p paid from 50 days ago, fell behind before this week began (so the daily totals' $9.98 a week ago leave it out), and ended on Thursday.
  person(env, 'p', 60);
  addSite(env, { id: 'site-p', account_id: 'acct-p', repo: 'p/site', origin: 'https://p.example', status: 'canceled', stripe_subscription_id: 'sub_p', created_at: NOW - 60 * DAY });
  act(env, NOW - 50 * DAY, 'site-p', 'acct-p', 'subscription_started', { plan: 'cloud', period: 'month' });
  act(env, NOW - 4 * DAY, 'site-p', 'acct-p', 'subscription_ended', { plan: 'cloud', period: 'month' });
  const w = await weekMoney(env, { now: NOW, rows: rowsOf(env), price });
  assert.deepEqual([w.now, w.before, w.fresh.money, w.ended], [19.96, 9.98, 9.98, { n: 1, money: 4.99, not_known: 0 }]);
  assert.equal(w.other, 0, 'nothing is left over: p was paying in the record until it ended');
  assert.doesNotMatch(moneyLines(w).join('\n'), /plan changes and other/);
});

// ─── Atlanta time ───────────────────────────────────────────────────────────

test('Atlanta time: midnight on either side of a clock change, and months that begin at local midnight on the 1st', () => {
  // Clocks go back at 2 am on Sunday 1 November 2026: that midnight is still daylight time (UTC-4), the next is UTC-5.
  assert.equal(easternMidnight(2026, 11, 1), Date.UTC(2026, 10, 1, 4));
  assert.equal(easternMidnight(2026, 11, 2), Date.UTC(2026, 10, 2, 5));
  // Clocks go forward at 2 am on Sunday 8 March 2026: that midnight is standard time (UTC-5), the next is UTC-4.
  assert.equal(easternMidnight(2026, 3, 8), Date.UTC(2026, 2, 8, 5));
  assert.equal(easternMidnight(2026, 3, 9), Date.UTC(2026, 2, 9, 4));
  // Months and days past the end roll over.
  assert.equal(easternMidnight(2026, 13, 1), Date.UTC(2027, 0, 1, 5));
  assert.equal(easternMidnight(2026, 3, 0), Date.UTC(2026, 1, 28, 5));
  assert.deepEqual(monthStarts(NOW), [Date.UTC(2026, 6, 1, 4), Date.UTC(2026, 7, 1, 4), Date.UTC(2026, 8, 1, 4), Date.UTC(2026, 9, 1, 4), Date.UTC(2026, 10, 1, 4), Date.UTC(2026, 11, 1, 5)]);
  // Between midnight UTC and midnight Eastern it is still the day before in Atlanta, and the month before on the 1st.
  const lateNov = Date.UTC(2026, 11, 1, 3);   // 10 pm on Monday 30 November in Atlanta
  assert.equal(easternDayStart(lateNov), Date.UTC(2026, 10, 30, 5));
  assert.equal(monthStarts(lateNov, 1)[0], Date.UTC(2026, 10, 1, 4));
  assert.equal(monthStarts(Date.UTC(2026, 11, 1, 5), 1)[0], Date.UTC(2026, 11, 1, 5));   // midnight Eastern: December
  assert.equal(monthStarts(Date.UTC(2026, 11, 1, 5) - 1, 1)[0], Date.UTC(2026, 10, 1, 4));   // a moment before: November
  // The last 30 days are today and the 29 days before it, from local midnight, whatever the clocks did between.
  assert.deepEqual(windows(Date.UTC(2026, 10, 20, 15)), { last30: [Date.UTC(2026, 9, 22, 4), Date.UTC(2026, 10, 20, 15)], prev30: [Date.UTC(2026, 8, 22, 4), Date.UTC(2026, 9, 22, 4)] });
  assert.deepEqual(windows(Date.UTC(2026, 2, 20, 12)), { last30: [Date.UTC(2026, 1, 19, 5), Date.UTC(2026, 2, 20, 12)], prev30: [Date.UTC(2026, 0, 20, 5), Date.UTC(2026, 1, 19, 5)] });
  assert.equal(windows(Date.UTC(2026, 11, 1, 3)).last30[0], Date.UTC(2026, 10, 1, 4));   // 30 November in Atlanta: from 1 November
});

test('Atlanta time in the four numbers: an end at 10 pm on 30 November in Atlanta (3 am on 1 December in UTC) is November\'s', { skip: d1Skip }, async () => {
  const { env } = world();
  act(env, Date.UTC(2026, 11, 1, 3), 'site-e', 'acct-e', 'subscription_ended', { plan: 'cloud', period: 'month' });
  const n = await fourNumbers(env, { now: NOW, rows: rowsOf(env), customers: customersOf(env), leftOff: new Set(['acct-g']), price });
  assert.equal(n.zone, 'America/New_York');
  assert.deepEqual(n.months.map(m => m.month), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  const [nov, dec] = n.months.slice(4);
  assert.equal(nov.from, Date.UTC(2026, 10, 1, 4));
  assert.equal(nov.to, Date.UTC(2026, 11, 1, 5));
  assert.equal(nov.cancellations.n, 2);   // d, and e at 10 pm on the 30th
  assert.equal(dec.cancellations.n, 0);
  assert.equal(n.last30.from, Date.UTC(2026, 10, 8, 5));   // 8 November, local midnight: today is the 7th of December
});

// ─── Stripe's fees ──────────────────────────────────────────────────────────

const bt = (id, at, o) => ({ id, object: 'balance_transaction', created: Math.floor(at / 1000), currency: 'usd', ...o });
/** A sale of $14.99 with $1.05 sales tax kept by Stripe; its card fee is $0.78 ($1.83 with the tax). */
const sale = (id, at) => bt(id, at, { type: 'payment', reporting_category: 'charge', amount: 1604, fee: 183, net: 1421,
  fee_details: [{ type: 'stripe_fee', amount: 78 }, { type: 'withheld_tax', amount: 105 }] });

test('Stripe\'s fees: the sales tax Stripe collects is neither money in nor a fee; its own fee lines are all fee', () => {
  assert.deepEqual(feeParts(sale('a', NOW)), { charged: 1499, fees: 78 });
  assert.deepEqual(feeParts(bt('r', NOW, { type: 'payment_refund', reporting_category: 'refund', amount: -1604, fee: -105, net: -1499, fee_details: [{ type: 'withheld_tax_refund', amount: -105 }] })), { charged: -1499, fees: 0 });
  assert.deepEqual(feeParts(bt('f', NOW, { type: 'stripe_fee', reporting_category: 'fee', amount: -52, fee: 0, net: -52, description: 'Managed Payments' })), { charged: 0, fees: 52 });
  assert.deepEqual(feeParts(bt('d', NOW, { type: 'adjustment', reporting_category: 'dispute', amount: -1604, fee: 1500, net: -3104 })), { charged: -1604, fees: 1500 });
  assert.equal(feeParts(bt('p', NOW, { type: 'payout', reporting_category: 'payout', amount: -5000, fee: 0, net: -5000 })), null);
  // This month, last month and the last 30 days, each from local midnight in Atlanta.
  assert.deepEqual(feeWindows(NOW).map(w => [w.key, w.from, w.to]), [['month', Date.UTC(2026, 11, 1, 5), NOW], ['last_month', Date.UTC(2026, 10, 1, 4), Date.UTC(2026, 11, 1, 5)], ['last30', Date.UTC(2026, 10, 7, 5), Date.UTC(2026, 11, 7, 5)]]);
});

test('Stripe\'s fees: one read of the balance transactions, page by page, kept as totals only; a refusal is "refused", anything else "not read"', async () => {
  const kv = fakeKV();
  const env = { KILN: kv, STRIPE_SECRET_KEY: 'sk_test_key' };
  const pages = [
    [sale('t1', NOW - 2 * DAY), bt('t2', NOW - 2 * DAY, { type: 'stripe_fee', reporting_category: 'fee', amount: -62, fee: 0, net: -62 }), bt('t3', NOW - DAY, { type: 'payout', reporting_category: 'payout', amount: -900, fee: 0, net: -900 })],
    [sale('t4', Date.UTC(2026, 11, 1, 3)), sale('t5', Date.UTC(2026, 10, 5, 12)), bt('t6', NOW - 3 * DAY, { type: 'payment', reporting_category: 'charge', currency: 'eur', amount: 1000, fee: 60, net: 940 })],
  ];
  await withFetch(async (url) => {
    const u = new URL(url);
    if (u.pathname !== '/v1/balance_transactions') return undefined;
    const i = u.searchParams.get('starting_after') === 't3' ? 1 : 0;
    return new Response(JSON.stringify({ object: 'list', data: pages[i], has_more: i === 0 }), { status: 200 });
  }, async (calls) => {
    const got = await readStripeFees(env, { now: NOW });
    assert.equal(calls.length, 2);
    const q = new URL(calls[0].url).searchParams;
    assert.equal(q.get('created[gte]'), String(Date.UTC(2026, 10, 1, 4) / 1000));   // the earliest window: 1 November in Atlanta
    assert.equal(q.get('limit'), '100');
    // This month: t1 and its fee line ($0.62). Last month: t4 (10 pm on 30 November in Atlanta) and t5. Last 30 days: t1, t2, t4.
    assert.deepEqual(got, { at: NOW, state: 'ok', other_currency: 1, windows: [
      { key: 'month', from: Date.UTC(2026, 11, 1, 5), to: NOW, charged: 14.99, fees: 1.4, net: 13.59 },
      { key: 'last_month', from: Date.UTC(2026, 10, 1, 4), to: Date.UTC(2026, 11, 1, 5), charged: 29.98, fees: 1.56, net: 28.42 },
      { key: 'last30', from: Date.UTC(2026, 10, 7, 5), to: Date.UTC(2026, 11, 7, 5), charged: 29.98, fees: 2.18, net: 27.8 },
    ] });
    assert.ok(!JSON.stringify(got).includes('t1'), 'no transaction is kept');
  });
  for (const [status, state] of [[403, 'refused'], [401, 'refused'], [500, 'not_read']]) {
    await withFetch(async () => new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: 'The provided key does not have the required permissions' } }), { status }), async () => {
      assert.deepEqual(await readStripeFees(env, { now: NOW }), { at: NOW, state });
    });
  }
});

test('Stripe\'s fees are read once an Eastern day by the scheduled run, an hour after a read that failed, and never where nobody can pay', async () => {
  const kv = fakeKV();
  const env = { KILN: kv, STRIPE_SECRET_KEY: 'sk_test_key' };
  assert.equal(await keptStripeFees({ KILN: kv }), null);
  assert.deepEqual(await keptStripeFees(env), { state: 'not_read_yet' });
  assert.deepEqual(await keepStripeFeesFresh({ KILN: kv }, { now: NOW }), { skipped: 'billing off' });
  let refuse = true;
  await withFetch(async () => (refuse ? new Response('{}', { status: 403 }) : new Response(JSON.stringify({ data: [sale('t1', NOW - DAY)], has_more: false }), { status: 200 })), async (calls) => {
    assert.deepEqual(await keepStripeFeesFresh(env, { now: NOW }), { state: 'refused' });
    assert.deepEqual(await keptStripeFees(env), { at: NOW, state: 'refused' });
    assert.deepEqual(await keepStripeFeesFresh(env, { now: NOW + 30 * 60e3 }), { skipped: 'fresh' });
    refuse = false;
    assert.deepEqual(await keepStripeFeesFresh(env, { now: NOW + 61 * 60e3 }), { state: 'ok' });
    assert.deepEqual(await keepStripeFeesFresh(env, { now: NOW + 10 * 3600e3 }), { skipped: 'fresh' });   // 6:31 pm in Atlanta, the same day
    assert.equal(calls.length, 2);
    // The next day in Atlanta begins at 05:00 UTC: a run at 04:59 is still the same day, one at 05:01 reads again.
    assert.deepEqual(await keepStripeFeesFresh(env, { now: Date.UTC(2026, 11, 8, 4, 59) }), { skipped: 'fresh' });
    assert.deepEqual(await keepStripeFeesFresh(env, { now: Date.UTC(2026, 11, 8, 5, 1) }), { state: 'ok' });
    assert.equal(calls.length, 3);
  });
  const kept = JSON.parse(kv.map.get(FEES_KEY));
  assert.deepEqual(Object.keys(kept).sort(), ['at', 'other_currency', 'state', 'windows']);
  // Monday's mail says the last 30 days, or why they are not known.
  const base = { now: 4.99, before: 4.99, fresh: { n: 0, money: 0, not_known: 0 }, ended: { n: 0, money: 0, not_known: 0 }, other: 0, record: 'on', costs: 0, after_costs: 4.99 };
  assert.ok(moneyLines({ ...base, fees: kept }).includes("- Charged in the last 30 days: $14.99, Stripe's fees $0.78, so $14.21 after Stripe's fees"));
  assert.ok(moneyLines({ ...base, fees: { at: NOW, state: 'refused' } }).includes("- Stripe's fees: not known (Stripe refused: its key needs permission to read the balance)"));
  assert.ok(moneyLines({ ...base, fees: { state: 'not_read' } }).includes("- Stripe's fees: not known (Stripe could not be read)"));
  assert.ok(!moneyLines({ ...base, fees: null }).some(l => l.includes('Stripe')));
  assert.equal(moneyToSay({ now: 0, costs: 0, numbers: {}, fees: kept }), true);
});

test('Stripe\'s fees: the last 30 days are 30 whole Eastern days, also across a clock change; a page Stripe does not answer is given up', async (t) => {
  for (const now of [Date.UTC(2026, 11, 13, 5, 0, 30), Date.UTC(2026, 10, 20, 5, 1), Date.UTC(2027, 2, 20, 4, 1)]) {
    const w = feeWindows(now).find(x => x.key === 'last30');
    assert.equal(w.to, easternDayStart(now));
    assert.equal(Math.round((w.to - w.from) / 3600e3 / 24), 30);
  }
  const env = { KILN: fakeKV(), STRIPE_SECRET_KEY: 'sk_test_key' };
  // AbortSignal.timeout's timer does not hold Node open, so the test holds it while it waits.
  const hold = setInterval(() => {}, 1000);
  t.after(() => clearInterval(hold));
  await withFetch((url, init) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))), async (calls) => {
    const t0 = Date.now();
    assert.deepEqual(await readStripeFees(env, { now: NOW, callMs: 50 }), { at: NOW, state: 'not_read' });
    assert.equal(calls.length, 1);
    assert.ok(Date.now() - t0 < 2000, 'given up after the time limit');
  });
});
