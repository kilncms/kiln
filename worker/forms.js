/**
 * Forms: a form on a customer's site that sends its entries to Kiln
 * (migration 0041). The page keeps a plain HTML <form> whose action is this
 * service's /f/<id>; Kiln checks the entry, keeps it 90 days and emails it to
 * the site's owner. It works wherever the site is hosted, on both plans.
 *
 *   POST /f/<id>                  public: one entry (form-encoded, multipart without files, or JSON)
 *   GET  /f/<id>/thanks           public: the thank-you page a browser lands on when the form names no page of its own
 *   GET  /f/<id>/check?o=<origin> public: the hidden frame Kiln's form script puts on the site's page. It runs Turnstile on this
 *                                 service's host and hands the token to the site's own origin only (postMessage with that origin
 *                                 as the target), and only the site's own addresses may frame it
 *   GET|POST /editor/forms        the site owner's editor (an owner session, never an invited editor's, and only while that
 *                                 person may still change the repository): the site's forms, and make or change one, with
 *                                 the same rules and limits as /cloud/forms. With `check: true` beside the form, it is only
 *                                 checked and answered as it would be kept: the editor keeps a form when the owner publishes
 *                                 the page that carries it, not before. 404 while FORMS is off
 *   GET  /cloud/forms?site=       the site's forms, with how many entries each has and the address its pages post to
 *   POST /cloud/forms             {site, form: {id?, name, fields, thanks?, redirect?, notify_owner?, off?}}: make or change one
 *   POST /cloud/forms/remove      {site, form}: one form and all its entries go
 *   GET  /cloud/forms/entries     ?site=&form=&before=&limit=: entries, newest first
 *   GET  /cloud/forms/entries.csv ?site=&form=: every entry as a file
 *   POST /cloud/forms/entries/delete {site, form, ids: [..]} or {site, form, all: true}
 *   POST /cloud/forms/recipients  {site, form, email}: one more address for the form's entries (5 at most); it gets a link
 *                                 to confirm first and nothing else until it is confirmed. The same address again sends the link again.
 *                                 Only while FORMS_RECIPIENTS is on too; off, no address can be added and entries go to the owner only.
 *                                 A stop holds for every form of the account (form_stops); the owner may ask once more after 30 days
 *   POST /cloud/forms/recipients/remove {site, form, recipient}
 *   GET|POST /f/confirm/<token>   public: the page an extra address confirms on (the button posts; a mail scanner's GET changes nothing)
 *   GET|POST /f/stop/<token>      public: the stop link in every email to an extra address; it works while FORMS is off too
 *   GET|POST /f/off/<token>       public: the stop link in the owner's own entry email; it switches off emailing that form's
 *                                 entries to the owner (they are still kept, and the form's Settings switch it back on)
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
 * any value, then the person check. A required field is asked for only when
 * the entry names it: a page published before the owner added the field does
 * not have it, and its visitors are not refused for it (the browser holds a
 * required field on the page that has one). An entry that carries a send key
 * (`_kiln_send`, one for each press of Send, from Kiln's form script) is kept
 * once, however often it arrives. An entry with no Turnstile token, from a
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
 * never share the sign-in host. The confirm and stop links' pages show the
 * site's host and the owner's form name, so they answer there too: a link that
 * reaches another host (one sent before FORMS_ORIGIN was set) is sent on to the
 * same path on FORMS_ORIGIN with a 308, and keeps working. On a service with
 * hosting (HOSTING_SERVICE_URL set), forms stay off until FORMS_ORIGIN is a host
 * of its own (formsHostFits in engage.js).
 */
import { take, giveBack } from './gates.js';
import { mailAddress, addressSql, customerMailOn, POSTAL } from './mail.js';
import { readBodyCapped } from './body.js';
import { alertFormsLimit, alertRecipientLimit } from './owner-alerts.js';   // owner-alerts.js imports cloud.js, which imports this file: only functions cross, called later
import { connectionGroup } from './prospects.js';
import { siteHasAccess } from './cloud.js';
import { subscriptionOf, neverCharged } from './billing.js';   // cloud.js imports this file: only functions cross, called later
import { notReady, formsOn, formsHost, formsRecipientsOn, addressConfirmOn } from './engage.js';
import { EMAIL_LINKS_PER_DAY } from './address.js';   // address.js does not import this file
export { formsOn, formsHost, formsRecipientsOn };
import { noteProblem, problemsOn, easternDay } from './problems.js';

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
export const MOST_RECIPIENTS = 5;       // extra addresses on one form, besides the owner
export const RECIPIENT_LINK_DAYS = 7;   // how long the link that confirms an extra address works
const RECIPIENT_AGAIN_MINUTES = 10;     // before the same address may be sent its link again
const RECIPIENT_ASKS_PER_DAY = 20;      // confirming emails one account may have sent in a day
const RECIPIENT_ASKS_PER_HOUR = 100;    // confirming emails the whole service sends in an hour (the operator is told once that hour when they run out)
export const RECIPIENT_ASKS_PER_MONTH = 3;   // confirming emails to one address from one account in any RECIPIENT_MONTH_DAYS, however they are asked for
const RECIPIENT_MONTH_DAYS = 30;
const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
export const ASK_AGAIN_DAYS = 30;       // after an address asked to stop, its owner may have Kiln ask it once more, no sooner than this
const PRUNE_MOST = 5000;                 // entries the five-minute job removes in one statement
export const FIELD_TYPES = Object.freeze(['text', 'email', 'tel', 'textarea', 'select', 'checkbox', 'date']);
export const TURNSTILE_ACTION = 'kiln-form';
export const DEFAULT_THANKS = 'Thank you. Your message has been sent.';
export const HONEYPOT = '_kiln_hp';
const PAGE_FIELD = '_kiln_page', TOKEN = 'cf-turnstile-response';
// One press of Send, named by the form script: 32 hex characters, sent again with the same entry when its answer was lost.
const SEND_FIELD = '_kiln_send', SEND_KEY = /^[a-f0-9]{32}$/;
// The mark of the field list a page's form was written from (formHtml), sent with every entry: checkEntry reads it.
const STAMP_FIELD = '_kiln_v', STAMP = /^[a-f0-9]{8}$/;
// Every mark that ends a line where an email is read: a line or paragraph separator and a next-line mark as well as the plain ones.
const LINE_ENDS = /\r\n?|[\n\u000b\u000c\u0085\u2028\u2029]/;
const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const FORM_ID = /^[a-z0-9]{20}$/;
const FIELD_NAME = /^[A-Za-z0-9_.\-\[\]]{1,80}$/;

const secret = (env) => String(env?.FORMS_TURNSTILE_SECRET || '').trim();
const siteKey = (env) => String(env?.FORMS_TURNSTILE_SITE_KEY || '').trim();
/**
 * True when the request reached FORMS_ORIGIN's host and that host is not the service's own (HOSTING_SERVICE_URL's):
 * it then serves /f/ and nothing else. When HOSTING_SERVICE_URL is set but cannot be read, FORMS_ORIGIN's host still
 * serves only /f/, never the whole service with its sign-in. When it is not set at all (a self-hosted service with no
 * hosting), FORMS_ORIGIN may be the service's own address, which goes on serving everything, as before 0.19.30.
 */
export function formsOnlyHost(env, url) {
  const own = formsHost(env);
  if (!own || url.host.toLowerCase() !== own) return false;
  const service = String(env?.HOSTING_SERVICE_URL || '').trim();
  if (!service) return false;
  try { return new URL(service).host.toLowerCase() !== own; } catch { return true; }
}

const SAID = {
  required: (l) => `Please fill in "${l}".`,
  bad_email: (l) => `"${l}" needs an email address, like name@example.com.`,
  bad_phone: (l) => `"${l}" needs a phone number.`,
  bad_choice: (l) => `Please choose one of the choices for "${l}".`,
  bad_date: (l) => `"${l}" needs a date.`,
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
/** A date as an <input type="date"> sends it: YYYY-MM-DD, a day that exists. */
export const isDate = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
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

/**
 * A short mark of a field list: its names, its kinds and which are required, as eight hex letters. A form's HTML
 * carries the mark of the list it was written from (a hidden `_kiln_v`), so the service can tell whether a visitor's
 * page has the form's list as it is now or one it had before (listsBefore). It is no secret and proves nothing: the
 * most a visitor gains by changing it is to be judged by another list the owner published in the last LIST_DAYS days.
 */
export function fieldsStamp(fields) {
  const text = (Array.isArray(fields) ? fields : []).map(f => `${f?.name}\u0000${f?.type}\u0000${f?.required ? 1 : 0}`).join('\u0001');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** How many field lists a form remembers besides the one it has now, and for how many days each is still honoured. */
export const LISTS_KEPT = 5, LIST_DAYS = 30;

/**
 * The field lists a form had before the one it has now, newest first: [{ until, fields }], `until` being when that
 * list stopped being the form's own. They are kept as JSON in forms.fields_prev (migration 0043). A column that
 * holds one bare list (written before the lists had times, by this code's own trial builds only) is read as one
 * list that stopped on BARE_LIST_STOPPED, the day the times came: it is honoured LIST_DAYS days from then and no
 * longer, whatever is saved or switched after.
 */
const BARE_LIST_STOPPED = Date.UTC(2026, 11, 14);
export function listsBefore(raw) {
  let v = raw;
  if (typeof raw === 'string') { try { v = raw ? JSON.parse(raw) : null; } catch { v = null; } }
  if (!Array.isArray(v) || !v.length) return [];
  if (v.every(x => x && typeof x === 'object' && Array.isArray(x.fields))) return v.filter(x => x.fields.length).map(x => ({ until: Number(x.until) || 0, fields: x.fields }));
  if (v.every(x => x && typeof x === 'object' && typeof x.name === 'string')) return [{ until: BARE_LIST_STOPPED, fields: v }];
  return [];
}

/**
 * The lists to remember once `was` (the form's list till now) gives way to `next` at `now`: `was` first, then the
 * ones before it, with no second copy of either, none past its time, and LISTS_KEPT at most.
 */
export function listsAfter(before, was, next, now) {
  const gone = new Set([fieldsStamp(was), fieldsStamp(next)]);
  return [{ until: now, fields: was }, ...before.filter(x => !gone.has(fieldsStamp(x.fields)))].filter(x => now - x.until <= LIST_DAYS * DAY).slice(0, LISTS_KEPT);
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
export function cleanForm(input, siteOrigin, { partial = false } = {}) {
  if (!input || typeof input !== 'object') return { ok: false, code: 'bad_form' };
  // `partial` (a change to a form the service has): a change that names no fields keeps the list the service has (fields: null).
  const fields = partial && input.fields === undefined ? { ok: true, fields: null } : cleanFields(input.fields);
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
 *
 * A required field left empty is refused whether the entry names it or not,
 * so leaving a name out is no way past it, and a required tick box (which a
 * browser names only when ticked) is asked for like any other field. Which
 * fields are required is read from the list the visitor's page has: `prev` is
 * the lists the form had before this one (listsBefore), and an entry whose
 * mark (fieldsStamp, sent as `_kiln_v`) is one of theirs is judged by that
 * list, so a page published one or more changes ago still sends. A list is
 * honoured for LIST_DAYS days after it stopped being the form's own: after
 * that, and for any other mark, or none, the entry is judged by the list as
 * it is now, so an old mark is no lasting way past a newer required field.
 * A required field refused under a mark that is not the form's own and is
 * not honoured says `behind: true`: the visitor's page has a copy of the
 * form that is too old, and may not have that field at all (formsPublic
 * counts it for the owner).
 */
export function checkEntry(fields, values, prev = null, now = Date.now()) {
  const data = Object.create(null), list = [];   // a field may be named __proto__ or constructor
  let replyTo = null;
  const mark = String(firstOf(values, STAMP_FIELD)).trim();
  // One bare list (a caller's own, with no time) is taken as a list that stopped just now.
  const lists = !Array.isArray(prev) || !prev.length ? [] : Array.isArray(prev[0]?.fields) ? prev : [{ until: now, fields: prev }];
  const named = STAMP.test(mark) && mark !== fieldsStamp(fields) ? lists.find(x => now - x.until <= LIST_DAYS * DAY && fieldsStamp(x.fields) === mark) : null;
  const older = named ? new Map(named.fields.map(f => [f.name, f])) : null;
  const behind = STAMP.test(mark) && mark !== fieldsStamp(fields) && !named;
  for (const f of fields) {
    const all = (values.get(f.name) || []).map(String);
    let v;
    if (f.type === 'checkbox') v = all.map(x => oneLine(x, MOST_SHORT)).filter(Boolean).map(x => (x === 'on' ? 'Yes' : x)).join(', ');
    else if (f.type === 'textarea') v = (all.find(x => x.trim()) || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ').trim();
    else v = (all.find(x => x.trim()) || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    const no = (code) => ({ ok: false, code, label: f.label, name: f.name });   // the name too, so the form script can put the words next to the field
    if (v.length > (f.type === 'textarea' ? MOST_LONG : MOST_SHORT)) return no('too_long');
    if (!v) { if (older ? older.get(f.name)?.required === true : f.required) return behind ? { ...no('required'), behind: true } : no('required'); }
    else if (f.type === 'email') { const e = mailAddress(v); if (!e) return no('bad_email'); replyTo = replyTo || e; }
    else if (f.type === 'tel' && !(/^[0-9+().\-\s\/#*xext]{3,40}$/i.test(v) && (v.match(/\d/g) || []).length >= 3)) return no('bad_phone');
    else if (f.type === 'select' && !(f.options || []).includes(v)) return no('bad_choice');
    else if (f.type === 'date' && !isDate(v)) return no('bad_date');
    if (looksLikeCard(v)) return no('card');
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
export function entryMail(env, form, entry, page, at, { stop, off } = {}) {
  const host = hostOf(form.origin);
  const name = oneLine(form.name, 80) || 'Form';
  const dash = String(env?.CLOUD_DASHBOARD || 'https://app.kilncms.com').replace(/\/+$/, '');
  const when = new Date(at).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const lines = entry.list.map(({ label, value, type }) => (type === 'textarea' && LINE_ENDS.test(value) ? `${label}:\n${value}` : `${label}: ${value || '(left empty)'}`));
  if (page) lines.push(`Page: ${page}`);
  // Split at every mark a mail program may show as a new line, so no line of a visitor's starts without the quote mark.
  const quoted = lines.join('\n').split(LINE_ENDS).map(l => (l ? `> ${l}` : '>')).join('\n');
  const text = [
    `Someone sent the form "${name}" on ${host}.`,
    `Written by a visitor to ${host}, not by Kiln:\n${quoted}`,
    `Sent ${when} (UTC).`,
    entry.replyTo ? 'To answer them, reply to this email.' : null,
    stop ? null : `Every entry is in your Kiln dashboard for ${FORM_KEEP_DAYS} days, where you can download or delete them:\n${dash}/`,
    stop ? `You are getting this because the owner of ${host} asked Kiln to send this address the entries of the form "${name}", and you confirmed it. To stop them, open this link and press Stop:\n${stop}\n${POSTAL}`
      : off ? `You are getting this because the form "${name}" on ${host} sends its entries to you. To stop these emails, open this link and press Stop. Every entry is still kept in your dashboard, and the form's Settings there switch the emails back on:\n${off}\n${POSTAL}`
      : `You are getting this because the form "${name}" on ${host} sends its entries to this address. You can change that in your Kiln dashboard.\n${POSTAL}`,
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

/** One email's place under the three allowances (the site's day, the account's day, the service's hour): null when it may go, else the reason it may not. */
async function takeMail(env, db, form, now) {
  const siteKeyName = `fmail:${form.site_id}`, accountKeyName = `fmail:acct:${form.account_id}`;
  try {
    if (!(await take(db, siteKeyName, { most: MAILS_PER_SITE_DAY, until: now + DAY, now }))) return 'site_day';
    if (!(await take(db, accountKeyName, { most: MAILS_PER_ACCOUNT_DAY, until: now + DAY, now }))) { await giveBack(db, siteKeyName); return 'account_day'; }
    if (!(await take(db, 'fmail:all', { most: MAILS_PER_HOUR, until: now + HOUR, now }))) {
      await giveBack(db, siteKeyName);
      await giveBack(db, accountKeyName);
      await serviceHourUsed(env, db, now);
      return 'service_hour';
    }
    return null;
  } catch { return 'not_counted'; }
}

/**
 * Emails one kept entry: to the site's owner, then to each extra address that
 * confirmed and did not stop (each its own email with its own stop link, so no
 * address sees another). Every email takes a place under the allowances. Never
 * throws; the entry stays kept whatever happens here. `emailed` and
 * `not_emailed` are about the owner's copy; `copies` counts the others.
 */
async function mailEntry(env, form, entry, page, now, entryId, base) {
  const db = env.kiln_cloud;
  const from = mailAddress(env.CUSTOMER_MAIL_FROM);
  const keptOnly = async (reason) => {
    try { await db.prepare('UPDATE form_entries SET not_emailed = ? WHERE id = ?').bind(reason, entryId).run(); } catch { /* the row still says emailed = 0 */ }
    return { sent: false, reason };
  };
  const owner = await (async () => {
    if (!form.notify_owner) return keptOnly('off');
    let to;
    try { to = await entryAddress(env, form.account_id); } catch { return keptOnly('no_address'); }
    if (!to.to) return keptOnly(to.reason);
    const held = await takeMail(env, db, form, now);
    if (held) return keptOnly(held);
    const mail = entryMail(env, form, entry, page, now, { off: await ownerOffLink(db, form.id, base) });
    try {
      await env.NOTIFY.send({ to: to.to, from: { email: from, name: 'Kiln' }, replyTo: entry.replyTo || mailAddress(env.CUSTOMER_MAIL_REPLY_TO) || from, subject: mail.subject, text: mail.text });
    } catch (e) {
      console.warn(JSON.stringify({ evt: 'form_mail_failed', form: form.id, detail: String(e?.message || e).slice(0, 160) }));
      try { await noteProblem(env, { kind: 'email_not_sent', site_id: form.site_id, detail: 'form' }); } catch { /* counted or not, the entry is kept */ }
      return keptOnly('send_failed');
    }
    try { await db.prepare('UPDATE form_entries SET emailed = 1 WHERE id = ?').bind(entryId).run(); } catch { /* it went; the row says not yet */ }
    return { sent: true };
  })();
  let copies = 0, rows = [];
  if (formsRecipientsOn(env)) try { rows = (await db.prepare('SELECT id, email, stop_token FROM form_recipients WHERE form_id = ? AND confirmed_at IS NOT NULL AND stopped_at IS NULL ORDER BY id LIMIT ?').bind(form.id, MOST_RECIPIENTS).all()).results || []; }
  catch { rows = []; }   // a database migration 0042 has not reached, or FORMS_RECIPIENTS is off: the owner only
  for (const r of rows) {
    const to = mailAddress(r.email);
    if (!to) continue;
    if (await takeMail(env, db, form, now)) break;   // past an allowance: the rest wait for nothing, the entry is kept
    const mail = entryMail(env, form, entry, page, now, { stop: `${base}/f/stop/${r.stop_token}` });
    try {
      await env.NOTIFY.send({ to, from: { email: from, name: 'Kiln' }, replyTo: entry.replyTo || from, subject: mail.subject, text: mail.text });
      copies++;
    } catch (e) { console.warn(JSON.stringify({ evt: 'form_copy_failed', form: form.id, detail: String(e?.message || e).slice(0, 160) })); }
  }
  if (copies) { try { await db.prepare('UPDATE form_entries SET copies = ? WHERE id = ?').bind(copies, entryId).run(); } catch { /* they went */ } }
  return { ...owner, copies };
}

/**
 * The owner's one-press stop link for a form's entry emails (/f/off/<token>):
 * the token is made the first time an entry is emailed and kept with the form
 * (forms.owner_stop, migration 0042). null on a database 0042 has not reached:
 * the email then says to change it in the dashboard, as before.
 */
async function ownerOffLink(db, formId, base) {
  try {
    const read = async () => (await db.prepare('SELECT owner_stop FROM forms WHERE id = ?').bind(formId).first())?.owner_stop || null;
    let token = await read();
    if (!token) {
      await db.prepare('UPDATE forms SET owner_stop = ? WHERE id = ? AND owner_stop IS NULL').bind(hex(crypto.getRandomValues(new Uint8Array(32))), formId).run();
      token = await read();
    }
    return token ? `${base}/f/off/${token}` : null;
  } catch { return null; }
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
    + (page ? `<input type="hidden" name="${PAGE_FIELD}" value="${esc(`https://${page}`)}">` : '')
    + (STAMP.test(String(firstOf(values, STAMP_FIELD)).trim()) ? `<input type="hidden" name="${STAMP_FIELD}" value="${esc(String(firstOf(values, STAMP_FIELD)).trim())}">` : '')   // which field list the visitor's page has
    + (SEND_KEY.test(String(firstOf(values, SEND_FIELD))) ? `<input type="hidden" name="${SEND_FIELD}" value="${esc(firstOf(values, SEND_FIELD))}">` : '');   // the press it belongs to, so it is kept once
  const inner = `<h1>One moment</h1><p>Kiln is checking that a person is sending this form on ${esc(hostOf(form.origin))}. It sends by itself when the check is done.</p>`
    + `<form id="kf" method="post" action="/f/${esc(form.id)}">${hidden}<div class="cf-turnstile" data-sitekey="${esc(siteKey(env))}" data-action="${TURNSTILE_ACTION}" data-cdata="${esc(form.id)}" data-callback="kilnChecked"></div><button type="submit">Send</button></form>`
    + '<noscript><p>This check needs JavaScript. Turn it on, then go back and send the form again.</p></noscript>';
  const head = `<script nonce="${nonce}">function kilnChecked(){document.getElementById('kf').submit();}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`;
  const csp = `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'`;
  return plainPage('One moment', inner, 200, { csp, extraHead: head });
}

/**
 * The hidden frame Kiln's form script puts on the site's page (GET /f/<id>/check?o=<the page's origin>). It runs the
 * invisible check on this service's host, for the action kiln-form and this form's id, and hands the token to the page
 * with postMessage, its target the page's own origin: a page anywhere else gets nothing, even if it frames this one.
 * `o` must be one of the site's own addresses (formHosts), over https; only those may frame it (frame-ancestors, this
 * page alone; every other page of the service keeps 'none'). Otherwise it is a plain page that no site may frame, and
 * the script, hearing nothing, sends the form the plain way. The frame says `ready` as soon as it opens, so the script
 * can tell a frame that is checking from one that never arrived (blocked, or not allowed on this address) without
 * waiting long; and it says the check failed when Turnstile errs, times out, is not supported, or wants a press that
 * nobody can give in a frame nobody sees.
 */
export async function checkFrame(env, db, form, given) {
  let target = null;
  const hosts = await formHosts(db, form.site_id, form.origin);
  try { const u = new URL(String(given || '')); if (u.protocol === 'https:' && !u.username && !u.password && u.origin === String(given) && hosts.includes(u.host.toLowerCase())) target = u.origin; } catch { /* not an address */ }
  if (!target) return plainPage('Not found', '<h1>Not found</h1><p>There is no form here.</p>', 404);
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
  const head = `<script nonce="${nonce}">(function(){var T=${js(target)},F=${js(form.id)};function say(m){m.kiln='form-check';m.form=F;try{parent.postMessage(m,T);}catch(e){}}`
    + 'say({ready:true});window.kilnToken=function(t){say({token:t});};window.kilnFailed=function(){say({error:"check"});return true;};})();</script>'
    + '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>';
  const inner = `<div class="cf-turnstile" data-sitekey="${esc(siteKey(env))}" data-action="${TURNSTILE_ACTION}" data-cdata="${esc(form.id)}" data-callback="kilnToken" data-error-callback="kilnFailed" data-expired-callback="kilnFailed" data-timeout-callback="kilnFailed" data-unsupported-callback="kilnFailed" data-before-interactive-callback="kilnFailed" data-response-field="false"></div>`;
  const ancestors = [...new Set(hosts.map(h => `https://${h}`))].join(' ');
  const csp = `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors ${ancestors}`;
  return plainPage('Check', inner, 200, { csp, extraHead: head });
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
/**
 * Every host a site's forms take entries from, each with its www twin: the
 * address on record (sites.origin), a hosted site's temporary address
 * (hosting.url, unless it is being removed), its own domain once that is live
 * (domains.name; a domain still waiting for its name servers is not this site
 * yet), and the address the person's own host showed for it after a move
 * (own_moves.host_origin, a pages.dev name for instance), only once Kiln saw
 * the site there. A table this database lacks adds nothing.
 */
export async function formHosts(db, siteId, origin) {
  const hosts = new Set(siteHosts(origin));
  const add = (v) => {
    if (!v) return;
    try { const h = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).host.toLowerCase(); if (h) { hosts.add(h); hosts.add(twin(h)); } } catch { /* not an address */ }
  };
  for (const sql of [
    "SELECT url AS v FROM hosting WHERE site_id = ? AND state != 'removing'",
    "SELECT name AS v FROM domains WHERE site_id = ? AND state = 'live'",
    'SELECT host_origin AS v FROM own_moves WHERE site_id = ? AND (seen_at IS NOT NULL OR done_at IS NOT NULL)',
  ]) {
    try { add((await db.prepare(sql).bind(siteId).first())?.v); } catch { /* no such table here */ }
  }
  return [...hosts];
}

const wantsJson = (request) => /application\/json/i.test(request.headers.get('Accept') || '') || /^application\/json/i.test(request.headers.get('Content-Type') || '');
const OPEN = { 'Access-Control-Allow-Origin': '*', Vary: 'Origin' };   // a public route that holds no cookie and no session
const jsonOut = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...OPEN, ...headers } });

/** POST /f/<id> (and its preflight), GET /f/<id>/thanks. `now` for tests. */
export async function formsPublic(request, env, { now = Date.now() } = {}) {
  const url = new URL(request.url);
  const link = /^\/f\/(confirm|stop|off)\/([a-f0-9]{64})\/?$/.exec(url.pathname);
  if (link) {
    // With FORMS_ORIGIN set, these pages (which show the site's host and the owner's form name) answer only there:
    // a link sent before it was set, naming the service's own host, is sent on to the same path on FORMS_ORIGIN.
    const own = formsHost(env);
    if (own && url.host.toLowerCase() !== own) return new Response(null, { status: 308, headers: { Location: `https://${own}${url.pathname}${url.search}`, 'Cache-Control': 'no-store' } });
    return link[1] === 'off' ? ownerOff(request, env, url, link[2], now) : recipientLink(request, env, url, link[1], link[2], now);
  }
  const m = /^\/f\/([a-z0-9]{20})(\/thanks|\/check)?\/?$/.exec(url.pathname);
  const own = formsHost(env);
  if (!m || !formsOn(env) || (own && url.host.toLowerCase() !== own)) return new Response('Not found', { status: 404 });
  const id = m[1];
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...OPEN, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Accept', 'Access-Control-Max-Age': '86400' } });
  const db = env.kiln_cloud;
  let form = null;
  try {
    form = await db.prepare(`SELECT f.*, s.account_id, s.origin, s.status, s.access_until
      FROM forms f JOIN sites s ON s.id = f.site_id WHERE f.id = ?`).bind(id).first();
  } catch (e) {
    console.warn(JSON.stringify({ evt: notReady(e) ? 'forms_not_ready' : 'form_not_read', detail: String(e?.message || e).slice(0, 160) }));
    return request.method === 'POST' && wantsJson(request) ? jsonOut({ ok: false, code: 'unavailable', error: said('unavailable') }, 503) : plainPage('Not sent', `<h1>Not sent</h1><p>${esc(said('unavailable'))}</p>`, 503);
  }

  if (m[2]) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
    if (!form || form.off || !siteHasAccess(form, now)) return plainPage('Not found', '<h1>Not found</h1><p>There is no form here.</p>', 404);
    if (m[2] === '/check') return checkFrame(env, db, form, url.searchParams.get('o'));
    return plainPage('Sent', `<h1>Sent</h1><p>${esc(form.thanks || DEFAULT_THANKS).replace(/\n/g, '<br>')}</p>${backLink(form.origin)}`);
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST, OPTIONS' } });

  const asJson = wantsJson(request);
  const refuse = (code, status, label = '', name = '') => (asJson
    ? jsonOut({ ok: false, code, error: said(code, label), ...(label ? { field: label } : {}), ...(name ? { name } : {}) }, status)
    : plainPage('Not sent', `<h1>Not sent</h1><p>${esc(said(code, label))}</p>${['required', 'bad_email', 'bad_phone', 'bad_choice', 'bad_date', 'too_long', 'card', 'empty'].includes(code) ? '<p>Go back to the form, put it right and send it again.</p>' : ''}${backLink(form?.origin)}`, status));
  if (!form) return refuse('closed', 404);
  if (form.off || !siteHasAccess(form, now)) return refuse('closed', 403);

  const read = await readBody(request);
  if (!read.ok) return refuse(read.code, read.code === 'too_big' ? 413 : 400);
  const { values } = read;
  let fields;
  try { fields = JSON.parse(form.fields); } catch { fields = []; }
  form.fieldsList = Array.isArray(fields) ? fields : [];
  // The owner's own thank-you page, when they chose one (checked at save time to be a page of the site): the plain
  // post is sent there, and the form script (src/features.js) goes there when the JSON answer names it.
  const away = form.redirect ? new URL(form.redirect, form.origin).toString() : '';
  const thanked = () => (asJson ? jsonOut({ ok: true, message: form.thanks || DEFAULT_THANKS, ...(away ? { redirect: away } : {}) })
    : new Response(null, { status: 303, headers: { Location: away || `${url.origin}/f/${id}/thanks`, 'Cache-Control': 'no-store' } }));
  // The honeypot: a field no person sees. Filled in, the entry is answered as sent and nothing is kept.
  if (firstOf(values, HONEYPOT)) return thanked();

  // Where it came from. Before the check page is served, a browser must say it is on the site's own host or its www twin, so
  // a page anywhere else cannot use this form. The check page's own post says Origin: null and sends no Referer; its Turnstile
  // token ties it to this host and this form. A post that names any other origin is refused, token or not.
  const token = firstOf(values, TOKEN).trim();
  const from = sentFromHost(request);
  let site = siteHosts(form.origin);
  if (from && !site.includes(from)) site = await formHosts(db, form.site_id, form.origin);   // the site's other addresses, read only when needed
  const realOrigin = !!request.headers.get('Origin') && request.headers.get('Origin') !== 'null';
  if (!token && !asJson && !(from && site.includes(from))) return refuse('elsewhere', 403);
  if (realOrigin && !(from && (site.includes(from) || from === url.host.toLowerCase()))) return refuse('elsewhere', 403);

  // The lists before this one (forms.fields_prev, migration 0043; not there on a database 0043 has not reached, and the
  // entry is then judged by the list as it is now): a page that still has one of them is judged by it, for LIST_DAYS days.
  const entry = checkEntry(form.fieldsList, values, listsBefore(form.fields_prev), now);
  if (!entry.ok) {
    // Refused for a field this visitor's page may not have: the page carries a list the form no longer honours.
    // Counted by the form (the problem tally), so the dashboard can tell the owner; the editor offers the fix.
    // Nobody has been checked to be a person yet, so one connection is counted three times an hour at most.
    if (entry.behind) {
      try {
        const from = await connectionKey(env, form.site_id, request.headers.get('CF-Connecting-IP') || 'unknown', now);
        if (await take(db, `${from}:behind`, { most: 3, until: now + HOUR, now })) await noteProblem(env, { kind: BEHIND_KIND, site_id: form.site_id, detail: form.id, at: now });
      } catch { /* counted or not, the answer is the same */ }
    }
    return refuse(entry.code, 400, entry.label || '', entry.name || '');
  }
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

  // One press, one entry. The form script names every press of Send (SEND_FIELD) and, when the answer to it is lost
  // on the way, sends the same entry again the plain way with the same name. The name is taken for a day just before
  // the entry is kept (and given back if keeping it fails): the entry that arrives again is answered as sent, and is
  // not kept, counted or emailed a second time. A post that names no press is kept each time, as before.
  const sent = String(firstOf(values, SEND_FIELD));
  const sendKey = SEND_KEY.test(sent) ? `fsent:${form.id}:${sent}` : '';
  let row = null;
  try {
    // Turned away because the site is full, for the day or altogether: counted by the form, so its owner is told (fullCounts).
    const full = async (code) => {
      try { await noteProblem(env, { kind: FULL_KIND, site_id: form.site_id, detail: form.id, at: now }); } catch { /* counted or not, the answer is the same */ }
      return refuse(code, 429);
    };
    if (!(await take(db, `fday:${form.site_id}`, { most: ENTRIES_PER_DAY, until: now + DAY, now }))) return await full('busy');
    const kept = Number((await db.prepare('SELECT COUNT(*) AS n FROM form_entries WHERE site_id = ?').bind(form.site_id).first())?.n) || 0;
    if (kept >= MOST_KEPT) return await full('closed');
    if (sendKey && !(await take(db, sendKey, { most: 1, until: now + DAY, now }))) {
      try { await giveBack(db, `fday:${form.site_id}`); } catch { /* the day's count is one too high */ }
      return thanked();
    }
    try {
      // Kept only while the form is still there and still on, in the same statement: a form removed, unmade or
      // switched off since this request read it (a moment ago) is never left an entry nobody is shown.
      row = await db.prepare(`INSERT INTO form_entries (form_id, site_id, at, expires_at, data, page, emailed)
          SELECT ?, ?, ?, ?, ?, ?, 0 WHERE EXISTS (SELECT 1 FROM forms WHERE id = ? AND off = 0) RETURNING id`)
        .bind(form.id, form.site_id, now, now + FORM_KEEP_DAYS * DAY, JSON.stringify(entry.data), page, form.id).first();
    } catch (e) {
      if (sendKey) { try { await giveBack(db, sendKey); } catch { /* the visitor's next press has a new name */ } }
      throw e;
    }
    if (!row) {
      if (sendKey) { try { await giveBack(db, sendKey); } catch { /* the visitor's next press has a new name */ } }
      try { await giveBack(db, `fday:${form.site_id}`); } catch { /* the day's count is one too high */ }
      return refuse('closed', 403);
    }
  } catch (e) {
    console.warn(JSON.stringify({ evt: notReady(e) ? 'forms_not_ready' : 'form_entry_not_saved', detail: String(e?.message || e).slice(0, 160) }));
    return refuse('unavailable', 503);
  }
  await mailEntry(env, form, entry, page, now, row?.id, formsBase(env, url));
  return thanked();
}

// ---------------------------------------------------------------------------
// Extra addresses (migration 0042): each confirms by its own link first, and every email to it has a stop link.

const sha256Hex = async (s) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)))));
/** Where the links in form emails open: FORMS_ORIGIN when it is set (the only host /f/ answers on then), else this service's own address. */
const formsBase = (env, url) => String(env?.FORMS_ORIGIN || url.origin).replace(/\/+$/, '');
/**
 * Where an address stands with the owner's once-more ask, from the same facts wherever it is decided (the route,
 * the stop page, the confirm email and the dashboard): the account's form_stops row first, then the form's own row.
 * `stoppedAt`: when it last stopped (0: it has not, or it confirmed again since). `used`: the once-more ask has been
 * made, by this account, ever; it is never made twice. `again`: from when the owner may make it, or null.
 */
function stopState(st, row) {
  // The account's record, when there is one, is the person's newest word for all the account's forms: a yes to a
  // once-more ask on another form (stopped_at empty there) lifts the stop on the form where they first stopped too.
  // Only with no record does the form's own row decide. Either way nothing is emailed but a confirm link, and nothing
  // more until they press Confirm on it; once a once-more ask was made, a later stop is final.
  const stoppedAt = st ? Number(st.stopped_at) || 0 : Number(row?.stopped_at) || 0;
  const used = !!(st?.reasked_at || row?.reasked_at);
  return { stoppedAt, used, again: stoppedAt && !used ? stoppedAt + ASK_AGAIN_DAYS * DAY : null };
}
const recipientOut = (r, st = null) => ({ id: r.id, email: r.email, state: r.stopped_at ? 'stopped' : r.confirmed_at ? 'confirmed' : 'waiting', asked_at: r.asked_at || null, confirmed_at: r.confirmed_at || null, stopped_at: r.stopped_at || null,
  ask_again_at: r.stopped_at ? stopState(st, r).again : null });
/** The account's form_stops rows for the stopped addresses among `rows`, by the row's id, so the dashboard offers "Ask once more" only when the route would allow it. */
async function stopsFor(db, accountId, rows) {
  const out = new Map();
  if (!rows.some(x => x.stopped_at)) return out;
  let all = [];
  try { all = (await db.prepare('SELECT email_hash, stopped_at, reasked_at FROM form_stops WHERE account_id = ?').bind(accountId).all()).results || []; }
  catch { return out; }   // a database migration 0042 has not reached has no stops
  const byHash = new Map(all.map(x => [x.email_hash, x]));
  for (const x of rows) if (x.stopped_at) out.set(x.id, byHash.get(await sha256Hex(String(x.email).toLowerCase())) || null);
  return out;
}
async function recipientsOf(db, column, id) {
  try { return (await db.prepare(`SELECT * FROM form_recipients WHERE ${column === 'site' ? 'site_id' : 'form_id'} = ? ORDER BY id`).bind(id).all()).results || []; }
  catch { return []; }   // a database migration 0042 has not reached
}

/**
 * The link to confirm an extra address: counted before anything is sent (one
 * email to the same address for the same form in ten minutes, three to the
 * same address from one account in any 30 days, twenty a day from one account,
 * a hundred an hour from the whole service, and the eight links a day any
 * address may get from Kiln: the D1 count address.js keeps and the sign-in
 * links' count in the key-value store, both raised, as askAddress does), then
 * one email that holds no words of the owner's beyond the site's host. A count
 * that cannot be taken sends nothing.
 *
 * `reask`: the owner's one more ask of an address that stopped
 * (ASK_AGAIN_DAYS). It is claimed in form_stops by one statement that checks
 * and writes together, before anything is sent, so asks at the same moment
 * (several forms, two tabs) send one. Its stop link is made anew, so an old
 * one quoted in a reply no longer works. `st`: the form_stops row the route
 * read; `stoppedAt`: when the address stopped; `used`: the once-more ask is
 * already made, so the email's stop line says they can never ask again.
 *
 * Nothing sent: the counts are given back, the claim is let go and the row is
 * put back as it was (a new one removed). { ok, row } or { ok: false, code, status }.
 */
async function askRecipient(env, url, form, site, accountId, had, email, now, { reask = false, st = null, stoppedAt = 0, used = false } = {}) {
  const db = env.kiln_cloud, kv = env.KILN;
  const scrambled = await sha256Hex(email.toLowerCase());
  const dayKey = `ecountday:${scrambled}`;
  const monthKeys = Array.from({ length: RECIPIENT_ASKS_PER_MONTH }, (_, i) => `frcpt-month:${accountId}:${scrambled}:${i}`);
  const ttl = (until) => ({ expirationTtl: Math.max(60, Math.ceil((until - now) / 1000)) });
  const quiet = async (fn) => { try { await fn(); } catch { /* the window ends by itself */ } };
  const taken = [];
  let place = null;      // this email's place among the RECIPIENT_ASKS_PER_MONTH, let go when nothing is sent
  let today = null;      // the key-value day count as it was, put back when nothing is sent
  let claimed = false;   // the once-more ask, claimed in form_stops, let go when nothing is sent
  const back = async () => {
    for (const k of taken.splice(0)) await quiet(() => giveBack(db, k));
    if (place) { const k = place; place = null; await quiet(() => db.prepare('DELETE FROM gates WHERE key = ?').bind(k).run()); }
    if (today) { const was = today; today = null; await quiet(() => kv.put(dayKey, JSON.stringify(was), ttl(was.until))); }
    if (claimed) {
      claimed = false;
      await quiet(() => db.prepare(st ? 'UPDATE form_stops SET reasked_at = NULL WHERE account_id = ? AND email_hash = ? AND reasked_at = ?'
        : 'DELETE FROM form_stops WHERE account_id = ? AND email_hash = ? AND reasked_at = ?').bind(accountId, scrambled, now).run());
    }
  };
  const refused = async (code, status = 429, more = {}) => { await back(); return { ok: false, code, status, ...more }; };
  try {
    for (const [key, most, until, code] of [
      [`frcpt-again:${form.id}:${scrambled}`, 1, now + RECIPIENT_AGAIN_MINUTES * 60e3, 'recipient_just_sent'],
      null,   // the places in 30 days, below
      [`frcpt-asks:${accountId}:${new Date(now).toISOString().slice(0, 10)}`, RECIPIENT_ASKS_PER_DAY, now + 2 * DAY, 'recipient_asked_often'],
      [`addr-links:${scrambled}`, EMAIL_LINKS_PER_DAY, now + DAY, 'recipient_asked_often'],
      ['frcpt:all', RECIPIENT_ASKS_PER_HOUR, now + HOUR, 'recipients_busy'],
    ].map(x => x || [])) {
      if (!key) {
        // Each email holds one of RECIPIENT_ASKS_PER_MONTH places for 30 days from when it went, so no 30 days
        // holds more, whether it came from "Send again", another form, or a remove and add.
        for (const k of monthKeys) if (!place && (await take(db, k, { most: 1, until: now + RECIPIENT_MONTH_DAYS * DAY, now }))) place = k;
        if (!place) {
          const free = monthKeys.length ? Number((await db.prepare(`SELECT MIN(until) AS u FROM gates WHERE key IN (${monthKeys.map(() => '?').join(',')})`).bind(...monthKeys).first())?.u) || 0 : 0;
          return refused('recipient_asked_month', 429, free > now ? { again_at: free } : {});
        }
        continue;
      }
      if (!(await take(db, key, { most, until, now }))) {
        await back();
        if (key === 'frcpt:all') await recipientHourUsed(env, db, now);
        return { ok: false, code, status: 429 };
      }
      taken.push(key);
    }
    // The sign-in links keep their own count of an address's day in the key-value store (index.js). A link to
    // confirm is not sent past that count either, and is counted there, so each kind of link sees the other.
    if (kv) {
      const was = await kv.get(dayKey, 'json');
      const day = was && was.until > now ? was : { n: 0, until: now + DAY };
      if (day.n >= EMAIL_LINKS_PER_DAY) return refused('recipient_asked_often');
      await kv.put(dayKey, JSON.stringify({ n: day.n + 1, until: day.until }), ttl(day.until));
      today = day;
    }
    // The once-more ask, claimed before anything is sent: only the request whose statement changed the row sends it.
    if (reask) {
      claimed = !!Number((await db.prepare(`INSERT INTO form_stops (account_id, email_hash, stopped_at, reasked_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (account_id, email_hash) DO UPDATE SET reasked_at = excluded.reasked_at, stopped_at = COALESCE(form_stops.stopped_at, excluded.stopped_at)
        WHERE form_stops.reasked_at IS NULL`).bind(accountId, scrambled, Number(stoppedAt) || now, now).run())?.meta?.changes);
      if (!claimed) return refused('recipient_stopped', 409);
    }
  } catch { return refused('not_sent', 503); }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  let row, hash;
  try {
    hash = await sha256Hex(token);
    // A stopped row asked again (the once-more ask, or a stop lifted for the account, stopState) starts over with a
    // new stop link; it then counts towards the cap, checked in the same statement, so two asks at once cannot make a sixth.
    const again = !!(reask || had?.stopped_at);
    row = had
      ? await db.prepare(`UPDATE form_recipients SET confirm_hash = ?, asked_at = ?${again ? ', stopped_at = NULL, confirmed_at = NULL, stop_token = ?' : ''}${reask ? ', reasked_at = ?' : ''}
          WHERE id = ?${again ? ' AND (SELECT COUNT(*) FROM form_recipients WHERE form_id = ? AND stopped_at IS NULL) < ?' : ''} RETURNING *`)
        .bind(hash, now, ...(again ? [hex(crypto.getRandomValues(new Uint8Array(32)))] : []), ...(reask ? [now] : []), had.id, ...(again ? [form.id, MOST_RECIPIENTS] : [])).first()
      // One statement checks the cap and adds the row, so two adds at the same moment cannot make a sixth.
      : await db.prepare(`INSERT INTO form_recipients (form_id, site_id, email, confirm_hash, asked_at, stop_token, created_at, reasked_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM form_recipients WHERE form_id = ? AND stopped_at IS NULL) < ? RETURNING *`)
        .bind(form.id, site.id, email, hash, now, hex(crypto.getRandomValues(new Uint8Array(32))), now, reask ? now : null, form.id, MOST_RECIPIENTS).first();
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message || e))) return refused('recipient_just_sent');   // the same address, added at the same moment
    return refused(notReady(e) ? 'not_ready' : 'not_sent', 503);
  }
  if (!row) return refused('too_many_recipients', 409);
  const base = formsBase(env, url), host = hostOf(site.origin), from = mailAddress(env.CUSTOMER_MAIL_FROM);
  const more = RECIPIENT_ASKS_PER_MONTH - 1;
  const text = [
    reask ? `You asked earlier to get nothing from the forms on ${host}. Its owner asked Kiln to ask you once more, in case that was pressed by mistake. This is the last time: if you do nothing, or press Stop, Kiln never asks you for them again.`
      : `The owner of ${host} asked Kiln to email this address a copy of each entry sent through a form on that site.`,
    `Nothing is sent until you confirm. To get them, open this link and press Confirm. It works for ${RECIPIENT_LINK_DAYS} days:\n${base}/f/confirm/${token}`,
    reask ? `To stop for good, open this link and press Stop:\n${base}/f/stop/${row.stop_token}`
      : `If you did not expect this, do nothing. You will get no entries, and Kiln will send you at most ${COUNT_WORDS[more] || more} more ${more === 1 ? 'email' : 'emails'} like this one for this site's owner in the next ${RECIPIENT_MONTH_DAYS} days. `
        + (used ? `To stop this site's owner asking you through Kiln, open this link and press Stop. They have had Kiln ask you once more already, so after that they can never ask again:\n${base}/f/stop/${row.stop_token}`
          : `To stop this site's owner asking you through Kiln, open this link and press Stop. They can ask once more after ${ASK_AGAIN_DAYS} days, in case it was a mistake, and never after that:\n${base}/f/stop/${row.stop_token}`),
    POSTAL,
  ].join('\n\n');
  try {
    await env.NOTIFY.send({ to: email, from: { email: from, name: 'Kiln' }, subject: `Confirm to get form entries from ${host}`.replace(/[\r\n]+/g, ' ').slice(0, 200), text });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'form_recipient_not_sent', form: form.id, detail: String(e?.message || e).slice(0, 160) }));
    // Nothing reached the person: the row goes back to what it was (a new one goes), unless something changed it since.
    await quiet(() => (had
      ? db.prepare('UPDATE form_recipients SET confirm_hash = ?, asked_at = ?, confirmed_at = ?, stopped_at = ?, stop_token = ?, reasked_at = ? WHERE id = ? AND confirm_hash = ?')
        .bind(had.confirm_hash ?? null, had.asked_at, had.confirmed_at ?? null, had.stopped_at ?? null, had.stop_token, had.reasked_at ?? null, had.id, hash)
      : db.prepare('DELETE FROM form_recipients WHERE id = ? AND confirm_hash = ?').bind(row.id, hash)).run());
    return refused('not_sent', 503);
  }
  return { ok: true, row };
}

/** The service's confirming emails for this hour are used up: the operator is told once that hour (owner-alerts.js). Never throws. */
async function recipientHourUsed(env, db, now) {
  try {
    const until = Number((await db.prepare('SELECT until FROM gates WHERE key = ?').bind('frcpt:all').first())?.until) || now + HOUR;
    // The accounts that sent the most today (frcpt-asks:<account>:<day>, the count askRecipient keeps): ids only.
    const day = new Date(now).toISOString().slice(0, 10), lead = 'frcpt-asks:', tail = `:${day}`;
    const { results } = await db.prepare('SELECT key, n FROM gates WHERE key LIKE ? ORDER BY n DESC LIMIT 5').bind(`${lead}%${tail}`).all();
    const top = (results || []).filter(x => x.key.startsWith(lead) && x.key.endsWith(tail)).map(x => ({ account: x.key.slice(lead.length, -tail.length), n: Number(x.n) || 0 }));
    await alertRecipientLimit(env, { most: RECIPIENT_ASKS_PER_HOUR, until, top, perAccount: RECIPIENT_ASKS_PER_DAY });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'recipient_limit_not_told', detail: String(e?.message || e).slice(0, 160) }));
  }
}

/** GET shows one button; only its POST confirms or stops, so a mail scanner that opens links changes nothing. A stop link works while FORMS is off, on the service's own host and on FORMS_ORIGIN's. */
async function recipientLink(request, env, url, kind, token, now) {
  // With FORMS_ORIGIN set this answers only there (formsPublic sends a link that reached another host on with a 308), as
  // the page shows the site's host, which the customer chose. A link names the host in use when it was sent and keeps working.
  if (!env?.kiln_cloud || (kind === 'confirm' && !formsRecipientsOn(env))) return new Response('Not found', { status: 404 });
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, POST' } });
  const db = env.kiln_cloud, post = request.method === 'POST';
  let r = null;
  try {
    r = await db.prepare(`SELECT r.id, r.email, r.asked_at, r.confirmed_at, r.stopped_at, r.reasked_at, s.origin, s.account_id FROM form_recipients r JOIN sites s ON s.id = r.site_id
      WHERE ${kind === 'confirm' ? 'r.confirm_hash' : 'r.stop_token'} = ?`).bind(kind === 'confirm' ? await sha256Hex(token) : token).first();
  } catch (e) {
    if (notReady(e)) return new Response('Not found', { status: 404 });
    return plainPage('Not now', '<h1>That did not work just now</h1><p>Nothing was changed. Open the link again in a minute.</p>', 503);
  }
  const where = r ? `a form on ${esc(hostOf(r.origin))}` : '';
  try {
    if (kind === 'confirm') {
      if (!r || r.stopped_at || r.confirmed_at || now > Number(r.asked_at) + RECIPIENT_LINK_DAYS * DAY) return plainPage('Link not working', `<h1>This link no longer works</h1><p>A link to confirm works once, for ${RECIPIENT_LINK_DAYS} days. Nothing was changed.</p>`, 404);
      if (!post) return plainPage('Confirm', `<h1>Get the entries of ${where}?</h1><p>The site's owner asked Kiln to email ${esc(r.email)} a copy of each entry sent through it. Nothing is sent until you press Confirm. Each email has a link that stops them.</p><form method="post"><button type="submit">Confirm</button></form>`);
      // They said yes: an earlier stop of theirs for this account's forms is lifted. A once-more ask already made stays
      // marked (the row is kept with no stop), so a later stop is final and the owner can never ask a second time.
      // One batch, and the stop is lifted only when this confirm took (the row is confirmed at this moment and not
      // stopped): a Stop pressed at the same moment, in another tab, is never undone.
      const h = await sha256Hex(String(r.email).toLowerCase());
      const took = 'EXISTS (SELECT 1 FROM form_recipients WHERE id = ? AND confirmed_at = ? AND stopped_at IS NULL)';
      const done = await db.batch([
        db.prepare('UPDATE form_recipients SET confirmed_at = ?, confirm_hash = NULL WHERE id = ? AND confirmed_at IS NULL AND stopped_at IS NULL').bind(now, r.id),
        db.prepare(`DELETE FROM form_stops WHERE account_id = ? AND email_hash = ? AND reasked_at IS NULL AND ${took}`).bind(r.account_id, h, r.id, now),
        db.prepare(`UPDATE form_stops SET stopped_at = NULL WHERE account_id = ? AND email_hash = ? AND ${took}`).bind(r.account_id, h, r.id, now),
      ]);
      if (!Number(done?.[0]?.meta?.changes)) return plainPage('Link not working', `<h1>This link no longer works</h1><p>A link to confirm works once, for ${RECIPIENT_LINK_DAYS} days. Nothing was changed.</p>`, 404);
      return plainPage('Confirmed', `<h1>Confirmed</h1><p>Kiln will email ${esc(r.email)} each new entry of ${where}. Each email has a link that stops them.</p>`);
    }
    if (!r) return plainPage('Link not working', '<h1>This link no longer works</h1><p>Nothing was changed. If emails still come from this form, the newest one has a link that works.</p>', 404);
    if (r.stopped_at) return plainPage('Stopped', `<h1>Already stopped</h1><p>Kiln sends ${esc(r.email)} nothing more from ${where}.</p>`);
    const h = await sha256Hex(String(r.email).toLowerCase());
    const { used } = stopState(await db.prepare('SELECT stopped_at, reasked_at FROM form_stops WHERE account_id = ? AND email_hash = ?').bind(r.account_id, h).first(), r);
    const later = used ? 'They have had Kiln ask you once more already, so they can never ask again.'
      : `They can have Kiln ask you once more after ${ASK_AGAIN_DAYS} days, in case this was pressed by mistake; if you do nothing then, or press Stop again, they can never ask again.`;
    if (!post) return plainPage('Stop', `<h1>Stop the entries of ${where}?</h1><p>Kiln will send ${esc(r.email)} nothing more from this form, and will not ask you for any other form of this site's owner. They see that you asked to stop. ${later}</p><form method="post"><button type="submit">Stop</button></form>`);
    // The stop is kept for the account (form_stops: a scrambled copy of the address, never the address), so it holds
    // for its other forms and sites, and for a form made again, after this row has gone with its form.
    await db.batch([
      db.prepare('UPDATE form_recipients SET stopped_at = ?, confirm_hash = NULL WHERE id = ? AND stopped_at IS NULL').bind(now, r.id),
      // A once-more ask already made (on any form of the account) stays marked, so this stop is then final.
      db.prepare(`INSERT INTO form_stops (account_id, email_hash, stopped_at, reasked_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (account_id, email_hash) DO UPDATE SET stopped_at = excluded.stopped_at, reasked_at = COALESCE(form_stops.reasked_at, excluded.reasked_at)`)
        .bind(r.account_id, h, now, r.reasked_at ?? null),
    ]);
    return plainPage('Stopped', `<h1>Stopped</h1><p>Kiln sends ${esc(r.email)} nothing more from ${where}.</p>`);
  } catch {
    return plainPage('Not now', '<h1>That did not work just now</h1><p>Nothing was changed. Open the link again in a minute.</p>', 503);
  }
}

/**
 * The owner's stop link (/f/off/<token>), as an extra address's: GET shows one
 * button and only its POST acts, so a mail scanner that opens links changes
 * nothing. It switches off "Email each entry to me" for that form; the entries
 * are still kept, and the form's Settings in the dashboard switch it back on.
 * It works while FORMS is off; with FORMS_ORIGIN set it answers only there (the page shows the owner's form name).
 */
async function ownerOff(request, env, url, token, now) {
  if (!env?.kiln_cloud) return new Response('Not found', { status: 404 });
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, POST' } });
  const db = env.kiln_cloud;
  let f = null;
  try {
    f = await db.prepare('SELECT f.id, f.name, f.notify_owner, s.origin, s.account_id FROM forms f JOIN sites s ON s.id = f.site_id WHERE f.owner_stop = ?').bind(token).first();
  } catch (e) {
    if (notReady(e)) return new Response('Not found', { status: 404 });
    return plainPage('Not now', '<h1>That did not work just now</h1><p>Nothing was changed. Open the link again in a minute.</p>', 503);
  }
  if (!f) return plainPage('Link not working', '<h1>This link no longer works</h1><p>Nothing was changed. If emails still come from this form, the newest one has a link that works.</p>', 404);
  const what = `the form "${esc(oneLine(f.name, 80) || 'Form')}" on ${esc(hostOf(f.origin))}`;
  const dash = esc(String(env?.CLOUD_DASHBOARD || 'https://app.kilncms.com').replace(/\/+$/, ''));
  const kept = `<p>Its entries are still kept in your <a href="${dash}/">Kiln dashboard</a>. To get them by email again, open the form's Settings there and tick "Email each entry to me".</p>`;
  if (!f.notify_owner) return plainPage('Stopped', `<h1>Already stopped</h1><p>We email you nothing from ${what}.</p>${kept}`);
  if (request.method !== 'POST') return plainPage('Stop', `<h1>Stop the emails from ${what}?</h1><p>We will stop emailing you its entries. Every entry is still kept in your dashboard. Nothing changes until you press Stop.</p><form method="post"><button type="submit">Stop</button></form>`);
  let changed = 0;
  try {
    changed = Number((await db.prepare('UPDATE forms SET notify_owner = 0, updated_at = ? WHERE id = ? AND notify_owner = 1').bind(now, f.id).run())?.meta?.changes) || 0;
  } catch {
    return plainPage('Not now', '<h1>That did not work just now</h1><p>Nothing was changed. Open the link again in a minute.</p>', 503);
  }
  if (changed) await ownerToldOff(env, f);
  return plainPage('Stopped', `<h1>Stopped</h1><p>We email you nothing more from ${what}.</p>${kept}`);
}

/**
 * One line to the owner when the stop link in their entry email is pressed:
 * a reply that quotes the email carries the link to the visitor, who may press
 * it. Switching email back on in Settings makes the old link stop working.
 * Sent once per switch-off, to the address entries go to. Never throws.
 */
async function ownerToldOff(env, f) {
  try {
    const to = await entryAddress(env, f.account_id), from = mailAddress(env.CUSTOMER_MAIL_FROM);
    if (!to.to || !from || !env.NOTIFY || !customerMailOn(env)) return;
    const name = oneLine(f.name, 80) || 'Form', host = hostOf(f.origin);
    const dash = String(env?.CLOUD_DASHBOARD || 'https://app.kilncms.com').replace(/\/+$/, '');
    await env.NOTIFY.send({ to: to.to, from: { email: from, name: 'Kiln' }, subject: `Entry emails switched off: ${name} on ${host}`.replace(/[\r\n]+/g, ' ').slice(0, 200),
      text: `Entry emails for the form "${name}" on ${host} were switched off with the Stop link in one of them. Not you? Switch them back on in the form's Settings in your Kiln dashboard, and the old link stops working:\n${dash}/\n\n${POSTAL}` });
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'form_off_not_told', form: f.id, detail: String(e?.message || e).slice(0, 160) }));
  }
}

/** The owner's own address for entries: the one Kiln writes to, whether Kiln knows it is theirs, one waiting for its link, and whether Kiln's link can confirm it (not for a Google or email sign-in, which are confirmed already). null when the database cannot say. */
async function ownerMail(env, accountId) {
  try {
    const row = await env.kiln_cloud.prepare(`SELECT ${await addressSql(env)}, a.google_sub, a.signin_email, a.email_confirmed_at, a.email_pending FROM accounts a WHERE a.id = ?`).bind(accountId).first();
    const to = mailAddress(row?.email), signed = !!(row?.google_sub || row?.signin_email);
    return { address: to || null, confirmed: !!to && (signed || !!row.email_confirmed_at), pending: signed ? null : row?.email_pending || null, can_confirm: !signed && addressConfirmOn(env) };
  } catch { return null; }
}

/**
 * The form as HTML for a page: plain fields with real labels, the browser's
 * own `required`, the hidden honeypot and a submit button. The same markup the
 * editor will write (stage 3); it works with no script.
 */
export function formHtml(form, action) {
  const fields = Array.isArray(form?.fields) ? form.fields : [];
  const at = (n) => `kf-${String(form.id || '').slice(0, 6)}-${String(n).replace(/[^A-Za-z0-9_-]+/g, '-')}`;
  const lines = [`<form action="${esc(action)}" method="post" class="kiln-form" data-kiln-form="${esc(form.id)}">`];
  for (const f of fields) {
    const req = f.required ? ' required' : '', id = at(f.name), label = `<label for="${esc(id)}">${esc(f.label)}</label>`;
    if (f.type === 'checkbox') lines.push(`  <p><input type="checkbox" id="${esc(id)}" name="${esc(f.name)}" value="Yes"${req}> ${label}</p>`);
    else if (f.type === 'textarea') lines.push(`  <p>${label}<br><textarea id="${esc(id)}" name="${esc(f.name)}" rows="5"${req}></textarea></p>`);
    else if (f.type === 'select') lines.push(`  <p>${label}<br><select id="${esc(id)}" name="${esc(f.name)}"${req}><option value="">Choose one</option>${(f.options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select></p>`);
    else lines.push(`  <p>${label}<br><input type="${esc(f.type)}" id="${esc(id)}" name="${esc(f.name)}"${f.type === 'email' ? ' autocomplete="email"' : f.type === 'tel' ? ' autocomplete="tel"' : ''}${req}></p>`);
  }
  lines.push(`  <input type="hidden" name="${STAMP_FIELD}" value="${fieldsStamp(fields)}">`);   // which field list this page has (checkEntry)
  lines.push(`  <p style="position:absolute;left:-10000px" aria-hidden="true"><label>Leave this empty <input type="text" name="${HONEYPOT}" tabindex="-1" autocomplete="off"></label></p>`);
  lines.push(`  <p><button type="submit">${esc(oneLine(form.button, 80) || 'Send')}</button></p>`, '</form>');
  return lines.join('\n');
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
  bad_form: 'The form did not arrive in a way we can read.',
  too_many_forms: `A site can have at most ${MOST_FORMS} forms.`,
  no_such_form: 'That form is not on this site.',
  changed_elsewhere: 'This form was changed somewhere else after you opened it here: in another tab, in the editor or in the dashboard.',
  nothing_before: 'We have no earlier copy of this form to go back to.',
  bad_address: 'That does not look like an email address. Please check it and try again.',
  too_many_recipients: `A form can send its entries to at most ${MOST_RECIPIENTS} addresses besides yours.`,
  recipient_stopped: 'That address asked to get nothing from your forms, and we have asked it once more already, so we cannot ask again.',
  recipients_off: 'Sending entries to more addresses is not switched on yet.',
  no_access: 'This site has no plan running, so we send no links for it.',
  recipients_need_card: 'We send entries to more addresses once this site has a plan or a card on file. Add a card, then add the address again.',
  recipients_busy: 'We are sending a lot of these just now. Try again in an hour.',
  recipient_just_sent: `We sent that address a link a few minutes ago. Try again in ${RECIPIENT_AGAIN_MINUTES} minutes.`,
  recipient_asked_often: 'We have sent several of these today. Try again tomorrow.',
  recipient_asked_month: `We have sent that address ${COUNT_WORDS[RECIPIENT_ASKS_PER_MONTH] || RECIPIENT_ASKS_PER_MONTH} of these links for your forms in the last ${RECIPIENT_MONTH_DAYS} days. Try again later.`,
  no_such_recipient: 'That address is not on this form.',
  not_sent: 'We could not send the email just now. Try again in a minute.',
  not_ready: 'That cannot be done just yet. Try again later.',
  owner_only: 'Only the site’s owner can add or change a form.',
  no_plan: 'This site has no plan running just now, so its forms cannot be changed.',
};
/**
 * Confirm emails to extra addresses go out under Kiln's own address, so a site in its free days with no card (which
 * takes nothing but a GitHub account) may not send them: the site must have a paid plan (`active`), or a card on file
 * (a subscription: in Stripe's trial under CARD_EARLY, or paid and set to end). A card added in the free days and
 * cancelled before the first charge does not count.
 */
async function paidOrCard(db, site, now) {
  if (!siteHasAccess(site, now)) return false;
  if (site.status === 'active') return true;
  let row = null;
  try { row = await db.prepare('SELECT * FROM sites WHERE id = ?').bind(site.id).first(); } catch { row = null; }
  return !!(row && subscriptionOf(row) && !neverCharged(row));
}
const formRefused = (code, status = 400, more = {}) => out({ error: FORM_WORDS[code] || FORM_WORDS.bad_form, code, ...more }, status);
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(20)); return [...b].map(x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
/** The address a form's page posts to: FORMS_ORIGIN when it is set (it is in every page's HTML, so it must not change), else this service's own. */
export const formAction = (env, url, id) => `${String(env?.FORMS_ORIGIN || url.origin).replace(/\/+$/, '')}/f/${id}`;

function formOut(env, url, r, recipients, stops = null) {
  let fields = [];
  try { fields = JSON.parse(r.fields); } catch { /* shown empty */ }
  const action = formAction(env, url, r.id);
  return { id: r.id, name: r.name, fields, thanks: r.thanks || DEFAULT_THANKS, redirect: r.redirect || '', notify_owner: !!r.notify_owner, off: !!r.off,
    created_at: r.created_at, updated_at: r.updated_at, entries: Number(r.entries) || 0, newest: r.newest || null, action, html: formHtml({ id: r.id, fields }, action),
    ...(recipients ? { recipients: recipients.map(x => recipientOut(x, stops?.get(x.id))) } : {}) };
}

/** The problem tally's kind for an entry refused because its page has a list the form no longer honours; the word beside it is the form's id. */
export const BEHIND_KIND = 'form_page_behind';
/** How many days back GET /cloud/forms counts them. */
export const BEHIND_DAYS = 30;
/**
 * For each form of a site, the entries refused in the last BEHIND_DAYS days because the visitor's page had a copy of
 * the form that is too old (checkEntry's `behind`), from the problem tally: Map<form id, { count, last_at }>. null
 * where the tally is off (PROBLEM_TALLY) or cannot be read: the dashboard then says nothing, never "none".
 */
const behindCounts = (env, db, siteId, now) => countsByForm(env, db, BEHIND_KIND, siteId, now);
/** The tally's kind for an entry turned away because the site had taken all it takes in a day, or keeps as many as it can. */
export const FULL_KIND = 'form_full';
/** For each form of a site, the entries turned away in the last BEHIND_DAYS days because the site was full: as behindCounts. */
const fullCounts = (env, db, siteId, now) => countsByForm(env, db, FULL_KIND, siteId, now);
async function countsByForm(env, db, kind, siteId, now) {
  if (!problemsOn(env)) return null;
  try {
    const { results } = await db.prepare('SELECT detail, SUM(count) AS n, MAX(last_at) AS last FROM problem_tally WHERE kind = ? AND site_id = ? AND day >= ? GROUP BY detail')
      .bind(kind, siteId, easternDay(now - BEHIND_DAYS * DAY)).all();
    return new Map((results || []).map(r => [String(r.detail), { count: Number(r.n) || 0, last_at: Number(r.last) || null }]));
  } catch { return null; }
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
    const site = await db.prepare('SELECT id, origin, status, access_until FROM sites WHERE id = ? AND account_id = ?').bind(siteId, sess.account_id).first();
    if (!site) return out(SITE_NOT_YOURS, 404);
    const ownForm = async () => (FORM_ID.test(formId) ? db.prepare('SELECT * FROM forms WHERE id = ? AND site_id = ?').bind(formId, site.id).first() : null);

    if (path === '/cloud/forms' && request.method === 'GET') {
      const { results } = await db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM form_entries e WHERE e.form_id = f.id) AS entries,
          (SELECT MAX(at) FROM form_entries e WHERE e.form_id = f.id) AS newest FROM forms f WHERE f.site_id = ? ORDER BY f.created_at, f.id`).bind(site.id).all();
      const extra = formsRecipientsOn(env);   // off: no extra addresses are offered, listed or emailed
      const recipients = extra ? await recipientsOf(db, 'site', site.id) : [];
      const stops = await stopsFor(db, sess.account_id, recipients);
      // Asked only where forms are on and the site has one. Each form's `updated_at` is the mark a save sends back as `was`.
      const counting = formsOn(env) && (results || []).length > 0;
      const behind = counting ? await behindCounts(env, db, site.id, now) : null, full = counting ? await fullCounts(env, db, site.id, now) : null;
      return out({ ok: true, on: formsOn(env), recipients_on: extra, keep_days: FORM_KEEP_DAYS, most_recipients: extra ? MOST_RECIPIENTS : 0, owner_mail: await ownerMail(env, sess.account_id),
        ...(counting ? { behind_counted: !!behind, behind_days: BEHIND_DAYS, most_a_day: ENTRIES_PER_DAY } : {}),
        forms: (results || []).map(r => ({ ...formOut(env, url, r, recipients.filter(x => x.form_id === r.id), stops), ...(behind ? { behind: behind.get(r.id) || { count: 0, last_at: null } } : {}), ...(full ? { full: full.get(r.id) || { count: 0, last_at: null } } : {}) })) });
    }

    if (path === '/cloud/forms' && write) {
      if (!formsOn(env)) return formRefused('off', 404);
      // `was` beside the form (the form's updated_at as the dashboard read it): a form changed since, in the editor or
      // another tab, is refused (409 changed_elsewhere) and not written over. With none, the save is taken as before.
      return await saveForm(env, url, db, site, sess.account_id, body, formId, now, { was: body.was ?? null });
    }

    // Reading, downloading and deleting entries, and removing a form, stay open while FORMS is off: the entries are the owner's.
    const form = await ownForm();
    if (!form) return formRefused('no_such_form', 404);

    if (path === '/cloud/forms/recipients' && write) {
      if (!formsRecipientsOn(env)) return formRefused('recipients_off', 404);
      if (!siteHasAccess(site, now)) return formRefused('no_access', 403);
      if (!(await paidOrCard(db, site, now))) return formRefused('recipients_need_card', 403);
      const email = mailAddress(typeof body.email === 'string' ? body.email.trim() : '');
      if (!email) return formRefused('bad_address');
      const rows = await recipientsOf(db, 'form', form.id);
      const had = rows.find(x => String(x.email).toLowerCase() === email.toLowerCase());
      if (had && had.confirmed_at && !had.stopped_at) return out({ ok: true, recipient: recipientOut(had) });
      // A stop holds for every form of every site of the account and outlives its form (form_stops). The owner may
      // have Kiln ask once more, no sooner than ASK_AGAIN_DAYS after it (a reply that quoted an entry email may have
      // carried the stop link to someone else), and never twice, on any form, even after the person confirmed again.
      let st = null;
      try { st = await db.prepare('SELECT stopped_at, reasked_at FROM form_stops WHERE account_id = ? AND email_hash = ?').bind(sess.account_id, await sha256Hex(email.toLowerCase())).first(); }
      catch (e) { if (!notReady(e)) throw e; }
      const stop = stopState(st, had);
      let reask = false;
      if (stop.stoppedAt) {
        if (stop.used) return formRefused('recipient_stopped', 409, { ask_again_at: null });
        if (now < stop.again) {
          const day = new Date(stop.again).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
          return out({ error: `That address asked to get nothing from your forms. We can ask it once more from ${day}, in case it was pressed by mistake.`, code: 'recipient_stopped_wait', ask_again_at: stop.again }, 409);
        }
        reask = true;
      }
      if ((!had || had.stopped_at) && rows.filter(x => !x.stopped_at).length >= MOST_RECIPIENTS) return formRefused('too_many_recipients', 409);
      const asked = await askRecipient(env, url, form, site, sess.account_id, had, email, now, { reask, st, stoppedAt: stop.stoppedAt, used: stop.used });
      if (asked.ok) return out({ ok: true, recipient: recipientOut(asked.row) }, had ? 200 : 201);
      if (asked.code === 'recipient_stopped') return formRefused('recipient_stopped', 409, { ask_again_at: null });   // another ask made it at the same moment
      if (asked.code === 'recipient_asked_month' && asked.again_at) {
        const day = new Date(asked.again_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
        return out({ error: `We have sent that address ${COUNT_WORDS[RECIPIENT_ASKS_PER_MONTH] || RECIPIENT_ASKS_PER_MONTH} of these links for your forms in the last ${RECIPIENT_MONTH_DAYS} days. We can send another from ${day}.`, code: asked.code, again_at: asked.again_at }, 429);
      }
      return formRefused(asked.code, asked.status);
    }

    // An address that asked to stop stays, so the owner cannot ask it again; it goes with the form.
    if (path === '/cloud/forms/recipients/remove' && write) {
      const rid = Number(body.recipient);
      let r = null;
      try { r = Number.isInteger(rid) && rid > 0 ? await db.prepare('DELETE FROM form_recipients WHERE id = ? AND form_id = ? AND stopped_at IS NULL').bind(rid, form.id).run() : null; }
      catch (e) { if (notReady(e)) return formRefused('not_ready', 503); throw e; }   // a database migration 0042 has not reached
      return r?.meta?.changes ? out({ ok: true, removed: rid }) : formRefused('no_such_recipient', 404);
    }

    if (path === '/cloud/forms/remove' && write) {
      const [gone] = await db.batch([
        db.prepare('DELETE FROM form_entries WHERE form_id = ?').bind(form.id),
        db.prepare('DELETE FROM forms WHERE id = ? AND site_id = ?').bind(form.id, site.id),
      ]);
      try { await db.prepare('DELETE FROM form_recipients WHERE form_id = ?').bind(form.id).run(); } catch { /* a database before 0042 has none */ }
      return out({ ok: true, removed: form.id, entries_removed: Number(gone?.meta?.changes) || 0 });
    }

    if (path === '/cloud/forms/entries' && request.method === 'GET') {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit'), 10) || 50, 1), 200);
      const before = parseInt(url.searchParams.get('before'), 10);
      const { results } = await db.prepare(`SELECT * FROM form_entries WHERE form_id = ? AND expires_at > ?${Number.isFinite(before) ? ' AND id < ?' : ''} ORDER BY id DESC LIMIT ?`)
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

/** Make a form (no id) or change one of the site's: the dashboard's and the editor's, with the same rules and limits. */
/**
 * With `check` (the editor's "Add the form" and "Save the form"): everything is checked as for a save, the limit of
 * forms too, and the answer is the form as it would be kept ({ ok, checked: true, form: { id, name, fields, thanks,
 * action } }, id and action empty for a form not made yet), but nothing is written. The editor shows that on the
 * page and saves for real when the owner presses Publish, so a form visitors are sending never changes under a page
 * that still has its old fields, and a form the owner started and left is never made.
 */
async function saveForm(env, url, db, site, accountId, body, formId, now, { check = false, was = null, also = 0, back = false } = {}) {
  const ownForm = async () => (FORM_ID.test(formId) ? db.prepare('SELECT * FROM forms WHERE id = ? AND site_id = ?').bind(formId, site.id).first() : null);
  const given = body.form && typeof body.form === 'object' ? body.form : null;
  const changing = !!given && given.id !== undefined && given.id !== null && given.id !== '';
  // A change names what it changes: whatever it leaves out, the field list too, keeps its stored value. A new form needs its fields.
  const clean = cleanForm(given, site.origin, { partial: changing });
  if (!clean.ok) return formRefused(clean.code, 400, clean.field ? { field: clean.field } : {});
  const f = clean.form;
  let replaced = null;
  if (changing) {
    const prev = await ownForm();
    if (!prev) return formRefused('no_such_form', 404);
    // Read in one tab and changed since in another, or in the dashboard: said, and not written over. `was` is the
    // updated_at the editor's copy of the form has (the dashboard names none, and is taken as before).
    if (was !== null && was !== undefined && Number(was) !== Number(prev.updated_at)) return formRefused('changed_elsewhere', 409, { updated_at: prev.updated_at });
    let had = [];
    try { had = JSON.parse(prev.fields); } catch { had = []; }
    if (!Array.isArray(had)) had = [];
    if (check) return out({ ok: true, checked: true, form: { updated_at: prev.updated_at, id: prev.id, name: given.name === undefined ? prev.name : f.name, fields: f.fields || had, thanks: (given.thanks === undefined ? prev.thanks : f.thanks) || DEFAULT_THANKS, action: formAction(env, url, prev.id) } });
    const kept = (k, v) => (given[k] === undefined ? prev[k] : v);
    // What this write replaces, answered with it: the editor puts exactly this back when the page is then not published.
    replaced = { name: prev.name, fields: had, thanks: prev.thanks || DEFAULT_THANKS, updated_at: prev.updated_at };
    // A changed field list: the one before it is remembered beside it (forms.fields_prev, listsBefore), for the pages
    // that still have it (checkEntry). Only a change of the mark counts: a new label or new choices leave the lists
    // before as they are. `back` (the editor's rollback): the list this write replaces was kept for a page that was
    // then not published, so it is not remembered, and the list coming back stops being a list before.
    const before = listsBefore(prev.fields_prev);
    const lists = !f.fields || fieldsStamp(f.fields) === fieldsStamp(had) ? null
      : back ? before.filter(x => fieldsStamp(x.fields) !== fieldsStamp(f.fields)) : listsAfter(before, had, f.fields, now);
    // One statement, and only while the form is still as it was read a moment ago (updated_at): two saves landing
    // together cannot both pass, and the lists before are never written without the list they belong to.
    const SET = 'UPDATE forms SET name = ?, fields = ?, thanks = ?, redirect = ?, notify_owner = ?, off = ?, updated_at = ?';
    const WHERE = ' WHERE id = ? AND site_id = ? AND updated_at = ?';
    const set = [kept('name', f.name), f.fields ? JSON.stringify(f.fields) : prev.fields, kept('thanks', f.thanks), kept('redirect', f.redirect || null), kept('notify_owner', f.notify_owner ? 1 : 0), kept('off', f.off ? 1 : 0), now];
    const where = [formId, site.id, prev.updated_at];
    let done = null;
    if (lists) {
      try { done = await db.prepare(`${SET}, fields_prev = ?${WHERE}`).bind(...set, lists.length ? JSON.stringify(lists) : null, ...where).run(); }
      catch (e) { if (!notReady(e)) throw e; }   // a database 0043 has not reached: every entry is judged by the list as it is now
    }
    if (!done) done = await db.prepare(SET + WHERE).bind(...set, ...where).run();
    if (!(Number(done?.meta?.changes) > 0)) {
      const cur = await ownForm();
      return cur ? formRefused('changed_elsewhere', 409, { updated_at: cur.updated_at }) : formRefused('no_such_form', 404);
    }
    // Email switched back on: the stop link in the emails before (perhaps quoted in a reply) stops working; the next email has a new one.
    if (!prev.notify_owner && given.notify_owner !== undefined && f.notify_owner) {
      try { await db.prepare('UPDATE forms SET owner_stop = NULL WHERE id = ? AND site_id = ?').bind(formId, site.id).run(); } catch (e) { if (!notReady(e)) throw e; }
    }
  } else {
    if (check) {
      const n = Number((await db.prepare('SELECT COUNT(*) AS n FROM forms WHERE site_id = ?').bind(site.id).first())?.n) || 0;
      // `also`: the other new forms the same Publish would make, counted at the check so that none is made without its page.
      if (n + also >= MOST_FORMS) return formRefused('too_many_forms', 409);
      return out({ ok: true, checked: true, form: { id: '', name: f.name, fields: f.fields, thanks: f.thanks || DEFAULT_THANKS, action: '' } });
    }
    const id = newId();
    // Counted and made in one statement, so two forms made at the same moment cannot both be the twentieth.
    const made = await db.prepare(`INSERT INTO forms (id, site_id, name, fields, thanks, redirect, notify_owner, off, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM forms WHERE site_id = ?) < ?`)
      .bind(id, site.id, f.name, JSON.stringify(f.fields), f.thanks, f.redirect || null, f.notify_owner ? 1 : 0, f.off ? 1 : 0, now, now, site.id, MOST_FORMS).run();
    if (!(Number(made?.meta?.changes) > 0)) return formRefused('too_many_forms', 409);
    const r = await db.prepare('SELECT f.*, 0 AS entries, NULL AS newest FROM forms f WHERE f.id = ?').bind(id).first();
    return out({ ok: true, form: formOut(env, url, r, []) }, 201);
  }
  const r = await db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM form_entries e WHERE e.form_id = f.id) AS entries,
      (SELECT MAX(at) FROM form_entries e WHERE e.form_id = f.id) AS newest FROM forms f WHERE f.id = ?`).bind(formId).first();
  const recipients = await recipientsOf(db, 'form', formId);
  return out({ ok: true, form: formOut(env, url, r, recipients, await stopsFor(db, accountId, recipients)), ...(replaced ? { replaced } : {}) });
}

/**
 * The site an owner session edits, as its Cloud row: a site whose files Kiln keeps by its account and repository; a
 * GitHub owner's by its repository, the one of those rows whose addresses hold the address the session is for.
 */
async function editorSite(db, sess, kept) {
  if (kept) return db.prepare('SELECT id, account_id, origin, status, access_until FROM sites WHERE lower(repo) = lower(?) AND account_id = ? AND kept = 1')
    .bind(String(sess.repo), String(sess.account_id)).first();
  const { results } = await db.prepare('SELECT id, account_id, origin, status, access_until FROM sites WHERE lower(repo) = lower(?)').bind(String(sess.repo)).all();
  let host = '';
  try { host = new URL(String(sess.origin)).host.toLowerCase(); } catch { return null; }
  for (const r of results || []) if ((await formHosts(db, r.id, r.origin)).includes(host)) return r;
  return null;
}

/**
 * GET|POST /editor/forms, for the editor of the site's owner (`owner`, the owner session routeRequest found; an invited
 * editor has none and is refused). GET: the site's forms. POST {form: {id?, name, fields, thanks?, redirect?}}: make or
 * change one, as /cloud/forms does (a change may leave out whatever it keeps, the fields too); with `check: true` beside the form it is checked and not kept (saveForm), `was`
 * (the updated_at the editor read) refuses a form changed elsewhere since, and `also` counts the other new forms of
 * the same Publish. A change answers what it replaced (`replaced`: name, fields, thanks, updated_at). POST {off: id},
 * {on: id}, {unmake: id} and {back: id} are the editor's own (below). All answer 404 while FORMS is off.
 *
 * An owner session lasts months and is not proof that the person may still change the site: `mayChange` asks that
 * (index.js requirePush: GitHub's word on the repository, which also holds the session to the repository it was made
 * for; for a site whose files Kiln keeps, the plan), for a read as for a write, as every other owner route does.
 * `refused` is that route's own answer to a no. Neither is asked while FORMS is off or when there is no owner session.
 */
export async function formsEditor(request, env, url, owner, { kept = false, now = Date.now(), mayChange = null, refused = null } = {}) {
  if (!formsOn(env) || !env.kiln_cloud) return formRefused('off', 404);
  if (!owner || !owner.sess) return formRefused('owner_only', 403);
  if (mayChange && !(await mayChange())) return refused ? await refused() : formRefused('owner_only', 403);
  const db = env.kiln_cloud;
  const write = request.method === 'POST';
  const body = write ? await request.json().catch(() => ({})) : {};
  try {
    const site = await editorSite(db, owner.sess, kept);
    if (!site) return out(SITE_NOT_YOURS, 404);
    if (!write) {
      const { results } = await db.prepare('SELECT * FROM forms WHERE site_id = ? ORDER BY created_at, id').bind(site.id).all();
      return out({ ok: true, on: true, most_forms: MOST_FORMS, most_fields: MOST_FIELDS, types: FIELD_TYPES, default_thanks: DEFAULT_THANKS,
        forms: (results || []).map(r => { const f = formOut(env, url, { ...r, entries: 0, newest: null }, null); return { id: f.id, name: f.name, fields: f.fields, thanks: f.thanks, redirect: f.redirect, off: f.off, action: f.action, updated_at: f.updated_at }; }) });
    }
    if (!siteHasAccess(site, now)) return formRefused('no_plan', 403);
    const ownForm = async (id) => (FORM_ID.test(id) ? db.prepare('SELECT * FROM forms WHERE id = ? AND site_id = ?').bind(id, site.id).first() : null);
    // {off: id}: a form taken off its page in the editor, told here once that page is published. It stops taking
    // entries; what it has stays, for the owner to read or to remove in the dashboard. {on: id} undoes exactly that.
    for (const [verb, off] of [['off', 1], ['on', 0]]) {
      if (typeof body?.[verb] !== 'string') continue;
      const prev = await ownForm(body[verb]);
      if (!prev) return formRefused('no_such_form', 404);
      await db.prepare('UPDATE forms SET off = ?, updated_at = ? WHERE id = ? AND site_id = ?').bind(off, now, prev.id, site.id).run();
      return out({ ok: true, id: prev.id, off: !!off, was_off: !!prev.off, updated_at: now });
    }
    // {unmake: id}: a form a Publish made whose page was then not published, or whose publish was undone. No page has
    // it, so it is taken away again and does not count. One that has an entry all the same is left as it is.
    if (typeof body?.unmake === 'string') {
      const prev = await ownForm(body.unmake);
      if (!prev) return out({ ok: true, unmade: true });
      // One statement: an entry that arrives at this very moment is never left with no form.
      const gone = await db.prepare('DELETE FROM forms WHERE id = ? AND site_id = ? AND NOT EXISTS (SELECT 1 FROM form_entries WHERE form_id = ?)').bind(prev.id, site.id, prev.id).run();
      if (!(Number(gone?.meta?.changes) > 0)) return out({ ok: true, id: prev.id, unmade: false });
      try { await db.prepare('DELETE FROM form_recipients WHERE form_id = ?').bind(prev.id).run(); } catch { /* a database before 0042 has none */ }
      return out({ ok: true, id: prev.id, unmade: true });
    }
    // {back: id, was, form?}: a changed form the editor's Publish kept, whose page was then not published. The form
    // goes back to what it was (`form`: the name, fields and thank-you the save answered as `replaced`), and the list
    // that was kept for that page is not remembered, since no page ever had it. With no `form` (the editor lost its
    // copy) the newest list before is put back, only for the save the editor names by its time (`was`).
    if (typeof body?.back === 'string') {
      const prev = await ownForm(body.back);
      if (!prev) return formRefused('no_such_form', 404);
      let form = body.form && typeof body.form === 'object' ? { ...body.form, id: prev.id } : null;
      if (!form) {
        const last = body.was != null ? listsBefore(prev.fields_prev)[0] : null;
        if (!last) return formRefused('nothing_before', 409);
        form = { id: prev.id, fields: last.fields };
      }
      return await saveForm(env, url, db, site, site.account_id, { form }, prev.id, now, { was: body.was ?? null, back: true });
    }
    const given = body?.form && typeof body.form === 'object' ? body.form : null;
    return await saveForm(env, url, db, site, site.account_id, { form: given }, String(given?.id || ''), now,
      { check: body?.check === true, was: body?.was ?? null, also: Math.min(MOST_FORMS, Math.max(0, Math.floor(Number(body?.also)) || 0)) });
  } catch (e) {
    console.warn(JSON.stringify({ evt: notReady(e) ? 'forms_not_ready' : 'editor_form_not_saved', detail: String(e?.message || e).slice(0, 160) }));
    return formRefused('not_ready', 503);
  }
}

/**
 * Whether the editor of this owner session's site may offer forms: FORMS is on, the session's site is on Kiln Cloud
 * and its plan gives access. The service says so in its answer to GET /auth/session (`forms: true`), which the editor
 * asks as it opens: that is how the switch reaches the editor, as `kept` does. While this is false the editor asks
 * nothing about forms and shows nothing of them. With FORMS off the database is not asked. Never throws.
 */
export async function formsForOwner(env, sess, kept, { now = Date.now() } = {}) {
  if (!formsOn(env) || !env.kiln_cloud || !sess) return false;
  try { return siteHasAccess(await editorSite(env.kiln_cloud, sess, kept), now); } catch { return false; }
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
  return { id: r.id, at: r.at, page: r.page || null, data, ...(r.emailed !== undefined ? { emailed: !!r.emailed, not_emailed: r.emailed ? null : r.not_emailed || null, copies: Number(r.copies) || 0 } : {}) };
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
 * `{ ran: false }` on a database migration 0041 has not reached.
 */
export async function pruneForms(env, { now = Date.now() } = {}) {
  const db = env.kiln_cloud;
  try {
    const old = await db.prepare('DELETE FROM form_entries WHERE id IN (SELECT id FROM form_entries WHERE expires_at <= ? ORDER BY expires_at LIMIT ?)').bind(now, PRUNE_MOST).run();
    const orphan = await db.prepare(`DELETE FROM form_entries WHERE id IN (SELECT e.id FROM forms f JOIN form_entries e ON e.form_id = f.id
      WHERE NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = f.site_id) LIMIT ?)`).bind(PRUNE_MOST).run();
    const forms = await db.prepare(`DELETE FROM forms WHERE id IN (SELECT f.id FROM forms f WHERE NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = f.site_id)
      AND NOT EXISTS (SELECT 1 FROM form_entries e WHERE e.form_id = f.id) LIMIT 500)`).bind().run();
    let recipients = 0;   // the extra addresses of forms that are gone (migration 0042)
    try { recipients = Number((await db.prepare('DELETE FROM form_recipients WHERE id IN (SELECT r.id FROM form_recipients r WHERE NOT EXISTS (SELECT 1 FROM forms f WHERE f.id = r.form_id) LIMIT 500)').bind().run())?.meta?.changes) || 0; }
    catch (e) { if (!notReady(e)) throw e; }
    let stops = 0;   // the stops of accounts that are gone (form_stops, migration 0042)
    try { stops = Number((await db.prepare('DELETE FROM form_stops WHERE rowid IN (SELECT st.rowid FROM form_stops st WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = st.account_id) LIMIT 500)').bind().run())?.meta?.changes) || 0; }
    catch (e) { if (!notReady(e)) throw e; }
    return { ran: true, removed: (Number(old?.meta?.changes) || 0) + (Number(orphan?.meta?.changes) || 0), forms_removed: Number(forms?.meta?.changes) || 0, recipients_removed: recipients, stops_removed: stops };
  } catch (e) {
    if (notReady(e)) return { ran: false };
    throw e;
  }
}
