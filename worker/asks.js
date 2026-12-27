/**
 * What a customer asks or answers from the dashboard, and what they told
 * Stripe on its cancel page.
 *
 *   POST /cloud/sites/stopped     { site, reason, note? }   why they stopped, for a site whose free days ran out
 *   POST /cloud/sites/more-days   { site }                  asks the operator for 7 more free days
 *   POST /cloud/account/set-up    { address, mine: true }   asks the operator to set their site up, or, with
 *                                                           SET_UP_AUTOMATIC on, starts the copy at once
 *
 * None of the three changes a site, gives a day, starts a copy or writes to
 * the person. Each keeps what was said on the person's card and in their log
 * (customer-card.js), one line of the activity record (words only, never
 * what someone wrote), and tells the operator once (owner-alerts.js). The two
 * asks then show on the operator's list (needs.js) until the operator acts.
 *
 * Each answers { ok: true, recorded: false, reason: 'off' } while its piece
 * is off (engage.js) and reads and writes nothing then.
 *
 * `cancelWhy` reads `cancellation_details` of a subscription from a notice
 * Stripe signed (the caller checked that), from whichever notice carries it,
 * and keeps it once for that subscription. It never throws.
 */
import { leavingQuestionsOn, setUpForMeOn, setUpAutomaticOn, OFF, NOT_READY, notReady } from './engage.js';
import { cardOn, addLine, addLineUnless, chars, saidWhy, unsayWhy, cardFieldsOf, LEFT_REASONS, LEFT_NOTE_MAX, SETUP_VIA } from './customer-card.js';
import { noteActivity } from './activity.js';
import { cleanAddress, ownAddresses, bringSentence, copiesForAccount, copyTrouble } from './bring.js';
import { alertSaidWhy, alertWantsDays, alertWantsSetup } from './owner-alerts.js';
import { take } from './gates.js';

const DAY = 86400 * 1000;
/** The six answers the dashboard offers to "What stopped you?". */
export const STOPPED_REASONS = Object.freeze(['too_hard_to_set_up', 'missing_feature', 'price', 'got_what_i_needed', 'not_now', 'other']);
export const STOPPED_ASK_DAYS = 90;     // the question is asked for this long after the free days ran out
export const ASKS_A_DAY = 10;           // answers, and asks for more days, an account can send in a day
export const SETUP_A_DAY = 3;           // asks to be set up an account can send in a day
export const SETUP_AGAIN_DAYS = 30;     // the same address asked again within this many days is not a second ask
const LIST_DAYS = 120;                  // how far back the operator's list looks for an ask for more days
const MARK_DAYS = 400;

/** What Stripe's cancel page sends as `feedback`: Kiln's reason, and the words the customer read there. */
export const STRIPE_REASONS = Object.freeze({
  too_expensive: Object.freeze(['price', 'It\'s too expensive']),
  missing_features: Object.freeze(['missing_feature', 'I need more features']),
  switched_service: Object.freeze(['chose_other', 'I found an alternative']),
  unused: Object.freeze(['got_what_i_needed', 'I no longer need it']),
  too_complex: Object.freeze(['too_hard_to_set_up', 'It was too complex to use']),
  low_quality: Object.freeze(['something_broke', 'Quality was lacking']),
  customer_service: Object.freeze(['other', 'Customer service was lacking']),
  other: Object.freeze(['other', 'Other reason']),
});

const LABEL = Object.fromEntries(LEFT_REASONS.map(r => [r.code, r.label]));
const objectOf = (body) => (body && typeof body === 'object' && !Array.isArray(body) ? body : {});
/** What a person typed, as one line of text: trimmed, with every line break and control character made one space. */
const oneLine = (v) => String(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
const cutTo = (s, max) => (chars(s) > max ? Array.from(s).slice(0, max).join('') : s);
const answer = (body) => ({ status: 200, body });
const refuse = (status, code, error) => ({ status, body: { error, code } });
const NO_SITE = () => refuse(404, 'no_such_site', bringSentence('no_such_site'));
const NOT_ENDED = () => refuse(409, 'not_ended', 'This site\'s free days have not ended.');
const OFTEN = () => refuse(429, 'asked_often', 'That was sent many times today. Try again tomorrow.');
const NOT_NOW = () => refuse(503, 'try_again', 'That could not be saved just now. Try again in a minute.');

function failed(what, e) {
  try { console.warn(JSON.stringify({ evt: 'ask_failed', what, detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ }
}
/** What a route answers when its work threw: "not ready" for a database migration 0029 or the card's tables have not reached, else "try again". */
const fell = (what, e) => { if (notReady(e)) return answer(NOT_READY); failed(what, e); return NOT_NOW(); };

async function ownSite(env, account, id) {
  if (typeof id !== 'string' || !id || id.length > 120) return null;
  return env.kiln_cloud.prepare('SELECT * FROM sites WHERE id = ? AND account_id = ?').bind(id, account).first();
}

/**
 * True when the account has sent `most` of this kind today already; else
 * counts this one. One statement checks and counts (gates.js), so a burst
 * cannot get past the count. A database that cannot count throws, and the
 * route then records nothing.
 */
async function often(env, kind, account, most, now) {
  return !(await take(env.kiln_cloud, `asks:${kind}:${account}:${new Date(now).toISOString().slice(0, 10)}`, { most, until: now + 2 * DAY, now }));
}

/** A `left_reason` line's text is "code" or "code: their note". */
function said(text) {
  const t = String(text || '');
  const i = t.indexOf(': ');
  const code = i < 0 ? t : t.slice(0, i);
  return { reason: STOPPED_REASONS.includes(code) ? code : null, note: i < 0 ? null : t.slice(i + 2) || null };
}

/** The person's own answer for this end of the site's free days, or null. */
const answered = (env, account, site, since) => env.kiln_cloud.prepare(
  'SELECT id, at, text FROM customer_log WHERE account_id = ? AND site_id = ? AND kind = \'left_reason\' AND "by" = \'person\' AND via = \'screen\' AND at >= ? ORDER BY at DESC, id DESC LIMIT 1',
).bind(account, site, since).first();
/** Their ask for more days since this end of the site's free days, or null. */
const askedDays = (env, account, site, since) => env.kiln_cloud.prepare(
  'SELECT id, at FROM customer_log WHERE account_id = ? AND site_id = ? AND kind = \'wants_days\' AND at >= ? ORDER BY at DESC, id DESC LIMIT 1',
).bind(account, site, since).first();

/**
 * POST /cloud/sites/stopped. `endedAt(site)` is when the site's free days ran
 * out with nobody ever subscribing for it (ms), or null. A second answer for
 * the same end (a tap, then the note) rewrites the card and the same line.
 */
export async function saidStopped(env, accountId, body, { endedAt, now = Date.now() } = {}) {
  if (!leavingQuestionsOn(env)) return answer(OFF);
  try {
    const b = objectOf(body);
    const site = await ownSite(env, accountId, b.site);
    if (!site) return NO_SITE();
    const ended = Number(endedAt(site)) || 0;
    if (!ended || ended > now) return NOT_ENDED();
    // The question is asked for 90 days after the end (stoppedFor). An answer that comes later is not taken: it
    // would rewrite the card long after anybody asked, and the operator is told of an end's answer only once.
    if (now - ended > STOPPED_ASK_DAYS * DAY) return refuse(409, 'not_asked', 'This question is no longer open for this site.');
    let note;
    if (b.note !== undefined && b.note !== null) {
      if (typeof b.note !== 'string') return refuse(400, 'not_text', 'The note has to be text.');
      note = oneLine(b.note) || null;
      if (note && chars(note) > LEFT_NOTE_MAX) return refuse(400, 'too_long', `The note can be at most ${LEFT_NOTE_MAX} characters.`);
    }
    const before = await answered(env, accountId, site.id, ended);
    const was = before ? said(before.text) : { reason: null, note: null };
    // A note with no answer tapped goes with the answer already given, else as "other".
    const reason = b.reason === undefined || b.reason === null || b.reason === '' ? (was.reason || (note ? 'other' : null)) : b.reason;
    if (typeof reason !== 'string' || !STOPPED_REASONS.includes(reason)) return refuse(400, 'bad_reason', 'That is not one of the answers on the list.');
    if (note === undefined) note = was.note;   // a second tap keeps the note they sent
    if (await often(env, 'stopped', accountId, ASKS_A_DAY, now)) return OFTEN();
    await saidWhy(env, { account_id: accountId, site_id: site.id, reason, note, via: 'screen', line: before?.id ?? null, since: ended, now });
    if (was.reason !== reason) await noteActivity(env, { account_id: accountId, site_id: site.id, kind: 'said_why', by: 'person', detail: { reason, way: 'screen' } });
    await alertSaidWhy(env, site, { end: ended, label: LABEL[reason] || reason, note });
    return answer({ ok: true, recorded: true });
  } catch (e) { return fell('stopped', e); }
}

/** POST /cloud/sites/more-days. Gives no days: one line for the operator's list, once for each end of the site's free days. */
export async function askedMoreDays(env, accountId, body, { endedAt, now = Date.now(), autoGrant = null } = {}) {
  if (!leavingQuestionsOn(env)) return answer(OFF);
  try {
    const site = await ownSite(env, accountId, objectOf(body).site);
    if (!site) return NO_SITE();
    const ended = Number(endedAt(site)) || 0;
    if (!ended || ended > now) return NOT_ENDED();
    const before = await askedDays(env, accountId, site.id, ended);
    if (before) return answer({ ok: true, recorded: false, reason: 'already', asked_at: before.at });
    if (await often(env, 'days', accountId, ASKS_A_DAY, now)) return OFTEN();
    // The line is written only when this end of the days has none yet, checked and written in one statement, so
    // asks that arrive at the same moment make one line and tell the operator once.
    const line = await addLineUnless(env, { account_id: accountId, site_id: site.id, kind: 'wants_days', by: 'person', at: now },
      'NOT EXISTS (SELECT 1 FROM customer_log WHERE account_id = ? AND site_id = ? AND kind = \'wants_days\' AND at >= ?)', [accountId, site.id, ended]);
    if (!line) return answer({ ok: true, recorded: false, reason: 'already', asked_at: (await askedDays(env, accountId, site.id, ended))?.at ?? now });
    await noteActivity(env, { account_id: accountId, site_id: site.id, kind: 'asked_operator', by: 'person', detail: { step: 'more_days' } });
    // While the automatic notes are on, the first ask for a site is answered at once (auto-notes.js autoMoreDays).
    let auto = null;
    if (autoGrant) { try { auto = await autoGrant(site); } catch (e) { failed('more_days_auto', e); } }
    await alertWantsDays(env, site, { end: ended, given: !!auto?.given });
    return answer({ ok: true, recorded: true, asked_at: line?.at ?? now, ...(auto?.given ? { given: true, trial_ends: auto.trial_ends } : {}) });
  } catch (e) { return fell('more_days', e); }
}

// ─── Set it up for me ─────────────────────────────────────────────────────────

/**
 * What the person reads when "set it up for me" copies by itself
 * (SET_UP_AUTOMATIC): first person plural, and nobody named.
 */
export const SETUP_SAID = Object.freeze({
  started: 'We are copying your site in now. We will email you when it is ready, usually in a few minutes.',
  copying: 'We are already copying this site in for you. We will email you when it is ready, usually in a few minutes.',
  copied: 'This site is already copied in for you. Open it from your list of sites.',
  failed: 'We tried to copy this site in and it did not work. We have passed it on, and we will write to you about setting it up.',
  busy: 'We are already starting a site for you. Give it a minute, then reload this page.',
  passed: 'We have passed your request on, and we will write to you about setting it up.',
  often: 'That was sent many times today. Try again tomorrow.',
});
/** Why the copy did not start, as the person reads it; `SETUP_SAID.passed` follows when the operator was asked. */
const COULD_NOT = Object.freeze({
  not_now: 'You copied this site here in the last 30 days, so we cannot copy it again by ourselves.',
  copied_often: 'This site has been copied here several times in the last 30 days, so we cannot copy it by ourselves.',
  one_unpaid: 'You already have a site here that is not paid for, so we cannot start another one by ourselves.',
  your_limit: 'You have started as many new sites this week as we allow, so we cannot copy this one by ourselves.',
  too_many: 'We have started a lot of new sites in the last hour, so we could not copy yours just now.',
  no_job: 'We made your site, and we could not start copying into it just now.',
});
export const setUpRefusal = (code) => COULD_NOT[code] || 'We could not start copying your site just now.';

/** Why it did not go by itself, as the operator reads it (the alert and the operator's list), by the line's `via`. */
export function setUpWhy(code) {
  const said = {
    not_now: 'this account copied the same site in the last 30 days',
    copied_often: 'the same site was copied 3 times in 30 days by accounts that pay for nothing',
    one_unpaid: 'they already have a site that is not paid for',
    your_limit: 'they have started as many sites this week as an account may',
    too_many: 'the service started as many new sites in the last hour as it may',
    no_job: 'the site was made and its copy job could not be started',
    not_started: 'the copy could not be started', half_made: 'the copy could not be started', not_set_up: 'the copy could not be started', bad_name: 'the copy could not be started',
  }[code];
  if (said) return said;
  return SETUP_VIA.includes(code) ? `the copy failed: ${copyTrouble(code).why}` : null;
}

const setUpKey = (siteId) => `setupcopy:${siteId}`;
const SETUP_MARK_SECONDS = 2 * 86400;   // a copy answers or is given up on in 30 minutes; the mark outlives both
/** The same address asked by the same account in the last 30 days. */
const SAME = 'account_id = ? AND kind = \'wants_setup\' AND text = ? AND at > ?';

/**
 * A copy of this address already on this account from the last 30 days (a site
 * that is still there): { site_id, bring }, or null.
 */
async function copyHeld(env, accountId, address, now) {
  const row = await env.kiln_cloud.prepare('SELECT c.site_id FROM conversions c JOIN sites s ON s.id = c.site_id AND s.account_id = c.account_id WHERE c.account_id = ? AND c.address = ? AND c.created_at > ? ORDER BY c.created_at DESC LIMIT 1')
    .bind(accountId, address, now - SETUP_AGAIN_DAYS * DAY).first();
  if (!row) return null;
  return { site_id: row.site_id, bring: (await copiesForAccount(env, accountId, { now }))[row.site_id] || null };
}

/**
 * POST /cloud/account/set-up. The address is checked as a copy's would be
 * (bring.js), with bring's own sentences; `worker` and `dashboard` are this
 * service's own addresses, which nobody can ask to have set up.
 *
 * SET_UP_AUTOMATIC off: starts no copy and makes no site, one line for the
 * operator's list. Answers { ok, recorded, asked_at, address }.
 *
 * SET_UP_AUTOMATIC on, with `copy` (cloud.js: the person's own copy button,
 * `/cloud/sites/bring`, with that address and the tick, nothing else):
 *   · it started: no line and no alert. The site is marked so that its copy,
 *     if it fails, goes to the operator once (setUpCopyFailed). Answers
 *     { ok: true, started: true, address, message, site, free_days? }, `site`
 *     as the copy button gives it, its `bring` the copy's progress.
 *   · `busy` (a start for this account is under way): refused, 409, no line.
 *   · the account already holds a copy of this address (a second press, or
 *     thirty at once): { ok: true, started: false, reason: 'already', address,
 *     message, site_id, bring }, no line.
 *   · any other refusal: the person reads why at once, and one line goes to
 *     the operator with the reason in its `via`, and one alert that says why.
 *     Answers today's line answer with { started: false, why, message } and,
 *     when the site was made and its job could not start, `site`.
 */
export async function askedSetUp(env, accountId, body, { worker = '', dashboard = '', now = Date.now(), copy = null } = {}) {
  if (!setUpForMeOn(env)) return answer(OFF);
  try {
    const b = objectOf(body);
    if (b.mine !== true) return refuse(400, 'not_mine', bringSentence('not_mine'));
    const at = cleanAddress(b.address, ownAddresses(env, [worker, dashboard]));
    if (!at.ok) return refuse(400, at.code, at.error);
    const db = env.kiln_cloud;
    let why = null, made = null;
    if (setUpAutomaticOn(env) && typeof copy === 'function') {
      const got = await copy(at.address) || {};
      const out = got.out || {};
      if (out.ok) {
        try { await env.KILN.put(setUpKey(out.site.id), JSON.stringify({ account: accountId, address: at.address, at: now }), { expirationTtl: SETUP_MARK_SECONDS }); } catch (e) { failed('set_up_mark', e); }
        return answer({ ok: true, started: true, address: at.address, message: SETUP_SAID.started, site: got.site, ...(got.more || {}) });
      }
      if (out.code === 'busy') return refuse(409, 'busy', SETUP_SAID.busy);
      const held = out.site ? null : await copyHeld(env, accountId, at.address, now);
      if (held) {
        const state = held.bring?.state;
        if (state === 'failed') {
          // The copy was the person's own try, so nobody had been told: the sentence below says it was passed on, and now it is.
          const reason = SETUP_VIA.includes(held.bring?.reason) ? held.bring.reason : 'tool';
          const line = await addLineUnless(env, { account_id: accountId, site_id: held.site_id, kind: 'wants_setup', text: at.address, by: 'person', via: reason, at: now },
            `NOT EXISTS (SELECT 1 FROM customer_log WHERE ${SAME})`, [accountId, at.address, now - SETUP_AGAIN_DAYS * DAY]);
          if (line) {
            await noteActivity(env, { account_id: accountId, kind: 'asked_operator', by: 'person', detail: { step: 'set_up' } });
            await alertWantsSetup(env, accountId, { line: line.id, address: at.address, why: setUpWhy(reason) });
          }
        }
        const message = state === 'done' ? SETUP_SAID.copied : state === 'failed' ? SETUP_SAID.failed : SETUP_SAID.copying;
        return answer({ ok: true, started: false, reason: 'already', address: at.address, message, site_id: held.site_id, bring: held.bring });
      }
      why = SETUP_VIA.includes(out.code) ? out.code : 'not_started';
      made = got.site || null;
    }
    const refused = why ? { started: false, why, message: `${setUpRefusal(why)} ${SETUP_SAID.passed}`, ...(made ? { site: made } : {}) } : {};
    // One statement writes the line only when this address was not sent in the last 30 days and the last day has
    // fewer than three asks. Asks that arrive at the same moment cannot each read a count the others have not
    // written to yet: the database checks and writes for each in turn.
    const same = [accountId, at.address, now - SETUP_AGAIN_DAYS * DAY];
    const line = await addLineUnless(env, { account_id: accountId, kind: 'wants_setup', text: at.address, by: 'person', via: why, at: now },
      `NOT EXISTS (SELECT 1 FROM customer_log WHERE ${SAME}) AND (SELECT COUNT(*) FROM customer_log WHERE account_id = ? AND kind = 'wants_setup' AND at > ?) < ?`,
      [...same, accountId, now - DAY, SETUP_A_DAY]);
    if (!line) {
      const before = await db.prepare(`SELECT id, at FROM customer_log WHERE ${SAME} ORDER BY at DESC, id DESC LIMIT 1`).bind(...same).first();
      if (before) return answer({ ok: true, recorded: false, reason: 'already', asked_at: before.at, ...refused });
      const often = OFTEN();
      return why ? { status: often.status, body: { ...often.body, started: false, why, message: `${setUpRefusal(why)} ${SETUP_SAID.often}` } } : often;
    }
    await noteActivity(env, { account_id: accountId, kind: 'asked_operator', by: 'person', detail: { step: 'set_up' } });
    await alertWantsSetup(env, accountId, { line: line?.id, address: at.address, why: why ? setUpWhy(why) : null });
    return answer({ ok: true, recorded: true, asked_at: line?.at ?? now, address: at.address, ...refused });
  } catch (e) { return fell('set_up', e); }
}

/**
 * A copy has failed (bring.js copyAnswered and sweepCopies, for a try the
 * person started). When "set it up for me" started it by itself, the operator
 * is asked once: one `wants_setup` line with the reason in its `via`, and one
 * alert. The mark is taken first, and the line is written only while this
 * address has none from the last 30 days, so a second failure, the 30-minute
 * sweep and the job's late answer add nothing. True when the line was written.
 * Never throws.
 */
export async function setUpCopyFailed(env, row, reason, { now = Date.now() } = {}) {
  try {
    if (!env?.KILN || !env?.kiln_cloud || !row?.site_id || !row.account_id || !cardOn(env)) return false;
    const key = setUpKey(row.site_id);
    const mark = await env.KILN.get(key);
    if (!mark) return false;
    await env.KILN.delete(key);
    const why = SETUP_VIA.includes(reason) ? reason : 'tool';
    const line = await addLineUnless(env, { account_id: row.account_id, site_id: row.site_id, kind: 'wants_setup', text: row.address, by: 'person', via: why, at: now },
      `NOT EXISTS (SELECT 1 FROM customer_log WHERE ${SAME})`, [row.account_id, row.address, now - SETUP_AGAIN_DAYS * DAY]);
    if (!line) return false;
    await alertWantsSetup(env, row.account_id, { line: line.id, address: row.address, why: setUpWhy(why) });
    return true;
  } catch (e) { failed('set_up_failed', e); return false; }
}

/**
 * `stopped` for each of an account's sites, by site id: { ask, reason,
 * days_asked_at, ended_at }. `ask`: the free days ran out at most 90 days
 * ago, nobody ever subscribed, and the person has not answered for this end.
 * Null while the piece is off or its tables cannot be read (the field is
 * then left off /cloud/me).
 */
export async function stoppedFor(env, accountId, sites, { endedAt, now = Date.now() } = {}) {
  if (!leavingQuestionsOn(env)) return null;
  try {
    const ends = new Map();
    for (const s of sites || []) { const e = Number(endedAt(s)) || 0; if (e && e <= now) ends.set(s.id, e); }
    const lines = ends.size ? (await env.kiln_cloud.prepare(
      'SELECT site_id, kind, at, text FROM customer_log WHERE account_id = ? AND ((kind = \'left_reason\' AND "by" = \'person\' AND via = \'screen\') OR kind = \'wants_days\') ORDER BY at DESC, id DESC LIMIT 400',
    ).bind(accountId).all())?.results || [] : [];
    const out = {};
    for (const s of sites || []) {
      const ended = ends.get(s.id) || null;
      const mine = ended ? lines.filter(l => l.site_id === s.id && Number(l.at) >= ended) : [];
      const reason = said(mine.find(l => l.kind === 'left_reason')?.text).reason;
      const days = mine.find(l => l.kind === 'wants_days');
      out[s.id] = { ask: !!ended && now - ended <= STOPPED_ASK_DAYS * DAY && !reason, reason, days_asked_at: days ? Number(days.at) : null, ended_at: ended };
    }
    return out;
  } catch (e) { if (!notReady(e)) failed('stopped_read', e); return null; }
}

/**
 * `set_up` on /cloud/me: null while the piece is off, else { on, asked_at, address } from the newest ask of the last
 * 30 days. With SET_UP_AUTOMATIC on it also says `automatic: true` (the box copies at once) and `why`: the reason
 * that ask went to the operator instead (a line's `via`), or null.
 */
export async function setUpFor(env, accountId, { now = Date.now() } = {}) {
  if (!setUpForMeOn(env)) return null;
  try {
    const line = await env.kiln_cloud.prepare('SELECT at, text, via FROM customer_log WHERE account_id = ? AND kind = \'wants_setup\' AND at > ? ORDER BY at DESC, id DESC LIMIT 1')
      .bind(accountId, now - SETUP_AGAIN_DAYS * DAY).first();
    const out = { on: true, asked_at: line ? Number(line.at) : null, address: line?.text || null };
    return setUpAutomaticOn(env) ? { ...out, automatic: true, why: line?.via || null } : out;
  } catch (e) { if (!notReady(e)) failed('set_up_read', e); return { on: false, asked_at: null, address: null }; }
}

/**
 * What the operator's list reads of what people asked (needs.js): for each
 * account its newest ask for more days by site (`days`) and its newest ask to
 * be set up (`setup`), and for each site when it was last given free days
 * (`given`). Null while no card is kept or the log cannot be read. An ask
 * stays on the list after its piece is switched off: it was a promise.
 */
export async function asksFacts(env, { now = Date.now() } = {}) {
  if (!cardOn(env)) return null;
  try {
    const db = env.kiln_cloud;
    const rows = (await db.prepare('SELECT account_id, site_id, kind, at, text, via FROM customer_log WHERE kind IN (\'wants_days\', \'wants_setup\') AND at > ? ORDER BY at DESC, id DESC LIMIT 2000')
      .bind(now - LIST_DAYS * DAY).all())?.results || [];
    const gave = (await db.prepare('SELECT site_id, MAX(at) AS at FROM customer_log WHERE kind = \'note\' AND "by" = \'kiln\' AND site_id IS NOT NULL AND text LIKE \'Gave % more free days for %\' GROUP BY site_id').all())?.results || [];
    const days = new Map(), setup = new Map(), given = new Map(gave.map(g => [g.site_id, Number(g.at) || 0]));
    for (const r of rows) {
      if (r.kind === 'wants_setup') { if (!setup.has(r.account_id)) setup.set(r.account_id, { at: Number(r.at), address: r.text || '', why: r.via || null, why_text: r.via ? setUpWhy(r.via) : null }); continue; }
      if (!r.site_id) continue;
      const list = days.get(r.account_id) || [];
      if (!list.some(d => d.site_id === r.site_id)) list.push({ site_id: r.site_id, at: Number(r.at) });
      days.set(r.account_id, list);
    }
    return { days, setup, given };
  } catch (e) { if (!notReady(e)) failed('asks_read', e); return null; }
}

async function shortHash(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text || ''))));
  return Array.from(bytes.slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * What the customer told Stripe on its cancel page, from one notice about a
 * subscription. `ending`: the subscription is set to end or has ended;
 * `resumed`: it runs again. Answers { code, label, note, fresh } when the
 * notice carries an answer (`fresh` when it was not kept before), else null.
 *
 * Kept once for a subscription by the mark `cancelwhy:<site>:<subscription>`,
 * which holds the reason and a hash of the comment: the same answer in a
 * later notice writes nothing, a changed one rewrites the card and adds a
 * line. A subscription that runs again clears the card's reason when it came
 * from this cancel, and the mark. The comment is their words: it goes to the
 * card and its log, never into the activity record. Never throws.
 */
export async function cancelWhy(env, site, sub, { subId, ending = false, resumed = false, now = Date.now() } = {}) {
  try {
    if (!leavingQuestionsOn(env) || !env.KILN || !site?.id || !site.account_id || !subId) return null;
    const key = `cancelwhy:${site.id}:${subId}`;
    if (resumed) {
      const mark = await env.KILN.get(key);
      if (mark) {
        const [code, hash] = String(mark).split(':');
        const card = await cardFieldsOf(env, site.account_id);
        if (card.left_reason === code && (await shortHash(card.left_note)) === hash) await unsayWhy(env, site.account_id, { now });
        await env.KILN.delete(key);
      }
      return null;
    }
    const d = sub?.cancellation_details;
    if (!ending || !d || typeof d !== 'object' || d.reason !== 'cancellation_requested') return null;
    const feedback = typeof d.feedback === 'string' && d.feedback ? d.feedback : null;
    const note = typeof d.comment === 'string' ? cutTo(oneLine(d.comment), LEFT_NOTE_MAX) : '';
    if (!feedback && !note) return null;
    // An unknown word is never kept as it came: it is "other".
    const [code, label] = feedback && Object.prototype.hasOwnProperty.call(STRIPE_REASONS, feedback) ? STRIPE_REASONS[feedback] : ['other', feedback ? 'Other reason' : 'A comment, with no reason picked'];
    const mark = `${code}:${await shortHash(note)}`;
    const out = { code, label, note: note || null };
    if ((await env.KILN.get(key)) === mark) return { ...out, fresh: false };
    await saidWhy(env, { account_id: site.account_id, site_id: site.id, reason: code, note: note || null, via: 'stripe', now });
    await env.KILN.put(key, mark, { expirationTtl: MARK_DAYS * 86400 });
    await noteActivity(env, { account_id: site.account_id, site_id: site.id, kind: 'said_why', by: 'person', detail: { reason: code, way: 'stripe' } });
    return { ...out, fresh: true };
  } catch (e) { failed('cancel_why', e); return null; }
}
