/** What Page settings shows of a page from outside, and what it writes along (src/editor/page-look.js, site-map.js sitemapWithout). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crumbs, titleBeside, wholeAddress, lookHtml } from '../src/editor/page-look.js';
import { sitemapWithout, sitemapAlong } from '../src/editor/site-map.js';

test('an address is said the way a search says it', () => {
  assert.equal(crumbs('https://www.hillbakery.com/blog/best-bread.html'), 'hillbakery.com › blog › best-bread');
  assert.equal(crumbs('https://hillbakery.com/'), 'hillbakery.com');
  assert.equal(crumbs('https://hillbakery.com/about/index.html'), 'hillbakery.com › about');
  assert.equal(crumbs('https://hillbakery.com/%C3%BCber-uns'), 'hillbakery.com › über-uns');
  assert.equal(crumbs('not an address'), '');
});

test('a shared picture has its whole address, but not one of this computer', () => {
  assert.equal(wholeAddress('/assets/a.jpg', 'https://hillbakery.com'), 'https://hillbakery.com/assets/a.jpg');
  for (const o of ['http://localhost:8080', 'http://127.0.0.1:3000', 'null', '']) assert.equal(wholeAddress('/assets/a.jpg', o), '/assets/a.jpg', o);
});

test('the title of a page built from an entry keeps the words around it', () => {
  assert.equal(titleBeside('Autumn fair | Hill Bakery', 'Autumn fair', 'Winter $& fair'), 'Winter $& fair | Hill Bakery');
  assert.equal(titleBeside('Something else', 'Autumn fair', 'Winter fair'), 'Winter fair');
});

test('the picture is chosen on the card only where it can be', () => {
  assert.match(lookHtml({ picks: true }), /data-look-pick/);
  assert.doesNotMatch(lookHtml(), /data-look-pick/);
});

test('a page kept out of search engines leaves the sitemap, and comes back to it', async () => {
  const map = '<?xml version="1.0"?>\n<urlset>\n  <url>\n    <loc>https://hill.example/</loc>\n  </url>\n  <url>\n    <loc>https://hill.example/about.html</loc>\n  </url>\n</urlset>\n';
  const files = { 'site/index.html': '<title>Hill</title>', 'site/about.html': '<title>About</title>', 'site/sitemap.xml': map };
  const at = (f) => ({ there: new Map(Object.keys(f).map(p => [p, p])), read: async (p) => ({ text: f[p], sha: p }), root: 'site/' });
  const [out, ...more] = await sitemapWithout({ ...at(files), rel: 'about.html' });
  assert.equal(more.length, 0);
  assert.equal(out.path, 'site/sitemap.xml');
  assert.ok(!out.text.includes('about') && out.text.includes('https://hill.example/<'));
  assert.deepEqual(await sitemapWithout({ ...at({ ...files, 'site/sitemap.xml': out.text }), rel: 'about.html' }), []);
  const [back] = await sitemapAlong({ ...at({ ...files, 'site/sitemap.xml': out.text }), add: [{ rel: 'about.html', html: '<title>About</title>' }] });
  assert.match(back.text, /https:\/\/hill\.example\/about\.html/);
  assert.deepEqual(await sitemapWithout({ ...at({ 'site/index.html': '' }), rel: 'about.html' }), []);
});
