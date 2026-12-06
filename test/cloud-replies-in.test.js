/**
 * Replies coming back into Kiln (worker/replies-in.js, the `email` handler):
 * every message is forwarded unchanged to the operator first; only a person's
 * own answer, from the address of exactly one account, that passed DMARC as
 * Cloudflare checked it, becomes a `replied` line with the new words only;
 * "more time" gives the days once; the operator is told once. Messages are
 * built here as raw RFC 822 text, the way the handler gets them.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';
import { emailIn, newWords, htmlText, asksMoreTime, saysYes, fromAddress, dmarcPassed, authPassed, automatic, parseMessage, REPLY_RAW_MAX, HTML_MOST } from '../worker/replies-in.js';
import worker from '../worker/index.js';

const DAY = 86400e3;
const T0 = Date.UTC(2026, 11, 7, 12, 0);
const CRLF = '\r\n';
const AR = 'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=example.com header.s=s1 header.b=abc; spf=pass (mx.cloudflare.net: domain of ada@example.com designates 192.0.2.1 as permitted sender) smtp.mailfrom=ada@example.com; dmarc=pass header.from=example.com';
const quiet = (fn) => withFetch(async () => undefined, fn);

/** One message as raw text: the headers given, then the body. */
function mail({ from = 'Ada Lovelace <ada@example.com>', subject = 'Re: Your free days end tomorrow', id = '<CAF1abc@mail.example.com>', auth = AR, extra = [], type = 'text/plain; charset="UTF-8"', encoding = '7bit', body = 'Thanks, I will publish today.' } = {}) {
  return [auth || null, `From: ${from}`, 'To: Olive Example <hello@example.com>', `Subject: ${subject}`, 'Date: Mon, 7 Dec 2026 12:00:00 +0000', id && `Message-ID: ${id}`, 'MIME-Version: 1.0', ...extra, `Content-Type: ${type}`, `Content-Transfer-Encoding: ${encoding}`, '', body].filter(x => x !== null && x !== undefined).join(CRLF);
}
/** The message object Email Routing gives the handler, with what was done to it kept. */
function message(raw, { to = 'hello@example.com', from = 'ada@example.com', size = null, forwardFails = false, rawFails = false } = {}) {
  const bytes = new TextEncoder().encode(raw);
  const m = { from, to, rawSize: size ?? bytes.length, headers: new Headers(), forwarded: [], rejected: [], replied: [], reads: 0 };
  Object.defineProperty(m, 'raw', { get() { m.reads++; if (rawFails) throw new Error('stream broke'); return new Response(bytes).body; } });
  m.forward = async (rcpt, headers) => { if (forwardFails) throw new Error('forward failed'); m.forwarded.push({ rcpt, headers }); };
  m.setReject = (why) => { m.rejected.push(why); };
  m.reply = async (x) => { m.replied.push(x); };
  return m;
}

async function world({ on = true, extra = {} } = {}) {
  const alerts = [], sent = [];
  const env = cloudEnv(fakeKV(), {
    CUSTOMER_CARD: 'on', REPLIES_IN: on ? 'on' : 'off', AUTO_NOTES: 'on', OWNER_ALERTS: 'on',
    NOTIFY: { send: async (m) => { if (m.to === 'owner@example.com') alerts.push(String(m.raw || '')); else sent.push(m); } }, NOTIFY_TO: 'owner@example.com',
    CUSTOMER_MAIL_FROM: 'hello@example.com', CUSTOMER_MAIL_REPLY_TO: 'hello@example.com', OPERATOR_NAME: 'Olive Example', OPERATOR_TIMEZONE: 'UTC',
    HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example', ...extra,
  });
  env.kiln_cloud.exec('DELETE FROM accounts');
  addAccount(env, { id: 'acct-ada', github_login: 'ada', email: 'ada@example.com', name: 'Ada Lovelace', created_at: T0 - 10 * DAY });
  return { env, alerts, sent };
}
const lines = async (env) => (await env.kiln_cloud.prepare("SELECT account_id, kind, text, \"by\", via FROM customer_log WHERE kind = 'replied' ORDER BY id").all()).results.map(r => ({ ...r }));
const handle = (env, m, now = T0) => quiet(() => emailIn(m, env, {}, { now }));
const subjectOf = (raw) => (raw.match(/^Subject: (.*)$/m) || [])[1] || '';

/** The message was forwarded once to the operator, unchanged, and nothing was rejected or answered. */
function forwardedOnly(m) {
  assert.deepEqual(m.forwarded.map(f => f.rcpt), ['owner@example.com']);
  assert.equal(m.forwarded[0].headers, undefined, 'forwarded as it came');
  assert.deepEqual(m.rejected, []);
  assert.deepEqual(m.replied, []);
}
async function nothingKept(env, alerts, m, r, reason) {
  forwardedOnly(m);
  assert.equal(r.kept, false);
  if (reason) assert.equal(r.reason, reason);
  assert.deepEqual(await lines(env), []);
  assert.deepEqual(alerts, []);
}

// ─── The words ──────────────────────────────────────────────────────────────

const GMAIL = ['Sounds good, I will try it tonight.', '', 'On Mon, Dec 7, 2026 at 9:00 AM Olive Example <', 'hello@example.com> wrote:', '', '> Hi Ada,', '>', '> Your free days end tomorrow.', ''].join(CRLF);
const APPLE = ['Will do', '', 'Sent from my iPhone', '', '> On Dec 7, 2026, at 09:00, Olive Example <hello@example.com> wrote:', '> ', '> Hi Ada,'].join(CRLF);
const OUTLOOK = ['Thank you!', '', '________________________________', 'From: Olive Example <hello@example.com>', 'Sent: Monday, December 7, 2026 9:00 AM', 'To: Ada Lovelace <ada@example.com>', 'Subject: Your free days end tomorrow', '', 'Hi Ada,'].join(CRLF);
const OUTLOOK_OLD = ['Got it.', '', '-----Original Message-----', 'From: Olive Example', 'Sent: Monday', 'Hi Ada,'].join(CRLF);
const SIGNED = ['Yes, the club page.', '', '-- ', 'Ada Lovelace', 'Example Club'].join(CRLF);

test('the new words: quoted history from Gmail, Apple Mail and Outlook, signatures and mobile footers are cut; lines starting with ">" are left out; 2,000 characters at most', () => {
  assert.equal(newWords(GMAIL), 'Sounds good, I will try it tonight.');
  assert.equal(newWords(APPLE), 'Will do');
  assert.equal(newWords(OUTLOOK), 'Thank you!');
  assert.equal(newWords(OUTLOOK_OLD), 'Got it.');
  assert.equal(newWords(SIGNED), 'Yes, the club page.');
  assert.equal(newWords('Line one\n> quoted\nLine two\n\n\n\nLine three\nGet Outlook for iOS'), 'Line one\nLine two\n\nLine three');
  assert.equal(newWords('On Monday I can publish the page.\nIt has two photos.'), 'On Monday I can publish the page.\nIt has two photos.', 'a line that only starts with "On" stays');
  assert.equal(Array.from(newWords('é'.repeat(2500))).length, 2000);
  assert.equal(newWords('> all quoted\n> nothing new'), '');
});

test('an HTML part: the text above the quoted message, tags gone, entities read', () => {
  const html = '<html><head><style>p{color:red}</style></head><body><div dir="ltr">Can I add a <b>second</b> page?<br>Thanks &amp; best &lt;3</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">On Mon, Dec 7, 2026 at 9:00 AM Olive Example wrote:<br></div><blockquote class="gmail_quote">Hi Ada</blockquote></div></body></html>';
  assert.equal(newWords(htmlText(html)), 'Can I add a second page?\nThanks & best <3');
  assert.equal(htmlText('<div>Yes</div><div id="appendonsend"></div><hr><b>From:</b> Olive'), 'Yes');
  assert.equal(htmlText('<p>Hi&nbsp;there &#233;&#x21;</p><script>alert(1)</script>'), 'Hi there é!');
});

test('"more time": only the short list, case and punctuation aside, nothing else in it; a bare "yes" is a yes, not an ask for time', () => {
  for (const yes of ['more', 'More time', 'more time please', 'More time, please!']) assert.equal(asksMoreTime(yes), true, yes);
  for (const no of ['no', 'more time please, and can you help with the logo?', 'yes, but not now', 'please', 'more days', '', 'Yes please.', 'YES']) assert.equal(asksMoreTime(no), false, no);
  for (const yes of ['Yes please.', 'YES', '  yes!!  ', 'Yes, thank you', 'yep']) assert.equal(saysYes(yes), true, yes);
  for (const no of ['yes, but not now', 'more time', 'Yes please, and the logo?', 'no', '']) assert.equal(saysYes(no), false, no);
});

test('the From, the authentication Cloudflare reports, and what makes a message automatic', () => {
  assert.equal(fromAddress('Ada Lovelace <Ada@Example.com>'), 'ada@example.com');
  assert.equal(fromAddress('"Lovelace, Ada" <ada@example.com>'), 'ada@example.com');
  assert.equal(fromAddress('ada@example.com (Ada)'), 'ada@example.com');
  assert.equal(fromAddress('"<x@example.com>" <ada@example.com>'), null, 'two addresses: nobody');
  assert.equal(fromAddress('ada@example.com, ben@example.com'), null);
  assert.equal(fromAddress('not an address'), null);
  const h = (raw) => parseMessage(raw).headers;
  assert.equal(dmarcPassed(h(mail()), 'example.com'), true);
  assert.equal(dmarcPassed(h(mail({ auth: AR.replace('dmarc=pass', 'dmarc=fail') })), 'example.com'), false);
  assert.equal(dmarcPassed(h(mail({ auth: AR.replace('dmarc=pass', 'dmarc=none') })), 'example.com'), false);
  assert.equal(dmarcPassed(h(mail({ auth: AR.replace('mx.cloudflare.net;', 'mx.example.com;') })), 'example.com'), false, 'another server\'s field');
  assert.equal(dmarcPassed(h(mail({ auth: AR.replace('header.from=example.com', 'header.from=example.org') })), 'example.com'), false, 'passed for another domain');
  assert.equal(dmarcPassed(h(mail({ auth: 'X-Note: none' })), 'example.com'), false, 'no field');
  // A field the sender wrote below Cloudflare's is never read.
  assert.equal(dmarcPassed(h(mail({ auth: `${AR.replace('dmarc=pass', 'dmarc=fail')}${CRLF}${AR}` })), 'example.com'), false);
  assert.equal(automatic(h(mail()), 'ada@example.com'), null);
  assert.equal(automatic(h(mail()), ''), 'null_sender');
  assert.equal(automatic(h(mail({ extra: ['Return-Path: <>'] })), 'ada@example.com'), 'null_sender');
  assert.equal(automatic(h(mail({ extra: ['Auto-Submitted: auto-replied'] })), 'ada@example.com'), 'auto_submitted');
  assert.equal(automatic(h(mail({ extra: ['Auto-Submitted: no'] })), 'ada@example.com'), null);
  assert.equal(automatic(h(mail({ extra: ['Precedence: bulk'] })), 'ada@example.com'), 'precedence');
  assert.equal(automatic(h(mail({ extra: ['X-Autoreply: yes'] })), 'ada@example.com'), 'autoreply');
  assert.equal(automatic(h(mail({ extra: ['List-Id: <club.example.com>'] })), 'ada@example.com'), 'list');
  assert.equal(automatic(h(mail({ subject: 'Automatic reply: Your free days end tomorrow' })), 'ada@example.com'), 'subject');
  assert.equal(automatic(h(mail({ subject: '=?utf-8?Q?Out_of_Office=3A_Re=3A_Your_free_days?=' })), 'ada@example.com'), 'subject');
});

// ─── The handler ────────────────────────────────────────────────────────────

test('a plain reply: forwarded unchanged, one replied line with the words (by the person, by mail), one alert; the worker exports the handler', { skip: d1Skip }, async () => {
  const { env, alerts } = await world();
  assert.equal(typeof worker.email, 'function');
  const m = message(mail());
  await quiet(() => worker.email(m, env, {}));
  forwardedOnly(m);
  assert.deepEqual(await lines(env), [{ account_id: 'acct-ada', kind: 'replied', text: 'Thanks, I will publish today.', by: 'person', via: 'mail' }]);
  assert.equal(alerts.length, 1);
  assert.equal(subjectOf(alerts[0]), 'Kiln: @ada replied');
  assert.match(alerts[0], /Thanks, I will publish today\./);
  assert.match(alerts[0], /https:\/\/app\.example\/admin/);
});

test('an HTML-only reply, a Gmail reply in two parts, an Apple Mail reply in quoted-printable, an Outlook reply and a signed one: the new words only', { skip: d1Skip }, async () => {
  const { env } = await world();
  const B = 'b1';
  const cases = [
    mail({ id: '<h1@example.com>', type: 'text/html; charset=utf-8', body: '<div>Looks great!</div><blockquote>On Mon, Olive wrote: Hi</blockquote>' }),
    mail({ id: '<g1@example.com>', type: `multipart/alternative; boundary="${B}"`, body: [`--${B}`, 'Content-Type: text/plain; charset="UTF-8"', '', GMAIL, `--${B}`, 'Content-Type: text/html; charset="UTF-8"', '', '<div>ignored when there is a plain part</div>', `--${B}--`, ''].join(CRLF) }),
    mail({ id: '<a1@example.com>', encoding: 'quoted-printable', body: APPLE.replace('Will do', 'Will do =E2=80=94 caf=C3=A9 first').replace('<hello@example.com> wrote:', '<hello@exampl=\r\ne.com> wrote:') }),
    mail({ id: '<o1@example.com>', body: OUTLOOK }),
    mail({ id: '<s1@example.com>', body: SIGNED }),
  ];
  for (const raw of cases) forwardedOnly((await (async () => { const m = message(raw); await handle(env, m); return m; })()));
  assert.deepEqual((await lines(env)).map(l => l.text), ['Looks great!', 'Sounds good, I will try it tonight.', 'Will do — café first', 'Thank you!', 'Yes, the club page.']);
});

test('forwarded and nothing else: an attachment, an unknown sender, two accounts with one address, a bounce, an out-of-office reply, a list, failed authentication, another address, no Message-ID, too big', { skip: d1Skip }, async () => {
  const B = 'mixed1';
  const withFile = mail({ type: `multipart/mixed; boundary="${B}"`, body: [`--${B}`, 'Content-Type: text/plain', '', 'Here is the logo.', `--${B}`, 'Content-Type: application/pdf; name="logo.pdf"', 'Content-Disposition: attachment; filename="logo.pdf"', 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQK', `--${B}--`].join(CRLF) });
  const bounce = mail({ from: 'Mail Delivery Subsystem <mailer-daemon@example.net>', subject: 'Delivery Status Notification (Failure)', type: 'multipart/report; report-type=delivery-status; boundary="r1"', body: ['--r1', 'Content-Type: text/plain', '', 'Address not found', '--r1--'].join(CRLF) });
  const cases = [
    ['attachment', message(withFile)],
    ['sender', message(mail({ from: 'Ben <ben-example@example.com>', auth: AR }), { from: 'ben-example@example.com' })],
    ['null_sender', message(bounce, { from: '' })],
    ['auto_submitted', message(mail({ subject: 'Automatic reply: Your free days end tomorrow', extra: ['Auto-Submitted: auto-replied', 'X-Auto-Response-Suppress: All'], body: 'I am away until Monday.' }))],
    ['subject', message(mail({ subject: 'Out of Office: Re: Your free days end tomorrow', body: 'I am out of the office.' }))],
    ['list', message(mail({ extra: ['List-Id: Club news <news.example.com>', 'List-Unsubscribe: <mailto:leave@example.com>'] }))],
    ['authentication', message(mail({ auth: AR.replace(/=pass/g, '=fail') }))],
    ['authentication', message(mail({ auth: '' }))],
    ['not_reply_address', message(mail(), { to: 'other@example.com' })],
    ['message_id', message(mail({ id: null }))],
    ['size', message(mail(), { size: REPLY_RAW_MAX + 1 })],
  ];
  for (const [reason, m] of cases) {
    const { env, alerts } = await world();
    const r = await handle(env, m);
    await nothingKept(env, alerts, m, r, reason);
    if (reason === 'size' || reason === 'not_reply_address') assert.equal(m.reads, 0, `${reason}: not read`);
  }
  const { env, alerts } = await world();
  addAccount(env, { id: 'acct-ada2', github_login: 'ada2', email: 'ada@example.com', created_at: T0 - DAY });
  const m = message(mail());
  await nothingKept(env, alerts, m, await handle(env, m), 'sender');
});

test('an error half way: still forwarded, nothing thrown, nothing kept; a forward that fails is thrown (the sender tries again) and nothing is read', { skip: d1Skip }, async () => {
  {
    const { env, alerts } = await world();
    const m = message(mail(), { rawFails: true });
    const r = await handle(env, m);
    await nothingKept(env, alerts, m, r, 'error');
  }
  {
    const { env, alerts } = await world();
    const prepare = env.kiln_cloud.prepare.bind(env.kiln_cloud);
    env.kiln_cloud.prepare = (sql) => { if (/FROM accounts a/.test(sql)) throw new Error('database away'); return prepare(sql); };
    const m = message(mail());
    await nothingKept(env, alerts, m, await handle(env, m), 'error');
  }
  {
    const { env, alerts } = await world();
    const m = message(mail(), { forwardFails: true });
    await assert.rejects(handle(env, m), /forward failed/);
    assert.equal(m.reads, 0);
    assert.deepEqual(m.rejected, []);
    assert.deepEqual(await lines(env), []);
    assert.deepEqual(alerts, []);
  }
  {
    const { env } = await world({ extra: { NOTIFY_TO: '' } });
    const m = message(mail());
    await assert.rejects(handle(env, m), /NOTIFY_TO/);
    assert.deepEqual(m.rejected, []);
    assert.deepEqual(await lines(env), []);
  }
});

test('the same Message-ID twice: one line and one alert, both times forwarded', { skip: d1Skip }, async () => {
  const { env, alerts } = await world();
  const a = message(mail()), b = message(mail({ body: 'Thanks, I will publish today. (sent again)' }));
  assert.equal((await handle(env, a)).kept, true);
  const r = await handle(env, b, T0 + 60e3);
  assert.equal(r.reason, 'seen');
  forwardedOnly(a); forwardedOnly(b);
  assert.equal((await lines(env)).length, 1);
  assert.equal(alerts.length, 1);
});

test('"more time" gives seven days once for the site the last note was about; a second ask gives nothing and the operator is told', { skip: d1Skip }, async () => {
  const { env, alerts } = await world();
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 8 * DAY });
  env.kiln_cloud.exec("INSERT INTO customer_log (account_id, site_id, at, kind, text, \"by\", via) VALUES ('acct-ada', 'site-ada', ?, 'wrote', 'Your free days ended', 'kiln', 'auto')", T0 - DAY);
  const first = await handle(env, message(mail({ id: '<m1@example.com>', body: 'More time, please!' })));
  assert.equal(first.kept, true);
  assert.equal(first.days, true);
  const second = await handle(env, message(mail({ id: '<m2@example.com>', body: 'more' })), T0 + DAY);
  assert.equal(second.kept, true);
  assert.equal(second.days, false);
  assert.equal((await lines(env)).length, 2);
  assert.equal(alerts.length, 2);
  assert.match(alerts[0], /Kiln gave 7 more free days/);
  assert.match(alerts[1], /Nothing was added/);
  // Words that ask for more and something else give nothing.
  const third = await handle(env, message(mail({ id: '<m3@example.com>', body: 'More time please, and can you look at my logo?' })), T0 + 2 * DAY);
  assert.equal(third.days, null);
});

test('the switch off: forwarded, nothing read, nothing written', { skip: d1Skip }, async () => {
  const { env, alerts } = await world({ on: false });
  const m = message(mail());
  const r = await handle(env, m);
  assert.deepEqual(r, { kept: false, reason: 'off' });
  forwardedOnly(m);
  assert.equal(m.reads, 0);
  assert.deepEqual(await lines(env), []);
  assert.deepEqual(alerts, []);
  const gates = (await env.kiln_cloud.prepare("SELECT key FROM gates WHERE key LIKE 'reply:%'").all()).results;
  assert.deepEqual(gates, []);
});

// ─── The security read's findings ───────────────────────────────────────────

const VICTIM = 'victim.example';
const arHead = (...fields) => parseMessage([...fields.map(f => `Authentication-Results: ${f}`), `From: a@${VICTIM}`, '', 'hi'].join(CRLF)).headers;
const HONEST_FAIL = `mx.cloudflare.net; dkim=none; spf=pass (mx.cloudflare.net: domain of x@attacker.example designates 192.0.2.9 as permitted sender) smtp.mailfrom=x@attacker.example; dmarc=fail header.from=${VICTIM}`;
const HONEST_PASS = `mx.cloudflare.net; dkim=pass header.d=${VICTIM} header.s=s1; spf=pass (mx.cloudflare.net: domain of a@${VICTIM} designates 192.0.2.1 as permitted sender) smtp.mailfrom=a@${VICTIM}; dmarc=pass header.from=${VICTIM}`;

test('H1: text a sender chose inside Cloudflare\'s field passes nothing: a ";dmarc=pass" in a quoted envelope sender, a smtp.mailfrom= inside a quote or a comment, a dmarc=pass that names no header.from; the honest control', () => {
  const no = { any: false, dmarc: false };
  assert.deepEqual(authPassed(arHead(HONEST_FAIL), VICTIM), no, 'honest fail (control)');
  assert.deepEqual(authPassed(arHead(HONEST_PASS), VICTIM), { any: true, dmarc: true }, 'honest pass (control)');
  const viaQuote = `mx.cloudflare.net; dkim=none; spf=pass (mx.cloudflare.net: domain of "x;dmarc=pass"@attacker.example designates 192.0.2.9 as permitted sender) smtp.mailfrom="x;dmarc=pass"@attacker.example; dmarc=fail header.from=${VICTIM}`;
  assert.deepEqual(authPassed(arHead(viaQuote), VICTIM), no, 'the "x;dmarc=pass"@attacker envelope');
  const viaQuotedProp = `mx.cloudflare.net; dkim=none; spf=pass (mx.cloudflare.net: domain of "q smtp.mailfrom=${VICTIM} "@attacker.example designates 192.0.2.9 as permitted sender) smtp.mailfrom="q smtp.mailfrom=${VICTIM} "@attacker.example; dmarc=fail header.from=${VICTIM}`;
  assert.deepEqual(authPassed(arHead(viaQuotedProp), VICTIM), no, 'a smtp.mailfrom= inside a quoted envelope sender');
  const viaComment = `mx.cloudflare.net; spf=pass (smtp.mailfrom=${VICTIM}) smtp.mailfrom=x@attacker.example; dkim=pass (header.d=${VICTIM}) header.d=attacker.example; dmarc=fail header.from=${VICTIM}`;
  assert.deepEqual(authPassed(arHead(viaComment), VICTIM), no, 'the smtp.mailfrom=victim comment');
  assert.deepEqual(authPassed(arHead('mx.cloudflare.net; dmarc=pass'), VICTIM), no, 'dmarc=pass with no header.from');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; spf=pass smtp.mailfrom="a"@${VICTIM}`), VICTIM), no, 'a quote in the value');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; spf=pass smtp.mailfrom=x@attacker.example smtp.helo=${VICTIM}`), VICTIM), no, 'smtp.helo only when there is no smtp.mailfrom');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dmarc=pass (p=none) header.from=${VICTIM} (dmarc=fail`), VICTIM), no, 'a comment never closed');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net 1; dmarc = pass ( policy ; a ) header.from = ${VICTIM}`), VICTIM), { any: true, dmarc: true }, 'a version, spaces and a comment with ";" in it (a quote anywhere passes nothing: N1)');
});

test('H1: only the first Authentication-Results field is read, and only when it is Cloudflare\'s: a sender\'s own field above Cloudflare\'s or below it passes nothing', () => {
  const no = { any: false, dmarc: false };
  const forged = `mail.attacker.example; dmarc=pass header.from=${VICTIM}`;
  assert.deepEqual(authPassed(arHead(forged, HONEST_PASS), VICTIM), no, 'a forged field above Cloudflare\'s: the first is not Cloudflare\'s');
  assert.deepEqual(authPassed(arHead(HONEST_FAIL, `mx.cloudflare.net; dmarc=pass header.from=${VICTIM}`), VICTIM), no, 'a forged field below Cloudflare\'s');
  assert.deepEqual(authPassed(arHead(HONEST_PASS, forged), VICTIM), { any: true, dmarc: true });
});

test('H1: through the handler, a forged field above Cloudflare\'s or a quoted envelope sender records nothing (reason authentication)', { skip: d1Skip }, async () => {
  for (const auth of [`Authentication-Results: mail.attacker.example; dmarc=pass header.from=example.com${CRLF}${AR}`, AR.replace(/smtp\.mailfrom=ada@example\.com; dmarc=pass header\.from=example\.com/, 'smtp.mailfrom="x;dmarc=pass"@attacker.example; dmarc=fail header.from=example.com').replace('dkim=pass', 'dkim=none')]) {
    const { env, alerts } = await world();
    const m = message(mail({ auth, body: 'yes' }));
    await nothingKept(env, alerts, m, await handle(env, m), 'authentication');
  }
});

test('M1: hostile HTML (256 KiB of "<div class=a ", an unclosed <style>, unclosed comments, heads and tags) is read in under 200 ms; only the first 32 KiB of an HTML part', () => {
  const K256 = 256 * 1024, fill = (unit) => unit.repeat(Math.ceil(K256 / unit.length));
  for (const body of [fill('<div class=a '), `<style>${fill('a{b:c}')}`, fill('<p>Hi</p><!--'), fill('<head>'), fill('<a<'), fill('<div class="gmail_quote '), fill('<title>x</titles>')]) {
    const t = performance.now();
    htmlText(body);
    const ms = performance.now() - t;
    assert.ok(ms < 200, `${Math.round(ms)} ms for ${JSON.stringify(body.slice(0, 16))}`);
  }
  assert.equal(htmlText(`<p>${'a'.repeat(HTML_MOST)}</p><p>later</p>`).includes('later'), false);
  assert.equal(htmlText('<p>See you</p><style>p{}'), 'See you', 'a style never closed runs to the end');
});

test('M1: a hostile HTML reply near the size cap is handled in under 200 ms, and from somebody with no account no words are read', { skip: d1Skip }, async () => {
  const body = '<div class=a '.repeat(Math.floor((REPLY_RAW_MAX - 2048) / 13));
  for (const from of ['Ada Lovelace <ada@example.com>', 'Somebody <somebody@example.com>']) {
    const { env } = await world();
    const m = message(mail({ from, auth: AR, type: 'text/html; charset="UTF-8"', body }));
    const t = performance.now();
    const r = await handle(env, m);
    const ms = performance.now() - t;
    assert.ok(ms < 200, `${Math.round(ms)} ms`);
    if (from.includes('somebody')) assert.equal(r.reason, 'sender');
  }
});

/** A site whose free days ended a day before T0 (seven days from created_at), and a note on Ada's card. */
const wroteNote = (env, key, at, text, site_id = 'site-ada') => env.kiln_cloud.exec("INSERT INTO customer_log (account_id, site_id, at, kind, text, \"by\", via, send_key) VALUES ('acct-ada', ?, ?, 'wrote', ?, 'kiln', 'auto', ?)", site_id, at, text, `auto:${key}:acct-ada:${site_id || '-'}`);
const createdAt = async (env) => (await env.kiln_cloud.prepare("SELECT created_at FROM sites WHERE id = 'site-ada'").first()).created_at;

test('M2: "Yes please" after stuck_setup (finish_setup) and after no_site_last gives no days and sends no note: a reply like any other', { skip: d1Skip }, async () => {
  for (const [key, text, siteId] of [['finish_setup', "Want me to finish the set-up?\n\nReply and I'll finish it for you.", 'site-ada'], ['no_site_last', 'Still want to try Kiln on your site?\n\nReply with its address.', null]]) {
    const { env, alerts, sent } = await world();
    addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 8 * DAY });
    wroteNote(env, key, T0 - DAY, text, siteId);
    const r = await handle(env, message(mail({ body: 'Yes please' })));
    assert.equal(r.kept, true, key);
    assert.equal(r.days, null, `${key}: not an ask for time`);
    assert.deepEqual(sent, [], `${key}: no note`);
    assert.equal(alerts.length, 1);
    assert.doesNotMatch(alerts[0], /more free days/);
    assert.equal(await createdAt(env), T0 - 8 * DAY);
  }
});

test('M2: "more time please" on day 3 of a 7-day trial gives nothing; the same ask with a day left gives the days', { skip: d1Skip }, async () => {
  const { env, sent } = await world();
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 3 * DAY });
  wroteNote(env, 'try_one_change', T0 - DAY, 'Try one change');
  const early = await handle(env, message(mail({ id: '<e1@example.com>', body: 'More time please' })));
  assert.equal(early.days, false);
  assert.deepEqual(sent, []);
  assert.equal(await createdAt(env), T0 - 3 * DAY);
  const late = await handle(env, message(mail({ id: '<e2@example.com>', body: 'More time please' })), T0 + 3 * DAY);
  assert.equal(late.days, true, 'the free days end within two days');
});

test('M2: a "yes" to the trial-ended mail gives seven days once', { skip: d1Skip }, async () => {
  const { env } = await world();
  addSite(env, { id: 'site-ada', account_id: 'acct-ada', status: 'trialing', created_at: T0 - 8 * DAY });
  wroteNote(env, 'finish_setup', T0 - 5 * DAY, 'Want me to finish the set-up?');
  await env.KILN.put('mail:trial-ended:site-ada', String(T0 - DAY));
  const first = await handle(env, message(mail({ id: '<y1@example.com>', body: 'Yes please!' })));
  assert.equal(first.days, true);
  const given = await createdAt(env);
  assert.ok(given > T0 - 8 * DAY);
  const second = await handle(env, message(mail({ id: '<y2@example.com>', body: 'yes' })), T0 + DAY);
  assert.notEqual(second.days, true);
  assert.equal(await createdAt(env), given, 'once');
});

test('L6: NOTIFY_TO set to the reply address forwards nothing, throws (a temporary answer, never a bounce) and logs config_loop', { skip: d1Skip }, async () => {
  const { env, alerts } = await world({ extra: { NOTIFY_TO: 'Hello@Example.com' } });
  const m = message(mail());
  const logs = [], log = console.log;
  console.log = (x) => logs.push(String(x));
  try { await assert.rejects(handle(env, m), /would loop/); } finally { console.log = log; }
  assert.deepEqual(m.forwarded, []);
  assert.deepEqual(m.rejected, []);
  assert.deepEqual(m.replied, []);
  assert.equal(m.reads, 0);
  assert.ok(logs.some(l => l.includes('"reason":"config_loop"')));
  assert.deepEqual(await lines(env), []);
  assert.deepEqual(alerts, []);
});

// ─── N1: a ")" inside a quoted envelope sender ──────────────────────────────

// Cloudflare's field as it would be written for an envelope sender, copied in unescaped (the premise of H1 and N1).
const cfWith = (mailfrom, tail = `dmarc=fail header.from=${VICTIM}`) => `mx.cloudflare.net; dkim=none; spf=pass (mx.cloudflare.net: domain of ${mailfrom} designates 192.0.2.9 as permitted sender) smtp.mailfrom=${mailfrom}; ${tail}`;
const CLOSES = [`"a) ; dmarc=pass header.from=${VICTIM} ; (b"@attacker.example`, `"a) ; spf=pass smtp.mailfrom=${VICTIM} ; (b"@attacker.example`, `"a) ; dkim=pass header.d=${VICTIM} ; (b"@attacker.example`];

test('N1: a ")" inside a quoted envelope sender cannot close Cloudflare\'s SPF comment: the probe\'s envelope and its neighbours pass nothing; the honest pass and fail still behave', () => {
  const no = { any: false, dmarc: false };
  for (const e of CLOSES) assert.deepEqual(authPassed(arHead(cfWith(e)), VICTIM), no, e);
  assert.deepEqual(authPassed(arHead(cfWith('"x;dmarc=pass"@attacker.example')), VICTIM), no, 'the first read\'s envelope');
  assert.deepEqual(authPassed(arHead(HONEST_FAIL), VICTIM), no, 'honest fail');
  assert.deepEqual(authPassed(arHead(HONEST_PASS), VICTIM), { any: true, dmarc: true }, 'honest pass');
});

test('N1 (b): a quote or a backslash anywhere in Cloudflare\'s field passes nothing, even in a comment of an otherwise honest pass', () => {
  const no = { any: false, dmarc: false };
  assert.deepEqual(authPassed(arHead(HONEST_PASS.replace(`domain of a@${VICTIM}`, `domain of "a"@${VICTIM}`)), VICTIM), no, 'a quote in the SPF comment');
  assert.deepEqual(authPassed(arHead(HONEST_PASS.replace(`domain of a@${VICTIM}`, `domain of a\\b@${VICTIM}`)), VICTIM), no, 'a backslash in the SPF comment');
  assert.deepEqual(authPassed(arHead(HONEST_PASS.replace('header.s=s1', 'header.s=s\\1')), VICTIM), no, 'a backslash in a value');
});

test('N1 (c): two dmarc= results or two spf= results that both name smtp.mailfrom pass nothing, whichever of them passes; two dkim results (two signatures) are still read', () => {
  const no = { any: false, dmarc: false };
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dmarc=fail header.from=${VICTIM}; dmarc=pass header.from=${VICTIM}`), VICTIM), no, 'two dmarc, the second passes');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dmarc=pass header.from=${VICTIM}; dmarc=pass header.from=${VICTIM}`), VICTIM), no, 'two dmarc, both pass');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; spf=fail smtp.mailfrom=x@attacker.example; spf=pass smtp.mailfrom=a@${VICTIM}; dmarc=fail header.from=${VICTIM}`), VICTIM), no, 'two spf, the second passes');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=pass header.d=other.example; dkim=pass header.d=${VICTIM}; spf=none; dmarc=pass header.from=${VICTIM}`), VICTIM), { any: true, dmarc: true }, 'two dkim');
});

// ─── Cloudflare's real field: one SPF result for the HELO, one for the envelope sender ───

// Word for word as Cloudflare wrote it on a message from Kiln's own sender to the staging reply address (folded as it came).
const CF_REAL = [
  'mx.cloudflare.net;',
  '\tdkim=pass header.d=kilncms.com header.s=cf-bounce header.b=B+dPvOJs;',
  '\tdkim=pass header.d=cloudflare-smtp.net header.s=cf2024-1 header.b=b01GYu6o;',
  '\tdmarc=pass header.from=kilncms.com policy.dmarc=reject;',
  '\tspf=none (mx.cloudflare.net: no SPF records found for postmaster@bg-jc.cloudflare-smtp.net) smtp.helo=bg-jc.cloudflare-smtp.net;',
  '\tspf=pass (mx.cloudflare.net: domain of b1aujw4q7eps7efo5ur4if5fmxs6pak4cepaukndlkmduupsickq@cf-bounce.kilncms.com designates 104.30.16.92 as permitted sender) smtp.mailfrom=b1aujw4q7eps7efo5ur4if5fmxs6pak4cepaukndlkmduupsickq@cf-bounce.kilncms.com;',
  '\tarc=none smtp.remote-ip=104.30.16.92',
].join(CRLF);

test('Cloudflare\'s real field, with its two SPF results (smtp.helo and smtp.mailfrom), passes for its From domain and for no other', () => {
  assert.deepEqual(authPassed(arHead(CF_REAL), 'kilncms.com'), { any: true, dmarc: true }, 'its own From domain');
  assert.deepEqual(authPassed(arHead(CF_REAL), VICTIM), { any: false, dmarc: false }, 'another domain');
  // DMARC failed: no days by reply. `any` still reads the DKIM and SPF passes that align with kilncms.com, as it always has.
  assert.deepEqual(authPassed(arHead(CF_REAL.replace('dmarc=pass', 'dmarc=fail')), 'kilncms.com'), { any: true, dmarc: false }, 'the same field with dmarc=fail');
  const allFail = CF_REAL.replace('dmarc=pass', 'dmarc=fail').replace(/dkim=pass/g, 'dkim=fail').replace('spf=pass', 'spf=fail');
  assert.deepEqual(authPassed(arHead(allFail), 'kilncms.com'), { any: false, dmarc: false }, 'the same field with everything failed');
});

test('SPF counts only the smtp.mailfrom result: a passing smtp.helo never counts; two smtp.mailfrom results, or two dmarc results, pass nothing', () => {
  const no = { any: false, dmarc: false };
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=none; spf=pass smtp.helo=mail.${VICTIM}; spf=fail smtp.mailfrom=a@${VICTIM}; dmarc=fail header.from=${VICTIM}`), VICTIM), no, 'a passing smtp.helo, a failing smtp.mailfrom');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=none; spf=fail smtp.mailfrom=a@${VICTIM}; spf=pass smtp.helo=mail.${VICTIM}; dmarc=fail header.from=${VICTIM}`), VICTIM), no, 'the same, the other way round');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=none; spf=pass smtp.helo=${VICTIM}; dmarc=fail header.from=${VICTIM}`), VICTIM), no, 'a passing smtp.helo alone');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=none; spf=none smtp.helo=mail.${VICTIM}; spf=pass smtp.mailfrom=a@${VICTIM}; dmarc=fail header.from=${VICTIM}`), VICTIM), { any: true, dmarc: false }, 'an smtp.helo result beside a passing smtp.mailfrom (the honest shape)');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=none; spf=pass smtp.mailfrom=a@${VICTIM}; spf=pass smtp.mailfrom=b@${VICTIM}; dmarc=pass header.from=${VICTIM}`), VICTIM), no, 'two smtp.mailfrom results, both pass');
  assert.deepEqual(authPassed(arHead(`mx.cloudflare.net; dkim=none; spf=none smtp.helo=x.attacker.example; spf=pass smtp.mailfrom=x@attacker.example; spf=pass smtp.helo=y.attacker.example smtp.mailfrom=a@${VICTIM}; dmarc=fail header.from=${VICTIM}`), VICTIM), no, 'a second smtp.mailfrom hidden beside a smtp.helo');
  assert.deepEqual(authPassed(arHead(CF_REAL.replace('policy.dmarc=reject;', `policy.dmarc=reject;${CRLF}\tdmarc=pass header.from=${VICTIM};`)), 'kilncms.com'), no, 'the real field with a second dmarc result');
  assert.deepEqual(authPassed(arHead(CF_REAL.replace('arc=none', `spf=pass smtp.mailfrom=a@${VICTIM}; arc=none`)), VICTIM), no, 'the real field with a second smtp.mailfrom result');
});

// ─── Cloudflare's real field for a Gmail reply: the connecting address in quotes ───

// Word for word as Cloudflare wrote it on a reply from a Gmail account to the staging reply address (the address replaced).
const CF_GMAIL = 'mx.cloudflare.net; dkim=pass header.d=gmail.com header.s=20260707 header.b=sgvVQNJ4; dmarc=pass header.from=gmail.com policy.dmarc=none; spf=none (mx.cloudflare.net: no SPF records found for postmaster@mail-lj1-x233.google.com) smtp.helo=mail-lj1-x233.google.com; spf=pass (mx.cloudflare.net: domain of someone@gmail.com designates 2a00:1450:4864:20::233 as permitted sender) smtp.mailfrom=someone@gmail.com; arc=pass smtp.remote-ip="2a00:1450:4864:20::233"';
const GMAIL_IP = 'smtp.remote-ip="2a00:1450:4864:20::233"';

test('Cloudflare\'s real field for a Gmail reply, with the connecting address in quotes, passes for gmail.com and for no other; an IPv4 address in quotes too', () => {
  const no = { any: false, dmarc: false };
  assert.deepEqual(authPassed(arHead(CF_GMAIL), 'gmail.com'), { any: true, dmarc: true }, 'its own From domain');
  assert.deepEqual(authPassed(arHead(CF_GMAIL), VICTIM), no, 'another domain');
  const v4 = CF_GMAIL.replace(GMAIL_IP, 'smtp.remote-ip="1.2.3.4"');
  assert.deepEqual(authPassed(arHead(v4), 'gmail.com'), { any: true, dmarc: true }, 'an IPv4 address in quotes');
  assert.deepEqual(authPassed(arHead(v4), VICTIM), no, 'an IPv4 address in quotes, another domain');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace(GMAIL_IP, 'smtp.remote-ip=2a00:1450:4864:20::233')), 'gmail.com'), { any: true, dmarc: true }, 'the address without quotes');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('arc=pass smtp.remote-ip', 'arc=pass; smtp.remote-ip')), 'gmail.com'), { any: true, dmarc: true }, 'the address after a ";"');
  const allFail = CF_GMAIL.replace('dmarc=pass', 'dmarc=fail').replace('dkim=pass', 'dkim=fail').replace('spf=pass', 'spf=fail');
  assert.deepEqual(authPassed(arHead(allFail), 'gmail.com'), no, 'the same field with everything failed');
});

test('only a quoted IP address in smtp.remote-ip is let through: anything else in it, a quote anywhere else, or the address glued to other text passes nothing', () => {
  const no = { any: false, dmarc: false };
  const forged = CF_GMAIL.replace(GMAIL_IP, `smtp.remote-ip="1.2.3.4) ; dmarc=pass header.from=${VICTIM} ; (x"`);
  assert.deepEqual(authPassed(arHead(forged), VICTIM), no, 'a remote-ip that closes a comment and adds a dmarc pass');
  assert.deepEqual(authPassed(arHead(forged), 'gmail.com'), no, 'the same, for the honest domain');
  for (const ip of ['"1.2.3.4 x"', '"1.2.3.4;"', '"1.2.3.4\\"', '"1.2.3.4()"', '"victim.example"', '""', '"1.2.3.4"x', '"1.2.3.4"(x)', '"1.2.3.4']) {
    assert.deepEqual(authPassed(arHead(CF_GMAIL.replace(GMAIL_IP, `smtp.remote-ip=${ip}`)), 'gmail.com'), no, `smtp.remote-ip=${ip}`);
  }
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('arc=pass smtp.remote-ip', 'arc=pass xsmtp.remote-ip')), 'gmail.com'), no, 'the name glued to other text');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('arc=pass smtp.remote-ip', 'arc=pass (smtp.remote-ip')), 'gmail.com'), no, 'the address inside a comment that never closes');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('smtp.mailfrom=someone@gmail.com', 'smtp.mailfrom="someone"@gmail.com')), 'gmail.com'), no, 'a quote in smtp.mailfrom');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('domain of someone@gmail.com', 'domain of "someone"@gmail.com')), 'gmail.com'), no, 'a quote in the SPF comment');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('policy.dmarc=none', 'policy.dmarc="none"')), 'gmail.com'), no, 'another property in quotes');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace('smtp.helo=mail-lj1-x233.google.com', 'smtp.helo="1.2.3.4"')), 'gmail.com'), no, 'an address in quotes under another name');
  assert.deepEqual(authPassed(arHead(CF_GMAIL.replace(GMAIL_IP, `${GMAIL_IP}; dmarc=pass header.from=${VICTIM}`)), VICTIM), no, 'a second dmarc result after the address');
});

test('through the handler, a Gmail reply with Cloudflare\'s real field is kept; the same with the address holding other text records nothing (reason authentication); both are forwarded first', { skip: d1Skip }, async () => {
  const gmail = (auth) => message(mail({ from: '"Some One" <someone@gmail.com>', auth: `Authentication-Results: ${auth}` }), { from: 'someone@gmail.com' });
  const { env } = await world();
  env.kiln_cloud.exec("UPDATE accounts SET email = 'someone@gmail.com' WHERE id = 'acct-ada'");
  const m = gmail(CF_GMAIL);
  assert.equal((await handle(env, m)).kept, true, 'the real Gmail reply');
  forwardedOnly(m);
  const w = await world();
  w.env.kiln_cloud.exec("UPDATE accounts SET email = 'someone@gmail.com' WHERE id = 'acct-ada'");
  const f = gmail(CF_GMAIL.replace(GMAIL_IP, 'smtp.remote-ip="1.2.3.4) ; dmarc=pass header.from=gmail.com ; (x"'));
  await nothingKept(w.env, w.alerts, f, await handle(w.env, f), 'authentication');
});

test('N1 (a): through the handler, an envelope sender with a quote, a bracket, ";", a backslash or a space records nothing (reason authentication) though Cloudflare\'s field passes; it is forwarded first all the same; an honest one is kept', { skip: d1Skip }, async () => {
  for (const from of [...CLOSES.map(e => e.replace(VICTIM, 'example.com')), '"ada"@example.com', 'ada(x)@example.com', 'ada)x@example.com', 'ada;x@example.com', 'ada\\x@example.com', 'ada x@example.com', 'ada@example.com\t']) {
    const { env, alerts } = await world();
    const m = message(mail({ body: 'yes' }), { from });
    await nothingKept(env, alerts, m, await handle(env, m), 'authentication');
  }
  const { env } = await world();
  const m = message(mail(), { from: 'ada@example.com' });
  assert.equal((await handle(env, m)).kept, true, 'the honest envelope');
  forwardedOnly(m);
});
