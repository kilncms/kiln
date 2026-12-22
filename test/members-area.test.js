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
import { membersArea, hasMembersArea, membersAreaIn, pastTheGate, deploySite } from '../worker/hosting.js';
import { publishSite } from '../worker/hosted.js';
import { areaPages, gateAnswers, areaSentence, SIGN_IN_SCRIPT, SIGN_IN_WAYS } from '../worker/members-area.js';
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
  assert.deepEqual(of('members/index.html'), ['folder', true]);
  assert.deepEqual(of('Members/index.html', 'members-login.html'), ['folder', false], 'the gate does not stand in front of a folder spelled another way, so it is never called an area');
  assert.deepEqual(of('members/.closed'), ['none', false], 'a mark with no pages beside it');
  assert.equal(hasMembersArea([{ path: '/members/a.pdf' }]), true);
  assert.deepEqual(membersArea([{ path: 'members', type: 'tree' }]).state, 'none');
});

test('pastTheGate: a rule that would hand a members page out at another address is not sent along; every other rule is', () => {
  const kept = ['# old addresses', '/old /new 301', '/club /members/ 302', '/app/* /app.html 200', '/shop https://shop.example/x 200', ''];
  const not = ['/open /members/index.html 200', '/open2 /%6Dembers/plans 200', '/open3 /Members/plans 200!', '/x/* /:splat 200', '/y /a/../members/plans 200', '/z //members/plans 200'];
  assert.equal(pastTheGate([...kept, ...not].join('\n')), kept.join('\n'));
  assert.equal(pastTheGate(not.join('\n'), false), not.join('\n'), 'a site with no members pages is as it was');
  assert.equal(pastTheGate(null), null);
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
  assert.match(first, /Start writing here\./);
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
    ['folder', { files: { ...site(), 'members/list.html': 'our members', 'members/a.jpg': 'x' } }],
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
  assert.equal((await pass(w, EDITOR)).status, 403);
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

// ─── The pages themselves ────────────────────────────────────────────────────

test('areaPages: a site none of whose pages can be read apart still gets two plain pages that work', () => {
  const { first, signIn } = areaPages({ texts: new Map([['index.html', '<p>x']]), worker: SERVICE, repo: 'a/</script>b' });
  assert.match(first, /<h1 data-cms="page_title">Members<\/h1>/); assert.match(first, /Start writing here/); assert.match(first, /kiln\.js/);
  assert.ok(signIn.includes(SIGN_IN_SCRIPT)); assert.match(signIn, /window\.KILN = window\.KILN \|\| \{"repo":"a\/\\u003c\/script>b"/);
  assert.ok(signIn.indexOf('kiln-config.js') < signIn.indexOf('window.KILN ='), 'the site\'s own settings come first');
});

test('the sign-in page a site we host gets works as the one in templates/ does', () => {
  const template = readFileSync(new URL('../templates/members-login.html', import.meta.url), 'utf8');
  assert.ok(template.includes(SIGN_IN_SCRIPT));
  for (const id of ['kiln-m-msg', 'kiln-m-ways', 'kiln-m-google', 'kiln-m-email']) for (const html of [template, SIGN_IN_WAYS]) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.doesNotThrow(() => new Function(SIGN_IN_SCRIPT));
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
