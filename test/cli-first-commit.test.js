/**
 * The setup wizard in a folder that was never in Git: GitHub's own tool refuses to send a folder where nothing is
 * committed, so the first version is saved before it is asked. Run for real, with a stand-in for `gh`.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'cli', 'index.mjs');
const root = mkdtempSync(path.join(tmpdir(), 'kiln-first-'));
after(() => rmSync(root, { recursive: true, force: true }));

function run(name, answers) {
  const dir = path.join(root, name), bin = path.join(root, `${name}-bin`);
  mkdirSync(dir); mkdirSync(bin);
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>t</title><h1>Hello</h1>');
  writeFileSync(path.join(dir, '.env'), 'PASSWORD=not-for-github\n');
  // As gh 2 does it: --push with no commit is an error, and nothing is made.
  writeFileSync(path.join(bin, 'gh'), `#!/bin/sh
case "$1 $2" in
  "repo create") git rev-parse --verify HEAD >/dev/null 2>&1 || { echo '\`--push\` enabled but no commits found' >&2; exit 1; }; git ls-files > "${root}/${name}.sent"; exit 7;;
esac
exit 0
`);
  chmodSync(path.join(bin, 'gh'), 0o755);
  const child = spawn(process.execPath, [CLI], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KILN_TELEMETRY: '0', DO_NOT_TRACK: '1',
    GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' } });
  return new Promise((resolve) => {
    let said = '', seen = 0;
    const stop = setTimeout(() => child.kill('SIGKILL'), 30_000);
    // every question is answered with Enter, but the one named in `answers`
    child.stdout.on('data', (d) => {
      said += d;
      if (!/: $/.test(said) || said.length <= seen) return;
      const q = said.slice(seen); seen = said.length;
      child.stdin.write(`${(answers.find(([re]) => re.test(q)) || [])[1] ?? ''}\n`);
    });
    child.stderr.on('data', (d) => { said += d; });
    child.on('close', () => { clearTimeout(stop); resolve({ dir, said, sent: path.join(root, `${name}.sent`) }); });
  });
}

test('a folder that is not in Git yet is saved as a first version, without its passwords, and then sent', async () => {
  const { dir, said, sent } = await run('fresh', []);
  assert.ok(existsSync(sent), said);
  assert.deepEqual(readFileSync(sent, 'utf8').trim().split('\n'), ['.gitignore', 'index.html']);
  assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), '.env\n');
  assert.match(said, /left out, and named in \.gitignore: \.env/);
  assert.equal(execFileSync('git', ['log', '--format=%s'], { cwd: dir, encoding: 'utf8' }).trim(), 'First version');
});

test('nothing is saved or sent when the person says no', async () => {
  const { dir, said, sent } = await run('asked', [[/first version/, 'n']]);
  assert.equal(existsSync(sent), false);
  assert.match(said, /GitHub takes only what is saved in Git/);
  assert.equal(existsSync(path.join(dir, '.gitignore')), false);
});
