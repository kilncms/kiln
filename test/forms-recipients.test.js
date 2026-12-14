// Forms, stage 2: extra addresses for a form's entries (confirm first, a stop link in every email, five at most),
// entries from a site's other addresses, the HTML the dashboard copies, and the owner's own address confirmed by
// Kiln's link. Needs node:sqlite (Node 22).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip, schemaFiles } from './d1-fake.js';
import { pruneForms, MOST_RECIPIENTS } from '../worker/forms.js';
import { confirmAddress } from '../worker/address.js';
import { take } from '../worker/gates.js';
import { createHash } from 'node:crypto';

const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const CONTACT = [
  { name: 'name', label: 'Your <b>name</b>', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'topic', label: 'Topic', type: 'select', options: ['Booking', 'Other'] },
  { name: 'news', label: 'Send me news', type: 'checkbox' },
  { name: 'message', label: 'Message', type: 'textarea', required: true },
];
const ENTRY = { name: 'Grace', email: 'grace@visitor.example', topic: 'Booking', news: 'on', message: 'Hello there', 'cf-turnstile-response': 'good' };

function world(extra = {}) {
  const sent = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    FORMS: 'on', FORMS_TURNSTILE_SECRET: 'fts', FORMS_TURNSTILE_SITE_KEY: '0xSITEKEY',
    NOTIFY: { send: async (m) => { sent.push(m); return { messageId: 'm' }; } },
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', CLOUD_DASHBOARD: 'https://app.example', FORMS_RECIPIENTS: 'on', ...extra,
  });
  if (env.kiln_cloud) {
    addSite(env);   // site-1 of acct-1 (ada@example.com), https://club.example, active
    addAccount(env, { id: 'acct-2', github_login: 'bob', email: 'bob@example.com' });
    addSite(env, { id: 'site-2', account_id: 'acct-2', repo: 'bob/shop', origin: 'https://shop.example' });
    kv.map.set('csess:bob', JSON.stringify({ account_id: 'acct-2', login: 'bob', gh: 'gho_b' }));
    env.kiln_cloud.exec("UPDATE accounts SET email_confirmed_at = 1 WHERE id IN ('acct-1', 'acct-2')");
  }
  return { env, sent, kv, db: env.kiln_cloud };
}
async function dash(env, method, path, body, token = 'tok') {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, {
    method, headers: { Origin: 'https://app.example', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
}
async function makeForm(env) {
  const r = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { name: 'Contact', fields: CONTACT } });
  assert.equal(r.status, 201, r.text);
  return r.json.form;
}
/** One entry with a good token, solved for this form, from a browser on the site. */
const send = (env, id, ip = '203.0.113.7') => withFetch(async (url, init) => (url === VERIFY
  ? new Response(JSON.stringify({ success: init.body.get('response') === 'good', hostname: 'worker.example', action: 'kiln-form', cdata: id }), { headers: { 'Content-Type': 'application/json' } })
  : undefined), () => worker.fetch(new Request(`https://worker.example/f/${id}`, {
  method: 'POST', headers: { 'CF-Connecting-IP': ip, Origin: 'https://club.example', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(ENTRY).toString(),
}), env));
/** A browser's first post with no token, from a page at `origin`: the check page (200) or refused (403). */
const fromPage = (env, id, origin) => worker.fetch(new Request(`https://worker.example/f/${id}`, {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' }, body: new URLSearchParams({ ...ENTRY, 'cf-turnstile-response': '' }).toString(),
}), env);
const open = (env, link, method = 'GET') => worker.fetch(new Request(link, { method }), env);
const linkIn = (mail, kind) => (mail.text.match(new RegExp(`https://worker\\.example/f/${kind}/[a-f0-9]{64}`)) || [])[0];

test('extra addresses: a link to confirm first and nothing before it, a stop link in every email, five at most', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  let r = await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: 'cara@example.com' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.recipient.state, 'waiting');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'cara@example.com');
  assert.equal(sent[0].subject, 'Confirm to get form entries from club.example');
  assert.ok(!sent[0].text.includes('Contact'), 'no words of the owner beyond the host');
  const confirm = linkIn(sent[0], 'confirm'), stop = linkIn(sent[0], 'stop');
  assert.ok(confirm && stop, sent[0].text);

  // Before it is confirmed, an entry goes to the owner only.
  assert.equal((await send(env, form.id)).status, 303);
  assert.deepEqual(sent.slice(1).map(m => m.to), ['ada@example.com']);

  // The link's page: opening it changes nothing, its button confirms, once.
  const page = await open(env, confirm);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<button type="submit">Confirm<\/button>/);
  assert.equal(db.all('SELECT confirmed_at FROM form_recipients')[0].confirmed_at, null);
  assert.match(await (await open(env, confirm, 'POST')).text(), /<h1>Confirmed<\/h1>/);
  assert.equal((await open(env, confirm, 'POST')).status, 404);

  // Now each gets its own email; only the extra address's has a stop link, and the visitor is the reply-to.
  const before = sent.length;
  assert.equal((await send(env, form.id, '203.0.113.8')).status, 303);
  const two = sent.slice(before);
  assert.deepEqual(two.map(m => m.to), ['ada@example.com', 'cara@example.com']);
  assert.ok(two[1].text.includes(stop) && !two[0].text.includes('/f/stop/'));
  assert.ok(!two[1].text.includes('app.example'), 'no dashboard line for someone with no dashboard');
  assert.equal(two[1].replyTo, 'grace@visitor.example');
  assert.deepEqual(db.all('SELECT emailed, copies FROM form_entries ORDER BY id').map(e => [e.emailed, e.copies]), [[1, 0], [1, 1]]);
  const list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.deepEqual(list.json.forms[0].recipients.map(x => [x.email, x.state]), [['cara@example.com', 'confirmed']]);
  assert.equal(list.json.most_recipients, MOST_RECIPIENTS);
  const page2 = await dash(env, 'GET', `/cloud/forms/entries?site=site-1&form=${form.id}`);
  assert.deepEqual(page2.json.entries.map(e => e.copies), [1, 0]);

  // The stop link: opening it asks, its button stops, and it works while forms are switched off.
  env.FORMS = 'off';
  assert.match(await (await open(env, stop)).text(), /<button type="submit">Stop<\/button>/);
  assert.match(await (await open(env, stop, 'POST')).text(), /<h1>Stopped<\/h1>/);
  env.FORMS = 'on';
  const after = sent.length;
  assert.equal((await send(env, form.id, '203.0.113.9')).status, 303);
  assert.deepEqual(sent.slice(after).map(m => m.to), ['ada@example.com']);
  // The owner cannot ask a stopped address again, nor remove it to ask afresh.
  r = await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: 'CARA@example.com' });
  assert.deepEqual([r.status, r.json.code], [409, 'recipient_stopped_wait']);
  assert.equal((await dash(env, 'POST', '/cloud/forms/recipients/remove', { site: 'site-1', form: form.id, recipient: list.json.forms[0].recipients[0].id })).status, 404);

  // Five at most besides the owner (a stopped one does not count).
  for (const n of [1, 2, 3, 4, 5]) assert.equal((await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: `p${n}@example.com` })).status, 201, `p${n}`);
  r = await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: 'p6@example.com' });
  assert.deepEqual([r.status, r.json.code], [409, 'too_many_recipients']);
  // A confirm link does nothing while forms are off.
  const p2 = linkIn(sent.find(m => m.to === 'p2@example.com'), 'confirm');
  env.FORMS = 'off';
  assert.equal((await open(env, p2, 'POST')).status, 404);
  env.FORMS = 'on';
  // The same waiting address again within ten minutes: refused, nothing sent.
  const n0 = sent.length;
  r = await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: 'p1@example.com' });
  assert.deepEqual([r.status, r.json.code, sent.length], [429, 'recipient_just_sent', n0]);
  // Another account can neither add nor remove; the owner removes.
  const p1 = db.all("SELECT id FROM form_recipients WHERE email = 'p1@example.com'")[0].id;
  assert.equal((await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: 'x@example.com' }, 'bob')).status, 404);
  assert.equal((await dash(env, 'POST', '/cloud/forms/recipients/remove', { site: 'site-1', form: form.id, recipient: p1 }, 'bob')).status, 404);
  assert.equal((await dash(env, 'POST', '/cloud/forms/recipients/remove', { site: 'site-1', form: form.id, recipient: p1 })).status, 200);
  assert.equal((await dash(env, 'POST', '/cloud/forms/recipients', { site: 'site-1', form: form.id, email: 'bad address' })).json.code, 'bad_address');
  // Removing the form removes its addresses, the stopped one too; the five-minute job removes any left without a form.
  await dash(env, 'POST', '/cloud/forms/remove', { site: 'site-1', form: form.id });
  assert.equal(db.all('SELECT * FROM form_recipients').length, 0);
  db.exec("INSERT INTO form_recipients (form_id, site_id, email, asked_at, stop_token, created_at) VALUES ('gone', 'site-1', 'z@example.com', 1, 'tok-z', 1)");
  assert.equal((await pruneForms(env)).recipients_removed, 1);
  assert.equal((await open(env, `https://worker.example/f/stop/${'a'.repeat(64)}`)).status, 404);
});

test("entries come from any of the site's own addresses, each with or without www, and from no other", { skip: d1Skip }, async () => {
  const { env, db } = world();
  const form = await makeForm(env);
  db.exec("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES ('site-1', 'club', 'https://club.kiln-sites.workers.dev', 'live', 1, 1)");
  db.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-1', 'club.example.org', 'live', 1, 1)");
  db.exec("INSERT INTO own_moves (site_id, account_id, step, host_origin, seen_at, started_at, updated_at) VALUES ('site-1', 'acct-1', 'checking', 'https://club-site.pages.dev', 5, 1, 1)");
  db.exec("INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES ('site-2', 'shop', 'https://shop.kiln-sites.workers.dev', 'live', 1, 1)");
  for (const o of ['https://club.example', 'https://www.club.example', 'https://club.kiln-sites.workers.dev', 'https://club.example.org', 'https://www.club.example.org', 'https://club-site.pages.dev']) {
    const res = await fromPage(env, form.id, o);
    assert.equal(res.status, 200, o);
    assert.match(await res.text(), /One moment/);
  }
  for (const o of ['https://evil.example', 'https://club.example.evil.example', 'https://other.pages.dev', 'https://shop.example', 'https://shop.kiln-sites.workers.dev']) assert.equal((await fromPage(env, form.id, o)).status, 403, o);
  // A domain still waiting for its name servers is not the site yet, nor an address Kiln never saw it at, nor hosting being removed.
  db.exec("UPDATE domains SET state = 'waiting'");
  db.exec('UPDATE own_moves SET seen_at = NULL');
  db.exec("UPDATE hosting SET state = 'removing' WHERE site_id = 'site-1'");
  for (const o of ['https://club.example.org', 'https://club-site.pages.dev', 'https://club.kiln-sites.workers.dev']) assert.equal((await fromPage(env, form.id, o)).status, 403, o);
  // After the move is done the address its own host showed counts.
  db.exec('UPDATE own_moves SET done_at = 9');
  assert.equal((await fromPage(env, form.id, 'https://club-site.pages.dev')).status, 200);
});

test("the HTML to copy, and the owner's own address: kept but not emailed until Kiln's link confirms it", { skip: d1Skip }, async () => {
  const { env, sent, kv, db } = world({ ADDRESS_CONFIRM: 'on' });
  db.exec("UPDATE accounts SET email_confirmed_at = NULL WHERE id = 'acct-1'");   // an address from a GitHub profile
  const form = await makeForm(env);
  let list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.deepEqual(list.json.owner_mail, { address: 'ada@example.com', confirmed: false, pending: null, can_confirm: true });
  const { html } = list.json.forms[0];
  assert.match(html, /^<form action="https:\/\/worker\.example\/f\/[a-z0-9]{20}" method="post" class="kiln-form" data-kiln-form="[a-z0-9]{20}">\n/);
  assert.match(html, /<label for="kf-[a-z0-9]{6}-email">Email<\/label><br><input type="email" id="kf-[a-z0-9]{6}-email" name="email" autocomplete="email" required>/);
  assert.match(html, /<select id="kf-[a-z0-9]{6}-topic" name="topic"><option value="">Choose one<\/option><option>Booking<\/option><option>Other<\/option><\/select>/);
  assert.match(html, /<textarea id="kf-[a-z0-9]{6}-message" name="message" rows="5" required><\/textarea>/);
  assert.match(html, /<input type="text" name="_kiln_hp" tabindex="-1" autocomplete="off">/);
  assert.ok(html.includes('Your &lt;b&gt;name&lt;/b&gt;') && !html.includes('<b>'));
  assert.match(html, /<p><button type="submit">Send<\/button><\/p>\n<\/form>$/);

  assert.equal((await send(env, form.id)).status, 303);
  assert.deepEqual(db.all('SELECT emailed, not_emailed FROM form_entries').map(e => [e.emailed, e.not_emailed]), [[0, 'unconfirmed']]);
  assert.equal(sent.length, 0);
  // The address in use, given again, is sent Kiln's link to confirm it, and stays in use meanwhile.
  const r = await dash(env, 'POST', '/cloud/account', { email: 'ada@example.com' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.pending, 'ada@example.com');
  assert.deepEqual(sent.map(m => m.to), ['ada@example.com']);
  assert.equal(db.all("SELECT email FROM accounts WHERE id = 'acct-1'")[0].email, 'ada@example.com');
  list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.equal(list.json.owner_mail.pending, 'ada@example.com');
  const rec = [...kv.map.entries()].filter(([k]) => k.startsWith('elink:')).map(([, v]) => JSON.parse(typeof v === 'string' ? v : v.value))[0];
  assert.equal(await confirmAddress(env, rec), 'confirmed');
  list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.equal(list.json.owner_mail.confirmed, true);
  assert.equal((await send(env, form.id, '203.0.113.8')).status, 303);
  assert.deepEqual(db.all('SELECT emailed FROM form_entries ORDER BY id').map(e => e.emailed), [0, 1]);
  // Once confirmed, the same address again sends nothing.
  const n = sent.length;
  assert.equal((await dash(env, 'POST', '/cloud/account', { email: 'ada@example.com' })).json.pending, null);
  assert.equal(sent.length, n);
});

test("the owner's own entry email: a one-press stop link that switches off emailing that form to them; entries are still kept, and Settings switch it back on", { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  const other = (await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { name: 'Booking', fields: CONTACT } })).json.form;
  assert.equal((await send(env, form.id)).status, 303);
  const mine = sent.at(-1);
  assert.equal(mine.to, 'ada@example.com');
  let off = linkIn(mine, 'off');
  assert.ok(off, mine.text);
  assert.ok(!mine.text.includes('/f/stop/'), 'the owner gets their own link, not an extra address\'s');
  assert.match(mine.text, /Every entry is still kept in your dashboard/);
  // The same link in the next email: one token per form, kept with it.
  assert.equal((await send(env, form.id, '203.0.113.9')).status, 303);
  assert.equal(linkIn(sent.at(-1), 'off'), off);

  // Opening it changes nothing (a mail scanner opens links); only its button stops the emails.
  for (const method of ['GET', 'HEAD']) assert.equal((await open(env, off, method)).status, 200);
  const page = await (await open(env, off)).text();
  assert.match(page, /<button type="submit">Stop<\/button>/);
  assert.match(page, /the form "Contact" on club\.example/);
  assert.equal(db.all('SELECT notify_owner FROM forms WHERE id = ?', form.id)[0].notify_owner, 1);
  assert.equal((await open(env, off, 'PUT')).status, 405);
  const done = await open(env, off, 'POST');
  assert.equal(done.status, 200);
  const said = await done.text();
  assert.match(said, /<h1>Stopped<\/h1>/);
  assert.match(said, /Email each entry to me/);
  assert.match(said, /href="https:\/\/app\.example\/"/);
  assert.equal(db.all('SELECT notify_owner FROM forms WHERE id = ?', form.id)[0].notify_owner, 0);
  assert.equal(db.all('SELECT notify_owner FROM forms WHERE id = ?', other.id)[0].notify_owner, 1, 'only that form');
  assert.match(await (await open(env, off, 'POST')).text(), /<h1>Already stopped<\/h1>/);

  // The next entry is kept, not emailed to the owner; the dashboard shows email off.
  const before = sent.length;
  assert.equal((await send(env, form.id, '203.0.113.10')).status, 303);
  assert.equal(sent.length, before);
  assert.deepEqual(db.all('SELECT emailed, not_emailed FROM form_entries ORDER BY id DESC LIMIT 1').map(e => [e.emailed, e.not_emailed]), [[0, 'off']]);
  const list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.equal(list.json.forms.find(f => f.id === form.id).notify_owner, false);
  assert.ok(!JSON.stringify(list.json).includes(off.split('/').pop()), 'the token is not handed to the dashboard');

  // Undone from the dashboard: Settings, "Email each entry to me".
  const back = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, fields: CONTACT, notify_owner: true } });
  assert.equal(back.status, 200, back.text);
  assert.equal((await send(env, form.id, '203.0.113.11')).status, 303);
  assert.equal(sent.at(-1).to, 'ada@example.com');
  const fresh = linkIn(sent.at(-1), 'off');
  assert.ok(fresh && fresh !== off, 'a new link: the old one, perhaps quoted in a reply, no longer works');
  assert.equal((await open(env, off)).status, 404);
  off = fresh;

  // It works while forms are switched off; a made-up token, or a form that is gone, says the link no longer works.
  env.FORMS = 'off';
  assert.match(await (await open(env, off)).text(), /<button type="submit">Stop<\/button>/);
  env.FORMS = 'on';
  assert.equal((await open(env, `https://worker.example/f/off/${'b'.repeat(64)}`)).status, 404);
  // Set FORMS_ORIGIN after the email went: the link names the service's own host, which sends it on to FORMS_ORIGIN's, where it works.
  env.FORMS_ORIGIN = 'https://forms.example';
  env.HOSTING_SERVICE_URL = 'https://worker.example';
  const moved = await open(env, off);
  assert.deepEqual([moved.status, moved.headers.get('Location')], [308, off.replace('https://worker.example', 'https://forms.example')]);
  assert.equal((await open(env, off.replace('https://worker.example', 'https://forms.example'))).status, 200);
  delete env.FORMS_ORIGIN; delete env.HOSTING_SERVICE_URL;
  assert.equal((await dash(env, 'POST', '/cloud/forms/remove', { site: 'site-1', form: form.id })).status, 200);
  assert.equal((await open(env, off, 'POST')).status, 404);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM forms WHERE id = ?', form.id)[0].n, 0);
});

test("the owner's entry email on a database without migration 0042 says to change it in the dashboard, as before", { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  db.exec('DROP INDEX forms_owner_stop');
  db.exec('ALTER TABLE forms DROP COLUMN owner_stop');
  assert.equal((await send(env, form.id)).status, 303);
  assert.equal(sent.at(-1).to, 'ada@example.com');
  assert.ok(!linkIn(sent.at(-1), 'off'));
  assert.match(sent.at(-1).text, /You can change that in your Kiln dashboard/);
  assert.equal((await open(env, `https://worker.example/f/off/${'d'.repeat(64)}`)).status, 404);
});

// ---------------------------------------------------------------------------
// Stage 2 review fixes: a stop that holds, the guards each pinned by a test, FORMS_RECIPIENTS.

const DAY = 86400e3;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const addTo = (env, form, email, token = 'tok', site = 'site-1') => dash(env, 'POST', '/cloud/forms/recipients', { site, form, email }, token);
const offIn = (mail) => (mail.text.match(/https:\/\/worker\.example\/f\/off\/[a-f0-9]{64}/) || [])[0];

test("a stop holds for the account's other forms and sites and for a form made again; the owner may ask once more after 30 days, with a new stop link, and never twice", { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  addSite(env, { id: 'site-3', repo: 'ada/two', origin: 'https://two.example' });   // a second site of acct-1
  const a = await makeForm(env);
  assert.equal((await addTo(env, a.id, 'cara@example.com')).status, 201);
  const stop = linkIn(sent.at(-1), 'stop');
  const page = await (await open(env, stop)).text();
  assert.match(page, /will not ask you for any other form of this site's owner/);
  assert.match(page, /once more after 30 days/);
  assert.match(await (await open(env, stop, 'POST')).text(), /<h1>Stopped<\/h1>/);
  assert.deepEqual(db.all('SELECT account_id, email_hash, reasked_at FROM form_stops').map(x => ({ ...x })), [{ account_id: 'acct-1', email_hash: sha('cara@example.com'), reasked_at: null }], 'a scrambled copy, never the address');
  const n0 = sent.length;
  // The same form, another form, another site of the account, and a form made again after the first is removed.
  let r = await addTo(env, a.id, 'Cara@Example.com');
  assert.deepEqual([r.status, r.json.code], [409, 'recipient_stopped_wait']);
  assert.ok(r.json.ask_again_at > Date.now() + 29 * DAY && /once more from/.test(r.json.error), r.text);
  const b = (await dash(env, 'POST', '/cloud/forms', { site: 'site-3', form: { name: 'Other', fields: CONTACT } })).json.form;
  assert.equal((await addTo(env, b.id, 'cara@example.com', 'tok', 'site-3')).json.code, 'recipient_stopped_wait');
  await dash(env, 'POST', '/cloud/forms/remove', { site: 'site-1', form: a.id });
  assert.equal(db.all('SELECT * FROM form_recipients').length, 0);
  const a2 = await makeForm(env);
  assert.equal((await addTo(env, a2.id, 'cara@example.com')).json.code, 'recipient_stopped_wait');
  assert.equal(sent.length, n0, 'nothing sent');
  // Another account is another owner: its ask goes out.
  const bobs = (await dash(env, 'POST', '/cloud/forms', { site: 'site-2', form: { name: 'Shop', fields: CONTACT } }, 'bob')).json.form;
  assert.equal((await addTo(env, bobs.id, 'cara@example.com', 'bob', 'site-2')).status, 201);

  // 30 days on: one more ask, which says it is the last.
  db.exec('UPDATE form_stops SET stopped_at = stopped_at - ?', 31 * DAY);
  r = await addTo(env, b.id, 'cara@example.com', 'tok', 'site-3');
  assert.equal(r.status, 201, r.text);
  assert.match(sent.at(-1).text, /This is the last time/);
  assert.match(await (await open(env, linkIn(sent.at(-1), 'stop'))).text(), /they can never ask again\./, 'the stop page after the one more ask says so');
  assert.ok(db.all("SELECT reasked_at FROM form_stops WHERE account_id = 'acct-1'")[0].reasked_at > 0);
  // Never twice: not on another form, not after another 30 days.
  db.exec('UPDATE form_stops SET stopped_at = stopped_at - ?', 31 * DAY);
  r = await addTo(env, a2.id, 'cara@example.com');
  assert.deepEqual([r.status, r.json.code, r.json.ask_again_at], [409, 'recipient_stopped', null]);

  // Asked once more on the form it stopped: the old stop link (perhaps quoted in a reply) no longer works.
  assert.equal((await addTo(env, a2.id, 'dee@example.com')).status, 201);
  const deeStop = linkIn(sent.at(-1), 'stop');
  await open(env, deeStop, 'POST');
  db.exec('UPDATE form_stops SET stopped_at = stopped_at - ? WHERE email_hash = ?', 31 * DAY, sha('dee@example.com'));
  db.exec("UPDATE gates SET n = 0 WHERE key LIKE 'frcpt-again:%'");
  r = await addTo(env, a2.id, 'dee@example.com');
  assert.deepEqual([r.status, r.json.recipient.state, r.json.recipient.ask_again_at], [200, 'waiting', null], r.text);
  const deeNew = linkIn(sent.at(-1), 'stop');
  assert.ok(deeNew && deeNew !== deeStop);
  assert.equal((await open(env, deeStop)).status, 404);
  // Confirming lifts the stop: they said yes. The mark of the once-more ask stays, with no stop.
  assert.equal((await open(env, linkIn(sent.at(-1), 'confirm'), 'POST')).status, 200);
  assert.deepEqual(db.all('SELECT stopped_at, reasked_at > 0 AS asked FROM form_stops WHERE email_hash = ?', sha('dee@example.com')).map(x => ({ ...x })), [{ stopped_at: null, asked: 1 }]);
  // The five-minute job removes the stops of an account that is gone.
  db.exec("INSERT INTO form_stops (account_id, email_hash, stopped_at) VALUES ('acct-gone', 'h', 1)");
  assert.equal((await pruneForms(env)).stops_removed, 1);
});

test('a confirm link works for 7 days: pressed at 7 days and 1 ms it changes nothing', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  await addTo(env, form.id, 'cara@example.com');
  const confirm = linkIn(sent.at(-1), 'confirm');
  db.exec('UPDATE form_recipients SET asked_at = ?', Date.now() - 7 * DAY - 1);
  assert.equal((await open(env, confirm, 'POST')).status, 404);
  assert.equal(db.all('SELECT confirmed_at FROM form_recipients')[0].confirmed_at, null);
  db.exec('UPDATE form_recipients SET asked_at = ?', Date.now() - 7 * DAY + 60e3);
  assert.equal((await open(env, confirm, 'POST')).status, 200, 'inside the 7 days it works');
});

test('eight links a day to one address, counted with the sign-in links: the ninth is refused, and each count refuses on its own', { skip: d1Skip }, async () => {
  const { env, sent, kv, db } = world();
  const forms = [];
  for (let i = 0; i < 9; i++) forms.push(await makeForm(env));
  for (let i = 0; i < 8; i++) {
    db.exec("DELETE FROM gates WHERE key LIKE 'frcpt-month:%'");   // the three in 30 days from one account are tested on their own
    assert.equal((await addTo(env, forms[i].id, 'dan@example.com')).status, 201, `link ${i + 1}`);
  }
  db.exec("DELETE FROM gates WHERE key LIKE 'frcpt-month:%'");
  const n0 = sent.length;
  let r = await addTo(env, forms[8].id, 'dan@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [429, 'recipient_asked_often', n0]);
  assert.equal((await kv.get(`ecountday:${sha('dan@example.com')}`, 'json')).n, 8, 'the sign-in links see these');
  // The count address.js keeps in the database, alone.
  for (let i = 0; i < 8; i++) await take(db, `addr-links:${sha('eve@example.com')}`, { most: 8, until: Date.now() + DAY });
  r = await addTo(env, forms[0].id, 'eve@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [429, 'recipient_asked_often', n0]);
  // The sign-in links' count in the key-value store, alone; the database counts taken are handed back.
  await kv.put(`ecountday:${sha('fay@example.com')}`, JSON.stringify({ n: 8, until: Date.now() + DAY }));
  r = await addTo(env, forms[0].id, 'fay@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [429, 'recipient_asked_often', n0]);
  assert.equal(db.all('SELECT n FROM gates WHERE key = ?', `addr-links:${sha('fay@example.com')}`)[0]?.n || 0, 0);
});

test('twenty links a day from one account: the 21st is refused and nothing is sent', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  const forms = [];
  for (let i = 0; i < 5; i++) forms.push(await makeForm(env));
  for (let i = 0; i < 20; i++) assert.equal((await addTo(env, forms[i % 5].id, `p${i}@example.com`)).status, 201, `link ${i + 1}`);
  const n0 = sent.length;
  const r = await addTo(env, forms[4].id, 'p20@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [429, 'recipient_asked_often', n0]);
});

test('a hundred links an hour from the whole service: past it the owner is told to wait, and the operator hears once that hour', { skip: d1Skip }, async () => {
  const { env, sent, db } = world({ OWNER_ALERTS: 'on', NOTIFY_TO: 'op@example.com' });
  const form = await makeForm(env);
  for (let i = 0; i < 100; i++) await take(db, 'frcpt:all', { most: 100, until: Date.now() + 3600e3 });
  for (let i = 0; i < 7; i++) await take(db, `frcpt-asks:acct-1:${new Date().toISOString().slice(0, 10)}`, { most: 20, until: Date.now() + 2 * DAY });
  let r = await addTo(env, form.id, 'gus@example.com');
  assert.deepEqual([r.status, r.json.code], [429, 'recipients_busy']);
  r = await addTo(env, form.id, 'hal@example.com');
  assert.deepEqual([r.status, r.json.code], [429, 'recipients_busy']);
  assert.equal(sent.filter(m => /Subject: Kiln: form address links hit the limit of 100 an hour/.test(m.raw || '')).length, 1);
  const alert = sent.find(m => /Subject: Kiln: form address links hit the limit/.test(m.raw || '')).raw;
  assert.match(alert, /The accounts that sent the most of these links today: acct-1 \(7\)\./);
  assert.match(alert, /it takes several accounts to reach this/);
  assert.ok(!sent.some(m => m.to === 'gus@example.com' || m.to === 'hal@example.com'));
});

test("Remove is scoped by form: another account naming its own site and form with this account's address id removes nothing", { skip: d1Skip }, async () => {
  const { env, db } = world();
  const form = await makeForm(env);
  await addTo(env, form.id, 'cara@example.com');
  const rid = db.all('SELECT id FROM form_recipients')[0].id;
  const bobs = (await dash(env, 'POST', '/cloud/forms', { site: 'site-2', form: { name: 'Shop', fields: CONTACT } }, 'bob')).json.form;
  const r = await dash(env, 'POST', '/cloud/forms/recipients/remove', { site: 'site-2', form: bobs.id, recipient: rid }, 'bob');
  assert.deepEqual([r.status, r.json.code], [404, 'no_such_recipient']);
  assert.equal(db.all('SELECT id FROM form_recipients WHERE id = ?', rid).length, 1);
});

test('a site with no plan running sends no links', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  db.exec("UPDATE sites SET status = 'canceled', access_until = ? WHERE id = 'site-1'", Date.now() - 1000);
  const n0 = sent.length;
  const r = await addTo(env, form.id, 'cara@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [403, 'no_access', n0]);
});

test('FORMS_RECIPIENTS off: no extra address is offered, added or confirmed, entries go to the owner only, and stop links still work', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  const form = await makeForm(env);
  await addTo(env, form.id, 'cara@example.com');
  assert.equal((await open(env, linkIn(sent.at(-1), 'confirm'), 'POST')).status, 200);   // confirmed while it was on
  await addTo(env, form.id, 'dan@example.com');
  const danConfirm = linkIn(sent.at(-1), 'confirm'), danStop = linkIn(sent.at(-1), 'stop');
  env.FORMS_RECIPIENTS = 'off';
  const list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.deepEqual([list.json.recipients_on, list.json.most_recipients, list.json.forms[0].recipients], [false, 0, []]);
  const n0 = sent.length;
  const r = await addTo(env, form.id, 'eve@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [404, 'recipients_off', n0]);
  assert.equal((await open(env, danConfirm, 'POST')).status, 404);
  assert.equal((await send(env, form.id)).status, 303);
  assert.deepEqual(sent.slice(n0).map(m => m.to), ['ada@example.com'], 'the owner only');
  assert.match(await (await open(env, danStop, 'POST')).text(), /<h1>Stopped<\/h1>/);
  env.FORMS_RECIPIENTS = 'on';
  const n1 = sent.length;
  await send(env, form.id, '203.0.113.20');
  assert.deepEqual(sent.slice(n1).map(m => m.to), ['ada@example.com', 'cara@example.com'], 'on again, the confirmed address gets entries');
  assert.equal((await dash(env, 'GET', '/cloud/forms?site=site-1')).json.recipients_on, true);
});

test("the owner's stop link: pressing it tells the owner in one line, once; switching email back on makes the old link stop working", { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  await send(env, form.id);
  const off = offIn(sent.at(-1));
  assert.ok(off, sent.at(-1).text);
  const n0 = sent.length;
  await open(env, off, 'POST');
  assert.equal(sent.length, n0 + 1);
  assert.equal(sent.at(-1).to, 'ada@example.com');
  assert.match(sent.at(-1).subject, /^Entry emails switched off: Contact on club\.example$/);
  assert.match(sent.at(-1).text, /Not you\? Switch them back on/);
  await open(env, off, 'POST');
  assert.equal(sent.length, n0 + 1, 'pressed twice, told once');
  await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, fields: CONTACT, notify_owner: true } });
  assert.equal(db.all('SELECT owner_stop FROM forms WHERE id = ?', form.id)[0].owner_stop, null);
  assert.equal((await open(env, off)).status, 404);
  await send(env, form.id, '203.0.113.30');
  const next = offIn(sent.at(-1));
  assert.ok(next && next !== off);
});

test('Confirm your address is offered only where ADDRESS_CONFIRM is on; an address is one address whatever its case', { skip: d1Skip }, async () => {
  const { env, db } = world();
  db.exec("UPDATE accounts SET email_confirmed_at = NULL WHERE id = 'acct-1'");
  assert.equal((await dash(env, 'GET', '/cloud/forms?site=site-1')).json.owner_mail.can_confirm, false);
  env.ADDRESS_CONFIRM = 'on';
  assert.equal((await dash(env, 'GET', '/cloud/forms?site=site-1')).json.owner_mail.can_confirm, true);
  const form = await makeForm(env);
  db.exec("INSERT INTO form_recipients (form_id, site_id, email, asked_at, stop_token, created_at) VALUES (?, 'site-1', 'A@x.example', 1, 't1', 1)", form.id);
  assert.throws(() => db.exec("INSERT INTO form_recipients (form_id, site_id, email, asked_at, stop_token, created_at) VALUES (?, 'site-1', 'a@x.example', 1, 't2', 1)", form.id), /UNIQUE/);
});

// Stage 2b review fixes.
const stopPress = async (env, link) => assert.match(await (await open(env, link, 'POST')).text(), /<h1>(Already s|S)topped<\/h1>/);
const ago = (db, email, days) => db.exec('UPDATE form_stops SET stopped_at = stopped_at - ? WHERE email_hash = ?', days * DAY, sha(email));

test('the once-more ask is made once per account and address, ever: stop, once more, confirm, stop again, and 30 days later it is refused', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const a = await makeForm(env);
  await addTo(env, a.id, 'cara@example.com');
  await stopPress(env, linkIn(sent.at(-1), 'stop'));
  ago(db, 'cara@example.com', 31);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  assert.equal((await addTo(env, a.id, 'cara@example.com')).status, 200);
  assert.match(sent.at(-1).text, /This is the last time/);
  assert.equal((await open(env, linkIn(sent.at(-1), 'confirm'), 'POST')).status, 200);
  // Confirmed, then stopped again: the page says it is final, and it is.
  const again = linkIn(sent.at(-1), 'stop');
  assert.match(await (await open(env, again)).text(), /once more already, so they can never ask again\./);
  await stopPress(env, again);
  ago(db, 'cara@example.com', 31);
  const n0 = sent.length;
  const r = await addTo(env, a.id, 'cara@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [409, 'recipient_stopped', n0]);
  const b = (await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { name: 'Two', fields: CONTACT } })).json.form;
  assert.equal((await addTo(env, b.id, 'cara@example.com')).json.code, 'recipient_stopped');
  assert.equal(sent.length, n0);
  const list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.equal(list.json.forms[0].recipients[0].ask_again_at, null, 'the dashboard offers no once-more ask');
});

test("a once-more ask made through another form: the dashboard offers none on the first form, the route refuses one, and a third form's stop page says never", { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const [a, b, c] = [await makeForm(env), await makeForm(env), await makeForm(env)];
  await addTo(env, c.id, 'cara@example.com');
  assert.equal((await open(env, linkIn(sent.at(-1), 'confirm'), 'POST')).status, 200);
  const cStop = linkIn(sent.at(-1), 'stop');
  await addTo(env, a.id, 'cara@example.com');
  await stopPress(env, linkIn(sent.at(-1), 'stop'));
  ago(db, 'cara@example.com', 31);
  let list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.ok(list.json.forms.find(f => f.id === a.id).recipients[0].ask_again_at < Date.now(), 'before: offered');
  assert.equal((await addTo(env, b.id, 'cara@example.com')).status, 201);
  assert.match(sent.at(-1).text, /This is the last time/);
  list = await dash(env, 'GET', '/cloud/forms?site=site-1');
  assert.equal(list.json.forms.find(f => f.id === a.id).recipients[0].ask_again_at, null, 'after: not offered on the first form');
  const n0 = sent.length;
  const r = await addTo(env, a.id, 'cara@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [409, 'recipient_stopped', n0]);
  const page = await (await open(env, cStop)).text();
  assert.match(page, /once more already, so they can never ask again\./);
  assert.doesNotMatch(page, /once more after 30 days/);
});

test('two once-more asks at the same moment send one: the ask is claimed before anything is sent', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const [a, b, c] = [await makeForm(env), await makeForm(env), await makeForm(env)];
  await addTo(env, a.id, 'cara@example.com');
  await stopPress(env, linkIn(sent.at(-1), 'stop'));
  ago(db, 'cara@example.com', 31);
  const n0 = sent.length;
  const both = await Promise.all([addTo(env, b.id, 'cara@example.com'), addTo(env, c.id, 'cara@example.com')]);
  assert.deepEqual(both.map(r => r.status).sort(), [201, 409], both.map(r => r.text).join(' | '));
  assert.equal(sent.slice(n0).filter(m => /This is the last time/.test(m.text)).length, 1);
  // The same, with the read made before another request's claim: refused, nothing sent, nothing left changed.
  db.exec('UPDATE form_stops SET reasked_at = ?', Date.now());
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  const real = env.kiln_cloud.prepare.bind(env.kiln_cloud);
  env.kiln_cloud.prepare = (sql) => (/^SELECT stopped_at, reasked_at FROM form_stops/.test(sql)
    ? { bind: () => ({ first: async () => ({ stopped_at: Date.now() - 31 * DAY, reasked_at: null }) }) } : real(sql));
  const n1 = sent.length;
  const r = await addTo(env, a.id, 'cara@example.com');
  env.kiln_cloud.prepare = real;
  assert.deepEqual([r.status, r.json.code, sent.length], [409, 'recipient_stopped', n1]);
  assert.ok(db.all('SELECT stopped_at FROM form_recipients WHERE form_id = ?', a.id)[0].stopped_at > 0, 'the stopped row is left stopped');
});

test('three links to one address from one account in any 30 days; the email says so, and the fourth waits', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const forms = [];
  for (let i = 0; i < 4; i++) forms.push(await makeForm(env));
  for (let i = 0; i < 3; i++) assert.equal((await addTo(env, forms[i].id, 'kim@example.com')).status, 201, `link ${i + 1}`);
  assert.match(sent.at(-1).text, /do nothing\. You will get no entries, and Kiln will send you at most two more emails like this one for this site's owner in the next 30 days\./);
  const n0 = sent.length;
  let r = await addTo(env, forms[3].id, 'kim@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [429, 'recipient_asked_month', n0]);
  assert.ok(r.json.again_at > Date.now() + 29 * DAY && /three of these links for your forms in the last 30 days\. It can send another from /.test(r.json.error), r.text);
  // Remove and add, or Send again after ten minutes: the same count.
  const kim = db.all("SELECT id FROM form_recipients WHERE email = 'kim@example.com' AND form_id = ?", forms[0].id)[0].id;
  assert.equal((await dash(env, 'POST', '/cloud/forms/recipients/remove', { site: 'site-1', form: forms[0].id, recipient: kim })).status, 200);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  assert.equal((await addTo(env, forms[0].id, 'kim@example.com')).json.code, 'recipient_asked_month');
  assert.equal((await addTo(env, forms[1].id, 'kim@example.com')).json.code, 'recipient_asked_month');
  assert.equal(sent.length, n0);
  // Another account is another owner; and 30 days after the first link, one more may go.
  const bobs = (await dash(env, 'POST', '/cloud/forms', { site: 'site-2', form: { name: 'Shop', fields: CONTACT } }, 'bob')).json.form;
  assert.equal((await addTo(env, bobs.id, 'kim@example.com', 'bob', 'site-2')).status, 201);
  db.exec("UPDATE gates SET until = ? WHERE key LIKE 'frcpt-month:acct-1:%:0'", Date.now() - 1);
  assert.equal((await addTo(env, forms[3].id, 'kim@example.com')).status, 201);
});

test('a send that fails leaves the row as it was: a new address is not kept, a once-more ask is not used and the old stop link still works', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  const ok = env.NOTIFY;
  env.NOTIFY = { send: async () => { throw new Error('down'); } };
  let r = await addTo(env, form.id, 'cara@example.com');
  assert.deepEqual([r.status, r.json.code], [503, 'not_sent']);
  assert.equal(db.all('SELECT * FROM form_recipients').length, 0, 'not kept as waiting');
  env.NOTIFY = ok;
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  assert.equal((await addTo(env, form.id, 'cara@example.com')).status, 201);
  const stop = linkIn(sent.at(-1), 'stop');
  await stopPress(env, stop);
  ago(db, 'cara@example.com', 31);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  const was = db.all('SELECT * FROM form_recipients')[0];
  env.NOTIFY = { send: async () => { throw new Error('down'); } };
  r = await addTo(env, form.id, 'cara@example.com');
  env.NOTIFY = ok;
  assert.deepEqual([r.status, r.json.code], [503, 'not_sent']);
  assert.deepEqual({ ...db.all('SELECT * FROM form_recipients')[0] }, { ...was });
  assert.equal(db.all('SELECT reasked_at FROM form_stops')[0].reasked_at, null, 'the once-more ask is not used up');
  assert.match(await (await open(env, stop)).text(), /<h1>Already stopped<\/h1>/);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  assert.equal((await addTo(env, form.id, 'cara@example.com')).status, 200, 'it can still be made');
});

test('an old stop link says only that it no longer works, not that the form was removed; Remove on a database without 0042 is refused', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  await addTo(env, form.id, 'cara@example.com');
  const stop = linkIn(sent.at(-1), 'stop');
  await stopPress(env, stop);
  ago(db, 'cara@example.com', 31);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-again:%'");
  assert.equal((await addTo(env, form.id, 'cara@example.com')).status, 200);
  const old = await open(env, stop);
  assert.equal(old.status, 404);
  const words = await old.text();
  assert.match(words, /If emails still come from this form, the newest one has a link that works\./);
  assert.doesNotMatch(words, /removed/);

  const files = schemaFiles();
  const before = world({ d1: { upTo: files.findIndex(f => f.endsWith('0042_form_recipients.sql')) } });
  const f2 = await makeForm(before.env);
  const r = await dash(before.env, 'POST', '/cloud/forms/recipients/remove', { site: 'site-1', form: f2.id, recipient: 1 });
  assert.deepEqual([r.status, r.json.ok, r.json.code], [503, undefined, 'not_ready']);
});

test('FORMS off: the address in use but never confirmed, given again, is sent nothing, as before forms', { skip: d1Skip }, async () => {
  const { env, sent, db } = world({ ADDRESS_CONFIRM: 'on', FORMS: 'off' });
  db.exec("UPDATE accounts SET email_confirmed_at = NULL WHERE id = 'acct-1'");
  const r = await dash(env, 'POST', '/cloud/account', { email: 'ada@example.com' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.json.email, r.json.pending, sent.length], ['ada@example.com', null, 0]);
});

test('a site in its free days with no card sends no confirm links; with a card on file, or a paid plan, it does', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const form = await makeForm(env);
  db.exec("UPDATE sites SET status = 'trialing', created_at = ? WHERE id = 'site-1'", Date.now() - 86400e3);
  const n0 = sent.length;
  const r = await addTo(env, form.id, 'cara@example.com');
  assert.deepEqual([r.status, r.json.code, sent.length], [403, 'recipients_need_card', n0]);
  assert.match(r.json.error, /plan or a card on file/);
  assert.equal(db.all('SELECT id FROM form_recipients').length, 0);
  // A card taken early (CARD_EARLY): a subscription in Stripe's trial.
  db.exec("UPDATE sites SET stripe_subscription_id = 'sub_early' WHERE id = 'site-1'");
  assert.equal((await addTo(env, form.id, 'cara@example.com')).status, 201);
  // Cancelled before the first charge: no longer a card on file.
  db.exec("UPDATE sites SET status = 'canceled', access_until = ? WHERE id = 'site-1'", Date.now() + 3 * 86400e3);
  assert.equal((await addTo(env, form.id, 'dan@example.com')).json.code, 'recipients_need_card');
  db.exec("UPDATE sites SET status = 'active', stripe_subscription_id = NULL WHERE id = 'site-1'");
  assert.equal((await addTo(env, form.id, 'dan@example.com')).status, 201);
});

test('a Stop pressed at the same moment as Confirm is never undone: the stop record for the account stays', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const a = await makeForm(env);
  await addTo(env, a.id, 'cara@example.com');
  const confirm = linkIn(sent.at(-1), 'confirm');
  const h = createHash('sha256').update('cara@example.com').digest('hex');
  // The Stop (from the other link in the same email) lands after Confirm read the row and before it writes.
  const prepare = db.prepare.bind(db);
  let raced = false;
  db.prepare = (sql) => {
    if (!raced && /SET confirmed_at = \?, confirm_hash = NULL/.test(sql)) {
      raced = true;
      db.exec("UPDATE form_recipients SET stopped_at = ?, confirm_hash = NULL WHERE email = 'cara@example.com'", Date.now());
      db.exec("INSERT INTO form_stops (account_id, email_hash, stopped_at, reasked_at) VALUES ('acct-1', ?, ?, NULL)", h, Date.now());
    }
    return prepare(sql);
  };
  const r = await open(env, confirm, 'POST');
  db.prepare = prepare;
  assert.ok(raced);
  assert.equal(r.status, 404);
  assert.match(await r.text(), /no longer works/);
  assert.ok(Number(db.row('SELECT stopped_at FROM form_stops WHERE account_id = ? AND email_hash = ?', 'acct-1', h)?.stopped_at) > 0, 'the stop still holds for the account');
  assert.equal(db.row("SELECT confirmed_at FROM form_recipients WHERE email = 'cara@example.com'").confirmed_at, null);
});

test('a yes to a once-more ask on another form lifts the stop on the form where they first stopped: asked again normally, and a later stop is final', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const [a, b] = [await makeForm(env), await makeForm(env)];
  await addTo(env, a.id, 'cara@example.com');
  await stopPress(env, linkIn(sent.at(-1), 'stop'));
  ago(db, 'cara@example.com', 31);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-%'");
  assert.equal((await addTo(env, b.id, 'cara@example.com')).status, 201);
  assert.match(sent.at(-1).text, /This is the last time/);
  assert.equal((await open(env, linkIn(sent.at(-1), 'confirm'), 'POST')).status, 200);
  // Back on the first form: a plain ask, a new stop link, and nothing sent but the confirm link until Confirm.
  const oldStop = db.row('SELECT stop_token FROM form_recipients WHERE form_id = ?', a.id).stop_token;
  const r = await addTo(env, a.id, 'cara@example.com');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.recipient.state, 'waiting');
  assert.doesNotMatch(sent.at(-1).text, /This is the last time/);
  assert.notEqual(db.row('SELECT stop_token FROM form_recipients WHERE form_id = ?', a.id).stop_token, oldStop);
  assert.equal((await open(env, linkIn(sent.at(-1), 'confirm'), 'POST')).status, 200);
  assert.equal(db.row('SELECT state FROM (SELECT CASE WHEN stopped_at THEN \'stopped\' WHEN confirmed_at THEN \'confirmed\' ELSE \'waiting\' END state FROM form_recipients WHERE form_id = ?)', a.id).state, 'confirmed');
  // Stopped again: final, on that form and on any other form the account asks her for.
  await stopPress(env, linkIn(sent.at(-1), 'stop'));
  ago(db, 'cara@example.com', 31);
  const c = await makeForm(env);
  for (const f of [a, c]) assert.equal((await addTo(env, f.id, 'cara@example.com')).json.code, 'recipient_stopped');
});

test('two asks at once to stopped addresses on a full form cannot make a sixth', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  const a = await makeForm(env);
  for (const who of ['p', 'q']) { await addTo(env, a.id, `${who}@example.com`); await stopPress(env, linkIn(sent.at(-1), 'stop')); }
  for (let i = 0; i < MOST_RECIPIENTS - 1; i++) await addTo(env, a.id, `n${i}@example.com`);
  ago(db, 'p@example.com', 31); ago(db, 'q@example.com', 31);
  db.exec("UPDATE gates SET until = 0 WHERE key LIKE 'frcpt-%'");
  const both = await Promise.all(['p', 'q'].map(who => addTo(env, a.id, `${who}@example.com`)));
  assert.deepEqual(both.map(x => x.status).sort(), [200, 409]);
  assert.equal(db.row('SELECT COUNT(*) n FROM form_recipients WHERE form_id = ? AND stopped_at IS NULL', a.id).n, MOST_RECIPIENTS);
});

test('the link pages are counted for the address, as /notes/stop is: past the limit they answer 429 and read nothing', { skip: d1Skip }, async () => {
  const { env, db } = world();
  let calls = 0;
  env.RL = { limit: async () => ({ success: ++calls <= 2 }) };
  const link = (kind) => `https://worker.example/f/${kind}/${'d'.repeat(64)}`;
  assert.equal((await open(env, link('stop'))).status, 404);
  assert.equal((await open(env, link('off'))).status, 404);
  const prepare = db.prepare.bind(db); let reads = 0;
  db.prepare = (sql) => { reads++; return prepare(sql); };
  for (const kind of ['confirm', 'stop', 'off']) assert.equal((await open(env, link(kind))).status, 429);
  db.prepare = prepare;
  assert.equal(reads, 0);
  assert.equal(calls, 5);
});

test('a database without migration 0043 (forms.fields_prev): a form is changed and takes entries as before', { skip: d1Skip }, async () => {
  const files = schemaFiles();
  const { env, db } = world({ d1: { upTo: files.findIndex(f => f.endsWith('0043_form_fields_prev.sql')) } });
  assert.equal(db.row("SELECT COUNT(*) AS n FROM pragma_table_info('forms') WHERE name = 'fields_prev'").n, 0);
  const form = await makeForm(env);
  const r = await dash(env, 'POST', '/cloud/forms', { site: 'site-1', form: { id: form.id, name: 'Contact', fields: [...CONTACT, { name: 'extra', label: 'Extra', type: 'text' }] } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.form.fields.length, CONTACT.length + 1);
  const sent = await send(env, form.id);
  assert.ok(sent.status === 200 || sent.status === 303, String(sent.status));
  assert.equal(db.row(`SELECT COUNT(*) AS n FROM form_entries WHERE form_id = '${form.id}'`).n, 1);
});
