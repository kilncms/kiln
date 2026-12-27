/**
 * The customer card and log: what the operator keeps about a person in order
 * to write to them well (migration 0028). The log (`customer_log`) is one
 * dated line for each note, each time the operator wrote or the person
 * answered, a call, what the person said they came for or left for, and what
 * they asked for (with when the operator told them about it). The
 * card (`customer_card`) is the few facts read first: what they came for, why
 * they left, and the next step with its day. When a person was last in
 * contact is not kept: it is the newest wrote, replied or call line.
 *
 * This file is the only writer of the two tables. Nothing here reads or
 * writes anything unless the service's CUSTOMER_CARD setting is exactly "on"
 * (cloud.js asks cardOn before each route). Nothing here sends anything to
 * anyone. Every text is kept as it was typed and is for showing as text only.
 *
 * What a route answers with is { status, body }: a refusal is 400 with a
 * plain sentence. A table that cannot be read throws, and cloud.js says so.
 *
 *   customerPage   one account's card and its newest lines (GET /admin/cloud/customer)
 *   saveCard       the card's fields set, cleared or left (POST /admin/cloud/customer/card)
 *   addLog         a note, a reply, a call or something they asked for (POST /admin/cloud/customer/log)
 *   removeLine     one line goes; the card stays (POST /admin/cloud/customer/log/remove)
 *   markTold       the person was told about what they asked for, or was not after all (POST /admin/cloud/customer/log/told)
 *   addLine        one line, for the routes here and for a note that was written to the person
 *   sentBefore, wroteFromKilnAfter, dropLine, askedLine, hasAsked, tellAsked, clearNextStep, cardFieldsOf
 *                  what a note from the operator needs (operator-write.js): one press sends once, a line
 *                  whose send failed goes again, and what a person asked for is marked told
 *   noteFreeDays   the line that says the operator gave a site more free days
 *   cardFacts      every card, each account's newest line of each kind and what people asked for, for the overview
 *   withCards      the overview's customers with their cards, the reasons people gave and what they asked for
 *   csvFacts       every card and every line, for the download
 *   customersCsv   the download itself
 */

/** Why a person left, in the order the operator's page lists them. */
export const LEFT_REASONS = Object.freeze([
  { code: 'price', label: 'Price' },
  { code: 'missing_feature', label: 'Missing something they needed' },
  { code: 'too_hard_to_set_up', label: 'Too hard to set up' },
  { code: 'not_now', label: 'Not now' },
  { code: 'chose_other', label: 'Chose something else' },
  { code: 'got_what_i_needed', label: 'Got what they needed' },
  { code: 'no_answer', label: 'No answer' },
  { code: 'something_broke', label: 'Something broke or was confusing' },
  { code: 'other', label: 'Other' },
].map(Object.freeze));
const REASON_CODES = LEFT_REASONS.map(r => r.code);
const REASON_LABEL = Object.fromEntries(LEFT_REASONS.map(r => [r.code, r.label]));

/** The kinds of line. `wants_setup` and `wants_days` are what a person asked the operator for from the dashboard: to have their site set up, and 7 more free days. */
export const LOG_KINDS = Object.freeze(['note', 'wrote', 'replied', 'call', 'came_for', 'left_reason', 'asked', 'wants_setup', 'wants_days']);
/** The kinds POST /admin/cloud/customer/log may add. The others are written by what they record. */
export const ADD_KINDS = Object.freeze(['note', 'replied', 'call', 'asked']);
export const LOG_BY = Object.freeze(['operator', 'person', 'kiln']);
/** A line of one of these is contact with the person. */
export const CONTACT_KINDS = Object.freeze(['wrote', 'replied', 'call']);
/**
 * What `via` may say, by the kind of line. A note the operator wrote went from Kiln or from the operator's
 * own mail. Why a person left was said by the person on the dashboard's screen, or to Stripe on cancelling
 * (a reason the operator filled in has none). A line of any other kind has none.
 */
/**
 * `wants_setup` with a `via`: the ask that was to copy the site in by itself (SET_UP_AUTOMATIC) and could not, and
 * why: a refusal of the start (bring.js, keeps.js) or the reason the copy failed (bring.js copyTrouble).
 */
export const SETUP_VIA = Object.freeze(['not_now', 'copied_often', 'one_unpaid', 'your_limit', 'too_many', 'no_job', 'not_started', 'half_made', 'not_set_up', 'bad_name',
  'unreachable', 'blank', 'nothing', 'tool', 'no_answer']);
export const LOG_VIA = Object.freeze({ wrote: Object.freeze(['kiln', 'mail', 'auto', 'try', 'approved']), replied: Object.freeze(['mail']), left_reason: Object.freeze(['screen', 'stripe']), wants_setup: SETUP_VIA });
export const TEXT_MAX = 2000;
/** A line that says the operator wrote keeps the whole note: its subject (200 at most), a blank line, its text (5,000 at most). */
export const WROTE_MAX = 200 + 2 + 5000;
export const CAME_FOR_MAX = 280;
export const LEFT_NOTE_MAX = 280;
export const NEXT_STEP_MAX = 120;
/** The most lines GET /admin/cloud/customer answers with. */
export const LOG_PAGE_MAX = 200;
/** The most things people asked for that the overview carries, newest first. */
export const ASKED_MAX = 500;
const CARD_FIELDS = ['came_for', 'left_reason', 'left_note', 'next_step', 'next_step_on'];
/**
 * Why an account is left off "Write to these people today": it is the
 * operator's own (`mine`), or another login of a person who stays on the
 * list (`same_person`, with the id of that person's other account in
 * `same_as`). Such an account gets no line, and is in no count of the
 * funnel, the reasons or Insights. It is kept on the card (`off_list`,
 * `same_as`: migration 0029), set and undone by saveCard.
 */
export const OFF_LIST = Object.freeze(['mine', 'same_person']);
const DEFAULT_TIME_ZONE = 'America/New_York';

export const cardOn = (env) => String(env?.CUSTOMER_CARD || '').trim() === 'on' && !!env?.kiln_cloud;
/** The time zone the operator's days are counted in. */
export const operatorTimeZone = (env) => String(env?.OPERATOR_TIMEZONE || '').trim() || DEFAULT_TIME_ZONE;

/** What a route refuses, in a plain sentence to show. 400 unless it says otherwise. */
export class Refusal extends Error {
  constructor(message, code, status = 400) { super(message); this.code = code; this.status = status; }
}
const refused = (e) => ({ status: e.status || 400, body: { error: e.message, code: e.code } });
/** Run a route's work; what it refuses becomes the 400 it answers with. Anything else is thrown on. */
export async function answering(work) {
  try { return { status: 200, body: await work() }; }
  catch (e) { if (e instanceof Refusal) return refused(e); throw e; }
}

export const chars = (s) => Array.from(s).length;
const cut = (s, max) => (chars(s) > max ? Array.from(s).slice(0, max).join('') : s);
const objectOf = (body) => (body && typeof body === 'object' && !Array.isArray(body) ? body : {});
const has = (body, key) => Object.prototype.hasOwnProperty.call(body, key);

/**
 * One field of a request: undefined when it was not sent (it is left as it
 * is), null when it was sent as null or as nothing but spaces (it is
 * cleared), else its text, trimmed.
 */
function field(body, key, max, name) {
  if (!has(body, key) || body[key] === undefined) return undefined;
  const v = body[key];
  if (v === null) return null;
  if (typeof v !== 'string') throw new Refusal(`${name} has to be text.`, 'not_text');
  const text = v.trim();
  if (!text) return null;
  if (chars(text) > max) throw new Refusal(`${name} can be at most ${max.toLocaleString('en-US')} characters.`, 'too_long');
  return text;
}

/** Is this a day, written YYYY-MM-DD? February 30 is not one. */
export function isDay(v) {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1000 && at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d;
}

/** The day a moment falls on in a time zone, YYYY-MM-DD. A zone nobody knows is read as UTC. */
export function dayIn(ms, timeZone = DEFAULT_TIME_ZONE) {
  const parts = (zone) => new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(Number(ms)));
  let p;
  try { p = parts(timeZone || DEFAULT_TIME_ZONE); } catch { p = parts('UTC'); }
  const get = (type) => p.find(x => x.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function reasonOf(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !REASON_CODES.includes(v)) throw new Refusal('That is not one of the reasons on the list.', 'bad_reason');
  return v;
}

async function knownAccount(env, id) {
  const account = typeof id === 'string' && id && id.length <= 120 ? id : null;
  const row = account ? await env.kiln_cloud.prepare('SELECT id FROM accounts WHERE id = ?').bind(account).first() : null;
  if (!row) throw new Refusal('There is no such account.', 'no_such_account');
  return row.id;
}

/** The site a line is about: one of the account's own, or none. */
async function siteOf(env, account, id) {
  if (id === undefined || id === null || id === '') return null;
  const row = typeof id === 'string' && id.length <= 120 ? await env.kiln_cloud.prepare('SELECT id FROM sites WHERE id = ? AND account_id = ?').bind(id, account).first() : null;
  if (!row) throw new Refusal('That site is not one of this account\'s.', 'not_their_site');
  return row.id;
}

const SITE_HOST = (origin) => { try { return new URL(origin).host; } catch { return null; } };
/** What the operator's pages call a site: its name, its repository, or where it answers. */
const siteLabel = (s) => s.name || s.repo || SITE_HOST(s.origin) || s.id;

const LINE_COLUMNS = 'id, at, kind, text, "by", via, site_id, told_at';

/** The number a line is known by, as a request names it: a whole number above zero, or digits in a string. */
export function lineId(v) {
  const id = typeof v === 'number' || (typeof v === 'string' && /^\d{1,15}$/.test(v)) ? Number(v) : NaN;
  if (!Number.isSafeInteger(id) || id <= 0) throw new Refusal('That is not a line of the log.', 'bad_line');
  return id;
}

/**
 * One line of the log. The text is kept as typed, cut to TEXT_MAX (a note
 * the operator wrote: to WROTE_MAX, so the log holds all that was sent). `via` is
 * one of LOG_VIA's for the kind, or nothing. `send_key` is for a line that says
 * the operator wrote to the person: a second line with the same `send_key` is
 * refused by the database. Throws when the line cannot be written.
 */
function lineValues({ account_id, site_id = null, kind, text = null, by, via = null, send_key = null, at = Date.now() } = {}) {
  if (!LOG_KINDS.includes(kind)) throw new Error('not a kind of line');
  if (!LOG_BY.includes(by)) throw new Error('not one of those who write a line');
  if (via && !(LOG_VIA[kind] || []).includes(via)) throw new Error('not a way a line of that kind comes');
  if (typeof account_id !== 'string' || !account_id) throw new Error('a line with no account');
  const kept = text === null || text === undefined || text === '' ? null : cut(String(text), kind === 'wrote' ? WROTE_MAX : TEXT_MAX);
  return [account_id, site_id || null, Number(at) || Date.now(), kind, kept, by, via || null, send_key || null];
}
export async function addLine(env, line) {
  return env.kiln_cloud.prepare(`INSERT INTO customer_log (account_id, site_id, at, kind, text, "by", via, send_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${LINE_COLUMNS}`)
    .bind(...lineValues(line)).first();
}

/**
 * A line that is written only while `unless` holds, checked and written in
 * one statement, so requests that arrive at the same moment write one line
 * between them and not one each. `unless` is a condition over the log as it
 * is ("NOT EXISTS (SELECT 1 FROM customer_log WHERE ...)"): words fixed in
 * the code that calls this, with `values` for its question marks. Answers the
 * line, or null when the condition did not hold and nothing was written.
 */
export async function addLineUnless(env, line, unless, values = []) {
  return env.kiln_cloud.prepare(`INSERT INTO customer_log (account_id, site_id, at, kind, text, "by", via, send_key) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${unless} RETURNING ${LINE_COLUMNS}`)
    .bind(...lineValues(line), ...values).first();
}

const NO_CARD = Object.freeze({ came_for: null, left_reason: null, left_note: null, next_step: null, next_step_on: null });
const fieldsOf = (row) => Object.fromEntries(CARD_FIELDS.map(k => [k, row?.[k] ?? null]));

/** `off_list` and `same_as` of a card's row: there only for an account that is left off the list. */
const offOf = (row) => (OFF_LIST.includes(row?.off_list) ? { off_list: row.off_list, ...(row.off_list === 'same_person' ? { same_as: row.same_as ?? null } : {}) } : {});

/**
 * Cards as the table holds them. The two columns of "leave off my list" came
 * with migration 0029: a database it has not reached is read without them,
 * and nobody is left off. Throws when the table cannot be read at all.
 */
async function cardRows(env, where = '', binds = []) {
  const ask = async (columns) => {
    const st = env.kiln_cloud.prepare(`SELECT account_id, ${columns.join(', ')}, updated_at FROM customer_card${where}`);
    return (await (binds.length ? st.bind(...binds) : st).all())?.results || [];
  };
  try { return await ask([...CARD_FIELDS, 'off_list', 'same_as']); } catch { return ask(CARD_FIELDS); }
}

async function cardRow(env, account) {
  const row = (await cardRows(env, ' WHERE account_id = ?', [account]))[0] || null;
  return { ...fieldsOf(row), ...offOf(row) };
}
/** The card's fields for one account, each null when it has none. */
export const cardFieldsOf = cardRow;

/** The next step on a person's card and its day are done with: both are cleared, the rest of the card stays. */
export async function clearNextStep(env, account, now = Date.now()) {
  await env.kiln_cloud.prepare('UPDATE customer_card SET next_step = NULL, next_step_on = NULL, updated_at = ? WHERE account_id = ?').bind(now, account).run();
}

/** The line a note was logged under, by the compose dialog's id, or null: one press sends once. */
export async function sentBefore(env, sendKey) {
  return (await env.kiln_cloud.prepare('SELECT id FROM customer_log WHERE send_key = ? LIMIT 1').bind(sendKey).first()) || null;
}

/**
 * A line that says the operator wrote to this account from Kiln after `since`, or null. `before`: only
 * lines written ahead of that line, so of two notes sent in the same moment the first one stands.
 */
export async function wroteFromKilnAfter(env, account, since, { before = null } = {}) {
  const sql = `SELECT id FROM customer_log WHERE account_id = ? AND kind = 'wrote' AND via = 'kiln' AND at > ?${before ? ' AND id < ?' : ''} LIMIT 1`;
  return (await env.kiln_cloud.prepare(sql).bind(account, Number(since), ...(before ? [before] : [])).first()) || null;
}

/** One line goes, by its number: the line of a note that could not be sent after all. */
export async function dropLine(env, id) {
  await env.kiln_cloud.prepare('DELETE FROM customer_log WHERE id = ?').bind(id).run();
}

/** Something this account asked for, by its number, or null: another account's line is not this account's. */
export async function askedLine(env, account, id) {
  return (await env.kiln_cloud.prepare(`SELECT ${LINE_COLUMNS} FROM customer_log WHERE id = ? AND account_id = ? AND kind = 'asked'`).bind(id, account).first()) || null;
}

/** Has this account asked for anything? */
export async function hasAsked(env, account) {
  return !!(await env.kiln_cloud.prepare('SELECT id FROM customer_log WHERE account_id = ? AND kind = \'asked\' LIMIT 1').bind(account).first());
}

/**
 * The person was told about something they asked for: its line says when. Only a line of this account's
 * is marked; told before, the first time stays. Answers the line, or null when it is not theirs.
 */
export async function tellAsked(env, account, id, now = Date.now()) {
  const line = await askedLine(env, account, id);
  if (!line) return null;
  const told_at = Number(line.told_at) || now;
  await env.kiln_cloud.prepare('UPDATE customer_log SET told_at = ? WHERE id = ? AND account_id = ? AND kind = \'asked\'').bind(told_at, id, account).run();
  return { ...line, told_at };
}

/** An account as the admin page names it (buildCustomers in cloud.js), or null when there is none. */
async function whoOf(env, account) {
  const db = env.kiln_cloud;
  let a = null;
  // `name` came to accounts with a later migration: a database it has not reached is read without it.
  try { a = await db.prepare('SELECT github_login, name, email FROM accounts WHERE id = ?').bind(String(account)).first(); }
  catch { try { a = await db.prepare('SELECT github_login, email FROM accounts WHERE id = ?').bind(String(account)).first(); } catch { a = null; } }
  return a ? (a.github_login ? `@${a.github_login}` : a.name || a.email || 'no name') : null;
}

/** The accounts left off the list as the same person as this one: [{ account_id, who }]. */
async function signsInAlso(env, account) {
  let rows = [];
  try { rows = (await env.kiln_cloud.prepare('SELECT account_id FROM customer_card WHERE off_list = \'same_person\' AND same_as = ? ORDER BY account_id').bind(account).all())?.results || []; }
  catch { rows = []; }   // a database migration 0029 has not reached: nobody is left off
  const out = [];
  for (const r of rows) { const who = await whoOf(env, r.account_id); if (who) out.push({ account_id: r.account_id, who }); }
  return out;
}

/**
 * `off_list` as a request asks for it: undefined when it was not sent (it is
 * left as it is), null to put the account back on the list, else
 * { reason, same_as }. `same_person` names the person's other account, which
 * has to be another account that is itself on the list.
 */
async function offListOf(env, b, account) {
  const other = has(b, 'same_as') && b.same_as !== undefined && b.same_as !== null && b.same_as !== '' ? b.same_as : null;
  if (!has(b, 'off_list') || b.off_list === undefined) {
    if (other !== null) throw new Refusal('Say why this account is left off the list: the other account goes with "same_person".', 'no_reason');
    return undefined;
  }
  if (b.off_list === null || b.off_list === '') {
    if (other !== null) throw new Refusal('Only an account left off as the same person names another account.', 'not_same_person');
    return null;
  }
  if (typeof b.off_list !== 'string' || !OFF_LIST.includes(b.off_list)) throw new Refusal('An account is left off the list as "mine" or as "same_person".', 'bad_off_list');
  if (b.off_list === 'mine') {
    if (other !== null) throw new Refusal('Only an account left off as the same person names another account.', 'not_same_person');
    return { reason: 'mine', same_as: null };
  }
  if (typeof other !== 'string' || other.length > 120) throw new Refusal('Say which other account this person signs in with.', 'no_other_account');
  if (other === account) throw new Refusal('That is this same account. Pick the person\'s other account.', 'same_account');
  if (!(await env.kiln_cloud.prepare('SELECT id FROM accounts WHERE id = ?').bind(other).first())) throw new Refusal('There is no such other account.', 'no_other_account');
  if ((await cardRow(env, other)).off_list) throw new Refusal('That account is itself left off the list. Pick the account this person stays on the list with.', 'other_off_list');
  return { reason: 'same_person', same_as: other };
}

/** Leave an account off the list, or put it back (`off` null). The rest of the card stays. */
async function setOffList(env, account, off, now) {
  try {
    await env.kiln_cloud.prepare(`INSERT INTO customer_card (account_id, off_list, same_as, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET off_list = excluded.off_list, same_as = excluded.same_as, updated_at = excluded.updated_at`)
      .bind(account, off ? off.reason : null, off ? off.same_as : null, now).run();
  } catch {
    // The two columns came with migration 0029.
    throw new Refusal('Leaving an account off the list needs a change to the database that this service has not had yet.', 'off_list_not_available', 503);
  }
}

/**
 * The card as the customer's page reads it: its fields, the last contact and
 * whether the operator ever wrote. For an account left off the list,
 * `off_list` says why, and with `same_person`, `same_as` and `same_as_who`
 * say which account the person stays on the list with. That other account's
 * card has `also_signs_in_as`: [{ account_id, who }].
 */
async function cardOf(env, account) {
  const db = env.kiln_cloud;
  const marks = CONTACT_KINDS.map(() => '?').join(', ');
  const last = await db.prepare(`SELECT at, kind, via FROM customer_log WHERE account_id = ? AND kind IN (${marks}) ORDER BY at DESC, id DESC LIMIT 1`).bind(account, ...CONTACT_KINDS).first();
  const wrote = await db.prepare('SELECT id FROM customer_log WHERE account_id = ? AND kind = \'wrote\' LIMIT 1').bind(account).first();
  const card = await cardRow(env, account);
  const others = await signsInAlso(env, account);
  return {
    ...card, ...(card.same_as ? { same_as_who: await whoOf(env, card.same_as) } : {}), ...(others.length ? { also_signs_in_as: others } : {}),
    last_contact: last ? { at: last.at, kind: last.kind, via: last.via ?? null } : null, written: !!wrote,
  };
}

/**
 * The card's fields as asked (`set`: undefined leaves a field, null clears
 * it). What the person came for, and why they left, each get a line of the
 * log when they change, so the log says when it was learnt and from whom.
 */
async function applyCard(env, account, set, { by, now, site_id = null }) {
  const before = await cardRow(env, account);
  const after = { ...before };
  let asked = false;
  for (const k of CARD_FIELDS) if (set[k] !== undefined) { after[k] = set[k]; asked = true; }
  if (asked) {
    // Only the fields that were sent: a reason the person gives in the same moment is not written over with what was read before it.
    const fields = CARD_FIELDS.filter(k => set[k] !== undefined);
    await env.kiln_cloud.prepare(`INSERT INTO customer_card (account_id, ${fields.join(', ')}, updated_at) VALUES (${fields.map(() => '?').join(', ')}, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET ${fields.map(k => `${k} = excluded.${k}`).join(', ')}, updated_at = excluded.updated_at`)
      .bind(account, ...fields.map(k => after[k]), now).run();
    if (after.came_for && after.came_for !== before.came_for) await addLine(env, { account_id: account, site_id, kind: 'came_for', text: after.came_for, by, at: now });
    if (after.left_reason && (after.left_reason !== before.left_reason || after.left_note !== before.left_note)) {
      await addLine(env, { account_id: account, site_id, kind: 'left_reason', text: after.left_note ? `${after.left_reason}: ${after.left_note}` : after.left_reason, by, at: now });
    }
  }
  return cardOf(env, account);
}

/** GET /admin/cloud/customer?account=: the card and the newest LOG_PAGE_MAX lines, newest first. */
export function customerPage(env, accountId) {
  return answering(async () => {
    const account = await knownAccount(env, accountId);
    const log = (await env.kiln_cloud.prepare(`SELECT ${LINE_COLUMNS} FROM customer_log WHERE account_id = ? ORDER BY at DESC, id DESC LIMIT ?`).bind(account, LOG_PAGE_MAX).all())?.results || [];
    return { ok: true, recording: true, card: await cardOf(env, account), log };
  });
}

/**
 * POST /admin/cloud/customer/card: { account_id, came_for?, left_reason?,
 * left_note?, next_step?, next_step_on?, off_list?, same_as? }. `off_list`
 * leaves the account off "Write to these people today": "mine", or
 * "same_person" with `same_as`, the id of the person's other account; null
 * puts the account back. Everything is checked before anything is written.
 */
export function saveCard(env, body, { now = Date.now() } = {}) {
  return answering(async () => {
    const b = objectOf(body);
    const account = await knownAccount(env, b.account_id);
    const day = field(b, 'next_step_on', 10, 'The day of the next step');
    if (day && !isDay(day)) throw new Refusal('That is not a day. Write it as 2026-12-31.', 'bad_day');
    const set = {
      came_for: field(b, 'came_for', CAME_FOR_MAX, 'What they came for'),
      left_reason: has(b, 'left_reason') ? reasonOf(b.left_reason) : undefined,
      left_note: field(b, 'left_note', LEFT_NOTE_MAX, 'The note on why they left'),
      next_step: field(b, 'next_step', NEXT_STEP_MAX, 'The next step'),
      next_step_on: day,
    };
    const off = await offListOf(env, b, account);
    if (off !== undefined) await setOffList(env, account, off, now);
    return { ok: true, card: await applyCard(env, account, set, { by: 'operator', now }) };
  });
}

/**
 * POST /admin/cloud/customer/log: { account_id, kind, text?, site_id?, save_as?, reason? }.
 * A note, a call and something they asked for are written down by the
 * operator; a reply is the person's own words. A reply saved as why they
 * came or why they left also sets the card, which writes its own line as
 * saveCard does; a reply saved as something they asked for is also written
 * as a line of that kind, in their words (the answer's `asked`). Everything
 * is checked before anything is written.
 */
export function addLog(env, body, { now = Date.now() } = {}) {
  return answering(async () => {
    const b = objectOf(body);
    const account = await knownAccount(env, b.account_id);
    if (!ADD_KINDS.includes(b.kind)) throw new Refusal('A line added here is a note, a reply, a call or something they asked for.', 'bad_kind');
    const text = field(b, 'text', TEXT_MAX, 'A line') ?? null;
    if (!text && b.kind !== 'call') throw new Refusal(b.kind === 'replied' ? 'Paste what they wrote first.' : b.kind === 'asked' ? 'Write what they asked for first.' : 'Write the note first.', 'no_text');
    const site = await siteOf(env, account, b.site_id);
    let set = null, alsoAsked = false;
    if (b.save_as !== undefined && b.save_as !== null && b.save_as !== '') {
      if (b.kind !== 'replied') throw new Refusal('Only a reply can be saved as why they came, why they left or something they asked for.', 'bad_save_as');
      if (b.save_as === 'asked') alsoAsked = true;
      else if (b.save_as === 'came_for') {
        if (chars(text) > CAME_FOR_MAX) throw new Refusal(`What they came for can be at most ${CAME_FOR_MAX} characters. Paste the line that says it.`, 'too_long');
        set = { came_for: text };
      } else if (b.save_as === 'left_reason') {
        const reason = reasonOf(b.reason);
        if (!reason) throw new Refusal('Pick the reason they left from the list.', 'bad_reason');
        if (chars(text) > LEFT_NOTE_MAX) throw new Refusal(`The note on why they left can be at most ${LEFT_NOTE_MAX} characters. Paste the line that says it.`, 'too_long');
        set = { left_reason: reason, left_note: text };
      } else throw new Refusal('A reply is saved as why they came, as why they left or as something they asked for.', 'bad_save_as');
    }
    const line = await addLine(env, { account_id: account, site_id: site, kind: b.kind, text, by: b.kind === 'replied' ? 'person' : 'operator', at: now });
    const asked = alsoAsked ? await addLine(env, { account_id: account, site_id: site, kind: 'asked', text, by: 'person', at: now }) : null;
    const card = set ? await applyCard(env, account, set, { by: 'person', now, site_id: site }) : await cardOf(env, account);
    return { ok: true, line, card, ...(asked ? { asked } : {}) };
  });
}

/** POST /admin/cloud/customer/log/remove: { id }. Any line; the card's fields stay as they are. */
export function removeLine(env, body) {
  return answering(async () => {
    const id = lineId(objectOf(body).id);
    await env.kiln_cloud.prepare('DELETE FROM customer_log WHERE id = ?').bind(id).run();
    return { ok: true };
  });
}

/**
 * POST /admin/cloud/customer/log/told: { id, told? }. The operator has written to the person about
 * something they asked for: its line says when. `told: false` takes that back. Told twice, the first
 * time stays. Only a line of what a person asked for can be told.
 */
export function markTold(env, body, { now = Date.now() } = {}) {
  return answering(async () => {
    const b = objectOf(body);
    const id = lineId(b.id);
    if (has(b, 'told') && b.told !== undefined && typeof b.told !== 'boolean') throw new Refusal('Whether they were told is true or false.', 'bad_told');
    const line = await env.kiln_cloud.prepare(`SELECT ${LINE_COLUMNS} FROM customer_log WHERE id = ? AND kind = 'asked'`).bind(id).first();
    if (!line) throw new Refusal('That is not something a person asked for.', 'bad_line');
    const told_at = b.told === false ? null : (Number(line.told_at) || now);
    await env.kiln_cloud.prepare('UPDATE customer_log SET told_at = ? WHERE id = ? AND kind = \'asked\'').bind(told_at, id).run();
    return { ok: true, line: { ...line, told_at } };
  });
}

/**
 * The operator gave a site more free days: the person's log says so, as a
 * note by Kiln. Never throws: a note that cannot be written is said in one
 * log line and dropped, and the days stay given.
 */
export async function noteFreeDays(env, siteId, { days = 7, now = Date.now() } = {}) {
  if (!cardOn(env)) return false;
  try {
    const s = await env.kiln_cloud.prepare('SELECT * FROM sites WHERE id = ?').bind(String(siteId || '')).first();
    if (!s?.account_id) return false;
    await addLine(env, { account_id: s.account_id, site_id: s.id, kind: 'note', text: `Gave ${days} more free days for ${siteLabel(s)}`, by: 'kiln', at: now });
    return true;
  } catch (e) {
    try { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ }
    return false;
  }
}

/**
 * Why they left, in the person's own answer (asks.js): given on the dashboard
 * (`via: 'screen'`) or on Stripe's cancel page (`via: 'stripe'`). It replaces
 * what the card said, the operator's pick included. `line` is the log line
 * this answer already has, which is then rewritten in place (a tap, then the
 * note); else a line is added. With `since` (ms) the answer is one line for
 * all that came from that moment on: the line is added only when there is
 * none of this person's for the site since then, in one statement, and an
 * answer that finds one rewrites it. So answers that arrive at the same
 * moment make one line. Answers the line's id. Throws what the database
 * throws: the caller decides what that means.
 */
export async function saidWhy(env, { account_id, site_id = null, reason, note = null, via, line = null, since = null, now = Date.now() } = {}) {
  if (!REASON_CODES.includes(reason)) throw new Error('not a reason on the list');
  if (!LOG_VIA.left_reason.includes(via)) throw new Error('not a way a reason comes');
  if (typeof account_id !== 'string' || !account_id) throw new Error('a reason with no account');
  const kept = note === null || note === undefined || note === '' ? null : cut(String(note), LEFT_NOTE_MAX);
  const db = env.kiln_cloud;
  await db.prepare(`INSERT INTO customer_card (account_id, left_reason, left_note, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET left_reason = excluded.left_reason, left_note = excluded.left_note, updated_at = excluded.updated_at`)
    .bind(account_id, reason, kept, now).run();
  const text = kept ? `${reason}: ${kept}` : reason;
  const rewrite = (id) => db.prepare('UPDATE customer_log SET text = ? WHERE id = ? AND account_id = ? AND kind = \'left_reason\' AND "by" = \'person\'').bind(text, id, account_id).run();
  if (line) {
    const r = await rewrite(line);
    if (r?.meta?.changes) return line;
  }
  const added = { account_id, site_id, kind: 'left_reason', text, by: 'person', via, at: now };
  if (since === null || since === undefined) return (await addLine(env, added))?.id ?? null;
  const THEIRS = 'account_id = ? AND site_id = ? AND kind = \'left_reason\' AND "by" = \'person\' AND via = ? AND at >= ?';
  const theirs = [account_id, site_id, via, Number(since)];
  const first = await addLineUnless(env, added, `NOT EXISTS (SELECT 1 FROM customer_log WHERE ${THEIRS})`, theirs);
  if (first) return first.id;
  const there = await db.prepare(`SELECT id FROM customer_log WHERE ${THEIRS} ORDER BY at DESC, id DESC LIMIT 1`).bind(...theirs).first();
  if (there) await rewrite(there.id);
  return there?.id ?? null;
}

/** The card no longer says why they left (they came back before the end). The log keeps its lines. */
export async function unsayWhy(env, account, { now = Date.now() } = {}) {
  await env.kiln_cloud.prepare('UPDATE customer_card SET left_reason = NULL, left_note = NULL, updated_at = ? WHERE account_id = ?').bind(now, account).run();
}

/** Every card, for each account the moment of its newest line of each kind, and the newest ASKED_MAX things people asked for. Throws when a table cannot be read. */
export async function cardFacts(env) {
  const db = env.kiln_cloud;
  const cards = await cardRows(env);
  const newest = (await db.prepare('SELECT account_id, kind, MAX(at) AS at FROM customer_log GROUP BY account_id, kind').all())?.results || [];
  const asked = (await db.prepare('SELECT id, account_id, text, at, told_at FROM customer_log WHERE kind = \'asked\' ORDER BY at DESC, id DESC LIMIT ?').bind(ASKED_MAX).all())?.results || [];
  return { cards, newest, asked };
}

/**
 * The overview's customers, each with its `card`, and `reasons`: what people
 * said they came for, why they left and what they asked for (each with when
 * they were told about it, once they were), newest first, with a count for
 * each reason. The operator's own accounts, and the accounts the operator
 * left off the list (`off_list` on the card), keep their card but are in no
 * list and no count. `customers` are buildCustomers' (cloud.js); nothing is read here.
 */
export function withCards(customers, { cards = [], newest = [], asked = [] } = {}) {
  const cardBy = new Map(cards.map(c => [c.account_id, c]));
  const atBy = new Map();
  for (const n of newest) { if (!atBy.has(n.account_id)) atBy.set(n.account_id, {}); atBy.get(n.account_id)[n.kind] = Number(n.at) || null; }
  const came_for = [], left = [];
  const left_counts = Object.fromEntries(REASON_CODES.map(code => [code, 0]));
  const listed = customers.map(c => {
    const row = cardBy.get(c.id) || null;
    const at = atBy.get(c.id) || {};
    const contact = CONTACT_KINDS.filter(k => at[k]).sort((x, y) => at[y] - at[x])[0] || null;
    const card = { ...(row ? fieldsOf(row) : NO_CARD), ...offOf(row), last_contact_at: contact ? at[contact] : null, last_contact_kind: contact, written: !!at.wrote };
    if (!c.operator && !card.off_list) {
      if (card.came_for) came_for.push({ account_id: c.id, who: c.who, text: card.came_for, at: at.came_for ?? row?.updated_at ?? null, campaign: c.came_from?.campaign || null });
      if (card.left_reason) {
        left.push({ account_id: c.id, who: c.who, reason: card.left_reason, note: card.left_note, at: at.left_reason ?? row?.updated_at ?? null });
        if (card.left_reason in left_counts) left_counts[card.left_reason]++;
      }
    }
    return { ...c, card };
  });
  const newestFirst = (x, y) => (Number(y.at) || 0) - (Number(x.at) || 0) || (Number(y.id) || 0) - (Number(x.id) || 0);
  const whoBy = new Map(customers.filter(c => !c.operator && !offOf(cardBy.get(c.id)).off_list).map(c => [c.id, c.who]));
  const askedFor = asked.filter(l => whoBy.has(l.account_id)).map(l => ({ id: l.id, account_id: l.account_id, who: whoBy.get(l.account_id), text: l.text ?? null, at: l.at, told_at: l.told_at ?? null }));
  return { customers: listed, reasons: { came_for: came_for.sort(newestFirst), left: left.sort(newestFirst), left_counts, asked: askedFor.sort(newestFirst) } };
}

/** Every card and every line, oldest line first, for the download. Throws when a table cannot be read. */
export async function csvFacts(env) {
  const db = env.kiln_cloud;
  const cards = await cardRows(env);
  const lines = (await db.prepare('SELECT account_id, at, kind, text FROM customer_log ORDER BY at, id').all())?.results || [];
  return { cards, lines };
}

/**
 * One cell of the download. A cell a spreadsheet would read as a formula
 * (it begins with = + - @, a tab or a line break) gets a leading ' so it is
 * read as text. Every cell is quoted, its quotes doubled, so no separator a
 * spreadsheet uses (a comma, a semicolon, a tab) can split one cell in two.
 */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r\n]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export const CSV_COLUMNS = Object.freeze(['Who', 'Address', 'Signed up', 'Last seen', 'Stage', 'Sites', 'Came from: source', 'Came from: medium', 'Came from: campaign', 'Came for', 'Why they left', 'Left note', 'Next step', 'Next step day', 'Last contact', 'Left off the list', 'Log']);

/**
 * The download: one row a customer, never the operator's own accounts, in
 * the order of CSV_COLUMNS, rows ended with CRLF. Days are the operator's.
 * An account the operator left off the list is a row like any other, and
 * "Left off the list" says why.
 * The last cell is every line of the person's log, oldest first, each as
 * "YYYY-MM-DD kind: text" with " | " between. `extra` is the columns another
 * piece adds while it is on: each `{ after, columns, cells(customer) }` goes
 * right after the column it names, in the order given.
 */
export function customersCsv(customers, { cards = [], lines = [] } = {}, { timeZone = DEFAULT_TIME_ZONE, extra = [] } = {}) {
  const withExtra = (cells, pick) => (extra.length ? cells.flatMap((cell, i) => [cell, ...extra.filter(g => g.after === CSV_COLUMNS[i]).flatMap(pick)]) : cells);
  const day = (ms) => (Number(ms) > 0 ? dayIn(ms, timeZone) : '');
  const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
  const cardBy = new Map(cards.map(c => [c.account_id, c]));
  const linesBy = new Map();
  for (const l of lines) { if (!linesBy.has(l.account_id)) linesBy.set(l.account_id, []); linesBy.get(l.account_id).push(l); }
  const whoBy = new Map(customers.map(c => [c.id, c.who]));
  const rows = customers.filter(c => !c.operator).map(c => {
    const card = fieldsOf(cardBy.get(c.id));
    const off = offOf(cardBy.get(c.id));
    const leftOff = off.off_list === 'mine' ? 'The operator\'s own account' : off.off_list === 'same_person' ? `Same person as ${whoBy.get(off.same_as) || 'another account'}` : '';
    // Oldest first; lines of the same moment stay in the order they were given (the order they were written in).
    const log = [...(linesBy.get(c.id) || [])].sort((x, y) => Number(x.at) - Number(y.at));
    const contact = log.filter(l => CONTACT_KINDS.includes(l.kind)).pop() || null;
    return withExtra([
      c.who, c.address, day(c.created_at), day(c.last_seen), c.stage,
      (c.sites || []).map(s => `${s.label} (${s.status})`).join('; '),
      c.came_from?.source, c.came_from?.medium, c.came_from?.campaign,
      card.came_for, card.left_reason ? (REASON_LABEL[card.left_reason] || card.left_reason) : '', card.left_note,
      card.next_step, card.next_step_on,
      contact ? `${day(contact.at)} ${contact.kind}` : '',
      leftOff,
      log.map(l => { const text = oneLine(l.text); return `${day(l.at)} ${l.kind}${text ? `: ${text}` : ''}`; }).join(' | '),
    ], g => g.cells(c));
  });
  return [withExtra([...CSV_COLUMNS], g => g.columns), ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
