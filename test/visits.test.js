/**
 * Visitor numbers (worker/visits.js, migration 0046, and countVisits in
 * src/kiln.js): what a page sends, what is counted and what is dropped, what
 * the owner is shown, and the switch. The real handlers run over SQLite and an
 * in-memory GitHub.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { withVisits, kilnConfigFile } from '../worker/prepare.js';
import { pageName, readVisit, dayIn, zoneOr, countVisit, visitsPage, forgetVisits, pruneVisits, forgetKnownSites, forgetConnections, visitsSentence, NAMES_A_DAY, VIEWS_A_DAY, VIEWS_A_MINUTE, OTHERS } from '../worker/visits.js';

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const NOW = Date.parse('2026-12-26T15:00:00Z');
const world = (site = {}, extra = {}) => {
  forgetKnownSites(); forgetConnections();
  const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token' }), { VISITS: 'on', ...extra });
  addSite(env, { visits_on: 5, visits_zone: 'America/New_York', ...site });
  return env;
};
const send = (env, body = {}, { origin = 'https://club.example', agent = PHONE, method = 'POST', ip = '203.0.113.7' } = {}) => worker.fetch(new Request('https://worker.example/visit', {
  method, headers: { ...(origin ? { Origin: origin } : {}), ...(agent ? { 'User-Agent': agent } : {}), 'CF-Connecting-IP': ip },
  ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify({ repo: 'ada/club', path: '/', first: true, from: '', phone: true, ...body }) } : {}),
}), env);
const rows = (env, table) => env.kiln_cloud.prepare(`SELECT * FROM ${table} ORDER BY 1, 2, 3, 4`).all().then(r => r.results.map(x => ({ ...x })));

test('a page has one name, however its address was written', () => {
  for (const [v, want] of [['/', '/'], ['/about', '/about'], ['/about.html', '/about'], ['/about/', '/about'], ['/about/index.html', '/about'], ['/index.html', '/'], ['/caf%C3%A9', '/café'],
    ['/a//b/', '/a/b'], ['/x?token=1#y', '/x'], ['/%E0%A4%A', '/%E0%A4%A'], ['/a\u202Egnp.exe', '/agnp.exe']]) assert.equal(pageName(v), want, v);
  // What could name a person, or open something of theirs, is not kept, only that there was such a page.
  for (const [v, want] of [['/unsubscribe/jane@example.com', '/unsubscribe/…'], ['/reset/9f86d081884c7d659a2feaa0c55ad015', '/reset/…'], ['/call/4045551234/now', '/call/…/now'], ['/s/123e4567-e89b-12d3-a456-426614174000', '/s/…'],
    ['/news/20261226', '/news/20261226'], ['/blog/how-to-bake-24-loaves-of-bread-in-2026', '/blog/how-to-bake-24-loaves-of-bread-in-2026'], ['/team/Alexandra-Constantinopoulos', '/team/Alexandra-Constantinopoulos']]) assert.equal(pageName(v), want, v);
  for (const v of ['about', '', null, 7, `/${'a'.repeat(700)}`]) assert.equal(pageName(v), null);
  assert.equal(pageName(`/${'é'.repeat(300)}`).length, 120);
});

test('a body is read as far as it is known, and nothing else in it is kept', () => {
  const read = (b) => readVisit(JSON.stringify({ repo: 'ada/club', path: '/menu', first: true, ...b }));
  assert.deepEqual(read({ from: 'www.Google.com', phone: true, email: 'x@example.com', id: 9 }), { repo: 'ada/club', page: '/menu', visit: true, from: 'google.com', on: 'phone' });
  assert.equal(read({ from: 'l.facebook.com' }).from, 'facebook.com');
  assert.equal(read({ from: 'google.com', tag: 'Christmas flyer' }).from, 'Christmas flyer', 'the name an owner gave a link goes first');
  for (const from of ['<b>x</b>', 'http://evil.example/x', 'a b', 'localhost', '10.0.0.1', 'x'.repeat(300)]) assert.equal(read({ from }).from, '', from);
  for (const tag of ['<script>', 'https://x.example', '=1+1', '', 'x'.repeat(80)]) assert.equal(read({ tag }).from, '', tag);
  for (const bad of ['', '[]', 'null', '{', '{"repo":"ada/club"}', '{"repo":"../x","path":"/"}', '{"repo":5,"path":"/"}']) assert.equal(readVisit(bad), null, bad);
});

test('visits, views, pages, where from and phones, in the site\'s own day', { skip: d1Skip }, async () => {
  const env = world();
  for (const b of [{ from: 'google.com' }, { path: '/menu.html', first: false }, { path: '/menu', phone: false }, { path: '/', from: 'google.com', phone: false }]) assert.equal((await send(env, b)).status, 204);
  const day = dayIn('America/New_York');
  assert.deepEqual(await rows(env, 'visit_days'), [{ site_id: 'site-1', day, visits: 3, views: 4 }]);
  const parts = (await rows(env, 'visit_parts')).map(r => `${r.kind} ${r.name || '-'} ${r.n}`);
  assert.deepEqual(parts.sort(), ['from - 1', 'from google.com 2', 'on computer 2', 'on phone 1', 'page / 2', 'page /menu 2']);
  assert.equal(dayIn('America/New_York', Date.parse('2026-12-27T03:00:00Z')), '2026-12-26', 'an evening in the site\'s own zone');
  const every = JSON.stringify([await rows(env, 'visit_days'), await rows(env, 'visit_parts'), [...env.KILN.store?.entries?.() || []].filter(([k]) => /visit/.test(k))]);
  assert.ok(!/203\.0\.113|iPhone|Mozilla/.test(every), 'no address and no browser is written anywhere');
});

test('a script that makes up visits is counted for no more than a minute of a busy household, and keeps nobody else out', { skip: d1Skip }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const env = world(), views = async () => (await rows(env, 'visit_days'))[0]?.views || 0;
  for (let i = 0; i < VIEWS_A_MINUTE + 25; i++) assert.equal((await send(env, { path: `/made-up-${i}` })).status, 204, 'and it is not told');
  assert.equal(await views(), VIEWS_A_MINUTE);
  await send(env, {}, { ip: '198.51.100.4' });
  assert.equal(await views(), VIEWS_A_MINUTE + 1, 'somebody else is counted');
  t.mock.timers.setTime(NOW + 60e3);
  await send(env, {});
  assert.equal(await views(), VIEWS_A_MINUTE + 2, 'and in the next minute so is the first');
});

test('what is not a visit to this site is dropped, with the same empty answer', { skip: d1Skip }, async () => {
  const env = world();
  const none = async (body, opts, why) => { const r = await send(env, body, opts); assert.equal(r.status, 204, why); assert.equal(await r.text(), ''); assert.equal((await rows(env, 'visit_days')).length, 0, why); };
  await none({}, { origin: 'https://other.example' }, 'another site says it is this one');
  await none({}, { origin: '' }, 'no origin');
  await none({}, { origin: 'null' }, 'an opaque origin');
  await none({ repo: 'bob/site' }, {}, 'a repository that is not here');
  await none({}, { agent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, 'a robot');
  await none({}, { agent: 'Mozilla/5.0 HeadlessChrome/140.0' }, 'a test browser');
  await none({}, { agent: '' }, 'no browser');
  await none('x'.repeat(5000), {}, 'too long');
  await none('{', {}, 'not JSON');
  await none({}, { method: 'GET' }, 'a look at the address');
  assert.equal((await send(env, {}, { origin: 'https://www.club.example' })).status, 204);
  assert.equal((await rows(env, 'visit_days'))[0].visits, 1, 'its www twin is the site');
});

test('nothing is counted while the owner has it off, the plan has ended, or the service has no visitor numbers', { skip: d1Skip }, async () => {
  for (const [site, extra] of [[{ visits_on: null }, {}], [{ status: 'canceled' }, {}], [{}, { VISITS: 'off' }]]) {
    const env = world(site, extra);
    assert.equal((await send(env)).status, 204);
    assert.equal((await rows(env, 'visit_days')).length, 0, JSON.stringify([site, extra]));
  }
  const env = world({}, { RL_ROOMY: { limit: async ({ key }) => { assert.ok(key.startsWith('visit:')); return { success: false }; } } });
  assert.equal((await send(env)).status, 204);
  assert.equal((await rows(env, 'visit_days')).length, 0, 'one address that opens too much');
});

test('a site whose settings file still has the old name of its repository is found', { skip: d1Skip }, async () => {
  const env = world({ repo: 'ada/club-new' });
  await env.KILN.put('rname:ada/club', JSON.stringify({ id: 77 })); await env.KILN.put('rid:77', JSON.stringify({ id: 77, name: 'ada/club-new' }));
  await send(env);
  assert.equal((await rows(env, 'visit_days')).length, 1);
});

test('a stranger cannot fill the tables: names beyond the day\'s number go under one, and a full day stops', { skip: d1Skip }, async () => {
  const env = world(), site = { id: 'site-1', zone: 'UTC' }, visit = (page) => ({ page, visit: true, from: '', on: 'phone' });
  for (let i = 0; i < NAMES_A_DAY.page + 20; i++) await countVisit(env, site, visit(`/p${i}`), NOW);
  await countVisit(env, site, visit('/p3'), NOW);
  const pages = (await rows(env, 'visit_parts')).filter(r => r.kind === 'page');
  assert.equal(pages.length, NAMES_A_DAY.page + 1);
  assert.equal(pages.find(r => r.name === OTHERS).n, 20);
  assert.equal(pages.find(r => r.name === '/p3').n, 2, 'a page that has its row goes on being counted');
  env.kiln_cloud.exec(`UPDATE visit_days SET views = ${VIEWS_A_DAY}`);
  assert.equal(await countVisit(env, site, visit('/p3'), NOW), false);
  assert.equal((await visitsPage(env, 'site-1', { days: 7, now: NOW })).full, true);
});

test('the owner sees every day of the time asked for, and the time before it only when there was one', { skip: d1Skip }, async () => {
  const env = world(), site = { id: 'site-1', zone: 'America/New_York' };
  for (const [ago, n] of [[0, 2], [1, 3], [8, 4], [13, 1]]) for (let i = 0; i < n; i++) await countVisit(env, site, { page: '/', visit: true, from: i ? 'google.com' : '', on: i ? 'phone' : 'computer' }, NOW - ago * 86400e3);
  const week = await visitsPage(env, 'site-1', { days: 7, now: NOW });
  assert.equal(week.series.length, 7);
  assert.deepEqual([week.series[0].day, week.series[6].day], ['2026-12-20', '2026-12-26']);
  assert.deepEqual([week.visits, week.views, week.before, week.on], [5, 5, 5, true]);
  assert.deepEqual(week.from, [{ name: 'google.com', n: 3 }, { name: '', n: 2 }]);
  assert.equal(week.phone, 0.6);
  const month = await visitsPage(env, 'site-1', { days: 30, now: NOW });
  assert.deepEqual([month.visits, month.before, month.since], [10, null, '2026-12-13']);
  assert.equal((await visitsPage(env, 'site-1', { days: 9999, now: NOW })).days, 30, 'only the ranges there are');
  assert.equal(await forgetVisits(env, 'site-1'), true);
  assert.equal((await visitsPage(env, 'site-1', { now: NOW })).visits, 0);
});

test('old days go once a day, with those of a site that is no longer here', { skip: d1Skip }, async () => {
  const env = world();
  const put = (id, at) => countVisit(env, { id, zone: 'UTC' }, { page: '/', visit: true, from: '', on: 'phone' }, at);
  await put('site-1', NOW); await put('site-1', NOW - 500 * 86400e3); await put('gone', NOW);
  assert.deepEqual(await pruneVisits(env, { now: NOW }), { ran: false });
  assert.deepEqual(await pruneVisits(env, { now: Date.parse('2026-12-26T08:02:00Z') }), { ran: true });
  assert.deepEqual((await rows(env, 'visit_days')).map(r => [r.site_id, r.day]), [['site-1', '2026-12-26']]);
  assert.ok((await rows(env, 'visit_parts')).every(r => r.site_id === 'site-1' && r.day === '2026-12-26'));
});

// ─── The switch ──────────────────────────────────────────────────────────────

const CONFIG = kilnConfigFile({ repo: 'ada/club', branch: 'main', worker: 'https://worker.example', siteName: 'Club' });
const on = (text) => vm.runInNewContext(`var window = {}; ${text}; window.KILN.visits`);

test('the line in the settings file: put in, turned round, and nothing else of the file changed', () => {
  const first = withVisits(CONFIG, true);
  assert.equal(first.state, 'done');
  assert.equal(on(first.text), true);
  assert.equal(first.text.replace('  visits: true,\n', ''), CONFIG);
  assert.equal(withVisits(first.text, true).state, 'same');
  const off = withVisits(first.text, false);
  assert.equal(on(off.text), false);
  assert.equal(withVisits(off.text, true).text, first.text);
  assert.equal(withVisits(CONFIG, false).state, 'same');
  const crlf = withVisits(CONFIG.replace(/\n/g, '\r\n'), true);
  assert.ok(crlf.text.includes('  visits: true,\r\n') && !/[^\r]\n/.test(crlf.text));
  for (const odd of ['', 'var x = 1;', 'window.KILN = { repo: "a/b", worker: "w" };', CONFIG.replace('worker:', "visits: isOn(),\n  worker:")]) assert.equal(withVisits(odd, true).state, 'unknown', odd);
  assert.equal(withVisits(CONFIG.replace('window.KILN = {', 'window.KILN = {\n  // visits: true here says nothing'), true).state, 'done');
  assert.equal(on(withVisits(CONFIG.replace('worker:', 'visits: false,\n  worker:'), true).text), true);
});

const RELEASE = 'https://raw.githubusercontent.com/kilncms/kiln/release';
const editor = (stamp) => `(function(){window.KILN_VERSION="${stamp}";})();\n`;
const released = { 'dist/VERSION': 'r2\n', 'dist/kiln.js': editor('r2'), 'dist/kiln-editor.js': '/* r2 */', 'dist/kiln-features.js': '/* f2 */' };
const siteFiles = (stamp) => ({ 'index.html': '<!doctype html><body><h1>Club</h1><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body>',
  'assets/kiln.js': editor(stamp), 'assets/kiln-editor.js': `/* ${stamp} */`, 'assets/kiln-features.js': `/* f${stamp} */`, 'assets/kiln-config.js': CONFIG });
const asOwner = (env, method, body, token = 'tok', q = '?site=site-1&days=30') => worker.fetch(new Request(`https://worker.example/cloud/sites/visits${method === 'GET' ? q : ''}`, {
  method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env);
const withSite = (files, fn, site = { visits_on: null, visits_zone: null }, extra = {}) => {
  const env = world(site, extra), gh = fakeGitHub({ repo: 'ada/club', files });
  return withFetch(async (url, init) => { if (url.startsWith(`${RELEASE}/`)) { const f = released[url.slice(RELEASE.length + 1)]; return f ? new Response(f) : undefined; } return gh.handler(url, init); }, () => fn(env, gh));
};

test('the owner switches it on: an older editor is brought up to date first, then the line goes in, and counting begins', { skip: d1Skip }, () => withSite(siteFiles('r1'), async (env, gh) => {
  assert.equal((await (await asOwner(env, 'GET')).json()).visits.on, false);
  await send(env); assert.equal((await rows(env, 'visit_days')).length, 0, 'off');
  const res = await asOwner(env, 'POST', { id: 'site-1', on: true, zone: 'Europe/Amsterdam' }), out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.equal(out.visits.on, true);
  assert.equal(out.visits.zone, 'Europe/Amsterdam');
  assert.ok(gh.read('assets/kiln.js').includes('r2'), 'an editor that can count');
  assert.equal(on(gh.read('assets/kiln-config.js')), true);
  await send(env); assert.equal((await (await asOwner(env, 'GET')).json()).visits.visits, 1);
  const off = await (await asOwner(env, 'POST', { id: 'site-1', on: false })).json();
  assert.equal(off.visits.on, false);
  assert.equal(off.visits.visits, 1, 'what was counted stays');
  assert.equal(on(gh.read('assets/kiln-config.js')), false);
  await send(env); assert.equal((await (await asOwner(env, 'GET')).json()).visits.visits, 1, 'and nothing more is counted');
  assert.equal((await (await asOwner(env, 'POST', { id: 'site-1', forget: true })).json()).visits.visits, 0);
}));

test('the switch says why it could not be used, and a site is not on when its file was not changed', { skip: d1Skip }, async () => {
  const { 'assets/kiln-config.js': gone, ...without } = siteFiles('r2');
  await withSite(without, async (env) => {
    const res = await asOwner(env, 'POST', { id: 'site-1', on: true });
    assert.ok(res.status >= 400);
    assert.match((await res.json()).error, /[Kk]iln/);
    assert.equal((await (await asOwner(env, 'GET')).json()).visits.on, false);
  });
  for (const code of ['no_settings', 'settings', 'protected', 'no_access', 'moved', 'github']) assert.ok(visitsSentence(code).length > 40);
});

test('only the owner of the site sees or switches anything, and only while the service has it', { skip: d1Skip }, () => withSite(siteFiles('r2'), async (env) => {
  assert.equal((await asOwner(env, 'GET', null, 'nobody')).status, 401);
  assert.equal((await asOwner(env, 'POST', { id: 'site-1', on: true }, 'nobody')).status, 401);
  assert.equal((await asOwner(env, 'GET', null, 'tok', '?site=site-9')).status, 404);
  assert.equal((await asOwner(env, 'POST', { id: 'site-1' })).status, 400);
  env.VISITS = 'off';
  assert.equal((await asOwner(env, 'GET')).status, 404);
}));

test('zones: only real ones', () => {
  assert.equal(zoneOr('Europe/Paris'), 'Europe/Paris');
  for (const z of ['Mars/Base', '', null, "x'; DROP", 5]) assert.equal(zoneOr(z), 'America/New_York');
});

// ─── The page's own script ───────────────────────────────────────────────────

const SHIM = readFileSync(new URL('../src/kiln.js', import.meta.url), 'utf8');
function open({ config = {}, at = '/menu.html', search = '', referrer = '', nav = 'navigate', store = {}, framed = false, robot = false, width = 390, host = 'club.example', protocol = 'https:' } = {}) {
  const sent = [], timers = [];
  const post = async (url, init) => { if (!url.endsWith('/visit')) return { ok: false, json: async () => ({}) }; assert.deepEqual([init.method, init.credentials, init.keepalive, init.headers], ['POST', 'omit', true, undefined]); sent.push({ url, ...JSON.parse(init.body) }); };
  const window = { KILN: { repo: 'ada/club', worker: 'https://worker.example/', visits: true, ...config }, innerWidth: width, performance: true, fetch: post, addEventListener() {} };
  window.self = window; window.top = framed ? {} : window;
  const location = { pathname: at, search, hash: '', origin: `${protocol}//${host}`, hostname: host, protocol, replace() {} };
  const part = () => ({ style: {}, querySelector: () => part(), querySelectorAll: () => [], appendChild() {}, addEventListener() {}, setAttribute() {} });
  const history = { replaceState() {}, pushState(a, b, url) { location.pathname = url; } };
  vm.runInNewContext(SHIM, {
    window, location, history, URL, screen: { width }, fetch: post, performance: { getEntriesByType: () => [{ type: nav }] }, setTimeout: (f) => { timers.push(f); },
    navigator: { webdriver: robot },
    document: { readyState: 'complete', currentScript: null, referrer, querySelector: () => null, addEventListener() {}, createElement: () => part(), head: { appendChild() {} }, body: { appendChild() {} } },
    localStorage: { getItem: (k) => store[k] ?? null, setItem() { throw new Error('nothing is kept in the browser'); }, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() { throw new Error('nothing is kept'); } },
  });
  return { sent, go: (to) => { history.pushState(null, '', to); timers.splice(0).forEach(f => f()); } };
}

test('a page tells of a visit once, and only what the count needs', () => {
  const { sent } = open({ referrer: 'https://www.google.com/search?q=secret' });
  assert.deepEqual(sent, [{ url: 'https://worker.example/visit', repo: 'ada/club', path: '/menu.html', first: true, from: 'www.google.com', tag: '', phone: true }]);
  assert.equal(open({ referrer: 'https://www.club.example/' }).sent[0].first, false, 'from the site itself: a view, and no visit');
  assert.equal(open({ search: '?utm_source=Christmas+flyer&gclid=abc' }).sent[0].tag, 'Christmas flyer');
  assert.ok(!JSON.stringify(open({ search: '?email=a@b.example&gclid=abc' }).sent).includes('b.example'));
  assert.equal(open({ width: 1280 }).sent[0].phone, false);
});

test('no page tells of anything when it should not', () => {
  for (const [why, how] of Object.entries({ 'not switched on': { config: { visits: undefined } }, 'something else written there': { config: { visits: 'yes' } }, 'loaded again': { nav: 'reload' }, 'gone back to': { nav: 'back_forward' },
    'inside another page': { framed: true }, 'a test program': { robot: true }, 'a file on a computer': { protocol: 'file:' }, 'the sign-in page': { at: '/kiln' },
    'the owner': { store: { kiln_admin: JSON.stringify({ session: 'x', exp: 99999999999999 }) } }, 'an editor': { store: { kiln_editor: JSON.stringify({ session: 'x', exp: 99999999999999 }) } } })) assert.deepEqual(open(how).sent, [], why);
});

test('an app that changes its page without a load: each page is a view of the one visit', () => {
  const app = open({ config: { adapter: 'react' }, at: '/', referrer: 'https://news.example/x' });
  app.go('/pricing'); app.go('/pricing'); app.go('/about');
  assert.deepEqual(app.sent.map(s => [s.path, s.first === true, s.from]), [['/', true, 'news.example'], ['/pricing', false, ''], ['/about', false, '']]);
  const plain = open(); plain.go('/x');
  assert.equal(plain.sent.length, 1, 'a page of plain files is left alone');
});
