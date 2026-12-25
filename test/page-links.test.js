/**
 * Deleting a page takes its links out of the menu and the list of posts too,
 * in the same change, and "Bring it back" puts them back
 * (src/editor/page-links.js, deleted-pages.js, own-dialogs.js).
 *
 * The page used to go alone: every page's menu, and the blog, went on leading
 * to it, and a visitor who pressed the link got nowhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGh, decodeContent } from '../src/github.js';
import { fakeGitHub } from './github-fake.js';
import { withFetch } from './worker-harness.js';
import { menuCuts } from '../src/editor/menu-links.js';
import { linksOffered, deleteWithLinks, linksOn, tookMore } from '../src/editor/page-links.js';
import { bringBack, leftWords, pageEvent, deletedPath } from '../src/editor/deleted-pages.js';
import { ownDialogCopy } from '../src/editor/own-dialogs.js';

const page = (menu, main) => `<!doctype html>\n<html><body>\n<nav data-cms-menu="menu">${menu}</nav>\n<main data-cms="body">${main}</main>\n</body></html>\n`;
const MENU = '\n  <a href="/">Home</a>\n  <a class="cta" href="/about.html">About</a>\n  <a href="/blog/">Blog</a>\n';
const NO_ABOUT = '\n  <a href="/">Home</a>\n  <a href="/blog/">Blog</a>\n';
const card = (n) => `\n  <article>\n    <h2 data-cms="post_list_title"><a href="/${n}.html">${n}</a></h2>\n  </article>`;
const blog = (...posts) => `<!doctype html>\n<html><body>\n<nav data-cms-menu="menu">${MENU}</nav>\n<div data-cms-list="post_list">${posts.map(card).join('')}\n</div>\n</body></html>\n`;
const FILES = {
  'index.html': page(MENU, '<p>Read <a href="/about.html">about us</a>.</p>'),
  'about.html': page(MENU, '<p>Us</p>'),
  'one.html': page(MENU, '<p>1</p>'), 'two.html': page(MENU, '<p>2</p>'),
  'blog/index.html': blog('two', 'one'),
  'plain.html': '<p>No menu, <a href="/about.html">a link</a></p>',
  'style.css': 'a{}',
};
const start = (files = FILES) => {
  const g = fakeGitHub({ repo: 'ada/club', files });
  return { g, run: (fn) => withFetch((url, init) => g.handler(String(url), init), () => fn({ gh: makeGh({ token: () => 'tok' }), repo: 'ada/club', branch: 'main', root: '' })) };
};
const wait = async () => {};

test('what is offered: the menu when the page is in it, the blog list when a card there leads to it, and nothing otherwise', async () => {
  const { run } = start();
  await run(async (at) => {
    const ask = (path) => linksOffered({ ...at, path, text: FILES[path] });
    assert.deepEqual(await ask('about.html'), { menu: true, list: false });
    assert.deepEqual(await ask('two.html'), { menu: false, list: true });
    assert.equal(await ask('plain.html'), null);
    assert.equal(await ask('index.html'), null);   // the home page: everything leads there
  });
});

test('the page and its links go in one change, and everything else stays byte for byte', async () => {
  const { g, run } = start();
  const before = g.head();
  await run(async (at) => {
    const did = await deleteWithLinks({ ...at, path: 'about.html' });
    assert.deepEqual([did.menu, did.list], [4, 0]);
    assert.equal(did.commit.sha, g.head());
  });
  const c = g.commits.get(g.head());
  assert.deepEqual(c.parents, [before]);
  assert.equal(deletedPath(c.message), 'about.html');
  assert.equal(tookMore(c.message), true);
  assert.equal(g.read('about.html'), null);
  for (const p of ['index.html', 'one.html', 'two.html', 'blog/index.html']) assert.equal(g.read(p), FILES[p].replace(MENU, NO_ABOUT), p);
  for (const p of ['plain.html', 'style.css']) assert.equal(g.read(p), FILES[p]);   // a link in the words stays
});

test('a post leaves the blog list with its own card, whole', async () => {
  const { g, run } = start();
  await run(async (at) => assert.deepEqual((({ menu, list }) => [menu, list])(await deleteWithLinks({ ...at, path: 'two.html' })), [0, 1]));
  assert.equal(g.read('blog/index.html'), blog('one'));
  assert.equal(g.read('index.html'), FILES['index.html']);
});

test('brought back a moment later: the page and its links are as they were, in one change', async () => {
  const { g, run } = start();
  const was = Object.fromEntries(g.paths().map(p => [p, g.read(p)]));
  const blob = g.trees.get(g.commits.get(g.head()).tree).get('about.html').sha;
  await run(async (at) => {
    const { commit } = await deleteWithLinks({ ...at, path: 'about.html' });
    const back = await bringBack({ ...at, path: 'about.html', blob, sha: commit.sha, wait });
    assert.equal(back.ok, true);
    assert.equal(decodeContent(back.base64), FILES['about.html']);
    assert.deepEqual(g.commits.get(g.head()).parents, [commit.sha]);
    assert.deepEqual(Object.fromEntries(g.paths().map(p => [p, g.read(p)])), was);
    assert.deepEqual(await bringBack({ ...at, path: 'about.html', blob, sha: commit.sha, wait }), { ok: false, reason: 'back' });
  });
});

test('brought back later: a page changed since keeps its change and gets the link again, and one that has the link again gets no second', async () => {
  const { g, run } = start();
  await run(async (at) => {
    const parent = g.head();
    const { commit } = await deleteWithLinks({ ...at, path: 'about.html' });
    const own = NO_ABOUT.replace('<a href="/blog/">', '<a href="/about.html">About us</a>\n  <a href="/blog/">');
    g.commit({ 'one.html': page(NO_ABOUT, '<p>New words</p>'), 'two.html': page(own, '<p>2</p>'), 'index.html': page('<b>Another menu</b>', '<p>x</p>') });
    const back = await bringBack({ ...at, path: 'about.html', sha: commit.sha, when: '2026-12-01T00:00:00Z', from: [parent], wait });
    assert.equal(back.ok, true);
    assert.equal(g.read('about.html'), FILES['about.html']);
    assert.equal(g.read('one.html'), page(MENU, '<p>New words</p>'));
    assert.equal(g.read('two.html'), page(own, '<p>2</p>'));
    assert.equal(g.read('index.html'), page('<b>Another menu</b>', '<p>x</p>'));   // no place for it can be told: left alone
    assert.equal(g.read('blog/index.html'), FILES['blog/index.html']);
  });
});

test('GitHub still answering with how the site was before the delete: asked again, and the links are not lost', async () => {
  const { g, run } = start();
  const old = g.head(), blob = g.trees.get(g.commits.get(old).tree).get('about.html').sha;
  await run(async (at) => {
    const { commit } = await deleteWithLinks({ ...at, path: 'about.html' });
    let stale = 2, waited = 0;
    const gh = { ...at.gh, request: async (method, path, body) => {
      const answer = await at.gh.request(method, path, body);
      return method === 'GET' && /\/git\/ref\//.test(path) && stale-- > 0 ? { ...answer, object: { ...answer.object, sha: old } } : answer;
    } };
    assert.equal((await bringBack({ ...at, gh, path: 'about.html', blob, sha: commit.sha, wait: async () => { waited++; } })).ok, true);
    assert.equal(waited, 2);
    assert.equal(g.read('one.html'), FILES['one.html']);
  });
});

test('somebody saves while the page is being deleted: their change stays, and the link goes from it', async () => {
  const { g, run } = start();
  await run(async (at) => {
    let once = true;
    const gh = { ...at.gh, request: async (method, path, body) => {
      if (once && method === 'PATCH') { once = false; g.commit({ 'one.html': page(MENU, '<p>Meanwhile</p>') }); }
      return at.gh.request(method, path, body);
    } };
    await deleteWithLinks({ ...at, gh, path: 'about.html' });
    assert.equal(g.read('one.html'), page(NO_ABOUT, '<p>Meanwhile</p>'));
    assert.equal(g.read('about.html'), null);
  });
});

test('menus of other shapes: lists, a line between links, a menu that opens, the same page twice, the site by its full address', () => {
  const without = (inner) => { let out = inner; for (const c of menuCuts(inner, h => h === '/a').reverse()) out = out.slice(0, c.start) + out.slice(c.end); return out; };
  assert.equal(without('<ul>\n <li><a href="/a">A</a></li>\n <li><a href="/b">B</a></li>\n</ul>'), '<ul>\n <li><a href="/b">B</a></li>\n</ul>');
  assert.equal(without('<ul>\n <li><a href="/b">B</a></li>\n <li class="x"><a href="/a"><i></i>A</a></li>\n</ul>'), '<ul>\n <li><a href="/b">B</a></li>\n</ul>');
  assert.equal(without('<a href="/b">B</a> | <a href="/a">A</a> | <a href="/c">C</a>'), '<a href="/b">B</a> | <a href="/c">C</a>');
  assert.equal(without('<a href="/a">A</a> | <a href="/c">C</a>'), '<a href="/c">C</a>');
  assert.equal(without('<a href="/a">A</a> <a href="/a">A2</a> <a href="/c">C</a>'), ' <a href="/c">C</a>');
  const opens = '<ul><li><a href="/a">A</a><ul><li><a href="/b">B</a></li></ul></li></ul>';
  assert.equal(without(opens), opens);
  const html = page('<a href="#">Top</a> <a href="https://club.example/about.html">About</a> <a href="https://other.example/about.html">Theirs</a>', '');
  const on = linksOn(html, 'one.html', { place: 'about', places: new Set(['about']), hosts: ['club.example'] });
  assert.deepEqual(on.menu.map(c => html.slice(c.start, c.end).trim()), ['<a href="https://club.example/about.html">About</a>']);
  assert.deepEqual(linksOn(html, 'about.html', { place: 'about', places: new Set(['about']) }).menu, []);   // "#" on the page itself is no link to it
});

test('the words: a box that names where the links are, and what was done is said once', () => {
  const ask = (links) => ownDialogCopy('delete-page', { path: 'about.html', links });
  assert.equal(ask({ menu: true, list: true }).tick, 'Take it out of the menu and the blog list too');
  assert.equal(ask({ menu: true, list: false }).tick, 'Take it out of the menu too');
  assert.doesNotMatch(ask({ menu: true }).body, /Site menu/);
  assert.equal(ask(null).tick, undefined);
  assert.match(ask(null).body, /take that out in Site menu/);
  assert.match(ownDialogCopy('page-deleted', { path: 'a.html', took: { menu: 3, list: 0 } }).body, /It is out of the menu too\./);
  assert.match(ownDialogCopy('page-deleted', { path: 'a.html', took: null }).body, /check your site menu/);
});

test('History of another page: the change is not that page’s own delete', () => {
  const m = 'Delete about.html (via Kiln)\n\nIts links were taken out on 4 pages.';
  assert.equal(pageEvent(m, 'about.html'), 'gone');
  assert.equal(pageEvent(m, 'one.html'), '');
  assert.equal(pageEvent(m), 'gone');
});

test('a page with another file at the same address keeps its links: they go on working', async () => {
  const { run } = start({ ...FILES, 'about/index.html': page(MENU, '<p>Us, too</p>') });
  await run(async (at) => assert.equal(await linksOffered({ ...at, path: 'about.html', text: FILES['about.html'] }), null));
});

test('brought back: pages where the place of the link was changed since are counted and said', async () => {
  const { g, run } = start();
  await run(async (at) => {
    const parent = g.head();
    const { commit } = await deleteWithLinks({ ...at, path: 'about.html' });
    g.commit({ 'index.html': page('<b>Another menu</b>', '<p>x</p>') });
    const back = await bringBack({ ...at, path: 'about.html', sha: commit.sha, when: '2026-12-01T00:00:00Z', from: [parent], wait });
    assert.deepEqual([back.ok, back.left], [true, 1]);
  });
  assert.equal(leftWords(0), '');
  assert.match(leftWords(1), /not back on one page, which was changed since\. Add it there/);
  assert.match(leftWords(3), /not back on 3 pages, which were changed since/);
});

// ─── Its address leads on ────────────────────────────────────────────────────

const MAP = '<urlset>\n  <url><loc>https://club.example/</loc></url>\n  <url><loc>https://club.example/about</loc></url>\n</urlset>\n';
const RULES = '/old /new 301\n/* /404.html 404\n';
const all = (g) => Object.fromEntries(g.paths().map(p => [p, g.read(p)]));

test('the page, its links, its address and its line in the sitemap: one change, and all of it comes back with the page', async () => {
  const files = { ...FILES, 'sitemap.xml': MAP, _redirects: RULES };
  const { g, run } = start(files);
  const blob = g.trees.get(g.commits.get(g.head()).tree).get('about.html').sha, was = all(g), before = g.head();
  await run(async (at) => {
    const did = await deleteWithLinks({ ...at, path: 'about.html', forward: '/blog/' });
    assert.deepEqual([did.menu, did.forward], [4, '/blog/']);
    assert.deepEqual(g.commits.get(g.head()).parents, [before]);
    assert.match(g.read('_redirects'), /^# Kiln: [^\n]+\n\/about \/blog\/ 301\n\/about\/ \/blog\/ 301\n\/about\.html \/blog\/ 301\n\/old \/new 301\n/);
    assert.equal(g.read('sitemap.xml'), '<urlset>\n  <url><loc>https://club.example/</loc></url>\n</urlset>\n');
    assert.equal(tookMore(g.commits.get(g.head()).message), true);
    assert.equal((await bringBack({ ...at, path: 'about.html', blob, sha: did.commit.sha, wait })).ok, true);
    assert.deepEqual(all(g), was);
  });
});

test('no links taken out, only the address: the lines still go when the page comes back, also after other lines were written', async () => {
  const { g, run } = start();
  const blob = g.trees.get(g.commits.get(g.head()).tree).get('about.html').sha;
  await run(async (at) => {
    const did = await deleteWithLinks({ ...at, path: 'about.html', links: false, forward: '/' });
    assert.deepEqual([did.menu, did.list, did.forward], [0, 0, '/']);
    assert.equal(g.read('one.html'), FILES['one.html']);
    g.commit({ _redirects: g.read('_redirects') + '/mine /one.html\n' });
    assert.equal((await bringBack({ ...at, path: 'about.html', blob, sha: did.commit.sha, wait })).ok, true);
    assert.equal(g.read('_redirects'), '/mine /one.html\n');
    // And when nothing else is in it, the file goes too.
    const again = await deleteWithLinks({ ...at, path: 'plain.html', links: false, forward: '/' });
    g.commit({ _redirects: g.read('_redirects').replace('/mine /one.html\n', '') });
    assert.equal((await bringBack({ ...at, path: 'plain.html', blob: g.trees.get(g.commits.get(again.commit.sha).tree).get('one.html').sha, sha: again.commit.sha, wait })).ok, true);
    assert.equal(g.read('_redirects'), null);
  });
});

test('nowhere, a page that is gone meanwhile, or another file at the address: no line is written', async () => {
  const { g, run } = start({ ...FILES, 'one/index.html': page(MENU, '<p>1, too</p>') });
  await run(async (at) => {
    assert.equal((await deleteWithLinks({ ...at, path: 'about.html' })).forward, '');
    assert.equal((await deleteWithLinks({ ...at, path: 'two.html', forward: '/about.html' })).forward, '');
    assert.equal((await deleteWithLinks({ ...at, path: 'one.html', forward: '/' })).forward, '');
    assert.equal(g.read('_redirects'), null);
  });
});

test('the question asks where its visitors go only where the host can send them, and what was done is told', () => {
  const lead = { start: '/blog/', places: [{ href: '/', name: 'The home page' }, { href: '/blog/', name: '/blog/' }] };
  const asked = ownDialogCopy('delete-page', { path: 'about.html', lead });
  assert.equal(asked.pick.value, '/blog/');
  assert.deepEqual(asked.pick.options.map(o => o.value), ['/', '/blog/', '']);
  assert.equal(ownDialogCopy('delete-page', { path: 'about.html', lead: null }).pick, undefined);
  assert.match(ownDialogCopy('page-deleted', { path: 'a.html', took: { menu: 1, list: 0, forward: '/' } }).body, /Whoever still has its address goes to the home page from then on\./);
  assert.doesNotMatch(ownDialogCopy('page-deleted', { path: 'a.html', took: { menu: 1, list: 0, forward: '' } }).body, /address goes/);
});
