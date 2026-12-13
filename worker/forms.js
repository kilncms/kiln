/**
 * Forms: a form on a customer's site that sends its entries to Kiln
 * (migration 0040). The page keeps a plain HTML <form> whose action is this
 * service's /f/<id>; Kiln checks the entry, keeps it 90 days and emails it to
 * the site's owner. It works wherever the site is hosted, on both plans.
 *
 *   POST /f/<id>                  public: one entry (form-encoded, multipart without files, or JSON)
 *   GET  /f/<id>/thanks           public: the thank-you page a browser lands on when the form names no page of its own
 *   GET  /cloud/forms?site=       the site's forms, with how many entries each has and the address its pages post to
 *   POST /cloud/forms             {site, form: {id?, name, fields, thanks?, redirect?, notify_owner?, off?}}: make or change one
 *   POST /cloud/forms/remove      {site, form}: one form and all its entries go
 *   GET  /cloud/forms/entries     ?site=&form=&before=&limit=: entries, newest first
 *   GET  /cloud/forms/entries.csv ?site=&form=: every entry as a file
 *   POST /cloud/forms/entries/delete {site, form, ids: [..]} or {site, form, all: true}
 *
 * The switch is FORMS ("on" exactly), with customer mail and the two
 * Turnstile settings (FORMS_TURNSTILE_SITE_KEY, FORMS_TURNSTILE_SECRET). Off,
 * /f/ answers 404 and no form can be made; the owner can still read, download
 * and delete the entries already kept, since they are the owner's.
 *
 * An entry, in order: the form and its site (a form that is off, or a site
 * whose plan gives no access, takes nothing), the body (64 KB at most; a file
 * is left out), the hidden honeypot field (filled: answered like a sent entry,
 * nothing kept), the fields the owner set and nothing else (required, an email
 * address, a phone number, one of the choices, a length), no card number in
 * any value, then the person check. An entry with no Turnstile token, from a
 * browser, gets a page on this service with the check, which sends the entry
 * on by itself; from a script it gets `check`. Before that page is served, the
 * browser must say the entry comes from the site's own host or its www twin
 * (Origin, or Referer when there is no Origin), and a post that names any
 * other origin is refused at any step. The token must be solved on
 * this service's own host, with the action "kiln-form" and the form's id, so
 * one widget serves every customer's domain. Then ten entries an hour from one
 * connection to one site (IPv6 by its /64, under a hash that changes daily),
 * 200 a day and 10,000 kept for one site, and one email to the owner: 100 a
 * day for one site, 300 a day for one account and 500 an hour for the service
 * (the operator is told once an hour when that runs out), and only to an
 * address Kiln has confirmed. Otherwise the entry is still kept, marked not
 * emailed, with the reason in `not_emailed`.
 *
 * Kiln refuses a form set up to ask for a password or a card: a field of type
 * password, or a name, label or autocomplete that says password (in several
 * languages), card number, CVV, expiry, PIN or social security number. That
 * check sees only the fields the owner saves, not the page's HTML, so Kiln
 * also refuses any entry holding a card number, and takes entries only from
 * the site's own pages.
 *
 * FORMS_ORIGIN, when set, is the one host forms answer on (formsHost): a host
 * of its own, so the pages here whose words customers and visitors write
 * never share the sign-in host.
 */
import { take, giveBack } from './gates.js';
import { mailAddress, addressSql, customerMailOn, POSTAL } from './mail.js';
import { readBodyCapped } from './body.js';
import { alertFormsLimit } from './owner-alerts.js';   // owner-alerts.js imports cloud.js, which imports this file: only functions cross, called later
import { connectionGroup } from './prospects.js';
import { siteHasAccess } from './cloud.js';   // cloud.js imports this file: only functions cross, called later
import { notReady } from './engage.js';
import { noteProblem } from './problems.js';

const HOUR = 3600e3, DAY = 86400e3;
export const FORM_KEEP_DAYS = 90;
export const MOST_FORMS = 20;            // forms on one site
export const MOST_FIELDS = 30;           // fields on one form
export const MOST_SHORT = 500;           // characters in a field that is not long text
export const MOST_LONG = 5000;           // characters in long text
export const MOST_BODY = 64 * 1024;      // bytes of one entry as sent
export const SENDS_PER_HOUR = 10;        // entries from one connection to one site in an hour
export const ENTRIES_PER_DAY = 200;      // entries one site takes in a day
export const MOST_KEPT = 10000;          // entries kept for one site at once
export const MAILS_PER_SITE_DAY = 100;   // entry emails for one site in a day
export const MAILS_PER_HOUR = 500;       // entry emails an hour for the whole service
export const MAILS_PER_ACCOUNT_DAY = 300; // entry emails a day for all of one account's sites
export const DELETE_GROUP = 90;          // entry ids in one delete statement: D1 binds at most 100 values a statement
const PRUNE_MOST = 5000;                 // entries the five-minute job removes in one statement
export const FIELD_TYPES = Object.freeze(['text', 'email', 'tel', 'textarea', 'select', 'checkbox']);
export const TURNSTILE_ACTION = 'kiln-form';
export const DEFAULT_THANKS = 'Thank you. Your message has been sent.';
export const HONEYPOT = '_kiln_hp';
const PAGE_FIELD = '_kiln_page', TOKEN = 'cf-turnstile-response';
const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const FORM_ID = /^[a-z0-9]{20}$/;
const FIELD_NAME = /^[A-Za-z0-9_.\-\[\]]{1,80}$/;

const secret = (env) => String(env?.FORMS_TURNSTILE_SECRET || '').trim();
const siteKey = (env) => String(env?.FORMS_TURNSTILE_SITE_KEY || '').trim();
/** Forms take entries and can be made: FORMS is "on", there is a database, customer mail, and the Turnstile widget's two keys. */
export const formsOn = (env) => String(env?.FORMS || '').trim() === 'on' && !!env?.kiln_cloud && customerMailOn(env) && !!secret(env) && !!siteKey(env) && formsHost(env) !== false;

/** The one host forms answer on: FORMS_ORIGIN's. null when it is not set; false when it is set but is not an https address with no path (forms then stay off). */
export function formsHost(env) {
  const v = String(env?.FORMS_ORIGIN || '').trim();
  if (!v) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash ? u.host.toLowerCase() : false; }
  catch { return false; }
}
/** True when the request reached FORMS_ORIGIN's host and that host is not the service's own (HOSTING_SERVICE_URL's): it then serves /f/ and nothing else. */
export function formsOnlyHost(env, url) {
  const own = formsHost(env);
  if (!own || url.host.toLowerCase() !== own) return false;
  try { return new URL(String(env?.HOSTING_SERVICE_URL || '')).host.toLowerCase() !== own; } catch { return false; }
}

const SAID = {
  required: (l) => `Please fill in "${l}".`,
  bad_email: (l) => `"${l}" needs an email address, like name@example.com.`,
  bad_phone: (l) => `"${l}" needs a phone number.`,
  bad_choice: (l) => `Please choose one of the choices for "${l}".`,
  too_long: (l) => `"${l}" is too long. Please make it shorter.`,
  card: () => 'This form cannot take card numbers. Please take the number out and send it again.',
  empty: () => 'The form was empty. Please fill it in and send it again.',
  check: () => 'We could not check that a person sent this. Go back to the page, reload it and send the form again.',
  too_often: () => 'This form has had a lot of entries from your connection. Please try again in an hour.',
  busy: () => 'This form is not taking more entries today. Please try again tomorrow.',
  closed: () => 'This form is not taking entries just now.',
  too_big: () => 'That is more than this form can take. Please make it shorter.',
  bad_body: () => 'The form did not arrive in a way Kiln can read. Nothing was sent.',
  unavailable: () => 'This form is not working just now. Nothing was sent. Please try again later.',
  elsewhere: () => 'This form takes entries only from its own site. Nothing was sent.',
};
const said = (code, label = '') => (SAID[code] || SAID.unavailable)(label);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = (v, most) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');
const hostOf = (origin) => { try { return new URL(origin).host; } catch { return 'your site'; } };

// ---------------------------------------------------------------------------
// What a form may ask for

const SENSITIVE = new RegExp([
  'pass ?(word|code|phrase)', 'passw[oö]rt', 'passwd', '\\bpwd\\b', '\\bpin\\b',
  // "password" in other languages
  'kennwort', 'wachtwoord', 'contrase[nñ]a', 'mot ?de ?passe', '\\bsenhas?\\b', '\\bpassord\\b', 'l[oö]senord', 'salasana', 'adgangskode', '\\bhas[lł]o\\b',
  'пароль', 'パスワード', '暗証番号', '密码', '密碼', '비밀번호',
  'card ?(number|num|no\\b|#)', 'credit ?card', 'debit ?card', '\\bcc ?(num|number|no|csc|cvv|cvc|exp)', '\\bcvv2?\\b', '\\bcvc2?\\b', '\\bcsc\\b', 'security code',
  'expir(y|ation) ?(date|month|year)', '\\bssn\\b', 'social security', 'routing number', '\\biban\\b',
  // "card number" in other languages
  'kartennummer', 'kreditkarte', 'n[uú]mero de (la )?tarjeta', 'num[eé]ro de (la )?carte', 'n[uú]mero do cart[aã]o', 'カード番号', '卡号', '卡號',
].join('|'), 'i');
const SENSITIVE_AUTOCOMPLETE = /^(cc-|current-password|new-password|one-time-code)/i;
/** True for a field that asks for a password, a card or a like secret: by its type, its autocomplete, or the words of its name and label. */
export function sensitiveField(f) {
  if (String(f?.type || '').trim().toLowerCase() === 'password') return true;
  if (SENSITIVE_AUTOCOMPLETE.test(String(f?.autocomplete || '').trim())) return true;
  const words = `${f?.name || ''} ${f?.label || ''}`.normalize('NFC').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-\[\].]+/g, ' ');
  return SENSITIVE.test(words);
}

function luhn(d) {
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) { let n = d.charCodeAt(i) - 48; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
}
const CARD_START = /^(?:[3-6]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/;   // 3 to 6, and Mastercard's 2221 to 2720
/**
 * True when a value holds what looks like a payment card number: 13 to 19
 * digits on their own, perhaps split by spaces, dashes, dots, slashes or
 * underscores, starting as a card does, that pass the card check digit (which
 * most long phone and order numbers fail). A run of digits right after "+" is
 * a phone number in international form and is not read from there.
 */
export function looksLikeCard(v) {
  for (const m of String(v ?? '').matchAll(/(?<![\d+])(?:\d[ .\/_-]?){12,18}\d(?!\d)/g)) {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && CARD_START.test(d) && luhn(d)) return true;
  }
  return false;
}

/** The owner's fields, cleaned: { ok, fields } or { ok: false, code, field }. */
export function cleanFields(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, code: 'no_fields' };
  if (list.length > MOST_FIELDS) return { ok: false, code: 'too_many_fields' };
  const seen = new Set(), out = [];
  for (const f of list) {
    if (!f || typeof f !== 'object') return { ok: false, code: 'bad_field' };
    if (sensitiveField(f)) return { ok: false, code: 'sensitive_field', field: oneLine(String(f.label || f.name || ''), 80) };
    const name = typeof f.name === 'string' ? f.name.trim() : '';
    if (!FIELD_NAME.test(name) || name.startsWith('_kiln') || name === TOKEN || seen.has(name)) return { ok: false, code: 'bad_field', field: oneLine(name, 80) };
    if (!FIELD_TYPES.includes(f.type)) return { ok: false, code: 'bad_field', field: name };
    const label = oneLine(f.label, 200);
    if (!label) return { ok: false, code: 'bad_field', field: name };
    const field = { name, label, type: f.type, required: f.required === true };
    if (f.type === 'select') {
      const options = [...new Set((Array.isArray(f.options) ? f.options : []).map(o => oneLine(o, 200)).filter(Boolean))];
      if (!options.length || options.length > 50) return { ok: false, code: 'bad_field', field: name };
      field.options = options;
    }
    seen.add(name);
    out.push(field);
  }
  return { ok: true, fields: out };
}

const twin = (host) => (host.startsWith('www.') ? host.slice(4) : `www.${host}`);
/** Where a browser goes after a sent entry: '' (Kiln's thank-you page), a path on the site, or a page of the site itself. null: not allowed. */
export function cleanRedirect(v, siteOrigin) {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return '';
  if (typeof v !== 'string' || v.length > 500) return null;
  const s = v.trim();
  if (/^\/(?![\/\\])/.test(s)) return /[\s\u0000-\u001f]/.test(s) ? null : s;
  try {
    const u = new URL(s), site = new URL(siteOrigin);
    return u.protocol === 'https:' && (u.host === site.host || u.host === twin(site.host)) && !u.username && !u.password ? u.toString() : null;
  } catch { return null; }
}

/** A form as the owner sent it, cleaned: { ok, form } or { ok: false, code, field? }. */
export function cleanForm(input, siteOrigin) {
  if (!input || typeof input !== 'object') return { ok: false, code: 'bad_form' };
  const fields = cleanFields(input.fields);
  if (!fields.ok) return fields;
  const redirect = cleanRedirect(input.redirect, siteOrigin);
  if (redirect === null) return { ok: false, code: 'bad_redirect' };
  const thanks = typeof input.thanks === 'string' ? input.thanks.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 1000) : '';
  return { ok: true, form: { name: oneLine(input.name, 100) || 'Form', fields: fields.fields, thanks: thanks || DEFAULT_THANKS, redirect, notify_owner: input.notify_owner !== false, off: input.off === true } };
}

// ---------------------------------------------------------------------------
// One entry

/**
 * An entry's values by name, from the body: { ok, values: Map<name, string[]> } or { ok: false, code }. A file is left out.
 * The body is read piece by piece and dropped past MOST_BODY (body.js), also when it came with no Content-Length.
 */
async function readBody(request) {
  let got;
  try { got = await readBodyCapped(request, MOST_BODY); } catch { return { ok: false, code: 'bad_body' }; }
  if (got.tooLarge) return { ok: false, code: 'too_big' };
  const text = got.text;
  const type = String(request.headers.get('Content-Type') || '').toLowerCase();
  const values = new Map();
  const add = (k, v) => {
    if (typeof v === 'boolean') v = v ? 'on' : '';
    else if (typeof v === 'number') v = String(v);
    if (typeof v !== 'string' || typeof k !== 'string') return;
    if (!values.has(k)) values.set(k, []);
    if (values.get(k).length < 20) values.get(k).push(v);
  };
  try {
    if (type.startsWith('application/x-www-form-urlencoded')) for (const [k, v] of new URLSearchParams(text)) add(k, v);
    else if (type.startsWith('multipart/form-data')) for (const [k, v] of await new Response(text, { headers: { 'Content-Type': request.headers.get('Content-Type') } }).formData()) add(k, v);
    else if (type.startsWith('application/json')) {
      const o = JSON.parse(text);
      if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, code: 'bad_body' };
      for (const [k, v] of Object.entries(o)) (Array.isArray(v) ? v : [v]).forEach(x => add(k, x));
    } else return { ok: false, code: 'bad_body' };
  } catch { return { ok: false, code: 'bad_body' }; }
  if (values.size > 200) return { ok: false, code: 'too_big' };
  return { ok: true, values };
}

const firstOf = (values, name) => (values.get(name) || []).find(v => String(v).trim()) || '';

/**
 * The entry checked against the owner's fields: { ok, data, list, replyTo }
 * or { ok: false, code, label }. Only the owner's fields are kept; anything
 * else sent with them is left out.
 */
export function checkEntry(fields, values) {
  const data = Object.create(null), list = [];   // a field may be named __proto__ or constructor
  let replyTo = null;
  for (const f of fields) {
    const all = (values.get(f.name) || []).map(String);
    let v;
    if (f.type === 'checkbox') v = all.map(x => oneLine(x, MOST_SHORT)).filter(Boolean).map(x => (x === 'on' ? 'Yes' : x)).join(', ');
    else if (f.type === 'textarea') v = (all.find(x => x.trim()) || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ').trim();
    else v = (all.find(x => x.trim()) || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (v.length > (f.type === 'textarea' ? MOST_LONG : MOST_SHORT)) return { ok: false, code: 'too_long', label: f.label };
    if (!v) { if (f.required) return { ok: false, code: 'required', label: f.label }; }
    else if (f.type === 'email') { const e = mailAddress(v); if (!e) return { ok: false, code: 'bad_email', label: f.label }; replyTo = replyTo || e; }
    else if (f.type === 'tel' && !(/^[0-9+().\-\s\/#*xext]{3,40}$/i.test(v) && (v.match(/\d/g) || []).length >= 3)) return { ok: false, code: 'bad_phone', label: f.label };
    else if (f.type === 'select' && !(f.options || []).includes(v)) return { ok: false, code: 'bad_choice', label: f.label };
    if (looksLikeCard(v)) return { ok: false, code: 'card', label: f.label };
    data[f.name] = v;
    list.push({ label: f.label, value: v, type: f.type });
  }
  if (!list.some(x => x.value)) return { ok: false, code: 'empty' };
  return { ok: true, data, list, replyTo };
}

/** The page an entry was sent from: host and path only (a query string can carry anything). */
export function pageOf(given, referer) {
  for (const v of [given, referer]) {
    try { const u = new URL(String(v || '')); if (/^https?:$/.test(u.protocol)) return `${u.host}${u.pathname}`.slice(0, 300); } catch { /* the next */ }
  }
  return null;
}

const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text))).slice(0, 32);
}
const connectionKey = async (env, siteId, ip, now) => `fsend:${siteId}:${await hmac(secret(env), `ip:${Math.floor(now / DAY)}:${connectionGroup(ip)}`)}`;

async function turnstileOk(env, token, ip, host, formId) {
  const body = new URLSearchParams({ secret: secret(env), response: token });
  if (ip) body.set('remoteip', ip);
  const res = await fetch(TURNSTILE_VERIFY, { method: 'POST', body });
  if (!res.ok) throw new Error(`turnstile ${res.status}`);
  const d = await res.json();
  return !!d && d.success === true && d.hostname === host && d.action === TURNSTILE_ACTION && d.cdata === formId;
}

/**
 * The email to the owner: the form's name and the site's host in the subject
 * (never a visitor's words). Every line the visitor wrote, and the page they
 * say they sent it from, is quoted ("> ") under a line saying it came from a
 * visitor to the site and not from Kiln, so nothing they write reads as Kiln's.
 */
export function entryMail(env, form, entry, page, at) {
  const host = hostOf(form.origin);
  const name = oneLine(form.name, 80) || 'Form';
  const dash = String(env?.CLOUD_DASHBOARD || 'https://app.kilncms.com').replace(/\/+$/, '');
  const when = new Date(at).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const lines = entry.list.map(({ label, value, type }) => (type === 'textarea' && value.includes('\n') ? `${label}:\n${value}` : `${label}: ${value || '(left empty)'}`));
  if (page) lines.push(`Page: ${page}`);
  const quoted = lines.join('\n').split('\n').map(l => (l ? `> ${l}` : '>')).join('\n');
  const text = [
    `Someone sent the form "${name}" on ${host}.`,
    `Written by a visitor to ${host}, not by Kiln:\n${quoted}`,
    `Sent ${when} (UTC).`,
    entry.replyTo ? 'To answer them, reply to this email.' : null,
    `Every entry is in your Kiln dashboard for ${FORM_KEEP_DAYS} days, where you can download or delete them:\n${dash}/`,
    `You are getting this because the form "${name}" on ${host} sends its entries to this address. You can change that in your Kiln dashboard.\n${POSTAL}`,
  ].filter(Boolean).join('\n\n');
  return { subject: `New entry: ${name} on ${host}`.replace(/[\r\n]+/g, ' ').slice(0, 200), text };
}

/**
 * Where an entry may be emailed: the address Kiln writes to for the account
 * (mail.js, addressSql), and only when Kiln knows it is the person's: Google's
 * address (Google confirmed it at sign-in), the email sign-in's (its link
 * proved it), or an address confirmed by Kiln's link (address.js,
 * email_confirmed_at). An address Kiln never confirmed (from a GitHub
 * profile, or typed into the payment page) gets no entries: they are kept,
 * not emailed. { to } or { to: null, reason: 'no_address' | 'unconfirmed' }.
 */
export async function entryAddress(env, accountId) {
  const row = await env.kiln_cloud.prepare(`SELECT ${await addressSql(env)}, a.google_sub, a.signin_email, a.email_confirmed_at FROM accounts a WHERE a.id = ?`).bind(accountId).first();
  const to = mailAddress(row?.email);
  if (!to) return { to: null, reason: 'no_address' };
  return row.google_sub || row.signin_email || row.email_confirmed_at ? { to } : { to: null, reason: 'unconfirmed' };
}

/**
 * The service's entry emails for this hour are used up: the entry is counted
 * under that hour (`frefused:<until>`) and the operator is told once an hour
 * (owner-alerts.js), as the box on kilncms.com does. Never throws.
 */
async function serviceHourUsed(env, db, now) {
  try {
    const until = Number((await db.prepare('SELECT until FROM gates WHERE key = ?').bind('fmail:all').first())?.until) || now + HOUR;
    const key = `frefused:${until}`;
    await take(db, key, { most: 1e9, until, now });
    const refused = Number((await db.prepare('SELECT n FROM gates WHERE key = ?').bind(key).first())?.n) || 1;
    await alertFormsLimit(env, { most: MAILS_PER_HOUR, until, refused });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'form_limit_not_told', detail: String(e?.message || e).slice(0, 160) }));
  }
}

/** Emails one kept entry to the site's owner. Never throws; the entry stays kept whatever happens here, and when it is not emailed its row says why (`not_emailed`). */
async function mailEntry(env, form, entry, page, now, entryId) {
  const db = env.kiln_cloud;
  const keptOnly = async (reason) => {
    try { await db.prepare('UPDATE form_entries SET not_emailed = ? WHERE id = ?').bind(reason, entryId).run(); } catch { /* the row still says emailed = 0 */ }
    return { sent: false, reason };
  };
  if (!form.notify_owner) return keptOnly('off');
  let to;
  try { to = await entryAddress(env, form.account_id); } catch { return keptOnly('no_address'); }
  if (!to.to) return keptOnly(to.reason);
  const siteKeyName = `fmail:${form.site_id}`, accountKeyName = `fmail:acct:${form.account_id}`;
  try {
    if (!(await take(db, siteKeyName, { most: MAILS_PER_SITE_DAY, until: now + DAY, now }))) return keptOnly('site_day');
    if (!(await take(db, accountKeyName, { most: MAILS_PER_ACCOUNT_DAY, until: now + DAY, now }))) { await giveBack(db, siteKeyName); return keptOnly('account_day'); }
    if (!(await take(db, 'fmail:all', { most: MAILS_PER_HOUR, until: now + HOUR, now }))) {
      await giveBack(db, siteKeyName);
      await giveBack(db, accountKeyName);
      await serviceHourUsed(env, db, now);
      return keptOnly('service_hour');
    }
  } catch { return keptOnly('not_counted'); }
  const mail = entryMail(env, form, entry, page, now);
  const from = mailAddress(env.CUSTOMER_MAIL_FROM);
  try {
    await env.NOTIFY.send({ to: to.to, from: { email: from, name: 'Kiln' }, replyTo: entry.replyTo || mailAddress(env.CUSTOMER_MAIL_REPLY_TO) || from, subject: mail.subject, text: mail.text });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'form_mail_failed', form: form.id, detail: String(e?.message || e).slice(0, 160) }));
    try { await noteProblem(env, { kind: 'email_not_sent', site_id: form.site_id, detail: 'form' }); } catch { /* counted or not, the entry is kept */ }
    return keptOnly('send_failed');
  }
  try { await db.prepare('UPDATE form_entries SET emailed = 1 WHERE id = ?').bind(entryId).run(); } catch { /* it went; the row says not yet */ }
  return { sent: true };
}

// ---------------------------------------------------------------------------
// What the visitor sees

const PAGE_STYLE = 'body{margin:0;font:17px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:#faf8f5;color:#1d1b18}main{max-width:34rem;margin:12vh auto;padding:0 16px}h1{font-size:1.6rem;margin:0 0 .5rem}p{margin:.6rem 0}a{color:#9a3b12}button{font:inherit;padding:.55rem 1.2rem;border-radius:8px;border:1px solid #9a3b12;background:#9a3b12;color:#fff;cursor:pointer}.cf-turnstile{margin:1rem 0}@media (prefers-color-scheme:dark){body{background:#1a1816;color:#eee7df}a{color:#f0a07a}}';
function plainPage(title, inner, status = 200, { csp, extraHead = '' } = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${PAGE_STYLE}</style>${extraHead}</head><body><main>${inner}</main></body></html>`;
  return new Response(html, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': csp || "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'",
  } });
}
const backLink = (origin) => (origin ? `<p><a href="${esc(origin)}">Back to ${esc(hostOf(origin))}</a></p>` : '');

/** The person check for a browser that sent no token: the entry goes on by itself once Turnstile is done. Nothing is kept until then. */
function checkPage(env, form, values, page) {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  // The page the entry came from goes on with it (as host and path): the check page's own post sends no referrer.
  const hidden = form.fieldsList.map(f => f.name).flatMap(n => (values.get(n) || []).map(v => `<input type="hidden" name="${esc(n)}" value="${esc(v)}">`)).join('')
    + (page ? `<input type="hidden" name="${PAGE_FIELD}" value="${esc(`https://${page}`)}">` : '');
  const inner = `<h1>One moment</h1><p>Kiln is checking that a person is sending this form on ${esc(hostOf(form.origin))}. It sends by itself when the check is done.</p>`
    + `<form id="kf" method="post" action="/f/${esc(form.id)}">${hidden}<div class="cf-turnstile" data-sitekey="${esc(siteKey(env))}" data-action="${TURNSTILE_ACTION}" data-cdata="${esc(form.id)}" data-callback="kilnChecked"></div><button type="submit">Send</button></form>`
    + '<noscript><p>This check needs JavaScript. Turn it on, then go back and send the form again.</p></noscript>';
  const head = `<script nonce="${nonce}">function kilnChecked(){document.getElementById('kf').submit();}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`;
  const csp = `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'`;
  return plainPage('One moment', inner, 200, { csp, extraHead: head });
}

/** The host a browser says a post came from: Origin's, or Referer's when Origin is missing or "null". null when it says neither. */
function sentFromHost(request) {
  for (const h of ['Origin', 'Referer']) {
    const v = request.headers.get(h);
    if (!v || v === 'null') continue;
    try { return new URL(v).host.toLowerCase(); } catch { return null; }
  }
  return null;
}
const siteHosts = (origin) => { try { const h = new URL(origin).host.toLowerCase(); return [h, twin(h)]; } catch { return []; } };

const wantsJson = (request) => /application\/json/i.test(request.headers.get('Accept') || '') || /^application\/json/i.test(request.headers.get('Content-Type') || '');
const OPEN = { 'Access-Control-Allow-Origin': '*', Vary: 'Origin' };   // a public route that holds no cookie and no session
const jsonOut = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...OPEN, ...headers } });

/** POST /f/<id> (and its preflight), GET /f/<id>/thanks. `now` for tests. */
export async function formsPublic(request, env, { now = Date.now() } = {}) {
  const url = new URL(request.url);
  const m = /^\/f\/([a-z0-9]{20})(\/thanks)?\/?$/.exec(url.pathname);
  const own = formsHost(env);
  if (!m || !formsOn(env) || (own && url.host.toLowerCase() !== own)) return new Response('Not found', { status: 404 });
  const id = m[1];
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...OPEN, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Accept', 'Access-Control-Max-Age': '86400' } });
  const db = env.kiln_cloud;
  let form = null;
  try {
    form = await db.prepare(`SELECT f.id, f.site_id, f.name, f.fields, f.thanks, f.redirect, f.notify_owner, f.off, s.account_id, s.origin, s.status, s.access_until
      FROM forms f JOIN sites s ON s.id = f.site_id WHERE f.id = ?`).bind(id).first();
  } catch (e) {
    console.warn(JSON.stringify({ evt: notReady(e) ? 'forms_not_ready' : 'form_not_read', detail: String(e?.message || e).slice(0, 160) }));
    return request.method === 'POST' && wantsJson(request) ? jsonOut({ ok: false, code: 'unavailable', error: said('unavailable') }, 503) : plainPage('Not sent', `<h1>Not sent</h1><p>${esc(said('unavailable'))}</p>`, 503);
  }

  if (m[2]) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
    if (!form || form.off || !siteHasAccess(form, now)) return plainPage('Not found', '<h1>Not found</h1><p>There is no form here.</p>', 404);
    return plainPage('Sent', `<h1>Sent</h1><p>${esc(form.thanks || DEFAULT_THANKS).replace(/\n/g, '<br>')}</p>${backLink(form.origin)}`);
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST, OPTIONS' } });

  const asJson = wantsJson(request);
  const refuse = (code, status, label = '') => (asJson
    ? jsonOut({ ok: false, code, error: said(code, label), ...(label ? { field: label } : {}) }, status)
    : plainPage('Not sent', `<h1>Not sent</h1><p>${esc(said(code, label))}</p>${['required', 'bad_email', 'bad_phone', 'bad_choice', 'too_long', 'card', 'empty'].includes(code) ? '<p>Go back to the form, put it right and send it again.</p>' : ''}${backLink(form?.origin)}`, status));
  if (!form) return refuse('closed', 404);
  if (form.off || !siteHasAccess(form, now)) return refuse('closed', 403);

  const read = await readBody(request);
  if (!read.ok) return refuse(read.code, read.code === 'too_big' ? 413 : 400);
  const { values } = read;
  let fields;
  try { fields = JSON.parse(form.fields); } catch { fields = []; }
  form.fieldsList = Array.isArray(fields) ? fields : [];
  const thanked = () => (asJson ? jsonOut({ ok: true, message: form.thanks || DEFAULT_THANKS })
    : new Response(null, { status: 303, headers: { Location: form.redirect ? new URL(form.redirect, form.origin).toString() : `${url.origin}/f/${id}/thanks`, 'Cache-Control': 'no-store' } }));
  // The honeypot: a field no person sees. Filled in, the entry is answered as sent and nothing is kept.
  if (firstOf(values, HONEYPOT)) return thanked();

  // Where it came from. Before the check page is served, a browser must say it is on the site's own host or its www twin, so
  // a page anywhere else cannot use this form. The check page's own post says Origin: null and sends no Referer; its Turnstile
  // token ties it to this host and this form. A post that names any other origin is refused, token or not.
  const token = firstOf(values, TOKEN).trim();
  const from = sentFromHost(request), site = siteHosts(form.origin);
  const realOrigin = !!request.headers.get('Origin') && request.headers.get('Origin') !== 'null';
  if (!token && !asJson && !(from && site.includes(from))) return refuse('elsewhere', 403);
  if (realOrigin && !(from && (site.includes(from) || from === url.host.toLowerCase()))) return refuse('elsewhere', 403);

  const entry = checkEntry(form.fieldsList, values);
  if (!entry.ok) return refuse(entry.code, 400, entry.label || '');
  const page = pageOf(firstOf(values, PAGE_FIELD), request.headers.get('Referer'));
  if (!token) return asJson ? refuse('check', 400) : checkPage(env, form, values, page);
  if (token.length > 2048) return refuse('check', 403);

  const ip = request.headers.get('CF-Connecting-IP') || '';
  try {
    if (!(await take(db, await connectionKey(env, form.site_id, ip || 'unknown', now), { most: SENDS_PER_HOUR, until: now + HOUR, now }))) return refuse('too_often', 429);
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'form_not_counted', detail: String(e?.message || e).slice(0, 160) }));
    return refuse('unavailable', 503);
  }
  try { if (!(await turnstileOk(env, token, ip, url.hostname, form.id))) return refuse('check', 403); }
  catch (e) {
    console.warn(JSON.stringify({ evt: 'form_turnstile_not_read', detail: String(e?.message || e).slice(0, 160) }));
    return refuse('unavailable', 503);
  }

  let row = null;
  try {
    if (!(await take(db, `fday:${form.site_id}`, { most: ENTRIES_PER_DAY, until: now + DAY, now }))) return refuse('busy', 429);
    const kept = Number((await db.prepare('SELECT COUNT(*) AS n FROM form_entries WHERE site_id = ?').bind(form.site_id).first())?.n) || 0;
    if (kept >= MOST_KEPT) return refuse('busy', 429);
    row = await db.prepare('INSERT INTO form_entries (form_id, site_id, at, expires_at, data, page, emailed) VALUES (?, ?, ?, ?, ?, ?, 0) RETURNING id')
      .bind(form.id, form.site_id, now, now + FORM_KEEP_DAYS * DAY, JSON.stringify(entry.data), page).first();
  } catch (e) {
    console.warn(JSON.stringify({ evt: notReady(e) ? 'forms_not_ready' : 'form_entry_not_saved', detail: String(e?.message || e).slice(0, 160) }));
    return refuse('unavailable', 503);
  }
  await mailEntry(env, form, entry, page, now, row?.id);
  return thanked();
}

// ---------------------------------------------------------------------------
// The owner's side (from the dashboard)

const out = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const SITE_NOT_YOURS = { error: 'That site is not on this account.', code: 'no_such_site' };
const FORM_WORDS = {
  off: 'Forms are not switched on yet.',
  no_fields: 'A form needs at least one field.',
  too_many_fields: `A form can have at most ${MOST_FIELDS} fields.`,
  bad_field: 'One of the fields is not right: each needs a name, a label and a type, and a dropdown needs its choices.',
  sensitive_field: 'Kiln forms cannot ask for passwords, card numbers or other secrets like them. Take that field out.',
  bad_redirect: 'The page to go to after sending must be a page of this site.',
  bad_form: 'The form did not arrive in a way Kiln can read.',
  too_many_forms: `A site can have at most ${MOST_FORMS} forms.`,
  no_such_form: 'That form is not on this site.',
};
const formRefused = (code, status = 400, more = {}) => out({ error: FORM_WORDS[code] || FORM_WORDS.bad_form, code, ...more }, status);
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(20)); return [...b].map(x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
/** The address a form's page posts to: FORMS_ORIGIN when it is set (it is in every page's HTML, so it must not change), else this service's own. */
export const formAction = (env, url, id) => `${String(env?.FORMS_ORIGIN || url.origin).replace(/\/+$/, '')}/f/${id}`;

function formOut(env, url, r) {
  let fields = [];
  try { fields = JSON.parse(r.fields); } catch { /* shown empty */ }
  return { id: r.id, name: r.name, fields, thanks: r.thanks || DEFAULT_THANKS, redirect: r.redirect || '', notify_owner: !!r.notify_owner, off: !!r.off,
    created_at: r.created_at, updated_at: r.updated_at, entries: Number(r.entries) || 0, newest: r.newest || null, action: formAction(env, url, r.id) };
}

/** The forms routes. Answers null for a path that is not one of them. `sess` is the dashboard session; the site must be on its account. */
export async function formsCloud(request, env, url, path, sess, { now = Date.now() } = {}) {
  if (path !== '/cloud/forms' && !path.startsWith('/cloud/forms/')) return null;
  if (!sess) return out({ error: 'not signed in' }, 401);
  const db = env.kiln_cloud;
  if (!db) return out({ ok: true, on: false, forms: [] });
  const write = request.method === 'POST';
  const body = write ? await request.json().catch(() => ({})) : {};
  const siteId = String((write ? body.site ?? body.id : url.searchParams.get('site')) || '');
  const formId = String((write ? body.form?.id ?? body.form : url.searchParams.get('form')) || '');
  try {
    const site = await db.prepare('SELECT id, origin, status FROM sites WHERE id = ? AND account_id = ?').bind(siteId, sess.account_id).first();
    if (!site) return out(SITE_NOT_YOURS, 404);
    const ownForm = async () => (FORM_ID.test(formId) ? db.prepare('SELECT * FROM forms WHERE id = ? AND site_id = ?').bind(formId, site.id).first() : null);

    if (path === '/cloud/forms' && request.method === 'GET') {
      const { results } = await db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM form_entries e WHERE e.form_id = f.id) AS entries,
          (SELECT MAX(at) FROM form_entries e WHERE e.form_id = f.id) AS newest FROM forms f WHERE f.site_id = ? ORDER BY f.created_at, f.id`).bind(site.id).all();
      return out({ ok: true, on: formsOn(env), keep_days: FORM_KEEP_DAYS, forms: (results || []).map(r => formOut(env, url, r)) });
    }

    if (path === '/cloud/forms' && write) {
      if (!formsOn(env)) return formRefused('off', 404);
      const given = body.form && typeof body.form === 'object' ? body.form : null;
      const clean = cleanForm(given, site.origin);
      if (!clean.ok) return formRefused(clean.code, 400, clean.field ? { field: clean.field } : {});
      const f = clean.form;
      if (given.id !== undefined && given.id !== null && given.id !== '') {
        const prev = await ownForm();
        if (!prev) return formRefused('no_such_form', 404);
        // A change names what it changes: a setting it leaves out keeps its stored value (the fields are always sent).
        const kept = (k, v) => (given[k] === undefined ? prev[k] : v);
        await db.prepare('UPDATE forms SET name = ?, fields = ?, thanks = ?, redirect = ?, notify_owner = ?, off = ?, updated_at = ? WHERE id = ? AND site_id = ?')
          .bind(kept('name', f.name), JSON.stringify(f.fields), kept('thanks', f.thanks), kept('redirect', f.redirect || null), kept('notify_owner', f.notify_owner ? 1 : 0), kept('off', f.off ? 1 : 0), now, formId, site.id).run();
      } else {
        const n = Number((await db.prepare('SELECT COUNT(*) AS n FROM forms WHERE site_id = ?').bind(site.id).first())?.n) || 0;
        if (n >= MOST_FORMS) return formRefused('too_many_forms', 409);
        const id = newId();
        await db.prepare('INSERT INTO forms (id, site_id, name, fields, thanks, redirect, notify_owner, off, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, site.id, f.name, JSON.stringify(f.fields), f.thanks, f.redirect || null, f.notify_owner ? 1 : 0, f.off ? 1 : 0, now, now).run();
        const r = await db.prepare('SELECT f.*, 0 AS entries, NULL AS newest FROM forms f WHERE f.id = ?').bind(id).first();
        return out({ ok: true, form: formOut(env, url, r) }, 201);
      }
      const r = await db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM form_entries e WHERE e.form_id = f.id) AS entries,
          (SELECT MAX(at) FROM form_entries e WHERE e.form_id = f.id) AS newest FROM forms f WHERE f.id = ?`).bind(formId).first();
      return out({ ok: true, form: formOut(env, url, r) });
    }

    // Reading, downloading and deleting entries, and removing a form, stay open while FORMS is off: the entries are the owner's.
    const form = await ownForm();
    if (!form) return formRefused('no_such_form', 404);

    if (path === '/cloud/forms/remove' && write) {
      const [gone] = await db.batch([
        db.prepare('DELETE FROM form_entries WHERE form_id = ?').bind(form.id),
        db.prepare('DELETE FROM forms WHERE id = ? AND site_id = ?').bind(form.id, site.id),
      ]);
      return out({ ok: true, removed: form.id, entries_removed: Number(gone?.meta?.changes) || 0 });
    }

    if (path === '/cloud/forms/entries' && request.method === 'GET') {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit'), 10) || 50, 1), 200);
      const before = parseInt(url.searchParams.get('before'), 10);
      const { results } = await db.prepare(`SELECT id, at, page, data, emailed, not_emailed FROM form_entries WHERE form_id = ? AND expires_at > ?${Number.isFinite(before) ? ' AND id < ?' : ''} ORDER BY id DESC LIMIT ?`)
        .bind(...[form.id, now, ...(Number.isFinite(before) ? [before] : []), limit + 1]).all();
      const rows = (results || []).slice(0, limit);
      return out({ ok: true, form: formOut(env, url, { ...form, entries: null }), entries: rows.map(entryOut),
        next_before: (results || []).length > limit ? rows[rows.length - 1].id : null });
    }

    if (path === '/cloud/forms/entries.csv' && request.method === 'GET') {
      const { results } = await db.prepare('SELECT id, at, page, data FROM form_entries WHERE form_id = ? AND expires_at > ? ORDER BY id').bind(form.id, now).all();
      let fields = [];
      try { fields = JSON.parse(form.fields); } catch { /* the columns are the names found */ }
      const name = String(form.name || 'form').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'form';
      return new Response(entriesCsv(fields, (results || []).map(entryOut)), { headers: {
        'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-entries.csv"`, 'Cache-Control': 'no-store',
      } });
    }

    if (path === '/cloud/forms/entries/delete' && write) {
      if (body.all === true) {
        const r = await db.prepare('DELETE FROM form_entries WHERE form_id = ?').bind(form.id).run();
        return out({ ok: true, removed: Number(r?.meta?.changes) || 0 });
      }
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 500) : [];
      if (!ids.length) return out({ error: 'Say which entries to delete.', code: 'no_entries' }, 400);
      const done = await db.batch(entryDeletes(db, form.id, ids));
      return out({ ok: true, removed: (done || []).reduce((n, r) => n + (Number(r?.meta?.changes) || 0), 0) });
    }
    return out({ error: 'Not found' }, 404);
  } catch (e) {
    if (notReady(e)) return out({ ok: true, on: false, forms: [], not_ready: true }, request.method === 'GET' ? 200 : 503);
    throw e;
  }
}

/** The statements that delete some of a form's entries, for one db.batch: DELETE_GROUP ids each, so none binds more than D1's 100 values. */
export function entryDeletes(db, formId, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += DELETE_GROUP) {
    const group = ids.slice(i, i + DELETE_GROUP);
    out.push(db.prepare(`DELETE FROM form_entries WHERE form_id = ? AND id IN (${group.map(() => '?').join(',')})`).bind(formId, ...group));
  }
  return out;
}

function entryOut(r) {
  let data = {};
  try { data = JSON.parse(r.data); } catch { /* shown empty */ }
  return { id: r.id, at: r.at, page: r.page || null, data, ...(r.emailed !== undefined ? { emailed: !!r.emailed, not_emailed: r.emailed ? null : r.not_emailed || null } : {}) };
}

/** A cell that a spreadsheet will not run as a formula: one that starts with = + - @ or a tab is given a leading quote mark. */
export const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
/** Every entry as CSV: when, the page, the form's fields by label, then any older field no longer on the form. With a byte-order mark, so a spreadsheet reads it as UTF-8. */
const ownValue = (o, k) => (o && Object.hasOwn(o, k) ? o[k] ?? '' : '');   // never a value an object inherits (constructor, toString)
export function entriesCsv(fields, entries) {
  const names = fields.map(f => f.name);
  const extra = [];
  for (const e of entries) for (const k of Object.keys(e.data || {})) if (!names.includes(k) && !extra.includes(k)) extra.push(k);
  const head = ['Sent (UTC)', 'Page', ...fields.map(f => f.label), ...extra];
  const rows = entries.map(e => [new Date(e.at).toISOString().replace('T', ' ').slice(0, 16), e.page || '', ...names.map(n => ownValue(e.data, n)), ...extra.map(n => ownValue(e.data, n))]);
  return `﻿${[head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/**
 * The five-minute job: entries past their 90 days go, and the forms and
 * entries of sites no longer on Kiln, whatever FORMS says now. Each statement
 * removes at most PRUNE_MOST entries (or 500 forms), and the next run goes
 * on. Forms of sites no longer on Kiln are found from the small forms table,
 * then their entries by the form index; a form goes once it has no entries.
 * `{ ran: false }` on a database migration 0040 has not reached.
 */
export async function pruneForms(env, { now = Date.now() } = {}) {
  const db = env.kiln_cloud;
  try {
    const old = await db.prepare('DELETE FROM form_entries WHERE id IN (SELECT id FROM form_entries WHERE expires_at <= ? ORDER BY expires_at LIMIT ?)').bind(now, PRUNE_MOST).run();
    const orphan = await db.prepare(`DELETE FROM form_entries WHERE id IN (SELECT e.id FROM forms f JOIN form_entries e ON e.form_id = f.id
      WHERE NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = f.site_id) LIMIT ?)`).bind(PRUNE_MOST).run();
    const forms = await db.prepare(`DELETE FROM forms WHERE id IN (SELECT f.id FROM forms f WHERE NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = f.site_id)
      AND NOT EXISTS (SELECT 1 FROM form_entries e WHERE e.form_id = f.id) LIMIT 500)`).bind().run();
    return { ran: true, removed: (Number(old?.meta?.changes) || 0) + (Number(orphan?.meta?.changes) || 0), forms_removed: Number(forms?.meta?.changes) || 0 };
  } catch (e) {
    if (notReady(e)) return { ran: false };
    throw e;
  }
}
