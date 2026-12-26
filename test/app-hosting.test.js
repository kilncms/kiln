/**
 * Kiln hosting an app made with Lovable, Bolt or by hand with Vite and React (worker/app-build.js): its repository holds
 * source, so it goes the way of a site Astro builds (cloud-built.test.js). An in-memory GitHub and Cloudflare; a build is
 * stood for by a push to kiln-built. Nothing here installs or builds anything.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';
import { BUILD_REFUSALS, BUILD_FILE, buildFile, hostingLook, hostingSentence } from '../worker/hosting.js';
import { withoutCatchAll, APP_INSTALL } from '../worker/app-build.js';

const NAME = 'club-site1';
const pkg = (more = {}, scripts = {}) => JSON.stringify({ name: 'vite_react_shadcn_ts', scripts: { dev: 'vite', build: 'vite build', ...scripts }, dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1', 'react-router-dom': '^6.30.1', ...more }, devDependencies: { vite: '^5.4.19' } });
const VITE = "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react-swc';\n// base: '/old/', outDir: 'build'\nexport default defineConfig({ server: { host: '::', port: 8080 }, plugins: [react()] });\n";
/** What Lovable and Bolt leave in a repository, in small. */
const app = (more = {}) => ({
  'package.json': pkg(), 'package-lock.json': '{}', 'vite.config.ts': VITE,
  'index.html': '<!doctype html><html><head><title>Club</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
  'src/main.tsx': 'x', 'src/App.tsx': 'x', 'public/robots.txt': 'User-agent: *', ...more,
});
const built = (more = {}) => ({ 'index.html': '<!doctype html><title>Club</title><div id="root"></div><script type="module" src="/assets/index-1.js"></script>', 'assets/index-1.js': 'draw()', 'kiln.html': '<!doctype html><title>Kiln</title>', 'robots.txt': 'User-agent: *', ...more });

function world(files) {
  const gh = fakeGitHub({ repo: 'ada/club', files });
  const cf = fakeCloudflare();
  const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token' }), { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites' });
  addSite(env, { id: 'site1', plan: 'managed', status: 'trialing' });
  env.kiln_cloud.exec("UPDATE sites SET firstpass_at = 1 WHERE id = 'site1'");
  return { gh, cf, env, handler: async (url, init) => (await cf.handler(url, init)) || gh.handler(url, init) };
}
const ask = (w, method, pathname, body) => worker.fetch(new Request(`https://worker.example${pathname}`, { method, headers: { Authorization: 'Bearer tok', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), w.env);
const switchOn = (w) => ask(w, 'POST', '/cloud/sites/hosting', { id: 'site1' });
const hosting = async (w) => (await (await ask(w, 'GET', '/cloud/sites/hosting?site=site1')).json()).hosting;
const build = (w, files = built()) => w.gh.push('kiln-built', files, { message: `Built from ${w.gh.head()}` });

test('an app: its owner is handed the build file, with a line to install that fits its lock file', { skip: d1Skip }, async () => {
  const { 'package-lock.json': npm, ...none } = app();
  for (const [files, tool] of [[app(), 'app-npm'], [app({ 'bun.lockb': 'b' }), 'app-npm'], [{ ...none, 'bun.lock': '{}' }, 'app-bun'], [{ ...none, 'pnpm-lock.yaml': 'v' }, 'app-pnpm'], [none, 'app-none']]) {
    const w = world(files);
    await withFetch(w.handler, async () => {
      await switchOn(w);
      const h = await hosting(w);
      assert.equal(h.state, 'waiting');
      assert.equal(h.build.state, 'needs_file', tool);
      const file = new URL(h.build.add_url).searchParams.get('value');
      assert.equal(file, buildFile({ tool }));
      assert.ok(file.includes(`      - run: ${APP_INSTALL[tool]}\n      - run: npm run build\n`), tool);
    });
    assert.equal(w.cf.scripts.has(NAME), false, 'nothing is uploaded');
  }
});

test('an app: the built pages go up, and an address with no file of its own gets its one page', { skip: d1Skip }, async () => {
  const w = world(app({ [BUILD_FILE]: buildFile({ tool: 'app-npm' }) }));
  await withFetch(w.handler, async () => {
    await switchOn(w);
    assert.equal((await hosting(w)).build.state, 'building');
    build(w, built({ '_redirects': '/old /new 301\n/* /index.html 200\n' }));
    await worker.scheduled({}, w.env);
    const h = await hosting(w);
    assert.equal(h.state, 'live');
    assert.deepEqual(h.left_out, undefined, 'the line other hosts need is no fault of the site');
  });
  const site = w.cf.scripts.get(NAME);
  assert.deepEqual(Object.keys(site.manifest).sort(), ['/assets/index-1.js', '/index.html', '/kiln.html', '/robots.txt'], 'the built pages alone, with no "not found" page of ours');
  const config = JSON.stringify(site);
  assert.match(config, /"not_found_handling":"single-page-application"/);
  assert.match(config, /\/old \/new 301/);
  assert.doesNotMatch(config, /\/index\.html 200/);
});

test('an app: the scripts of the copy that was up stay for one more, for the pages that still ask for them', { skip: d1Skip }, async () => {
  const page = (n) => `<!doctype html><title>Club</title><div id="root"></div><script type="module" src="/assets/index-${n}.js"></script>`;
  const of = (n, more = {}) => ({ 'index.html': page(n), [`assets/index-${n}.js`]: `draw("${n}")`, [`assets/index-${n}.css`]: `a{}/*${n}*/`, 'robots.txt': 'x', ...more });
  const w = world(app({ [BUILD_FILE]: buildFile({ tool: 'app-npm' }) })), names = () => Object.keys(w.cf.scripts.get(NAME).manifest).sort();
  const goUp = async (files) => { build(w, files); await ask(w, 'POST', '/cloud/sites/hosting/build', { id: 'site1' }); };
  await withFetch(w.handler, async () => {
    await switchOn(w);
    await goUp(of('Ab12Cd34', { 'assets/Menu-Zz_9-x1Y.js': 'menu()', 'assets/oven-Pq12Rs34.jpg': 'oven', 'assets/words.js': 'by hand', 'prices.pdf': 'old prices' }));
    assert.equal((await hosting(w)).files, 8);
    await goUp(of('Ef56Gh78'));
    assert.deepEqual(names(), ['/assets/Menu-Zz_9-x1Y.js', '/assets/index-Ab12Cd34.css', '/assets/index-Ab12Cd34.js', '/assets/index-Ef56Gh78.css', '/assets/index-Ef56Gh78.js', '/index.html', '/robots.txt'], 'no picture, no document and nothing with a name of its own');
    const h = await hosting(w);
    assert.equal(h.state, 'live');
    assert.equal(h.files, 4, 'they are not counted among the site\u2019s files');
    await goUp(of('Ij90Kl12'));
    assert.deepEqual(names(), ['/assets/index-Ef56Gh78.css', '/assets/index-Ef56Gh78.js', '/assets/index-Ij90Kl12.css', '/assets/index-Ij90Kl12.js', '/index.html', '/robots.txt'], 'one copy back, not two');
    // GitHub does not say what the last copy had: the new one goes up without it
    const up = w.gh.head('kiln-built');
    await withFetch(async (url, init) => (String(url).includes(`/git/trees/${up}`) ? new Response('{}', { status: 404 }) : w.handler(url, init)), () => goUp(of('Mn34Op56')));
    assert.equal((await hosting(w)).state, 'live');
    assert.deepEqual(names(), ['/assets/index-Mn34Op56.css', '/assets/index-Mn34Op56.js', '/index.html', '/robots.txt']);
  });
});

test('an app Kiln\'s hosting cannot serve is refused before anything is built, in a sentence that says why', { skip: d1Skip }, async () => {
  const look = async (files) => { const w = world(files); return withFetch(w.handler, () => hostingLook({ token: 't', repo: 'ada/club' })); };
  const client = 'src/integrations/supabase/client.ts', reads = 'createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)';
  const { 'index.html': home, ...noPage } = app();
  for (const [files, code, why] of [
    [{ ...noPage, 'package.json': pkg({ '@tanstack/react-start': '1' }), 'src/routes/__root.tsx': 'x' }, 'build_server', 'Lovable\'s newer kind'],
    [{ 'package.json': pkg({ next: '15' }), 'next.config.mjs': 'export default {}', 'app/layout.tsx': 'x', 'app/page.tsx': 'x' }, 'build_server', 'v0'],
    [app({ 'vite.config.ts': VITE.replace('plugins:', "base: '/club/', plugins:") }), 'app_unusual', 'another address'],
    [app({ 'vite.config.ts': VITE.replace('plugins:', "build: { outDir: 'build' }, plugins:") }), 'app_unusual', 'another folder'],
    [app({ 'package.json': pkg({ '@supabase/supabase-js': '2' }), [client]: reads }), 'app_settings', 'its settings are not in the repository'],
  ]) {
    const r = await look(files);
    assert.deepEqual([r.can, r.code, r.sentence], [false, code, BUILD_REFUSALS[code]], why);
    assert.equal(r.sentence, hostingSentence(code));
  }
  for (const [files, why] of [
    [app({ 'package.json': pkg({ '@supabase/supabase-js': '2' }), [client]: reads, '.env': 'VITE_SUPABASE_URL="x"' }), 'Lovable commits its settings'],
    [app({ 'package.json': pkg({ '@supabase/supabase-js': '2' }), [client]: 'createClient("https://x.supabase.co", "key")' }), 'or writes them into the code'],
    [app({ 'vite.config.ts': VITE.replace('plugins:', "base: './', build: { outDir: './dist' }, plugins:") }), 'the usual place, said out loud'],
  ]) assert.deepEqual((({ can, needs_build_file }) => ({ can, needs_build_file }))(await look(files)), { can: true, needs_build_file: true }, why);
});

test('a plain site is hosted from its own files as before, whatever else lies in its repository', { skip: d1Skip }, async () => {
  for (const more of [{ 'package.json': pkg() }, { 'package.json': '{ not json', 'vite.config.js': 'x' }, { 'package.json': JSON.stringify({ devDependencies: { vite: '5' } }), 'vite.config.js': VITE }, { 'package.json': pkg(), 'vite.config.js': VITE }]) {
    const w = world({ 'index.html': '<!doctype html><h1>Plain</h1><script src="/js/site.js"></script>', ...more });
    await withFetch(w.handler, async () => { await switchOn(w); assert.equal((await hosting(w)).state, 'live'); });
    assert.match(JSON.stringify(w.cf.scripts.get(NAME)), /"not_found_handling":"404-page"/);
  }
  // Its words are on the page, and a script of its own happens to lie in src: finished as it is.
  const w = world({ 'index.html': `<!doctype html><body><h1>Plain</h1><p>${'Bread and cakes. '.repeat(20)}</p><script type="module" src="/src/menu.js"></script></body>`, 'package.json': pkg(), 'vite.config.js': VITE });
  await withFetch(w.handler, async () => { await switchOn(w); assert.equal((await hosting(w)).state, 'live'); });
});

test('the line that sends every address to the one page is taken out of an app\'s redirects, and no other', () => {
  assert.equal(withoutCatchAll('/a /b 301\n/*    /index.html   200\n/* / 200!\n/blog/* /news/:splat 301\n/* /new 302'), '/a /b 301\n/blog/* /news/:splat 301\n/* /new 302');
  assert.equal(readFileSync(new URL('../templates/kiln-build.yml', import.meta.url), 'utf8').includes('Astro'), false);
});
