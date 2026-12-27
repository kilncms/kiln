/**
 * "Email me how Kiln works": the box on kilncms.com for someone who is not
 * ready to sign up (migration 0032). They leave an address, and the address
 * gets ONE email that says how Kiln would work for their site: right after
 * they asked, or as soon as the service's limits leave room. Nothing else is
 * ever sent to it: no reminder, no news, no second email. Cloudflare's sending
 * service is for mail a person asked for, and the one email they asked for is
 * that kind of mail. A follow-up is not, and must not be added here.
 *
 *   POST /prospects/ask   { email, site?, turnstile }   public, from kilncms.com and its Pages previews only
 *   GET  /admin/cloud/prospects                          operator only (cloud.js), newest first
 *
 * The route, in order: the switch (PROSPECTS, engage.js; off = 404), the
 * page it came from, the Turnstile secret (missing = 503, nothing sent), the
 * body's size, the address and the site's address, five asks an hour from one
 * connection (an IPv6 one counts by its /64), Turnstile (its answer must name
 * kilncms.com or a preview and the action "prospects"), whether the waiting
 * list is full (100 asks: the box says so to everybody, before it looks at the
 * address), then one email per address in 30 days, and 20 emails an hour and
 * 100 a day for the whole service. While either of those is used up an ask is
 * kept and waits: the five-minute job sends its email when there is room, the
 * oldest first (sendWaitingProspects), and the operator is told once for that
 * hour or day (owner-alerts.js, OWNER_ALERTS). An ask that could not be kept
 * is told so. A bad address or a failed Turnstile gets a plain error. Every
 * other refusal answers exactly what a sent email answers, so the box cannot
 * be used to learn whether an address asked before.
 *
 * The limits are low because anyone can type anyone's address here, a person
 * with many networks passes the count for one connection, and the sign-in
 * links go out from the same sender.
 *
 * The email never repeats the site's address: it always says "your site", so
 * nothing a stranger types reaches someone else's inbox. The site's address
 * is kept only for the operator.
 *
 * Kept: the address (lower-cased), the site's address, the time and whether
 * the email went, for 90 days (the five-minute job removes older rows), and a
 * scrambled copy of the address for 30 days from the ask, which is what stops
 * a second email. The connection's address is never kept: the hourly count is held under a hash
 * of it with a secret that changes every day.
 */
import { take, giveBack } from './gates.js';
import { mailAddress, operatorFirst, sendingDown, POSTAL } from './mail.js';
import { cleanAddress } from './bring.js';
import { prospectsOn, notReady } from './engage.js';
import { alertProspectsLimit } from './owner-alerts.js';   // owner-alerts.js imports cloud.js, which imports this file: only functions cross, called later

const HOUR = 3600e3, DAY = 86400e3;
export const PROSPECT_DAYS = 30;        // one email per address in this many days
export const PROSPECT_KEEP_DAYS = 90;   // rows older than this are removed
export const ASKS_PER_HOUR = 5;         // asks from one connection in an hour
export const MAILS_PER_HOUR = 20;       // emails an hour for the whole service
export const MAILS_PER_DAY = 100;       // emails a day for the whole service
export const MOST_WAITING = 100;        // asks that may wait for room at once; past that the box says it is full
export const WAIT_DAYS = 3;             // an email that found no room in this many days is not sent any more: the person has moved on
export const WAITING_A_RUN = 20;        // waiting emails one run of the five-minute job sends at most (each is a few requests of the run's thousand)
export const WAIT_TRIES = 3;            // a waiting email that failed this many times, an hour apart, is given up
export const MOST_SITE = 200;           // characters of a site's address
const MOST_BODY = 8192;

export const PROSPECT_SUBJECT = 'How Kiln works';
export const PROSPECT_FOOTER = "You're receiving this because this address was entered on kilncms.com to ask how Kiln works. We won't email you again unless you sign up.";
export const THANKS = "Thanks. We'll email you soon.";   // true of an email that goes now and of one that waits
const SAID = {
  bad_email: 'That email address does not look right. Check it and try again.',
  bad_site: "That site address does not look right. Check it, or leave it empty.",
  turnstile: 'We could not check that you are a person. Reload the page and try again.',
  crowded: 'Too many people have asked from this connection in the last hour. Try again later, or write to hello@kilncms.com.',
  full: 'This box is full for now. Please write to hello@kilncms.com instead.',
  unavailable: 'This is not working just now. Nothing was sent. Try again later, or write to hello@kilncms.com.',
};

const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const turnstileSecret = (env) => String(env?.TURNSTILE_SECRET || '').trim();
const TURNSTILE_ACTION = 'prospects';   // the site's widget is made with this action (kilncms.com assets/prospects.js)
/** Where Turnstile says the token was solved: kilncms.com or one of its Pages previews. Cloudflare's always-pass test secret answers "example.com", so it fails here too. */
export const turnstileHost = (h) => typeof h === 'string' && (h === 'kilncms.com' || /^[a-z0-9-]{1,63}\.kilncms\.pages\.dev$/.test(h));

/** The pages the box may be sent from: kilncms.com and the Pages project's previews (`<deploy or branch>.kilncms.pages.dev`). */
export function prospectOrigin(origin) {
  const o = String(origin || '');
  return o === 'https://kilncms.com' || /^https:\/\/[a-z0-9-]{1,63}\.kilncms\.pages\.dev$/.test(o);
}

const NOT_PUBLIC_ENDS = ['.local', '.internal', '.test', '.example', '.invalid', '.localhost'];
/** One plain address on a public domain, lower-cased; null otherwise. No display name, nothing that could carry a second header. */
export function prospectEmail(v) {
  if (typeof v !== 'string') return null;
  const s = mailAddress(v);
  if (!s || s !== v.trim()) return null;
  const e = s.toLowerCase();
  const domain = e.slice(e.lastIndexOf('@') + 1);
  if (/^\d+(\.\d+){3}$/.test(domain) || NOT_PUBLIC_ENDS.some(end => domain.endsWith(end))) return null;
  if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;
  return e;
}

/** The site's address as the copy feature cleans it (bring.js cleanAddress), at most 200 characters. '' for none, null for one that is not right. */
export function prospectSite(v) {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return '';
  if (typeof v !== 'string') return null;
  const c = cleanAddress(v);
  return c.ok && c.address.length <= MOST_SITE ? c.address : null;
}

/**
 * The email, exactly as the wording page has it, signed with the operator's
 * name. It always says "your site": the address the visitor typed is never put
 * in it, since anyone can type a stranger's email beside a link of their own.
 */
export function prospectMail(env) {
  const full = String(env?.OPERATOR_NAME || '').replace(/[\r\n<>"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const first = operatorFirst(env);
  const dash = `${String(env?.CLOUD_DASHBOARD || 'https://app.kilncms.com').replace(/\/+$/, '')}/`;
  const text = [
    'Hello,',
    `This is ${first}, the founder of Kiln. Thank you for asking how Kiln would work for your site!`,
    "With Kiln, you change the words and pictures on your website by clicking on them, right on the page, and publishing when you're ready. If your site was made with a site builder, we make a copy of its pages in Kiln for you. If your site's files are on GitHub, Kiln works with them where they are.",
    `To try it, sign up and tell us where your site is now. The first 7 days are free, and we don't ask for a card:\n${dash}`,
    'If you have a question first, please reply to this email. It comes straight to me.',
    'Thanks again for your interest in Kiln!',
    `${full}\nKiln`,
    `${PROSPECT_FOOTER}\n${POSTAL}`,
  ].join('\n\n');
  return { subject: PROSPECT_SUBJECT, text };
}

/** What the binding gets: from the operator's name at CUSTOMER_MAIL_FROM, replies to CUSTOMER_MAIL_REPLY_TO, plain text, no other header. */
export function prospectMessage(env, to, mail) {
  const email = mailAddress(env?.CUSTOMER_MAIL_FROM);
  const name = String(env?.OPERATOR_NAME || '').replace(/[\r\n<>"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Kiln';
  return { to, from: { email, name }, replyTo: mailAddress(env?.CUSTOMER_MAIL_REPLY_TO) || email, subject: mail.subject, text: mail.text };
}

const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))).slice(0, 32);
}
/**
 * The connection as the hourly count groups it: an IPv4 address as it is, an
 * IPv6 address by its first 64 bits (the block one home or server is given),
 * so one host cannot get more asks by moving to another address inside it.
 */
export function connectionGroup(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (!s.includes(':')) return s;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (mapped) return mapped[1];
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return `${full.slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':')}::/64`;
}
/** The connection for the counts of sign-in emails and new sites: a hash with a secret of the service and the day, so it means nothing the next day. */
export const connectionHash = (env, ip, now) => hmac(turnstileSecret(env) || 'kiln', `from:${Math.floor(now / DAY)}:${connectionGroup(ip)}`);
/** The connection, as the hourly count holds it: a hash with a secret and the day, so it means nothing the next day. */
const connectionKey = async (env, ip, now) => `pask:${await hmac(turnstileSecret(env), `ip:${Math.floor(now / DAY)}:${connectionGroup(ip)}`)}`;
/** The address, as its 30-day mark holds it (gates never hold what a person typed). */
const addressKey = async (env, email) => `pmark:${await hmac('kiln-prospect', email)}`;
/**
 * A row whose email waits for room, by the row's number. Only a row with this
 * mark is ever sent by the job: a row marked not sent without it is one whose
 * email failed, and its person was told that nothing was sent.
 */
const waitKey = (id) => `pwait:${id}`;
/** A waiting row whose email just failed: left alone for an hour, so one bad address is not tried every five minutes. */
const holdKey = (id) => `phold:${id}`;
/** How many times a waiting row's email has failed. */
const triesKey = (id) => `ptry:${id}`;
/** The statement that says until when a mark holds. */
const setMark = (db, key, until) => db.prepare('UPDATE gates SET n = 1, until = ? WHERE key = ?').bind(until, key);
/** The row waits no longer, whatever became of it. */
const endWait = (db, id) => db.prepare('DELETE FROM gates WHERE key IN (?, ?, ?)').bind(waitKey(id), holdKey(id), triesKey(id)).run();
/** One place in the service's hour and day: null when it was got, else which of the two is used up (nothing is taken then). */
async function takeRoom(db, now) {
  if (!(await take(db, 'pmail:hour', { most: MAILS_PER_HOUR, until: now + HOUR, now }))) return 'hour';
  if (await take(db, 'pmail:day', { most: MAILS_PER_DAY, until: now + DAY, now })) return null;
  await giveBack(db, 'pmail:hour');
  return 'day';
}
const giveRoomBack = async (db) => { await giveBack(db, 'pmail:hour'); await giveBack(db, 'pmail:day'); };

function answer(request, body, status = 200) {
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const origin = request.headers.get('Origin');
  if (prospectOrigin(origin)) Object.assign(h, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
  return new Response(JSON.stringify(body), { status, headers: h });
}
const refused = (request, code, status = 400) => answer(request, { ok: false, code, error: SAID[code] }, status);
const thanks = (request) => answer(request, { ok: true, message: THANKS });

async function turnstileOk(env, token, ip) {
  const form = new URLSearchParams({ secret: turnstileSecret(env), response: token });
  if (ip) form.set('remoteip', ip);
  const res = await fetch(TURNSTILE_VERIFY, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`turnstile ${res.status}`);
  const data = await res.json();
  return !!data && data.success === true && turnstileHost(data.hostname) && data.action === TURNSTILE_ACTION;
}

// Every waiting row (`p`) with its mark. Read from the marks, which are few, and never through all the rows of 90 days
// (CROSS JOIN keeps the order). `key` and `until` are the mark's: no other table here has columns of those names.
const WAIT_MARKS = "key >= 'pwait:' AND key < 'pwait;'";   // ';' is the character after ':'
const ROW_OF_MARK = 'p.id = CAST(substr(key, 7) AS INTEGER)';
const WAITING = `gates CROSS JOIN prospects p ON ${ROW_OF_MARK} WHERE ${WAIT_MARKS} AND until > ? AND p.sent = 0`;
const COUNT_WAITING = `SELECT COUNT(*) AS n FROM ${WAITING}`;
const waitingNow = async (db, now) => Number((await db.prepare(COUNT_WAITING).bind(now).first())?.n) || 0;
/** An account has this row's address, in any of the three places it can be. */
const SIGNED_UP = 'EXISTS (SELECT 1 FROM accounts a WHERE lower(a.email) = p.email OR lower(a.google_email) = p.email OR lower(a.signin_email) = p.email)';
/** Puts a row on the waiting list, unless it is full: one statement, so a burst of asks cannot all find the last place. True when it got one. */
const joinWaiting = async (db, id, until, now) => !!(await db.prepare(`INSERT INTO gates (key, n, until) SELECT ?, 1, ? WHERE (${COUNT_WAITING}) < ?`)
  .bind(waitKey(id), until, now, MOST_WAITING).run())?.meta?.changes;

/**
 * An ask that passed every other check found the service's emails for this
 * hour or day used up, and was kept to wait. The operator is told once a
 * window. `waiting`: how many wait, this one with them, as the cap counted
 * them. Never throws: the ask is answered the same whatever happens here.
 */
async function limitReached(env, db, which, waiting, now) {
  try {
    const until = Number((await db.prepare('SELECT until FROM gates WHERE key = ?').bind(`pmail:${which}`).first())?.until) || now;
    await alertProspectsLimit(env, { which, most: which === 'day' ? MAILS_PER_DAY : MAILS_PER_HOUR, until, waiting, mostWaiting: MOST_WAITING });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'prospect_limit_not_told', detail: String(e?.message || e).slice(0, 160) }));
  }
}

/** POST /prospects/ask (and its preflight). `now` for tests. */
export async function prospectsAsk(request, env, { now = Date.now() } = {}) {
  if (!prospectsOn(env)) return new Response('Not found', { status: 404 });
  const origin = request.headers.get('Origin');
  if (!prospectOrigin(origin)) return new Response(JSON.stringify({ ok: false, code: 'origin' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
  }
  if (request.method !== 'POST') return answer(request, { ok: false, code: 'method' }, 405);
  if (!turnstileSecret(env)) return refused(request, 'unavailable', 503);

  if (Number(request.headers.get('Content-Length')) > MOST_BODY) return refused(request, 'bad_email');   // too big: not read at all
  let body = null;
  try {
    const raw = await request.text();
    if (raw.length > MOST_BODY) return refused(request, 'bad_email');
    body = JSON.parse(raw);
  } catch { body = null; }
  if (!body || typeof body !== 'object') return refused(request, 'bad_email');
  const email = prospectEmail(body.email);
  if (!email) return refused(request, 'bad_email');
  const site = prospectSite(body.site);
  if (site === null) return refused(request, 'bad_site');
  const token = typeof body.turnstile === 'string' ? body.turnstile.trim() : '';
  if (!token || token.length > 2048) return refused(request, 'turnstile');

  const db = env.kiln_cloud;
  const ip = request.headers.get('CF-Connecting-IP') || '';
  try {
    if (!(await take(db, await connectionKey(env, ip || 'unknown', now), { most: ASKS_PER_HOUR, until: now + HOUR, now }))) return refused(request, 'crowded', 429);
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'prospect_not_counted', detail: String(e?.message || e).slice(0, 160) }));
    return refused(request, 'unavailable', 503);
  }
  try { if (!(await turnstileOk(env, token, ip))) return refused(request, 'turnstile', 403); }
  catch (e) {
    console.warn(JSON.stringify({ evt: 'turnstile_not_read', detail: String(e?.message || e).slice(0, 160) }));
    return refused(request, 'unavailable', 503);
  }

  const mark = await addressKey(env, email);
  let row = null, marked = false, room = false, spent = null, waiting = 0;
  try {
    // Before the address's own mark, so that "full" is said of the box and tells nothing about the address.
    waiting = await waitingNow(db, now);
    if (waiting >= MOST_WAITING) return refused(request, 'full', 503);
    if (!(await take(db, mark, { most: 1, until: now + PROSPECT_DAYS * DAY, now }))) return thanks(request);
    marked = true;
    spent = await takeRoom(db, now);
    room = !spent;
    row = await db.prepare('INSERT INTO prospects (email, site, at, sent) VALUES (?, ?, ?, 0) RETURNING id').bind(email, site || null, now).first();
    if (spent) {
      const until = now + WAIT_DAYS * DAY;
      if (!(await joinWaiting(db, row.id, until, now))) {   // others took the last places since the count above
        await db.prepare('DELETE FROM prospects WHERE id = ?').bind(row.id).run();
        await giveBack(db, mark);
        return refused(request, 'full', 503);
      }
      // The address's mark lasts as long as the wait does, so if no room is found they may ask again; the job makes it 30 days when it sends.
      try { await setMark(db, mark, until).run(); } catch { /* the ask is kept; the mark stays at 30 days */ }
    }
  } catch (e) {
    console.warn(JSON.stringify({ evt: notReady(e) ? 'prospects_not_ready' : 'prospect_not_saved', detail: String(e?.message || e).slice(0, 160) }));
    // They are told nothing was sent and to try again: what was taken goes back, or their next ask would be thanked and get nothing.
    try { if (marked) await giveBack(db, mark); if (room) await giveRoomBack(db); } catch { /* at worst the next ask waits for these to run out */ }
    return refused(request, 'unavailable', 503);
  }
  if (spent) {
    await limitReached(env, db, spent, waiting + 1, now);
    return thanks(request);
  }

  try {
    await env.NOTIFY.send(prospectMessage(env, email, prospectMail(env)));
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'prospect_mail_failed', detail: String(e?.message || e).slice(0, 160) }));
    // The place in the hour and the day stays taken: each try leaves a row, so tries are held to the limits too.
    try { await giveBack(db, mark); } catch { /* the mark stays: at worst they ask again in 30 days */ }
    return refused(request, 'unavailable', 503);
  }
  try { await db.prepare('UPDATE prospects SET sent = 1 WHERE id = ?').bind(row?.id).run(); } catch { /* the email went; the row says not sent */ }
  return thanks(request);
}

/**
 * The five-minute job: the emails that waited for room, the oldest ask first,
 * as far as the hour and the day allow. Nothing while PROSPECTS is off.
 *
 * Each goes once. The row is marked sent BEFORE the send, in one statement
 * that only one run can win, so two runs at once, or a run that ends half way,
 * never send a second one. Everything the run needs to know of a row is read
 * before that, and whatever goes wrong between it and the send marks the row
 * not sent again.
 *
 * A send that fails is tried again an hour later and given up after WAIT_TRIES;
 * the run goes on to the next row. When the error says that sending itself is
 * down (mail.js sendingDown) no address is to blame: the run ends, and the same
 * row is tried again by the next one. Somebody who has signed up since they
 * asked is not told to sign up: their ask leaves the list and nothing is sent.
 * `now` for tests.
 */
export async function sendWaitingProspects(env, { now = Date.now() } = {}) {
  if (!prospectsOn(env)) return { ran: false };
  const db = env.kiln_cloud;
  let rows;
  try {
    await db.prepare(`DELETE FROM gates WHERE ${WAIT_MARKS} AND EXISTS (SELECT 1 FROM prospects p WHERE ${ROW_OF_MARK} AND ${SIGNED_UP})`).run();
    rows = (await db.prepare(`SELECT p.id, p.email, p.at, until AS waits_until FROM ${WAITING}
      AND NOT EXISTS (SELECT 1 FROM gates h WHERE h.key = 'phold:' || p.id AND h.until > ?) ORDER BY p.at, p.id LIMIT ?`).bind(now, now, WAITING_A_RUN).all())?.results || [];
  } catch (e) {
    if (notReady(e)) return { ran: false };
    throw e;
  }
  let sent = 0, failed = 0;
  for (const row of rows) {
    const mark = await addressKey(env, row.email);
    if (await takeRoom(db, now)) break;
    if (!(await db.prepare('UPDATE prospects SET sent = 1 WHERE id = ? AND sent = 0').bind(row.id).run())?.meta?.changes) { await giveRoomBack(db); continue; }   // another run has it, or it was deleted
    try {
      await setMark(db, mark, row.at + PROSPECT_DAYS * DAY).run();   // 30 days from the ask, as for an email that went at once
      await env.NOTIFY.send(prospectMessage(env, row.email, prospectMail(env)));
    } catch (e) {
      failed++;
      console.warn(JSON.stringify({ evt: 'prospect_mail_failed', waited: true, detail: String(e?.message || e).slice(0, 160) }));
      const back = () => db.batch([db.prepare('UPDATE prospects SET sent = 0 WHERE id = ?').bind(row.id), setMark(db, mark, row.waits_until)]);
      await back().catch(back);   // a second time for a database that hiccuped: left marked sent, the email would never go
      await giveRoomBack(db);
      if (sendingDown(e)) break;
      // The third failure finds no place in the count: given up. The address may ask again when its wait would have ended.
      if (await take(db, triesKey(row.id), { most: WAIT_TRIES - 1, until: row.waits_until, now })) await take(db, holdKey(row.id), { until: now + HOUR, now });
      else await endWait(db, row.id);
      continue;
    }
    sent++;
    try { await endWait(db, row.id); } catch { /* the email went and the row says so: the mark means nothing now and runs out */ }
  }
  return { ran: true, sent, failed };
}

/**
 * The operator's list, newest first: address, site, time, whether the email
 * went (`sent`), whether it waits for room and will go by itself (`waiting`),
 * and whether an account with the same address exists now. Neither sent nor
 * waiting: the email failed and the person was told so, or it waited and found
 * no room in WAIT_DAYS, failed WAIT_TRIES times or was dropped because they
 * signed up. `waiting` beside the list counts every row that waits.
 */
export async function prospectsPage(env, { limit, now = Date.now() } = {}) {
  if (!prospectsOn(env)) return { ok: true, recording: false, prospects: [] };
  const n = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
  try {
    const { results } = await env.kiln_cloud.prepare(`SELECT p.email, p.site, p.at, p.sent, (p.sent = 0 AND EXISTS (SELECT 1 FROM gates w WHERE w.key = 'pwait:' || p.id AND w.until > ?)) AS waiting, ${SIGNED_UP} AS signed_up
      FROM prospects p ORDER BY p.at DESC, p.id DESC LIMIT ?`).bind(now, n).all();
    return { ok: true, recording: true, waiting: await waitingNow(env.kiln_cloud, now), prospects: (results || []).map(r => ({ email: r.email, site: r.site || null, at: r.at, sent: !!r.sent, waiting: !!r.waiting, signed_up: !!r.signed_up })) };
  } catch (e) {
    if (notReady(e)) return { ok: true, recording: true, prospects: [], not_ready: true };
    throw e;
  }
}

/** Rows older than 90 days go, and the scrambled addresses whose 30 days are over, whatever PROSPECTS says now. `{ ran: false }` on a database migration 0032 has not reached. */
export async function pruneProspects(env, { now = Date.now() } = {}) {
  try {
    const r = await env.kiln_cloud.prepare('DELETE FROM prospects WHERE at < ?').bind(now - PROSPECT_KEEP_DAYS * DAY).run();
    await env.kiln_cloud.prepare("DELETE FROM gates WHERE key >= 'pmark:' AND key < 'pmark;' AND until <= ?").bind(now).run();   // pruneGates would keep them a day longer than we say
    return { ran: true, removed: Number(r?.meta?.changes) || 0 };
  } catch (e) {
    if (notReady(e)) return { ran: false };
    throw e;
  }
}
