/**
 * Forms on customers' sites (worker/forms.js, migration 0040): the switch and
 * its settings; the owner makes a form, and no other account sees it; a form
 * cannot ask for a password or a card; an entry from a browser with no token
 * gets the person check on the service's own page and nothing is kept; with a
 * good token it is kept 90 days with the owner's fields only, emailed once to
 * the site's owner with the visitor as reply-to, and the browser goes to the
 * thank-you page or the owner's own page; JSON answers and CORS; Turnstile's
 * host, action and form id; the honeypot; card numbers, required fields, bad
 * addresses, a body too big, a closed form and a site with no access; ten an
 * hour from one connection; the service's email limit keeps the entry; the
 * owner's list, CSV (formulas made harmless) and deletes, still open while
 * the switch is off; and the five-minute job.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';
import {
  formsPublic, pruneForms, cleanFields, cleanForm, sensitiveField, looksLikeCard, checkEntry, cleanRedirect, pageOf, entriesCsv, csvCell,
  formsOn, HONEYPOT, MOST_BODY, SENDS_PER_HOUR, FORM_KEEP_DAYS, DEFAULT_THANKS,
} from '../worker/forms.js';
import { POSTAL } from '../worker/mail.js';

const DAY = 86400e3;
const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const CONTACT = [
  { name: 'name', label: 'Your name', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'phone', label: 'Phone', type: 'tel' },
  { name: 'topic', label: 'Topic', type: 'select', options: ['Booking', 'Other'] },
  { name: 'news', label: 'Send me news', type: 'checkbox' },
  { name: 'message', label: 'Message', type: 'textarea', required: true },
];
const ENTRY = { name: 'Grace', email: 'grace@visitor.example', phone: '404-555-0134', topic: 'Booking', news: 'on', message: 'Hello there\nTwo lines',
  _kiln_page: 'https://club.example/contact?token=abc', extra: 'not kept', 'cf-turnstile-response': 'good' };

function world(extra = {}) {
  const sent = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    FORMS: 'on', FORMS_TURNSTILE_SECRET: 'fts', FORMS_TURNSTILE_SITE_KEY: '0xSITEKEY',
    NOTIFY: { send: async (m) => { sent.push(m); return { messageId: 'm' }; } },
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', CLOUD_DASHBOARD: 'https://app.example', ...extra,
  });
  if (env.kiln_cloud) {
    addSite(env);   // site-1 of acct-1 (ada@example.com), https://club.example, active
    addAccount(env, { id: 'acct-2', github_login: 'bob', email: 'bob@example.com' });
    addSite(env, { id: 'site-2', account_id: 'acct-2', repo: 'bob/shop', origin: 'https://shop.example' });
    kv.map.set('csess:bob', JSON.stringify({ account_id: 'acct-2', login: 'bob', gh: 'gho_b' }));
  }
  return { env, sent, db: env.kiln_cloud };
}

async function dash(env, method, path, body, token = 'tok') {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, {
    method, headers: { Origin: 'https://app.example', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text, headers: res.headers };
}
async function makeForm(env, form = {}) {
  const r = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { name: 'Contact', fields: CONTACT, ...form } });
  assert.equal(r.status, 201, r.text);
  return r.json.form;
}

/** Turnstile answers success for the token 'good' and the secret 'fts', solved on worker.example with the action kiln-form and `cdata`. */
const turnstile = (fn, said = {}) => withFetch(async (url, init) => {
  if (url !== VERIFY) return undefined;
  return new Response(JSON.stringify({ success: init.body.get('secret') === 'fts' && init.body.get('response') === 'good', hostname: 'worker.example', action: 'kiln-form', ...said }), { headers: { 'Content-Type': 'application/json' } });
}, fn);

async function send(env, id, fields, { json = false, ip = '203.0.113.7', now, raw } = {}) {
  const headers = { 'CF-Connecting-IP': ip, Origin: 'https://club.example', Accept: json ? 'application/json' : 'text/html' };
  let body;
  if (raw !== undefined) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = raw; }
  else if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(fields); }
  else { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(fields).toString(); }
  const req = new Request(`https://worker.example/f/${id}`, { method: 'POST', headers, body });
  const res = now !== undefined ? await formsPublic(req, env, { now }) : await worker.fetch(req, env);
  const text = await res.text();
  let out = null; try { out = JSON.parse(text); } catch { out = null; }
  return { status: res.status, json: out, text, headers: res.headers };
}
const entries = (db) => db.all('SELECT * FROM form_entries ORDER BY id');

test('a form cannot ask for a password, a card or the like; the owner\'s fields are cleaned', () => {
  for (const bad of [
    { name: 'pw', label: 'Choose one', type: 'password' },
    { name: 'password_confirm', label: 'Again', type: 'text' },
    { name: 'cardNumber', label: 'Number', type: 'text' },
    { name: 'cc_exp', label: 'When', type: 'text' },
    { name: 'x', label: 'CVV', type: 'text' },
    { name: 'x', label: 'Credit card', type: 'text' },
    { name: 'x', label: 'Code', type: 'text', autocomplete: 'cc-csc' },
    { name: 'x', label: 'Social security number', type: 'text' },
    { name: 'x', label: 'Your PIN', type: 'text' },
  ]) {
    assert.equal(sensitiveField(bad), true, JSON.stringify(bad));
    assert.equal(cleanFields([CONTACT[0], bad]).code, 'sensitive_field', JSON.stringify(bad));
  }
  for (const fine of CONTACT.concat([{ name: 'passport', label: 'Passport country', type: 'text' }, { name: 'pinterest', label: 'Pinterest page', type: 'text' }])) assert.equal(sensitiveField(fine), false, fine.name);
  const ok = cleanFields([...CONTACT, { name: 'x', label: '  Many\n spaces ', type: 'text', required: 'yes' }]);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.fields.at(-1), { name: 'x', label: 'Many spaces', type: 'text', required: false });
  assert.equal(cleanFields([]).code, 'no_fields');
  assert.equal(cleanFields(Array.from({ length: 31 }, (_, i) => ({ name: `f${i}`, label: 'L', type: 'text' }))).code, 'too_many_fields');
  assert.equal(cleanFields([{ name: '_kiln_hp', label: 'L', type: 'text' }]).code, 'bad_field');
  assert.equal(cleanFields([{ name: 'a', label: 'L', type: 'text' }, { name: 'a', label: 'M', type: 'text' }]).code, 'bad_field');
  assert.equal(cleanFields([{ name: 'a', label: 'L', type: 'file' }]).code, 'bad_field');
  assert.equal(cleanFields([{ name: 'a', label: 'L', type: 'select', options: [] }]).code, 'bad_field');
  assert.equal(cleanForm({ fields: CONTACT }, 'https://club.example').form.thanks, DEFAULT_THANKS);

  assert.equal(looksLikeCard('my card is 4242 4242 4242 4242 thanks'), true);
  assert.equal(looksLikeCard('4111-1111-1111-1111'), true);
  assert.equal(looksLikeCard('call 404-555-0134 or +1 (678) 555 0199'), false);
  assert.equal(looksLikeCard('order 1234567812345670'), false);   // passes the check digit, but no card starts with 1

  assert.equal(cleanRedirect('/thanks', 'https://club.example'), '/thanks');
  assert.equal(cleanRedirect('https://www.club.example/t', 'https://club.example'), 'https://www.club.example/t');
  for (const bad of ['//evil.example/x', '/\\evil.example', 'https://evil.example/', 'http://club.example/t', 'javascript:alert(1)']) assert.equal(cleanRedirect(bad, 'https://club.example'), null, bad);

  assert.equal(pageOf('https://club.example/contact?email=a@b.example#x', null), 'club.example/contact');
  assert.equal(pageOf('', 'https://club.example/about'), 'club.example/about');
  assert.equal(pageOf('javascript:1', ''), null);

  assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(csvCell('-2+3'), '"\'-2+3"');
  assert.equal(csvCell('plain'), '"plain"');
  const csv = entriesCsv([{ name: 'a', label: 'A' }], [{ at: Date.UTC(2026, 11, 12, 15, 4), page: 'club.example/', data: { a: '1', old: 'x' } }]);
  assert.equal(csv, '﻿"Sent (UTC)","Page","A","old"\r\n"2026-12-12 15:04","club.example/","1","x"\r\n');

  const m = new Map(Object.entries({ name: ['Grace'], email: ['grace@visitor.example'], message: ['Hi'], stray: ['x'], news: ['on'] }));
  const e = checkEntry(CONTACT, m);
  assert.deepEqual(e.data, { name: 'Grace', email: 'grace@visitor.example', phone: '', topic: '', news: 'Yes', message: 'Hi' });
  assert.equal(e.replyTo, 'grace@visitor.example');
});

test('the switch: off, without its keys or without mail, forms take nothing and none can be made', { skip: d1Skip }, async () => {
  for (const extra of [{ FORMS: 'off' }, { FORMS: 'yes' }, { FORMS_TURNSTILE_SECRET: '' }, { FORMS_TURNSTILE_SITE_KEY: '' }, { NOTIFY: undefined }]) {
    const { env } = world(extra);
    assert.equal(formsOn(env), false, JSON.stringify(extra));
    assert.equal((await send(env, 'a'.repeat(20), ENTRY)).status, 404);
    const list = await dash(env, 'GET', '/cloud/forms?site=site-1');
    assert.equal(list.status, 200);
    assert.equal(list.json.on, false);
    const made = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { name: 'Contact', fields: CONTACT } });
    assert.equal(made.status, 404);
    assert.equal(made.json.code, 'off');
  }
});

test('the owner makes and changes a form; no other account sees it; a password field is refused', { skip: d1Skip }, async () => {
  const { env } = world();
  const form = await makeForm(env, { thanks: 'Thanks! We write back within a day.' });
  assert.match(form.id, /^[a-z0-9]{20}$/);
  assert.equal(form.action, `https://worker.example/f/${form.id}`);
  assert.equal(form.entries, 0);
  assert.deepEqual(form.fields.map(f => f.name), CONTACT.map(f => f.name));

  const list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.deepEqual(list.json.forms.map(f => f.id), [form.id]);
  assert.equal(list.json.keep_days, 90);
  assert.equal((await dash(env, 'GET', '/cloud/forms?site=site-1', null, 'bob')).status, 404);
  assert.equal((await dash(env, 'GET', '/cloud/forms?site=site-1', null, null)).status, 401);
  assert.equal((await dash(env, 'POST', '/cloud/forms', { site: 'site-2', form: { id: form.id, name: 'Mine', fields: CONTACT } }, 'bob')).json.code, 'no_such_form');

  const changed = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, name: 'Booking', fields: CONTACT.slice(0, 2), redirect: '/thanks' } });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.form.name, 'Booking');
  assert.equal(changed.json.form.redirect, '/thanks');

  const pw = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { name: 'Sign in', fields: [{ name: 'user', label: 'User', type: 'text' }, { name: 'pass', label: 'Password', type: 'password' }] } });
  assert.equal(pw.status, 400);
  assert.equal(pw.json.code, 'sensitive_field');
  assert.equal(pw.json.field, 'Password');
  assert.equal((await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { fields: CONTACT, redirect: 'https://evil.example/' } })).json.code, 'bad_redirect');

  const { env: env2 } = world({ FORMS_ORIGIN: 'https://forms.example/' });
  assert.equal((await makeForm(env2)).action.startsWith('https://forms.example/f/'), true);
});

test('a browser that sent no token gets the person check on the service\'s page, and nothing is kept', { skip: d1Skip }, async () => {
  const { env, db, sent } = world();
  const form = await makeForm(env);
  const { 'cf-turnstile-response': _t, ...noToken } = ENTRY;
  const r = await send(env, form.id, { ...noToken, name: 'Grace "<b>"' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Content-Type'), /text\/html/);
  assert.match(r.text, /data-sitekey="0xSITEKEY"/);
  assert.match(r.text, new RegExp(`data-cdata="${form.id}"`));
  assert.match(r.text, /data-action="kiln-form"/);
  assert.match(r.text, new RegExp(`action="/f/${form.id}"`));
  assert.match(r.text, /name="name" value="Grace &quot;&lt;b&gt;&quot;"/);
  assert.match(r.text, /name="_kiln_page" value="https:\/\/club.example\/contact\?token=abc"/);
  assert.doesNotMatch(r.text, /not kept/);   // a field the owner did not set is not carried on
  const nonce = /nonce="([a-f0-9]+)"/.exec(r.text)[1];
  assert.match(r.headers.get('Content-Security-Policy'), new RegExp(`script-src 'nonce-${nonce}' https://challenges.cloudflare.com`));
  assert.deepEqual(entries(db), []);
  assert.equal(sent.length, 0);
  const asJson = await send(env, form.id, noToken, { json: true });
  assert.equal(asJson.status, 400);
  assert.equal(asJson.json.code, 'check');
});

test('an entry with a good token is kept 90 days with the owner\'s fields only, emailed to the owner, and the browser goes to the thank-you page', { skip: d1Skip }, async () => {
  const { env, db, sent } = world();
  const form = await makeForm(env, { thanks: '<b>Thanks!</b>' });
  const r = await turnstile(() => send(env, form.id, ENTRY), { cdata: form.id });
  assert.equal(r.status, 303, r.text);
  assert.equal(r.headers.get('Location'), `https://worker.example/f/${form.id}/thanks`);
  const [row] = entries(db);
  assert.deepEqual(JSON.parse(row.data), { name: 'Grace', email: 'grace@visitor.example', phone: '404-555-0134', topic: 'Booking', news: 'Yes', message: 'Hello there\nTwo lines' });
  assert.equal(row.page, 'club.example/contact');
  assert.equal(row.expires_at - row.at, FORM_KEEP_DAYS * DAY);
  assert.equal(row.site_id, 'site-1');
  assert.equal(row.emailed, 1);
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.equal(mail.to, 'ada@example.com');
  assert.equal(mail.replyTo, 'grace@visitor.example');
  assert.deepEqual(mail.from, { email: 'hello@example.com', name: 'Kiln' });
  assert.equal(mail.subject, 'New entry: Contact on club.example');
  assert.match(mail.text, /^Someone sent the form "Contact" on club.example\.\n\nYour name: Grace\nEmail: grace@visitor.example\nPhone: 404-555-0134\nTopic: Booking\nSend me news: Yes\nMessage:\nHello there\nTwo lines\n\nSent .+ \(UTC\) from club.example\/contact\./);
  assert.match(mail.text, /To answer them, reply to this email\./);
  assert.match(mail.text, /https:\/\/app.example\//);
  assert.ok(mail.text.endsWith(POSTAL));
  assert.doesNotMatch(mail.text, /not kept|token=abc/);

  const thanks = await worker.fetch(new Request(`https://worker.example/f/${form.id}/thanks`), env);
  assert.equal(thanks.status, 200);
  const page = await thanks.text();
  assert.match(page, /&lt;b&gt;Thanks!&lt;\/b&gt;/);
  assert.match(page, /href="https:\/\/club.example">Back to club.example/);

  // From a script: JSON, open to any origin; with the owner's own page, a browser goes there.
  const j = await turnstile(() => send(env, form.id, ENTRY, { json: true, ip: '198.51.100.9' }), { cdata: form.id });
  assert.equal(j.status, 200);
  assert.deepEqual(j.json, { ok: true, message: '<b>Thanks!</b>' });
  assert.equal(j.headers.get('Access-Control-Allow-Origin'), '*');
  await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, name: 'Contact', fields: CONTACT, redirect: '/thanks' } });
  const away = await turnstile(() => send(env, form.id, ENTRY, { ip: '198.51.100.10' }), { cdata: form.id });
  assert.equal(away.headers.get('Location'), 'https://club.example/thanks');
  const pre = await worker.fetch(new Request(`https://worker.example/f/${form.id}`, { method: 'OPTIONS', headers: { Origin: 'https://club.example', 'Access-Control-Request-Method': 'POST' } }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), '*');
});

test('refused entries keep nothing and send nothing', { skip: d1Skip }, async () => {
  const { env, db, sent } = world();
  const form = await makeForm(env);
  const cases = [
    [{ ...ENTRY, 'cf-turnstile-response': 'bad' }, {}, 403, 'check'],
    [ENTRY, { hostname: 'club.example' }, 403, 'check'],            // solved on the customer's page, not on Kiln's
    [ENTRY, { action: 'prospects' }, 403, 'check'],
    [ENTRY, { cdata: 'b'.repeat(20) }, 403, 'check'],               // a token for another form
    [{ ...ENTRY, message: 'card 4242 4242 4242 4242 exp 12/29' }, {}, 400, 'card'],
    [{ ...ENTRY, message: '' }, {}, 400, 'required'],
    [{ ...ENTRY, email: 'not an address' }, {}, 400, 'bad_email'],
    [{ ...ENTRY, phone: 'call me' }, {}, 400, 'bad_phone'],
    [{ ...ENTRY, topic: 'Free money' }, {}, 400, 'bad_choice'],
  ];
  for (const [fields, said, status, code] of cases) {
    const r = await turnstile(() => send(env, form.id, fields, { json: true }), { cdata: form.id, ...said });
    assert.equal(r.status, status, `${code}: ${r.text}`);
    assert.equal(r.json.code, code);
  }
  const required = await turnstile(() => send(env, form.id, { ...ENTRY, message: '' }), { cdata: form.id });
  assert.match(required.text, /Please fill in &quot;Message&quot;\./);
  assert.equal((await send(env, form.id, null, { raw: `message=${'x'.repeat(MOST_BODY)}` })).status, 413);

  // The honeypot: answered like a sent entry; Turnstile is not even asked.
  const hp = await withFetch(async () => { throw new Error('asked'); }, () => send(env, form.id, { ...ENTRY, [HONEYPOT]: 'http://spam.example' }));
  assert.equal(hp.status, 303);
  assert.deepEqual(entries(db), []);
  assert.equal(sent.length, 0);

  // A form the owner switched off, and a site whose plan gives no access, take nothing.
  await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, name: 'Contact', fields: CONTACT, off: true } });
  assert.equal((await send(env, form.id, ENTRY, { json: true })).json.code, 'closed');
  await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, name: 'Contact', fields: CONTACT } });
  db.exec("UPDATE sites SET status = 'canceled', access_until = 1 WHERE id = 'site-1'");
  const closed = await send(env, form.id, ENTRY, { json: true });
  assert.equal(closed.status, 403);
  assert.equal(closed.json.code, 'closed');
  assert.equal((await send(env, 'z'.repeat(20), ENTRY, { json: true })).status, 404);
  assert.deepEqual(entries(db), []);
});

test('ten entries an hour from one connection to one site; past the service\'s email limit an entry is kept, not emailed', { skip: d1Skip }, async () => {
  const { env, db, sent } = world();
  const form = await makeForm(env);
  const T0 = Date.UTC(2026, 11, 12, 15, 0);
  await turnstile(async () => {
    for (let i = 0; i < SENDS_PER_HOUR; i++) assert.equal((await send(env, form.id, ENTRY, { json: true, now: T0 + i })).status, 200);
    const over = await send(env, form.id, ENTRY, { json: true, now: T0 + 60e3 });
    assert.equal(over.status, 429);
    assert.equal(over.json.code, 'too_often');
    assert.equal((await send(env, form.id, ENTRY, { json: true, now: T0 + 60e3, ip: '2001:db8:1:2::9' })).status, 200);
    assert.equal((await send(env, form.id, ENTRY, { json: true, now: T0 + 61 * 60e3 })).status, 200);   // the next hour
  }, { cdata: form.id });
  assert.equal(entries(db).length, SENDS_PER_HOUR + 2);
  assert.equal(sent.length, SENDS_PER_HOUR + 2);

  db.exec("INSERT INTO gates (key, n, until) VALUES ('fmail:all', 500, ?) ON CONFLICT(key) DO UPDATE SET n = 500, until = excluded.until", Date.now() + 3600e3);
  const kept = await turnstile(() => send(env, form.id, ENTRY, { json: true, ip: '192.0.2.44' }), { cdata: form.id });
  assert.equal(kept.status, 200);
  assert.equal(sent.length, SENDS_PER_HOUR + 2);
  assert.equal(entries(db).at(-1).emailed, 0);
});

test('the owner reads, downloads and deletes entries, also while the switch is off; nobody else can', { skip: d1Skip }, async () => {
  const { env, db } = world();
  const form = await makeForm(env);
  await turnstile(async () => {
    await send(env, form.id, { ...ENTRY, message: '=HYPERLINK("http://x","click")' }, { json: true, ip: '192.0.2.1' });
    await send(env, form.id, { ...ENTRY, name: 'Second' }, { json: true, ip: '192.0.2.2' });
    await send(env, form.id, { ...ENTRY, name: 'Third' }, { json: true, ip: '192.0.2.3' });
  }, { cdata: form.id });
  const off = { ...env, FORMS: 'off' };
  const page1 = await dash(off, 'GET', `/cloud/forms/entries?site=site-1&form=${form.id}&limit=2`);
  assert.equal(page1.status, 200, page1.text);
  assert.deepEqual(page1.json.entries.map(e => e.data.name), ['Third', 'Second']);
  assert.equal(page1.headers.get('Cache-Control'), 'no-store');
  const page2 = await dash(off, 'GET', `/cloud/forms/entries?site=site-1&form=${form.id}&limit=2&before=${page1.json.next_before}`);
  assert.deepEqual(page2.json.entries.map(e => e.data.name), ['Grace']);
  assert.equal(page2.json.next_before, null);

  const csv = await dash(off, 'GET', `/cloud/forms/entries.csv?site=site-1&form=${form.id}`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('Content-Type'), /text\/csv/);
  assert.equal(csv.headers.get('Content-Disposition'), 'attachment; filename="contact-entries.csv"');
  const lines = csv.text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], '"Sent (UTC)","Page","Your name","Email","Phone","Topic","Send me news","Message"');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /"'=HYPERLINK\(""http:\/\/x"",""click""\)"$/);

  for (const [token, site] of [['bob', 'site-1'], ['bob', 'site-2']]) {
    const r = await dash(env, 'GET', `/cloud/forms/entries?site=${site}&form=${form.id}`, null, token);
    assert.equal(r.status, 404);
    assert.equal((await dash(env, 'POST', '/cloud/forms/entries/delete', { site, form: form.id, all: true }, token)).status, 404);
  }

  const [first] = entries(db);
  const del = await dash(off, 'POST', '/cloud/forms/entries/delete', { site: 'site-1', form: form.id, ids: [first.id, 99999] });
  assert.deepEqual(del.json, { ok: true, removed: 1 });
  assert.equal((await dash(off, 'POST', '/cloud/forms/entries/delete', { site: 'site-1', form: form.id, ids: [] })).status, 400);
  assert.deepEqual((await dash(off, 'POST', '/cloud/forms/entries/delete', { site: 'site-1', form: form.id, all: true })).json, { ok: true, removed: 2 });
  assert.equal(entries(db).length, 0);

  await turnstile(() => send(env, form.id, ENTRY, { json: true, ip: '192.0.2.9' }), { cdata: form.id });
  const gone = await dash(off, 'POST', '/cloud/forms/remove', { site: 'site-1', form: form.id });
  assert.deepEqual(gone.json, { ok: true, removed: form.id, entries_removed: 1 });
  assert.equal(db.all('SELECT id FROM forms').length, 0);
});

test('the five-minute job removes entries past 90 days and the forms of a site no longer on Kiln; a database before 0040 answers 503', { skip: d1Skip }, async () => {
  const { env, db } = world();
  const form = await makeForm(env);
  const other = await dash(env, 'POST', '/cloud/forms', { site: 'site-2', form: { name: 'Shop', fields: CONTACT } }, 'bob');
  const T0 = Date.UTC(2026, 11, 12, 15, 0);
  db.exec("INSERT INTO form_entries (form_id, site_id, at, expires_at, data) VALUES (?, 'site-1', ?, ?, '{}')", form.id, T0 - 91 * DAY, T0 - DAY);
  db.exec("INSERT INTO form_entries (form_id, site_id, at, expires_at, data) VALUES (?, 'site-1', ?, ?, '{}')", form.id, T0 - 89 * DAY, T0 + DAY);
  db.exec("INSERT INTO form_entries (form_id, site_id, at, expires_at, data) VALUES (?, 'site-2', ?, ?, '{}')", other.json.form.id, T0, T0 + 90 * DAY);
  db.exec("DELETE FROM sites WHERE id = 'site-2'");
  assert.deepEqual(await pruneForms(env, { now: T0 }), { ran: true, removed: 2, forms_removed: 1 });
  assert.deepEqual(db.all('SELECT site_id FROM form_entries').map(r => r.site_id), ['site-1']);
  assert.deepEqual(db.all('SELECT id FROM forms').map(r => r.id), [form.id]);

  const before = world({ d1: { upTo: schemaFiles().findIndex(f => f.endsWith('0040_forms.sql')) } });
  assert.deepEqual(await pruneForms(before.env), { ran: false });
  const r = await send(before.env, 'a'.repeat(20), ENTRY, { json: true });
  assert.equal(r.status, 503);
  assert.equal((await dash(before.env, 'GET', '/cloud/forms?site=site-1')).json.not_ready, true);
});
