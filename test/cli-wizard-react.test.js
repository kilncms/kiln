/**
 * The setup wizard, `tag`, `doctor` and `update` on an app React draws. The
 * real cli/index.mjs runs on scratch copies of our own three small apps
 * (react-sites.js), answering each prompt as it comes, and what it writes is
 * held to what the service writes for the same app.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeGitHub } from './github-fake.js';
import { withFetch } from './worker-harness.js';
import { planPrepare, applyPrepare } from '../worker/prepare.js';
import { planFirstPass, applyFirstPass } from '../worker/firstpass.js';
import { VITE, START, NEXT } from './react-sites.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'cli', 'index.mjs');
const STUB = path.join(ROOT, 'test', 'cli-fetch-stub.mjs');
const scratch = [];
after(() => { for (const d of scratch) rmSync(d, { recursive: true, force: true }); });

function site(files, under = '') {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'kiln-wizard-react-')), 'site');
  scratch.push(path.dirname(dir));
  for (const [f, text] of Object.entries(files)) { const p = path.join(dir, under, f); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, text); }
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-b', 'main');
  for (const [k, v] of [['user.email', 'test@example.com'], ['user.name', 'Test'], ['commit.gpgsign', 'false']]) git('config', k, v);
  git('add', '-A'); git('commit', '-m', 'site'); git('remote', 'add', 'origin', 'https://github.com/ada/club.git');
  return { dir: path.join(dir, under), read: (f) => readFileSync(path.join(dir, f), 'utf8'), has: (f) => existsSync(path.join(dir, f)),
    files: () => git('ls-files', '--cached', '--others').stdout.trim().split('\n').sort(), changed: () => git('status', '--porcelain', '-uall').stdout.trim() };
}
function run(cwd, args, answers = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', STUB, CLI, ...args], { cwd, env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0', KILN_TEST_FETCH: '{}' } });
    const killer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    killer.unref();
    let out = '', seen = 0, i = 0;
    child.stdout.on('data', (d) => { out += d; if (/: $/.test(out) && out.length > seen) { seen = out.length; if (i < answers.length) child.stdin.write(answers[i++] + '\n'); else child.stdin.end(); } });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => { clearTimeout(killer); reject(e); });
    child.on('close', (code) => { clearTimeout(killer); resolve({ out, code }); });
  });
}
// The Cloud route's prompts: route [1], how the site is built [2], the two lines [y], move the words [y], commit [n].
const wizard = (dir, { tags = '', move = '' } = {}) => run(dir, [], ['', '', tags, move, 'n']);

/** The same app after the service has added Kiln and made its first pass, with the editor's files from dist/. */
async function byService(files) {
  const gh = fakeGitHub({ repo: 'ada/club', files });
  const base = 'https://release.example', author = { name: 'ada', email: 'ada@example.com' }, at = { token: 't', repo: 'ada/club' };
  await withFetch(async (url, init) => (url.startsWith(base) ? new Response(readFileSync(path.join(ROOT, url.slice(base.length + 1)))) : gh.handler(url, init)), async () => {
    const worker = 'https://auth.kilncms.com';
    await applyPrepare({ ...at, worker, plan: await planPrepare({ ...at, worker }), author, releaseBase: base });
    await applyFirstPass({ ...at, plan: await planFirstPass({ ...at, astroChange: true }), author });
  });
  return gh;
}

for (const [name, files] of Object.entries({ Vite: VITE, 'TanStack Start': START, 'Next.js': NEXT })) {
  test(`wizard on a React app (${name}): it writes what the service writes, file for file, and a second run changes nothing`, async () => {
    const s = site(files), gh = await byService(files);
    const r = await wizard(s.dir);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, new RegExp(`This looks like a React app, built with ${name.replace('.', '\\.')}\\.`));
    assert.deepEqual(s.files(), gh.paths());
    for (const p of gh.paths()) assert.equal(s.read(p), gh.read(p), p);
    const was = s.changed();
    const again = await run(s.dir, [], ['', '', 'n']);
    assert.equal(again.code, 0, again.out);
    assert.match(again.out, /already loads kiln\.js/);
    assert.match(again.out, /Kiln has nothing more to mark by itself in this app\./);
    assert.equal(s.changed(), was);
  });
}

test('wizard on a React app: saying no to the lines and to the move leaves the code alone', async () => {
  const s = site(NEXT);
  const r = await wizard(s.dir, { tags: 'n', move: 'n' });
  assert.match(r.out, /not added\. Until the app has those two lines/);
  assert.match(r.out, /not moved\. Do it any time with: npx github:kilncms\/kiln#release tag/);
  for (const [p, text] of Object.entries(NEXT)) assert.equal(s.read(p), text, p);
});

test('tag on a React app: a dry run writes nothing, a run moves the words, and in a folder of a repository the marks name the whole path', async () => {
  const s = site(VITE, 'apps/web');
  const dry = await run(s.dir, ['tag', '--dry']);
  assert.match(dry.out, /10 texts can be moved into files Kiln can edit, out of 2 files\s+\(dry run: nothing written\)/);
  assert.match(dry.out, /1 more text stays in the code, because it is handed from one part of the app to another\./);
  assert.equal(s.changed(), '');
  const r = await run(s.dir, ['tag']);
  assert.equal(r.code, 0, r.out);
  assert.match(s.read('apps/web/src/components/Hero.tsx'), /data-kiln-source="apps\/web\/src\/kiln\/components\/Hero\.json#\/h1"/);
  assert.ok(s.has('apps/web/src/kiln/components/Hero.json'));
});

test('doctor and update on a React app know where Kiln\'s files are', async () => {
  // Pages in src/pages alone look a little like Astro: the app is still a React app.
  const s = site({ ...VITE, 'src/pages/Home.tsx': 'export default () => null;\n' });
  await wizard(s.dir);
  const d = await run(s.dir, ['doctor', '--site=https://club.example']);
  assert.match(d.out, /read public\/assets\/kiln-config\.js \(repo=ada\/club, worker=https:\/\/auth\.kilncms\.com, mode=source\/react\)/);
  assert.doesNotMatch(d.out, /doesn't look generator-built|sees no React app|Astro/);
  writeFileSync(path.join(s.dir, 'public/assets/kiln.js'), '/* old */');
  const u = await run(s.dir, ['update'], ['n']);
  assert.match(u.out, /copied the latest kiln\.js \+ kiln-editor\.js \+ kiln-features\.js into public\/assets\//);
  assert.equal(s.read('public/assets/kiln.js'), readFileSync(path.join(ROOT, 'dist', 'kiln.js'), 'utf8'));
  assert.ok(!s.has('assets/kiln.js') && !s.has('public/_headers'));
});
