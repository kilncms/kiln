/** The address of a deleted page leads on (src/editor/forwarding.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canForward, addressesOf, readsForwards, withForward, withoutForward, forwardedByKiln, withoutFromSitemap, forwardChoices } from '../src/editor/forwarding.js';
import { hrefOf, isTaken } from '../src/editor/new-from-site.js';
import { redirectsThatFit } from '../worker/settings-files.js';

test('every way a page is asked for has its line, and what a line cannot name has none', () => {
  assert.deepEqual(addressesOf('about.html'), ['/about', '/about/', '/about.html']);
  assert.deepEqual(addressesOf('about/index.html'), ['/about', '/about/', '/about/index.html']);
  assert.deepEqual(addressesOf('über uns.html'), []);   // a space
  assert.deepEqual(addressesOf('über-uns.html')[0], '/%C3%BCber-uns');
  for (const rel of ['index.html', 'a*b.html', 'a:b.html']) assert.deepEqual(addressesOf(rel), [], rel);
});

test('the lines stand on top, our hosting takes every one, and taking them out gives the very file back', () => {
  for (const had of ['', '/old /new 301\n/* /index.html 200\n', '# mine\r\n/old /new\r\n', '/x /y 302']) {
    const text = withForward(had, 'about.html', '/menu/');
    assert.ok(text.endsWith(had));
    assert.match(text, /^# Kiln: .*\r?\n\/about \/menu\/ 301\r?\n\/about\/ \/menu\/ 301\r?\n\/about\.html \/menu\/ 301\r?\n/);
    assert.deepEqual(redirectsThatFit(text).out, redirectsThatFit(had).out);
    assert.equal(withoutForward(text, 'about.html'), had);
    assert.equal(withoutForward(text, 'about/index.html'), had, 'and when the page comes back as a folder');
    assert.equal(withForward(text, 'about.html', '/menu/'), text, 'a second time changes nothing');
    assert.ok(forwardedByKiln(text, 'about.html') && !forwardedByKiln(text, 'other.html') && !forwardedByKiln(had, 'about.html'));
  }
  // Two deleted pages: each has its own, and only its own goes.
  const two = withForward(withForward('', 'a.html', '/'), 'b.html', '/a2/');
  assert.equal(withoutForward(two, 'b.html'), withForward('', 'a.html', '/'));
  assert.equal(withoutForward(two, 'a.html'), withForward('', 'b.html', '/a2/'));
});

test('nothing is written that would do nothing, lead to itself, or go round in a circle', () => {
  assert.equal(withForward('', 'about.html', '/about/'), null);
  assert.equal(withForward('', 'index.html', '/menu/'), null);
  assert.equal(withForward('', 'about.html', 'https://elsewhere.example/'), null);
  assert.equal(withForward('', 'about.html', '//elsewhere.example/'), null);
  assert.equal(withForward('', 'about.html', '/a b'), null);
  assert.equal(withForward('/about /x\n/about/ /x\n/about.html /x\n', 'about.html', '/'), null, 'the site has its own');
  assert.equal(withForward('/menu /about\n', 'about.html', '/menu/'), null);
  // One of the three has a line of the site's own: that one stays as it is, and is not said twice.
  const text = withForward('/about /x\n', 'about.html', '/');
  assert.equal((text.match(/^\/about /gm) || []).length, 1);
  assert.deepEqual(redirectsThatFit(text).out, []);
});

test('it is offered where the host reads the file, and nowhere else', () => {
  const heads = (o) => new Headers(o), files = new Set(['index.html']);
  const on = (o, host = 'shop.example') => readsForwards({ files, host, heads: heads(o) });
  assert.ok(readsForwards({ files: new Set(['_redirects']) }));
  assert.ok(on({}, 'x.pages.dev') && on({}, 'x.netlify.app') && on({}, 'x.kiln-sites.workers.dev'));
  assert.ok(on({ server: 'Netlify' }) && on({ 'x-nf-request-id': '1' }) && on({ server: 'cloudflare', 'cf-ray': '1' }));
  assert.ok(!on({ server: 'GitHub.com' }) && !on({ server: 'Vercel' }) && !on({}) && !readsForwards({ files }));
  assert.ok(!on({ server: 'cloudflare', 'x-github-request-id': '1' }) && !on({ server: 'cloudflare', 'x-vercel-id': '1' }) && !on({ server: 'cloudflare', via: '1.1 varnish' }));
});

test('the page leaves the sitemap, whole, whatever address the sitemap was written for', () => {
  const url = (p, rest = '') => `  <url>\n    <loc>https://shop.example${p}</loc>${rest}\n  </url>\n`;
  const map = (...u) => `<?xml version="1.0"?>\n<urlset>\n${u.join('')}</urlset>\n`;
  const all = map(url('/'), url('/about/', '<lastmod>2026-01-01</lastmod>'), url('/about/team/'));
  assert.equal(withoutFromSitemap(all, 'about.html'), map(url('/'), url('/about/team/')));
  assert.equal(withoutFromSitemap(all, 'about/index.html'), map(url('/'), url('/about/team/')));
  assert.equal(withoutFromSitemap(all, 'index.html'), all);
  // A comment that holds a tag is a comment: it stays whole.
  const noted = all.replace('<url>', '<!-- sample: <url> -->\n  <url>');
  assert.equal(withoutFromSitemap(noted, 'about.html'), map(url('/'), url('/about/team/')).replace('<url>', '<!-- sample: <url> -->\n  <url>'));
  assert.equal(withoutFromSitemap(`<!-- ${all}`, 'about.html'), `<!-- ${all}`);
  assert.equal(withoutFromSitemap(all, 'gone.html'), all);
});

test('the choices: the page its folder belongs to first, and no page that is not one to send people to', () => {
  const c = forwardChoices(['index.html', 'blog/index.html', 'blog/one.html', 'about.html', '404.html', 'kiln.html', 'members/index.html'], 'blog/one.html', hrefOf);
  assert.equal(c.start, '/blog/');
  assert.deepEqual(c.places.map(p => p.href), ['/', '/about.html', '/blog/']);
  assert.equal(forwardChoices(['index.html', 'about.html'], 'about.html', hrefOf).start, '/');
});

test('an address that was given up counts as taken until its lines are out', () => {
  const text = withForward('', 'about.html', '/');
  assert.ok(isTaken(new Map(), 'about/index.html', text));
  assert.ok(!isTaken(new Map(), 'about/index.html', withoutForward(text, 'about/index.html')));
});

test('forwarding is asked about only where it can be done, and the sitemap is right either way', () => {
  assert.equal(canForward('', 'about.html'), true);
  assert.equal(canForward('', 'our team.html'), false, 'a line of that file ends at a space');
  assert.equal(canForward('/about /us 301\n/about/ /us 301\n/about.html /us 301\n', 'about.html'), false, 'the site has lines of its own');
  assert.equal(canForward('/about /us 301\n', 'about.html'), true, 'and still has room for the others');
  const map = '<urlset><url><loc>https://a.example/our%20team</loc></url><url><loc>https://a.example/</loc></url></urlset>';
  assert.equal(withoutFromSitemap(map, 'our team.html'), '<urlset><url><loc>https://a.example/</loc></url></urlset>');
});
