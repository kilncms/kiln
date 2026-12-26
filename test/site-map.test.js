/** The sitemap goes along when a page is made, undone, deleted and brought back (src/editor/site-map.js, new-from-site.js, page-links.js, deleted-pages.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGh, commitFresh } from '../src/github.js';
import { fakeGitHub } from './github-fake.js';
import { withFetch } from './worker-harness.js';
import { sitemapChanges, sitemapAlong, publicAddress, ownHost, withSitemapLine, saysOfItself, sitemapFiles } from '../src/editor/site-map.js';
import { createNew, takeBack } from '../src/editor/new-from-site.js';
import { deleteWithLinks } from '../src/editor/page-links.js';
import { bringBack } from '../src/editor/deleted-pages.js';

const page = (title, head = '') => `<!doctype html>\n<html><head><title>${title}</title>${head}</head><body><header><nav><a href="/">Home</a><a href="/about.html">About</a><a href="/c.html">C</a></nav></header>\n<main><h1>${title}</h1><p>Some words about ${title}, long enough to be running text on a page of a small site by the sea.</p></main><footer><p>The mill, 2026</p></footer></body></html>\n`;
const NO = '<meta name="robots" content="noindex, nofollow">';
const u = (p) => `  <url>\n    <loc>https://s.example${p}</loc>\n  </url>\n`;
const map = (...p) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${p.map(u).join('')}</urlset>\n`;
const site = (over = {}) => ({ 'index.html': page('Home', '<link rel="canonical" href="https://s.example/">'), 'about.html': page('About'), 'c.html': page('C'), ...over });
const changes = (files, add, more = {}) => sitemapChanges({ files: new Set(Object.keys(files)), file: async (n) => (n in files ? { text: files[n], sha: n, bom: false } : null), add, ...more });
const at = (c) => Object.fromEntries(c.map(x => [x.rel, x.after]));
const NEW = [{ rel: 'new.html', html: page('New') }];
const make = { here: 'https://s.example/about.html', at: 'about.html' };

test('a page goes in; hidden ones, members pages, templates, "not found" and the sign-in page never do', async () => {
  const f = site({ 'sitemap.xml': map('/', '/about.html') });
  assert.deepEqual(at(await changes(f, NEW)), { 'sitemap.xml': map('/', '/about.html', '/new.html') });
  for (const p of [{ rel: 'new.html', html: page('x', NO) }, ...['404.html', 'kiln.html', '_templates/page.html', 'members/a.html', 'members-login.html'].map(rel => ({ rel, html: page('x') }))]) assert.deepEqual(await changes(f, [p], { make }), [], p.rel);
});

test('a list of sitemaps: the one that holds its neighbours; one kept elsewhere is left', async () => {
  const index = (...n) => `<sitemapindex>${n.map(x => `<sitemap><loc>https://s.example/${x}</loc></sitemap>`).join('')}</sitemapindex>`;
  const f = site({ 'blog/one.html': page('One'), 'sitemap.xml': index('page-sitemap.xml', 'post-sitemap.xml'), 'page-sitemap.xml': map('/', '/about.html'), 'post-sitemap.xml': map('/blog/one.html') });
  assert.deepEqual(Object.keys(at(await changes(f, NEW))), ['page-sitemap.xml']);
  assert.deepEqual(Object.keys(at(await changes(f, [{ rel: 'blog/two.html', html: page('Two') }]))), ['post-sitemap.xml']);
  assert.deepEqual(await changes(site({ 'sitemap.xml': index('made-by-the-host.xml') }), NEW, { make }), []);
  assert.deepEqual(await changes(site({ 'robots.txt': 'Sitemap: https://s.example/elsewhere.xml\n' }), NEW, { make }), []);
  assert.deepEqual(Object.keys(at(await changes(site({ 'robots.txt': 'Sitemap: https://s.example/map.xml\n', 'map.xml': map('/', '/c.html') }), NEW, { make }))), ['map.xml']);
  assert.deepEqual(await sitemapFiles({ files: new Set(['a.html']), file: async () => null }), { names: [], some: false });
});

test('a site with none gets one of its public pages, and robots.txt names it', async () => {
  const f = site({ 'c.html': page('C', NO), 'd.html': page('D', '<link rel="canonical" href="/about.html">'), '404.html': page('404'), 'members/a.html': page('M'), 'robots.txt': 'User-agent: *\nDisallow: /admin/' });
  const want = map('/', '/about.html', '/new.html');
  assert.deepEqual(at(await changes(f, NEW, { make })), { 'sitemap.xml': want, 'robots.txt': 'User-agent: *\nDisallow: /admin/\n\nSitemap: https://s.example/sitemap.xml\n' });
  assert.match(at(await changes(f, NEW, { make: { ...make, bare: true } }))['sitemap.xml'], /s\.example\/new</);
  assert.deepEqual(await changes(f, NEW, { make, editor: true }), [], 'an invited editor makes none');
  assert.deepEqual(await changes(f, NEW), []);
  assert.deepEqual(await changes({ ...f, 'robots.txt': 'User-agent: *\nDisallow: /' }, NEW, { make }), [], 'it keeps search engines out');
  assert.deepEqual(Object.keys(at(await changes(site(), NEW, { make }))), ['sitemap.xml'], 'no robots.txt is made');
  assert.deepEqual(await changes({ ...site(), 'index.html': page('Home') }, NEW, { make: { here: 'https://x.pages.dev/about', at: 'about.html' } }), []);
});

test('the public address is taken only when it is certain', () => {
  const home = (href) => page('Home', `<link rel="canonical" href="${href}">`);
  assert.deepEqual(publicAddress({ home: home('https://s.example/') }), { origin: 'https://s.example', top: '' });
  assert.deepEqual(publicAddress({ home: page('H', '<meta property="og:url" content="https://s.example/shop/index.html">') }), { origin: 'https://s.example', top: '/shop' });
  assert.deepEqual(publicAddress({ here: 'https://s.example/shop/about', at: 'about.html' }), { origin: 'https://s.example', top: '/shop' });
  assert.deepEqual(publicAddress({ here: 'https://s.example/shop/', at: 'index.html' }), { origin: 'https://s.example', top: '/shop' });
  assert.equal(publicAddress({ home: home('https://old.example/'), here: 'https://s.example/', at: 'index.html' }), null, 'the two name different sites');
  assert.ok(publicAddress({ home: home('https://www.s.example/'), here: 'https://s.example/', at: 'index.html' }));
  assert.equal(publicAddress({ home: home('/'), here: 'https://ada.github.io/x/', at: 'index.html' }), null);
  for (const h of ['a.workers.dev', 'a.pages.dev', 'a.netlify.app', 'a.vercel.app', 'a.github.io', 'localhost:8788', '127.0.0.1', 'mini']) assert.equal(ownHost(h), false, h);
  assert.equal(withSitemapLine('Sitemap: /x.xml', 'y'), 'Sitemap: /x.xml');
  assert.equal(saysOfItself(page('x', '<meta name="googlebot" content="none">')).hidden, true);
});

const start = (files) => {
  const g = fakeGitHub({ repo: 'ada/club', files });
  return { g, run: (fn) => withFetch((url, init) => g.handler(String(url), init), () => fn({ gh: makeGh({ token: () => 'tok' }), repo: 'ada/club', branch: 'main', root: '' })) };
};
const made = (o, more = {}) => createNew({ ...o, kind: 'page', title: 'Our team', slug: 'our-team', start: 'about.html', starts: ['about.html', 'c.html', 'index.html'], owner: true, sitemap: { make }, ...more });

test('making, undoing, deleting and bringing back: always one change, and the sitemap is right after each', async () => {
  const files = site({ 'sitemap.xml': map('/', '/about.html', '/c.html') }), { g, run } = start(files);
  await run(async (o) => {
    const before = g.head(), r = await made(o);
    assert.deepEqual(g.commits.get(g.head()).parents, [before]);
    assert.equal(g.read('sitemap.xml'), map('/', '/about.html', '/c.html', '/our-team.html'));
    assert.doesNotMatch(g.commits.get(g.head()).message, /sitemap/);
    // Somebody adds a page after it: Undo takes this one's entry only.
    g.commit({ 'sitemap.xml': map('/', '/about.html', '/c.html', '/our-team.html', '/later.html'), 'later.html': page('Later') });
    assert.equal((await takeBack({ ...o, made: r.made, title: 'Our team', kind: 'page' })).ok, true);
    assert.deepEqual([g.read('our-team.html'), g.read('sitemap.xml')], [null, map('/', '/about.html', '/c.html', '/later.html')]);

    const parent = g.head(), { commit } = await deleteWithLinks({ ...o, path: 'about.html' });
    assert.equal(g.read('sitemap.xml'), map('/', '/c.html', '/later.html'));
    g.commit({ 'sitemap.xml': map('/', '/c.html', '/more.html'), 'more.html': page('More') });
    const now = g.head();
    assert.equal((await bringBack({ ...o, path: 'about.html', sha: commit.sha, when: '2026-12-01T00:00:00Z', from: [parent], wait: async () => {} })).ok, true);
    assert.deepEqual(g.commits.get(g.head()).parents, [now]);
    assert.equal(g.read('sitemap.xml'), map('/', '/c.html', '/more.html', '/about.html'));
  });
});

test('undone at once, the site is as it was, also when the sitemap was made with the page', async () => {
  for (const files of [site({ 'sitemap.xml': map('/', '/about.html') }), site({ 'robots.txt': 'User-agent: *\n' })]) {
    const { g, run } = start(files), was = Object.fromEntries(g.paths().map(p => [p, g.read(p)]));
    await run(async (o) => {
      const r = await made(o);
      assert.match(g.read('sitemap.xml'), /our-team\.html/);
      assert.equal((await takeBack({ ...o, made: r.made, title: 'Our team', kind: 'page' })).ok, true);
    });
    assert.deepEqual(Object.fromEntries(g.paths().map(p => [p, g.read(p)])), was);
  }
});

test('a service that refuses the sitemap: the page is made without it', async () => {
  const { g } = start(site({ 'sitemap.xml': map('/', '/about.html') }));
  let refused = 0;
  const handler = async (url, init) => {
    if (init?.method === 'POST' && /\/git\/trees$/.test(url) && /sitemap\.xml/.test(init.body)) { refused++; return new Response(JSON.stringify({ error: 'no', path: 'sitemap.xml' }), { status: 415, headers: { 'Content-Type': 'application/json' } }); }
    return g.handler(url, init);
  };
  await withFetch((url, init) => handler(String(url), init), () => made({ gh: makeGh({ token: () => 'tok' }), repo: 'ada/club', branch: 'main', root: '' }, { owner: false }));
  assert.equal(refused, 1);
  assert.ok(g.read('our-team.html'));
  assert.equal(g.read('sitemap.xml'), map('/', '/about.html'));
});

test('a page made from the site\'s own template: the same, worked out again when somebody saved meanwhile', async () => {
  const top = 'site/', start = Object.fromEntries(Object.entries(site({ 'sitemap.xml': `\ufeff${map('/', '/about.html')}` })).map(([p, t]) => [top + p, t]));
  for (const editor of [false, true]) {
    const gh = fakeGitHub({ repo: 'ada/club', files: start });
    let once = true;
    gh.onWrite(() => {   // two people at once: a page and its entry come in between the reading and the writing
      if (!once) return;
      once = false;
      gh.commit({ 'site/theirs.html': page('Theirs'), 'site/sitemap.xml': `\ufeff${map('/', '/about.html', '/theirs.html')}` });
    });
    await withFetch((url, init) => gh.handler(String(url), init), async () => {
      const write = (rel) => commitFresh(makeGh({ token: () => 'tok' }), 'ada/club', 'main', async ({ list, read }) => {
        const there = new Map((await list()).tree.map(t => [t.path, t.sha]));
        return { files: [{ path: top + rel, text: page('New') }, ...await sitemapAlong({ there, read, root: top, add: [{ rel, html: page('New') }], make, editor })], message: 'x' };
      }, { wait: async () => {} });
      const r = await write('new.html');
      assert.equal(r.tries, 2);
      assert.equal(gh.read('site/sitemap.xml'), `\ufeff${map('/', '/about.html', '/theirs.html', '/new.html')}`);
      assert.ok(gh.read('site/theirs.html') && gh.read('site/new.html'));
    });
  }
  // No sitemap yet: the owner's page makes one, an invited editor's does not.
  for (const editor of [false, true]) {
    const files = await sitemapAlong({ there: new Map(Object.keys(site()).map(p => [p, p])), read: async (p) => ({ text: site()[p], sha: p }), add: NEW, make, editor });
    assert.deepEqual(files.map(f => f.path), editor ? [] : ['sitemap.xml']);
  }
});
