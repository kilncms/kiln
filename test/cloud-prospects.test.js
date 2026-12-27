/**
 * The box on kilncms.com, "Email me how Kiln works" (worker/prospects.js,
 * migration 0032): one email with the wording page's words and footer, always
 * "your site" and never the address the visitor typed, once per address in 30
 * days, five asks an hour from one connection (IPv6 by its /64), 20 emails an
 * hour and 100 a day for the service with one alert to the operator a window,
 * the asks past that kept and sent by the five-minute job (oldest first, once,
 * not after three days, three tries, nothing to somebody who signed up), 100
 * waiting at most and the box full past that for every address alike, an ask
 * that could not be kept told so, Turnstile's hostname and action, refusals
 * that answer like a sent email, plain errors for a bad address and a failed
 * Turnstile, the switch, the missing secret, a body over 8 KB, a site's address
 * that tries to carry a header or markup, the two origins, the operator's list
 * and its refusals, and the 90-day removal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addAccount, d1Skip } from './d1-fake.js';
import { prospectsAsk, prospectsPage, pruneProspects, sendWaitingProspects, connectionGroup, THANKS, PROSPECT_FOOTER, MAILS_PER_HOUR, MAILS_PER_DAY, MOST_WAITING, WAIT_DAYS, WAIT_TRIES, WAITING_A_RUN } from '../worker/prospects.js';
import { POSTAL } from '../worker/mail.js';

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

/** Turnstile answers success only for the token 'good', solved on kilncms.com with the action "prospects" unless `said` says other; every call is kept. */
const turnstile = (fn, said = {}) => withFetch(async (url, init) => {
  if (url !== VERIFY) return undefined;
  return new Response(JSON.stringify({ success: init.body.get('secret') === 'ts-secret' && init.body.get('response') === 'good', hostname: 'kilncms.com', action: 'prospects', ...said }), { headers: { 'Content-Type': 'application/json' } });
}, fn);
const customerMail = (sent) => sent.filter(m => 'text' in m);
const alerts = (sent) => sent.filter(m => 'raw' in m);
const ALERTED = { OWNER_ALERTS: 'on', NOTIFY_TO: 'op@example.com' };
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
  `This is Olive, the founder of Kiln. Thank you for asking how Kiln would work for ${site}!`,
  "With Kiln, you change the words and pictures on your website by clicking on them, right on the page, and publishing when you're ready. If your site was made with a site builder, we make a copy of its pages in Kiln for you. If your site's files are on GitHub, Kiln works with them where they are.",
  "To try it, sign up and tell us where your site is now. The first 7 days are free, and we don't ask for a card:\nhttps://app.example/",
  'If you have a question first, please reply to this email. It comes straight to me.',
  'Thanks again for your interest in Kiln!',
  'Olive Example\nKiln',
  "You're receiving this because this address was entered on kilncms.com to ask how Kiln works. We won't email you again unless you sign up.\n" + POSTAL,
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
  assert.ok(m.text.endsWith(`${PROSPECT_FOOTER}\n${POSTAL}`), 'the footer, then the postal line, end the email');
  const row = db.row('SELECT * FROM prospects');
  assert.equal(row.email, 'ada@bakery-atl.com');
  assert.equal(row.site, null);
  assert.equal(row.sent, 1);
  assert.ok(!JSON.stringify(row).includes('203.0.113.7'));
  const keys = db.db.prepare('SELECT key FROM gates').all().map(g => g.key).join(' ');
  assert.ok(!keys.includes('203.0.113.7') && !keys.includes('bakery'), keys);
});

test('the site\'s address is kept for the operator but never put in the email, which always says "your site"', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await turnstile(() => ask(env, good('ben@bakery-atl.com', { site: 'www.Bakery-Atl.com/menu?x=1' })));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, words('your site'));
  assert.ok(!/bakery-atl\.com\/menu|www\./i.test(sent[0].text));
  assert.equal(db.row('SELECT site FROM prospects').site, 'https://www.bakery-atl.com/menu');
});

test('a site\'s address holding a link, a line break or long text never reaches the email', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  const sites = ['claim-refund-now.com/USPS-parcel-held-pay-fee', 'https://claim-refund-now.com/pay', `bakery-atl.com/${'win-a-prize-'.repeat(15)}`.slice(0, 190)];
  await turnstile(async () => {
    for (const [i, site] of sites.entries()) assert.equal((await ask(env, good(`s${i}@bakery-atl.com`, { site }), { now: T0 + i, ip: `198.51.100.${i + 1}` })).status, 200, site);
    for (const site of ['claim-refund-now.com\r\nclick here', 'claim-refund-now.com\nPay now']) assert.equal((await ask(env, good('t@bakery-atl.com', { site }), { now: T0 })).status, 400);
  });
  assert.equal(sent.length, sites.length);
  for (const m of sent) {
    assert.equal(m.text, words('your site'));
    assert.ok(!/claim-refund|USPS|win-a-prize|https?:\/\/(?!app\.example\/)/i.test(m.text), m.text);
  }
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

test('six asks from one connection in an hour: the sixth sends nothing, is not checked with Turnstile, and says so', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  await turnstile(async (calls) => {
    for (let i = 1; i <= 5; i++) assert.equal((await ask(env, good(`p${i}@bakery-atl.com`), { now: T0 + i })).status, 200);
    assert.equal(sent.length, 5);
    const sixth = await ask(env, good('p6@bakery-atl.com'), { now: T0 + 10 * 60e3 });
    // Told, and not thanked: "we will write to you" for an ask nobody will see is untrue, and the connection is their own.
    assert.equal(sixth.status, 429);
    assert.match(sixth.json.error, /^Too many people have asked from this connection in the last hour\./);
    assert.equal(sent.length, 5);
    assert.equal(calls.length, 5);
    await ask(env, good('p6@bakery-atl.com'), { now: T0 + HOUR + 1 });   // the next hour
    assert.equal(sent.length, 6);
  });
});

/** The service's places used up without sending them all: `n` taken in the hour or day that began at `at`. */
const used = (db, which, n, at) => db.exec(`INSERT INTO gates (key, n, until) VALUES ('pmail:${which}', ?, ?) ON CONFLICT(key) DO UPDATE SET n = excluded.n, until = excluded.until`, n, at + (which === 'day' ? DAY : HOUR));
const placesTaken = (db, which) => db.row('SELECT n FROM gates WHERE key = ?', `pmail:${which}`).n;
const listed = async (env, now) => (await prospectsPage(env, { now })).prospects.map(p => [p.email, p.sent, p.waiting]);
const hush = async (fn) => { const was = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = was; } };

test('20 emails an hour for the whole service: the next asks are kept and wait, the operator is told once, and the job sends them when the hour is over, the oldest first and once', { skip: d1Skip }, async () => {
  assert.deepEqual([MAILS_PER_HOUR, MAILS_PER_DAY, MOST_WAITING], [20, 100, 100]);
  assert.equal(THANKS, "Thanks. We'll email you soon.", 'true of an email that goes now and of one that waits');
  const { env, sent, db } = world(ALERTED);
  used(db, 'hour', 19, T0);
  await turnstile(async () => {
    for (let i = 1; i <= 3; i++) assert.deepEqual((await ask(env, good(`c${i}@bakery-atl.com`, { site: 'bakery-atl.com' }), { now: T0 + i, ip: `192.0.2.${i}` })).json, { ok: true, message: THANKS });
    assert.deepEqual(customerMail(sent).map(m => m.to), ['c1@bakery-atl.com'], 'the 20th goes at once');
    assert.deepEqual(await listed(env, T0 + 10), [['c3@bakery-atl.com', false, true], ['c2@bakery-atl.com', false, true], ['c1@bakery-atl.com', true, false]]);
    assert.equal((await prospectsPage(env, { now: T0 + 10 })).waiting, 2);
    const told = alerts(sent);
    assert.equal(told.length, 1);
    assert.equal(told[0].to, 'op@example.com');
    assert.match(told[0].raw, /Subject: Kiln: the "Email me" box hit its limit of 20 emails an hour/);
    assert.match(told[0].raw, /1 ask is waiting so far/);
    // The waiting addresses are not in the alert. Whole addresses: the alert's random Message-ID (<uuid@kilncms.com>)
    // ends in "c2@" or "c3@" about 1 time in 128.
    assert.ok(!/c[23]@bakery-atl\.com/.test(told[0].raw));
    // Asked again while it waits: the same answer, and no second row.
    assert.deepEqual((await ask(env, good('c2@bakery-atl.com'), { now: T0 + 20, ip: '192.0.2.50' })).json, { ok: true, message: THANKS });
    assert.equal(db.row('SELECT COUNT(*) AS n FROM prospects').n, 3);
  });
  assert.deepEqual(await sendWaitingProspects(env, { now: T0 + 5 * 60e3 }), { ran: true, sent: 0, failed: 0 }, 'no room yet');
  assert.equal(customerMail(sent).length, 1);
  const later = T0 + HOUR + 60e3;
  assert.deepEqual(await sendWaitingProspects(env, { now: later }), { ran: true, sent: 2, failed: 0 });
  assert.deepEqual(customerMail(sent).slice(1).map(m => m.to), ['c2@bakery-atl.com', 'c3@bakery-atl.com']);
  assert.equal(customerMail(sent)[1].text, words('your site'), 'the same email, never the address they typed');
  assert.equal(placesTaken(db, 'hour'), 2, 'counted in the new hour');
  assert.deepEqual(await listed(env, later), [['c3@bakery-atl.com', true, false], ['c2@bakery-atl.com', true, false], ['c1@bakery-atl.com', true, false]]);
  for (const m of [5, 65, 26 * 60]) assert.equal((await sendWaitingProspects(env, { now: later + m * 60e3 })).sent, 0);
  await turnstile(() => ask(env, good('c2@bakery-atl.com'), { now: later + 29 * DAY, ip: '192.0.2.60' }));
  assert.equal(customerMail(sent).length, 3, 'one email in the 30 days after it was asked for');
  await turnstile(() => ask(env, good('c2@bakery-atl.com'), { now: T0 + 30 * DAY + 60e3, ip: '192.0.2.61' }));
  assert.equal(customerMail(sent).length, 4, 'the scrambled address is kept 30 days from the ask, however long the email waited');
});

test('100 emails a day for the whole service: past it an ask waits, takes no place in the hour, and goes the next day', { skip: d1Skip }, async () => {
  const { env, sent, db } = world(ALERTED);
  used(db, 'day', 100, T0);
  await turnstile(() => ask(env, good('d1@bakery-atl.com'), { now: T0 + 5 }));
  assert.equal(customerMail(sent).length, 0);
  assert.equal(placesTaken(db, 'hour'), 0);
  assert.match(alerts(sent)[0].raw, /Subject: Kiln: the "Email me" box hit its limit of 100 emails a day/);
  assert.equal((await sendWaitingProspects(env, { now: T0 + 2 * HOUR })).sent, 0);
  assert.equal(placesTaken(db, 'hour'), 0);
  assert.equal((await sendWaitingProspects(env, { now: T0 + DAY + 1 })).sent, 1);
  assert.deepEqual(customerMail(sent).map(m => m.to), ['d1@bakery-atl.com']);
  assert.equal(alerts(sent).length, 1);
});

test('the waiting emails: two runs at once send each one once, and a run sends only so many', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  used(db, 'hour', MAILS_PER_HOUR, T0);
  const n = WAITING_A_RUN + 5;
  await turnstile(async () => { for (let i = 1; i <= n; i++) await ask(env, good(`e${i}@bakery-atl.com`), { now: T0 + i, ip: `192.0.2.${i}` }); });
  assert.equal(sent.length, 0);
  const now = T0 + HOUR + 1;
  await Promise.all([sendWaitingProspects(env, { now }), sendWaitingProspects(env, { now })]);
  assert.equal(sent.length, WAITING_A_RUN);
  assert.equal(placesTaken(db, 'hour'), WAITING_A_RUN, 'a row the other run had gives its place back');
  await sendWaitingProspects(env, { now: now + HOUR + 1 });
  assert.equal(sent.length, n);
  assert.equal(new Set(sent.map(m => m.to)).size, n);
});

/** Mail that refuses the addresses `refuse` names, with the error `why` gives, and keeps every try. */
function badMail(why = () => new Error('refused')) {
  const box = { refuse: () => false, sent: [], tries: [] };
  box.NOTIFY = { send: async (m) => { box.tries.push(m.to); if (box.refuse(m.to)) throw why(); box.sent.push(m.to); return {}; } };
  return box;
}
const waitingAsks = async (env, letter, n) => {
  used(env.kiln_cloud, 'hour', MAILS_PER_HOUR, T0);
  await turnstile(async () => { for (let i = 1; i <= n; i++) await ask(env, good(`${letter}${i}@bakery-atl.com`), { now: T0 + i, ip: `192.0.2.${i}` }); });
};

test('waiting emails that always fail hold up nobody behind them, are tried again an hour apart, and are given up after three tries', { skip: d1Skip }, async () => {
  assert.equal(WAIT_TRIES, 3);
  const box = badMail();
  box.refuse = (to) => /^f[1-4]@/.test(to);
  const { env, db } = world({ NOTIFY: box.NOTIFY });
  await waitingAsks(env, 'f', 6);
  let now = T0 + HOUR + 1;
  await hush(async () => {
    assert.deepEqual(await sendWaitingProspects(env, { now }), { ran: true, sent: 2, failed: 4 });
    assert.deepEqual(box.sent, ['f5@bakery-atl.com', 'f6@bakery-atl.com']);
    assert.equal(placesTaken(db, 'hour'), 2, 'a try that failed gives its place back');
    assert.deepEqual((await listed(env, now)).at(-1), ['f1@bakery-atl.com', false, true]);
    assert.deepEqual(await sendWaitingProspects(env, { now: now + 5 * 60e3 }), { ran: true, sent: 0, failed: 0 }, 'left alone for an hour');
    assert.equal((await sendWaitingProspects(env, { now: now += HOUR + 1 })).failed, 4);
    box.refuse = (to) => /^f[1-3]@/.test(to);   // the fourth goes at its third try
    assert.deepEqual(await sendWaitingProspects(env, { now: now += HOUR + 1 }), { ran: true, sent: 1, failed: 3 });
    assert.equal((await prospectsPage(env, { now })).waiting, 0, 'given up');
    assert.deepEqual((await listed(env, now)).slice(-4), [['f4@bakery-atl.com', true, false], ['f3@bakery-atl.com', false, false], ['f2@bakery-atl.com', false, false], ['f1@bakery-atl.com', false, false]]);
    for (let h = 1; h < 72; h++) assert.equal((await sendWaitingProspects(env, { now: now + h * HOUR })).failed, 0);
  });
  assert.equal(box.tries.filter(t => t === 'f1@bakery-atl.com').length, 3);
});

test('when sending itself is down the run ends, no address is held to blame, and all of them go when it works again', { skip: d1Skip }, async () => {
  const box = badMail(() => Object.assign(new Error('Daily limit exceeded'), { code: 'E_DAILY_LIMIT_EXCEEDED' }));
  box.refuse = () => true;
  const { env, db } = world({ NOTIFY: box.NOTIFY });
  await waitingAsks(env, 'n', 4);
  const now = T0 + HOUR + 1;
  await hush(async () => { for (let i = 0; i < 60; i++) assert.deepEqual(await sendWaitingProspects(env, { now: now + i * 5 * 60e3 }), { ran: true, sent: 0, failed: 1 }); });
  assert.equal(placesTaken(db, 'hour'), 0);
  box.refuse = () => false;
  assert.equal((await sendWaitingProspects(env, { now: now + 5 * HOUR })).sent, 4);
  assert.deepEqual(box.sent, [1, 2, 3, 4].map(i => `n${i}@bakery-atl.com`));
});

test('one database error, wherever it falls in the run, loses no waiting email and sends none twice', { skip: d1Skip }, async () => {
  let failures = 0;
  for (let at = 1; at < 40; at++) {
    const { env, sent, db } = world();
    await waitingAsks(env, 'q', 2);
    let n = 0;
    const trip = () => { if (++n === at) { failures++; throw new Error('D1_ERROR: network connection lost'); } };
    const real = db.prepare, batch = db.batch;
    const hook = (st) => ({ ...st, bind: (...a) => hook(st.bind(...a)), first: async () => { trip(); return st.first(); }, all: async () => { trip(); return st.all(); }, run: async () => { trip(); return st.run(); } });
    db.prepare = (sql) => hook(real(sql));
    db.batch = async (list) => { trip(); return batch(list); };
    const now = T0 + HOUR + 1;
    await hush(async () => {
      await sendWaitingProspects(env, { now }).catch(() => {});
      db.prepare = real; db.batch = batch;
      await sendWaitingProspects(env, { now: now + HOUR + 1 });
    });
    assert.deepEqual(sent.map(m => m.to).sort(), ['q1@bakery-atl.com', 'q2@bakery-atl.com'], `statement ${at}`);
    if (n < at) break;   // the run has fewer statements than this: all were tried
  }
  assert.ok(failures > 8, `${failures} statements were made to fail`);
});

test('somebody who signed up while their ask waited is sent nothing, and the ask leaves the waiting list', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await waitingAsks(env, 'u', 4);
  addAccount(env, { id: 'acct-u1', github_login: null, email: 'U1@bakery-atl.com', created_at: 2 });
  addAccount(env, { id: 'acct-u2', github_login: null, created_at: 2 });
  db.exec("UPDATE accounts SET signin_email = 'u2@bakery-atl.com' WHERE id = 'acct-u2'");
  addAccount(env, { id: 'acct-u3', github_login: null, created_at: 2 });
  db.exec("UPDATE accounts SET google_email = 'U3@bakery-atl.com' WHERE id = 'acct-u3'");
  const now = T0 + HOUR + 1;
  assert.deepEqual(await sendWaitingProspects(env, { now }), { ran: true, sent: 1, failed: 0 });
  assert.deepEqual(sent.map(m => m.to), ['u4@bakery-atl.com']);
  assert.equal(placesTaken(db, 'hour'), 1, 'no place is used for them');
  const page = await prospectsPage(env, { now });
  assert.equal(page.waiting, 0);
  assert.deepEqual(page.prospects.at(-1), { email: 'u1@bakery-atl.com', site: null, at: T0 + 1, sent: false, waiting: false, signed_up: true });
});

/** `n` asks that wait, put there without asking for each. */
const waitingRows = (db, n) => { for (let i = 1; i <= n; i++) {
  const id = db.row("INSERT INTO prospects (email, site, at, sent) VALUES (?, NULL, ?, 0) RETURNING id", `w${i}@bakery-atl.com`, T0 + i).id;
  db.exec('INSERT INTO gates (key, n, until) VALUES (?, 1, ?)', `pwait:${id}`, T0 + i + WAIT_DAYS * DAY);
} };

test('at most 100 asks wait: past that the box says it is full, in the same words whatever the address, and keeps nothing', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  await turnstile(async () => {
    await ask(env, good('sent@bakery-atl.com'), { now: T0, ip: '198.51.100.1' });
    waitingRows(db, 99);
    used(db, 'hour', MAILS_PER_HOUR, T0);
    assert.equal((await ask(env, good('last@bakery-atl.com'), { now: T0 + 200, ip: '198.51.100.2' })).status, 200, 'the hundredth is kept');
    const rows = db.row('SELECT COUNT(*) AS n FROM prospects').n, marks = () => db.db.prepare("SELECT key, until FROM gates WHERE key LIKE 'pmark:%' ORDER BY key").all().map(r => ({ ...r }));
    const before = marks();
    const said = [];
    // One the box has written to, one that waits, and one it has never seen.
    for (const [i, email] of ['sent@bakery-atl.com', 'last@bakery-atl.com', 'new@bakery-atl.com'].entries()) said.push(await ask(env, good(email), { now: T0 + 300, ip: `198.51.100.${10 + i}` }));
    for (const r of said) {
      assert.equal(r.status, 503);
      assert.deepEqual(r.json, { ok: false, code: 'full', error: 'This box is full for now. Please write to hello@kilncms.com instead.' });
    }
    assert.equal(db.row('SELECT COUNT(*) AS n FROM prospects').n, rows);
    assert.deepEqual(marks(), before, 'the address\'s own mark is not taken');
    assert.equal(sent.length, 1);
    await sendWaitingProspects(env, { now: T0 + HOUR + 1 });
    assert.equal(sent.length, 1 + MAILS_PER_HOUR);
    assert.equal((await ask(env, good('new@bakery-atl.com'), { now: T0 + HOUR + 2, ip: '198.51.100.20' })).json.message, THANKS, 'room again');
  });
});

test('a burst of asks at the edge of the list: no more than 100 wait, and one that found it full leaves nothing behind', { skip: d1Skip }, async () => {
  const { env, db } = world();
  waitingRows(db, 97);
  used(db, 'hour', MAILS_PER_HOUR, T0);
  const all = await turnstile(() => Promise.all(Array.from({ length: 12 }, (_, i) => ask(env, good(`x${i}@bakery-atl.com`), { now: T0 + 200, ip: `198.51.100.${i + 1}` }))));
  assert.deepEqual([all.filter(r => r.json.ok).length, all.filter(r => r.json.code === 'full').length], [3, 9]);
  assert.equal((await prospectsPage(env, { now: T0 + 201 })).waiting, 100);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM prospects').n, 100);
  assert.equal(db.row("SELECT COUNT(*) AS n FROM gates WHERE key LIKE 'pmark:%' AND n > 0").n, 3);
});

test('a stranger with a new network for every ask, for two days: no more than 100 emails a day and 100 waiting, whether the emails go or fail', { skip: d1Skip }, async () => {
  for (const fails of [false, true]) {
    const box = badMail();
    box.refuse = () => fails;
    const { env, db } = world({ NOTIFY: box.NOTIFY });
    let i = 0;
    await hush(() => turnstile(async () => {
      for (let t = T0; t < T0 + 2 * DAY; t += 20 * 60e3) {
        for (let k = 0; k < 10; k++, i++) await ask(env, good(`y${i}@bakery-atl.com`), { now: t + k, ip: `2001:db8:${i.toString(16)}:1::1` });
        await sendWaitingProspects(env, { now: t + 60e3 });
        assert.ok((await prospectsPage(env, { now: t + 60e3 })).waiting <= MOST_WAITING);
      }
    }));
    assert.equal(i, 1440);
    const rows = db.row('SELECT COUNT(*) AS n FROM prospects').n;
    if (fails) assert.ok(rows <= 700, `${rows} rows`);
    else { assert.equal(box.sent.length, 200); assert.ok(rows <= 300, `${rows} rows`); }
  }
});

test('past the limit an ask counts the waiting list once, for its cap, and the operator is told the count that made', { skip: d1Skip }, async () => {
  const { env, sent, db } = world(ALERTED);
  used(db, 'hour', MAILS_PER_HOUR, T0);
  waitingRows(db, 4);
  const real = db.prepare;
  let counts = 0;
  db.prepare = (sql) => { if (/^\s*SELECT COUNT/.test(sql)) counts++; return real(sql); };
  await turnstile(async () => {
    for (let i = 1; i <= 3; i++) {
      counts = 0;
      await ask(env, good(`z${i}@bakery-atl.com`), { now: T0 + 100 + i, ip: `198.51.100.${i}` });
      assert.equal(counts, 1);
    }
  });
  assert.equal(alerts(sent).length, 1);
  assert.match(alerts(sent)[0].raw, /5 asks are waiting so far/);
  assert.match(alerts(sent)[0].raw.replace(/=\r\n/g, ''), /Up to 100 wait/);
});

test('an ask that found no room in three days is not sent any more, says so in the list, and its address may ask again', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  used(db, 'hour', MAILS_PER_HOUR, T0);
  await turnstile(async () => {
    await ask(env, good('g1@bakery-atl.com'), { now: T0 });
    const over = T0 + WAIT_DAYS * DAY + 1;
    assert.equal((await sendWaitingProspects(env, { now: over })).sent, 0);
    assert.deepEqual(await listed(env, over), [['g1@bakery-atl.com', false, false]]);
    await ask(env, good('g1@bakery-atl.com'), { now: over + 1, ip: '192.0.2.9' });
  });
  assert.deepEqual(sent.map(m => m.to), ['g1@bakery-atl.com']);
});

test('an email that failed at once is not sent later: the person was told nothing went, and the list says so', { skip: d1Skip }, async () => {
  let down = true;
  const sent = [];
  const { env } = world({ NOTIFY: { send: async (m) => { if (down) throw new Error('down'); sent.push(m.to); return {}; } } });
  await turnstile(async () => {
    const r = await hush(() => ask(env, good('h1@bakery-atl.com'), { now: T0 }));
    assert.deepEqual([r.status, r.json.code], [503, 'unavailable']);
    assert.deepEqual(await listed(env, T0 + 1), [['h1@bakery-atl.com', false, false]]);
    down = false;
    assert.equal((await sendWaitingProspects(env, { now: T0 + HOUR })).sent, 0);
    assert.equal((await ask(env, good('h1@bakery-atl.com'), { now: T0 + 2 * HOUR })).status, 200);
  });
  assert.deepEqual(sent, ['h1@bakery-atl.com']);
});

test('an ask that cannot be kept is told so, limit reached or not, and what it took goes back so the next one works', { skip: d1Skip }, async () => {
  for (const full of [false, true]) for (const broken of ['INSERT INTO prospects', ...(full ? ['pwait'] : [])]) {
    const { env, sent, db } = world();
    used(db, 'hour', full ? MAILS_PER_HOUR : 0, T0);
    const real = db.prepare.bind(db);
    let fail = true;
    db.prepare = (sql) => {
      if (fail && broken !== 'pwait' && sql.includes(broken)) throw new Error('D1_ERROR: busy');
      const st = real(sql);
      if (fail && broken === 'pwait' && sql.startsWith('INSERT INTO gates')) { const bind = st.bind.bind(st); st.bind = (...a) => { if (String(a[0]).startsWith('pwait:')) throw new Error('D1_ERROR: busy'); return bind(...a); }; }
      return st;
    };
    await turnstile(async () => {
      const r = await hush(() => ask(env, good('k1@bakery-atl.com'), { now: T0 + 1 }));
      assert.deepEqual([r.status, r.json.code], [503, 'unavailable'], `${broken} ${full}`);
      fail = false;
      assert.equal(sent.length, 0);
      assert.equal(placesTaken(db, 'hour'), full ? MAILS_PER_HOUR : 0);
      assert.equal((await sendWaitingProspects(env, { now: T0 + HOUR + 1 })).sent, 0, 'nothing is sent for an ask that was told nothing was');
      assert.equal((await ask(env, good('k1@bakery-atl.com'), { now: T0 + HOUR + 2 })).status, 200);
    });
    assert.deepEqual(sent.map(m => m.to), ['k1@bakery-atl.com']);
  }
});

test('the waiting emails go from the five-minute job, and not while the box is switched off', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  used(db, 'hour', MAILS_PER_HOUR, Date.now() - HOUR + 2000);   // this hour's places run out of time in two seconds
  await turnstile(() => ask(env, good('j1@bakery-atl.com'), { now: Date.now() }));
  used(db, 'hour', MAILS_PER_HOUR, Date.now() - 2 * HOUR);
  assert.equal(sent.length, 0);
  const run = async () => { const was = [console.log, console.warn, console.error]; console.log = console.warn = console.error = () => {}; try { await withFetch(async () => new Response('{}', { status: 200 }), () => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env, { waitUntil() {} })); } finally { [console.log, console.warn, console.error] = was; } };
  env.PROSPECTS = 'off';
  await run();
  assert.equal(customerMail(sent).length, 0);
  assert.deepEqual(await sendWaitingProspects(env), { ran: false });
  env.PROSPECTS = 'on';
  await run();
  assert.deepEqual(customerMail(sent).map(m => m.to), ['j1@bakery-atl.com']);
});

test('without the operator\'s alerts on, an ask past the limit is kept all the same', { skip: d1Skip }, async () => {
  const { env, sent, db } = world();
  used(db, 'hour', MAILS_PER_HOUR, T0);
  await turnstile(() => ask(env, good('m1@bakery-atl.com'), { now: T0 + 1 }));
  assert.equal(sent.length, 0);
  assert.deepEqual(await listed(env, T0 + 2), [['m1@bakery-atl.com', false, true]]);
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

test('a site\'s address that tries to carry a header or markup is refused, or kept only in the row and never in the email', { skip: d1Skip }, async () => {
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
  assert.equal(sent[0].text, words('your site'));
  assert.ok(!sent[0].text.includes('%3C'));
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

test('the scrambled address is gone when its 30 days are over', { skip: d1Skip }, async () => {
  const { env, db } = world();
  await turnstile(() => ask(env, good('ada@bakery-atl.com'), { now: T0 }));
  const marks = () => db.row("SELECT COUNT(*) AS n FROM gates WHERE key LIKE 'pmark:%'").n;
  await pruneProspects(env, { now: T0 + 30 * DAY - 1 });
  assert.equal(marks(), 1);
  await pruneProspects(env, { now: T0 + 30 * DAY });
  assert.equal(marks(), 0);
});

test('Turnstile\'s answer must name kilncms.com or one of its previews and the action "prospects"; anything else is refused and nothing is sent', { skip: d1Skip }, async () => {
  const wrong = [{ hostname: 'example.com' }, { hostname: undefined }, { hostname: '' }, { hostname: 'kilncms.com.evil.example' }, { hostname: 'a.kilncms.pages.dev.evil.example' }, { hostname: 'www.kilncms.com' }, { action: undefined }, { action: 'login' }, { action: 'Prospects' }, { success: 'true' }];
  for (const said of wrong) {
    const { env, sent, db } = world();
    await turnstile(async () => {
      const r = await ask(env, good('ada@bakery-atl.com'), { now: T0 });
      assert.equal(r.status, 403, JSON.stringify(said));
      assert.equal(r.json.code, 'turnstile');
    }, said);
    assert.equal(sent.length, 0);
    assert.equal(db.row('SELECT COUNT(*) AS n FROM prospects').n, 0);
  }
  const { env, sent } = world();
  await turnstile(() => ask(env, good('ada@bakery-atl.com'), { now: T0, origin: 'https://prospects-box.kilncms.pages.dev' }), { hostname: 'prospects-box.kilncms.pages.dev' });
  assert.equal(sent.length, 1);
});

test('an IPv6 connection is counted by its /64, so moving inside it gets no more asks', { skip: d1Skip }, async () => {
  assert.equal(connectionGroup('2001:db8:1:2::a'), '2001:db8:1:2::/64');
  assert.equal(connectionGroup('2001:0DB8:0001:0002:ffff:1:2:3'), '2001:db8:1:2::/64');
  assert.equal(connectionGroup('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(connectionGroup('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(connectionGroup('203.0.113.7'), '203.0.113.7');
  assert.equal(connectionGroup(''), 'unknown');
  const { env, sent } = world();
  await turnstile(async (calls) => {
    const inside = ['2001:db8:1:2::a', '2001:db8:1:2::b', '2001:db8:1:2:aaaa::1', '2001:0db8:0001:0002::ffff', '2001:db8:1:2:1:2:3:4'];
    for (const [i, ip] of inside.entries()) await ask(env, good(`v${i}@bakery-atl.com`), { now: T0 + i, ip });
    assert.equal(sent.length, 5);
    assert.equal((await ask(env, good('v9@bakery-atl.com'), { now: T0 + 10, ip: '2001:db8:1:2::c' })).status, 429);
    assert.equal(calls.length, 5);   // the sixth from the /64 is not even checked with Turnstile
    await ask(env, good('w1@bakery-atl.com'), { now: T0 + 11, ip: '2001:db8:1:3::1' });
    assert.equal(calls.length, 6);   // another /64 gets past the connection count
  });
});

test('a body said to be over 8 KB is refused before it is read', { skip: d1Skip }, async () => {
  const { env, sent } = world();
  let read = false;
  const request = {
    method: 'POST',
    headers: new Headers({ Origin: SITE, 'Content-Type': 'application/json', 'Content-Length': '100000', 'CF-Connecting-IP': '203.0.113.7' }),
    text: async () => { read = true; return JSON.stringify(good('ada@bakery-atl.com')); },
  };
  await turnstile(async (calls) => {
    const res = await prospectsAsk(request, env, { now: T0 });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'bad_email');
    assert.equal(calls.length, 0);
  });
  assert.equal(read, false);
  assert.equal(sent.length, 0);
});
