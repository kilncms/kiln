/**
 * A sign-in link that could not be sent names the site it was asked for in the
 * problem tally (worker/problems.js, email_not_sent / customer), so that the
 * operator can tell its owner; the address it was for is never kept.
 *
 * What the person is told: at the dashboard, where every address is sent a
 * link, that it did not go and which other ways in there are; at a site,
 * nothing, on the page or by the time it takes, since only an address on the
 * site's list has an email to fail. The operator is told once an hour.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, ORIGIN } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const REPO = 'acme/club';

test('a sign-in link that cannot be sent leaves one problem row for its site, and no address', { skip: d1Skip }, async () => {
  const kv = fakeKV({
    [`rid:42`]: { id: 42, name: REPO, at: 1 }, [`rname:${REPO}`]: { id: 42, at: 1 },
    [`people:${REPO}`]: [{ email: 'ada@example.com', name: 'Ada', role: 'editor', days: 30, paths: [''], keys: [], features: [] }],
  });
  const cloud = cloudEnv(kv);
  addSite(cloud, { id: 'site-7', repo: REPO, origin: ORIGIN });
  const env = { KILN: kv, kiln_cloud: cloud.kiln_cloud, PROBLEM_TALLY: 'on', ALLOWED_ORIGINS: ORIGIN, CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async () => { throw new Error('mail is down'); } } };
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try {
    await withFetch(async () => undefined, () => worker.fetch(new Request('https://worker.example/email/login', { method: 'POST', body: new URLSearchParams({ origin: ORIGIN, return_to: '/', repo: REPO, email: 'ada@example.com' }) }), env));
  } finally { [console.log, console.warn, console.error] = was; }
  const rows = cloud.kiln_cloud.db.prepare('SELECT kind, site_id, detail, count FROM problem_tally').all().map(r => ({ ...r }));
  assert.deepEqual(rows, [{ kind: 'email_not_sent', site_id: 'site-7', detail: 'customer', count: 1 }]);
  assert.ok(!JSON.stringify(cloud.kiln_cloud.db.prepare('SELECT * FROM problem_tally').all()).includes('ada@example.com'));
});

const DASH = 'https://app.example';
/** A service with one person on a site's list and the operator's alerts on. `mail` is what sending to a customer does. */
function world(mail) {
  const kv = fakeKV({
    [`rid:42`]: { id: 42, name: REPO, at: 1 }, [`rname:${REPO}`]: { id: 42, at: 1 },
    [`people:${REPO}`]: [{ email: 'ada@example.com', name: 'Ada', role: 'editor', days: 30, paths: [''], keys: [], features: [] }],
  });
  const alerts = [];
  const env = cloudEnv(kv, {
    ALLOWED_ORIGINS: ORIGIN, CLOUD_DASHBOARD: DASH, CUSTOMER_MAIL_FROM: 'hello@kiln.example', OWNER_ALERTS: 'on', NOTIFY_TO: 'op@example.com',
    NOTIFY: { send: async (m) => { if ('raw' in m) { alerts.push(m.raw); return {}; } return mail(m); } },
  });
  addSite(env, { id: 'site-7', repo: REPO, origin: ORIGIN });
  return { env, alerts };
}
const down = async () => { throw new Error('daily sending limit reached'); };
const AT_SITE = { origin: ORIGIN, return_to: '/', repo: REPO };
async function ask(env, form, ctx) {
  const was = console.warn;
  console.warn = () => {};
  try {
    return await withFetch(async () => undefined, async () => {
      const res = await worker.fetch(new Request('https://worker.example/email/login', { method: 'POST', body: new URLSearchParams(form) }), env, ctx);
      return { status: res.status, page: await res.text(), headers: [...res.headers].sort().join('\n') };
    });
  } finally { console.warn = was; }
}
/** The hour of the clock stands still, so a test that crosses it does not see two alerts. */
async function atHour(h, fn) {
  const real = Date.now;
  Date.now = () => Date.UTC(2026, 11, 21, h, 30);
  try { return await fn(); } finally { Date.now = real; }
}

test('the dashboard: an email that cannot be sent is said, with the other ways in, and the operator is told once that hour', { skip: d1Skip }, async () => {
  const { env, alerts } = world(down);
  await atHour(10, async () => {
    const r = await ask(env, { for: 'dashboard', email: 'eve@example.com' });
    assert.equal(r.status, 503);
    assert.match(r.page, /<h1>We could not send the email<\/h1>/);
    assert.match(r.page, /could not be sent just now\. Go back to the Kiln dashboard and use Continue with Google or Continue with GitHub, or try again later\./);
    assert.match(r.page, new RegExp(`href="${DASH}/?">Back to the Kiln dashboard`));
    assert.doesNotMatch(r.page, /Check your email|on its way|name="code"/);
    for (const email of ['ben@example.com', 'cat@example.com']) assert.equal((await ask(env, { for: 'dashboard', email })).status, 503);
    assert.equal(alerts.length, 1, 'once, however many fail');
    assert.match(alerts[0], /Subject: Kiln: a sign-in email could not be sent/);
    assert.match(alerts[0], /for the Kiln dashboard/);
    assert.doesNotMatch(alerts[0], /eve@example\.com/);
  });
  await atHour(11, () => ask(env, { for: 'dashboard', email: 'dan@example.com' }));
  assert.equal(alerts.length, 2, 'and once in the next hour');
});

test('the dashboard: an email that goes is answered as before', { skip: d1Skip }, async () => {
  const { env, alerts } = world(async () => ({ messageId: 'm' }));
  const r = await ask(env, { for: 'dashboard', email: 'eve@example.com' });
  assert.equal(r.status, 200);
  assert.match(r.page, /<h1>Check your email<\/h1>/);
  assert.equal(alerts.length, 0);
});

test('a site: when emails cannot be sent, an address on the list and one that is not get the very same answer, and the operator is told', { skip: d1Skip }, async () => {
  const { env, alerts } = world(down);
  await atHour(10, async () => {
    const later = [];
    const ctx = { waitUntil: (p) => later.push(p) };
    const same = (r, email) => ({ ...r, page: r.page.replaceAll(email, 'ADDRESS').replace(/name="req" value="[a-f0-9]{64}"/, 'REQ') });
    const on = same(await ask(env, { ...AT_SITE, email: 'ada@example.com' }, ctx), 'ada@example.com');
    const off = same(await ask(env, { ...AT_SITE, email: 'not@example.com' }, ctx), 'not@example.com');
    assert.deepEqual(on, off);
    assert.equal(on.status, 200);
    assert.match(on.page, /If ADDRESS can sign in to /);
    await Promise.all(later);
    assert.equal(alerts.length, 1);
    assert.ok(alerts[0].includes(`for ${new URL(ORIGIN).host}`));
    assert.doesNotMatch(alerts[0], /ada@example\.com/);
  });
});

test('a site: the answer does not wait for the email, so the time it takes does not tell who is on the list', { skip: d1Skip }, async () => {
  let go;
  const sent = [];
  const { env } = world((m) => new Promise(r => { go = () => { sent.push(m); r({}); }; }));   // mail that takes as long as it likes
  const later = [];
  const r = await ask(env, { ...AT_SITE, email: 'ada@example.com' }, { waitUntil: (p) => later.push(p) });
  assert.equal(r.status, 200);
  assert.equal(sent.length, 0);
  while (!go) await new Promise(r2 => setTimeout(r2, 1));
  go();
  await Promise.all(later);
  assert.equal(sent[0].to, 'ada@example.com');
  const token = /email\/open\?t=([a-f0-9]{64})/.exec(sent[0].text)[1];
  const open = await withFetch(async () => undefined, async () => (await worker.fetch(new Request(`https://worker.example/email/open?t=${token}`), env)).text());
  assert.match(open, /This link signs in ada@example\.com\./, 'the link works');
});
