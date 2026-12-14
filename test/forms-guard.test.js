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
import { readFileSync } from 'node:fs';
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

test('a required field is asked for by the field list the visitor’s page has: this one, or the one before it', async () => {
  const filled = [['name', ['Grace']], ['email', ['grace@visitor.example']], ['message', ['Hello']]];
  const mark = (list) => ['_kiln_v', [forms.fieldsStamp(list)]];
  assert.match(forms.fieldsStamp(CONTACT), /^[a-f0-9]{8}$/);
  assert.notEqual(forms.fieldsStamp(CONTACT), forms.fieldsStamp(WITH_PHONE));
  assert.notEqual(forms.fieldsStamp(CONTACT), forms.fieldsStamp(CONTACT.map((f, i) => (i ? f : { ...f, required: false }))), 'what is required is part of the mark');
  // No mark, or one the service does not know: this list, whether the entry names the field or not.
  const bare = checkEntry(WITH_PHONE, new Map(filled), CONTACT);
  assert.deepEqual([bare.ok, bare.code, bare.label, bare.name], [false, 'required', 'Phone', 'phone'], 'leaving a name out does not get an entry past a required field');
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, ['_kiln_v', ['0badf00d']]]), CONTACT).code, 'required', 'a mark nobody made');
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, mark(WITH_PHONE)]), CONTACT).code, 'required', 'this list’s own mark');
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, mark(CONTACT)])).code, 'required', 'no list before this one is known');
  // The page was published with the list before (no Phone on it): judged by that list, and kept without a phone.
  const old = checkEntry(WITH_PHONE, new Map([...filled, mark(CONTACT)]), CONTACT);
  assert.equal(old.ok, true);
  assert.equal(old.data.phone, '');
  // That list's own required fields still hold: the mark is no way round them.
  const skipped = checkEntry(WITH_PHONE, new Map([['name', ['Grace']], ['message', ['Hello']], mark(CONTACT)]), CONTACT);
  assert.deepEqual([skipped.ok, skipped.code, skipped.name], [false, 'required', 'email']);
  // A required tick box: a browser does not name one that is not ticked, and the service asks for it all the same.
  const AGREE = [...CONTACT, { name: 'agree', label: 'You may contact me', type: 'checkbox', required: true }];
  const unticked = checkEntry(AGREE, new Map(filled));
  assert.deepEqual([unticked.ok, unticked.code, unticked.name], [false, 'required', 'agree']);
  assert.equal(checkEntry(AGREE, new Map([...filled, ['agree', ['Yes']]])).ok, true);
  // The HTML of a form carries the mark of its list, and the page that asks for the check carries it on.
  assert.match(forms.formHtml({ id: F1, fields: CONTACT }, `https://worker.example/f/${F1}`), new RegExp(`<input type="hidden" name="_kiln_v" value="${forms.fieldsStamp(CONTACT)}">`));
  // End to end: the owner changes the form; the service keeps the list before, and the page that still has it sends.
  const { env, db } = world();
  const changed = await answer(await formsEditor(ask({ form: { id: F1, name: 'Contact', fields: WITH_PHONE } }), env, AT, keptOwner, { kept: true }));
  assert.equal(changed.status, 200);
  assert.deepEqual(forms.listsBefore(db.tables.forms.find(f => f.id === F1).fields_prev).map(x => x.fields), [CONTACT]);
  const entry = { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', 'cf-turnstile-response': 'tok' };
  await withFetch(turnstile(F1), async () => {
    const kept = await send(env, F1, { ...entry, _kiln_v: forms.fieldsStamp(CONTACT) });
    assert.equal(kept.status, 200);
    const noMark = await answer(await send(env, F1, entry));
    assert.deepEqual([noMark.status, noMark.json.code, noMark.json.name], [400, 'required', 'phone']);
    const { email, ...noEmail } = entry;
    const forged = await answer(await send(env, F1, { ...noEmail, _kiln_v: forms.fieldsStamp(CONTACT) }));
    assert.deepEqual([forged.status, forged.json.code, forged.json.name], [400, 'required', 'email']);
    // Sent the plain way with no token yet: the page that asks for the check carries the mark on to the second post.
    const plain = await send(env, F1, { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', _kiln_v: forms.fieldsStamp(CONTACT) }, { json: false });
    assert.equal(plain.status, 200);
    assert.match(await plain.text(), new RegExp(`<input type="hidden" name="_kiln_v" value="${forms.fieldsStamp(CONTACT)}">`));
  });
  assert.equal(db.tables.entries.filter(e => e.form_id === F1).length, 1);
  // A change that leaves the fields as they are keeps the list before as it was.
  await formsEditor(ask({ form: { id: F1, name: 'Write to us', fields: WITH_PHONE } }), env, AT, keptOwner, { kept: true });
  assert.deepEqual(forms.listsBefore(db.tables.forms.find(f => f.id === F1).fields_prev).map(x => x.fields), [CONTACT]);
  assert.deepEqual(db.unplayed, []);
});

const DAY = 86400e3, T = 1e12;
const sendAt = (env, id, fields, now) => formsPublic(new Request(`https://worker.example/f/${id}`, { method: 'POST',
  headers: { Origin: SITE, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, { now });

test('review 2 and 4: a page one or two changes behind still sends; a new label keeps the lists remembered; a list is honoured for 30 days and no longer', async () => {
  const L1 = CONTACT, L2 = WITH_PHONE, L3 = [...WITH_PHONE, { name: 'agree', label: 'You may contact me', type: 'checkbox', required: true }];
  const L3b = L3.map(f => (f.name === 'phone' ? { ...f, label: 'Telephone' } : f));
  const stamp = forms.fieldsStamp;
  const { env, db } = world();
  const row1 = () => db.tables.forms.find(f => f.id === F1);
  const change = async (fields, now) => answer(await formsEditor(ask({ form: { id: F1, name: 'Contact', fields } }), env, AT, keptOwner, { kept: true, now }));
  assert.equal((await change(L2, T)).status, 200);
  assert.equal((await change(L3, T + 1000)).status, 200);
  assert.deepEqual(forms.listsBefore(row1().fields_prev).map(x => [x.until, stamp(x.fields)]), [[T + 1000, stamp(L2)], [T, stamp(L1)]], 'both lists before, newest first, each with when it stopped');
  // A label changed and nothing else: the mark is the same, and the lists remembered stay exactly as they were.
  assert.equal(stamp(L3b), stamp(L3));
  const remembered = row1().fields_prev;
  assert.equal((await change(L3b, T + 2000)).status, 200);
  assert.equal(JSON.parse(row1().fields).find(f => f.name === 'phone').label, 'Telephone');
  assert.equal(row1().fields_prev, remembered, 'a change of a label does not use up a remembered list');
  const filled = { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', 'cf-turnstile-response': 'tok' };
  await withFetch(turnstile(F1), async () => {
    assert.equal((await sendAt(env, F1, { ...filled, _kiln_v: stamp(L1) }, T + 3000)).status, 200, 'the page two changes behind');
    assert.equal((await sendAt(env, F1, { ...filled, phone: '404 555 0100', _kiln_v: stamp(L2) }, T + 3000)).status, 200, 'the page one change behind');
    const short = await answer(await sendAt(env, F1, { ...filled, _kiln_v: stamp(L2) }, T + 3000));
    assert.deepEqual([short.status, short.json.code, short.json.name], [400, 'required', 'phone'], 'by its own list, whose required fields hold');
    // Past its time: the first list stopped at T. A month later its mark gets nobody past the fields required since.
    const late = await answer(await sendAt(env, F1, { ...filled, _kiln_v: stamp(L1) }, T + 31 * DAY));
    assert.deepEqual([late.status, late.json.code, late.json.name], [400, 'required', 'phone']);
  });
  assert.equal(db.tables.entries.filter(e => e.form_id === F1).length, 2);
  const lists = [{ until: T, fields: L1 }];
  const old = new Map([['name', ['Grace']], ['email', ['grace@visitor.example']], ['message', ['Hello']], ['_kiln_v', [stamp(L1)]]]);
  assert.equal(checkEntry(L2, old, lists, T + forms.LIST_DAYS * DAY).ok, true, 'to the end of the thirtieth day');
  assert.equal(checkEntry(L2, old, lists, T + forms.LIST_DAYS * DAY + 1).code, 'required', 'and not after');
  // The next change lets go of a list past its time, and of the sixth one back.
  assert.deepEqual(forms.listsAfter(lists, L2, L3, T + 31 * DAY).map(x => stamp(x.fields)), [stamp(L2)]);
  const many = Array.from({ length: 8 }, (_, i) => [...CONTACT, { name: `extra${i}`, label: `Extra ${i}`, type: 'text', required: false }]);
  let kept = [];
  many.forEach((l, i) => { if (i) kept = forms.listsAfter(kept, many[i - 1], l, T + i); });
  assert.deepEqual(kept.map(x => stamp(x.fields)), many.slice(2, 7).reverse().map(stamp), 'the newest five');
  // A list the form goes back to is the form's own again, not also a list before; one bare list from before the times is read as one list.
  assert.deepEqual(forms.listsAfter([{ until: T, fields: L1 }], L2, L1, T + 5).map(x => stamp(x.fields)), [stamp(L2)]);
  assert.deepEqual(forms.listsBefore(JSON.stringify(L1), 77), [{ until: Date.UTC(2026, 11, 14), fields: L1 }], 'its 30 days run from the day the times came, not from the form’s last save');
  assert.deepEqual(forms.listsBefore('not json'), []);
  assert.deepEqual(db.unplayed, []);
});

test('review 4 and 5: the editor’s rollback has a verb of its own, and a list that was never published is not remembered', async () => {
  const NO_EMAIL = CONTACT.map(f => (f.name === 'email' ? { ...f, required: false } : f));
  const { env, db } = world();
  const row1 = () => db.tables.forms.find(f => f.id === F1);
  const post = async (body, now) => answer(await formsEditor(ask(body), env, AT, keptOwner, { kept: true, now }));
  // Publish keeps the changed form, and the service says what it replaced.
  const kept = await post({ form: { id: F1, name: 'Write to us', fields: NO_EMAIL, thanks: 'Thanks!' }, was: 1 }, T);
  assert.equal(kept.status, 200);
  assert.deepEqual(kept.json.replaced, { name: 'Contact', fields: CONTACT, thanks: 'Thank you.', updated_at: 1 });
  assert.equal(forms.listsBefore(row1().fields_prev).length, 1);
  // The page was not published. Not the editor's own save any more: refused, and nothing changes.
  const stale = await post({ back: F1, was: 5, form: kept.json.replaced }, T + 10);
  assert.deepEqual([stale.status, stale.json.code], [409, 'changed_elsewhere']);
  const { updated_at, ...old } = kept.json.replaced;
  const back = await post({ back: F1, was: T, form: old }, T + 10);
  assert.equal(back.status, 200);
  assert.deepEqual([row1().name, JSON.parse(row1().fields), row1().thanks], ['Contact', CONTACT, 'Thank you.']);
  assert.deepEqual(forms.listsBefore(row1().fields_prev), [], 'neither the list that is the form’s own again, nor the one no page ever had');
  // So the mark of the list that was never published gets nobody past the email it left out.
  await withFetch(turnstile(F1), async () => {
    const forged = await answer(await sendAt(env, F1, { name: 'Grace', message: 'Hello', 'cf-turnstile-response': 'tok', _kiln_v: forms.fieldsStamp(NO_EMAIL) }, T + 20));
    assert.deepEqual([forged.status, forged.json.code, forged.json.name], [400, 'required', 'email']);
  });
  // The editor lost its copy of what was before: the service puts its own newest list before back, for the save the editor names.
  assert.equal((await post({ form: { id: F1, name: 'Contact', fields: NO_EMAIL }, was: T + 10 }, T + 30)).status, 200);
  const none = await post({ back: F1 }, T + 40);
  assert.deepEqual([none.status, none.json.code], [409, 'nothing_before'], 'not without the time of the editor’s own save');
  const own = await post({ back: F1, was: T + 30 }, T + 40);
  assert.equal(own.status, 200);
  assert.deepEqual(JSON.parse(row1().fields), CONTACT);
  assert.deepEqual(forms.listsBefore(row1().fields_prev), []);
  const twice = await post({ back: F1, was: T + 40 }, T + 50);
  assert.deepEqual([twice.status, twice.json.code], [409, 'nothing_before']);
  // A changed label put back: the mark is the same, and the lists before are not touched.
  await post({ form: { id: F1, name: 'Contact', fields: WITH_PHONE }, was: T + 40 }, T + 60);
  const before = row1().fields_prev;
  const relabelled = WITH_PHONE.map(f => (f.name === 'phone' ? { ...f, label: 'Telephone' } : f));
  const again = await post({ form: { id: F1, name: 'Contact', fields: relabelled }, was: T + 60 }, T + 70);
  assert.deepEqual(again.json.replaced.fields, WITH_PHONE);
  assert.equal((await post({ back: F1, was: T + 70, form: { name: 'Contact', fields: WITH_PHONE, thanks: 'Thank you.' } }, T + 80)).status, 200);
  assert.deepEqual([JSON.parse(row1().fields), row1().fields_prev], [WITH_PHONE, before]);
  // Another site's form is never reached.
  const notMine = await post({ back: F2, was: 1, form: { name: 'X', fields: CONTACT } }, T + 90);
  assert.deepEqual([notMine.status, notMine.json.code], [404, 'no_such_form']);
  assert.equal(db.tables.forms.find(f => f.id === F2).name, 'Shop');
  assert.deepEqual(db.unplayed, []);
});

test('review 6: check and write are one statement: two saves at once, the twentieth form, and an entry that arrives as a form is taken away', async () => {
  const { env, db } = world();
  const row1 = () => db.tables.forms.find(f => f.id === F1);
  const forms1 = () => db.tables.forms.filter(f => f.site_id === 'site-1');
  const post = async (body, now = 9000) => answer(await formsEditor(ask(body), env, AT, keptOwner, { kept: true, now }));
  /** Something that happens between the service's read and its write: `act` runs as the first statement starting with `head` is made. */
  const meanwhile = (head, act) => { const real = db.prepare; let done = false; db.prepare = (sql) => { if (!done && String(sql).trim().startsWith(head)) { done = true; act(); } return real(sql); }; return () => { db.prepare = real; }; };
  // Another tab's save lands after this one's check: not written over, and the lists before are not touched.
  let end = meanwhile('UPDATE forms SET', () => Object.assign(row1(), { name: 'Theirs', updated_at: 50 }));
  const mine = await post({ form: { id: F1, name: 'Mine', fields: WITH_PHONE }, was: 1 });
  end();
  assert.deepEqual([mine.status, mine.json.code, mine.json.updated_at], [409, 'changed_elsewhere', 50]);
  assert.deepEqual([row1().name, row1().fields, row1().fields_prev], ['Theirs', JSON.stringify(CONTACT), undefined]);
  // The twentieth form is made by someone else at the same moment: this one is refused, and there are twenty.
  for (let i = forms1().length; i < MOST_FORMS - 1; i++) db.tables.forms.push(row(`fillfillfillfill${String(i).padStart(4, '0')}`, 'site-1', `F${i}`));
  end = meanwhile('INSERT INTO forms', () => db.tables.forms.push(row('lastlastlastlast0020', 'site-1', 'Theirs too')));
  const over = await post({ form: { name: 'One more', fields: CONTACT } });
  end();
  assert.deepEqual([over.status, over.json.code], [409, 'too_many_forms']);
  assert.equal(forms1().length, MOST_FORMS);
  // A form made for a page that was not published is being taken away as its first entry arrives: it stays, with its entry.
  db.tables.forms.pop();
  const made = await post({ form: { name: 'New', fields: CONTACT } });
  assert.equal(made.status, 201);
  const id = made.json.form.id;
  end = meanwhile('DELETE FROM forms', () => db.tables.entries.push({ id: 77, form_id: id, site_id: 'site-1', at: 5, expires_at: 9e15, data: '{"name":"Grace"}', page: 'club.example/', emailed: 0 }));
  const un = await post({ unmake: id });
  end();
  assert.deepEqual([un.status, un.json.unmade], [200, false]);
  assert.equal(db.tables.forms.some(f => f.id === id), true);
  assert.deepEqual(db.unplayed, []);
});

test('two tabs: a form changed somewhere else since the editor read it is said, at the check and at Publish, and is not written over', async () => {
  const { env, db } = world();
  const list = await answer(await formsEditor(ask(), env, AT, keptOwner, { kept: true }));
  const was = list.json.forms[0].updated_at;
  assert.equal(was, 1, 'the list says when each form last changed');
  const other = await answer(await formsEditor(ask({ form: { id: F1, name: 'Contact', fields: WITH_PHONE }, was }), env, AT, keptOwner, { kept: true, now: 5000 }));
  assert.deepEqual([other.status, other.json.form.updated_at], [200, 5000], 'the other tab publishes its change');
  for (const check of [true, false]) {
    const stale = await answer(await formsEditor(ask({ form: { id: F1, name: 'Mine', fields: CONTACT }, was, ...(check ? { check } : {}) }), env, AT, keptOwner, { kept: true, now: 6000 }));
    assert.deepEqual([stale.status, stale.json.code, stale.json.updated_at], [409, 'changed_elsewhere', 5000], check ? 'at the check' : 'at Publish');
    assert.match(stale.json.error, /another tab/);
  }
  assert.deepEqual([db.tables.forms.find(f => f.id === F1).name, db.tables.forms.find(f => f.id === F1).fields], ['Contact', JSON.stringify(WITH_PHONE)], 'the other tab’s form is as it left it');
  const checked = await answer(await formsEditor(ask({ form: { id: F1, name: 'Mine', fields: CONTACT }, was: 5000, check: true }), env, AT, keptOwner, { kept: true, now: 6500 }));
  assert.deepEqual([checked.status, checked.json.form.updated_at], [200, 5000], 'a check says when the form last changed');
  const mine = await answer(await formsEditor(ask({ form: { id: F1, name: 'Mine', fields: CONTACT }, was: 5000 }), env, AT, keptOwner, { kept: true, now: 7000 }));
  assert.deepEqual([mine.status, mine.json.form.name, mine.json.form.updated_at], [200, 'Mine', 7000], 'with what the service has now, the owner’s own word goes over it');
  const plain = await answer(await formsEditor(ask({ form: { id: F1, name: 'Dashboard way', fields: CONTACT } }), env, AT, keptOwner, { kept: true, now: 8000 }));
  assert.equal(plain.status, 200, 'a change that names no time is taken as before');
  assert.deepEqual(db.unplayed, []);
});

test('the limit counts every new form a Publish would make, at the check, so none is made without its page', async () => {
  const { env, db } = world();
  const forms1 = () => db.tables.forms.filter(f => f.site_id === 'site-1');
  for (let i = forms1().length; i < MOST_FORMS - 1; i++) db.tables.forms.push(row(`fillfillfillfill${String(i).padStart(4, '0')}`, 'site-1', `F${i}`));
  assert.equal(forms1().length, MOST_FORMS - 1);
  const alone = await answer(await formsEditor(ask({ form: { name: 'One', fields: CONTACT }, check: true }), env, AT, keptOwner, { kept: true }));
  assert.equal(alone.status, 200, 'one more fits');
  const two = await answer(await formsEditor(ask({ form: { name: 'One', fields: CONTACT }, check: true, also: 1 }), env, AT, keptOwner, { kept: true }));
  assert.deepEqual([two.status, two.json.code], [409, 'too_many_forms'], 'two do not, and the first is not made');
  assert.equal(forms1().length, MOST_FORMS - 1);
  assert.deepEqual(db.unplayed, []);
});

test('a form whose page was not published is taken away again; a form taken off its page stops taking entries and keeps what it has', async () => {
  const { env, db } = world();
  const forms1 = () => db.tables.forms.filter(f => f.site_id === 'site-1');
  const post = async (body, now = 9000) => answer(await formsEditor(ask(body), env, AT, keptOwner, { kept: true, now }));
  const made = await post({ form: { name: 'New', fields: CONTACT } });
  assert.equal(made.status, 201);
  assert.equal(forms1().length, 2);
  const un = await post({ unmake: made.json.form.id });
  assert.deepEqual([un.status, un.json.unmade], [200, true]);
  assert.equal(forms1().length, 1, 'it does not count toward the limit');
  assert.equal((await post({ unmake: made.json.form.id })).json.unmade, true, 'asked twice: it is gone either way');
  // Another site's form is never reached, and one with an entry is left as it is.
  await post({ unmake: F2 });
  assert.equal(db.tables.forms.some(f => f.id === F2), true);
  db.tables.entries.push({ id: 9, form_id: F1, site_id: 'site-1', at: 5, expires_at: 9e15, data: '{"name":"Grace"}', page: 'club.example/', emailed: 0 });
  assert.equal((await post({ unmake: F1 })).json.unmade, false);
  assert.equal(forms1().length, 1);
  // Taken off its page: closed to visitors, its entry kept; the undo of that publish opens it again.
  const off = await post({ off: F1 });
  assert.deepEqual([off.status, off.json.off, off.json.was_off], [200, true, false]);
  await withFetch(turnstile(F1), async () => {
    const closed = await answer(await send(env, F1, { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', 'cf-turnstile-response': 'tok' }));
    assert.deepEqual([closed.status, closed.json.code], [403, 'closed']);
  });
  assert.equal(db.tables.entries.filter(e => e.form_id === F1).length, 1, 'what it had is still there');
  const on = await post({ on: F1 });
  assert.deepEqual([on.status, on.json.off, on.json.was_off], [200, false, true]);
  assert.equal(db.tables.forms.find(f => f.id === F1).off, 0);
  const notMine = await post({ off: F2 });
  assert.deepEqual([notMine.status, notMine.json.code], [404, 'no_such_form']);
  assert.equal(db.tables.forms.find(f => f.id === F2).off, 0);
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

test('second review 1: the dashboard’s save names what it changes and the form as it read it: made with an older copy after the editor’s change it is refused and loses nothing, and a settings-only save never touches the fields', async () => {
  const { env, db } = world();
  const row1 = () => db.tables.forms.find(f => f.id === F1);
  const CLOUD = new URL('https://worker.example/cloud/forms');
  const dash = async (body, now = 7000) => answer(await formsCloud(new Request(CLOUD, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: 'site-1', ...body }) }),
    env, CLOUD, '/cloud/forms', { account_id: 'acct-1' }, { now }));
  // The dashboard read the form (updated_at 1). In the editor the owner then adds Phone and publishes.
  const edited = await answer(await formsEditor(ask({ form: { id: F1, name: 'Contact', fields: WITH_PHONE }, was: 1 }), env, AT, keptOwner, { kept: true, now: 5000 }));
  assert.equal(edited.status, 200);
  const afterEdit = { ...row1() };
  assert.equal(afterEdit.fields, JSON.stringify(WITH_PHONE));
  // The dashboard, still showing its older copy, saves that copy's settings and fields with the mark it read.
  const stale = await dash({ form: { id: F1, name: 'Contact us', fields: CONTACT, notify_owner: true, off: false }, was: 1 });
  assert.deepEqual([stale.status, stale.json.code, stale.json.updated_at], [409, 'changed_elsewhere', 5000]);
  assert.match(stale.json.error, /^This form was changed somewhere else/);
  assert.deepEqual(row1(), afterEdit, 'nothing is written: Phone is still one of the form’s fields');
  // Naming only what it changes, with the old mark: refused as well.
  const stale2 = await dash({ form: { id: F1, notify_owner: true }, was: 1 });
  assert.deepEqual([stale2.status, stale2.json.code], [409, 'changed_elsewhere']);
  assert.deepEqual(row1(), afterEdit);
  // With the mark the refusal named: kept, and the fields and the lists before them are exactly as the editor left them.
  const ok = await dash({ form: { id: F1, name: 'Contact us', notify_owner: true }, was: stale.json.updated_at });
  assert.equal(ok.status, 200);
  assert.deepEqual([row1().name, row1().notify_owner, row1().off, row1().thanks, row1().updated_at], ['Contact us', 1, 0, 'Thank you.', 7000]);
  assert.deepEqual([row1().fields, row1().fields_prev], [afterEdit.fields, afterEdit.fields_prev]);
  assert.deepEqual([ok.json.form.updated_at, ok.json.form.fields.map(f => f.name)], [7000, WITH_PHONE.map(f => f.name)], 'the answer carries the new mark and the fields the service has');
  // "Taking entries" alone.
  const paused = await dash({ form: { id: F1, off: true }, was: 7000 }, 8000);
  assert.deepEqual([paused.status, row1().off, row1().name, row1().notify_owner, row1().fields], [200, 1, 'Contact us', 1, afterEdit.fields]);
  // With no mark a save is taken as it always was, and it too may leave the fields out.
  const noMark = await dash({ form: { id: F1, off: false } }, 9000);
  assert.deepEqual([noMark.status, row1().off, row1().fields, row1().fields_prev], [200, 0, afterEdit.fields, afterEdit.fields_prev]);
  // A new form still needs its fields.
  const made = await dash({ form: { name: 'Empty' } });
  assert.deepEqual([made.status, made.json.code], [400, 'no_fields']);
  assert.deepEqual(db.unplayed, []);
});

test('second review 2: an entry refused because its page has a list the form no longer honours says so; the old single-list row is honoured 30 days from the day the times came, whatever is saved after', () => {
  const D = 86400e3;
  const filled = [['name', ['Grace']], ['email', ['grace@visitor.example']], ['message', ['Hello']]];
  const mark = (list) => ['_kiln_v', [forms.fieldsStamp(list)]];
  const now = 50 * D;
  const old = [{ until: now - 31 * D, fields: CONTACT }];
  const late = checkEntry(WITH_PHONE, new Map([...filled, mark(CONTACT)]), old, now);
  assert.deepEqual([late.ok, late.code, late.name, late.behind], [false, 'required', 'phone', true], 'the page has no Phone field, and its list is past its 30 days');
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, ['_kiln_v', ['0badf00d']]]), old, now).behind, true, 'a list the form no longer remembers');
  // Not counted: the form's own mark, no mark, a list still honoured, a refusal for anything else.
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, mark(WITH_PHONE)]), old, now).behind, undefined);
  assert.equal(checkEntry(WITH_PHONE, new Map(filled), old, now).behind, undefined);
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, mark(CONTACT)]), [{ until: now - 29 * D, fields: CONTACT }], now).ok, true);
  const bad = checkEntry(WITH_PHONE, new Map([['name', ['Grace']], ['email', ['nope']], ['message', ['Hi']], mark(CONTACT)]), old, now);
  assert.deepEqual([bad.code, bad.behind], ['bad_email', undefined]);
  // One bare list (only trial builds wrote one): its 30 days no longer move with the form's updated_at.
  const T0 = Date.UTC(2026, 11, 14);
  const bare = forms.listsBefore(JSON.stringify(CONTACT));
  assert.deepEqual(bare, [{ until: T0, fields: CONTACT }]);
  assert.deepEqual(forms.listsBefore(JSON.stringify(CONTACT), T0 + 300 * D), bare, 'a later save or switch moves nothing');
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, mark(CONTACT)]), bare, T0 + 30 * D).ok, true);
  assert.equal(checkEntry(WITH_PHONE, new Map([...filled, mark(CONTACT)]), bare, T0 + 31 * D).code, 'required');
});

test('second review, nits: an entry is kept only while its form is there and on, in the same statement; the day’s count and the press’s name are given back', async () => {
  const { env, db } = world();
  const meanwhile = (head, act) => { const real = db.prepare; let done = false; db.prepare = (sql) => { if (!done && String(sql).trim().startsWith(head)) { done = true; act(); } return real(sql); }; return () => { db.prepare = real; }; };
  const body = { name: 'Grace', email: 'grace@visitor.example', message: 'Hello', 'cf-turnstile-response': 'tok' };
  const mine = () => db.tables.entries.filter(e => e.form_id === F1).length;
  const key = 'cd'.repeat(16);
  await withFetch(turnstile(F1), async () => {
    // Switched off between this request's read of the form and its keeping of the entry.
    let end = meanwhile('INSERT INTO form_entries', () => { db.tables.forms.find(f => f.id === F1).off = 1; });
    const off = await answer(await send(env, F1, body));
    end();
    assert.deepEqual([off.status, off.json.code, mine()], [403, 'closed', 0]);
    db.tables.forms.find(f => f.id === F1).off = 0;
    // Taken away ({unmake}, or Remove in the dashboard) at that same moment: no entry is left with no form.
    end = meanwhile('INSERT INTO form_entries', () => { db.tables.forms.splice(db.tables.forms.findIndex(f => f.id === F1), 1); });
    const gone = await answer(await send(env, F1, { ...body, _kiln_send: key }));
    end();
    assert.deepEqual([gone.status, gone.json.code, mine()], [403, 'closed', 0]);
    assert.equal(db.tables.gates.get('fday:site-1')?.n, 0, 'the site’s count for the day is given back');
    assert.equal(db.tables.gates.get(`fsent:${F1}:${key}`)?.n, 0, 'and the press’s name, so the same press can be sent again');
  });
  assert.deepEqual(db.unplayed, []);
});

test('second review 4: what the service says to an owner about forms says “we”, never Kiln as a person', async () => {
  const SRC = readFileSync(new URL('../worker/forms.js', import.meta.url), 'utf8');
  const at = SRC.indexOf('const FORM_WORDS = {');
  const words = SRC.slice(at, SRC.indexOf('\n};', at));
  assert.ok(words.length > 500);
  assert.doesNotMatch(words, /Kiln (has|have|could|can|sends?|sent|is|was|will|keeps?|emails?|asked)\b/);
  assert.doesNotMatch(SRC.slice(SRC.indexOf('export async function formsCloud(')), /error: `[^`]*(Kiln (has|can|sent|will)\b|It can send)/);
  assert.doesNotMatch(SRC.slice(SRC.indexOf('async function ownerOff('), SRC.indexOf('// The form\'s HTML')), /Kiln (emails|will stop)/);
  const { env, db } = world();
  const back = await answer(await formsEditor(ask({ back: F1, was: 1 }), env, AT, keptOwner, { kept: true, now: 9000 }));
  assert.deepEqual([back.status, back.json.code, back.json.error], [409, 'nothing_before', 'We have no earlier copy of this form to go back to.']);
  assert.deepEqual(db.unplayed, []);
});

test('second review 1: the refusal of an older copy reads right in the dashboard and in the editor alike', async () => {
  const { env } = world();
  const CLOUD = new URL('https://worker.example/cloud/forms');
  const res = await answer(await formsCloud(new Request(CLOUD, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: 'site-1', form: { id: F1, off: true }, was: 0 }) }), env, CLOUD, '/cloud/forms', { account_id: 'acct-1' }, { now: 7000 }));
  assert.deepEqual([res.status, res.json.code, res.json.updated_at], [409, 'changed_elsewhere', 1]);
  assert.equal(res.json.error, 'This form was changed somewhere else after you opened it here: in another tab, in the editor or in the dashboard.');
});
