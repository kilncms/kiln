/**
 * The automatic notes: Kiln writes to each customer by itself, at the moment
 * their stage calls for it, once, in the operator's name. The operator sends
 * nothing; a reply comes back to them.
 *
 * Who is at which stage is the operator's list (needs.js), drawn from the
 * same facts (cloud.js autoNotesPeople hands them over as buildCustomers
 * makes them). What differs is the moment: each note goes a set time after
 * the thing its stage counts from (AUTO_NOTES below), and is dropped when it
 * was not sent within its window. The words are the operator's drafts
 * (operator-write.js draftFor), or the operator's own words for that note
 * (the `auto_notes` table, migration 0030), with one footer line and the
 * link that stops them.
 *
 * The rules, each held here:
 *   1. one automatic note to a person in 48 hours, counting Kiln's mails about
 *      their site being added, their free days ending and ended;
 *   2. a person who answered (a reply, a note or call the operator logged, an
 *      answer on the trial-ended card or an ask for more days) gets no note
 *      for 7 days, and the note of the stage they answered in is never sent;
 *   3. a person who pressed the stop link gets none, ever;
 *   4. never to an account left off the list, with no address Kiln may write
 *      to, of the operator's, or, for the notes about getting started, that
 *      signed up before the notes first ran;
 *   5. only between 9:00 and 18:00 in OPERATOR_TIMEZONE;
 *   6. each note once for an account (for a site, where it is about one): a
 *      mark taken in one statement before the send; a send that fails gives
 *      it back once, and the second failure tells the operator;
 *   7. at most 20 notes an hour across the service and 3 a week to a person:
 *      over that nothing goes and the operator is told once;
 *   8. every note is a `wrote` line on the card (via 'auto', its key) and an
 *      activity line that names the note, never its words;
 *   9. nothing at all while AUTO_NOTES is off (engage.js), and each note in
 *      one of three states by the operator's setting: `auto` (goes by itself),
 *      `ask` (waits for the operator's Send) or `off` (come_back is off until
 *      they turn it on).
 *
 * A note in `ask` is never sent by the job. At the moment the job would send
 * it (every rule above but the hours and the caps), notesWaiting names the
 * person, and the operator's list shows a `note_ready` line (auto-notes-admin.js
 * noteReadyLines). sendAsked (POST /admin/cloud/notes/send) sends it then, with
 * the operator's words if they changed them, through the same noteMail, taking
 * the same once mark, rest and caps; its `wrote` line is by 'kiln' with via
 * 'approved' (APPROVED_VIA): every count, What Kiln sent and rule 1 read it as
 * an automatic note, and rule 2's pause does not follow it (that is for the
 * operator's own notes). skipNote (POST /admin/cloud/notes/skip) takes the once
 * mark with no mail, so the note never goes to that person.
 *
 * AUTO_NOTES "mine" (engage.js autoNotesMode) tries all of this on production
 * with nobody real written to: the job looks only at the accounts the operator
 * left off the list as his own (the card's off_list "mine"), treats each as a
 * new person under every rule above, and writes to nobody else. The moment the
 * notes first ran (rule 4) is not written then, so the day the setting becomes
 * "on" stays the day the people already here are counted from.
 *
 * One pause for everything (pauseAll, POST /admin/cloud/notes/pause-all, the
 * `auto_notes_paused` table of migration 0031): while it is on, the job sends
 * nothing and takes no mark, and the note that answers an ask for more days
 * does not go (the days still do). A note whose moment passes during the
 * pause goes after Resume only while its condition and window still hold.
 * Notes in `ask` still wait on the operator's list, and his Send and Try, and
 * the replies, go on. A database without the table reads as not paused.
 *
 * rawNote gives Kiln's own words of a note as a template the operator could
 * save unchanged ({hi}, {site}, {dashboard}, {operator}; no footer).
 *
 * tryNote sends one note now, as the job would, to the operator's own inbox or
 * to one of his "mine" accounts, for the operator to read (the admin page's Try).
 *
 * Every rule takes `now`; nothing here reads the clock itself.
 */
import { autoNotesMode, notReady, ownHostMoveFor } from './engage.js';
import { take, giveBack } from './gates.js';
import { addLine, dropLine, cardOn, operatorTimeZone, chars, Refusal } from './customer-card.js';
import { draftFor, notePerson, noteFacts, operatorName, SUBJECT_MAX } from './operator-write.js';
import { mailAddress, operatorFirst, customerMailOn, POSTAL } from './mail.js';
import { noteActivity } from './activity.js';
import { alertAutoNotes } from './owner-alerts.js';
import { accountByOldToken } from './joins.js';
import { NOTE_LABELS as NOTE_LABEL_OF } from './auto-notes-admin.js';   // read when a note is skipped, not when this file loads
import { NEEDS_HELLO_DAYS, NEEDS_UNTIL_DAYS, NEEDS_ENDED_DAYS, NEEDS_THANKS_DAYS, NEEDS_MONTH_TO_DAYS, NEEDS_TAKEN_OFF_DAYS } from './needs.js';
import { readBodyCapped } from './body.js';

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
/** How long a mark that a note went is kept: for good, as far as anyone here can tell. */
const FAR = 3650 * DAY;

/**
 * Each note: its key, the draft its words come from, whether it is about a
 * site, and the few words the operator's page puts on it. `more_days_given`
 * answers an ask (autoMoreDays) and has no moment of its own.
 */
export const AUTO_NOTES = Object.freeze([
  ['hello', 'say_hello', false, 'An hour after sign-up, with no site yet'],
  ['no_site', 'not_set_up', false, 'A day after sign-up, still no site'],
  ['no_site_last', 'no_site_last', false, 'Four days after sign-up, still no site: the last note about it'],
  ['finish_setup', 'stuck_setup', true, 'A day after a site was added whose set-up is not finished'],
  ['try_one_change', 'not_published', true, 'A day after a site could be edited, with nothing published'],
  ['first_publish', 'first_publish', true, '20 minutes after the first change published on free days'],
  ['invite', 'invite', true, 'Day 4 of the free days: how to let someone else edit'],
  ['what_stopped_you', 'trial_ended', true, 'Two days after free days ended unpaid, with no answer on the card'],
  ['thank_you', 'thank_you_paid', true, 'An hour after the first payment'],
  ['month_in', 'paid_month', true, 'After 30 days of paying'],
  ['quiet_paying', 'check_in', false, 'Paying and not seen for 45 days'],
  ['cancel_why', 'cancel_why', true, 'An hour after a subscription was set to end with no reason given'],
  ['took_site_off', 'site_taken_off', false, 'A day after they removed their last site'],
  ['come_back', 'come_back', true, '30 days after free days ended unpaid, never answered'],
  ['more_days_given', 'more_days_given', true, 'Right after Kiln gave 7 more days on the first ask'],
  // OWN_HOST_MOVE (S3b): a site we keep, paid at the Kiln Cloud price, whose move to the person's own host waits; and the move done.
  // The day-14 notice that the temporary address stops is a service mail, not one of these (review H1: own-moved.js).
  ['move_step_left', 'move_step_left', true, 'Day 3 after paying for Kiln Cloud, with the move to their own host not finished'],
  ['move_step_left_again', 'move_step_left', true, 'Day 10 after paying for Kiln Cloud, with the move still not finished'],
  ['move_done', 'move_done', true, 'Right after the move to their own host is done'],
  // Review L6: a service mail, sent when the change happens (signin-notice.js), never by the job; listed here for its setting and words.
  ['signin_changed', 'signin_changed', false, 'Right after a way to sign in was added to the account or taken off it (a security notice)'],
].map(Object.freeze));
export const AUTO_KEYS = Object.freeze(AUTO_NOTES.map(([key]) => key));
const DRAFT_OF = Object.fromEntries(AUTO_NOTES.map(([key, draft]) => [key, draft]));
const ABOUT_SITE = Object.fromEntries(AUTO_NOTES.map(([key, , site]) => [key, site]));
/** Off until the operator turns it on. */
export const OFF_BY_DEFAULT = Object.freeze(['come_back']);
/** The notes about a move to the person's own host (S3b). Only a site in a move has them due (notesDue). */
export const MOVE_NOTES = Object.freeze(['move_step_left', 'move_step_left_again', 'move_done']);
/** Waiting for the operator's Send until they turn them to auto: new notes whose words the operator has not read yet. */
export const ASK_BY_DEFAULT = Object.freeze([...MOVE_NOTES, 'signin_changed']);
/** Service mails listed with the notes for their setting: sent when what they tell happens (signin-notice.js), never by the job, with no stop link. */
export const SERVICE_NOTES = Object.freeze(['signin_changed']);
/** The three states of a note. The database keeps 'on' for `auto`, so a row saved before `ask` existed reads the same. */
export const NOTE_MODES = Object.freeze(['auto', 'ask', 'off']);
/** The `via` of a note the operator sent with their Send: an automatic note they approved. */
export const APPROVED_VIA = 'approved';
/** The `via`s of every automatic note, sent by itself or approved: what the counts, What Kiln sent and rule 1 read. */
export const AUTO_VIAS = Object.freeze(['auto', APPROVED_VIA]);
const AUTO_VIA_SQL = `via IN (${AUTO_VIAS.map(v => `'${v}'`).join(', ')})`;
export { AUTO_VIA_SQL };
/** The notes about getting started: never to somebody who signed up before the notes first ran. */
export const ONBOARDING = Object.freeze(['hello', 'no_site', 'no_site_last', 'finish_setup', 'try_one_change']);

export const AUTO_REST_HOURS = 48;   // rule 1
export const AUTO_PAUSE_DAYS = 7;    // rule 2
export const AUTO_FROM_HOUR = 9;     // rule 5: from 9:00 ...
export const AUTO_TO_HOUR = 18;      // ... to 18:00
export const AUTO_HOUR_MOST = 20;    // rule 7
export const AUTO_WEEK_MOST = 3;
export const AUTO_TEXT_MAX = 2000;   // the operator's own words for a note
export const FOOTER = 'You\'re receiving this because you have a Kiln account. Stop these emails:';
/** Kiln's own mails that count toward rule 1: the KV marks sendOnce writes (mail.js), for each of the person's sites. */
const SERVICE_MAILS = ['added', 'started', 'trial-soon', 'trial-ended'];

// ─── When each note is due ──────────────────────────────────────────────────

/**
 * The notes due for one person at `now`: each whose condition holds, whose
 * moment has come and whose window has not closed, as { key, site_id, base,
 * due }. `base` is the moment the stage counts from (rule 2 cancels the note
 * when the person answered after it). `entry` is what autoNotesPeople gives
 * for one account: `p` as needsFor reads it, `at` the newest line of each
 * kind on their card, `asks` what they asked from the dashboard. `ending`:
 * for each site, the moment its subscription was set to end.
 * "Day N" is N days after the start.
 */
export function notesDue(entry, { now, ending = {}, upcoming = false } = {}) {
  const p = entry?.p || {};
  const at = entry?.at || {};
  const out = [];
  // `upcoming` (the operator's page): also the notes whose moment is still to come, each with the end of its window.
  const add = (key, site, base, due, until) => { if (base > 0 && (upcoming || now >= due) && now < until) out.push({ key, site_id: site ? site.id : null, base, due, ...(upcoming ? { until } : {}) }); };
  const since = Number(p.since) || 0;
  const sites = p.sites || [];
  const hadSite = !!p.had_site || !!p.taken_off;
  const answeredFor = (site, from) => (Number(at.left_reason) || 0) >= from
    || (entry?.asks?.days || []).some(a => a.site_id === site.id && Number(a.at) >= from);

  if (!sites.length && since) {
    add('hello', null, since, since + HOUR, since + NEEDS_HELLO_DAYS * DAY);
    if (!hadSite) {
      add('no_site', null, since, since + DAY, since + 4 * DAY);
      add('no_site_last', null, since, since + 4 * DAY, since + NEEDS_UNTIL_DAYS * DAY);
    }
  }
  const off = !sites.length ? Number(p.taken_off?.at) || 0 : 0;
  if (off) add('took_site_off', null, off, off + DAY, off + NEEDS_TAKEN_OFF_DAYS * DAY);

  for (const s of sites) {
    const added = Number(s.added) || 0;
    const open = s.status !== 'canceled';
    if (open && added && s.set_up !== 'ready to edit') add('finish_setup', s, added, added + DAY, added + NEEDS_UNTIL_DAYS * DAY);
    if (open && s.set_up === 'ready to edit' && !s.last_publish) {
      const ready = Number(s.ready_at) || added;
      add('try_one_change', s, ready, ready + DAY, ready + NEEDS_UNTIL_DAYS * DAY);
    }
    const first = Number(s.first_publish) || Number(s.last_publish) || 0;
    const free = Number(s.trial_ends) > now;
    if (free && first) add('first_publish', s, first, first + 20 * MIN, Math.min(first + 2 * DAY, Number(s.trial_ends)));
    if (free && s.last_publish && added) add('invite', s, added, added + 4 * DAY, Number(s.trial_ends));
    const ended = Number(s.trial_ended) || 0;
    if (ended && !answeredFor(s, ended)) add('what_stopped_you', s, ended, ended + 2 * DAY, ended + NEEDS_ENDED_DAYS * DAY);
    if (ended && !answeredFor(s, ended) && (Number(at.replied) || 0) < ended) add('come_back', s, ended, ended + 30 * DAY, ended + 37 * DAY);
    const began = Number(s.sub_started) || 0;
    if (s.paying && s.status === 'active' && began) {
      add('thank_you', s, began, began + HOUR, began + NEEDS_THANKS_DAYS * DAY);
      add('month_in', s, began, began + 30 * DAY, began + NEEDS_MONTH_TO_DAYS * DAY);
    }
    const end = Number(ending[s.id]) || 0;
    if (end && s.status === 'canceled' && Number(s.access_until) > now && (Number(at.left_reason) || 0) < end) add('cancel_why', s, end, end + HOUR, end + 7 * DAY);
    // OWN_HOST_MOVE (S3b): `move` is on a site only while it is in a move and the switch is on for the account (cloud.js
    // attachOwnMoves). Each reminder counts from its own day, so an answer after one does not cancel the next; none goes
    // once the subscription is set to end, after the temporary address came down, or on any plan but Kiln Cloud (review
    // M1). The day-14 notice is a service mail (own-moved.js), sent whatever the notes' rules say.
    const mv = s.move;
    const w = Number(mv?.waiting_at) || 0;
    if (mv?.state === 'waiting' && w && open && !mv.parked_at && s.plan === 'cloud') {
      add('move_step_left', s, w + 3 * DAY, w + 3 * DAY, w + 10 * DAY);
      add('move_step_left_again', s, w + 10 * DAY, w + 10 * DAY, w + 14 * DAY);
    }
    const moved = Number(mv?.done_at) || 0;
    if (mv?.state === 'done' && moved) add('move_done', s, moved, moved, moved + 7 * DAY);
  }
  const seen = Math.max(Number(p.last_seen) || 0, ...sites.map(s => Math.max(Number(s.last_publish) || 0, Number(s.editor_seen) || 0))) || since;
  if (sites.some(s => s.paying) && seen) add('quiet_paying', null, seen, seen + 45 * DAY, Infinity);
  return out.sort((x, y) => AUTO_KEYS.indexOf(x.key) - AUTO_KEYS.indexOf(y.key));
}

/** The hour of a moment in a time zone, 0 to 23. A zone nobody knows is read as UTC. */
export function hourIn(ms, timeZone) {
  const say = (zone) => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: zone }).format(new Date(ms))) % 24;
  try { return say(timeZone || 'UTC'); } catch { return say('UTC'); }
}
/** Rule 5. */
export const inHours = (ms, timeZone) => { const h = hourIn(ms, timeZone); return h >= AUTO_FROM_HOUR && h < AUTO_TO_HOUR; };

// ─── The words ──────────────────────────────────────────────────────────────

/** What the operator's own words may name, each filled for the person. */
export const PLACES = Object.freeze(['hi', 'site', 'dashboard', 'operator']);
// `{hi},` greets the quieter way ("Hi Ada," / "Hi there,"). `{operator}` on a line of its own is a signature: the
// operator's full name, as Kiln's own notes are signed; anywhere else it is their first name. One pass over the words,
// so what is filled in (a person's first name may be the text "{operator}") is never read again.
const fill = (s, f) => String(s).replace(/\{hi\},|^\{operator\}$|\{(\w+)\}/gm, (all, name, at, whole) => {
  if (all === '{hi},') return f.first ? `Hi ${f.first},` : 'Hi there,';
  if (name === undefined) return f.operator_name || f.operator || '';
  return {
    // With no site named, {site} where a sentence starts reads "Your site", as Kiln's own words have it.
    hi: f.first ? `Hi ${f.first}!` : 'Hi there!', site: f.site_label || (/(?:^|\n|[.!?] )$/.test(whole.slice(0, at)) ? 'Your site' : 'your site'), dashboard: f.dashboard || 'your dashboard', operator: f.operator || '',
  }[name] ?? all;
});

/**
 * The operator's own words for a note, checked: { subject, text } with both
 * given, or both empty for Kiln's own. Plain text: one line of subject, no
 * control characters, nothing in square brackets (nobody is there to fill
 * it), and of the curly names only PLACES. Throws a Refusal.
 */
export function checkWords({ subject = null, text = null } = {}) {
  if ((subject === null || subject === '') && (text === null || text === '')) return { subject: null, text: null };
  if (typeof subject !== 'string' || typeof text !== 'string') throw new Refusal('A note\'s subject and words are text.', 'not_text');
  const s = subject.trim(), t = text.replace(/\r\n?/g, '\n').trim();
  if (!s || !t) throw new Refusal('A note needs a subject and words, or neither for Kiln\'s own.', 'half');
  if (/[\n]/.test(s) || chars(s) > SUBJECT_MAX) throw new Refusal(`The subject is one line of at most ${SUBJECT_MAX} characters.`, 'too_long');
  if (chars(t) > AUTO_TEXT_MAX) throw new Refusal(`A note can be at most ${AUTO_TEXT_MAX.toLocaleString('en-US')} characters.`, 'too_long');
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s + t)) throw new Refusal('A note is plain text.', 'not_plain');
  if (/\[[^\]\n]*\]/.test(s + t)) throw new Refusal('Nobody fills in square brackets in a note Kiln sends by itself.', 'brackets');
  if (/<\/?[a-z][^<>]*>/i.test(s + t)) throw new Refusal('A note is plain text: no HTML tags.', 'not_plain');
  const unknown = [...new Set([...(s + t).matchAll(/\{([^{}\n]*)\}/g)].map(m => m[1]).filter(n => !PLACES.includes(n)))];
  if (unknown.length) throw new Refusal(`Kiln cannot fill ${unknown.map(n => `{${n.slice(0, 40)}}`).join(', ')}: a note can name only ${PLACES.map(n => `{${n}}`).join(', ')}.`, 'bad_place');
  return { subject: s, text: t };
}

/**
 * The words of one note for one person: the operator's own where they saved
 * some (`setting`), else Kiln's draft. Null when they have a part only a
 * person can fill: such a note is not sent.
 */
export function wordsFor(key, facts = {}, setting = null) {
  // In the note about a site they took off, {site} is that site, as Kiln's own words name it.
  const placed = key === 'took_site_off' ? { ...facts, site_label: facts.removed_site || null } : facts;
  const own = setting?.subject && setting?.text ? { subject: fill(setting.subject, placed), text: fill(setting.text, placed) } : null;
  const w = own || draftFor(DRAFT_OF[key], { ...facts, auto: true });
  if (!w || !w.subject || !w.text || /\[[^\]\n]*\]/.test(`${w.subject}\n${w.text}`)) return null;
  return w;
}

/** The footer every note ends with: the stop line, and the company's postal address under it (mail.js POSTAL). */
export const footer = (link) => `${FOOTER} ${link}\n${POSTAL}`;
/** What stands for the stop link wherever a note is kept or logged: the card, customers.csv, log lines. Only the mail itself carries the token. */
export const STOP_LINK_SAID = '(stop link)';

const SAMPLE = Object.freeze({ first: 'Ada', site_label: 'ada.example.com', dashboard: 'https://app.kilncms.com', day: 'Friday, December 12', editors: 'few',
  // The notes about a move (S3b): one that waits for its last step, its files already in the person's repository.
  signin: Object.freeze({ changes: Object.freeze([Object.freeze({ change: 'added', way: 'Google (ada@gmail.com)', when: 'Monday, December 7, 2026 at 4:05 PM EST' })]) }),
  move: Object.freeze({ host: 'Netlify', repo: 'ada/oak-bakery', step: 'connecting Netlify to the repository ada/oak-bakery', files_moved: true, stops_day: 'Sunday, December 27', address: 'oak-bakery.netlify.app', until_day: 'Wednesday, December 16' }) });
/**
 * What a note would say to a sample person, with the operator's words given
 * or Kiln's: { subject, text, body }, `text` with the footer and `body` the
 * same words without it, or null when it could not go.
 */
export function previewNote(env, key, words = null, sample = SAMPLE) {
  if (!AUTO_KEYS.includes(key)) return null;
  const mine = words ? checkWords(words) : { subject: null, text: null };
  const w = wordsFor(key, { ...sample, operator: operatorFirst(env) || null, operator_name: operatorName(env) || null }, mine);
  return w ? { subject: w.subject, text: `${w.text}\n\n${SERVICE_NOTES.includes(key) ? POSTAL : footer('https://kiln.example/notes/stop?t=…')}`, body: w.text } : null;
}

/**
 * Kiln's own words of one note as a template the operator could save
 * unchanged: { subject, text }, or null where no honest one exists (come_back:
 * its words have parts only a person can fill). The greeting is {hi} ({hi},
 * for the quieter "Hi Ada,"), the site's name {site}, the dashboard or site
 * link {dashboard}, the operator's first name {operator}, and the signature's
 * name {operator} on a line of its own (filled with the full name); no footer.
 * Saved and filled, it reads exactly as Kiln's words do, for a person with a
 * name and a site, from an operator with a name. Where Kiln's words turn on a
 * fact a template cannot carry, it is the version for the commonest case:
 * first_publish for a site whose files are on GitHub (not one Kiln hosts);
 * cancel_why and more_days_given without the day
 * ("the end of your billing period", "for another week").
 */
const MARK = Object.freeze({ first: '\uE000', site: '\uE001', dashboard: '\uE002', operator: '\uE003', operator_name: '\uE004' });
export function rawNote(key) {
  if (!AUTO_KEYS.includes(key) || SERVICE_NOTES.includes(key)) return null;   // a service mail's words carry what happened: no template
  const d = draftFor(DRAFT_OF[key], { first: MARK.first, site_label: MARK.site, removed_site: MARK.site, dashboard: MARK.dashboard, operator: MARK.operator, operator_name: MARK.operator_name, auto: true });
  if (!d) return null;
  const put = (s) => String(s).split(`Hi ${MARK.first}!`).join('{hi}').split(`Hi ${MARK.first},`).join('{hi},')
    .split(MARK.site).join('{site}').split(MARK.dashboard).join('{dashboard}').split(MARK.operator_name).join('{operator}').split(MARK.operator).join('{operator}');
  const w = { subject: put(d.subject), text: put(d.text) };
  if (/[\uE000-\uE004]/.test(w.subject + w.text)) return null;
  try { return checkWords(w); } catch { return null; }
}

// ─── The operator's settings (migration 0030) ───────────────────────────────

/**
 * Each note's setting: { mode, on, subject, text }, Kiln's defaults where no
 * row says otherwise. `mode` is auto, ask or off; `on` is true only for auto
 * (what every reader before `ask` read). Throws what the database throws.
 */
export async function noteSettings(env) {
  const rows = (await env.kiln_cloud.prepare('SELECT key, state, subject, text FROM auto_notes').all())?.results || [];
  const by = new Map(rows.map(r => [r.key, r]));
  return Object.fromEntries(AUTO_KEYS.map(key => {
    const r = by.get(key);
    const mode = !r?.state ? (OFF_BY_DEFAULT.includes(key) ? 'off' : ASK_BY_DEFAULT.includes(key) ? 'ask' : 'auto') : r.state === 'on' ? 'auto' : r.state === 'ask' ? 'ask' : 'off';
    return [key, { mode, on: mode === 'auto', subject: r?.subject || null, text: r?.text || null }];
  }));
}

/** Saves one note's setting: `mode` (or `on`: true is auto, false off), and the operator's words (both empty: back to Kiln's). For the operator's page. */
export async function saveNoteSetting(env, key, { on, mode, subject = null, text = null } = {}, { now } = {}) {
  if (!AUTO_KEYS.includes(key)) throw new Refusal('That is not one of the notes.', 'bad_key');
  const m = mode !== undefined ? mode : on === true ? 'auto' : on === false ? 'off' : null;
  if (!NOTE_MODES.includes(m) || (on !== undefined && typeof on !== 'boolean')) throw new Refusal('A note is auto, ask or off.', 'bad_state');
  const w = checkWords({ subject, text });
  await env.kiln_cloud.prepare('INSERT INTO auto_notes (key, state, subject, text, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET state = excluded.state, subject = excluded.subject, text = excluded.text, updated_at = excluded.updated_at')
    .bind(key, m === 'auto' ? 'on' : m, w.subject, w.text, Number(now) || 0).run();
  return { key, mode: m, on: m === 'auto', ...w };
}

/** The moment the notes first ran (rule 4), written the first time they run. */
async function switchedOnAt(env, now) {
  await env.kiln_cloud.prepare('INSERT OR IGNORE INTO auto_notes_since (id, at) VALUES (1, ?)').bind(now).run();
  return Number((await env.kiln_cloud.prepare('SELECT at FROM auto_notes_since WHERE id = 1').first())?.at) || now;
}

/** The one pause (migration 0031): { paused, paused_at }. A database without its table reads as not paused. */
export async function notesPaused(env) {
  try {
    const r = await env.kiln_cloud.prepare('SELECT at FROM auto_notes_paused WHERE id = 1').first();
    return r ? { paused: true, paused_at: Number(r.at) || 0 } : { paused: false, paused_at: null };
  } catch (e) { if (notReady(e)) return { paused: false, paused_at: null }; throw e; }
}

/** POST /admin/cloud/notes/pause-all: { paused: true | false }. Pausing again keeps the first moment. Answers { ok, paused, paused_at }. */
export async function pauseAll(env, body, { now = Date.now() } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.paused !== 'boolean') throw new Refusal('Send { paused: true } or { paused: false }.', 'bad_request');
  const db = env.kiln_cloud;
  try {
    if (body.paused) await db.prepare('INSERT OR IGNORE INTO auto_notes_paused (id, at) VALUES (1, ?)').bind(Number(now) || 0).run();
    else await db.prepare('DELETE FROM auto_notes_paused WHERE id = 1').run();
  } catch (e) { if (notReady(e)) throw new Refusal('The pause is not set up on this database yet (migration 0031).', 'not_ready', 503); throw e; }
  return { ok: true, ...(await notesPaused(env)) };
}

// ─── Sending ────────────────────────────────────────────────────────────────

/** Rule 2: the newest answer of a person, or 0. */
export const CONTACT = `SELECT MAX(at) AS at FROM customer_log WHERE account_id = ? AND (kind IN ('replied', 'call', 'wants_days')
  OR (kind = 'wrote' AND "by" = 'operator') OR (kind = 'left_reason' AND "by" = 'person'))`;

/** Rule 1: an automatic note (sent by itself or approved) or one of Kiln's mails about their site in the last 48 hours. */
async function resting(env, accountId, siteIds, now) {
  const from = now - AUTO_REST_HOURS * HOUR;
  if (await env.kiln_cloud.prepare(`SELECT 1 AS x FROM customer_log WHERE account_id = ? AND kind = 'wrote' AND ${AUTO_VIA_SQL} AND at > ? LIMIT 1`).bind(accountId, from).first()) return true;
  for (const id of siteIds) {
    for (const m of SERVICE_MAILS) {
      let v = 0;
      try { v = Number(await env.KILN?.get(`mail:${m}:${id}`)) || 0; } catch { v = 0; }
      if (v > from) return true;
    }
  }
  return false;
}

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** The account's stop token, made the first time it is needed. */
async function tokenFor(env, accountId, have) {
  if (have) return have;
  await env.kiln_cloud.prepare('UPDATE accounts SET notes_token = ? WHERE id = ? AND notes_token IS NULL').bind(newToken(), accountId).run();
  return (await env.kiln_cloud.prepare('SELECT notes_token FROM accounts WHERE id = ?').bind(accountId).first())?.notes_token || null;
}

/** From the operator's name at CUSTOMER_MAIL_FROM, replies to CUSTOMER_MAIL_REPLY_TO. */
function from(env) {
  const email = mailAddress(env?.CUSTOMER_MAIL_FROM);
  const name = String(env?.OPERATOR_NAME || '').replace(/[\r\n<>"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Kiln';
  return { email, name, replyTo: mailAddress(env?.CUSTOMER_MAIL_REPLY_TO) || email };
}

const why = (reason, more = {}) => ({ sent: false, reason, ...more });

/**
 * The mail of one note as the binding gets it: from the operator's name, the
 * words, the footer with the stop link, and the one-press stop headers. The
 * job and a try (tryNote) both send exactly this.
 */
function noteMail(env, to, words, link) {
  const subject = String(words.subject).replace(/[\r\n]+/g, ' ').trim();
  const text = `${words.text}\n\n${footer(link)}`;
  // RFC 8058: a mail program's own unsubscribe button posts List-Unsubscribe=One-Click to the stop link,
  // which stops the notes (stopNotes). Cloudflare takes these only with an HTTPS link.
  const headers = /^https:\/\/[^\s<>]+$/.test(link) ? { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : null;
  const mail = from(env);
  return { to, from: { email: mail.email, name: mail.name }, replyTo: mail.replyTo, subject, text, ...(headers ? { headers } : {}) };
}
/** What the card keeps of a note: the subject, the words and the footer, with the stop link said, never its token. */
const keptText = (subject, text) => `${subject}\n\n${text}\n\n${footer(STOP_LINK_SAID)}`;

/**
 * One note at most to one account: the first of `due` that may go. `exempt`
 * (a note that answers what the person just did) skips rules 1, 2 and 5;
 * stop, the caps and once still hold.
 */
async function deliver(env, accountId, due, { now, origin, settings, invited = null, trialDays = 7, exempt = false }) {
  const db = env.kiln_cloud;
  const acct = await db.prepare('SELECT notes_token, notes_stopped_at, notes_paused_until, notes_resumed_at FROM accounts WHERE id = ?').bind(accountId).first();
  if (!acct) return why('no_account');
  if (acct.notes_stopped_at) return why('stopped');
  let live = due;
  if (!exempt) {
    if (Number(acct.notes_paused_until) > now) return why('paused');
    const contact = Number((await db.prepare(CONTACT).bind(accountId).first())?.at) || 0;
    // The operator's Resume lifts the pause of an answer before it (the notes that answer covered stay answered).
    if (contact && contact > (Number(acct.notes_resumed_at) || 0) && now - contact < AUTO_PAUSE_DAYS * DAY) return why('paused');
    live = due.filter(n => !(contact && contact >= n.base));
    if (!live.length) return why('answered');
  }
  const who = await notePerson(env, accountId);
  if (!who.address) return why('no_address');
  if (!exempt && await resting(env, accountId, who.sites.map(s => s.id), now)) return why('resting');
  const dashboard = env.CLOUD_DASHBOARD || 'https://app.kilncms.com';
  for (const n of live) {
    const site = n.site_id ? who.sites.find(s => s.id === n.site_id) : null;
    if (n.site_id && !site) continue;
    if (n.key === 'invite' && (!['few', 'someone_else'].includes(who.said?.editors) || !invited || (await invited(site)) !== false)) continue;
    const words = wordsFor(n.key, noteFacts(env, who, site || who.sites.find(s => s.status !== 'canceled') || who.sites[0] || null, { trialDays, dashboard }), settings?.[n.key]);
    if (!words) continue;
    const r = await send(env, who, n, words, { now, origin, token: acct.notes_token, exempt });
    if (r.reason === 'already') continue;   // this one went before: the next that is due may go
    return r;
  }
  return why('nothing_fits');
}

/**
 * One note to one person, past every check but the caps, the rest and once.
 * `approved`: the operator pressed Send on a note in `ask` (sendAsked): the
 * line's via is APPROVED_VIA and a cap answers the operator instead of
 * alerting them.
 */
async function send(env, who, n, words, { now, origin, token, exempt, approved = false }) {
  const db = env.kiln_cloud;
  const taken = [];
  const back = async () => { for (const k of taken.reverse()) await giveBack(db, k).catch(() => {}); };
  const hour = Math.floor(now / HOUR);
  if (!await take(db, `autohour:${hour}`, { most: AUTO_HOUR_MOST, until: (hour + 1) * HOUR, now })) {
    if (approved) return why('cap_hour', { capped: 'hour' });
    await alertAutoNotes(env, 'cap_hour', [hour], `Kiln: ${AUTO_HOUR_MOST} automatic notes this hour`, [`Kiln sent ${AUTO_HOUR_MOST} automatic notes in one hour and held the rest back. They go in the next hour if they still fit.`]);
    return why('cap_hour', { capped: 'hour' });
  }
  taken.push(`autohour:${hour}`);
  if (!await take(db, `autoweek:${who.id}`, { most: AUTO_WEEK_MOST, until: now + 7 * DAY, now })) {
    await back();
    if (approved) return why('cap_week');
    await alertAutoNotes(env, 'cap_week', [who.id, Math.floor(now / (7 * DAY))], 'Kiln: a person reached 3 automatic notes this week', [`One person had ${AUTO_WEEK_MOST} automatic notes this week, so Kiln held the next one back. Their card shows which.`]);
    return why('cap_week');
  }
  taken.push(`autoweek:${who.id}`);
  if (!exempt) {
    if (!await take(db, `autorest:${who.id}`, { until: now + AUTO_REST_HOURS * HOUR, now })) { await back(); return why('resting'); }
    taken.push(`autorest:${who.id}`);
  }
  const once = `auto:${n.key}:${who.id}:${n.site_id || '-'}`;
  if (!await take(db, once, { until: now + FAR, now })) { await back(); return why('already'); }
  const tok = await tokenFor(env, who.id, token);
  const link = `${origin}/notes/stop?t=${tok}`;
  const unlinked = (x) => String(x).split(tok).join(STOP_LINK_SAID);
  const mail = noteMail(env, who.address, words, link);
  let line;
  try { line = await addLine(env, { account_id: who.id, site_id: n.site_id, kind: 'wrote', text: keptText(mail.subject, words.text), by: 'kiln', via: approved ? APPROVED_VIA : 'auto', send_key: once, at: now }); }
  catch (e) { await giveBack(db, once).catch(() => {}); await back(); throw e; }
  try {
    await env.NOTIFY.send(mail);
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'auto_note_not_sent', note: n.key, err: unlinked(e?.message || e).slice(0, 200) }));
    try { await dropLine(env, line.id); } catch { /* the line stays: the operator sees a note that did not go */ }
    await back();
    await giveBack(db, once).catch(() => {});   // rule 6 (runAutoNotes): the run ends here and the note is tried again
    return why('send_failed', { failed: once, key: n.key, account: who.id, site: n.site_id || '-' });
  }
  await noteActivity(env, { account_id: who.id, site_id: n.site_id, kind: 'operator_wrote', by: 'kiln', detail: { mail: 'auto', step: n.key }, at: now });
  return { sent: true, key: n.key, site_id: n.site_id, line: line?.id ?? null };
}

/**
 * Of the notes `due` to one person (notesDue), those this mode lets go to them. Every note but the move's: "on", anybody
 * not left off the list; "mine", only an account left off it as the operator's own (`mine`). S3c: the notes about a move
 * to their own host (MOVE_NOTES) follow the move's audience instead, whatever the account's off-list value: the move
 * switch on for the account (engage.js ownHostMoveFor; a site carries `move` only then, cloud.js attachOwnMoves). Under
 * OWN_HOST_MOVE "test" those are the accounts marked mine, which AUTO_NOTES "on" otherwise leaves out. Each note's
 * Auto/Ask/Off, the hours, the rest, a reply's pause and the stop link hold as for any note. The operator's own account
 * (the one that passes the operator's gate) gets none.
 */
async function noteAudience(env, entry, due, { mine }) {
  if (entry?.operator || !entry?.p?.id || !due.length) return [];
  const listed = mine ? entry.mine === true : !entry.off_list;
  const moveDue = due.some(n => MOVE_NOTES.includes(n.key));
  const moveOn = moveDue && (await ownHostMoveFor(env, entry.p.id));
  return due.filter(n => (MOVE_NOTES.includes(n.key) ? moveOn : listed));
}

/**
 * The five-minute job. `people` gives what autoNotesPeople (cloud.js) gives:
 * { people, ending, origin }. `invited(site)` answers whether anybody was let
 * in to edit a site (true, false, or null when it cannot tell: then the
 * invite note is not sent). Writes nothing while AUTO_NOTES is off.
 */
export async function runAutoNotes(env, { now, people, invited = null, trialDays = 7 } = {}) {
  const mode = autoNotesMode(env);
  if (mode === 'off') return { ran: false, reason: 'off' };
  if (!(Number(now) > 0)) throw new Error('runAutoNotes needs the moment it runs at');
  // "mine": only the operator's own accounts, each a new person, and the moment the notes first ran is not written.
  const mine = mode === 'mine';
  let since, settings;
  try { settings = await noteSettings(env); since = mine ? 0 : await switchedOnAt(env, now); }
  catch (e) { if (notReady(e)) return { ran: false, reason: 'not_ready' }; throw e; }
  // The operator's one pause: nothing goes and no mark is taken; what is still due when it ends goes then.
  if ((await notesPaused(env)).paused) return { ran: true, sent: 0, reason: 'paused' };
  if (!inHours(now, operatorTimeZone(env))) return { ran: true, sent: 0, reason: 'hours' };
  const world = typeof people === 'function' ? await people() : people;
  if (!world?.origin) return { ran: true, sent: 0, reason: 'no_origin' };
  const out = { ran: true, sent: 0, notes: [], ...(mine ? { mine: true } : {}) };
  // Rule 6: whoever had a note fail in the last day goes last, so one address that always fails holds nobody back.
  let failedBefore = new Set();
  try { failedBefore = new Set(((await env.kiln_cloud.prepare("SELECT key FROM gates WHERE key LIKE 'autofailed:%' AND until > ? AND n > 0").bind(now).all())?.results || []).map(r => String(r.key).slice('autofailed:'.length))); } catch { /* the usual order */ }
  const everyone = (world.people || []).slice().sort((a, b) => Number(failedBefore.has(a?.p?.id)) - Number(failedBefore.has(b?.p?.id)));
  // Who may get a note in this mode (noteAudience): "on", everybody not left off the list; "mine", only those left off it as
  // the operator's own; the notes about a move, whoever the move is on for. The operator's own account never.
  // The notes that went before, read once for the run: a note stays "due" until its window closes, and asking for each of
  // them again, person by person, used up the requests one run may make once about 45 people had signed up.
  let gone = new Set();
  try { gone = new Set(((await env.kiln_cloud.prepare("SELECT key FROM gates WHERE key GLOB 'auto:*' AND until > ? AND n > 0").bind(now).all())?.results || []).map(r => String(r.key))); } catch { /* each note's own mark still says it */ }
  const dueFor = async (entry) => {
    const joined = Number(entry.p?.since) || 0;
    return noteAudience(env, entry, notesDue(entry, { now, ending: world.ending || {} }).filter(n => !gone.has(`auto:${n.key}:${entry.p?.id}:${n.site_id || '-'}`) && settings[n.key]?.on && !(ONBOARDING.includes(n.key) && joined < since)), { mine });
  };
  const queue = [];
  for (const entry of everyone) { const due = await dueFor(entry); if (due.length) queue.push({ entry, due }); }
  let failed = null;
  for (const { entry, due } of queue) {
    // The pause is read again before each send, so pressing Pause stops a run that is already sending.
    // A read that fails stops the run too: the next run tries again.
    const stop = await notesPaused(env).catch((e) => { console.error(JSON.stringify({ evt: 'auto_notes_pause_not_read', err: String(e?.message || e).slice(0, 160) })); return null; });
    if (!stop || stop.paused) { out.reason = stop ? 'paused' : 'pause_not_read'; break; }
    const r = await deliver(env, entry.p.id, due, { now, origin: world.origin, settings, invited, trialDays });
    if (r.sent) { out.sent++; out.notes.push(r.key); }
    if (r.capped === 'hour') break;
    if (r.reason === 'send_failed') { failed = r; break; }   // the cause may be one that fails every send
  }
  if (failed) { out.failed = failed.key; await sendFailed(env, failed, out.sent, now, { alone: queue.length === 1 }); }
  return out;
}

/**
 * Rule 6, after a send that failed: the run has ended and the note's once mark
 * is free again, so the note is tried in the next run. The person goes last in
 * the runs of the next day. The note is given up only when it failed in two
 * runs in each of which some other note went (a cause that fails every send
 * gives nothing up), with its own alert; otherwise the operator gets one alert
 * for the run, and at most one an hour. When that person was the only one with
 * a note due in the run (`alone`: one address that keeps failing while nobody
 * else is due), the alert is once a day for that note instead.
 */
async function sendFailed(env, f, othersSent, now, { alone = false } = {}) {
  const db = env.kiln_cloud;
  try {
    await take(db, `autofailed:${f.account}`, { until: now + DAY, now });
    if (othersSent > 0 && !await take(db, `autofail:${f.failed}`, { until: now + FAR, now })) {
      await take(db, f.failed, { until: now + FAR, now });
      await alertAutoNotes(env, 'gave_up', [f.key, f.account, f.site], 'Kiln: an automatic note could not be sent', [`The automatic note "${f.key}" failed for one person in two runs in which other notes went, so it is given up. Their card has no line for it; write to them yourself if it matters.`]);
      return;
    }
  } catch (e) { console.warn(JSON.stringify({ evt: 'auto_note_fail_not_kept', err: String(e?.message || e).slice(0, 160) })); }
  if (alone) {
    await alertAutoNotes(env, 'send_failed_one', [f.failed, Math.floor(now / DAY)], 'Kiln: an automatic note could not be sent', [`Kiln could not send the automatic note "${f.key}" to one person, and nobody else had a note due. It is tried again in each run while its moment lasts; you hear about it once a day. If their address is wrong, fix it on their card or write to them yourself.`]);
    return;
  }
  await alertAutoNotes(env, 'send_failed', [Math.floor(now / HOUR)], 'Kiln: automatic notes could not be sent', [`Kiln could not send the automatic note "${f.key}" and stopped this run. Nothing is lost: it and the notes after it are tried again in the next run. If this keeps happening, the mail binding or the sending domain may be refusing every note.`]);
}

/**
 * The first ask for more days for a site, from the trial-ended card or a reply
 * that asks for more time: seven more days at once, once for the site, and
 * the note that says so. `grant(siteId)` gives the days (cloud.js
 * moreFreeDays) and answers its { status, body }. A second ask is the
 * operator's, as before: { given: false }.
 */
export async function autoMoreDays(env, accountId, siteId, { now, grant, origin = null, trialDays = 7 } = {}) {
  const mode = autoNotesMode(env);
  if (mode === 'off' || !siteId || typeof grant !== 'function') return { given: false };
  const db = env.kiln_cloud;
  // "mine": only for an account the operator left off the list as his own.
  if (mode === 'mine' && !(await isMine(env, accountId).catch(() => false))) return { given: false };
  const key = `autodays:${siteId}`;
  try { if (!await take(db, key, { until: now + FAR, now })) return { given: false, reason: 'second' }; }
  catch (e) { if (notReady(e)) return { given: false }; throw e; }
  // Once per site counts the operator's days too: a site they already gave days to (customer-card.js writes the
  // line) gets none by itself. A card that cannot be read counts as given.
  let gave = true;
  try { gave = !!(await db.prepare('SELECT 1 AS x FROM customer_log WHERE site_id = ? AND kind = \'note\' AND "by" = \'kiln\' AND text LIKE \'Gave % more free days for %\' LIMIT 1').bind(siteId).first()); } catch { gave = true; }
  if (gave) { await giveBack(db, key).catch(() => {}); return { given: false, reason: 'operator_gave' }; }
  let r = null;
  try { r = await grant(siteId); } catch { r = null; }
  if (!r || r.status !== 200) { await giveBack(db, key).catch(() => {}); return { given: false, reason: 'not_given' }; }
  let note = null;
  try {
    const settings = await noteSettings(env);
    if (settings.more_days_given.on && origin && !(await notesPaused(env)).paused) note = await deliver(env, accountId, [{ key: 'more_days_given', site_id: siteId, base: now, due: now }], { now, origin, settings, trialDays, exempt: true });
  } catch (e) { console.warn(JSON.stringify({ evt: 'auto_note_not_sent', note: 'more_days_given', err: String(e?.message || e).slice(0, 200) })); }
  return { given: true, trial_ends: r.body?.trial_ends ?? null, note: !!note?.sent };
}

// ─── The stop link ──────────────────────────────────────────────────────────

const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const TRY_PAGE = () => page('This was a try', '<h1>This was a try</h1><p>This note was a try the operator sent to their own inbox. There is nothing to stop, and nothing was changed.</p>');
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:17px/1.5 system-ui,sans-serif;margin:0;padding:48px 16px;background:#fbfaf7;color:#1d1b16}main{max-width:460px;margin:auto}h1{font-size:24px;margin:0 0 12px}button{font:inherit;padding:10px 18px;border:0;border-radius:8px;background:#1d1b16;color:#fff;cursor:pointer}</style></head>
<body><main>${body}</main></body></html>`, { status, headers: PAGE_HEADERS });

/**
 * GET /notes/stop?t=: the page with one button. It reads and changes nothing,
 * so it says nothing about any account.
 */
export function stopNotesPage(url) {
  const t = String(url.searchParams.get('t') || '');
  if (!TOKEN_RE.test(t)) return page('This link does not work', '<h1>This link does not work</h1><p>Reply to any note from Kiln and ask, and the notes stop.</p>', 404);
  if (t === TRY_TOKEN) return TRY_PAGE();
  return page('Stop these notes?', `<h1>Stop these notes?</h1><p>Kiln will not send you notes like this again. Mail about your free days, your payments and your site still comes.</p>
<form method="post" action="/notes/stop"><input type="hidden" name="t" value="${t}"><button type="submit">Stop the notes</button></form>`);
}

/**
 * POST /notes/stop: the press. The same page whether it stopped them now or before; a token nobody holds stops nothing.
 * The token comes in the form (the page's button) or in the link itself (a mail program's one-press unsubscribe,
 * RFC 8058, which posts List-Unsubscribe=One-Click to the List-Unsubscribe link).
 */
export async function stopNotes(request, env, { now } = {}) {
  let t = '';
  try { t = String(new URLSearchParams((await readBodyCapped(request, 4096)).text || '').get('t') || ''); } catch { t = ''; }
  if (!t) { try { t = String(new URL(request.url).searchParams.get('t') || ''); } catch { t = ''; } }
  const nope = () => page('This link does not work', '<h1>This link does not work</h1><p>Reply to any note from Kiln and ask, and the notes stop.</p>', 404);
  if (t === TRY_TOKEN) return TRY_PAGE();   // a try's sample link: reads and changes nothing
  if (!TOKEN_RE.test(t) || !env.kiln_cloud) return nope();
  let row;
  try {
    row = await env.kiln_cloud.prepare('UPDATE accounts SET notes_stopped_at = ?, notes_stopped_by = \'person\' WHERE notes_token = ? AND (notes_stopped_at IS NULL OR notes_stopped_by <> \'person\') RETURNING id').bind(Number(now) || 0, t).first();
    if (!row && !(await env.kiln_cloud.prepare('SELECT 1 AS x FROM accounts WHERE notes_token = ?').bind(t).first())) {
      // The stop link of an account since joined into another (worker/joins.js) stops the account it went into.
      const into = await accountByOldToken(env, t);
      if (!into) return nope();
      row = await env.kiln_cloud.prepare('UPDATE accounts SET notes_stopped_at = ?, notes_stopped_by = \'person\' WHERE id = ? AND (notes_stopped_at IS NULL OR notes_stopped_by <> \'person\') RETURNING id').bind(Number(now) || 0, into).first();
    }
  } catch (e) { if (notReady(e)) return nope(); throw e; }
  if (row && cardOn(env)) {
    try { await addLine(env, { account_id: row.id, kind: 'note', text: 'Stopped Kiln\'s automatic notes, from the link in a note', by: 'person', at: now }); }
    catch (e) { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); }
  }
  return page('Stopped', '<h1>Stopped</h1><p>Kiln will not send you these notes again. Mail about your free days, your payments and your site still comes.</p>');
}

// ─── A try (POST /admin/cloud/notes/try) ────────────────────────────────────

/** The stop link of a try sent to the operator's own inbox: the stop page says it was a try and changes nothing. No real token can be it (they are random). */
export const TRY_TOKEN = 'this-was-a-try-nothing-to-stop00';
/** Tries an hour, for the whole service. */
export const TRY_HOUR_MOST = 30;

/** Whether the operator left an account off the list as his own (the card's off_list "mine"). */
async function isMine(env, accountId) {
  if (typeof accountId !== 'string' || !accountId) return false;
  return (await env.kiln_cloud.prepare('SELECT off_list FROM customer_card WHERE account_id = ?').bind(accountId).first())?.off_list === 'mine';
}

const NOT_MINE = 'A try goes only to an account you left off the list as your own ("mine"), or, with no account, to your own inbox.';

/**
 * POST /admin/cloud/notes/try, behind the operator's gate (cloud.js): one note
 * now, built and sent exactly as the job sends it (noteMail), whatever
 * AUTO_NOTES says, ignoring the hours, the rest and the once mark and taking
 * none of them. Body { key, account_id?, subject?, text? }: the words given
 * (checked as a save checks them), else the operator's saved ones, else Kiln's.
 *   · No account: to the operator's inbox (NOTIFY_TO), filled for the preview's
 *     sample person, with TRY_TOKEN as its stop link. Nothing is written.
 *   · An account left off the list as "mine": to its address, with its facts
 *     and its real stop link, and the `wrote` line the job writes, by 'kiln'
 *     with via 'try' (the timeline shows it; the counts, What Kiln sent and
 *     rule 1 read only via 'auto'). A stop it pressed holds.
 * At most TRY_HOUR_MOST an hour for the service (one statement, gates.js).
 * Answers { ok, key, to: 'operator' | 'account', subject }; never an address.
 * Throws a Refusal for every answer but that one, and what the database throws.
 */
export async function tryNote(env, body, { now = Date.now(), origin = null, trialDays = 7, dashboard = 'https://app.kilncms.com' } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refusal('Send the note\'s key.', 'bad_request');
  const { key, account_id, subject, text } = body;
  if (typeof key !== 'string' || !AUTO_KEYS.includes(key)) throw new Refusal('That is not one of the notes.', 'bad_key');
  const given = subject !== undefined || text !== undefined;
  const words = given ? checkWords({ subject: subject ?? null, text: text ?? null }) : null;
  const db = env.kiln_cloud;
  const saved = (await noteSettings(env))[key];   // before migration 0030 this throws, and the route answers not_ready
  const own = words?.subject ? words : !given && saved.subject && saved.text ? saved : null;
  if (!customerMailOn(env) || !origin) throw new Refusal('This service cannot send a note: it has no mail binding, sender address or address of its own for the stop link.', 'no_mail', 503);
  let to, who = null, site = null, facts, token;
  if (account_id === undefined || account_id === null) {
    to = mailAddress(env.NOTIFY_TO);
    if (!to) throw new Refusal('There is no address of yours to send the try to (NOTIFY_TO).', 'no_address');
    facts = { ...SAMPLE, operator: operatorFirst(env) || null, operator_name: operatorName(env) || null };
    token = TRY_TOKEN;
  } else {
    if (!await isMine(env, account_id)) throw new Refusal(NOT_MINE, 'not_mine', 403);
    try { who = await notePerson(env, account_id); } catch (e) { if (e instanceof Refusal) throw new Refusal(NOT_MINE, 'not_mine', 403); throw e; }
    if (!who.address) throw new Refusal('That account has no address Kiln may write to.', 'no_address');
    const acct = await db.prepare('SELECT notes_token, notes_stopped_at FROM accounts WHERE id = ?').bind(account_id).first();
    if (acct?.notes_stopped_at) throw new Refusal('That account stopped the notes, so not even a try goes to it.', 'stopped', 409);
    // As the job would: cancel_why is about the site whose subscription is set to end, not the first open one.
    site = (key === 'cancel_why' && who.sites.find(s => s.status === 'canceled' && Number(s.access_until) > now))
      || who.sites.find(s => s.status !== 'canceled') || who.sites[0] || null;
    facts = noteFacts(env, who, site, { trialDays, dashboard });
    to = who.address;
    token = acct?.notes_token || null;
  }
  const w = wordsFor(key, facts, own);
  if (!w) throw new Refusal('Kiln\'s words for this note have a part in square brackets that only a person can fill: save your own words for it first.', 'brackets');
  const hour = Math.floor(now / HOUR);
  const place = `autotry:${hour}`;
  if (!await take(db, place, { most: TRY_HOUR_MOST, until: (hour + 1) * HOUR, now })) throw new Refusal(`At most ${TRY_HOUR_MOST} tries an hour. The next hour has room again.`, 'too_many', 429);
  let line = null;
  try {
    if (who) token = await tokenFor(env, who.id, token);
    const mail = noteMail(env, to, w, `${origin}/notes/stop?t=${token}`);
    if (who) line = await addLine(env, { account_id: who.id, site_id: ABOUT_SITE[key] && site ? site.id : null, kind: 'wrote', text: keptText(mail.subject, w.text), by: 'kiln', via: 'try', send_key: `try:${key}:${who.id}:${now}:${newToken().slice(0, 8)}`, at: now });
    try { await env.NOTIFY.send(mail); }
    catch (e) {
      console.warn(JSON.stringify({ evt: 'auto_note_try_not_sent', note: key, err: String(e?.message || e).split(token).join(STOP_LINK_SAID).slice(0, 200) }));
      if (line) { try { await dropLine(env, line.id); } catch { /* the line stays: the card shows a try that did not go */ } }
      throw new Refusal('The mail binding did not take the note. Nothing was sent.', 'not_sent', 502);
    }
    return { ok: true, key, to: who ? 'account' : 'operator', subject: mail.subject };
  } catch (e) { if (!(e instanceof Refusal) || e.code === 'not_sent') await giveBack(db, place).catch(() => {}); throw e; }
}

// ─── Notes in `ask`: waiting for the operator's Send ────────────────────────

/** A once mark that is held: the note went to that person (or for that site), or the operator skipped it. */
async function onceHeld(env, key, now) {
  return !!await env.kiln_cloud.prepare('SELECT 1 AS x FROM gates WHERE key = ? AND n > 0 AND until > ?').bind(key, now).first();
}
const onceKey = (key, accountId, siteId) => `auto:${key}:${accountId}:${siteId || '-'}`;

/**
 * Of one person's `due` notes, those the job would send now if they were in
 * `auto`, but for the hours and the caps: { ready, why }. `why` says what
 * holds them all back: stopped, paused, answered (rule 2), already (sent or
 * skipped), resting (rule 1), no_account.
 */
async function stillDue(env, accountId, due, { now, siteIds = [] }) {
  const db = env.kiln_cloud;
  const acct = await db.prepare('SELECT notes_stopped_at, notes_paused_until, notes_resumed_at FROM accounts WHERE id = ?').bind(accountId).first();
  if (!acct) return { ready: [], why: 'no_account' };
  if (acct.notes_stopped_at) return { ready: [], why: 'stopped' };
  if (Number(acct.notes_paused_until) > now) return { ready: [], why: 'paused' };
  const contact = Number((await db.prepare(CONTACT).bind(accountId).first())?.at) || 0;
  if (contact && contact > (Number(acct.notes_resumed_at) || 0) && now - contact < AUTO_PAUSE_DAYS * DAY) return { ready: [], why: 'paused' };
  let live = due.filter(n => !(contact && contact >= n.base));
  if (!live.length) return { ready: [], why: 'answered' };
  const held = await Promise.all(live.map(n => onceHeld(env, onceKey(n.key, accountId, n.site_id), now)));
  live = live.filter((n, i) => !held[i]);
  if (!live.length) return { ready: [], why: 'already' };
  if (await resting(env, accountId, siteIds, now)) return { ready: [], why: 'resting' };
  return { ready: live, why: null };
}

/**
 * The notes in `ask` that wait for the operator's Send at `now`, from what
 * autoNotesPeople gives (`entries`): [{ key, account_id, site_id, base, due }],
 * at most one a person and note (a site, for a note about one). A note is here
 * while the job would send it if it were in `auto` (its condition and window,
 * stop, pause, an answer, once, the 48-hour rest, rule 4's switch-on day),
 * whatever the hours and the caps; and only while AUTO_NOTES is "on" (or
 * "mine", for the operator's own "mine" accounts; the notes about a move, for
 * whoever the move is on for: noteAudience). The invite note needs
 * `invited(site)` as the job has it; without it, it is never here.
 */
export async function notesWaiting(env, entries, { now, ending = {}, settings = null, invited = null } = {}) {
  const mode = autoNotesMode(env);
  if (mode === 'off' || !Array.isArray(entries) || !entries.length) return [];
  const set = settings || await noteSettings(env);
  if (!AUTO_KEYS.some(k => set[k]?.mode === 'ask')) return [];
  const mine = mode === 'mine';
  const since = mine ? 0 : Number((await env.kiln_cloud.prepare('SELECT at FROM auto_notes_since WHERE id = 1').first())?.at) || now;
  const out = [];
  for (const entry of entries) {
    if (entry?.operator || !entry?.p?.id) continue;
    const joined = Number(entry.p.since) || 0;
    // Who may have each note waiting: as the job sends it (noteAudience; the move's notes follow the move's audience).
    const due = await noteAudience(env, entry, notesDue(entry, { now, ending }).filter(n => set[n.key]?.mode === 'ask' && !(ONBOARDING.includes(n.key) && joined < since)), { mine });
    if (!due.length) continue;
    const { ready } = await stillDue(env, entry.p.id, due, { now, siteIds: (entry.p.sites || []).map(s => s.id) });
    for (const n of ready) {
      if (n.key === 'invite' && !await invitable(env, entry.p.id, n.site_id, invited)) continue;
      out.push({ key: n.key, account_id: entry.p.id, site_id: n.site_id, base: n.base, due: n.due });
    }
  }
  return out;
}

/** The invite note's own condition, as deliver checks it: they said others would edit, and nobody was let in yet. */
async function invitable(env, accountId, siteId, invited) {
  if (!invited) return false;
  try {
    const who = await notePerson(env, accountId);
    const site = who.sites.find(s => s.id === siteId);
    return !!site && ['few', 'someone_else'].includes(who.said?.editors) && (await invited(site)) === false;
  } catch { return false; }
}

const NOT_READY_NOW = {
  off: 'Kiln\'s automatic notes are off, so no note waits for your Send.',
  not_ask: 'This note is not one that waits for your Send any more (its setting changed).',
  gone: 'This note is not due to them any more: what it was about has changed, or its time has passed.',
  paused: 'Their notes are paused, so this one waits.',
  answered: 'They answered since, so this note is not sent.',
  already: 'This note went to them already, or you skipped it.',
  resting: 'They had a note from Kiln in the last 48 hours. This one can go when that rest is over.',
};
const notReadyNow = (why) => new Refusal(NOT_READY_NOW[why] || NOT_READY_NOW.gone, 'not_ready_now', 409);
const SEND_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** The body of a Send or a Skip, checked, and the note found waiting for that person: { key, account_id, site_id, n, entry }. */
async function waitingOne(env, b, { now, people, invited, quiet = false }) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Refusal('Send the note\'s key and the account.', 'bad_request');
  const { key, account_id, site_id } = b;
  if (typeof key !== 'string' || !AUTO_KEYS.includes(key)) throw new Refusal('That is not one of the notes.', 'bad_key');
  if (typeof account_id !== 'string' || !account_id || account_id.length > 120) throw new Refusal('There is no such account.', 'no_account', 404);
  if (!(site_id === undefined || site_id === null || (typeof site_id === 'string' && site_id && site_id.length <= 120))) throw new Refusal('That is not a site.', 'bad_request');
  if (autoNotesMode(env) === 'off') throw notReadyNow('off');
  const settings = await noteSettings(env);   // before migration 0030 this throws, and the route answers not_ready
  if (settings[key].mode !== 'ask') throw notReadyNow('not_ask');
  const acct = await env.kiln_cloud.prepare('SELECT id, notes_stopped_at FROM accounts WHERE id = ?').bind(account_id).first();
  if (!acct) throw new Refusal('There is no such account.', 'no_account', 404);
  if (acct.notes_stopped_at) throw new Refusal('They stopped Kiln\'s notes, so this one does not go.', 'stopped', 409);
  const world = typeof people === 'function' ? await people() : people;
  const entries = (world?.people || []).filter(e => e?.p?.id === account_id);
  const waiting = await notesWaiting(env, entries, { now, ending: world?.ending || {}, settings, invited });
  const n = waiting.find(w => w.key === key && (w.site_id || null) === (site_id || null));
  if (!n) {
    // Say why, as far as can be told: the once mark first (a double press lands here), then the pause and the rest.
    if (await onceHeld(env, onceKey(key, account_id, site_id), now)) throw notReadyNow('already');
    const entry = entries[0];
    const due = entry ? notesDue(entry, { now, ending: world?.ending || {} }).filter(d => d.key === key && (d.site_id || null) === (site_id || null)) : [];
    const said = due.length ? (await stillDue(env, account_id, due, { now, siteIds: (entry.p.sites || []).map(s => s.id) })).why : null;
    throw notReadyNow(said && said !== 'no_account' ? said : 'gone');
  }
  return { key, account_id, site_id: n.site_id, n, settings };
}

/**
 * POST /admin/cloud/notes/send, behind the operator's gate (cloud.js):
 * { key, account_id, site_id?, send_id, subject?, text? }. One note in `ask`
 * that waits for this person, sent now through noteMail as the job would send
 * it (same From, Reply-To, footer and stop headers), whatever the hours, with
 * the operator's words if given (checked as a save checks them; both empty =
 * Kiln's own, as the preview and the try read them), else the saved ones, else Kiln's. It takes the note's once mark, the 48-hour rest and
 * the hour and week caps as an automatic note does, and writes the job's
 * `wrote` line by 'kiln' with via 'approved'; rule 2's pause does not follow.
 * `send_id` is the press: a second press, at once or later, finds the once
 * mark taken and sends nothing (409 already_sent).
 * Answers { ok, key, account_id, site_id, subject, line }; never an address.
 */
export async function sendAsked(env, body, { now = Date.now(), people, origin = null, invited = null, trialDays = 7, dashboard = 'https://app.kilncms.com' } = {}) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  if (b && (typeof b.send_id !== 'string' || !SEND_ID_RE.test(b.send_id))) throw new Refusal('This note has no number of its own. Close it, open it again and send it from there.', 'bad_send_id');
  const given = b && (b.subject !== undefined || b.text !== undefined);
  const edited = given ? checkWords({ subject: b.subject ?? null, text: b.text ?? null }) : null;
  let found;
  try { found = await waitingOne(env, b, { now, people, invited }); }
  catch (e) {
    // A press that already sent it: the same answer as the operator's own notes give a second press.
    if (e?.code === 'not_ready_now' && b && await env.kiln_cloud.prepare(`SELECT 1 AS x FROM customer_log WHERE send_key = ? AND via = '${APPROVED_VIA}'`).bind(onceKey(b.key, b.account_id, b.site_id)).first()) throw new Refusal('That note was already sent.', 'already_sent', 409);
    throw e;
  }
  const { key, account_id, n, settings } = found;
  if (!customerMailOn(env) || !origin) throw new Refusal('This service cannot send a note: it has no mail binding, sender address or address of its own for the stop link.', 'no_mail', 503);
  const who = await notePerson(env, account_id);
  if (!who.address) throw new Refusal('Kiln has no address for this person, so nothing can be sent.', 'no_address');
  const site = n.site_id ? who.sites.find(s => s.id === n.site_id) : null;
  if (n.site_id && !site) throw notReadyNow('gone');
  const own = edited?.subject ? edited : !given ? settings[key] : null;
  // The same facts the job fills a note from (deliver), so the two cannot differ.
  const words = wordsFor(key, noteFacts(env, who, site || who.sites.find(s => s.status !== 'canceled') || who.sites[0] || null, { trialDays, dashboard: env.CLOUD_DASHBOARD || dashboard }), own);
  if (!words) throw new Refusal('Kiln\'s words for this note have a part in square brackets that only a person can fill: write your own words for it.', 'brackets');
  const token = (await env.kiln_cloud.prepare('SELECT notes_token FROM accounts WHERE id = ?').bind(account_id).first())?.notes_token || null;
  // One press at a time for one note: a press that comes while another is sending it is the same press (send's caps are taken
  // before its once mark, so thirty presses at once must not fill the hour's places while they find the mark taken).
  const db = env.kiln_cloud, press = `autoask:${onceKey(key, account_id, n.site_id)}`;
  if (!await take(db, press, { until: now + MIN, now })) throw new Refusal('That note is being sent already.', 'already_sent', 409);
  let r;
  try { r = await send(env, who, n, words, { now, origin, token, exempt: false, approved: true }); }
  finally { await giveBack(db, press).catch(() => {}); }
  if (r.sent) return { ok: true, key, account_id, site_id: n.site_id || null, subject: String(words.subject).replace(/[\r\n]+/g, ' ').trim(), line: r.line };
  if (r.reason === 'cap_hour' || r.reason === 'cap_week') throw new Refusal(r.reason === 'cap_hour' ? `Kiln sent ${AUTO_HOUR_MOST} automatic notes this hour. Send this one in the next hour.` : `They had ${AUTO_WEEK_MOST} automatic notes this week. This one can go when the week is over.`, 'too_many', 429);
  if (r.reason === 'send_failed') throw new Refusal('The mail binding did not take the note. Nothing was sent; it still waits for your Send.', 'not_sent', 502);
  if (r.reason === 'already' && await env.kiln_cloud.prepare(`SELECT 1 AS x FROM customer_log WHERE send_key = ? AND via = '${APPROVED_VIA}'`).bind(onceKey(key, account_id, n.site_id)).first()) throw new Refusal('That note was already sent.', 'already_sent', 409);
  throw notReadyNow(r.reason === 'resting' ? 'resting' : r.reason === 'already' ? 'already' : 'gone');
}

/**
 * POST /admin/cloud/notes/skip, behind the operator's gate: { key, account_id,
 * site_id? }. The note in `ask` waiting for this person will never go to them:
 * its once mark is taken with no mail, the line leaves the list, and a `note`
 * line by the operator says so (a `note` line is not an answer: no pause).
 * Answers { ok, key, account_id, site_id }.
 */
export async function skipNote(env, body, { now = Date.now(), people, invited = null } = {}) {
  const { key, account_id, n } = await waitingOne(env, body, { now, people, invited });
  if (!await take(env.kiln_cloud, onceKey(key, account_id, n.site_id), { until: now + FAR, now })) throw notReadyNow('already');
  if (cardOn(env)) {
    try { await addLine(env, { account_id, site_id: n.site_id, kind: 'note', text: `Skipped Kiln's note "${NOTE_LABEL_OF[key] || key}": it will not go to them`, by: 'operator', at: now }); }
    catch (e) { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); }
  }
  return { ok: true, key, account_id, site_id: n.site_id || null };
}
