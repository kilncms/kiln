/**
 * The emails Kiln Cloud writes to a customer (worker/mail.js): one when a site
 * is added, one two days before its free trial runs out, one when it has. A
 * trial needs no card, so nobody else can remind the owner, and it used to end
 * in silence. And two for a site Kiln hosts whose paid plan has ended: one
 * when editing stops, with the day the site comes down, and one seven days
 * before that day. Each goes once, to the account's own address, through the
 * send_email binding, and only on a worker that is set up to write to
 * customers. The real handlers run over a SQLite-backed D1 stand-in.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { expireStaleTrials, remindEndingTrials, noticeEndingHosting, hostingDownAt, hostingEndsAt } from '../worker/cloud.js';
import { mailAddress, dayWords, siteAddedMail, siteStartedMail, siteCopiedMail, trialEndingMail, trialEndedMail, editingStoppedMail, hostingEndingMail, sendMail, customerMailOn, operatorFirst, POSTAL } from '../worker/mail.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const ZONE = 'America/New_York';   // the operator's, when OPERATOR_TIMEZONE is not set: the hosting emails count their day in it
const DAY = 86400e3;
const DASH = 'https://app.example';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const box = () => { const out = []; return { out, binding: { send: async (m) => { out.push(m); return { messageId: `<${out.length}@kilncms.com>` }; } } }; };
const cloud = (mail, extra = {}) => cloudEnv(fakeKV(), { CLOUD_DASHBOARD: DASH, NOTIFY: mail.binding, CUSTOMER_MAIL_FROM: 'hello@kilncms.com', CUSTOMER_MAIL_REPLY_TO: 'hello@kilncms.com', STRIPE_SECRET_KEY: '', ...extra });
// A GitHub App key of this test's own, so the real "is the app installed?" check can sign its question.
const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const post = (env, path, body) => worker.fetch(new Request(`https://worker.example${path}`, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env);

test('the words: each message names the site, the day and the way out, in plain sentences', () => {
  const ends = Date.UTC(2026, 10, 17, 15, 0, 0);
  assert.equal(dayWords(ends), 'Tuesday, November 17');
  const added = siteAddedMail({ origin: 'https://rosasbakery.example/', plan: 'cloud', endsAt: ends, dashboard: DASH });
  assert.equal(added.subject, 'rosasbakery.example is on Kiln: what to do next');
  assert.match(added.text, /free trial runs until Tuesday, November 17\. No card is needed/);
  assert.match(added.text, /open https:\/\/rosasbakery\.example\/kiln and sign in with GitHub/);
  assert.match(added.text, /Kiln Cloud is \$4\.99 a month/);
  const soon = trialEndingMail({ origin: 'https://rosasbakery.example', plan: 'managed', endsAt: ends, dashboard: DASH });
  assert.equal(soon.subject, 'Your Kiln trial for rosasbakery.example ends Tuesday, November 17');
  assert.match(soon.text, /It's \$14\.99 a month, and you can cancel at any time/);
  assert.match(soon.text, /will stay as they are/);
  const ended = trialEndedMail({ origin: 'https://rosasbakery.example', plan: 'cloud', dashboard: DASH });
  assert.equal(ended.subject, 'Your Kiln trial for rosasbakery.example has ended');
  assert.match(ended.text, /Nothing was charged\./);
  for (const m of [added, soon, ended]) {
    assert.match(m.text, new RegExp(`\\n${DASH}\\n`), 'the dashboard is a line of its own');
    assert.match(m.html, new RegExp(`<a href="${DASH}"`));
    assert.match(m.text, new RegExp(`You are getting this because rosasbakery\\.example was added to Kiln Cloud[^\\n]*\\n${esc(POSTAL)}\\n$`), 'the why line, then the postal line, end the mail');
    assert.equal(/[—–]/.test(m.text), false, m.subject);
  }
  // The welcome mail has no exclamation marks; the trial notes greet and thank in the owner's voice.
  assert.equal(/!/.test(added.text), false);
});

// ── The one next step first, and the operator's own lines ──

const paragraphs = (m) => m.text.split('\n\n');
const QUESTION = 'One question, if you have a second: what made you try Kiln today? Just reply, it comes straight to me.';
const REST = 'The rest, when you need it:';

test('a welcome mail leads with the one next step, and every fact the longer mail gave is still in it', () => {
  const ends = Date.UTC(2026, 10, 17, 15);
  const added = siteAddedMail({ origin: 'https://rosasbakery.example/', plan: 'cloud', endsAt: ends, dashboard: DASH });
  const p = paragraphs(added);
  assert.equal(p[1], "rosasbakery.example is added to Kiln. The next step is to finish the set-up on the site's row on your Kiln account page. We add Kiln to the site and mark what can be edited, each as one change in your own repository.");
  assert.equal(p[2], DASH, 'the dashboard comes straight after the step that is done there');
  assert.equal(p[3], 'Then try one change: open https://rosasbakery.example/kiln and sign in with GitHub. Click any outlined words or picture, change them, and press Publish.');
  // the facts the mail has always stated
  for (const fact of [
    'The free trial runs until Tuesday, November 17. No card is needed for the trial.',
    "To keep editing after Tuesday, November 17, press Subscribe on the site's row on your Kiln account page.",
    'Kiln Cloud is $4.99 a month for the site, and you can cancel any time.',
    'To let someone else edit, open the Kiln menu on your site and choose People & access. They sign in with Google, or with a link sent to their email, and need no GitHub account.',
    'https://kilncms.com/owners',
    'Reply to this email to reach a person.',
  ]) assert.ok(added.text.includes(fact), fact);
  assert.ok(p.indexOf(REST) > 3 && p.indexOf(REST) < p.findIndex(x => x.startsWith('To let someone else edit')), 'what is not the next step sits under "the rest"');
  assert.ok(added.html.includes('<a href="https://kilncms.com/owners"') && added.html.includes(`<a href="${DASH}"`));
});

test('the welcome mails ask one question in the operator\'s name, and only on a service that has one', () => {
  const ends = Date.UTC(2026, 10, 17, 15);
  const make = (operator) => [
    siteAddedMail({ origin: 'https://rosasbakery.example', plan: 'cloud', endsAt: ends, dashboard: DASH, operator }),
    siteStartedMail({ name: 'Oak Bakery', address: 'https://oak-1.example', endsAt: ends, dashboard: DASH, operator }),
    siteCopiedMail({ name: 'Oak Bakery', address: 'https://oak-1.example', up: true, from: 'https://oak.example', pages: 3, endsAt: ends, dashboard: DASH, operator }),
  ];
  for (const m of make('Ada Lovelace')) {
    const p = paragraphs(m), q = p.indexOf(QUESTION);
    assert.ok(q > 0, m.subject);
    assert.equal(p[q + 1], 'Ada', 'signed with the first name alone');
    assert.equal(p[q + 2], REST, 'asked before the rest');
    assert.equal(/[—–]|!/.test(m.text), false);
  }
  for (const operator of [null, undefined, '', '   ']) for (const m of make(operator)) {
    assert.equal(m.text.includes('what made you try Kiln'), false, 'a service nobody answers for asks nothing');
    assert.equal(/undefined|null\b/.test(m.text), false);
  }
  // a name cannot carry markup or a second line into a mail
  const odd = siteAddedMail({ origin: 'https://x.example', plan: 'cloud', endsAt: ends, dashboard: DASH, operator: '<b>Ada</b>\nBcc: x@example.com' });
  assert.doesNotMatch(odd.html, /<b>Ada/);
  assert.doesNotMatch(odd.text, /Bcc:/);
  assert.equal(operatorFirst({ OPERATOR_NAME: '  Ada   Lovelace ' }), 'Ada');
  assert.equal(operatorFirst({}), null);
  assert.equal(operatorFirst(null), null);
});

test('the mail two days before the end speaks to what the person has done, and offers a week more only where someone answers', () => {
  const about = { origin: 'https://rosasbakery.example', plan: 'cloud', endsAt: Date.UTC(2026, 10, 17, 15), dashboard: DASH };
  const KEEP = "To keep editing, open your Kiln account page and press Subscribe on the site's row. It's $4.99 a month, and you can cancel at any time:\nhttps://app.example";
  const did = trialEndingMail({ ...about, published: true });
  assert.ok(did.text.startsWith(`Hi there!\n\nThis is a reminder that your free trial for rosasbakery.example ends on Tuesday, November 17.\n\n${KEEP}\n\n`));
  assert.ok(did.text.includes("If you do nothing, editing will be switched off on Tuesday, November 17, and your site and everything you've published will stay as they are."));
  const not = trialEndingMail({ ...about, published: false });
  assert.ok(not.text.includes("This is a reminder that your free trial for rosasbakery.example ends on Tuesday, November 17. It looks like you haven't had a chance to publish a change yet."));
  assert.ok(not.text.includes("If you'd like to see how Kiln works before then, open rosasbakery.example from your Kiln account page, click on any text, change a word, and press Publish. It takes about a minute:\nhttps://app.example"));
  assert.ok(not.text.includes('If you do nothing, editing will be switched off on Tuesday, November 17, and your site will stay as it is.'));
  // a site Kiln keeps the files of is opened from the account page too, and its owner has never seen a repository
  const kept = trialEndingMail({ ...about, plan: 'managed', kept: true, published: false });
  assert.ok(kept.text.includes('open rosasbakery.example from your Kiln account page, click on any text'));
  assert.equal(/\/kiln and sign in|GitHub|repositor/.test(kept.text), false);
  // where it is not known whether they published, the mail has the words for somebody who has
  const unknown = trialEndingMail(about);
  assert.equal(unknown.text, did.text);
  assert.equal(/publish a change yet/.test(unknown.text), false);
  // the greeting uses the first name where there is one
  assert.ok(trialEndingMail({ ...about, first: 'Rosa' }).text.startsWith('Hi Rosa!\n\n'));
  // the offer: only where the operator's name says somebody will answer, straight after the link
  for (const m of [did, not, kept, unknown]) {
    assert.equal(/another week/.test(m.text), false, 'no offer where nobody would answer it');
    assert.deepEqual(paragraphs(m).slice(-3, -1), ['Thank you for trying Kiln!', 'Kiln'], 'signed by Kiln alone');
  }
  for (const [published, OFFER] of [[false, "If you'd like more time, please reply to this email and I'll add another week. If you do nothing"], [true, "If you'd like more time to decide, please reply to this email and I'll add another week. If you do nothing"]]) {
    const offered = paragraphs(trialEndingMail({ ...about, published, operator: 'Ada Lovelace' }));
    assert.ok(offered[offered.findIndex(p => p.endsWith(`:\n${DASH}`)) + 1].startsWith(OFFER), 'the offer sits straight after the link');
    assert.deepEqual(offered.slice(-3, -1), ['Thank you for trying Kiln!', 'Ada Lovelace\nKiln'], "signed with the operator's full name, and Kiln below it");
  }
});

test('the mail when a trial has ended asks what made the person stop, in the operator\'s name where there is one', () => {
  const about = { origin: 'https://rosasbakery.example', plan: 'cloud', dashboard: DASH };
  const asked = paragraphs(trialEndedMail({ ...about, operator: 'Ada Lovelace', first: 'Rosa' }));
  assert.equal(asked[0], 'Hi Rosa,');
  assert.deepEqual(asked.slice(-4, -1), ["If Kiln wasn't the right fit, I'd be grateful to know what was missing. Please reply to this email; I read every answer.", 'Thank you for trying Kiln!', 'Ada Lovelace\nKiln']);
  const plain = trialEndedMail(about).text;
  assert.ok(plain.startsWith('Hi there,\n\n'));
  assert.ok(plain.includes("If Kiln wasn't the right fit, we'd be grateful to know what was missing. Please reply to this email.\n\nThank you for trying Kiln!\n\nKiln\n\n"));
  assert.equal(plain.includes('I read every answer'), false);
  for (const text of [asked.join('\n\n'), plain]) {
    assert.ok(text.includes('Your free trial for rosasbakery.example has ended, so editing through Kiln is now switched off. Nothing was charged. Your site and everything you published are unchanged.'));
    assert.ok(text.includes("If you'd like to continue, open your Kiln account page and press Subscribe on the site's row. Editing will be switched back on right away:\nhttps://app.example"));
  }
});

test('the words: what a site is called cannot carry markup into the HTML', () => {
  const m = trialEndedMail({ origin: 'https://x.example/"><script>alert(1)</script>', plan: 'cloud', dashboard: DASH });
  assert.doesNotMatch(m.html, /<script>/);
});

test('an address: one plain address, and nothing that could add a header or a second recipient', () => {
  for (const ok of ['rosa@example.com', 'a.b+c@sub.example.co']) assert.equal(mailAddress(ok), ok);
  for (const bad of ['', null, 'rosa', 'rosa@example', 'a@b.c\nBcc: x@y.z', 'a@b.c, d@e.f', '<a@b.c>', 'a b@c.d', 'x'.repeat(250) + '@e.fg']) assert.equal(mailAddress(bad), null, String(bad));
});

test('a worker that is not set up to write to customers sends nothing and fails nothing', async () => {
  const mail = box();
  assert.equal(customerMailOn({ NOTIFY: mail.binding }), false, 'no from address');
  assert.equal(customerMailOn({ CUSTOMER_MAIL_FROM: 'hello@kilncms.com' }), false, 'no binding');
  assert.deepEqual(await sendMail({ NOTIFY: mail.binding }, 'rosa@example.com', { subject: 's', text: 't', html: 'h' }), { ok: false, reason: 'mail is off' });
  assert.equal(mail.out.length, 0);
  // and a binding that throws is a line for the operator, never an exception
  const env = { NOTIFY: { send: async () => { throw new Error('quota'); } }, CUSTOMER_MAIL_FROM: 'hello@kilncms.com' };
  assert.deepEqual(await sendMail(env, 'rosa@example.com', { subject: 's', text: 't', html: 'h' }), { ok: false, reason: 'send failed' });
});

test('adding a site writes to the owner once, from the Kiln address, with replies going to a person', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail);
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  await withFetch(async (url) => {
    if (url === 'https://api.github.com/repos/ada/club/installation') return jsonRes({ id: 1 });
    if (url === 'https://api.github.com/repos/ada/club') return jsonRes({ id: 4242 });   // the repository's number, which adding waits for
  }, async () => {
    const res = await post(env, '/cloud/sites', { repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', email: 'ada.new@example.com' });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    // the address given with the form is the one written to, and it is kept on the account
    assert.equal(env.kiln_cloud.row('SELECT email FROM accounts').email, 'ada.new@example.com');
    const toOwner = mail.out.filter(m => m && m.to === 'ada.new@example.com');
    assert.equal(toOwner.length, 1);
    assert.deepEqual(toOwner[0].from, { email: 'hello@kilncms.com', name: 'Kiln' });
    assert.equal(toOwner[0].replyTo, 'hello@kilncms.com');
    assert.match(toOwner[0].subject, /^club\.example is on Kiln/);
    assert.match(toOwner[0].text, /free trial runs until /);
  });
  // an address that is no address stops the form before anything is added
  const env2 = cloud(box());
  const bad = await post(env2, '/cloud/sites', { repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', email: 'nope' });
  assert.equal(bad.status, 400);
  assert.equal(env2.kiln_cloud.row('SELECT COUNT(*) n FROM sites').n, 0);
});

const githubSays = async (url) => {
  if (url === 'https://api.github.com/repos/ada/club/installation') return jsonRes({ id: 1 });
  if (url === 'https://api.github.com/repos/ada/club') return jsonRes({ id: 4242 });
};
const addressOf = (env) => { const a = env.kiln_cloud.row('SELECT email, email_pending, email_confirmed_at FROM accounts'); return [a.email, a.email_pending, a.email_confirmed_at]; };

test('while a typed address has to be confirmed, the add-a-site form sets none: the address waits, one link goes to it, the site is added, and the mail about the site goes to the address in use', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail);
  env.ADDRESS_CONFIRM = 'on';
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  env.kiln_cloud.exec('UPDATE accounts SET email = ?, email_confirmed_at = ?', 'ada@example.com', 5);
  await withFetch(githubSays, async () => {
    const res = await post(env, '/cloud/sites', { repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', email: 'stranger@example.org' });
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
    assert.deepEqual(addressOf(env), ['ada@example.com', 'stranger@example.org', 5]);
    assert.equal(env.kiln_cloud.row('SELECT COUNT(*) n FROM sites').n, 1);
    const toStranger = mail.out.filter(m => m && m.to === 'stranger@example.org');
    assert.deepEqual(toStranger.map(m => /^Confirm /.test(m.subject)), [true], 'the link to confirm, and nothing else');
    assert.equal(mail.out.filter(m => m && m.to === 'ada@example.com' && /is on Kiln/.test(m.subject)).length, 1);
  });
});

test('an address written at once is never left marked as confirmed: the account page and the add-a-site form while nothing has to be confirmed', { skip: d1Skip }, async () => {
  const env = cloud(box());
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  env.kiln_cloud.exec('UPDATE accounts SET email = ?, email_confirmed_at = ?', 'old@example.com', 5);
  assert.equal((await post(env, '/cloud/account', { email: 'new@example.com' })).status, 200);
  assert.deepEqual(addressOf(env), ['new@example.com', null, null]);
  env.kiln_cloud.exec('UPDATE accounts SET email_confirmed_at = 5');
  await withFetch(githubSays, async () => {
    assert.equal((await post(env, '/cloud/sites', { repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', email: 'newer@example.com' })).status, 200);
  });
  assert.deepEqual(addressOf(env), ['newer@example.com', null, null]);
});

test('two days before a trial ends its owner is told, once, and only for a trial nobody has subscribed for', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail);
  const now = Date.now();
  addSite(env, { id: 'fresh', origin: 'https://fresh.example', status: 'trialing', created_at: now - 1 * DAY });
  addSite(env, { id: 'soon', origin: 'https://soon.example', status: 'trialing', created_at: now - 5.2 * DAY });
  addSite(env, { id: 'paid', origin: 'https://paid.example', status: 'trialing', stripe_subscription_id: '77', created_at: now - 5.5 * DAY });
  addSite(env, { id: 'live', origin: 'https://live.example', status: 'active', stripe_subscription_id: '78', created_at: now - 5.5 * DAY });
  assert.equal(await remindEndingTrials(env, now), 1);
  assert.equal(mail.out.length, 1);
  assert.equal(mail.out[0].to, 'ada@example.com');
  assert.match(mail.out[0].subject, /^Your Kiln trial for soon\.example ends /);
  assert.match(mail.out[0].text, /It looks like you haven't had a chance to publish a change yet\./, 'the site has no publish on record');
  assert.doesNotMatch(mail.out[0].text, /another week/, 'this service has no operator to answer');
  // five minutes later, and the next day: not again
  assert.equal(await remindEndingTrials(env, now + 5 * 60e3), 0);
  assert.equal(await remindEndingTrials(env, now + DAY), 0);
  assert.equal(mail.out.length, 1);
});

test('the reminder knows who has published a change, and carries the operator\'s offer on a service that has an operator', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, { OPERATOR_NAME: 'Ada Lovelace' });
  const now = Date.now();
  addSite(env, { id: 'busy', origin: 'https://busy.example', status: 'trialing', created_at: now - 5.2 * DAY });
  addSite(env, { id: 'idle', origin: 'https://idle.example', status: 'trialing', created_at: now - 5.3 * DAY });
  env.kiln_cloud.exec('UPDATE sites SET last_publish = ? WHERE id = ?', now - DAY, 'busy');
  assert.equal(await remindEndingTrials(env, now), 2);
  const of = (host) => mail.out.find(m => m.subject.includes(host)).text;
  assert.match(of('busy.example'), /To keep editing, open your Kiln account page and press Subscribe/);
  assert.doesNotMatch(of('busy.example'), /publish a change yet/);
  assert.match(of('idle.example'), /It looks like you haven't had a chance to publish a change yet\./);
  for (const host of ['busy.example', 'idle.example']) {
    assert.match(of(host), /please reply to this email and I'll add another week\./);
    assert.match(of(host), /\n\nAda Lovelace\nKiln\n\nYou are getting this because/, "signed with the operator's full name");
  }
});

test('an account with no address is skipped, and gets the reminder once it has given one', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail);
  const now = Date.now();
  env.kiln_cloud.exec('UPDATE accounts SET email = NULL');
  addSite(env, { id: 'soon', origin: 'https://soon.example', status: 'trialing', created_at: now - 5.2 * DAY });
  assert.equal(await remindEndingTrials(env, now), 0);
  const bad = await post(env, '/cloud/account', { email: 'not an address' });
  assert.equal(bad.status, 400);
  const res = await post(env, '/cloud/account', { email: 'rosa@example.com' });
  assert.deepEqual(await res.json(), { ok: true, email: 'rosa@example.com' });
  assert.equal(await remindEndingTrials(env, now), 1);
  assert.equal(mail.out[0].to, 'rosa@example.com');
  // an address can be taken away again
  assert.deepEqual(await (await post(env, '/cloud/account', { email: '' })).json(), { ok: true, email: null });
});

test('when a trial runs out its owner is told once, as well as the operator', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail);
  addSite(env, { id: 'over', origin: 'https://over.example', status: 'trialing', created_at: Date.now() - 8 * DAY });
  await expireStaleTrials(env);
  assert.equal(env.kiln_cloud.row('SELECT status FROM sites WHERE id = ?', 'over').status, 'canceled');
  const toOwner = mail.out.filter(m => m && m.to === 'ada@example.com');
  assert.equal(toOwner.length, 1);
  assert.equal(toOwner[0].subject, 'Your Kiln trial for over.example has ended');
  await expireStaleTrials(env);
  assert.equal(mail.out.filter(m => m && m.to === 'ada@example.com').length, 1, 'not again on the next run');
});

test('the dashboard is told whether this service writes to customers', { skip: d1Skip }, async () => {
  const mail = box();
  const on = await worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok' } }), cloud(mail));
  assert.equal((await on.json()).mail, true);
  const off = await worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok' } }), cloudEnv(fakeKV()));
  assert.equal((await off.json()).mail, false);
});

test('customer mail: on the hosting plan, the two trial notices say what happens to the hosted site, and the Kiln Cloud ones do not', async () => {
  const { trialEndingMail, trialEndedMail } = await import('../worker/mail.js');
  const base = { origin: 'https://club.example', endsAt: Date.UTC(2026, 10, 19), dashboard: 'https://app.kilncms.com' };
  const ending = trialEndingMail({ ...base, plan: 'managed' }), ended = trialEndedMail({ ...base, plan: 'managed' });
  assert.match(ending.text, /Because we host club\.example, it will stay online for three days after that and then go offline\. Its files stay in your repository, and subscribing puts it back online\./);
  assert.match(ended.text, /club\.example will stay online for three more days and then go offline\. Its files stay in your repository, and subscribing before then brings it back online\./);
  // With the day it comes down known, the ended mail names it.
  assert.match(trialEndedMail({ ...base, plan: 'managed', downAt: Date.UTC(2026, 10, 22, 12) }).text, /club\.example will stay online until November 22, 2026 and then go offline\./);
  for (const mail of [ending, ended]) assert.match(mail.html, /will stay online for three/);
  for (const mail of [trialEndingMail({ ...base, plan: 'cloud' }), trialEndedMail({ ...base, plan: 'cloud' })]) assert.doesNotMatch(mail.text, /we host|go offline/);
});


// ── A site Kiln hosts, that was paid for, when its plan has ended ──

const HOSTS = { HOSTING_ACCOUNT_ID: 'acc', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
/** A hosted site that was paid for: its row, and its record on Kiln's hosting. */
function hosted(env, id, { status = 'canceled', until = null, sub = `sub-${id}`, state = 'live', deployed_at = 5, ...site } = {}) {
  addSite(env, { id, origin: `https://${id}.example`, repo: `ada/${id}`, plan: 'managed', status, stripe_subscription_id: sub, created_at: Date.now() - 300 * DAY, ...site });
  env.kiln_cloud.exec('UPDATE sites SET access_until = ? WHERE id = ?', until, id);
  env.kiln_cloud.exec('INSERT INTO hosting (site_id, name, url, state, deployed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
    id, `${id}-x`, `https://${id}-x.kiln-sites.workers.dev`, state, deployed_at, 1, 1);
}
const subjects = (mail) => mail.out.filter(m => m && m.subject).map(m => m.subject);

test('the words: a paid site whose plan ended is told the day it comes down, what keeps it up, and that its files are its own', () => {
  const ends = Date.UTC(2027, 0, 15, 9, 0, 0);
  const about = { origin: 'https://rosasbakery.example', plan: 'managed', repo: 'rosa/bakery', endsAt: ends, dashboard: DASH };
  const stopped = editingStoppedMail(about);
  assert.equal(stopped.subject, 'Editing is off for rosasbakery.example, and the site stays online until Friday, January 15');
  assert.match(stopped.text, /The Kiln plan for rosasbakery\.example has ended, so editing through Kiln is switched off for now\./);
  assert.match(stopped.text, /We still host the site\. It stays online at its address until Friday, January 15, and then it comes down\./);
  assert.match(stopped.text, /To turn editing back on and keep the site up, press Subscribe on the site's row on your Kiln account page\. Kiln Cloud \+ hosting is \$14\.99 a month for the site\./);
  assert.match(stopped.text, /Everything on the site is still in your own GitHub repository \(rosa\/bakery\)\. If you would rather move the site to another host, you can do that at any time\./);
  const soon = hostingEndingMail(about);
  assert.equal(soon.subject, 'rosasbakery.example comes down on Friday, January 15');
  assert.match(soon.text, /We host rosasbakery\.example, and its plan has ended\. The site comes down on Friday, January 15\./);
  assert.match(soon.text, /To keep it up, press Subscribe on the site's row on your Kiln account page before then\. Kiln Cloud \+ hosting is \$14\.99 a month/);
  assert.match(soon.text, /Every file stays in your own GitHub repository \(rosa\/bakery\), so you can subscribe later and put the site back up, or move it to another host\./);
  // A payment that failed: the plan is still there, so the card is put right, and nobody is sent to pay twice.
  const failed = [editingStoppedMail({ ...about, pastDue: true }), hostingEndingMail({ ...about, pastDue: true })];
  assert.match(failed[0].text, /The last payment for rosasbakery\.example has not gone through, so editing through Kiln is switched off for now\./);
  assert.match(failed[0].text, /To turn editing back on and keep the site up, open your Kiln account page and press Update the card on the site's row\. On Stripe's page, press your plan, then Update payment method\. Add your card and press Pay and save\. That pays the open bill, and the new card is used from then on\./);
  assert.match(failed[1].text, /To keep it up, open your Kiln account page before then and press Update the card on the site's row\. On Stripe's page, press your plan, then Update payment method\. Add your card and press Pay and save\. That pays the open bill, and the new card is used from then on\./);
  for (const m of failed) assert.doesNotMatch(m.text, /Subscribe/);
  for (const m of [stopped, soon, ...failed]) {
    assert.match(m.text, new RegExp(`\\n${DASH}\\n`), 'the dashboard is a line of its own');
    assert.match(m.html, new RegExp(`<a href="${DASH}"`));
    assert.match(m.text, new RegExp(`\\n\\nKiln\\nYou are getting this because rosasbakery\\.example was added to Kiln Cloud with this email address\\. Reply to this email to reach a person\\.\\n${esc(POSTAL)}\\n$`));
    assert.match(m.html, /Wilder Idea LLC, 1445 Woodmont Ln NW #603, Atlanta, GA 30318<\/p>/, 'the postal line is in the html too');
    assert.equal(/[—–]|!/.test(m.subject + m.text), false, m.subject);
  }
  assert.doesNotMatch(editingStoppedMail({ ...about, origin: 'https://x.example/"><script>alert(1)</script>', repo: '<b>r</b>' }).html, /<script>|<b>/);
});

test('a paid, hosted site whose plan ended: its owner is told once when editing stops, and once more seven days before it comes down', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, HOSTS);
  // Noon UTC today: the dates said in the mail and here are the same however close to midnight the tests run.
  const now = Math.floor(Date.now() / DAY) * DAY + DAY / 2;
  const until = now - 60e3;   // editing stopped a minute ago
  hosted(env, 'club', { until });
  // Sites this is not about: still paid up, paying again, never up, already down, and a free trial that ran out.
  hosted(env, 'paidup', { until: now + 200 * DAY });
  hosted(env, 'back', { status: 'active', until: now - 3 * DAY });
  hosted(env, 'neverup', { until, state: 'waiting', deployed_at: null });
  hosted(env, 'down', { until: now - 40 * DAY, state: 'ended', deployed_at: null });
  hosted(env, 'trial', { sub: null, until: null, created_at: now - 8 * DAY });

  assert.deepEqual(await noticeEndingHosting(env, now), { sent: 1, undated: 0 });
  assert.equal(mail.out.length, 1);
  assert.equal(mail.out[0].to, 'ada@example.com');
  assert.equal(mail.out[0].subject, `Editing is off for club.example, and the site stays online until ${dayWords(until + 30 * DAY, ZONE)}`);
  assert.match(mail.out[0].text, /still in your own GitHub repository \(ada\/club\)/);
  // five minutes later, the next day, and on day 22: nothing more
  for (const later of [5 * 60e3, DAY, 22.9 * DAY]) assert.equal((await noticeEndingHosting(env, now + later)).sent, 0);
  assert.equal(mail.out.length, 1);
  // seven days before it comes down (day 23): the second one, once
  const day23 = until + 23 * DAY;
  assert.equal((await noticeEndingHosting(env, day23 - 60e3)).sent, 0, 'not before day 23');
  assert.equal((await noticeEndingHosting(env, day23 + 60e3)).sent, 1);
  assert.equal(mail.out[1].subject, `club.example comes down on ${dayWords(until + 30 * DAY, ZONE)}`);
  for (const later of [day23 + 5 * 60e3, day23 + 3 * DAY, until + 29.9 * DAY]) assert.equal((await noticeEndingHosting(env, later)).sent, 0);
  // on the day itself the sweep takes it down; nothing is written then, or after
  assert.equal((await noticeEndingHosting(env, until + 30 * DAY + 60e3)).sent, 0);
  assert.equal(mail.out.length, 2);

  // Subscribed again (the day is cleared), then stopped again later: that is a new ending, and both go again.
  env.kiln_cloud.exec("UPDATE sites SET status = 'active', access_until = NULL WHERE id = 'club'");
  assert.deepEqual(await noticeEndingHosting(env, until + 40 * DAY), { sent: 0, undated: 0 });
  const again = until + 100 * DAY;
  env.kiln_cloud.exec("UPDATE sites SET status = 'past_due', access_until = ? WHERE id = 'club'", again);
  assert.equal((await noticeEndingHosting(env, again - 60e3)).sent, 0, 'not while it may still be edited');
  assert.equal((await noticeEndingHosting(env, again + 60e3)).sent, 1);
  assert.equal((await noticeEndingHosting(env, again + 23 * DAY + 60e3)).sent, 1);
  assert.equal((await noticeEndingHosting(env, again + 25 * DAY)).sent, 0);
  assert.deepEqual(subjects(mail).slice(2), [
    `Editing is off for club.example, and the site stays online until ${dayWords(again + 30 * DAY, ZONE)}`,
    `club.example comes down on ${dayWords(again + 30 * DAY + 60e3, ZONE)}`,
  ]);
  assert.match(mail.out[2].text, /open your Kiln account page and press Update the card on the site's row/);
  assert.equal(mail.out.every(m => /club\.example/.test(m.subject)), true, 'nobody else was written to');
});

test('a paid, hosted site first seen in its last week gets the second message alone, and it names a day a full week on', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, HOSTS);
  const now = Date.now();
  hosted(env, 'late', { until: now - 25 * DAY });
  assert.equal((await noticeEndingHosting(env, now)).sent, 1);
  assert.equal((await noticeEndingHosting(env, now + 5 * 60e3)).sent, 0);
  // Its own day is five days off. The notice went today, so the site has a week from today.
  assert.deepEqual(subjects(mail), [`late.example comes down on ${dayWords(now + 7 * DAY, ZONE)}`]);
});

test('a paid site never comes down before its owner has had the last notice for a week, where there is someone to write to', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, HOSTS);
  const now = Date.now();
  const until = now - 31 * DAY;                       // its own day was yesterday, and nobody was ever written to
  hosted(env, 'club', { until });
  const site = () => env.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', 'club');
  assert.equal(hostingEndsAt(site(), now), until + 30 * DAY, 'the plain day has passed');
  // Not ready: the notice has to go first, and it will name a day a week on.
  assert.deepEqual(await hostingDownAt(env, site(), { now }), { at: now + 7 * DAY, ready: false });
  assert.equal((await noticeEndingHosting(env, now)).sent, 1);
  assert.deepEqual(subjects(mail), [`club.example comes down on ${dayWords(now + 7 * DAY, ZONE)}`]);
  // Told: ready, and the day is a week after the notice went (the marker holds the real time it went).
  const told = Number(env.KILN.map.get(`mail:hosting-ending:club:${until}`));
  assert.ok(told >= now && told <= Date.now());
  assert.deepEqual(await hostingDownAt(env, site(), { now: now + 60e3 }), { at: told + 7 * DAY, ready: true });
  // Nothing more is written, however often the job runs before that day or after it.
  for (const later of [5 * 60e3, 3 * DAY, 7 * DAY + 60e3, 9 * DAY]) assert.equal((await noticeEndingHosting(env, now + later)).sent, 0);
  assert.equal(mail.out.length, 1);

  // A notice that went in good time changes nothing: the day is the plain day.
  const early = now - 25 * DAY;
  hosted(env, 'ontime', { until: early });
  env.KILN.map.set(`mail:hosting-ending:ontime:${early}`, String(early + 23 * DAY));
  const ontime = env.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', 'ontime');
  assert.deepEqual(await hostingDownAt(env, ontime, { now }), { at: early + 30 * DAY, ready: true });

  // With nobody to write to, the day is the day: no address, customer mail off, a site that was never up, or a free trial.
  env.kiln_cloud.exec('UPDATE accounts SET email = NULL');
  assert.deepEqual(await hostingDownAt(env, site(), { now }), { at: until + 30 * DAY, ready: true });
  const quiet = cloud(box(), { ...HOSTS, CUSTOMER_MAIL_FROM: '' });
  hosted(quiet, 'club', { until });
  assert.deepEqual(await hostingDownAt(quiet, quiet.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', 'club'), { now }), { at: until + 30 * DAY, ready: true });
  const other = cloud(box(), HOSTS);
  hosted(other, 'club', { until });
  assert.deepEqual(await hostingDownAt(other, other.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', 'club'), { now, deployed: false }), { at: until + 30 * DAY, ready: true });
  hosted(other, 'trial', { sub: null, until: null, created_at: now - 20 * DAY });
  const trial = other.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', 'trial');
  assert.deepEqual(await hostingDownAt(other, trial, { now }), { at: hostingEndsAt(trial, now), ready: true });
  // And a site that is not on its way down has no day at all.
  hosted(other, 'fine', { status: 'active', until: null });
  assert.equal(await hostingDownAt(other, other.kiln_cloud.row('SELECT * FROM sites WHERE id = ?', 'fine'), { now }), null);
});

test('the two messages go only to an address, only from a service that writes to customers, and only where Kiln hosts', { skip: d1Skip }, async () => {
  const now = Date.now();
  // no address on the account: skipped, and sent once there is one
  const mail = box();
  const env = cloud(mail, HOSTS);
  env.kiln_cloud.exec('UPDATE accounts SET email = NULL');
  hosted(env, 'club', { until: now - DAY });
  assert.equal((await noticeEndingHosting(env, now)).sent, 0);
  env.kiln_cloud.exec("UPDATE accounts SET email = 'rosa@example.com'");
  assert.equal((await noticeEndingHosting(env, now)).sent, 1);
  assert.equal(mail.out[0].to, 'rosa@example.com');
  // customer mail off: nothing, and nothing fails
  const quiet = box();
  const off = cloud(quiet, { ...HOSTS, CUSTOMER_MAIL_FROM: '' });
  hosted(off, 'club', { until: now - DAY });
  assert.deepEqual(await noticeEndingHosting(off, now), { sent: 0, undated: 0 });
  assert.equal(quiet.out.length, 0);
  // a service that hosts nothing does not look at all
  const none = cloud(box());
  hosted(none, 'club', { until: now - DAY });
  assert.deepEqual(await noticeEndingHosting(none, now), { sent: 0, undated: 0 });
  // a send that fails is tried again at the next run, and never throws
  const flaky = box();
  let fail = true;
  const env2 = cloud({ out: flaky.out, binding: { send: async (m) => { if (fail) throw new Error('quota'); return flaky.binding.send(m); } } }, HOSTS);
  hosted(env2, 'club', { until: now - DAY });
  assert.equal((await noticeEndingHosting(env2, now)).sent, 0);
  fail = false;
  assert.equal((await noticeEndingHosting(env2, now + 5 * 60e3)).sent, 1);
  // a database that cannot be read is not an exception either
  assert.deepEqual(await noticeEndingHosting({ ...env2, kiln_cloud: { prepare: () => { throw new Error('down'); } } }, now), { sent: 0, undated: 0 });
});

test('a run writes to twenty-five people at most, and the rest hear five minutes later', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, HOSTS);
  const now = Date.now();
  for (let i = 0; i < 27; i++) hosted(env, `s${i}`, { until: now - DAY - i });
  assert.equal((await noticeEndingHosting(env, now)).sent, 25);
  assert.equal((await noticeEndingHosting(env, now + 5 * 60e3)).sent, 2);
  assert.equal((await noticeEndingHosting(env, now + 10 * 60e3)).sent, 0);
  assert.equal(new Set(subjects(mail)).size, 27);
});

test('a paid, hosted site with no day on record: its owner is not written to, and the operator is told once', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, { ...HOSTS, NOTIFY_TO: 'ops@example.com' });
  const now = Date.now();
  hosted(env, 'nodate', { until: null });
  hosted(env, 'failed', { status: 'past_due', until: null });
  hosted(env, 'fine', { status: 'active', until: null });
  assert.deepEqual(await noticeEndingHosting(env, now), { sent: 0, undated: 2 });
  assert.deepEqual(await noticeEndingHosting(env, now + 5 * 60e3), { sent: 0, undated: 2 });
  assert.equal(mail.out.length, 1, 'one note for both, and not again');
  assert.equal(mail.out[0].to, 'ops@example.com');
  assert.match(mail.out[0].raw, /Subject: Kiln: 2 hosted sites with a plan that ended and no end date/);
  assert.match(mail.out[0].raw, /ada\/nodate \(https:\/\/nodate\.example\), status canceled/);
  assert.match(mail.out[0].raw, /ada\/failed \(https:\/\/failed\.example\), status past_due/);
  assert.doesNotMatch(mail.out[0].raw, /ada\/fine/);
  // a marker that cannot be written means no note, not a note every five minutes
  const mail2 = box();
  const kv = fakeKV();
  kv.put = async () => { throw new Error('KV write limit'); };
  const env2 = { ...cloud(mail2, { ...HOSTS, NOTIFY_TO: 'ops@example.com' }), KILN: kv };
  hosted(env2, 'nodate', { until: null });
  assert.deepEqual(await noticeEndingHosting(env2, now), { sent: 0, undated: 1 });
  assert.equal(mail2.out.length, 0);
});

// ─── Leaving: where the files are, and what becomes of a domain of the site's own ───
import { saveDomain as saveDomainRow } from '../worker/domain.js';

const KEPT_FILES_LINE = "We keep your site's files. You can download them from the site's row on your Kiln account page at any time.";
const atDomain = (d) => `Your site is at ${d}. When the site comes down, ${d} stops showing it, and email at ${d} keeps working. If you would rather move, press Moving away on the site's row on your Kiln account page for the three steps.`;

test('leaving: both emails about a site coming down say where a kept site\'s files are, and what becomes of a domain of its own', () => {
  const about = { origin: 'https://oakbakery.test', plan: 'managed', repo: 'kiln-sites/oak-bakery-1a2b3c4d', endsAt: Date.UTC(2026, 11, 1), dashboard: DASH };
  for (const make of [editingStoppedMail, hostingEndingMail]) {
    const own = make(about).text;   // a site in its owner's own repository, with no domain of its own: as it was
    assert.match(own, /your own GitHub repository \(kiln-sites\/oak-bakery-1a2b3c4d\)/);
    assert.ok(!own.includes(KEPT_FILES_LINE) && !own.includes('Your site is at'));
    const kept = make({ ...about, kept: true }).text;
    assert.ok(kept.includes(KEPT_FILES_LINE));
    assert.doesNotMatch(kept, /GitHub|kiln-sites|Your site is at/);
    const both = make({ ...about, kept: true, domain: 'oakbakery.test' });
    assert.ok(both.text.includes(KEPT_FILES_LINE) && both.text.includes(atDomain('oakbakery.test')));
    assert.ok(both.html.includes('press Moving away on the site'));
    assert.doesNotMatch(both.text, /\u2014|\brepo\b|five steps/);
    assert.ok(make({ ...about, domain: 'oakbakery.test' }).text.includes(atDomain('oakbakery.test')), 'a site in its own repository at its own domain');
  }
  assert.ok(editingStoppedMail(about).text.includes('If you would rather move the site to another host, you can do that at any time.'));
  assert.ok(!editingStoppedMail({ ...about, domain: 'oakbakery.test' }).text.includes('If you would rather move the site to another host'), 'moving is said once, with the steps');
  assert.ok(hostingEndingMail({ ...about, kept: true }).text.includes(`Nothing is lost. ${KEPT_FILES_LINE} You can subscribe later and put the site back up, or move it to another host.`));
});

test('leaving: the free-trial emails say of a hosted site Kiln keeps the files of that Kiln keeps them, not "your repository"', () => {
  const about = { origin: 'https://oak.example', plan: 'managed', endsAt: Date.UTC(2026, 11, 1), dashboard: DASH };
  for (const [make, OWN, KEPT] of [
    [trialEndingMail, 'Its files stay in your repository, and subscribing puts it back online.', "We'll keep its files for 30 days in case you come back."],
    [trialEndedMail, 'Its files stay in your repository, and subscribing before then brings it back online.', "We'll keep its files for 30 days after that, and subscribing before then brings everything back."],
  ]) {
    assert.ok(make(about).text.includes(OWN));
    const kept = make({ ...about, kept: true }).text;
    assert.ok(kept.includes(KEPT) && !/repository/.test(kept));
    assert.ok(make({ ...about, kept: true, domain: 'oakbakery.test' }).text.includes(atDomain('oakbakery.test')));
    assert.ok(!make({ ...about, plan: 'cloud', kept: true, domain: 'oakbakery.test' }).text.includes('Your site is at'), 'only where Kiln hosts the site');
  }
});

test('leaving: the email when editing stops is worded for a kept site that is live at its own domain, and other sites read as before', { skip: d1Skip }, async () => {
  const mail = box();
  const env = cloud(mail, HOSTS);
  const now = Date.now();
  hosted(env, 'oak', { until: now - 60e3, origin: 'https://oakbakery.test', repo: 'kiln-sites/oak-1a2b3c4d' });
  env.kiln_cloud.exec("UPDATE sites SET kept = 1 WHERE id = 'oak'");
  await saveDomainRow(env, 'oak', { name: 'oakbakery.test', zone_id: 'zone-1', state: 'live', ns1: 'ada.ns.cloudflare.com', ns2: 'bob.ns.cloudflare.com' });
  hosted(env, 'club', { until: now - 60e3 });
  hosted(env, 'waits', { until: now - 60e3 });   // its domain is not live yet: nothing is said of it
  await saveDomainRow(env, 'waits', { name: 'waits.test', zone_id: 'zone-2', state: 'waiting', ns1: 'ada.ns.cloudflare.com', ns2: 'bob.ns.cloudflare.com' });
  assert.deepEqual(await noticeEndingHosting(env, now), { sent: 3, undated: 0 });
  const of = (host) => JSON.stringify(mail.out.find(m => m && m.subject && m.subject.includes(host)));
  assert.ok(of('oakbakery.test').includes(KEPT_FILES_LINE));
  assert.ok(of('oakbakery.test').includes(atDomain('oakbakery.test')));
  assert.doesNotMatch(of('oakbakery.test'), /kiln-sites|GitHub repository/);
  assert.match(of('club.example'), /your own GitHub repository \(ada\/club\)/);
  assert.doesNotMatch(of('club.example'), /Your site is at|We keep your site/);
  assert.doesNotMatch(of('waits.example'), /Your site is at/);
});

test('leaving: a site Kiln took down says "Kiln keeps your site\'s files" to an owner who has never seen a repository', async () => {
  const { hostingSentence } = await import('../worker/hosting.js');
  assert.match(hostingSentence('trial_ended', { kept: true }), /ran out\. Kiln keeps your site's files\. Subscribe, and the site goes back up by itself within a few minutes\.$/);
  assert.match(hostingSentence('plan_ended', { kept: true }), /its plan ended\. Kiln keeps your site's files\. Subscribe again, and the site goes back up by itself/);
  assert.match(hostingSentence('trial_ended'), /Your repository is untouched\./);
  assert.match(hostingSentence('plan_ended'), /Your repository still has everything\./);
});

test('a site Kiln took down tells an owner who has not subscribed to subscribe first, and one who has to press the button', async () => {
  const { hostingSentence } = await import('../worker/hosting.js');
  // Free days ran out, nobody subscribed: there is no button yet, so the sentence starts with subscribing.
  assert.match(hostingSentence('trial_ended'), /ran out\. Your repository is untouched\. Subscribe, and the site goes back up by itself within a few minutes\.$/);
  assert.doesNotMatch(hostingSentence('trial_ended'), /Now that the site is subscribed/);
  // The owner has subscribed since: nothing tells them to subscribe again.
  assert.match(hostingSentence('trial_ended', { paid: true }), /ran out\. Your repository is untouched\. Now that the site is subscribed, it goes back up by itself within a few minutes\.$/);
  assert.doesNotMatch(hostingSentence('trial_ended', { paid: true }), /To put the site back, subscribe/);
  // The same for a plan that ended.
  assert.match(hostingSentence('plan_ended'), /Subscribe again, and the site goes back up by itself within a few minutes\.$/);
  assert.match(hostingSentence('plan_ended', { paid: true, kept: true }), /Kiln keeps your site's files\. Now that the site is subscribed again, it goes back up by itself within a few minutes\.$/);
});

test('the two emails about a hosted site coming down count its day as the failed-payment email does: in the operator\'s time zone', { skip: d1Skip }, async () => {
  // 01:30 UTC is the evening before in New York, so the two zones name different days. Editing stopped on such a moment.
  const until = Date.UTC(2026, 11, 22, 1, 30), down = until + 30 * DAY;   // down: Wednesday, January 20, 8:30 pm in New York
  const words = { origin: 'https://club.example', plan: 'managed', repo: 'ada/club', endsAt: down, dashboard: 'https://app.example' };
  for (const make of [editingStoppedMail, hostingEndingMail]) {
    assert.match(make({ ...words, timeZone: 'America/New_York' }).subject, /Wednesday, January 20$/);
    assert.doesNotMatch(make({ ...words, timeZone: 'America/New_York' }).text, /January 21/);
    assert.match(make(words).subject, /Wednesday, January 20$/, 'no zone given: the same');
  }
  for (const [zone, day] of [[undefined, 'Wednesday, January 20'], ['Europe/Paris', 'Thursday, January 21']]) {
    const mail = box();
    const env = cloud(mail, { ...HOSTS, ...(zone ? { OPERATOR_TIMEZONE: zone } : {}) });
    hosted(env, 'club', { until, status: 'past_due' });
    assert.equal((await noticeEndingHosting(env, until + 60e3)).sent, 1);
    assert.equal((await noticeEndingHosting(env, until + 23 * DAY + 60e3)).sent, 1);
    assert.deepEqual(subjects(mail), [`Editing is off for club.example, and the site stays online until ${day}`, `club.example comes down on ${day}`], String(zone));
  }
});

test('every email that names a day names the one the dashboard and Stripe name: an evening in the United States is not the next day', async () => {
  const { moveStopsMail, domainNameServersMail, domainReminderMail, forwardWaitingMail, cardFailedMail } = await import('../worker/mail.js');
  const at = Date.UTC(2026, 11, 29, 1, 10);   // 8:10 in the evening of Monday, December 28 in New York
  const of = { origin: 'https://oak.example', name: 'Oak Bakery', address: 'https://oak.kiln-sites.workers.dev', dashboard: DASH, plan: 'managed', from: 'https://old.example', pages: 5 };
  const each = {
    added: (z) => siteAddedMail({ ...of, endsAt: at, ...z }), started: (z) => siteStartedMail({ ...of, endsAt: at, ...z }), copied: (z) => siteCopiedMail({ ...of, endsAt: at, ...z }),
    copiedOwnHost: (z) => siteCopiedMail({ ...of, endsAt: at, own: { host: 'Netlify' }, ...z }),
    ending: (z) => trialEndingMail({ ...of, endsAt: at, ...z }), ended: (z) => trialEndedMail({ ...of, downAt: at, ...z }), move: (z) => moveStopsMail({ ...of, stopsAt: at, ...z }),
    nameServers: (z) => domainNameServersMail({ ...of, givesUpAt: at, ...z }), reminder: (z) => domainReminderMail({ ...of, givesUpAt: at, ...z }), forward: (z) => forwardWaitingMail({ address: 'a@oak.example', inbox: 'b@oak.example', givesUpAt: at, ...z }),
    card: (z) => cardFailedMail({ ...of, stopsAt: at, ...z }),
  };
  const realNow = Date.now; Date.now = () => at - 7 * DAY;
  try {
    for (const [kind, mail] of Object.entries(each)) {
      const said = (m) => `${m.subject}\n${m.text}`;
      assert.match(said(mail({})), /December 28/, kind); assert.doesNotMatch(said(mail({})), /December 29/, kind);
      assert.match(said(mail({ timeZone: 'Europe/Paris' })), /December 29/, `${kind}: the service's own zone is followed`);
    }
  } finally { Date.now = realNow; }
  assert.equal(dayWords(at), 'Monday, December 28');
  assert.equal(dayWords(at, 'no such zone'), 'Tuesday, December 29', 'a zone that is none is UTC');
});

test('the days in the emails follow the service\'s OPERATOR_TIMEZONE, as the operator\'s own do', async () => {
  const { readFileSync } = await import('node:fs');
  // Every email with a day that cloud.js and bring.js send is given the zone.
  const src = ['cloud.js', 'bring.js'].map(f => readFileSync(new URL(`../worker/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const name of ['siteAddedMail', 'siteStartedMail', 'siteCopiedMail', 'trialEndingMail', 'trialEndedMail', 'domainNameServersMail', 'domainReminderMail', 'forwardWaitingMail']) {
    const calls = src.split(`${name}({`).slice(1);
    assert.ok(calls.length, name);
    for (const c of calls) assert.ok(c.slice(0, 1100).includes('timeZone: operatorTimeZone(env)'), `${name} is sent without the zone`);
  }
});

test('the emails name the button as the dashboard does: Edit site', () => {
  const of = { name: 'Oak Bakery', address: 'https://oak.kiln-sites.workers.dev', from: 'https://old.example', pages: 5, endsAt: Date.now() + DAY, dashboard: DASH };
  for (const m of [siteStartedMail(of), siteCopiedMail(of)]) { assert.match(m.text, /press Edit site on the site's row/); assert.doesNotMatch(m.text, /Open the editor/); }
});

test('a busy day: everybody hears two days before their free days end, and everybody hears that they ended', { skip: d1Skip }, async () => {
  const mail = box(), env = cloud(mail), many = 60, start = Date.now() - 30 * DAY;
  const to = (re) => mail.out.filter((m) => re.test(m.subject || '')).map((m) => String(m.to?.email || m.to)).sort();
  // Sixty people inside one minute, and one with no address, who holds nobody up.
  for (let i = 0; i < many; i++) {
    addAccount(env, { id: `b${i}`, email: `p${i}@example.com` });
    addSite(env, { id: `b${i}`, account_id: `b${i}`, repo: `r/x${i}`, origin: `https://x${i}.example`, status: 'trialing', created_at: start + i * 1000 });
  }
  const real = Date.now;
  let t = start + 5 * DAY + many * 1000;
  Date.now = () => t;
  try {
    for (let run = 0; run < 3; run++, t += 300e3) await expireStaleTrials(env);
    assert.equal(new Set(to(/ends/)).size, many, 'all of them within three runs, fifteen minutes');
    t = start + 7 * DAY + many * 1000;
    const live = () => env.kiln_cloud.row("SELECT COUNT(*) n FROM sites WHERE status = 'trialing' AND id LIKE 'b%'").n;
    await expireStaleTrials(env);
    assert.equal(live(), many - 25, 'a run ends only the trials whose owners it writes to');
    for (let run = 0; run < 2; run++) { t += 300e3; await expireStaleTrials(env); }
    assert.equal(live(), 0);
    assert.equal(new Set(to(/has ended/)).size, many);
    assert.equal(to(/has ended/).length, many, 'once each');
  } finally { Date.now = real; }
});
