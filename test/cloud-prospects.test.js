/**
 * The box on kilncms.com, "Email me how Kiln works" (worker/prospects.js,
 * migration 0033): one email with the wording page's words and footer, once
 * per address in 30 days, five asks an hour from one connection, 40 emails an
 * hour for the service, refusals that answer like a sent email, plain errors
 * for a bad address and a failed Turnstile, the switch, the missing secret,
 * a site's address that tries to carry a header or markup, the two origins,
 * the operator's list and its refusals, and the 90-day removal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addAccount, d1Skip } from './d1-fake.js';
import { prospectsAsk, pruneProspects, THANKS, PROSPECT_FOOTER } from '../worker/prospects.js';

const HOUR = 3600e3, DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 15, 0);
const SITE = 'https://kilncms.com';
const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

function world(extra = {}) {
  const sent = [], kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', PROSPECTS: 'on', TURNSTILE_SECRET: 'ts-secret',
    NOTIFY: { send: async (m) => { sent.push(m); return { messageId: 'm' }; } },
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', OPERATOR_NAME: 'Olive Example',
    CLOUD_DASHBOARD: 'https://app.example', ...extra,
  });
  addAccount(env, { id: 'acct-op', github_login: 'operator', created_at: 1 });
  kv.map.set('csess:op', JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:cust', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 77, gh: 'gho_ada' }));
  return { env, sent, db: env.kiln_cloud };
}

/** Turnstile answers success only for the token 'good'; every call is kept. */
const turnstile = (fn) => withFetch(async (url, init) => {
  if (url !== VERIFY) return undefined;
  return new Response(JSON.stringify({ success: init.body.get('secret') === 'ts-secret' && init.body.get('response') === 'good' }), { headers: { 'Content-Type': 'application/json' } });
}, fn);
const asking = (body, { origin = SITE, ip = '203.0.113.7', method = 'POST' } = {}) => new Request('https://worker.example/prospects/ask', {
  method, headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}), ...(ip ? { 'CF-Connecting-IP': ip } : {}) },
  body: method === 'POST' ? JSON.stringify(body) : undefined,
});
async function ask(env, body, opts = {}) {
  const res = await (opts.now !== undefined ? prospectsAsk(asking(body, opts), env, { now: opts.now }) : worker.fetch(asking(body, opts), env));
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, headers: res.headers };
}
const good = (email, more = {}) => ({ email, turnstile: 'good', ...more });
const words = (site) => [
  'Hello,',
  `This is Olive, the founder of Kiln. Thank you for asking how Kiln would work for ${site}.`,
  "Kiln lets you change the words and pictures on your website by clicking on them, right on the page, and publishing when you're ready. If your site was made with a site builder, we copy its pages into Kiln for you. If it lives on GitHub, Kiln works with it where it is.",
  "To try it, sign up and tell us where your site is now. The first 7 days are free, and we don't ask for a card:\nhttps://app.example/",
  'If you have a question first, just reply to this email. It comes straight to me.',
  'Olive Example\nKiln',
  "You're receiving this because this address was entered on kilncms.com to ask how Kiln works. We won't email you again unless you sign up.",
].join('\n\n');

test('a good ask sends exactly one plain email with the page\'s words and footer, and keeps a row without the connection', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await turnstile(async (calls) => {
    const r = await ask(env, good('Ada@Bakery-Atl.com'));
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, message: THANKS });
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, VERIFY);
  });
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.deepEqual(Object.keys(m).sort(), ['from', 'replyTo', 'subject', 'text', 'to']);
  assert.equal(m.to, 'ada@bakery-atl.com');
  assert.deepEqual(m.from, { email: 'hello@example.com', name: 'Olive Example' });
  assert.equal(m.replyTo, 'hello@example.com');
  assert.equal(m.subject, 'How Kiln works');
  assert.equal(m.text, words('your site'));
  assert.ok(m.text.endsWith(PROSPECT_FOOTER));
  const row = db.row('SELECT * FROM prospects');
  assert.equal(row.email, 'ada@bakery-atl.com');
  assert.equal(row.site, null);
  assert.equal(row.sent, 1);
  assert.ok(!JSON.stringify(row).includes('203.0.113.7'));
  const keys = db.db.prepare('SELECT key FROM gates').all().map(g => g.key).join(' ');
  assert.ok(!keys.includes('203.0.113.7') && !keys.includes('bakery'), keys);
});

test('the site\'s address is filled in as a person writes it', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await turnstile(() => ask(env, good('ben@bakery-atl.com', { site: 'www.Bakery-Atl.com/menu?x=1' })));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, words('www.bakery-atl.com/menu'));
  assert.equal(db.row('SELECT site FROM prospects').site, 'https://www.bakery-atl.com/menu');
});

test('the same address within 30 days sends nothing and answers the same; after 30 days it may ask again', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await turnstile(async () => {
    assert.deepEqual((await ask(env, good('ada@bakery-atl.com'), { now: T0 })).json, { ok: true, message: THANKS });
    const again = await ask(env, good('ADA@bakery-atl.com'), { now: T0 + 29 * DAY, ip: '198.51.100.1' });
    assert.equal(again.status, 200);
    assert.deepEqual(again.json, { ok: true, message: THANKS });
    assert.equal(sent.length, 1);
    await ask(env, good('ada@bakery-atl.com'), { now: T0 + 30 * DAY + 1, ip: '198.51.100.2' });
    assert.equal(sent.length, 2);
  });
});

test('six asks from one connection in an hour: the sixth sends nothing, is not checked with Turnstile, and answers the same', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await turnstile(async (calls) => {
    for (let i = 1; i <= 5; i++) assert.equal((await ask(env, good(`p${i}@bakery-atl.com`), { now: T0 + i })).status, 200);
    assert.equal(sent.length, 5);
    const sixth = await ask(env, good('p6@bakery-atl.com'), { now: T0 + 10 * 60e3 });
    assert.deepEqual(sixth.json, { ok: true, message: THANKS });
    assert.equal(sent.length, 5);
    assert.equal(calls.length, 5);
    await ask(env, good('p6@bakery-atl.com'), { now: T0 + HOUR + 1 });   // the next hour
    assert.equal(sent.length, 6);
  });
});

test('40 emails an hour for the whole service; the 41st answers the same, is kept as not sent, and may ask again later', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await turnstile(async () => {
    for (let i = 1; i <= 41; i++) assert.deepEqual((await ask(env, good(`c${i}@bakery-atl.com`), { now: T0 + i, ip: `192.0.2.${i}` })).json, { ok: true, message: THANKS });
    assert.equal(sent.length, 40);
    assert.equal(db.row("SELECT sent FROM prospects WHERE email = 'c41@bakery-atl.com'").sent, 0);
    await ask(env, good('c41@bakery-atl.com'), { now: T0 + HOUR + 100, ip: '192.0.2.99' });
    assert.equal(sent.length, 41);
    assert.equal(sent[40].to, 'c41@bakery-atl.com');
  });
});

test('a bad address gets a plain error, and nothing is checked, counted or sent', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await turnstile(async (calls) => {
    for (const email of ['', 'not-an-address', 'Ada <ada@bakery-atl.com>', 'ada@bakery-atl.com, eve@bakery-atl.com', 'ada@localhost', 'ada@club.example', 'ada@203.0.113.9', 'ada@bakery-atl.com\r\nBcc: eve@bakery-atl.com', 42, null]) {
      const r = await ask(env, { email, turnstile: 'good' });
      assert.equal(r.status, 400, String(email));
      assert.equal(r.json.code, 'bad_email');
      assert.match(r.json.error, /does not look right/);
    }
    assert.equal(calls.length, 0);
  });
  assert.equal(sent.length, 0);
  assert.equal(db.row('SELECT COUNT(*) n FROM prospects').n, 0);
});

test('a failed or missing Turnstile gets a plain error and sends nothing', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await turnstile(async (calls) => {
    const failed = await ask(env, good('ada@bakery-atl.com', { turnstile: 'bad' }));
    assert.equal(failed.status, 403);
    assert.equal(failed.json.code, 'turnstile');
    assert.equal(calls.length, 1);
    const missing = await ask(env, { email: 'ada@bakery-atl.com' });
    assert.equal(missing.status, 400);
    assert.equal(missing.json.code, 'turnstile');
    assert.equal(calls.length, 1);
  });
  assert.equal(sent.length, 0);
});

test('with the switch off (or no sender, or no operator\'s name) the route answers 404, its preflight too', { skip: d1Skip }, async () => {
  for (const extra of [{ PROSPECTS: 'off' }, { PROSPECTS: undefined }, { PROSPECTS: 'yes' }, { OPERATOR_NAME: '' }, { CUSTOMER_MAIL_FROM: '' }]) {
    const { env, sent } = world(extra);
    await turnstile(async (calls) => {
      assert.equal((await ask(env, good('ada@bakery-atl.com'))).status, 404);
      assert.equal((await ask(env, null, { method: 'OPTIONS' })).status, 404);
      assert.equal(calls.length, 0);
    });
    assert.equal(sent.length, 0);
  }
});

test('without the Turnstile secret the route answers 503 and sends nothing', { skip: d1Skip }, async () => {
  const { env, sent } = world({ TURNSTILE_SECRET: '' });
  await turnstile(async (calls) => {
    const r = await ask(env, good('ada@bakery-atl.com'));
    assert.equal(r.status, 503);
    assert.equal(r.json.code, 'unavailable');
    assert.equal(calls.length, 0);
  });
  assert.equal(sent.length, 0);
});

test('a site\'s address that tries to carry a header or markup is refused or stays plain text in the body', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await turnstile(async () => {
    for (const site of ['bakery-atl.com\r\nBcc: eve@bakery-atl.com', 'bakery-atl.com\nSubject: hi', 'https://bakery-atl.com/<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'javascript:alert(1)', 'kilncms.com', `bakery-atl.com/${'a'.repeat(200)}`]) {
      const r = await ask(env, good('ada@bakery-atl.com', { site }), { ip: null });
      assert.equal(r.status, 400, site);
      assert.equal(r.json.code, 'bad_site');
    }
    assert.equal(sent.length, 0);
    await ask(env, good('ada@bakery-atl.com', { site: 'bakery-atl.com/%3Cb%3Ehi%3C%2Fb%3E' }));
  });
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0]).sort(), ['from', 'replyTo', 'subject', 'text', 'to']);
  assert.equal(sent[0].subject, 'How Kiln works');
  assert.ok(sent[0].text.includes('would work for bakery-atl.com/%3Cb%3Ehi%3C%2Fb%3E.'));
  assert.ok(!/[<>]/.test(sent[0].text));
});

test('only kilncms.com and its Pages previews may send it; any other page, or none, is refused before anything is read', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await turnstile(async (calls) => {
    for (const origin of ['https://evil.example', 'https://kilncms.com.evil.example', 'http://kilncms.com', 'https://www.kilncms.com', 'https://a.kilncms.pages.dev.evil.example', 'https://kilncms-com.pages.dev', null]) {
      const r = await ask(env, good('ada@bakery-atl.com'), { origin });
      assert.equal(r.status, 403, String(origin));
      assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
      const pre = await ask(env, null, { origin, method: 'OPTIONS' });
      assert.equal(pre.status, 403);
      assert.equal(pre.headers.get('Access-Control-Allow-Origin'), null);
    }
    assert.equal(calls.length, 0);
    const pre = await ask(env, null, { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
    assert.match(pre.headers.get('Access-Control-Allow-Methods'), /POST/);
    assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Content-Type/);
    const preview = 'https://prospects-box.kilncms.pages.dev';
    const r = await ask(env, good('ada@bakery-atl.com'), { origin: preview });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), preview);
  });
  assert.equal(sent.length, 1);
});

test('the operator\'s list: newest first, with whether they signed up since; refused signed out, to a customer, and to a Google or email sign-in carrying the operator\'s GitHub id', { skip: d1Skip }, async () => {
  const { env } = world();
  await turnstile(async () => {
    await ask(env, good('ada@example.com', { site: 'bakery-atl.com' }), { now: T0 });
    await ask(env, good('ben@bakery-atl.com'), { now: T0 + 60e3, ip: '198.51.100.3' });
  });
  const list = async (token) => {
    const res = await worker.fetch(new Request('https://worker.example/admin/cloud/prospects', { headers: token ? { Authorization: `Bearer ${token}` } : {} }), env);
    return { status: res.status, json: await res.json() };
  };
  const op = await list('op');
  assert.equal(op.status, 200);
  assert.equal(op.json.recording, true);
  assert.deepEqual(op.json.prospects.map(p => [p.email, p.site, p.at, p.sent, p.signed_up]), [
    ['ben@bakery-atl.com', null, T0 + 60e3, true, false],
    ['ada@example.com', 'https://bakery-atl.com', T0, true, true],   // acct-1 has ada@example.com
  ]);
  for (const token of [null, 'cust', 'google', 'email', 'no-such-session']) {
    const r = await list(token);
    assert.equal(r.status, 403, String(token));
    assert.ok(!JSON.stringify(r.json).includes('bakery'));
  }
  const off = world({ PROSPECTS: 'off' });
  const res = await worker.fetch(new Request('https://worker.example/admin/cloud/prospects', { headers: { Authorization: 'Bearer op' } }), off.env);
  assert.deepEqual(await res.json(), { ok: true, recording: false, prospects: [] });
});

test('rows older than 90 days are removed; newer ones stay', { skip: d1Skip }, async () => {
  const { env, db } = world();
  db.exec("INSERT INTO prospects (email, site, at, sent) VALUES ('old@bakery-atl.com', NULL, ?, 1)", T0 - 91 * DAY);
  db.exec("INSERT INTO prospects (email, site, at, sent) VALUES ('new@bakery-atl.com', NULL, ?, 1)", T0 - 89 * DAY);
  assert.deepEqual(await pruneProspects(env, { now: T0 }), { ran: true, removed: 1 });
  assert.deepEqual(db.db.prepare('SELECT email FROM prospects').all().map(r => r.email), ['new@bakery-atl.com']);
});
