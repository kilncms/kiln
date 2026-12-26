/** The site's icon on one page (src/site-icon.js): what is written, where, and what stays. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'parse5';
import { withIcon, iconPath } from '../src/site-icon.js';

const put = (html, rel = 'index.html', stamp = 'a1') => withIcon(html, { rel, stamp });
const links = (html) => { const out = []; const walk = (n) => { if (n.tagName === 'link') out.push(Object.fromEntries(n.attrs.map(a => [a.name, a.value]))); (n.childNodes || []).forEach(walk); }; walk(parse(html)); return out; };
const icons = (html) => links(html).filter(l => /icon/.test(l.rel));
const PAGE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>Harbor</title>
  <link rel="icon" href="/vite.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/style.css">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple.png">
  <script src="/assets/kiln.js" defer></script>
</head>
<body><h1>Hi</h1></body>
</html>
`;

test('the old icon lines go, three new ones stand where the first was, and the rest stays byte for byte', () => {
  const out = put(PAGE);
  assert.deepEqual(icons(out).map(l => [l.rel, l.sizes, l.href]), [
    ['icon', '48x48', '/assets/uploads/site-icon-a1-48.png'],
    ['icon', '192x192', '/assets/uploads/site-icon-a1-192.png'],
    ['apple-touch-icon', undefined, '/assets/uploads/site-icon-a1-180.png'],
  ]);
  const without = (s) => s.split('\n').filter(l => !/rel="(?:apple-touch-)?icon"/.test(l)).join('\n');
  assert.equal(without(out), without(PAGE));
  assert.match(out, /<\/title>\n  <link rel="icon"[^\n]*\n  <link rel="icon"[^\n]*\n  <link rel="apple[^\n]*\n  <link rel="stylesheet"/);
});

test('written twice it is the same page, and another icon takes its place', () => {
  const once = put(PAGE);
  assert.equal(put(once), once);
  const other = put(once, 'index.html', 'b2');
  assert.equal(other, once.replaceAll('site-icon-a1-', 'site-icon-b2-'));
});

test('a page with no icon gets the lines after its title, or at the top of its head', () => {
  assert.match(put('<html><head><title>A</title></head><body></body></html>'), /^<html><head><title>A<\/title>\n  <link rel="icon"/);
  assert.match(put('<html><head></head><body><svg><title>Logo</title></svg></body></html>'), /^<html><head>\n  <link rel="icon"/);
});

test('the address is written the way this page brings Kiln, or by how deep the page lies', () => {
  const page = (src) => `<html><head><title>A</title>${src ? `<script src="${src}"></script>` : ''}</head><body></body></html>`;
  const at = (src, rel) => icons(put(page(src), rel))[0].href;
  assert.equal(at('/assets/kiln.js?v=3', 'blog/post.html'), `/${iconPath('a1', 48)}`);
  assert.equal(at('../assets/kiln.js', 'blog/post.html'), `../${iconPath('a1', 48)}`);
  assert.equal(at('/repo/assets/kiln.js', 'index.html'), `/repo/${iconPath('a1', 48)}`);
  assert.equal(at('', 'index.html'), iconPath('a1', 48));
  assert.equal(at('', 'a/b/c.html'), `../../${iconPath('a1', 48)}`);
});

test('every kind of icon line goes, in one line or many, and lines that only look like one stay', () => {
  const page = '<html><head><title>A</title><link rel="shortcut icon" href="a.ico"><link rel="mask-icon" href="b.svg" color="#000"><link rel="apple-touch-icon-precomposed" href="c.png"><link rel="preload" as="image" href="icon.png"><!-- <link rel="icon" href="old.ico"> --><link rel="manifest" href="m.json"></head><body></body></html>';
  const out = put(page);
  assert.deepEqual(links(out).map(l => l.rel), ['icon', 'icon', 'apple-touch-icon', 'preload', 'manifest']);
  assert.ok(out.includes('<!-- <link rel="icon" href="old.ico"> -->'));
  assert.ok(!/a\.ico|b\.svg|c\.png/.test(out));
});

test('an icon a script asks for by name keeps the name, written safely', () => {
  const out = put('<html><head><title>A</title><link rel="icon" id=\'x"><b\' href="a.ico"></head><body></body></html>');
  assert.equal(icons(out)[0].id, 'x"><b');
  assert.equal(icons(out).length, 3);
});

test('line ends stay as the page has them, and what is no page is left alone', () => {
  const crlf = PAGE.replaceAll('\n', '\r\n');
  assert.equal(put(crlf), put(PAGE).replaceAll('\n', '\r\n'));
  assert.equal(put('<p>Only a piece</p>'), null);
  assert.equal(put(''), null);
});

// ─── On every page (src/editor/every-page.js, site-icon-panel.js) ────────────
import { everyPage, ALL_MAX } from '../src/editor/every-page.js';
import { fitted, iconSaved, saveIconEverywhere } from '../src/editor/site-icon-panel.js';
import { fakeGitHub } from './github-fake.js';
import { REPO } from './worker-harness.js';
import { makeGh } from '../src/github.js';

const via = (handler) => makeGh({ token: () => 't', fetchImpl: async (url, init) => (await handler(url, init)) || new Response('{}', { status: 404 }) });
const tree = (...paths) => ({ tree: paths.map(path => ({ type: 'blob', path, sha: path })) });
const FILES = [48, 192, 180].map(px => ({ px, url: `data:image/png;base64,${Buffer.from(`png ${px}`).toString('base64')}` }));

test('which files are pages: not the sign-in page, a file another service asks for, or anything kept away', () => {
  const { pages, of } = everyPage(tree('about.html', 'index.html', 'blog/one.html', 'kiln.html', 'google0123456789ab.html', '.github/x.html', 'node_modules/a.html', '_templates/post.html', '_templates/post-card.html', 'assets/x.html', 'style.css', '404.html'), { here: 'blog/one.html' });
  assert.deepEqual(pages.map(p => p.rel), ['blog/one.html', 'index.html', '_templates/post.html', '404.html', 'about.html']);
  assert.equal(of, 5);
  assert.deepEqual(everyPage(tree('site/index.html', 'other/index.html'), { root: '/site/' }).pages.map(p => [p.path, p.rel]), [['site/index.html', 'index.html']]);
});

test('the icon goes on every page with its files, as one change; a second press changes nothing', async () => {
  const gh = fakeGitHub({ repo: REPO, files: { 'site/index.html': PAGE, 'site/blog/one.html': PAGE.replace('Harbor', 'One'), 'site/kiln.html': PAGE, 'README.md': 'x' } });
  const save = () => saveIconEverywhere({ gh: via(gh.handler), repo: REPO, branch: 'main', root: 'site', files: FILES, stamp: 'z9' });
  const done = await save();
  assert.equal(done.changed.length, 2); assert.equal(done.of, 2);
  assert.equal(gh.commits.size, 2, 'the seed and one change');
  for (const f of ['index.html', 'blog/one.html']) assert.match(gh.read(`site/${f}`), /href="\/assets\/uploads\/site-icon-z9-48\.png"/);
  assert.equal(gh.read('site/kiln.html'), PAGE);
  for (const px of [48, 192, 180]) assert.equal(gh.read(`site/assets/uploads/site-icon-z9-${px}.png`), `png ${px}`);
  assert.match(iconSaved(done), /^Saved on 2 pages ✓/);
  const again = await save();
  assert.equal(again.commit, null); assert.equal(again.same, 2); assert.equal(gh.commits.size, 2);
  assert.match(iconSaved(again), /already/);
});

test('a site with more pages than one change holds gets several, and what stops half way is said', async () => {
  const many = Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`p${String(i).padStart(3, '0')}.html`, PAGE]));
  const gh = fakeGitHub({ repo: REPO, files: many });
  const run = (handler = gh.handler) => saveIconEverywhere({ gh: via(handler), repo: REPO, branch: 'main', files: FILES, stamp: 'm1', wait: () => Promise.resolve() });
  let writes = 0;
  const broken = async (url, init) => { if (init?.method === 'POST' && /\/git\/commits$/.test(String(url)) && ++writes > 1) return new Response('{"message":"no"}', { status: 422 }); return gh.handler(url, init); };
  const half = await run(broken);
  assert.equal(half.changed.length, 100); assert.ok(half.err);
  assert.match(iconSaved(half), /Saved on 100 pages before .* other 130/);
  const rest = await run();
  assert.equal(rest.changed.length, 130); assert.equal(rest.same, 100); assert.equal(rest.of, 230);
  assert.ok(Object.keys(many).every(p => /site-icon-m1-48/.test(gh.read(p))));
  assert.equal(ALL_MAX, 1000);
});

test('a kept part that is not square is fitted in whole, in the middle', () => {
  assert.deepEqual(fitted({ x: 5, y: 5, w: 100, h: 50 }, 48), { x: 0, y: 12, w: 48, h: 24 });
  assert.deepEqual(fitted({ x: 0, y: 0, w: 30, h: 30 }, 180), { x: 0, y: 0, w: 180, h: 180 });
});
