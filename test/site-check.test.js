/** The check of the whole site (src/editor/site-check.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGh } from '../src/github.js';
import { fakeGitHub } from './github-fake.js';
import { withFetch } from './worker-harness.js';
import { factsOf, answers, findings, shutsOut, relinked, relink, siteReader, kindSays, rowSays, onPages, ALL_GOOD, PAGES_AT_ONCE, ruledAddresses, answersAll, NOT_JUDGED } from '../src/editor/site-check.js';

const page = (body, { title = 'A page', description = 'What it is', head = '' } = {}) =>
  `<!doctype html><html><head>${title ? `<title>${title}</title>` : ''}${description ? `<meta name="description" content="${description}">` : ''}${head}</head><body>${body}</body></html>`;
const check = (files, more = {}) => findings({ pages: new Map(Object.entries(files).filter(([f]) => /\.html$/.test(f)).map(([f, t]) => [f, factsOf(t)])),
  files: new Map(Object.entries(files).map(([f, t]) => [f, typeof t === 'number' ? t : t.length])), ruled: ruledAddresses(files._redirects, files), robots: files['robots.txt'], ...more });
const kinds = (found) => Object.fromEntries(found.map(k => [k.kind, k.rows]));
const run = (g, fn) => withFetch((url, init) => g.handler(String(url), init), () => fn({ gh: makeGh({ token: () => 'tok' }), repo: 'ada/club', branch: 'main' }));

test('a dead link in the menu is one line for all its pages, with the page that was surely meant', () => {
  const nav = '<nav><a href="/">Home</a> <a href="/menus.html">Our menu</a></nav>';
  const found = kinds(check({ 'index.html': page(nav, { title: 'Home' }), 'about.html': page(nav, { title: 'About' }), 'menu.html': page(nav, { title: 'Menu' }) }));
  assert.deepEqual(Object.keys(found), ['dead']);
  assert.equal(found.dead.length, 1);
  assert.deepEqual([found.dead[0].address, found.dead[0].said, found.dead[0].meant, found.dead[0].pages], ['/menus.html', 'Our menu', '/menu.html', ['index.html', 'about.html', 'menu.html']]);
  assert.equal(rowSays('dead', found.dead[0]).what, '/menus.html, linked as “Our menu”');
});

test('the page that was meant is written the way the site writes its addresses', () => {
  const files = { 'index.html': page('<a href="/menus">M</a><a href="/about">A</a>', { title: 'Home' }), 'about.html': page('', { title: 'About' }), 'menu.html': page('', { title: 'Menu' }) };
  assert.equal(check(files)[0].rows[0].meant, '/menu');
  assert.equal(check({ ...files, 'index.html': page('<a href="/menus">M</a>', { title: 'Home' }) })[0].rows[0].meant, '/menu.html');   // works on every host
});

test('what leads somewhere is left alone: files, folders, redirects, functions, other sites, telephone, templates', () => {
  const links = ['/', 'about', '/about/', 'about.html', '/about?x=1', '/shop', '/shop/', '/menu.pdf', '/old', '/blog/anything', '/api/form', 'https://other.example/nope', '//other.example/x',
    'tel:+1', 'mailto:a@b.c', 'javascript:void(0)', '#', '', '#top', '/{{slug}}', '/cdn-cgi/l/email-protection', 'https://hill.example/about', '/caf%C3%A9'];
  const files = { 'index.html': page(links.map(h => `<a href="${h}">x</a>`).join(''), { title: 'Home' }), 'about.html': page('', { title: 'About' }), 'shop/index.html': page('', { title: 'Shop' }), 'café.html': page('', { title: 'Café' }),
    'menu.pdf': 'pdf', 'functions/api/[[path]].js': 'x', _redirects: '# a note\n/old /about 301\n/blog/* /about 301\n' };
  assert.deepEqual(check(files, { hosts: ['hill.example'] }), []);
  assert.deepEqual(kinds(check({ ...files, 'index.html': page('<a href="https://hill.example/gone">x</a>', { title: 'Home' }) }, { hosts: ['hill.example'] })).dead.map(d => d.place), ['gone']);
});

test('a site with a function for some addresses: only those are taken as answered', () => {
  const files = new Map([['index.html', 1], ['functions/api/form.js', 1], ['functions/shop/[id].js', 1]]);
  assert.equal(answers('api/form', files), true);
  assert.equal(answers('shop/12', files), true);
  assert.equal(answers('gone', files), false);
  assert.equal(answers('gone', new Map([['functions/[[all]].js', 1]])), true);
  assert.equal(answers('gone', new Map([['_worker.js', 1]])), true);
  assert.equal(answers('shop/12/more', files), false);
  // A host's own file of rules: an address named there is not called dead.
  const named = '[[redirects]]\n  from = "/old"\n  to = "/new"\n[[redirects]]\n  from = "/news/*"\n  to = "/blog/:splat"';
  assert.deepEqual(['old', 'news/today', 'gone'].map(p => answers(p, files, ruledAddresses('', { 'netlify.toml': named }))), [true, true, false]);
});

test('a link to a part of a page that is not there, on the same page and on another', () => {
  const found = kinds(check({ 'index.html': page('<h2 id="hours">Hours</h2><a href="#hour">Open</a><a href="#hours">ok</a><a href="/about.html#team">Team</a><a href="/about.html#us">ok</a><a href="/about.html#:~:text=x">ok</a>', { title: 'Home' }),
    'about.html': page('<a name="us"></a>', { title: 'About' }) }));
  assert.deepEqual(Object.keys(found), ['part']);
  assert.deepEqual(found.part.map(p => [p.at, p.part, p.said]), [['index.html', 'hour', 'Open'], ['about.html', 'team', 'Team']]);
});

test('pictures: missing, not described, very large; decoration and pictures from elsewhere are fine', () => {
  const body = '<img src="/a.jpg" alt="Bread"><img src="gone.jpg" alt="x"><img src="b.jpg"><img src="b.jpg" alt=""><a href="/"><img src="c.jpg" alt=""></a><a href="/">Home <img src="c.jpg" alt=""></a>'
    + '<img src="https://cdn.example/x.jpg" alt="x"><img src="data:image/gif;base64,xx" alt=""><img src="a%20b.jpg" alt="x"><div aria-hidden="true"><img src="b.jpg"></div>';
  const found = kinds(check({ 'index.html': page(body), 'a.jpg': 4 * 1024 * 1024, 'b.jpg': 10, 'c.jpg': 10, 'a b.jpg': 10 }));
  assert.deepEqual(Object.keys(found), ['lost', 'bare', 'heavy']);
  assert.deepEqual(found.lost.map(r => r.src), ['gone.jpg']);
  assert.deepEqual(found.bare.map(r => r.src), ['b.jpg', 'c.jpg']);
  assert.equal(rowSays('heavy', found.heavy[0]).what, 'a.jpg, 4.0 MB');
});

test('titles and search engines: none, shared, hidden, no description, the whole site closed', () => {
  const found = kinds(check({ 'index.html': page('', { title: 'Hill' }), 'a.html': page('', { title: 'Hill' }), 'b.html': page('<svg><title>Icon</title></svg>', { title: '' }), 'c.html': page('', { title: 'C', description: '' }),
    'd.html': page('', { title: 'D', description: '', head: '<meta name="robots" content="noindex, follow">' }), 'robots.txt': 'User-agent: *\nDisallow: /\n' }));
  assert.deepEqual(Object.keys(found), ['closed', 'hidden', 'untitled', 'twice', 'undescribed']);
  assert.deepEqual(found.hidden[0].pages, ['d.html']);
  assert.deepEqual(found.untitled[0].pages, ['b.html']);
  assert.deepEqual(found.twice.map(r => [r.title, r.pages]), [['Hill', ['index.html', 'a.html']]]);
  assert.deepEqual(found.undescribed[0].pages, ['c.html']);   // a hidden page needs none
});

test('robots.txt: only a rule for everybody that closes everything counts', () => {
  assert.equal(shutsOut('User-agent: *\nDisallow: /'), true);
  assert.equal(shutsOut('User-agent: a\nUser-agent: *\nDisallow: / # all'), true);
  for (const open of ['', 'User-agent: *\nDisallow:', 'User-agent: *\nDisallow: /admin', 'User-agent: GPTBot\nDisallow: /', 'User-agent: *\nDisallow: /\nAllow: /', 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /'])
    assert.equal(shutsOut(open), false, open);
});

test('a dead link is pointed at the page that was meant on every page, in one change, and nothing else moves', async () => {
  const a = '<p>x</p><a class=\'b\' href=\'/menus.html?a=1&amp;b=2#lunch\'  data-x>Menu</a><a href="/about.html">ok</a><a href=/menus>again</a>';
  assert.equal(relinked(a, 'index.html', { place: 'menus', to: '/menu.html' }), '<p>x</p><a class=\'b\' href="/menu.html#lunch"  data-x>Menu</a><a href="/about.html">ok</a><a href="/menu.html">again</a>');
  assert.equal(relinked('<a href="../menus.html">m</a>', 'blog/one.html', { place: 'menus', to: '/menu.html' }), '<a href="/menu.html">m</a>');
  const g = fakeGitHub({ repo: 'ada/club', files: { 'index.html': page('<a href="/menus.html">Menu</a>'), 'about.html': '\ufeff' + page('<a href="/menus.html">Menu</a>'), 'menu.html': page('') } });
  await run(g, async (at) => {
    const before = g.head(), r = await relink({ ...at, pages: ['index.html', 'about.html', 'gone.html'], place: 'menus', to: '/menu.html', said: '/menus.html' });
    assert.deepEqual([r.pages, r.before], [2, before]);
    assert.deepEqual(g.commits.get(g.head()).parents, [before]);
    assert.equal(g.commits.get(g.head()).message, 'Links to /menus.html lead to /menu.html (via Kiln)');
    assert.equal(g.read('about.html'), '\ufeff' + page('<a href="/menu.html">Menu</a>'));
    assert.equal((await relink({ ...at, pages: ['index.html'], place: 'menus', to: '/menu.html', said: 'x' })).commit, null);
  });
});

test('a large site is read a part at a time, the pages nearest the top first, and what cannot be read is named', async () => {
  const files = { 'index.html': page('<a href="/deep/p0.html">x</a>', { title: 'Home' }), 'bad.html': Buffer.from([0x3c, 0x70, 0x3e, 0xe9, 0xff]) };
  for (let i = 0; i < PAGES_AT_ONCE + 5; i++) files[`deep/p${i}.html`] = page('', { title: `P${i}` });
  const g = fakeGitHub({ repo: 'ada/club', files });
  await run(g, async (at) => {
    const r = siteReader({ ...at, hosts: [] }), steps = [];
    assert.deepEqual(await r.look((n) => steps.push(n)), []);
    assert.deepEqual([r.read, r.of, r.unread], [PAGES_AT_ONCE, PAGES_AT_ONCE + 7, ['bad.html']]);
    assert.equal(steps.at(-1), PAGES_AT_ONCE);
    await r.look();
    assert.equal(r.read, r.of);
    assert.ok(g.calls.filter(c => /contents\/index\.html/.test(c.path || c)).length <= 1, 'no page is read twice');
  });
});

test('the words: one or many, and where', () => {
  assert.equal(onPages(['index.html']), 'on the home page');
  assert.equal(onPages(['index.html', 'about/index.html']), 'on 2 pages: the home page and /about/');
  assert.equal(onPages(['a.html', 'b.html', 'c.html', 'd.html']), 'on 4 pages: /a.html, /b.html and 2 more');
  assert.equal(kindSays({ kind: 'dead', rows: [{ pages: ['a'] }] }).head, 'A link leads to a page that is not there');
  assert.equal(kindSays({ kind: 'undescribed', rows: [{ pages: ['a', 'b'] }] }).head, '2 pages have no description for search engines');
  assert.match(ALL_GOOD(1), /^Nothing to put right\. The page was read:/);
});

test('a rule that sets a header, or says "not found" itself, answers nothing: a dead link stays a dead link', () => {
  const files = new Map([['index.html', 1]]);
  const dead = (ruled) => findings({ pages: new Map([['index.html', factsOf('<title>T</title><meta name="description" content="d"><a href="/abot.html">About</a>')]]), files, ruled }).some(k => k.kind === 'dead');
  for (const [rules, named] of [
    ['', {}], ['/* /404.html 404', {}], ['/abot.html /gone 410', {}], ['# /abot.html /about.html 301', {}],
    ['', { 'netlify.toml': '[build]\n  publish = "/abot.html"\n[[headers]]\n  for = "/*"\n  [headers.values]\n    X-Frame-Options = "DENY"' }],
    ['', { 'netlify.toml': '[[redirects]]\n  from = "/*"\n  to = "/404.html"\n  status = 404' }],
    ['', { 'vercel.json': '{"headers":[{"source":"/(.*)","headers":[]}],"cleanUrls":true}' }],
    ['', { 'vercel.json': '{"routes":[{"src":"/(.*)","status":404}]}' }], ['', { 'vercel.json': 'not json' }],
    ['', { '.htaccess': 'ErrorDocument 404 /404.html\nRedirect gone /abot.html\nRewriteRule ^wp-admin - [F]' }],
  ]) {
    assert.equal(dead(ruledAddresses(rules, named)), true, rules + JSON.stringify(named));
    assert.equal(answersAll(files, ruledAddresses(rules, named)), false);
  }
  for (const [rules, named] of [
    ['/abot.html /about.html 301', {}], ['/abot /about', {}],
    ['', { 'vercel.json': '{"redirects":[{"source":"/abot.html","destination":"/about"}]}' }],
    ['', { 'vercel.json': '{"rewrites":{"beforeFiles":[],"afterFiles":[{"source":"/abot","destination":"/x"}]}}' }],
    ['', { '.htaccess': 'Redirect 301 /abot.html /about.html' }], ['', { '.htaccess': 'RewriteRule ^abot/?$ /about.html [L]' }],
  ]) assert.equal(dead(ruledAddresses(rules, named)), false, rules + JSON.stringify(named));
});

test('where a rule or a program answers every address, the check does not claim that the links were looked at', () => {
  const files = new Map([['index.html', 1]]);
  for (const ruled of [ruledAddresses('/* /index.html 200'), ruledAddresses('', { '.htaccess': 'RewriteRule ^(.*)$ index.php [L]' })]) assert.equal(answersAll(files, ruled), true);
  assert.equal(answersAll(new Map([...files, ['_worker.js', 1]])), true);
  assert.equal(answersAll(new Map([...files, ['functions/api/form.js', 1]])), false);
  assert.match(ALL_GOOD(3), /the links lead somewhere/);
  assert.doesNotMatch(ALL_GOOD(3, false), /the links lead/);
  assert.ok(ALL_GOOD(3, false).endsWith(NOT_JUDGED));
});

test('a link that was put right stays right when more of the site is read', async () => {
  const link = (to) => `<title>${Math.random()}</title><meta name="description" content="d"><a href="${to}">About</a>`;
  const files = { 'index.html': link('/abot.html'), 'about.html': link('/') };
  for (let i = 0; i < 104; i++) files[`p/${i}.html`] = link('/');
  await run(fakeGitHub({ repo: 'ada/club', files }), async (at) => {
    const reader = siteReader(at), [dead] = await reader.look();
    assert.equal(dead.kind, 'dead');
    const done = await relink({ ...at, pages: dead.rows[0].pages, place: dead.rows[0].place, to: '/about.html', said: '/abot.html' });
    assert.equal(done.pages, 1);
    reader.changed(done.texts);
    assert.deepEqual((await reader.look()).filter(k => k.kind === 'dead'), []);
    assert.equal(reader.judged, true);
  });
});
