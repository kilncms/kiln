/** The whole site back to an earlier day (src/editor/whole-site.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeGh } from '../src/github.js';
import { fakeGitHub } from './github-fake.js';
import { withFetch } from './worker-harness.js';
import { changeSaid, staysAsItIs, difference, lookBack, takeSiteBack, undoSiteBack, daysOf, whatHappens, tookSiteBack, wholeSiteMessage, offersWholeSite, siteBackCopy } from '../src/editor/whole-site.js';
import { deletedPager, bringBack } from '../src/editor/deleted-pages.js';
import { deleteWithLinks } from '../src/editor/page-links.js';

const FILES = { 'index.html': '<h1>Hill Bakery</h1>', 'about.html': '<p>Us</p>', 'menu.html': '<p>Rye $6</p>', 'style.css': 'a{}', 'pic.jpg': 'old picture',
  'assets/kiln-config.js': 'config 1', 'assets/kiln-editor.js': 'editor 1', _headers: '/* x: 1', 'kiln.html': 'sign in 1', '.github/workflows/a.yml': 'a' };
const start = (files = FILES) => {
  const g = fakeGitHub({ repo: 'ada/club', files });
  return { g, run: (fn) => withFetch((url, init) => g.handler(String(url), init), () => fn({ gh: makeGh({ token: () => 'tok' }), repo: 'ada/club', branch: 'main' })) };
};
const all = (g, ref) => Object.fromEntries(g.paths(ref).map(p => [p, g.read(p, ref)]));

test('the site goes back in one change: pages, pictures and styles; its workings and what was added stay', async () => {
  const { g, run } = start();
  const then = g.head();
  g.commit({ 'index.html': '<h1>Oops</h1>', 'about.html': null, 'news.html': '<p>New</p>', 'style.css': 'a{color:red}', 'pic.jpg': 'new picture', 'new.pdf': 'a file',
    'assets/kiln-config.js': 'config 2', 'assets/kiln-editor.js': 'editor 2', _headers: '/* x: 2', 'kiln.html': 'sign in 2', '.github/workflows/a.yml': 'b' });
  const before = g.head();
  await run(async (at) => {
    const look = await lookBack({ ...at, sha: then });
    assert.deepEqual([look.ok, look.changed, look.back, look.gone, look.others], [true, ['index.html'], ['about.html'], ['news.html'], 2]);
    assert.deepEqual(whatHappens(look).map(r => [r.says, r.pages]), [['1 page goes back to how it was', ['the home page']], ['1 page comes back that was deleted since', ['/about.html']],
      ['1 page made since comes off the site', ['/news.html']], ['2 pictures, styles and other files go back too', []]]);
    const r = await takeSiteBack({ ...at, look, when: 'on December 24 at 7:50 PM' });
    assert.equal(r.ok, true);
    assert.deepEqual(g.commits.get(g.head()).parents, [before]);
    assert.equal(tookSiteBack(g.commits.get(g.head()).message), true);
    assert.deepEqual(all(g), { ...FILES, 'new.pdf': 'a file', 'assets/kiln-config.js': 'config 2', 'assets/kiln-editor.js': 'editor 2', _headers: '/* x: 2', 'kiln.html': 'sign in 2', '.github/workflows/a.yml': 'b' });
    assert.deepEqual(await lookBack({ ...at, sha: then }), { ok: false, reason: 'same' });
    // Undo: exactly the site from a moment before, in one more change.
    assert.equal((await undoSiteBack({ ...at, commit: r.commit.sha, before })).ok, true);
    assert.deepEqual(all(g), all(g, before));
  });
});

test('a program and a link among the files come back as what they were, not as plain files', async () => {
  const { g, run } = start({ ...FILES, 'tool.sh': '#!/bin/sh', 'latest.html': 'menu.html' });
  const kinds = (ref) => { const t = g.trees.get(g.commits.get(ref).tree); return ['tool.sh', 'latest.html', 'about.html'].map(p => t.get(p).mode); };
  const t = g.trees.get(g.commits.get(g.head()).tree);
  t.get('tool.sh').mode = '100755'; t.get('latest.html').mode = '120000';
  const then = g.head();
  g.commit({ 'tool.sh': 'changed', 'latest.html': 'changed', 'about.html': 'changed' });
  await run(async (at) => {
    const r = await takeSiteBack({ ...at, look: await lookBack({ ...at, sha: then }), when: 'x' });
    assert.equal(r.ok, true);
    assert.deepEqual(kinds(g.head()), ['100755', '120000', '100644']);
  });
});

test('somebody publishes meanwhile: nothing is written, neither by the step nor by its undo', async () => {
  const { g, run } = start();
  const then = g.head();
  g.commit({ 'index.html': '<h1>Oops</h1>' });
  await run(async (at) => {
    const look = await lookBack({ ...at, sha: then });
    g.commit({ 'menu.html': '<p>Rye $7</p>' });
    let now = all(g);
    assert.deepEqual(await takeSiteBack({ ...at, look, when: 'then' }), { ok: false, reason: 'moved' });
    assert.deepEqual(all(g), now);
    const again = await lookBack({ ...at, sha: then }), before = g.head();
    const r = await takeSiteBack({ ...at, look: again, when: 'then' });
    g.commit({ 'about.html': '<p>All of us</p>' });
    now = all(g);
    assert.deepEqual(await undoSiteBack({ ...at, commit: r.commit.sha, before }), { ok: false, reason: 'since' });
    assert.deepEqual(all(g), now);
  });
});

test('a day from before Kiln, and a site with more files than GitHub lists, are refused', async () => {
  const { g, run } = start({ 'index.html': '<h1>Hill</h1>' });
  const then = g.head();
  g.commit({ 'assets/kiln-config.js': 'c', 'index.html': '<h1 data-cms="t">Hill</h1>' });
  await run(async (at) => {
    assert.deepEqual(await lookBack({ ...at, sha: then }), { ok: false, reason: 'before' });
    const gh = { request: async (m, p) => { const r = await at.gh.request(m, p); return /\/git\/trees\//.test(p) ? { ...r, truncated: true } : r; } };
    assert.deepEqual(await lookBack({ ...at, gh, sha: then }), { ok: false, reason: 'large' });
  });
});

test('a page that comes back is not led away any more', async () => {
  const { g, run } = start({ ...FILES, _redirects: '/old /new 301\n' });
  const then = g.head();
  await run(async (at) => {
    await deleteWithLinks({ ...at, path: 'about.html', hosts: [], forward: '/menu.html' });
    assert.match(g.read('_redirects'), /^# Kiln/);
    const look = await lookBack({ ...at, sha: then });
    assert.equal((await takeSiteBack({ ...at, look, when: 'then' })).ok, true);
    assert.equal(g.read('about.html'), FILES['about.html']);
    assert.equal(g.read('_redirects'), '/old /new 301\n');
  });
});

test('a page made since and taken off is listed under Deleted pages, and can be brought back', async () => {
  const { g, run } = start();
  const then = g.head();
  g.commit({ 'news.html': '<p>New</p>' }, 'New page: News (via Kiln)');
  await run(async (at) => {
    const look = await lookBack({ ...at, sha: then });
    await takeSiteBack({ ...at, look, when: 'then' });
    const rows = await deletedPager(at).next();
    assert.deepEqual(rows.map(r => r.path), ['news.html']);
    assert.equal((await bringBack({ ...at, ...rows[0], hosts: [], wait: async () => {} })).ok, true);
    assert.equal(g.read('news.html'), '<p>New</p>');
  });
});

test('a site in a folder of its repository: nothing outside the folder is touched', () => {
  const m = (o) => new Map(Object.entries(o));
  const d = difference(m({ 'site/index.html': '1', 'tool.js': '1', 'site/assets/kiln.js': '1' }), m({ 'site/index.html': '2', 'tool.js': '2', 'site/assets/kiln.js': '2', 'other.html': '3' }), 'site');
  assert.deepEqual(d.files, [{ path: 'site/index.html', sha: '1' }]);
});

test('what stays as it is: Kiln and the host, and nothing a visitor reads', () => {
  for (const p of ['assets/kiln.js', 'assets/kiln-config.js', 'kiln.html', '_headers', '_redirects', 'CNAME', 'netlify.toml', 'package.json', 'functions/api.js', '_worker.js', '.well-known/x', 'README.md']) assert.ok(staysAsItIs(p), p);
  for (const p of ['index.html', 'kilns/index.html', 'assets/style.css', 'js/site.js', 'assets/oven.jpg', 'data/menu.json', 'robots.txt', 'sitemap.xml']) assert.ok(!staysAsItIs(p), p);
});

test('the days, newest first; the newest change is the site as it is now and no way back', () => {
  const c = (sha, date, message = 'x', name = 'Rosa (via Kiln)') => ({ sha, commit: { author: { name, date }, message } });
  const days = daysOf([c('e', '2026-12-25T15:00:00'), c('d', '2026-12-25T09:00:00'), c('b', '2026-12-24T20:00:00'), c('a', '2026-12-24T08:00:00')], { now: 'e' });
  assert.deepEqual(days.map(d => d.changes.map(x => x.sha)), [['d'], ['b', 'a']]);
  assert.equal(days[0].changes[0].by, 'Rosa');
});

test('a change is told for the whole site, not for one of its pages', () => {
  const keyName = (k) => k.replace(/_/g, ' ');
  for (const [m, said] of [['Edit index.html: hero_title, intro (via Kiln)', 'Edited the home page: hero title, intro'], ['Delete about.html (via Kiln)\n\nIts links were taken out on 3 pages.', 'Deleted /about.html'],
    ['Bring back about/index.html (via Kiln)', 'Brought back /about/'], ['Page settings: menu.html (via Kiln)', 'Page settings of /menu.html'], ['New page: News (via Kiln)', 'New page: News'],
    ['Update menu on 4 pages (via Kiln)', 'Update menu on 4 pages'], ['fix typo', 'fix typo'], ['', 'A change']]) assert.equal(changeSaid(m, { keyName }), said);
});

test('it is the owner\'s, for sites whose pages are files, and it says what it did', () => {
  const on = { mode: 'admin', gh: {}, sandbox: false, source: false };
  assert.equal(offersWholeSite(on), true);
  for (const no of [{ mode: 'editor' }, { gh: null }, { sandbox: true }, { source: true }]) assert.equal(offersWholeSite({ ...on, ...no }), false);
  assert.equal(tookSiteBack(wholeSiteMessage('on December 24 at 7:50 PM')), true);
  assert.equal(tookSiteBack('Edit index.html: title (via Kiln)'), false);
  assert.equal(siteBackCopy({ when: 'x', look: { gone: ['a.html'] }, here: 'a.html' }).ok, 'Go to the home page');
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.match(main, /openWholeSite: takesWholeSiteBack\(\) \? openWholeSite : null/);
});

test('only what the branch itself went through is a day to go back to: the changes of a branch that was merged in are not', () => {
  const c = (sha, at, ...parents) => ({ sha, parents: parents.map(p => ({ sha: p })), commit: { message: sha, author: { name: 'Ada' }, committer: { date: `2026-12-${at}` } } });
  const list = [c('now', '25T15:00:00', 'merge'), c('merge', '25T12:00:00', 'b', 'side2'), c('side2', '25T11:00:00', 'side1'), c('side1', '24T22:00:00', 'a'), c('b', '24T10:00:00', 'a'), c('a', '23T10:00:00')];
  assert.deepEqual(daysOf(list, { now: 'now' }).map(d => d.changes.map(x => x.sha)), [['merge'], ['b'], ['a']]);
});

test('the members’ sign-in page and the proofs of who owns the site stay', () => {
  for (const f of ['members-login.html', 'google0123456789abcdef.html', 'pinterest-1a2b3.html', 'yandex_0a1b2c3d.html']) assert.equal(staysAsItIs(f), true, f);
  for (const f of ['members/index.html', 'google.html', 'our-google-reviews.html', 'pinterest.html']) assert.equal(staysAsItIs(f), false, f);
});
