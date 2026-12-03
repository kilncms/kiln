/**
 * Replies that come back into Kiln: the worker's `email` handler (index.js).
 *
 * An Email Routing rule hands mail for the reply address to this worker. Every
 * message is forwarded unchanged to the operator's own address (NOTIFY_TO)
 * FIRST, whatever else happens. If that forward fails, the error is thrown:
 * Cloudflare then gives the sending server a temporary answer and it tries
 * again later, so nothing is lost and nothing is bounced. Nothing here ever
 * rejects a message or writes back to its sender.
 *
 * Only after the forward, only while REPLIES_IN is "on" (engage.js), and only
 * for a message that is plainly a person's own answer, does Kiln keep anything:
 * the message came to the reply address (CUSTOMER_MAIL_REPLY_TO); its From is
 * the address of exactly one account (mail.js addressSql); Cloudflare's own
 * check says DMARC passed for that From (anyone can type a From address); it
 * is not automatic mail (bounces, out-of-office, lists); it has no attachment;
 * it is small; it has a Message-ID. Then the person's new words (quoted
 * history and signature cut, at most 2,000 characters, kept as text) become a
 * `replied` line on the account's card, which pauses the automatic notes
 * (auto-notes.js, rule 2); words that only ask for more time get the seven
 * days once (autoMoreDays); the operator is told once. Any doubt, any error:
 * the forward has happened and nothing else does.
 */
import { repliesInOn } from './engage.js';
import { take } from './gates.js';
import { addLine, TEXT_MAX } from './customer-card.js';
import { addressSql } from './mail.js';
import { autoMoreDays } from './auto-notes.js';
import { alertReplied } from './owner-alerts.js';
import { moreFreeDays } from './cloud.js';
import { serviceAddress } from './hosting.js';

export const REPLY_RAW_MAX = 256 * 1024;   // a reply of words is a few kilobytes; anything bigger is forwarded and not read
const PARTS_MOST = 40;
const DEPTH_MOST = 5;
const SEEN_DAYS = 400;
/** The authserv-id of the Authentication-Results field Email Routing puts first (Cloudflare's Email Workers runtime API). */
export const AUTHSERV = 'mx.cloudflare.net';

// ─── Reading a raw message ──────────────────────────────────────────────────

class Odd extends Error {}

/** Bytes as a string of one character per byte, so nothing is changed before a part's own charset is known. */
function binary(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}
const bytesOf = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
function decode(bytes, charset) {
  try { return new TextDecoder(String(charset || 'utf-8').trim() || 'utf-8').decode(bytes); }
  catch { return new TextDecoder('utf-8').decode(bytes); }
}

/** One entity: its header fields in order as [name in lower case, value unfolded], and its body. */
function entity(text) {
  const m = /\r?\n\r?\n/.exec(text);
  const head = m ? text.slice(0, m.index) : text;
  const body = m ? text.slice(m.index + m[0].length) : '';
  const headers = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1][1] += ` ${line.trim()}`;
    else { const i = line.indexOf(':'); if (i > 0) headers.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]); }
  }
  return { headers, body };
}
/** The FIRST field of that name (later ones are not looked at), or null. */
export const field = (headers, name) => { const f = headers.find(([n]) => n === name); return f ? f[1] : null; };

function contentType(v) {
  const s = String(v || 'text/plain');
  const param = (name) => { const m = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(s); return m ? (m[1] ?? m[2]) : null; };
  return { type: s.split(';')[0].trim().toLowerCase() || 'text/plain', boundary: param('boundary'), charset: param('charset'), name: param('name') };
}

function bodyBytes(body, encoding) {
  const e = String(encoding || '7bit').trim().toLowerCase();
  if (e === 'base64') return bytesOf(atob(body.replace(/[^A-Za-z0-9+/=]/g, '')));
  if (e === 'quoted-printable') return bytesOf(body.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  return bytesOf(body);
}

/** "=?utf-8?Q?...?=" words in a header, as text. */
export function headerWords(v) {
  return String(v || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=(?:\s+(?==\?))?/g, (all, cs, enc, txt) => {
    try {
      const bin = enc.toUpperCase() === 'B' ? atob(txt) : txt.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      return decode(bytesOf(bin), cs.split('*')[0]);
    } catch { return all; }
  });
}

function walk(text, out, depth) {
  if (depth > DEPTH_MOST || ++out.count > PARTS_MOST) throw new Odd('too many parts');
  const { headers, body } = entity(text);
  if (depth === 0) out.headers = headers;
  const ct = contentType(field(headers, 'content-type'));
  const disposition = String(field(headers, 'content-disposition') || '').toLowerCase();
  if (ct.type.startsWith('multipart/')) {
    if (ct.type === 'multipart/report') out.report = true;
    if (!ct.boundary) throw new Odd('no boundary');
    const sep = `--${ct.boundary}`, parts = [];
    let cur = null;
    for (const line of body.split(/\r?\n/)) {
      const t = line.replace(/[ \t]+$/, '');
      if (t === sep) { if (cur) parts.push(cur.join('\n')); cur = []; continue; }
      if (t === `${sep}--`) { if (cur) parts.push(cur.join('\n')); cur = null; break; }
      if (cur) cur.push(line);
    }
    if (cur) parts.push(cur.join('\n'));
    for (const p of parts) walk(p, out, depth + 1);
    return;
  }
  // A picture shown inside the words (a signature logo: an image with a Content-ID, not marked as an attachment) is
  // passed over: the words are kept, never the picture. A file attached is still an attachment.
  if (ct.type.startsWith('image/') && !disposition.startsWith('attachment') && field(headers, 'content-id')) { out.inline = (out.inline || 0) + 1; return; }
  if (disposition.startsWith('attachment') || /filename\*?\s*=/.test(disposition) || ct.name) { out.attachment = true; return; }
  if (ct.type === 'text/plain' || ct.type === 'text/html') {
    const words = decode(bodyBytes(body, field(headers, 'content-transfer-encoding')), ct.charset);
    const kind = ct.type === 'text/plain' ? 'plain' : 'html';
    if (out[kind] === null) out[kind] = words;
    return;
  }
  out.attachment = true;   // a picture, a calendar invitation, a message inside the message: anything but words
}

/** A raw message (one character per byte) as { headers, plain, html, attachment, report }. Throws on what it cannot read. */
export function parseMessage(raw) {
  const out = { headers: [], plain: null, html: null, attachment: false, report: false, count: 0 };
  walk(String(raw), out, 0);
  delete out.count;
  return out;
}

// ─── What the message is ────────────────────────────────────────────────────

/** The one address in a From field, in lower case; null when there is not exactly one. */
export function fromAddress(v) {
  const s = String(v || '');
  const angled = [...s.matchAll(/<([^<>]*)>/g)].map(m => m[1]);
  const list = angled.length ? angled : s.split(',').map(x => x.replace(/\([^()]*\)/g, '').trim()).filter(Boolean);
  if (list.length !== 1) return null;
  const a = list[0].trim().toLowerCase();
  return /^[^@\s<>"(),;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(a) ? a : null;
}

/**
 * Whether Cloudflare's own check passed DMARC for the From's domain. Only the
 * FIRST Authentication-Results field is read (Email Routing puts its own at
 * the top; one a sender wrote is below it), and only when its authserv-id is
 * Cloudflare's. No field, another id, no dmarc result, anything but pass, or
 * a header.from that is another domain: not passed.
 */
export function dmarcPassed(headers, fromDomain) {
  return authPassed(headers, fromDomain).dmarc;
}

/** A domain that is the From's domain or one under it (relaxed alignment). */
const aligned = (d, fromDomain) => { const a = String(d || '').toLowerCase().replace(/^.*@/, '').replace(/\.$/, ''), f = String(fromDomain || '').toLowerCase(); return !!a && !!f && (a === f || a.endsWith(`.${f}`)); };

/**
 * What Cloudflare's own check passed for the From's domain, read from the
 * FIRST Authentication-Results field only, and only when its authserv-id is
 * Cloudflare's: { any, dmarc }. `any` is a pass of SPF (smtp.mailfrom, or
 * smtp.helo, of that domain), DKIM (header.d, or header.i, of that domain) or
 * DMARC (header.from that domain, or none named); `dmarc` is DMARC alone.
 */
export function authPassed(headers, fromDomain) {
  const no = { any: false, dmarc: false };
  const v = field(headers, 'authentication-results');
  if (!v) return no;
  const [id, ...results] = v.split(';').map(s => s.trim());
  if ((id.split(/\s+/)[0] || '').toLowerCase() !== AUTHSERV) return no;
  const prop = (s, name) => (new RegExp(`\\b${name.replace('.', '\\.')}\\s*=\\s*([^\\s;()]+)`, 'i').exec(s) || [])[1] || null;
  const passed = (method) => results.filter(s => new RegExp(`^${method}\\s*=\\s*pass\\b`, 'i').test(s));
  const dmarc = passed('dmarc').some(s => { const f = prop(s, 'header.from'); return !f || f.toLowerCase() === String(fromDomain || '').toLowerCase(); });
  const spf = passed('spf').some(s => aligned(prop(s, 'smtp.mailfrom') || prop(s, 'smtp.helo'), fromDomain));
  const dkim = passed('dkim').some(s => aligned(prop(s, 'header.d') || prop(s, 'header.i'), fromDomain));
  return { any: dmarc || spf || dkim, dmarc };
}

const AUTO_SUBJECT = /\b(auto[- ]?reply|auto[- ]?response|automatic reply|automatische antwort|réponse automatique|respuesta automática|out of (the )?office|vacation (reply|response)|undeliverable|undelivered mail|delivery status notification|delivery (has )?failed|mail delivery (failed|subsystem)|returned mail|failure notice|message not delivered)/i;

/** Why a message is automatic mail (a bounce, an out-of-office answer, a list), or null when nothing says it is. */
export function automatic(headers, envelopeFrom) {
  const h = (n) => String(field(headers, n) || '').trim().toLowerCase();
  const sender = String(envelopeFrom ?? '').trim();
  if (!sender || /^<\s*>$/.test(sender) || /^<\s*>$/.test(h('return-path'))) return 'null_sender';
  const auto = h('auto-submitted');
  if (auto && auto !== 'no') return 'auto_submitted';
  if (/^(bulk|junk|list|auto_reply)$/.test(h('precedence'))) return 'precedence';
  if (['x-autoreply', 'x-autorespond', 'x-autoresponder'].some(n => field(headers, n) !== null)) return 'autoreply';
  if (field(headers, 'list-id') !== null || field(headers, 'list-unsubscribe') !== null) return 'list';
  if (h('content-type').startsWith('multipart/report')) return 'report';
  if (/^(mailer-daemon|postmaster)@/.test(fromAddress(field(headers, 'from')) || '')) return 'daemon';
  if (AUTO_SUBJECT.test(headerWords(field(headers, 'subject')))) return 'subject';
  return null;
}

// ─── The person's new words ─────────────────────────────────────────────────

const MOBILE = /^(sent from my\b|sent from (yahoo|outlook|mail for windows|aol)\b|get outlook for (ios|android)|sent via\b|sent with proton|envoyé de mon|von meinem .* gesendet)/i;
const QUOTE_HEAD_END = /(\bwrote|schrieb|a écrit|escribió)\s*:\s*$/i;

/**
 * The words a person wrote above what they answered: cut at the first line
 * that opens quoted history ("On ... wrote:", Outlook's "From: / Sent:" block
 * or its rule, "-----Original Message-----"), a signature ("-- "), or a mobile
 * footer; lines starting with ">" left out. At most TEXT_MAX characters.
 */
export function newWords(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').split('\n');
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], t = line.trim();
    if (line.replace(/\s+$/, '') === '--' || line === '-- ') break;
    if (/^-{2,}\s*original message\s*-{2,}$/i.test(t) || /^_{8,}$/.test(t)) break;
    if (/^(from|von|de):\s+\S/i.test(t) && lines.slice(i + 1, i + 5).some(l => /^(sent|date|gesendet|envoyé|to|an|à):\s/i.test(l.trim()))) break;
    if (/^(on|am|le|el)\b/i.test(t) && [0, 1, 2].some(k => QUOTE_HEAD_END.test(lines.slice(i, i + k + 1).map(l => l.trim()).join(' ')))) break;
    if (QUOTE_HEAD_END.test(t)) break;
    if (MOBILE.test(t)) break;
    if (t.startsWith('>')) continue;
    kept.push(line.replace(/\s+$/, ''));
  }
  const words = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return Array.from(words).slice(0, TEXT_MAX).join('').trim();
}

const HTML_QUOTE = /<blockquote\b|<div\b[^>]*\bclass\s*=\s*["']?[^"'>]*\b(gmail_quote|gmail_attr|yahoo_quoted|moz-cite-prefix)\b|<div\b[^>]*\bid\s*=\s*["']?(appendonsend|divRplyFwdMsg|mail-editor-reference-message-container)\b|<hr\b/i;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** An HTML part's text, cut where the quoted message begins. */
export function htmlText(html) {
  let s = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '');
  const q = s.search(HTML_QUOTE);
  if (q >= 0) s = s.slice(0, q);
  s = s.replace(/\s+/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6]|table)\s*>/gi, '\n').replace(/<[^>]*>/g, '');
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return all; } }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
  return s.split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const MORE_TIME = new Set(['more', 'more time', 'more time please', 'yes please', 'yes']);
/** Whether the words are only a request for more time (case, punctuation and spacing aside), and nothing else. */
export const asksMoreTime = (words) => MORE_TIME.has(String(words || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());

// ─── Keeping it ─────────────────────────────────────────────────────────────

async function digest(s) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(h.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
}

/** The account whose address (as Kiln writes to it) is this one, when exactly one is. */
async function oneAccount(env, address) {
  const sql = `SELECT id FROM (SELECT a.id AS id, ${await addressSql(env)} FROM accounts a) WHERE lower(trim(email)) = ? LIMIT 2`;
  const rows = (await env.kiln_cloud.prepare(sql).bind(address).all())?.results || [];
  return rows.length === 1 ? rows[0].id : null;
}

/** The site the newest note to them was about, else their only site. */
async function siteAskedAbout(env, accountId) {
  const db = env.kiln_cloud;
  const last = await db.prepare("SELECT l.site_id AS id FROM customer_log l JOIN sites s ON s.id = l.site_id AND s.account_id = l.account_id WHERE l.account_id = ? AND l.kind = 'wrote' ORDER BY l.at DESC, l.id DESC LIMIT 1").bind(accountId).first();
  if (last?.id) return last.id;
  const rows = (await db.prepare('SELECT id FROM sites WHERE account_id = ? LIMIT 2').bind(accountId).all())?.results || [];
  return rows.length === 1 ? rows[0].id : null;
}

const skip = (reason) => ({ kept: false, reason });

/** Reads one forwarded message and keeps what it may: { kept, reason } or { kept, line, days }. Throws on what it cannot read. */
export async function keepReply(message, env, { now = Date.now() } = {}) {
  const replyTo = String(env.CUSTOMER_MAIL_REPLY_TO || '').trim().toLowerCase();
  if (!replyTo || String(message.to || '').trim().toLowerCase() !== replyTo) return skip('not_reply_address');
  const size = Number(message.rawSize);
  if (!(size > 0) || size > REPLY_RAW_MAX) return skip('size');
  const raw = binary(new Uint8Array(await new Response(message.raw).arrayBuffer()));
  if (raw.length > REPLY_RAW_MAX) return skip('size');
  const m = parseMessage(raw);
  const auto = automatic(m.headers, message.from);
  if (auto) return skip(auto);
  if (m.report) return skip('report');
  const from = fromAddress(field(m.headers, 'from'));
  if (!from) return skip('from');
  // Recorded on any one of SPF, DKIM or DMARC passing for the sender's domain; more days only on DMARC (below).
  const auth = authPassed(m.headers, from.split('@')[1]);
  if (!auth.any) return skip('authentication');
  if (m.attachment) return skip('attachment');
  const id = String(field(m.headers, 'message-id') || '').trim();
  if (!/^<?[^\s<>]+@[^\s<>]+>?$/.test(id)) return skip('message_id');
  const words = newWords(m.plain !== null ? m.plain : htmlText(m.html));
  if (!words) return skip('no_words');
  const account = await oneAccount(env, from);
  if (!account) return skip('sender');
  const seen = await digest(id.replace(/^<|>$/g, '').toLowerCase());
  if (!await take(env.kiln_cloud, `reply:${seen}`, { until: now + SEEN_DAYS * 86400e3, now })) return skip('seen');
  const line = await addLine(env, { account_id: account, kind: 'replied', text: words, by: 'person', via: 'mail', at: now });
  let days = null;
  if (asksMoreTime(words) && !auth.dmarc) days = { given: false, reason: 'not_dmarc' };
  else if (asksMoreTime(words)) {
    const site = await siteAskedAbout(env, account);
    days = site
      ? await autoMoreDays(env, account, site, { now, grant: (s) => moreFreeDays(env, s, { always: true, now }), origin: serviceAddress(env) || null })
      : { given: false, reason: 'no_site' };
  }
  await alertReplied(env, account, { id: seen, words, days });
  return { kept: true, line: line?.id ?? null, days: days ? !!days.given : null };
}

const say = (what) => { try { console.log(JSON.stringify({ evt: 'reply_in', ...what })); } catch { /* never */ } };

/**
 * The `email` handler. The forward is first and is awaited: its failure is
 * thrown (a temporary answer, so the sender's server tries again; never a
 * bounce). What Kiln keeps comes after and can never throw out of here.
 */
export async function emailIn(message, env, ctx, { now = Date.now() } = {}) {
  const to = String(env?.NOTIFY_TO || '').trim();
  if (!to) throw new Error('replies: NOTIFY_TO is not set, so the message cannot be forwarded');
  await message.forward(to);
  if (!repliesInOn(env)) return { kept: false, reason: 'off' };
  let r;
  try { r = await keepReply(message, env, { now }); }
  catch (e) { r = { kept: false, reason: e instanceof Odd ? 'unreadable' : 'error', detail: String(e?.message || e).slice(0, 120) }; }
  say(r);
  return r;
}
