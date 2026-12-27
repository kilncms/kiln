/**
 * Adding Kiln to a site's repository from the dashboard (worker/prepare.js,
 * GET and POST /cloud/sites/prepare): what the setup tool does in a terminal,
 * done by the service. The real handlers run over the SQLite-backed D1
 * stand-in and an in-memory GitHub with a real git object model, so each test
 * can look at what the repository holds afterwards. Kiln's own files come
 * from a stand-in for the release branch. Nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';
import { fakeKV, withFetch, githubWrites } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { withKilnTags, isSitePage, KILN_TAGS, KILN_PAGE, kilnConfigFile, MAX_PAGES, ASTRO_TAGS, ASTRO_HELPER, MAX_ASTRO_FILES } from '../worker/prepare.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RELEASE = 'https://raw.githubusercontent.com/kilncms/kiln/release';
// The editor's files as the release branch serves them. The second holds bytes
// that are not text at all: what lands in the repository must be these bytes.
const released = {
  'dist/kiln.js': Buffer.from('/* kiln.js */ var KILN_VERSION = "t1";\n'),
  'dist/kiln-editor.js': Buffer.concat([Buffer.from('/* editor: é */ '), Buffer.from([0xff, 0x00, 0x80, 0x0a])]),
  'dist/kiln-features.js': Buffer.from('/* features */\n'),
  'templates/_headers': Buffer.from('/*\n  X-Frame-Options: SAMEORIGIN\n'),
};
const page = (title, extra = '') => `<!doctype html>\n<html>\n<head><title>${title}</title></head>\n<body>\n  <h1>${title}</h1>\n${extra}</body>\n</html>\n`;
const TAGS = `${KILN_TAGS[0]}\n${KILN_TAGS[1]}\n`;
const KILN_FILES = ['_headers', 'assets/kiln-config.js', 'assets/kiln-editor.js', 'assets/kiln-features.js', 'assets/kiln.js', 'kiln.html'];

/** One account (ada) with one site (ada/club), its repository, and the release branch. */
function world(files, { site = {}, env: extra = {}, branch = 'main', kv: seed = {}, release = released } = {}) {
  const gh = fakeGitHub({ repo: 'ada/club', files, defaultBranch: branch });
  const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token', ...seed }), extra);
  addSite(env, site);
  const handler = async (url, init) => {
    if (url.startsWith(`${RELEASE}/`)) { const f = release[url.slice(RELEASE.length + 1)]; return f ? new Response(f) : undefined; }
    return gh.handler(url, init);
  };
  return { gh, env, handler };
}
const ask = (env, method, pathname, body, token = 'tok') => worker.fetch(new Request(`https://worker.example${pathname}`, {
  method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
}), env);
const look = (env, id = 'site-1') => ask(env, 'GET', `/cloud/sites/prepare?site=${id}`);
const press = (env, id = 'site-1') => ask(env, 'POST', '/cloud/sites/prepare', { id });
const prepared = (env) => env.kiln_cloud.row('SELECT prepared_at, prepared_commit FROM sites WHERE id = ?', 'site-1');

test('prepare: looking says what would change, by name and number, and writes nothing', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world({
    'index.html': page('Home'),
    'about/index.html': page('About'),
    'shop.html': page('Shop', TAGS),                       // already loads the editor
    'old.html': '<h1>No body tag here</h1>',
    'dist/index.html': page('Built copy'),                 // a build folder: not a page of the site
    'node_modules/x/demo.html': page('A package demo'),
    '.github/notes.html': page('Hidden'),
    'style.css': 'body{}',
  });
  const before = gh.head();
  await withFetch(handler, async (calls) => {
    const res = await look(env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.state, 'ready');
    assert.equal(body.repo, 'ada/club');
    assert.equal(body.branch, 'main');
    assert.deepEqual(body.pages, { total: 4, already: 1, add: 2, add_names: ['about/index.html', 'index.html'], skipped: [{ path: 'old.html', why: 'no_body' }], skipped_count: 1 });
    assert.deepEqual([...body.files.add].sort(), KILN_FILES);
    assert.deepEqual(body.files.kept, []);
    assert.equal(JSON.stringify(body).includes('<h1>'), false, 'no page text leaves the service');
    assert.deepEqual(githubWrites(calls), [], 'looking writes nothing to GitHub');
    assert.equal(calls.some(c => c.url.startsWith(RELEASE)), false, 'and fetches nothing it will not use');
  });
  assert.equal(gh.head(), before);
  assert.equal(prepared(env).prepared_at, null);
});

test('prepare: pressing the button makes one commit in the owner\'s name that adds the files and the two lines, and nothing else changes', { skip: d1Skip }, async () => {
  const files = {
    'index.html': page('Home'),
    'about/index.html': page('About'),
    'shop.html': page('Shop', TAGS),
    'style.css': 'body{}',
    'img/logo.svg': '<svg/>',
  };
  const { gh, env, handler } = world(files, { branch: 'trunk' });
  env.KILN.map.set('csess:tok', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 42, gh: 'gho_x' }));   // a session that knows GitHub's number for ada
  const before = gh.head('trunk');
  await withFetch(handler, async () => {
    const res = await press(env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.state, 'done');
    assert.equal(body.commit.sha, gh.head('trunk'));
    assert.equal(body.commit.url, `https://github.com/ada/club/commit/${gh.head('trunk')}`);
    assert.equal(body.pages.add, 2);
  });
  const made = gh.commits.get(gh.head('trunk'));
  assert.deepEqual(made.parents, [before], 'exactly one commit, on top of what was there');
  assert.equal(made.author.name, 'ada');
  assert.equal(made.author.email, '42+ada@users.noreply.github.com');
  assert.match(made.message, /^Add Kiln to this site\n\n2 pages now load the editor\. Added from the Kiln dashboard by ada\.$/);

  // The two lines sit before </body>, and every other character of the page is as it was.
  assert.equal(gh.read('index.html', 'trunk'), page('Home', TAGS));
  assert.equal(gh.read('about/index.html', 'trunk'), page('About', TAGS));
  assert.equal(gh.read('shop.html', 'trunk'), files['shop.html']);
  assert.equal(gh.read('style.css', 'trunk'), 'body{}');
  assert.equal(gh.read('img/logo.svg', 'trunk'), '<svg/>');
  assert.deepEqual(gh.paths('trunk'), [...Object.keys(files), ...KILN_FILES].sort());

  // Kiln's own files are the released bytes, the settings name this site and this service.
  const blob = (p) => gh.blobs.get(gh.trees.get(made.tree).get(p).sha);
  assert.deepEqual(blob('assets/kiln.js'), released['dist/kiln.js']);
  assert.deepEqual(blob('assets/kiln-editor.js'), released['dist/kiln-editor.js'], 'byte for byte, even where the bytes are not text');
  assert.deepEqual(blob('assets/kiln-features.js'), released['dist/kiln-features.js']);
  assert.deepEqual(blob('_headers'), released['templates/_headers']);
  assert.equal(gh.read('assets/kiln-config.js', 'trunk'), "window.KILN = {\n  repo:   'ada/club',\n  branch: 'trunk',\n  worker: 'https://worker.example',\n  styles: [],\n};\n");
  assert.equal(gh.read('kiln.html', 'trunk'), KILN_PAGE);

  // The dashboard is told, and asking again changes nothing.
  assert.equal(prepared(env).prepared_commit, gh.head('trunk'));
  assert.ok(prepared(env).prepared_at > 0);
  const me = await (await ask(env, 'GET', '/cloud/me')).json();
  assert.equal(me.prepare, true);
  assert.ok(me.sites[0].prepared_at > 0);
  const after = gh.head('trunk');
  await withFetch(handler, async (calls) => {
    assert.equal((await (await look(env)).json()).state, 'prepared');
    const again = await press(env);
    assert.equal(again.status, 200);
    assert.equal((await again.json()).state, 'prepared');
    assert.deepEqual(githubWrites(calls), []);
  });
  assert.equal(gh.head('trunk'), after);
});

test('prepare: a file that is already in the repository is never replaced, and settings that name another service are pointed out', { skip: d1Skip }, async () => {
  const mine = {
    'index.html': page('Home'),
    '_headers': '/*\n  X-Mine: yes\n',
    'assets/kiln-config.js': "window.KILN = {\n  repo: 'ada/club',\n  worker: 'https://my-own-worker.example.workers.dev',\n};\n",
    'assets/kiln-editor.js': '/* an older editor */',
  };
  const { gh, env, handler } = world(mine);
  await withFetch(handler, async (calls) => {
    const seen = await (await look(env)).json();
    assert.deepEqual([...seen.files.add].sort(), ['assets/kiln-features.js', 'assets/kiln.js', 'kiln.html']);
    assert.deepEqual([...seen.files.kept].sort(), ['_headers', 'assets/kiln-config.js', 'assets/kiln-editor.js']);
    assert.equal(seen.other_worker, 'https://my-own-worker.example.workers.dev');
    assert.equal((await press(env)).status, 200);
    assert.equal(calls.some(c => c.url === `${RELEASE}/dist/kiln-editor.js` || c.url === `${RELEASE}/templates/_headers`), false, 'what is kept is not even fetched');
  });
  for (const f of ['_headers', 'assets/kiln-config.js', 'assets/kiln-editor.js']) assert.equal(gh.read(f), mine[f], f);
  assert.equal(gh.read('index.html'), page('Home', TAGS));

  // Settings that name this very service are not remarked on.
  const same = world({ 'index.html': page('Home'), 'assets/kiln-config.js': "window.KILN = { repo: 'ada/club', worker: 'https://worker.example/' };" });
  await withFetch(same.handler, async () => assert.equal((await (await look(same.env)).json()).other_worker, undefined));
});

test('prepare: a site that has Kiln and lacks only the security headers file counts as done, and is not written to for that file alone', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world({
    'index.html': page('Home', TAGS),
    'assets/kiln.js': 'k', 'assets/kiln-editor.js': 'e', 'assets/kiln-features.js': 'f', 'assets/kiln-config.js': "window.KILN = { repo: 'ada/club', worker: 'https://worker.example' };", 'kiln.html': KILN_PAGE,
  });
  const before = gh.head();
  await withFetch(handler, async (calls) => {
    const seen = await (await look(env)).json();
    assert.equal(seen.state, 'prepared');
    assert.deepEqual(seen.files.add, []);
    assert.equal((await (await press(env)).json()).state, 'prepared');
    assert.deepEqual(githubWrites(calls), []);
  });
  assert.equal(gh.head(), before);
  assert.ok(prepared(env).prepared_at > 0, 'and the dashboard stops offering the button');
});

test('prepare: a page added later gets its two lines when the button is pressed again, and nothing else is written', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world({ 'index.html': page('Home') });
  await withFetch(handler, async () => assert.equal((await press(env)).status, 200));
  const first = gh.head();
  gh.commit({ 'news.html': page('News') });
  await withFetch(handler, async (calls) => {
    const seen = await (await look(env)).json();
    assert.equal(seen.state, 'ready');
    assert.deepEqual(seen.pages.add_names, ['news.html']);
    assert.deepEqual(seen.files.add, []);
    assert.equal((await press(env)).status, 200);
    assert.equal(calls.some(c => c.url.startsWith(RELEASE)), false);
  });
  assert.equal(gh.read('news.html'), page('News', TAGS));
  assert.equal(gh.read('index.html'), page('Home', TAGS));
  assert.equal(gh.commits.get(gh.head()).parents.length, 1);
  assert.notEqual(gh.head(), first);
  assert.match(gh.commits.get(gh.head()).message, /1 page now loads the editor/);
});

test('prepare: a page keeps its line endings and its byte-order mark, and a page that is not UTF-8 text is left alone and named', { skip: d1Skip }, async () => {
  const crlf = '﻿<html>\r\n<body>\r\n\t<p>café</p>\r\n\t</body>\r\n</html>\r\n';
  const latin1 = Buffer.from('<html><body><p>caf\xe9</p></body></html>', 'latin1');
  const { gh, env, handler } = world({ 'index.html': crlf, 'old.html': latin1, 'inline.html': '<html><body><p>x</p></body></html>' });
  await withFetch(handler, async () => {
    const seen = await (await look(env)).json();
    assert.deepEqual(seen.pages.skipped, [{ path: 'old.html', why: 'not_text' }]);
    assert.equal((await press(env)).status, 200);
  });
  const tree = gh.trees.get(gh.commits.get(gh.head()).tree);
  assert.equal(gh.read('index.html'), `﻿<html>\r\n<body>\r\n\t<p>café</p>\r\n\t${KILN_TAGS[0]}\r\n\t${KILN_TAGS[1]}\r\n\t</body>\r\n</html>\r\n`, 'the mark, the CRLFs and the indentation are kept');
  assert.deepEqual(gh.blobs.get(tree.get('index.html').sha).subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
  assert.deepEqual(gh.blobs.get(tree.get('old.html').sha), latin1, 'not one byte of it changed');
  assert.equal(gh.read('inline.html'), `<html><body><p>x</p>\n${KILN_TAGS[0]}\n${KILN_TAGS[1]}\n</body></html>`);
});

test('prepare: a site that a generator builds, or that has no pages, is refused with the reason and what to do, and nothing is written', { skip: d1Skip }, async () => {
  const cases = {
    built: [{ '.eleventy.js': 'module.exports = {}', 'src/index.njk': '<h1>Hi</h1>', 'public/robots.txt': '' }, /built by Eleventy/, true],
    no_pages: [{ 'README.md': '# club', 'public/index.html': page('In a build folder') }, /found no web pages/, false],
  };
  for (const [state, [files, sentence, command]] of Object.entries(cases)) {
    const { gh, env, handler } = world(files);
    const before = gh.head();
    await withFetch(handler, async (calls) => {
      const seen = await look(env);
      assert.equal(seen.status, 200, state);
      const body = await seen.json();
      assert.equal(body.ok, false, state);
      assert.equal(body.state, state);
      assert.match(body.error, sentence);
      assert.equal(body.command, command ? 'npx github:kilncms/kiln#release' : undefined, state);
      const pressed = await press(env);
      assert.equal(pressed.status, 409, state);
      assert.equal((await pressed.json()).code, state);
      assert.deepEqual(githubWrites(calls), [], state);
    });
    assert.equal(gh.head(), before, state);
    assert.equal(prepared(env).prepared_at, null, state);
  }
  // More pages than this takes on.
  const many = Object.fromEntries(Array.from({ length: MAX_PAGES + 1 }, (_, i) => [`p/${i}.html`, '<body></body>']));
  const big = world(many);
  await withFetch(big.handler, async (calls) => {
    const body = await (await look(big.env)).json();
    assert.equal(body.state, 'too_big');
    assert.match(body.error, new RegExp(`more than ${MAX_PAGES} pages`));
    assert.equal(calls.some(c => /\/git\/blobs\//.test(c.url)), false, 'and no page is read for nothing');
  });
});

test('prepare: only the signed-in owner of a site that may be edited can ask, and each refusal says why', { skip: d1Skip }, async () => {
  const files = { 'index.html': page('Home') };
  // Not signed in; a site of another account; a site that does not exist.
  let w = world(files);
  w.env.kiln_cloud.exec("INSERT INTO accounts (id, github_login, created_at) VALUES ('acct-2', 'bob', 1)");
  addSite(w.env, { id: 'site-2', account_id: 'acct-2', repo: 'bob/shop', origin: 'https://shop.example' });
  await withFetch(w.handler, async (calls) => {
    assert.equal((await ask(w.env, 'GET', '/cloud/sites/prepare?site=site-1', null, 'nobody')).status, 401);
    assert.equal((await ask(w.env, 'POST', '/cloud/sites/prepare', { id: 'site-1' }, 'nobody')).status, 401);
    for (const id of ['site-2', 'nope', '']) {
      const res = await press(w.env, id);
      assert.equal(res.status, 404, id);
      assert.equal((await res.json()).code, 'no_such_site');
    }
    assert.deepEqual(calls, [], 'GitHub is not even asked');
  });

  // A free trial that ran out: editing is off, and so is this.
  w = world(files, { site: { status: 'canceled' } });
  await withFetch(w.handler, async (calls) => {
    const res = await press(w.env);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.code, 'plan_ended');
    assert.match(body.error, /Subscribe/);
    assert.deepEqual(calls, []);
  });

  // The Kiln app is not on the repository: say so, with where to install it.
  w = world(files, { kv: { 'itok:ada/club': '' } });
  w.env.KILN.map.delete('itok:ada/club');
  await withFetch(w.handler, async () => {
    for (const res of [await look(w.env), await press(w.env)]) {
      assert.equal(res.status, 409);
      const body = await res.json();
      assert.equal(body.code, 'no_access');
      assert.match(body.install_url, /^https:\/\/github\.com\/apps\//);
    }
  });
  // …or it was removed after the token was handed out: GitHub answers 404.
  w = world(files);
  await withFetch(async () => undefined, async () => assert.equal((await (await press(w.env)).json()).code, 'no_access'));

  // A repository of an organisation the signed-in person may not change.
  const org = fakeGitHub({ repo: 'acme/site', files });
  const env = cloudEnv(fakeKV({ 'itok:acme/site': 'inst-token' }));
  addSite(env, { repo: 'acme/site' });
  await withFetch(async (url) => (url === 'https://api.github.com/repos/acme/site' ? new Response(JSON.stringify({ permissions: { push: false, admin: false } }), { status: 200 }) : org.handler(url)), async (calls) => {
    const res = await press(env);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'not_yours');
    assert.deepEqual(githubWrites(calls), []);
  });
  assert.equal(org.read('index.html'), page('Home'));
});

test('prepare: when the repository changes while Kiln is working, or the branch takes no direct change, nothing is changed and the answer says so', { skip: d1Skip }, async () => {
  // Someone pushes between Kiln's reading and its writing.
  const { gh, env, handler } = world({ 'index.html': page('Home') });
  let theirs = null;
  gh.onWrite((api) => { if (!theirs) theirs = api.commit({ 'index.html': page('Home, changed by the owner') }); });
  await withFetch(handler, async () => {
    const res = await press(env);
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'moved');
    assert.match(body.error, /Nothing was changed\. Please press the button again\./);
  });
  assert.equal(gh.head(), theirs, 'the branch is where the owner left it');
  assert.equal(gh.read('index.html'), page('Home, changed by the owner'));
  assert.equal(prepared(env).prepared_at, null);
  assert.equal(await env.KILN.get('preplock:site-1'), null, 'and the button works again at once');
  gh.onWrite(null);
  await withFetch(handler, async () => assert.equal((await press(env)).status, 200));
  assert.equal(gh.read('index.html'), page('Home, changed by the owner', TAGS));

  // A protected branch.
  const p = world({ 'index.html': page('Home') });
  const before = p.gh.head();
  await withFetch(async (url, init) => (init.method === 'PATCH' && /\/git\/refs\/heads\/main$/.test(url)
    ? new Response(JSON.stringify({ message: 'Repository rule violations found\n\nChanges must be made through a pull request.' }), { status: 422 })
    : p.handler(url, init)), async () => {
    const res = await press(p.env);
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'protected');
    assert.match(body.error, /main branch of ada\/club does not take a direct change/);
    assert.equal(body.command, 'npx github:kilncms/kiln#release');
  });
  assert.equal(p.gh.head(), before);
});

test('prepare: when Kiln\'s own files cannot be fetched, or GitHub fails part-way, the repository is left as it was', { skip: d1Skip }, async () => {
  const r = world({ 'index.html': page('Home') }, { release: { ...released, 'dist/kiln-editor.js': undefined } });
  const before = r.gh.head();
  await withFetch(r.handler, async (calls) => {
    const res = await press(r.env);
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.code, 'release');
    assert.match(body.error, /Nothing was changed/);
    assert.deepEqual(githubWrites(calls), [], 'nothing is written before every file is in hand');
  });
  assert.equal(r.gh.head(), before);

  for (const failing of ['/git/trees', '/git/commits']) {
    const g = world({ 'index.html': page('Home') });
    const was = g.gh.head();
    g.gh.failOn((method, p) => method === 'POST' && p === failing);
    await withFetch(g.handler, async () => {
      const res = await press(g.env);
      assert.equal(res.status, 502, failing);
      assert.equal((await res.json()).code, 'github', failing);
    });
    assert.equal(g.gh.head(), was, failing);
    assert.equal(g.gh.read('index.html'), page('Home'), failing);
    assert.equal(prepared(g.env).prepared_at, null, failing);
  }
  // A page GitHub will not hand over might be one that needs the two lines: nothing is written, and it is not called done.
  const h = world({ 'index.html': page('Home'), 'b.html': page('B') });
  h.gh.failOn((method, p) => method === 'GET' && /^\/git\/blobs\//.test(p));
  await withFetch(h.handler, async (calls) => {
    const res = await press(h.env);
    assert.equal(res.status, 502);
    assert.deepEqual(githubWrites(calls), []);
  });
});

test('prepare: two presses at once make one commit', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world({ 'index.html': page('Home') }, { kv: { 'preplock:site-1': '1' } });
  const before = gh.head();
  await withFetch(handler, async (calls) => {
    const res = await press(env);
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'busy');
    assert.match(body.error, /already making this change/);
    assert.deepEqual(githubWrites(calls), []);
    assert.equal((await look(env)).status, 200, 'looking is still allowed');
  });
  assert.equal(gh.head(), before);
});

test('prepare: a large site is sent to GitHub in several parts and arrives whole', { skip: d1Skip }, async () => {
  const filler = `<p>${'word '.repeat(60000)}</p>\n`;           // about 300 KB a page
  const files = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`p${i}.html`, page(`Page ${i}`, filler)]));
  const { gh, env, handler } = world(files);
  await withFetch(handler, async (calls) => {
    assert.equal((await press(env)).status, 200);
    const trees = calls.filter(c => c.method === 'POST' && /\/git\/trees$/.test(c.url));
    assert.ok(trees.length >= 3, `several tree requests (${trees.length})`);
    for (const t of trees) assert.ok(JSON.stringify(t.body).length < 1.6 * 1024 * 1024, 'none of them large');
  });
  for (let i = 0; i < 9; i++) assert.equal(gh.read(`p${i}.html`), page(`Page ${i}`, filler + TAGS), `p${i}.html`);
  assert.equal(gh.commits.get(gh.head()).parents.length, 1, 'and it is still one commit');
});

test('prepare: on a database the migration has not reached, Kiln is still added and the dashboard still loads', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world({ 'index.html': page('Home') }, { env: { d1: { upTo: 2 } } });
  await withFetch(handler, async () => {
    assert.equal((await press(env)).status, 200);
    const me = await ask(env, 'GET', '/cloud/me');
    assert.equal(me.status, 200);
    assert.equal((await me.json()).sites[0].prepared_at, null);
    assert.equal((await (await look(env)).json()).state, 'prepared');
  });
  assert.equal(gh.read('index.html'), page('Home', TAGS));
});

test('prepare: the service adds what the setup tool adds (the same two lines, the same sign-in page, the same folders left alone)', () => {
  const cli = readFileSync(path.join(ROOT, 'cli', 'index.mjs'), 'utf8');
  const tags = cli.match(/const KILN_TAGS = \[(.+?)\];/)[1];
  assert.deepEqual(Function(`return [${tags}]`)(), KILN_TAGS);
  const signIn = cli.match(/writeFileSync\(signIn, react\?\.signIn\.text \|\| `([\s\S]+?)`\);/)[1];
  assert.equal(signIn, KILN_PAGE);
  // functions/ is left alone by both only when it holds programs (runsFunctions, tried further down)
  const list = (name) => Function('runsFunctions', 'root', `return ${cli.match(new RegExp(`const ${name} = (\\[.+\\]);`))[1]}`)(() => false, '.');
  const never = list('NEVER').filter(d => d !== '.git'), notAtTop = list('NOT_AT_TOP');
  assert.ok(never.includes('node_modules') && notAtTop.includes('public'));
  for (const dir of [...never, ...notAtTop]) assert.equal(isSitePage(`${dir}/index.html`), false, dir);
  for (const dir of never) assert.equal(isSitePage(`blog/${dir}/index.html`), false, `blog/${dir}`);
  // names that are also ordinary words in a site's addresses are folders of pages below the top
  for (const dir of notAtTop) assert.equal(isSitePage(`lists/${dir}/index.html`), true, `lists/${dir}`);
  const config = cli.match(/writeFileSync\(cfgFile, `([\s\S]+?)`\);/)[1];
  const fromCli = config.replace("'${repo}'", "'ada/club'").replace("'${workerUrl}'", "'https://auth.kilncms.com'").replace(/\$\{isSource[\s\S]+?: ''\}/, '');
  assert.equal(kilnConfigFile({ repo: 'ada/club', branch: 'main', worker: 'https://auth.kilncms.com' }), fromCli);

  assert.equal(isSitePage('index.html'), true);
  assert.equal(isSitePage('blog/2026/post.html'), true);
  for (const p of ['kiln.html', 'members-login.html', 'a/kiln.html', '.hidden.html', '.well-known/x.html', 'README.md', 'index.htm', 'INDEX.HTML']) assert.equal(isSitePage(p), false, p);
  // The settings file cannot be broken out of by a branch's name.
  assert.match(kilnConfigFile({ repo: 'a/b', branch: "it's", worker: 'https://w.example' }), /branch: 'it\\'s',/);
  assert.equal(withKilnTags(page('x', TAGS)).state, 'already');
  assert.equal(withKilnTags('<p>no body</p>').state, 'no-body');
  const half = withKilnTags(`<body>\n${KILN_TAGS[0]}\n</body>`);
  assert.equal(half.html, `<body>\n${KILN_TAGS[0]}\n${KILN_TAGS[1]}\n</body>`, 'the settings line is not repeated');
});

test('the route the copying job answers on is counted for the address too, since it takes no sign-in', async () => {
  let asked = 0;
  const env = { KILN: fakeKV(), RL: { limit: async ({ key }) => { asked++; assert.equal(key, '203.0.113.9'); return { success: false }; } } };
  const res = await worker.fetch(new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.9', 'Content-Type': 'application/json' }, body: '{}' }), env);
  assert.equal(res.status, 429);
  assert.equal(asked, 1);
  // And the look at which repositories Kiln's app can reach, which asks GitHub each time.
  const look = await worker.fetch(new Request('https://worker.example/cloud/github?repo=ada/club', { headers: { 'CF-Connecting-IP': '203.0.113.9', Authorization: 'Bearer tok' } }), env);
  assert.equal(look.status, 429);
  assert.equal(asked, 2);
});

test('prepare: one address cannot ask the dashboard\'s repository routes over and over', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world({ 'index.html': page('Home') });
  let left = 2;
  env.RL = { limit: async ({ key }) => { assert.equal(key, '203.0.113.9'); return { success: left-- > 0 }; } };
  const from = (pathname, method = 'GET', body) => worker.fetch(new Request(`https://worker.example${pathname}`, {
    method, headers: { Authorization: 'Bearer tok', 'CF-Connecting-IP': '203.0.113.9', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }), env);
  const before = gh.head();
  await withFetch(handler, async (calls) => {
    assert.equal((await from('/cloud/sites/prepare?site=site-1')).status, 200);
    assert.equal((await from('/cloud/sites/firstpass?site=site-1')).status, 200);
    for (const [pathname, method, body] of [['/cloud/sites/prepare', 'POST', { id: 'site-1' }], ['/cloud/sites/check?site=site-1', 'GET'], ['/cloud/sites/update?site=site-1', 'GET']]) {
      const n = calls.length;
      const res = await from(pathname, method, body);
      assert.equal(res.status, 429, pathname);
      assert.equal(calls.length, n, `${pathname}: nothing is read once the limit is reached`);
    }
    left = 5;
    assert.equal((await from('/cloud/me')).status, 200, 'the account page itself is not held back');
  });
  assert.equal(gh.head(), before);
});


// ─── A site Kiln hosts: the same button also adds the character-set line ─────

const CHARSET = '<meta charset="utf-8">';
const HOSTING = { HOSTING_ACCOUNT_ID: 'cf-account', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
const TEMPLATE = '<!doctype html>\n<html>\n<head>\n  <title>{{title}}</title>\n</head>\n<body>\n  <h1 data-cms="page_title">{{title}}</h1>\n</body>\n</html>\n';
const CARD = '<li><a href="{{href}}">{{title}}</a></li>\n';
/** Put site-1 on Kiln's hosting, as a site that went up some time ago. */
const hostIt = (env) => env.kiln_cloud.prepare('INSERT INTO hosting (site_id, name, url, state, created_at, updated_at) VALUES (?,?,?,?,?,?)')
  .bind('site-1', 'club', 'https://club.kiln-sites.workers.dev', 'live', 5, 5).run();
const lastCommits = (gh, n) => [...gh.commits.values()].slice(-n);
const SITE_FILES = {
  'index.html': page('Home'),
  'about/index.html': page('About'),
  'named.html': page('Named').replace('<head>', `<head>${CHARSET}`),     // says so already
  '_templates/page.html': TEMPLATE,
  '_templates/post-card.html': CARD,                                       // a piece of a page: never touched
};

test('prepare, hosted: a site that already has Kiln is offered the character-set line for its pages and templates, and one press adds it as one commit', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world(SITE_FILES, { env: HOSTING });
  await withFetch(handler, async (calls) => {
    // The site went on Kiln's hosting with Kiln on every page, before page templates were given the line.
    assert.equal((await press(env)).status, 200);
    await hostIt(env);
    const before = gh.head();
    const n = calls.length;
    const seen = await (await look(env)).json();
    assert.equal(seen.ok, true);
    assert.equal(seen.state, 'ready', 'there is something for the button to do');
    assert.equal(seen.pages.add, 0, 'and it is not Kiln that is missing');
    assert.deepEqual(seen.files.add, []);
    assert.deepEqual(seen.charset, {
      state: 'ready', pages: 2, page_names: ['about/index.html', 'index.html'], templates: 1, template_names: ['_templates/page.html'], no_head: [],
      sentence: `2 pages and 1 page template do not say which character set they are written in. Kiln's hosting does not say it for a page, so letters such as é and curly quotes can show as other letters. Kiln will add the line ${CHARSET} at the top of the head of each.`,
    });
    assert.deepEqual(githubWrites(calls.slice(n)), [], 'looking writes nothing');
    assert.equal(gh.head(), before);

    const res = await press(env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.state, 'done');
    assert.equal(body.charset.state, 'done');
    assert.equal(body.charset.sentence, '2 pages and 1 page template now say which character set they are written in.');
    assert.equal(body.commit.sha, gh.head());
    assert.deepEqual(body.charset.commit, body.commit);
    const [commit] = lastCommits(gh, 1);
    assert.deepEqual(commit.parents, [before], 'one commit');
    assert.match(commit.message, /^Say which character set each page is written in\n\n2 pages now say they are written in UTF-8 .* 1 page template now says so too, .* Added for ada from the dashboard \(via Kiln\)$/);
    assert.equal(commit.author.name, 'ada');
    assert.match(gh.read('index.html'), /<head><meta charset="utf-8"><title>Home<\/title>/);
    assert.match(gh.read('about/index.html'), /<head><meta charset="utf-8"><title>About<\/title>/);
    assert.match(gh.read('_templates/page.html'), /<head>\n  <meta charset="utf-8">\n  <title>\{\{title\}\}<\/title>/, 'on a line of its own, first in the head');
    assert.equal(gh.read('_templates/post-card.html'), CARD, 'a piece of a page is left as it is');
    assert.equal(gh.read('named.html').split('charset').length - 1, 1, 'a page that says so already is not given the line twice');

    // Nothing is left to do, and pressing again changes nothing.
    const after = await (await look(env)).json();
    assert.equal(after.state, 'prepared');
    assert.equal(after.charset.state, 'nothing');
    assert.equal(after.charset.sentence, 'Every page that can say which character set it is written in already says so.');
    const m = calls.length;
    assert.equal((await (await press(env)).json()).state, 'prepared');
    assert.deepEqual(githubWrites(calls.slice(m)), []);
  });
});

test('prepare, hosted: only a page template is missing the line, and the preview and the commit say so', { skip: d1Skip }, async () => {
  const named = (title) => page(title).replace('<head>', `<head>${CHARSET}`);
  const { gh, env, handler } = world({ 'index.html': named('Home'), '_templates/page.html': TEMPLATE, '_templates/post.html': '<body><h1>{{title}}</h1></body>\n' }, { env: HOSTING });
  await withFetch(handler, async () => {
    await press(env);
    await hostIt(env);
    const seen = await (await look(env)).json();
    assert.equal(seen.state, 'ready');
    assert.equal(seen.charset.pages, 0);
    assert.equal(seen.charset.templates, 1);
    assert.deepEqual(seen.charset.no_head, ['_templates/post.html']);
    assert.match(seen.charset.sentence, /^1 page template does not say which character set it is written in\. .* 1 file has no head for the line to go in, and is left as it is: _templates\/post\.html\.$/);
    const before = gh.read('_templates/post.html');
    assert.equal((await (await press(env)).json()).charset.state, 'done');
    assert.match(lastCommits(gh, 1)[0].message, /\n\n1 page template now says it is written in UTF-8/);
    assert.equal(gh.read('_templates/post.html'), before);
    assert.equal((await (await look(env)).json()).state, 'prepared', 'a file with no head does not keep the button offering');
  });
});

test('prepare, hosted: a site with neither Kiln nor the line gets both with one press, each as its own commit', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world(SITE_FILES, { env: HOSTING });
  await hostIt(env);
  const before = gh.head();
  await withFetch(handler, async () => {
    const seen = await (await look(env)).json();
    assert.equal(seen.state, 'ready');
    assert.equal(seen.pages.add, 3);
    assert.equal(seen.charset.pages, 2);
    assert.equal(seen.charset.templates, 1);
    const body = await (await press(env)).json();
    assert.equal(body.state, 'done');
    assert.equal(body.charset.state, 'done');
    const [kiln, line] = lastCommits(gh, 2);
    assert.deepEqual(kiln.parents, [before]);
    assert.equal(body.commit.sha, line.parents[0], 'the commit that added Kiln, and the line on top of it');
    assert.equal(body.charset.commit.sha, gh.head());
    assert.match(line.message, /^Say which character set each page is written in/);
    assert.deepEqual([kiln.author.name, line.author.name], ['ada', 'ada']);
    assert.ok(gh.read('index.html').includes(CHARSET) && gh.read('index.html').includes(KILN_TAGS[1]));
    assert.ok(gh.read('_templates/page.html').includes(CHARSET));
    assert.equal(prepared(env).prepared_commit, body.commit.sha);
    assert.equal((await (await look(env)).json()).state, 'prepared');
  });
});

test('prepare, hosted: when the line cannot be added, Kiln is added all the same, the answer says so, and the button offers the line again', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world(SITE_FILES, { env: HOSTING });
  await hostIt(env);
  await withFetch(handler, async () => {
    let commits = 0;
    gh.failOn((method, p) => method === 'POST' && p === '/git/commits' && ++commits === 2);   // GitHub breaks at the second commit
    const res = await press(env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.state, 'done');
    assert.equal(body.commit.sha, gh.head(), 'Kiln was added');
    assert.equal(body.charset.state, 'not_done');
    assert.equal(body.charset.code, 'github');
    assert.equal(body.charset.error, 'GitHub did not answer just now, so the pages were left as they are.');
    assert.equal(gh.read('index.html').includes(CHARSET), false);
    gh.failOn(() => false);
    assert.equal((await (await look(env)).json()).state, 'ready');
    // With Kiln already there, a failure is the button's own answer.
    gh.failOn((method, p) => method === 'POST' && p === '/git/commits');
    const again = await press(env);
    assert.equal(again.status, 502);
    assert.equal((await again.json()).error, 'GitHub did not answer just now, so the pages were left as they are.');
    gh.failOn(() => false);
    assert.equal((await (await press(env)).json()).charset.state, 'done');
    assert.ok(gh.read('index.html').includes(CHARSET));
  });
});

test('prepare, not hosted: a site Kiln does not host is asked and told exactly what it was before', { skip: d1Skip }, async () => {
  for (const [why, env0, host] of [
    ['hosting is on, and this site is not on it', HOSTING, false],
    ['the site has a hosting row, and hosting is switched off', {}, true],
    ['neither', {}, false],
  ]) {
    const plain = world(SITE_FILES);
    const w = world(SITE_FILES, { env: env0 });
    if (host) await hostIt(w.env);
    const run = async (x) => withFetch(x.handler, async (calls) => {
      const out = [await (await look(x.env)).json(), await (await press(x.env)).json(), await (await look(x.env)).json(), await (await press(x.env)).json()];
      return { out, asked: calls.filter(c => c.url.startsWith('https://api.github.com/')).map(c => `${c.method} ${c.url.replace(/[0-9a-f]{40}/g, 'SHA')}`) };
    });
    const [a, b] = [await run(plain), await run(w)];
    const still = (o) => JSON.parse(JSON.stringify(o).replace(/[0-9a-f]{40}/g, 'SHA'));
    assert.deepEqual(still(b.out), still(a.out), why);
    assert.deepEqual(b.asked, a.asked, `${why}: the same requests to GitHub, no more`);
    assert.equal(b.out.some(o => 'charset' in o), false, why);
    assert.equal(b.out[2].state, 'prepared', why);
    assert.equal(w.gh.read('index.html').includes(CHARSET), false, why);
    assert.equal(w.gh.read('_templates/page.html').includes(CHARSET), false, why);
  }
});

test('prepare, hosted: the pages are read once for both questions', { skip: d1Skip }, async () => {
  const plain = world(SITE_FILES);
  const hosted = world(SITE_FILES, { env: HOSTING });
  await hostIt(hosted.env);
  const reads = async (x) => withFetch(x.handler, async (calls) => { await look(x.env); return calls.filter(c => c.url.startsWith('https://api.github.com/')).length; });
  assert.equal(await reads(hosted), await reads(plain));
});

// ─── A site Astro builds ──────────────────────────────────────────────────────
//
// test/fixtures/astro-site is the test repository erikkwilder/kiln-e2e-astro
// without Kiln's files and without the two lines in its one template. (Its
// package-lock.json and its empty .kiln-e2e marker are left out: they play no
// part.) test/fixtures/astro-site-with-kiln holds the three text files that
// repository has for Kiln, as they stand there.

const folder = (dir) => {
  const out = {};
  (function walk(d) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f); else out[path.relative(dir, f).split(path.sep).join('/')] = readFileSync(f, 'utf8');
    }
  })(dir);
  return out;
};
const ASTRO_SITE = folder(path.join(ROOT, 'test', 'fixtures', 'astro-site'));
const WITH_KILN = folder(path.join(ROOT, 'test', 'fixtures', 'astro-site-with-kiln'));
const HELPER = readFileSync(path.join(ROOT, 'integrations', 'astro', 'index.mjs'));
const astroRelease = { ...released, 'integrations/astro/index.mjs': HELPER };
const ASTRO_ADDS = ['public/assets/kiln.js', 'public/assets/kiln-editor.js', 'public/assets/kiln-features.js', 'public/assets/kiln-config.js', 'public/kiln.html', 'public/_headers', 'src/lib/kiln-astro.mjs'];
const NO_LAYOUT = "Kiln could not find the file that ends your pages (a layout with a closing body tag) in the src folder. Nothing was changed. Ask the person who built the site to run the setup tool in the site's folder.";
const UNUSUAL = "This site is set up in a way Kiln does not add itself to from here yet. Nothing was changed. Ask the person who built the site to run the setup tool in the site's folder.";
const AFTER_OWN_HOST = "Kiln is in your repository. Your host is building the site again, which usually takes a minute or two. Then open your site's address with /kiln at the end and sign in.";
const AFTER_ALWAYS = 'Nothing on your pages can be edited yet. The person who built the site adds one line for each part you want to edit, and the setup guide shows how.';

test('prepare, Astro: looking names the files and the layout file and writes nothing, one press gives the test repository its own tree, file for file, and a second press changes nothing', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world(ASTRO_SITE, { release: astroRelease });
  const before = gh.head(), commitsBefore = gh.commits.size;
  await withFetch(handler, async (calls) => {
    const seen = await (await look(env)).json();
    assert.equal(seen.ok, true);
    assert.equal(seen.state, 'ready');
    assert.equal(seen.generator, 'Astro');
    assert.deepEqual(seen.astro, {
      public_dir: 'public',
      layouts: { already: 0, add: 1, add_names: ['src/pages/index.astro'] },
      before: 'Astro builds this site. Kiln will add its own files to the public folder and two lines to your layout file, src/pages/index.astro. Your pages and your words stay as they are. Press Add Kiln to make this change.',
    });
    assert.deepEqual(seen.files, { add: ASTRO_ADDS, kept: [] });
    assert.equal(seen.pages.add, 0, 'a layout file is not counted as a page');
    assert.deepEqual(githubWrites(calls), []);
    assert.equal(gh.head(), before);

    const pressed = await press(env);
    assert.equal(pressed.status, 200);
    const done = await pressed.json();
    assert.equal(done.state, 'done');
    assert.deepEqual(done.astro.after, [AFTER_OWN_HOST, AFTER_ALWAYS]);
    assert.equal(done.astro.guide, 'https://kilncms.com/docs');
    assert.equal(done.charset, undefined);
    assert.equal(done.commit.sha, gh.head());
  });
  // One commit, and the tree is the test repository's own.
  assert.equal(gh.commits.size, commitsBefore + 1);
  assert.match(lastCommits(gh, 1)[0].message, /^Add Kiln to this site\n\n1 layout file now loads the editor, so every page built from it does too\. Added from the Kiln dashboard by /);
  assert.deepEqual(gh.paths(), [...Object.keys(ASTRO_SITE), ...ASTRO_ADDS].sort());
  for (const [p, text] of Object.entries(ASTRO_SITE)) if (p !== 'src/pages/index.astro') assert.equal(gh.read(p), text, `${p} is as it was`);
  assert.equal(gh.read('public/kiln.html'), WITH_KILN['public/kiln.html']);
  assert.equal(gh.read('public/assets/kiln-config.js'),
    WITH_KILN['public/assets/kiln-config.js'].replace('erikkwilder/kiln-e2e-astro', 'ada/club').replace('https://kiln-auth-staging.erikkwilder.workers.dev', 'https://worker.example'),
    'the settings are the test repository\'s, but for the repository and the service they name');
  // The two lines are the tool's, at the place and the indentation the tool
  // gives them. In the test repository they were indented by hand, and that
  // is the only difference.
  assert.equal(gh.read('src/pages/index.astro'), ASTRO_SITE['src/pages/index.astro'].replace('</body>', `${ASTRO_TAGS.join('\n')}\n</body>`));
  assert.equal(gh.read('src/pages/index.astro'), WITH_KILN['src/pages/index.astro'].replace(/^[ \t]+(<script is:inline )/gm, '$1'));
  assert.equal(gh.read('src/lib/kiln-astro.mjs'), HELPER.toString('utf8'));
  assert.equal(gh.read('public/_headers'), released['templates/_headers'].toString('utf8'));
  assert.equal(gh.read('public/assets/kiln.js'), released['dist/kiln.js'].toString('utf8'));
  assert.ok(prepared(env).prepared_at);

  const after = gh.head();
  await withFetch(handler, async (calls) => {
    const again = await press(env);
    assert.equal(again.status, 200);
    const body = await again.json();
    assert.equal(body.state, 'prepared');
    assert.deepEqual(body.astro, { public_dir: 'public', layouts: { already: 1, add: 0, add_names: [] } });
    assert.deepEqual(githubWrites(calls), []);
  });
  assert.equal(gh.head(), after);
});

test('prepare, Astro: a site with no layout, or one set up in a way Kiln does not take on from here, is told so and what to do, and nothing is written', { skip: d1Skip }, async () => {
  const settings = (inner) => ({ ...ASTRO_SITE, 'astro.config.mjs': `import { defineConfig } from 'astro/config';\nexport default defineConfig({ ${inner} });\n` });
  const many = Object.fromEntries(Array.from({ length: MAX_ASTRO_FILES + 1 }, (_, i) => [`src/components/C${i}.astro`, '<p>x</p>']));
  const cases = {
    'no file closes the body': [{ ...ASTRO_SITE, 'src/pages/index.astro': '---\n---\n<h1>Hi</h1>\n' }, 'astro_no_layout', NO_LAYOUT],
    'no .astro file at all': [{ 'astro.config.mjs': 'export default {}', 'src/pages/index.md': '# Hi', 'public/robots.txt': 'x' }, 'astro_no_layout', NO_LAYOUT],
    'a base is set': [settings("base: '/docs'"), 'astro_unusual', UNUSUAL],
    'the source folder is moved': [settings("srcDir: './app'"), 'astro_unusual', UNUSUAL],
    'the build folder is moved': [settings("outDir: './build'"), 'astro_unusual', UNUSUAL],
    'the public folder is outside the site': [settings("publicDir: '../shared'"), 'astro_unusual', UNUSUAL],
    'the public folder is not a plain name': [settings('publicDir: folder'), 'astro_unusual', UNUSUAL],
    'more .astro files than this reads': [{ ...ASTRO_SITE, ...many }, 'astro_unusual', UNUSUAL],
  };
  for (const [name, [files, state, sentence]] of Object.entries(cases)) {
    const { gh, env, handler } = world(files, { release: astroRelease });
    const before = gh.head();
    await withFetch(handler, async (calls) => {
      const seen = await look(env);
      assert.equal(seen.status, 200, name);
      const body = await seen.json();
      assert.equal(body.ok, false, name);
      assert.equal(body.state, state, name);
      assert.equal(body.error, sentence, name);
      assert.equal(body.command, 'npx github:kilncms/kiln#release', name);
      const pressed = await press(env);
      assert.equal(pressed.status, 409, name);
      const said = await pressed.json();
      assert.equal(said.code, state, name);
      assert.equal(said.error, sentence, name);
      assert.deepEqual(githubWrites(calls), [], name);
    });
    assert.equal(gh.head(), before, name);
    assert.equal(prepared(env).prepared_at, null, name);
  }
});

test('prepare, Astro: a public folder named in the settings is used, every layout gets the two lines, and a file that is already there is never replaced', { skip: d1Skip }, async () => {
  const layout = '---\n---\n<html>\n  <body>\n    <slot />\n  </body>\n</html>\n';
  const mine = '/*\n  X-Mine: yes\n';
  const theirs = "window.KILN = { repo: 'ada/club', branch: 'main', worker: 'https://other.example', mode: 'source', adapter: 'astro' };\n";
  const page = "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>Hi</h1></Base>\n";
  const { gh, env, handler } = world({
    ...ASTRO_SITE,
    // a setting that is only talked about in a comment does not count
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\n// base: '/x' is how a sub-folder would be named, see https://docs.astro.build\nexport default defineConfig({ publicDir: './static' });\n",
    'src/layouts/Base.astro': layout, 'src/layouts/Wide.astro': layout, 'src/pages/index.astro': page,
    'static/_headers': mine, 'static/assets/kiln-config.js': theirs,
  }, { release: astroRelease });
  await withFetch(handler, async () => {
    const seen = await (await look(env)).json();
    assert.equal(seen.state, 'ready');
    assert.equal(seen.astro.public_dir, 'static');
    assert.deepEqual(seen.astro.layouts, { already: 0, add: 2, add_names: ['src/layouts/Base.astro', 'src/layouts/Wide.astro'] });
    assert.equal(seen.astro.before, 'Astro builds this site. Kiln will add its own files to the static folder and two lines to each of your 2 layout files, src/layouts/Base.astro and src/layouts/Wide.astro. Your pages and your words stay as they are. Press Add Kiln to make this change.');
    assert.deepEqual(seen.files, { add: ['static/assets/kiln.js', 'static/assets/kiln-editor.js', 'static/assets/kiln-features.js', 'static/kiln.html', 'src/lib/kiln-astro.mjs'], kept: ['static/assets/kiln-config.js', 'static/_headers'] });
    assert.equal(seen.other_worker, 'https://other.example');
    assert.equal((await press(env)).status, 200);
  });
  const withLines = `---\n---\n<html>\n  <body>\n    <slot />\n  ${ASTRO_TAGS[0]}\n  ${ASTRO_TAGS[1]}\n  </body>\n</html>\n`;
  assert.equal(gh.read('src/layouts/Base.astro'), withLines);
  assert.equal(gh.read('src/layouts/Wide.astro'), withLines);
  assert.equal(gh.read('src/pages/index.astro'), page, 'a page that closes no body is left as it is');
  assert.equal(gh.read('static/_headers'), mine);
  assert.equal(gh.read('static/assets/kiln-config.js'), theirs);
  assert.equal(gh.read('static/kiln.html'), KILN_PAGE);
  assert.equal(gh.paths().some(p => p.startsWith('public/')), false, 'nothing goes to a folder Astro does not copy');
  assert.match(lastCommits(gh, 1)[0].message, /2 layout files now load the editor, so every page built from them does too\./);
});

test('prepare, Astro: the service writes what the setup tool writes (the same two lines, the same settings, the same helper in the same place)', () => {
  const cli = readFileSync(path.join(ROOT, 'cli', 'index.mjs'), 'utf8');
  assert.deepEqual(Function('KILN_TAGS', `return ${cli.match(/const ASTRO_TAGS = (.+?);\n/)[1]}`)(KILN_TAGS), ASTRO_TAGS);
  const config = cli.match(/writeFileSync\(cfgFile, `([\s\S]+?)`\);/)[1];
  const fromCli = config.replace("'${repo}'", "'ada/club'").replace("'${workerUrl}'", "'https://auth.kilncms.com'")
    .replace(/\$\{isSource \? `([^`]+)` : ''\}/, (_, lines) => lines.replace('${siteMode.adapter}', 'astro').replace(/\\n/g, '\n'));
  assert.equal(kilnConfigFile({ repo: 'ada/club', branch: 'main', worker: 'https://auth.kilncms.com', mode: 'source', adapter: 'astro' }), fromCli);
  assert.ok(cli.includes("path.join('src', 'lib', 'kiln-astro.mjs')") && cli.includes(ASTRO_HELPER[1]));
  assert.equal(ASTRO_HELPER[0], 'src/lib/kiln-astro.mjs');
  // A plain site's settings say nothing of a mode.
  assert.doesNotMatch(kilnConfigFile({ repo: 'ada/club', branch: 'main', worker: 'https://auth.kilncms.com' }), /mode|adapter/);
});

test('prepare, Astro on Kiln\'s hosting: Kiln is added the same way, nothing is said of a host building the site, and no character-set line is asked for', { skip: d1Skip }, async () => {
  const { gh, env, handler } = world(ASTRO_SITE, { env: HOSTING, release: astroRelease });
  await hostIt(env);
  await withFetch(handler, async () => {
    const seen = await (await look(env)).json();
    assert.equal(seen.state, 'ready');
    assert.equal(seen.charset, undefined);
    const done = await (await press(env)).json();
    assert.equal(done.state, 'done');
    assert.deepEqual(done.astro.after, ['Kiln is in your repository.', AFTER_ALWAYS]);
    assert.equal(done.charset, undefined);
  });
  assert.deepEqual(gh.paths(), [...Object.keys(ASTRO_SITE), ...ASTRO_ADDS].sort());
});

test('a site whose pages are all in one folder is not given an editor its host would not find', async () => {
  const { servedFolder, sitePagesOf } = await import('../worker/prepare.js');
  assert.equal(servedFolder(['README.md', 'docs/index.html', 'docs/menu/index.html', 'docs/style.css']), 'docs');
  assert.equal(servedFolder(['website/index.html', 'website/about.html']), 'website');
  assert.equal(servedFolder(['index.html', 'docs/index.html']), null, 'served from the top');
  assert.equal(servedFolder(['en/index.html', 'en/about.html']), null, 'a language is part of the address');
  assert.equal(servedFolder(['shop/index.html', '_redirects']), null, 'the top sends people there');
  assert.equal(servedFolder(['docs/index.html', 'assets/kiln-config.js']), null, 'Kiln is there already');
  assert.equal(servedFolder(['docs/menu.html', 'docs/about.html']), null, 'no home page of its own');
  assert.equal(servedFolder(['docs/index.html', 'docs/assets/kiln-config.js']), null, 'Kiln is there already, in the folder');
  assert.deepEqual(sitePagesOf(['index.html', 'functions/index.html']), ['index.html', 'functions/index.html']);
  assert.deepEqual(sitePagesOf(['index.html', 'functions/mail/welcome.html', 'functions/api/send.js']), ['index.html']);
});
