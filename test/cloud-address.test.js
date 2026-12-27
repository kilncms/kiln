/**
 * An address for an account that has none (worker/address.js), with the
 * dashboard's route (cloud.js), the link's pages (index.js) and the mail
 * (mail.js).
 *
 *   · An address a person types waits, and is used for nothing, until the
 *     link sent to it is opened and Confirm pressed. The one email that
 *     goes to it is that link.
 *   · The link works once, for 24 hours, only for the newest request, and
 *     signs nobody in. A link that has run out, was used, was made for
 *     another request or another account confirms nothing.
 *   · An address Google or an email sign-in confirmed is never replaced.
 *   · The form cannot write to a stranger again and again: one email to an
 *     address from an account in ten minutes, five a day from an account,
 *     eight of Kiln's links a day to an address.
 *   · Off, the route sets the address at once, as it always did, and
 *     nothing here reads, writes or says anything.
 *
 * The real handlers run over a SQLite-backed D1 stand-in; the mail binding
 * records what it was given. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';
import { remindEndingTrials } from '../worker/cloud.js';
import { accountAddress, signInLinkMail } from '../worker/mail.js';
import { askAddress, addressFor, addressLinkOpen, addressPages, confirmAddress, prunePendingAddresses, withAddressStates,
  ADDRESS_LINK_HOURS, ADDRESS_ASKS_PER_DAY, ADDRESS_AGAIN_MINUTES, ADDRESS_PENDING_DAYS, EMAIL_LINKS_PER_DAY } from '../worker/address.js';

const DAY = 86400e3;
const DASH = 'https://app.example';
const SELF = 'https://worker.example';
const BEN = 'ben@example.com';
const SENTENCE = {
  bad_address: 'That does not look like an email address. Please check it and try again.',
  asked_often: 'Kiln has sent several of these today. Try again tomorrow, or write to hello@kilncms.com.',
  just_sent: 'Kiln sent an email to that address a few minutes ago. Open the link in it, or try again in 10 minutes.',
  sent_before: 'Kiln sent an email to that address a few minutes ago, and its link no longer works. Type the address again in 10 minutes, and a new one comes.',
  not_sent: 'Kiln could not send the email just now. Nothing was changed. Try again in a minute.',
};
const refused = (status, code) => ({ status, body: { error: SENTENCE[code], code } });
const sha = (s) => createHash('sha256').update(s).digest('hex');

const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};

/**
 * A service with the piece on and able to write to customers. ada (acct-1, session "tok") runs it and has the
 * address GitHub gave. ben-example (acct-ben, session "tok-ben") signed in with GitHub, which gave no address.
 */
function world(extra = {}) {
  const kv = fakeKV(), sent = [], mail = { down: false };
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', CLOUD_DASHBOARD: DASH, ADDRESS_CONFIRM: 'on', ACTIVITY_RECORD: 'on', CUSTOMER_MAIL_FROM: 'kiln@example.com',
    NOTIFY: { send: async (m) => { if (mail.down) throw new Error('mail is down'); sent.push(m); return { messageId: 'm1' }; } }, ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: null, created_at: Date.now() - 2 * DAY });
  kv.map.set('csess:tok-ben', JSON.stringify({ account_id: 'acct-ben', login: 'ben-example', uid: 7, gh: 'gho_b' }));
  return { env, kv, sent, mail };
}
const send = (env, method, path, data, token = 'tok-ben') => quiet(() => worker.fetch(new Request(`${SELF}${path}`, {
  method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, ...(data === undefined ? {} : { body: typeof data === 'string' ? data : JSON.stringify(data) }),
}), env));
const post = async (env, path, data, token) => { const r = await send(env, 'POST', path, data, token); return { status: r.status, body: await r.json() }; };
const give = (env, email, token) => post(env, '/cloud/account', { email }, token);
const me = async (env, token = 'tok-ben') => (await send(env, 'GET', '/cloud/me', undefined, token)).json();
const seen = async (res) => ({ status: res.status, text: await res.text(), cookie: res.headers.get('Set-Cookie'), to: res.headers.get('Location') });
const open = async (env, token, more = '&for=address') => seen(await quiet(() => worker.fetch(new Request(`${SELF}/email/open?t=${token}${more}`), env)));
const press = async (env, token, fields = { for: 'address' }) => seen(await quiet(() => worker.fetch(new Request(`${SELF}/email/open`, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ t: token, ...fields }) }), env)));
const tokenOf = (m) => new RegExp(`${SELF}/email/open\\?t=([a-f0-9]{64})&for=address`).exec(m.text)[1];
const acct = (env, id = 'acct-ben') => ({ ...env.kiln_cloud.row('SELECT email, email_pending, email_pending_at, email_confirmed_at FROM accounts WHERE id = ?', id) });
const NOTHING = { email: null, email_pending: null, email_pending_at: null, email_confirmed_at: null };
const keys = (kv, prefix) => [...kv.map.keys()].filter(k => k.startsWith(prefix)).sort();
const record = (kv, token) => JSON.parse(kv.map.get(`elink:${sha(token)}`));
const activity = (env) => env.kiln_cloud.db.prepare('SELECT * FROM activity').all().map(r => ({ ...r })).filter(r => r.kind === 'address_confirmed');
/** ben has a site on its free days; every run of the reminders across its ten days. What went is in `sent`. */
const trial = (env) => { const created_at = Date.now() - DAY; addSite(env, { id: 'site-1', account_id: 'acct-ben', repo: 'ben-example/club', origin: 'https://club.example', name: 'Rowing Club', status: 'trialing', created_at }); return created_at; };
const reminders = async (env, from) => { for (let h = 0; h <= 240; h += 6) await remindEndingTrials(env, from + h * 3600e3); };
/** The ten minutes between two emails to one address have passed. */
const later = (env) => { env.kiln_cloud.exec("DELETE FROM gates WHERE key LIKE 'addr-again:%'"); };
/** How many of a kind of count or mark the database holds (gates.js): 'addr-asks' the day's emails of an account, 'addr-again' the ten minutes of an address. */
const held = (env, kind) => Number(env.kiln_cloud.row('SELECT COALESCE(SUM(n), 0) AS n FROM gates WHERE key LIKE ?', `${kind}:%`).n);

// ─── The mail and the pages (no database) ─────────────────────────────────────

test('the mail that confirms an address: its own subject and words, the link, no code to type, and the two sign-in forms as they were', () => {
  const m = signInLinkMail({ confirm: true, link: `${SELF}/email/open?t=abc&for=address` });
  assert.equal(m.subject, 'Confirm your email address for Kiln');
  for (const line of ['Hello,',
    'Someone signed in to Kiln asked us to write to this address about their own sites. If that was you, open this link and press Confirm:',
    `${SELF}/email/open?t=abc&for=address`,
    'The link works once, for 24 hours. Until you confirm, we send nothing else here.',
    'If it was not you, ignore this email. Nothing changes without the link.',
    'You are getting this because this address was typed into a Kiln account.']) assert.ok(m.text.includes(line), line);
  assert.ok(!/sign in|code/i.test(m.text.replace('Someone signed in to Kiln', '')), 'nothing about signing in or a code');
  assert.equal(ADDRESS_LINK_HOURS, 24);
  // `confirm` wins over a code that was passed by mistake, and the other two forms are untouched by it.
  assert.equal(signInLinkMail({ confirm: true, link: 'L', code: '123456' }).text.includes('123456'), false);
  assert.equal(signInLinkMail({ dashboard: true, link: 'L', code: '123456' }).subject, 'Your sign-in link for Kiln');
  assert.equal(signInLinkMail({ site: 'example.com', link: 'L', code: '123456' }).subject, 'Your sign-in link for example.com');
});

test('a link\'s record is one that confirms an address only when it says so, names an account and one plain address, and has not run out; and the pages never draw an address as markup', () => {
  const on = { ADDRESS_CONFIRM: 'on', kiln_cloud: {}, CUSTOMER_MAIL_FROM: 'kiln@example.com', NOTIFY: { send: async () => {} } };
  const now = 1e12, rec = { for: 'address', account_id: 'acct-ben', email: BEN, at: now - 5, exp: now + 5 };
  assert.equal(addressLinkOpen(on, rec, now), true);
  for (const [why, bad] of [['run out', { exp: now }], ['a sign-in link', { for: 'dashboard' }], ['a site\'s sign-in link', { for: undefined }], ['no account', { account_id: '' }], ['an account that is not a name', { account_id: 7 }],
    ['two addresses', { email: `${BEN}, cy@example.com` }], ['a second header', { email: `${BEN}\r\nBcc: cy@example.com` }], ['no address', { email: null }], ['no moment', { at: null }]]) {
    assert.equal(addressLinkOpen(on, { ...rec, ...bad }, now), false, why);
  }
  assert.equal(addressLinkOpen(on, null, now), false);
  assert.equal(addressLinkOpen({ ...on, ADDRESS_CONFIRM: 'off' }, rec, now), false, 'off');
  assert.equal(addressLinkOpen({ ...on, NOTIFY: null }, rec, now), false, 'Kiln cannot write to customers');
  const page = addressPages.ask({ email: 'a&b<i>@example.com' }, '"><script>');
  assert.ok(page.includes('Confirm a&amp;b&lt;i&gt;@example.com for your Kiln account'));
  assert.ok(!page.includes('<script>') && !page.includes('<i>'));
  assert.ok(addressPages.done({ email: 'a&b@example.com' }, 'https://app.example/?a="b').includes('Kiln now writes to a&amp;b@example.com about your sites.'));
  assert.ok(!addressPages.done({ email: BEN }, 'https://app.example/?a="b').includes('a="b'));
  assert.deepEqual([ADDRESS_ASKS_PER_DAY, ADDRESS_AGAIN_MINUTES, ADDRESS_PENDING_DAYS, EMAIL_LINKS_PER_DAY], [5, 10, 30, 8]);
});

// ─── Asking ───────────────────────────────────────────────────────────────────

test('B7 an account with no address gives one: it waits, one email goes to it and nothing else does, and Kiln still has no address to write to; something that is no address is refused and nothing is kept or sent', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  const from = trial(env);
  assert.deepEqual((await me(env)).address, { ask: true, pending: null, confirmed: false });
  const before = Date.now();
  assert.deepEqual(await give(env, BEN), { status: 200, body: { ok: true, pending: BEN, email: null } });
  const a = acct(env);
  assert.deepEqual({ ...a, email_pending_at: null }, { ...NOTHING, email_pending: BEN });
  assert.ok(a.email_pending_at >= before && a.email_pending_at <= Date.now());
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].to, sent[0].subject], [BEN, 'Confirm your email address for Kiln']);
  const token = tokenOf(sent[0]);
  const rec = record(kv, token);
  assert.deepEqual(rec, { for: 'address', account_id: 'acct-ben', email: BEN, at: a.email_pending_at, exp: a.email_pending_at + 24 * 3600e3 });
  assert.ok(![...kv.map.keys()].some(k => k.includes(token)), 'the link itself is kept nowhere, only its scrambled copy');
  // Used for nothing: Kiln has no address for ben, and the reminder that his free days are ending does not go.
  assert.equal(await accountAddress(env, 'acct-ben'), null);
  assert.equal((await me(env)).account.email, null);
  await reminders(env, from);
  assert.equal(sent.length, 1, 'nothing but the one confirmation went to an address nobody confirmed');
  assert.deepEqual((await me(env)).address, { ask: true, pending: BEN, confirmed: false });

  // Fails: not an address.
  const other = world();
  for (const bad of ['not-an-address', 'ben@', '@example.com', 'ben@example', 'ben example@example.com']) {
    assert.deepEqual(await give(other.env, bad), refused(400, 'bad_address'), bad);
  }
  assert.deepEqual(acct(other.env), NOTHING);
  assert.deepEqual([other.sent.length, keys(other.kv, 'elink:'), keys(other.kv, 'addr'), keys(other.kv, 'ecountday:')], [0, [], [], []]);
});

test('B8 the link: its page only shows a Confirm button, pressing it puts the address in use with one line in the record and signs nobody in; a second press says the link was used and changes nothing', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  const from = trial(env);
  await give(env, BEN);
  const token = tokenOf(sent[0]), waiting = acct(env);
  const sessions = keys(kv, 'csess:');

  // Opening the link, as a program that checks mail does, changes nothing, however often.
  for (let i = 0; i < 3; i++) {
    const page = await open(env, token);
    assert.equal(page.status, 200);
    assert.ok(page.text.includes(`Confirm ${BEN} for your Kiln account`) && page.text.includes('>Confirm</button>'));
    assert.ok(!/Sign in/.test(page.text), 'not a sign-in page');
  }
  assert.deepEqual(acct(env), waiting);
  assert.equal(await accountAddress(env, 'acct-ben'), null);

  const done = await press(env, token);
  assert.equal(done.status, 200);
  assert.ok(done.text.includes('Confirmed') && done.text.includes(`Kiln now writes to ${BEN} about your sites.`) && done.text.includes(`href="${DASH}"`));
  assert.deepEqual([done.cookie, done.to], [null, null], 'no cookie and nowhere to go on to');
  assert.ok(!done.text.includes(token) && !/token=|csess|session/i.test(done.text), 'no session and no token in the answer');
  assert.deepEqual(keys(kv, 'csess:'), sessions, 'nobody was signed in');
  const now = acct(env);
  assert.deepEqual({ ...now, email_confirmed_at: null }, { ...NOTHING, email: BEN });
  assert.ok(now.email_confirmed_at >= waiting.email_pending_at);
  const lines = activity(env);
  assert.deepEqual(lines.map(l => [l.account_id, l.kind, l.by, l.detail]), [['acct-ben', 'address_confirmed', 'person', null]]);
  assert.ok(!JSON.stringify(lines).includes(BEN), 'the record never has the address');
  assert.deepEqual((await me(env)).address, { ask: false, pending: null, confirmed: true });
  assert.deepEqual(keys(kv, 'elink:'), [], 'the link is used up');
  // Now it is used: the reminder that could not go before goes, once.
  assert.equal(await accountAddress(env, 'acct-ben'), BEN);
  await reminders(env, from);
  assert.deepEqual(sent.slice(1).map(m => m.to), [BEN]);

  // Fails: the same link a second time, pressed or opened.
  const again = await press(env, token);
  assert.equal(again.status, 410);
  assert.ok(again.text.includes('This one has been used or has run out. Nothing was changed.') && again.text.includes('confirm an email address'));
  assert.equal((await open(env, token)).status, 410);
  assert.deepEqual(acct(env), now);
  assert.equal(activity(env).length, 1);
});

test('B9 only the newest request counts: an earlier link is refused as not the newest and the newest confirms, for another address and for the same one sent again; a link for an address taken away since confirms nothing', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  await give(env, BEN);
  assert.deepEqual(await give(env, 'ben2@example.com'), { status: 200, body: { ok: true, pending: 'ben2@example.com', email: null } });
  const [first, second] = sent.map(tokenOf);
  const stale = await press(env, first);
  assert.equal(stale.status, 409);
  assert.ok(stale.text.includes('This link is no longer the newest') && stale.text.includes('Open the newest email from Kiln.'));
  assert.deepEqual([acct(env).email, acct(env).email_pending], [null, 'ben2@example.com']);
  assert.equal((await press(env, second)).status, 200);
  assert.deepEqual([acct(env).email, acct(env).email_pending], ['ben2@example.com', null]);

  // Changing the address in use goes through the link too, and until then the old one stays in use.
  assert.deepEqual(await give(env, BEN), refused(429, 'sent_before'), 'the first email to this address was minutes ago, and its link confirms nothing any more');
  later(env);
  assert.deepEqual(await give(env, BEN), { status: 200, body: { ok: true, pending: BEN, email: 'ben2@example.com' } });
  assert.equal(await accountAddress(env, 'acct-ben'), 'ben2@example.com');
  assert.deepEqual((await me(env)).address, { ask: false, pending: BEN, confirmed: true });
  // The same address sent again: the earlier of its two links no longer confirms.
  later(env);
  await new Promise(r => setTimeout(r, 3));
  await give(env, BEN);
  const [older, newer] = sent.slice(-2).map(tokenOf);
  assert.equal((await press(env, older)).status, 409);
  assert.equal(acct(env).email, 'ben2@example.com');
  assert.equal((await press(env, newer)).status, 200);
  assert.deepEqual([acct(env).email, acct(env).email_pending], [BEN, null]);
  // Giving the address already in use sends nothing, and one that was waiting to replace it waits no longer.
  later(env);
  await give(env, 'ben3@example.com');
  const dropped = tokenOf(sent.at(-1)), mails = sent.length;
  assert.deepEqual(await give(env, 'BEN@example.com'), { status: 200, body: { ok: true, email: BEN, pending: null } });
  assert.equal(sent.length, mails);
  assert.equal((await press(env, dropped)).status, 409);
  assert.deepEqual([acct(env).email, acct(env).email_pending], [BEN, null]);

  // Fails: the address was taken away before the link was pressed.
  const other = world();
  await give(other.env, BEN);
  assert.deepEqual(await give(other.env, ''), { status: 200, body: { ok: true, email: null, pending: null } });
  assert.deepEqual(acct(other.env), NOTHING);
  assert.equal((await press(other.env, tokenOf(other.sent[0]))).status, 409);
  assert.deepEqual(acct(other.env), NOTHING);
  assert.equal(activity(other.env).length, 0);
  // Taking a confirmed address away clears the mark of its confirmation with it.
  assert.deepEqual(await give(env, null), { status: 200, body: { ok: true, email: null, pending: null } });
  assert.deepEqual(acct(env), NOTHING);
});

test('B10 an account that Google or an email sign-in gave its address is not asked, is refused as before, and its address is never replaced; a sixth email in a day from one account is refused and not sent', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  addAccount(env, { id: 'acct-g', github_login: 'gia-example', google_sub: 'g-1', google_email: 'gia@example.com' });
  addAccount(env, { id: 'acct-e', signin_email: 'eli@example.com' });
  kv.map.set('csess:tok-g', JSON.stringify({ account_id: 'acct-g', login: 'gia-example', uid: 8, gh: 'gho_g' }));   // connected GitHub later
  kv.map.set('csess:tok-g2', JSON.stringify({ account_id: 'acct-g', google: true }));
  kv.map.set('csess:tok-e', JSON.stringify({ account_id: 'acct-e', by_email: true }));
  assert.deepEqual((await me(env, 'tok-g')).address, { ask: false, pending: null, confirmed: true });
  assert.deepEqual(await addressFor(env, 'acct-e'), { ask: false, pending: null, confirmed: true });
  for (const token of ['tok-g', 'tok-g2', 'tok-e']) {
    const r = await give(env, 'other@example.com', token);
    assert.deepEqual([r.status, r.body.code], [403, 'google_address'], token);
  }
  assert.equal(sent.length, 0);
  assert.deepEqual([acct(env, 'acct-g'), acct(env, 'acct-e')], [NOTHING, NOTHING]);
  // Even a link made for such an account, with an address waiting on its row, puts nothing in use.
  for (const id of ['acct-g', 'acct-e']) {
    env.kiln_cloud.exec('UPDATE accounts SET email_pending = ?, email_pending_at = ? WHERE id = ?', 'other@example.com', 5, id);
    assert.equal(await confirmAddress(env, { for: 'address', account_id: id, email: 'other@example.com', at: 5, exp: Date.now() + 1e6 }), 'not_newest');
    assert.equal(acct(env, id).email, null);
  }
  assert.equal(await accountAddress(env, 'acct-g'), 'gia@example.com');
  assert.equal(await accountAddress(env, 'acct-e'), 'eli@example.com');
  assert.equal((await addressFor(env, 'acct-g')).pending, null, 'and it is not shown as waiting');

  // Fails: five emails in a day from one account, and the sixth is refused.
  for (let i = 1; i <= 5; i++) assert.equal((await give(env, `ben${i}@example.com`)).status, 200, `email ${i}`);
  assert.deepEqual(await give(env, 'ben6@example.com'), refused(429, 'asked_often'));
  assert.deepEqual(sent.map(m => m.to), [1, 2, 3, 4, 5].map(i => `ben${i}@example.com`));
  assert.equal(acct(env).email_pending, 'ben5@example.com');
  assert.equal(keys(kv, 'elink:').length, 5, 'no link was made for the sixth');
  later(env);
  assert.deepEqual(await give(env, 'ben1@example.com'), refused(429, 'asked_often'), 'not for an address it wrote to before either');
  // The count is the account's own and the day's: another account goes on, and so does this one tomorrow.
  assert.equal((await give(env, 'ada2@example.com', 'tok')).status, 200);
  assert.equal((await askAddress(env, 'acct-ben', 'ben6@example.com', { origin: SELF, now: Date.now() + DAY })).status, 200);
});

test('the form cannot write to one address again and again: once in ten minutes from an account, and no more once the address was sent eight of Kiln\'s links in a day, whoever asked', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  assert.equal((await give(env, BEN)).status, 200);
  for (const same of [BEN, 'BEN@Example.com', ` ${BEN} `]) assert.deepEqual(await give(env, same), refused(429, 'just_sent'), same);
  assert.equal(sent.length, 1);
  assert.equal(held(env, 'addr-asks'), 1, 'an email that was not sent is not counted');
  const now = Date.now();
  assert.equal((await askAddress(env, 'acct-ben', BEN, { origin: SELF, now: now + 10 * 60e3 - 2000 })).status, 429);
  assert.equal((await askAddress(env, 'acct-ben', BEN, { origin: SELF, now: now + 10 * 60e3 + 2000 })).status, 200);
  // Each email counts as one of Kiln's links to that address, with the sign-in links.
  assert.equal(JSON.parse(kv.map.get(`ecountday:${sha(BEN)}`)).n, 2);
  assert.ok(!JSON.stringify([...kv.map.keys()]).includes(BEN), 'no key has the address');

  // Eight links to one address in a day, asked for by anyone, any way: a ninth is not sent, from any account.
  const far = world();
  far.kv.map.set(`ecountday:${sha('cy@example.com')}`, JSON.stringify({ n: 8, until: Date.now() + 3600e3 }));
  assert.deepEqual(await give(far.env, 'cy@example.com'), refused(429, 'asked_often'));
  assert.deepEqual(await give(far.env, 'Cy@Example.com', 'tok'), refused(429, 'asked_often'));
  assert.deepEqual([far.sent.length, acct(far.env), keys(far.kv, 'elink:')], [0, NOTHING, []]);
  far.kv.map.set(`ecountday:${sha('cy@example.com')}`, JSON.stringify({ n: 8, until: Date.now() - 1 }));   // a day later
  assert.equal((await give(far.env, 'cy@example.com')).status, 200);
});

test('an email that cannot be sent keeps nothing and is not counted; a count that cannot be read sends nothing', { skip: d1Skip }, async () => {
  const { env, kv, sent, mail } = world();
  mail.down = true;
  for (let i = 0; i < 7; i++) assert.deepEqual(await hushed(() => give(env, BEN)), refused(503, 'not_sent'));
  assert.deepEqual([sent.length, acct(env), keys(kv, 'elink:'), held(env, 'addr-again')], [0, NOTHING, [], 0]);
  assert.equal(held(env, 'addr-asks'), 0);
  mail.down = false;
  assert.equal((await give(env, BEN)).status, 200, 'the seven that did not go took nothing from the day');
  assert.equal(JSON.parse(kv.map.get(`ecountday:${sha(BEN)}`)).n, 1);

  const blind = world();
  const get = blind.kv.get.bind(blind.kv);
  blind.kv.get = async (k, ...rest) => { if (String(k).startsWith('addr') || String(k).startsWith('ecountday:')) throw new Error('KV is down'); return get(k, ...rest); };
  assert.deepEqual(await give(blind.env, BEN), refused(503, 'not_sent'));
  assert.deepEqual([blind.sent.length, acct(blind.env)], [0, NOTHING]);
});

// ─── Links that confirm nothing ───────────────────────────────────────────────

test('a link that ran out, was never made, was made for another account or another address, or is a sign-in link, confirms nothing; and a link that confirms an address can never sign anyone in', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  await give(env, BEN);
  const token = tokenOf(sent[0]), key = `elink:${sha(token)}`, rec = record(kv, token), waiting = acct(env);
  const nothing = () => { assert.deepEqual(acct(env), waiting); assert.equal(activity(env).length, 0); assert.equal(acct(env, 'acct-1').email, 'ada@example.com'); };

  // Run out: 24 hours and a moment.
  assert.equal(await confirmAddress(env, rec, { now: rec.exp - 1000 }), 'confirmed', 'a second before the 24 hours are over it still works');
  env.kiln_cloud.exec('UPDATE accounts SET email = NULL, email_confirmed_at = NULL, email_pending = ?, email_pending_at = ? WHERE id = ?', BEN, rec.at, 'acct-ben');
  env.kiln_cloud.exec('DELETE FROM activity');
  assert.equal(await confirmAddress(env, rec, { now: rec.exp }), 'gone');
  kv.map.set(key, JSON.stringify({ ...rec, exp: Date.now() - 1 }));
  assert.equal((await open(env, token)).status, 410);
  assert.equal((await press(env, token)).status, 410);
  nothing();

  // Never made, or not a link at all.
  for (const t of ['a'.repeat(64), 'A'.repeat(64), '../../etc', '', `${token}0`, '<script>']) {
    const [page, pressed] = [await open(env, encodeURIComponent(t)), await press(env, t)];
    assert.deepEqual([page.status, pressed.status], [410, 410], t);
    assert.ok(pressed.text.includes('confirm an email address') && !pressed.text.includes('<script>'));
  }
  nothing();

  // Made for another account, for another address of this account, or at another moment.
  const forge = async (over) => { const t = sha(JSON.stringify(over)); kv.map.set(`elink:${sha(t)}`, JSON.stringify({ ...rec, exp: Date.now() + 1e6, ...over })); return press(env, t); };
  for (const over of [{ account_id: 'acct-1' }, { account_id: 'acct-none' }, { email: 'cy@example.com' }, { at: rec.at - 1 }, { account_id: "acct-ben' OR '1'='1" }]) {
    assert.equal((await forge(over)).status, 409, JSON.stringify(over));
  }
  for (const over of [{ email: `${BEN}\r\nBcc: cy@example.com` }, { account_id: null }, { at: 'now' }]) assert.equal((await forge(over)).status, 410, JSON.stringify(over));
  nothing();

  // A sign-in link is not one of these, whatever its address says: its page is the sign-in page, and pressing
  // Confirm's form with it confirms no address.
  const signIn = 'b'.repeat(64);
  kv.map.set(`elink:${sha(signIn)}`, JSON.stringify({ for: 'dashboard', dash: DASH, email: BEN, req: null, exp: Date.now() + 1e6 }));
  const page = await open(env, signIn);
  assert.ok(page.text.includes('Sign in to your Kiln dashboard') && !page.text.includes('Confirm'));
  nothing();

  // And the other way: opened or pressed as a sign-in link, with or without `for`, an address link signs nobody in.
  kv.map.set(key, JSON.stringify(rec));
  const sessions = keys(kv, 'csess:');
  for (const more of ['', '&for=dashboard']) {
    const p = await open(env, token, more);
    assert.ok(p.text.includes(`Confirm ${BEN} for your Kiln account`) && !/Sign in/.test(p.text), more);
  }
  const pressed = await press(env, token, { for: 'dashboard', dash: DASH });
  assert.deepEqual([pressed.status, pressed.cookie, pressed.to], [200, null, null]);
  assert.ok(pressed.text.includes('Confirmed') && !/token=|csess/.test(pressed.text));
  assert.deepEqual(keys(kv, 'csess:'), sessions);
  assert.equal(acct(env).email, BEN, 'it did what its record says, and no more');
});

test('hostile input: anything that is not one plain address in a string is refused, and nothing is kept or sent', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world();
  const bad = [[BEN], { address: BEN }, 5, true, `${'a'.repeat(250)}@example.com`, `${BEN}\r\nBcc: cy@example.com`, `${BEN}\nSubject: hello`, `${BEN}, cy@example.com`, `${BEN};cy@example.com`,
    `Ben <${BEN}>`, '<script>alert(1)</script>@example.com', `"ben"@example.com`, `ben@example.com'--`, 'ben@@example.com', 'mailto:ben@example.com', ' ', undefined];
  for (const email of bad) assert.deepEqual(await give(env, email), refused(400, 'bad_address'), JSON.stringify(email) || 'nothing');
  assert.deepEqual(await post(env, '/cloud/account', 'not json'), refused(400, 'bad_address'));
  assert.deepEqual(await post(env, '/cloud/account', []), refused(400, 'bad_address'));
  assert.deepEqual([sent.length, acct(env), keys(kv, 'elink:'), keys(kv, 'addr')], [0, NOTHING, [], []]);
  assert.equal((await send(env, 'POST', '/cloud/account', { email: BEN }, null)).status, 401, 'nobody signed in');
  assert.equal((await send(env, 'POST', '/cloud/account', { email: BEN }, 'tok-nobody')).status, 401);
  assert.equal(sent.length, 0);
  // An address with a character a page must not draw as it is: sent as typed, drawn made safe.
  assert.equal((await give(env, 'a&b@example.com')).status, 200);
  const page = await open(env, tokenOf(sent[0]));
  assert.ok(page.text.includes('Confirm a&amp;b@example.com for your Kiln account') && !page.text.includes('a&b@'));
});

// ─── Off, not ready, the operator's list and the sweep ────────────────────────

test('B11 off: the route sets the address at once as it always did, `address` is in no answer, a link made while on confirms nothing, and nothing is sent', { skip: d1Skip }, async () => {
  for (const off of [{ ADDRESS_CONFIRM: 'off' }, { ADDRESS_CONFIRM: undefined }, { ADDRESS_CONFIRM: 'ON' }, { CUSTOMER_MAIL_FROM: '' }, { NOTIFY: null }]) {
    const { env, kv, sent } = world(off);
    assert.equal('address' in (await me(env)), false, JSON.stringify(off));
    assert.deepEqual(await give(env, BEN), { status: 200, body: { ok: true, email: BEN } });
    assert.deepEqual(acct(env), { ...NOTHING, email: BEN });
    assert.deepEqual(await give(env, ''), { status: 200, body: { ok: true, email: null } });
    assert.equal((await give(env, 'not-an-address')).status, 400);
    assert.deepEqual([sent.length, keys(kv, 'elink:'), keys(kv, 'addr')], [0, [], []]);
    assert.equal(await addressFor(env, 'acct-ben'), null);
    const list = [{ id: 'acct-ben' }];
    assert.equal(await withAddressStates(env, list), list);
    const overview = await (await send(env, 'GET', '/admin/cloud/overview', undefined, 'tok')).json();
    for (const c of overview.customers) assert.ok(!('address_state' in c) && !('address_pending' in c));
  }
  // Asked while on, then turned off: the link confirms nothing.
  const { env, sent } = world();
  await give(env, BEN);
  const token = tokenOf(sent[0]), waiting = acct(env);
  env.ADDRESS_CONFIRM = 'off';
  assert.deepEqual([(await open(env, token)).status, (await press(env, token)).status], [410, 410]);
  assert.deepEqual(acct(env), waiting);
});

test('on over a database that migration 0029 has not reached: nothing is asked, a typed address is neither used nor kept nor written to, and taking an address away still works', { skip: d1Skip }, async () => {
  const { env, kv, sent } = world({ d1: { upTo: schemaFiles().findIndex(f => /0029_engage_b\.sql$/.test(f)) } });
  assert.equal('address' in (await me(env)), false);
  assert.deepEqual(await give(env, BEN), { status: 200, body: { ok: true, recorded: false, reason: 'not_ready' } });
  assert.equal(env.kiln_cloud.row("SELECT email FROM accounts WHERE id = 'acct-ben'").email, null);
  assert.deepEqual([sent.length, keys(kv, 'elink:')], [0, []]);
  assert.deepEqual(await give(env, '', 'tok'), { status: 200, body: { ok: true, email: null, pending: null } });
  assert.equal(env.kiln_cloud.row("SELECT email FROM accounts WHERE id = 'acct-1'").email, null);
  assert.deepEqual(await prunePendingAddresses(env), { ran: false });
  assert.equal(await confirmAddress(env, { for: 'address', account_id: 'acct-ben', email: BEN, at: 1, exp: Date.now() + 1e6 }), 'gone');
});

test('the operator\'s list says for each person whether their address is confirmed, in use unconfirmed, waiting or missing, and which address is waiting', { skip: d1Skip }, async () => {
  const { env, sent } = world({ CUSTOMER_CARD: 'on' });
  addAccount(env, { id: 'acct-g', github_login: 'gia-example', google_sub: 'g-1', google_email: 'gia@example.com' });
  addAccount(env, { id: 'acct-h', github_login: 'hal-example', email: 'hal@example.com' });
  const states = async () => Object.fromEntries((await (await send(env, 'GET', '/admin/cloud/overview', undefined, 'tok')).json()).customers.map(c => [c.id, [c.address_state, c.address_pending]]));
  assert.deepEqual(await states(), { 'acct-1': ['unconfirmed', null], 'acct-ben': ['none', null], 'acct-g': ['confirmed', null], 'acct-h': ['unconfirmed', null] });
  await give(env, BEN);
  assert.deepEqual((await states())['acct-ben'], ['pending', BEN]);
  await press(env, tokenOf(sent[0]));
  assert.deepEqual((await states())['acct-ben'], ['confirmed', null]);
  // An address in use with another waiting to replace it: the state is of the one in use.
  env.kiln_cloud.exec('UPDATE accounts SET email_pending = ?, email_pending_at = ? WHERE id = ?', 'hal2@example.com', Date.now(), 'acct-h');
  assert.deepEqual((await states())['acct-h'], ['unconfirmed', 'hal2@example.com']);
});

test('an address that waited 30 days is cleared by the scheduled run, with the setting on or off; one that waited less, and every address in use, stays', { skip: d1Skip }, async () => {
  for (const setting of ['on', 'off']) {
    const { env } = world({ ADDRESS_CONFIRM: setting });
    const now = Date.now();
    addAccount(env, { id: 'acct-h', github_login: 'hal-example', email: 'hal@example.com' });
    env.kiln_cloud.exec('UPDATE accounts SET email_pending = ?, email_pending_at = ? WHERE id = ?', BEN, now - 30 * DAY - 1000, 'acct-ben');
    env.kiln_cloud.exec('UPDATE accounts SET email_pending = ?, email_pending_at = ? WHERE id = ?', 'hal2@example.com', now - 30 * DAY + 60e3, 'acct-h');
    env.kiln_cloud.exec('UPDATE accounts SET email_pending = ? WHERE id = ?', 'ada2@example.com', 'acct-1');   // waiting since nobody knows when
    assert.deepEqual(await prunePendingAddresses(env, now), { ran: true, cleared: 2 });
    assert.deepEqual(acct(env), NOTHING);
    assert.deepEqual([acct(env, 'acct-h').email, acct(env, 'acct-h').email_pending], ['hal@example.com', 'hal2@example.com']);
    assert.deepEqual([acct(env, 'acct-1').email, acct(env, 'acct-1').email_pending], ['ada@example.com', null]);
    assert.deepEqual(await prunePendingAddresses(env, now), { ran: true, cleared: 0 });
  }
  assert.deepEqual(await prunePendingAddresses({ ADDRESS_CONFIRM: 'on' }), { ran: false });
  await assert.rejects(() => prunePendingAddresses({ kiln_cloud: { prepare: () => ({ bind: () => ({ run: async () => { throw new Error('D1 is down'); } }) }) } }), /D1 is down/);
});
