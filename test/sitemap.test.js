/** A site's sitemap as text (src/sitemap.js): what is added, what is left alone, and what the service would take from an invited editor. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSitemap, withPageInSitemap, withoutFromSitemap, neighbours, addsOnly, newSitemap, isSitemapPath } from '../src/sitemap.js';

const files = new Set(['index.html', 'about.html', 'contact.html', 'blog/index.html', 'blog/one.html', 'blog/two.html', 'team/index.html', 'work/index.html']);
const now = new Date('2026-12-26T10:11:12.345Z');
const add = (xml, rel, more = {}) => withPageInSitemap(xml, rel, { files, now, ...more });
const NS = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
const map = (...e) => `<?xml version="1.0" encoding="UTF-8"?>\n${NS}\n${e.map(x => `  ${x}\n`).join('')}</urlset>\n`;
const u = (p, rest = '') => `<url><loc>https://s.example${p}</loc>${rest}</url>`;

test('the address is written the way the others are', () => {
  const cases = [
    [[u('/'), u('/about.html')], 'new.html', '/new.html'],
    [[u('/'), u('/about'), u('/contact')], 'new.html', '/new'],
    [[u('/'), u('/about/')], 'new.html', '/new/'],
    [[u('/'), u('/team/')], 'new/index.html', '/new/'],
    [[u('/'), u('/team')], 'new/index.html', '/new'],
    [[u('/'), u('/team/index.html')], 'new/index.html', '/new/index.html'],
    [[u('/')], 'new.html', '/new.html'],
    [[u('/')], 'new/index.html', '/new/'],
    [[u('/about.html'), u('/contact.html'), u('/blog/one'), u('/about.html')], 'blog/new.html', '/blog/new'],   // its own folder counts first
    [[u('/'), u('/about')], 'über uns.html', '/%C3%BCber%20uns'],
  ];
  for (const [entries, rel, want] of cases) assert.equal(add(map(...entries), rel), map(...entries, u(want)), `${rel} → ${want}`);
});

test('the lines, the date and the rest follow the others, and everything else stays byte for byte', () => {
  const e = (p, date, pr) => `\t<url>\r\n\t\t<loc>https://s.example${p}</loc>\r\n\t\t<lastmod>${date}</lastmod>\r\n\t\t<changefreq>monthly</changefreq>\r\n\t\t<priority>${pr}</priority>\r\n\t</url>\r\n`;
  const had = `<?xml version="1.0"?>\r\n<?xml-stylesheet href="/a.xsl"?>\r\n<!-- mine: <url></url> -->\r\n${NS}\r\n${e('/', '2025-01-01', '1.0')}\r\n\t<!-- the rest -->\r\n${e('/about.html', '2025-01-02', '0.5')}</urlset>`;
  assert.equal(add(had, 'new.html'), had.replace('</urlset>', `${e('/new.html', '2026-12-26', '0.5')}</urlset>`));
  const dated = (d) => map(u('/', `<lastmod>${d}</lastmod>`), u('/about.html', `<lastmod>${d}</lastmod>`));
  for (const [d, want] of [['2025-01-01T08:00:00+00:00', '2026-12-26T10:11:12+00:00'], ['2025-01-01T08:00:00Z', '2026-12-26T10:11:12Z'], ['2025-01-01T08:00:00.000Z', '2026-12-26T10:11:12.345Z'], ['2025-01', '2026-12-26']]) assert.match(add(dated(d), 'new.html'), new RegExp(`new\\.html</loc><lastmod>${want.replace(/[+.]/g, '\\$&')}<`));
  assert.doesNotMatch(add(map(u('/', '<lastmod>2025-01-01</lastmod>'), u('/about.html'), u('/contact.html')), 'new.html').split('new.html')[1], /lastmod/);
  // All on one line; and an entry with a picture, which is not the new page's.
  assert.equal(add(`${NS}${u('/')}${u('/about.html')}</urlset>`, 'new.html'), `${NS}${u('/')}${u('/about.html')}${u('/new.html')}</urlset>`);
  assert.equal(add(map(u('/'), u('/about.html', '<image:image><image:loc>https://s.example/a.jpg</image:loc></image:image>')), 'new.html').match(/image:loc/g).length, 2);
});

test('a site that begins further down its address, and one with a second host in it', () => {
  const repo = map(u('/repo/'), u('/repo/about.html'), u('/repo/blog/one.html'));
  assert.equal(add(repo, 'new.html'), map(u('/repo/'), u('/repo/about.html'), u('/repo/blog/one.html'), u('/repo/new.html')));
  assert.equal(withoutFromSitemap(repo, 'about.html', files), map(u('/repo/'), u('/repo/blog/one.html')));
  assert.equal(add(map(u('/blog/one.html'), u('/blog/two.html')), 'new.html').includes('https://s.example/new.html'), true, 'a folder of the site is not where it begins');
  const two = map('<url><loc>https://old.example/x</loc></url>', u('/'), u('/about.html'));
  assert.match(add(two, 'new.html'), /https:\/\/s\.example\/new\.html/);
});

test('nothing is added twice, and a file that is not understood is never touched', () => {
  for (const xml of [map(u('/'), u('/new')), map(u('/'), u('/new/')), map(u('/'), '<url><loc><![CDATA[ https://s.example/new.html ]]></loc></url>')]) assert.equal(add(xml, 'new.html'), xml);
  const good = map(u('/'), u('/about.html'));
  const bad = ['', 'Not found', '<html><body>404</body></html>', `${NS}</urlset>`, `${NS}\n${u('/')}`, good.replace('</urlset>', ''), good.replace('</url>', ''), good.replace('<url>', '<url><url>'),
    good.replace('</urlset>', '{% for p in pages %}<url></url>{% endfor %}</urlset>'), `---\nlayout: null\n---\n${good}`, good.replace('<urlset', '<!DOCTYPE urlset [<!ENTITY a "b">]>\n<urlset'), good.replace('</urlset>', '<!-- open </urlset>'),
    good.replace('</urlset>', '<other/></urlset>'), good.replaceAll('urlset', 'sm:urlset'), map('<url><lastmod>2025-01-01</lastmod></url>'), map('<url><loc>https://elsewhere.example/shop/x</loc></url>'),
    '<sitemapindex><sitemap><loc>https://s.example/a.xml</loc></sitemap></sitemapindex>'];
  for (const xml of bad) assert.equal(add(xml, 'new.html'), xml, xml.slice(0, 80));
  assert.equal(add(good, 'index.html'), good);
  assert.equal(readSitemap(bad.at(-1)).kind, 'index');
  assert.deepEqual([neighbours(good, 'about.html', files), neighbours(good, 'new.html', files), neighbours('x', 'new.html', files)], [-1, 1, null]);
});

test('the service: an added page is taken, and nothing else with it', () => {
  const before = map(u('/', '<lastmod>2025-01-01</lastmod>'), u('/about.html', '<lastmod>2025-01-01</lastmod>')), all = [...files];
  const ask = (after, added = ['new.html'], more = {}) => addsOnly({ path: 'sitemap.xml', before, after, added, files: all, now: now.getTime(), ...more });
  const after = add(before, 'new.html');
  assert.equal(ask(after), true);
  assert.equal(ask(add(add(before, 'blog/a.html'), 'new.html'), ['new.html', 'blog/a.html']), true);
  assert.equal(ask(after, ['new.html', 'hidden.html']), true, 'a page made along with it that is not listed');
  assert.equal(addsOnly({ path: 'site/sitemap.xml', before, after, added: ['site/new.html'], files: all.map(f => `site/${f}`), now: now.getTime() }), true);
  for (const wrong of [before, `${after} `, after.replace('/new.html', '/other.html'), after.replace('s.example/new', 'evil.example/new'), after.replace('2026-12-26', '2020-01-01'),
    after.replace('<lastmod>2026-12-26', '<lastmod>2026-12-26<x/>'), after.replace('about', 'gone'), after.replace('</urlset>', '<x:script xmlns:x="http://www.w3.org/1999/xhtml">alert(1)</x:script></urlset>')]) assert.equal(ask(wrong), false, wrong.slice(-160));
  assert.equal(ask(after, []), false, 'no page was made');
  assert.equal(ask(after, ['new.html'], { fits: () => false }), false, 'a page that is not one to list');
  assert.equal(ask(before.replace('</urlset>', `${'<url>'.repeat(50000)}</urlset>`)), false, 'told by its length alone');
  assert.ok(isSitemapPath('site/post-sitemap.xml') && !isSitemapPath('feed.xml') && !isSitemapPath('sitemap.xml.html'));
});

test('a new one reads back', () => {
  const xml = newSitemap(['https://s.example/', "https://s.example/a&b's.html"]);
  assert.deepEqual(readSitemap(xml).entries.map(e => e.loc), ['https://s.example/', "https://s.example/a&b's.html"]);
});
