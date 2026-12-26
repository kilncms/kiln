/**
 * What the operator hears about customers: four things as they happen, and
 * one list a morning. Each is a short mail to the operator (notifyOwner in
 * cloud.js, which writes only to the operator's own address), with a subject
 * that starts "Kiln: " and a last line that says what to do and gives the
 * admin page. Nothing here is ever addressed to a customer.
 *
 * They are switched off until the service's OWNER_ALERTS setting is exactly
 * "on". Each is sent once: a mark in KV ("oalert:<kind>:<ids>", kept 400
 * days) is written BEFORE the send, so a notice that arrives twice, or two
 * requests at the same moment, cannot both send. A send that fails is not
 * tried again: the mark stands, and notifyOwner leaves a log line. A mark the
 * database cannot take is kept in KV alone and the alert goes: one said twice
 * is better than a failed payment nobody hears of. Where KV cannot be read or
 * written either, nothing is sent. None of these throws, so none can fail the
 * request or the job it follows.
 *
 *   alertSubscribed      a site began to be paid for                mark: site, subscription
 *   alertFirstPublish    the first change published on a site that
 *                        is on free days (neverPublished finds it)  mark: site
 *   alertCancelling      a subscription was set to end with its
 *                        period (not when that is undone)           mark: site, subscription, the day it is paid until
 *   alertPaymentFailed   a charge did not go through                mark: site, the invoice (or the moment, without one)
 *   morningSummary       the "write to these people today" list of the admin page, without the lines the
 *                        operator hid; while AUTO_NOTES is on it leads with the replies waiting, the notes waiting
 *                        for the operator's Send ("Waiting for your Send (n)", counted in the subject), then what
 *                        Kiln sent yesterday and what each person did after, and on Monday adds the week;
 *                        in the five-minute job, at the first run from OPERATOR_SUMMARY_HOUR (8 unless
 *                        set) and before 12:00 in OPERATOR_TIMEZONE; nothing to say sends nothing
 *                                                                   mark: the day
 *
 * The technical notes ("Kiln billing: …", "New Kiln site: …") are apart from
 * these and stay as they are.
 */

import { notifyOwner, morningFacts } from './cloud.js';   // cloud.js imports this file too: only functions cross, and they are called later
import { operatorTimeZone, dayIn } from './customer-card.js';
import { subscriptionOf } from './billing.js';
import { planOf } from './mail.js';   // the plan by the name customers read, never its code
import { take } from './gates.js';
import { notReady, autoNotesOn, autoNotesMode } from './engage.js';
import { notesPaused } from './auto-notes.js';
import { NOTE_LABELS, DID_WORDS } from './auto-notes-admin.js';
import { plainName } from './operator-write.js';   // names, site names and words in an alert: plain letters on one line, as in the notes

const MARK_DAYS = 400;
const SUMMARY_HOUR = 8;       // unless OPERATOR_SUMMARY_HOUR says another
const SUMMARY_BEFORE = 12;    // no summary from noon on: a morning missed is not made up in the afternoon
const SUMMARY_MAX = 30;       // lines in one mail

export const ownerAlertsOn = (env) => String(env?.OWNER_ALERTS || '').trim() === 'on' && !!env?.KILN;

/** The admin page, where every alert sends the operator. */
const adminPage = (env) => `${String(env.CLOUD_DASHBOARD || 'https://app.kilncms.com').replace(/\/+$/, '')}/admin`;

function notSent(kind, e) {
  try { console.warn(JSON.stringify({ evt: 'owner_alert_not_sent', kind: String(kind || '').slice(0, 40), detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ }
}

/**
 * Writes an alert's mark and answers whether this call was the one that wrote
 * it. In the database it is one statement that checks and writes (gates.js),
 * so the same alert asked for twice at the same moment is sent once. The
 * key-value store keeps a copy: that is where the marks were before, and all
 * there is while the database cannot take one (migration 0029 has not reached
 * it, or it fails just now).
 */
async function mark(env, key, now = Date.now()) {
  if (env.kiln_cloud) {
    try {
      const mine = await take(env.kiln_cloud, key, { until: now + MARK_DAYS * 86400e3, now });
      if (mine) await env.KILN.put(key, String(now), { expirationTtl: MARK_DAYS * 86400 }).catch(() => {});
      return mine;
    } catch (e) { if (!notReady(e)) console.warn(JSON.stringify({ evt: 'owner_alert_mark_in_kv', detail: String(e?.message || e).slice(0, 160) })); }
  }
  await env.KILN.put(key, String(now), { expirationTtl: MARK_DAYS * 86400 });
  return true;
}

/**
 * One alert, unless it was sent before. The mark is written first; `ids` are
 * what makes this happening itself and no other. True when it went to
 * notifyOwner.
 */
async function once(env, kind, ids, subject, lines) {
  if (!ownerAlertsOn(env) || !env.NOTIFY || !env.NOTIFY_TO) return false;   // nothing could be sent, so nothing is marked
  const key = `oalert:${kind}:${ids.map(v => String(v)).join(':')}`;
  try {
    if (await env.KILN.get(key)) return false;   // marked in the key-value store, as every alert before the marks moved was
    if (!(await mark(env, key))) return false;
  } catch (e) { notSent(kind, e); return false; }
  await notifyOwner(env, subject, lines);
  return true;
}

/** "December 3", in the operator's time zone. */
function dayWords(ms, env) {
  const say = (timeZone) => new Date(Number(ms)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone });
  try { return say(operatorTimeZone(env)); } catch { return say('UTC'); }
}

/**
 * The site and its person as the admin page names them (buildCustomers in
 * cloud.js): the site by its name, its repository or its address, the person
 * by the GitHub login, the name or the address. Null when the site is gone.
 */
async function about(env, siteId) {
  const db = env.kiln_cloud;
  const site = await db.prepare('SELECT * FROM sites WHERE id = ?').bind(String(siteId)).first();
  if (!site) return null;
  // `name` came to accounts with a later migration: a database it has not reached is read without it.
  let a = null;
  try { a = await db.prepare('SELECT github_login, name, email FROM accounts WHERE id = ?').bind(site.account_id).first(); }
  catch { try { a = await db.prepare('SELECT github_login, email FROM accounts WHERE id = ?').bind(site.account_id).first(); } catch { a = null; } }
  let host = null;
  try { host = new URL(site.origin).host; } catch { /* no address to name it by */ }
  return {
    site,
    label: site.name || site.repo || host || site.id,
    who: a?.github_login ? `@${a.github_login}` : a?.name || a?.email || 'no name',
  };
}

/**
 * A site began to be paid for. Stripe says so in two notices (the checkout
 * that was paid, the subscription that became active), in either order: the
 * subscription's id is in both, so it is what the mark is kept by.
 */
export async function alertSubscribed(env, site, { subId, plan = null, period = null, moving = null } = {}) {
  if (!ownerAlertsOn(env) || !site?.id || !subId) return false;
  try {
    const p = await about(env, site.id);
    if (!p) return false;
    const code = plan || p.site.plan || site.plan || null;
    const paidFor = code ? planOf(code) : 'plan not known';
    return await once(env, 'subscribed', [site.id, subId], `Kiln: ${p.who} subscribed (${paidFor}, ${p.label})`, [
      `${p.who} now pays for ${p.label}: ${paidFor}${period === 'yearly' ? ', by the year' : period === 'monthly' ? ', by the month' : ''}.`,
      ...(moving ? [moving] : []),   // OWN_HOST_MOVE: a site we keep, paid at the Kiln Cloud price (cloud.js keptOwnHost)
      '',
      `Write and say thank you while it is fresh: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('subscribed', e); return false; }
}

/**
 * The sites of a repository that have never had a change published through
 * Kiln and are in their free days, read BEFORE the publish is written down
 * (notePublish in cloud.js). Nothing is read while the alerts are off.
 */
export async function neverPublished(env, repo) {
  if (!ownerAlertsOn(env) || !env.kiln_cloud || !repo) return [];
  try { return (await env.kiln_cloud.prepare("SELECT id FROM sites WHERE lower(repo) = lower(?) AND last_publish IS NULL AND status = 'trialing'").bind(repo).all())?.results || []; }
  catch { return []; }
}

/**
 * The first change was published on a site in its free days: `sites` is what
 * neverPublished found before the publish. A site that is paid for, or whose
 * free days are over, is not said.
 */
export async function alertFirstPublish(env, sites) {
  if (!ownerAlertsOn(env) || !Array.isArray(sites) || !sites.length) return 0;
  let sent = 0;
  for (const s of sites) {
    try {
      const p = await about(env, s.id);
      if (!p || p.site.status !== 'trialing' || subscriptionOf(p.site)) continue;
      if (await once(env, 'first_publish', [s.id], `Kiln: first change published on ${p.label} (on free days)`, [
        `${p.who} published a first change on ${p.label}. The site is on free days and nobody pays for it yet.`,
        '',
        `A good moment to write and ask how it is going: ${adminPage(env)}`,
      ])) sent++;
    } catch (e) { notSent('first_publish', e); }
  }
  return sent;
}

/**
 * A subscription was set to end with the period that is paid for. `until` is
 * the end of that period (ms). Set back and set to end again within the same
 * period, it is said once. `trial`: it was still in Stripe's trial (a card
 * added on the free days, CARD_EARLY), so nothing was ever charged and
 * `until` is the end of the free days, not a paid-until day.
 */
export async function alertCancelling(env, site, { subId, until, told = null, trial = false } = {}) {
  if (!ownerAlertsOn(env) || !site?.id || !subId) return false;
  try {
    const p = await about(env, site.id);
    if (!p) return false;
    const end = Number(until) > 0 ? Number(until) : null;
    const day = end ? dayWords(end, env) : null;
    const subject = trial
      ? `Kiln: ${p.who} cancelled ${p.label} during the free days (no charge was made${day ? `; free days end ${day}` : ''})`
      : `Kiln: ${p.who} is cancelling ${p.label}${day ? ` (paid until ${day})` : ''}`;
    const said = trial
      ? `${p.who} cancelled the subscription for ${p.label} during the free days. No charge was made.${day ? ` The free days end ${day}, and editing stops then.` : ''}`
      : `${p.who} set the subscription for ${p.label} to end.${day ? ` It is paid until ${day}, and editing stops then.` : ''}`;
    const sent = await once(env, 'cancelling', [site.id, subId, end ?? 'no-day'], subject, [
      said,
      ...(told?.label ? [`They told Stripe: ${told.label}.${told.note ? ` ${told.note}` : ''}`] : []),
      '',
      told?.label ? `Their answer is on their card: ${adminPage(env)}` : `Write and ask why, and keep the answer on their card: ${adminPage(env)}`,
    ]);
    // The reason went with this alert, so it is not said again by itself (alertSaidWhyCancelled).
    if (sent && told?.label) await env.KILN.put(`oalert:said_why:${site.id}:${subId}`, String(Date.now()), { expirationTtl: MARK_DAYS * 86400 });
    return sent;
  } catch (e) { notSent('cancelling', e); return false; }
}

/**
 * A charge did not go through. `invoice` is Stripe's id for it; where a
 * notice carries none, the moment of the notice (`at`) stands in. `until` is
 * the day editing stops unless a later charge goes through (ms). `emails`:
 * Kiln writes to the customer about it by itself (card-failed.js).
 */
export async function alertPaymentFailed(env, site, { invoice = null, at = null, until = null, emails = false } = {}) {
  if (!ownerAlertsOn(env) || !site?.id) return false;
  try {
    const p = await about(env, site.id);
    if (!p) return false;
    const id = invoice ? String(invoice) : `at-${Number(at) || Date.now()}`;
    return await once(env, 'payment_failed', [site.id, id], `Kiln: a payment failed for ${p.label}`, [
      `The last charge for ${p.label} (${p.who}) did not go through.${Number(until) > 0 ? ` Editing stops on ${dayWords(until, env)} unless a later one does.` : ''}`,
      'Stripe tries the charge again by itself.',
      '',
      emails ? `Kiln emails them about it by itself, once. Look at the subscription in Stripe, or see where they stand: ${adminPage(env)}`
        : `Look at the subscription in Stripe, or write to them: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('payment_failed', e); return false; }
}

/** The hour of the day (0 to 23) in a time zone; UTC where the zone is not one. */
function hourIn(ms, timeZone) {
  const read = (zone) => Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Number(ms))).find(x => x.type === 'hour')?.value);
  try { return read(timeZone); } catch { return read('UTC'); }
}

/** The hour the summary goes from: OPERATOR_SUMMARY_HOUR when it is a whole hour of the morning, else 8. */
export function summaryHour(env) {
  const said = String(env?.OPERATOR_SUMMARY_HOUR ?? '').trim();
  const n = Number(said);
  return said !== '' && Number.isInteger(n) && n >= 0 && n < SUMMARY_BEFORE ? n : SUMMARY_HOUR;
}

/** A person's words on one line of a plain-text mail: no line breaks, no control characters, cut short. */
const oneLine = (v, most = 300) => { const t = plainName(v || ''); return Array.from(t).length > most ? `${Array.from(t).slice(0, most - 1).join('')}…` : t; };
/** "Dec 3, 14:05" in the operator's time zone. */
function whenWords(ms, env) {
  const say = (timeZone) => new Date(Number(ms)).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  try { return say(operatorTimeZone(env)); } catch { return say('UTC'); }
}
const STAGE_WORDS = { 'signed up': 'signed up, no site yet' };   // the stages (cloud.js STAGES) are words already
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Monday in the operator's time zone. */
function isMonday(ms, env) {
  const say = (timeZone) => new Date(Number(ms)).toLocaleDateString('en-US', { weekday: 'long', timeZone });
  try { return say(operatorTimeZone(env)) === 'Monday'; } catch { return say('UTC') === 'Monday'; }
}

/**
 * The morning mail, once a day. While AUTO_NOTES is on it leads with the
 * replies waiting for the operator, then what Kiln sent yesterday and what
 * each person did after it, then who to write to today; on Monday it adds the
 * last seven days (sign-ups and where each is, notes sent and answered, who
 * began to pay, why people left) and the money part (moneyLines: money a
 * month and what moved it, the fixed costs, the four numbers). While it is off it is the list alone, as
 * before. The list is the admin page's (morningFacts in cloud.js): the hidden
 * lines left out, a person with a follow-up due as one line, nobody the
 * operator left off the list. Every day in it is the operator's
 * (OPERATOR_TIMEZONE). Run by the five-minute job; it sends at the first run
 * inside the morning hours. The facts are read before the day is marked, so
 * facts that could not be read are tried again at the next run. Nothing to
 * say sends nothing, and the day is marked all the same.
 */
export async function morningSummary(env, { now = Date.now() } = {}) {
  if (!ownerAlertsOn(env) || !env.kiln_cloud || !env.NOTIFY || !env.NOTIFY_TO) return { sent: false, why: 'off' };
  const zone = operatorTimeZone(env);
  const hour = hourIn(now, zone);
  if (!(hour >= summaryHour(env) && hour < SUMMARY_BEFORE)) return { sent: false, why: 'not the hour' };
  const key = `oalert:summary:${dayIn(now, zone)}`;
  if (await env.KILN.get(key)) return { sent: false, why: 'sent today' };
  const monday = autoNotesOn(env) && isMonday(now, env);
  const facts = (await morningFacts(env, { now, week: monday })) || {};
  const list = facts.needs || [];
  const replies = facts.replies || [], sent = facts.sent || [], week = facts.week || null, waiting = facts.waiting || [];
  if (!(await mark(env, key, now))) return { sent: false, why: 'sent today' };   // another run of the same minute wrote it first
  const moneySays = !!week?.money && moneyToSay(week.money);
  const weekSays = !!week && (week.signups.length || week.sent || week.paid?.length || week.left.length || moneySays);
  if (!list.length && !replies.length && !waiting.length && !sent.length && !weekSays) return { sent: false, why: 'nobody' };
  const people = new Set(list.map(n => n.account_id)).size;
  // The operator's one pause (auto-notes.js pauseAll) is said first, while it is on.
  const lines = autoNotesMode(env) !== 'off' && (await notesPaused(env)).paused ? ['Notes are paused.', ''] : [];
  if (replies.length) {
    lines.push(`Replies waiting for you (${replies.length}):`);
    for (const r of replies.slice(0, SUMMARY_MAX)) lines.push(`- ${oneLine(r.who, 80)}, ${whenWords(r.at, env)}${r.answered ? `, to "${oneLine(r.answered.key ? r.answered.label : r.answered.subject || r.answered.label, 80)}"` : ''}${r.count > 1 ? ` (${r.count} replies)` : ''}: "${oneLine(r.words)}"`);
    if (replies.length > SUMMARY_MAX) lines.push(`- and ${replies.length - SUMMARY_MAX} more`);
    lines.push('');
  }
  if (waiting.length) {
    // Notes in `ask`: Kiln wrote them and waits for the operator's Send on the admin page.
    lines.push(`Waiting for your Send (${waiting.length}):`);
    for (const w of waiting.slice(0, SUMMARY_MAX)) lines.push(`- ${NOTE_LABELS[w.note] || w.label} to ${oneLine(w.who, 80)}${w.site ? ` (${oneLine(w.site, 80)})` : ''}, since ${whenWords(w.since, env)}`);
    if (waiting.length > SUMMARY_MAX) lines.push(`- and ${waiting.length - SUMMARY_MAX} more`);
    lines.push('');
  }
  if (sent.length) {
    lines.push(`What Kiln sent yesterday (${sent.length}):`);
    for (const n of sent.slice(0, SUMMARY_MAX)) lines.push(`- ${NOTE_LABELS[n.key] || n.label} to ${oneLine(n.who, 80)}${n.site ? ` (${oneLine(n.site, 80)})` : ''}: ${n.after.length ? `then ${n.after.map(d => DID_WORDS[d] || d).join(', ')}` : 'nothing yet'}`);
    if (sent.length > SUMMARY_MAX) lines.push(`- and ${sent.length - SUMMARY_MAX} more`);
    lines.push('');
  }
  if (list.length) {
    if (replies.length || waiting.length || sent.length || weekSays) lines.push(`Write to these people today (${people}):`);
    // A person whose other lines were folded into a follow-up that is due (needs.js foldNeeds) is one line here too.
    lines.push(...list.slice(0, SUMMARY_MAX).map(n => `- ${n.label}${n.also?.length ? ` (also: ${n.also.join(', ')})` : ''}: ${n.who}. ${n.detail}`));
    if (list.length > SUMMARY_MAX) lines.push(`- and ${list.length - SUMMARY_MAX} more`);
    lines.push('');
  }
  if (weekSays) {
    lines.push('The last seven days:');
    lines.push(`- Sign-ups: ${week.signups.length}${week.signups.length ? ` (${week.signups.slice(0, SUMMARY_MAX).map(p => `${oneLine(p.who, 80)}: ${STAGE_WORDS[p.stage] || p.stage}`).join('; ')})` : ''}`);
    lines.push(`- Automatic notes sent: ${week.sent}, answered: ${week.answered}`);
    lines.push(`- Began to pay: ${week.paid === null ? 'not known (the activity record is off)' : week.paid.length ? week.paid.map(p => `${oneLine(p.who, 80)}${p.site ? ` (${oneLine(p.site, 80)})` : ''}`).join(', ') : 'nobody'}`);
    lines.push(`- Why people left: ${week.left.length ? week.left.map(l => `${oneLine(l.who, 80)}: ${l.why}`).join('; ') : 'nobody said'}`);
    lines.push('');
  }
  if (moneySays) lines.push(...moneyLines(week.money), '');
  lines.push(list.length || waiting.length ? `Write to them from the admin page: ${adminPage(env)}` : `The admin page: ${adminPage(env)}`);
  const parts = [
    replies.length && plural(replies.length, 'reply', 'replies') + ' waiting',
    waiting.length && `${plural(waiting.length, 'note', 'notes')} waiting for your Send`,
    list.length && `${plural(people, 'person', 'people')} to write to today`,
    !replies.length && !waiting.length && !list.length && sent.length && `${plural(sent.length, 'note', 'notes')} sent yesterday`,
  ].filter(Boolean);
  const subject = weekSays ? `Kiln: your week${parts.length ? `, ${parts.join(', ')}` : ''}` : `Kiln: ${parts.join(', ')}`;
  await notifyOwner(env, subject, lines);
  return { sent: true, people, lines: list.length, ...(autoNotesOn(env) ? { replies: replies.length, waiting: waiting.length, kiln_sent: sent.length, week: !!weekSays } : {}) };
}

// ─── Monday's money part (four-numbers.js weekMoney and fourNumbers) ────────

const usd = (n) => `${Number(n) < 0 ? '-' : ''}$${Math.abs(Number(n) || 0).toFixed(2)}`;
const signed = (n) => `${Number(n) < 0 ? '-' : '+'}$${Math.abs(Number(n) || 0).toFixed(2)}`;
const outOf = (s) => (s && s.n !== null && s.n !== undefined ? `${s.n} of ${s.of}${s.of ? ` (${s.pc}%)` : ''}` : 'not known (the activity record is off)');

/** Whether the money part has anything to say: some money, a cost, or a number counted over somebody. */
export function moneyToSay(m) {
  const n = m.numbers || {};
  return !!(Number(m.now) || Number(m.before) || Number(m.costs) || m.fresh?.n || m.ended?.n
    || (m.fees?.windows || []).some(w => Number(w.charged) || Number(w.fees))
    || n.first_change?.of || n.trial_to_paid?.of || n.cancellations?.of || n.cancellations?.n || n.per_customer?.accounts);
}

/** "+$9.98", with how many of the sites' money is not known ("money not known" when none of it is). */
const movedBy = (part, sign) => (part.not_known && part.not_known >= part.n ? 'money not known'
  : `${signed(sign * part.money)}${part.not_known ? `, money of ${plural(part.not_known, 'site', 'sites')} not known` : ''}`);

/** Why Stripe's fees are not known, in a few words, from the kept copy's state. */
const FEES_WHY = {
  refused: "Stripe refused: its key needs permission to read the balance",
  not_read_yet: 'not read from Stripe yet',
  too_many: 'too many payments to read at once',
};

/**
 * The lines of the money part: money a month and what moved it, the fixed
 * costs, what was charged in the last 30 days and what is left after Stripe's
 * fees (left out where nobody can pay), then the four numbers of the last 30
 * days (left out when they could not be counted).
 */
export function moneyLines(m) {
  const n = m.numbers;
  const out = ['Money:'];
  out.push(`- Money a month: ${usd(m.now)} now, ${m.before === null || m.before === undefined ? `not known seven days ago (${m.before_own ? 'what your own sites added that day was not kept yet' : 'no daily totals for that day'})` : `${usd(m.before)} seven days ago`}`);
  if (m.fresh && m.ended) {
    const moved = [`${m.fresh.n} new${m.fresh.n ? ` (${movedBy(m.fresh, 1)})` : ''}`, `${m.ended.n} cancelled${m.ended.n ? ` (${movedBy(m.ended, -1)})` : ''}`];
    if (m.other !== null && m.other !== undefined && Math.abs(m.other) >= 0.01) moved.push(`plan changes and other ${signed(m.other)}`);
    out.push(`- What moved it: ${moved.join(', ')}`);
  } else out.push(`- What moved it: not known (${m.record === 'not_read' ? 'the activity record could not be read' : 'the activity record is off'})`);
  out.push(m.costs === null || m.costs === undefined ? '- Fixed costs: not known (they could not be read)' : `- Fixed costs: ${usd(m.costs)} a month, so ${usd(m.after_costs)} a month after costs`);
  if (m.fees) {
    const w = m.fees.state === 'ok' ? (m.fees.windows || []).find(x => x.key === 'last30') : null;
    out.push(w ? `- Charged in the last 30 days: ${usd(w.charged)}, Stripe's fees ${usd(w.fees)}, so ${usd(w.net)} after Stripe's fees`
      : `- Stripe's fees: not known (${FEES_WHY[m.fees.state] || 'Stripe could not be read'})`);
  }
  if (!n) return out;
  out.push('In the last 30 days:');
  out.push(n.first_change?.within_days
    ? `- Of those whose first ${n.first_change.within_days} days ended, published a first change in them: ${outOf(n.first_change)}`
    : `- Of those who signed up, published a first change: ${outOf(n.first_change)}`);
  out.push(`- Of sites whose free days ended, paid: ${outOf(n.trial_to_paid)}`);
  out.push(`- Of subscriptions paying at some point, cancelled: ${outOf(n.cancellations)}`);
  const pc = n.per_customer || {};
  const unknown = pc.not_known ? `; money of ${plural(pc.not_known, 'site', 'sites')} not known` : '';
  out.push(`- Money a month per paying customer: ${pc.each === null || pc.each === undefined ? (pc.accounts === 0 ? `nobody paying${unknown}` : 'not known') : `${usd(pc.each)} (${plural(pc.accounts, 'customer', 'customers')}${unknown})`}`);
  return out;
}

/** The person an account is, as the admin page names them. */
async function whoIs(env, accountId) {
  let a = null;
  try { a = await env.kiln_cloud.prepare('SELECT github_login, name, email FROM accounts WHERE id = ?').bind(String(accountId)).first(); }
  catch { try { a = await env.kiln_cloud.prepare('SELECT github_login, email FROM accounts WHERE id = ?').bind(String(accountId)).first(); } catch { a = null; } }
  return a ? (a.github_login ? `@${a.github_login}` : a.name || a.email || 'no name') : null;
}

/**
 * What a person asked or answered from the dashboard (asks.js), and what they
 * told Stripe when cancelling. Each goes to the operator only, once for its
 * happening. What the person wrote is in the body as plain text.
 *
 * Why they stopped, answered on the dashboard after a site's free days ran
 * out: once for that end of the days (`end`, ms), however often they answer.
 */
export async function alertSaidWhy(env, site, { end, label, note = null } = {}) {
  if (!ownerAlertsOn(env) || !site?.id) return false;
  try {
    const p = await about(env, site.id);
    if (!p) return false;
    return await once(env, 'said_why', [site.id, Number(end) > 0 ? Math.floor(Number(end)) : 'no-day'], `Kiln: ${p.who} said why they stopped (${label})`, [
      `${p.who} was asked on the dashboard what stopped them when the free days of ${p.label} ran out. They answered: ${label}.`,
      ...(note ? [`They wrote: ${note}`] : []),
      '',
      `The answer is on their card. Write back while it is fresh: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('said_why', e); return false; }
}

/** Seven more free days asked for from the dashboard: once for that end of the days. No days were given. */
export async function alertWantsDays(env, site, { end, given = false } = {}) {
  if (!ownerAlertsOn(env) || !site?.id) return false;
  try {
    const p = await about(env, site.id);
    if (!p) return false;
    const ids = [site.id, Number(end) > 0 ? Math.floor(Number(end)) : 'no-day'];
    // The first ask for a site, while the automatic notes are on: Kiln gave the days and told them (auto-notes.js autoMoreDays).
    if (given) return await once(env, 'wants_days', ids, `Kiln: ${p.who} was given 7 more days for ${p.label}`, [
      `${p.who} asked from the dashboard for 7 more free days for ${p.label}. It was the first ask for this site, so Kiln gave the days at once and wrote to them.`,
      '',
      `Their card: ${adminPage(env)}`,
    ]);
    return await once(env, 'wants_days', ids, `Kiln: ${p.who} asked for 7 more days for ${p.label}`, [
      `${p.who} asked from the dashboard for 7 more free days for ${p.label}. Nothing was added: the days are yours to give.`,
      '',
      `Give them with "7 more days" on the list, or write to them: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('wants_days', e); return false; }
}

/** Somebody sent their site's address and asked to have it set up: once for that ask (`line`, the number of its log line). Nothing was copied. */
export async function alertWantsSetup(env, accountId, { line, address, why = null } = {}) {
  if (!ownerAlertsOn(env) || !accountId || !line) return false;
  try {
    const who = await whoIs(env, accountId);
    if (!who) return false;
    // `why`: the ask was to copy the site in by itself (SET_UP_AUTOMATIC) and could not, for this reason (asks.js setUpWhy).
    return await once(env, 'wants_setup', [accountId, line], `Kiln: ${who} asked to be set up (${address})${why ? ' and it did not copy by itself' : ''}`, [
      why ? `${who} sent ${address} from the dashboard and asked to have it set up. It did not copy by itself: ${why}. They were told so, and that you will write to them.`
        : `${who} sent ${address} from the dashboard and asked to have it set up. Nothing was copied and no site was made.`,
      '',
      `Copy it in for them, or write to them: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('wants_setup', e); return false; }
}

/**
 * What they told Stripe on its cancel page, when it came after the "is
 * cancelling" alert had gone (alertCancelling carries it when it comes with
 * the cancel, and writes this same mark): once for the subscription.
 */
export async function alertSaidWhyCancelled(env, site, { subId, label, note = null } = {}) {
  if (!ownerAlertsOn(env) || !site?.id || !subId) return false;
  try {
    const p = await about(env, site.id);
    if (!p) return false;
    return await once(env, 'said_why', [site.id, subId], `Kiln: ${p.who} said why they cancelled (${label})`, [
      `${p.who} told Stripe why they are cancelling ${p.label}: ${label}.`,
      ...(note ? [`They wrote: ${note}`] : []),
      '',
      `Their answer is on their card: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('said_why', e); return false; }
}

/**
 * A sign-in email could not be sent (index.js, the email sign-in): told once
 * for that hour of the clock, however many fail in it, since anyone can ask for
 * one. `where` is the dashboard or the site's address, never whose email it
 * was. Never throws.
 */
export async function alertSignInMail(env, { where = 'the Kiln dashboard', now = Date.now() } = {}) {
  try {
    return await once(env, 'signin_mail', [Math.floor(now / 3600e3)], 'Kiln: a sign-in email could not be sent', [
      `Someone asked for a sign-in link for ${where} and the email could not be sent. They cannot sign in by email until sending works again.`,
      'You are told this once an hour, however many fail.',
      '',
      "The usual cause is that the day's emails at Cloudflare are used up: look at Email Sending in the Cloudflare dashboard. The count of emails that failed is email_not_sent in GET /admin/cloud/problems.",
      adminPage(env),
    ]);
  } catch (e) { notSent('signin_mail', e); return false; }
}

/**
 * As many sign-in emails went to addresses with no account yet as the whole service sends in an hour or a day
 * (index.js, NEW_ADDRESSES_AN_HOUR), and one was not sent: told once for that hour of the clock. Never throws.
 */
export async function alertNewAddresses(env, { anHour, aDay, now = Date.now() } = {}) {
  try {
    return await once(env, 'new_addresses', [Math.floor(now / 3600e3)], 'Kiln: many new people are asking for sign-in emails', [
      `Kiln sends at most ${anHour} sign-in emails an hour, and ${aDay} a day, to addresses that have no account yet. That number was reached, so one was not sent. The person was shown the Google and GitHub buttons instead.`,
      'People who already have an account still get their emails.',
      '',
      `If these are real sign-ups, good: the numbers can be raised. If not, somebody is typing in made-up addresses: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('new_addresses', e); return false; }
}

/**
 * The whole service has started as many new sites this hour as it may
 * (keeps.js, STARTS_AN_HOUR), and a customer was turned away (cloud.js
 * tellIfFull): told once for that hour of the clock. Never throws.
 */
export async function alertStartsLimit(env, { most, now = Date.now() } = {}) {
  const hour = Math.floor(now / 3600e3);
  try {
    return await once(env, 'starts_limit', [hour], `Kiln: new sites hit the limit of ${most} an hour`, [
      `${most} new sites were started or copied in within the hour, the most the whole service allows, and someone who tried after that was turned away.`,
      `They were asked to try again in an hour. New sites can be started again after ${whenWords((hour + 1) * 3600e3, env)}. You are told this once each hour.`,
      '',
      `See who signed up today, and write to anyone who has no site yet: ${adminPage(env)}`,
    ]);
  } catch (e) { notSent('starts_limit', e); return false; }
}

/** The automatic notes (auto-notes.js): a cap that held notes back, or a note given up, told once for `ids`. Never throws. */
export async function alertAutoNotes(env, what, ids, subject, lines) {
  try { return await once(env, `auto_${what}`, ids, subject, lines); } catch (e) { notSent(`auto_${what}`, e); return false; }
}

/**
 * A person answered by mail (replies-in.js): once for that message (`id`, the
 * digest of its Message-ID), with their new words and what Kiln did about a
 * request for more time. The message itself is already in the operator's inbox.
 */
export async function alertReplied(env, accountId, { id, words, days = null } = {}) {
  if (!ownerAlertsOn(env) || !accountId || !id) return false;
  try {
    const who = await whoIs(env, accountId);
    if (!who) return false;
    const lines = [`${who} replied:`, '', ...String(words || '').split('\n'), ''];
    if (days?.given) lines.push('They asked for more time. It was the first ask for this site, so Kiln gave 7 more free days at once and wrote to them.', '');
    else if (days) lines.push('They asked for more time. Nothing was added (not the first ask, or no site Kiln could give days to): the days are yours to give.', '');
    lines.push(`Their mail is in your inbox as it came. Answer them, or see their card: ${adminPage(env)}`);
    return await once(env, 'replied', [id], `Kiln: ${who} replied`, lines);
  } catch (e) { notSent('replied', e); return false; }
}

/**
 * The box on kilncms.com (prospects.js) used up the emails the whole service
 * may send in an hour or a day: told once for that window (`until`, when it
 * ends), with how many asks were waiting when this was written, and how many
 * may. Never throws.
 */
export async function alertProspectsLimit(env, { which = 'hour', most, until, waiting = 1, mostWaiting } = {}) {
  const span = which === 'day' ? 'day' : 'hour';
  const per = span === 'day' ? 'a day' : 'an hour';
  try {
    return await once(env, 'prospects_limit', [span, Number(until) || 0], `Kiln: the "Email me" box hit its limit of ${most} emails ${per}`, [
      `The "Email me how Kiln works" box on kilncms.com has used up its ${most} emails ${per}, the limit for the whole service.`,
      `${plural(waiting, 'ask is', 'asks are')} waiting so far. Each is kept and gets its email by itself when there is room, the oldest first. Up to ${mostWaiting} wait; past that the box says it is full and to write to hello@kilncms.com.`,
      `It sends again after ${whenWords(until, env)}. You are told this once each ${span}; the asks that wait are marked "waiting" in GET /admin/cloud/prospects.`,
      '',
      'If these are not real people asking, turn the box off: PROSPECTS = "off" in production, then release.',
      adminPage(env),
    ]);
  } catch (e) { notSent('prospects_limit', e); return false; }
}

/**
 * The service's links to confirm extra form addresses hit their hourly limit
 * (forms.js, RECIPIENT_ASKS_PER_HOUR): told once for that hour (`until`, when
 * it ends), with the accounts that sent the most such links today (`top`,
 * ids and counts only). One account may send `perAccount` a day, so it takes
 * several accounts to reach the hour's limit. Never throws.
 */
export async function alertRecipientLimit(env, { most, until, top = [], perAccount = 0 } = {}) {
  try {
    return await once(env, 'forms_confirm_limit', [Number(until) || 0], `Kiln: form address links hit the limit of ${most} an hour`, [
      `Owners adding addresses to their forms have used the ${most} confirming emails an hour the whole service allows.`,
      'Owners who try now are told to try again in an hour; nothing was sent to those addresses.',
      `Links can be sent again after ${whenWords(until, env)}. You are told this once each hour.`,
      '',
      ...(top.length ? [`The accounts that sent the most of these links today: ${top.map(t => `${t.account} (${t.n})`).join(', ')}.`] : []),
      `${perAccount ? `One account can send ${perAccount} a day, so it takes several accounts to reach this. ` : ''}If a few accounts are behind it, look at them; if many are, set FORMS_RECIPIENTS = "off" in production and release.`,
      adminPage(env),
    ]);
  } catch (e) { notSent('forms_confirm_limit', e); return false; }
}

/**
 * Form entries found the emails the whole service may send for them in an
 * hour used up (forms.js, MAILS_PER_HOUR): told once for that hour (`until`,
 * when it ends), with how many entries were kept but not emailed when this
 * was written. Never throws.
 */
export async function alertFormsLimit(env, { most, until, refused = 1 } = {}) {
  try {
    return await once(env, 'forms_mail_limit', [Number(until) || 0], `Kiln: form entries hit the limit of ${most} emails an hour`, [
      `Entries sent through Kiln forms on customers' sites have used the ${most} emails an hour the whole service allows.`,
      `${plural(refused, 'entry was', 'entries were')} kept but not emailed so far. Each is kept for its site's owner, marked not emailed (not_emailed = 'service_hour' in form_entries).`,
      `Entries are emailed again after ${whenWords(until, env)}. You are told this once each hour.`,
      '',
      'If one site is being flooded, switch that form off; if many are, set FORMS = "off" in production and release.',
      adminPage(env),
    ]);
  } catch (e) { notSent('forms_mail_limit', e); return false; }
}
