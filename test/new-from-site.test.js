/**
 * "New post or page" on a site with no templates, from the box's choices to
 * the commit and back (src/editor/new-from-site.js), against a GitHub kept in
 * memory; and what the service lets an invited editor do, by the real handlers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGh } from '../src/github.js';
import { indexHtml } from '../src/engine.js';
import { readyPage } from '../src/editor/new-page.js';
import { pageAddress } from '../src/editor/page-address.js';
import { lookAtSite, offers, createNew, takeBack, isOwnPage, isTaken, startPages, inFolders, listFile, newFile, hrefOf, withMenuLink } from '../src/editor/new-from-site.js';
import { fakeGitHub } from './github-fake.js';
import { REPO, editorEnv, withFetch, call } from './worker-harness.js';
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
    assert.deepEqual(list, { rel: 'blog/index.html', href: '/blog/', label: 'Blog' });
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
    assert.equal(git.commits.get(r.commit.sha).message, 'New page: Öffnungszeiten & more (via Kiln)\n\nMade from about/index.html');
  });
});

test('a title with no letter an address can hold still gets one, and is on the page as typed', async () => {
  await onSite(byHand(), async ({ git, create }) => {
    const r = await create('page', '営業時間');
    assert.equal(r.href, '/page-k1.html');
    assert.equal(field(git.read('page-k1.html'), 'page_title'), '営業時間');
  });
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

// ─── An invited editor, by the service's own handlers ────────────────────────

/** The editor's way to GitHub: through the service, with an editor session. */
async function asEditor(files, session, fn) {
  const git = fakeGitHub({ repo: REPO, files });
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
