/**
 * Kiln Cloud's billing: whether somebody can pay here, and the calls this
 * service makes to Stripe.
 *
 * Stripe Managed Payments is the one billing company this service sells
 * through. Once `STRIPE_SECRET_KEY` is set, Stripe is the seller of record,
 * its hosted Checkout page takes the payment, and Link sends the receipts.
 * Without that key nobody can pay, and the free days work as they always have.
 *
 * A site that is paid for carries its subscription's id in
 * `sites.stripe_subscription_id`. subscriptionOf reads it from any row, and
 * subscriptionSql is the same thing for a query.
 *
 * No Stripe library: fetch, form-encoded bodies, and the API version pinned in
 * the Stripe-Version header, so what Stripe answers does not change under us.
 */

export const STRIPE = 'https://api.stripe.com/v1';
export const STRIPE_VERSION = '2025-03-31.basil';

/** 'stripe' where Stripe's secret key is set, and null where it is not: nobody can pay there. */
export function billingProvider(env) {
  return env && env.STRIPE_SECRET_KEY ? 'stripe' : null;
}
/** True when somebody can pay here at all. */
export const billingOn = (env) => billingProvider(env) !== null;
/** The company's name, for the operator's notes and the admin page. */
export const providerName = (p) => (p === 'stripe' ? 'Stripe' : 'the billing company');

/**
 * The subscription a site is paid for by, from any row of `sites`: a row read
 * with `subscriptionSql(...) AS subscription_id`, or a whole row. Null when
 * the site has never been paid for.
 */
export function subscriptionOf(row) {
  if (!row) return null;
  return row.subscription_id || row.stripe_subscription_id || null;
}
/**
 * A cancelled site whose card was added during the free days and that was
 * never charged: it has a subscription, no paid-until day, and its access
 * ends within the free days (plus two days of slack) of when it was added. A
 * paid period is at least a month, so a site that was paid for is not taken
 * for one; a row without the `paid_until` column is judged by the day alone.
 */
export function neverCharged(site, freeDays = 7) {
  if (!site || !subscriptionOf(site) || site.status !== 'canceled' || Number(site.paid_until) > 0) return false;
  const added = Number(site.created_at), until = Number(site.access_until);
  return added > 0 && until > 0 && until <= added + (freeDays + 2) * 86400 * 1000;
}
/** Which company a site's subscription is with: 'stripe', or null when the site has none. */
export function subscriptionProvider(row) {
  return row && row.stripe_subscription_id ? 'stripe' : null;
}

// The SQL for "the subscription this site is paid by", for a WHERE or a
// SELECT: the Stripe column. A database migration 0017 has not reached has no
// such column, and no site in it was ever paid for through Stripe. There the
// answer is the literal NULL, which is valid SQL wherever the column would
// stand and means "no subscription", so every query that uses it still runs.
const hasStripeColumns = new WeakSet();
export async function subscriptionSql(env, t = '') {
  const column = `${t}stripe_subscription_id`;
  const db = env && env.kiln_cloud;
  if (!db) return 'NULL';
  try { if (hasStripeColumns.has(db)) return column; } catch { /* not an object: asked below */ }
  try { await db.prepare('SELECT stripe_subscription_id FROM sites LIMIT 1').first(); }
  catch { return 'NULL'; }
  try { hasStripeColumns.add(db); } catch { /* asked again next time */ }
  return column;
}

// ─── Stripe ──────────────────────────────────────────────────────────────────

/** True when the plan with hosting is sold by the year as well (STRIPE_PRICE_MANAGED_YEARLY). */
export const stripeYearlyOn = (env) => !!(env && env.STRIPE_PRICE_MANAGED_YEARLY && env.STRIPE_PRICE_MANAGED);
/** True when the plan without hosting is sold by the year as well (STRIPE_PRICE_CLOUD_YEARLY). */
export const stripeCloudYearlyOn = (env) => !!(env && env.STRIPE_PRICE_CLOUD_YEARLY && env.STRIPE_PRICE_CLOUD);

/** The price id for a plan and a period; the monthly one where no yearly price is set. */
export function stripePrice(env, plan, period = 'month') {
  if (plan === 'managed') return (period === 'year' && stripeYearlyOn(env) ? env.STRIPE_PRICE_MANAGED_YEARLY : env.STRIPE_PRICE_MANAGED) || null;
  return (period === 'year' && stripeCloudYearlyOn(env) ? env.STRIPE_PRICE_CLOUD_YEARLY : env.STRIPE_PRICE_CLOUD) || null;
}
/** Each price this service sells: [plan, period, id], for the ones that are set. */
export function stripePrices(env) {
  return [
    ['cloud', 'month', env.STRIPE_PRICE_CLOUD], ['cloud', 'year', stripeCloudYearlyOn(env) ? env.STRIPE_PRICE_CLOUD_YEARLY : null],
    ['managed', 'month', env.STRIPE_PRICE_MANAGED], ['managed', 'year', stripeYearlyOn(env) ? env.STRIPE_PRICE_MANAGED_YEARLY : null],
  ].filter(([, , id]) => !!id).map(([plan, period, id]) => [plan, period, String(id)]);
}
/** Which plan a Stripe price is, or null for a price this service does not sell. */
export function planForPrice(env, priceId) {
  if (!priceId) return null;
  return stripePrices(env).find(([, , id]) => id === String(priceId))?.[0] || null;
}
/** Whether a Stripe price is paid by the 'month' or by the 'year', or null. */
export function periodForPrice(env, priceId) {
  if (!priceId) return null;
  return stripePrices(env).find(([, , id]) => id === String(priceId))?.[1] || null;
}

/** An object as Stripe's form encoding: { a: { b: 1 } } → a[b]=1. */
export function formBody(obj) {
  const out = new URLSearchParams();
  const walk = (value, key) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) { value.forEach((v, i) => walk(v, `${key}[${i}]`)); return; }
    if (typeof value === 'object') { for (const [k, v] of Object.entries(value)) walk(v, key ? `${key}[${k}]` : k); return; }
    out.append(key, String(value));
  };
  walk(obj, '');
  return out.toString();
}

/**
 * One call to Stripe. Answers { ok, status, body, replayed }; never throws. With `timeoutMs`, a call Stripe has not
 * answered by then is given up (status 0), so a stalled read cannot hold up the scheduled run. `once` is Stripe's
 * Idempotency-Key: the same call sent again with the same key is made one time, and `replayed` says that this answer is
 * the first one, saved and sent again, which tells nothing about how things stand now.
 */
export async function stripeCall(env, method, path, params = null, { timeoutMs = 0, once = null } = {}) {
  const headers = { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Stripe-Version': STRIPE_VERSION };
  if (once) headers['Idempotency-Key'] = String(once).slice(0, 255);
  if (params) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  try {
    const r = await fetch(`${STRIPE}${path}`, { method, headers, ...(params ? { body: formBody(params) } : {}), ...(timeoutMs > 0 ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
    let body = null;
    try { body = await r.json(); } catch { body = null; }
    return { ok: r.ok, status: r.status, body, replayed: r.headers?.get?.('Idempotent-Replayed') === 'true' };
  } catch {
    return { ok: false, status: 0, body: null, replayed: false };
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * How far ahead a Stripe trial has to end: Checkout's `subscription_data.trial_end` "Has to be at least 48
 * hours in the future" (docs.stripe.com/api/checkout/sessions/create), and 15 minutes more for clocks and
 * a slow page. Free days that end sooner than this get no trial: the first charge is at once.
 */
export const STRIPE_TRIAL_MIN_MS = 48 * 3600 * 1000 + 15 * 60 * 1000;
const backTo = (env, siteId) => {
  let back = env.CLOUD_DASHBOARD || 'https://app.kilncms.com', after = back;
  try { const u = new URL(back); u.searchParams.set('subscribed', siteId); after = u.toString(); back = new URL(back).toString(); } catch { /* a dashboard address that is no URL: sent as it is */ }
  return { back, after };
};

/**
 * A Checkout Session for one site: the one price of the site's plan and
 * period, Managed Payments on, and the customer sent back to the dashboard.
 * The free days are Kiln's own and need no card, so no Stripe trial is asked
 * for, unless `chargesOn` is given (CARD_EARLY, engage.js): then the card is
 * taken now, Stripe's trial runs to that moment (the end of the site's free
 * days) and the first charge falls then. The moment rides on the session and
 * on the subscription as `charges_on`, which tells the webhook the card was
 * taken for a trial. The site's id rides on the session and on the subscription, which is
 * how the webhook knows which site was paid for. `customer` (an account that
 * has paid before) is used in place of the address. Answers the page's
 * address, or null.
 */
export async function stripeCheckout(env, site, { email = null, customer = null, period = 'month', chargesOn = null, trialRefused = null, opened = null } = {}) {
  const price = stripePrice(env, site.plan, period);
  if (!env.STRIPE_SECRET_KEY || !price) return null;
  const { back, after } = backTo(env, site.id);
  const paidPeriod = periodForPrice(env, price) || 'month';
  const trialEnd = Number(chargesOn) > 0 ? Math.floor(Number(chargesOn) / 1000) : null;   // seconds, as Stripe counts
  const tags = { site_id: site.id, plan: site.plan === 'managed' ? 'managed' : 'cloud', period: paidPeriod, ...(trialEnd ? { charges_on: String(trialEnd * 1000) } : {}) };
  const params = {
    mode: 'subscription',
    line_items: [{ price, quantity: 1 }],
    managed_payments: { enabled: 'true' },
    success_url: after,
    cancel_url: back,
    client_reference_id: site.id,
    metadata: tags,
    subscription_data: { metadata: tags, ...(trialEnd ? { trial_end: trialEnd, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}) },
    ...(trialEnd ? { payment_method_collection: 'always' } : {}),
    ...(customer ? { customer } : typeof email === 'string' && EMAIL.test(email) ? { customer_email: email } : {}),
  };
  const r = await stripeCall(env, 'POST', '/checkout/sessions', params);
  // Stripe refused a page with the trial (a 4xx): once more without it, so the card is charged at once as
  // before the trial existed, and `trialRefused` (the operator's alert) is told what Stripe said.
  if (!r.ok && trialEnd && r.status >= 400 && r.status < 500) {
    try { await trialRefused?.({ status: r.status, code: (r.body && r.body.error && r.body.error.code) || null }); } catch { /* the page still opens */ }
    return stripeCheckout(env, site, { email, customer, period, opened });
  }
  // `opened` is told the new page's id, so the service can find it again before it opens another for the site.
  if (r.ok && r.body && r.body.url && r.body.id) { try { await opened?.(String(r.body.id)); } catch { /* the page still opens */ } }
  return r.ok ? (r.body && r.body.url) || null : null;
}

/**
 * Where a payment page (a Checkout Session) stands: `{ state, subscription, subscriptionState }`. The state is Stripe's
 * own (`open`, `complete` once paid, `expired`), or `unknown` when Stripe could not be asked; `subscription` is the one a
 * paid page made, and `subscriptionState` that subscription's status now (`active`, `trialing`, `canceled`, ...), or null.
 */
export async function stripeCheckoutState(env, id) {
  const none = { state: 'unknown', subscription: null, subscriptionState: null };
  if (!env.STRIPE_SECRET_KEY || !id) return none;
  const r = await stripeCall(env, 'GET', `/checkout/sessions/${encodeURIComponent(id)}?expand%5B%5D=subscription`);
  if (!r.ok || !r.body) return none;
  const sub = r.body.subscription;
  return {
    state: String(r.body.status || 'unknown'),
    subscription: (typeof sub === 'string' ? sub : sub && sub.id) || null,
    subscriptionState: (sub && typeof sub === 'object' && typeof sub.status === 'string') ? sub.status : null,
  };
}
/** Close a payment page that is still open, so it can take no payment. True when Stripe closed it. */
export async function stripeCheckoutExpire(env, id) {
  if (!env.STRIPE_SECRET_KEY || !id) return false;
  return (await stripeCall(env, 'POST', `/checkout/sessions/${encodeURIComponent(id)}/expire`)).ok;
}

/** A Billing Portal session for a Stripe customer, returning to the dashboard. Answers its address, or null. */
export async function stripePortal(env, customer) {
  if (!env.STRIPE_SECRET_KEY || !customer) return null;
  const r = await stripeCall(env, 'POST', '/billing_portal/sessions', { customer, return_url: backTo(env, '').back });
  return r.ok ? (r.body && r.body.url) || null : null;
}

/**
 * End a Stripe subscription before its site is forgotten. The answer is
 * `{ ok, state, ends_at }`. `ok` is true only when no further charge can
 * follow: the site never had a subscription (`none`), Stripe says it has
 * already ended (`already_cancelled`), or Stripe confirmed the cancellation
 * just now (`cancelled`). `ends_at` is then the time it ended, where Stripe
 * gives one. Anything else is "not known to be cancelled": no Stripe key here
 * (`billing_not_configured`), Stripe not answering (`billing_unreachable`),
 * a subscription this key cannot see (`subscription_not_found`), or Stripe
 * refusing (`cancel_refused`). The caller then keeps the site, so the
 * customer can still reach Manage billing.
 */
export async function stripeCancel(env, subscriptionId) {
  if (!subscriptionId) return { ok: true, state: 'none' };
  if (!env.STRIPE_SECRET_KEY) return { ok: false, state: 'billing_not_configured' };
  const ended = (s) => !!s && (s.status === 'canceled' || s.status === 'incomplete_expired');
  const endsAt = (s) => (s && Number(s.ended_at) ? new Date(Number(s.ended_at) * 1000).toISOString() : null);
  const id = encodeURIComponent(subscriptionId);
  const cur = await stripeCall(env, 'GET', `/subscriptions/${id}`);
  // 404 is not "nothing to cancel": a key for the other mode (test or live) cannot see a subscription that is still charging.
  if (!cur.ok) return { ok: false, state: cur.status === 404 ? 'subscription_not_found' : 'billing_unreachable' };
  if (ended(cur.body)) return { ok: true, state: 'already_cancelled', ends_at: endsAt(cur.body) };
  const res = await stripeCall(env, 'DELETE', `/subscriptions/${id}`);
  if (!res.ok) return { ok: false, state: res.status === 0 ? 'billing_unreachable' : 'cancel_refused' };
  return ended(res.body) ? { ok: true, state: 'cancelled', ends_at: endsAt(res.body) } : { ok: false, state: 'cancel_refused' };
}

/** How long editing stays on after a charge fails, while Stripe tries the card again (cloud.js STRIPE_STATE says which states start these days). */
export const PAST_DUE_GRACE_DAYS = 7;

/**
 * Is a bill that could not be charged still to be paid (card-failed.js)? Two reads; changes nothing, never throws.
 *   'owed'      its invoice is open, and its subscription is past due or unpaid and goes on;
 *   'not_owed'  it was paid or written off, Stripe has no such bill, or its subscription is over, set to end, in good
 *               standing, or not the one that was billed;
 *   'refused'   this key may not read invoices or subscriptions (a restricted key without them, or no valid key);
 *   'unknown'   Stripe did not say: no answer, too many requests, its own trouble, or no key here.
 */
export async function stripeBillOwed(env, invoiceId, subscriptionId) {
  if (!env?.STRIPE_SECRET_KEY || !invoiceId || !subscriptionId) return 'unknown';
  const read = async (path) => {
    const r = await stripeCall(env, 'GET', path, null, { timeoutMs: 10000 });
    if (r.ok && typeof r.body?.status === 'string') return { body: r.body };
    return { says: r.status === 404 ? 'not_owed' : r.status === 401 || r.status === 403 ? 'refused' : 'unknown' };
  };
  const inv = await read(`/invoices/${encodeURIComponent(invoiceId)}`);
  if (!inv.body) return inv.says;
  if (inv.body.status !== 'open') return 'not_owed';
  const billed = inv.body.parent?.subscription_details?.subscription ?? inv.body.subscription;
  const billedId = typeof billed === 'string' ? billed : billed?.id || null;
  if (billedId && billedId !== subscriptionId) return 'not_owed';
  const sub = await read(`/subscriptions/${encodeURIComponent(subscriptionId)}`);
  if (!sub.body) return sub.says;
  if (sub.body.cancel_at_period_end || Number(sub.body.cancel_at)) return 'not_owed';
  return ['past_due', 'unpaid'].includes(sub.body.status) ? 'owed' : 'not_owed';
}

/**
 * The subscription a price change is asked for, as Stripe has it now: { ok: true, sub, item, trialing }, or { ok: false,
 * state }. Stripe is what counts here and never the site's row, which can be a minute behind. `ending`: it is set to end
 * (cancelled, still paid up). `past_due`: its last payment failed, and Stripe would credit days nobody has paid for
 * (docs.stripe.com/billing/subscriptions/prorations, "Prorations and unpaid invoices").
 */
async function subscriptionToChange(env, subscriptionId) {
  if (!env.STRIPE_SECRET_KEY) return { ok: false, state: 'billing_not_configured' };
  if (!subscriptionId) return { ok: false, state: 'change_refused' };
  const cur = await stripeCall(env, 'GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  if (!cur.ok) return { ok: false, state: cur.status === 404 ? 'subscription_not_found' : cur.status === 0 || cur.status >= 500 ? 'billing_unreachable' : 'change_refused' };
  const sub = cur.body || {};
  if (sub.status === 'past_due' || sub.status === 'unpaid') return { ok: false, state: 'past_due' };
  if (!['active', 'trialing'].includes(sub.status)) return { ok: false, state: 'not_running' };
  if (sub.cancel_at_period_end === true || Number(sub.cancel_at) > 0) return { ok: false, state: 'ending' };
  const items = (sub.items && Array.isArray(sub.items.data)) ? sub.items.data : [];
  if (items.length !== 1 || !items[0] || !items[0].id) return { ok: false, state: 'change_refused' };
  return { ok: true, sub, item: items[0], trialing: sub.status === 'trialing' };
}
const priceIdOf = (item) => (item && item.price && item.price.id) || null;
/** How Stripe is told to settle the days left: up is invoiced and charged now, down is a credit on the next invoice. */
const settle = (up) => (up ? 'always_invoice' : 'create_prorations');

/**
 * What a price change would cost, asked of Stripe and changing nothing (POST /invoices/create_preview with the same
 * item, price and moment the change itself sends). `up`: to the dearer plan, charged at once. `at` (ms) is the moment
 * the days left are counted from; the change is then made with the same one, so the figures are the same to the cent.
 * Answers { ok: false, state } as stripeChangePrice does, { ok: true, state: 'same' }, or { ok: true, state: 'preview',
 * trialing, currency, paysIn, renews (ms), charge, credit, next } where
 *   paysIn: the currency the person is charged in when it is another one (Stripe's figures stay in `currency`), or null
 *   charge  { cents }: what is taken from the card today, or null when Stripe's answer does not say it for certain
 *   credit  { cents }: what is credited for the days left (down), or null
 *   next    { cents, on }: the next payment as it will be after the credit (down), or null
 *   waiting { cents }: a credit from an earlier change down that no bill has used yet (up), or null
 * In Stripe's trial nothing was charged yet, so nothing is asked: `renews` is the day of the first charge.
 */
export async function stripePreviewChange(env, subscriptionId, priceId, { up = false, at = Date.now() } = {}) {
  const cur = await subscriptionToChange(env, subscriptionId);
  if (!cur.ok) return cur;
  if (!priceId) return { ok: false, state: 'change_refused' };
  if (priceIdOf(cur.item) === priceId) return { ok: true, state: 'same' };
  const ends = Number(cur.trialing ? cur.sub.trial_end : cur.item.current_period_end ?? cur.sub.current_period_end) || 0;
  const out = { ok: true, state: 'preview', trialing: cur.trialing, currency: String(cur.sub.currency || 'usd').toLowerCase(), paysIn: null, renews: ends ? ends * 1000 : null, charge: null, credit: null, next: null };
  const shown = String(cur.sub.presentment_details?.presentment_currency || '').toLowerCase();
  if (shown && shown !== out.currency) out.paysIn = shown;
  if (cur.trialing) return out;
  const res = await stripeCall(env, 'POST', '/invoices/create_preview', { subscription: subscriptionId,
    subscription_details: { items: [{ id: cur.item.id, price: priceId }], proration_behavior: settle(up), proration_date: Math.floor(at / 1000) } });
  const inv = res.ok && res.body && typeof res.body === 'object' ? res.body : null;
  const lines = inv && inv.lines && Array.isArray(inv.lines.data) && inv.lines.has_more !== true ? inv.lines.data : null;
  if (!lines || !lines.length || !Number.isFinite(Number(inv.amount_due))) return out;   // no figure for certain: the words say so
  if (inv.currency) out.currency = String(inv.currency).toLowerCase();
  const forDaysLeft = lines.filter((l) => l && (l.proration === true || l.parent?.subscription_item_details?.proration === true || l.parent?.invoice_item_details?.proration === true));
  if (up) {
    // Only an invoice of nothing but the days left is what is charged today; one with the renewal in it is the next bill.
    if (forDaysLeft.length === lines.length) out.charge = { cents: Math.max(0, Number(inv.amount_due)) };
    out.waiting = await creditWaiting(env, cur.sub);
    return out;
  }
  // The credit with the tax that comes on top of it, where there is any, as the invoice counts it.
  const sum = forDaysLeft.reduce((n, l) => n + (Number(l.amount) || 0) + (Array.isArray(l.taxes) ? l.taxes : []).reduce((m, x) => m + (x && x.tax_behavior === 'exclusive' ? Number(x.amount) || 0 : 0), 0), 0);
  if (forDaysLeft.length && sum <= 0) out.credit = { cents: Math.abs(sum) };
  if (out.renews && forDaysLeft.length < lines.length) out.next = { cents: Math.max(0, Number(inv.amount_due)), on: out.renews };
  return out;
}

/**
 * What an earlier change down credited that no bill has used yet: { cents }, or null when there is none or Stripe does not
 * say. It waits for the next renewal, and a change up does not use it.
 */
async function creditWaiting(env, sub) {
  const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
  if (!customer) return null;
  const res = await stripeCall(env, 'GET', `/invoiceitems?pending=true&limit=100&customer=${encodeURIComponent(customer)}`);
  if (!res.ok || !Array.isArray(res.body?.data) || res.body.has_more === true) return null;
  const mine = res.body.data.filter((i) => i && (i.parent?.subscription_details?.subscription ?? i.subscription) === sub.id && String(i.currency || '').toLowerCase() === String(sub.currency || '').toLowerCase());
  const sum = mine.reduce((n, i) => n + (Number(i.amount) || 0), 0);
  return sum < 0 ? { cents: -sum } : null;
}

/**
 * S3b: a running subscription changed to another price (own-moved.js switchPlan): its one item gets `priceId`, with
 * Stripe's usual proration, and its `metadata.plan` says the plan (Stripe keeps the other keys). `at` (ms), when given, is
 * the moment a preview counted the days left from. Answers { ok, state }: `changed` (with `paid`, what Stripe's own
 * invoice for the change took: { cents, currency }, or null when it does not say), `same`, `billing_not_configured`,
 * `subscription_not_found`, `not_running`, `ending`, `past_due`, `look_again` (a new period began since the preview, a
 * charge nobody was shown the figure of, a press from before a later change, or a declined one sent again), `charge_failed`,
 * `needs_bank` (the bank wants the person to confirm the payment, which this call has no way to ask for),
 * `billing_unreachable` or `change_refused`, all of which changed nothing, or `not_known`: the change was sent, and whether it is made cannot be
 * said yet (`running`: the same press is being made by another request right now). Never throws.
 */
export async function stripeChangePrice(env, subscriptionId, priceId, plan, { chargeNow = false, at = null } = {}) {
  const cur = await subscriptionToChange(env, subscriptionId);
  if (!cur.ok) return cur;
  if (!priceId) return { ok: false, state: 'change_refused' };
  if (priceIdOf(cur.item) === priceId) return { ok: true, state: 'same' };
  const id = encodeURIComponent(subscriptionId);
  // `chargeNow` (S3b review M4, a move up to hosting): Stripe invoices the difference at once, and with
  // `error_if_incomplete` it makes the change only when that charge goes through; a card that is declined (or needs
  // the person to confirm) answers 402 and nothing is changed. Otherwise the difference waits for the next invoice.
  // In Stripe's trial nothing has been charged, so nothing is invoiced now either.
  const now = chargeNow && !cur.trialing;
  const how = now ? { proration_behavior: settle(true), payment_behavior: 'error_if_incomplete' } : { proration_behavior: settle(false) };
  const from = at && !cur.trialing ? Math.floor(at / 1000) : null;
  if (from && from < (Number(cur.item.current_period_start ?? cur.sub.current_period_start) || 0)) return { ok: false, state: 'look_again' };
  // Nobody is charged an amount they were not shown.
  if (now && !from) return { ok: false, state: 'look_again' };
  // Two presses, or a press sent again, from one preview are one change at Stripe. Without a preview the second press
  // finds the price changed already (`same`, above).
  const once = from ? `plan:${subscriptionId}:${priceId}:${from}` : null;
  const res = await stripeCall(env, 'POST', `/subscriptions/${id}`, { items: [{ id: cur.item.id, price: priceId }], metadata: { plan }, ...how, ...(from ? { proration_date: from } : {}) }, { once });
  const err = (!res.ok && res.body && res.body.error) || {};
  if (now && (res.status === 402 || err.type === 'card_error')) {
    // A decline is saved as well: a press sent again with the same moment gets it from memory, and the card, which may have
    // been put right since, is not tried. Only a new moment is.
    if (res.replayed) return { ok: false, state: 'look_again' };
    return { ok: false, state: BANK_STEP.has(err.code) || BANK_STEP.has(err.decline_code) ? 'needs_bank' : 'charge_failed' };
  }
  // No answer, Stripe's own error, or the subscription held by another request (409: this very press, sent twice, is being
  // made) or its key used before: the change may be made, or be on its way. Any other refusal came before anything was done.
  const open = res.status === 0 || res.status >= 500 || res.status === 409 || err.code === 'lock_timeout' || err.type === 'idempotency_error';
  if (!res.ok && !open) return { ok: false, state: res.status === 429 ? 'billing_unreachable' : 'change_refused' };
  // How the subscription stands is asked, never guessed, also after a yes: Stripe answers a press that is sent again with
  // the first answer, saved, whatever has been changed since.
  const again = await stripeCall(env, 'GET', `/subscriptions/${id}?expand[]=latest_invoice`);
  const stands = again.ok ? priceIdOf(again.body?.items?.data?.[0]) : null;
  if (stands === priceId) return { ok: true, state: 'changed', paid: now ? paidForChange(again.body, from) : null };
  if (res.ok && stands) return { ok: false, state: 'look_again' };
  if (res.ok && !res.replayed) return { ok: true, state: 'changed', paid: null };
  return { ok: false, state: 'not_known', running: res.status === 409 };
}
/** Stripe's codes for a payment the bank wants the person to confirm (docs.stripe.com/error-codes, and as a decline code). */
const BANK_STEP = new Set(['subscription_payment_intent_requires_action', 'invoice_payment_intent_requires_action', 'payment_intent_action_required', 'authentication_required']);
/** What the invoice of a change made as of `from` (seconds) took, from the subscription with its latest invoice in it, or null. */
function paidForChange(sub, from) {
  const inv = sub && sub.latest_invoice;
  if (!inv || typeof inv !== 'object' || inv.status !== 'paid' || inv.billing_reason !== 'subscription_update' || !(Number(inv.created) >= from - 60) || !Number.isFinite(Number(inv.amount_paid))) return null;
  return { cents: Number(inv.amount_paid), currency: String(inv.currency || sub.currency || 'usd').toLowerCase() };
}

/**
 * Refund what was paid on one invoice (a second subscription for one site, cancelled: cloud.js). Since
 * 2025-03-31.basil an invoice's payments are listed at /invoice_payments. Answers { ok, state }: `none`,
 * `nothing_paid`, `refunded`, `billing_unreachable` or `refund_refused`; never throws.
 */
export async function stripeRefundInvoice(env, invoiceId) {
  if (!invoiceId) return { ok: true, state: 'none' };
  if (!env.STRIPE_SECRET_KEY) return { ok: false, state: 'billing_not_configured' };
  const list = await stripeCall(env, 'GET', `/invoice_payments?invoice=${encodeURIComponent(invoiceId)}`);
  if (!list.ok) return { ok: false, state: list.status === 0 ? 'billing_unreachable' : 'refund_refused' };
  const intents = ((list.body && list.body.data) || []).filter((p) => p && p.status === 'paid')
    .map((p) => p.payment && p.payment.payment_intent).map((v) => (typeof v === 'string' ? v : v && v.id)).filter(Boolean);
  if (!intents.length) return { ok: true, state: 'nothing_paid' };
  for (const pi of intents) {
    const r = await stripeCall(env, 'POST', '/refunds', { payment_intent: pi });
    if (!r.ok && !(r.body && r.body.error && r.body.error.code === 'charge_already_refunded')) return { ok: false, state: r.status === 0 ? 'billing_unreachable' : 'refund_refused' };
  }
  return { ok: true, state: 'refunded' };
}

/**
 * Has this subscription taken money that is still Kiln's, as the move to a person's own host counts it
 * (own-move.js, at the move's start and before its last step)? Asked of Stripe at that moment, so nothing on record
 * here can be lost, left behind or need clearing by hand: the subscription is active and not set to end, its latest
 * invoice is paid, and the charge that paid it is not refunded in full and has no dispute but one Kiln won or an
 * inquiry that closed. A latest invoice of $0 sends the check to the subscription's last invoice that charged
 * something; with none, nothing was ever charged and it counts as paid. Two calls (three after a $0 invoice), and
 * one more only for a charge that was disputed. Answers { state: 'paid' |
 * 'not_paid' | 'unreachable', why }; never throws.
 */
export async function stripeMovePaid(env, subscriptionId) {
  const id = String(subscriptionId || '');
  if (!env || !env.STRIPE_SECRET_KEY || !/^sub_[A-Za-z0-9]{1,200}$/.test(id)) return { state: 'not_paid', why: 'no_subscription' };
  const sub = await stripeCall(env, 'GET', `/subscriptions/${id}?expand[]=latest_invoice`);
  if (!sub.ok || !sub.body || typeof sub.body !== 'object') return sub.status === 404 ? { state: 'not_paid', why: 'no_subscription' } : { state: 'unreachable' };
  if (sub.body.status !== 'active' || sub.body.cancel_at_period_end === true || sub.body.cancel_at) return { state: 'not_paid', why: 'subscription' };
  const inv = sub.body.latest_invoice && typeof sub.body.latest_invoice === 'object' ? sub.body.latest_invoice : null;
  if (!inv || inv.status !== 'paid' || typeof inv.id !== 'string') return { state: 'not_paid', why: 'invoice' };
  // A $0 latest invoice (a discount, a balance credit, a plan switch) says nothing about the money paid before it
  // (review L1): the subscription's last invoice that charged something is checked instead. Stripe lists the newest
  // first. None at all: nothing was ever charged (an operator's 100% discount), so nothing can be taken back.
  // S3a review L9: every invoice that charged money in the period paid now is checked, the one that paid the period
  // (a yearly plan's yearly charge) as well as any later charge in it (a proration from a price switch), so a small
  // later charge never hides a refund or a dispute of the period's own charge. The period starts at the subscription
  // item's current_period_start (Stripe's place for it since 2025-03-31.basil; the subscription's own on older
  // versions); a renewal's invoice is made at that moment, and an hour's slack covers the clocks. A period with no
  // charge of its own (a $0 renewal: a discount, a balance credit) falls back to the last charge before it (review L1);
  // none at all: nothing was ever charged (an operator's 100% discount), so nothing can be taken back.
  const past = await stripeCall(env, 'GET', `/invoices?subscription=${encodeURIComponent(id)}&status=paid&limit=100`);
  if (!past.ok || !past.body || !Array.isArray(past.body.data)) return { state: 'unreachable' };
  const paidOnes = past.body.data.filter((x) => x && typeof x.id === 'string' && Number(x.amount_paid) > 0);
  if (Number(inv.amount_paid) > 0 && !paidOnes.some((x) => x.id === inv.id)) paidOnes.unshift(inv);
  const item = sub.body.items && Array.isArray(sub.body.items.data) ? sub.body.items.data[0] : null;
  const periodStart = Number((item && item.current_period_start) ?? sub.body.current_period_start) || 0;
  let charged = periodStart ? paidOnes.filter((x) => Number(x.created) >= periodStart - 3600) : [];
  if (!charged.length) charged = paidOnes.slice(0, 1);
  if (!charged.length) return { state: 'paid', why: 'nothing_charged' };
  // Newest first: past the limit, the newest ones and the period's first charge (the one that paid it) are checked.
  if (charged.length > PERIOD_INVOICES_MOST) charged = [...charged.slice(0, PERIOD_INVOICES_MOST - 1), charged[charged.length - 1]];
  for (const one of charged) {
    const list = await stripeCall(env, 'GET', `/invoice_payments?invoice=${encodeURIComponent(one.id)}&expand[]=data.payment.payment_intent.latest_charge&expand[]=data.payment.charge`);
    if (!list.ok || !list.body || !Array.isArray(list.body.data)) return { state: 'unreachable' };
    const charges = list.body.data.filter((p) => p && p.status === 'paid').map(paidCharge);
    if (!charges.length || charges.some((c) => !c)) return { state: 'not_paid', why: 'no_charge' };
    for (const c of charges) {
      if (c.refunded === true || Number(c.amount_refunded) >= Number(c.amount)) return { state: 'not_paid', why: 'refund' };
      if (c.disputed !== true) continue;
      const d = await stripeCall(env, 'GET', `/disputes?charge=${encodeURIComponent(c.id)}&limit=10`);
      if (!d.ok || !d.body || !Array.isArray(d.body.data)) return { state: 'unreachable' };
      if (!d.body.data.length || d.body.data.some((x) => !(x && DISPUTE_SETTLED.has(x.status)))) return { state: 'not_paid', why: 'dispute' };
    }
  }
  return { state: 'paid' };
}
/** Charged invoices of one paid period checked at most (a period has one, and a few more only after price switches). */
const PERIOD_INVOICES_MOST = 10;
/** A dispute that leaves the money with Kiln: won, or an inquiry that closed without becoming a dispute. */
const DISPUTE_SETTLED = new Set(['won', 'warning_closed']);
/** The charge behind one of an invoice's payments (expanded), or null when Stripe did not give it. */
function paidCharge(p) {
  const pay = (p && p.payment) || {};
  const c = pay.charge && typeof pay.charge === 'object' ? pay.charge
    : pay.payment_intent && typeof pay.payment_intent === 'object' && pay.payment_intent.latest_charge && typeof pay.payment_intent.latest_charge === 'object' ? pay.payment_intent.latest_charge : null;
  return c && typeof c.id === 'string' && Number(c.amount) > 0 ? c : null;
}

/**
 * Was this request signed by Stripe with our endpoint's secret? The header is
 * `t=<seconds>,v1=<hex>[,v1=<hex>]`; the signature is HMAC-SHA256 of
 * `<t>.<body>`. A timestamp more than five minutes away is refused, so a
 * captured delivery cannot be sent again later.
 */
export const STRIPE_TOLERANCE_SECONDS = 300;
export async function verifyStripeSignature(header, bodyText, secret, now = Date.now()) {
  if (!header || !secret || typeof bodyText !== 'string') return false;
  let t = null; const sigs = [];
  for (const part of String(header).split(',')) {
    const i = part.indexOf('='); if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === 't') t = v; else if (k === 'v1' && v) sigs.push(v.toLowerCase());
  }
  if (!t || !/^\d+$/.test(t) || !sigs.length) return false;
  if (Math.abs(now / 1000 - Number(t)) > STRIPE_TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${bodyText}`));
  const expected = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
  let good = false;
  for (const sig of sigs) {
    if (sig.length !== expected.length) continue;
    let diff = 0; for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
    if (diff === 0) good = true;
  }
  return good;
}

/**
 * Does this header have the shape of one Stripe sends now: a timestamp within
 * the tolerance and a signature of the right length? It says nothing about who
 * sent it. It tells a message that is very likely Stripe's own, refused because
 * the secret here is not the endpoint's, from a bare request to the address,
 * which anyone can make. The operator is alerted only for the first (alerts.js).
 */
export function stripeSignatureShaped(header, now = Date.now()) {
  if (!header) return false;
  let t = null, sig = false;
  for (const part of String(header).split(',')) {
    const i = part.indexOf('='); if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === 't') t = v; else if (k === 'v1' && /^[0-9a-f]{64}$/i.test(v)) sig = true;
  }
  return !!t && /^\d+$/.test(t) && sig && Math.abs(now / 1000 - Number(t)) <= STRIPE_TOLERANCE_SECONDS;
}

/**
 * Where the Stripe account stands, for the store line on the admin page:
 * `mode` is 'live', 'test', 'unknown' or 'unconfigured'.
 * Besides: whether charges are enabled, and for each price that is set whether
 * Stripe has it and it is active, with its amount and how often it is paid.
 * `ready` is true when all of that is so.
 */
export async function stripeStoreMode(env) {
  if (!env.STRIPE_SECRET_KEY) return { mode: 'unconfigured', provider: 'stripe' };
  const key = String(env.STRIPE_SECRET_KEY);
  const keyMode = /^(sk|rk)_live_/.test(key) ? 'live' : /^(sk|rk)_test_/.test(key) ? 'test' : 'unknown';
  const acct = await stripeCall(env, 'GET', '/account');
  if (!acct.ok) return { mode: 'unknown', provider: 'stripe', charges_enabled: null, prices: [], ready: false };
  const prices = [];
  for (const [plan, period, id] of stripePrices(env)) {
    const p = await stripeCall(env, 'GET', `/prices/${encodeURIComponent(id)}`);
    const b = p.ok ? p.body || {} : null;
    prices.push({
      plan, period, id, found: !!b, active: !!(b && b.active),
      amount: b && Number.isFinite(Number(b.unit_amount)) ? Number(b.unit_amount) / 100 : null,
      currency: (b && b.currency) || null, interval: (b && b.recurring && b.recurring.interval) || null,
    });
  }
  const charges = !!(acct.body && acct.body.charges_enabled);
  const missing = ['cloud', 'managed'].filter(plan => !prices.some(p => p.plan === plan && p.period === 'month'));
  return {
    mode: keyMode, provider: 'stripe', charges_enabled: charges, prices,
    ready: charges && !missing.length && prices.every(p => p.found && p.active),
  };
}

/** What a site on a plan, paid by a period, brings in a month, from the prices read by stripeStoreMode; null when not known. */
export function monthlyFromPrices(store, plan, period) {
  const p = (store && store.prices || []).find(x => x.plan === plan && x.period === (period === 'year' ? 'year' : 'month') && x.amount !== null);
  if (!p) return null;
  return p.interval === 'year' ? p.amount / 12 : p.amount;
}

/**
 * What a site on a plan, paid by a period, brings in a month: the price Stripe
 * holds where it was read (monthlyFromPrices), otherwise the fixed monthly
 * figures. The operator's overview and the daily totals both count by it.
 */
export function monthlyPrice(store, plan, period) {
  return monthlyFromPrices(store, plan, period) ?? (plan === 'managed' ? 14.99 : 4.99);
}

/** Where the figures of knownPrices are kept for a while: product prices, nothing about any person. */
export const PRICES_KEY = 'stripe:prices';

/**
 * What each price this service sells costs, as Stripe holds it:
 * [{ plan, period, cents, interval }], `interval` being how often the figure
 * is paid ('month' or 'year'). Answered from the copy kept in KV only, so the
 * dashboard's /cloud/me never waits on Stripe nor asks it while it answers.
 * A copy older than an hour (five minutes when a price was missing from it),
 * or none, is read again from Stripe after the answer, through `later`
 * (the request's waitUntil); with no `later` it is not read. A price set to
 * another id is not answered from the old copy. Empty where billing is off
 * or nothing is kept yet; a price Stripe did not give is left out. Never throws.
 */
export async function knownPrices(env, { later = null, now = Date.now() } = {}) {
  const want = billingOn(env) ? stripePrices(env) : [];
  if (!want.length || !env.KILN) return [];
  const ids = want.map(([, , id]) => id).join(',');
  const kept = await env.KILN.get(PRICES_KEY, 'json').catch(() => null);
  const same = !!(kept && kept.ids === ids && Array.isArray(kept.prices));
  const fresh = same && now - Number(kept.at) < (kept.prices.length === want.length ? 3600 : 300) * 1000;
  if (!fresh && typeof later === 'function') later(readPrices(env, want, ids, now).catch(() => {}));
  return same ? kept.prices : [];
}

/**
 * The five-minute job's part: read the prices again from Stripe when the kept
 * copy is missing or as old as knownPrices would read it again, and wait for
 * that read. So the dashboard is told no price only when Stripe cannot be
 * read. Nothing is read where billing is off; never throws.
 */
export async function keepPricesFresh(env, { now = Date.now() } = {}) {
  let read = null;
  try {
    await knownPrices(env, { later: (p) => { read = p; }, now });
    if (read) await read;
  } catch { /* the next run tries again */ }
}

/** knownPrices' read: each price from Stripe (the prices only, as the admin's store line reads them), kept in KV with the moment it was read. */
async function readPrices(env, want, ids, now) {
  const prices = (await Promise.all(want.map(async ([plan, period, id]) => {
    const p = await stripeCall(env, 'GET', `/prices/${encodeURIComponent(id)}`);
    const b = p.ok ? p.body || {} : null;
    const cents = b && b.unit_amount !== null && Number.isInteger(Number(b.unit_amount)) ? Number(b.unit_amount) : null;
    if (cents === null) return null;
    const every = b.recurring && b.recurring.interval;
    return { plan, period, cents, interval: every === 'month' || every === 'year' ? every : period };
  }))).filter(Boolean);
  await env.KILN.put(PRICES_KEY, JSON.stringify({ ids, at: now, prices }), { expirationTtl: 7 * 86400 }).catch(() => {});
  return prices;
}

/**
 * What a site on `plan`, paid by `period`, pays or would pay: { cents, period },
 * the figure as it is paid (a month's, or a year's as its own figure), from
 * knownPrices. Null where that price is not known, or where the plan is not
 * sold by that period here.
 */
export function sitePrice(prices, plan, period) {
  const p = (prices || []).find(x => x.plan === plan && x.period === (period === 'year' ? 'year' : 'month'));
  return p ? { cents: p.cents, period: p.interval } : null;
}
