import { test } from 'node:test';
import assert from 'node:assert';
import { autotag, onlyAddsMarks } from '../src/autotag.js';
import { factOf } from '../src/plain-words.js';
import { applyEdits, readValues } from '../src/engine.js';

const PAGE = `<!DOCTYPE html>
<html><head><title>T</title></head><body>
<header>
  <nav class="links"><a href="/">Home</a><a href="/a">A</a><a href="/b">B</a></nav>
</header>
<main>
  <section class="hero" id="hero">
    <h1>Welcome to the Bakery</h1>
    <p>Fresh bread every morning since 1982.</p>
    <img src="/img/hero.jpg" alt="bread">
  </section>
  <section class="cards">
    <div class="card"><h3>Sourdough</h3><p>Tangy and slow.</p><img src="/i/1.jpg"></div>
    <div class="card"><h3>Rye</h3><p>Dense and dark.</p><img src="/i/2.jpg"></div>
    <div class="card"><h3>Baguette</h3><p>Crisp crust.</p><img src="/i/3.jpg"></div>
  </section>
</main>
<footer><p>Call us: 555-0100</p></footer>
</body></html>`;

test('autotag: fields, image, repeat, menu, footer', () => {
  const { html, counts } = autotag(PAGE);
  assert.ok(counts.menu === 1 && /nav class="links" data-cms-menu="main"/.test(html));
  assert.ok(/<h1 data-cms="hero_welcome_to_the"/.test(html));
  assert.ok(/<p data-cms="hero_fresh_bread_every"/.test(html));
  assert.ok(/data-cms="hero_img" data-cms-attr="src"/.test(html));
  assert.equal(counts.repeats, 1);
  assert.ok(/<section class="cards" data-cms-repeat="cards_items">/.test(html));
  // shared keys across all three cards
  assert.equal((html.match(/data-cms="cards_items_title"/g) || []).length, 3);
  assert.equal((html.match(/data-cms="cards_items_body"/g) || []).length, 3);
  assert.equal((html.match(/data-cms="cards_items_img" data-cms-attr="src"/g) || []).length, 3);
  assert.ok(/footer_call_us/.test(html));
  // formatting preserved
  assert.ok(html.includes('<!DOCTYPE html>'));
});

test('autotag: idempotent — running twice adds nothing', () => {
  const once = autotag(PAGE).html;
  const twice = autotag(once);
  assert.equal(twice.html, once);
  assert.deepEqual(twice.counts, { fields: 0, images: 0, repeats: 0, menu: 0 });
});

test('autotag: leaves existing annotations + their subtrees alone', () => {
  const raw = '<html><body><main><section class="x"><p data-cms="mine">Keep me</p><p>Tag me please</p></section></main></body></html>';
  const { html } = autotag(raw);
  assert.equal((html.match(/data-cms="mine"/g) || []).length, 1);
  assert.ok(/<p data-cms="x_tag_me_please">Tag me please/.test(html));
});

test('autotag: no repeat on tables or menus; nothing inside nav tagged', () => {
  const raw = `<html><body><main>
    <table><tbody><tr><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>
    <nav><a href="/">x</a><a href="/">y</a><a href="/">z</a><p>Nav text</p></nav>
  </main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.ok(!/tbody[^>]*data-cms-repeat|tr[^>]*data-cms-repeat/.test(html), 'no table repeats');
  assert.ok(!/<p[^>]*data-cms[^>]*>Nav text/.test(html), 'nothing tagged inside nav');
});

test('autotag: annotation-only — stripping annotations recovers the original byte-for-byte', () => {
  const raw = `<html><body><main><section class="hero">
  <h1>Hi there</h1>
  <p>Body text here.</p>
</section></main></body></html>`;
  const { html } = autotag(raw);
  const stripped = html.replace(/ data-cms(-repeat|-menu|-attr|-plain)?(="[^"]*")?/g, '');
  assert.equal(stripped, raw);
});

test('autotag: utility class names are skipped for key prefixes', () => {
  const raw = '<html><body><main><section class="reveal wrap intro-block"><p>Some intro text.</p></section></main></body></html>';
  const { html } = autotag(raw);
  assert.ok(/data-cms="intro_block_some_intro_text"/.test(html), html);
});

// ── A part that is already marked keeps its inside and its outside ──

const strip = (html) => html.replace(/ data-cms(-repeat|-menu|-attr|-plain)?(="[^"]*")?/g, '');

test('autotag: nothing inside a part that is already marked is marked', () => {
  const raw = `<html><body><main><section class="story">
    <div data-cms="story_body">
      <p>In 2019 it started with one crock.</p>
      <p>Six years later we still brine the same way.</p>
      <img src="/crock.jpg" alt="">
    </div>
    <p>A paragraph outside it.</p>
  </section></main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.deepEqual(counts, { fields: 1, images: 0, repeats: 0, menu: 0 });
  assert.match(html, /<p data-cms="story_a_paragraph_outside">A paragraph outside it\./);
  assert.match(html, /<div data-cms="story_body">\s*<p>In 2019/, 'the marked block is as it was, inside too');
});

test('autotag: nothing that holds a marked part is marked', () => {
  const raw = `<html><body><main><section class="posts">
    <h3 class="title"><a data-cms="teaser_1_link" href="/a">The Monday Brine</a></h3>
    <p class="center"><a class="btn" data-cms="journal_cta" href="/blog">Read the journal</a></p>
    <blockquote><span data-cms="quote_text">Best pickle in the state.</span> said nobody yet.</blockquote>
    <figure><img data-cms="pic" data-cms-attr="src" src="/a.jpg"><figcaption>A caption with <b data-cms="cap_bold">a marked word</b></figcaption></figure>
    <h3>A heading with no mark in it</h3>
  </section></main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.deepEqual(counts, { fields: 1, images: 0, repeats: 0, menu: 0 });
  assert.match(html, /<h3 data-cms="posts_a_heading_with">A heading with no mark in it/);
  assert.match(html, /<h3 class="title"><a data-cms="teaser_1_link"/, 'the heading around a marked link is left alone');
  assert.match(html, /<p class="center"><a class="btn" data-cms="journal_cta"/);
  assert.match(html, /<blockquote><span data-cms="quote_text">/);
  assert.match(html, /<figcaption>A caption with/);
});

test('autotag: a group with a mark anywhere inside is not turned into a list', () => {
  const card = (n, mark) => `<div class="card"><h3${mark ? ` data-cms="card_${n}_title"` : ''}>Card ${n}</h3><p>Words for card ${n}.</p></div>`;
  const raw = `<html><body><main><section class="cards">${card(1, true)}${card(2, false)}${card(3, false)}</section></main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.equal(counts.repeats, 0);
  assert.doesNotMatch(html, /data-cms-repeat/);
  assert.match(html, /<h3 data-cms="card_1_title">Card 1</, 'the mark someone made is as it was');
  // What is not marked in those cards is still found, each as its own part.
  assert.match(html, /<p data-cms="card_words_for_card">Words for card 1\./);
  assert.match(html, /<h3 data-cms="card_card_2">Card 2</);
  assert.equal(counts.fields, 5);
  assert.equal(strip(html), strip(raw));
});

test('autotag: a row of short labels with nothing to mark inside them is not made a list', () => {
  const raw = `<html><body><main><section class="hero">
    <div class="pill-row"><span class="pill">No high-fructose anything</span><span class="pill">Fermented, not faked</span><span class="pill">Annoyingly good crunch</span></div>
    <ul class="plain"><li>One</li><li>Two</li><li>Three</li></ul>
    <ul class="rich"><li><p>One with a paragraph</p></li><li><p>Two with a paragraph</p></li><li><p>Three with a paragraph</p></li></ul>
  </section></main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.equal(counts.repeats, 1, 'only the list whose blocks hold something that can be reworded');
  assert.match(html, /<ul class="rich" data-cms-repeat="hero_items">/);
  assert.doesNotMatch(html, /pill-row" data-cms-repeat|class="plain" data-cms-repeat/);
});

test('autotag: a menu that is already marked, wherever it is, is left alone inside', () => {
  const raw = `<html><body><main><div class="side" data-cms-menu="side"><p>Menu words</p><a href="/">a</a></div><p>Outside words here.</p></main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.deepEqual(counts, { fields: 1, images: 0, repeats: 0, menu: 0 });
  assert.match(html, /<p>Menu words<\/p>/);
});

test('autotag: a footer inside <main> is passed over once, and no element is ever marked twice', () => {
  const raw = `<html><body><main><section class="a"><p>Some words here.</p></section>
    <footer><blockquote><p>Words in the footer.</p></blockquote><h4>Say hello</h4></footer></main></body></html>`;
  const { html, counts } = autotag(raw);
  assert.equal(counts.fields, 3);
  assert.doesNotMatch(html, /data-cms="[^"]*"\s+data-cms="/, 'one mark each');
  assert.doesNotMatch(html, /<blockquote data-cms/, 'the quote holds the paragraph that was marked');
  assert.equal(autotag(html).html, html, 'and a second run adds nothing');
});

test('autotag: with a footer outside <main>, parts already marked in it keep their inside and outside', () => {
  const raw = `<html><body><main><p>Some words here.</p></main>
    <footer><div data-cms="foot_block"><p>Inside a marked block.</p></div><p><a data-cms="foot_link" href="/x">A marked link</a></p>
    <ul data-cms-repeat="foot_links"><li><p>In a list already</p></li></ul><h4>Say hello</h4></footer></body></html>`;
  const { html, counts } = autotag(raw);
  assert.equal(counts.fields, 2, 'the paragraph in <main> and the footer heading');
  assert.match(html, /<h4 data-cms="footer_say_hello">/);
  assert.match(html, /<div data-cms="foot_block"><p>Inside a marked block\.<\/p>/);
  assert.match(html, /<p><a data-cms="foot_link"/);
  assert.match(html, /<li><p>In a list already<\/p><\/li>/);
});

// ─── names never come from styling classes ──────────────────────────────────

test('isStylingName: utility classes of styling frameworks are told from names', async () => {
  const { isStylingName } = await import('../src/autotag.js');
  const styling = ['mx-auto', 'gap-10', 'mt-6', 'p-4', 'px-6', 'flex', 'grid', 'hidden', 'relative', 'container', 'text-lg', 'text-center',
    'md:grid-cols-3', 'hover:bg-white', 'w-1/2', 'p-[3px]', '-mt-2', '!mt-0', 'bg-white', 'bg-gray-100', 'max-w-3xl', 'min-h-screen',
    'items-center', 'justify-between', 'font-bold', 'rounded-xl', 'shadow-md', 'border-b', 'hairline-t', 'grid-cols-3', 'flex-col',
    'col-md-6', 'row-span-2', 'space-y-4', 'z-10', 'top-0', 'order-2', 'list-none', 'self-center', 'float-right', 'sr-only',
    'd-flex', 'btn-sm', 'w-full', 'leading-6', 'tracking-wide', 'opacity-50', 'duration-300', 'from-blue-500', 'col-6', 'section-2', 'root', 'app'];
  for (const c of styling) assert.equal(isStylingName(c), true, `${c} is styling`);
  const names = ['hero', 'card', 'footer', 'intro-block', 'card-1', 'teaser-1', 'cards', 'story', 'foot', 'journal', 'posts', 'quote',
    'about-us', 'site-header', 'main-nav', 'pricing', 'tonight', 'top-bar', 'order-form', 'from-the-blog', 'place-list', 'self-care',
    'content-area', 'list-events', 'hero_banner', 'Team', 'contact', 'x'];
  for (const c of names) assert.equal(isStylingName(c), false, `${c} is a name`);
});

test('autotag: on a page styled with utility classes, names come from the ids and classes that mean something', () => {
  const html = `<!doctype html><html><body><div id="root">
<section id="tonight" class="mx-auto max-w-3xl px-6">
  <div class="flex gap-10 hairline-t"><p class="mt-6 text-lg">Thursday, November 12</p><img src="/a.jpg" alt=""></div>
</section>
<section class="mx-auto py-20 pricing md:grid-cols-3"><div class="mt-6"><h2 class="text-2xl font-bold">What it costs</h2></div></section>
<div class="mx-auto mt-6"><div class="gap-10 flex"><p>The shows you would have missed.</p></div></div>
</div></body></html>`;
  const out = autotag(html).html;
  assert.match(out, /data-cms="tonight_thursday_november_12"/);
  assert.match(out, /data-cms="tonight_img"/);
  assert.match(out, /data-cms="pricing_what_it_costs"/);
  assert.match(out, /data-cms="page_the_shows_you"/, 'nothing meaningful around it: the plain "page", never a styling class or the app\'s root element');
  assert.doesNotMatch(out, /data-cms="(mx_auto|gap_10|mt_6|hairline_t|flex|root|text|py_20|md)/);
});

// ── Buttons, forms, lists in the main text, the header's pictures ────────────

test('autotag: a link or button that is plainly a button has its words marked, on the link itself', () => {
  const page = `<!DOCTYPE html><html><body><main>
<section class="hero">
  <h1>Spring sale</h1>
  <div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/shop">Shop Now</a></div>
  <a class="elementor-button elementor-size-sm" href="#"><span class="elementor-button-content-wrapper"><span class="elementor-button-text">Find More</span></span></a>
  <a href="/join" role="button">Join us</a>
  <button class="btn btn-primary" type="button">Call now</button>
  <a class="btn" href="/cart"><svg viewBox="0 0 1 1"><path d="M0 0"/></svg> Cart</a>
  <button class="btn" aria-expanded="false">More</button>
  <a href="/plain">An ordinary link</a>
  <p>Read the <a class="btn" href="/story">whole story</a> here.</p>
</section>
</main></body></html>`;
  const { html, counts } = autotag(page);
  // The mark is on the link, so the editor offers its address beside its words.
  assert.ok(/<a class="wp-block-button__link wp-element-button" href="\/shop" data-cms="\w*shop_now_button">Shop Now<\/a>/.test(html), html);
  assert.ok(html.includes('<a class="elementor-button elementor-size-sm" href="#" data-cms="hero_find_more_button"><span class="elementor-button-content-wrapper"><span class="elementor-button-text">Find More</span></span></a>'), html);
  assert.ok(html.includes('<a href="/join" role="button" data-cms="hero_join_us_button">Join us</a>'));
  assert.ok(html.includes('<button class="btn btn-primary" type="button" data-cms="hero_call_now_button">Call now</button>'));
  // Not marked: a button with an icon drawn in it, one that opens something, an ordinary link.
  assert.ok(html.includes('<a class="btn" href="/cart"><svg'));
  assert.ok(html.includes('<button class="btn" aria-expanded="false">More</button>'));
  assert.ok(html.includes('<a href="/plain">An ordinary link</a>'));
  // A button inside a paragraph stays part of the paragraph, as before.
  assert.ok(/<p data-cms="hero_read_the_whole">Read the <a class="btn" href="\/story">whole story<\/a> here\.<\/p>/.test(html), html);
  assert.deepEqual(counts, { fields: 6, images: 0, repeats: 0, menu: 0 });
  assert.equal(autotag(html).html, html);
});

test('autotag: nothing inside a form a visitor fills in is marked', () => {
  const page = `<!DOCTYPE html><html><body><main><article class="jeans">
<h1>Blue denim jeans</h1>
<div id="respond"><span id="reply-title">Be the first to review</span>
<form class="comment-form" action="/comment">
  <h3>Your review</h3>
  <p class="comment-notes">Your email address will not be published.</p>
  <p class="comment-form-author"><label for="author">Name</label><input id="author" placeholder="Your name"></p>
  <ul><li>Be kind to others</li><li>Stay on the subject</li></ul>
  <img src="/captcha.png" alt="">
  <p class="form-submit"><button class="btn" type="submit">Submit</button> <a class="button" href="/jeans">Cancel</a></p>
</form></div>
<p>Soft cotton, cut to last.</p>
</article></main>
<footer><form class="newsletter"><p>Get our letter every month</p><input type="email"></form><p>Call us: 555-0100</p></footer>
</body></html>`;
  const { html, counts } = autotag(page);
  const forms = html.match(/<form[\s\S]*?<\/form>/g);
  assert.equal(forms.length, 2);
  for (const form of forms) assert.ok(!form.includes('data-cms'), form);
  assert.ok(html.includes('<h1 data-cms="jeans_blue_denim_jeans">'), html);
  assert.ok(html.includes('<p data-cms="jeans_soft_cotton_cut">'), html);
  assert.ok(html.includes('<p data-cms="footer_call_us_555">'), html);
  assert.deepEqual(counts, { fields: 3, images: 0, repeats: 0, menu: 0 });
});

test('autotag: a form wrapped round a whole page is read as the page', () => {
  const page = `<!DOCTYPE html><html><body><form id="form1" method="post">
<header><nav><a href="/">Home</a><a href="/a">About</a><a href="/b">Blog</a></nav></header>
<section class="hero"><h1>Welcome to the bakery</h1><p>Fresh bread every morning.</p></section>
</form></body></html>`;
  const { html, counts } = autotag(page);
  assert.ok(html.includes('<h1 data-cms="hero_welcome_to_the">'), html);
  assert.ok(html.includes('<p data-cms="hero_fresh_bread_every">'), html);
  assert.deepEqual(counts, { fields: 2, images: 0, repeats: 0, menu: 1 });
});

test('autotag: a list in the main text is marked as one part; menus, link lists and lists beside the text are not', () => {
  const page = `<!DOCTYPE html><html><body>
<header><nav><ul><li><a href="/">Home</a></li><li><a href="/a">About</a></li><li><a href="/b">Blog</a></li></ul></nav></header>
<main><article class="recipe">
<h1>How we bake</h1>
<ul><li>Mix the <strong>flour</strong> and water</li><li>Rest the dough<ul><li>overnight, covered</li></ul></li><li>Bake at <a href="/heat">high heat</a></li></ul>
<ol class="steps"><li>Shape</li><li>Score</li></ol>
<ul class="share"><li><a href="/x">Share</a></li><li><a href="/y">Print</a></li></ul>
<ul class="gallery"><li><img src="/1.jpg" alt=""></li><li><img src="/2.jpg" alt=""></li></ul>
</article>
<aside><ul><li>Open daily from seven</li><li>Closed on holidays</li></ul></aside>
</main>
<footer><ul><li><a href="/p">Privacy</a></li><li>Made in Atlanta</li><li>Since 1982</li></ul><p>Call us</p></footer>
</body></html>`;
  const { html, counts } = autotag(page);
  assert.ok(html.includes('<ul data-cms="recipe_mix_the_flour_list"><li>Mix the'), html);
  assert.ok(html.includes('<ol class="steps" data-cms="recipe_shape_score_list"><li>Shape</li>'), html);
  // One part for the whole list: no line, and no list inside a line, has a mark of its own.
  assert.ok(!/<li[^>]*data-cms/.test(html));
  assert.ok(html.includes('<li>Rest the dough<ul><li>overnight, covered</li></ul></li>'));
  // Today's handling is kept for a list of links, a list of pictures, a sidebar, the footer and the menu.
  assert.ok(html.includes('<ul class="share"><li><a href="/x">Share</a>'));
  assert.ok(/<ul class="gallery"><li><img src="\/1.jpg" alt="" data-cms="\w+" data-cms-attr="src"><\/li>/.test(html), html);
  assert.ok(html.includes('<aside><ul><li>Open daily from seven</li>'));
  assert.ok(html.includes('<footer><ul><li><a href="/p">Privacy</a>'));
  assert.ok(html.includes('<nav data-cms-menu="main"><ul><li><a href="/">Home</a>'));
  assert.deepEqual(counts, { fields: 4, images: 2, repeats: 0, menu: 1 });
  assert.equal(autotag(html).html, html);
});

test('autotag: the logo and a picture in the site header are marked like other pictures', () => {
  const page = `<!DOCTYPE html><html><body>
<header class="site-header">
  <a class="custom-logo-link" href="/"><img class="custom-logo" src="/logo.png" alt="Bakery"></a>
  <div class="banner"><img src="/banner.jpg" alt=""></div>
  <p class="tagline">Bread since 1982</p>
  <nav><a href="/"><img src="/home.png" alt=""></a><a href="/a">About</a><a href="/b">Blog</a></nav>
</header>
<main><h1>Welcome home</h1><p>Fresh bread every morning.</p></main>
</body></html>`;
  const { html, counts } = autotag(page);
  assert.ok(html.includes('<img class="custom-logo" src="/logo.png" alt="Bakery" data-cms="logo_img" data-cms-attr="src">'), html);
  assert.ok(/<img src="\/banner.jpg" alt="" data-cms="\w+_img" data-cms-attr="src">/.test(html), html);
  // Nothing in the menu is marked, and the header's words keep the handling they had.
  assert.ok(html.includes('<img src="/home.png" alt="">'));
  assert.ok(html.includes('<p class="tagline">Bread since 1982</p>'));
  assert.deepEqual(counts, { fields: 2, images: 2, repeats: 0, menu: 1 });
  assert.equal(autotag(html).html, html);
});

test('autotag: buttons, lists, forms and header pictures on a page that is already marked are left as they are', () => {
  const page = `<!DOCTYPE html><html><body>
<header><a class="logo" href="/"><img src="/logo.png" alt="" data-cms="brand" data-cms-attr="src"></a></header>
<main><article>
<h1 data-cms="title">Hello there</h1>
<a class="btn" href="/go"><span data-cms="cta_words">Go now</span></a>
<a class="btn" href="/shop" data-cms="shop_cta">Shop</a>
<ul><li data-cms="line_one">First line here</li><li>Second line here</li></ul>
<ul data-cms="hand_list"><li>Kept as it is</li><li>And this one</li></ul>
<div data-cms="box"><a class="btn" href="/in">Inside a marked box</a><ul><li>Inside line one</li><li>Inside line two</li></ul></div>
</article></main>
</body></html>`;
  const { html, counts } = autotag(page);
  assert.equal(html, page);
  assert.deepEqual(counts, { fields: 0, images: 0, repeats: 0, menu: 0 });
});

// ── Words in plain elements: prices, hours, phone numbers, cells ─────────────

/** [name, words] of every marked part, in the order of the page. */
const marksOf = (html) => [...html.matchAll(/<(\w+)\b[^>]*? data-cms="([^"]*)"[^>]*>([\s\S]*?)<\/\1>/g)]
  .map(m => [m[2], m[3].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()]);
/** The pass on a page's <body>, checked for what must always hold: marks only, no part in a part, and nothing more the second time. */
function pass(body) {
  const page = `<!DOCTYPE html><html><head><title>T</title></head><body>${body}</body></html>`;
  const { html, counts } = autotag(page);
  assert.equal(onlyAddsMarks(page, html), true);
  assert.equal(autotag(html).html, html, 'a second run adds nothing');
  return { html, counts, marks: marksOf(html) };
}

test('factOf: a price, opening hours, a time, a phone number, a mail address and a street are told from other words', () => {
  const kinds = {
    price: ['$25', 'from $40', '£7.00', '12 €', '$8.99 | $9.99', '1.200 EUR'],
    hours: ['9:00 AM – 6:00 PM', 'Open 9am to 5pm', 'Mon-Fri 9-5', 'Sunday: Closed', '09:00 - 17:30'],
    time: ['7:00 PM', 'Doors 6 p.m.'],
    days: ['Mon – Wed', 'Saturday:'],
    phone: ['(704) 847-1223', '402-235-6062', '+44 20 7946 0958', '07884 035769', 'Call 404.555.0111'],
    email: ['hello@bigdill.test'],
    address: ['1102 Lincoln Way', 'Auburn, CA 95603', '33a West Street, Pentewan'],
  };
  for (const [kind, texts] of Object.entries(kinds)) for (const t of texts) assert.equal(factOf(t), kind, t);
  for (const t of ['Welcome home', 'Since 1982', '2019–2024', '1 / 5', '290+ reviews', 'Sunday roast', 'I am here', 'Order 12345678', 'Our 3 bakers']) assert.equal(factOf(t), null, t);
});

test('autotag: prices, hours and phone numbers in spans, boxes, terms and links are marked, named by the words beside them', () => {
  const { html, marks } = pass(`
<header><nav><a href="/">Home</a><a href="/a">Menu</a><a href="/b">Visit</a><a href="tel:4045550100">(404) 555-0100</a></nav>
  <a href="tel:4045550111">(404) 555-0111</a><span>Bread since 1982</span></header>
<main><section class="prices">
  <div class="row"><span>Beard Trim</span><span>$25</span></div>
  <dl><dt>Clipper Cut</dt><dd> $34 </dd><dt>Hot Towel Shave</dt><dd><b>from $45</b></dd></dl>
  <div>We are <strong>open late</strong> in summer<br>and early in winter.</div>
  <a href="/more">Read more</a> <a href="/more"><span>All prices</span></a>
</section></main>
<footer><ul class="hours"><li><b>Mon – Wed</b> <span>10:00 AM – 6:00 PM</span></li><li><b>Sunday</b> <span>Closed</span></li></ul>
  <address>12 Peach Street<br>Atlanta, GA 30303</address><a href="mailto:hi@shave.test">hi@shave.test</a><span>Made in Atlanta</span></footer>`);
  assert.deepEqual(marks.filter(m => m[0] !== 'main'), [
    ['header_phone', '(404) 555-0111'],
    ['prices_beard_trim', 'Beard Trim'], ['prices_beard_trim_price', '$25'],
    ['prices_clipper_cut', 'Clipper Cut'], ['prices_clipper_cut_price', '$34'],
    ['prices_hot_towel_shave', 'Hot Towel Shave'], ['prices_hot_towel_shave_price', 'from $45'],
    ['prices_we_are_open', 'We are open late in summerand early in winter.'],
    ['footer_mon_wed_days', 'Mon – Wed'], ['footer_mon_wed_hours', '10:00 AM – 6:00 PM'],
    ['footer_sunday_days', 'Sunday'], ['footer_sunday_hours', 'Closed'],
    ['footer_peach_street_atlanta_address', '12 Peach StreetAtlanta, GA 30303'],
    ['footer_email', 'hi@shave.test'],
  ]);
  // A phone link keeps its address, and the mark is on the link itself so both can be changed. The one in the menu is the menu's.
  assert.ok(html.includes('<a href="tel:4045550111" data-cms="header_phone">'), html);
  assert.ok(html.includes('<a href="tel:4045550100">(404) 555-0100</a></nav>'));
  assert.ok(html.includes('<a href="/more">Read more</a> <a href="/more"><span>All prices</span></a>'), 'an ordinary link goes on being one');
});

test('autotag: the cells of a table are marked, the table and its rows are not; a very large table is left alone', () => {
  const { html, marks, counts } = pass(`<main><section class="rates"><table>
<tr><th>Class</th><th>Price</th><th>Seats</th></tr>
<tr><td>Yoga</td><td><span style="color:red">$15</span></td><td>12</td></tr>
<tr><td>Pilates</td><td>$18</td><td><a href="tel:4045550111">Ask us</a></td></tr></table></section></main>`);
  assert.deepEqual(marks, [['rates_class', 'Class'], ['rates_price', 'Price'], ['rates_seats', 'Seats'],
    ['rates_yoga', 'Yoga'], ['rates_yoga_price', '$15'], ['rates_yoga_2', '12'],
    ['rates_pilates', 'Pilates'], ['rates_pilates_price', '$18'], ['rates_ask_us', 'Ask us']]);
  assert.equal(counts.repeats, 0);
  assert.match(html, /<a href="tel:4045550111" data-cms="rates_ask_us">/);
  const sheet = (rows) => `<main><h1>Our numbers</h1><table>${Array.from({ length: rows }, (_, i) => `<tr>${'<td>Word</td>'.repeat(3)}<td>$${i + 1}</td></tr>`).join('')}</table></main>`;
  assert.equal(pass(sheet(75)).counts.fields, 301, '300 cells and the heading');
  assert.equal(pass(sheet(76)).counts.fields, 1, 'one row more: the heading only');
});

test('autotag: a page that already has a thousand marks gets no more plain words, however often the pass runs', () => {
  const { counts } = pass(`<main><h1>Dishes</h1>${Array.from({ length: 1500 }, (_, i) => `<div><span>Dish number ${i}</span></div><hr>`).join('')}</main>`);
  assert.equal(counts.fields, 1000);
});

test('autotag: in a list of cards the same part has the same name in every block, also where one card lacks a part', () => {
  const card = (name, bits) => `<div class="card"><h3>${name}</h3>${bits}<p>Good.</p></div>`;
  const { html, counts } = pass(`<main><section class="menu">
${card('Latte', '<span class="tag">Hot</span><span class="price">$4</span><span>Vegan</span>')}
${card('Mocha', '<span class="price">$5</span><span>New</span>')}
${card('Toast', '<span class="tag">Warm</span><span class="price sale">$6</span>')}
</section></main>`);
  assert.equal(counts.repeats, 1);
  const names = html.split('<div class="card">').slice(1).map(c => marksOf(c).map(([k, w]) => `${k}=${w}`).join(' '));
  assert.deepEqual(names, [
    'menu_items_title=Latte menu_items_text=Hot menu_items_price=$4 menu_items_text2=Vegan menu_items_body=Good.',
    'menu_items_title=Mocha menu_items_price=$5 menu_items_text2=New menu_items_body=Good.',
    'menu_items_title=Toast menu_items_text=Warm menu_items_price=$6 menu_items_body=Good.',
  ]);
  // Parts with nothing to tell them apart but what they say: the words that follow a missing price do not take its name.
  const row = (name, bits) => `<div><h4>${name}</h4>${bits.map(b => `<span>${b}</span>`).join('')}</div>`;
  const alike = pass(`<main><div class="drinks">${row('Tea', ['$3', 'Loose leaf'])}${row('Water', ['Still'])}${row('Cola', ['$2', 'Cold'])}</div></main>`);
  assert.match(alike.html, /<h4 data-cms="drinks_items_title">Water<\/h4><span data-cms="drinks_items_text">Still<\/span>/);
  assert.equal((alike.html.match(/data-cms="drinks_items_price"/g) || []).length, 2);
  // A block that is itself a part (a row of paragraphs) keeps its inside to itself.
  const paragraphs = pass(`<main><div class="lines"><p><strong>Drip</strong> $3</p><p><strong>Iced</strong> $4</p><p><strong>Hot</strong> $5</p></div><span>After</span></main>`);
  assert.doesNotMatch(paragraphs.html, /<strong data-cms/);
  assert.match(paragraphs.html, /<span data-cms="page_after">/);
});

test('autotag: icons, counters, notices, menus and whatever a script writes are never marked', () => {
  const never = `
<span class="material-icons">arrow_forward</span><span class="material-symbols-outlined">phone</span><i class="fa fa-phone">phone</i><span aria-hidden="true">Hidden words</span>
<div class="slide-no">1 / 5</div><span>03</span><span>2 of 10</span><span class="stat-counter">1500+</span><div class="countdown">Ends at 5 pm</div>
<div aria-live="polite">Saved words</div><div role="status">Open words</div><span role="timer">10:30 am</span>
<a class="mini-cart" href="/cart"><span>Basket</span><span>$0.00</span></a><div class="cookie-banner"><span>We use cookies here</span><span>Fine by me</span></div>
<div>Loading…</div><span class="sr-only">Only read aloud</span><a class="skip-link" href="#main">Skip to content</a>
<div>© 2026 The Bakery</div><div>Copyright <span id="year">2026</span> Bakery</div>
<span id="open-now">Come in</span><p id="next"></p><div>Closed · opens tomorrow 7am</div><div>Total: <span id="sum">$40</span></div>
<div class="breadcrumbs"><a href="/">Home</a> / <span>Cakes</span></div><div class="lang-switcher"><span>English</span><span>Deutsch</span></div>
<div class="main-nav"><a href="/x">One</a><span>More pages</span></div><div class="menu"><a href="/x">One page</a><a href="/y"><span>Other page</span></a></div>
<button><span>Press here</span></button><label>Your name</label><form><span>From $5</span><input></form>
<a class="__cf_email__" data-cfemail="00">[email&#160;protected]</a><span>{{ price }} each</span><div>[button text="Go now"]</div>
<div style="display:none"><span>Put away</span></div>`;
  const { html, marks } = pass(`<main><h1>Cakes</h1>${never}
<div class="cookies"><span>Oat cookies</span><span>$3</span></div><div class="menu"><span>Rye toast</span><span>$6</span></div><div class="stats"><span>290+</span></div></main>
<script>document.getElementById('open-now').textContent = isOpen() ? 'Open' : 'Closed';</script>`);
  assert.deepEqual(marks.map(m => m[1]), ['Cakes', 'Oat cookies', '$3', 'Rye toast', '$6', '290+']);
  assert.ok(html.includes(never), 'all of it is as it was, to the letter');
});

test('autotag: a hidden tab of the menu is read like the one that shows', () => {
  const { marks } = pass(`<main><div class="tab-page" style="display: block"><div>Soups</div></div><div class="tab-page" style="display: none"><div>Cakes</div><span>$50 / $60</span></div></main>`);
  assert.deepEqual(marks, [['tab_page_soups', 'Soups'], ['tab_page_cakes', 'Cakes'], ['tab_page_cakes_price', '$50 / $60']]);
});

test('autotag: a tag that is never closed is never marked: the browser makes several parts of it, and they would share one name', () => {
  // The browser repeats an unclosed <a>, <b> or <strong> in the blocks after it.
  const cases = [
    `<main><h1>Oak</h1></main><footer><div><a href="tel:4045551234">404-555-1234</div><div>12 Peach Street, Atlanta</div></footer>`,
    `<main><h1>Oak</h1><div><strong>Open 9am - 5pm</div><div>Come and see us soon</div></main>`,
    `<main><h1>Oak</h1>\n<div><b>Soup $5</div>\n<div>Bread $3</div>\n<div>Cake $4</div></main>`,
    `<main><h1>Oak</h1><p><em>Open Mon 9am - 5pm</p><p>Closed for Easter</p></main>`,
  ];
  for (const page of cases) {
    const { html } = pass(page);
    for (const tag of html.match(/<[a-z][^>]*>/g)) assert.ok((tag.match(/ data-cms=/g) || []).length <= 1, tag);
    assert.doesNotMatch(html, /<(?:a|strong|b|em)\b[^>]* data-cms/, 'the unclosed tag itself stays as it was');
    // Every mark that was made can be written to, and nothing but its own words changes.
    const before = readValues(html);
    for (const key of Object.keys(before)) {
      const after = readValues(applyEdits(html, [{ key, html: 'NEW' }]).html);
      assert.deepEqual(after, { ...before, [key]: 'NEW' }, `${key} in ${page}`);
    }
    assert.equal(autotag(html).html, html, 'a second run adds nothing');
  }
});

test('autotag: words that a script writes by a class are left alone, and a class a script only asks for is not', () => {
  const { marks } = pass(`<main><h1>Oak</h1><span class="total">$40</span><span class="left">$7</span><span class="price">$5</span><span class="rows">$6</span></main>
<script>document.querySelector('.total').textContent = sum();
const rest = document.querySelector('.left');
rest.replaceChildren(document.createTextNode('x'));
document.querySelectorAll('.rows').forEach(r => { r.innerText = '1' });
document.querySelectorAll('.price').forEach(p => p.addEventListener('click', open));
if (document.title === 'x') close();</script>`);
  assert.deepEqual(marks.map(m => m[1]), ['Oak', '$5']);
});

test('autotag: no name is made of code that stands beside a price, and a template\'s own code is not words', () => {
  const { marks } = pass(`<main><h1>Oak</h1><div class="offer"><script>window.dataLayer = [];</script><style>.price{color:red}</style><span>$25</span></div><div>{% if sale %}$5{% endif %}</div></main>`);
  assert.deepEqual(marks.map(m => m[1]), ['Oak', '$25']);
  assert.doesNotMatch(marks[1][0], /window|layer|color|red/);
});

test('autotag: a very long run of letters in a page does not hold it up', () => {
  const t0 = Date.now();
  pass(`<main><h1>Oak</h1><span>${'a'.repeat(200000)} $5</span><span>${'a@'.repeat(60000)} $5</span></main><script>var x = '${'A'.repeat(300000)}'; x.textContent = 1;</script>`);
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
});
