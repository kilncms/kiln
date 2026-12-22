/**
 * A members area its owner makes from the dashboard (worker/members-area.js,
 * GET and POST /cloud/sites/members, POST /members/pass).
 *
 * The real routes run over an in-memory GitHub, an in-memory Cloudflare that
 * runs the uploaded gate where Cloudflare would, and a SQLite-backed D1. Every
 * privacy rule is asked the way a stranger, a member and an owner would ask
 * it: by opening addresses. Nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { fakeKV, withFetch, githubWrites, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';
import { byHand } from './new-page-sites.js';
import { membersArea, hasMembersArea, membersAreaIn, pastTheGate, leftOutRules, deploySite } from '../worker/hosting.js';
import { publishSite, publishOwed, sweepHosting, hostingRow, publicHosting } from '../worker/hosted.js';
import { areaPages, gateAnswers, areaSentence, SIGN_IN_SCRIPT, SIGN_IN_WAYS, SWAP_MS } from '../worker/members-area.js';
import { forgetHostSignals } from '../worker/host-signals.js';

const SERVICE = 'https://worker.example';
const REPO = 'ada/club', NAME = 'club-site1', AT = `https://${NAME}.kiln-sites.workers.dev`;
const KILN = '<script src="/assets/kiln-config.js"></script>\n<script src="/assets/kiln.js" defer></script>\n';
const site = () => Object.fromEntries(Object.entries({ ...byHand(), '404.html': 'Not here', 'assets/kiln-config.js': `window.KILN = { repo: '${REPO}', worker: '${SERVICE}' };` })
  .map(([p, t]) => [p, /\.html$/.test(p) ? t.replace('</body>', `${KILN}</body>`) : t]));
const OWNER = 'f'.repeat(64), EDITOR = 'e'.repeat(64);
const ADA = { email: 'member@example.com', name: 'Mo', role: 'member', days: 30 };

/** A hosted site, up, whose repository is private. `gateless`: the hosting serves every file and never runs the gate. */
async function world({ files = site(), settings = {}, meta = { private: true }, up = true, people = [ADA], row = {} } = {}) {
  forgetHostSignals();
  const gh = fakeGitHub({ repo: REPO, files }), cf = fakeCloudflare(), notes = [], seen = [];
  Object.assign(gh.meta, meta);
  const env = cloudEnv(fakeKV({ [`itok:${REPO}`]: 'inst-token', [`people:${REPO}`]: people }), {
    HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites', HOSTING_MEMBER_KEY: 'a-key', HOSTING_SERVICE_URL: SERVICE, MEMBERS_AREA: 'on',
    NOTIFY: { send: async (m) => { notes.push(m.raw); } }, NOTIFY_TO: 'ops@example.com', ...settings,
  });
  addSite(env, { id: 'site1', repo: REPO, origin: AT, plan: 'managed', status: 'trialing', ...row });
  env.kiln_cloud.exec("UPDATE sites SET firstpass_at = 1 WHERE id = 'site1'");
  const w = { gh, cf, env, notes, seen, gateless: false, people: () => JSON.parse(env.KILN.map.get(`people:${REPO}`)) };
  const visit = (req) => {
    if (w.gateless) { const f = cf.serve(NAME, new URL(req.url).pathname.replace(/\/$/, '/index.html')); return f ? new Response(f.bytes) : new Response('', { status: 404 }); }
    return cf.visit(NAME, req);
  };
  w.handler = async (url, init = {}) => {
    if (url.startsWith(`${AT}/`)) { seen.push(url.slice(AT.length)); return visit(new Request(url, { method: init.method || 'GET', headers: init.headers })); }
    if (url.startsWith(`${SERVICE}/`)) return w.down ? jsonRes({}, 503) : worker.fetch(new Request(url, { method: init.method, headers: init.headers, body: init.body }), env);
    return (await cf.handler(url, init)) || gh.handler(url, init);
  };
  w.go = (fn) => withFetch(w.handler, fn);
  /** What a visitor with these cookies gets. */
  w.open = (path, { cookies = '', method = 'GET', body, headers = {} } = {}) => w.go(() => visit(new Request(AT + path, { method, headers: { ...headers, ...(cookies ? { Cookie: cookies } : {}) }, body })));
  if (up) await w.go(() => publishSite(env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  return w;
}
const ask = (w, method, path, body, token = 'tok') => w.go(async () => {
  const res = await worker.fetch(new Request(SERVICE + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), w.env);
  return { status: res.status, json: await res.json().catch(() => null) };
});
const look = (w) => ask(w, 'GET', '/cloud/sites/members?site=site1');
const press = (w, said = {}) => ask(w, 'POST', '/cloud/sites/members', { id: 'site1', action: 'on', alone: true, ...said });
const off = (w, pages) => ask(w, 'POST', '/cloud/sites/members', { id: 'site1', action: 'off', pages });
/** The half minute after a copy, in which Cloudflare may still answer from the one before, has gone by. */
const swapped = (w, ms = SWAP_MS) => w.env.kiln_cloud.exec("UPDATE gates SET until = until - ? WHERE key LIKE 'memswap:%'", ms);
const cookiesOf = (res) => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
/** A member (or whoever `code` is for) with this site's cookies. */
const redeem = async (w, code) => cookiesOf(await w.open('/api/member-redeem-google', { method: 'POST', body: JSON.stringify({ code }), headers: { 'Content-Type': 'application/json' } }));
const asMember = (w, email = ADA.email) => { const code = '1'.repeat(32); w.env.KILN.map.set(`gcode:${code}`, JSON.stringify({ name: 'Mo', days: 30, repo: REPO, origin: AT, email })); return redeem(w, code); };
/** The site's own "checked just now" cookie taken away, so the gate asks the service again. */
const unchecked = (cookies) => cookies.split('; ').filter(c => !c.startsWith('kiln_member_ok=')).join('; ');
/** Every way of writing an address inside the area. */
const SPELLINGS = (page) => [`/members/${page}`, `/members/${page}.html`, `/%6Dembers/${page}`, `/members%2F${page}`, `//members/${page}`, `//%6dembers//${page}.html`, `/MEMBERS/${page}`, `/Members/${page}.html`, `/%4Dembers/${page}`, `/members/${page}.`, `/members/${page}/`, `/members//${page}`, `/members/./${page}`, `/x/../members/${page}`, `/members/${page}?a=1`, `/members/%2e%2e/members/${page}`];

const secret = 'THE SECRET WORDS';

// ─── The one rule for what a members area is ─────────────────────────────────

test('membersArea: one function says whether a site has members pages, from a repository\'s listing or from the published files', () => {
  const of = (...paths) => { const { state, private: p } = membersArea(paths.map(path => ({ path, type: 'blob' }))); return [state, p]; };
  assert.deepEqual(of('index.html', 'members.html', 'blog/members/x.html', 'membership/a.html'), ['none', false]);
  assert.deepEqual(of('members/index.html', 'members-login.html'), ['on', true]);
  assert.deepEqual(of('/members/index.html', '/members-login.html'), ['on', true], 'the published files, whose paths begin with a slash');
  assert.deepEqual(of('members/index.html', 'members-login.html', 'members/.closed'), ['closed', true], 'closed pages are private still, so a move to another host is refused as for any');
  assert.deepEqual(of('members/index.html'), ['no_sign_in', true], 'the gate stands, and nobody can sign in');
  assert.deepEqual(of('Members/index.html', 'members-login.html'), ['folder', false], 'the gate does not stand in front of a folder spelled another way, so it is never called an area');
  assert.deepEqual(of('members/.closed'), ['none', false], 'a mark with no pages beside it');
  assert.equal(hasMembersArea([{ path: '/members/a.pdf' }]), true);
  assert.deepEqual(membersArea([{ path: 'members', type: 'tree' }]).state, 'none');
});

test('pastTheGate: a rule that would hand a members page out at another address is not sent along; every other rule is', () => {
  const kept = ['# old addresses', '/old /new 301', '/club /members/ 302', '/app/* /app.html 200', '/shop https://shop.example/x 200', '/blog/* /news/:splat 200', '/p/:year/:slug /posts/:year/:slug 200', '/a* /b/:splat 301', '/q/* /find?q=:splat 200', ''];
  const not = ['/open /members/index.html 200', '/open2 /%6Dembers/plans 200', '/open3 /Members/plans 200!', '/x/* /:splat 200', '/y /a/../members/plans 200', '/z //members/plans 200',
    // What the address fills in is a piece of a word: /old../members/plans would be answered with /new/../members/plans.
    '/old* /new/:splat 200', '/blog* /news:splat 200', '/b/:year-:month/:slug /posts/:year/:month/:slug 200', '/s/* //new/:splat 200', '/t/* /%2e%2e/:splat?% 200', '/u /%6Dembers/plans?% 200'];
  assert.equal(pastTheGate([...kept, ...not].join('\n')), kept.join('\n'));
  assert.equal(pastTheGate(not.join('\n'), false), not.join('\n'), 'a site with no members pages is as it was');
  assert.equal(pastTheGate(null), null);
  assert.deepEqual(leftOutRules([...kept, ...not].join('\r\n')), not, 'the owner can be told which');
  assert.deepEqual([leftOutRules(not.join('\n'), false), leftOutRules(null)], [[], []]);
});

test('a line of _redirects left out because of the members pages is told on the site\'s page, with the line itself, until it is gone', { skip: d1Skip }, async () => {
  // Where the service offers no members area too: the pages were put there by hand.
  const w = await world({ settings: { MEMBERS_AREA: 'off' }, files: { ...site(), 'members-login.html': 'x', 'members/index.html': secret, '_redirects': '/old /new 301\n/blog/* /:splat 200\n' } });
  const shown = async () => (await ask(w, 'GET', '/cloud/me')).json.sites[0].hosting.left_out;
  assert.deepEqual(await shown(), [{ what: 'members', sentence: "We left one line of the site's _redirects file out, because it could show a members page to somebody who is not signed in.", lines: [{ line: '/blog/* /:splat 200' }], more: 0 }]);
  assert.equal(w.cf.scripts.get(NAME).config._redirects.trim(), '/old /new 301');
  w.gh.commit({ '_redirects': '/old /new 301\n' });
  await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  assert.equal(await shown(), undefined);
  // A database migration 0044 has not reached: the site goes up as before, and nobody is told of the line.
  w.env.kiln_cloud.exec('ALTER TABLE hosting DROP COLUMN rules_out');
  w.gh.commit({ '_redirects': '/blog/* /:splat 200\n', 'new.html': 'new' });
  const out = await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  assert.deepEqual([out.state, out.error ?? null, await shown()], ['live', null, undefined]);
  assert.equal(w.cf.serve(NAME, '/new.html') !== null, true);
  assert.equal('left_out' in publicHosting({ state: 'ended', reason: 'plan_ended', url: AT, rules_out: JSON.stringify({ members: { n: 1, lines: [{ line: '/a /members/a 200' }] } }) }, { repo: REPO }), false);
});

test('files and lines our hosting does not take are told on the site\'s page: of each kind the first five with the reason, and how many more', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), '100% true.pdf': 'x', _redirects: Array.from({ length: 7 }, (_, i) => `/a${i} /b 200!`).join('\n'), _headers: '/*\n  X-A 1\n  X-B: 2' } });
  const h = (await ask(w, 'GET', '/cloud/me')).json.sites[0].hosting;
  assert.equal(h.state, 'live');
  assert.deepEqual(h.left_out.map(l => [l.what, l.lines.length, l.more]), [['redirects', 5, 2], ['headers', 1, 0], ['files', 1, 0]]);
  assert.match(h.left_out[0].sentence, /^We left 7 lines of the site's _redirects file out/);
  assert.deepEqual(h.left_out[0].lines[0], { line: '/a0 /b 200!', why: 'The status has to be 200, 301, 302, 303, 307 or 308.' });
  assert.deepEqual([h.left_out[2].lines[0].line, /Rename it/.test(h.left_out[2].lines[0].why)], ['100% true.pdf', true]);
});

// ─── Switched off ────────────────────────────────────────────────────────────

test('with the switch off there is no such route and the dashboard is told nothing, and members pages are guarded all the same', { skip: d1Skip }, async () => {
  for (const settings of [{ MEMBERS_AREA: 'off' }, { MEMBERS_AREA: '' }, { HOSTING_MEMBER_KEY: '' }]) {
    const w = await world({ settings });
    assert.equal((await look(w)).status, 404);
    assert.equal((await press(w)).status, 404);
    assert.equal('members_area' in (await ask(w, 'GET', '/cloud/me')).json, false);
  }
  const w = await world({ settings: { MEMBERS_AREA: 'off' }, files: { ...site(), 'members-login.html': 'sign in', 'members/index.html': secret } });
  assert.equal((await w.open('/members/')).status, 302);
  assert.equal((await ask(await world(), 'GET', '/cloud/me')).json.members_area, true);
});

// ─── Made ────────────────────────────────────────────────────────────────────

test('one press makes the area: two pages in the site\'s own look in one commit, private at once, and the owner is told where it is', { skip: d1Skip }, async () => {
  const w = await world();
  const before = (await look(w)).json.area;
  assert.deepEqual([before.state, before.refused, before.alone, before.hosts], ['none', null, true, []]);
  const at = w.gh.head();
  const res = await press(w);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const { area } = res.json;
  assert.deepEqual([area.state, area.pages, area.address, area.guarded], ['on', 1, `${AT}/members/`, true]);
  const commit = w.gh.commits.get(w.gh.head());
  assert.deepEqual(commit.parents, [at], 'one commit');
  assert.match(commit.message, /^Members area made \(via Kiln\)/);
  const first = w.gh.read('members/index.html'), door = w.gh.read('members-login.html');
  for (const html of [first, door]) { assert.match(html, /<h1[^>]*>Members<\/h1>/); assert.match(html, /kiln-config\.js/); assert.match(html, /kiln\.js/); assert.match(html, /class="topnav"/, 'it has the site\'s own top'); }
  assert.match(first, /<p[^>]*><br><\/p>/); assert.doesNotMatch(first, /Start writing here/, 'no words of ours on a page that is public to its members');
  assert.ok(door.includes(SIGN_IN_WAYS) && door.includes(SIGN_IN_SCRIPT));
  assert.doesNotMatch(door, /data-cms-repeat="post_list/, 'the buttons are not words to edit');
  assert.equal((await w.open('/members/')).headers.get('Location'), `${AT}/members-login.html?to=%2Fmembers%2F`);
  assert.equal((await w.open('/members-login.html')).status, 200);
  assert.match(w.notes.join('\n'), /members area on for ada\/club/);
  // Pressed again: it is there, and nothing is written.
  const now = w.gh.head();
  assert.equal((await press(w)).json.area.state, 'on');
  assert.equal(w.gh.head(), now);
});

test('the pages go up only together with the gate: at no moment of making the area does a stranger get one', { skip: d1Skip }, async () => {
  const w = await world();
  const seen = [];
  const inner = w.handler;
  w.handler = async (url, init) => {
    const out = await inner(url, init);
    // After every single call the service makes, a stranger tries the door.
    if (!url.startsWith(AT) && !url.startsWith(SERVICE)) for (const p of ['/members/', '/members/index.html', '/%6dembers/index.html']) { const r = await w.cf.visit(NAME, new Request(AT + p)); seen.push(r.status); assert.ok(r.status === 404 || r.status === 302 || r.status === 308, `${url} → ${p} answered ${r.status}`); }
    return out;
  };
  assert.equal((await press(w)).status, 200);
  assert.ok(seen.includes(404) && seen.includes(302));
  assert.equal(w.cf.scripts.get(NAME).config.run_worker_first.length, 3);
});

test('who gets in: not a stranger, not somebody signed in who is not on the list, a member yes, and a member taken off the list no more', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), 'members-login.html': 'x', 'members/plans.html': `<h1>${secret}</h1>`, 'members/files/plan.pdf': secret } });
  for (const p of ['/members/plans', '/members/files/plan.pdf']) {
    const no = await w.open(p);
    assert.equal(no.status, 302); assert.match(no.headers.get('Location'), /\/members-login\.html\?to=/); assert.match(no.headers.get('Cache-Control'), /no-store/);
  }
  const mo = await asMember(w);
  const yes = await w.open('/members/plans', { cookies: mo });
  assert.equal(yes.status, 200); assert.ok((await yes.text()).includes(secret)); assert.equal(yes.headers.get('Cache-Control'), 'private, no-store');
  // Signed in with an address nobody put on the list: the service would not have made the code, and were there one, the list decides.
  const other = await asMember(w, 'stranger@example.com');
  assert.equal((await w.open('/members/plans', { cookies: unchecked(other) })).status, 302);
  assert.equal((await ask(w, 'POST', '/cloud/sites/people/remove', { id: 'site1', email: ADA.email })).status, 200);
  assert.equal((await w.open('/members/plans', { cookies: unchecked(mo) })).status, 302, 'taken off the list');
});

test('every other way of writing the address: a stranger never gets the page, and is sent on or told "not found"', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), 'members-login.html': 'x', 'members/plans.html': `<h1>${secret}</h1>` } });
  for (const p of SPELLINGS('plans')) {
    let url = new URL(AT + p), res;
    for (let hop = 0; hop < 5; hop++) {
      res = await w.open(url.pathname + url.search);
      assert.equal((await res.clone().text()).includes(secret), false, `${p} at ${url.pathname} handed the page out`);
      if (res.status < 300 || res.status > 399) break;
      url = new URL(res.headers.get('Location'), url);
      if (url.pathname === '/members-login.html') break;
    }
    assert.ok(url.pathname === '/members-login.html' || res.status === 404 || res.status === 400, `${p} ended at ${url.pathname} with ${res.status}`);
  }
});

test('the gate failing: a service that cannot be asked, or that has no key, never opens the pages', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), 'members-login.html': 'x', 'members/plans.html': secret } });
  const mo = await asMember(w);
  w.down = true;
  const shut = await w.open('/members/plans', { cookies: unchecked(mo) });
  assert.equal(shut.status, 503); assert.equal((await shut.text()).includes(secret), false);
  w.down = false;
  delete w.env.HOSTING_MEMBER_KEY;
  await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  assert.equal((await w.open('/members/plans', { cookies: mo })).status, 404, 'left out of what is published');
  assert.equal(Object.keys(w.cf.scripts.get(NAME).manifest).some(p => p.startsWith('/members/')), false);
});

test('should the hosting hand the new page out all the same, the area is closed at once, its pages leave the site, and both the owner and we are told', { skip: d1Skip }, async () => {
  const w = await world();
  w.gateless = true;
  const res = await press(w);
  assert.equal(res.status, 409); assert.equal(res.json.code, 'not_private'); assert.equal(res.json.error, areaSentence('not_private'));
  assert.ok(w.gh.read('members/.closed'));
  assert.equal((await w.open('/members/')).status, 404);
  assert.match(w.notes.join('\n'), /was not private/);
});

test('what is refused changes nothing: a folder of that name, a public repository, GitHub Pages, no word about other hosts, a site not up, one Astro builds, a page at the sign-in address', { skip: d1Skip }, async () => {
  const astro = { 'package.json': '{"dependencies":{"astro":"5"}}', 'astro.config.mjs': 'export default {}', 'package-lock.json': '{}', 'src/pages/index.astro': '---\n---', 'index.html': '<h1>x</h1>' };
  for (const [code, opts, said] of [
    ['folder', { files: { ...site(), 'Members/list.html': 'our members' } }],
    ['public_repo', { meta: { private: false } }], ['public_repo', { meta: {} }],
    ['github_pages', { meta: { private: true, has_pages: true } }],
    ['other_host', {}, { alone: undefined }], ['other_host', {}, { alone: 'yes' }],
    ['not_up', { up: false }], ['built', { files: astro, up: false }],
    ['signin_taken', { files: { ...site(), 'members-login.html': '<h1>Our own page</h1>' } }],
  ]) {
    const w = await world(opts), at = w.gh.head();
    const res = await press(w, said);
    assert.equal(res.status, 409, code); assert.equal(res.json.code, code); assert.ok(res.json.error.length > 20);
    assert.equal(w.gh.head(), at, `${code}: nothing was written`);
    if (code !== 'other_host') assert.equal((await look(w)).json.area.refused.code, code);
  }
  assert.match(areaSentence('folder', { folder: 'Members', files: 1 }), /folder named Members, with one file in it, and we leave it as it is/);
});

test('another host seen publishing the repository is named, so the owner knows what to switch off', { skip: d1Skip }, async () => {
  const w = await world(), inner = w.handler;
  w.handler = (url, init) => {
    const u = new URL(url);
    if (u.hostname === 'api.github.com' && u.pathname.endsWith('/commits')) return jsonRes([{ sha: w.gh.head() }]);
    if (u.pathname.endsWith('/deployments')) return jsonRes([{ id: 1, sha: w.gh.head(), environment: 'Production', creator: { login: 'netlify[bot]' }, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }]);
    return inner(url, init);
  };
  assert.deepEqual((await look(w)).json.area.hosts, ['Netlify']);
});

test('only the account the site belongs to, on the hosting plan; a site whose plan ended can still be closed', { skip: d1Skip }, async () => {
  const w = await world();
  assert.equal((await ask(w, 'GET', '/cloud/sites/members?site=site1', null, 'nobody')).status, 401);
  assert.equal((await ask(w, 'POST', '/cloud/sites/members', { id: 'other', action: 'on' })).status, 404);
  assert.equal((await ask(w, 'POST', '/cloud/sites/members', { id: 'site1', action: 'sideways' })).status, 404);
  assert.equal((await press(await world({ row: { plan: 'cloud' } }))).json.code, 'not_hosted');
  assert.equal((await press(w)).status, 200);
  w.env.kiln_cloud.exec("UPDATE sites SET status = 'canceled' WHERE id = 'site1'");
  assert.equal((await press(w)).status, 403);
  assert.equal((await off(w, 'keep')).status, 200);
});

// ─── Switched off again ──────────────────────────────────────────────────────

test('switched off with the pages kept: they stay in the files, nobody can open them, a member neither, and switching on brings them back as they were', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), 'members-login.html': 'a page with /api/member-redeem-google', 'members/index.html': 'first', 'members/plans.html': secret, '_redirects': '/peek /members/plans.html 200\n' } });
  const mo = await asMember(w);
  assert.equal((await off(w)).json.code, 'choose', 'what happens to the pages is never guessed');
  const res = await off(w, 'keep');
  assert.equal(res.status, 200); assert.deepEqual([res.json.area.state, res.json.area.pages], ['closed', 2]);
  assert.equal(w.gh.read('members/plans.html'), secret);
  for (const cookies of ['', mo]) for (const p of ['/members/', ...SPELLINGS('plans'), '/members-login.html']) {
    const r = await w.open(p, { cookies });
    assert.notEqual(r.status, 200, p); assert.equal((await r.text()).includes(secret), false, p);
  }
  assert.doesNotMatch(w.cf.scripts.get(NAME).config._redirects || '', /members/);
  assert.equal(await w.go(() => membersAreaIn({ token: 'inst-token', repo: REPO })), 'yes', 'a move to a host of their own is refused for closed pages too');
  // A new copy for any other reason leaves them out as well, and so does a preview.
  const again = await w.go(() => deploySite(w.env, { token: 'inst-token', repo: REPO, name: NAME, siteId: 'site1' }));
  assert.equal(again.members, 'closed');
  swapped(w);
  const back = await press(w);
  assert.equal(back.json.area.state, 'on'); assert.equal(w.gh.read('members/plans.html'), secret); assert.equal(w.gh.read('members/index.html'), 'first');
  assert.equal(w.gh.read('members/.closed'), null);
  assert.equal((await w.open('/members/plans')).status, 302);
  assert.equal((await w.open('/members/plans', { cookies: mo })).status, 200);
});

test('switched off with the pages deleted: they and the sign-in page leave the files, closed ones too, and nothing else does', { skip: d1Skip }, async () => {
  for (const first of [null, 'keep']) {
    const w = await world(), before = w.gh.paths();
    await press(w);
    if (first) await off(w, first);
    const res = await off(w, 'delete');
    assert.equal(res.status, 200); assert.equal(res.json.area.state, 'none');
    assert.deepEqual(w.gh.paths(), before);
    assert.equal((await w.open('/members/')).status, 404);
    assert.equal((await off(w, 'delete')).json.code, 'not_there');
  }
});

// ─── Closed is said when it is so ────────────────────────────────────────────

const area2 = { 'members-login.html': 'x', 'members/index.html': 'first', 'members/plans.html': secret };
/** Cloudflare takes no upload while `w.refuse` is true. */
const refusing = (w) => { const inner = w.handler; w.handler = async (url, init = {}) => (w.refuse && /api\.cloudflare\.com/.test(url) && (init.method || 'GET') !== 'GET' ? jsonRes({ success: false, errors: [{ code: 10000, message: 'down' }] }, 500) : inner(url, init)); w.refuse = true; return w; };
const fiveMinutes = (w, { hasAccess = () => true, closed } = {}) => w.go(() => sweepHosting(w.env, { installationToken: async () => 'inst-token', hasAccess, closed }));
const owedNow = (w) => w.env.KILN.map.get('memclose:site1');

test('switched off while the copy without the pages does not go up: "closing" and not "closed", to the owner and to us, until the five-minute run has put it up', { skip: d1Skip }, async () => {
  for (const pages of ['keep', 'delete']) for (const ended of [false, true]) {
    const w = refusing(await world({ files: { ...site(), ...area2 } })), mo = await asMember(w);
    const res = await off(w, pages);
    assert.equal(res.status, 200);
    assert.deepEqual([res.json.area.state, res.json.area.closing], [pages === 'keep' ? 'closed' : 'none', 'guarded']);
    assert.equal((await w.open('/members/plans', { cookies: mo })).status, 200, 'and so it is: a member still gets the page');
    assert.match(w.notes.join('\n'), /switched off for ada\/club, and not (closed|deleted) yet/);
    assert.match(w.notes.join('\n'), /is not up yet/);
    assert.equal((await look(w)).json.area.closing, 'guarded', 'said again at every look');
    assert.equal((await press(w)).json.code, 'still_closing');
    // The plan has ended meanwhile: closing is not put off for money.
    if (ended) w.env.kiln_cloud.exec("UPDATE sites SET status = 'canceled' WHERE id = 'site1'");
    const told = [], run = () => fiveMinutes(w, { hasAccess: () => !ended, closed: (s) => told.push(s.repo) });
    await run();
    assert.ok(owedNow(w), 'still refused, still owed'); assert.deepEqual(told, []);
    w.refuse = false;
    await run();
    assert.deepEqual([(await w.open('/members/plans', { cookies: mo })).status, owedNow(w), told], [404, undefined, [REPO]], `${pages}, plan ended: ${ended}`);
    assert.equal((await look(w)).json.area.closing, 'guarded', 'up, and for half a minute more an address may still answer from the copy before');
    swapped(w);
    const area = (await look(w)).json.area;
    assert.equal('closing' in area, false); assert.equal(area.state, pages === 'keep' ? 'closed' : 'none');
    // Nothing is owed any more, so a site whose plan has ended is left alone again.
    const at = (await hostingRow(w.env, 'site1')).deployed_at;
    await run();
    assert.equal((await hostingRow(w.env, 'site1')).deployed_at, at);
  }
});

test('closing while another copy of the site is running is owed too, and an area whose copy went up at once owes nothing', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } });
  w.env.kiln_cloud.exec("INSERT INTO gates (key, n, until) VALUES ('hostcopy:site1', 1, ?)", Date.now() + 60000);
  assert.equal((await off(w, 'keep')).json.area.closing, 'guarded');
  w.env.kiln_cloud.exec("DELETE FROM gates WHERE key = 'hostcopy:site1'");
  await fiveMinutes(w);
  swapped(w);
  assert.equal('closing' in (await look(w)).json.area, false);
  const v = await world({ files: { ...site(), ...area2 } });
  await off(v, 'keep');
  assert.equal(owedNow(v), undefined);
  swapped(v);
  assert.equal('closing' in (await look(v)).json.area, false);
  assert.match(v.notes.join('\n'), /members area closed for ada\/club/);
});

test('found open, and the closing copy does not go up, or its commit cannot be made: nobody is told it is closed, and the run closes it', { skip: d1Skip }, async () => {
  for (const what of ['copy', 'commit']) {
    const w = await world();
    w.gateless = true;
    const inner = w.handler;
    let puts = 0;
    w.handler = async (url, init = {}) => {
      if (w.fixed) return inner(url, init);
      if (what === 'copy' && /api\.cloudflare\.com/.test(url) && init.method === 'PUT' && ++puts >= 2) return jsonRes({ success: false, errors: [{ code: 10000, message: 'down' }] }, 500);
      if (what === 'commit' && w.gh.read('members/index.html') && /git\/trees$/.test(url)) return jsonRes({ message: 'down' }, 502);
      return inner(url, init);
    };
    const res = await press(w);
    assert.equal(res.status, 409); assert.equal(res.json.code, 'still_open'); assert.equal(res.json.error, areaSentence('still_open')); assert.doesNotMatch(res.json.error, /closed|Nobody/);
    assert.equal(res.json.area.closing, 'open', what);
    assert.match(w.notes.join('\n'), /was not private and is NOT CLOSED YET/); assert.doesNotMatch(w.notes.join('\n'), /It was closed again/);
    assert.doesNotMatch(w.notes.join('\n').replace(/=\r?\n/g, ''), /lets nobody in/, 'the pages were handed out without asking the gate, so a shut gate is no comfort');
    assert.equal((await w.open('/members/')).status, 200, 'and that is how it is');
    assert.equal((await look(w)).json.area.closing, 'open');
    w.fixed = true;
    w.env.kiln_cloud.exec("UPDATE sites SET status = 'canceled' WHERE id = 'site1'");
    const told = [];
    await fiveMinutes(w, { hasAccess: () => false, closed: (s) => told.push(s.repo) });
    assert.equal((await w.open('/members/')).status, 404); assert.deepEqual([told, owedNow(w)], [[REPO], undefined]);
    assert.ok(w.gh.read('members/.closed'));
    swapped(w);
    const area = (await look(w)).json.area;
    assert.deepEqual([area.state, 'closing' in area], ['closed', false]);
  }
});

test('"Closed" is said only when the copy has had half a minute to be everywhere, and then after several looks in a row', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } });
  assert.equal((await off(w, 'keep')).json.area.closing, 'guarded', 'the copy is up, and an address may still answer from the one before');
  assert.equal((await press(w)).json.code, 'still_closing');
  // As it was seen: "not found" and the sign-in page by turns, seconds after each other.
  const inner = w.handler; let n = 0;
  w.handler = (url, init) => (url === `${AT}/members/` && ++n % 3 === 0 ? new Response(null, { status: 302, headers: { Location: '/members-login.html?to=%2Fmembers%2F' } }) : inner(url, init));
  swapped(w);
  assert.equal((await look(w)).json.area.closing, 'guarded', 'the third look in a row was let on to the sign-in page');
  assert.equal(n, 3);
  w.handler = inner;
  assert.equal('closing' in (await look(w)).json.area, false);
  // Long after, one look is enough, and a copy made for another reason does not bring "closing" back.
  swapped(w, 10 * 60 * 1000);
  await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  const before = w.seen.length;
  assert.equal('closing' in (await look(w)).json.area, false); assert.equal(w.seen.length - before, 1);
});

test('the last resort: whatever holds the copy, the gate lets nobody in from then on, the owner is told what stands in the way, and the copy follows', { skip: d1Skip }, async () => {
  // Cloudflare refuses every copy for a reason nobody foresaw; the site has no home page any more; GitHub hands a file out no more.
  const held = {
    refused: (w) => w.cf.alsoRefuse({ deploy: 'Something new.' }),
    no_home: (w) => w.gh.commit({ 'index.html': null }),
    github: (w) => { const inner = w.handler; w.handler = async (url, init = {}) => (!w.free && /git\/blobs\//.test(url) && (init.method || 'GET') === 'GET' ? jsonRes({}, 502) : inner(url, init)); w.gh.commit({ 'new.html': 'new' }); },
  };
  for (const [what, hold] of Object.entries(held)) for (const pages of ['keep', 'delete']) {
    const w = await world({ files: { ...site(), ...area2 } }), mo = await asMember(w), named = `${what}, ${pages}`;
    assert.equal((await w.open('/members/plans', { cookies: mo })).status, 200);
    hold(w);
    const res = await off(w, pages);
    assert.equal(res.status, 200, named);
    for (const cookies of ['', mo]) for (const p of ['/members/', ...SPELLINGS('plans')]) {
      const r = await w.open(p, { cookies });
      assert.notEqual(r.status, 200, `${named} ${p}`); assert.equal((await r.text()).includes(secret), false, p);
    }
    assert.equal(await redeem(w, '1'.repeat(32)), '', 'and nobody can sign in anew');
    assert.equal((await w.open('/')).status, 200, 'the rest of the site is as it was');
    assert.equal(res.json.area.closing, 'guarded'); assert.ok(res.json.area.stuck?.length > 40, named);
    assert.match(w.notes.join('\n'), /not up yet\. Until it is, the gate of the pages lets nobody in/, named);
    swapped(w);
    const area = (await look(w)).json.area;
    assert.deepEqual([area.state, 'closing' in area, 'stuck' in area], [pages === 'keep' ? 'closed' : 'none', false, false], named);
    assert.ok(owedNow(w), 'the copy without the pages is still owed');
    const told = [];
    await fiveMinutes(w, { closed: (s) => told.push(s.repo) });
    assert.deepEqual(told, [], named); assert.equal((await w.open('/members/plans', { cookies: mo })).status, 503);
    // What stood in the way is gone: the copy goes up, and with it the gate and the files.
    w.free = true; w.cf.alsoRefuse(null); if (what === 'no_home') w.gh.commit({ 'index.html': '<h1>Home</h1>' });
    await fiveMinutes(w, { closed: (s) => told.push(s.repo) });
    assert.deepEqual([told, owedNow(w), (await w.open('/members/plans', { cookies: mo })).status], [[REPO], undefined, 404], named);
  }
});

test('a copy that was running brings the gate back with its secret: the five-minute run shuts it again', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } }), mo = await asMember(w);
  w.cf.alsoRefuse({ deploy: 'Something new.' });
  await off(w, 'keep');
  // The copy that was under way when the area was closed ends after it: the pages, with their gate.
  const at = w.gh.head(); w.cf.alsoRefuse(null);
  const older = [...w.gh.commits.keys()].find(sha => sha !== at);
  await w.go(() => deploySite(w.env, { token: 'inst-token', repo: REPO, name: NAME, siteId: 'site1', commit: older }));
  assert.equal((await w.open('/members/plans', { cookies: mo })).status, 200);
  swapped(w);
  assert.equal((await look(w)).json.area.closing, 'guarded', 'and it is not called closed');
  w.cf.alsoRefuse({ deploy: 'Something new.' });
  await fiveMinutes(w);
  assert.notEqual((await w.open('/members/plans', { cookies: mo })).status, 200);
});

test('a copy under way when the area is shut does not go up: no member is let back in, and the copy without the pages follows', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } }), mo = await asMember(w), inner = w.handler;
  const member = async () => (await w.open('/members/plans', { cookies: mo })).status;
  w.gh.commit({ 'about.html': 'A change that takes a while to go up' });
  let closed = null;
  w.handler = async (url, init = {}) => {
    if (!closed && /assets-upload-session$/.test(url)) { closed = {}; await new Promise(r => setTimeout(r, 5)); closed = await off(w, 'keep'); }
    return inner(url, init);
  };
  const out = await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  assert.deepEqual([closed.status, closed.json.area.closing, out.state], [200, 'guarded', 'busy']);
  assert.equal(await member(), 503, 'the older copy, with the gate and its secret, stopped');
  w.handler = inner;
  await w.go(() => publishOwed(w.env, { installationToken: async () => 'inst-token', hasAccess: () => true }));
  assert.equal(await member(), 404);
});

test('called closed once, an area whose copy is still held stays called that while the run goes on trying', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } });
  w.cf.alsoRefuse({ deploy: 'Something new.' });
  await off(w, 'keep');
  assert.equal((await look(w)).json.area.closing, 'guarded');
  swapped(w);
  assert.equal('closing' in (await look(w)).json.area, false);
  await fiveMinutes(w);
  assert.ok(owedNow(w)); assert.equal('closing' in (await look(w)).json.area, false);
});

test('the five-minute run leaves the right copy alone while it is under way, and the area is called closed once', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } }), mo = await asMember(w), inner = w.handler;
  w.cf.alsoRefuse({ deploy: 'Something new.' });
  await off(w, 'keep'); swapped(w);
  assert.equal('closing' in (await look(w)).json.area, false);
  w.cf.alsoRefuse(null);
  let ran = false;
  w.handler = async (url, init = {}) => {
    if (!ran && /assets-upload-session$/.test(url)) { ran = true; await new Promise(r => setTimeout(r, 5)); await fiveMinutes(w); }
    return inner(url, init);
  };
  const out = await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  assert.deepEqual([ran, out.state], [true, 'live']);
  assert.equal((await w.open('/members/plans', { cookies: mo })).status, 404);
  assert.equal('closing' in (await look(w)).json.area, false, 'from a shut gate to no pages: nothing to wait for');
  await fiveMinutes(w);
  assert.equal(owedNow(w), undefined); assert.equal('closing' in (await look(w)).json.area, false);
});

test('shut in the very moment a big copy with the pages goes up: its gate is shut at once as well', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } }), mo = await asMember(w), inner = w.handler;
  w.gh.commit(Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`many/${i}.txt`, `file ${i}`])));   // so many that the next copy waits for the run
  let closed = null;
  w.handler = async (url, init = {}) => {
    if (!closed && init.method === 'PUT' && /\/workers\/scripts\/[^/]+$/.test(url)) { closed = {}; await new Promise(r => setTimeout(r, 5)); closed = await off(w, 'keep'); }
    return inner(url, init);
  };
  await w.go(() => publishSite(w.env, { site: { id: 'site1', repo: REPO }, token: 'inst-token' }));
  assert.equal(closed.json.area.closing, 'guarded');
  assert.equal((await w.open('/members/plans', { cookies: mo })).status, 503, 'the copy that slipped through lets nobody in');
  assert.equal((await look(w)).json.area.closing, 'guarded', 'and it is not called closed until that is at every address');
  w.handler = inner;
  await w.go(() => publishOwed(w.env, { installationToken: async () => 'inst-token', hasAccess: () => true }));
  assert.equal((await w.open('/members/plans', { cookies: mo })).status, 404);
});

test('GitHub taking no more requests for a while is not called a missing app, by the area or by the hosting', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } }), inner = w.handler;
  for (const [headers, body, code] of [[{ 'x-ratelimit-remaining': '0' }, {}, 'github'], [{ 'retry-after': '60' }, {}, 'github'], [{}, { message: 'You have exceeded a secondary rate limit.' }, 'github'], [{}, { message: 'Resource not accessible' }, 'no_access']]) {
    w.handler = async (url, init = {}) => (/api\.github\.com\/repos\/ada\/club$/.test(url) ? jsonRes(body, 403, headers) : inner(url, init));
    const res = await off(w, 'keep');
    assert.equal(res.json.code, code, JSON.stringify(headers)); assert.equal(/not installed/.test(res.json.error || ''), code === 'no_access');
    assert.equal((await w.go(() => deploySite(w.env, { token: 'inst-token', repo: REPO, name: NAME, siteId: 'site1' }))).state, code);
  }
});

test('switched on again while the run is at the site, or while it still reads the note of the closing before: the area does not stay shut', { skip: d1Skip }, async () => {
  const shutOnce = async () => {
    const w = await world({ files: { ...site(), ...area2 } }), mo = await asMember(w);
    w.cf.alsoRefuse({ deploy: 'Something new.' }); await off(w, 'keep'); swapped(w);
    assert.equal((await w.open('/members/plans', { cookies: mo })).status, 503); assert.ok(owedNow(w));
    w.cf.alsoRefuse(null);
    return { w, open: async () => (await w.open('/members/plans', { cookies: mo })).status };
  };
  // The run has the site in hand, and goes on when the owner's copy, with the gate open again, has just gone up.
  const a = await shutOnce(), inner = a.w.handler;
  let put, begun; const putDone = new Promise(r => { put = r; }), listed = new Promise(r => { begun = r; });
  a.w.handler = async (url, init = {}) => {
    if (/api\.github\.com/.test(url)) await new Promise(r => setTimeout(r, 10));
    const r = await inner(url, init);
    if (/api\.cloudflare\.com/.test(url) && init.method === 'PUT') put();
    return r;
  };
  await a.w.go(async () => {
    const run = sweepHosting(a.w.env, { hasAccess: () => true, installationToken: async () => { begun(); await putDone; return 'inst-token'; } });
    await listed;
    const res = await worker.fetch(new Request(`${SERVICE}/cloud/sites/members`, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'site1', action: 'on', alone: true }) }), a.w.env);
    assert.equal(res.status, 200);
    await run;
  });
  assert.equal(await a.open(), 200, 'the owner who came first is not shut out');
  // KV answers the old note for up to a minute, and GitHub has a bad moment: shut by mistake, and open again by itself.
  const b = await shutOnce(), note = owedNow(b.w);
  assert.equal((await press(b.w)).status, 200); assert.equal(await b.open(), 200);
  b.w.env.KILN.map.set('memclose:site1', note);
  const quiet = b.w.handler; let bad = true;
  b.w.handler = async (url, init = {}) => (bad && /git\/trees\//.test(url) ? jsonRes({}, 502) : quiet(url, init));
  await fiveMinutes(b.w);
  assert.equal(await b.open(), 503); assert.equal((await hostingRow(b.w.env, 'site1')).commit_sha, null);
  bad = false; b.w.env.KILN.map.delete('memclose:site1');
  for (let i = 0; i < 2; i++) { b.w.env.kiln_cloud.exec('UPDATE hosting SET updated_at = updated_at - 600000, checked_at = 0'); await fiveMinutes(b.w); }
  assert.equal(await b.open(), 200);
});

test('switched on while the copy does not go up: not up yet, and what holds it', { skip: d1Skip }, async () => {
  const w = await world();
  w.cf.alsoRefuse({ deploy: 'Something new.' });
  const res = await press(w);
  assert.deepEqual([res.status, res.json.area.state, res.json.area.guarded], [200, 'on', null]);
  assert.match(res.json.area.stuck, /^Our hosting does not take this site's files/);
  w.cf.alsoRefuse(null);
  await fiveMinutes(w);
  const area = (await look(w)).json.area;
  assert.deepEqual([area.guarded, 'stuck' in area], [true, false]);
});

test('one change to an area at a time, exactly: of two presses at the same moment one is made, and the next is not told "busy"', { skip: d1Skip }, async () => {
  const w = await world(), before = w.gh.commits.size;
  const both = await w.go(() => Promise.all([1, 2].map(async () => {
    const res = await worker.fetch(new Request(`${SERVICE}/cloud/sites/members`, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'site1', action: 'on', alone: true }) }), w.env);
    return (await res.json()).code || 'made';
  })));
  assert.deepEqual(both.sort(), ['busy', 'made']); assert.equal(w.gh.commits.size, before + 1);
  assert.equal((await off(w, 'keep')).status, 200, 'the lock went with the press');
  assert.deepEqual([...w.env.KILN.map.keys()].filter(k => /^mem(lock|area)/.test(k)), []);
});

// ─── The page to sign in at has gone ─────────────────────────────────────────

test('members/ without the page to sign in at: said as it is, one press puts it back, and it can be switched off either way', { skip: d1Skip }, async () => {
  const files = { ...site(), 'members/index.html': 'first', 'members/plans.html': secret };
  const w = await world({ files }), first = w.gh.read('members/index.html');
  const before = (await look(w)).json.area;
  assert.deepEqual([before.state, before.pages, before.refused, before.alone], ['no_sign_in', 2, null, true]);
  assert.equal((await press(w, { alone: undefined })).json.code, 'other_host', 'asked as when it is made');
  const res = await press(w);
  assert.deepEqual([res.status, res.json.area.state, res.json.area.guarded], [200, 'on', true]);
  assert.ok(w.gh.read('members-login.html').includes(SIGN_IN_SCRIPT));
  assert.deepEqual([w.gh.read('members/plans.html'), w.gh.read('members/index.html')], [secret, first], 'the pages are as they were');
  assert.match(w.gh.commits.get(w.gh.head()).message, /^Members area given the page to sign in at/);
  assert.equal((await w.open('/members/plans', { cookies: await asMember(w) })).status, 200);
  for (const [pages, state] of [['keep', 'closed'], ['delete', 'none']]) {
    const v = await world({ files }), out = await off(v, pages);
    assert.deepEqual([out.status, out.json.area.state], [200, state], pages);
    assert.equal((await v.open('/members/plans')).status, 404);
    assert.equal(v.gh.read('members/plans.html'), pages === 'keep' ? secret : null);
  }
  // Somebody else can read the files: nothing is put back, and it can be switched off all the same.
  const p = await world({ files, meta: { private: false } });
  assert.equal((await press(p)).json.code, 'public_repo');
  assert.equal((await off(p, 'keep')).status, 200);
  assert.doesNotMatch(Object.values(['folder', 'signin_taken'].map(c => areaSentence(c))).join(' '), /folder named members-login/);
});

test('closed, in a repository anybody can read or GitHub Pages publishes: one sentence, and it is true', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...area2 } });
  await off(w, 'keep');
  w.gh.meta.private = false;
  let { exposed } = (await look(w)).json.area;
  assert.deepEqual(exposed, { code: 'closed_public_repo', sentence: 'Closed on your site, but anyone can still read its 2 pages in ada/club on GitHub. Make the repository private in its settings there.' });
  Object.assign(w.gh.meta, { private: true, has_pages: true });
  ({ exposed } = (await look(w)).json.area);
  assert.equal(exposed.sentence, 'Closed on your site, but GitHub Pages publishes ada/club too and still shows its 2 pages to everybody. Switch it off in the repository\'s settings on GitHub.');
  w.gh.meta.has_pages = false;
  assert.equal('exposed' in (await look(w)).json.area, false);
});

// ─── The people who edit the site ────────────────────────────────────────────

const pass = (w, session, { origin = AT, repo = REPO } = {}) => w.go(async () => {
  const res = await worker.fetch(new Request(`${SERVICE}/members/pass`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}), ...(session ? { 'X-Kiln-Session': session } : {}) }, body: JSON.stringify({ repo }) }), w.env);
  return { status: res.status, json: await res.json() };
});
const signedIn = (w, person = {}) => {
  w.env.KILN.map.set(`osess:${OWNER}`, JSON.stringify({ v: 1, token: 'gho_x', token_exp: Date.now() + 9e6, login: 'ada', uid: 7, repo: REPO, origin: AT, created: Date.now() }));
  const p = { email: 'ed@example.com', name: 'Ed', role: 'editor', days: 0, paths: [''], ...person };
  w.env.KILN.map.set(`people:${REPO}`, JSON.stringify([ADA, p]));
  w.env.KILN.map.set(`esess:${EDITOR}`, JSON.stringify({ repo: REPO, name: 'Ed', role: 'editor', email: p.email, paths: p.paths, created: Date.now(), exp: null }));
};
const members = { 'members-login.html': 'x', 'members/plans.html': secret };

test('the owner and an editor open the members pages with the sign-in they edit with, for this site only, and only while it stands', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...members } });
  signedIn(w);
  for (const who of [OWNER, EDITOR]) {
    const got = await pass(w, who);
    assert.equal(got.status, 200, JSON.stringify(got.json));
    const cookies = await redeem(w, got.json.code);
    assert.equal((await w.open('/members/plans', { cookies })).status, 200);
    assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 200, 'and when the service is asked again');
    assert.equal(await redeem(w, got.json.code), '', 'the code works once');
    if (who === OWNER) w.env.KILN.map.delete(`osess:${OWNER}`); else await ask(w, 'POST', '/cloud/sites/people/remove', { id: 'site1', email: 'ed@example.com' });
    assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 302, 'signed out, or taken off the list');
    assert.equal((await pass(w, who)).status, 403);
  }
});

test('no pass: without a sign-in, a member\'s, an editor kept to other pages, another site\'s address, another repository, a plan that ended', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...members } });
  signedIn(w);
  addSite(w.env, { id: 'site2', repo: 'bob/shop', origin: 'https://shop.example', plan: 'cloud' });
  for (const [who, more] of [[null, {}], ['a'.repeat(64), {}], [EDITOR, { origin: 'https://shop.example' }], [EDITOR, { origin: 'https://elsewhere.example' }], [EDITOR, { origin: '' }], [EDITOR, { repo: 'bob/shop' }], [OWNER, { origin: 'https://shop.example' }]]) {
    assert.notEqual((await pass(w, who, more)).status, 200, JSON.stringify([who, more]));
  }
  signedIn(w, { paths: ['blog'] });
  const kept = await pass(w, EDITOR);
  assert.deepEqual([kept.status, kept.json.code], [403, 'other_pages'], 'and told why');
  assert.equal((await pass(w, 'a'.repeat(64))).json.code, 'no_pass', 'anybody else is told nothing');
  // Let in as an editor of the whole site, then kept to the blog.
  signedIn(w);
  const cookies = await redeem(w, (await pass(w, EDITOR)).json.code);
  w.env.KILN.map.set(`people:${REPO}`, JSON.stringify([{ email: 'ed@example.com', role: 'editor', days: 0, paths: ['blog'] }]));
  assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 302);
  signedIn(w);
  w.env.kiln_cloud.exec("UPDATE sites SET status = 'canceled' WHERE id = 'site1'");
  assert.equal((await pass(w, EDITOR)).status, 403);
  assert.equal([...w.env.KILN.map.keys()].some(k => k.startsWith('gcode:')), false);
});

test('the owner\'s way in is asked again with what the pass itself asks: the right to change the repository, or the kept site still theirs', { skip: d1Skip }, async () => {
  const mine = (answer) => { const w2 = {}; w2.is = answer; return w2; };
  const w = await world({ files: { ...site(), ...members } }), inner = w.handler, git = mine('push');
  let asks = 0;
  w.handler = async (url, init = {}) => {
    if (url === `https://api.github.com/repos/${REPO}` && /gho_x/.test(new Headers(init.headers).get('Authorization') || '')) {
      asks++;
      if (git.is === 'down') return jsonRes({}, 502);
      if (git.is === 'limit') return jsonRes({}, 403, { 'x-ratelimit-remaining': '0' });
      if (git.is === 'gone') return jsonRes({}, 404);
      if (git.is === 'token') return jsonRes({}, 401);
      return jsonRes({ id: 1, full_name: REPO, permissions: { push: git.is === 'push', pull: true } });
    }
    return inner(url, init);
  };
  signedIn(w);
  const cookies = await redeem(w, (await pass(w, OWNER)).json.code);
  asks = 0;
  for (let i = 0; i < 3; i++) assert.equal((await w.open('/members/plans', { cookies })).status, 200);
  assert.equal(asks, 0, 'a page view asks GitHub nothing');
  assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 200);
  assert.equal(asks, 1, 'and the look every few minutes asks once');
  // GitHub not answering is no answer: never a yes, and nobody is signed out by it.
  for (const is of ['down', 'limit']) { git.is = is; const r = await w.open('/members/plans', { cookies: unchecked(cookies) }); assert.deepEqual([r.status, r.headers.getSetCookie().length], [503, 0], is); }
  for (const is of ['pull', 'gone', 'token']) { git.is = is; assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 302, is); }
  git.is = 'push';
  assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 200);
});

test('the owner of a site we keep: their way in ends when the site is another account\'s', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...members } });
  signedIn(w);
  w.env.kiln_cloud.exec("UPDATE sites SET kept = 1 WHERE id = 'site1'");
  const { account_id } = await w.env.kiln_cloud.prepare('SELECT account_id FROM sites').first();
  w.env.KILN.map.set(`osess:${OWNER}`, JSON.stringify({ v: 1, kept: true, account_id, login: 'Ada', email: 'a@example.com', repo: REPO, rid: null, origin: AT, created: Date.now() }));
  const cookies = await redeem(w, (await pass(w, OWNER)).json.code);
  assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 200);
  w.env.kiln_cloud.exec("UPDATE sites SET account_id = 'someone-else' WHERE id = 'site1'");
  for (const k of [...w.env.KILN.map.keys()]) if (k.startsWith('keptup:')) w.env.KILN.map.delete(k);   // a yes is remembered for a minute
  assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 302);
});

test('a pass opens every members page, so an editor needs the whole of members/ for one', { skip: d1Skip }, async () => {
  const w = await world({ files: { ...site(), ...members } });
  for (const [paths, status] of [[[''], 200], [['members'], 200], [['blog', 'members/'], 200], [['members/index.html'], 403], [['members/board'], 403], [['member'], 403]]) {
    signedIn(w, { paths });
    assert.equal((await pass(w, EDITOR)).status, status, paths.join());
  }
  signedIn(w);
  const cookies = await redeem(w, (await pass(w, EDITOR)).json.code);
  signedIn(w, { paths: ['members/index.html'] });
  assert.equal((await w.open('/members/plans', { cookies: unchecked(cookies) })).status, 302, 'kept to one page since');
});

// ─── The pages themselves ────────────────────────────────────────────────────

test('areaPages: a site none of whose pages can be read apart still gets two plain pages that work', () => {
  const { first, signIn } = areaPages({ texts: new Map([['index.html', '<p>x']]), worker: SERVICE, repo: 'a/</script>b' });
  assert.match(first, /<h1 data-cms="page_title">Members<\/h1>/); assert.match(first, /<div data-cms="page_body"><p><br><\/p><\/div>/); assert.match(first, /kiln\.js/);
  assert.ok(signIn.includes(SIGN_IN_SCRIPT)); assert.match(signIn, /window\.KILN = window\.KILN \|\| \{"repo":"a\/\\u003c\/script>b"/);
  assert.ok(signIn.indexOf('kiln-config.js') < signIn.indexOf('window.KILN ='), 'the site\'s own settings come first');
});

test('the sign-in page a site we host gets works as the one in templates/ does', () => {
  const template = readFileSync(new URL('../templates/members-login.html', import.meta.url), 'utf8');
  assert.ok(template.includes(SIGN_IN_SCRIPT));
  for (const id of ['kiln-m-msg', 'kiln-m-ways', 'kiln-m-google', 'kiln-m-email']) for (const html of [template, SIGN_IN_WAYS]) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.doesNotThrow(() => new Function(SIGN_IN_SCRIPT));
});

test('the sign-in page, run: an editor kept to other pages reads why it did not open, also after a reload; somebody else reads what always stood there', async () => {
  const ASK = 'Sign in with the email address the owner of this site added for you.';
  const visit = async (answer, session = new Map(), held = { kiln_editor: JSON.stringify({ session: 'e'.repeat(64) }) }) => {
    const msg = { textContent: ASK }, els = { 'kiln-m-msg': msg, 'kiln-m-ways': {}, 'kiln-m-google': {}, 'kiln-m-email': {} }, gone = [];
    const store = { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, String(v)) };
    const fetched = async (url) => ({ json: async () => (url.endsWith('/members/pass') ? answer : { ok: true, name: 'Ed' }) });
    new Function('window', 'document', 'location', 'history', 'localStorage', 'sessionStorage', 'fetch', SIGN_IN_SCRIPT)({ KILN: { repo: REPO, worker: SERVICE } },
      { readyState: 'complete', getElementById: (id) => els[id] }, { search: '', hash: '', pathname: '/members-login', replace: (to) => gone.push(to) }, {}, { getItem: (k) => held[k] ?? null }, store, fetched);
    await new Promise(r => setTimeout(r, 5));
    return { said: msg.textContent, ways: !els['kiln-m-ways'].hidden, gone, session };
  };
  const no = await visit({ error: 'x', code: 'other_pages' });
  assert.match(no.said, /^Your sign-in as an editor does not open the members pages\. Ask the owner/); assert.deepEqual([no.ways, no.gone], [true, []]);
  assert.equal((await visit({ error: 'x', code: 'other_pages' }, no.session)).said, no.said, 'opened again within the minute');
  assert.equal((await visit({ error: 'x', code: 'no_pass' })).said, ASK);
  assert.equal((await visit({ error: 'x', code: 'other_pages' }, new Map(), {})).said, ASK, 'nobody is signed in');
  assert.deepEqual((await visit({ ok: true, code: 'c'.repeat(32) })).gone, ['/members/']);
});

test('gateAnswers: guarded only when every address turns a stranger away to its own sign-in page; one open door is the answer', async () => {
  const at = (map) => gateAnswers(Object.keys(map), async (url) => { const v = map[new URL(url).origin]; if (!v) throw new Error('down'); return new Response(null, v); });
  const to = (l) => ({ status: 302, headers: { Location: l } });
  assert.equal(await at({ 'https://a.example': to('https://a.example/members-login.html?to=x'), 'https://b.example': to('/members-login') }), 'guarded');
  assert.equal(await at({ 'https://a.example': to('/members-login.html'), 'https://b.example': { status: 200 } }), 'open');
  assert.equal(await at({ 'https://a.example': to('/members-login.html'), 'https://b.example': null }), null);
  assert.equal(await at({ 'https://a.example': to('https://evil.example/members-login.html') }), null);
  assert.equal(await at({ 'https://a.example': to('/') }), null);
  assert.equal(await at({ 'https://a.example': { status: 404 } }), 'gone');
  assert.equal(await gateAnswers([]), null);
});
