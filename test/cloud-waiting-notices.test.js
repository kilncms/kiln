/**
 * The email that tells a site's owner something waits for them
 * (worker/waiting-notices.js, WAITING_NOTICES, migration 0047).
 *
 *   · One email for all that came: once it has been quiet for ten minutes, or
 *     half an hour after the first, and at most one for a site in six hours.
 *   · Each item is read again at that moment: decided, resolved, answered and
 *     deleted ones are not in it, and with nothing left none goes.
 *   · A failed send is tried again, one that went never goes twice.
 *   · None without an address, after the plan has ended, or once switched off.
 *   · A stranger's words are never a link or HTML in it.
 *   · With the setting off, or on a copy with no database, nothing is written.
 *
 * The real handlers run over a SQLite-backed D1 stand-in and a pretend GitHub.
 * Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { sendWaiting, waitsForOwner, waitingForAccount, pruneWaiting, answerLink, addressOf, ownPath, suggestionItem, QUIET, LATEST, EVERY, TRY_AGAIN, KEEP_TRYING, KEEP_DAYS, ROWS_A_SITE, READ } from '../worker/waiting-notices.js';
import { plainPiece, waitingMail } from '../worker/mail.js';
import { joinAccounts } from '../worker/joins.js';
import { REPO, SESSION, call } from './worker-harness.js';
import { world, PAGE } from './assistant-world.js';
import { fakeD1, addSite, addAccount, d1Skip } from './d1-fake.js';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const skip = { skip: d1Skip };
const MO = { [`esess:${SESSION}`]: { repo: REPO, name: 'Mo', role: 'editor', email: 'mo@example.com', paths: [''], keys: [], features: ['comments'], mode: 'suggest' } };

const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};

/** Ada's site on Kiln Cloud, Mo who may suggest and comment, and a mailbox. `fail` counts down: that many sends throw. */
function place(extra = {}, { site = {}, kv = {}, d1 = {} } = {}) {
  const w = world({ files: { 'index.html': PAGE, 'about.html': PAGE }, kv: { ...MO, ...kv } });
  const box = { sent: [], tried: 0, fail: 0, code: null };
  Object.assign(w.env, { kiln_cloud: fakeD1(d1), WAITING_NOTICES: 'on', CLOUD_DASHBOARD: 'https://app.example', CUSTOMER_MAIL_FROM: 'hello@kiln.example', ACTIVITY_RECORD: 'on',
    NOTIFY: { send: async (m) => { box.tried++; if (box.fail > 0) { box.fail--; throw Object.assign(new Error('quota'), { code: box.code }); } box.sent.push(m); return { messageId: 'm' }; } }, ...extra });
  addAccount(w.env, { id: 'acct-1', github_login: 'ada', email: 'ada@example.com' });
  addSite(w.env, { id: 'site-1', repo: REPO, origin: 'https://bakery.example', ...site });
  const db = w.env.kiln_cloud;
  const mo = (method, path, body) => w.run(() => call(w.env, method, path, { body: { repo: REPO, ...body } }));
  return { ...w, box, db, mo,
    suggest: async (note = 'New hours', edits = [{ key: 'hero.title', html: 'Bread at nine' }], path = 'index.html') => { const r = await mo('POST', '/suggestions', { path, edits, note }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.suggestion; },
    comment: async (text = 'Is this right?', more = {}) => { const r = await mo('POST', '/comments', { path: 'about.html', text, ...more }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.thread; },
    byOwner: (method, path, body) => w.run(() => w.owner(method, path, { repo: REPO, ...body })),
    rows: () => db.all('SELECT * FROM waiting_items ORDER BY at').map(r => ({ ...r })),
    /** Everything that waits came this long ago. */
    ago: (ms) => db.exec('UPDATE waiting_items SET first_at = first_at - ?, at = at - ?', ms, ms),
    due: (now = Date.now(), tools = {}) => hushed(() => w.run(() => sendWaiting(w.env, { now, ...tools }))) };
}
/** Items by hand, each at its own time, for the tests about time. `n`: the id. */
const put = (p, n, at, over = {}) => {
  const id = String(n).padStart(12, '0');
  p.env.KILN.map.set(`sug:${over.repo || REPO}:${id}`, JSON.stringify({ id, page: 'index.html', by: 'Mo', ts: at, note: `Note ${n}`, edits: [{ key: 'a', html: 'b' }], status: 'open', ...over }));
  p.db.exec('INSERT INTO waiting_items (site_id, item, first_at, at) VALUES (?, ?, ?, ?)', over.site || 'site-1', suggestionItem(id), at, at);
  return id;
};
const T = Date.UTC(2026, 11, 26, 15);

test('a suggestion, an assistant’s suggestion and a comment: one email, who, where, their words, and the button to the panel', skip, async () => {
  const p = place();
  const tok = await p.run(() => p.token({ kind: 'suggest' }));
  await p.suggest();
  const made = await p.run(() => p.edit(tok, { path: '/about.html', edits: [{ key: 'hero.lead', html: 'Baked <b>twice</b> a day.' }] }));
  assert.equal(made.status, 202, JSON.stringify(made.json));
  await p.comment('Is this price still right?', { at: '/about' });
  assert.equal(p.rows().length, 3);
  assert.deepEqual(await p.due(), {}, 'not at once');
  assert.deepEqual(await p.due(Date.now() + QUIET + 1000), { sent: 1 });
  const [m] = p.box.sent;
  assert.equal(m.to, 'ada@example.com');
  assert.equal(m.subject, '3 things wait for you on bakery.example');
  assert.match(m.text, /2 suggestions and 1 comment wait for you on bakery\.example\./);
  assert.match(m.text, /Mo suggested a change on the home page:\n“New hours”/);
  assert.match(m.text, /Claude for the menu \(assistant\) suggested a change on the page \/about:\n“Baked twice a day\. ?”/);
  assert.match(m.text, /Mo left a comment on the page \/about:\n“Is this price still right\?”/);
  assert.equal((m.html.match(/<a /g) || []).length, 2, 'the button, and where to switch these off');
  assert.ok(m.html.includes('href="https://bakery.example/kiln?to=%2F%3Fkiln-open%3Dsuggestions"'));
  assert.ok(m.html.includes('href="https://app.example/#/account"'));
  assert.deepEqual(p.db.all("SELECT detail FROM activity WHERE kind = 'email_sent'").map(r => r.detail), ['{"mail":"waiting"}']);
  assert.deepEqual(await p.due(Date.now() + 7 * HOUR), {}, 'and never again for these');
  assert.equal(p.box.sent.length, 1);
});

test('a page with a comment that waits gets another address, or is deleted: the email and the card follow', skip, async () => {
  const move = async (p, body) => { for (let next = {}; next;) { const r = await p.byOwner('POST', '/page/moved', { from: 'about.html', to: 'index.html', ...body, ...next }); assert.equal(r.status, 200, JSON.stringify(r.json)); next = r.json.next; } };
  for (const told of [false, true]) {
    const p = place(), t = await p.comment();
    if (told) assert.equal((await p.due(Date.now() + 11 * MIN)).sent ?? p.box.sent.length, 1);
    await move(p);
    assert.match(p.rows()[0].item, /:index\.html$/);
    if (!told) { await p.due(Date.now() + 11 * MIN); assert.equal(p.box.sent.length, 1, 'the owner is told, though the page moved in between'); }
    assert.equal(Object.values((await waitingForAccount(p.env, 'acct-1')).sites)[0].n, 1);
    await p.byOwner('POST', '/comments/resolve', { path: 'index.html', thread: t.id, resolved: true });
    assert.equal(p.rows().length, 0, 'resolved at the new address, nothing waits');
  }
  const p = place(); await p.comment(); await p.suggest();
  assert.equal((await p.mo('POST', '/page/moved', { from: 'about.html', gone: true })).status, 403);
  assert.equal(p.rows().length, 2);
  assert.deepEqual((await p.byOwner('POST', '/page/moved', { from: 'about.html', gone: true })).json, { ok: true });
  assert.deepEqual(p.rows().map(r => r.item[0]), ['s'], 'the suggestion for another page still waits');
});

test('ten minutes of quiet, or half an hour after the first', skip, async () => {
  const p = place();
  put(p, 1, T);
  assert.deepEqual(await p.due(T + QUIET - 1), {});
  put(p, 2, T + 9 * MIN);
  assert.deepEqual(await p.due(T + QUIET), {}, 'more came: it waits on');
  put(p, 3, T + 18 * MIN); put(p, 4, T + 27 * MIN);
  assert.deepEqual(await p.due(T + LATEST - 1), {});
  assert.deepEqual(await p.due(T + LATEST), { sent: 1 }, 'half an hour after the first, whatever still comes');
  assert.equal(p.box.sent[0].subject, '4 suggestions wait for you on bakery.example');
});

test('one email for a site in six hours: what comes in between is in the next one, alone', skip, async () => {
  const p = place();
  put(p, 1, T);
  assert.deepEqual(await p.due(T + QUIET), { sent: 1 });
  put(p, 2, T + 20 * MIN); put(p, 3, T + 5 * HOUR);
  assert.deepEqual(await p.due(T + QUIET + EVERY - 1), {});
  assert.deepEqual(await p.due(T + QUIET + EVERY), { sent: 1 });
  assert.equal(p.box.sent[1].subject, '2 suggestions wait for you on bakery.example');
  assert.ok(!p.box.sent[1].text.includes('Note 1'));
});

test('approved, declined, resolved, deleted and answered by the owner before the email: not in it, and with nothing left none goes', skip, async () => {
  const p = place();
  const yes = await p.suggest('Approve me'), no = await p.suggest('Decline me', [{ key: 'foot', html: 'Closed on Sundays' }]);
  const done = await p.comment('Resolve me'), gone = await p.comment('Delete me'), told = await p.comment('Answer me');
  assert.equal(p.rows().length, 5);
  assert.equal((await p.byOwner('POST', '/suggestions/decide', { id: yes.id, approve: true })).status, 200);
  assert.equal((await p.byOwner('POST', '/suggestions/decide', { id: no.id, approve: false })).status, 200);
  assert.equal((await p.byOwner('POST', '/comments/resolve', { path: 'about.html', thread: done.id, resolved: true })).status, 200);
  assert.equal((await p.byOwner('POST', '/comments/delete', { path: 'about.html', thread: gone.id })).status, 200);
  assert.equal((await p.byOwner('POST', '/comments', { path: 'about.html', thread: told.id, text: 'Yes it is' })).status, 200);
  assert.deepEqual(p.rows(), [], 'each answer takes its row');
  // The same where the row was left behind: what is stored decides.
  for (const [n, over] of [[1, { status: 'approved' }], [2, { status: 'declined' }]]) put(p, n, T, over);
  p.db.exec('INSERT INTO waiting_items (site_id, item, first_at, at) VALUES (?, ?, ?, ?)', 'site-1', `c:${told.id}:about.html`, T, T);
  p.db.exec('INSERT INTO waiting_items (site_id, item, first_at, at) VALUES (?, ?, ?, ?)', 'site-1', `c:${done.id}:about.html`, T, T);
  assert.deepEqual(await p.due(T + QUIET), { nothing: 1 });
  assert.equal(p.box.tried, 0);
  assert.deepEqual(p.rows(), []);
  put(p, 7, T + QUIET);
  assert.deepEqual(await p.due(T + 2 * QUIET), { sent: 1 }, 'an email that was not needed uses up nothing');
});

test('the owner’s own words are not told: on their own sign-in, or as an invited editor with their address; a colleague’s are', skip, async () => {
  const p = place();
  assert.equal((await p.byOwner('POST', '/comments', { path: 'index.html', text: 'A note to myself' })).status, 200);
  const note = (actor) => waitsForOwner(p.env, { names: [REPO], item: `c:${'a'.repeat(12)}:index.html`, actor });
  assert.equal(await note({ admin: true, name: 'Ada' }), false);
  assert.equal(await note({ admin: true, name: 'ada', kept: { account_id: 'acct-1' } }), false);
  assert.equal(await note({ name: 'Ada at home', email: 'ADA@example.com' }), false);
  assert.deepEqual(p.rows(), []);
  assert.equal(await note({ admin: true, name: 'grace' }), true, 'somebody else who can push to the repository');
});

test('a reply in a thread that was told: told again, with the new words; a reply under a resolved one is not', skip, async () => {
  const p = place();
  const t = await p.comment('First words');
  assert.deepEqual(await p.due(Date.now() + HOUR), { sent: 1 });
  await p.byOwner('POST', '/comments', { path: 'about.html', thread: t.id, text: 'What do you mean?' });
  await new Promise(r => setTimeout(r, 5));
  await p.comment('Second words', { thread: t.id });
  assert.deepEqual(await p.due(Date.now() + HOUR + EVERY + 1000), { sent: 1 });
  assert.equal(p.box.sent[1].subject, 'Mo replied to a comment on bakery.example');
  assert.match(p.box.sent[1].text, /“Second words”/);
  assert.ok(!p.box.sent[1].text.includes('First words') && !p.box.sent[1].text.includes('What do you mean'));
  assert.ok(p.box.sent[1].html.includes('/kiln?to=%2Fabout.html%3Fkiln-open%3Dcomments"'), 'no address came with it: its file name');
  await p.byOwner('POST', '/comments/resolve', { path: 'about.html', thread: t.id, resolved: true });
  await p.comment('Thanks', { thread: t.id });
  assert.deepEqual(p.rows(), []);
});

test('two sites: each its own email, and one that cannot be read never stops the other', skip, async () => {
  const p = place();
  addAccount(p.env, { id: 'acct-2', github_login: 'ben', email: 'ben@example.com' });
  addSite(p.env, { id: 'site-2', account_id: 'acct-2', repo: 'ben/shop', origin: 'https://shop.example' });
  put(p, 1, T); put(p, 2, T, { repo: 'ben/shop', site: 'site-2', by: 'Kim' });
  const get = p.env.KILN.get;
  p.env.KILN.get = async (k, t) => { if (k.startsWith(`sug:${REPO}:`)) throw new Error('storage'); return get(k, t); };
  assert.deepEqual(await p.due(T + QUIET), { failed: 1, sent: 1 });
  assert.deepEqual(p.box.sent.map(m => [m.to, m.subject]), [['ben@example.com', 'Kim suggested a change on shop.example']]);
  p.env.KILN.get = get;
  assert.deepEqual(await p.due(T + QUIET + TRY_AGAIN), { sent: 1 });
  assert.equal(p.box.sent[1].to, 'ada@example.com');
});

test('a renamed repository: noted by any of its names, read under each of them', skip, async () => {
  const p = place({}, { kv: { 'rname:acme/old': { id: 7 }, 'rname:acme/site': { id: 7 }, 'rid:7': { id: 7, name: REPO, from: ['acme/old'] } } });
  await p.suggest('Under the new name');
  put(p, 5, Date.now(), { repo: 'acme/old', note: 'Not moved yet' });
  p.ago(HOUR);
  p.db.exec("UPDATE sites SET repo = 'ACME/old'");   // a registration that still has the old name, spelled its own way
  assert.equal(await waitsForOwner(p.env, { names: [REPO, 'acme/old'], item: suggestionItem('e'.repeat(12)) }), true);
  p.db.exec("DELETE FROM waiting_items WHERE item = 's:eeeeeeeeeeee'"); p.db.exec('UPDATE sites SET repo = ?', REPO);
  assert.deepEqual(await hushed(() => p.run(async () => { await worker.scheduled({ scheduledTime: Date.now() }, p.env); return p.box.sent.length; })), 1, 'the real five-minute run');
  assert.match(p.box.sent[0].text, /2 suggestions wait/);
});

test('no address, a plan that ended, emails switched off: none, and the count is there all the same', skip, async () => {
  const p = place();
  put(p, 1, T);
  p.db.exec('UPDATE accounts SET email = NULL');
  assert.deepEqual(await p.due(T + QUIET), { no_address: 1 });
  p.db.exec("DELETE FROM gates"); p.db.exec("UPDATE accounts SET email = 'ada@example.com'"); p.db.exec("UPDATE sites SET status = 'canceled', access_until = ?", T);
  assert.deepEqual(await p.due(T + QUIET), {});
  p.db.exec("UPDATE sites SET status = 'active'");
  p.env.KILN.map.set('csess:tok', JSON.stringify({ account_id: 'acct-1', login: 'ada', gh: 'gho_x' }));
  const dash = (method, path, body) => p.run(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers: { Origin: 'https://app.example', Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) }), p.env).then(async r => ({ status: r.status, json: await r.json() })));
  assert.equal((await dash('POST', '/cloud/account/waiting', { on: 'no' })).status, 400);
  assert.deepEqual((await dash('POST', '/cloud/account/waiting', { on: false })).json, { ok: true, on: false });
  assert.deepEqual(await p.due(T + QUIET), {});
  const me = (await dash('GET', '/cloud/me')).json;
  assert.equal(me.waiting_mail, false);
  assert.deepEqual(me.sites[0].waiting, { n: 1, suggestions: 1, panel: 'suggestions', link: 'https://bakery.example/kiln?to=%2F%3Fkiln-open%3Dsuggestions' });
  await p.comment();
  assert.deepEqual((await dash('GET', '/cloud/me')).json.sites[0].waiting, { ...me.sites[0].waiting, n: 2 }, 'two wait, one of them a suggestion');
  p.db.exec("DELETE FROM waiting_items WHERE item LIKE 'c:%'");
  assert.deepEqual((await dash('POST', '/cloud/account/waiting', { on: true })).json, { ok: true, on: true });
  assert.deepEqual(await p.due(T + QUIET), { sent: 1 });
  const out = await p.run(() => worker.fetch(new Request('https://worker.example/cloud/account/waiting', { method: 'POST', headers: { Origin: 'https://app.example' }, body: '{"on":false}' }), p.env));
  assert.equal(out.status, 401, 'signed in only');
});

test('a send that failed is tried again after half an hour, for three days; one that went never goes twice, also when two runs meet', skip, async () => {
  const p = place();
  put(p, 1, T);
  p.box.fail = 1;
  assert.deepEqual(await p.due(T + QUIET), { failed: 1 });
  assert.equal(p.rows()[0].told_at, null);
  assert.deepEqual(await p.due(T + QUIET + TRY_AGAIN - 1), {});
  const at = T + QUIET + TRY_AGAIN, both = await Promise.all([p.due(at), p.due(at)]);
  assert.equal(both.filter(o => o.sent).length, 1, JSON.stringify(both));
  assert.equal(p.box.sent.length, 1);
  put(p, 2, T + DAY);
  p.box.fail = 1e6;
  for (let t = T + DAY; t < T + 6 * DAY; t += 5 * MIN) await p.due(t);
  assert.equal(p.box.tried, 2 + Math.ceil((KEEP_TRYING - QUIET) / TRY_AGAIN), 'then it is given up');
  p.box.fail = 1; p.box.code = 'E_RECIPIENT_SUPPRESSED';
  put(p, 3, T + 7 * DAY);
  assert.deepEqual(await p.due(T + 7 * DAY + QUIET), { blocked: 1 });
  assert.deepEqual(await p.due(T + 8 * DAY), {}, 'an address no email reaches is not tried again');
});

test('HTML and web addresses in somebody’s words, name or page: words, never a link or an element', skip, async () => {
  const p = place();
  const bad = '<img src=x onerror=alert(1)> see https://evil.example/pay or www.evil.example, evil.example/x, me@evil.example \u202Eand javascript:alert(1)';
  await p.suggest(bad);
  await p.comment(`https://evil.example\nhttps://evil.example`, { at: '//evil.example/x' });
  await p.comment('And here', { at: '/login.evil.example' });
  p.env.KILN.map.set([...p.env.KILN.map.keys()].find(k => k.startsWith('sug:')), JSON.stringify({ ...p.stored('sug:')[0].v, by: '<b>evil.example</b>' }));
  assert.deepEqual(await p.due(Date.now() + HOUR), { sent: 1 });
  const m = p.box.sent[0], quoted = m.text.split('Your site stays')[0];
  assert.deepEqual([...m.html.matchAll(/<(\w+)/g)].map(x => x[1]).filter(t => !['div', 'p', 'br', 'a'].includes(t)), []);
  assert.deepEqual([...m.html.matchAll(/href="([^"]+)"/g)].map(x => new URL(x[1]).host), ['bakery.example', 'app.example']);
  for (const no of ['evil.example', '://', '\u202E', 'javascript:', 'me@']) assert.ok(!quoted.includes(no), `${no} in: ${quoted}`);
  assert.ok(!m.html.includes('evil.example'));
  assert.equal(ownPath('/a//b'), '/a//b');
  for (const no of ['//evil.example', '/\\evil.example', 'https://evil.example', '/a b', '/a?b', '/a#b', '', null]) assert.equal(ownPath(no), null, String(no));
});

test('plainPiece: one line, cut at a word, addresses taken apart, ordinary sentences as they are', () => {
  assert.equal(plainPiece('Open at 9.30.\nClosed on Mondays, e.g. holidays.'), 'Open at 9.30. Closed on Mondays, e. g. holidays.');
  assert.equal(plainPiece('We open.We close'), 'We open. We close');
  assert.equal(plainPiece('пример.рф and 例え。jp'), 'пример. рф and 例え. jp');
  const long = plainPiece('word '.repeat(80));
  assert.ok(long.length <= 141 && long.endsWith('word…'), long);
  assert.equal(plainPiece('é'.repeat(300)).length, 141);
  assert.equal(plainPiece(null), '');
});

test('hundreds of them: one email, twenty-five read, and no more rows than fit', skip, async () => {
  const p = place();
  for (let n = 1; n <= ROWS_A_SITE; n++) put(p, n, T + n);
  assert.equal(await waitsForOwner(p.env, { names: [REPO], item: suggestionItem('f'.repeat(12)), at: T }), false, 'full');
  let reads = 0, lists = 0;
  const { get, list } = p.env.KILN;
  p.env.KILN.get = async (...a) => { reads++; return get(...a); };
  p.env.KILN.list = async (...a) => { lists++; return list(...a); };
  assert.deepEqual(await p.due(T + QUIET + 1000), { sent: 1 });
  assert.deepEqual([reads, lists], [READ, 0]);
  assert.equal(p.box.sent[0].subject, `${ROWS_A_SITE} things wait for you on bakery.example`);
  assert.match(p.box.sent[0].text, /And 175 more\./);
  for (let t = 0; t < EVERY - HOUR; t += 5 * MIN) assert.deepEqual(await p.due(T + QUIET + 2000 + t), {});
});

test('off, or with no database, or on one the migration has not reached: nothing is written, shown or sent, and everything works', skip, async () => {
  const off = place({ WAITING_NOTICES: 'off' });
  await off.suggest(); await off.comment();
  assert.deepEqual(off.rows(), []);
  assert.equal(await waitingForAccount(off.env, 'acct-1'), null);
  put(off, 1, T);
  assert.deepEqual(await off.due(T + QUIET), {});
  const old = place();
  old.db.db.exec('DROP TABLE waiting_items; ALTER TABLE accounts DROP COLUMN waiting_off_at');
  await old.suggest(); await old.comment();
  assert.deepEqual(await old.due(), {});
  assert.equal(await waitingForAccount(old.env, 'acct-1'), null);
  assert.equal(await pruneWaiting(old.env), 0);
  const alone = place();
  delete alone.env.kiln_cloud;
  await alone.suggest(); await alone.comment();
  assert.deepEqual(await alone.due(), {});
  const quiet = place({ NOTIFY: undefined });
  await quiet.suggest(); quiet.ago(HOUR);
  assert.deepEqual(await quiet.due(), {});
  assert.equal((await waitingForAccount(quiet.env, 'acct-1')).sites['site-1'].n, 1, 'a service that sends no email still counts');
});

test('rows go with their site and after 180 days; an owner’s switch holds after two accounts are joined', skip, async () => {
  const p = place();
  put(p, 1, T); put(p, 2, T - KEEP_DAYS * DAY - 1); put(p, 3, T, { site: 'site-gone' });
  assert.equal(await pruneWaiting(p.env, { now: T }), 2);
  assert.equal(p.rows().length, 1);
  addAccount(p.env, { id: '22222222-2222-4222-8222-222222222222', signin_email: 'ada@home.example', created_at: Date.now() });
  p.db.exec("UPDATE accounts SET created_at = 1 WHERE id = 'acct-1'");
  p.db.exec("UPDATE accounts SET waiting_off_at = 5 WHERE id <> 'acct-1'");
  const out = await joinAccounts(p.env, 'acct-1', '22222222-2222-4222-8222-222222222222', 'person');
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(p.db.row("SELECT waiting_off_at FROM accounts WHERE id = 'acct-1'").waiting_off_at, 5);
});

test('the words of the email, and where its button leads', () => {
  const one = waitingMail({ origin: 'https://a.example', dashboard: 'https://d.example', link: 'https://a.example/x', items: [{ kind: 'suggestion', by: 'Mo', path: '/', words: '', n: 3 }] });
  assert.equal(one.subject, 'Mo suggested 3 changes on a.example');
  assert.match(one.text, /1 suggestion waits for you on a\.example\.\n\nMo suggested 3 changes on the home page\.\n\nYour site stays as it is until you approve a suggestion\.\n\nSee the suggestion:\nhttps:\/\/a\.example\/x\n/);
  const many = waitingMail({ origin: 'https://a.example', dashboard: 'https://d.example', link: 'https://a.example/x', items: [1, 2, 3].map(n => ({ kind: 'comment', by: 'Kim', path: '/menu.html', words: `Words ${n}`, n: 1 })) });
  assert.match(many.text, /3 comments wait for you on a\.example\.\n\nKim left 3 comments on the page \/menu:\n“Words 1”\n/);
  assert.deepEqual(['index.html', 'about.html', 'public/blog/index.html', 'src/pages/about.astro', ''].map(addressOf), ['/', '/about.html', '/blog/', '/', '/']);
  assert.equal(answerLink('https://a.example/', 'comments', '//evil.example'), 'https://a.example/kiln?to=%2F%3Fkiln-open%3Dcomments');
});
