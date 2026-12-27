/**
 * "New post or page" on a site with no templates, from the box's choices to
 * the commit and back (src/editor/new-from-site.js), against a GitHub kept in
 * memory; and what the service lets an invited editor do, by the real handlers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeGh } from '../src/github.js';
import { indexHtml } from '../src/engine.js';
import { readyPage } from '../src/editor/new-page.js';
import { pageAddress } from '../src/editor/page-address.js';
import { lookAtSite, offers, createNew, takeBack, isOwnPage, isTaken, startPages, inFolders, listFile, newFile, hrefOf, withMenuLink, menuWords, lineLabel, menuTick, stillForMembers } from '../src/editor/new-from-site.js';
import { pageMoved } from '../src/editor/page-from-page.js';
import { guardedNow, inMembersArea } from '../src/members-area.js';
import { fakeGitHub } from './github-fake.js';
import { REPO, SESSION, ORIGIN, editorEnv, fakeKV, withFetch, call, SAMPLES } from './worker-harness.js';
import { publishSet } from '../src/editor/publish-set.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { withForward } from '../src/editor/forwarding.js';
import { wordpress, squarespace, byHand, onePage, TEMPLATED } from './new-page-sites.js';

const field = (html, key) => { const f = indexHtml(html).fields.get(key); return f?.inner ? html.slice(f.inner.start, f.inner.end) : undefined; };
const DATE = 'December 21, 2026';

/** A site in a repository, with the owner's own way to GitHub. */
async function onSite(files, fn, { root = '' } = {}) {
  const site = Object.fromEntries(Object.entries(files).map(([p, t]) => [root + p, t]));
  const git = fakeGitHub({ repo: REPO, files: site });
  return withFetch(git.handler, async () => {
    const gh = makeGh({ token: () => 't', fetchImpl: (...a) => globalThis.fetch(...a) });
    const base = { gh, repo: REPO, branch: 'main', root };
    const look = () => lookAtSite(base);
    const offer = async (kind, more = {}) => offers({ gh, repo: REPO, root, site: await look(), kind, ...more });
    const create = async (kind, title, more = {}) => {
      const o = await offer(kind);
      return createNew({ ...base, kind, title, slug: pageAddress(title, { kind, stamp: 'k1' }), date: kind === 'post' ? DATE : '',
        start: o.starts.find(s => s.picked).rel, starts: o.starts.map(s => s.rel), list: o.list?.rel || null, ready: (h) => readyPage(h).html, ...more });
    };
    return fn({ git, gh, base, look, offer, create, commits: () => git.commits.size });
  });
}

// ─── What the box offers ─────────────────────────────────────────────────────

test('the box: a few of the site\'s own pages, a page of words picked, never the home page or the contact form', async () => {
  await onSite(wordpress(), async ({ offer }) => {
    const { starts, list } = await offer('page', { menuHrefs: ['../', '../about/', '../services/', '../blog/', '../contact/'], here: 'about/index.html' });
    assert.ok(starts.length <= 6 && starts.length >= 3);
    assert.deepEqual(starts[0], { rel: 'about/index.html', href: '/about/', label: 'About', picked: true });
    assert.equal(starts.filter(s => s.picked).length, 1);
    assert.ok(!starts.some(s => s.rel === 'index.html' || s.rel === 'blog/index.html'));
    assert.equal(list, null);
  });
});

test('the box, for a post: one of the site\'s own posts to start from, and the blog it goes on', async () => {
  await onSite(wordpress(), async ({ offer }) => {
    const { starts, list } = await offer('post');
    assert.equal(starts.find(s => s.picked).rel, '2024/03/a-second-oven/index.html');
    assert.deepEqual(list, { rel: 'blog/index.html', href: '/blog/', label: 'Blog', line: true });
  });
  await onSite(byHand(), async ({ offer }) => assert.equal((await offer('post')).list, null));
  await onSite(onePage(), async ({ offer }) => assert.deepEqual((await offer('page')).starts, [{ rel: 'index.html', href: '/', label: 'Home page', picked: true }]));
});

test('a site with templates is told apart, and which files are pages', async () => {
  await onSite(TEMPLATED, async ({ look }) => assert.equal((await look()).templates, true));
  await onSite({ 'index.html': 'x', '_templates/notes.txt': 'x' }, async ({ look }) => assert.equal((await look()).templates, false));
  for (const p of ['index.html', 'about.html', 'a/b/index.html']) assert.ok(isOwnPage(p), p);
  for (const p of ['kiln.html', '404.html', 'members/index.html', '_blocks/hero.html', 'node_modules/x/index.html', 'wp-content/plugins/x/index.html', 'google1234567890abcdef.html', 'a.css']) assert.ok(!isOwnPage(p), p);
  assert.equal(inFolders(Object.keys(wordpress())), true);
  assert.equal(inFolders(['index.html', 'a.html']), false);
  assert.equal(inFolders(['index.html']), false);
  assert.deepEqual(startPages({ pages: ['index.html', 'z.html', 'b.html', 'blog/index.html', 'blog/p.html'], menu: ['z.html'] }), ['z.html', 'b.html', 'blog/p.html']);
});

// ─── The commit ──────────────────────────────────────────────────────────────

test('a page: one commit with one new file, at an address like the site\'s others, that loads the editor', async () => {
  await onSite(wordpress(), async ({ git, create, commits }) => {
    const before = commits(), had = git.paths();
    const r = await create('page', 'Öffnungszeiten & more');
    assert.equal(commits(), before + 1);
    assert.equal(r.href, '/offnungszeiten-more/');
    assert.deepEqual(git.paths().filter(p => !had.includes(p)), ['offnungszeiten-more/index.html']);
    const html = git.read('offnungszeiten-more/index.html');
    assert.equal(field(html, 'page_title'), 'Öffnungszeiten &amp; more');
    assert.match(html, /assets\/kiln\.js/);
    assert.equal(git.commits.get(r.commit.sha).message, 'New page: Öffnungszeiten & more (via Kiln)\n\nPage: offnungszeiten-more/index.html\n\nMade from about/index.html');
  });
});

test('a title with no letter an address can hold still gets one, and is on the page as typed', async () => {
  await onSite(byHand(), async ({ git, create }) => {
    const r = await create('page', '営業時間');
    assert.equal(r.href, '/page-k1.html');
    assert.equal(field(git.read('page-k1.html'), 'page_title'), '営業時間');
  });
});

test('a page for members only goes in members/, in the site\'s own shape, and is refused when the area was switched off meanwhile', async () => {
  const area = { 'members-login.html': 'x', 'members/index.html': 'x' };
  for (const [site, file, href] of [[wordpress(), 'members/spring-plans/index.html', '/members/spring-plans/'], [byHand(), 'members/spring-plans.html', '/members/spring-plans.html']]) {
    await onSite({ ...site, ...area }, async ({ git, create, commits }) => {
      const before = commits(), had = git.paths();
      const r = await create('page', 'Spring plans', { members: true });
      assert.equal(r.href, href);
      assert.deepEqual(git.paths().filter(p => !had.includes(p)), [file]);
      assert.equal(commits(), before + 1);
      assert.match(git.read(file), /src="(?:\.\.\/)+[^"]*assets\/kiln\.js|src="\/assets\/kiln\.js/, 'its files are found from one folder down');
      await assert.rejects(create('page', 'Spring plans', { members: true }), /is already a page on this site/);
      assert.equal((await create('page', 'Spring plans')).href.startsWith('/members/'), false, 'and for everyone it is a page of its own');
    });
  }
  await onSite({ ...byHand(), ...area, 'members/.closed': '' }, async ({ create, commits }) => {
    const before = commits();
    await assert.rejects(create('page', 'Plans', { members: true }), (e) => e.said && /members area has been switched off/.test(e.message));
    await assert.rejects(create('page', 'Plans', { members: true, mine: (p) => !p.startsWith('members/') }), (e) => e.said);
    assert.equal(commits(), before);
  });
  await onSite({ ...byHand(), ...area }, async ({ create, commits }) => {
    const before = commits();
    await assert.rejects(create('page', 'Plans', { members: true, mine: (p) => !p.startsWith('members/') }), /outside the pages you can change/);
    assert.equal(commits(), before);
  });
});

test('Members only is offered while the site turns a stranger away from its members area, and at no other time', async () => {
  const on = ['index.html', 'members-login.html', 'members/index.html'];
  const asked = [];
  const site = (to) => async (url, how) => { asked.push([url, how.credentials, how.redirect]); if (!to) throw new Error('offline'); return { redirected: to !== url, url: `https://a.example${to}` }; };
  for (const door of ['/members-login.html?to=%2Fmembers%2F', '/members-login?to=%2Fmembers%2F']) assert.equal(await guardedNow(on, site(door)), true);
  assert.deepEqual(asked[0], ['/members/', 'omit', undefined], 'asked as somebody who is not signed in');
  // The page itself, or a host that writes the address another way and then shows it to everybody: files put there by hand on a host with no gate.
  for (const answer of ['/members/', '/members', '/members/index.html', '/', '']) assert.equal(await guardedNow(on, site(answer)), false, answer);
  asked.length = 0;
  for (const files of [[], ['index.html'], ['members/index.html'], ['members-login.html', 'members/a.html'], [...on, 'members/.closed']]) assert.equal(await guardedNow(files, site('/members-login.html')), false);
  assert.equal(asked.length, 0);
  for (const p of ['/members', '/members/', '/members/a.html']) assert.ok(inMembersArea(p), p);
  for (const p of ['/', '/membership/', '/members-login.html', '/members.html', '/a/members/']) assert.ok(!inMembersArea(p), p);
});

test('Add it to the menu: unticked while the page is for members only, ticked again by hand if the person wants, and as it was for everyone', () => {
  for (const was of [true, false]) {
    const box = { checked: was }, tick = menuTick(box);
    tick(false); assert.equal(box.checked, was);
    tick(true); assert.equal(box.checked, false);
    tick(true); assert.equal(box.checked, false);
    tick(false); assert.equal(box.checked, was);
    tick(true); box.checked = true; tick(true); assert.equal(box.checked, true, 'ticked by hand it stays');
    tick(false); assert.equal(box.checked, was);
  }
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const own = main.slice(main.indexOf('function ownPagesForm('), main.indexOf('function newIsMade('));
  assert.match(own, /const tick = menuTick\(at\('menu'\)\);/); assert.match(own, /at\('who'\)\.addEventListener\('change', who\)/);
  assert.match(own, /canChange\(`\$\{root\}members\/`\)/, 'asked of who may add a page to members/, not of who may change one page in it');
});

test('a site with templates: a page for members only is made a folder down, and leads to its files from there', () => {
  const html = '<!doctype html><html><head><title>{{title}}</title><link rel="stylesheet" href="style.css"><script src="/assets/kiln.js"></script></head><body><a href="about.html">About</a><a href="/x">x</a><a href="#top">Top</a><img src="assets/a.png" srcset="assets/a.png 1x, assets/b.png 2x"><h1 data-cms="page_title">T</h1></body></html>';
  const out = pageMoved(html, 'page.html', 'members/page.html');
  for (const has of ['href="../style.css"', 'src="/assets/kiln.js"', 'href="../about.html"', 'href="/x"', 'href="#top"', 'src="../assets/a.png"', '../assets/b.png 2x', '<title>{{title}}</title>']) assert.ok(out.includes(has), has);
  assert.throws(() => stillForMembers(new Map([['members/index.html', 'a']])), /switched off/);
  assert.doesNotThrow(() => stillForMembers(new Map([['members/index.html', 'a'], ['members-login.html', 'b']])));
});

test('in the editor: a picture or a document put on a members page is kept where only members can open it, one in the header is not', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.equal(main.split("'assets/uploads'").length, 2, 'one place says where pictures go');
  assert.doesNotMatch(main, /`\/?assets\/uploads\//);
  const body = /function picturesAt\(el\) \{([\s\S]*?)\n\}/.exec(main)[1];
  const at = (pathname, shared) => { class Element { closest() { return shared ? this : null; } } return new Function('el', 'Element', 'inMembersArea', 'location', body)(new Element(), Element, inMembersArea, { pathname }); };
  assert.equal(at('/members/plans', false), 'members/files');
  assert.equal(at('/members/plans', true), 'assets/uploads');
  assert.equal(at('/membership', false), 'assets/uploads');
});

test('an address that is taken: said so, and nothing is written, however the page there is kept', async () => {
  await onSite({ ...wordpress(), 'team.html': byHand()['boats.html'], '_redirects': '/shop /store 301\n/old/* / 302\n', 'Bread/index.html': 'x' }, async ({ create, commits }) => {
    const before = commits();
    for (const title of ['Contact', 'Team', 'bread', 'Shop', 'Assets']) {
      await assert.rejects(create('page', title), (e) => e.said && /is already a page on this site, so please pick another title/.test(e.message), title);
    }
    assert.equal(commits(), before);
  });
  assert.ok(!isTaken(new Map([['about/photo.jpg', 1]]), 'about/index.html'), 'a folder with only a picture in it is not a page');
});

test('a post on a copied WordPress blog: the post and the blog page in one commit, the blog otherwise as it was', async () => {
  await onSite(wordpress(), async ({ git, create, commits }) => {
    const before = commits(), blog = git.read('blog/index.html');
    const r = await create('post', 'Hot buns', { line: 'Out at four.' });
    assert.equal(commits(), before + 1);
    assert.deepEqual([r.href, r.listHref], ['/blog/hot-buns/', '/blog/']);
    const now = git.read('blog/index.html');
    assert.ok(now.indexOf('Hot buns') !== -1 && now.indexOf('Hot buns') < now.indexOf('A second oven'));
    assert.ok(now.length > blog.length);
    const post = git.read('blog/hot-buns/index.html');
    assert.equal(field(post, 'post_date'), DATE);
    assert.match(post, /href="\.\.\/\.\.\/wp-content\/themes\/hill\/style\.css/);
  });
});

test('a post on a site with no blog: the blog page is made in the same commit, and the next post goes on it', async () => {
  await onSite(byHand(), async ({ git, create, commits, offer }) => {
    const before = commits(), had = git.paths();
    const r = await create('post', 'First');
    assert.equal(commits(), before + 1);
    assert.deepEqual(git.paths().filter(p => !had.includes(p)), ['blog.html', 'blog/first.html']);
    const blog = git.read('blog.html');
    assert.equal(field(blog, 'page_title'), 'Blog');
    assert.match(blog, /<title>Blog<\/title>/);
    assert.match(field(blog, 'post_list'), /<a href="blog\/first\.html">First<\/a>[\s\S]*December 21, 2026/);
    assert.match(blog, /class="topnav"/);
    assert.equal(r.listHref, '/blog.html');
    assert.equal((await offer('post')).list.rel, 'blog.html');
    await create('post', 'Second');
    const both = field(git.read('blog.html'), 'post_list');
    assert.ok(both.indexOf('Second') < both.indexOf('First'));
    assert.match(git.read('blog/second.html'), /href="\.\.\/style\.css"/);
  });
});

test('one uploaded page is enough for a page, and for a post with its blog', async () => {
  await onSite(onePage(), async ({ git, create }) => {
    await create('page', 'Prices');
    assert.match(git.read('prices.html'), /<a href="\/#about">About<\/a>/);
    await create('post', 'A recital');
    assert.match(field(git.read('blog.html'), 'post_list'), /A recital/);
  });
});

test('a builder\'s site: a page, and a blog that keeps the band every page has', async () => {
  await onSite(squarespace(), async ({ git, create }) => {
    await create('post', 'New ferns');
    const blog = git.read('blog/index.html');
    assert.match(blog, /Come and see the studio/);
    assert.match(field(blog, 'post_list'), /href="\/blog\/new-ferns\/"/);
  });
});

test('a site kept in a folder of its repository, and a page made there', async () => {
  await onSite(byHand(), async ({ git, create }) => {
    const r = await create('page', 'Winter');
    assert.equal(r.href, '/winter.html');
    assert.ok(git.read('public/winter.html'));
    assert.match(git.commits.get(r.commit.sha).message, /Made from public\/boats\.html$/);
  }, { root: 'public/' });
});

test('the menu: the link is put on every page and on the new one, in the same commit, written as each page writes its own', async () => {
  await onSite(wordpress(), async ({ git, create, commits }) => {
    const before = commits();
    const r = await create('page', 'Opening hours', { menuKey: 'main' });
    assert.equal(commits(), before + 1);
    assert.equal(r.menuPages, 8);
    for (const [p, href] of [['index.html', 'opening-hours/'], ['about/index.html', '../opening-hours/'], ['2024/03/we-opened/index.html', '../../../opening-hours/'], ['opening-hours/index.html', './']]) {
      assert.ok(field(git.read(p), 'main').includes(`<a href="${href}">Opening hours</a></li>`), `${p}: ${field(git.read(p), 'main')}`);
    }
    // a second time changes nothing: the link is there
    const html = git.read('about/index.html');
    assert.equal(withMenuLink(html, 'about/index.html', 'main', { label: 'Opening hours', target: 'opening-hours/index.html', href: '/opening-hours/' }), html);
  });
});

test('the menu: a new page’s link stands before the button at the end of the menu, on a page whose button is outside the list too', () => {
  const link = { label: 'Visit', target: 'visit.html', href: '/visit.html' };
  const nav = (inner) => `<html><body><nav data-cms-menu="main">${inner}</nav></body></html>`;
  assert.equal(withMenuLink(nav('<a href="index.html">Home</a> <a class="btn" href="members.html">Members</a>'), 'index.html', 'main', link),
    nav('<a href="index.html">Home</a> <a href="visit.html">Visit</a> <a class="btn" href="members.html">Members</a>'));
  assert.equal(withMenuLink(nav('<ul><li><a href="index.html">Home</a></li></ul><a class="cta" href="book.html">Book now</a>'), 'index.html', 'main', link),
    nav('<ul><li><a href="index.html">Home</a></li> <li><a href="visit.html">Visit</a></li></ul><a class="cta" href="book.html">Book now</a>'));
  assert.equal(withMenuLink(nav('<a href="index.html">Home</a> <a href="contact.html">Contact</a>'), 'index.html', 'main', link),
    nav('<a href="index.html">Home</a> <a href="contact.html">Contact</a> <a href="visit.html">Visit</a>'));
});

test('somebody publishes while the page is being made: it is made again on top of that, and nothing of theirs is lost', async () => {
  await onSite(byHand(), async ({ git, create }) => {
    let once = true;
    const real = git.handler;
    const between = async (url, init) => {
      if (once && init.method === 'POST' && url.endsWith('/git/commits')) { once = false; git.commit({ 'prices.html': 'changed meanwhile' }); }
      return real(url, init);
    };
    await withFetch(between, () => create('page', 'Winter'));
    assert.equal(git.read('prices.html'), 'changed meanwhile');
    assert.ok(git.read('winter.html'));
  });
  await onSite(byHand(), async ({ git, create }) => {
    let once = true;
    const between = async (url, init) => {
      if (once && init.method === 'POST' && url.endsWith('/git/commits')) { once = false; git.commit({ 'winter.html': 'theirs' }); }
      return git.handler(url, init);
    };
    await assert.rejects(withFetch(between, () => create('page', 'Winter')), /already a page/);
    assert.equal(git.read('winter.html'), 'theirs');
  });
});

test('Undo takes the whole of it back in one commit, unless somebody has changed a part of it since', async () => {
  await onSite(wordpress(), async ({ git, create, base, commits }) => {
    const was = Object.fromEntries(git.paths().map(p => [p, git.read(p)]));
    const r = await create('post', 'Hot buns');
    const n = commits();
    assert.equal((await takeBack({ ...base, made: r.made, title: 'Hot buns', kind: 'post' })).ok, true);
    assert.equal(commits(), n + 1);
    assert.deepEqual(Object.fromEntries(git.paths().map(p => [p, git.read(p)])), was);
    const again = await create('post', 'Hot buns');
    git.commit({ 'blog/index.html': 'somebody else' });
    assert.deepEqual(await takeBack({ ...base, made: again.made, title: 'Hot buns', kind: 'post' }), { ok: false });
    assert.ok(git.read('blog/hot-buns/index.html'));
  });
});

test('names for the list page and the files', () => {
  const files = new Map([['blog.html', 1], ['news/index.html', 1]]);
  assert.equal(listFile({ files, folders: true }), 'posts/index.html');
  assert.equal(listFile({ files: new Map(), folders: false }), 'blog.html');
  assert.equal(newFile({ kind: 'post', slug: 'a', folders: false, list: 'blog.html' }), 'blog/a.html');
  assert.equal(newFile({ kind: 'post', slug: 'a', folders: true, list: 'en/blog/index.html' }), 'en/blog/a/index.html');
  assert.equal(newFile({ kind: 'page', slug: 'a', folders: true }), 'a/index.html');
  assert.equal(hrefOf('über uns/index.html'), '/%C3%BCber%20uns/');
});

// ─── How many pages have the link ────────────────────────────────────────────

const NAV = '<nav data-cms-menu="nav"><a href="/">Home</a> <a href="/p1.html">One</a></nav>';
const flat = (t, i, nav = NAV) => `<!doctype html><html><head><title>${t} | Acme</title></head><body><header>${nav}</header><main><h1>${t}</h1><p>Words of page number ${i}, which are not the same as those of any other page here at all.</p></main><footer><p>Acme</p></footer></body></html>`;
const manyPages = (n, nav = () => NAV) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i ? `p${i}.html` : 'index.html', flat(i ? `Page ${i}` : 'Home', i, nav(i))]));
const withLink = (git) => git.paths().filter(p => />Brand new<\/a>/.test(git.read(p)));

test('the menu: "every page" is said only when it is so, and else on how many', async () => {
  await onSite(manyPages(5), async ({ git, create }) => {
    const r = await create('page', 'Brand new', { menuKey: 'nav' });
    assert.deepEqual(r.menu, { on: 6, of: 6, linked: 5 });
    assert.equal(withLink(git).length, 6);
    assert.equal(menuWords(r.menu), 'in the menu on every page');
  });
  // more pages than one change writes: the home page and the one it was made from are among those that get it, and so is the new one
  await onSite(manyPages(130), async ({ git, create }) => {
    const r = await create('page', 'Brand new', { menuKey: 'nav', start: 'p99.html' });
    assert.deepEqual(r.menu, { on: 101, of: 131, linked: 100 });
    const has = withLink(git);
    assert.equal(has.length, 101);
    for (const p of ['index.html', 'p99.html', 'brand-new.html']) assert.ok(has.includes(p), p);
    assert.equal(menuWords(r.menu), 'in the menu on 101 of the site’s 131 pages');
  });
  assert.equal(menuWords(null), '');
  assert.equal(menuWords({ on: 1, of: 4, linked: 0 }), '', 'the new page alone does not lead to itself');
});

test('the menu: the new page has the link too when it is made from a page whose menu lacks only the mark, and pages without it are not counted as having it', async () => {
  const some = manyPages(10, i => (i % 2 ? NAV.replace(' data-cms-menu="nav"', '') : NAV));
  await onSite(some, async ({ git, create }) => {
    const r = await create('page', 'Brand new', { menuKey: 'nav', start: 'p1.html' });
    assert.ok(withLink(git).includes('brand-new.html'));
    assert.deepEqual(r.menu, { on: 6, of: 11, linked: 5 });
    assert.doesNotMatch(git.read('p1.html'), /data-cms-menu|Brand new/, 'a page that is there keeps what it had');
  });
});

// ─── Only what this person may change ────────────────────────────────────────

test('an editor kept to some folders is offered pages and a list from inside them; what is outside still tells what the site\'s pages share', async () => {
  const inside = (dir) => (p) => p.startsWith(dir);
  await onSite(wordpress(), async ({ offer, git, create }) => {
    const { starts, compare } = await offer('page', { mine: inside('services/'), here: 'about/index.html' });
    assert.deepEqual(starts.map(s => s.rel).sort(), ['services/cakes/wedding/index.html', 'services/index.html']);
    assert.equal(starts.filter(s => s.picked).length, 1);
    assert.ok(compare.includes('about/index.html') && compare.includes(starts[0].rel));
    assert.equal((await offer('post', { mine: inside('services/') })).list, null, 'a list they may not change is not offered');
    assert.equal((await offer('post', { mine: inside('blog/') })).list.rel, 'blog/index.html');
    assert.deepEqual((await offer('page', { mine: () => false })).starts, []);
    // and an address they may not write to is told before anything is sent
    const before = git.commits.size;
    await assert.rejects(create('page', 'Winter', { mine: inside('blog/') }), (e) => e.said && /^\/winter\/ is outside the pages you can change/.test(e.message));
    assert.equal(git.commits.size, before);
  });
  await onSite(byHand(), async ({ offer }) => {
    assert.deepEqual((await offer('page', { mine: p => p === 'public/prices.html' })).starts.map(s => s.rel), ['prices.html'], 'paths are the repository\'s, with the site\'s folder in them');
  }, { root: 'public/' });
});

// ─── Two at once ─────────────────────────────────────────────────────────────

test('two first posts at once: the second goes on the blog the first one made, and names itself by the address it got', async () => {
  for (const [site, listed] of [[byHand, 'blog.html'], [onePage, 'blog.html']]) {
    await onSite(site(), async ({ git, create, offer }) => {
      const seen = (await offer('post')).seen;
      let once = true;
      const real = git.handler;
      const drafts = [];
      const draft = async (html, keys) => { drafts.push(keys.body); return html.replace('<p><br></p>', '<p>Drafted words.</p>'); };
      const between = async (url, init) => {
        if (once && init.method === 'POST' && url.endsWith('/git/commits')) { once = false; await withFetch(real, () => create('post', 'Theirs')); }
        return real(url, init);
      };
      const r = await withFetch(between, () => create('post', 'Mine', { origin: 'https://mara.example', draft, menuKey: null, seen }));
      assert.deepEqual([r.href, r.listHref, r.newList], ['/blog/mine.html', '/blog.html', false]);
      assert.deepEqual(git.paths().filter(p => /blog|posts|mine|theirs/.test(p)), [listed, 'blog/mine.html', 'blog/theirs.html']);
      const list = field(git.read(listed), 'post_list');
      assert.ok(list.indexOf('Mine') !== -1 && list.indexOf('Mine') < list.indexOf('Theirs'));
      const mine = git.read('blog/mine.html');
      assert.equal(drafts.length, 1, 'the words are drafted once');
      assert.match(field(mine, 'post_body'), /Drafted words\./);
      const canon = /rel="canonical" href="([^"]*)"/.exec(mine)?.[1];
      if (canon) assert.equal(new URL(canon, 'https://mara.example').pathname, '/blog/mine.html');
    });
  }
});

test('a blog made after the box was opened is used; one that was there, and not chosen, is not', async () => {
  await onSite(byHand(), async ({ git, create, offer }) => {
    const seen = (await offer('post')).seen;
    await create('post', 'Theirs');
    const r = await create('post', 'Mine', { list: null, seen });
    assert.equal(r.listHref, '/blog.html');
    const apart = await create('post', 'Apart', { list: null, seen: (await offer('post')).seen });
    assert.deepEqual([apart.listHref, apart.newList], ['/posts.html', true]);
    assert.ok(git.read('posts/apart.html'));
  });
});

test('an address that changes between two tries is the address the page itself names', async () => {
  const site = { ...onePage() };
  site['index.html'] = site['index.html'].replace('</title>', '</title><link rel="canonical" href="https://mara.example/"><meta property="og:url" content="https://mara.example/">');
  await onSite(site, async ({ git, create }) => {
    let once = true;
    const real = git.handler;
    // somebody puts a page of another kind at /blog.html meanwhile: ours moves on to /posts.html
    const between = async (url, init) => { if (once && init.method === 'POST' && url.endsWith('/git/commits')) { once = false; git.commit({ 'blog.html': '<html><body><h1>Shop</h1></body></html>' }); } return real(url, init); };
    const r = await withFetch(between, () => create('post', 'Mine', { origin: 'https://mara.example' }));
    assert.equal(r.href, '/posts/mine.html');
    assert.match(git.read('posts/mine.html'), /rel="canonical" href="https:\/\/mara\.example\/posts\/mine\.html"/);
    assert.match(git.read('posts/mine.html'), /og:url" content="https:\/\/mara\.example\/posts\/mine\.html"/);
  });
});

// ─── What the one line is for ────────────────────────────────────────────────

test('the label of the one line says where it is shown', async () => {
  assert.equal(lineLabel('page', true), 'One line about it, for search results (optional)');
  assert.equal(lineLabel('post', true), 'One line about it, for the blog page and search results (optional)');
  assert.equal(lineLabel('post', false), 'One line about it, for search results (optional)');
  // a copied blog whose cards have no line of text does not show one
  const bare = wordpress();
  bare['blog/index.html'] = bare['blog/index.html'].replace(/<div class="entry-(?:summary|content)"[\s\S]*?<\/div>/g, '').replace(/<p[^>]*>(?:(?!<\/p>)[\s\S])*<\/p>/g, m => (/href/.test(m) ? m : ''));
  await onSite(bare, async ({ offer, create, git }) => {
    const { list } = await offer('post');
    assert.equal(list.line, false);
    await create('post', 'Hot buns', { line: 'Out at four.' });
    assert.match(git.read('blog/index.html'), /Hot buns/);
    assert.doesNotMatch(git.read('blog/index.html'), /Out at four\./);
  });
});

// ─── The bytes ───────────────────────────────────────────────────────────────

test('a byte order mark on a page that gets the menu link stays, and Undo puts the very same files back', async () => {
  const site = Object.fromEntries(Object.entries(manyPages(3)).map(([p, t]) => [p, (p === 'p2.html' ? '' : '\ufeff') + t.replace(/></g, '>\r\n<')]));
  await onSite(site, async ({ git, create, base }) => {
    const filesNow = () => git.trees.get(git.commits.get(git.head()).tree);
    const was = JSON.stringify([...filesNow()].sort());
    const starts = (p) => git.blobs.get(filesNow().get(p).sha)[0] === 0xef;
    const r = await create('page', 'Brand new', { menuKey: 'nav' });
    assert.deepEqual(['index.html', 'p1.html', 'p2.html', 'brand-new.html'].map(starts), [true, true, false, false]);
    assert.match(git.read('index.html'), /Brand new/);
    assert.deepEqual(await takeBack({ ...base, made: r.made, title: 'Brand new', kind: 'page' }).then(x => x.ok), true);
    assert.equal(JSON.stringify([...filesNow()].sort()), was);
  });
});

// ─── An answer that is lost ──────────────────────────────────────────────────

/** GitHub takes the move of the branch and its answer never arrives; `then` changes what is asked after that. */
const losing = (git, then = () => null) => { let lost = false; return async (url, init) => {
  if (init.method === 'PATCH' && !lost) { lost = true; await git.handler(url, init); return new Response('{"message":"x"}', { status: 502 }); }
  return (lost && then(url, init)) || git.handler(url, init);
}; };
const wait = async () => {};

test('GitHub\'s last answer is lost: the page is looked for before anything is said, and it can be undone', async () => {
  await onSite(byHand(), async ({ git, create, base }) => {
    const had = git.paths();
    const r = await withFetch(losing(git), () => create('post', 'Winter', { wait }));
    assert.equal(r.href, '/blog/winter.html');
    assert.equal(r.commit.sha, git.head());
    const undone = await withFetch(losing(git), () => takeBack({ ...base, made: r.made, title: 'Winter', kind: 'post', wait }));
    assert.equal(undone.ok, true);
    assert.deepEqual(git.paths(), had);
  });
  // somebody else publishes right after: it is there all the same
  await onSite(byHand(), async ({ git, create }) => {
    let pushed = false;
    const r = await withFetch(losing(git, () => { if (!pushed) { pushed = true; git.commit({ 'prices.html': 'later' }); } }), () => create('page', 'Winter', { wait }));
    assert.equal(r.href, '/winter.html');
  });
});

test('no answer, and the page is not there: the failure is told as it was; no way to look: that is told too', async () => {
  await onSite(byHand(), async ({ git, create }) => {
    git.failOn((m, p) => m === 'PATCH' && p.startsWith('/git/refs'));
    await assert.rejects(create('page', 'Winter', { wait }), (e) => e.status === 500 && !e.unsure);
    git.failOn(null);
    assert.equal(git.read('winter.html'), null);
    let gone = false;
    const dead = async (url, init) => { if (init.method === 'PATCH') { gone = true; await git.handler(url, init); } if (gone) throw new TypeError('Failed to fetch'); return git.handler(url, init); };
    await assert.rejects(withFetch(dead, () => create('page', 'Winter', { wait })), (e) => /^We could not tell whether \/winter\.html was created/.test(e.unsure));
  });
});

// ─── An invited editor, by the service's own handlers ────────────────────────

/** The editor's way to GitHub: through the service, with an editor session. */
async function asEditor(files, session, fn) {
  const git = fakeGitHub({ repo: REPO, files: { 'assets/kiln.js': '', 'assets/kiln-config.js': '', ...files } });   // a site on Kiln has its files
  const env = editorEnv({ features: ['newpost', 'menu'], ...session });
  const gh = { request: async (method, path, body) => {
    const r = await call(env, method, `/gh${path}`, { body });
    if (r.status >= 400) throw Object.assign(new Error(r.json?.error || String(r.status)), { status: r.status, data: r.json });
    return r.json;
  } };
  return withFetch(git.handler, () => fn({ git, gh, env }));
}
const makePage = async ({ gh }, more = {}) => {
  const site = await lookAtSite({ gh, repo: REPO, branch: 'main' });
  const o = await offers({ gh, repo: REPO, site, kind: more.kind || 'page' });
  return createNew({ gh, repo: REPO, branch: 'main', kind: 'page', title: 'Opening hours', slug: 'opening-hours', date: DATE, start: o.starts.find(s => s.picked).rel, starts: o.starts.map(s => s.rel), list: o.list?.rel || null, ready: (h) => readyPage(h).html, ...more });
};
const BLOCKED = /cannot add scripts or executable markup/;

test('an invited editor with the tool can make a page and a post from the site\'s pages, scripts of the site\'s own and all', async () => {
  await asEditor(wordpress(), {}, async (on) => {
    await makePage(on);
    assert.match(on.git.read('opening-hours/index.html'), /classList\.toggle/);
    await makePage(on, { kind: 'post', title: 'Hot buns', slug: 'hot-buns' });
    assert.match(on.git.read('blog/index.html'), /Hot buns/);
  });
});

test('an invited editor keeps to what they had: no tool, no page; outside their pages, no page; and no Undo that takes a file away', async () => {
  await asEditor(wordpress(), { features: ['history'] }, async (on) => { await assert.rejects(makePage(on), (e) => e.data?.grant === 'newpost'); assert.equal(on.git.read('opening-hours/index.html'), null); });
  await asEditor(wordpress(), { paths: ['blog/'] }, async (on) => { await assert.rejects(makePage(on), /scope/); });
  await asEditor(wordpress(), {}, async (on) => {
    const r = await makePage(on);
    await assert.rejects(takeBack({ gh: on.gh, repo: REPO, branch: 'main', made: r.made, title: 'x', kind: 'page' }), /cannot delete/);
  });
});

test('the service: the page a commit names as its start lets a new page carry that page\'s scripts, and nothing more', async () => {
  const OWN = "document.body.classList.add('js')";
  const pg = (t, ...s) => `<!doctype html><html><body><h1>${t}</h1>${s.map(x => `<script>${x}</script>`).join('')}</body></html>`;
  const site = { 'about/index.html': pg('About', OWN), 'shop/index.html': pg('Shop', 'pay()'), 'index.html': pg('Home') };
  const send = (session, files, html, message, path = 'new/index.html') => asEditor(files, session, async ({ git, gh }) => {
    const head = git.head();
    const tree = await gh.request('POST', `/repos/${REPO}/git/trees`, { base_tree: git.commits.get(head).tree, tree: [{ path, mode: '100644', type: 'blob', content: html }] });
    const commit = await gh.request('POST', `/repos/${REPO}/git/commits`, { message, tree: tree.sha, parents: [head] });
    await gh.request('PATCH', `/repos/${REPO}/git/refs/heads/main`, { sha: commit.sha });
    return git.read(path);
  });
  const says = (p) => `New page: N (via Kiln)\n\nMade from ${p}`;
  assert.ok(await send({}, site, pg('N', OWN), says('about/index.html')));
  await assert.rejects(send({}, site, pg('N', OWN), 'New page: N (via Kiln)'), BLOCKED, 'no page named');
  await assert.rejects(send({}, site, pg('N', OWN), says('shop/index.html')), BLOCKED, 'another page\'s script');
  await assert.rejects(send({}, site, pg('N', OWN, OWN), says('about/index.html')), BLOCKED, 'twice');
  await assert.rejects(send({}, site, pg('N', OWN, 'steal()'), says('about/index.html')), BLOCKED, 'one more');
  await assert.rejects(send({}, site, pg('N', 'pay()', OWN), says('about/index.html')), BLOCKED, 'two pages\' scripts');
  await assert.rejects(send({}, site, pg('N', OWN), says('new/index.html')), BLOCKED, 'itself');
  await assert.rejects(send({}, site, pg('N', OWN), says('../about/index.html')), BLOCKED, 'a path that climbs');
  // a page that person may not edit is not theirs to copy scripts from
  await assert.rejects(send({ paths: ['blog/'] }, site, pg('N', OWN), says('about/index.html'), 'blog/n/index.html'), BLOCKED, 'not one of their pages');
  assert.ok(await send({ paths: ['about/'] }, site, pg('N', OWN), says('about/index.html'), 'about/n/index.html'));
  // a page that is there already is judged by itself, whatever the message says
  await assert.rejects(send({}, site, pg('Home', OWN), says('about/index.html'), 'index.html'), BLOCKED, 'an existing page');
  // with templates, the templates decide, as they always have
  await assert.rejects(send({}, { ...site, '_templates/page.html': pg('T') }, pg('N', OWN), says('about/index.html')), BLOCKED, 'a site with templates');
});

test('an editor kept to a folder makes a post from the start they are offered, by the service\'s own handlers', async () => {
  await asEditor(wordpress(), { paths: ['blog'] }, async (on) => {
    const mine = (p) => p === 'blog' || p.startsWith('blog/');
    const base = { gh: on.gh, repo: REPO };
    const first = await offers({ ...base, site: await lookAtSite({ ...base, branch: 'main' }), kind: 'post', mine });
    assert.deepEqual(first.starts.map(s => s.rel), ['blog/index.html'], 'the blog page is all they have');
    on.git.commit({ 'blog/one/index.html': wordpress()['2024/03/a-second-oven/index.html'].replace(/\.\.\/\.\.\/\.\.\//g, '../../') });
    const o = await offers({ ...base, site: await lookAtSite({ ...base, branch: 'main' }), kind: 'post', mine });
    assert.deepEqual([o.starts.find(s => s.picked).rel, o.list.rel], ['blog/one/index.html', 'blog/index.html']);
    const r = await createNew({ ...base, branch: 'main', kind: 'post', title: 'Hot buns', slug: 'hot-buns', date: DATE, start: 'blog/one/index.html', starts: o.compare, list: o.list.rel, mine, ready: (h) => readyPage(h).html });
    assert.equal(r.href, '/blog/hot-buns/');
    assert.match(on.git.read('blog/hot-buns/index.html'), /classList\.toggle/);
  });
});

test('an editor kept to a folder: the new page, and a new blog, go in that folder, where the service lets them', async () => {
  await asEditor(wordpress(), { paths: ['services'] }, async (on) => {
    const mine = (p) => p === 'services' || p.startsWith('services/');
    const base = { gh: on.gh, repo: REPO };
    const make = async (kind, title, slug) => {
      const o = await offers({ ...base, site: await lookAtSite({ ...base, branch: 'main' }), kind, mine });
      return createNew({ ...base, branch: 'main', kind, title, slug, date: DATE, start: o.starts.find(s => s.picked).rel, starts: o.compare, list: o.list?.rel || null, seen: o.seen, mine, ready: (h) => readyPage(h).html });
    };
    assert.equal((await make('page', 'Bread rolls', 'bread-rolls')).href, '/services/bread-rolls/');
    assert.match(on.git.read('services/bread-rolls/index.html'), /href="\.\.\/\.\.\/wp-content\/themes/);
    const post = await make('post', 'First', 'first');
    assert.deepEqual([post.href, post.listHref], ['/services/blog/first/', '/services/blog/']);
    const next = await make('post', 'Second', 'second');
    assert.deepEqual([next.listHref, next.newList], ['/services/blog/', false], 'and the next post finds it');
  });
});

test('the owner of a site whose files we keep: a post, a page in the menu, and Undo of both, by the service\'s own handlers', { skip: d1Skip }, async () => {
  const site = manyPages(3);
  const git = fakeGitHub({ repo: REPO, files: site });
  const env = cloudEnv(fakeKV(), {});
  env.kiln_cloud.exec("INSERT INTO accounts (id, github_login, email, name, google_sub, created_at) VALUES ('acct-g', NULL, 'rosa@example.com', 'Rosa Diaz', 'g-1', 1)");
  addSite(env, { id: 'site-k', account_id: 'acct-g', repo: REPO, origin: ORIGIN, plan: 'managed', status: 'active' });
  env.kiln_cloud.exec("UPDATE sites SET kept = 1 WHERE id = 'site-k'");
  env.KILN.map.set(`itok:${REPO}`, 'inst-1');
  env.KILN.map.set(`osess:${SESSION}`, JSON.stringify({ v: 1, kept: true, account_id: 'acct-g', login: 'Rosa Diaz', email: 'rosa@example.com', repo: REPO, rid: null, origin: ORIGIN, created: Date.now() }));
  const gh = { request: async (method, path, body) => {
    const r = await call(env, method, `/gh${path}`, { body });
    if (r.status >= 400) throw Object.assign(new Error(r.json?.error || String(r.status)), { status: r.status, data: r.json });
    return r.json;
  } };
  await withFetch(git.handler, async () => {
    const was = git.commits.get(git.head()).tree;
    const post = await makePage({ gh }, { kind: 'post', title: 'First', slug: 'first' });
    const page = await makePage({ gh }, { menuKey: 'nav' });
    assert.ok(git.read('blog/first.html') && git.read('opening-hours.html'));
    for (const [x, kind] of [[page, 'page'], [post, 'post']]) assert.equal((await takeBack({ gh, repo: REPO, branch: 'main', made: x.made, title: 'x', kind })).ok, true);
    assert.equal(git.commits.get(git.head()).tree, was, 'the very same files');
  });
});

test('an editor who may change one members page can put a picture on it: a new file in members/files/, and nothing else outside their pages', async () => {
  const site = { ...byHand(), 'members-login.html': 'x', 'members/plans.html': '<!doctype html><html><head><meta charset="utf-8"></head><body><img data-cms="photo" src="/a.png" alt=""></body></html>', 'members/files/there.png': 'THE OLD ONE' };
  const png = Buffer.from(SAMPLES.png).toString('base64');
  const put = (on, path, page = 'members/plans.html') => publishSet({ gh: on.gh, repo: REPO, branch: 'main', message: 'x', tries: 1, wait: async () => {},
    copies: [{ ts: 1, page: { path: page }, edits: { photo: { attrs: { src: `/${path}` } } } }], pictures: [{ path, base64: png }] });
  await asEditor(site, { paths: ['members/plans.html'] }, async (on) => {
    await put(on, 'members/files/new.png');
    assert.ok(on.git.paths().includes('members/files/new.png')); assert.match(on.git.read('members/plans.html'), /\/members\/files\/new\.png/);
    const at = on.git.head();
    // One that is there is never written over; another folder, another kind of file and a deeper folder stay closed.
    for (const path of ['members/files/there.png', 'assets/uploads/new.png', 'members/other.png', 'members/files/a/b.png']) await assert.rejects(put(on, path), (e) => e.status === 403, path);
    await assert.rejects(on.gh.request('POST', `/repos/${REPO}/git/trees`, { base_tree: 't', tree: [{ path: 'members/files/x.html', mode: '100644', type: 'blob', content: 'x' }] }), (e) => e.status === 403);
    // The other way to write a file: with the version of one that is there, it would be written over.
    await assert.rejects(on.gh.request('PUT', `/repos/${REPO}/contents/members/files/there.png`, { message: 'x', content: png, sha: 'a'.repeat(40) }), (e) => e.status === 403 && /outside your editing scope/.test(e.message));
    assert.equal(on.git.head(), at); assert.equal(on.git.read('members/files/there.png'), 'THE OLD ONE');
  });
  await asEditor(site, { paths: ['about.html'] }, async (on) => {
    await assert.rejects(on.gh.request('PUT', `/repos/${REPO}/contents/members/files/new.png`, { message: 'x', content: png }), (e) => e.status === 403);
  });
});

// ─── An address that was given up ────────────────────────────────────────────

test('a new page at the address of a deleted one: its owner takes the address back in the same change, an invited person is told why not', async () => {
  const rules = withForward('/old /new 301\n', 'opening-hours/index.html', '/');
  await onSite({ ...wordpress(), _redirects: rules }, async ({ create, git, commits }) => {
    const before = commits();
    await assert.rejects(create('page', 'Opening hours'), (e) => /belonged to a page that was deleted or moved, and leads to another page now/.test(e.kilnFriendly || e.message));
    assert.equal(commits(), before);
    const made = await create('page', 'Opening hours', { owner: true });
    assert.equal(made.href, '/opening-hours/');
    assert.equal(commits(), before + 1);
    assert.equal(git.read('_redirects'), '/old /new 301\n');
    assert.ok(git.read('opening-hours/index.html'));
  });
  // A line of the site's own is not Kiln's to take out.
  await onSite({ ...wordpress(), _redirects: '/opening-hours /x 301\n' }, async ({ create }) => {
    await assert.rejects(create('page', 'Opening hours', { owner: true }), (e) => /already a page on this site/.test(e.kilnFriendly || e.message));
  });
});
