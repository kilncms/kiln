// A change the site's host could not put on the site: what is said about it, and taking it back (src/editor/build-failed.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFailedCopy, causeOf, takeBack, BUILD_FAILED_LINE, TAKEN_BACK, TAKEN_BACK_CHANGED, TAKEN_BACK_MANY } from '../src/editor/build-failed.js';
import { deployStory } from '../src/github.js';
import { repoInMemory } from './repo-in-memory.js';
import { saveMenuEverywhere } from '../src/editor/menu-save.js';
import { applyEdits } from '../src/engine.js';

const page = (words) => `<html><body><nav data-cms-menu="main"><a href="/">Home</a></nav><p data-cms="p">${words}</p></body></html>`;
const back = (repo, sha) => takeBack({ gh: repo.gh, repo: 'o/r', branch: 'main', sha, wait: async () => {} });

test('a menu saved on every page is taken back on every page, as one ordinary commit on top', async () => {
  const start = { 'index.html': page('One'), 'menu.html': page('Two'), 'site.css': 'body{}' };
  const repo = repoInMemory(start);
  const { commit } = await saveMenuEverywhere({ gh: repo.gh, repo: 'o/r', branch: 'main', menuKey: 'main', newInner: '<a href="/x">X</a>', applyEdits });
  assert.notEqual(repo.live().get('menu.html'), start['menu.html']);
  const r = await back(repo, commit.sha);
  assert.equal(r.ok, true);
  assert.deepEqual([...repo.live()], Object.entries(start));
  assert.deepEqual(repo.commits.get(repo.head()).parents, [commit.sha], 'nothing is rewritten: the change and its undo are both in History');
  assert.equal(repo.commits.get(repo.head()).message, 'Undo "Update menu on 2 pages" (via Kiln)');
  assert.deepEqual(r.paths.sort(), ['index.html', 'menu.html']);
});

test('a page made by the change goes, and one it took away comes back', async () => {
  const repo = repoInMemory({ 'index.html': page('One'), 'old.html': page('Old') });
  repo.publish('new.html', page('New'));
  await back(repo, repo.head());
  assert.deepEqual([...repo.live().keys()], ['index.html', 'old.html']);
  repo.publish('old.html', null);
  await back(repo, repo.head());
  assert.equal(repo.live().get('old.html'), page('Old'));
});

test('somebody has published to the same page since: nothing is written, even when it happens during the undo', async () => {
  const repo = repoInMemory({ 'index.html': page('One'), 'menu.html': page('Two') });
  repo.publish('index.html', page('Mine'));
  const mine = repo.head();
  repo.publish('index.html', page('Theirs'));
  const head = repo.head();
  assert.deepEqual(await back(repo, mine), { ok: false, reason: 'changed' });
  assert.equal(repo.head(), head);
  // To another page: theirs stays and mine goes.
  repo.publish('menu.html', page('Mine too'));
  const again = repo.head();
  repo.publish('index.html', page('Theirs, later'));
  assert.equal((await back(repo, again)).ok, true);
  assert.equal(repo.live().get('index.html'), page('Theirs, later'));
  assert.equal(repo.live().get('menu.html'), page('Two'));
  // In the very moment of the undo.
  repo.publish('menu.html', page('Three'));
  const third = repo.head();
  let done = false;
  repo.beforeEach(({ method, path }) => { if (!done && method === 'POST' && path.endsWith('/git/trees')) { done = true; repo.publish('menu.html', page('Four')); } });
  assert.deepEqual(await back(repo, third), { ok: false, reason: 'changed' });
  assert.equal(repo.live().get('menu.html'), page('Four'));
});

test('the first commit, and one too large to read, are not taken back', async () => {
  const repo = repoInMemory({ 'index.html': page('One') });
  assert.deepEqual(await back(repo, 'c0'), { ok: false, reason: 'first' });
  const gh = { request: async () => ({ parents: [{ sha: 'x' }], files: Array.from({ length: 300 }, (_, i) => ({ filename: `${i}.html`, sha: 's' })) }) };
  assert.deepEqual(await takeBack({ gh, repo: 'o/r', branch: 'main', sha: 'y' }), { ok: false, reason: 'many' });
});

test('what the host said becomes a sentence, and is quoted to an owner only when Kiln has none', () => {
  assert.equal(causeOf('Deployment rate limited — retry in 24 hours').code, 'limit');
  assert.equal(causeOf('Resource is limited - try again in 24 hours (more than 100, code: "api-deployments-free-per-day").').code, 'limit');
  assert.equal(causeOf('Error: Pages only supports files up to 25 MiB in size. film.mp4 is too large').code, 'size');
  assert.equal(causeOf('Canceled by the user').code, 'stopped');
  assert.equal(causeOf('Build exceeded maximum duration: timed out').code, 'slow');
  assert.equal(causeOf('Deployment has failed'), null);
  assert.equal(causeOf(undefined), null);
  const owner = buildFailedCopy({ desc: 'Menu update', said: 'Deployment has failed\n run npx x', owner: true });
  assert.equal(owner.text, 'The site’s host could not put it there. It said: “Deployment has failed run npx x” Visitors see the site from before.');
  assert.equal(owner.what, 'Menu update');
  assert.equal(buildFailedCopy({ said: 'Deployment has failed' }).text, 'The site’s host could not put it there. Visitors see the site from before.', 'an invited editor is not shown a host\'s own words');
  for (const s of [BUILD_FAILED_LINE, TAKEN_BACK, TAKEN_BACK_CHANGED, TAKEN_BACK_MANY, owner.head, ...['rate limit', 'too large', 'cancelled', 'timed out'].map(x => buildFailedCopy({ said: x }).text)]) assert.doesNotMatch(s, /[—–]|commit|repo|deploy|\bbuild/i, s);
});

test('the host\'s sentence is read from the deployment, else from the failed mark on the commit', async () => {
  const gh = (answers) => ({ request: async (m, p) => { const k = Object.keys(answers).find(x => p.includes(x)); if (!k) throw new Error(p); return answers[k]; } });
  assert.deepEqual(await deployStory(gh({ '/deployments/7/statuses': [{ state: 'failure', description: 'Too big' }], '/deployments?': [{ id: 7 }] }), 'o/r', 's'), { state: 'failure', said: 'Too big' });
  assert.deepEqual(await deployStory(gh({ '/deployments?': [], '/status': { total_count: 2, state: 'failure', statuses: [{ state: 'success', description: 'Fine' }, { state: 'failure', description: 'No' }] } }), 'o/r', 's'), { state: 'failure', said: 'No' });
  assert.deepEqual(await deployStory(gh({}), 'o/r', 's'), { state: 'unknown', said: '' });
});

test('the editor shows it with a way out, and nothing sends anyone to GitHub to find out why', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /See the change on GitHub to find out why/);
  const notice = main.slice(main.indexOf('function buildFailedNotice('), main.indexOf('let journalTimer = null;'));
  assert.match(notice, /mode === 'admin' && !state\.kept \? `<a class="kiln-status-link"/, 'the link is for an owner who can open it');
  assert.match(notice, /escapeHtml\(copy\.text\)/, 'the host\'s words are text, never markup');
  assert.match(notice, /state\.lastRecord\?\.sha === entry\.sha/);
});
