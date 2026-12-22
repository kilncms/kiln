/**
 * Daily totals: one line a day for the whole of Kiln (migration 0024), so
 * that the operator can see how it is doing over time: accounts, sites,
 * paying sites, what they bring in a month, and sites on their free days. It
 * names no one.
 *
 * It is switched off until the privacy page says so: nothing here reads or
 * writes anything, and the five-minute schedule does not call it, unless the
 * service's DAILY_TOTALS setting is exactly "on".
 *
 * The five-minute schedule (index.js) calls runDailyTotals on every run. The
 * first run of a day in Eastern time writes that day's line; every later run
 * that day finds it and writes nothing, so a run made twice changes nothing.
 * Money a month is counted as the operator's overview counts it (billing.js
 * monthlyPrice): the prices Stripe holds where they can be read, otherwise
 * the fixed figures. Lines are kept for as long as Kiln runs.
 *
 * The line holds every site, the operator's own included, as the overview's
 * counts do. What the operator's own sites add to the day's money is kept
 * beside it (KV `totals:own`, cents by day, no account named), so the Money
 * page's history can leave them out as its other numbers do. A day from
 * before that was kept has none (`own_mrr_cents` is null).
 *
 *   runDailyTotals  the day's line, once
 *   totalsPage      newest first, for the operator (GET /admin/cloud/totals in cloud.js)
 */

import { stripeStoreMode, monthlyPrice } from './billing.js';

export const TOTALS_PAGE_MAX = 400;
const OWN_KEY = 'totals:own';

export const totalsOn = (env) => String(env?.DAILY_TOTALS || '').trim() === 'on' && !!env?.kiln_cloud;

const EASTERN = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The date in Eastern time, YYYY-MM-DD. */
export function easternDay(ms) {
  const p = Object.fromEntries(EASTERN.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * The day's line, written by the first run of the day and by no other.
 * `store` is what stripeStoreMode answers (asked here when it is not given,
 * and only when the line is due). `ownAccounts` answers the ids of the
 * operator's own accounts, asked only then too; without it their share is not
 * kept. It throws when the database cannot be asked; the schedule's cronJob
 * says so in one log line and goes on.
 */
export async function runDailyTotals(env, { now = Date.now(), store, ownAccounts = null } = {}) {
  if (!totalsOn(env)) return { ran: false };
  const db = env.kiln_cloud;
  const day = easternDay(now);
  if (await db.prepare('SELECT 1 AS y FROM daily_totals WHERE day = ?').bind(day).first()) return { ran: true, day, written: false };
  const n = await db.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS accounts, COUNT(*) AS sites,
    COALESCE(SUM(status = 'active'), 0) AS paying, COALESCE(SUM(status = 'trialing'), 0) AS trialing FROM sites`).first();
  const active = (await db.prepare("SELECT account_id, plan, billing_period FROM sites WHERE status = 'active'").all())?.results || [];
  let prices = store;
  if (prices === undefined) { try { prices = await stripeStoreMode(env); } catch { prices = null; } }
  const money = (rows) => Math.round(rows.reduce((m, r) => m + monthlyPrice(prices, r.plan, r.billing_period), 0) * 100);
  const done = await db.prepare('INSERT OR IGNORE INTO daily_totals (day, at, accounts, sites, paying, mrr_cents, trialing) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(day, now, Number(n?.accounts) || 0, Number(n?.sites) || 0, Number(n?.paying) || 0, money(active), Number(n?.trialing) || 0).run();
  const written = (done?.meta?.changes ?? 1) > 0;
  if (written && ownAccounts) {
    try {
      const own = new Set(await ownAccounts());
      const kept = { ...(await ownByDay(env)), [day]: money(active.filter(r => own.has(r.account_id))) };
      await env.KILN.put(OWN_KEY, JSON.stringify(Object.fromEntries(Object.entries(kept).sort().slice(-TOTALS_PAGE_MAX))));
    } catch (e) { console.warn(JSON.stringify({ evt: 'daily_totals_own_not_kept', detail: String(e?.message || e).slice(0, 160) })); }
  }
  return { ran: true, day, written };
}

/** What the operator's own sites added to one day's money, in cents; null where it was not kept or cannot be read. */
export async function ownShare(env, day) {
  try { const own = await ownByDay(env); return Number.isFinite(own[day]) ? own[day] : null; } catch { return null; }
}

/** What the operator's own sites added to each day's money: { 'YYYY-MM-DD': cents }. Empty where none is kept. */
async function ownByDay(env) {
  const kept = await env.KILN.get(OWN_KEY, 'json');
  return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {};
}

/** Newest first, at most TOTALS_PAGE_MAX lines, each with `own_mrr_cents` (null where it was not kept). It throws when the table cannot be read (cloud.js says so). */
export async function totalsPage(env, { limit = TOTALS_PAGE_MAX } = {}) {
  const n = Math.min(Math.max(parseInt(limit, 10) || TOTALS_PAGE_MAX, 1), TOTALS_PAGE_MAX);
  const rows = (await env.kiln_cloud.prepare('SELECT day, at, accounts, sites, paying, mrr_cents, trialing FROM daily_totals ORDER BY day DESC LIMIT ?').bind(n).all())?.results || [];
  const own = await ownByDay(env).catch(() => ({}));
  return rows.map(r => ({ ...r, own_mrr_cents: Number.isFinite(own[r.day]) ? own[r.day] : null }));
}
