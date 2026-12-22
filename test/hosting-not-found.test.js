/**
 * The page a visitor gets at an address that is not there, on a hosted site
 * with no 404.html of its own (worker/not-found.js, worker/hosting.js
 * deploySite). Such an address used to answer with nothing: a blank white
 * page. The real copy runs over the in-memory GitHub and Cloudflare, and each
 * test asks as a visitor does. Nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFetch, githubWrites } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';
import { deploySite, LIMITS } from '../worker/hosting.js';
import { notFoundPage } from '../worker/not-found.js';

const NAME = 'club-12345678';
const home = '<!doctype html><html lang="en"><head><title>Home | Rowan &amp; Daughters Café</title></head><body><h1>Welcome</h1></body></html>';
function world(files, more = {}) {
  const gh = fakeGitHub({ repo: 'ada/club', files });
  const cf = fakeCloudflare();
  const env = { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites', ...more };
  const w = { gh, cf, env, handler: async (url, init) => (await cf.handler(url, init)) || gh.handler(url, init) };
  w.copy = (extra = {}) => withFetch(w.handler, async (calls) => ({ out: await deploySite(env, { token: 't', repo: 'ada/club', name: NAME, first: true, ...extra }), calls }));
  w.visit = async (path) => { const r = await cf.visit(NAME, new Request(`https://${NAME}.kiln-sites.workers.dev${path}`)); return { status: r.status, type: r.headers.get('Content-Type'), location: r.headers.get('Location'), text: await r.text() }; };
  return w;
}

test('not found: a site with no 404.html answers a wrong address with a small page of its own name, and nothing is written to its repository', async () => {
  const w = world({ 'index.html': home, 'about.html': '<h1>About</h1>' });
  const { out, calls } = await w.copy();
  assert.deepEqual({ state: out.state, files: out.files, sent: out.sent }, { state: 'live', files: 2, sent: 2 }, 'it is not counted as one of the site\'s files');
  assert.deepEqual(githubWrites(calls), []);
  assert.equal(w.gh.read('404.html'), null);
  for (const path of ['/gone.html', '/no/such/place', '/blog/']) {
    const r = await w.visit(path);
    assert.equal(r.status, 404, path);
    assert.equal(r.type, 'text/html; charset=utf-8');
    assert.match(r.text, /<h1>This page isn’t here<\/h1>/);
    assert.match(r.text, /<p class="site" dir="auto">Rowan &amp; Daughters Café<\/p>/, 'the name out of the title, and not the word Home');
    assert.equal(r.text.match(/<a /g).length, 1);
    assert.match(r.text, /<a href="\/">Go to the home page<\/a>/);
    assert.match(r.text, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(r.text, /kiln/i);
    assert.doesNotMatch(r.text, /<script|<link|<img|url\(|@import|https?:/i, 'it asks for no other file');
  }
  assert.equal((await w.visit('/about')).status, 200, 'a page that is there is as it was');
});

test('not found: a site that has a 404.html keeps its own, at the top or in a folder', async () => {
  const own = world({ 'index.html': home, '404.html': '<h1>Ours, lost</h1>', 'about.html': 'x' });
  const { calls } = await own.copy();
  assert.equal((await own.visit('/gone')).text, '<h1>Ours, lost</h1>');
  assert.equal(calls.filter(c => /git\/blobs/.test(c.url)).length, 3, 'and the home page is not read a second time for it');
  // One in a folder is the page for that folder; everywhere else ours stands.
  const deep = world({ 'index.html': home, 'blog/404.html': '<h1>No such post</h1>', 'blog/one.html': 'x' });
  await deep.copy();
  assert.equal((await deep.visit('/blog/two')).text, '<h1>No such post</h1>');
  assert.match((await deep.visit('/shop/two')).text, /This page isn’t here/);
  // Its own takes over with the next copy, and ours comes back when it is deleted.
  const later = world({ 'index.html': home });
  await later.copy();
  later.gh.commit({ '404.html': '<h1>Mine now</h1>' });
  await later.copy();
  assert.equal((await later.visit('/gone')).text, '<h1>Mine now</h1>');
  later.gh.commit({ '404.html': null });
  await later.copy();
  assert.match((await later.visit('/gone')).text, /This page isn’t here/);
});

test('not found: the page is sent once, follows the home page\'s name, and the home page is read from GitHub once a copy', async () => {
  const w = world({ 'index.html': home, 'about.html': 'x' });
  const first = await w.copy();
  assert.equal(first.calls.filter(c => /git\/blobs/.test(c.url)).length, 2, 'the bytes read for the name are the bytes that are sent');
  assert.equal(w.cf.serve(NAME, '/index.html').bytes.toString(), home);
  const again = await w.copy({ first: false });
  assert.equal(again.calls.filter(c => /assets\/upload/.test(c.url)).length, 0);
  w.gh.commit({ 'index.html': home.replace('Rowan &amp; Daughters Café', 'Rowan') });
  await w.copy({ first: false });
  assert.match((await w.visit('/gone')).text, /dir="auto">Rowan<\/p>/);
});

test('not found: a home page that says no name, is too large or cannot be read costs the name and never the copy', async () => {
  const w = world({ 'index.html': '<h1>x</h1>' });
  await w.copy({ called: 'Oak <b>Bakery</b>' });
  assert.match((await w.visit('/gone')).text, /dir="auto">Oak &lt;b&gt;Bakery&lt;\/b&gt;<\/p>/, 'the name on the site\'s row, as text');
  await w.copy();
  assert.doesNotMatch((await w.visit('/gone')).text, /class="site"/);
  const big = world({ 'index.html': `${home}<!-- ${'x'.repeat(1024 * 1024)} -->` });
  assert.equal((await big.copy({ called: 'Oak' })).out.state, 'live');
  assert.match((await big.visit('/gone')).text, /dir="auto">Oak<\/p>/);
  // GitHub does not hand over the home page at that one moment: it is read again when it has to be sent.
  const shaky = world({ 'index.html': home });
  let refused = 0;
  const plain = shaky.handler;
  shaky.handler = async (url, init) => (/git\/blobs/.test(url) && !refused++ ? new Response('', { status: 500 }) : plain(url, init));
  assert.equal((await shaky.copy()).out.state, 'live');
  assert.equal(shaky.cf.serve(NAME, '/index.html').bytes.toString(), home);
  assert.match((await shaky.visit('/gone')).text, /This page isn’t here/);
  const files = LIMITS.files;
  try { LIMITS.files = 1; await shaky.copy(); assert.equal((await shaky.visit('/gone')).text, '', 'a site with as many files as Cloudflare takes goes up without it'); }
  finally { LIMITS.files = files; }
});

test('not found: a members area says nothing through it, guarded, closed or left out', async () => {
  const members = { 'index.html': home, 'members-login.html': 'in', 'members/minutes.html': 'secret minutes', 'members/404.html': 'secret: no such minutes' };
  const guarded = world(members, { HOSTING_MEMBER_KEY: 'k', HOSTING_SERVICE_URL: 'https://service.example' });
  assert.equal((await guarded.copy()).out.members, 'on');
  const there = await guarded.visit('/members/minutes'), not = await guarded.visit('/members/none');
  assert.equal(there.status, not.status, 'whether a members page exists cannot be told by asking');
  assert.ok(![there, not, await guarded.visit('/none'), await guarded.visit('/Members/minutes')].some(r => /secret/.test(r.text)));
  assert.match((await guarded.visit('/none')).text, /This page isn’t here/);
  for (const w of [world(members), world({ ...members, 'members/.closed': '' })]) {
    await w.copy();
    const a = await w.visit('/members/minutes'), b = await w.visit('/members/none');
    assert.deepEqual(a, b);
    assert.equal(a.status, 404);
    assert.doesNotMatch(a.text, /secret|members/i);
  }
});

test('not found: the words are in the language of the home page when we have them, and English otherwise', () => {
  const at = (lang) => notFoundPage({ home: `<!doctype html>\n<!-- <html lang="fr"> -->\n<html class="x" ${lang}><head><title>Casa</title></head></html>` });
  assert.match(at('lang="es-MX"'), /<html lang="es">[\s\S]*<h1>Esta página no está aquí<\/h1>[\s\S]*Ir a la página de inicio/);
  assert.match(at('lang=DE'), /<html lang="de">[\s\S]*Diese Seite gibt es hier nicht/);
  assert.match(at('lang="ja"'), /<html lang="en">[\s\S]*This page isn’t here/);
  assert.match(at('lang="constructor"'), /<html lang="en">/);
  assert.match(at(''), /<html lang="en">/);
  assert.match(notFoundPage(), /<title>This page isn’t here<\/title>/);
  assert.match(notFoundPage({ home: '<title>Fine bread, baked each morning in the old mill by the river since 1962</title>', name: 'The Mill' }), /dir="auto">The Mill</, 'a title that is a sentence is not a name');
  assert.match(notFoundPage({ home: '<title>Bread since 1962</title><meta property="og:site_name" content="The Mill">' }), /dir="auto">The Mill</);
});

test('not found: a home page made to be slow or huge costs next to nothing, so it cannot hold up the other sites', () => {
  const MB = 1024 * 1024, top = '<!doctype html><title>Club</title>';
  const pages = {
    'html tags that never end': '<html '.repeat(MB / 6), 'tags inside tags': top + '<b>'.repeat(MB / 3), 'formatting that never closes': top + '<b a=1>'.repeat(600) + '<p>x</p>'.repeat(9e4),
    'comments that never end': top + '<!--'.repeat(MB / 4), 'metas': top + '<meta property="og:site_name" '.repeat(3e4), 'links home': top + '<a href="/" '.repeat(8e4), 'links': top + '<a href="/">'.repeat(8e4),
    'one long title': `<title>${' - '.repeat(MB / 3)}`, 'one long name': `<meta property="og:site_name" content="${' '.repeat(MB - 60)}x">`, 'spaces': `<html${' '.repeat(MB)}lang`, 'an address of letters': top + `<a ${'x'.repeat(MB)}`,
  };
  for (const [what, home] of Object.entries(pages)) {
    const from = process.cpuUsage();
    assert.match(notFoundPage({ home, name: 'The Mill' }), /This page isn’t here/, what);
    const { user, system } = process.cpuUsage(from);
    assert.ok(user + system < 1.5e6, `${what}: ${Math.round((user + system) / 1000)} ms`);   // the old way took half a minute and more
  }
});

test('not found: which half of a title is the name is told by the logo, and a name that did not survive is not shown', () => {
  const page = (body) => `<html><head><title>Fresh bread &amp; cakes | Hill &amp; Dale</title></head><body>${body}</body></html>`;
  assert.match(notFoundPage({ home: page('<a class="logo" href="/">Hill &amp; Dale</a>') }), /dir="auto">Hill &amp; Dale</);
  assert.match(notFoundPage({ home: page('<a href="/"><img src="l.svg" alt="Hill &amp; Dale"></a>') }), /dir="auto">Hill &amp; Dale</);
  assert.match(notFoundPage({ home: '<title>Caf\uFFFD Luna</title>', name: 'cafe-luna' }), /dir="auto">cafe-luna</);
  assert.doesNotMatch(notFoundPage({ home: '<title>A<script>alert(1)</script></title><meta property="og:site_name" content="</title><img src=x onerror=1>">' }), /<script|<img/);
});
