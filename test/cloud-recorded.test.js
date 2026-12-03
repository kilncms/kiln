/**
 * What Kiln records by itself (migration 0029): the page of Kiln's a new
 * person landed on and the site that sent them (the came-from route of
 * worker/cloud.js, setting CAME_FROM_PAGES), the days a site's editor was
 * opened and a count of its publishes with the moment of the first
 * (worker/editor-days.js, setting EDITOR_DAYS). What is kept, what is cut off
 * or left out, that each is written and answered only while its setting is
 * on, who may read it, and when it goes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { cameFromPages, notePublish, CSV_CAME_FROM_PAGES } from '../worker/cloud.js';
import { noteEditorDay, countPublish, forgetEditorDays, pruneEditorDays, editorDaysBySite, EDITOR_DAYS_KEEP, EDITOR_DAYS_WINDOW } from '../worker/editor-days.js';
import { dayIn, CSV_COLUMNS } from '../worker/customer-card.js';
import { fakeKV, withFetch, editorEnv, call as editorCall, REPO, ORIGIN } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';

const DAY = 24 * 3600 * 1000;
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
/** A database migration 0029 has not reached. */
const BEFORE = { upTo: schemaFiles().findIndex(f => /0029_engage_b\.sql$/.test(f)) };
const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  const said = [];
  console.log = console.warn = console.error = (s) => said.push(String(s));
  try { await fn(); } finally { [console.log, console.warn, console.error] = was; }
  return said;
};
const lines = (said, evt) => said.map(s => { try { return JSON.parse(s); } catch { return {}; } }).filter(l => l.evt === evt);
/** The dashboard's door. */
const call = async (env, path, { method = 'GET', token = 'tok', body } = {}) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', Origin: 'https://app.example' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
};
/** Every statement the database is asked from now on. */
const asked = (env) => { const seen = []; const real = env.kiln_cloud.prepare; env.kiln_cloud.prepare = (sql) => { seen.push(sql); return real(sql); }; return seen; };
/** From now on a statement that matches cannot be carried out, as when the database is down. */
const failing = (env, match) => {
  const real = env.kiln_cloud.prepare;
  const down = async () => { throw new Error('D1 is down'); };
  const broken = { bind: () => broken, run: down, all: down, first: down };
  env.kiln_cloud.prepare = (sql) => (match.test(sql) ? broken : real(sql));
};
const days = (env, where = '') => env.kiln_cloud.db.prepare(`SELECT site_id, day, at FROM editor_days ${where} ORDER BY site_id, day`).all().map(r => ({ ...r }));
const open = (env, site, at) => env.kiln_cloud.exec('INSERT INTO editor_days (site_id, day, at) VALUES (?,?,?)', site, dayIn(at), at);
/** The cells of one line of the download: each is in quotes, a quote inside one is doubled. */
const cells = (line) => [...String(line || '').matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1].replace(/""/g, '"'));
const site = (env, id = 'site-1') => ({ ...env.kiln_cloud.row('SELECT publishes, first_publish, last_publish FROM sites WHERE id = ?', id) });

// ─── The page landed on and the site that sent them ──────────────────────────

const PAGES_ON = { CAMPAIGN_TAGS: 'on', CAME_FROM_PAGES: 'on' };
const PAGES = { landing: 'kilncms.com/pricing', referrer: 'news.example.com' };
const TAGS = { utm_source: 'reddit', utm_medium: 'paid', utm_campaign: 'ai-sites-1' };

/** The operator 'ada' (token 'tok'), a person who signed up a minute ago ('tok-new') and one who signed up two hours ago ('tok-old'). */
function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', ...extra });
  addAccount(env, { id: 'acct-new', email: 'new@example.com', created_at: Date.now() - 60 * 1000 });
  kv.map.set('csess:tok-new', JSON.stringify({ account_id: 'acct-new', login: 'newbie', uid: 9, gh: 'gho_n' }));
  addAccount(env, { id: 'acct-old', email: 'old@example.com', created_at: Date.now() - 2 * 3600 * 1000 });
  kv.map.set('csess:tok-old', JSON.stringify({ account_id: 'acct-old', login: 'oldie', uid: 8, gh: 'gho_o' }));
  return env;
}
const cameFrom = (env, body, token = 'tok-new') => call(env, '/cloud/account/came-from', { method: 'POST', token, body });
const kept = (env, id = 'acct-new') => ({ ...env.kiln_cloud.row('SELECT landing_page, referrer, utm_source FROM accounts WHERE id = ?', id) });
const NOTHING = { landing_page: null, referrer: null, utm_source: null };

test('the page is a host and a path, the sending site a host only: a query, a fragment and the rest of an address are cut off', () => {
  assert.deepEqual(cameFromPages(PAGES), PAGES);
  // Everything from the first ? or # on goes before anything else is looked at.
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com/pricing?utm_source=x&q=secret#top' }), { landing: 'kilncms.com/pricing', referrer: null });
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com/pricing#q=secret' }), { landing: 'kilncms.com/pricing', referrer: null });
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com?next=/secret' }), { landing: 'kilncms.com', referrer: null });
  // The host is lower-cased, the path is kept as it came; a path that is only "/" is the host alone.
  assert.deepEqual(cameFromPages({ landing: ' KilnCMS.com/Docs/Start ' }), { landing: 'kilncms.com/Docs/Start', referrer: null });
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com/' }), { landing: 'kilncms.com', referrer: null });
  // A whole address is reduced to its host: no scheme, name, password, port, path, query or fragment.
  for (const referrer of ['https://news.example.com/item?id=1&q=secret', 'https://user:secret@News.Example.com:8443/item#secret', 'news.example.com/item', 'news.example.com:443', '//news.example.com/secret'.slice(2)]) {
    assert.deepEqual(cameFromPages({ referrer }), { landing: null, referrer: 'news.example.com' }, referrer);
  }
});

test('a value that is too long or has another shape is left out, and the other one is still kept', () => {
  const none = (body, why) => assert.equal(cameFromPages(body), null, why);
  // As long as it may be, and one character more.
  assert.equal(cameFromPages({ landing: `kilncms.com/${'a'.repeat(119)}` }).landing.length, 131);
  none({ landing: `kilncms.com/${'a'.repeat(120)}` }, 'a path of 121');
  assert.equal(cameFromPages({ landing: `${'a'.repeat(68)}.kilncms.com/x` }).landing.length, 82);
  none({ landing: `${'a'.repeat(69)}.kilncms.com/x` }, 'a host of 81');
  assert.equal(cameFromPages({ referrer: `${'a'.repeat(96)}.com` }).referrer.length, 100);
  none({ referrer: `${'a'.repeat(97)}.com` }, 'a host of 101');
  none({ landing: `kilncms.com/${'a/'.repeat(1000)}`, referrer: `https://news.example.com/${'a'.repeat(2000)}` }, 'more than 2000 characters are not looked at');
  // Another shape.
  for (const landing of ['https://kilncms.com/pricing', 'kilncms.com/a b', 'kilncms.com/<script>', 'kilncms.com/a"b', 'kilncms.com/a\\b', 'kilncms.com/a:b', 'kiln cms.com/pricing', '-kilncms.com/pricing', 'kilncms..com/pricing', '.kilncms.com', '/pricing', '?q=1', '#top', '']) none({ landing }, landing);
  for (const referrer of ['two words', 'javascript:alert(1)', '<script>', 'news_example.com', '-news.example.com', 'news.example.com.', 'https://[::1]/', 'https:///item', '']) none({ referrer }, referrer);
  for (const body of [null, undefined, 'kilncms.com', 42, [PAGES], {}, { landing: 42, referrer: ['news.example.com'] }, { landing: { host: 'kilncms.com' } }]) none(body, JSON.stringify(body));
  // One of the two is wrong: it is left out, the other stays.
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com/a b', referrer: 'news.example.com' }), { landing: null, referrer: 'news.example.com' });
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com/pricing', referrer: 'two words' }), { landing: 'kilncms.com/pricing', referrer: null });
});

test('B23: in an account\'s first hour both are kept, once; a second call changes nothing', { skip: d1Skip }, async () => {
  const env = world(PAGES_ON);
  await quiet(async () => {
    const first = await cameFrom(env, { ...TAGS, ...PAGES });
    assert.deepEqual(first.json, { ok: true, recorded: true, pages: true });
    assert.deepEqual(kept(env), { landing_page: 'kilncms.com/pricing', referrer: 'news.example.com', utm_source: 'reddit' });
    const again = await cameFrom(env, { utm_source: 'other', landing: 'kilncms.com/docs', referrer: 'other.example.com' });
    assert.deepEqual(again.json, { ok: true, recorded: false, pages: false });
    assert.deepEqual(kept(env), { landing_page: 'kilncms.com/pricing', referrer: 'news.example.com', utm_source: 'reddit' });
    // Without tags the two are kept all the same, and `recorded` goes on meaning the tags.
    const other = world(PAGES_ON);
    assert.deepEqual((await cameFrom(other, PAGES)).json, { ok: true, recorded: false, pages: true });
    assert.deepEqual(kept(other), { landing_page: 'kilncms.com/pricing', referrer: 'news.example.com', utm_source: null });
    // Nothing that can be kept: nothing is written.
    const empty = world(PAGES_ON);
    assert.deepEqual((await cameFrom(empty, { landing: 'kilncms.com/a b', referrer: 'two words' })).json, { ok: true, recorded: false, reason: 'none', pages: false });
    assert.deepEqual(kept(empty), NOTHING);
    assert.equal((await cameFrom(env, PAGES, null)).status, 401);
  });
});

test('B23: a whole address as the sending site keeps its host and nothing else; an account two hours old keeps nothing', { skip: d1Skip }, async () => {
  const env = world(PAGES_ON);
  await quiet(async () => {
    const r = await cameFrom(env, { landing: 'kilncms.com/pricing?q=secret#secret', referrer: 'https://news.example.com/item?id=1&q=secret' });
    assert.deepEqual(r.json, { ok: true, recorded: false, pages: true });
    assert.deepEqual(kept(env), { landing_page: 'kilncms.com/pricing', referrer: 'news.example.com', utm_source: null });
    const row = JSON.stringify(env.kiln_cloud.row("SELECT * FROM accounts WHERE id = 'acct-new'"));
    assert.ok(!/secret|\?|#|item/.test(row), 'no query, no fragment, no page of the other site');
    assert.ok(!kept(env).referrer.includes('/'));
    // Two hours old: nothing is kept, whatever is sent.
    assert.deepEqual((await cameFrom(env, { ...TAGS, ...PAGES }, 'tok-old')).json, { ok: true, recorded: false, pages: false });
    assert.deepEqual(kept(env, 'acct-old'), NOTHING);
  });
});

test('one value that does not fit is left out and the other kept; after that, and after the first hour, nothing changes', { skip: d1Skip }, async () => {
  const env = world(PAGES_ON);
  await quiet(async () => {
    assert.deepEqual((await cameFrom(env, { landing: 'kilncms.com/a b', referrer: 'news.example.com' })).json, { ok: true, recorded: false, pages: true });
    assert.deepEqual(kept(env), { landing_page: null, referrer: 'news.example.com', utm_source: null });
    // Written once: the page that was left out is not filled in by a later call.
    assert.deepEqual((await cameFrom(env, PAGES)).json, { ok: true, recorded: false, pages: false });
    assert.deepEqual(kept(env), { landing_page: null, referrer: 'news.example.com', utm_source: null });
    // The same account two hours on: what was kept in the first hour is what stays.
    env.kiln_cloud.exec("UPDATE accounts SET created_at = ? WHERE id = 'acct-new'", Date.now() - 2 * 3600 * 1000);
    assert.deepEqual((await cameFrom(env, { landing: 'kilncms.com/docs', referrer: 'other.example.com' })).json, { ok: true, recorded: false, pages: false });
    assert.deepEqual(kept(env), { landing_page: null, referrer: 'news.example.com', utm_source: null });
    // An account with nothing kept yet, 61 minutes after it was made.
    const late = world(PAGES_ON);
    late.kiln_cloud.exec("UPDATE accounts SET created_at = ? WHERE id = 'acct-new'", Date.now() - 61 * 60 * 1000);
    assert.deepEqual((await cameFrom(late, PAGES)).json, { ok: true, recorded: false, pages: false });
    assert.deepEqual(kept(late), NOTHING);
    // And 59 minutes after: kept.
    late.kiln_cloud.exec("UPDATE accounts SET created_at = ? WHERE id = 'acct-new'", Date.now() - 59 * 60 * 1000);
    assert.deepEqual((await cameFrom(late, PAGES)).json, { ok: true, recorded: false, pages: true });
  });
});

test('with CAME_FROM_PAGES off the two are not read, written or answered, and the tags go on as before', { skip: d1Skip }, async () => {
  for (const CAME_FROM_PAGES of [undefined, 'off', 'ON', 'yes', '']) {
    const env = world({ CAMPAIGN_TAGS: 'on', CUSTOMER_CARD: 'on', ...(CAME_FROM_PAGES === undefined ? {} : { CAME_FROM_PAGES }) });
    // As if they had been kept while the setting was on: they stay unread.
    env.kiln_cloud.exec("UPDATE accounts SET landing_page = 'kilncms.com/pricing', referrer = 'news.example.com' WHERE id = 'acct-old'");
    const seen = asked(env);
    await quiet(async () => {
      assert.deepEqual((await cameFrom(env, PAGES)).json, { ok: true, recorded: false, reason: 'none' });
      assert.deepEqual((await cameFrom(env, { ...TAGS, ...PAGES })).json, { ok: true, recorded: true });
      assert.deepEqual(kept(env), { landing_page: null, referrer: null, utm_source: 'reddit' });
      const o = (await call(env, '/admin/cloud/overview')).json;
      assert.deepEqual(o.customers.find(c => c.id === 'acct-new').came_from, { source: 'reddit', medium: 'paid', campaign: 'ai-sites-1' });
      assert.equal(o.customers.find(c => c.id === 'acct-old').came_from, null);
      const csv = await call(env, '/admin/cloud/customers.csv');
      assert.deepEqual(cells(csv.text.split('\r\n')[0]), [...CSV_COLUMNS], 'the download is what it was');
      assert.ok(!csv.text.includes('news.example.com'));
    });
    assert.ok(!seen.some(sql => /landing_page|referrer/.test(sql)), 'the database is never asked about them');
  }
  // On, and the campaign tags it stands on off: the route is off altogether.
  const env = world({ CAME_FROM_PAGES: 'on' });
  await quiet(async () => assert.deepEqual((await cameFrom(env, { ...TAGS, ...PAGES })).json, { ok: true, recorded: false, reason: 'off' }));
  assert.deepEqual(kept(env), NOTHING);
});

test('on a database migration 0029 has not reached, the tags are kept, the two are not, and the overview still answers', { skip: d1Skip }, async () => {
  const env = world({ ...PAGES_ON, d1: BEFORE });
  await quiet(async () => {
    assert.deepEqual((await cameFrom(env, { ...TAGS, ...PAGES })).json, { ok: true, recorded: true, pages: false });
    assert.deepEqual((await cameFrom(env, PAGES)).json, { ok: true, recorded: false, pages: false });
    const o = await call(env, '/admin/cloud/overview');
    assert.equal(o.status, 200);
    assert.deepEqual(o.json.customers.find(c => c.id === 'acct-new').came_from, { source: 'reddit', medium: 'paid', campaign: 'ai-sites-1' });
  });
});

test('database trouble of the moment is said, so the dashboard sends again', { skip: d1Skip }, async () => {
  const env = world(PAGES_ON);
  failing(env, /landing_page = \?/);
  await quiet(async () => {
    const r = await cameFrom(env, { ...TAGS, ...PAGES });
    assert.equal(r.status, 503);
    assert.equal(r.json.code, 'try_again');
  });
});

test('the operator reads both on the overview and in the download; no customer is shown them, their own or another\'s', { skip: d1Skip }, async () => {
  const env = world({ ...PAGES_ON, CUSTOMER_CARD: 'on' });
  await quiet(async () => {
    await cameFrom(env, PAGES);
    await cameFrom(env, TAGS, 'tok-old');   // too late: this account keeps nothing
    env.kiln_cloud.exec("UPDATE accounts SET utm_source = 'reddit' WHERE id = 'acct-old'");
    const o = (await call(env, '/admin/cloud/overview')).json;
    assert.deepEqual(o.customers.find(c => c.id === 'acct-new').came_from, { source: null, medium: null, campaign: null, landing: 'kilncms.com/pricing', referrer: 'news.example.com' });
    assert.deepEqual(o.customers.find(c => c.id === 'acct-old').came_from, { source: 'reddit', medium: null, campaign: null, landing: null, referrer: null });
    assert.equal(o.customers.find(c => c.id === 'acct-1').came_from, null);
    // The download: two columns right after the campaign's, the same two values.
    const csv = (await call(env, '/admin/cloud/customers.csv')).text.split('\r\n');
    const head = cells(csv[0]);
    const at = head.indexOf('Came from: campaign');
    assert.deepEqual(head.slice(at + 1, at + 3), ['Landed on', 'Sent by']);
    assert.deepEqual(head.filter(h => !CSV_CAME_FROM_PAGES.columns.includes(h)), [...CSV_COLUMNS]);
    const row = cells(csv.find(l => cells(l)[0] === 'new@example.com'));
    assert.equal(row.length, head.length);
    assert.deepEqual(row.slice(at + 1, at + 3), ['kilncms.com/pricing', 'news.example.com']);
    // Customers: neither the operator's routes nor their own account's answer.
    for (const token of ['tok-new', 'tok-old', 'nobody']) {
      for (const path of ['/admin/cloud/overview', '/admin/cloud/customers.csv']) assert.equal((await call(env, path, { token })).status, 403, `${token} ${path}`);
    }
    for (const token of ['tok-new', 'tok-old']) {
      const me = await call(env, '/cloud/me', { token });
      assert.equal(me.status, 200);
      assert.ok(!/kilncms\.com\/pricing|news\.example\.com|landing|referrer/.test(me.text), `${token} is not shown them`);
    }
  });
});

// ─── The days a site's editor was opened ─────────────────────────────────────

/** An invited editor 'Sam' on the site acme/site (site-9), through the editor's door. */
function editorWorld(extra = { EDITOR_DAYS: 'on' }) {
  const base = editorEnv();
  const env = { ...cloudEnv(base.KILN, extra), ALLOWED_ORIGINS: ORIGIN };
  addSite(env, { id: 'site-9', repo: REPO, origin: ORIGIN });
  return env;
}
const ping = (env, build = '62a8618') => quiet(() => editorCall(env, 'POST', '/presence', { body: { repo: REPO, path: '/', name: 'Sam', build } }));
const ebuild = (env) => JSON.parse(env.KILN.map.get(`ebuild:${REPO}`));

test('B25: two editor reports on one day make one row, one the next day makes two; the row says the site and the day and nothing of who', { skip: d1Skip }, async () => {
  const env = editorWorld();
  const seen = asked(env);
  const today = dayIn(Date.now());
  assert.equal((await ping(env)).status, 200);
  assert.equal((await ping(env)).status, 200);
  assert.equal((await ping(env, '7a3ae86')).status, 200);   // another build the same day: the build is kept, the day is not asked again
  const rows = days(env);
  assert.deepEqual(rows.map(r => [r.site_id, r.day]), [['site-9', today]]);
  assert.deepEqual(Object.keys(rows[0]), ['site_id', 'day', 'at']);
  assert.ok(!/Sam|sam@example\.com|editor|62a8618/.test(JSON.stringify(rows)), 'not who opened it, and not what they run');
  assert.equal(seen.filter(sql => /editor_days/.test(sql)).length, 1, 'one statement for the day, however often the editor reports');
  assert.equal(ebuild(env).day, today);
  assert.equal(ebuild(env).build, '7a3ae86');
  // The first moment of the day stays, also when the day is asked for again (as when the kept record was lost).
  const first = rows[0].at;
  assert.equal(await noteEditorDay(env, REPO, { now: first + 1000 }), today);
  assert.deepEqual(days(env), rows);
  // The next day: a second row. The repository's name in other letters is the same site.
  const tomorrow = dayIn(Date.now() + DAY);
  assert.equal(await noteEditorDay(env, REPO.toUpperCase(), { now: Date.now() + DAY, had: today }), tomorrow);
  assert.deepEqual(days(env).map(r => r.day), [today, tomorrow]);
  // Through the ping too, once the kept record says an earlier day.
  env.KILN.map.set(`ebuild:${REPO}`, JSON.stringify({ ...ebuild(env), day: '2026-01-01' }));
  const so_far = seen.filter(sql => /editor_days/.test(sql)).length;
  await ping(env, '7a3ae86');
  await ping(env, '7a3ae86');
  assert.equal(seen.filter(sql => /editor_days/.test(sql)).length, so_far + 1);
  assert.equal(ebuild(env).day, today);
  assert.equal(days(env).length, 2);
});

test('B25: with EDITOR_DAYS off no row is written and the database is not asked; a repository that is no site on Kiln gets no row', { skip: d1Skip }, async () => {
  for (const EDITOR_DAYS of [undefined, 'off', 'ON', 'yes', '']) {
    const env = editorWorld(EDITOR_DAYS === undefined ? {} : { EDITOR_DAYS });
    const seen = asked(env);
    assert.equal((await ping(env)).status, 200);
    assert.equal(await noteEditorDay(env, REPO), null);
    assert.equal(await editorDaysBySite(env), null);
    assert.deepEqual(days(env), []);
    assert.deepEqual(Object.keys(ebuild(env)).sort(), ['at', 'build'], 'the kept record is what it was');
    assert.ok(!seen.some(sql => /editor_days/.test(sql)));
  }
  const env = editorWorld();
  assert.equal(await noteEditorDay(env, 'ben-example/shop'), dayIn(Date.now()), 'asked, and no site matched');
  for (const repo of ['', null, 42, 'no-slash', 'a/b/c', 'a b/c']) assert.equal(await noteEditorDay(env, repo), null);
  assert.deepEqual(days(env), []);
  // No database at all (a Kiln that is not Cloud): nothing is tried.
  assert.equal(await noteEditorDay({ EDITOR_DAYS: 'on' }, REPO), null);
});

test('the day is the operator\'s day, not the server\'s', { skip: d1Skip }, async () => {
  const at = Date.UTC(2026, 11, 2, 3, 0);   // 3 in the morning in London, still the evening before in New York
  const ny = editorWorld({ EDITOR_DAYS: 'on', OPERATOR_TIMEZONE: 'America/New_York' });
  assert.equal(await noteEditorDay(ny, REPO, { now: at }), '2026-12-01');
  const london = editorWorld({ EDITOR_DAYS: 'on', OPERATOR_TIMEZONE: 'Europe/London' });
  assert.equal(await noteEditorDay(london, REPO, { now: at }), '2026-12-02');
  assert.deepEqual(days(ny).map(r => [r.day, r.at]), [['2026-12-01', at]]);
});

test('a day that cannot be written fails nothing: the ping answers, a line says so, and the next ping tries again', { skip: d1Skip }, async () => {
  const env = editorWorld();
  const real = env.kiln_cloud.prepare;
  failing(env, /editor_days/);
  let res;
  const said = await hushed(async () => { res = await ping(env); });
  assert.equal(res.status, 200);
  assert.equal(lines(said, 'editor_day_not_written').length, 1);
  assert.equal(ebuild(env).day, undefined, 'the day is not marked as written');
  env.kiln_cloud.prepare = real;
  await ping(env);
  assert.equal(days(env).length, 1);
  // A database migration 0029 has not reached: nothing is kept, nothing fails, nothing is said.
  const old = editorWorld({ EDITOR_DAYS: 'on', d1: BEFORE });
  const quietly = await hushed(async () => { res = await ping(old); });
  assert.equal(res.status, 200);
  assert.deepEqual(quietly.filter(s => /editor_day/.test(s)), []);
});

// ─── A count of publishes ────────────────────────────────────────────────────

function publishWorld(extra = { EDITOR_DAYS: 'on' }) {
  const env = cloudEnv(fakeKV(), { CLOUD_ADMIN: 'ada', ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com' });
  env.KILN.map.set('csess:tok-ben', JSON.stringify({ account_id: 'acct-ben', login: 'ben-example', uid: 202, gh: 'gho_b' }));
  addSite(env);
  addSite(env, { id: 'site-2', account_id: 'acct-ben', repo: 'ben-example/shop', origin: 'https://shop.example' });
  return env;
}

test('B26: three publishes inside a minute count three, with the moment of the first; the last moment is kept as before', { skip: d1Skip }, async () => {
  const env = publishWorld();
  const t = Date.now() - 5000;
  await quiet(async () => {
    await notePublish(env, 'ada/club', { now: t });
    await notePublish(env, 'Ada/Club', { now: t + 1000 });
    await notePublish(env, 'ada/club', { now: t + 2000, by: 'editor', scheduled: true });
    assert.deepEqual(site(env), { publishes: 3, first_publish: t, last_publish: t });
    assert.deepEqual(site(env, 'site-2'), { publishes: null, first_publish: null, last_publish: null }, 'another site is not counted');
    // A site the migration counted four publishes for reads four, and the next is the fifth: the first moment stays.
    env.kiln_cloud.exec("UPDATE sites SET publishes = 4, first_publish = 1000 WHERE id = 'site-2'");
    await notePublish(env, 'ben-example/shop', { now: t });
    assert.deepEqual(site(env, 'site-2'), { publishes: 5, first_publish: 1000, last_publish: t });
    // A repository that is no site on Kiln counts nowhere.
    assert.equal(await countPublish(env, 'nobody/nothing'), false);
    assert.equal(await countPublish(env, ''), false);
  });
});

test('B26: with EDITOR_DAYS off the count does not move, and a publish is kept as before', { skip: d1Skip }, async () => {
  for (const EDITOR_DAYS of [undefined, 'off', 'ON', '']) {
    const env = publishWorld(EDITOR_DAYS === undefined ? {} : { EDITOR_DAYS });
    const seen = asked(env);
    const t = Date.now();
    await quiet(() => notePublish(env, 'ada/club', { now: t }));
    assert.deepEqual(site(env), { publishes: null, first_publish: null, last_publish: t });
    assert.equal(await countPublish(env, 'ada/club'), false);
    assert.ok(!seen.some(sql => /publishes/.test(sql)));
    const me = (await call(env, '/cloud/me')).json;
    assert.ok(!('publishes' in me.sites[0]), '/cloud/me says nothing of it');
  }
});

test('a publish goes through when the count cannot be written: its moment and the activity record are as they would have been', { skip: d1Skip }, async () => {
  const env = publishWorld({ EDITOR_DAYS: 'on', ACTIVITY_RECORD: 'on' });
  failing(env, /publishes = /);
  const t = Date.now();
  const said = await hushed(() => quiet(() => notePublish(env, 'ada/club', { now: t, by: 'person' })));
  assert.deepEqual(site(env), { publishes: null, first_publish: null, last_publish: t });
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM activity WHERE kind = 'published' AND site_id = 'site-1'").n, 1);
  assert.equal(lines(said, 'publish_not_counted').length, 1);
  // A database migration 0029 has not reached: the publish is kept, nothing is said.
  const old = publishWorld({ EDITOR_DAYS: 'on', d1: BEFORE });
  const quietly = await hushed(() => quiet(() => notePublish(old, 'ada/club', { now: t })));
  assert.equal(old.kiln_cloud.row("SELECT last_publish FROM sites WHERE id = 'site-1'").last_publish, t);
  assert.deepEqual(quietly.filter(s => /publish_not_counted/.test(s)), []);
  // No database, or no repository: nothing is tried and nothing throws.
  await notePublish({ EDITOR_DAYS: 'on' }, 'ada/club');
  await notePublish(env, null);
});

// ─── What the operator and the customer are told ─────────────────────────────

test('the overview tells the operator, per site, the days in the last 30, the first moment, the last day and the publishes; a customer is told their own count only', { skip: d1Skip }, async () => {
  const env = publishWorld();
  addSite(env, { id: 'site-3', account_id: 'acct-ben', repo: 'ben-example/blog', origin: 'https://blog.example', created_at: Date.now() - 1000 });
  const now = Date.now();
  open(env, 'site-2', now);
  open(env, 'site-2', now - (EDITOR_DAYS_WINDOW - 1) * DAY);   // the 30th day back, today counted: in
  open(env, 'site-2', now - EDITOR_DAYS_WINDOW * DAY);         // one day more: on record, not in the 30
  await quiet(async () => {
    await notePublish(env, 'ben-example/shop', { now: now - 3000 });
    await notePublish(env, 'ben-example/shop', { now: now - 2000 });
    const o = (await call(env, '/admin/cloud/overview')).json;
    const [shop, blog] = ['site-2', 'site-3'].map(id => o.customers.find(c => c.id === 'acct-ben').sites.find(s => s.id === id));
    const pick = (s) => ({ editor_days: s.editor_days, editor_first: s.editor_first, editor_last: s.editor_last, publishes: s.publishes, first_publish: s.first_publish });
    assert.deepEqual(pick(shop), { editor_days: 2, editor_first: now - EDITOR_DAYS_WINDOW * DAY, editor_last: dayIn(now), publishes: 2, first_publish: now - 3000 });
    assert.deepEqual(pick(blog), { editor_days: 0, editor_first: null, editor_last: null, publishes: 0, first_publish: null });
    // The customer: how many changes were published on each of their own sites, and nothing else of this.
    const me = await call(env, '/cloud/me', { token: 'tok-ben' });
    assert.deepEqual(me.json.sites.map(s => [s.id, s.publishes]).sort(), [['site-2', 2], ['site-3', 0]]);
    assert.ok(!/editor_days|editor_first|editor_last|first_publish/.test(me.text));
    // Another customer's answer has none of ben's sites, and no customer reads the overview.
    const other = await call(env, '/cloud/me');
    assert.deepEqual(other.json.sites.map(s => [s.id, s.publishes]), [['site-1', 0]]);
    assert.equal((await call(env, '/admin/cloud/overview', { token: 'tok-ben' })).status, 403);
  });
  // Off: none of the five on the overview. On a database without 0029: the same, and both still answer.
  for (const extra of [{}, { EDITOR_DAYS: 'on', d1: BEFORE }]) {
    const off = publishWorld(extra);
    await quiet(async () => {
      const o = await call(off, '/admin/cloud/overview');
      assert.equal(o.status, 200);
      const s = o.json.customers.find(c => c.id === 'acct-ben').sites[0];
      for (const k of ['editor_days', 'editor_first', 'editor_last', 'publishes', 'first_publish']) assert.ok(!(k in s), k);
      const me = await call(off, '/cloud/me', { token: 'tok-ben' });
      assert.equal(me.status, 200);
      assert.ok(!('publishes' in me.json.sites[0]));
    });
  }
});

// ─── When it goes ────────────────────────────────────────────────────────────

test('B27: the schedule removes days over 400 days old and the days of a site that is gone; a day 399 days old stays', { skip: d1Skip }, async () => {
  for (const extra of [{ EDITOR_DAYS: 'on' }, {}]) {   // the same after the setting was turned off again
    const env = publishWorld(extra);
    const now = Date.now();
    for (const back of [0, 399, EDITOR_DAYS_KEEP, EDITOR_DAYS_KEEP + 1, 800]) open(env, 'site-1', now - back * DAY);
    open(env, 'site-2', now);
    open(env, 'site-gone', now);
    const said = await hushed(() => quiet(() => worker.scheduled({ cron: '*/5 * * * *', scheduledTime: now }, env)));
    assert.deepEqual(days(env).map(r => [r.site_id, r.day]), [
      ['site-1', dayIn(now - EDITOR_DAYS_KEEP * DAY)], ['site-1', dayIn(now - 399 * DAY)], ['site-1', dayIn(now)], ['site-2', dayIn(now)],
    ]);
    assert.equal(lines(said, 'cron').filter(l => l.job === 'editor_days' && l.ok === true).length, 1);
  }
  // A database migration 0029 has not reached has nothing to remove, and the schedule does not fail on it.
  const old = publishWorld({ EDITOR_DAYS: 'on', d1: BEFORE });
  assert.deepEqual(await pruneEditorDays(old), { ran: false });
  assert.deepEqual(await pruneEditorDays({ EDITOR_DAYS: 'on' }), { ran: false });
  // Database trouble is said by the schedule's own line, as for the other jobs.
  const down = publishWorld();
  failing(down, /DELETE FROM editor_days/);
  await assert.rejects(() => pruneEditorDays(down), /D1 is down/);
});

test('removing a site removes its days, by its owner and by the operator, also while the setting is off', { skip: d1Skip }, async () => {
  for (const extra of [{ EDITOR_DAYS: 'on' }, {}]) {
    const env = publishWorld(extra);
    const now = Date.now();
    for (const id of ['site-1', 'site-2']) { open(env, id, now); open(env, id, now - DAY); }
    await quiet(() => hushed(() => call(env, '/cloud/sites/remove', { method: 'POST', token: 'tok-ben', body: { id: 'site-2' } })));
    assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM sites WHERE id = 'site-2'").n, 0, 'the site is gone');
    assert.deepEqual(days(env).map(r => r.site_id), ['site-1', 'site-1']);
    await quiet(() => hushed(() => call(env, '/admin/cloud/remove', { method: 'POST', body: { site_id: 'site-1' } })));
    assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM sites WHERE id = 'site-1'").n, 0, 'the site is gone');
    assert.deepEqual(days(env), []);
  }
  // By itself: only that site's, and it never throws.
  const env = publishWorld();
  open(env, 'site-1', Date.now()); open(env, 'site-2', Date.now());
  assert.equal(await forgetEditorDays(env, 'site-1'), true);
  assert.deepEqual(days(env).map(r => r.site_id), ['site-2']);
  assert.equal(await forgetEditorDays(env, ''), false);
  assert.equal(await forgetEditorDays({}, 'site-1'), false);
  failing(env, /editor_days/);
  let gone;
  const said = await hushed(async () => { gone = await forgetEditorDays(env, 'site-2'); });
  assert.equal(gone, false);
  assert.equal(lines(said, 'editor_days_not_removed').length, 1);
});

// ─── The code itself ─────────────────────────────────────────────────────────

test('the two settings are asked of engage.js only, a day holds three columns, both removals forget, and the file is in the lists', () => {
  const days = read('worker/editor-days.js'), cloud = read('worker/cloud.js'), index = read('worker/index.js');
  for (const [name, src] of [['editor-days.js', days], ['cloud.js', cloud], ['index.js', index]]) assert.ok(!/env\??\.(EDITOR_DAYS|CAME_FROM_PAGES)\b/.test(src), `${name} asks engage.js`);
  // Every statement that writes a day names the site, the day and the moment, and nothing else.
  const inserts = [days, cloud, index].join('\n').match(/INTO editor_days[^']*/g) || [];
  assert.equal(inserts.length, 1);
  assert.match(inserts[0], /^INTO editor_days \(site_id, day, at\) SELECT id, \?, \? FROM sites WHERE lower\(repo\) = lower\(\?\)$/);
  // The account's two columns are written by one statement, which asks for both to be empty and the account to be new.
  const writes = cloud.match(/UPDATE accounts SET landing_page[^']*/g) || [];
  assert.deepEqual(writes, ['UPDATE accounts SET landing_page = ?, referrer = ? WHERE id = ? AND landing_page IS NULL AND referrer IS NULL AND created_at > ?']);
  assert.equal((cloud.match(/await forgetEditorDays\(env, site\.id\)/g) || []).length, 2, 'the owner\'s removal and the operator\'s');
  assert.equal((cloud.match(/await forgetFeatureUse\(env, site\.id\)/g) || []).length, 2, 'beside feature use, at the same two places');
  assert.match(read('cli/prepack.mjs'), /\['worker\/editor-days\.js', 'worker\/editor-days\.js'\]/);
  assert.match(read('cli/index.mjs'), /'editor-days\.js'/);
  // The guide on deleting says what the code does.
  assert.match(read('docs/deleting-data.md'), /`editor_days` \| After 400 days, and when the site is removed/);
  assert.equal(EDITOR_DAYS_KEEP, 400);
});
