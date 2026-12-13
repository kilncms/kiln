/**
 * The four numbers the operator watches, and the money part of Monday's mail.
 * Every figure here is a count or a sum over the whole of Kiln: nothing about
 * any one person is kept, and nothing is written but the operator's own list
 * of fixed costs.
 *
 *   first_change   of the accounts that signed up in the window, how many have
 *                  a site that has published a change through Kiln (the site's
 *                  `last_publish`, whenever that was)
 *   trial_to_paid  of the sites whose free days ended in the window (seven days
 *                  after the site was added, and not after now), how many were
 *                  paid for: a subscription that is paying or behind on a
 *                  payment, one that has ended after taking money, or a
 *                  `subscription_started` line in the activity record
 *   cancellations  paying subscriptions that ended in the window (a
 *                  `subscription_ended` line for a site that was paying just
 *                  before it, by the activity record), out of the sites paying
 *                  as the window began, by the same record. The daily totals
 *                  count the operator's own sites too, so they are not used here
 *   per_customer   money a month over the paying accounts (not sites): now from
 *                  the sites as they are, in the past from the activity record
 *
 * The operator's own accounts and the accounts left off the list are in none
 * of the four, as on Insights. Each is given for the last 30 days, for the 30
 * days before those, and for each of the last six calendar months (UTC).
 *
 *   fourNumbers     the four, for the admin overview (insights.numbers)
 *   weekMoney       money a month now and seven days ago, and what moved it, for Monday's mail
 *   readCosts       the operator's fixed monthly costs (KV `ops:costs`)
 *   saveCosts       the same, checked and written
 */

import { activityOn } from './activity.js';
import { subscriptionOf, neverCharged } from './billing.js';
import { easternDay, totalsOn } from './daily-totals.js';

const DAY = 86400e3;
export const FREE_DAYS = 7;
export const WINDOW_DAYS = 30;
export const MONTHS = 6;
export const COSTS_KEY = 'ops:costs';
export const COSTS_MAX = 30;
export const COST_NAME_MAX = 60;
export const COST_MOST = 1e6;

const cents = (n) => Math.round(Number(n) * 100) / 100;
const share = (n, of) => ({ n, of, pc: of ? Math.round((n / of) * 100) : null });
const PAID_KINDS = ['subscription_started', 'subscription_renewed', 'subscription_ended'];

/**
 * The activity record's lines about paying, oldest first: { at, site_id,
 * account_id, kind, plan, period }. Null while the record is off or cannot be read.
 */
export async function paidLines(env) {
  if (!activityOn(env)) return null;
  try {
    const rows = (await env.kiln_cloud.prepare(`SELECT at, account_id, site_id, kind, detail FROM activity WHERE kind IN (${PAID_KINDS.map(() => '?').join(', ')}) AND site_id IS NOT NULL ORDER BY at, id`)
      .bind(...PAID_KINDS).all())?.results || [];
    return rows.map(r => {
      let d = {};
      try { d = JSON.parse(r.detail || '{}') || {}; } catch { d = {}; }
      return { at: Number(r.at) || 0, site_id: r.site_id, account_id: r.account_id, kind: r.kind, plan: d.plan || null, period: d.period || null };
    });
  } catch (e) {
    try { console.warn(JSON.stringify({ evt: 'activity_not_read', detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ }
    return null;
  }
}

/** Which sites were paying just before `t`, by the activity record: Map site → { account_id, plan, period }. */
export function payingAt(lines, t) {
  const on = new Map();
  for (const l of lines || []) {
    if (l.at >= t) break;
    if (l.kind === 'subscription_ended') on.delete(l.site_id);
    else on.set(l.site_id, { account_id: l.account_id, plan: l.plan || on.get(l.site_id)?.plan || 'cloud', period: l.period || on.get(l.site_id)?.period || 'month' });
  }
  return on;
}

/** The paying subscriptions that ended in [from, to): the lines, each with the plan it had. */
export function endedIn(lines, from, to) {
  const on = new Map(), out = [];
  for (const l of lines || []) {
    if (l.at >= to) break;
    if (l.kind === 'subscription_ended') {
      const was = on.get(l.site_id);
      if (was && l.at >= from) out.push({ ...l, plan: was.plan, period: was.period });
      on.delete(l.site_id);
    } else on.set(l.site_id, { plan: l.plan || on.get(l.site_id)?.plan || 'cloud', period: l.period || on.get(l.site_id)?.period || 'month' });
  }
  return out;
}

/** The first moment of each of the last `n` calendar months (UTC), oldest first, the current month last. */
export function monthStarts(now, n = MONTHS) {
  const d = new Date(now), out = [];
  for (let i = n - 1; i >= 0; i--) out.push(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
  return out;
}

/**
 * The four numbers. `rows` are the operator's site rows (cloud.js
 * operatorSiteRows), `customers` the accounts as the overview lists them
 * ({ id, created_at, operator, off_list }), `leftOff` the ids left off the
 * list, `price(plan, period)` money a month for one site.
 */
export async function fourNumbers(env, { now = Date.now(), rows = [], customers = [], leftOff = new Set(), price } = {}) {
  const skip = new Set([...leftOff, ...customers.filter(c => c.operator || c.off_list).map(c => c.id)]);
  const out = (id) => skip.has(id);
  const counted = customers.filter(c => !out(c.id));
  const sites = rows.filter(s => !out(s.account_id));
  const lines = await paidLines(env);
  const started = new Set((lines || []).filter(l => l.kind === 'subscription_started').map(l => l.site_id));
  const months = monthStarts(now);
  const published = new Set(sites.filter(s => Number(s.last_publish) > 0).map(s => s.account_id));
  const paid = (s) => started.has(s.id) || (['active', 'past_due'].includes(s.status) && !!subscriptionOf(s))
    || (s.status === 'canceled' && !!subscriptionOf(s) && !neverCharged(s, FREE_DAYS));

  const firstChange = (from, to) => {
    const came = counted.filter(c => Number(c.created_at) >= from && Number(c.created_at) < to);
    return share(came.filter(c => published.has(c.id)).length, came.length);
  };
  const trialToPaid = (from, to) => {
    const ended = sites.filter(s => { const end = Number(s.created_at) + FREE_DAYS * DAY; return Number(s.created_at) > 0 && end >= from && end < to && end <= now; });
    return share(ended.filter(paid).length, ended.length);
  };
  const cancellations = (from, to) => {
    if (!lines) return { n: null, of: null, pc: null };
    const ended = endedIn(lines, from, to).filter(l => !out(l.account_id));
    return share(ended.length, [...payingAt(lines, from).values()].filter(p => !out(p.account_id)).length);
  };
  const perCustomer = (t) => {
    let money = 0;
    const accounts = new Set();
    if (t >= now) {
      for (const s of sites) if (s.status === 'active') { money += price(s.plan, s.billing_period); accounts.add(s.account_id); }
    } else {
      if (!lines) return { money: null, accounts: null, each: null };
      for (const p of payingAt(lines, t).values()) if (!out(p.account_id)) { money += price(p.plan, p.period); accounts.add(p.account_id); }
    }
    return { money: cents(money), accounts: accounts.size, each: accounts.size ? cents(money / accounts.size) : null };
  };
  const span = (from, to) => ({ from, to, first_change: firstChange(from, to), trial_to_paid: trialToPaid(from, to), cancellations: cancellations(from, to), per_customer: perCustomer(to) });

  const w = WINDOW_DAYS * DAY;
  return {
    at: now,
    days: WINDOW_DAYS,
    last30: span(now - w, now),
    prev30: span(now - 2 * w, now - w),
    months: months.map((m, i) => ({ month: new Date(m).toISOString().slice(0, 7), ...span(m, i + 1 < months.length ? months[i + 1] : now) })),
    activity: !!lines,
  };
}

/**
 * Money a month now and seven days ago, and what moved it, for Monday's mail.
 * Now is every paying site, as the Money page counts it; seven days ago is the
 * daily totals' line for that day (null without one). New and cancelled come
 * from the activity record (null while it is off); a plan changed up or down is
 * not recorded, so what is left over is `other`.
 */
export async function weekMoney(env, { now = Date.now(), rows = [], price } = {}) {
  const from = now - 7 * DAY;
  const nowMoney = cents(rows.filter(s => s.status === 'active').reduce((m, s) => m + price(s.plan, s.billing_period), 0));
  let before = null;
  if (totalsOn(env)) {
    try { const r = await env.kiln_cloud.prepare('SELECT mrr_cents FROM daily_totals WHERE day = ?').bind(easternDay(from)).first(); if (r) before = cents(Number(r.mrr_cents) / 100); } catch { before = null; }
  }
  const lines = await paidLines(env);
  const sum = (list) => ({ n: list.length, money: cents(list.reduce((m, l) => m + price(l.plan || 'cloud', l.period || 'month'), 0)) });
  const fresh = lines ? sum(lines.filter(l => l.kind === 'subscription_started' && l.at >= from && l.at < now)) : null;
  const ended = lines ? sum(endedIn(lines, from, now)) : null;
  const other = before !== null && fresh && ended ? cents(nowMoney - before - fresh.money + ended.money) : null;
  const costs = await readCosts(env);
  return { now: nowMoney, before, fresh, ended, other, costs: costs.total, after_costs: cents(nowMoney - costs.total) };
}

// ─── The operator's fixed monthly costs ─────────────────────────────────────

const total = (lines) => cents(lines.reduce((m, l) => m + l.monthly, 0));

/** { lines: [{ name, monthly }], total } in dollars a month; an empty list when none is kept or it cannot be read. */
export async function readCosts(env) {
  let lines = [];
  try { const kept = await env.KILN.get(COSTS_KEY, 'json'); lines = Array.isArray(kept) ? checkCosts(kept).lines || [] : []; } catch { lines = []; }
  return { lines, total: total(lines) };
}

/** The list as it may be kept, or { error } in plain words. */
export function checkCosts(list) {
  if (!Array.isArray(list)) return { error: 'Send the costs as a list.' };
  if (list.length > COSTS_MAX) return { error: `At most ${COSTS_MAX} costs.` };
  const lines = [];
  for (const l of list) {
    // eslint-disable-next-line no-control-regex
    const name = typeof l?.name === 'string' ? l.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
    const monthly = typeof l?.monthly === 'number' ? l.monthly : typeof l?.monthly === 'string' && l.monthly.trim() !== '' ? Number(l.monthly.replace(/[$,\s]/g, '')) : NaN;
    if (!name) return { error: 'Each cost needs a name.' };
    if (Array.from(name).length > COST_NAME_MAX) return { error: `A cost's name is at most ${COST_NAME_MAX} letters.` };
    if (!Number.isFinite(monthly) || monthly < 0 || monthly > COST_MOST) return { error: `${name}: the amount a month must be a number of dollars.` };
    lines.push({ name, monthly: cents(monthly) });
  }
  return { lines };
}

/** Checks and keeps the whole list. { ok, lines, total } or { error }. */
export async function saveCosts(env, list) {
  const c = checkCosts(list);
  if (c.error) return c;
  await env.KILN.put(COSTS_KEY, JSON.stringify(c.lines));
  return { ok: true, lines: c.lines, total: total(c.lines) };
}
