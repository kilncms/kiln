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
 * (auto-notes.js, rule 2); words that only ask for more time (or a bare "yes"
 * to the newest thing sent, when that offered time) get the seven days once,
 * for a site with no subscription whose free days ended or end within two days
 * (autoMoreDays); the operator is told once. Any doubt, any error:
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
 * a header.from that is missing or another domain: not passed.
 */
export function dmarcPassed(headers, fromDomain) {
  return authPassed(headers, fromDomain).dmarc;
}

/** A domain that is the From's domain or one under it (relaxed alignment). */
const aligned = (d, fromDomain) => { const a = String(d || '').toLowerCase().replace(/^.*@/, '').replace(/\.$/, ''), f = String(fromDomain || '').toLowerCase(); return !!a && !!f && (a === f || a.endsWith(`.${f}`)); };

/**
 * An Authentication-Results value as its parts, split at ";" outside quoted
 * strings, each part a list of words split at spaces outside quoted strings.
 * Comments ("(...)", nested, quotes inside them included) are left out first,
 * so text a sender chose that Cloudflare copied into a comment (the envelope
 * sender in the SPF comment) is never read. Spaces around "=" are closed up.
 * Null when a quoted string or a comment is never closed.
 */
export function resultParts(v) {
  const s = String(v || ''), parts = [];
  let words = [], w = '', depth = 0, quoted = false;
  const end = () => { if (w) words.push(w); w = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (depth) { if (c === '\\') i++; else if (c === '(') depth++; else if (c === ')') depth--; continue; }
    if (quoted) { w += c; if (c === '\\' && i + 1 < s.length) w += s[++i]; else if (c === '"') quoted = false; continue; }
    if (c === '"') { quoted = true; w += c; }
    else if (c === '(') { end(); depth = 1; }
    else if (c === ';') { end(); parts.push(words); words = []; }
    else if (c === ' ' || c === '\t' || c === '\r' || c === '\n') end();
    else w += c;
  }
  if (quoted || depth) return null;
  end(); parts.push(words);
  return parts.map(ws => ws.reduce((out, x) => { const n = out.length; if (n && (out[n - 1].endsWith('=') || x.startsWith('='))) out[n - 1] += x; else out.push(x); return out; }, []));
}

/**
 * Cloudflare's quoted connecting address, `smtp.remote-ip="<IPv4 or IPv6>"`, as
 * a word of its own (after the start, a space or ";", and before the end, a
 * space or ";"). Its value can hold no quote, backslash, bracket, ";" or space,
 * so taking it out changes nothing else in the field. The code never reads it.
 */
const REMOTE_IP = /(?<=^|[\s;])smtp\.remote-ip="[0-9A-Fa-f:.]+"(?=$|[\s;])/gi;

/** A result's properties (the words after "method=result") by name in lower case. A value with a quote in it, an empty one, or a name given twice is refused: null. */
function properties(words) {
  const p = new Map();
  for (const x of words.slice(1)) {
    const i = x.indexOf('=');
    if (i <= 0) continue;
    const name = x.slice(0, i).toLowerCase(), value = x.slice(i + 1);
    p.set(name, p.has(name) || !value || value.includes('"') ? null : value);
  }
  return p;
}

/**
 * What Cloudflare's own check passed for the From's domain: { any, dmarc }.
 * Only the FIRST Authentication-Results field of the message is read, and only
 * when its authserv-id is AUTHSERV: a message whose first such field is anyone
 * else's passes nothing. Comments are left out and ";" splits only outside
 * quotes (resultParts). `dmarc` is a dmarc=pass whose header.from is the From's
 * domain itself. `any` is that, or an SPF pass whose smtp.mailfrom is that
 * domain or one under it, or a DKIM pass whose header.d (header.i only when
 * there is no header.d) is. Cloudflare writes two SPF results, one for the
 * HELO name (smtp.helo) and one for the envelope sender (smtp.mailfrom): only
 * a result that names smtp.mailfrom is ever counted, and a smtp.helo result
 * never is, whatever it says. A property is read from the property itself and
 * refused when its value holds a quote. A field with a quote or a backslash
 * anywhere in it, with two dmarc results, or with two spf results that both
 * name smtp.mailfrom, passes nothing: that is text the sender added. The one
 * quoted value Cloudflare writes itself is the connecting address, as in
 * `arc=pass smtp.remote-ip="2a00:1450::233"` (REMOTE_IP): it is taken out
 * before that rule, and only when it is a word of its own holding nothing but
 * the digits, letters a to f, colons and dots of an IP address.
 */
export function authPassed(headers, fromDomain) {
  const no = { any: false, dmarc: false };
  const v = String(field(headers, 'authentication-results') || '').replace(REMOTE_IP, '');
  // Cloudflare's own text holds no other quote and no backslash: one there came from the sender (the envelope sender it copies in).
  if (/["\\]/.test(v)) return no;
  const parts = resultParts(v);
  if (!parts) return no;
  const [id, ...results] = parts;
  if (String(id[0] || '').toLowerCase() !== AUTHSERV) return no;
  const named = (method) => results.filter(ws => String(ws[0] || '').toLowerCase().startsWith(`${method}=`));
  // Cloudflare writes one dmarc result: a second is text the sender added.
  if (named('dmarc').length > 1) return no;
  // Cloudflare writes one spf result for the HELO name and one for the envelope sender: a second for the envelope sender is text the sender added.
  if (named('spf').filter(ws => properties(ws).has('smtp.mailfrom')).length > 1) return no;
  const passed = (method) => results.filter(ws => String(ws[0] || '').toLowerCase() === `${method}=pass`).map(properties);
  const either = (p, a, b) => (p.has(a) ? p.get(a) : p.get(b));   // a property that is there decides, even when refused
  const domain = String(fromDomain || '').toLowerCase();
  const dmarc = !!domain && passed('dmarc').some(p => String(p.get('header.from') || '').toLowerCase() === domain);
  // Only the envelope sender's result counts for SPF; a smtp.helo result never does.
  const spf = passed('spf').some(p => aligned(p.get('smtp.mailfrom'), fromDomain));
  const dkim = passed('dkim').some(p => aligned(either(p, 'header.d', 'header.i'), fromDomain));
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

export const HTML_MOST = 32 * 1024;   // a reply's own words come first; the rest of a long HTML part is not read
const QUOTE_DIV = ['gmail_quote', 'gmail_attr', 'yahoo_quoted', 'moz-cite-prefix', 'appendonsend', 'divrplyfwdmsg', 'mail-editor-reference-message-container'];
const TAG_MOST = 1024;   // how much of a <div ...> is looked at for the markers above
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// Everything below finds what it cuts with indexOf on a copy in lower case (ASCII only, so every index is the
// same in both): no pattern that can go back over the text, so the time grows with the length and no faster.
const lower = (s) => s.replace(/[A-Z]+/g, m => m.toLowerCase());
const wordChar = (c) => !!c && /[a-z0-9_]/.test(c);
const hasWord = (s, w) => { for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) if (!wordChar(s[i - 1]) && !wordChar(s[i + w.length])) return true; return false; };
/** Where a tag `name` next opens in `low` at or after `from` ("<name" and then not a letter), or -1. */
function openTag(low, name, from) {
  for (let i = low.indexOf(`<${name}`, from); i >= 0; i = low.indexOf(`<${name}`, i + 1)) if (!wordChar(low[i + name.length + 1])) return i;
  return -1;
}
/** Just after the `</name ...>` that closes what opened at `at`, or -1 when nothing closes it. */
function closeTag(low, name, at) {
  for (let k = low.indexOf(`</${name}`, at); k >= 0; k = low.indexOf(`</${name}`, k + 1)) {
    if (wordChar(low[k + name.length + 2])) continue;
    const gt = low.indexOf('>', k);
    return gt < 0 ? -1 : gt + 1;
  }
  return -1;
}
/** `s` without each stretch from where `open` finds one to where `close` says it ends; one never closed runs to the end. */
function drop(s, open, close) {
  const low = lower(s);
  let out = '', at = 0;
  for (let i = open(low, at); i >= 0; i = open(low, at)) {
    out += s.slice(at, i);
    const j = close(low, i);
    if (j < 0) return out;
    at = j;
  }
  return out + s.slice(at);
}
/** Where the quoted message begins: a <blockquote>, an <hr>, or a <div> whose tag names one of QUOTE_DIV. -1 when none. */
function quoteAt(low) {
  let at = -1;
  const keep = (i) => { if (i >= 0 && (at < 0 || i < at)) at = i; };
  keep(openTag(low, 'blockquote', 0));
  keep(openTag(low, 'hr', 0));
  for (let i = openTag(low, 'div', 0); i >= 0 && (at < 0 || i < at); i = openTag(low, 'div', i + 1)) {
    let tag = low.slice(i, i + TAG_MOST);
    const gt = tag.indexOf('>');
    if (gt >= 0) tag = tag.slice(0, gt);
    if (QUOTE_DIV.some(w => hasWord(tag, w))) { keep(i); break; }
  }
  return at;
}
/** `s` without its tags. A "<" that no ">" follows is text, as is everything after it. */
function withoutTags(s) {
  let out = '', at = 0;
  for (let i = s.indexOf('<'); i >= 0; i = s.indexOf('<', at)) {
    const j = s.indexOf('>', i);
    if (j < 0) break;
    out += s.slice(at, i);
    at = j + 1;
  }
  return out + s.slice(at);
}

/** An HTML part's text, cut where the quoted message begins. Only the first HTML_MOST characters are read. */
export function htmlText(html) {
  let s = String(html || '').slice(0, HTML_MOST);
  s = drop(s, (low, at) => low.indexOf('<!--', at), (low, i) => { const k = low.indexOf('-->', i + 4); return k < 0 ? -1 : k + 3; });
  // The head goes when it is closed (a head never closed is left: the words may follow it); style, script and title always.
  { const low = lower(s), h = openTag(low, 'head', 0), e = h >= 0 ? closeTag(low, 'head', h) : -1; if (e > 0) s = s.slice(0, h) + s.slice(e); }
  for (const name of ['style', 'script', 'title']) s = drop(s, (low, at) => openTag(low, name, at), (low, i) => closeTag(low, name, i));
  const q = quoteAt(lower(s));
  if (q >= 0) s = s.slice(0, q);
  s = withoutTags(s.replace(/\s+/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6]|table)\s*>/gi, '\n'));
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return all; } }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
  return s.split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const MORE_TIME = new Set(['more', 'more time', 'more time please']);
const PLAIN_YES = new Set(['yes', 'yes please', 'yes pls', 'yes plz', 'yes thanks', 'yes thank you', 'yes please thanks', 'yes please thank you', 'yeah', 'yeah please', 'yep', 'yup', 'please do']);
const plainWords = (words) => String(words || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether the words are only a plain ask for more time (case, punctuation and spacing aside), and nothing else. */
export const asksMoreTime = (words) => MORE_TIME.has(plainWords(words));
/** Whether the words are only a "yes" (yes, yes please and the like). That asks for time only as the answer to an offer of it. */
export const saysYes = (words) => PLAIN_YES.has(plainWords(words));
/** Words of a note that offer more time. */
const OFFERS_TIME = /\bmore (free )?(time|days)\b|\b(7|seven) (more|extra) (free )?days\b/i;
/** Kiln's own mails to a person, as sendOnce marks them (mail.js `mail:<kind>:<site>`, the moment each went), and whether each offers more time. */
const SENT_MAILS = [['added', false], ['started', false], ['trial-soon', true], ['trial-ended', true]];
export const SOON_DAYS = 2;   // days by reply only for free days that ended, or end within this many days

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

/**
 * The newest thing the service sent this person: the newest `wrote` line on
 * their card (a note, automatic or the operator's) or the newest of Kiln's own
 * mails to them (sendOnce's marks hold the moment each went), whichever is
 * newer. { site, offers, only }: the site it was about when that is one of
 * theirs; whether it carried the offer of more time (the trial-ending and
 * trial-ended mails do; a note does when its words offer it, never the note
 * that said days were given); and their only site, if they have one.
 */
async function newestSent(env, accountId) {
  const db = env.kiln_cloud;
  const sites = ((await db.prepare('SELECT id FROM sites WHERE account_id = ? LIMIT 50').bind(accountId).all())?.results || []).map(r => r.id);
  const w = await db.prepare("SELECT site_id, at, text, send_key FROM customer_log WHERE account_id = ? AND kind = 'wrote' ORDER BY at DESC, id DESC LIMIT 1").bind(accountId).first();
  let best = w ? { at: Number(w.at) || 0, site: sites.includes(w.site_id) ? w.site_id : null, offers: OFFERS_TIME.test(String(w.text || '')) && !String(w.send_key || '').startsWith('auto:more_days_given:') } : null;
  for (const id of sites) {
    for (const [kind, offers] of SENT_MAILS) {
      let at = 0;
      try { at = Number(await env.KILN?.get(`mail:${kind}:${id}`)) || 0; } catch { at = 0; }
      if (at && (!best || at > best.at)) best = { at, site: id, offers };
    }
  }
  return { site: best?.site || null, offers: !!best?.offers, only: sites.length === 1 ? sites[0] : null };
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
  // The envelope sender is the one text a sender chooses that Cloudflare copies into its field (the SPF comment and
  // smtp.mailfrom). An honest one has no quote, bracket, ";", backslash or space; one that has could close the comment.
  if (/["();\\\s]/.test(String(message.from ?? ''))) return skip('authentication');
  // Recorded on any one of SPF, DKIM or DMARC passing for the sender's domain; more days only on DMARC (below).
  const auth = authPassed(m.headers, from.split('@')[1]);
  if (!auth.any) return skip('authentication');
  if (m.attachment) return skip('attachment');
  const id = String(field(m.headers, 'message-id') || '').trim();
  if (!/^<?[^\s<>]+@[^\s<>]+>?$/.test(id)) return skip('message_id');
  // Whose it is comes before any words are read, so mail from somebody with no account costs nothing more.
  const account = await oneAccount(env, from);
  if (!account) return skip('sender');
  const words = newWords(m.plain !== null ? m.plain : htmlText(m.html));
  if (!words) return skip('no_words');
  const seen = await digest(id.replace(/^<|>$/g, '').toLowerCase());
  if (!await take(env.kiln_cloud, `reply:${seen}`, { until: now + SEEN_DAYS * 86400e3, now })) return skip('seen');
  const line = await addLine(env, { account_id: account, kind: 'replied', text: words, by: 'person', via: 'mail', at: now });
  // Days by reply only for a plain ask for time, or a bare "yes" when the newest thing sent to them offered time;
  // only on DMARC; and only for a site with no subscription whose free days ended or end within SOON_DAYS
  // (moreFreeDays `within`). Anything else is a reply like any other: recorded, the operator told, nothing given.
  let days = null;
  const ask = asksMoreTime(words), yes = !ask && saysYes(words);
  const last = ask || yes ? await newestSent(env, account) : null;
  if (ask || (yes && last.offers)) {
    const site = last.site || last.only;
    if (!auth.dmarc) days = { given: false, reason: 'not_dmarc' };
    else days = site
      ? await autoMoreDays(env, account, site, { now, grant: (s) => moreFreeDays(env, s, { always: true, within: SOON_DAYS * 86400e3, now }), origin: serviceAddress(env) || null })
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
  // Forwarding to the address the mail came to would hand it straight back here. Nothing is forwarded; the error
  // gives the sender a temporary answer (never a bounce), so the message comes again once the setting is fixed.
  const self = [env?.CUSTOMER_MAIL_REPLY_TO, message?.to].map(a => String(a || '').trim().toLowerCase()).filter(Boolean);
  if (self.includes(to.toLowerCase())) { say({ kept: false, reason: 'config_loop' }); throw new Error('replies: NOTIFY_TO is the reply address itself, so forwarding would loop'); }
  await message.forward(to);
  if (!repliesInOn(env)) return { kept: false, reason: 'off' };
  let r;
  try { r = await keepReply(message, env, { now }); }
  catch (e) { r = { kept: false, reason: e instanceof Odd ? 'unreadable' : 'error', detail: String(e?.message || e).slice(0, 120) }; }
  say(r);
  return r;
}
