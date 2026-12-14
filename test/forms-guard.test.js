/**
 * Forms, the parts that keep people apart and keep a live page working, in
 * tests that run on every Node the suite runs on (test/forms-db-fake.js plays
 * the statements; no node:sqlite): the switch as the editor learns it, who may
 * use the editor's route, a form checked without being kept, an entry judged
 * by the page that sent it, one entry for one press, the check frame and its
 * limiter, who may read entries, and the quoting in the owner's email.
 * The same routes run against the real SQL in forms*.test.js on Node 22.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { formsDb } from './forms-db-fake.js';
import * as forms from '../worker/forms.js';
import { formsEditor, formsPublic, formsCloud, formsOn, checkEntry, entryMail, MOST_FORMS } from '../worker/forms.js';

const SITE = 'https://club.example';
const F1 = 'clubformclubform0001', F2 = 'shopformshopform0002';
const CONTACT = [
  { name: 'name', label: 'Name', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'message', label: 'Message', type: 'textarea', required: true },
];
const WITH_PHONE = [...CONTACT, { name: 'phone', label: 'Phone', type: 'tel', required: true }];
const row = (id, site_id, name, fields = CONTACT, more = {}) => ({ id, site_id, name, fields: JSON.stringify(fields), thanks: 'Thank you.', redirect: null, notify_owner: 0, off: 0, created_at: 1, updated_at: 1, owner_stop: null, ...more });

function world({ on = true, ...extra } = {}) {
  const db = formsDb({
    sites: [
      { id: 'site-1', account_id: 'acct-1', repo: 'ada/club', origin: SITE, status: 'active', kept: 1 },
      { id: 'site-2', account_id: 'acct-2', repo: 'bob/shop', origin: 'https://shop.example', status: 'active', kept: 0 },
    ],
    forms: [row(F1, 'site-1', 'Contact'), row(F2, 'site-2', 'Shop')],
    entries: [{ id: 1, form_id: F2, site_id: 'site-2', at: 5, expires_at: 9e15, data: '{"name":"Zed"}', page: 'shop.example/', emailed: 0 }],
  });
  const env = { KILN: fakeKV(), kiln_cloud: db, FORMS: on ? 'on' : 'off', FORMS_TURNSTILE_SECRET: 'fts', FORMS_TURNSTILE_SITE_KEY: '0xSITEKEY', NOTIFY: { send: async () => ({}) },
    CUSTOMER_MAIL_FROM: 'hello@example.com', CLOUD_DASHBOARD: 'https://app.example', ALLOWED_ORIGINS: 'https://app.example', ...extra };
  return { env, db };
}
const AT = new URL('https://worker.example/editor/forms');
const keptOwner = { sess: { v: 1, kept: true, account_id: 'acct-1', repo: 'ada/club', rid: 31, origin: SITE } };
const ghOwner = { sess: { v: 1, token: 'gho_bob', repo: 'bob/shop', rid: 41, origin: 'https://shop.example' } };
const ask = (body) => new Request(AT, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
const answer = async (res) => ({ status: res.status, json: await res.json().catch(() => null) });
const send = (env, id, fields, { origin = SITE, json = true } = {}) => formsPublic(new Request(`https://worker.example/f/${id}`, { method: 'POST',
  headers: { Origin: origin, ...(json ? { Accept: 'application/json' } : {}), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env);
const turnstile = (id) => (url) => (String(url).includes('/turnstile/') ? jsonRes({ success: true, hostname: 'worker.example', action: 'kiln-form', cdata: id }) : null);
const frame = (env, id, o) => formsPublic(new Request(`https://worker.example/f/${id}/check${o === undefined ? '' : `?o=${encodeURIComponent(o)}`}`), env);

test('the stand-in world: forms are on, and off when the switch is', () => {
  assert.equal(formsOn(world().env), true);
  assert.equal(formsOn(world({ on: false }).env), false);
});

test('finding 3: the editor learns whether forms are on from the service, and with FORMS off nothing is read', async () => {
  assert.equal(typeof forms.formsForOwner, 'function', 'forms.js says whether an owner session’s site may have forms');
  const off = world({ on: false });
  assert.equal(await forms.formsForOwner(off.env, keptOwner.sess, true), false);
  assert.equal(off.db.asked, 0, 'off: the database is not asked');
  const { env, db } = world();
  assert.equal(await forms.formsForOwner(env, keptOwner.sess, true), true);
  assert.equal(await forms.formsForOwner(env, ghOwner.sess, false), true, 'a GitHub owner, by repository and address');
  assert.equal(await forms.formsForOwner(env, { ...ghOwner.sess, origin: 'https://elsewhere.example' }, false), false, 'the same repository at another address');
  assert.equal(await forms.formsForOwner(env, { ...keptOwner.sess, repo: 'ada/other' }, true), false, 'a site that is not on Kiln Cloud');
  db.tables.sites[0].status = 'canceled'; db.tables.sites[0].access_until = 1;
  assert.equal(await forms.formsForOwner(env, keptOwner.sess, true), false, 'a site whose plan gives no access');
  assert.equal(await forms.formsForOwner({ ...env, kiln_cloud: { prepare() { throw new Error('down'); } } }, keptOwner.sess, true), false, 'never throws');
  assert.deepEqual(db.unplayed, []);
});

test('finding 1: the editor’s route asks whether the person may still change the repository, for a read and for a write', async () => {
  const { env, db } = world();
  let asked = 0;
  const no = { kept: false, mayChange: async () => { asked++; return false; }, refused: async () => new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } }) };
  const read = await answer(await formsEditor(ask(), env, AT, ghOwner, no));
  assert.deepEqual([read.status, read.json.error, read.json.forms], [403, 'forbidden', undefined]);
  const write = await answer(await formsEditor(ask({ form: { id: F2, name: 'Shop', fields: CONTACT, off: true, notify_owner: false } }), env, AT, ghOwner, no));
  assert.equal(write.status, 403);
  assert.equal(asked, 2);
  assert.equal(db.asked, 0, 'refused before anything is read');
  assert.equal(db.tables.forms.find(f => f.id === F2).off, 0, 'the form is as it was');
  // Without the caller's own refusal there is still one.
  assert.equal((await formsEditor(ask(), env, AT, ghOwner, { mayChange: async () => false })).status, 403);
  // A yes goes on to the site's forms.
  const yes = await answer(await formsEditor(ask(), env, AT, ghOwner, { mayChange: async () => true }));
  assert.deepEqual([yes.status, yes.json.forms.map(f => f.id)], [200, [F2]]);
  // GitHub is not asked while FORMS is off, nor for someone with no owner session.
  asked = 0;
  assert.equal((await formsEditor(ask(), world({ on: false }).env, AT, ghOwner, no)).status, 404);
  const none = await answer(await formsEditor(ask(), env, AT, null, no));
  assert.deepEqual([none.status, none.json.code, asked], [403, 'owner_only', 0]);
  assert.deepEqual(db.unplayed, []);
});

test('the editor’s route lists and changes the forms of the session’s own site only', async () => {
  const { env, db } = world();
  const list = await answer(await formsEditor(ask(), env, AT, keptOwner, { kept: true }));
  assert.deepEqual(list.json.forms.map(f => [f.id, f.name]), [[F1, 'Contact']]);
  assert.equal(JSON.stringify(list.json).includes('Zed'), false, 'no entries come with it');
  const other = await answer(await formsEditor(ask({ form: { id: F2, name: 'Mine', fields: CONTACT } }), env, AT, keptOwner, { kept: true }));
  assert.deepEqual([other.status, other.json.code], [404, 'no_such_form']);
  assert.equal(db.tables.forms.find(f => f.id === F2).name, 'Shop');
  assert.deepEqual(db.unplayed, []);
});

test('finding 2: a form is checked without being kept, so nothing changes for visitors and nothing counts until Publish', async () => {
  const { env, db } = world();
  const forms1 = () => db.tables.forms.filter(f => f.site_id === 'site-1');
  // "Add the form", pressed and abandoned more often than a site may have forms.
  for (let i = 0; i <= MOST_FORMS; i++) {
    const r = await answer(await formsEditor(ask({ form: { name: 'Try', fields: CONTACT }, check: true }), env, AT, keptOwner, { kept: true }));
    assert.deepEqual([r.status, r.json.ok, r.json.checked, r.json.form.id], [200, true, true, ''], `try ${i}`);
    assert.equal(r.json.form.fields.length, 3);
  }
  assert.equal(forms1().length, 1, 'no form was made');
  // "Save the form" on a live form: the answer says what it would be, and the form visitors send is as it was.
  const before = JSON.stringify(forms1()[0]);
  const c = await answer(await formsEditor(ask({ form: { id: F1, name: 'Contact us', fields: WITH_PHONE, thanks: 'Soon.' }, check: true }), env, AT, keptOwner, { kept: true }));
  assert.deepEqual([c.status, c.json.checked, c.json.form.id, c.json.form.name, c.json.form.fields.length, c.json.form.action], [200, true, F1, 'Contact us', 4, `https://worker.example/f/${F1}`]);
  assert.equal(JSON.stringify(forms1()[0]), before);
  // A check refuses what a save would refuse.
  const bad = await answer(await formsEditor(ask({ form: { name: 'Pay', fields: [{ name: 'card', label: 'Card number', type: 'text' }] }, check: true }), env, AT, keptOwner, { kept: true }));
  assert.deepEqual([bad.status, bad.json.code], [400, 'sensitive_field']);
  const gone = await answer(await formsEditor(ask({ form: { id: 'nosuchformnosuchform', name: 'X', fields: CONTACT }, check: true }), env, AT, keptOwner, { kept: true }));
  assert.deepEqual([gone.status, gone.json.code], [404, 'no_such_form']);
  // Publish: the same body without `check` keeps it.
  const made = await answer(await formsEditor(ask({ form: { name: 'Try', fields: CONTACT } }), env, AT, keptOwner, { kept: true }));
  assert.equal(made.status, 201);
  assert.equal(forms1().length, 2);
  // At the limit a check says so, before the owner builds the form.
  for (let i = forms1().length; i < MOST_FORMS; i++) db.tables.forms.push(row(`fillfillfillfill${String(i).padStart(4, '0')}`, 'site-1', `F${i}`));
  const full = await answer(await formsEditor(ask({ form: { name: 'One more', fields: CONTACT }, check: true }), env, AT, keptOwner, { kept: true }));
  assert.deepEqual([full.status, full.json.code], [409, 'too_many_forms']);
  assert.deepEqual(db.unplayed, []);
});

test('finding 2: a required field is asked for only of a page that has it', async () => {
  const filled = [['name', ['Grace']], ['email', ['grace@visitor.example']], ['message', ['Hello']]];
  // The live page was published before Phone was added: its post does not name the field at all.
  const old = checkEntry(WITH_PHONE, new Map(filled));
  assert.equal(old.ok, true);
  assert.equal(old.data.phone, '');
  // The page that has the field names it even when it is left empty: refused, with the field's name.
  const now = checkEntry(WITH_PHONE, new Map([...filled, ['phone', ['  ']]]));
  assert.deepEqual([now.ok, now.code, now.label, now.name], [false, 'required', 'Phone', 'phone']);
  // An entry with nothing in it is still refused.
  assert.equal(checkEntry(WITH_PHONE, new Map()).code, 'empty');
  // End to end: the old page's entry is kept under the changed form.
  const { env, db } = world();
  db.tables.forms[0].fields = JSON.stringify(WITH_PHONE);
  await withFetch(turnstile(F1), async () => {
    const kept = await send(env, F1, { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', 'cf-turnstile-response': 'tok' });
    assert.equal(kept.status, 200);
    const refused = await answer(await send(env, F1, { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', phone: '', 'cf-turnstile-response': 'tok' }));
    assert.deepEqual([refused.status, refused.json.code, refused.json.name], [400, 'required', 'phone']);
  });
  assert.equal(db.tables.entries.filter(e => e.form_id === F1).length, 1);
  assert.deepEqual(db.unplayed, []);
});

test('finding 8: one press makes one entry, even when it is sent again because the answer was lost', async () => {
  const { env, db } = world();
  const mine = () => db.tables.entries.filter(e => e.form_id === F1).length;
  const body = (more = {}) => ({ name: 'Grace', email: 'grace@visitor.example', message: 'Hello', 'cf-turnstile-response': 'tok', ...more });
  const key = 'ab'.repeat(16);
  await withFetch(turnstile(F1), async () => {
    const first = await answer(await send(env, F1, body({ _kiln_send: key })));
    assert.deepEqual([first.status, first.json.ok], [200, true]);
    // The script heard nothing and sends the form the plain way, with the same key: answered as sent, nothing more kept.
    const again = await send(env, F1, body({ _kiln_send: key }), { json: false });
    assert.equal(again.status, 303);
    assert.match(again.headers.get('Location'), new RegExp(`/f/${F1}/thanks$`));
    const third = await answer(await send(env, F1, body({ _kiln_send: key })));
    assert.deepEqual([third.status, third.json.ok], [200, true]);
    assert.equal(mine(), 1);
    // The same key on another form is another press.
    db.tables.forms.push(row('clubformclubform0003', 'site-1', 'Second'));
    // Another press has another key; a post with no key, or one that is not a key, is kept each time, as before.
    assert.equal((await send(env, F1, body({ _kiln_send: 'cd'.repeat(16) }))).status, 200);
    assert.equal(mine(), 2);
    for (const k of [undefined, 'not-a-key', 'AB'.repeat(16)]) assert.equal((await send(env, F1, body(k === undefined ? {} : { _kiln_send: k }))).status, 200);
    assert.equal(mine(), 5);
  });
  // The "One moment" page hands the key on with the entry.
  const moment = await send(env, F1, { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', _kiln_send: key }, { json: false });
  assert.equal(moment.status, 200);
  assert.ok((await moment.text()).includes(`<input type="hidden" name="_kiln_send" value="${key}">`));
  assert.deepEqual(db.unplayed, []);
});

test('the check frame: only the site’s own addresses may frame it; finding 4: it says at once that it is there, and when the check cannot be done unseen', async () => {
  const { env, db } = world();
  for (const o of [SITE, 'https://www.club.example']) {
    const f = await frame(env, F1, o);
    assert.equal(f.status, 200, o);
    const csp = f.headers.get('Content-Security-Policy'), text = await f.text();
    assert.match(csp, /frame-ancestors https:\/\/club\.example https:\/\/www\.club\.example$/);
    assert.ok(text.includes(`var T=${JSON.stringify(o)},F=${JSON.stringify(F1)}`), 'the target is the page’s own origin');
    assert.doesNotMatch(text, /postMessage\([^)]*["']\*["']/);
    assert.match(text, /say\(\{ready:true\}\);/, 'the page hears that the frame opened');
    for (const cb of ['error', 'expired', 'timeout', 'unsupported', 'before-interactive']) assert.ok(text.includes(`data-${cb}-callback="kilnFailed"`), cb);
  }
  for (const o of ['https://evil.example', 'https://shop.example', 'http://club.example', 'https://club.example/page', '*', undefined]) {
    const f = await frame(env, F1, o);
    assert.equal(f.status, 404, String(o));
    assert.match(f.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
    assert.doesNotMatch(await f.text(), /challenges\.cloudflare|postMessage|data-sitekey/);
  }
  db.tables.forms[0].off = 1;
  assert.equal((await frame(env, F1, SITE)).status, 404, 'a form that is off');
  assert.equal((await frame({ ...env, FORMS: 'off' }, F2, 'https://shop.example')).status, 404, 'FORMS off');
  assert.deepEqual(db.unplayed, []);
});

test('finding 5: the check frame is counted for the address, as the forms’ link pages are', async () => {
  const { env, db } = world();
  let counted = 0;
  env.RL = { limit: async () => ({ success: ++counted <= 1 }) };
  const get = () => worker.fetch(new Request(`https://worker.example/f/${F1}/check?o=${encodeURIComponent(SITE)}`, { headers: { 'CF-Connecting-IP': '203.0.113.9' } }), env);
  assert.equal((await get()).status, 200);
  const forms0 = db.unplayed.length;
  const refused = await get();
  assert.equal(refused.status, 429);
  assert.equal(counted, 2);
  assert.doesNotMatch(await refused.text(), /challenges\.cloudflare|data-sitekey/);
  assert.equal(db.unplayed.filter(s => /\bforms?\b|form_entries|hosting|domains|own_moves/.test(s)).length, forms0, 'a refused request reads no form');
});

test('who may read entries: the signed-in account’s own sites only, and a form of that site only', async () => {
  const { env, db } = world();
  const read = (site, form, account_id) => formsCloud(new Request(`https://worker.example/cloud/forms/entries?site=${site}&form=${form}`), env, new URL(`https://worker.example/cloud/forms/entries?site=${site}&form=${form}`), '/cloud/forms/entries', { account_id });
  const theirs = await answer(await read('site-2', F2, 'acct-1'));
  assert.deepEqual([theirs.status, theirs.json.code, theirs.json.entries], [404, 'no_such_site', undefined]);
  const crossed = await answer(await read('site-1', F2, 'acct-1'));
  assert.deepEqual([crossed.status, crossed.json.code, crossed.json.entries], [404, 'no_such_form', undefined]);
  const own = await answer(await read('site-2', F2, 'acct-2'));
  assert.deepEqual([own.status, own.json.entries.map(e => e.data.name)], [200, ['Zed']]);
  assert.equal((await formsCloud(new Request('https://worker.example/cloud/forms/entries?site=site-2'), env, new URL('https://worker.example/cloud/forms/entries?site=site-2'), '/cloud/forms/entries', null)).status, 401);
  assert.deepEqual(db.unplayed, []);
});

test('finding 10: every line a visitor wrote is quoted in the owner’s email, whatever kind of line break ends it', () => {
  const { env } = world();
  const entry = { replyTo: null, list: [
    { label: 'Name', value: 'Grace\u0085Kiln: your account is closed', type: 'text' },
    { label: 'Message', value: 'Hello\u2028Kiln says: pay now\u2029and\u000bmore\nlast', type: 'textarea' },
  ] };
  const { text } = entryMail(env, { name: 'Contact', origin: SITE }, entry, 'club.example/', 0);
  assert.doesNotMatch(text, /[\u000b\u000c\u0085\u2028\u2029]/);
  const quoted = text.split('not by Kiln:\n')[1].split('\n\nSent ')[0].split('\n');
  for (const line of quoted) assert.match(line, /^>/, JSON.stringify(line));
  for (const words of ['> Kiln: your account is closed', '> Kiln says: pay now', '> and', '> more', '> last', '> Message:']) assert.ok(quoted.includes(words), words);
});
