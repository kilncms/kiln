/**
 * The four numbers the operator watches, and the money part of Monday's mail.
 * Every figure here is a count or a sum over the whole of Kiln: nothing about
 * any one person is kept, and nothing is written but the operator's own list
 * of fixed costs.
 *
 *   first_change   of the accounts whose first seven days ended in the window
 *                  (and not after now), how many published a first change in
 *                  those seven days: the activity record's first `published`
 *                  line for the account, or a site's own `first_publish` or
 *                  `last_publish`, whichever is earliest. While the activity
 *                  record is off: of the accounts that signed up in the window,
 *                  how many have a site that has published (`last_publish`,
 *                  whenever that was), and `within_days` is left out
 *   trial_to_paid  of the sites whose free days ended in the window (seven days
 *                  after the site was added, and not after now), how many were
 *                  paid for: a `subscription_started` line in the activity
 *                  record, a subscription that is active, one that is behind
 *                  on a payment after a charge went through (it has a paid-until
 *                  day), or one that has ended after taking money (billing.js
 *                  neverCharged). Sites removed after their free days ended are
 *                  in it too, when the activity record has the line that said
 *                  the site was added (its start)
 *   cancellations  of the sites paying at some point in the window (paying as
 *                  it began, or begun or paid again inside it), how many
 *                  stopped paying in it: a `subscription_ended` line, or the
 *                  site removed (`site_removed`), while it was paying. All from
 *                  the activity record; the daily totals count the operator's
 *                  own sites too, so they are not used here
 *   per_customer   money a month over the paying accounts (not sites), at the
 *                  window's end, from the activity record for every window,
 *                  now included. A subscription behind on a payment stays
 *                  paying until it ends, in every window alike
 *
 * Money for one paying site: the plan and period on its own started or
 * renewed line, when that line names a period (a line written at checkout
 * names the plan alone, and is never priced from); else the site's plan and
 * period as they are now, while the site exists; else it is not known
 * (`not_known`), and left out rather than guessed.
 *
 * The operator's own accounts and the accounts left off the list are in none
 * of the four, as on Insights. Each is given for the last 30 days, for the 30
 * days before those, and for each of the last six calendar months, all on
 * Atlanta time (America/New_York, daylight saving included), as the books are
 * kept: a month begins at local midnight on the 1st, and the last 30 days are
 * today (to now) and the 29 Eastern days before it.
 *
 *   fourNumbers     the four, for the admin overview (insights.numbers)
 *   weekMoney       money a month now and at the week's start, and what moved it, for Monday's mail
 *   readCosts       the operator's fixed monthly costs (KV `ops:costs`); null when they cannot be read
 *   saveCosts       the same, checked and written
 *   readStripeFees  what customers were charged, Stripe's fees and what is left, from Stripe's balance
 *                   transactions, totals only; keepStripeFeesFresh keeps them (KV `ops:stripe-fees`) once
 *                   an Eastern day, and keptStripeFees answers that copy without asking Stripe
 */

import { activityOn } from './activity.js';
import { subscriptionOf, neverCharged, billingOn, stripeCall } from './billing.js';
import { easternDay, totalsOn, ownShare } from './daily-totals.js';

const DAY = 86400e3;
const HOUR = 3600e3;
export const FREE_DAYS = 7;
export const WINDOW_DAYS = 30;
export const MONTHS = 6;
export const COSTS_KEY = 'ops:costs';
export const COSTS_MAX = 30;
export const COST_NAME_MAX = 60;
export const COST_MOST = 1e6;

const cents = (n) => Math.round(Number(n) * 100) / 100 + 0;   // + 0: never -0
const share = (n, of) => ({ n, of, pc: of ? Math.round((n / of) * 100) : null });
const warn = (evt, e) => { try { console.warn(JSON.stringify({ evt, detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ } };
const PAY_START = ['subscription_started', 'subscription_renewed'];
const PAY_END = ['subscription_ended', 'site_removed'];
const RECORD_KINDS = [...PAY_START, ...PAY_END, 'site_added'];
/** Only a missing table means the activity record is not there; any other error is an error. */
const noTable = (e) => /no such table/i.test(String(e?.message || e));

/**
 * The activity record's lines about paying, and about sites added and
 * removed, oldest first: { at, site_id, account_id, kind, plan, period }.
 * `plan` and `period` are only given for a line that names a period (a line
 * written at checkout names the plan alone). Null while the record is off or
 * its table is missing; any other read error is thrown.
 */
export async function paidLines(env) {
  if (!activityOn(env)) return null;
  let rows;
  try {
    rows = (await env.kiln_cloud.prepare(`SELECT at, account_id, site_id, kind, detail FROM activity WHERE kind IN (${RECORD_KINDS.map(() => '?').join(', ')}) AND site_id IS NOT NULL ORDER BY at, id`)
      .bind(...RECORD_KINDS).all())?.results || [];
  } catch (e) {
    if (noTable(e)) return null;
    throw e;
  }
  return rows.map(r => {
    let d = {};
    try { d = JSON.parse(r.detail || '{}') || {}; } catch { d = {}; }
    const priced = !!(d.plan && d.period);
    return { at: Number(r.at) || 0, site_id: r.site_id, account_id: r.account_id, kind: r.kind, plan: priced ? d.plan : null, period: priced ? d.period : null };
  });
}

/** Each account's first `published` line in the activity record: Map account → at. Null like paidLines. */
export async function firstPublishes(env) {
  if (!activityOn(env)) return null;
  try {
    const rows = (await env.kiln_cloud.prepare("SELECT account_id, MIN(at) AS at FROM activity WHERE kind = 'published' AND account_id IS NOT NULL GROUP BY account_id").all())?.results || [];
    return new Map(rows.map(r => [r.account_id, Number(r.at) || 0]));
  } catch (e) {
    if (noTable(e)) return null;
    throw e;
  }
}

/** One line moves the paying sites on: started or renewed sets, ended or removed takes off. Answers what an end took off. */
function step(on, l) {
  if (PAY_END.includes(l.kind)) { const was = on.get(l.site_id) || null; on.delete(l.site_id); return was; }
  if (PAY_START.includes(l.kind)) {
    // A renewal without a period keeps the money its subscription had; a new subscription starts from nothing.
    const was = l.kind === 'subscription_renewed' ? on.get(l.site_id) : null;
    on.set(l.site_id, { account_id: l.account_id ?? on.get(l.site_id)?.account_id ?? null, plan: l.period ? l.plan : was?.plan ?? null, period: l.period ? l.period : was?.period ?? null });
  }
  return null;
}

/** Which sites were paying just before `t`, by the activity record: Map site → { account_id, plan, period } (null plan and period when no line priced it). */
export function payingAt(lines, t) {
  const on = new Map();
  for (const l of lines || []) {
    if (l.at >= t) break;
    step(on, l);
  }
  return on;
}

/** The paying subscriptions that ended in [from, to), or whose site was removed while paying: the lines, each with the plan it had. */
export function endedIn(lines, from, to) {
  const on = new Map(), out = [];
  for (const l of lines || []) {
    if (l.at >= to) break;
    const was = step(on, l);
    if (was && l.at >= from) out.push({ ...l, account_id: l.account_id ?? was.account_id, plan: was.plan, period: was.period });
  }
  return out;
}

/** The sites that began paying or were paid again in [from, to). */
export function joinedIn(lines, from, to) {
  const out = new Set();
  for (const l of lines || []) {
    if (l.at >= to) break;
    if (l.at >= from && PAY_START.includes(l.kind)) out.add(l.site_id);
  }
  return out;
}

/** Money a month for one paying site: its line's plan and period, else the site as it is now, else null (not known). */
export function siteMoney(price, rowById, siteId, p) {
  if (p && p.plan && p.period) return price(p.plan, p.period);
  const r = rowById.get(siteId);
  return r ? price(r.plan, r.billing_period) : null;
}

// ─── Atlanta time ───────────────────────────────────────────────────────────

const WALL = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
/** The Eastern calendar day `t` falls on: [year, month 1 to 12, day]. */
const ymd = (t) => easternDay(t).split('-').map(Number);
/** How far Eastern clocks are from UTC at the minute `t`: minus four or five hours, in ms. */
function offsetAt(t) {
  const p = Object.fromEntries(WALL.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute)) - Math.floor(t / 60e3) * 60e3;
}

/**
 * The moment of local midnight that begins an Eastern calendar day (`m` 1 to
 * 12; a day or month past the end rolls over, as Date.UTC does). Clocks change
 * at 2 in the morning, so midnight is never skipped or met twice: the clock's
 * distance from UTC an hour or so after it is the one it had at it.
 */
export function easternMidnight(y, m, d) {
  const wall = Date.UTC(y, m - 1, d);
  return wall - offsetAt(wall + 5 * HOUR);
}

/** The local midnight that began the Eastern day `t` is in, moved by `days` calendar days (a day of 23 or 25 hours is one day). */
export function easternDayStart(t, days = 0) {
  const [y, m, d] = ymd(t);
  return easternMidnight(y, m, d + days);
}

/** The first moment of each of the last `n` calendar months on Eastern time, oldest first, the current month last. */
export function monthStarts(now, n = MONTHS) {
  const [y, m] = ymd(now), out = [];
  for (let i = n - 1; i >= 0; i--) out.push(easternMidnight(y, m - i, 1));
  return out;
}

/** The last 30 days, [from, to): today on Eastern time (to now) and the 29 days before it; and the 30 days before those. */
export function windows(now) {
  const start = easternDayStart(now, -(WINDOW_DAYS - 1));
  return { last30: [start, now], prev30: [easternDayStart(now, -(2 * WINDOW_DAYS - 1)), start] };
}

/**
 * The four numbers. `rows` are the operator's site rows (cloud.js
 * operatorSiteRows), `customers` the accounts as the overview lists them
 * ({ id, created_at, operator, off_list }), `leftOff` the ids left off the
 * list, `price(plan, period)` money a month for one site. It throws when the
 * activity record cannot be read (a missing table is the record being off).
 */
export async function fourNumbers(env, { now = Date.now(), rows = [], customers = [], leftOff = new Set(), price } = {}) {
  const skip = new Set([...leftOff, ...customers.filter(c => c.operator || c.off_list).map(c => c.id)]);
  const out = (id) => skip.has(id);
  const counted = customers.filter(c => !out(c.id));
  const sites = rows.filter(s => !out(s.account_id));
  const rowById = new Map(rows.map(r => [r.id, r]));
  const lines = await paidLines(env);
  const firsts = lines ? await firstPublishes(env) : null;
  const started = new Set((lines || []).filter(l => l.kind === 'subscription_started').map(l => l.site_id));
  const accountOf = new Map((lines || []).filter(l => l.account_id).map(l => [l.site_id, l.account_id]));
  const months = monthStarts(now);
  const freeEnd = (created) => Number(created) + FREE_DAYS * DAY;
  const endsIn = (created, from, to) => { const end = freeEnd(created); return Number(created) > 0 && end >= from && end < to && end <= now; };

  // A first publish, dated: the record's first `published` line for the account, or a site's own first or last
  // publish, whichever is earliest (a last publish inside the seven days means the first was inside them too).
  const firstAt = new Map(firsts || []);
  for (const s of sites) for (const v of [s.first_publish, s.last_publish]) {
    const at = Number(v);
    if (at > 0 && !(firstAt.get(s.account_id) <= at)) firstAt.set(s.account_id, at);
  }
  const published = new Set(sites.filter(s => Number(s.last_publish) > 0).map(s => s.account_id));
  // Paid: a started line; a subscription that is active; one behind on a payment after a charge went through (a
  // paid-until day, as billing.js neverCharged reads it); one cancelled after taking money.
  const paid = (s) => started.has(s.id) || (!!subscriptionOf(s) && (s.status === 'active'
    || (s.status === 'past_due' && Number(s.paid_until) > 0)
    || (s.status === 'canceled' && !neverCharged(s, FREE_DAYS))));
  // Sites removed after their free days ended, with their start from the line that said they were added.
  const added = new Map(), removed = new Map();
  for (const l of lines || []) {
    if (l.kind === 'site_added' && !added.has(l.site_id)) added.set(l.site_id, l);
    if (l.kind === 'site_removed') removed.set(l.site_id, l.at);
  }
  const gone = [...removed].filter(([id]) => !rowById.has(id) && added.has(id))
    .map(([id, at]) => ({ id, account_id: added.get(id).account_id, created_at: added.get(id).at, removed_at: at }))
    .filter(g => !out(g.account_id) && g.removed_at >= freeEnd(g.created_at));

  const firstChange = (from, to) => {
    if (!firsts) {
      const came = counted.filter(c => Number(c.created_at) >= from && Number(c.created_at) < to);
      return share(came.filter(c => published.has(c.id)).length, came.length);
    }
    const came = counted.filter(c => endsIn(c.created_at, from, to));
    return { ...share(came.filter(c => firstAt.get(c.id) <= freeEnd(c.created_at)).length, came.length), within_days: FREE_DAYS };
  };
  const trialToPaid = (from, to) => {
    const here = sites.filter(s => endsIn(s.created_at, from, to));
    const away = gone.filter(g => endsIn(g.created_at, from, to));
    return share(here.filter(paid).length + away.filter(g => started.has(g.id)).length, here.length + away.length);
  };
  const cancellations = (from, to) => {
    if (!lines) return { n: null, of: null, pc: null };
    const paying = new Set([...payingAt(lines, from)].filter(([, p]) => !out(p.account_id)).map(([id]) => id));
    for (const id of joinedIn(lines, from, to)) if (!out(accountOf.get(id))) paying.add(id);
    const ended = new Set(endedIn(lines, from, to).filter(l => paying.has(l.site_id)).map(l => l.site_id));
    return share(ended.size, paying.size);
  };
  const perCustomer = (t) => {
    if (!lines) return { money: null, accounts: null, each: null, not_known: null };
    let money = 0, unknown = 0;
    const accounts = new Set();
    for (const [id, p] of payingAt(lines, t)) {
      if (out(p.account_id)) continue;
      const m = siteMoney(price, rowById, id, p);
      if (m === null) { unknown++; continue; }
      money += m; accounts.add(p.account_id);
    }
    // Paying sites whose money is not known, and none whose money is: "not known", never "nobody paying".
    if (!accounts.size && unknown) return { money: null, accounts: null, each: null, not_known: unknown };
    return { money: cents(money), accounts: accounts.size, each: accounts.size ? cents(money / accounts.size) : null, not_known: unknown };
  };
  const span = (from, to) => ({ from, to, first_change: firstChange(from, to), trial_to_paid: trialToPaid(from, to), cancellations: cancellations(from, to), per_customer: perCustomer(to) });

  const { last30, prev30 } = windows(now);
  return {
    at: now,
    days: WINDOW_DAYS,
    zone: 'America/New_York',
    last30: span(...last30),
    prev30: span(...prev30),
    months: months.map((m, i) => ({ month: easternDay(m).slice(0, 7), ...span(m, i + 1 < months.length ? months[i + 1] : now) })),
    activity: !!lines,
  };
}

/** The ids of the operator's own accounts, by the rule the admin page has: theirs, or one marked as theirs. */
export const ownAccounts = (customers) => customers.filter(c => c.operator || c.off_list?.reason === 'mine').map(c => c.id);

/**
 * Money a month now and at the week's start, and what moved it, for Monday's
 * mail. Now is every site with status `active`, as the Money page counts it,
 * and as on that page the sites of the operator's own accounts (`own`, their
 * ids) are in none of it. What they added at the week's start is kept beside
 * the daily totals; where it was not and they had paid sites, `before` is null
 * and `before_own` says so, since the line holds every site.
 * The week starts at the daily totals' line for the Eastern day seven days ago
 * (its own `at`, written near that day's midnight): `before` is that line's
 * money, and new and cancelled are counted from that moment, so nothing falls
 * between them. Without that line `before` is null and the week is the last
 * seven days. New and cancelled come from the activity record (`record` says
 * 'on', 'off' or 'not_read'); a plan changed up or down is not recorded, so
 * what is left over is `other`, counted in the activity record too (money a
 * month paying at the week's end, less at its start, less new, plus cancelled). `costs` and `after_costs` are null when the
 * costs cannot be read. `fees` is the kept copy of Stripe's charges and fees
 * (keptStripeFees), null where nobody can pay.
 */
export async function weekMoney(env, { now = Date.now(), rows = [], price, own = [] } = {}) {
  const ours = new Set(own);
  let from = now - 7 * DAY, before = null;
  const nowMoney = cents(rows.filter(s => s.status === 'active' && !ours.has(s.account_id)).reduce((m, s) => m + price(s.plan, s.billing_period), 0));
  let lines = null, record = 'off';
  try { lines = await paidLines(env); record = lines ? 'on' : 'off'; }
  catch (e) { warn('activity_not_read', e); record = 'not_read'; }
  const rowById = new Map(rows.map(r => [r.id, r]));
  const isOurs = (l) => ours.has(l.account_id ?? rowById.get(l.site_id)?.account_id);
  let beforeOwn = false;
  if (totalsOn(env)) {
    try {
      const r = await env.kiln_cloud.prepare('SELECT mrr_cents, at FROM daily_totals WHERE day = ?').bind(easternDay(from)).first();
      if (r) {
        if (Number(r.at) > 0 && Number(r.at) < now) from = Number(r.at);
        const share = ours.size ? await ownShare(env, easternDay(now - 7 * DAY)) : 0;
        // Not kept that day: nothing to take off when the operator had no paid site, now or then.
        const paid = share === null && (rows.some(s => s.status === 'active' && ours.has(s.account_id)) || [...payingAt(lines, from).values()].some(p => ours.has(p.account_id)));
        if (paid) beforeOwn = true; else before = cents((Number(r.mrr_cents) - (share || 0)) / 100);
      }
    } catch { before = null; }
  }
  if (lines) lines = lines.filter(l => !isOurs(l));
  const sum = (list) => {
    let money = 0, unknown = 0;
    for (const l of list) { const m = siteMoney(price, rowById, l.site_id, l); if (m === null) unknown++; else money += m; }
    return { n: list.length, money: cents(money), not_known: unknown };
  };
  const fresh = lines ? sum(lines.filter(l => l.kind === 'subscription_started' && l.at >= from && l.at < now)) : null;
  const ended = lines ? sum(endedIn(lines, from, now)) : null;
  // What is left over is counted in the activity record alone, as new and cancelled are, so a subscription
  // behind on a payment is paying in every part of it (the Money page's figure counts active sites only).
  const worth = (t) => { let m = 0; for (const [id, p] of payingAt(lines, t)) { const v = siteMoney(price, rowById, id, p); if (v !== null) m += v; } return m; };
  const other = fresh && ended ? cents(worth(now) - worth(from) - fresh.money + ended.money) : null;
  const costs = await readCosts(env);
  return { now: nowMoney, before, ...(beforeOwn ? { before_own: true } : {}), fresh, ended, other, record, costs: costs ? costs.total : null, after_costs: costs ? cents(nowMoney - costs.total) : null, fees: await keptStripeFees(env) };
}

// ─── The operator's fixed monthly costs ─────────────────────────────────────

const total = (lines) => cents(lines.reduce((m, l) => m + l.monthly, 0));
/** A plain amount of dollars, once "$", "," and spaces are taken out: digits, and a point with digits after it. */
const AMOUNT = /^(\d+(\.\d*)?|\.\d+)$/;
// Letters that turn the direction of text, which can make a name read as something else.
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * { lines: [{ name, monthly }], total } in dollars a month; an empty list when
 * none is kept. Null when the list cannot be read (KV failed, or what is kept
 * is not a list this page wrote), so it is never taken for "no costs".
 */
export async function readCosts(env) {
  let kept;
  try { kept = await env.KILN.get(COSTS_KEY, 'json'); }
  catch (e) { warn('costs_not_read', e); return null; }
  if (kept === null || kept === undefined) return { lines: [], total: 0 };
  const c = checkCosts(kept);
  if (c.error) { warn('costs_not_read', c.error); return null; }
  return { lines: c.lines, total: total(c.lines) };
}

/** The list as it may be kept, or { error } in plain words. */
export function checkCosts(list) {
  if (!Array.isArray(list)) return { error: 'Send the costs as a list.' };
  if (list.length > COSTS_MAX) return { error: `At most ${COSTS_MAX} costs.` };
  const lines = [];
  for (const l of list) {
    // eslint-disable-next-line no-control-regex
    const name = typeof l?.name === 'string' ? l.name.replace(BIDI, '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim() : '';
    const raw = typeof l?.monthly === 'string' ? l.monthly.replace(/[$,\s]/g, '') : null;
    const monthly = typeof l?.monthly === 'number' ? l.monthly : raw !== null && AMOUNT.test(raw) ? Number(raw) : NaN;
    if (!name) return { error: 'Each cost needs a name.' };
    if (Array.from(name).length > COST_NAME_MAX) return { error: `A cost's name is at most ${COST_NAME_MAX} letters.` };
    if (!Number.isFinite(monthly) || monthly < 0 || monthly > COST_MOST) return { error: `${name}: the amount a month must be a number of dollars, like 12.50.` };
    lines.push({ name, monthly: cents(monthly) });
  }
  return { lines };
}

/**
 * Checks and keeps the whole list. { ok, lines, total }, or { error } in plain
 * words, with `again: true` when the list kept now cannot be read or the new
 * one cannot be written (nothing is changed; trying again may work).
 */
export async function saveCosts(env, list) {
  const c = checkCosts(list);
  if (c.error) return c;
  if (!(await readCosts(env))) return { error: 'The costs kept now could not be read, so nothing was changed. Try again.', again: true };
  try { await env.KILN.put(COSTS_KEY, JSON.stringify(c.lines)); }
  catch (e) { warn('costs_not_kept', e); return { error: 'The costs could not be kept just now. Try again.', again: true }; }
  return { ok: true, lines: c.lines, total: total(c.lines) };
}

// ─── Stripe's fees ──────────────────────────────────────────────────────────

export const FEES_KEY = 'ops:stripe-fees';
/** At most this many pages of 100 balance transactions in one read; more and the totals are not known (`too_many`). */
export const FEES_PAGES = 30;
/** One page Stripe has not answered in this long is given up; and the whole read stops after FEES_READ_MS. */
export const FEES_CALL_MS = 8000;
export const FEES_READ_MS = 25000;
// Stripe's reporting categories (its `type` where a line has none), as the books sort them.
const SALE = ['charge', 'payment'];
const BACK = ['refund', 'payment_refund', 'partial_capture_reversal', 'dispute', 'dispute_reversal'];
const FEE = ['fee', 'tax', 'network_cost'];

/**
 * The windows Stripe's fees are given for, on Eastern time: this month to now, last month, and the last 30
 * days, which are the 30 whole days before today: the totals are read once a day, just after midnight, and
 * shown all day, so a window ending "now" would hold 29 days and a few seconds.
 */
export function feeWindows(now) {
  const [y, m] = ymd(now), month = easternMidnight(y, m, 1);
  return [
    { key: 'month', from: month, to: now },
    { key: 'last_month', from: easternMidnight(y, m - 1, 1), to: month },
    { key: 'last30', from: easternDayStart(now, -WINDOW_DAYS), to: easternDayStart(now) },
  ];
}

/**
 * One balance transaction as cents { charged, fees }, or null for one that is
 * neither (a payout, a transfer). On a payment, a refund or a dispute,
 * `charged` is its amount and `fees` its fee, each less the sales tax Stripe
 * collected and passes on to the tax office (Managed Payments lists it among
 * the fee's parts as `withheld_tax`, and `withheld_tax_refund` on a refund):
 * that tax was never Kiln's, so it is neither money in nor a fee. A line that is
 * itself a fee of Stripe's (Managed Payments, Billing, card network costs, tax
 * on a fee) is all fee.
 */
export function feeParts(t) {
  const cat = String(t?.reporting_category || t?.type || '');
  const tax = (Array.isArray(t?.fee_details) ? t.fee_details : [])
    .filter(f => String(f?.type || '').startsWith('withheld_tax')).reduce((m, f) => m + (Number(f.amount) || 0), 0);
  if (SALE.includes(cat) || BACK.includes(cat)) return { charged: (Number(t.amount) || 0) - tax, fees: (Number(t.fee) || 0) - tax };
  if (FEE.includes(cat) || String(t?.type || '').startsWith('stripe_f')) return { charged: 0, fees: -(Number(t.net) || 0) };
  return null;
}

/**
 * One read of Stripe's balance transactions since the earliest window began:
 * { at, state: 'ok', windows: [{ key, from, to, charged, fees, net }] } in
 * dollars, or { at, state } when it could not be read: 'refused' (the key may
 * not read the balance: 401 or 403), 'not_read' (anything else, a page not
 * answered within `callMs` or a read longer than `readMs` too), 'too_many'.
 * Only totals: no line, no customer, no Stripe message is kept or logged.
 * Money in another currency than dollars is counted in `other_currency`.
 */
export async function readStripeFees(env, { now = Date.now(), callMs = FEES_CALL_MS, readMs = FEES_READ_MS } = {}) {
  const began = Date.now();
  const wins = feeWindows(now);
  const sums = wins.map(w => ({ ...w, charged: 0, fees: 0 }));
  const q = { limit: '100', 'created[gte]': String(Math.floor(Math.min(...wins.map(w => w.from)) / 1000)), 'created[lte]': String(Math.floor(now / 1000)) };
  let after = null, other = 0;
  for (let page = 0; page < FEES_PAGES; page++) {
    if (Date.now() - began > readMs) return { at: now, state: 'not_read' };
    const r = await stripeCall(env, 'GET', `/balance_transactions?${new URLSearchParams(after ? { ...q, starting_after: after } : q)}`, null, { timeoutMs: callMs });
    if (!r.ok) return { at: now, state: r.status === 401 || r.status === 403 ? 'refused' : 'not_read' };
    const list = Array.isArray(r.body?.data) ? r.body.data : [];
    for (const t of list) {
      const p = feeParts(t), at = Number(t.created) * 1000;
      if (!p) continue;
      if (String(t.currency || '').toLowerCase() !== 'usd') { other++; continue; }
      for (const s of sums) if (at >= s.from && (at < s.to || s.to === now)) { s.charged += p.charged; s.fees += p.fees; }
    }
    if (!r.body?.has_more || !list.length) {
      const d = (c) => cents(c / 100);
      return { at: now, state: 'ok', windows: sums.map(s => ({ key: s.key, from: s.from, to: s.to, charged: d(s.charged), fees: d(s.fees), net: d(s.charged - s.fees) })), other_currency: other };
    }
    after = list[list.length - 1].id;
  }
  return { at: now, state: 'too_many' };
}

/**
 * The kept copy of readStripeFees, never asking Stripe: null where nobody can
 * pay, { state: 'not_read_yet' } before the first read, { state: 'not_read' }
 * when the copy cannot be read.
 */
export async function keptStripeFees(env) {
  if (!billingOn(env) || !env.KILN) return null;
  try {
    const k = await env.KILN.get(FEES_KEY, 'json');
    return k && typeof k === 'object' && typeof k.state === 'string' ? k : { state: 'not_read_yet' };
  } catch (e) { warn('fees_not_read', e); return { state: 'not_read' }; }
}

/**
 * For the scheduled run: reads Stripe once an Eastern day, by the first run
 * after midnight, and again an hour after a read that did not work (a key
 * given the permission is seen within the hour). Answers what it did.
 */
export async function keepStripeFeesFresh(env, { now = Date.now() } = {}) {
  if (!billingOn(env) || !env.KILN) return { skipped: 'billing off' };
  const kept = await env.KILN.get(FEES_KEY, 'json').catch(() => null);
  if (kept && Number(kept.at) > 0 && easternDay(kept.at) === easternDay(now) && (kept.state === 'ok' || now - kept.at < HOUR)) return { skipped: 'fresh' };
  const got = await readStripeFees(env, { now });
  await env.KILN.put(FEES_KEY, JSON.stringify(got));
  return { state: got.state };
}
