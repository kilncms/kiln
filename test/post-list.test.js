/** Putting a new post on the page that lists them (src/editor/post-list.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFragment } from 'parse5';
import { readList, addPost, ownCard, listAddress, placeOf, writesFromTop, linkTo } from '../src/editor/post-list.js';
import { find, findAll, textOf, attrOf, classesOf } from '../src/editor/page-from-page.js';
import { indexHtml } from '../src/engine.js';
import { wordpress } from './new-page-sites.js';

const places = new Set(['', 'about', 'blog', '2024/03/a-second-oven', '2024/03/we-opened', 'news/one', 'news/two', 'news/three']);
const NEW = { title: 'Hot buns & "tea"', target: 'blog/hot-buns/index.html', href: '/blog/hot-buns/', date: 'December 21, 2026', line: 'Out of the oven at four.' };
const WP = wordpress()['blog/index.html'];

test('a copied WordPress blog: the new post is its first article, made like the others and saying nothing of theirs', () => {
  assert.deepEqual(readList(WP, 'blog/index.html', places), { kind: 'theirs', posts: ['2024/03/a-second-oven', '2024/03/we-opened'] });
  const out = addPost(WP, 'blog/index.html', places, NEW);
  assert.ok(out);
  // the rest of the page is as it was, byte for byte
  const at = out.indexOf('<article');
  const end = out.indexOf('</article>', at) + '</article>'.length;
  assert.equal((out.slice(0, at) + out.slice(end).replace(/^\n\s*/, '')), WP);
  const card = parseFragment(out.slice(at, end)).childNodes[0];
  assert.deepEqual(classesOf(card), ['post', 'type-post', 'status-publish', 'format-standard', 'hentry']);
  assert.equal(attrOf(card, 'id'), undefined);
  assert.equal(textOf(card), 'Hot buns & "tea" December 21, 2026 Out of the oven at four. Continue reading');
  assert.deepEqual(findAll(card, n => n.tagName === 'a').map(a => attrOf(a, 'href')), ['hot-buns/', 'hot-buns/', 'hot-buns/']);
  assert.equal(find(card, n => n.tagName === 'img'), null);
  assert.equal(attrOf(find(card, n => n.tagName === 'time'), 'datetime'), undefined);
  // and the next post after it goes in front of that
  const again = addPost(out, 'blog/index.html', new Set([...places, 'blog/hot-buns']), { ...NEW, title: 'Later', target: 'blog/later/index.html', href: '/blog/later/' });
  assert.deepEqual(readList(again, 'blog/index.html', new Set([...places, 'blog/hot-buns', 'blog/later'])).posts, ['blog/later', 'blog/hot-buns', '2024/03/a-second-oven', '2024/03/we-opened']);
});

test('without a line about it, the card has none, and not the other post\'s', () => {
  assert.doesNotMatch(addPost(WP, 'blog/index.html', places, { ...NEW, line: '' }).split('</article>')[0], /what came of it/);
});

test('cards that are a list of blocks keep the list\'s names; elsewhere each marked part gets a name of its own', () => {
  const li = (n, t) => `<div class="card"><h3 data-cms="items_title"><a href="/news/${n}.html">${t}</a></h3><p data-cms="items_body">About ${t}</p></div>`;
  const list = (mark) => `<html><body><main><div${mark}>${li('one', 'One')}${li('two', 'Two')}${li('three', 'Three')}</div></main></body></html>`;
  const inList = addPost(list(' data-cms-repeat="items"'), 'news.html', places, NEW);
  assert.match(inList, /<div class="card"><h3 data-cms="items_title"><a href="\/blog\/hot-buns\/">Hot buns &amp; "tea"<\/a><\/h3><p><small>December 21, 2026<\/small><\/p><p data-cms="items_body">Out of the oven at four\.<\/p><\/div>/);
  const loose = addPost(list(''), 'news.html', places, NEW);
  assert.match(loose, /data-cms="post_card"><a href="\/blog\/hot-buns\/">/);
  assert.match(loose, /data-cms="post_card_2">Out of the oven/);
});

test('when it is not plain, nothing is touched', () => {
  const page = (inside, rel = 'blog/index.html') => addPost(`<html><body><main>${inside}</main></body></html>`, rel, places, NEW);
  const card = (href, t) => `<div class="c"><h3><a href="${href}">${t}</a></h3></div>`;
  assert.ok(page(card('/news/one.html', 'A') + card('/news/two.html', 'B')), 'two posts of this site, side by side');
  assert.equal(page(card('/news/one.html', 'A')), null, 'one block alone is not a list');
  assert.equal(page(card('/news/one.html', 'A') + card('https://elsewhere.example/b', 'B')), null, 'links that lead to another site');
  assert.equal(page(card('/news/one.html', 'A') + card('/not-here.html', 'B')), null, 'links to pages the site does not have');
  assert.equal(page(card('/news/one.html', 'A') + card('/news/one.html', 'A again')), null, 'the same page twice');
  assert.equal(page('<p>We will write here soon.</p>'), null, 'no list');
  assert.equal(page(card('/news/one.html', 'A') + card('/news/two.html', 'B'), 'team.html'), null, 'a page that is not the blog by its address');
  assert.equal(page(`<section>${card('/news/one.html', 'A')}${card('/news/two.html', 'B')}</section><section>${card('/about/', 'C')}${card('/news/three.html', 'D')}</section>`), null, 'two lists of the same size');
});

test('a list page we made: the card goes first, with its date, and can be edited there', () => {
  const html = `<html><body><main><h1>Blog</h1><div data-cms-repeat="post_list">${ownCard({ title: 'One', href: '/news/one.html', date: 'May 1, 2026' })}\n</div></main></body></html>`;
  assert.equal(readList(html, 'anything.html', places).kind, 'ours');
  const out = addPost(html, 'blog.html', places, NEW);
  assert.ok(out.indexOf('Hot buns') < out.indexOf('>One<'));
  assert.deepEqual([...indexHtml(out).fields.keys()], ['post_list', 'post_list_title', 'post_list_when', 'post_list_body']);
  // the starter site's kind of list counts too
  assert.equal(readList('<div data-cms-list="post_list"></div>', 'blog/index.html', places).kind, 'ours');
});

test('a list marked post_list that holds the site\'s own cards: the new one is made like them, not a bare heading', () => {
  const card = (href, t) => `<article class="post-card">
        <span class="post-card__date">May 6, 2026</span>
        <div>
          <h3 class="post-card__title"><a href="${href}">${t}</a></h3>
          <p class="post-card__excerpt">About ${t}, and why.</p>
        </div>
      </article>`;
  const html = (inside, mark = 'data-cms-list') => `<html><body><main><h1>Blog</h1>\n    <div class="post-list" ${mark}="post_list">\n\n      ${inside}\n    </div></main></body></html>`;
  const two = html(`${card('/news/one.html', 'One')}\n\n      ${card('/news/two.html', 'Two')}`);
  const out = addPost(two, 'blog/index.html', places, NEW);
  const made = out.slice(out.indexOf('<article'), out.indexOf('</article>') + 10);
  assert.equal(made.replace(/>\s+</g, '><'), '<article class="post-card"><span class="post-card__date">December 21, 2026</span><div><h3 class="post-card__title"><a href="/blog/hot-buns/">Hot buns &amp; "tea"</a></h3><p class="post-card__excerpt">Out of the oven at four.</p></div></article>');
  assert.equal(out.replace(`${made}\n      `, ''), two, 'the rest of the page is as it was');
  assert.deepEqual(readList(out, 'blog/index.html', new Set([...places, 'blog/hot-buns'])).posts, ['blog/hot-buns', 'news/one', 'news/two']);
  // one card is enough, and one of ours that an earlier version put on top is not what the next is made like
  assert.match(addPost(html(card('/news/one.html', 'One')), 'blog/index.html', places, NEW), /post-card__date">December 21/);
  const mixed = addPost(html(`${ownCard({ title: 'Three', href: '/news/three.html', date: 'May 9, 2026' }).trim()}\n      ${card('/news/one.html', 'One')}`), 'blog/index.html', places, NEW);
  assert.ok(mixed.indexOf('post-card__title"><a href="/blog/hot-buns/"') < mixed.indexOf('>Three<') && mixed.indexOf('post-card__title"><a href="/blog/hot-buns/"') > 0);
  // named parts: the list's own names in a list of blocks, a name of its own elsewhere
  const named = card('/news/one.html', 'One').replace('<h3 ', '<h3 data-cms="card_title" ');
  assert.match(addPost(html(named, 'data-cms-repeat'), 'blog/index.html', places, NEW), /data-cms="card_title"[^>]*><a href="\/blog\/hot-buns/);
  assert.match(addPost(html(named), 'blog/index.html', places, NEW), /data-cms="post_card"[^>]*><a href="\/blog\/hot-buns/);
  // nothing in it yet, or nothing a card can be made like: the plain card, as before
  for (const inside of ['', '<p>No posts yet.</p>', '<a href="/news/one.html">One</a>']) assert.match(addPost(html(inside), 'blog/index.html', places, NEW), /<h2 data-cms="post_list_title"><a href="\/blog\/hot-buns/);
});

test('which addresses are a blog\'s, and how a page writes its addresses', () => {
  for (const p of ['blog/index.html', 'blog.html', 'news.html', 'en/journal/index.html', 'our-blog/index.html', 'news-and-events.html', 'noticias/index.html']) assert.ok(listAddress(p), p);
  for (const p of ['index.html', 'about.html', 'blog/hello.html', 'newsletter.html', 'post-office.html']) assert.ok(!listAddress(p), p);
  assert.equal(placeOf('../blog/x/index.html', 'about/index.html'), 'blog/x');
  assert.equal(placeOf('https://other.example/x', 'index.html'), null);
  assert.equal(placeOf('mailto:a@b.c', 'index.html'), null);
  assert.equal(writesFromTop('<a href="/a/">a</a><a href="#x">x</a>'), true);
  assert.equal(writesFromTop('<a href="a.html">a</a><a href="https://x.example/">x</a>'), false);
  assert.equal(linkTo('<a href="b.html">b</a>', 'news/index.html', 'blog/x.html', '/blog/x.html'), '../blog/x.html');
});
