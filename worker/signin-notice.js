/**
 * A notice when a way to sign in is added to an account or taken off it
 * (review of one account, L6): one short mail to the account's own address
 * (and, for a removed Google or email way, to that address too), and a line
 * on the customer's card.
 *
 * It is a service mail with its own setting on the operator's notes page
 * (Auto, Ask or Off), Ask until the operator turns it to Auto:
 *   Auto: sent at once, whatever the automatic notes' hours, rest, caps and
 *         stop link say (it is about the account's safety, so it carries no
 *         stop link either).
 *   Ask:  the change waits (KV `signinwait:<account>`, SIGNIN_WAIT_DAYS) as a
 *         note ready on the operator's page, with Send and Skip. More changes
 *         before the Send join it, so one mail says them all.
 *   Off:  only the card line.
 * A notice in Auto that could not be sent waits the same way, so it is not lost.
 * Never for the operator's own account.
 */
import { take, giveBack } from './gates.js';
import { addLine, dropLine, cardOn, operatorTimeZone, Refusal } from './customer-card.js';
import { notePerson, noteFacts, operatorName } from './operator-write.js';
import { mailAddress, customerMailOn, POSTAL } from './mail.js';
import { noteSettings, wordsFor, checkWords } from './auto-notes.js';

export const SIGNIN_NOTE = 'signin_changed';
/** A notice in Ask waits this long for the operator's Send, then it is old news. */
export const SIGNIN_WAIT_DAYS = 7;
/** At most this many changes in one notice (the newest are kept). */
export const SIGNIN_CHANGES_MOST = 5;
const DAY = 24 * 3600 * 1000;
const FAR = 3650 * DAY;
const WAIT = 'signinwait:';
const KINDS = Object.freeze(['github', 'google', 'email']);
const SEND_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** The way in words for the mail and the card: "GitHub (@ada)", "Google (ada@gmail.com)", "the email address ada@example.com". */
export function wayWord(kind, label) {
  let l = String(label || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  if (['github', 'google'].includes(l.toLowerCase())) l = '';   // waysOf's label when it knows no login or address
  if (kind === 'github') return l ? `GitHub (${l.startsWith('@') ? l : `@${l}`})` : 'GitHub';
  if (kind === 'google') return l ? `Google (${l})` : 'Google';
  return l ? `the email address ${l}` : 'an email address';
}

/** "Monday, December 7, 2026 at 4:05 PM EST", in the operator's time zone. */
export function whenWords(ms, timeZone = 'America/New_York') {
  const at = new Date(Number(ms) || Date.now());
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(at).replace(/ /g, ' ');
  } catch { return at.toUTCString(); }
}

async function modeOf(env) {
  try { return (await noteSettings(env))[SIGNIN_NOTE]?.mode || 'ask'; } catch { return 'ask'; }
}

/** The notice waiting for one account, or null. */
export async function signinRecord(env, accountId) {
  if (typeof accountId !== 'string' || !accountId || accountId.length > 120) return null;
  try { return (await env.KILN.get(`${WAIT}${accountId}`, 'json')) || null; } catch { return null; }
}

async function keepWaiting(env, accountId, change, also) {
  const was = await signinRecord(env, accountId);
  const changes = [...(was?.changes || []), change].slice(-SIGNIN_CHANGES_MOST);
  const rec = { at: Number(was?.at) || change.at, changes, also: [...new Set([...(was?.also || []), ...(also ? [also] : [])])].slice(0, 3) };
  await env.KILN.put(`${WAIT}${accountId}`, JSON.stringify(rec), { expirationTtl: SIGNIN_WAIT_DAYS * 24 * 3600 });
  return rec;
}

/**
 * A way to sign in was added (`change` 'added') or taken off ('removed'):
 * `kind` github, google or email, `label` its login or address. `opId` is the
 * operator's account (cloud.js operatorAccountId): nothing at all for it.
 * Answers what happened; throws only what the database or KV throws.
 */
export async function signinChanged(env, accountId, { change, kind, label = null, at = Date.now(), opId = null, dashboard = 'https://app.kilncms.com' } = {}) {
  if (!env?.kiln_cloud || !env?.KILN || typeof accountId !== 'string' || !accountId) return { noticed: false, reason: 'no_account' };
  if (!['added', 'removed'].includes(change) || !KINDS.includes(kind)) return { noticed: false, reason: 'bad_change' };
  if (opId && opId === accountId) return { noticed: false, reason: 'operator' };
  const way = wayWord(kind, label);
  if (cardOn(env)) {
    try { await addLine(env, { account_id: accountId, kind: 'note', text: change === 'added' ? `A way to sign in was added: ${way}` : `A way to sign in was removed: ${way}`, by: 'kiln', at }); }
    catch (e) { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); }
  }
  const mode = await modeOf(env);
  if (mode === 'off') return { noticed: true, mode };
  // A removed Google or email way hears about it at that address too: it may be the person's own.
  const also = change === 'removed' && kind !== 'github' ? mailAddress(label) : null;
  const rec = await keepWaiting(env, accountId, { change, kind, label: String(label || '').slice(0, 200) || null, at }, also);
  if (mode === 'ask') return { noticed: true, mode, waiting: true };
  try {
    let r = await sendSignin(env, accountId, rec, { now: at, via: 'auto', dashboard });
    if (r.reason === 'already' && Number(rec.at) !== at) {
      // The notice this change was added to was being sent at that moment, without it: it goes in one of its own.
      const own = { at, changes: rec.changes.slice(-1), also: also ? [also] : [] };
      await env.KILN.put(`${WAIT}${accountId}`, JSON.stringify(own), { expirationTtl: SIGNIN_WAIT_DAYS * 24 * 3600 });
      r = await sendSignin(env, accountId, own, { now: at, via: 'auto', dashboard });
    }
    return { noticed: true, mode, ...r };
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'signin_notice_not_sent', detail: String(e?.message || e).slice(0, 160) }));
    return { noticed: true, mode, sent: false, reason: 'send_failed', waiting: true };
  }
}

/** The facts of a notice for draftFor (operator-write.js `signin_changed`). */
function signinFacts(env, rec) {
  const tz = operatorTimeZone(env);
  return { changes: (rec?.changes || []).map(c => ({ change: c.change, way: wayWord(c.kind, c.label), when: whenWords(c.at, tz) })) };
}

/** The notice's words for this account: { subject, text } (no footer), the operator's edit when given, or null. */
export async function signinWords(env, accountId, rec, { dashboard = 'https://app.kilncms.com', own = null } = {}) {
  const who = await notePerson(env, accountId);
  const facts = { ...noteFacts(env, who, null, { trialDays: 7, dashboard }), dashboard, signin: signinFacts(env, rec) };
  return { who, words: wordsFor(SIGNIN_NOTE, facts, own) };
}

/**
 * Sends the notice `rec` once (gates `auto:signin_changed:<account>:<rec.at>`):
 * to the account's address and the removed ways' addresses, from the
 * operator's name, the postal address under it and no stop link. A `wrote`
 * line by kiln (`via` auto or approved) is the card's record; the waiting
 * notice is cleared. Answers { sent, reason?, subject?, line? }.
 */
async function sendSignin(env, accountId, rec, { now, via, dashboard, own = null }) {
  if (!customerMailOn(env)) return { sent: false, reason: 'no_mail' };
  const { who, words } = await signinWords(env, accountId, rec, { dashboard, own });
  if (!words) return { sent: false, reason: 'brackets' };
  const to = [...new Set([who.address, ...(rec.also || [])].map(a => mailAddress(a)).filter(Boolean))];
  if (!to.length) return { sent: false, reason: 'no_address' };
  const db = env.kiln_cloud, once = `auto:${SIGNIN_NOTE}:${accountId}:${Number(rec.at) || 0}`;
  if (!await take(db, once, { until: now + FAR, now })) { await env.KILN.delete(`${WAIT}${accountId}`).catch(() => {}); return { sent: false, reason: 'already' }; }
  const subject = String(words.subject).replace(/[\r\n]+/g, ' ').trim();
  const text = `${words.text}\n\n${POSTAL}`;
  const fromEmail = mailAddress(env?.CUSTOMER_MAIL_FROM);
  const fromName = String(operatorName(env) || '').replace(/[\r\n<>"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Kiln';
  const replyTo = mailAddress(env?.CUSTOMER_MAIL_REPLY_TO) || fromEmail;
  let line = null;
  try { if (cardOn(env)) line = await addLine(env, { account_id: accountId, kind: 'wrote', text: `${subject}\n\n${text}`, by: 'kiln', via, send_key: once, at: now }); }
  catch (e) { await giveBack(db, once).catch(() => {}); throw e; }
  try {
    for (const address of to) await env.NOTIFY.send({ to: address, from: { email: fromEmail, name: fromName }, replyTo, subject, text });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'signin_notice_send_failed', detail: String(e?.message || e).slice(0, 160) }));
    if (line) { try { await dropLine(env, line.id); } catch { /* the line stays: the card shows a notice that did not go */ } }
    await giveBack(db, once).catch(() => {});
    return { sent: false, reason: 'send_failed' };
  }
  await env.KILN.delete(`${WAIT}${accountId}`).catch(() => {});
  return { sent: true, subject, line: line?.id ?? null, to: to.length };
}

/** The notices waiting for the operator's Send, as notesWaiting gives notes: [{ key, account_id, site_id, base, due }]. */
export async function signinWaiting(env) {
  if (!env?.KILN?.list) return [];
  const out = [];
  let cursor;
  do {
    const page = await env.KILN.list({ prefix: WAIT, ...(cursor ? { cursor } : {}) });
    for (const k of page?.keys || []) {
      const id = k.name.slice(WAIT.length);
      const rec = await signinRecord(env, id);
      if (rec?.changes?.length) out.push({ key: SIGNIN_NOTE, account_id: id, site_id: null, base: Number(rec.at) || 0, due: Number(rec.at) || 0 });
    }
    cursor = page && !page.list_complete ? page.cursor : null;
  } while (cursor);
  return out;
}

const gone = () => new Refusal('This notice is not waiting any more: it was sent or skipped, or its 7 days passed.', 'not_ready_now', 409);

/** POST /admin/cloud/notes/send for this notice: { key, account_id, send_id, subject?, text? }. */
export async function sendSigninAsked(env, body, { now = Date.now(), dashboard = 'https://app.kilncms.com' } = {}) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  if (typeof b.send_id !== 'string' || !SEND_ID_RE.test(b.send_id)) throw new Refusal('This note has no number of its own. Close it, open it again and send it from there.', 'bad_send_id');
  const given = b.subject !== undefined || b.text !== undefined;
  const edited = given ? checkWords({ subject: b.subject ?? null, text: b.text ?? null }) : null;
  const rec = await signinRecord(env, b.account_id);
  if (!rec?.changes?.length) throw gone();
  if (!customerMailOn(env)) throw new Refusal('This service cannot send a note: it has no mail binding or sender address.', 'no_mail', 503);
  const press = `autoask:auto:${SIGNIN_NOTE}:${b.account_id}`;
  if (!await take(env.kiln_cloud, press, { until: now + 60 * 1000, now })) throw new Refusal('That note is being sent already.', 'already_sent', 409);
  let r;
  try { r = await sendSignin(env, b.account_id, rec, { now, via: 'approved', dashboard, own: edited?.subject ? edited : null }); }
  finally { await giveBack(env.kiln_cloud, press).catch(() => {}); }
  if (r.sent) return { ok: true, key: SIGNIN_NOTE, account_id: b.account_id, site_id: null, subject: r.subject, line: r.line };
  if (r.reason === 'already') throw new Refusal('That note was already sent.', 'already_sent', 409);
  if (r.reason === 'no_address') throw new Refusal('Kiln has no address for this person, so nothing can be sent.', 'no_address');
  if (r.reason === 'brackets') throw new Refusal('These words have a part in square brackets that only a person can fill.', 'brackets');
  if (r.reason === 'no_mail') throw new Refusal('This service cannot send a note: it has no mail binding or sender address.', 'no_mail', 503);
  throw new Refusal('The mail binding did not take the note. Nothing was sent; it still waits for your Send.', 'not_sent', 502);
}

/** POST /admin/cloud/notes/skip for this notice: { key, account_id }. It will not go; a note line by the operator says so. */
export async function skipSigninAsked(env, body, { now = Date.now() } = {}) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const rec = await signinRecord(env, b.account_id);
  if (!rec?.changes?.length) throw gone();
  await take(env.kiln_cloud, `auto:${SIGNIN_NOTE}:${b.account_id}:${Number(rec.at) || 0}`, { until: now + FAR, now });
  await env.KILN.delete(`${WAIT}${b.account_id}`);
  if (cardOn(env)) {
    try { await addLine(env, { account_id: b.account_id, kind: 'note', text: 'Skipped Kiln\'s notice "Sign-in changed": it will not go to them', by: 'operator', at: now }); }
    catch (e) { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); }
  }
  return { ok: true, key: SIGNIN_NOTE, account_id: b.account_id, site_id: null };
}
