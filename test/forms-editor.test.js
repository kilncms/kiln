/**
 * Forms from the owner's editor (stage 3): the date field; the editor's route
 * (/editor/forms) for the site an owner session edits, whether Kiln keeps the
 * site's files or the owner signed in with GitHub, never an invited editor's,
 * 404 while FORMS is off, with the same limits as the dashboard; and the
 * hidden check frame (/f/<id>/check), which only the site's own addresses may
 * frame and which hands its token to the site's own origin only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { cleanFields, checkEntry, formHtml, isDate, formsEditor, FIELD_TYPES, MOST_FORMS, formsPublic } from '../worker/forms.js';

const SITE = 'https://club.example';
const KEPT = 'a'.repeat(64), GH = 'b'.repeat(64), EDITOR = 'c'.repeat(64);
const BOOKING = [
  { name: 'name', label: 'Name', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'date', label: 'Preferred date', type: 'date' },
];

function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { FORMS: 'on', FORMS_TURNSTILE_SECRET: 'fts', FORMS_TURNSTILE_SITE_KEY: '0xSITEKEY', NOTIFY: { send: async () => ({}) },
    CUSTOMER_MAIL_FROM: 'hello@example.com', CLOUD_DASHBOARD: 'https://app.example', ...extra });
  if (env.kiln_cloud) {
    addSite(env);   // site-1 of acct-1, ada/club, https://club.example
    env.kiln_cloud.exec('UPDATE sites SET kept = 1 WHERE id = ?', 'site-1');
    addAccount(env, { id: 'acct-2', github_login: 'bob', email: 'bob@example.com' });
    addSite(env, { id: 'site-2', account_id: 'acct-2', repo: 'bob/shop', origin: 'https://shop.example' });
  }
  const created = Date.now();
  kv.map.set(`osess:${KEPT}`, JSON.stringify({ v: 1, kept: true, account_id: 'acct-1', login: 'Ada', email: 'ada@example.com', repo: 'ada/club', rid: 31, origin: SITE, created }));
  kv.map.set(`osess:${GH}`, JSON.stringify({ v: 1, token: 'gho_bob', token_exp: null, refresh_token: null, login: 'bob', uid: 7, repo: 'bob/shop', rid: 41, origin: 'https://shop.example', created }));
  kv.map.set(`esess:${EDITOR}`, JSON.stringify({ role: 'editor', repo: 'ada/club', login: 'eve', exp: created + 86400e3 }));
  return { env, db: env.kiln_cloud };
}

async function editor(env, method, session, body, origin = SITE) {
  const res = await worker.fetch(new Request('https://worker.example/editor/forms', {
    method, headers: { Origin: origin, ...(session ? { 'X-Kiln-Session': session } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
}
const keptOwner = { sess: { v: 1, kept: true, account_id: 'acct-1', repo: 'ada/club', origin: SITE } };
/** GitHub's word on bob/shop for the signed-in person: may they push, or (status) a refusal of the question itself. */
const github = ({ push = true, status = 200 } = {}) => (url) => (url === 'https://api.github.com/repos/bob/shop'
  ? (status === 200 ? jsonRes({ id: 41, full_name: 'bob/shop', permissions: { push } }) : jsonRes({ message: 'Bad credentials' }, status)) : null);
async function session(env, id, origin = SITE) {
  const res = await worker.fetch(new Request('https://worker.example/auth/session', { headers: { Origin: origin, 'X-Kiln-Session': id } }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
}

test('the date field: a form may have one; an entry must send a real day; the HTML is a native date input', () => {
  assert.ok(FIELD_TYPES.includes('date'));
  assert.equal(cleanFields(BOOKING).ok, true);
  for (const v of ['2026-12-24', '2028-02-29']) assert.equal(isDate(v), true, v);
  for (const v of ['2026-02-30', '2027-02-29', '24/12/2026', 'tomorrow', '2026-1-5', '']) assert.equal(isDate(v), false, v);
  const vals = (date) => new Map([['name', ['Grace']], ['email', ['grace@visitor.example']], ['date', [date]]]);
  assert.equal(checkEntry(BOOKING, vals('2026-12-24')).ok, true);
  assert.equal(checkEntry(BOOKING, vals('')).ok, true, 'not required: may be left empty');
  const bad = checkEntry(BOOKING, vals('next Friday'));
  assert.deepEqual([bad.ok, bad.code, bad.label, bad.name], [false, 'bad_date', 'Preferred date', 'date']);
  const html = formHtml({ id: 'abcdefghij0123456789', fields: BOOKING, button: 'Ask <now>' }, 'https://forms.example/f/abcdefghij0123456789');
  assert.match(html, /<input type="date" id="kf-abcdef-date" name="date">/);
  assert.match(html, /<button type="submit">Ask &lt;now&gt;<\/button>/);
  assert.match(formHtml({ id: 'x', fields: BOOKING }, 'https://f/x'), /<button type="submit">Send<\/button>/);
});

test('the editor route: FORMS off answers 404 to the owner, and nothing is made', { skip: d1Skip }, async () => {
  for (const extra of [{ FORMS: 'off' }, { FORMS_TURNSTILE_SECRET: '' }]) {
    const { env, db } = world(extra);
    assert.equal((await editor(env, 'GET', KEPT)).status, 404);
    const r = await editor(env, 'POST', KEPT, { form: { name: 'Contact', fields: BOOKING } });
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'off');
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM forms').first()).n, 0);
  }
});

test('the editor route: only the owner; an invited editor or no session is refused', { skip: d1Skip }, async () => {
  const { env, db } = world();
  for (const s of [EDITOR, null]) {
    const r = await editor(env, 'POST', s, { form: { name: 'Contact', fields: BOOKING } });
    assert.equal(r.status, 403, String(s));
    assert.equal(r.json.code, 'owner_only');
  }
  assert.equal((await editor(env, 'GET', EDITOR)).json.code, 'owner_only');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM forms').first()).n, 0);
});

test('the editor route: a kept site’s owner makes, lists and changes a form on that site', { skip: d1Skip }, async () => {
  const { env, db } = world();
  const made = await editor(env, 'POST', KEPT, { form: { name: 'Booking', fields: BOOKING, thanks: 'See you soon.' } });
  assert.equal(made.status, 201);
  const id = made.json.form.id;
  assert.match(id, /^[a-z0-9]{20}$/);
  assert.equal(made.json.form.action, `https://worker.example/f/${id}`);
  assert.equal((await db.prepare('SELECT site_id FROM forms WHERE id = ?').bind(id).first()).site_id, 'site-1');
  const list = await editor(env, 'GET', KEPT);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.forms.map(f => [f.id, f.name, f.thanks, f.fields.length]), [[id, 'Booking', 'See you soon.', 3]]);
  assert.ok(list.json.types.includes('date'));
  const changed = await editor(env, 'POST', KEPT, { form: { id, name: 'Booking', fields: BOOKING.slice(0, 2), thanks: 'Thanks.' } });
  assert.equal(changed.status, 200);
  assert.equal(JSON.parse((await db.prepare('SELECT fields FROM forms WHERE id = ?').bind(id).first()).fields).length, 2);
  // A form of another site is not this owner's to change.
  db.exec("INSERT INTO forms (id, site_id, name, fields, thanks, notify_owner, off, created_at, updated_at) VALUES ('bobsformbobsform0000', 'site-2', 'Shop', '[]', 'x', 1, 0, 1, 1)");
  const other = await editor(env, 'POST', KEPT, { form: { id: 'bobsformbobsform0000', name: 'Mine', fields: BOOKING } });
  assert.equal(other.status, 404);
  assert.equal((await db.prepare("SELECT name FROM forms WHERE id = 'bobsformbobsform0000'").first()).name, 'Shop');
});

test('the editor route: a GitHub owner’s session reaches its own site’s row, by repository and address', { skip: d1Skip }, async () => {
  const { env, db } = world();
  const made = await withFetch(github({ push: true }), () => editor(env, 'POST', GH, { form: { name: 'Contact', fields: BOOKING } }, 'https://shop.example'));
  assert.equal(made.status, 201);
  assert.equal((await db.prepare('SELECT site_id FROM forms WHERE id = ?').bind(made.json.form.id).first()).site_id, 'site-2');
  // The same repository on record at another address is not this session's site.
  const r = await formsEditor(new Request('https://worker.example/editor/forms'), env, new URL('https://worker.example/editor/forms'),
    { sess: { v: 1, token: 'gho', repo: 'bob/shop', origin: 'https://elsewhere.example' } });
  assert.equal(r.status, 404);
});

test('the editor route: the same limits and refusals as the dashboard', { skip: d1Skip }, async () => {
  const { env, db } = world();
  const call = (body, owner = keptOwner, now = Date.now()) => formsEditor(new Request('https://worker.example/editor/forms', { method: 'POST', body: JSON.stringify(body) }), env, new URL('https://worker.example/editor/forms'), owner, { kept: true, now });
  const pw = await call({ form: { name: 'Sign in', fields: [{ name: 'pw', label: 'Password', type: 'text' }] } });
  assert.equal(pw.status, 400);
  assert.equal((await pw.json()).code, 'sensitive_field');
  assert.equal((await (await call({ form: { name: 'X', fields: [] } })).json()).code, 'no_fields');
  for (let i = 0; i < MOST_FORMS; i++) assert.equal((await call({ form: { name: `F${i}`, fields: BOOKING } })).status, 201);
  const full = await call({ form: { name: 'One more', fields: BOOKING } });
  assert.equal(full.status, 409);
  assert.equal((await full.json()).code, 'too_many_forms');
  // A site whose plan has ended takes no new form and no change.
  db.exec("UPDATE sites SET status = 'canceled', access_until = 1 WHERE id = 'site-1'");
  const ended = await call({ form: { name: 'Late', fields: BOOKING } });
  assert.equal(ended.status, 403);
  assert.equal((await ended.json()).code, 'no_plan');
  // A kept session whose account has no such kept site finds nothing.
  assert.equal((await call({ form: { name: 'X', fields: BOOKING } }, { sess: { ...keptOwner.sess, account_id: 'acct-2' } })).status, 404);
});

async function frame(env, id, o) {
  const res = await worker.fetch(new Request(`https://worker.example/f/${id}/check${o === undefined ? '' : `?o=${encodeURIComponent(o)}`}`), env);
  return { status: res.status, csp: res.headers.get('Content-Security-Policy') || '', xfo: res.headers.get('X-Frame-Options'), text: await res.text() };
}

test('the check frame: only the site’s own addresses may frame it, and its token goes to the site’s origin only', { skip: d1Skip }, async () => {
  const { env } = world();
  const id = (await editor(env, 'POST', KEPT, { form: { name: 'Booking', fields: BOOKING } })).json.form.id;
  for (const o of [SITE, 'https://www.club.example']) {
    const f = await frame(env, id, o);
    assert.equal(f.status, 200, o);
    assert.equal(f.xfo, null, 'no X-Frame-Options on the frame');
    assert.match(f.csp, /frame-ancestors https:\/\/club\.example https:\/\/www\.club\.example$/);
    assert.doesNotMatch(f.csp, /frame-ancestors[^;]*'none'/);
    assert.match(f.csp, /script-src 'nonce-[a-f0-9]{32}' https:\/\/challenges\.cloudflare\.com/);
    assert.ok(f.text.includes(`var T=${JSON.stringify(o)},F=${JSON.stringify(id)}`), 'the target is the page’s own origin');
    assert.match(f.text, /parent\.postMessage\(m,T\)/);
    assert.doesNotMatch(f.text, /postMessage\([^)]*["']\*["']/);
    assert.match(f.text, new RegExp(`data-action="kiln-form" data-cdata="${id}"`));
    assert.match(f.text, /data-sitekey="0xSITEKEY"/);
  }
  // Any other origin, plain http, a path, or none: a plain page nobody may frame, with no token in it.
  for (const o of ['https://evil.example', 'http://club.example', 'https://club.example/page', 'https://club.example.evil.example', '*', undefined]) {
    const f = await frame(env, id, o);
    assert.equal(f.status, 404, String(o));
    assert.equal(f.xfo, 'DENY');
    assert.match(f.csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(f.text, /challenges\.cloudflare|postMessage|data-sitekey/);
  }
  // Every other page of the service still says nobody may frame it.
  const thanks = await worker.fetch(new Request(`https://worker.example/f/${id}/thanks`), env);
  assert.equal(thanks.headers.get('X-Frame-Options'), 'DENY');
  assert.match(thanks.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  // FORMS off: the frame is not there either.
  assert.equal((await formsPublic(new Request(`https://worker.example/f/${id}/check?o=${encodeURIComponent(SITE)}`), { ...env, FORMS: 'off' })).status, 404);
});

test('an entry refused for one field names that field, so the form script can show the words next to it', { skip: d1Skip }, async () => {
  const { env } = world();
  const id = (await editor(env, 'POST', KEPT, { form: { name: 'Booking', fields: BOOKING } })).json.form.id;
  const res = await worker.fetch(new Request(`https://worker.example/f/${id}`, { method: 'POST', headers: { Origin: SITE, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name: 'Grace', email: 'grace@visitor.example', date: 'soon', 'cf-turnstile-response': 'tok' }) }), env);
  assert.equal(res.status, 400);
  const j = await res.json();
  assert.deepEqual([j.code, j.field, j.name], ['bad_date', 'Preferred date', 'date']);
  assert.equal(j.error, '"Preferred date" needs a date.');
});

test('finding 1: a person taken off the repository cannot read or change its forms with a session from before', { skip: d1Skip }, async () => {
  const { env, db } = world();
  const made = await withFetch(github({ push: true }), () => editor(env, 'POST', GH, { form: { name: 'Contact', fields: BOOKING } }, 'https://shop.example'));
  const id = made.json.form.id;
  await withFetch(github({ push: false }), async (calls) => {
    const read = await editor(env, 'GET', GH, null, 'https://shop.example');
    assert.deepEqual([read.status, read.json.error, read.json.forms], [403, 'forbidden', undefined]);
    const write = await editor(env, 'POST', GH, { form: { id, name: 'Contact', fields: BOOKING, off: true, notify_owner: false, thanks: 'Gone.' } }, 'https://shop.example');
    assert.equal(write.status, 403);
    const checked = await editor(env, 'POST', GH, { form: { id, name: 'Contact', fields: BOOKING }, check: true }, 'https://shop.example');
    assert.equal(checked.status, 403);
    assert.equal(calls.filter(c => c.url === 'https://api.github.com/repos/bob/shop').length, 3, 'GitHub is asked each time');
  });
  const f = await db.prepare('SELECT off, notify_owner, thanks FROM forms WHERE id = ?').bind(id).first();
  assert.deepEqual([f.off, f.notify_owner, f.thanks === 'Gone.'], [0, 1, false]);
  // While FORMS is off GitHub is not asked at all: the route is not there.
  await withFetch(github({ push: true }), async (calls) => {
    assert.equal((await editor({ ...env, FORMS: 'off' }, 'GET', GH, null, 'https://shop.example')).status, 404);
    assert.equal(calls.length, 0);
  });
});

test('finding 3: /auth/session says forms are on only when they are, for this session’s site; off, the answer is as it always was', { skip: d1Skip }, async () => {
  const on = world();
  assert.equal((await session(on.env, KEPT)).json.forms, true);
  assert.equal((await session(on.env, GH, 'https://shop.example')).json.forms, true);
  for (const extra of [{ FORMS: 'off' }, { FORMS_TURNSTILE_SECRET: '' }]) {
    const { env } = world(extra);
    for (const [id, origin] of [[KEPT, SITE], [GH, 'https://shop.example']]) {
      const s = await session(env, id, origin);
      assert.equal(s.status, 200);
      assert.equal('forms' in s.json, false, 'no word about forms at all');
    }
  }
  // A site that is not on Kiln Cloud has no forms, whatever the switch says.
  on.db.exec("UPDATE sites SET repo = 'bob/moved' WHERE id = 'site-2'");
  assert.equal('forms' in (await session(on.env, GH, 'https://shop.example')).json, false);
});
