/** A new page made from one of the site's own pages (src/editor/page-from-page.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { pageFrom, relocate, relativeTo, readTitle, suits, markMenu, find, findAll, attrOf, classesOf, textOf, WRITE_HERE } from '../src/editor/page-from-page.js';
import { inSrcset } from '../src/srcset.js';
import { indexHtml } from '../src/engine.js';
import { wordpress, squarespace, byHand, onePage, LONG } from './new-page-sites.js';

const rest = (site, not) => Object.entries(site).filter(([p]) => p.endsWith('.html') && p !== not).map(([, t]) => t);
const make = (site, from, to, more = {}) => pageFrom({ source: site[from], others: rest(site, from), from, fromHref: '/' + from.replace(/index\.html$/, ''), to, href: '/' + to.replace(/index\.html$/, ''), origin: 'https://hillbakery.example', title: 'Opening hours', ...more });
const doc = (html) => parse(html);
const one = (html, test_) => find(doc(html), test_);
const byClass = (c) => (n) => classesOf(n).includes(c);
const field = (html, key) => { const f = indexHtml(html).fields.get(key); return f?.inner ? html.slice(f.inner.start, f.inner.end) : undefined; };

test('a copied WordPress page three folders down becomes a page at the top of the site', () => {
  const site = wordpress();
  const r = make(site, 'services/cakes/wedding/index.html', 'opening-hours/index.html');
  assert.equal(field(r.html, 'page_title'), 'Opening hours');
  assert.equal(field(r.html, 'page_body'), '<p class="has-medium-font-size"><br></p>');
  // the theme's own heading and text blocks, with nothing of the old page in them
  assert.equal(textOf(one(r.html, n => n.tagName === 'main')), 'Opening hours');
  assert.ok(classesOf(one(r.html, n => n.tagName === 'h1')).includes('entry-title'));
  assert.ok(classesOf(one(r.html, n => attrOf(n, 'data-cms') === 'page_body')).includes('entry-content'));
  // header, menu and footer stay, and their addresses lead to the same places from the new folder
  assert.match(r.html, /href="\.\.\/wp-content\/themes\/hill\/style\.css\?ver=6\.4"/);
  assert.match(r.html, /srcset="\.\.\/wp-content\/uploads\/logo\.png 1x, \.\.\/wp-content\/uploads\/logo@2x\.png 2x"/);
  assert.match(r.html, /url\(\.\.\/wp-content\/uploads\/flour\.jpg\)/);
  assert.match(r.html, /src="\.\.\/wp-includes\/js\/jquery\/jquery\.min\.js"/);
  assert.doesNotMatch(r.html, /\.\.\/\.\.\//);
  assert.deepEqual(findAll(one(r.html, n => n.tagName === 'nav'), n => n.tagName === 'a').map(a => attrOf(a, 'href')), ['../', '../about/', '../services/', '../blog/', '../contact/']);
  assert.equal(field(r.html, 'footer_find_us'), '12 Hill Street, open from seven.');
  // no link of the menu says "you are here", not even the section the old page was in
  assert.doesNotMatch(r.html, /aria-current|current-menu-item|current_page_item/);
  assert.match(r.html, /data-cms-menu="main"/);
  assert.match(r.html, /<a class="skip-link screen-reader-text" href="#content">/);
});

test('the head is the new page\'s: title, description, canonical and social tags, and nothing dated or tied to the old page', () => {
  const site = wordpress();
  const r = make(site, 'services/cakes/wedding/index.html', 'opening-hours/index.html', { description: 'When we are open' });
  assert.match(r.html, /<title>Opening hours – Hill Bakery<\/title>/);
  assert.match(r.html, /<meta name="description" content="When we are open">/);
  assert.match(r.html, /<link rel="canonical" href="https:\/\/hillbakery\.example\/opening-hours\/">/);
  assert.match(r.html, /<meta property="og:url" content="https:\/\/hillbakery\.example\/opening-hours\/">/);
  assert.match(r.html, /<meta property="og:title" content="Opening hours – Hill Bakery">/);
  assert.match(r.html, /<meta property="og:description" content="When we are open">/);
  assert.match(r.html, /<meta property="og:type" content="website">/);
  assert.doesNotMatch(r.html, /Wedding|og:image|modified_time|shortlink|oembed|ld\+json|page-id-31|parent-pageid|post-31/);
  // with no line about it, the description is the page's name and not the old page's words
  assert.match(make(site, 'about/index.html', 'x/index.html').html, /<meta name="description" content="Opening hours – Hill Bakery">/);
});

test('a site looked at under another address than its pages name: the new page names itself by its path', () => {
  const r = make(wordpress(), 'about/index.html', 'x/index.html', { origin: 'https://hill.preview.example' });
  assert.match(r.html, /<link rel="canonical" href="\/x\/">/);
  assert.doesNotMatch(r.html, /og:url|hillbakery\.example/);
});

test('no form, frame, or script of the old page comes along; the site\'s own scripts stay', () => {
  const r = make(wordpress(), 'services/cakes/wedding/index.html', 'opening-hours/index.html');
  assert.doesNotMatch(r.html, /<form|<iframe|fbq|contact-form|entry-footer|Posted in/);
  assert.match(r.html, /classList\.toggle\('open'\)/);
  assert.match(r.html, /assets\/kiln\.js/);
  // a Kiln form is never copied, not even one in the footer every page has
  const site = wordpress();
  for (const k of Object.keys(site)) site[k] = site[k].replace('<p data-cms="footer_find_us">', '<div data-kiln-form="f1"><form action="https://forms.example/f1"><input name="email"></form></div><p data-cms="footer_find_us">');
  assert.doesNotMatch(make(site, 'about/index.html', 'x/index.html').html, /data-kiln-form|<form/);
});

test('a post keeps the theme\'s place for the date; comments and the way to the next post do not come along', () => {
  const r = make(wordpress(), '2024/03/a-second-oven/index.html', 'blog/hot-buns/index.html', { kind: 'post', title: 'Hot buns', date: 'December 21, 2026' });
  assert.equal(field(r.html, 'post_title'), 'Hot buns');
  assert.equal(field(r.html, 'post_date'), 'December 21, 2026');
  assert.equal(field(r.html, 'post_body'), '<p><br></p>');
  assert.equal(textOf(one(r.html, n => n.tagName === 'main')), 'Hot buns December 21, 2026');
  assert.match(r.html, /og:type" content="article"/);
  assert.doesNotMatch(r.html, /comment|post-navigation|Ann|2024/);
  assert.match(r.html, /href="\.\.\/\.\.\/wp-content\/themes/);
});

test('a builder\'s page with everything in divs: header, menu, footer and the band every page has stay', () => {
  const site = squarespace();
  const r = make(site, 'studio/index.html', 'prices/index.html', { title: 'Prices', origin: 'https://fern.example' });
  const body = one(r.html, n => n.tagName === 'body');
  assert.equal(textOf(body), 'Fern Studio Work Studio Visit Prices Come and see the studio, any Friday. Ring the bell twice, we are at the back. Fern Studio, 4 Mill Lane');
  assert.match(r.html, /<h1 style="white-space:pre-wrap;" data-cms="page_title">Prices<\/h1>/);
  assert.match(field(r.html, 'page_body'), /<p class="sqsrte-large" style="white-space:pre-wrap;"><br><\/p>/);
  assert.ok(find(body, byClass('sqs-grid-12')), 'the builder\'s own columns are kept');
  assert.doesNotMatch(r.html, /header-nav-item--active|gtag|send_to|hero-|og:image/);
  assert.match(r.html, /site-bundle\.js/);
  assert.match(r.html, /itemprop="name" content="Prices — Fern Studio"/);
  assert.match(r.html, /<title>Prices — Fern Studio<\/title>/);
});

test('a page with no <main>, straight in the body: only what is between the menu and the footer is replaced', () => {
  const site = byHand();
  const r = make(site, 'boats.html', 'opening-hours.html');
  assert.equal(r.html, `<html>
<head>
<title>Opening hours</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<div class="topnav"><a href="index.html">Home</a> <a href="boats.html">Boats</a> <a href="prices.html">Prices</a></div>
<h1 data-cms="page_title">Opening hours</h1>
<div data-cms="page_body"><p><br></p></div>
<div class="footer"><p>Lakeside Boats, on the water since 1981</p></div>
<script src="assets/kiln-config.js"></script>
<script src="assets/kiln.js" defer></script>
</body>
</html>
`);
  const deep = make(site, 'boats.html', 'blog/first.html', { kind: 'post', date: 'May 1, 2026' });
  assert.match(deep.html, /<a href="\.\.\/boats\.html">Boats<\/a>/);
  assert.match(deep.html, /<h1 data-cms="post_title">Opening hours<\/h1><p data-cms="post_date">May 1, 2026<\/p>/);
});

test('one uploaded page: its menu leads back to the parts it had, and a script about a part that went does not come along', () => {
  const site = onePage();
  const r = make(site, 'index.html', 'opening-hours.html', { origin: 'https://mara.example' });
  const nav = one(r.html, n => n.tagName === 'nav');
  assert.deepEqual(findAll(nav, n => n.tagName === 'a').map(a => attrOf(a, 'href')), ['/#about', '/#lessons', '/#contact']);
  assert.equal(textOf(one(r.html, n => n.tagName === 'body')), 'Mara Okafor About Lessons Contact Opening hours Mara Okafor');
  // the title where the page had its own, the text in one of its sections and not in the band at the top
  assert.ok(classesOf(one(r.html, n => n.tagName === 'h1').parentNode).includes('hero'));
  assert.ok(classesOf(one(r.html, n => attrOf(n, 'data-cms') === 'page_body')).includes('wrap'));
  assert.match(r.html, /gtag\('config','G-1'\)/, 'the site\'s own counter is the site\'s');
  assert.doesNotMatch(r.html, /getElementById\('contact'\)|<form|nineteen/);
  assert.match(r.html, /js\/menu\.js/);
  assert.match(r.html, /rel="canonical" href="https:\/\/mara\.example\/opening-hours\.html"/);
});

test('a title with other letters and signs is written as it was typed, and safely', () => {
  const r = make(wordpress(), 'about/index.html', 'page-x1/index.html', { title: '営業時間 & <b>L\'été</b>' });
  assert.equal(field(r.html, 'page_title'), '営業時間 &amp; &lt;b&gt;L\'été&lt;/b&gt;');
  assert.match(r.html, /<title>営業時間 &amp; &lt;b&gt;L'été&lt;\/b&gt; – Hill Bakery<\/title>/);
  assert.equal(findAll(one(r.html, n => n.tagName === 'main'), n => n.tagName === 'b').length, 0);
});

test('a name the page uses already in its footer is not used twice', () => {
  const site = wordpress();
  for (const k of Object.keys(site)) site[k] = site[k].replace('footer_find_us', 'page_body');
  const r = make(site, 'about/index.html', 'x/index.html');
  assert.equal(r.keys.body, 'page_body_2');
  assert.equal(field(r.html, 'page_body_2'), '<p class="has-medium-font-size"><br></p>');
  assert.equal(field(r.html, 'page_body'), '12 Hill Street, open from seven.');
});

test('a page whose content was marked as one part: the mark round it goes, so nothing is a part inside a part', () => {
  const site = byHand();
  site['boats.html'] = site['boats.html'].replace('<h1>', '<div class="all" data-cms="boats_all"><h1>').replace('float.</p>', 'float.</p></div>');
  const r = make(site, 'boats.html', 'x.html');
  assert.doesNotMatch(r.html, /boats_all/);
  assert.match(r.html, /<div class="all">/);
  assert.ok(field(r.html, 'page_title') && field(r.html, 'page_body'));
});

test('a page with no content of its own to speak of gives nothing, not a guess', () => {
  assert.equal(pageFrom({ source: '<html><body><nav><a href="/">Home</a></nav></body></html>', from: 'a.html', to: 'b.html', href: '/b.html', title: 'B' }), null);
  assert.equal(pageFrom({ source: '', from: 'a.html', to: 'b.html', href: '/b.html', title: 'B' }), null);
});

test('a page of words suits better than a contact form or a list of posts', () => {
  const s = wordpress();
  const of = (p) => suits(s[p], rest(s, p));
  assert.ok(of('about/index.html') > of('contact/index.html'));
  assert.ok(of('about/index.html') > of('blog/index.html'));
});

test('addresses: from one folder to another, and those that are not ours to change', () => {
  assert.equal(relocate('../a/x.css', 'one/two/index.html', 'index.html'), 'one/a/x.css');
  assert.equal(relocate('x.css?v=1#k', 'a.html', 'blog/b/index.html'), '../../x.css?v=1#k');
  assert.equal(relocate('../', 'about/index.html', 'blog/x/index.html'), '../../');
  assert.equal(relocate('./', 'about/index.html', 'x.html'), 'about/');
  assert.equal(relocate('../../../up.css', 'about/index.html', 'x.html'), '../../../up.css', 'above the site: left as it is');
  for (const u of ['/a.css', 'https://x.example/a', '//x.example/a', '#top', 'mailto:a@b.c', 'data:image/png;base64,AA', '', '?q=1', '{{href}}']) assert.equal(relocate(u, 'a/b.html', 'c.html'), u);
  assert.equal(relativeTo('a/b.html', 'a/'), './');
  assert.equal(inSrcset('a.jpg 1x, https://p.example/w_10,h_5/b.jpg 480w,c.jpg 2x', u => (u.startsWith('http') ? u : '../' + u)), '../a.jpg 1x, https://p.example/w_10,h_5/b.jpg 480w,../c.jpg 2x');
});

test('the site\'s name in a title is the piece other pages\' titles have too', () => {
  assert.deepEqual(readTitle('About – Hill', ['Home – Hill']), { own: 'About', site: 'Hill', join: ' – ', end: true });
  assert.deepEqual(readTitle('Hill | About', ['Hill | Home']), { own: 'About', site: 'Hill', join: ' | ', end: false });
  assert.equal(readTitle('Bread - and butter', ['Home']).site, '');
  void LONG;
});

test('another page that happens to say the same does not make those words the site\'s', () => {
  const site = byHand();
  site['prices.html'] = site['boats.html'].replace('Our boats', 'Prices');
  for (const from of ['boats.html', 'prices.html']) assert.doesNotMatch(make(site, from, 'x.html').html, /rowing boats|All of them float/);
});

// ─── A page whose heading stands outside <main>, or in one of several sections ───

const TOP = '<header class="top"><a class="logo" href="/">Acme</a><nav data-cms-menu="nav"><a href="/">Home</a><a href="/about.html">About</a><a href="/team.html">Team</a><a href="/news.html">News</a></nav></header>';
const FOOT = '<footer><p>Acme, 1 Road</p></footer>';
const LOADS = '<script>menuToggle()</script><script src="/assets/kiln.js" defer></script>';
const page = (t, body) => `<!doctype html><html><head><title>${t} | Acme</title></head><body>${body}</body></html>`;
const told = (t) => `OLDTEXT ${t} and a good many more words, so that this is the running text of this page, told at some length.`;
const SHAPES = {
  'a banner with the heading and a photo, then <main>': (t) => page(t, `${TOP}<section class="hero"><h1>OLDHEAD ${t}</h1><img src="/img/OLDPIC-${t}.jpg"><p>OLDLEAD ${t}</p></section><main><p>${told(t)}</p></main>${FOOT}${LOADS}`),
  'the same, all in one wrapper': (t) => page(t, `<div id="page">${TOP}<div class="page-title"><h1>OLDHEAD ${t}</h1></div><main><div class="wrap"><p>${told(t)}</p></div></main><div class="cta"><p>OLDAFTER ${t}</p></div>${FOOT}${LOADS}</div>`),
  'the banner beside a wrapper with the header in it': (t) => page(t, `<div class="banner"><h1>OLDHEAD ${t}</h1><img src="/img/OLDPIC-${t}.jpg"></div><div id="wrap">${TOP}<div class="text"><p>${told(t)}</p></div>${FOOT}${LOADS}</div>`),
  'plain sections, one subheading the same on every page': (t) => page(t, `${TOP}<section><h1>OLDHEAD ${t}</h1><p>OLDLEAD ${t}</p></section><section><h2>OLDSUB</h2><p>${told(t)}</p></section><section><img src="/img/OLDPIC-${t}.jpg"></section>${FOOT}${LOADS}`),
};
const several = (f) => ({ source: f('About'), others: ['Home', 'Team', 'Prices'].map(f), from: 'about.html', fromHref: '/about.html' });
const alone = (f) => ({ source: f('Home'), others: [], from: 'index.html', fromHref: '/' });
const newOne = (from) => pageFrom({ ...from, to: 'new.html', href: '/new.html', title: 'Opening hours' });

for (const [shape, f] of Object.entries(SHAPES)) {
  test(`the old heading, picture and words go, and the site's parts stay: ${shape}`, () => {
    for (const from of [several(f), alone(f)]) {
      const html = newOne(from).html;
      assert.deepEqual([...new Set(html.match(/OLD[A-Z]+/g) || [])], [], html);
      assert.equal(findAll(doc(html), n => /^h[1-6]$/.test(n.tagName)).length, 1, 'one heading');
      const [top, head] = ['Acme Home About Team News', 'Opening hours'];
      assert.equal(textOf(one(html, n => n.tagName === 'body')), `${(shape.startsWith('the banner beside') ? [head, top] : [top, head]).join(' ')} Acme, 1 Road`, html);
      assert.match(html, /menuToggle\(\)[\s\S]*assets\/kiln\.js/);
      assert.equal(field(html, 'page_title'), 'Opening hours');
    }
  });
}

test('a <header> with both the menu and the page\'s own heading: the menu and the site\'s name stay, the heading is the new one', () => {
  const f = (t) => page(t, `<header class="masthead"><div class="bar"><a class="logo" href="/">Acme</a><nav data-cms-menu="nav"><a href="/">Home</a><a href="/about.html">About</a></nav></div><div class="intro"><h1>OLDHEAD ${t}</h1><img src="/img/OLDPIC-${t}.jpg"></div></header><main><p>${told(t)}</p></main>${FOOT}${LOADS}`);
  const html = newOne(several(f)).html;
  assert.doesNotMatch(html, /OLD/);
  assert.equal(textOf(one(html, n => n.tagName === 'body')), `Acme Home About Opening hours Acme, 1 Road`);
  assert.equal(findAll(doc(html), n => n.tagName === 'h1').length, 1);
});

test('with other pages to go by, a part beside <main> that is the old page\'s own goes too', () => {
  const f = (t) => page(t, `${TOP}<div class="strip"><img src="/img/OLDPIC-${t}.jpg"></div><main><h1>OLDHEAD ${t}</h1><p>${told(t)}</p></main><div class="cta"><p>OLDAFTER ${t}</p></div><div class="ring"><p>Ring us any day, we like to hear from you.</p></div><aside><p>OLDASIDE ${t}</p></aside><aside class="b"><div><p>Open from seven, closed on Mondays.</p></div><p>OLDNOTE ${t}</p></aside>${FOOT}${LOADS}`);
  const html = newOne(several(f)).html;
  assert.doesNotMatch(html, /OLD/);
  assert.match(html, /Ring us any day[\s\S]*Open from seven/, 'what every page has stays');
  // one page alone says nothing about which of its parts are the site's: a strip we cannot tell apart is left
  assert.match(newOne(alone(f)).html, /Ring us any day/);
});

test('the site\'s own name as a heading above <main> is not the page\'s heading', () => {
  for (const name of ['<div class="site-title"><h1>Acme</h1></div>', '<div><h1><a href="/">Acme</a></h1></div>', '<header><h1>Acme</h1><nav><a href="/">Home</a><a href="/b.html">B</a></nav></header>']) {
    const f = (t) => page(t, `${name}<main><h2>OLDHEAD ${t}</h2><p>${told(t)}</p></main>${FOOT}${LOADS}`);
    for (const from of [several(f), alone(f)]) {
      const html = newOne(from).html;
      assert.match(html, /<h1>(?:<a href="\/">)?Acme/, name);
      assert.doesNotMatch(html, /OLD/);
      assert.equal(textOf(one(html, n => n.tagName === 'main')), 'Opening hours');
    }
  }
});

test('the title: "Home" is not the site\'s name, wherever it stands', () => {
  const f = (title) => `<!doctype html><html><head><title>${title}</title></head><body>${TOP}<main><h1>Hello</h1><p>${told('x')}</p></main>${FOOT}</body></html>`;
  const from = (title, others = []) => /<title>(.*?)<\/title>/.exec(pageFrom({ source: f(title), others, from: 'index.html', fromHref: '/', to: 'new.html', href: '/new.html', title: 'Brand new' }).html)[1];
  assert.equal(from('Home | Acme'), 'Brand new | Acme');
  assert.equal(from('Acme | Home'), 'Acme | Brand new');
  assert.equal(from('Homepage – Acme'), 'Brand new – Acme');
  assert.equal(from('Accueil - Acme'), 'Brand new - Acme');
  assert.equal(from('Home'), 'Brand new');
  assert.equal(from('Acme | Fine bread'), 'Brand new | Acme');
  // the piece that is written in the page's header is the name, not the line about it
  assert.equal(from('Fine bread | Acme'), 'Brand new | Acme');
  assert.equal(from('Home | Acme', [f('Home | Bakers').replace('Hello', 'Other')]), 'Brand new | Acme');
});

test('a menu that is marked on other pages and not on the one it is made from takes the mark', () => {
  const f = (t, mark) => page(t, `${mark ? TOP : TOP.replace(' data-cms-menu="nav"', '')}<main><h1>${t}</h1><p>${told(t)}</p></main>${FOOT}`);
  const marked = markMenu(f('New', false), 'nav', [f('Home', false), f('Team', true)]);
  assert.equal(marked, f('New', true));
  assert.equal(markMenu(f('New', true), 'nav', [f('Team', true)]), f('New', true), 'it has it');
  assert.equal(markMenu(f('New', false).replace('News', 'Shop'), 'nav', [f('Team', true)]), f('New', false).replace('News', 'Shop'), 'another menu is left alone');
});

test('a new page holds none of our words: a visitor gets the heading, and the editor alone shows where to write', () => {
  for (const [site, from] of [[wordpress(), 'about/index.html'], [byHand(), 'boats.html'], [onePage(), 'index.html'], [squarespace(), 'studio/index.html']]) {
    assert.ok(!make(site, from, 'x/index.html').html.includes(WRITE_HERE), from);
  }
  // the editor's own function, run on a part as the page has it and as it is typed in
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const markBlank = new Function(`${main.slice(main.indexOf('function markBlank(')).split('\n}\n')[0]}\n}\nreturn markBlank;`)();
  const node = (tagName, words = '', children = []) => ({ tagName, textContent: words, children });
  const blank = (el) => { const on = new Set(); el.classList = { toggle: (c, v) => (v ? on.add(c) : on.delete(c)) }; markBlank(el); return on.has('kiln-blank'); };
  assert.equal(blank(node('DIV', '\n', [node('P', '', [node('BR')])])), true, 'the text of a new page');
  assert.equal(blank(node('DIV', 'E', [node('P', 'E')])), false, 'from the first letter on');
  assert.equal(blank(node('DIV', '', [node('P', '', [node('IMG')])])), false, 'a picture is something');
  assert.equal(blank(node('DIV', '', [node('P'), node('P')])), false);
  assert.equal(blank(node('H1')), false, 'a part that is one line keeps its own look');
});

test('the text of a new page is in the style most of the old page\'s words are in, not in that of the first small line', () => {
  const words = (t) => `${told(t)} ${told(t)}`;
  const from = (main, more = {}) => field(pageFrom({ source: page('Rules', `${TOP}<main>${main}</main>${FOOT}`), from: 'rules.html', fromHref: '/rules.html', to: 'new.html', href: '/new.html', title: 'Brand new', ...more }).html, 'page_body');
  const head = '<p class="tx-1">Legal</p><h1>Rules</h1><p class="tx-2">Last updated in July</p>';
  assert.equal(from(`${head}<h2>One</h2><p class="copy">${words('a')}</p><h2>Two</h2><p class="copy" style="margin-top:18px">${told('b')}</p><p class="lead">${told('c')}</p>`), '<p class="copy"><br></p>');
  assert.equal(from(`${head}<h2>One</h2><p>${words('a')}</p><p class="lead">${told('c')}</p>`), '<p><br></p>', 'text with no class of its own');
  // a page of lists: no paragraph of it is running text, and a plain one has the site's own look
  assert.equal(from(`${head}<ul><li>${words('a')}</li><li>${words('b')}</li></ul>`), '<p><br></p>');
  // never a label, a caption, a button or a line in capitals, however long
  for (const not of [`<p class="hero__eyebrow">${words('a')}</p>`, `<p class="wp-caption-text">${words('a')}</p>`, `<p class="big"><a href="/book">${words('a')}</a></p>`, `<p class="big">${words('a').toUpperCase()}</p>`, `<p style="text-transform: uppercase">${words('a')}</p>`]) {
    assert.equal(from(`<h1>Rules</h1>${not}<p class="copy">${told('b')}</p>`), '<p class="copy"><br></p>', not.slice(0, 40));
    assert.equal(from(`<h1>Rules</h1>${not}`), '<p><br></p>', not.slice(0, 40));
  }
  // the site's stylesheet, asked in the browser
  const asked = [];
  assert.equal(from(`<h1>Rules</h1><p class="shout">${words('a')}</p><p class="copy">${told('b')}</p>`, { notForText: (classes) => { asked.push(classes.join(' ')); return classes.includes('shout'); } }), '<p class="copy"><br></p>');
  assert.deepEqual(asked, ['shout', 'copy']);
});
