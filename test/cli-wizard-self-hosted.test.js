/**
 * The setup wizard's self-hosted route, run for real against a stand-in for
 * wrangler and canned network answers (the audit of 2026-12-27).
 *
 *  - It asks where the site is published. Only Cloudflare Pages has a step in
 *    the Cloudflare dashboard; any other host gives its address and goes on.
 *  - On Cloudflare Pages the address comes from the person's own list of
 *    projects. `<name>.pages.dev` answering proves nothing: it is somebody's.
 *  - The service's own folder stays out of the site's repository.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'cli', 'index.mjs');
const STUB = path.join(ROOT, 'test', 'cli-fetch-stub.mjs');
const WORKER = 'https://kiln-auth.me.workers.dev';
const scratch = [];
after(() => { for (const d of scratch) rmSync(d, { recursive: true, force: true }); });

// The stand-in for npx: plays the wrangler commands the wizard uses. `lists`
// holds one answer for each time the projects are listed, the last one kept.
const NPX = `
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
const here = process.env.FAKE_ROOT, args = process.argv.slice(2), said = args.join(' ');
appendFileSync(here + '/ran.log', 'npx ' + said + '\\n');
const say = (s) => process.stdout.write(s + '\\n');
if (said.startsWith('wrangler kv namespace create')) say('id = "0123456789abcdef0123456789abcdef"');
else if (said === 'wrangler whoami') say('You are logged in.');
else if (said === 'wrangler deploy') say('Deployed\\n  ${WORKER}');
else if (said.startsWith('wrangler pages project list')) {
  const plan = JSON.parse(readFileSync(here + '/plan.json', 'utf8'));
  if (plan.old && said.includes('--json')) { process.stderr.write('Unknown argument: json\\n'); process.exit(1); }
  if (!plan.lists) { process.stderr.write('Authentication error [code: 10000]\\n'); process.exit(1); }
  const now = plan.lists.length > 1 ? plan.lists.shift() : plan.lists[0];
  writeFileSync(here + '/plan.json', JSON.stringify(plan));
  if (plan.old) {
    say(' wrangler 4.40.0\\n┌──────────────┬─────────────────┬──────────────┬───────────────┐\\n│ Project Name │ Project Domains │ Git Provider │ Last Modified │\\n├──────────────┼─────────────────┼──────────────┼───────────────┤');
    for (const [name, domains] of now) say('│ ' + name + ' │ ' + domains + ' │ Yes │ 2 weeks ago │');
    say('└──────────────┴─────────────────┴──────────────┴───────────────┘');
  } else say(JSON.stringify(now.map(([name, domains]) => ({ 'Project Name': name, 'Project Domains': domains, 'Git Provider': 'Yes', 'Last Modified': '2 weeks ago' })), null, 2));
} else if (said.startsWith('wrangler pages secret put')) say('Success');
else { process.stderr.write('the stand-in does not play: ' + said + '\\n'); process.exit(1); }
`;

/** A one-page site on "GitHub", with stand-ins for npx, npm and the command that opens a browser. */
function site(name, plan) {
  const root = mkdtempSync(path.join(tmpdir(), 'kiln-self-'));
  scratch.push(root);
  const dir = path.join(root, 'site'), bin = path.join(root, 'bin');
  mkdirSync(dir); mkdirSync(bin);
  writeFileSync(path.join(root, 'npx.mjs'), NPX);
  writeFileSync(path.join(root, 'plan.json'), JSON.stringify(plan));
  writeFileSync(path.join(root, 'ran.log'), '');
  const tools = { npx: `exec "${process.execPath}" "${root}/npx.mjs" "$@"`, npm: `echo "npm $*" >> "${root}/ran.log"`, open: `echo "open $*" >> "${root}/ran.log"` };
  tools['xdg-open'] = tools.open;
  for (const [t, line] of Object.entries(tools)) { writeFileSync(path.join(bin, t), `#!/bin/sh\n${line}\n`); chmodSync(path.join(bin, t), 0o755); }
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-b', 'main');
  for (const [k, v] of [['user.email', 'test@example.com'], ['user.name', 'Test'], ['commit.gpgsign', 'false']]) git('config', k, v);
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html>\n<html>\n<body>\n  <h1>Home</h1>\n</body>\n</html>\n');
  git('add', '-A'); git('commit', '-m', 'site');
  git('remote', 'add', 'origin', `https://github.com/acme/${name}.git`);
  return { dir, git, read: (f) => readFileSync(path.join(dir, f), 'utf8'), has: (f) => existsSync(path.join(dir, f)), ran: () => readFileSync(path.join(root, 'ran.log'), 'utf8').trim().split('\n'),
    env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0', FAKE_ROOT: root, PATH: `${bin}${path.delimiter}${process.env.PATH}` } };
}

/** Run the wizard, answering each question by the first pattern it matches; '' takes the default. */
function wizard(s, answers, table = {}) {
  const net = { [`${WORKER}/setup/status`]: { json: { configured: true, slug: 'kiln-acme' } }, [`${WORKER}/setup/install-check`]: { json: { installed: true } }, ...table };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', STUB, CLI], { cwd: s.dir, env: { ...s.env, KILN_TEST_FETCH: JSON.stringify(net) } });
    const killer = setTimeout(() => child.kill('SIGKILL'), 90_000);
    killer.unref();
    let out = '', seen = 0;
    const asked = [], left = answers.map(a => [...a]);
    child.stdout.on('data', (d) => {
      out += d;
      if (!/: $/.test(out) || out.length <= seen) return;
      seen = out.length;
      const q = out.trimEnd().split('\n').pop().trim();
      asked.push(q);
      const i = left.findIndex(([re]) => re.test(q));
      child.stdin.write(`${i === -1 ? '' : left.splice(i, 1)[0][1]}\n`);
    });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => { clearTimeout(killer); reject(e); });
    child.on('close', (code) => { clearTimeout(killer); resolve({ out, code, asked }); });
  });
}
const ONES = /^Choose 1 or 2/;
const NO_COMMIT = [/^Commit and push/, 'n'];
const originsOf = (s) => s.read('kiln-worker/wrangler.toml').match(/ALLOWED_ORIGINS = "([^"]*)"/)[1].split(',');

test('self-hosted, Cloudflare Pages: a stranger\'s <name>.pages.dev is never taken; the address comes from the person\'s own project list', async () => {
  const s = site('bakery', { lists: [[], [['bakery', 'bakery-7xk.pages.dev']]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, '1'], NO_COMMIT], { 'https://bakery.pages.dev': { body: '<h1>Somebody else</h1>' } });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(originsOf(s), ['http://localhost:8788', 'https://bakery-7xk.pages.dev']);
  assert.doesNotMatch(r.out, /https:\/\/bakery\.pages\.dev/);
  assert.match(r.out, /Site {6}https:\/\/bakery-7xk\.pages\.dev/);
  assert.match(s.ran().join('\n'), /open https:\/\/dash\.cloudflare\.com/);
  assert.match(s.read('index.html'), /kiln\.js/, 'the editor is on the page');
});

test('self-hosted, Cloudflare Pages: a project whose name only contains this one is not it', async () => {
  const mine = ['my-site', 'my-site.pages.dev, club.example'];
  const s = site('site', { lists: [[mine], [mine, ['site', 'www.site.example, site-9ab.pages.dev']]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, ''], NO_COMMIT]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(originsOf(s), ['http://localhost:8788', 'https://site-9ab.pages.dev']);
});

test('self-hosted, Cloudflare Pages: a project that is already there is used at once, also with a wrangler that only prints a table', async () => {
  const s = site('shop', { old: true, lists: [[['my-shop', 'my-shop.pages.dev'], ['shop', 'shop-2cd.pages.dev, shop.example']]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, ''], NO_COMMIT]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(originsOf(s), ['http://localhost:8788', 'https://shop-2cd.pages.dev']);
  assert.doesNotMatch(s.ran().join('\n'), /open https:\/\/dash\.cloudflare\.com/, 'nothing to connect');
});

test('self-hosted, Cloudflare Pages: a new project under another name is asked about, and a list that cannot be read means asking for the address', async () => {
  const s = site('club', { lists: [[], [['club-site', 'club-site.pages.dev']]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, ''], NO_COMMIT]);
  assert.ok(r.asked.some(q => q.startsWith('Is "club-site" (https://club-site.pages.dev) this site? (y/n)')), r.asked.join('\n'));
  assert.deepEqual(originsOf(s), ['http://localhost:8788', 'https://club-site.pages.dev']);

  const t = site('club', { lists: null });
  const q = /^The address Cloudflare shows/;
  const u = await wizard(t, [[ONES, '2'], [ONES, ''], [q, 'not an address'], [q, 'club-4ef.pages.dev'], NO_COMMIT], { 'https://club.pages.dev': { body: 'Somebody else' } });
  assert.equal(u.code, 0, u.out);
  assert.match(u.out, /That is not a web address/);
  assert.deepEqual(originsOf(t), ['http://localhost:8788', 'https://club-4ef.pages.dev']);
});

test('self-hosted, another host: the address is asked for, nothing waits for Cloudflare Pages, and the editor is put on the site', async () => {
  const s = site('club', { lists: [[]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, '2'], [/^Your site's address/, 'www.club.example/about.html'], NO_COMMIT], { 'https://www.club.example': { body: '<h1>Home</h1>' } });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(originsOf(s), ['http://localhost:8788', 'https://www.club.example', 'https://club.example']);
  assert.doesNotMatch(s.ran().join('\n'), /pages project|dash\.cloudflare\.com/);
  assert.equal(r.asked.some(q => /members-only|Pages project/.test(q)), false, 'nothing of Cloudflare Pages is asked');
  assert.match(r.out, /Netlify, Vercel, GitHub Pages or another host/);
  assert.match(r.out, /On Vercel the sign-in page is at https:\/\/www\.club\.example\/kiln\.html/);
  for (const f of ['assets/kiln.js', 'assets/kiln-editor.js', 'assets/kiln-features.js', 'assets/kiln-config.js', 'kiln.html']) assert.ok(s.has(f), f);
  assert.match(s.read('assets/kiln-config.js'), new RegExp(`worker: '${WORKER.replace(/\./g, '\\.')}'`));
  assert.match(s.read('index.html'), /kiln-config\.js"><\/script>\n<script src="\/assets\/kiln\.js" defer>/);
});

test('self-hosted, GitHub Pages in a folder: the origin is allowed without the folder, and the person is told the editor needs the top of an address', async () => {
  const s = site('club', { lists: [[]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, '2'], [/^Your site's address/, 'http://acme.github.io/club/'], NO_COMMIT]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(originsOf(s), ['http://localhost:8788', 'https://acme.github.io'], 'no www. for an address a host lends');
  assert.match(r.out, /the editor does not start on a site in a folder like \/club\//);
  assert.match(r.out, /https:\/\/acme\.github\.io does not answer yet\. Setup goes on/);
});

test('self-hosted: the service\'s folder stays out of the site\'s repository, and is where `update --worker` looks', async () => {
  const s = site('club', { lists: [[['club', 'club.pages.dev']]] });
  const r = await wizard(s, [[ONES, '2'], [ONES, ''], NO_COMMIT]);
  assert.equal(r.code, 0, r.out);
  assert.ok(s.has('kiln-worker/worker/index.js') && s.has('kiln-worker/wrangler.toml'));
  s.git('add', '-A');
  assert.doesNotMatch(s.git('diff', '--cached', '--name-only').stdout, /kiln-worker/, 'git add -A leaves the whole folder out');
  assert.match(s.git('diff', '--cached', '--name-only').stdout, /assets\/kiln\.js/);
  assert.match(r.out, /kiln-worker\/ stays on this computer and is not part of your site's repository/);

  // Committed by an earlier version of the wizard's advice: left as it is, and the way out is named.
  const t = site('club', { lists: [[['club', 'club.pages.dev']]] });
  mkdirSync(path.join(t.dir, 'kiln-worker'));
  writeFileSync(path.join(t.dir, 'kiln-worker', 'package.json'), '{"name":"kiln-worker","dependencies":{}}\n');
  t.git('add', '-A'); t.git('commit', '-m', 'worker');
  const u = await wizard(t, [[ONES, '2'], [ONES, ''], NO_COMMIT]);
  assert.match(u.out, /kiln-worker\/ is committed with your site.*git rm -r -q --cached kiln-worker/);
  assert.equal(t.has('kiln-worker/.gitignore'), false);
});

test('self-hosted: the worker is limited from the first deploy, with a count for people at work, as the example file has it', async () => {
  const s = site('club', { lists: [[['club', 'club.pages.dev']]] });
  await wizard(s, [[ONES, '2'], [ONES, ''], NO_COMMIT]);
  const block = (toml) => toml.split('\n').filter(l => !l.startsWith('#')).join('\n').match(/\[\[ratelimits\]\][\s\S]*?period = 60 \}\n[\s\S]*?period = 60 \}/)[0].replace(/\s+/g, ' ');
  const made = block(s.read('kiln-worker/wrangler.toml'));
  assert.match(made, /name = "RL" .*limit = 100, period = 60.*name = "RL_ROOMY" .*limit = 120, period = 60/);
  assert.equal(made, block(readFileSync(path.join(ROOT, 'worker', 'wrangler.example.toml'), 'utf8')));
  assert.doesNotMatch(s.read('kiln-worker/wrangler.toml'), /unsafe/);
});
