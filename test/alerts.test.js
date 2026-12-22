/**
 * The operator's alerts (worker/alerts.js). Switched off, nothing is read and
 * nothing is sent. Switched on, each alert goes only while its recording is
 * on, at its threshold and not below it, at most once an hour for its kind,
 * and one that cannot be sent never stops the request that set it off.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { sendAlert, alertPayments, alertStripeRefused, alertSecurity, alertPublishes, alertTest, TEST_ASK } from '../worker/alerts.js';
import { noteSecurity } from '../worker/security-log.js';
import { fakeKV, withFetch, editorEnv, call, jsonRes, b64, REPO, ORIGIN } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const MINUTE = 60e3, HOUR = 3600e3;
const SWITCHES = { ALERTS: 'on', ACTIVITY_RECORD: 'on', SECURITY_LOG: 'on', PROBLEM_TALLY: 'on' };

/** A mailbox: what notifyOwner hands the send_email binding, as subject and body. */
function mailbox() {
  const mail = [];
  const NOTIFY = { send: async (m) => mail.push({ subject: /\r\nSubject: (.*)\r\n/.exec(m.raw)[1], text: m.raw.slice(m.raw.indexOf('\r\n\r\n') + 4) }) };
  return { mail, env: { NOTIFY, NOTIFY_TO: 'owner@kiln.example' } };
}
const subjects = (mail) => mail.map(m => m.subject);
const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  const said = [];
  console.log = console.warn = console.error = (s) => said.push(String(s));
  try { await fn(); } finally { [console.log, console.warn, console.error] = was; }
  return said;
};

function world(extra = {}) {
  const kv = fakeKV();
  const box = mailbox();
  const env = cloudEnv(kv, { ...SWITCHES, ...box.env, ...extra });
  addAccount(env, { id: 'acct-uma', github_login: 'uma', email: 'uma@example.com' });
  addSite(env, { stripe_subscription_id: 'sub_club' });                                             // site-1, ada/club
  addSite(env, { id: 'site-2', account_id: 'acct-uma', repo: 'uma/cafe', origin: 'https://cafe.example', stripe_subscription_id: 'sub_cafe' });
  return { env, kv, mail: box.mail };
}

let seq = 0;
const stripeEvent = (env, type, object, { secret = 'whsec', made = 0 } = {}) => {   // `made`: seconds from now it was made at
  const t = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: `evt_alert_${++seq}`, object: 'event', type, created: t + made, data: { object } });
  const header = `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
  return worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), env);
};
const failedPayment = (env, siteId, subId) => stripeEvent(env, 'invoice.payment_failed', { id: `in_${++seq}`, object: 'invoice', parent: { subscription_details: { subscription: subId, metadata: { site_id: siteId } } } });
const alerted = (mail) => mail.filter(m => m.subject.startsWith('Kiln alert:'));

test('switched off, or with its recording off, an alert asks nothing and sends nothing', async () => {
  const asked = [];
  const nothing = (what) => async () => { asked.push(what); throw new Error(what); };
  const base = () => ({ KILN: { get: nothing('kv get'), put: nothing('kv put') }, kiln_cloud: { prepare: () => { asked.push('database'); throw new Error('asked'); } }, ...mailbox().env });
  const all = async (env) => [await alertPayments(env), await alertStripeRefused(env), await alertSecurity(env), await alertPublishes(env)];
  for (const ALERTS of [undefined, 'off', 'ON', '', 'yes']) {
    const env = { ...base(), ...SWITCHES, ALERTS };
    assert.deepEqual(await all(env), [false, false, { ran: false }, false], `ALERTS=${ALERTS}`);
    assert.equal(await sendAlert(env, 'security', 's', ['l']), false);
  }
  assert.deepEqual(await all({ ...base(), ALERTS: 'on' }), [false, false, { ran: false }, false], 'no recording is on');
  assert.deepEqual(asked, []);
});

test('one alert of each kind an hour, with the subject marked; two at once send one', async () => {
  const kv = fakeKV(), box = mailbox();
  const env = { KILN: kv, ALERTS: 'on', ...box.env };
  const t0 = Date.now();
  assert.deepEqual(await Promise.all([sendAlert(env, 'security', 'one', ['a'], { now: t0 }), sendAlert(env, 'security', 'two', ['b'], { now: t0 })]), [true, false]);
  assert.equal(await sendAlert(env, 'security', 'soon', ['c'], { now: t0 + 59 * MINUTE }), false);
  assert.equal(await sendAlert(env, 'publishes', 'another kind', ['d'], { now: t0 + MINUTE }), true);
  assert.equal(await sendAlert(env, 'security', 'later', ['e'], { now: t0 + 61 * MINUTE }), true);
  assert.deepEqual(subjects(box.mail), ['Kiln alert: one', 'Kiln alert: another kind', 'Kiln alert: later']);
  assert.equal(kv.map.get('alert:security'), String(t0 + 61 * MINUTE));
  assert.ok(kv.expires.get('alert:security') <= Math.floor(Date.now() / 1000) + 3600, 'the mark goes by itself');
});

test('when the mark cannot be kept nothing is sent, one log line says so, and nothing throws', async () => {
  const box = mailbox();
  const broken = { get: async () => { throw new Error('kv down'); }, put: async () => { throw new Error('kv down'); } };
  const env = { KILN: broken, ...SWITCHES, kiln_cloud: { prepare: () => { throw new Error('database down'); } }, ...box.env };
  const said = await hushed(async () => {
    assert.equal(await sendAlert(env, 'security', 's', ['l']), false);
    assert.equal(await alertStripeRefused(env), false);
    assert.equal(await alertPayments(env), false);
    assert.equal(await alertPublishes(env), false);
  });
  assert.deepEqual(box.mail, []);
  assert.deepEqual([...new Set(said.map(s => JSON.parse(s).evt))], ['alert_not_sent']);
});

test('two failed payments within a day are one alert naming both sites; one is none', { skip: d1Skip }, async () => {
  const { env, mail } = world();
  await quiet(async () => {
    assert.equal((await failedPayment(env, 'site-1', 'sub_club')).status, 200);
    assert.deepEqual(alerted(mail), [], 'one failed payment is not an alert');
    assert.equal((await failedPayment(env, 'site-2', 'sub_cafe')).status, 200);
    assert.equal((await failedPayment(env, 'site-2', 'sub_cafe')).status, 200);   // within the hour: no second alert
  });
  assert.deepEqual(subjects(alerted(mail)), ['Kiln alert: payments failing, 2 in 24 hours']);
  const { text } = alerted(mail)[0];
  for (const part of ['What happened.', 'What it affects. 2 sites', 'First thing to do.', 'ada/club', 'uma/cafe']) assert.ok(text.includes(part), part);
  // A day later those two are no longer within a day of each other.
  assert.equal(await alertPayments(env, { now: Date.now() + 25 * HOUR }), false);
});

test('a failed payment is written down once, whichever of Stripe\'s two notices comes first, and counts for the alert', { skip: d1Skip }, async () => {
  const SITES = [['site-1', 'sub_club'], ['site-2', 'sub_cafe']];
  const sub = (siteId, subId, status, made) => ['customer.subscription.updated', { id: subId, object: 'subscription', status, metadata: { site_id: siteId }, latest_invoice: `in_${subId}` }, { made }];
  const bill = (siteId, subId, made, over = {}) => ['invoice.payment_failed', { id: `in_${subId}`, object: 'invoice', billing_reason: 'subscription_cycle', parent: { subscription_details: { subscription: subId, metadata: { site_id: siteId } } }, ...over }, { made }];
  const failures = (env) => env.kiln_cloud.all("SELECT site_id FROM activity WHERE kind = 'payment_failed' ORDER BY id").map(r => r.site_id);
  const run = async (each) => {
    const w = world();
    w.env.kiln_cloud.exec("UPDATE sites SET status = 'active'");
    await quiet(async () => { for (const [site, id] of SITES) for (const e of each(site, id)) assert.equal((await stripeEvent(w.env, ...e)).status, 200); });
    return { failures: failures(w.env), alerts: subjects(alerted(w.mail)) };
  };
  const both = { failures: ['site-1', 'site-2'], alerts: ['Kiln alert: payments failing, 2 in 24 hours'] };
  // The charge fails a second before the subscription is past due. In that order, the other way round, and with "past due" said once more.
  assert.deepEqual(await run((s, id) => [bill(s, id, -5), sub(s, id, 'past_due', -4)]), both);
  assert.deepEqual(await run((s, id) => [sub(s, id, 'past_due', -4), bill(s, id, -5)]), both);
  assert.deepEqual(await run((s, id) => [sub(s, id, 'past_due', -4), bill(s, id, -4), sub(s, id, 'past_due', -3)]), both, 'made in the same second');
  // Paid again before the late notice came: nothing is failing. The bill of a plan change is no failed payment in any order.
  const none = { failures: [], alerts: [] };
  assert.deepEqual(await run((s, id) => [sub(s, id, 'past_due', -4), sub(s, id, 'active', -3), bill(s, id, -5)]), none);
  assert.deepEqual(await run((s, id) => [sub(s, id, 'past_due', -4), bill(s, id, -5, { billing_reason: 'subscription_update' })]), none);
  assert.deepEqual(await run((s, id) => [bill(s, id, -5, { billing_reason: 'subscription_update' })]), none);
});

test("a message from Stripe with a wrong signature is an alert, once an hour, and only while the security log is on", { skip: d1Skip }, async () => {
  const off = world({ SECURITY_LOG: 'off' });
  await hushed(() => quiet(async () => assert.equal((await stripeEvent(off.env, 'invoice.paid', {}, { secret: 'wrong' })).status, 400)));
  assert.deepEqual(off.mail, []);
  const { env, mail } = world();
  await hushed(() => quiet(async () => {
    for (let i = 0; i < 3; i++) assert.equal((await stripeEvent(env, 'invoice.paid', {}, { secret: 'wrong' })).status, 400);
  }));
  assert.deepEqual(subjects(mail), ['Kiln alert: a message from Stripe was refused']);
});

test("a bare request to Stripe's address is refused and is no alert, and a refused message never uses up the hour of payments failing", { skip: d1Skip }, async () => {
  const { env, mail, kv } = world();
  const bare = (headers = {}) => worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers, body: '{}' }), env);
  const old = Math.floor(Date.now() / 1000) - 3600;
  await hushed(() => quiet(async () => {
    assert.equal((await bare()).status, 400, 'no signature at all: what the release check sends');
    assert.equal((await bare({ 'Stripe-Signature': 'nonsense' })).status, 400);
    assert.equal((await bare({ 'Stripe-Signature': `t=${old},v1=${'a'.repeat(64)}` })).status, 400, 'an old timestamp');
    assert.equal((await bare({ 'Stripe-Signature': `t=${old + 3600},v1=abc` })).status, 400, 'no signature of the right length');
  }));
  assert.deepEqual(mail, [], 'none of these has the shape of a message Stripe sends now');
  assert.equal(kv.map.has('alert:stripe_refused'), false);
  assert.equal(kv.map.has('alert:payments'), false);
  // One with the shape is an alert under its own kind; two failed payments right after are still theirs.
  await hushed(() => quiet(async () => {
    assert.equal((await stripeEvent(env, 'invoice.paid', {}, { secret: 'wrong' })).status, 400);
    assert.equal((await failedPayment(env, 'site-1', 'sub_club')).status, 200);
    assert.equal((await failedPayment(env, 'site-2', 'sub_cafe')).status, 200);
  }));
  assert.deepEqual(subjects(alerted(mail)), ['Kiln alert: a message from Stripe was refused', 'Kiln alert: payments failing, 2 in 24 hours']);
  assert.equal(kv.map.has('alert:stripe_refused'), true);
});

test('a burst: more than 100 refusals of one kind in an hour, or 30 wrong codes', { skip: d1Skip }, async () => {
  const now = Date.now();
  const burst = async (kind, n, { at = now - MINUTE } = {}) => {
    const { env, mail } = world();
    await Promise.all(Array.from({ length: n }, () => noteSecurity(env, { kind, detail: 'address', at })));
    assert.deepEqual(await alertSecurity(env, { now }), { ran: true });
    return mail;
  };
  assert.deepEqual(await burst('rate_limited', 100), []);
  assert.deepEqual(await burst('wrong_code', 29), []);
  assert.deepEqual(await burst('rate_limited', 500, { at: now - 2 * HOUR }), [], 'refusals of two hours ago');
  assert.deepEqual(subjects(await burst('rate_limited', 101)), ['Kiln alert: many refused requests in the last hour']);
  const codes = await burst('wrong_code', 30);
  assert.deepEqual(subjects(codes), ['Kiln alert: many refused requests in the last hour']);
  assert.ok(codes[0].text.includes('30 sign-in codes typed wrong'));
});

test('a reach into another account is an alert from the five-minute run; a refusal with no account behind it is not', { skip: d1Skip }, async () => {
  const { env, mail } = world();
  const run = () => hushed(() => quiet(() => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env)));
  await noteSecurity(env, { kind: 'cross_account', detail: 'admin' });
  await noteSecurity(env, { kind: 'cross_account', repo: 'ada/club', detail: 'origin_repo' });   // a crafted sign-in link: anyone's to send
  await run();
  assert.deepEqual(alerted(mail), []);
  await noteSecurity(env, { kind: 'cross_account', account_id: 'acct-uma', site_id: 'site-1', detail: 'site' });
  const said = await run();
  assert.ok(said.some(s => /"evt":"cron","job":"alerts","ok":true/.test(s)), 'the job is in the log');
  await run();
  assert.deepEqual(subjects(alerted(mail)), ['Kiln alert: a refused reach into another account']);
  assert.ok(alerted(mail)[0].text.includes('- site: account acct-uma, site ada/club, once, last '));
  assert.ok(!alerted(mail)[0].text.includes('- admin'));
  // An admin route refused to an account that is signed in does count.
  const signedIn = world();
  await noteSecurity(signedIn.env, { kind: 'cross_account', account_id: 'acct-uma', detail: 'admin' });
  await alertSecurity(signedIn.env);
  assert.deepEqual(subjects(signedIn.mail), ['Kiln alert: a refused reach into another account']);
});

test('the third publish GitHub does not take within an hour is an alert naming the site', { skip: d1Skip }, async () => {
  const { env: cloud, mail } = world();
  addSite(cloud, { id: 'site-3', repo: REPO, origin: ORIGIN });
  const env = { ...editorEnv(), kiln_cloud: cloud.kiln_cloud, PROBLEM_TALLY: 'on', ALERTS: 'on', NOTIFY: cloud.NOTIFY, NOTIFY_TO: cloud.NOTIFY_TO };
  const page = '<!doctype html><html><body><p data-k="a">Hello</p></body></html>';
  const github = async (url, init) => (init.method === 'PUT' ? jsonRes({ message: 'Server Error' }, 500) : jsonRes({ sha: 'abc', content: b64(page) }));
  const publish = () => call(env, 'PUT', `/gh/repos/${REPO}/contents/index.html`, { body: { message: 'Edit', content: b64(page), sha: 'abc', branch: 'main' } });
  await hushed(() => withFetch(github, async () => {
    assert.equal((await publish()).status, 500);
    assert.equal((await publish()).status, 500);
    assert.deepEqual(mail, [], 'two failures are not an alert');
    assert.equal((await publish()).status, 500);
    assert.equal((await publish()).status, 500);   // within the hour: no second alert
  }));
  assert.deepEqual(subjects(mail), ['Kiln alert: publishing is failing, 3 in an hour']);
  assert.ok(mail[0].text.includes(`- ${REPO} (editor): 3 times today, last `), mail[0].text);
  // An hour on, the earlier failures no longer count.
  assert.equal(await alertPublishes(env, { now: Date.now() + 2 * HOUR }), false);
});


test("the operator's test: asked for with a key in the store, the five-minute run sends one alert marked TEST by the same way, and removes the key", async () => {
  const kv = fakeKV(), box = mailbox();
  const env = { KILN: kv, ALERTS: 'on', ...box.env };
  assert.deepEqual(await alertTest(env), { ran: true, asked: false });
  assert.deepEqual(box.mail, [], 'not asked for: nothing is sent');
  kv.map.set(TEST_ASK, '1');
  const t0 = Date.now();
  assert.deepEqual(await alertTest(env, { now: t0 }), { ran: true, asked: true, sent: true });
  assert.deepEqual(subjects(box.mail), ['Kiln alert: TEST, no action needed']);
  for (const part of ['What happened. Nothing.', 'What it affects. Nothing.', 'First thing to do. Nothing', 'Kiln alert:']) assert.ok(box.mail[0].text.includes(part), part);
  assert.equal(kv.map.has(TEST_ASK), false, 'the key is removed, so it is sent once');
  assert.equal(kv.map.get('alert:test'), String(t0), 'the same hourly mark as any alert');
  // Asked again within the hour: the key goes, and no second mail.
  kv.map.set(TEST_ASK, '1');
  assert.deepEqual(await alertTest(env, { now: t0 + 10 * MINUTE }), { ran: true, asked: true, sent: false });
  assert.equal(box.mail.length, 1);
  assert.equal(kv.map.has(TEST_ASK), false);
  // Switched off, the store is not even read.
  const never = { get: async () => { throw new Error('read'); }, put: async () => { throw new Error('written'); }, delete: async () => { throw new Error('deleted'); } };
  for (const ALERTS of [undefined, 'off', 'ON']) assert.deepEqual(await alertTest({ KILN: never, ALERTS, ...mailbox().env }), { ran: false });
});

test("the five-minute run sends the operator's test when it is asked for, and only then", { skip: d1Skip }, async () => {
  const { env, mail, kv } = world();
  await quiet(async () => { await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env); });
  assert.deepEqual(alerted(mail), []);
  kv.map.set(TEST_ASK, '1');
  await quiet(async () => { await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env); });
  assert.deepEqual(subjects(alerted(mail)), ['Kiln alert: TEST, no action needed']);
  await quiet(async () => { await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env); });
  assert.equal(alerted(mail).length, 1);
});
