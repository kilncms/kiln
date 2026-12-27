/**
 * KLR-01 — production cannot be reached by accident.
 *
 * scripts/release.mjs is driven here with git, the network and wrangler all
 * stubbed: nothing in these tests can deploy, tag, push or fetch. Each refusal
 * is one sentence that says what to do next.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { release, parseArgs, Refusal, STAGING_URL, PRODUCTION_URL } from '../scripts/release.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHA = 'abc1234def5678900000000000000000000000ff';

/** A world in which a production release is allowed. Override parts per test. */
function world(over = {}) {
  const w = {
    branch: 'main', dirty: '', remote: SHA, origin: 'https://github.com/kilncms/kiln.git',
    ciRuns: [{ head_sha: SHA, event: 'push', status: 'completed', conclusion: 'success' }],
    drift: [], staging: { ok: true, build: 'abc1234' }, production: { ok: true, build: 'abc1234' },
    tags: [], failOn: null, failOnce: null, env: {}, ...over,
  };
  const ran = [];      // every git write and every command, in order
  const envs = [];     // the environment each command was given, beside its line
  const lines = [];
  let failedOnce = false;
  const io = {
    git: (...a) => {
      const cmd = a.join(' ');
      if (cmd === 'rev-parse --abbrev-ref HEAD') return w.branch;
      if (cmd === 'rev-parse HEAD') return SHA;
      if (cmd === 'status --porcelain') return w.dirty;
      if (a[0] === 'ls-remote') return w.remote ? `${w.remote}\trefs/heads/${w.branch}` : '';
      if (cmd === 'remote get-url origin') return w.origin;
      if (a[0] === 'log') return 'worker: a fix';
      if (a[0] === 'tag' && a[1] === '--list') return w.tags.join('\n');
      ran.push(`git ${cmd}`);
      if (w.failOn && cmd.startsWith(w.failOn)) throw new Error(`git ${a[0]} failed`);
      return '';
    },
    fetchJson: async (url) => {
      if (url.includes(`/actions/workflows/ci.yml/runs?head_sha=${SHA}`)) { if (w.ciRuns === 'down') throw new Error('api.github.com answered 503'); return { workflow_runs: w.ciRuns }; }
      if (url === `${STAGING_URL}/healthz`) { if (w.staging === 'down') throw new Error('fetch failed'); return w.staging; }
      if (url === `${PRODUCTION_URL}/healthz`) return w.production;
      throw new Error(`unexpected fetch ${url}`);
    },
    run: (cmd, args, cwd, env = {}) => {
      const line = `${cwd}$ ${cmd} ${args.join(' ')}`;
      ran.push(line);
      envs.push({ line, env });
      if (w.failOn && line.includes(w.failOn)) throw new Error(`${args[1]} failed (exit 1)`);
      if (w.failOnce && !failedOnce && line.includes(w.failOnce)) { failedOnce = true; throw new Error(`${args[1]} failed (exit 1)`); }
    },
    redirectOf: async (url) => {
      if (w.plainHttp) return w.plainHttp;
      if (url === `${STAGING_URL.replace('https:', 'http:')}/healthz` || url === `${PRODUCTION_URL.replace('https:', 'http:')}/healthz`) return { status: 301, location: url.replace('http:', 'https:') };
      throw new Error(`unexpected redirect ask ${url}`);
    },
    distDrift: () => w.drift,
    log: (l) => lines.push(l),
    now: () => new Date('2026-10-06T15:00:00Z'),
    env: w.env,
  };
  return { io, ran, lines, envs };
}
async function refusal(over, opts = {}) {
  const { io, ran } = world(over);
  let err = null;
  try { await release(io, opts); } catch (e) { err = e; }
  assert.ok(err instanceof Refusal, `expected a refusal, got ${err && err.message}`);
  assert.deepEqual(ran, [], 'a refusal runs nothing: no migration, no tag, no deploy, no push');
  // One plain sentence that ends by saying what to do.
  assert.match(err.message, /^Refusing to release: /);
  assert.match(err.message, /run this again\.$/);
  assert.equal(err.message.includes('\n'), false);
  return err.message;
}

test('KLR-01 refuses: not on main', async () => {
  const m = await refusal({ branch: 'prod-ready-2026-10' });
  assert.match(m, /you are on branch "prod-ready-2026-10", and production is released only from main/);
  assert.match(m, /git switch main/);
});

test('KLR-01 refuses: the working tree is not clean', async () => {
  const m = await refusal({ dirty: ' M worker/index.js\n?? notes.txt' });
  assert.match(m, /2 uncommitted changes \(worker\/index\.js, …\)/);
  assert.match(m, /Commit or stash them/);
});

test('KLR-01 refuses: HEAD is not what origin/main points at (ahead, behind, or never pushed)', async () => {
  const m = await refusal({ remote: 'f'.repeat(40) });
  assert.match(m, /HEAD is abc1234 but origin\/main is fffffff/);
  assert.match(m, /git push origin main/);
  assert.match(await refusal({ remote: '' }), /origin has no branch "main"/);
});

test('KLR-01 refuses: CI is red, still running, never ran, or cannot be asked', async () => {
  const run = (over) => ({ head_sha: SHA, event: 'push', status: 'completed', conclusion: 'success', ...over });
  assert.match(await refusal({ ciRuns: [run(), run({ event: 'pull_request', conclusion: 'failure' })] }), /CI did not pass \(failure\) for abc1234/);
  assert.match(await refusal({ ciRuns: [run({ conclusion: 'cancelled' })] }), /CI did not pass \(cancelled\)/);
  assert.match(await refusal({ ciRuns: [run({ status: 'in_progress', conclusion: null })] }), /CI is still running for abc1234/);
  assert.match(await refusal({ ciRuns: [] }), /CI has not run for abc1234/);
  // A run of the same workflow for another commit does not vouch for this one.
  assert.match(await refusal({ ciRuns: [run({ head_sha: 'f'.repeat(40) })] }), /CI has not run for abc1234/);
  assert.match(await refusal({ ciRuns: 'down' }), /GitHub could not be asked whether CI passed/);
  assert.match(await refusal({ ciRuns: [] }), /github\.com\/kilncms\/kiln\/commit\/abc1234def5678900000000000000000000000ff\/checks/);
  assert.match(await refusal({ origin: '/tmp/somewhere.git' }), /origin .* is not a GitHub repository/);
});

test('KLR-01 refuses: dist/ was not built from this commit', async () => {
  const m = await refusal({ drift: ['kiln-editor.js'] });
  assert.match(m, /dist\/ is not what these sources build \(kiln-editor\.js differs\)/);
  assert.match(m, /npm run build/);
});

test('KLR-01 refuses: staging does not report the same build, reports none, or does not answer', async () => {
  assert.match(await refusal({ staging: { ok: true, build: '9999999' } }), /staging runs build 9999999, not abc1234/);
  assert.match(await refusal({ staging: { ok: true } }), /a build that does not say what it is/);
  const m = await refusal({ staging: 'down' });
  assert.match(m, /staging did not answer/);
  assert.match(m, /npm run deploy:test/);
});

test('KLR-01 the checks run in order and stop at the first failure', async () => {
  // Everything is wrong at once: only the branch is mentioned.
  const m = await refusal({ branch: 'feature', dirty: ' M x', remote: '', ciRuns: [], drift: ['kiln.js'], staging: 'down' });
  assert.match(m, /you are on branch "feature"/);
  assert.doesNotMatch(m, /uncommitted|origin has no|CI|dist|staging/);
});

test('KLR-01 --dry-run with every check passing lists the steps and changes nothing', async () => {
  const { io, ran, lines } = world();
  const r = await release(io, { dryRun: true });
  assert.deepEqual(ran, []);
  assert.equal(r.tag, 'prod-2026-10-06');
  assert.match(lines.join('\n'), /Every check passed for abc1234 on main/);
  assert.match(lines.join('\n'), /Dry run: nothing was changed\./);
  assert.deepEqual(r.steps, [
    'run the end-to-end tests on staging (scripts/e2e.mjs, scripts/e2e-source.mjs)',
    'apply database migrations to production', 'tag this commit prod-2026-10-06', 'deploy abc1234 to production',
    'confirm https://auth.kilncms.com/healthz reports build abc1234', 'confirm http://auth.kilncms.com/healthz is sent to https',
    'push the tag prod-2026-10-06', 'fast-forward the release branch to abc1234']);
});

test('a release stops when plain http to the worker is answered instead of being sent to https', async () => {
  for (const answer of [{ status: 200, location: '' }, { status: 302, location: 'https://auth.kilncms.com/healthz' }, { status: 301, location: 'http://auth.kilncms.com/healthz' }]) {
    const { io, ran } = world({ plainHttp: answer });
    io.sleep = async () => {};
    let err = null;
    try { await release(io, {}); } catch (e) { err = e; }
    assert.ok(err, `refused ${JSON.stringify(answer)}`);
    assert.match(err.message, /plain http is not being sent to https/);
    assert.equal(ran.includes('git push origin prod-2026-10-06'), false, 'the tag is not pushed for a release that failed its checks');
  }
});

test('KLR-01 a release: migrations, tag, deploy with the commit, tag and message, verify, push the tag — in that order', async () => {
  const { io, ran, lines } = world();
  await release(io, {});
  assert.deepEqual(ran, [
    'worker$ npx wrangler d1 migrations apply kiln-cloud --env production --remote',
    `git tag -a prod-2026-10-06 -m Production release of abc1234: worker: a fix ${SHA}`,
    'worker$ npx wrangler deploy --env production --var KILN_BUILD:abc1234 --tag prod-2026-10-06 --message prod-2026-10-06: worker: a fix',
    'git push origin prod-2026-10-06',
    `git push origin ${SHA}:refs/heads/release`,
  ]);
  assert.equal(ran.at(-1).includes('--force') || ran.at(-1).includes('+'), false, 'the release branch only ever moves forward');
  assert.match(lines.join('\n'), /npm run propagate/);
  assert.equal(ran.some(l => /propagate|push origin main|--force/.test(l)), false, 'no site is touched and no branch is pushed');
});

test('KLR-07 the release branch: moved after the deploy; if origin refuses, the release still stands and says what to do', async () => {
  const w = world({ failOn: `push origin ${SHA}:refs/heads/release` });
  const r = await release(w.io, {});
  assert.equal(r.dryRun, false);
  assert.ok(w.ran.includes('git push origin prod-2026-10-06'), 'the tag was pushed first');
  assert.match(w.lines.join('\n'), /could not fast-forward the release branch to abc1234 .*Production is released; move the branch by hand: git push origin abc1234def5678900000000000000000000000ff:refs\/heads\/release/);
  assert.match(w.lines.join('\n'), /production now runs abc1234/);
  // Staging never moves it.
  const s = world({ branch: 'feature' });
  await release(s.io, { target: 'staging' });
  assert.equal(s.ran.some(l => l.includes('refs/heads/release')), false);
});

test('KLR-01 a second release on the same day gets its own tag', async () => {
  const { io, ran } = world({ tags: ['prod-2026-10-06', 'prod-2026-10-06.2'] });
  await release(io, {});
  assert.ok(ran.includes('git push origin prod-2026-10-06.3'));
});

test('KLR-01 when a step fails: before the deploy nothing is left behind; after it the message says how to go back', async () => {
  const mig = world({ failOn: 'd1 migrations apply' });
  await assert.rejects(release(mig.io, {}), /stopped at a failing step.*Nothing was deployed to production\./s);
  assert.equal(mig.ran.length, 2, 'asked twice, then no tag, no deploy');
  assert.ok(mig.ran.every(l => l.includes('d1 migrations apply')));
  const old = { ok: true, build: '0000000' };
  const dep = world({ failOn: 'wrangler deploy', production: old });
  await assert.rejects(release(dep.io, {}), /Nothing was deployed to production\. Its database migrations may have been applied/);
  assert.deepEqual(dep.ran.slice(-1), ['git tag -d prod-2026-10-06'], 'the tag is taken back');
  assert.equal(dep.ran.some(l => l.startsWith('git push')), false);
  const half = world({ failOn: 'wrangler deploy' });
  await assert.rejects(release(half.io, {}), /The production worker WAS replaced/, 'wrangler ended in an error, and the new worker answers');
  assert.equal(half.ran.some(l => l.startsWith('git tag -d')), false, 'the tag says what runs, so it stays');
  const wrong = world({ production: old });
  await assert.rejects(release(wrong.io, {}), /healthz reports build 0000000, not abc1234.*WAS replaced.*wrangler rollback <the version id before this one> --env production/s);
  assert.equal(wrong.ran.some(l => l.startsWith('git push')), false, 'an unverified deploy is not tagged on origin');
});

test('KLR-01 staging: any branch, but a clean tree and a matching dist/; deploys with --env staging and never tags', async () => {
  const { io, ran } = world({ branch: 'prod-ready-2026-10', remote: '', ciRuns: [], staging: { ok: true, build: 'abc1234' } });
  await release(io, { target: 'staging' });
  assert.deepEqual(ran, [
    'worker$ npx wrangler d1 migrations apply kiln-cloud-staging --env staging --remote',
    'worker$ npx wrangler deploy --env staging --var KILN_BUILD:abc1234 --tag staging-abc1234 --message staging-abc1234: worker: a fix',
  ]);
  assert.match(await refusal({ dirty: ' M x' }, { target: 'staging' }), /uncommitted change/);
  assert.match(await refusal({ drift: ['VERSION'] }, { target: 'staging' }), /dist\/ is not what these sources build/);
});

test('KLR-01 --hotfix releases a hotfix/* branch through the same checks, and nothing else', async () => {
  const ok = world({ branch: 'hotfix/login' });
  await release(ok.io, { hotfix: true });
  assert.ok(ok.ran.some(l => l.includes('wrangler deploy --env production')));
  assert.match(await refusal({ branch: 'hotfix/login' }), /released only from main/);
  assert.match(await refusal({ branch: 'feature/x' }, { hotfix: true }), /--hotfix releases a branch named hotfix/);
  assert.match(await refusal({ branch: 'hotfix/login', remote: 'f'.repeat(40) }, { hotfix: true }), /origin\/hotfix\/login is fffffff/);
});

test('KLR-01 options: unknown ones are refused by name', () => {
  assert.deepEqual(parseArgs([]), { target: 'production', dryRun: false, hotfix: false });
  assert.deepEqual(parseArgs(['--staging', '--dry-run']), { target: 'staging', dryRun: true, hotfix: false });
  assert.throws(() => parseArgs(['--force']), /Unknown option --force/);
  assert.throws(() => parseArgs(['--staging', '--hotfix']), Refusal);
});

test('KLR-01 on this checkout: `node scripts/release.mjs --dry-run` refuses unless it is a clean, pushed main, and exits 2', () => {
  const r = spawnSync(process.execPath, ['scripts/release.mjs', '--dry-run', '--nope'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown option --nope/);
});

test('KLR-01 package.json: deploy:prod and deploy:test go through the release script; there is no other deploy command', () => {
  const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
  assert.equal(scripts['deploy:prod'], 'node scripts/release.mjs');
  assert.equal(scripts['deploy:test'], 'node scripts/release.mjs --staging');
  assert.equal('deploy:worker' in scripts, false);
  for (const [name, cmd] of Object.entries(scripts)) assert.doesNotMatch(cmd, /wrangler deploy/, `${name} deploys around the release script`);
});

test('KLR-01 wrangler.toml: the top level names no production route, KV or D1; production exists only under [env.production]', () => {
  const toml = readFileSync(path.join(ROOT, 'worker', 'wrangler.toml'), 'utf8');
  const at = (section) => toml.indexOf(`\n[${section}]\n`);
  const top = toml.slice(0, at('env.staging'));
  const prod = toml.slice(at('env.production'));
  const PROD = ['auth.kilncms.com', '376ca9e637724d9fabebbc24ba149814', 'a00713f4-3838-49fd-9e53-58961b1feb2e'];
  const code = (s) => s.split('\n').filter(l => !l.trim().startsWith('#')).join('\n');   // comments may name them
  for (const id of PROD) {
    assert.equal(code(top).includes(id), false, `top level names ${id}`);
    assert.equal(code(toml.slice(at('env.staging'), at('env.production'))).includes(id), false, `staging names ${id}`);
    assert.equal(code(prod).includes(id), true, `production lacks ${id}`);
  }
  assert.doesNotMatch(code(top), /routes|custom_domain/);
  assert.match(code(top), /^name = "kiln-auth-local"$/m, 'a bare deploy cannot even replace the production script by name');
  assert.match(code(prod), /^name = "kiln-auth"$/m);
  assert.match(code(top), /^id = "0{32}"$/m);
});

test('KLR-01 a deploy that takes a few seconds to answer everywhere is not called a failure', async () => {
  const w = world();
  const answer = w.io.fetchJson;
  let asked = 0;
  const waits = [];
  w.io.fetchJson = async (url) => {
    if (url === `${PRODUCTION_URL}/healthz` && asked++ < 2) return { ok: true, build: '0000000' };
    return answer(url);
  };
  w.io.sleep = async (ms) => { waits.push(ms); };
  await release(w.io, {});
  assert.equal(asked, 3, 'asked again until the new build answered');
  assert.deepEqual(waits, [5000, 5000]);
  assert.equal(w.ran.some(l => l.startsWith('git push')), true, 'the verified release is tagged on origin');
});

// The end-to-end tests are part of the release, not something remembered between two commands.
const E2E = { KILN_E2E_REPO: 'someone/html-test-site', KILN_E2E_SOURCE_REPO: 'someone/astro-test-site' };

test('staging: after the deploy answers, both end-to-end tests run against staging, each with its own test site', async () => {
  const { io, ran, envs } = world({ branch: 'work', remote: '', ciRuns: [], env: E2E });
  await release(io, { target: 'staging' });
  assert.deepEqual(ran, [
    'worker$ npx wrangler d1 migrations apply kiln-cloud-staging --env staging --remote',
    'worker$ npx wrangler deploy --env staging --var KILN_BUILD:abc1234 --tag staging-abc1234 --message staging-abc1234: worker: a fix',
    '.$ node scripts/e2e.mjs',
    '.$ node scripts/e2e-source.mjs',
  ]);
  assert.deepEqual(envs[2].env, { KILN_E2E_WORKER: STAGING_URL, KILN_E2E_REPO: 'someone/html-test-site' });
  assert.deepEqual(envs[3].env, { KILN_E2E_WORKER: STAGING_URL, KILN_E2E_REPO: 'someone/astro-test-site' });
});

test('staging: KILN_E2E_RENAME adds the rename step; a failing test fails the release', async () => {
  const withRename = world({ branch: 'work', remote: '', ciRuns: [], env: { ...E2E, KILN_E2E_RENAME: '1' } });
  await release(withRename.io, { target: 'staging' });
  assert.ok(withRename.ran.includes('.$ node scripts/e2e.mjs --rename'));
  const failing = world({ branch: 'work', remote: '', ciRuns: [], env: E2E, failOn: 'scripts/e2e-source.mjs' });
  await assert.rejects(release(failing.io, { target: 'staging' }), /stopped at a failing step.*The staging worker WAS replaced/s);
});

test('without the two test sites named, the release says plainly that the end-to-end tests did not run', async () => {
  const { io, ran, lines } = world({ branch: 'work', remote: '', ciRuns: [] });
  await release(io, { target: 'staging' });
  assert.equal(ran.some(l => l.includes('e2e')), false);
  assert.match(lines.join('\n'), /the end-to-end tests did NOT run/);
  const half = world({ branch: 'work', remote: '', ciRuns: [], env: { KILN_E2E_REPO: 'someone/html-test-site' } });
  await release(half.io, { target: 'staging' });
  assert.equal(half.ran.some(l => l.includes('e2e')), false, 'one test site is not both');
});

test('production: the end-to-end tests run on staging first, and a failure there leaves production untouched', async () => {
  const ok = world({ env: E2E });
  await release(ok.io, {});
  assert.deepEqual(ok.ran.slice(0, 3), [
    '.$ node scripts/e2e.mjs',
    '.$ node scripts/e2e-source.mjs',
    'worker$ npx wrangler d1 migrations apply kiln-cloud --env production --remote',
  ]);
  assert.equal(ok.envs[0].env.KILN_E2E_WORKER, STAGING_URL, 'never against production');
  const bad = world({ env: E2E, failOn: 'scripts/e2e.mjs' });
  await assert.rejects(release(bad.io, {}), /stopped at a failing step.*Nothing was deployed to production\./s);
  assert.deepEqual(bad.ran, ['.$ node scripts/e2e.mjs'], 'no migration, no tag, no deploy, no push');
});

test('what goes out is what was checked: a file changed while the tests ran stops the release', async () => {
  const w = world({ env: E2E }), git = w.io.git, run = w.io.run;
  let late = '';
  w.io.git = (...a) => (a.join(' ') === 'status --porcelain' ? late : git(...a));
  w.io.run = (...a) => { late = ' M worker/index.js'; return run(...a); };
  await assert.rejects(release(w.io, {}), /the folder is not abc1234 any more \(worker\/index\.js changed\).*Nothing was deployed to production\./s);
  assert.equal(w.ran.some(l => /migrations|wrangler deploy|git tag/.test(l)), false);
});

test('a release without its end-to-end tests says so in its last lines', async () => {
  const w = world();
  await release(w.io, {});
  assert.match(w.lines.join('\n'), /production now runs abc1234 .*The end-to-end tests did NOT run\./);
});

test('the migrations step is asked once more when Cloudflare refuses it the first time, and nothing else is', async () => {
  const { io, ran, lines } = world({ failOnce: 'd1 migrations apply' });
  await release(io, {});
  assert.equal(ran.filter(l => l.includes('d1 migrations apply')).length, 2);
  assert.equal(ran.filter(l => l.includes('wrangler deploy')).length, 1);
  assert.match(lines.join('\n'), /that failed once .*asking again/);
  const deployRefused = world({ failOnce: 'wrangler deploy', production: { ok: true, build: '0000000' } });
  await assert.rejects(release(deployRefused.io, {}), /Nothing was deployed to production\./);
  assert.equal(deployRefused.ran.filter(l => l.includes('wrangler deploy')).length, 1, 'a deploy is never asked twice');
});

// 0.22.3 went out with a service that still called itself 0.22.2: the update tool compares the two, so it would have told
// everybody who runs their own service that it is out of date, right after they updated it.
test('the service, the package, its lock file and the change log name the same version', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const version = JSON.parse(read('package.json')).version, lock = JSON.parse(read('package-lock.json'));
  assert.equal(/^const WORKER_VERSION = '([^']+)';/m.exec(read('worker/index.js'))?.[1], version, 'worker/index.js WORKER_VERSION');
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version], 'package-lock.json');
  assert.equal(/^## \[(\d[^\]]*)\]/m.exec(read('CHANGELOG.md'))?.[1], version, 'the newest version in CHANGELOG.md');
});
