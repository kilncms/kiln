// Review L6: a way to sign in added to an account or taken off it writes a line on the customer's card and a notice
// to the account's own address (signin-notice.js). A service mail with its own Auto/Ask/Off on the notes page, Ask
// until the operator turns it to Auto; never for the operator's own account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { POSTAL } from '../worker/mail.js';
import { fakeKV } from './worker-harness.js';
import { cloudEnv, addAccount, d1Skip } from './d1-fake.js';
import { saveNoteSetting, noteSettings, rawNote, previewNote, AUTO_KEYS } from '../worker/auto-notes.js';
import { previewOf, saveNote, NOTE_LABELS } from '../worker/auto-notes-admin.js';
import { draftFor } from '../worker/operator-write.js';
import { signinChanged, signinWaiting, sendSigninAsked, skipSigninAsked, wayWord, whenWords, SIGNIN_NOTE } from '../worker/signin-notice.js';

const DASH = 'https://app.example';
function world() {
  const sent = [];
  const env = cloudEnv(fakeKV(), {
    CLOUD_DASHBOARD: DASH, CLOUD_ADMIN_ID: '42', ONE_ACCOUNT: 'on', CUSTOMER_CARD: 'on', OPERATOR_NAME: 'Erik Wilder',
    CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async (m) => { sent.push(m); return { messageId: `m-${sent.length}` }; } },
  });
  env.sent = sent;
  addAccount(env, { id: 'acct-op', github_login: 'erik', github_id: 42, created_at: 1 });
  addAccount(env, { id: 'acct-ada', name: 'Ada Lovelace', email: 'ada@gmail.com', google_sub: 'g-1', google_email: 'ada@gmail.com', signin_email: 'ada@work.example', created_at: 2 });
  env.KILN.map.set('csess:tok-ada', JSON.stringify({ account_id: 'acct-ada', login: null, uid: null, gh: null, byEmail: { email: 'ada@work.example', name: null } }));
  env.KILN.map.set('csess:tok-op', JSON.stringify({ account_id: 'acct-op', login: 'erik', uid: 42, gh: 'ghu_x' }));
  return env;
}
const req = (env, p, init = {}) => worker.fetch(new Request(`https://worker.example${p}`, { redirect: 'manual', ...init }), env);
const as = (token, body) => ({ method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: DASH }, body: JSON.stringify(body || {}) });
const lines = (env, id) => env.kiln_cloud.all('SELECT kind, text, "by", via, send_key FROM customer_log WHERE account_id = ? ORDER BY id', id);

test('the notice is listed with the notes, Ask by default, with words that say what changed and when, and no template', { skip: d1Skip }, async () => {
  const env = world();
  assert.ok(AUTO_KEYS.includes(SIGNIN_NOTE));
  assert.equal(NOTE_LABELS[SIGNIN_NOTE], 'Sign-in changed (security)');
  assert.equal((await noteSettings(env))[SIGNIN_NOTE].mode, 'ask');
  assert.equal(rawNote(SIGNIN_NOTE), null, 'its words carry what happened: no template to save');
  assert.match(draftFor('signin_changed', {}).text, /\[What changed, and when\.\]/, 'without the facts it is never sent');
  const p = previewNote(env, SIGNIN_NOTE);
  assert.equal(p.subject, 'A new way to sign in was added to your Kiln account');
  assert.match(p.body, /Google \(ada@gmail\.com\) was added as a way to sign in to your Kiln account on Monday, December 7, 2026 at 4:05 PM EST\./);
  assert.match(p.body, /If you added it, there is nothing else you need to do\./);
  assert.match(p.body, /please reply to this email or write to hello@kilncms\.com right away/);
  assert.ok(p.text.endsWith(POSTAL) && !/stop/i.test(p.text), 'no stop link: it is about the account\'s safety');
  await assert.rejects(saveNote(env, { key: SIGNIN_NOTE, subject: 'Hi', text: '{hi}\n\nWords' }), (e) => e.code === 'service_words');
  assert.equal((await saveNote(env, { key: SIGNIN_NOTE, mode: 'auto' })).note.mode, 'auto');
  assert.equal(wayWord('github', '@ada'), 'GitHub (@ada)');
  assert.equal(wayWord('google', 'Google'), 'Google');
  assert.equal(wayWord('email', 'a@b.example'), 'the email address a@b.example');
  assert.equal(whenWords(Date.UTC(2026, 11, 7, 21, 5), 'America/New_York'), 'Monday, December 7, 2026 at 4:05 PM EST');
});

test('Ask: removing a way writes the card line and a notice that waits for Send, which goes to the account and the removed address', { skip: d1Skip }, async () => {
  const env = world();
  const r = await req(env, '/cloud/ways/remove', as('tok-ada', { way: 'google' }));
  assert.equal(r.status, 200);
  assert.equal(env.sent.length, 0, 'Ask: nothing goes by itself');
  assert.deepEqual(lines(env, 'acct-ada').map(l => [l.kind, l.by, l.text]), [['note', 'kiln', 'A way to sign in was removed: Google (ada@gmail.com)']]);
  const waiting = await signinWaiting(env);
  assert.deepEqual(waiting.map(w => [w.key, w.account_id, w.site_id]), [[SIGNIN_NOTE, 'acct-ada', null]]);
  const look = await previewOf(env, { key: SIGNIN_NOTE, account_id: 'acct-ada' }, { dashboard: DASH });
  assert.equal(look.subject, 'A way to sign in was removed from your Kiln account');
  assert.match(look.body, /^Hi Ada,\n\nWe're writing to let you know that Google \(ada@gmail\.com\) was removed as a way to sign in to your Kiln account on /);
  assert.match(look.body, /If you removed it, there is nothing else you need to do\./);
  assert.match(look.body, /on your Kiln account page:\nhttps:\/\/app\.example/);
  assert.match(look.body, /Thank you for using Kiln!\n\nErik Wilder/);
  assert.equal(look.can_send, true);
  const out = await sendSigninAsked(env, { key: SIGNIN_NOTE, account_id: 'acct-ada', send_id: 'press-0123456789abcdef' }, { dashboard: DASH });
  assert.equal(out.ok, true);
  assert.deepEqual(env.sent.map(m => m.to).sort(), ['ada@gmail.com', 'ada@work.example'].sort(), 'the account\'s address and the removed one');
  assert.ok(env.sent.every(m => !m.headers && m.text.endsWith(POSTAL) && m.subject === look.subject));
  const wrote = lines(env, 'acct-ada').filter(l => l.kind === 'wrote');
  assert.equal(wrote.length, 1);
  assert.equal(wrote[0].via, 'approved');
  assert.deepEqual(await signinWaiting(env), [], 'sent: it waits no more');
  await assert.rejects(sendSigninAsked(env, { key: SIGNIN_NOTE, account_id: 'acct-ada', send_id: 'press-0123456789abcdef' }), (e) => e.code === 'not_ready_now');
  assert.equal(env.sent.length, 2);
});

test('Auto: an added way is told at once; a second change is a second notice', { skip: d1Skip }, async () => {
  const env = world();
  await saveNoteSetting(env, SIGNIN_NOTE, { mode: 'auto' });
  addAccount(env, { id: 'acct-bo', name: 'Bo', email: 'bo@work.example', signin_email: 'bo@work.example', created_at: 3 });
  const at = Date.UTC(2026, 11, 7, 21, 5);
  const r = await signinChanged(env, 'acct-bo', { change: 'added', kind: 'google', label: 'someone@gmail.com', at, dashboard: DASH });
  assert.equal(r.sent, true);
  assert.equal(env.sent.length, 1);
  assert.equal(env.sent[0].to, 'bo@work.example', 'an added way is told at the account\'s own address, not the new one');
  assert.equal(env.sent[0].subject, 'A new way to sign in was added to your Kiln account');
  assert.match(env.sent[0].text, /Google \(someone@gmail\.com\) was added as a way to sign in to your Kiln account on Monday, December 7, 2026 at 4:05 PM EST\./);
  assert.equal(lines(env, 'acct-bo').filter(l => l.kind === 'wrote')[0].via, 'auto');
  const again = await signinChanged(env, 'acct-bo', { change: 'removed', kind: 'google', label: 'someone@gmail.com', at: at + 60000, dashboard: DASH });
  assert.equal(again.sent, true);
  assert.deepEqual(env.sent.slice(1).map(m => m.to).sort(), ['bo@work.example', 'someone@gmail.com']);
  assert.deepEqual(await signinWaiting(env), []);
});

test('Auto: a notice that could not be sent waits for Send instead of being lost', { skip: d1Skip }, async () => {
  const env = world();
  await saveNoteSetting(env, SIGNIN_NOTE, { mode: 'auto' });
  env.NOTIFY = { send: async () => { throw new Error('refused'); } };
  const r = await signinChanged(env, 'acct-ada', { change: 'added', kind: 'github', label: '@ada', dashboard: DASH });
  assert.equal(r.sent, false);
  assert.equal((await signinWaiting(env)).length, 1);
  assert.equal(lines(env, 'acct-ada').filter(l => l.kind === 'wrote').length, 0);
});

test('Off: only the card line; Skip ends a waiting one; the operator\'s own account gets nothing', { skip: d1Skip }, async () => {
  const env = world();
  await saveNoteSetting(env, SIGNIN_NOTE, { mode: 'off' });
  await signinChanged(env, 'acct-ada', { change: 'added', kind: 'github', label: '@ada', dashboard: DASH });
  assert.equal(lines(env, 'acct-ada').length, 1);
  assert.deepEqual(await signinWaiting(env), []);
  await saveNoteSetting(env, SIGNIN_NOTE, { mode: 'ask' });
  await signinChanged(env, 'acct-ada', { change: 'added', kind: 'github', label: '@ada', dashboard: DASH });
  assert.equal((await skipSigninAsked(env, { key: SIGNIN_NOTE, account_id: 'acct-ada' })).ok, true);
  assert.deepEqual(await signinWaiting(env), []);
  assert.equal(lines(env, 'acct-ada').at(-1).by, 'operator');
  assert.equal(env.sent.length, 0);
  const op = await signinChanged(env, 'acct-op', { change: 'removed', kind: 'google', label: 'x@gmail.com', opId: 'acct-op' });
  assert.equal(op.reason, 'operator');
  assert.equal(lines(env, 'acct-op').length, 0);
  // Through the service: the operator's account removing a way (the same route a person uses).
  env.kiln_cloud.exec('UPDATE accounts SET signin_email = ? WHERE id = ?', 'erik@op.example', 'acct-op');
  assert.equal((await req(env, '/cloud/ways/remove', as('tok-op', { way: 'email' }))).status, 200);
  assert.equal(lines(env, 'acct-op').length, 0);
  assert.deepEqual(await signinWaiting(env), []);
});
