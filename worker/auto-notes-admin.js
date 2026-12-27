/**
 * What the operator sees of the automatic notes (auto-notes.js) and steers
 * them with. Everything here is for the operator only: cloud.js calls it
 * behind the operator's gate (isCloudAdmin), and the morning mail
 * (owner-alerts.js) goes only to the operator's own address.
 *
 *   autoOverview     the overview's `replies_waiting`, `kiln_sent`, and on each
 *                    customer `auto` (on, stopped or paused) and `next_note`
 *   withoutAutomatic "Write to these people" without the lines a note covers
 *   noteReadyLines   the `note_ready` lines: notes in `ask` waiting for the Send
 *   mailLog          GET  /admin/cloud/mail: every note written and every reply, newest first
 *   notesPage        GET  /admin/cloud/notes: every note, its words, its counts
 *   saveNote         POST /admin/cloud/notes/save
 *   previewOf        POST /admin/cloud/notes/preview (sends nothing)
 *   customerAuto     POST /admin/cloud/customer/auto: pause, resume, stop
 *   weekFacts        Monday's week for the morning mail
 *
 * Nothing a person wrote is ever put into HTML here: replies and the
 * operator's own words travel as JSON strings and plain-text mail only.
 * Reads only, but for saveNote and customerAuto. None of it sends anything.
 */

import { SIGNIN_NOTE, signinWaiting, signinRecord, signinWords } from './signin-notice.js';
import { POSTAL } from './mail.js';
import { AUTO_NOTES, AUTO_KEYS, AUTO_PAUSE_DAYS, ONBOARDING, PLACES, CONTACT, NOTE_MODES, AUTO_VIA_SQL, APPROVED_VIA, notesDue, noteSettings, saveNoteSetting, checkWords, wordsFor, previewNote, rawNote, notesPaused, footer, notesWaiting, MOVE_NOTES } from './auto-notes.js';
import { autoNotesOn, autoNotesMode } from './engage.js';
import { addLine, cardOn, operatorTimeZone, dayIn, Refusal, LEFT_REASONS } from './customer-card.js';
import { notePerson, noteFacts } from './operator-write.js';
import { activityOn } from './activity.js';
import { stripeStoreMode, monthlyPrice } from './billing.js';
import { weekMoney, fourNumbers, ownAccounts } from './four-numbers.js';

const HOUR = 3600e3, DAY = 86400e3;
/** A reply waits for the operator this long at most, then it is old news. */
export const REPLIES_WAITING_DAYS = 30;
/** "Did the next thing" counts what happened within this many days of a note. */
export const NEXT_WITHIN_DAYS = 7;
/** The longest pause the operator can set from the admin page. */
export const PAUSE_DAYS_MOST = 90;

/** Each note's short name on the operator's page. */
export const NOTE_LABELS = Object.freeze({
  hello: 'Hello', no_site: 'No site after a day', no_site_last: 'Last note about a site', finish_setup: 'Finish setting up',
  try_one_change: 'Try one change', first_publish: 'First change published', invite: 'Let someone else edit', what_stopped_you: 'What stopped you',
  thank_you: 'Thank you', month_in: 'A month in', quiet_paying: 'Paying, not seen lately', cancel_why: 'Why they cancelled',
  took_site_off: 'Took their site off', come_back: 'Come back', more_days_given: '7 more days given',
  move_step_left: 'One step left (day 3)', move_step_left_again: 'One step left (day 10)', move_done: 'Moved to their host',
  signin_changed: 'Sign-in changed (security)',
});
// Read when asked, not when this file loads: auto-notes.js and owner-alerts.js import each other through here.
const noteRow = (key) => AUTO_NOTES.find(([k]) => k === key) || [];

/** What counts as "the next thing" after each note, within NEXT_WITHIN_DAYS. */
export const NEXT_THING = Object.freeze({
  hello: 'added_site', no_site: 'added_site', no_site_last: 'added_site', took_site_off: 'added_site',
  finish_setup: 'ready', try_one_change: 'published', invite: 'published', thank_you: 'published', month_in: 'published',
  quiet_paying: 'came_back', first_publish: 'paid', what_stopped_you: 'paid', come_back: 'paid', more_days_given: 'paid',
  cancel_why: 'said_why',
});
/** The words for each thing a person did, as the page and the mail say them. */
export const DID_WORDS = Object.freeze({
  added_site: 'added a site', ready: 'finished setting up a site', opened_editor: 'opened the editor', published: 'published a change',
  paid: 'paid', replied: 'replied', said_why: 'said why they left', stopped: 'stopped the notes', came_back: 'opened the editor or published',
});

/**
 * Which lines of "Write to these people" (needs.js kinds) an automatic note
 * covers. Empty: a service mail covers it whatever the settings say. A kind
 * not here (a failed payment, a set-up request, an ask for days, a follow-up
 * the operator set, quiet on free days) always stays.
 */
export const COVERED_BY = Object.freeze({
  say_hello: ['hello'], not_set_up: ['no_site', 'no_site_last'], stuck_setup: ['finish_setup'], not_published: ['try_one_change'],
  trial_ended: ['what_stopped_you'], say_thanks: ['thank_you'], paid_month: ['month_in'], paying_quiet: ['quiet_paying'],
  site_taken_off: ['took_site_off'], trial_ending: [],
});

/** The lines of `needs_you` the operator still writes by hand while AUTO_NOTES is on: those no note in `auto` or `ask` covers (a note in `ask` has its own `note_ready` line). */
export async function withoutAutomatic(env, lines) {
  if (!autoNotesOn(env) || !Array.isArray(lines)) return lines;
  let settings;
  try { settings = await noteSettings(env); } catch { return lines; }   // the settings cannot be read: the list stays whole
  return lines.filter(l => {
    const keys = COVERED_BY[l.kind];
    if (!keys) return true;
    return keys.length ? !keys.some(k => settings[k]?.mode !== 'off') : false;
  });
}

const keyOf = (sendKey) => { const k = String(sendKey || '').split(':')[1]; return AUTO_KEYS.includes(k) ? k : null; };
const subjectOf = (text) => String(text || '').split('\n')[0].slice(0, 200);
const all = async (st) => (await st.all())?.results || [];

// ─── What people did after a note ───────────────────────────────────────────

/**
 * What the account holders did from `from` on, read once for many notes: the
 * sites (operatorSiteRows: created_at, firstpass_at, last_publish, and the
 * editor's last open as editor_seen), the activity record's publishes, first
 * payments and sites added (only while it is kept), the card's replies and
 * reasons, and who stopped the notes.
 */
async function afterFacts(env, rows, from) {
  const db = env.kiln_cloud;
  const siteAccount = new Map(rows.map(r => [r.id, r.account_id]));
  let acts = [];
  if (activityOn(env)) {
    try { acts = await all(db.prepare("SELECT account_id, site_id, kind, at FROM activity WHERE at >= ? AND kind IN ('published', 'subscription_started', 'site_added')").bind(from)); }
    catch { acts = []; }
  }
  const log = await all(db.prepare("SELECT account_id, kind, \"by\", at FROM customer_log WHERE at >= ? AND (kind IN ('replied', 'wants_days') OR (kind = 'left_reason' AND \"by\" = 'person'))").bind(from));
  let stopped = [];
  try { stopped = await all(db.prepare('SELECT id, notes_stopped_at FROM accounts WHERE notes_stopped_at >= ?').bind(from)); } catch { stopped = []; }
  return {
    rows,
    acts: acts.map(a => ({ ...a, account_id: a.account_id || siteAccount.get(a.site_id) || null, at: Number(a.at) || 0 })),
    log: log.map(l => ({ ...l, at: Number(l.at) || 0 })),
    stopped: new Map(stopped.map(s => [s.id, Number(s.notes_stopped_at) || 0])),
    paidKept: activityOn(env),
  };
}

/** What one person did after `t0` and up to `t1`, in a fixed order: [] when nothing yet. */
export function didBetween(F, accountId, t0, t1 = Infinity) {
  const inside = (v) => { const n = Number(v) || 0; return n > t0 && n <= t1; };
  const theirs = F.rows.filter(r => r.account_id === accountId);
  const acted = (kind) => F.acts.some(a => a.account_id === accountId && a.kind === kind && inside(a.at));
  const logged = (test) => F.log.some(l => l.account_id === accountId && test(l) && inside(l.at));
  const out = [];
  if (theirs.some(r => inside(r.created_at)) || acted('site_added')) out.push('added_site');
  if (theirs.some(r => inside(r.firstpass_at))) out.push('ready');
  if (theirs.some(r => inside(r.editor_seen))) out.push('opened_editor');
  if (acted('published') || theirs.some(r => inside(r.last_publish) || inside(r.first_publish))) out.push('published');
  if (acted('subscription_started')) out.push('paid');
  if (logged(l => l.kind === 'replied')) out.push('replied');
  if (logged(l => l.kind === 'left_reason')) out.push('said_why');
  if (inside(F.stopped.get(accountId))) out.push('stopped');
  return out;
}
const answeredIn = (F, accountId, t0, t1) => F.log.some(l => l.account_id === accountId && l.at > t0 && l.at <= t1);
const didNext = (key, did) => NEXT_THING[key] === 'came_back' ? did.includes('opened_editor') || did.includes('published') : did.includes(NEXT_THING[key]);

// ─── The overview ───────────────────────────────────────────────────────────

/** The start of yesterday in the operator's time zone, as a moment. */
export function yesterdayStart(now, timeZone) {
  const today = dayIn(now, timeZone);
  let t = now - 24 * HOUR;
  while (dayIn(t, timeZone) === today) t -= HOUR;   // a day of 25 hours
  const yesterday = dayIn(t, timeZone);
  while (dayIn(t - 15 * 60e3, timeZone) === yesterday) t -= 15 * 60e3;
  return t;
}

/** People who replied and have had no note or call from the operator since: the newest reply of each, newest first. */
export async function repliesWaiting(env, { now, whoBy = new Map() } = {}) {
  const db = env.kiln_cloud;
  const replies = await all(db.prepare(`SELECT r.id, r.account_id, r.site_id, r.at, r.text, r.via FROM customer_log r
    WHERE r.kind = 'replied' AND r.at >= ? AND NOT EXISTS (SELECT 1 FROM customer_log o WHERE o.account_id = r.account_id AND o.id <> r.id AND o.at >= r.at
      AND ((o.kind = 'wrote' AND o."by" = 'operator') OR o.kind = 'call'))
    ORDER BY r.at DESC, r.id DESC`).bind(now - REPLIES_WAITING_DAYS * DAY));
  const out = new Map();
  for (const r of replies) {
    if (out.has(r.account_id)) { out.get(r.account_id).count++; continue; }
    const note = await db.prepare('SELECT site_id, at, text, "by", via, send_key FROM customer_log WHERE account_id = ? AND kind = \'wrote\' AND at <= ? ORDER BY at DESC, id DESC LIMIT 1').bind(r.account_id, r.at).first();
    const key = ['auto', APPROVED_VIA, 'try'].includes(note?.via) ? keyOf(note.send_key) : null;
    out.set(r.account_id, {
      account_id: r.account_id, who: whoBy.get(r.account_id) || 'no name', line_id: r.id, words: String(r.text || ''), at: Number(r.at) || 0, via: r.via || null, count: 1,
      answered: note ? { key, label: key ? NOTE_LABELS[key] : 'A note from you', subject: subjectOf(note.text), at: Number(note.at) || 0, site_id: note.site_id || null } : null,
    });
  }
  return [...out.values()];
}

/** The automatic notes sent since `from`, newest first, each with what the person did after it. */
export async function kilnSent(env, { from, rows, whoBy = new Map(), facts = null } = {}) {
  const sent = await all(env.kiln_cloud.prepare(`SELECT id, account_id, site_id, at, send_key FROM customer_log WHERE kind = 'wrote' AND ${AUTO_VIA_SQL} AND at >= ? ORDER BY at DESC, id DESC`).bind(from));
  if (!sent.length) return [];
  const F = facts || await afterFacts(env, rows, Math.min(...sent.map(s => Number(s.at) || 0)));
  const label = new Map(rows.map(r => [r.id, r.name || r.repo || r.origin || r.id]));
  return sent.map(s => {
    const key = keyOf(s.send_key);
    return { account_id: s.account_id, who: whoBy.get(s.account_id) || 'no name', key, label: key ? NOTE_LABELS[key] : 'A note', site_id: s.site_id || null, site: s.site_id ? label.get(s.site_id) || null : null, at: Number(s.at) || 0, after: didBetween(F, s.account_id, Number(s.at) || 0) };
  });
}

/** Whether the notes go to one account: on, stopped (by the person or the operator), or paused (by the operator, or by their answer). */
function stateOf(a, contact, now) {
  if (a?.notes_stopped_at) return { state: 'stopped', by: a.notes_stopped_by === 'operator' ? 'operator' : 'person', at: Number(a.notes_stopped_at) || 0 };
  const mine = Number(a?.notes_paused_until) || 0;
  const answer = contact && contact > (Number(a?.notes_resumed_at) || 0) ? contact + AUTO_PAUSE_DAYS * DAY : 0;   // Resume lifts the pause of an earlier answer
  if (mine > now && mine >= answer) return { state: 'paused', until: mine, by: 'operator' };
  if (answer > now) return { state: 'paused', until: answer, by: 'answer' };
  return { state: 'on' };
}

/**
 * The overview's additions while AUTO_NOTES is on (or "mine": then only for the operator's own "mine" accounts). `customers` are the
 * overview's (each gets `auto` and `next_note`), `entries` what buildCustomers
 * collected for the notes, `rows` operatorSiteRows after siteSummaries.
 */
export async function autoOverview(env, { now, customers, entries = [], rows = [], ending = {} } = {}) {
  const db = env.kiln_cloud;
  const timeZone = operatorTimeZone(env);
  const whoBy = new Map(customers.map(c => [c.id, c.who]));
  const settings = await noteSettings(env);
  // AUTO_NOTES "mine": only the operator's own accounts left off the list as "mine", each a new person, each row `mine: true`.
  const mineOnly = autoNotesMode(env) === 'mine';
  const mineIds = new Set(customers.filter(c => !c.operator && c.off_list?.reason === 'mine').map(c => c.id));
  const since = mineOnly ? 0 : Number((await db.prepare('SELECT at FROM auto_notes_since WHERE id = 1').first())?.at) || now;
  const accounts = new Map((await all(db.prepare('SELECT id, notes_stopped_at, notes_stopped_by, notes_paused_until, notes_resumed_at FROM accounts'))).map(a => [a.id, a]));
  const contacts = new Map((await all(db.prepare(CONTACT.replace('SELECT MAX(at) AS at FROM customer_log WHERE account_id = ? AND', 'SELECT account_id, MAX(at) AS at FROM customer_log WHERE') + ' GROUP BY account_id'))).map(r => [r.account_id, Number(r.at) || 0]));
  let taken;
  try { taken = new Set((await all(db.prepare("SELECT key FROM gates WHERE key GLOB 'auto:*'"))).map(r => r.key)); }
  catch { taken = new Set((await all(db.prepare(`SELECT send_key AS key FROM customer_log WHERE kind = 'wrote' AND ${AUTO_VIA_SQL}`))).map(r => r.key)); }
  const entryBy = new Map(entries.map(e => [e.p?.id, e]));
  for (const c of customers) {
    if (mineOnly && !mineIds.has(c.id)) continue;
    const contact = contacts.get(c.id) || 0;
    const auto = stateOf(accounts.get(c.id), contact, now);
    const e = entryBy.get(c.id);
    const never = mineOnly ? null : c.operator ? 'operator' : c.off_list ? 'off_list' : null;
    c.auto = { ...auto, ...(never ? { never } : {}) };
    // S3c: an account left off the list still gets the notes about its move while the move is on for it (auto-notes.js
    // noteAudience; a site carries `move` only then), so its next note is looked for among those alone.
    const moving = never === 'off_list' && !!e && (e.p?.sites || []).some(s => s.move);
    const onlyMove = moving ? Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, MOVE_NOTES.includes(k) ? v : { ...v, mode: 'off', on: false }])) : null;
    c.next_note = auto.state === 'stopped' || (never && !moving) || !e ? null : nextNote(e, { now, ending, settings: onlyMove || settings, since, taken, contact, paused: auto.state === 'paused' ? auto.until : 0 });
    if (mineOnly) c.mine = true;
  }
  const from = yesterdayStart(now, timeZone);
  const replies = await repliesWaiting(env, { now, whoBy }), sent = await kilnSent(env, { from, rows, whoBy });
  const paused = (await notesPaused(env)).paused ? { notes_paused: true } : {};   // the one pause (pauseAll)
  if (!mineOnly) return { replies_waiting: replies, kiln_sent: sent, ...paused };
  const theirs = (list) => list.filter(r => mineIds.has(r.account_id)).map(r => ({ ...r, mine: true }));
  return { replies_waiting: theirs(replies), kiln_sent: theirs(sent), ...paused };
}

/**
 * The next automatic note one person would get, as far as can be told now:
 * { key, label, site_id, at } (+ `waits: true` for a note in `ask`, which
 * waits for the operator's Send), or null. `at` is its moment, or the end of a
 * pause; the 48-hour rest, the hours and the caps can still move it later.
 */
export function nextNote(entry, { now, ending = {}, settings, since, taken = new Set(), contact = 0, paused = 0 }) {
  const joined = Number(entry.p?.since) || 0;
  let best = null;
  for (const n of notesDue(entry, { now, ending, upcoming: true })) {
    const mode = settings[n.key]?.mode || (settings[n.key]?.on ? 'auto' : 'off');
    if ((mode !== 'auto' && mode !== 'ask') || (ONBOARDING.includes(n.key) && joined < since)) continue;
    if (taken.has(`auto:${n.key}:${entry.p.id}:${n.site_id || '-'}`) || (contact && contact >= n.base)) continue;
    const at = Math.max(n.due, paused || 0);
    if (at >= n.until) continue;
    if (!best || at < best.at) best = { key: n.key, label: NOTE_LABELS[n.key], site_id: n.site_id, at, ...(mode === 'ask' ? { waits: true } : {}) };
  }
  return best;
}

// ─── The notes page ─────────────────────────────────────────────────────────

/** GET /admin/cloud/notes: every note with its setting, Kiln's words on a sample person, the operator's own, and three counts. */
export async function notesPage(env, { rows = [] } = {}) {
  const settings = await noteSettings(env);
  const sent = await all(env.kiln_cloud.prepare(`SELECT account_id, site_id, at, send_key FROM customer_log WHERE kind = 'wrote' AND ${AUTO_VIA_SQL} ORDER BY at`));
  const F = sent.length ? await afterFacts(env, rows, Number(sent[0].at) || 0) : null;
  const counts = Object.fromEntries(AUTO_KEYS.map(k => [k, { sent: 0, answered: 0, next: 0 }]));
  for (const s of sent) {
    const key = keyOf(s.send_key), at = Number(s.at) || 0;
    if (!key) continue;
    const c = counts[key], to = at + NEXT_WITHIN_DAYS * DAY;
    c.sent++;
    if (answeredIn(F, s.account_id, at, to)) c.answered++;
    if (didNext(key, didBetween(F, s.account_id, at, to))) c.next++;
  }
  const pause = await notesPaused(env);
  return {
    auto_notes: autoNotesMode(env),
    paused: pause.paused, paused_at: pause.paused_at,
    places: PLACES.map(n => `{${n}}`),
    next_within_days: NEXT_WITHIN_DAYS,
    notes: AUTO_KEYS.map(key => {
      const s = settings[key];
      const kiln = previewNote(env, key);
      const thing = NEXT_THING[key];
      return {
        key, label: NOTE_LABELS[key], when: `${noteRow(key)[3]}.`, about_site: !!noteRow(key)[2], mode: s.mode, on: s.on,
        kiln: kiln ? { subject: kiln.subject, text: kiln.body } : null,
        raw: rawNote(key),
        own: s.subject && s.text ? { subject: s.subject, text: s.text } : null,
        counts: { ...counts[key], next: thing === 'paid' && !activityOn(env) ? null : counts[key].next },
        // The notes about a move (S3b) have no next thing counted yet: both null.
        next_thing: thing ?? null, next_words: DID_WORDS[thing] ?? null,
      };
    }),
  };
}

const isKey = (k) => typeof k === 'string' && AUTO_KEYS.includes(k);

/** POST /admin/cloud/notes/save: { key, mode?, on?, subject?, text?, reset? }. `mode` is auto, ask or off; `on` true is auto, false off (both given: they agree). What is not given stays as it was. */
export async function saveNote(env, body, { now = Date.now() } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refusal('Send the note\'s key and what changes.', 'bad_request');
  const { key, on, mode, subject, text, reset } = body;
  if (!isKey(key)) throw new Refusal('That is not one of the notes.', 'bad_key');
  if (on !== undefined && typeof on !== 'boolean') throw new Refusal('A note is on (true) or off (false).', 'bad_state');
  if (mode !== undefined && !NOTE_MODES.includes(mode)) throw new Refusal('A note is auto, ask or off.', 'bad_state');
  if (mode !== undefined && on !== undefined && (mode === 'auto') !== on) throw new Refusal('on and mode say different things.', 'bad_state');
  if (reset !== undefined && reset !== true) throw new Refusal('reset is true or left out.', 'bad_request');
  if (reset && (subject !== undefined || text !== undefined)) throw new Refusal('Either Kiln\'s words back, or your own: not both at once.', 'bad_request');
  if (key === SIGNIN_NOTE && (subject || text)) throw new Refusal('This notice\'s words say what changed and when, so they stay Kiln\'s own. You can change them on each one before you press Send.', 'service_words');
  const was = (await noteSettings(env))[key];
  const words = reset ? { subject: null, text: null }
    : subject !== undefined || text !== undefined ? { subject: subject ?? null, text: text ?? null }
      : { subject: was.subject, text: was.text };
  const saved = await saveNoteSetting(env, key, { mode: mode ?? (on === undefined ? was.mode : on ? 'auto' : 'off'), ...words }, { now });
  return { ok: true, note: { key, label: NOTE_LABELS[key], mode: saved.mode, on: saved.on, own: saved.subject && saved.text ? { subject: saved.subject, text: saved.text } : null } };
}

/** POST /admin/cloud/notes/preview: { key, subject?, text?, account_id? }. The note as it would read, footer and all. Sends nothing, keeps nothing. */
export async function previewOf(env, body, { trialDays = 7, dashboard = 'https://app.kilncms.com' } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refusal('Send the note\'s key.', 'bad_request');
  const { key, subject, text, account_id } = body;
  if (!isKey(key)) throw new Refusal('That is not one of the notes.', 'bad_key');
  const given = subject !== undefined || text !== undefined;
  const words = given ? checkWords({ subject: subject ?? null, text: text ?? null }) : null;
  const saved = (await noteSettings(env))[key];
  const own = words?.subject ? words : !given && saved.subject && saved.text ? saved : null;
  const sample = 'https://kiln.example/notes/stop?t=…';
  if (key === SIGNIN_NOTE && account_id !== undefined && account_id !== null) {
    // The notice waiting for this person, with what changed and when; no stop link (signin-notice.js).
    const rec = await signinRecord(env, account_id);
    if (!rec?.changes?.length) throw new Refusal('This notice is not waiting any more: it was sent or skipped, or its 7 days passed.', 'not_ready_now', 409);
    let out;
    try { out = await signinWords(env, account_id, rec, { dashboard, own: words?.subject ? words : null }); }
    catch (e) { if (e instanceof Refusal) throw new Refusal('There is no such account.', 'no_account', 404); throw e; }
    const w = out.words;
    return { key, sample: false, account_id, address: !!out.who.address, can_send: !!w && !!out.who.address, ...(w ? { subject: w.subject, text: `${w.text}\n\n${POSTAL}`, body: w.text } : { subject: null, text: null, body: null }) };
  }
  if (account_id === undefined || account_id === null) {
    const w = previewNote(env, key, own);
    return { key, sample: true, can_send: !!w, ...(w || { subject: null, text: null, body: null }) };
  }
  if (typeof account_id !== 'string' || !account_id || account_id.length > 120) throw new Refusal('There is no such account.', 'no_account', 404);
  let who;
  try { who = await notePerson(env, account_id); } catch (e) { if (e instanceof Refusal) throw new Refusal('There is no such account.', 'no_account', 404); throw e; }
  const site = who.sites.find(s => s.status !== 'canceled') || who.sites[0] || null;
  const w = wordsFor(key, noteFacts(env, who, site, { trialDays, dashboard }), own);
  return { key, sample: false, account_id, address: !!who.address, can_send: !!w && !!who.address, ...(w ? { subject: w.subject, text: `${w.text}\n\n${footer(sample)}`, body: w.text } : { subject: null, text: null, body: null }) };
}

// ─── One customer ───────────────────────────────────────────────────────────

/** POST /admin/cloud/customer/auto: { account_id, pause_days } | { account_id, resume: true } | { account_id, stop: true }. */
export async function customerAuto(env, body, { now = Date.now() } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refusal('Send the account and what to do.', 'bad_request');
  const { account_id, pause_days, resume, stop } = body;
  const asks = [pause_days !== undefined, resume !== undefined, stop !== undefined].filter(Boolean).length;
  if (asks !== 1) throw new Refusal('Send one of pause_days, resume: true or stop: true.', 'bad_request');
  if (resume !== undefined && resume !== true) throw new Refusal('resume is true.', 'bad_request');
  if (stop !== undefined && stop !== true) throw new Refusal('stop is true.', 'bad_request');
  if (pause_days !== undefined && !(Number.isInteger(pause_days) && pause_days >= 1 && pause_days <= PAUSE_DAYS_MOST)) throw new Refusal(`A pause is a whole number of days from 1 to ${PAUSE_DAYS_MOST}.`, 'bad_days');
  if (typeof account_id !== 'string' || !account_id || account_id.length > 120) throw new Refusal('There is no such account.', 'no_account', 404);
  const db = env.kiln_cloud;
  const a = await db.prepare('SELECT id, notes_stopped_at, notes_stopped_by, notes_paused_until, notes_resumed_at FROM accounts WHERE id = ?').bind(account_id).first();
  if (!a) throw new Refusal('There is no such account.', 'no_account', 404);
  let said;
  if (pause_days !== undefined) {
    const until = now + pause_days * DAY;
    await db.prepare('UPDATE accounts SET notes_paused_until = ? WHERE id = ?').bind(until, account_id).run();
    said = `Paused Kiln's automatic notes for ${pause_days} ${pause_days === 1 ? 'day' : 'days'}`;
  } else if (resume) {
    // Resume lifts every pause, the operator's and the one after an answer, and a stop the operator made. Never a stop the person made.
    if (a.notes_stopped_at && a.notes_stopped_by !== 'operator') throw new Refusal('They stopped the notes themselves, from the link in a note. Resume does not turn them back on.', 'stopped_by_person', 409);
    await db.prepare('UPDATE accounts SET notes_paused_until = NULL, notes_stopped_at = NULL, notes_stopped_by = NULL, notes_resumed_at = ? WHERE id = ? AND (notes_stopped_by IS NULL OR notes_stopped_by = \'operator\')').bind(now, account_id).run();
    said = a.notes_stopped_at ? 'Turned Kiln\'s automatic notes back on' : 'Resumed Kiln\'s automatic notes';
  } else {
    await db.prepare('UPDATE accounts SET notes_stopped_at = ?, notes_stopped_by = \'operator\' WHERE id = ? AND notes_stopped_at IS NULL').bind(now, account_id).run();
    said = 'Stopped Kiln\'s automatic notes for them';
  }
  if (cardOn(env)) {
    try { await addLine(env, { account_id, kind: 'note', text: said, by: 'operator', at: now }); }
    catch (e) { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); }
  }
  const after = await db.prepare('SELECT id, notes_stopped_at, notes_stopped_by, notes_paused_until, notes_resumed_at FROM accounts WHERE id = ?').bind(account_id).first();
  const contact = Number((await db.prepare(CONTACT).bind(account_id).first())?.at) || 0;
  return { ok: true, account_id, auto: stateOf(after, contact, now) };
}

// ─── Monday's week ──────────────────────────────────────────────────────────

/**
 * The last seven days for Monday's mail: who signed up and where each is now,
 * how many notes went and how many were answered, who began to pay (from the
 * activity record), why people left (from the card), and `money` (weekMoneyFacts).
 */
export async function weekFacts(env, { now, customers = [], rows = [], leftOff = new Set() } = {}) {
  const db = env.kiln_cloud;
  const from = now - 7 * DAY;
  const whoBy = new Map(customers.map(c => [c.id, c.who]));
  const counted = customers.filter(c => !c.operator && !c.off_list);
  const signups = counted.filter(c => Number(c.created_at) >= from).map(c => ({ who: c.who, stage: c.stage }));
  const sent = await all(db.prepare(`SELECT account_id, at FROM customer_log WHERE kind = 'wrote' AND ${AUTO_VIA_SQL} AND at >= ?`).bind(from));
  const F = await afterFacts(env, rows, from);
  const answered = sent.filter(s => answeredIn(F, s.account_id, Number(s.at) || 0, now)).length;
  const label = new Map(rows.map(r => [r.id, r.name || r.repo || r.origin || r.id]));
  const own = new Set(ownAccounts(customers));   // their own sites are nobody who began to pay, as in the money below
  const paid = F.acts.filter(a => a.kind === 'subscription_started' && !own.has(a.account_id)).map(a => ({ who: whoBy.get(a.account_id) || 'no name', site: label.get(a.site_id) || null }));
  const reasons = Object.fromEntries(LEFT_REASONS.map(r => [r.code, r.label]));
  const notCounted = new Set(customers.filter(c => c.operator || c.off_list).map(c => c.id));
  // A reason with a note beside it is kept as "reason: note" (customer-card.js).
  const left = (await all(db.prepare("SELECT account_id, text FROM customer_log WHERE kind = 'left_reason' AND at >= ? ORDER BY at")
    .bind(from))).filter(l => !notCounted.has(l.account_id)).map(l => ({ who: whoBy.get(l.account_id) || 'no name', why: reasons[String(l.text || '').split(': ')[0].trim()] || 'Other' }));
  return { signups, sent: sent.length, answered, paid: activityOn(env) ? paid : null, left, money: await weekMoneyFacts(env, { now, customers, rows, leftOff }) };
}

/**
 * The week's money part (four-numbers.js): money a month now and at the
 * week's start and what moved it, the fixed costs, and the four numbers of the
 * last 30 days (`numbers` null when they cannot be counted, so the mail leaves
 * them out). Prices are Stripe's, read as the Money page reads them
 * (stripeStoreMode), else the standard ones. Null when it cannot be counted at
 * all, so the rest of the week still goes.
 */
async function weekMoneyFacts(env, { now, customers, rows, leftOff }) {
  try {
    let store;
    try { store = await stripeStoreMode(env); } catch { store = null; }
    const price = (p, period) => monthlyPrice(store, p, period);
    const money = await weekMoney(env, { now, rows, price, own: ownAccounts(customers) });
    let numbers = null;
    try { numbers = (await fourNumbers(env, { now, rows, customers, leftOff, price })).last30; }
    catch (e) { console.warn(JSON.stringify({ evt: 'four_numbers_not_counted', detail: String(e?.message || e).slice(0, 160) })); }
    return { ...money, numbers };
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'week_money_not_counted', detail: String(e?.message || e).slice(0, 160) }));
    return null;
  }
}

// ─── Notes waiting for the operator's Send ──────────────────────────────────

/**
 * The `note_ready` lines of the operator's list (cloud.js peopleNow puts them
 * in `needs_you`): one for each note in `ask` that waits for the Send
 * (auto-notes.js notesWaiting), oldest first:
 * { kind: 'note_ready', key, note, label, account_id, who, site_id, site, since }.
 * `key` is the line's own (hidden and shown again as every line is, by
 * POST /admin/cloud/needs/hide): note_ready:<account>:<site or ->:<note>.
 * `note` is the note's key (what Send and Skip take), `since` its moment.
 * Empty when they cannot be read (one log line).
 */
export async function noteReadyLines(env, { now, entries = [], customers = [], rows = [], ending = {}, invited = null } = {}) {
  let waiting;
  try { waiting = await notesWaiting(env, entries, { now, ending, invited }); }
  catch (e) { console.warn(JSON.stringify({ evt: 'notes_waiting_not_read', detail: String(e?.message || e).slice(0, 160) })); return []; }
  // Review L6: the sign-in notices that wait for a Send (signin-notice.js), whatever the automatic notes' switch says.
  try { waiting = waiting.concat(await signinWaiting(env)); }
  catch (e) { console.warn(JSON.stringify({ evt: 'signin_waiting_not_read', detail: String(e?.message || e).slice(0, 160) })); }
  const whoBy = new Map(customers.map(c => [c.id, c.who]));
  const label = new Map(rows.map(r => [r.id, r.name || r.repo || r.origin || r.id]));
  return waiting.sort((a, b) => a.due - b.due).map(w => ({
    kind: 'note_ready', key: `note_ready:${w.account_id}:${w.site_id || '-'}:${w.key}`, note: w.key, label: NOTE_LABELS[w.key],
    account_id: w.account_id, who: whoBy.get(w.account_id) || 'no name', site_id: w.site_id || null, site: w.site_id ? label.get(w.site_id) || null : null, since: w.due,
  }));
}

// ─── The mail log ───────────────────────────────────────────────────────────

export const MAIL_LOG_LIMIT = 50;
export const MAIL_LOG_MOST = 200;

/**
 * GET /admin/cloud/mail?limit=&before=&account=&mine=1: every `wrote` line
 * (the operator's own notes, Kiln's automatic ones, approved ones and tries)
 * and every `replied` line, newest first, `limit` (50; 200 at most) at a time,
 * older than `before` (an `at`) when given. The operator's own accounts and
 * the accounts left off the list (`left_out`, their ids) are left out unless
 * `mine=1`. Each: { id, at, account_id, who, kind, via, by, key, label,
 * site_id, site, subject, text } (+ `try: true` on a try). For a `wrote` line
 * `subject` is its first line and `text` the rest; a reply has no subject
 * (null) and `text` is its words. All plain text, as kept.
 * Answers { mail, next_before, next_before_id }: the `before` and `before_id`
 * of the next page (the `at` and `id` of this page's last line), or null.
 * `before` alone is every line older than that moment; with `before_id`, also
 * the lines of that same moment with a smaller id, so no line is skipped
 * where two share one `at`.
 */
export async function mailLog(env, query, { customers = [], rows = [], leftOut = [] } = {}) {
  const q = query instanceof URLSearchParams ? query : new URLSearchParams();
  const limitSaid = q.get('limit'), beforeSaid = q.get('before'), beforeIdSaid = q.get('before_id'), account = q.get('account'), mine = q.get('mine');
  if (limitSaid !== null && !/^\d{1,6}$/.test(limitSaid)) throw new Refusal('limit is a whole number.', 'bad_limit');
  if (beforeSaid !== null && !/^\d{1,16}$/.test(beforeSaid)) throw new Refusal('before is a moment (an at of the log).', 'bad_before');
  if (beforeIdSaid !== null && (beforeSaid === null || !/^\d{1,16}$/.test(beforeIdSaid))) throw new Refusal('before_id goes with before: the at and id of the last line of a page.', 'bad_before');
  if (account !== null && (!account || account.length > 120)) throw new Refusal('There is no such account.', 'no_account', 404);
  if (mine !== null && mine !== '1' && mine !== '0') throw new Refusal('mine is 1 or left out.', 'bad_request');
  const limit = Math.min(Math.max(limitSaid === null ? MAIL_LOG_LIMIT : Number(limitSaid), 1), MAIL_LOG_MOST);
  const before = beforeSaid === null ? null : Number(beforeSaid);
  const beforeId = beforeIdSaid === null ? null : Number(beforeIdSaid);
  const out = mine === '1' ? [] : leftOut;
  const got = await all(env.kiln_cloud.prepare(`SELECT id, account_id, site_id, at, kind, text, "by", via, send_key FROM customer_log
    WHERE kind IN ('wrote', 'replied') AND (?1 IS NULL OR at < ?1 OR (?5 IS NOT NULL AND at = ?1 AND id < ?5)) AND (?2 IS NULL OR account_id = ?2) AND account_id NOT IN (SELECT value FROM json_each(?3))
    ORDER BY at DESC, id DESC LIMIT ?4`).bind(before, account, JSON.stringify(out), limit + 1, beforeId));
  const whoBy = new Map(customers.map(c => [c.id, c.who]));
  const label = new Map(rows.map(r => [r.id, r.name || r.repo || r.origin || r.id]));
  const mail = got.slice(0, limit).map(l => {
    const whole = String(l.text || '');
    const wrote = l.kind === 'wrote';
    const cut = whole.indexOf('\n');
    const key = wrote && ['auto', APPROVED_VIA, 'try'].includes(l.via) ? keyOf(l.send_key) : null;
    return {
      id: l.id, at: Number(l.at) || 0, account_id: l.account_id, who: whoBy.get(l.account_id) || 'no name', kind: l.kind, via: l.via || null, by: l.by || null,
      key, label: key ? NOTE_LABELS[key] : wrote ? (l.by === 'operator' ? 'A note from you' : 'A note') : 'A reply',
      site_id: l.site_id || null, site: l.site_id ? label.get(l.site_id) || null : null,
      subject: wrote ? (cut < 0 ? whole : whole.slice(0, cut)) : null,
      text: wrote ? (cut < 0 ? '' : whole.slice(cut + 1).replace(/^\n+/, '')) : whole,
      ...(l.via === 'try' ? { try: true } : {}),
    };
  });
  const last = got.length > limit ? mail[mail.length - 1] : null;
  return { mail, next_before: last ? last.at : null, next_before_id: last ? last.id : null };
}
