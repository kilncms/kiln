/**
 * What a customer is asked, and what Kiln records by itself (migration 0029):
 * the seven settings that turn its pieces on, each read here and nowhere
 * else, and the answers a route gives while its piece is off or the database
 * is not ready. Nothing here reads or writes anything.
 *
 *   FIRST_QUESTIONS    three questions on a person's first visit, before their first site
 *   ADDRESS_CONFIRM    asking an account that has no address for one, and confirming it by its own link
 *   LEAVING_QUESTIONS  why a person stopped: the question after free days end, "ask for 7 more days",
 *                      and the reason given to Stripe on cancelling
 *   CAME_FROM_PAGES    the page of Kiln's a person landed on and the site that sent them
 *   EDITOR_DAYS        the days a site's editor was opened, and a count of its publishes
 *   SET_UP_FOR_ME      "send me your site's link": a person asks the operator to set their site up
 *                      (SET_UP_AUTOMATIC "on": the copy starts at once instead, as the person's own
 *                      copy button would start it, and only what could not start or failed goes to the
 *                      operator; a setting of this piece, not a switch of its own)
 *   OPERATOR_COPY      the operator copies a site in for a person, or runs a copy again
 *   AUTO_NOTES         Kiln sends each customer the note their stage calls for, by itself (auto-notes.js, migration 0030);
 *                      "mine" is a third value: the notes go only to the accounts the operator left off the list as
 *                      his own (the card's off_list "mine"), each treated as a new person, and to nobody else
 *   PROSPECTS          the box on kilncms.com: someone with no account leaves an address and is sent ONE email on how
 *                      Kiln would work for their site (prospects.js, migration 0032); off, POST /prospects/ask answers 404
 *   USAGE_RECEIVER     anonymous usage pings from copies of Kiln that people run themselves (POST /usage/ping),
 *                      and the daily public npm and GitHub numbers (usage.js, migration 0033)
 *   ONE_ACCOUNT        one person, one account: a Google sign-in whose address Google runs, or a link we emailed opened
 *                      in time, that matches exactly one account signs in to it and adds the way (cloud.js, joins.js)
 *   OWN_HOST_MOVE      bring your own host (own-host.js, migration 0035): a copy keeps the plan and host chosen in the
 *                      wizard, a kept site may pay the Kiln Cloud price at checkout when its host publishes from GitHub,
 *                      and a kept site paid at that price is marked as waiting for its move; /cloud/me says so. A paid
 *                      one moves into the person's own GitHub (own-move.js, migration 0036). "test" is a third value:
 *                      on only for the accounts the operator left off the list as his own (his test accounts)
 *   CARD_FAILED_NOTE   one email to the customer, by itself, when a charge fails (card-failed.js)
 *   WAITING_NOTICES    one email to a site's owner when suggestions or comments wait for them, and the count on the site's card
 *                      in the dashboard (waiting-notices.js, migration 0047)
 *
 * Each is on only when its setting is exactly "on", there is a database, and
 * what it stands on is there too (said at each below). While one is off its
 * piece writes and reads nothing: a customer's route answers OFF, an
 * operator's route NOT_RECORDING, and /cloud/me leaves the piece's field out.
 * On a database migration 0029 has not reached, a customer's route answers
 * NOT_READY. A page says "saved" or "sent" only when `recorded` is true.
 */
import { customerMailOn, operatorFirst } from './mail.js';
import { cardOn } from './customer-card.js';
import { bringOn } from './bring.js';

/** The settings, in the order above. */
export const ENGAGE_SWITCHES = Object.freeze(['FIRST_QUESTIONS', 'ADDRESS_CONFIRM', 'LEAVING_QUESTIONS', 'CAME_FROM_PAGES', 'EDITOR_DAYS', 'SET_UP_FOR_ME', 'OPERATOR_COPY', 'AUTO_NOTES', 'REPLIES_IN', 'PROSPECTS', 'CARD_EARLY', 'USAGE_RECEIVER', 'ONE_ACCOUNT', 'OWN_HOST_MOVE', 'FORMS', 'CARD_FAILED_NOTE', 'WAITING_NOTICES']);

const set = (env, name) => String(env?.[name] || '').trim() === 'on' && !!env?.kiln_cloud;

export const firstQuestionsOn = (env) => set(env, 'FIRST_QUESTIONS');
/** Needs customer mail: the link that confirms an address is sent to it. */
export const addressConfirmOn = (env) => set(env, 'ADDRESS_CONFIRM') && customerMailOn(env);
/** Needs the customer card: the answers are lines of its log and fields of the card. */
export const leavingQuestionsOn = (env) => set(env, 'LEAVING_QUESTIONS') && cardOn(env);
/** Needs the campaign tags: the page and the sending site arrive with them, on the same route. */
export const cameFromPagesOn = (env) => set(env, 'CAME_FROM_PAGES') && String(env?.CAMPAIGN_TAGS || '').trim() === 'on';
export const editorDaysOn = (env) => set(env, 'EDITOR_DAYS');
/** Needs the customer card (the request is a line of its log), the operator's name (the page says who will do it) and the copying of sites. */
export const setUpForMeOn = (env) => set(env, 'SET_UP_FOR_ME') && cardOn(env) && !!operatorFirst(env) && bringOn(env);
/**
 * "Set it up for me" copies the site in at once (asks.js askedSetUp): the same start as the person's own copy
 * button, with the same checks, limits and free days. Off, the ask is a line for the operator, as before.
 */
export const setUpAutomaticOn = (env) => setUpForMeOn(env) && String(env?.SET_UP_AUTOMATIC || '').trim() === 'on';
/** Needs the copying of sites. */
export const operatorCopyOn = (env) => set(env, 'OPERATOR_COPY') && bringOn(env);
/**
 * The automatic notes: 'on' (everybody the rules allow), 'mine' (only the accounts the operator left off the list
 * as his own, to try the notes on production with nobody else written to) or 'off'. Any other value is 'off'.
 * Needs the customer card (each note is a line of its log), customer mail (the sender) and the operator's name
 * (the notes are signed with it).
 */
export const autoNotesMode = (env) => {
  const v = String(env?.AUTO_NOTES || '').trim();
  if ((v !== 'on' && v !== 'mine') || !env?.kiln_cloud || !cardOn(env) || !customerMailOn(env) || !operatorFirst(env)) return 'off';
  return v;
};
/** The notes go to everybody the rules allow. Only "on": in "mine" the operator's list and morning mail stay as they are. */
export const autoNotesOn = (env) => autoNotesMode(env) === 'on';
/** Replies coming back into Kiln (replies-in.js): needs the customer card (a reply is a line of its log). Off, the email handler only forwards. */
export const repliesInOn = (env) => set(env, 'REPLIES_IN') && cardOn(env);
/** Usage pings and the daily public numbers (usage.js). Off: POST /usage/ping answers 404 and nothing is fetched. */
export const usageReceiverOn = (env) => set(env, 'USAGE_RECEIVER');

/**
 * The box on kilncms.com (prospects.js). Needs customer mail (the sender) and the operator's name (the email is signed
 * with it); the route also needs the TURNSTILE_SECRET secret, and answers 503 without it.
 */
export const prospectsOn = (env) => set(env, 'PROSPECTS') && customerMailOn(env) && !!operatorFirst(env);
/** Ask for the card once a site's first change is published, and charge nothing until its free days end: Checkout asks Stripe for a trial to that day (cloud.js cardEarlyChargesOn, billing.js). Off: Checkout charges at once, as before. */
export const cardEarlyOn = (env) => set(env, 'CARD_EARLY');
/** One email to the customer when a charge fails (card-failed.js). Needs customer mail (the sender). Off: only the operator hears, as before. */
export const cardFailedNoteOn = (env) => set(env, 'CARD_FAILED_NOTE') && customerMailOn(env);
/** What waits for a site's owner is counted and told (waiting-notices.js). The count needs no customer mail; the email does, and sendWaiting asks. */
export const waitingNoticesOn = (env) => set(env, 'WAITING_NOTICES');
/** One person, one account (cloud.js, joins.js): a Google sign-in or an emailed link with a proved address joins the one account that has it. */
export const oneAccountOn = (env) => set(env, 'ONE_ACCOUNT');
/**
 * Bring your own host (cloud.js, own-host.js, own-move.js): the chosen plan and host are kept, $4.99 is sold for a kept
 * site whose host publishes from GitHub, and a paid one moves into the person's own GitHub. 'on' (everybody), 'test'
 * (only the accounts the operator left off the list as his own: the card's off_list "mine", his test accounts) or
 * 'off'. Any other value is 'off'.
 */
export const ownHostMoveMode = (env) => {
  const v = String(env?.OWN_HOST_MOVE || '').trim();
  return (v === 'on' || v === 'test') && !!env?.kiln_cloud ? v : 'off';
};
/** On for everybody. */
export const ownHostMoveOn = (env) => ownHostMoveMode(env) === 'on';
/** On for this account: 'on', or 'test' and the account is one of the operator's test accounts. Off reads nothing. */
export async function ownHostMoveFor(env, accountId) {
  const mode = ownHostMoveMode(env);
  if (mode === 'on') return true;
  if (mode !== 'test' || !accountId) return false;
  try { return (await env.kiln_cloud.prepare('SELECT off_list FROM customer_card WHERE account_id = ?').bind(String(accountId)).first())?.off_list === 'mine'; }
  catch { return false; }
}

/** A customer's route while its piece is off: nothing was read or written. */
export const OFF = Object.freeze({ ok: true, recorded: false, reason: 'off' });
/** A customer's route on a database migration 0029 has not reached. */
export const NOT_READY = Object.freeze({ ok: true, recorded: false, reason: 'not_ready' });
/** An operator's route while its piece is off. */
export const NOT_RECORDING = Object.freeze({ ok: true, recording: false });

/** True for the error a database gives when migration 0029 has not reached it: a column or a table it does not have. */
export const notReady = (e) => /no such (column|table)/i.test(String(e?.message || e));

/** The one host forms answer on: FORMS_ORIGIN's. null when it is not set; false when it is set but is not an https address with no path (forms then stay off). */
export function formsHost(env) {
  const v = String(env?.FORMS_ORIGIN || '').trim();
  if (!v) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash ? u.host.toLowerCase() : false; }
  catch { return false; }
}
/**
 * Whether FORMS_ORIGIN lets forms go on. A service with hosting (HOSTING_SERVICE_URL set: Kiln Cloud) must have
 * FORMS_ORIGIN as a host of its own, never the service's own host, so the words customers write (thank-you text,
 * form names) never show on the sign-in host; unset, the same host, or a HOSTING_SERVICE_URL that cannot be read
 * keeps forms off. A service without hosting may leave FORMS_ORIGIN unset (forms then answer on its own address).
 * A FORMS_ORIGIN that is not a usable address keeps forms off everywhere.
 */
export function formsHostFits(env) {
  const own = formsHost(env);
  if (own === false) return false;
  const service = String(env?.HOSTING_SERVICE_URL || '').trim();
  if (!service) return true;
  let host;
  try { host = new URL(service).host.toLowerCase(); } catch { return false; }
  return !!own && own !== host;
}
/** Forms on customers' sites (forms.js): FORMS is "on", there is a database, customer mail, the Turnstile widget's two keys, and FORMS_ORIGIN fits (formsHostFits). */
export const formsOn = (env) => set(env, 'FORMS') && customerMailOn(env) && !!String(env?.FORMS_TURNSTILE_SECRET || '').trim() && !!String(env?.FORMS_TURNSTILE_SITE_KEY || '').trim() && formsHostFits(env);
/**
 * Extra addresses for a form's entries (forms.js, form_recipients): FORMS_RECIPIENTS is "on" and forms are on. Off,
 * the dashboard offers none, none can be added or confirmed, and entries are emailed to the owner only; stop links
 * still work. Not in ENGAGE_SWITCHES: it stands on FORMS, which that list's test keeps apart.
 */
export const formsRecipientsOn = (env) => formsOn(env) && set(env, 'FORMS_RECIPIENTS');
