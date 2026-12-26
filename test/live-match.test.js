// The live-site check (live-match.js): before a GitHub site is added, whether the live home page's words are in the
// files Kiln would change. With fakes: a plain site that matches, a repository holding an app and a website where the
// live words are in the website's build script but Kiln would change the app's page, a page that does not answer, a
// site Astro builds, and the look itself (`live_match`, still writing nothing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VITE, HERO_AND_FEATURES } from './react-sites.js';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../worker/index.js';
import { livePieces, compareLive, liveMatch, homeOf } from '../worker/live-match.js';
import { forgetHostSignals } from '../worker/host-signals.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, d1Skip } from './d1-fake.js';

const HOME = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Oak Street Bakery</title><style>body{color:#222}</style></head>
<body>
  <nav><a href="/">Home</a> <a href="/menu.html">Menu</a></nav>
  <h1>Fresh bread on Oak Street since 1998</h1>
  <p>We bake sourdough, rye and seeded loaves every morning before six.</p>
  <p>Order a cake for your party at least three days ahead &amp; we will have it ready.</p>
  <footer>Oak Street Bakery &middot; 12 Oak Street, open Tuesday to Sunday</footer>
  <script>console.log("Not words of the page at all, really not")</script>
</body>
</html>
`;
const MENU = '<!doctype html><html><head><title>Menu</title></head><body><h1>Our breads and cakes, priced by the loaf</h1></body></html>\n';
const ready = (changes, more = {}) => ({ state: 'ready', branch: 'main', changes, pages: { total: changes.length, already: 0, skipped: [] }, ...more });
const page = (text, status = 200) => Promise.resolve({ status, url: 'https://oak.example/', text });

test('the live page: its title and its longer lines, not its scripts, styles or short links', () => {
  const p = livePieces(HOME);
  assert.equal(p.title, 'oak street bakery');
  assert.deepEqual(p.lines, [
    'fresh bread on oak street since 1998',
    'we bake sourdough, rye and seeded loaves every morning before six.',
    'order a cake for your party at least three days ahead & we will have it ready.',
    'oak street bakery · 12 oak street, open tuesday to sunday',
  ]);
});

test('a plain site whose live home page is its index.html: match, and the file is named', async () => {
  const out = await liveMatch({ origin: 'https://oak.example', page: page(HOME), plan: ready([{ path: 'menu.html', text: MENU }, { path: 'index.html', text: HOME }]) });
  assert.equal(out.state, 'match');
  assert.equal(out.file, 'index.html');
  assert.equal(out.address, 'https://oak.example');
  assert.equal(out.title_found, true);
  assert.equal(out.found, 4);
});

test('the same words written differently in the file (entities, line breaks, inline tags) still match', () => {
  const file = '<html><head><title>Oak Street Bakery</title></head><body><h1>Fresh bread on\n   Oak Street since&nbsp;1998</h1><p>We bake <em>sourdough</em>, rye and seeded loaves every morning before six.</p></body></html>';
  const live = '<html><head><title>Something else entirely</title></head><body><h1>Fresh bread on Oak Street since 1998</h1><p>We bake sourdough, rye and seeded loaves every morning before six.</p><p>A third line that is not in the file anywhere.</p></body></html>';
  assert.equal(compareLive(live, [{ path: 'index.html', text: file }]).state, 'match');
});

test('an app and a website in one repository: the live words are in website/, Kiln would change src/app.html: differs', async () => {
  // The app's page is a shell its framework fills in; the website is written out by a build script Kiln does not change.
  const appShell = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8" />\n%app.head%\n</head>\n<body>\n<div style="display: contents">%app.body%</div>\n</body>\n</html>\n';
  const buildScript = "const page = (body) => `<!doctype html><title>Oak Street Bakery</title><body>${body}</body>`;\nwrite('index.html', page(`<h1>Fresh bread on Oak Street since 1998</h1><p>We bake sourdough, rye and seeded loaves every morning before six.</p>`));\n";
  const plan = ready([{ path: 'src/app.html', text: appShell }]);
  const out = await liveMatch({ origin: 'https://oak.example', page: page(HOME), plan });
  assert.equal(out.state, 'differs');
  assert.equal(out.file, 'src/app.html', 'the file Kiln would change is named');
  assert.equal(out.found, 0);
  assert.equal(out.checked, 4);
  // Had Kiln been going to change the website's own page, it would be a match: the check is about Kiln's files only.
  assert.equal(compareLive(HOME, [{ path: 'website/build.mjs', text: buildScript }]).state, 'match');
});

test('a live page that does not answer, answers with an error, or is not https: unknown, never differs', async () => {
  const plan = ready([{ path: 'index.html', text: MENU }]);
  for (const got of [{ problem: 'no_answer' }, { problem: 'slow' }, { problem: 'elsewhere', to: 'https://other.example' }, { status: 503, text: '' }, { problem: 'not_https' }]) {
    const out = await liveMatch({ origin: 'https://oak.example', page: Promise.resolve(got), plan });
    assert.deepEqual([out.state, out.why], ['unknown', 'not_reachable'], JSON.stringify(got));
  }
  const thrown = await liveMatch({ origin: 'https://oak.example', page: Promise.reject(new Error('x')), plan });
  assert.equal(thrown.state, 'unknown');
  assert.equal((await liveMatch({ origin: null, page: null, plan })).why, 'no_address');
  assert.equal((await liveMatch({ origin: 'https://oak.example', page: page(HOME), plan: { state: 'prepared', changes: [] } })).why, 'nothing_to_change');
});

test('too little to tell (a page drawn by scripts), pages Kiln has already, or a page that already loads Kiln', async () => {
  const shell = '<html><head><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
  assert.deepEqual([compareLive(shell, [{ path: 'index.html', text: MENU }]).state, compareLive(shell, [{ path: 'index.html', text: MENU }]).why], ['unknown', 'too_little']);
  // Kiln did not read again the pages that have it already, so "not there" is not certain.
  const some = await liveMatch({ origin: 'https://oak.example', page: page(HOME), plan: { ...ready([{ path: 'menu.html', text: MENU }]), pages: { total: 2, already: 1, skipped: [] } } });
  assert.equal(some.state, 'unknown');
  const live = HOME.replace('</body>', '<script src="/assets/kiln.js" defer></script></body>');
  assert.equal(compareLive(live, [{ path: 'src/app.html', text: MENU }]).state, 'match', 'Kiln is on the live page already');
});

test('a site Astro builds: the layout Kiln changes and the home page source are both compared', async () => {
  const layout = '---\nconst { title } = Astro.props;\n---\n<html><head><title>{title}</title></head><body><slot /><footer>Oak Street Bakery &middot; 12 Oak Street, open Tuesday to Sunday</footer></body></html>';
  const index = '---\nimport Base from "../layouts/Base.astro";\n---\n<Base title="Oak Street Bakery">\n  <h1>Fresh bread on Oak Street since 1998</h1>\n  <p>We bake sourdough, rye and seeded loaves every morning before six.</p>\n</Base>\n';
  const asked = [];
  const out = await withFetch(async (url) => {
    asked.push(url);
    if (url.endsWith('/contents/src/pages/index.astro?ref=main')) return new Response(index, { status: 200 });
    return undefined;
  }, () => liveMatch({ origin: 'https://oak.example', page: page(HOME), plan: { ...ready([{ path: 'src/layouts/Base.astro', text: layout }]), pages: undefined, astro: { publicDir: 'public', already: 0 } }, token: 't', repo: 'ada/oak' }));
  assert.equal(out.state, 'match');
  assert.equal(out.file, 'src/pages/index.astro');
  assert.equal(asked.length, 1, 'one request to GitHub for the home page source');
});

test('the home page among the files: the shallowest index.html', () => {
  assert.equal(homeOf(['blog/index.html', 'about.html', 'index.html']), 'index.html');
  assert.equal(homeOf(['src/app.html']), 'src/app.html');
  assert.equal(homeOf(['site/index.html', 'site/blog/index.html']), 'site/index.html');
});

// ─── The look ─────────────────────────────────────────────────────────────────

const APP_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');

/** Ada with the app on ada/club, a repository holding `files`, and a live site that answers `live` (or nothing). */
function world(files, live) {
  const env = cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', STRIPE_SECRET_KEY: '' });
  env.KILN.map.set('app:creds', JSON.stringify({ app_id: 1, slug: 'kiln-cms', client_id: 'cid', client_secret: 'sec', pk8: APP_KEY }));
  env.KILN.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_a' }));
  const blobs = Object.fromEntries(Object.keys(files).map((p, i) => [`blob${i}`, p]));
  const handler = async (url) => {
    let m;
    if (/\/app\/installations\/\d+\/access_tokens$/.test(url)) return jsonRes({ token: 'ghs_t' }, 201);
    if (/\/repos\/ada\/club\/installation$/.test(url)) return jsonRes({ id: 1 });
    if (/\/repos\/ada\/club$/.test(url)) return jsonRes({ id: 4242, full_name: 'ada/club', default_branch: 'main', permissions: { push: true } });
    if (/\/repos\/ada\/club\/git\/ref\/heads\/main$/.test(url)) return jsonRes({ object: { sha: 'head1' } });
    if (/\/repos\/ada\/club\/git\/commits\/head1$/.test(url)) return jsonRes({ tree: { sha: 'tree1' } });
    if (/\/repos\/ada\/club\/git\/trees\/tree1\?recursive=1$/.test(url)) return jsonRes({ truncated: false, tree: Object.entries(blobs).map(([sha, path]) => ({ path, type: 'blob', sha, mode: '100644', size: files[path].length })) });
    if ((m = /\/repos\/ada\/club\/git\/blobs\/(blob\d+)$/.exec(url))) return new Response(files[blobs[m[1]]], { status: 200 });
    if (url === 'https://club.example/') return live === undefined ? undefined : new Response(live, { status: 200, headers: { 'Content-Type': 'text/html' } });
    return undefined;
  };
  return { env, handler };
}
const look = (w, origin = 'https://club.example') => withFetch(w.handler, async (calls) => {
  const res = await worker.fetch(new Request(`https://worker.example/cloud/sites/look?repo=ada/club&origin=${origin}`, { headers: { Authorization: 'Bearer ada', Origin: 'https://app.example' } }), w.env);
  return { status: res.status, body: await res.json(), calls };
});
const snapshot = (env) => {
  const db = env.kiln_cloud.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(t => t.name);
  return tables.map(t => `${t}: ${JSON.stringify(db.prepare(`SELECT * FROM "${t}"`).all())}`).join('\n') + JSON.stringify([...env.KILN.map.entries()].sort());
};

test('the look says whether the live site comes from the files Kiln would change, and still writes nothing', { skip: d1Skip }, async () => {
  forgetHostSignals();
  const same = world({ 'index.html': HOME, 'menu.html': MENU }, HOME);
  const before = snapshot(same.env);
  const r = await look(same);
  assert.equal(r.status, 200);
  assert.equal(r.body.add.ok, true);
  assert.equal(r.body.prepare.state, 'ready');
  assert.deepEqual([r.body.live_match.state, r.body.live_match.file, r.body.live_match.address], ['match', 'index.html', 'https://club.example']);
  assert.equal(snapshot(same.env), before, 'no row, no KV key');
  const live = r.calls.filter(c => c.url.startsWith('https://club.example'));
  assert.equal(live.length, 1, 'the live page is asked once');
  assert.deepEqual([live[0].headers.Authorization, live[0].headers.Cookie], [undefined, undefined], 'nothing that says who is asking');

  forgetHostSignals();
  const other = await look(world({ 'src/app.html': '<!doctype html><html><head>%app.head%</head><body><div>%app.body%</div></body></html>', 'website/build.mjs': HOME }, HOME));
  assert.deepEqual([other.body.add.ok, other.body.live_match.state, other.body.live_match.file], [true, 'differs', 'src/app.html'], 'informs, never refuses');

  forgetHostSignals();
  const down = await look(world({ 'index.html': HOME }, undefined));
  assert.deepEqual([down.status, down.body.add.ok, down.body.live_match.state, down.body.live_match.why], [200, true, 'unknown', 'not_reachable']);

  forgetHostSignals();
  const numbered = await look(world({ 'index.html': HOME }, HOME), 'https://10.0.0.1');
  assert.equal(numbered.body.add.status, 400, 'a numbered address is refused before anything is asked, as before');
  assert.equal(numbered.calls.filter(c => c.url.startsWith('https://10.')).length, 0);
});

test('the look at an app React draws: what one press would add and move, who publishes it, and nothing written', { skip: d1Skip }, async () => {
  forgetHostSignals();
  const w = world(VITE);
  const before = snapshot(w.env);
  const { body } = await look(w, 'https://bakery.lovable.app');
  assert.equal(body.add.ok, true);
  assert.deepEqual([body.prepare.state, body.prepare.react.kind, body.prepare.react.layouts.add_names, body.prepare.publish_in], ['ready', 'vite', ['index.html'], 'Lovable']);
  assert.deepEqual(body.prepare.firstpass, { state: 'ready', move: { pieces: HERO_AND_FEATURES, pictures: 0, links: 0, files: 2 } });
  assert.equal(snapshot(w.env), before);
});
