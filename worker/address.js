/**
 * An address for an account that has none.
 *
 * Someone who signs in with GitHub may have no email address Kiln can see,
 * and then Kiln cannot tell them when their free days are about to end. The
 * dashboard asks for one. While the ADDRESS_CONFIRM setting is "on"
 * (engage.js, addressConfirmOn) an address a person types is used for
 * nothing until they have opened a link sent to it and pressed Confirm:
 *
 *   · It waits in `email_pending` (migration 0029). `email`, the address
 *     Kiln writes to (mail.js, addressSql), is not touched.
 *   · One email goes to it, with a link that works once, for 24 hours. The
 *     link's record is the sign-in link's (`elink:<sha256(token)>` in the
 *     key-value store) with `for: 'address'`, the account and the address.
 *     It signs nobody in: the page it opens has one Confirm button, and
 *     pressing it moves the address to `email`. No session is needed and
 *     none is made, so the link can be opened on any device.
 *   · Only the newest request counts: the link confirms only while the
 *     account's waiting address and the moment it was asked are still the
 *     record's. Asking again, or taking the address away, makes every
 *     earlier link confirm nothing.
 *   · An account that signed in with Google or by email already has a
 *     confirmed address. It is refused before this file is asked (cloud.js),
 *     and the confirming statement leaves such an account alone as well.
 *   · So that the form cannot be used to write to strangers: one email to an
 *     address from an account in ten minutes, five emails a day from an
 *     account, and no more to an address that was sent eight of Kiln's links
 *     in a day (the count the sign-in links keep, EMAIL_LINKS_PER_DAY).
 *   · An address that waited 30 days is cleared (prunePendingAddresses).
 *
 * The address is where Kiln writes. It is never a way in: sign-in by email
 * looks at `signin_email` only, so two accounts may hold the same address.
 *
 * Off, nothing here reads, writes or says anything: the dashboard's route
 * sets the address at once, as it always did.
 */
import { addressConfirmOn, formsOn, notReady, NOT_READY } from './engage.js';
import { accountAddress, addressSql, mailAddress, sendMail, signInLinkMail } from './mail.js';
import { noteActivity } from './activity.js';
import { take, giveBack } from './gates.js';

const DAY = 86400e3;
/** How long the link in the email works. It makes no session, so it may live longer than a sign-in link. */
export const ADDRESS_LINK_HOURS = 24;
/** Emails an account may have sent in one day (UTC), whatever the addresses. */
export const ADDRESS_ASKS_PER_DAY = 5;
/** After an email went to an address from an account, the next one to the same address waits this long. */
export const ADDRESS_AGAIN_MINUTES = 10;
/** A waiting address nobody confirmed is cleared after this many days. */
export const ADDRESS_PENDING_DAYS = 30;
/**
 * The links Kiln sends one address in any 24 hours, counted for the address
 * whoever asks (`ecountday:<sha256(address)>`). The sign-in links count here
 * and past it carry no code (index.js); a link to confirm an address counts
 * here too, and past it is not sent.
 */
export const EMAIL_LINKS_PER_DAY = 8;

const SENTENCES = {
  bad_address: 'That does not look like an email address. Please check it and try again.',
  asked_often: 'Kiln has sent several of these today. Try again tomorrow, or write to hello@kilncms.com.',
  just_sent: `Kiln sent an email to that address a few minutes ago. Open the link in it, or try again in ${ADDRESS_AGAIN_MINUTES} minutes.`,
  sent_before: `Kiln sent an email to that address a few minutes ago, and its link no longer works. Type the address again in ${ADDRESS_AGAIN_MINUTES} minutes, and a new one comes.`,
  not_sent: 'Kiln could not send the email just now. Nothing was changed. Try again in a minute.',
  try_again: 'That could not be saved just now. Try again in a minute.',
};
const refuse = (status, code) => ({ status, body: { error: SENTENCES[code], code } });

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (bytes) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256Hex = async (s) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)))));
const same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

/**
 * `address` of `/cloud/me`: `{ ask, pending, confirmed }`, or null while the
 * setting is off or migration 0029 has not reached the database (the
 * dashboard then draws as it did). `ask`: Kiln has no address to write to
 * and the person can give one. `pending`: the address waiting for its link,
 * or null. `confirmed`: the address in use is known to be the person's, by
 * Google, by an email sign-in or by this file's link.
 */
export async function addressFor(env, accountId) {
  if (!addressConfirmOn(env)) return null;
  try {
    const row = await env.kiln_cloud.prepare('SELECT email, email_pending, email_confirmed_at, google_sub, signin_email FROM accounts WHERE id = ?').bind(accountId).first();
    if (!row) return null;
    const signed = !!(row.google_sub || row.signin_email);
    const inUse = await accountAddress(env, accountId);
    return { ask: !inUse && !signed, pending: signed ? null : row.email_pending || null, confirmed: !!inUse && (signed || !!row.email_confirmed_at) };
  } catch { return null; }
}

/**
 * POST /cloud/account {email} while the setting is on, for an account that
 * signed in with GitHub (cloud.js has refused the others). Answers
 * `{ status, body }`.
 *
 *   · `""` or null takes the address away: the one in use, the one waiting
 *     and the mark of its confirmation, at once.
 *   · The address already in use and confirmed: nothing is sent, and one
 *     that was waiting to replace it waits no longer. In use and never
 *     confirmed (from a GitHub profile, or typed into the payment page):
 *     while FORMS is on, the link is sent to confirm it, as for any other
 *     address, and it stays in use meanwhile (form entries are emailed only
 *     to a confirmed address, and the Forms section asks for this). While
 *     FORMS is off, nothing is sent, as before forms.
 *   · Any other address: one email with the link, then it waits. The answer
 *     has `pending` and `email`, the address still in use or null.
 *
 * `origin`: this service's own address, where the link opens.
 */
export async function askAddress(env, accountId, sent, { origin, now = Date.now() } = {}) {
  const db = env.kiln_cloud, kv = env.KILN;
  const taking = sent === '' || sent === null;
  const clean = taking || typeof sent !== 'string' ? null : mailAddress(sent);
  if (!taking && !clean) return refuse(400, 'bad_address');
  let row;
  try { row = await db.prepare('SELECT email, email_pending, email_pending_at, email_confirmed_at FROM accounts WHERE id = ?').bind(accountId).first(); }
  catch (e) {
    if (!notReady(e)) return refuse(503, 'try_again');
    // Migration 0029 has not reached this database: there is nowhere for an address to wait, and one that was
    // not confirmed is not used. Taking the address in use away needs none of the new columns.
    if (!taking) return { status: 200, body: NOT_READY };
    try { await db.prepare('UPDATE accounts SET email = NULL WHERE id = ?').bind(accountId).run(); } catch { return refuse(503, 'try_again'); }
    return { status: 200, body: { ok: true, email: null, pending: null } };
  }
  if (!row) return { status: 404, body: { error: 'not found' } };
  try {
    if (taking) {
      await db.prepare('UPDATE accounts SET email = NULL, email_pending = NULL, email_pending_at = NULL, email_confirmed_at = NULL WHERE id = ?').bind(accountId).run();
      return { status: 200, body: { ok: true, email: null, pending: null } };
    }
    if (same(row.email, clean) && (row.email_confirmed_at || !formsOn(env))) {
      if (row.email_pending) await db.prepare('UPDATE accounts SET email_pending = NULL, email_pending_at = NULL WHERE id = ?').bind(accountId).run();
      return { status: 200, body: { ok: true, email: row.email, pending: null } };
    }
  } catch { return refuse(503, 'try_again'); }

  // The counts. Each is taken before anything is sent, and each is one statement that checks and writes together
  // (gates.js), so requests that arrive at the same moment cannot all read the old count. A count that cannot be
  // taken sends nothing: these are what keep the form from writing to a stranger again and again.
  const scrambled = await sha256Hex(clean.toLowerCase());
  const againKey = `addr-again:${accountId}:${scrambled}`;
  const askedKey = `addr-asks:${accountId}:${new Date(now).toISOString().slice(0, 10)}`;
  const linksKey = `addr-links:${scrambled}`;
  const dayKey = `ecountday:${scrambled}`;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const linkKey = `elink:${await sha256Hex(token)}`;
  const ttl = (until) => ({ expirationTtl: Math.max(60, Math.ceil((until - now) / 1000)) });
  const taken = [];
  const back = async () => { for (const key of taken.splice(0)) await giveBack(db, key).catch(() => {}); };
  let today;
  try {
    if (!(await take(db, againKey, { until: now + ADDRESS_AGAIN_MINUTES * 60e3, now }))) {
      // Its link still works while this address is the one that waits. Read again: an ask at the same moment may just have
      // put it there. With another address waiting or in use since, that link confirms nothing, and the sentence says so.
      const as = await db.prepare('SELECT email, email_pending FROM accounts WHERE id = ?').bind(accountId).first() || row;
      return refuse(429, same(as.email_pending, clean) || (!as.email_pending && !as.email) ? 'just_sent' : 'sent_before');
    }
    taken.push(againKey);
    for (const [key, most, until] of [[askedKey, ADDRESS_ASKS_PER_DAY, now + 2 * DAY], [linksKey, EMAIL_LINKS_PER_DAY, now + DAY]]) {
      if (!(await take(db, key, { most, until, now }))) { await back(); return refuse(429, 'asked_often'); }
      taken.push(key);
    }
    // The sign-in links keep their own count of an address's day in the key-value store (index.js). A link to
    // confirm is not sent past that count either, and is counted there, so that the sign-in links see these too.
    const wasToday = await kv.get(dayKey, 'json');
    today = wasToday && wasToday.until > now ? wasToday : { n: 0, until: now + DAY };
    if (today.n >= EMAIL_LINKS_PER_DAY) { await back(); return refuse(429, 'asked_often'); }
    await Promise.all([
      kv.put(dayKey, JSON.stringify({ n: today.n + 1, until: today.until }), ttl(today.until)),
      kv.put(linkKey, JSON.stringify({ for: 'address', account_id: accountId, email: clean, at: now, exp: now + ADDRESS_LINK_HOURS * 3600e3 }), { expirationTtl: ADDRESS_LINK_HOURS * 3600 }),
    ]);
  } catch { await back(); return refuse(503, 'not_sent'); }

  const base = String(origin || '').replace(/\/+$/, '');
  const went = await sendMail(env, clean, signInLinkMail({ confirm: true, hours: ADDRESS_LINK_HOURS, link: `${base}/email/open?t=${token}&for=address` }));
  let kept = false;
  if (went && went.ok) {
    try { await db.prepare('UPDATE accounts SET email_pending = ?, email_pending_at = ? WHERE id = ?').bind(clean, now, accountId).run(); kept = true; } catch { kept = false; }
  }
  if (!kept) {
    // Nothing is kept: the link's record goes, and an email that did not leave is not counted. One that left and
    // could not be kept stays counted, and only the ten minutes' wait is given back so the person can try again.
    await kv.delete(linkKey).catch(() => {});
    if (went && went.ok) await giveBack(db, againKey).catch(() => {});
    else {
      await back();
      await kv.put(dayKey, JSON.stringify(today), ttl(today.until)).catch(() => {});
    }
    return refuse(503, 'not_sent');
  }
  return { status: 200, body: { ok: true, pending: clean, email: row.email || null } };
}

/** Whether a link's record is one of this file's and can still be used. */
export function addressLinkOpen(env, rec, now = Date.now()) {
  return addressConfirmOn(env) && !!rec && rec.for === 'address' && typeof rec.account_id === 'string' && !!rec.account_id
    && typeof rec.email === 'string' && mailAddress(rec.email) === rec.email && Number.isFinite(rec.at) && rec.exp > now;
}

/**
 * The Confirm button of the link's page was pressed. `confirmed`: the
 * address is now the one Kiln writes to. `not_newest`: the account asked
 * again since, took the address away, or is one that Google or an email
 * sign-in gave its address; nothing changed. `gone`: not a link that can be
 * used. `try_again`: the database's trouble of the moment; nothing changed
 * and the link still works.
 */
export async function confirmAddress(env, rec, { now = Date.now() } = {}) {
  if (!addressLinkOpen(env, rec, now)) return 'gone';
  try {
    const r = await env.kiln_cloud.prepare(
      'UPDATE accounts SET email = ?, email_confirmed_at = ?, email_pending = NULL, email_pending_at = NULL WHERE id = ? AND email_pending = ? AND email_pending_at = ? AND google_sub IS NULL AND signin_email IS NULL',
    ).bind(rec.email, now, rec.account_id, rec.email, rec.at).run();
    if (!(r && r.meta && r.meta.changes)) return 'not_newest';
  } catch (e) { return notReady(e) ? 'gone' : 'try_again'; }
  try { await noteActivity(env, { account_id: rec.account_id, kind: 'address_confirmed', by: 'person' }); } catch { /* the address is confirmed all the same */ }   // never the address
  return 'confirmed';
}

/** What the link's pages say (index.js draws them in the service's own frame). `dash`: the dashboard's address. */
export const addressPages = Object.freeze({
  ask: (rec, token) => `<h1>Confirm ${esc(rec.email)} for your Kiln account</h1>
    <p>Press Confirm to use this address. We write to you about your own site and how it's going. Every note has a link that stops them.</p>
    <form method="post" action="/email/open"><input type="hidden" name="t" value="${esc(token)}"><input type="hidden" name="for" value="address">
      <p><button class="btn" type="submit">Confirm</button></p>
    </form>`,
  done: (rec, dash) => `<h1>Confirmed</h1>
    <p>Kiln now writes to ${esc(rec.email)} about your sites.</p>
    <p><a class="btn" href="${esc(dash)}">Go to your dashboard</a></p>`,
  gone: (dash) => `<h1>This link no longer works</h1>
    <p>A link to confirm an email address works once, for ${ADDRESS_LINK_HOURS} hours. This one has been used or has run out. Nothing was changed.</p>
    <p>To get a new one, give the address again on your Kiln dashboard.</p>
    <p><a class="btn" href="${esc(dash)}">Go to your dashboard</a></p>`,
  notNewest: (dash) => `<h1>This link is no longer the newest</h1>
    <p>Open the newest email from Kiln. Nothing was changed.</p>
    <p><a class="btn" href="${esc(dash)}">Go to your dashboard</a></p>`,
  tryAgain: () => `<h1>That did not work just now</h1>
    <p>Nothing was changed. Open the link in the email again in a minute.</p>`,
});

/**
 * The overview's customers, each with `address_state` and `address_pending`.
 * The state is of the address Kiln writes to: `confirmed` (by Google, an
 * email sign-in or its own link) or `unconfirmed` (in use, never confirmed);
 * with none in use, `pending` (one is waiting for its link) or `none`.
 * `address_pending` is the waiting address or null, whatever the state. The
 * list comes back as it was given while the setting is off or the database
 * cannot say.
 */
export async function withAddressStates(env, customers = []) {
  if (!addressConfirmOn(env)) return customers;
  let rows;
  try { rows = (await env.kiln_cloud.prepare(`SELECT a.id, ${await addressSql(env)}, a.email_pending, a.email_confirmed_at, a.google_sub, a.signin_email FROM accounts a`).all()).results || []; }
  catch { return customers; }
  const by = new Map(rows.map(r => [r.id, r]));
  return customers.map((c) => {
    const r = by.get(c.id);
    if (!r) return c;
    const signed = !!(r.google_sub || r.signin_email), waiting = signed ? null : r.email_pending || null;
    const state = r.email ? (signed || r.email_confirmed_at ? 'confirmed' : 'unconfirmed') : waiting ? 'pending' : 'none';
    return { ...c, address_state: state, address_pending: waiting };
  });
}

/**
 * The scheduled run: an address that has waited ADDRESS_PENDING_DAYS for its
 * link is cleared. It runs wherever there is a database, also after the
 * setting was turned off again, so that nothing waits longer because the
 * asking stopped.
 */
export async function prunePendingAddresses(env, now = Date.now()) {
  if (!env || !env.kiln_cloud) return { ran: false };
  try {
    const r = await env.kiln_cloud.prepare('UPDATE accounts SET email_pending = NULL, email_pending_at = NULL WHERE email_pending IS NOT NULL AND (email_pending_at IS NULL OR email_pending_at < ?)').bind(now - ADDRESS_PENDING_DAYS * DAY).run();
    return { ran: true, cleared: (r && r.meta && r.meta.changes) || 0 };
  } catch (e) {
    if (notReady(e)) return { ran: false };
    throw e;
  }
}
