/**
 * The four numbers (worker/four-numbers.js): first change, free days to paid,
 * cancellations, money per paying customer; the operator's fixed monthly
 * costs (KV ops:costs, GET and POST /admin/cloud/costs, operator only); and
 * the money part of Monday's mail. Every test has a fixed clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fourNumbers, weekMoney, readCosts, checkCosts, payingAt, endedIn, monthStarts, COSTS_KEY, COSTS_MAX } from '../worker/four-numbers.js';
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
  // a, b, c, f signed up in the last 30 days (g is left off); a and c published.
  assert.deepEqual(n.last30.first_change, { n: 2, of: 4, pc: 50 });
  // Free days ended: a (paid), b (ran out), f (a card held, never charged). c's end is still to come.
  assert.deepEqual(n.last30.trial_to_paid, { n: 1, of: 3, pc: 33 });
  // Paying 30 days ago: d and e (the operator's own is not counted). d ended; f's end was never a paying one.
  assert.deepEqual(n.last30.cancellations, { n: 1, of: 2, pc: 50 });
  // Paying now: a and e on Kiln Cloud.
  assert.deepEqual(n.last30.per_customer, { money: 9.98, accounts: 2, each: 4.99 });
  assert.deepEqual(n.prev30.first_change, { n: 0, of: 0, pc: null });
  assert.deepEqual(n.prev30.cancellations, { n: 0, of: 2, pc: 0 });
  assert.deepEqual(n.prev30.per_customer, { money: 19.98, accounts: 2, each: 9.99 }, 'd on the hosted plan and e, 30 days ago');
  assert.deepEqual(n.months.map(m => m.month), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  const nov = n.months[4], dec = n.months[5];
  assert.deepEqual([nov.first_change, dec.first_change], [{ n: 1, of: 3, pc: 33 }, { n: 1, of: 1, pc: 100 }]);
  assert.deepEqual([nov.cancellations, dec.cancellations], [{ n: 1, of: 2, pc: 50 }, { n: 0, of: 1, pc: 0 }]);
  assert.deepEqual(n.months[0].per_customer, { money: 0, accounts: 0, each: null });
  assert.equal(n.activity, true);
  // With the activity record off, what it alone can tell is not known, and the rest is counted as before.
  const { env: off } = world({ ACTIVITY_RECORD: 'off' });
  const m = await fourNumbers(off, { now: NOW, rows: rowsOf(off), customers: customersOf(off), leftOff: new Set(['acct-g']), price });
  assert.deepEqual(m.last30.cancellations, { n: null, of: null, pc: null });
  assert.deepEqual(m.last30.first_change, { n: 2, of: 4, pc: 50 });
  assert.deepEqual(m.prev30.per_customer, { money: null, accounts: null, each: null });
});

test('the week\'s money: now, seven days ago from the daily totals, new and cancelled from the activity record, the costs', { skip: d1Skip }, async () => {
  const { env, kv } = world();
  kv.map.set(COSTS_KEY, JSON.stringify([{ name: 'Cloudflare', monthly: 5 }, { name: 'Mail', monthly: 3.5 }]));
  const w = await weekMoney(env, { now: NOW, rows: rowsOf(env), price });
  // Now: the operator's, a, e and g, $4.99 each. New: a and g. Cancelled in the week: nobody (d ended 10 days ago).
  assert.deepEqual(w, { now: 19.96, before: 9.98, fresh: { n: 2, money: 9.98 }, ended: { n: 0, money: 0 }, other: 0, costs: 8.5, after_costs: 11.46 });
  const n = await fourNumbers(env, { now: NOW, rows: rowsOf(env), customers: customersOf(env), leftOff: new Set(['acct-g']), price });
  const lines = moneyLines({ ...w, numbers: n.last30 });
  assert.deepEqual(lines, [
    'Money:',
    '- Money a month: $19.96 now, $9.98 seven days ago',
    '- What moved it: 2 new (+$9.98), 0 cancelled',
    '- Fixed costs: $8.50 a month, so $11.46 a month after costs',
    'In the last 30 days:',
    '- Of those who signed up, published a first change: 2 of 4 (50%)',
    '- Of sites whose free days ended, paid: 1 of 3 (33%)',
    '- Of subscriptions paying 30 days ago, cancelled: 1 of 2 (50%)',
    '- Money a month per paying customer: $4.99 (2 customers)',
  ]);
  assert.match(moneyLines({ ...w, before: null, fresh: null, ended: null, other: null, numbers: {} }).join('\n'), /not known seven days ago[\s\S]*What moved it: not known/);
  assert.equal(moneyToSay({ now: 0, before: 0, costs: 0, fresh: { n: 0 }, ended: { n: 0 }, numbers: { first_change: { of: 0 }, per_customer: { accounts: 0 } } }), false);
  assert.equal(moneyToSay({ now: 0, costs: 12, numbers: {} }), true);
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
  for (const costs of [[{ name: '', monthly: 1 }], [{ name: 'X', monthly: -1 }], [{ name: 'X', monthly: 'lots' }], 'nope', Array.from({ length: COSTS_MAX + 1 }, () => ({ name: 'X', monthly: 1 }))]) {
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
  const r = await quiet(() => morningSummary(env, { now: NOW }));
  assert.equal(r.sent, true);
  assert.equal(r.week, true);
  const raw = String(alerts[0].raw);
  const body = raw.slice(raw.indexOf('\r\n\r\n') + 4).replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const week = body.indexOf('The last seven days:'), money = body.indexOf('Money:');
  assert.ok(week >= 0 && money > week, 'the money part follows the week');
  assert.ok(body.includes('- Money a month: $19.96 now, $9.98 seven days ago'));
  assert.ok(body.includes('- Fixed costs: $5.00 a month, so $14.96 a month after costs'));
  assert.ok(body.includes('- Of subscriptions paying 30 days ago, cancelled: 1 of 2 (50%)'));
  const tue = world(extra);
  alerts.length = 0;
  await quiet(() => morningSummary(tue.env, { now: NOW + DAY }));
  for (const m of alerts) assert.equal(String(m.raw).includes('Money:'), false);
});
