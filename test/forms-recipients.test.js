// Forms, stage 2: extra addresses for a form's entries (confirm first, a stop link in every email, five at most),
// entries from a site's other addresses, the HTML the dashboard copies, and the owner's own address confirmed by
// Kiln's link. Needs node:sqlite (Node 22).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { pruneForms, MOST_RECIPIENTS } from '../worker/forms.js';
import { confirmAddress } from '../worker/address.js';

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
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', CLOUD_DASHBOARD: 'https://app.example', ...extra,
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
  assert.deepEqual([r.status, r.json.code], [409, 'recipient_stopped']);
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
  const off = linkIn(mine, 'off');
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
  assert.equal(linkIn(sent.at(-1), 'off'), off, 'the same link stops them again');

  // It works while forms are switched off; a made-up token, or a form that is gone, says the link no longer works.
  env.FORMS = 'off';
  assert.match(await (await open(env, off)).text(), /<button type="submit">Stop<\/button>/);
  env.FORMS = 'on';
  assert.equal((await open(env, `https://worker.example/f/off/${'b'.repeat(64)}`)).status, 404);
  // A host other than FORMS_ORIGIN's answers nothing.
  env.FORMS_ORIGIN = 'https://forms.example';
  assert.equal((await open(env, off)).status, 404);
  delete env.FORMS_ORIGIN;
  assert.equal((await dash(env, 'POST', '/cloud/forms/remove', { site: 'site-1', form: form.id })).status, 200);
  assert.equal((await open(env, off, 'POST')).status, 404);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM forms WHERE id = ?', form.id)[0].n, 0);
});

test("the owner's entry email on a database without migration 0041 says to change it in the dashboard, as before", { skip: d1Skip }, async () => {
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
