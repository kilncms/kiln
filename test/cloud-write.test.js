/**
 * A note from the operator to one person (worker/operator-write.js):
 * GET /admin/cloud/write answers the draft, POST /admin/cloud/write sends
 * it once, to the address the service holds for that account, and logs it.
 * Both are for the operator only. The sending service here is a stand-in
 * that keeps what it was handed: nothing in this file writes to anyone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { addLine, TEXT_MAX, WROTE_MAX } from '../worker/customer-card.js';
import { dayWords, POSTAL } from '../worker/mail.js';
import { draftFor, writeSetup, writeNote, NOTE_MAX, SUBJECT_MAX } from '../worker/operator-write.js';

const DAY = 86400 * 1000;
const HOUR = 3600 * 1000;
const OP = 'op-token';
const HOSTILE = '<script>alert(1)</script><img src=x onerror=alert(1)>"><b>';
const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const sendId = (n) => `note-${String(n).padStart(4, '0')}-abcdefgh`;

/**
 * The operator (acct-op) and three customers: ada (acct-1, no name), ben
 * (acct-ben, "Ben Example", one site whose free days end in a day and a
 * half) and eve (acct-eve, a GitHub login and no address). `sent` is every
 * message the sending service was handed.
 */
function world(extra = {}) {
  const kv = fakeKV();
  const sent = [];
  const notify = { fail: false, async send(message) { if (notify.fail) throw new Error('the sending service said no'); sent.push(message); return { messageId: `m-${sent.length}` }; } };
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on', CLOUD_DASHBOARD: 'https://app.example',
    NOTIFY: notify, CUSTOMER_MAIL_FROM: 'cloud@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', OPERATOR_NAME: 'Olive Operator', ...extra,
  });
  const now = Date.now();
  addAccount(env, { id: 'acct-op', github_login: 'operator', email: 'op@example.com', created_at: now - 90 * DAY });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', name: 'Ben Example', created_at: now - 6 * DAY, last_seen: now - HOUR });
  addAccount(env, { id: 'acct-eve', github_login: 'eve-example', created_at: now - 10 * DAY, last_seen: now - HOUR });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:renamed', JSON.stringify({ account_id: 'acct-ben', login: 'operator', uid: 999, gh: 'gho_x' }));
  kv.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_ada' }));
  addSite(env, { id: 'site-1', repo: 'ada/club', origin: 'https://club.example', status: 'active', created_at: now - 20 * DAY, kept: 1, last_publish: now - DAY });
  const benSite = addSite(env, { id: 'site-ben', account_id: 'acct-ben', repo: 'ben-example/shop', origin: 'https://shop.example/', status: 'trialing', created_at: now - 5.5 * DAY, prepared_at: 5, firstpass_at: 6 });
  return { env, kv, now, sent, notify, benSite };
}

async function call(env, method, path, { body, token = OP } = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
  const res = await worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  const text = await res.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: res.status, body: parsed };
}
const draft = (env, query, token = OP) => call(env, 'GET', `/admin/cloud/write?${query}`, { token });
const NOTE = { account_id: 'acct-ben', site_id: 'site-ben', kind: 'trial_ending', subject: 'Need more time?', text: 'Hi Ben,\n\nYour trial ends soon.\n\nOlive', via: 'kiln' };
const write = (env, over = {}, token = OP) => call(env, 'POST', '/admin/cloud/write', { body: { ...NOTE, send_id: sendId(1), ...over }, token });
const lines = (env, account = 'acct-ben') => env.kiln_cloud.db.prepare('SELECT kind, text, "by", via, site_id, send_key, told_at FROM customer_log WHERE account_id = ? ORDER BY id').all(account).map(r => ({ ...r }));
const wrote = (env) => env.kiln_cloud.db.prepare('SELECT account_id, site_id, kind, "by", detail FROM activity WHERE kind = \'operator_wrote\' ORDER BY rowid').all().map(r => ({ ...r }));
const everything = (env) => JSON.stringify(['customer_card', 'customer_log', 'activity'].map(t => env.kiln_cloud.db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));

test('write: whether a note can be sent from here, and as whom', () => {
  const NOTIFY = { send: async () => ({}) };
  const on = { kiln_cloud: {}, CUSTOMER_CARD: 'on', NOTIFY, CUSTOMER_MAIL_FROM: 'cloud@example.com', OPERATOR_NAME: 'Olive Operator' };
  assert.deepEqual(writeSetup(on), { send: true, from: 'Olive Operator <cloud@example.com>', name: 'Olive Operator' });
  assert.deepEqual(writeSetup({ ...on, OPERATOR_MAIL_FROM: 'olive@example.com' }), { send: true, from: 'Olive Operator <olive@example.com>', name: 'Olive Operator' }, 'the operator\'s own address comes first');
  assert.deepEqual(writeSetup({ ...on, OPERATOR_NAME: undefined }), { send: true, from: 'Kiln <cloud@example.com>', name: null }, 'with no name the note goes as Kiln, unsigned');
  assert.deepEqual(writeSetup({ ...on, OPERATOR_NAME: ' Olive\r\nBcc: <x@example.com> "Operator" ' }), { send: true, from: 'Olive Bcc: x@example.com Operator <cloud@example.com>', name: 'Olive Bcc: x@example.com Operator' }, 'a name is one line with nothing a header could be bent with');
  assert.deepEqual(writeSetup({ ...on, NOTIFY: undefined }), { send: false, from: null, name: 'Olive Operator' }, 'no sending service');
  assert.deepEqual(writeSetup({ ...on, CUSTOMER_MAIL_FROM: undefined }), { send: false, from: null, name: 'Olive Operator' }, 'no address to send from');
  assert.deepEqual(writeSetup({ ...on, CUSTOMER_MAIL_FROM: 'not an address', OPERATOR_MAIL_FROM: 'a@b' }), { send: false, from: null, name: 'Olive Operator' });
  assert.deepEqual(writeSetup({ ...on, CUSTOMER_CARD: 'off' }), { send: false, from: null, name: 'Olive Operator' }, 'with no log kept, one press could not be held to one send');
  assert.deepEqual(writeSetup(undefined), { send: false, from: null, name: null });
});

test('write: both routes are refused to the signed out, a customer, a Google or email sign-in with the operator\'s GitHub id, and an unknown session; nothing is sent, read or written', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await addLine(env, { account_id: 'acct-ben', kind: 'asked', text: 'Can I edit the footer?', by: 'person' });
  const before = everything(env);
  await quiet(async () => {
    for (const token of [null, 'ada', 'google', 'email', 'renamed', 'nobody-has-this-token']) {
      const got = await draft(env, 'account=acct-ben&site=site-ben&kind=trial_ending', token);
      assert.equal(got.status, 403, `GET as ${token}`);
      assert.deepEqual(got.body, { error: 'forbidden' });
      for (const via of ['kiln', 'mail']) {
        const posted = await write(env, { via, about_log_id: 1 }, token);
        assert.equal(posted.status, 403, `POST ${via} as ${token}`);
        assert.deepEqual(posted.body, { error: 'forbidden' });
      }
    }
    // A customer cannot write to themself or to anyone else through it either.
    assert.equal((await write(env, { account_id: 'acct-1', site_id: 'site-1' }, 'ada')).status, 403);
  });
  assert.equal(sent.length, 0, 'nothing was sent');
  assert.equal(everything(env), before, 'nothing was written');
});

test('write: the draft for a person is filled from their account and site, with whom it goes to and from', { skip: d1Skip }, async () => {
  const { env, now, benSite, sent } = world();
  await quiet(async () => {
    const { status, body } = await draft(env, 'account=acct-ben&site=site-ben&kind=trial_ending');
    assert.equal(status, 200);
    const facts = { first: 'Ben', operator: 'Olive', operator_name: 'Olive Operator', site_label: 'ben-example/shop', site_origin: 'https://shop.example', editor_link: 'https://shop.example/kiln', day: dayWords(benSite.created_at + 7 * DAY), stops_day: null, paid_until: null, free_cancel: false, free_until: null, price: '$4.99', dashboard: 'https://app.example', published: false, hosted: false, told: null, asked: null };
    assert.deepEqual(body, {
      ok: true, recording: true, to: 'ben@example.com', login: 'ben-example', can_send: true, from: 'Olive Operator <cloud@example.com>', reply_to: 'hello@example.com',
      kind: 'trial_ending',
      kinds: [{ kind: 'blank', label: 'A blank note' }, { kind: 'say_hello', label: 'Say hello' }, { kind: 'not_published', label: 'Try one change' }, { kind: 'trial_ending', label: 'Trial ending' }, { kind: 'check_in', label: 'Check in' }],
      ...draftFor('trial_ending', facts), facts, site_id: 'site-ben',
    });
    assert.equal(body.subject, 'Need more time?');
    assert.match(body.text, /^Hi Ben,\n\nYour trial ends on \w+, \w+ \d+, and it looks like you haven't published a change yet\. That's fine\.\n\n/);
    assert.match(body.text, /\n\nOlive$/);
    // With no site named it is their own site; with no kind, a note from scratch.
    const plain = (await draft(env, 'account=acct-ben')).body;
    assert.deepEqual([plain.kind, plain.site_id, plain.subject, plain.text], ['blank', 'site-ben', '', 'Hi Ben,\n\n\n\nOlive']);
    // The draft the list asked for is always among the ones to pick from.
    assert.ok((await draft(env, 'account=acct-ben&kind=come_back')).body.kinds.some(k => k.kind === 'come_back'));
    // "Come back" quotes only what the person said on leaving. What they came for was said on another day: it is never
    // quoted as said on leaving, and with no leaving note the square brackets stay for the operator to fill.
    const card = (cameFor, leftNote) => env.kiln_cloud.exec('INSERT INTO customer_card (account_id, came_for, left_note, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET came_for = excluded.came_for, left_note = excluded.left_note', 'acct-ben', cameFor, leftNote, now);
    card('a shop for my club', null);
    const noNote = (await draft(env, 'account=acct-ben&kind=come_back')).body;
    assert.equal(noNote.facts.told, null);
    assert.match(noNote.text, /^Hi Ben,\n\nWhen your Kiln trial ended, you told me "\[what they told you\]"\. I've fixed that: \[what changed\]\./);
    assert.equal(noNote.text.includes('a shop for my club'), false, 'what they came for is not quoted as said on leaving');
    card('a shop for my club', 'I could not change the menu');
    const withNote = (await draft(env, 'account=acct-ben&kind=come_back')).body;
    assert.equal(withNote.facts.told, 'I could not change the menu');
    assert.match(withNote.text, /you told me "I could not change the menu"\. I've fixed that/);
    assert.equal(withNote.text.includes('a shop for my club'), false);
    env.kiln_cloud.exec('DELETE FROM customer_card WHERE account_id = ?', 'acct-ben');
    // The first-publish note greets like every other.
    assert.match((await draft(env, 'account=acct-ben&kind=first_publish')).body.text, /^Hi Ben!\n\nI saw that your first change on ben-example\/shop is live\./);
    // A person with no name is greeted without one; a site Kiln keeps is opened from the dashboard.
    const ada = (await draft(env, 'account=acct-1&kind=not_published')).body;
    assert.equal(ada.to, 'ada@example.com');
    assert.match(ada.text, /^Hi there!\n\nada\/club is set up in Kiln and ready to edit\./);
    assert.match(ada.text, /and press Publish:\nhttps:\/\/app\.example\n\n/);
    assert.equal(ada.facts.editor_link, 'https://app.example');
    assert.deepEqual([ada.facts.published, ada.facts.hosted, ada.facts.first], [true, true, null]);
    assert.deepEqual(ada.kinds.map(k => k.kind), ['blank', 'say_hello', 'not_published', 'first_publish', 'check_in']);
    // A person Kiln has no address for: nothing can be sent, and the answer says how they can be reached.
    const eve = (await draft(env, 'account=acct-eve&kind=not_set_up')).body;
    assert.deepEqual([eve.to, eve.login, eve.can_send, eve.site_id], [null, 'eve-example', false, null]);
    assert.deepEqual(eve.kinds.map(k => k.kind), ['blank', 'say_hello', 'not_set_up', 'check_in']);
    assert.equal(eve.subject, 'Adding your site to Kiln');
    // What they asked for goes into "it's live", in their words, and only when it is theirs.
    const theirs = await addLine(env, { account_id: 'acct-ben', kind: 'asked', text: `Can I edit the footer? ${HOSTILE}`, by: 'person', at: now });
    const adas = await addLine(env, { account_id: 'acct-1', kind: 'asked', text: 'A darker theme', by: 'person', at: now });
    const live = (await draft(env, `account=acct-ben&kind=its_live&about=${theirs.id}`)).body;
    assert.equal(live.text.includes(`You asked: "Can I edit the footer? ${HOSTILE}". It's live now: [what changed, in a sentence].`), true, 'their words as they wrote them, as text');
    assert.ok((await draft(env, 'account=acct-ben')).body.kinds.some(k => k.kind === 'its_live'), 'someone who asked for something can be told it is live');
    // The draft takes the line under the name the send takes it by, `about_log_id`, and the older `about` still works.
    const byName = (await draft(env, `account=acct-ben&kind=its_live&about_log_id=${theirs.id}`)).body;
    assert.deepEqual([byName.subject, byName.text], [live.subject, live.text], 'about_log_id gives the same draft as about');
    assert.deepEqual([(await draft(env, `account=acct-ben&kind=its_live&about_log_id=${adas.id}`)).body.code, (await draft(env, 'account=acct-ben&kind=its_live&about_log_id=x')).body.code], ['bad_line', 'bad_line'], 'somebody else\'s line, or no line, is refused under the new name too');
    for (const [query, code] of [
      [`account=acct-ben&kind=its_live&about=${adas.id}`, 'bad_line'], ['account=acct-ben&kind=its_live&about=999', 'bad_line'], ['account=acct-ben&kind=its_live&about=x', 'bad_line'],
      ['account=acct-ben&site=site-1', 'not_their_site'], ['account=acct-ben&kind=newsletter', 'bad_kind'], ['account=nobody', 'no_such_account'], ['kind=blank', 'no_such_account'],
    ]) {
      const r = await draft(env, query);
      assert.deepEqual([r.status, r.body.code], [400, code], query);
      assert.equal(typeof r.body.error, 'string');
    }
  });
  // On a service with no operator's name the draft is unsigned; with no sending service it can only be logged.
  const bare = world({ OPERATOR_NAME: undefined, NOTIFY: undefined });
  await quiet(async () => {
    const { body } = await draft(bare.env, 'account=acct-ben&kind=say_hello');
    assert.equal(body.text, 'Hi Ben!\n\nThank you for signing up for Kiln!\n\nI\'d love to hear what you\'re hoping to do with Kiln. Knowing that helps me make sure it works well for you.\n\nWhen you\'re ready, the wizard on your Kiln account page will guide you through adding your site:\nhttps://app.example\n\nIf you have any questions along the way, please reply to this email. It comes straight to me.\n\nThanks again for taking the time to explore Kiln!');
    assert.deepEqual([body.to, body.can_send, body.from, body.reply_to], ['ben@example.com', false, null, null]);
  });
  assert.equal(sent.length, 0, 'reading a draft sends nothing');
});

test('write: Send from Kiln sends exactly one plain-text email to the account\'s own address, logs it, and the person leaves the list', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await quiet(async () => {
    const before = await call(env, 'GET', '/admin/cloud/overview');
    assert.deepEqual(before.body.write, { send: true, from: 'Olive Operator <cloud@example.com>', name: 'Olive Operator' });
    assert.deepEqual(before.body.needs_you.filter(n => n.account_id === 'acct-ben').map(n => [n.kind, n.draft]), [['trial_ending', 'trial_ending']]);
    const text = `Hi Ben,\n\n  Your trial ends soon. ${HOSTILE}\n\nOlive\n`;
    // A `to` in the request is not looked at: the address is the one the service holds for the account.
    const { status, body } = await write(env, { text, subject: 'Need more\r\nBcc: other@example.com time?', to: 'other@example.com', address: 'other@example.com', from: 'other@example.com', reply_to: 'other@example.com' });
    assert.equal(status, 200);
    assert.equal(sent.length, 1, 'one message');
    assert.deepEqual(sent[0], { to: 'ben@example.com', from: { email: 'cloud@example.com', name: 'Olive Operator' }, replyTo: 'hello@example.com', subject: 'Need more Bcc: other@example.com time?', text: `${text}\n\n${POSTAL}` });
    assert.equal('html' in sent[0], false, 'plain text only');
    assert.deepEqual({ ...body, line: { ...body.line, id: 0, at: 0 } }, { ok: true, sent: true, line: { id: 0, at: 0, kind: 'wrote', text: `Need more Bcc: other@example.com time?\n\n${text}`, by: 'operator', via: 'kiln', site_id: 'site-ben', told_at: null } });
    assert.deepEqual(lines(env), [{ kind: 'wrote', text: `Need more Bcc: other@example.com time?\n\n${text}`, by: 'operator', via: 'kiln', site_id: 'site-ben', send_key: sendId(1), told_at: null }]);
    assert.deepEqual(wrote(env), [{ account_id: 'acct-ben', site_id: 'site-ben', kind: 'operator_wrote', by: 'operator', detail: '{"way":"kiln","mail":"personal"}' }]);
    assert.equal(/trial ends soon|Need more/.test(JSON.stringify(env.kiln_cloud.db.prepare('SELECT * FROM activity').all())), false, 'the activity record says the operator wrote, never what');
    // The card says so, and the line about this person has left the list.
    const page = await call(env, 'GET', '/admin/cloud/customer?account=acct-ben');
    assert.deepEqual([page.body.card.written, page.body.card.last_contact.kind, page.body.card.last_contact.via], [true, 'wrote', 'kiln']);
    const after = await call(env, 'GET', '/admin/cloud/overview');
    assert.deepEqual(after.body.needs_you.filter(n => n.account_id === 'acct-ben'), []);
  });
});

test('write: one press sends once: the same note again, or another to the same person within ten seconds, is answered "already sent" and nothing more goes out', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await quiet(async () => {
    assert.equal((await write(env)).status, 200);
    // The same press again (a double tap, a retry after a lost answer).
    for (const via of ['kiln', 'mail']) {
      const again = await write(env, { via });
      assert.deepEqual([again.status, again.body.code], [409, 'already_sent'], via);
    }
    // Another note to the same person a moment later.
    const second = await write(env, { send_id: sendId(2), subject: 'One more thing' });
    assert.deepEqual([second.status, second.body.code, typeof second.body.error], [409, 'already_sent', 'string']);
    assert.equal(sent.length, 1);
    assert.equal(lines(env).length, 1);
    assert.equal(wrote(env).length, 1);
    // To another person it goes: the ten seconds are about one person.
    assert.equal((await write(env, { account_id: 'acct-1', site_id: 'site-1', send_id: sendId(3) })).status, 200);
    assert.deepEqual(sent.map(m => m.to), ['ben@example.com', 'ada@example.com']);
    // Ten seconds on, a second note to the first person goes too. A moment less, it does not.
    env.kiln_cloud.exec('UPDATE customer_log SET at = ? WHERE account_id = ?', Date.now() - 9000, 'acct-ben');
    assert.equal((await write(env, { send_id: sendId(2) })).status, 409);
    env.kiln_cloud.exec('UPDATE customer_log SET at = ? WHERE account_id = ?', Date.now() - 10001, 'acct-ben');
    assert.equal((await write(env, { send_id: sendId(2), subject: 'One more thing' })).status, 200);
    assert.equal(sent.length, 3);
    assert.equal(sent[2].subject, 'One more thing');
  });
  // The ten seconds to the millisecond, with the moment given.
  const at = world();
  const t = Date.now();
  assert.equal((await writeNote(at.env, { ...NOTE, send_id: sendId(1) }, { now: t })).status, 200);
  assert.equal((await writeNote(at.env, { ...NOTE, send_id: sendId(2) }, { now: t + 9999 })).status, 409);
  assert.equal((await writeNote(at.env, { ...NOTE, send_id: sendId(2) }, { now: t + 10000 })).status, 200);
  assert.equal(at.sent.length, 2);
  // Two presses in the same moment: the same note twice, and two different notes to one person.
  const same = world();
  const both = await quiet(() => Promise.all([write(same.env), write(same.env)]));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  assert.equal(same.sent.length, 1);
  assert.equal(lines(same.env).length, 1);
  const two = world();
  const pair = await quiet(() => Promise.all([write(two.env, { send_id: sendId(1) }), write(two.env, { send_id: sendId(2) })]));
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 409]);
  assert.equal(two.sent.length, 1);
  assert.equal(lines(two.env).length, 1);
  assert.equal(wrote(two.env).length, 1);
});

test('write: a send that fails leaves no line and no activity, says so, and the same note can be sent again', { skip: d1Skip }, async () => {
  const { env, sent, notify } = world();
  const asked = await addLine(env, { account_id: 'acct-ben', kind: 'asked', text: 'Can I edit the footer?', by: 'person' });
  notify.fail = true;
  await quiet(async () => {
    const failed = await write(env, { about_log_id: asked.id });
    assert.deepEqual([failed.status, failed.body.code], [502, 'send_failed']);
    assert.match(failed.body.error, /Nothing went out and nothing was logged/);
    assert.equal(sent.length, 0);
    assert.deepEqual(lines(env).map(l => [l.kind, l.told_at]), [['asked', null]], 'no line says the operator wrote, and what they asked for is not marked told');
    assert.deepEqual(wrote(env), []);
    assert.equal((await call(env, 'GET', '/admin/cloud/overview')).body.needs_you.some(n => n.account_id === 'acct-ben'), true, 'the person is still on the list');
    // The sending service is back: the same press works, at once.
    notify.fail = false;
    assert.equal((await write(env, { about_log_id: asked.id })).status, 200);
    assert.equal(sent.length, 1);
    assert.deepEqual(lines(env).map(l => l.kind), ['asked', 'wrote']);
  });
});

/** The database refuses each statement `match` picks, `times` times (always, when not given). Returns what mends it. */
function breakDatabase(env, match, times = Infinity) {
  const real = env.kiln_cloud.prepare;
  let left = times;
  env.kiln_cloud.prepare = function (sql) { if (left > 0 && match.test(sql)) { left--; throw new Error('D1_ERROR: the database is away'); } return real.call(this, sql); };
  return () => { env.kiln_cloud.prepare = real; };
}
const SECOND_LOOK = /kind = 'wrote' AND via = 'kiln' AND at > \? AND id < \?/;
const TAKE_AWAY = /^DELETE FROM customer_log WHERE id = \?/;

test('write: the database failing between the line and the send takes the line away: nothing is sent or logged, and the same press works after', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  const quietly = console.warn; console.warn = () => {};
  try {
    await quiet(async () => {
      const mend = breakDatabase(env, SECOND_LOOK);
      const failed = await write(env);
      assert.deepEqual([failed.status, failed.body.code], [502, 'send_failed']);
      assert.match(failed.body.error, /Nothing went out and nothing was logged/);
      assert.equal(sent.length, 0);
      assert.deepEqual(lines(env), [], 'no line says a note went that did not');
      assert.deepEqual(wrote(env), []);
      mend();
      // The same press, with the same number: it is not "already sent".
      assert.equal((await write(env)).status, 200);
      assert.equal(sent.length, 1);
      assert.deepEqual(lines(env).map(l => [l.kind, l.via]), [['wrote', 'kiln']]);
      assert.equal(wrote(env).length, 1);
    });
  } finally { console.warn = quietly; }
});

test('write: taking the line away is tried twice; when it cannot be taken away, the answer says the line is still there and nothing went out', { skip: d1Skip }, async () => {
  const quietly = console.warn; console.warn = () => {};
  try {
    await quiet(async () => {
      // The first try to remove the line fails, the second works: as any failed send.
      const once = world();
      once.notify.fail = true;
      breakDatabase(once.env, TAKE_AWAY, 1);
      const failed = await write(once.env);
      assert.deepEqual([failed.status, failed.body.code], [502, 'send_failed']);
      assert.deepEqual(lines(once.env), []);
      assert.deepEqual(wrote(once.env), []);
      // It never works: the answer does not say "nothing was logged".
      const never = world();
      never.notify.fail = true;
      const mend = breakDatabase(never.env, TAKE_AWAY);
      const kept = await write(never.env);
      assert.deepEqual([kept.status, kept.body.code], [500, 'line_kept']);
      assert.match(kept.body.error, /could not take back the line/);
      assert.doesNotMatch(kept.body.error, /nothing was logged/i);
      assert.equal(never.sent.length, 0);
      assert.deepEqual(lines(never.env).map(l => l.kind), ['wrote'], 'the line is there, as the answer says');
      assert.deepEqual(wrote(never.env), [], 'and no activity line says a note went');
      mend();
    });
  } finally { console.warn = quietly; }
});

test('write: "I sent it" from the operator\'s own mail sends nothing and logs the same two lines', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await quiet(async () => {
    const { status, body } = await write(env, { via: 'mail' });
    assert.equal(status, 200);
    assert.deepEqual([body.ok, body.sent, body.line.kind, body.line.via], [true, false, 'wrote', 'mail']);
    assert.deepEqual(lines(env), [{ kind: 'wrote', text: `${NOTE.subject}\n\n${NOTE.text}`, by: 'operator', via: 'mail', site_id: 'site-ben', send_key: sendId(1), told_at: null }]);
    assert.deepEqual(wrote(env), [{ account_id: 'acct-ben', site_id: 'site-ben', kind: 'operator_wrote', by: 'operator', detail: '{"way":"mail","mail":"personal"}' }]);
    assert.deepEqual([(await write(env, { via: 'mail' })).status, lines(env).length], [409, 1], 'said twice, logged once');
    // A note logged from the operator's mail is no send from Kiln: the ten seconds do not hold a second one back.
    assert.equal((await write(env, { via: 'mail', send_id: sendId(2) })).status, 200);
    assert.equal((await write(env, { via: 'kiln', send_id: sendId(3) })).status, 200);
    assert.equal(sent.length, 1);
    // A person Kiln has no address for can still be logged as written to (on GitHub, say), with no site.
    const eve = await write(env, { account_id: 'acct-eve', site_id: undefined, kind: 'not_set_up', via: 'mail', send_id: sendId(4) });
    assert.deepEqual([eve.status, eve.body.sent, eve.body.line.site_id], [200, false, null]);
    assert.equal(sent.length, 1);
  });
  // With no sending service at all, logging still works.
  const bare = world({ NOTIFY: undefined, CUSTOMER_MAIL_FROM: undefined });
  await quiet(async () => {
    assert.equal((await write(bare.env, { via: 'mail' })).status, 200);
    assert.equal(lines(bare.env).length, 1);
  });
});

test('write: a note with something missing or wrong is refused in a plain sentence, and nothing is sent or written', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  const before = everything(env);
  await quiet(async () => {
    for (const [over, status, code] of [
      [{ subject: '' }, 400, 'no_subject'], [{ subject: ' \r\n ' }, 400, 'no_subject'], [{ subject: undefined }, 400, 'no_subject'], [{ subject: 5 }, 400, 'not_text'],
      [{ text: '' }, 400, 'no_text'], [{ text: ' \n\t ' }, 400, 'no_text'], [{ text: undefined }, 400, 'no_text'], [{ text: ['a'] }, 400, 'not_text'],
      [{ subject: 'x'.repeat(SUBJECT_MAX + 1) }, 400, 'too_long'], [{ text: 'x'.repeat(NOTE_MAX + 1) }, 400, 'too_long'],
      [{ send_id: undefined }, 400, 'bad_send_id'], [{ send_id: 'short-id-15-char' .slice(0, 15) }, 400, 'bad_send_id'], [{ send_id: 'x'.repeat(65) }, 400, 'bad_send_id'], [{ send_id: 'note 0001 abcdefgh' }, 400, 'bad_send_id'], [{ send_id: 12345678901234567 }, 400, 'bad_send_id'],
      [{ via: undefined }, 400, 'bad_via'], [{ via: 'sms' }, 400, 'bad_via'], [{ via: 'KILN' }, 400, 'bad_via'],
      [{ kind: undefined }, 400, 'bad_kind'], [{ kind: 'newsletter' }, 400, 'bad_kind'],
      [{ account_id: 'nobody' }, 400, 'no_such_account'], [{ account_id: undefined }, 400, 'no_such_account'], [{ account_id: ['acct-ben'] }, 400, 'no_such_account'],
      [{ site_id: 'site-1' }, 400, 'not_their_site'], [{ site_id: 'no-such-site' }, 400, 'not_their_site'],
      [{ about_log_id: 999 }, 400, 'bad_line'], [{ about_log_id: 'x' }, 400, 'bad_line'],
      [{ clear_next_step: 'yes' }, 400, 'bad_clear_next_step'], [{ clear_next_step: 1 }, 400, 'bad_clear_next_step'],
      [{ account_id: 'acct-eve', site_id: undefined }, 400, 'no_address'],
    ]) {
      const r = await write(env, over);
      assert.deepEqual([r.status, r.body.code], [status, code], JSON.stringify(over).slice(0, 60));
      assert.ok(typeof r.body.error === 'string' && r.body.error.length > 10 && !r.body.error.includes('undefined'));
    }
    const nothing = await call(env, 'POST', '/admin/cloud/write', { body: 'not an object' });
    assert.deepEqual([nothing.status, nothing.body.code], [400, 'no_such_account']);
  });
  assert.equal(sent.length, 0);
  assert.equal(everything(env), before);
  // Sending is not set up: no sending service, or no address to send from. The note can still go from the operator's mail.
  for (const missing of [{ NOTIFY: undefined }, { CUSTOMER_MAIL_FROM: undefined }, { NOTIFY: { send: 'not a function' } }]) {
    const w = world(missing);
    await quiet(async () => {
      const r = await write(w.env);
      assert.deepEqual([r.status, r.body.code], [503, 'sending_not_set_up'], Object.keys(missing)[0]);
      assert.match(r.body.error, /Send the note from your own mail/);
      assert.equal(lines(w.env).length, 0);
      assert.equal((await call(w.env, 'GET', '/admin/cloud/overview')).body.write.send, false);
    });
    assert.equal(w.sent.length, 0);
  }
});

test('write: the note is sent exactly as typed up to 5,000 characters, and the log keeps all of it', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await quiet(async () => {
    const text = `  ${HOSTILE}\r\n\ttabs and  spaces stay \u{1F600}\n${'é'.repeat(NOTE_MAX)}`.slice(0, NOTE_MAX);
    const subject = `  ${'s'.repeat(SUBJECT_MAX - 2)}é `;
    const r = await write(env, { text, subject });
    assert.equal(r.status, 200);
    assert.equal(sent[0].text, `${text}\n\n${POSTAL}`, 'not trimmed, not escaped, not cut, with the postal line under it');
    assert.equal(sent[0].subject, subject.trim());
    assert.equal(lines(env)[0].text, `${subject.trim()}\n\n${text}`, 'the log holds the subject and the whole note that went');
    assert.equal(r.body.line.text, `${subject.trim()}\n\n${text}`);
    // The longest note the route takes, under the longest subject: still whole, and that is the most a line holds.
    assert.equal(WROTE_MAX, SUBJECT_MAX + 2 + NOTE_MAX);
    const longest = { subject: 'S'.repeat(SUBJECT_MAX), text: 'é'.repeat(NOTE_MAX) };
    assert.equal((await write(env, { ...longest, via: 'mail', send_id: sendId(2) })).status, 200);
    assert.equal(lines(env)[1].text, `${longest.subject}\n\n${longest.text}`);
    assert.equal(Array.from(lines(env)[1].text).length, WROTE_MAX);
    // Every other kind of line is still cut at 2,000.
    const note = await addLine(env, { account_id: 'acct-ben', kind: 'note', text: 'n'.repeat(TEXT_MAX + 1000), by: 'operator' });
    assert.equal(note.text.length, TEXT_MAX);
    assert.equal((await call(env, 'POST', '/admin/cloud/customer/log', { body: { account_id: 'acct-ben', kind: 'wrote', text: 'w'.repeat(TEXT_MAX + 1) } })).status, 400, 'a line typed by hand is at most 2,000, whatever its kind');
  });
});

test('write: a note about something the person asked for marks it told, and only when the line is that person\'s own', { skip: d1Skip }, async () => {
  const { env, sent, now } = world();
  const bens = await addLine(env, { account_id: 'acct-ben', kind: 'asked', text: 'Can I edit the footer?', by: 'person', at: now - DAY });
  const adas = await addLine(env, { account_id: 'acct-1', kind: 'asked', text: 'A darker theme', by: 'person', at: now - DAY });
  const note = await addLine(env, { account_id: 'acct-ben', kind: 'note', text: 'Likes rowing', by: 'operator', at: now - DAY });
  const told = (id) => env.kiln_cloud.row('SELECT told_at FROM customer_log WHERE id = ?', id).told_at;
  await quiet(async () => {
    // Another person's line, and a line that is no request, are refused before anything is sent.
    for (const id of [adas.id, note.id]) {
      const r = await write(env, { kind: 'its_live', about_log_id: id });
      assert.deepEqual([r.status, r.body.code], [400, 'bad_line']);
    }
    assert.equal(sent.length, 0);
    assert.deepEqual([told(bens.id), told(adas.id)], [null, null]);
    const r = await write(env, { kind: 'its_live', about_log_id: String(bens.id) });
    assert.equal(r.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(r.body.told.id, bens.id);
    assert.ok(Math.abs(r.body.told.told_at - Date.now()) < 5000);
    assert.equal(told(bens.id), r.body.told.told_at);
    assert.equal(told(adas.id), null, 'nobody else\'s line is touched');
    // Told again later (from the operator's mail this time), the first time stays.
    const again = await write(env, { kind: 'its_live', about_log_id: bens.id, via: 'mail', send_id: sendId(2) });
    assert.equal(again.body.told.told_at, r.body.told.told_at);
    // The overview's list of what people asked for says so.
    const asked = (await call(env, 'GET', '/admin/cloud/overview')).body.reasons.asked;
    assert.deepEqual(asked.map(a => [a.account_id, a.told_at]), [['acct-1', null], ['acct-ben', r.body.told.told_at]]);
  });
});

test('write: a note that was the next step clears it from the card, sent or logged, and the follow-up leaves the list; a failed send leaves it', { skip: d1Skip }, async () => {
  const { env, sent, notify } = world();
  const seed = () => env.kiln_cloud.exec('INSERT INTO customer_card (account_id, came_for, next_step, next_step_on, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET next_step = excluded.next_step, next_step_on = excluded.next_step_on', 'acct-ben', 'a shop for my club', 'send the link', '2026-01-05', 5);
  const card = () => ({ ...env.kiln_cloud.row('SELECT came_for, next_step, next_step_on FROM customer_card WHERE account_id = ?', 'acct-ben') });
  const due = async () => (await call(env, 'GET', '/admin/cloud/overview')).body.needs_you.filter(n => n.account_id === 'acct-ben').map(n => n.kind);
  seed();
  await quiet(async () => {
    // One person, one place: his free days that are ending are folded into the follow-up that is due (needs.js foldNeeds).
    assert.deepEqual(await due(), ['follow_up_due']);
    // Without the word, a note leaves the next step alone: the follow-up stays on the list.
    assert.equal((await write(env, { kind: 'blank', via: 'mail' })).body.next_step_cleared, undefined);
    assert.deepEqual(card(), { came_for: 'a shop for my club', next_step: 'send the link', next_step_on: '2026-01-05' });
    assert.deepEqual(await due(), ['follow_up_due']);
    // `false` is the same as not saying it.
    assert.equal((await write(env, { kind: 'blank', via: 'mail', send_id: sendId(2), clear_next_step: false })).status, 200);
    assert.equal(card().next_step, 'send the link');
    // A send that fails clears nothing.
    notify.fail = true;
    assert.equal((await write(env, { kind: 'blank', send_id: sendId(3), clear_next_step: true })).status, 502);
    assert.deepEqual(card(), { came_for: 'a shop for my club', next_step: 'send the link', next_step_on: '2026-01-05' });
    // Sent from Kiln with the word: the step and its day go, the rest of the card stays, and the line leaves.
    notify.fail = false;
    const done = await write(env, { kind: 'blank', send_id: sendId(3), clear_next_step: true });
    assert.deepEqual([done.status, done.body.sent, done.body.next_step_cleared], [200, true, true]);
    assert.equal(sent.length, 1);
    assert.deepEqual(card(), { came_for: 'a shop for my club', next_step: null, next_step_on: null });
    assert.deepEqual(await due(), []);
    // Logged as sent from the operator's own mail: the same.
    seed();
    assert.deepEqual(await due(), ['follow_up_due']);
    const logged = await write(env, { kind: 'blank', via: 'mail', send_id: sendId(4), clear_next_step: true });
    assert.deepEqual([logged.status, logged.body.sent, logged.body.next_step_cleared], [200, false, true]);
    assert.deepEqual(card(), { came_for: 'a shop for my club', next_step: null, next_step_on: null });
    assert.deepEqual(await due(), []);
    // A person with no card: there is nothing to clear, and the note is logged all the same.
    const eve = await write(env, { account_id: 'acct-eve', site_id: undefined, kind: 'blank', via: 'mail', send_id: sendId(5), clear_next_step: true });
    assert.deepEqual([eve.status, eve.body.next_step_cleared], [200, true]);
    assert.equal(env.kiln_cloud.row('SELECT COUNT(*) n FROM customer_card').n, 1);
    assert.equal(sent.length, 1);
  });
});

test('write: the note goes from the operator\'s own address when one is set, and replies go to the reply address, else to the From address', { skip: d1Skip }, async () => {
  for (const [settings, from, replyTo] of [
    [{ OPERATOR_MAIL_FROM: 'olive@example.com' }, { email: 'olive@example.com', name: 'Olive Operator' }, 'hello@example.com'],
    [{ OPERATOR_MAIL_FROM: 'olive@example.com', CUSTOMER_MAIL_REPLY_TO: undefined }, { email: 'olive@example.com', name: 'Olive Operator' }, 'olive@example.com'],
    [{ CUSTOMER_MAIL_REPLY_TO: undefined }, { email: 'cloud@example.com', name: 'Olive Operator' }, 'cloud@example.com'],
    [{ OPERATOR_MAIL_FROM: 'not an address' }, { email: 'cloud@example.com', name: 'Olive Operator' }, 'hello@example.com'],
    [{ OPERATOR_NAME: undefined }, { email: 'cloud@example.com', name: 'Kiln' }, 'hello@example.com'],
  ]) {
    const { env, sent } = world(settings);
    await quiet(async () => {
      assert.equal((await write(env)).status, 200);
      assert.deepEqual([sent.length, sent[0].to, sent[0].from, sent[0].replyTo], [1, 'ben@example.com', from, replyTo], JSON.stringify(settings));
      const d = (await draft(env, 'account=acct-ben')).body;
      assert.deepEqual([d.from, d.reply_to], [`${from.name} <${from.email}>`, replyTo]);
    });
  }
});

test('write: with the customer card switched off, both routes answer that nothing is recorded, and nothing is sent', { skip: d1Skip }, async () => {
  for (const CUSTOMER_CARD of [undefined, 'off', 'ON']) {
    const { env, sent } = world({ CUSTOMER_CARD });
    const before = everything(env);
    await quiet(async () => {
      assert.deepEqual((await draft(env, 'account=acct-ben&kind=trial_ending')).body, { ok: true, recording: false });
      for (const via of ['kiln', 'mail']) assert.deepEqual((await write(env, { via })).body, { ok: true, recording: false });
      assert.deepEqual((await call(env, 'GET', '/admin/cloud/overview')).body.write, { send: false, from: null, name: 'Olive Operator' });
    });
    assert.equal(sent.length, 0);
    assert.equal(everything(env), before);
  }
});
