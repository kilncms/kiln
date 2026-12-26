/** Changing a page's address (src/editor/move-page.js, move-panel.js, and what forwarding.js, sitemap.js and older-versions.js do for it). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGh, commitFilesOn, branchHead } from '../src/github.js';
import { fakeGitHub } from './github-fake.js';
import { withFetch } from './worker-harness.js';
import { movePage, askedMove, linksMoved, addressParts, fileAtNew, staysWhere, byRules } from '../src/editor/move-page.js';
import { addressRow, moveCopy, carryAll, showsPage } from '../src/editor/move-panel.js';
import { forwardingPage, leadsAway, forwardedByKiln } from '../src/editor/forwarding.js';
import { commitPager, movedIn } from '../src/editor/older-versions.js';
import { deletedPager } from '../src/editor/deleted-pages.js';
import { changeSaid } from '../src/editor/whole-site.js';
import { lookAtSite, createNew } from '../src/editor/new-from-site.js';
import { sitemapChanges } from '../src/editor/site-map.js';

const page = (title, main = '', head = '') => `<!doctype html>\n<html><head><title>${title}</title>${head}</head><body><nav data-cms-menu="nav"><a href="/">Home</a> <a href="/about.html" aria-current="page">About</a></nav>\n<main><h1 data-cms="t">${title}</h1>${main}</main></body></html>\n`;
const u = (p) => `<url><loc>https://s.example${p}</loc></url>`;
const map = (...p) => `<urlset>\n${p.map(u).join('\n')}\n</urlset>\n`;
const SITE = () => ({
  'index.html': page('Home', '<a href="about.html#team">Team</a>', '<link rel="canonical" href="https://s.example/">'),
  'about.html': page('About', '<a href="#x">x</a><img src="loaf.jpg">', '<link rel="canonical" href="https://s.example/about.html"><meta property="og:url" content="https://s.example/about.html"><script type="application/ld+json">{"url":"https:\\/\\/s.example\\/about.html","name":"About"}</script>'),
  'blog/one.html': page('One', '<a href="../about">see</a> <a href="https://www.s.example/about/?a=1&amp;b=2">this</a> <a href="https://other.example/about.html">not this</a>'),
  '_templates/post.html': page('{{title}}', '<a href="../about.html">about us</a>'),
  'sitemap.xml': map('/', '/about.html', '/blog/one.html'),
});
const NETLIFY = new Headers({ server: 'Netlify' }), GITHUB = new Headers({ server: 'GitHub.com', 'x-github-request-id': '1' });
const at = (heads, more = {}) => ({ repo: 'ada/club', branch: 'main', root: '', heads, host: 's.example', hosts: ['s.example'], wait: async () => {}, ...more });
async function on(files, fn) {
  const g = fakeGitHub({ repo: 'ada/club', files });
  return withFetch((url, init) => g.handler(String(url), init), () => fn(g, makeGh({ token: () => 'tok' })));
}
const all = (g) => Object.fromEntries(g.paths().map(p => [p, g.read(p)]));

test('an address in its pieces, and the file it becomes', () => {
  assert.deepEqual(addressParts('blog/one.html'), { before: '/blog/', last: 'one', after: '.html' });
  assert.deepEqual(addressParts('about/index.html'), { before: '/', last: 'about', after: '/' });
  assert.deepEqual(['about.html', 'about/index.html', 'blog/x/index.html', 'a.htm'].map(r => fileAtNew(r, 'new')), ['new.html', 'new/index.html', 'blog/new/index.html', 'new.htm']);
  for (const rel of ['index.html', '404.html', 'kiln.html', 'members-login.html', 'members/index.html', '_templates/page.html', 'a.txt']) { assert.ok(staysWhere(rel), rel); assert.equal(addressRow(rel, String), '', rel); }
  assert.match(addressRow('blog/one.html', String), /value="one"/);
});

test('where the host reads _redirects: the page, every link, the sitemap and the old address, in one change', () => on(SITE(), async (g, gh) => {
  const before = g.head();
  const r = await movePage({ gh, ...at(NETLIFY), path: 'about.html', to: 'our-story.html' });
  assert.equal(g.commits.get(g.head()).parents[0], before);
  assert.deepEqual(movedIn(g.commits.get(g.head()).message), { from: 'about.html', to: 'our-story.html' });
  assert.deepEqual([r.href, r.pages, r.unread], ['/our-story.html', 3, 0]);
  const now = all(g), was = SITE();
  assert.equal(now['about.html'], undefined);
  assert.equal(now['our-story.html'], was['about.html'].replaceAll('about.html', 'our-story.html'), 'the rest of the page byte for byte, "you are here" too');
  assert.equal(now['index.html'], was['index.html'].replaceAll('about.html', 'our-story.html'));
  assert.equal(now['blog/one.html'], was['blog/one.html'].replace('/about.html" aria', '/our-story.html" aria').replace('../about"', '../our-story"').replace('www.s.example/about/', 'www.s.example/our-story/'));
  assert.equal(now['_templates/post.html'], was['_templates/post.html'].replaceAll('about.html', 'our-story.html'));
  assert.equal(now['sitemap.xml'], map('/', '/our-story.html', '/blog/one.html'));
  assert.equal(now._redirects, '# Kiln: a page with a new address. The old one leads on:\n/about /our-story.html 301\n/about/ /our-story.html 301\n/about.html /our-story.html 301\n');
}));

test('and back again: no loop, and the address in between leads home', () => on({ ...SITE(), _redirects: '/old /about 301\n/x/* /about/:splat 302\n/home / 301\n' }, async (g, gh) => {
  await movePage({ gh, ...at(NETLIFY), path: 'about.html', to: 'b.html' });
  assert.match(g.read('_redirects'), /^\/old \/b 301$/m, 'the site\'s own line goes straight there');
  await movePage({ gh, ...at(NETLIFY), path: 'b.html', to: 'c.html' });
  assert.match(g.read('_redirects'), /^\/about \/c\.html 301$/m, 'without a stop in between');
  assert.match(g.read('_redirects'), /^\/b \/c\.html 301$/m);
  await movePage({ gh, ...at(NETLIFY), path: 'c.html', to: 'about.html' });
  const rules = g.read('_redirects');
  assert.equal(forwardedByKiln(rules, 'about.html'), false);
  assert.deepEqual(rules.split('\n').filter(l => /^\/[bc]/.test(l)).sort(), ['/b /about.html 301', '/b.html /about.html 301', '/b/ /about.html 301', '/c /about.html 301', '/c.html /about.html 301', '/c/ /about.html 301']);
  assert.ok(rules.endsWith('/old /about 301\n/x/* /about/:splat 302\n/home / 301\n'));
  const { _redirects, ...rest } = all(g);
  assert.deepEqual(rest, SITE(), 'everything else is as it was');
}));

test('on any other host a small page leads on, and it is no page of the site', () => on(SITE(), async (g, gh) => {
  await movePage({ gh, ...at(GITHUB), path: 'about.html', to: 'b.html' });
  assert.equal(leadsAway(g.read('about.html')), 'b.html');
  assert.equal(Buffer.byteLength(g.read('about.html')), Buffer.byteLength(forwardingPage('x/über uns/index.html', 'x/our-story/index.html')), 'always as long');
  assert.equal(g.read('_redirects'), null);
  const site = await lookAtSite({ gh, repo: 'ada/club', branch: 'main' });
  assert.deepEqual([site.pages.includes('about.html'), site.files.has('about.html'), site.moved], [false, true, ['about.html']]);
  const file = async (n) => ({ text: g.read(n) });
  assert.doesNotMatch((await sitemapChanges({ files: new Map([...site.files].filter(([f]) => f !== 'sitemap.xml')), file, add: [{ rel: 'n.html', html: page('N') }], make: { here: 'https://s.example/', at: 'index.html' } }))[0].after, /about/);
  await movePage({ gh, ...at(GITHUB), path: 'b.html', to: 'c.html' });
  assert.deepEqual([leadsAway(g.read('about.html')), leadsAway(g.read('b.html'))], ['c.html', 'c.html'], 'both straight to the page');
  await movePage({ gh, ...at(GITHUB), path: 'c.html', to: 'about.html' });
  assert.deepEqual([leadsAway(g.read('b.html')), leadsAway(g.read('c.html'))], ['about.html', 'about.html']);
  assert.equal(g.read('about.html'), SITE()['about.html']);
}));

test('a page in a folder of its own: what it shows is found from the new place, the folder stays', () => on({ 'index.html': page('Home', '<a href="about/">a</a>'),
  'about/index.html': page('About', '<img src="team.jpg" srcset="team.jpg 1x, big.jpg 2x"><a href="./">here</a> <a href="../about/#t">t</a> <a href="team.html">team</a> <a href="#top">top</a>', '<style>h1{background:url(a.png)}</style>'),
  'about/team.html': page('Team', '<a href="./">up</a> <a href="index.html#x">up</a>'), 'about/team.jpg': 'x' }, async (g, gh) => {
  await movePage({ gh, ...at(GITHUB), path: 'about/index.html', to: 'our-story/index.html' });
  const p = g.read('our-story/index.html');
  for (const s of ['src="../about/team.jpg"', '../about/big.jpg 2x', 'url(../about/a.png)', 'href="./"', 'href="../our-story/#t"', 'href="../about/team.html"', 'href="#top"', 'aria-current="page"']) assert.ok(p.includes(s), `${s}\n${p}`);
  assert.match(g.read('about/team.html'), /href="\.\.\/our-story\/">up<\/a> <a href="\.\.\/our-story\/index\.html#x"/);
  assert.match(g.read('index.html'), /href="our-story\/"/);
  assert.equal(leadsAway(g.read('about/index.html')), '../our-story/');
}));

test('a site that begins further down its address, and one kept in a folder', () => on(Object.fromEntries(Object.entries({ 'index.html': page('Home', '<a href="/repo/about.html">a</a>').replaceAll('"/about', '"/repo/about'), 'about.html': page('About') }).map(([p, t]) => [`site/${p}`, t])), async (g, gh) => {
  await movePage({ gh, ...at(GITHUB, { root: 'site', top: 'repo', host: 'ada.github.io', hosts: ['ada.github.io'] }), path: 'site/about.html', to: 'site/us.html' });
  assert.equal((g.read('site/index.html').match(/"\/repo\/us\.html"/g) || []).length, 2);
  assert.equal(leadsAway(g.read('site/about.html')), 'us.html');
}));

test('what cannot be done is said, and nothing is written', () => on({ ...SITE(), 'team/index.html': page('Team'), 'old.html': page('Old'), _redirects: '/gone /blog/one 301\n', 'blog/index.html': page('Blog'), 'two.html': page('2'), 'two/index.html': page('2') }, async (g, gh) => {
  const before = g.head(), why = async (path, last) => (await askedMove({ gh, ...at(NETLIFY), path, last })).why;
  for (const [path, last, says] of [['about.html', 'old', /another page/], ['about.html', 'team', /another page or folder/], ['about.html', 'gone', /leads to another page/], ['about.html', 'About', /already/], ['about.html', '日本', /letters a to z/], ['about.html', '', /letters a to z/],
    ['index.html', 'x', /home page/], ['about.html', '404', /site itself uses/], ['about.html', 'members', /site itself uses/], ['about.html', 'kiln', /site itself uses/], ['blog/index.html', 'news', /New posts/], ['two.html', 'three', /Another page answers/], ['nope.html', 'x', /not on the site/]]) assert.match(await why(path, last), says, `${path} → ${last}`);
  assert.equal(await why('about.html', 'Über uns!'), '');
  await assert.rejects(movePage({ gh, ...at(NETLIFY), path: 'about.html', to: 'old.html' }), e => /another page/.test(e.kilnFriendly));
  assert.equal(g.head(), before);
}));

test('two people at once: worked out again from what is there, and a name taken meanwhile is refused', async () => {
  const race = (theirs) => on(SITE(), async (g, gh) => {
    let once = true;
    const slow = { request: async (m, p, b) => { if (once && m === 'POST' && /git\/trees$/.test(p)) { once = false; g.commit(theirs); } return gh.request(m, p, b); } };
    const r = await movePage({ gh: slow, ...at(NETLIFY), path: 'about.html', to: 'us.html' }).catch(e => e);
    return { g, r };
  });
  const kept = await race({ 'about.html': page('About, edited'), 'new.html': page('New') });
  assert.match(kept.g.read('us.html'), /About, edited/);
  assert.match(kept.g.read('new.html'), /href="\/us\.html"/);
  const taken = await race({ 'us.html': page('Theirs') });
  assert.match(taken.r.kilnFriendly, /another page/);
  assert.match(taken.g.read('us.html'), /Theirs/);
  assert.ok(taken.g.read('about.html'));
  const both = await race({ 'about.html': null, 'team.html': page('Moved by them') });
  assert.match(both.r.kilnFriendly, /not on the site any more/);
});

test('which host: its own answer counts before the file', () => {
  const files = new Map([['_redirects', 1]]);
  assert.deepEqual([byRules({ files, heads: GITHUB }), byRules({ files, heads: null }), byRules({ files: new Map(), heads: NETLIFY }), byRules({ files: new Map(), heads: null }), byRules({ files: new Map(), heads: new Headers({ server: 'cloudflare', 'cache-control': 'public, max-age=0, must-revalidate' }) })], [false, true, true, false, true]);
  // Cloudflare in front of a host that says nothing of itself: not certain, so the old address keeps a small page, which works everywhere.
  const veiled = new Headers({ server: 'cloudflare', 'cache-control': 'max-age=600' });
  assert.deepEqual([byRules({ files: new Map(), heads: veiled }), byRules({ files: new Map([['_headers', 1]]), heads: veiled }), byRules({ files: new Map(), host: 'x.pages.dev', heads: veiled })], [false, true, true]);
  assert.equal(byRules({ files: new Map(), heads: new Headers({ server: 'cloudflare', 'x-do-app-origin': 'a' }) }), false);
});

test('History goes on with the page as it was at its old address; it is not among the deleted pages', () => on(SITE(), async (g, gh) => {
  g.commit({ 'about.html': page('Older') }, { message: 'Edit about.html: t (via Kiln)' });
  await movePage({ gh, ...at(NETLIFY), path: 'about.html', to: 'b.html' });
  const seen = [], parent = g.commits.get(g.head()).parents[0], paths = [];
  // The stand-in keeps no list of a file's commits, so the two answers GitHub gives are played here.
  const fake = { request: async (m, url) => { seen.push(url); return /path=b\.html/.test(url) ? [{ sha: g.head(), parents: [{ sha: parent }], commit: { message: g.commits.get(g.head()).message } }, { sha: 'x', commit: { message: 'a page that was here before' } }] : [{ sha: parent, commit: { message: 'Edit about.html: t (via Kiln)' } }]; } };
  const pager = commitPager(fake, 'ada/club', 'b.html', 2, { onPath: p => paths.push(p) });
  assert.deepEqual([(await pager.next()).map(c => c.sha), pager.done], [[g.head()], false]);
  assert.deepEqual([(await pager.next()).map(c => c.sha), pager.done, paths], [[parent], true, ['about.html']]);
  assert.match(seen[1], new RegExp(`sha=${parent}&path=about\\.html&per_page=2&page=1`));
  assert.equal(changeSaid(g.commits.get(g.head()).message), 'Changed the address of /about.html to /b.html');
  const list = [g.head(), parent, g.commits.get(parent).parents[0]].map(sha => ({ sha, parents: g.commits.get(sha).parents.map(s => ({ sha: s })), commit: { message: g.commits.get(sha).message, author: {} } }));
  const gone = deletedPager({ repo: 'ada/club', branch: 'main', gh: { request: async (m, url) => (/\/commits\?/.test(url) ? (/path=/.test(url) ? [] : list) : gh.request(m, url)) } });
  const rows = []; while (!gone.done) rows.push(...await gone.next());
  assert.deepEqual(rows, []);
}));

test('a page made at an old address: the owner takes it back, an invited editor is told why not', () => on({ ...SITE(), 'c.html': page('C', `<p>${'Some words about it. '.repeat(12)}</p>`) }, async (g, gh) => {
  await movePage({ gh, ...at(NETLIFY), path: 'about.html', to: 'b.html' });
  const make = (owner) => createNew({ gh, repo: 'ada/club', branch: 'main', root: '', kind: 'page', title: 'About', slug: 'about', start: 'c.html', starts: ['c.html'], owner, wait: async () => {}, mine: () => true, ready: (h) => h, draft: async (h) => h, menuKey: '', list: '', seen: null, origin: 'https://s.example' });
  await assert.rejects(make(false), e => /deleted or moved/.test(e.kilnFriendly || e.message));
  await make(true);
  assert.ok(g.read('about.html') && g.read('b.html'));
  assert.equal(g.read('_redirects') || '', '', 'its lines would hide the new page');
}));

test('the words before it, and what is asked of the service', async () => {
  const c = (service, many) => moveCopy({ from: '/a', to: '/b', service, many }).body.join(' ');
  assert.match(c('can'), /go along\. Text somebody else/);
  assert.match(c('old'), /stay behind, because this site’s Kiln service is an older version/);
  assert.doesNotMatch(c(''), /Comments/);
  assert.match(c('can', true), /more than 100 pages/);
  const asked = [], steps = [{ ok: false }, { ok: true, data: { next: { part: 'comments' } } }, { ok: true, data: { next: { part: 'suggestions', skip: 0 } } }, { ok: true, data: { next: null } }];
  assert.equal(await carryAll(async (b) => { asked.push(b.part); return steps.shift(); }, { repo: 'r', branch: 'main', from: 'a', to: 'b' }, async () => {}), true);
  assert.deepEqual(asked, ['people', 'people', 'comments', 'suggestions']);
  assert.equal(await carryAll(async () => { throw new Error('x'); }, {}, async () => {}), false);
  assert.ok(showsPage(page('B'), page('B', 'more')) && !showsPage(page('Home'), page('B')) && !showsPage(forwardingPage('a.html', 'b.html'), page('B')));
});

test('links in every form keep it, and others are left', () => {
  const m = { from: 'blog/one.html', to: 'blog/two.html', hosts: ['s.example'] };
  const go = (a, on = 'blog/index.html') => linksMoved(`<a href="${a}">x</a>`, on, m).slice(9, -7);
  for (const [a, b] of [['one.html', 'two.html'], ['/blog/one', '/blog/two'], ['one/', 'two/'], ['https://s.example/blog/one.html?a=1#b', 'https://s.example/blog/two.html?a=1#b'], ['/one.html', '/one.html'], ['one.jpg', 'one.jpg'], ['mailto:one@x.y', 'mailto:one@x.y'], ['one.html.bak', 'one.html.bak'], ['{{one.html}}', '{{one.html}}']]) assert.equal(go(a), b, a);
  assert.equal(linksMoved("<base href='/blog/'><a href='one.html'>x</a><form action=one.html></form><meta http-equiv=refresh content='3; url=one.html'>", 'z.html', m), "<base href='/blog/'><a href='two.html'>x</a><form action=\"two.html\"></form><meta http-equiv=refresh content='3; url=two.html'>");
});
