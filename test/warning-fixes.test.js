import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withAlt, withoutLink, withHref, meantPage, meantPart } from '../src/editor/warning-fixes.js';
import { imageSources, linkProblems, itemWarnings } from '../src/editor/publish-sheet.js';

test('warning fixes: a description goes on the picture that was named, and on no other', () => {
  const html = '<p><img src="a.jpg" alt="Rye"> and <img src="b.jpg"> and <img src="c.jpg" alt=""/></p>';
  const out = withAlt(html, 1, '  A "good"\n loaf & <b> ');
  assert.deepEqual(imageSources(out).map(i => i.src), ['a.jpg', 'b.jpg', 'c.jpg']);
  assert.equal(out, '<p><img src="a.jpg" alt="Rye"> and <img src="b.jpg" alt="A &quot;good&quot; loaf &amp; &lt;b&gt;"> and <img src="c.jpg" alt=""/></p>');
  assert.equal(withAlt(html, 2, 'Crumb'), '<p><img src="a.jpg" alt="Rye"> and <img src="b.jpg"> and <img src="c.jpg" alt="Crumb"/></p>');
  assert.equal(withAlt('<img src="a.jpg" />', 0, 'Rye'), '<img src="a.jpg" alt="Rye" />', 'a tag closed with a slash stays one tag');
  assert.equal(withAlt('<img alt src="a.jpg">', 0, 'Rye'), '<img alt="Rye" src="a.jpg">', 'a bare alt is filled, not doubled');
  assert.equal(withAlt('<img data-alt="x" src="a.jpg">', 0, 'Rye'), '<img data-alt="x" src="a.jpg" alt="Rye">', 'data-alt is another thing');
  assert.equal(withAlt('<img src="a.jpg" alt="">', 0, '$& $1 $$'), '<img src="a.jpg" alt="$&amp; $1 $$">', 'dollar signs are words');
  assert.equal(withAlt('<img title="Photo alt view" src="a.jpg">', 0, 'Rye'), '<img title="Photo alt view" src="a.jpg" alt="Rye">', 'the word in another attribute is not the attribute');
  assert.equal(withAlt(html, 9, 'x'), html, 'a picture that is no longer there changes nothing');
});

test('warning fixes: a link is taken off or pointed elsewhere by its place, and its words stay', () => {
  const html = '<p><a href="/ok">One</a> <a class="b" href="#">Two <em>words</em></a> <a>Three</a></p>';
  const bad = linkProblems(html).filter(l => l.problem === 'empty');
  assert.deepEqual(bad.map(l => l.n), [1, 2]);
  assert.equal(withoutLink(html, bad[0].n), '<p><a href="/ok">One</a> Two <em>words</em> <a>Three</a></p>');
  assert.equal(withHref(html, bad[0].n, '/two?a=1&b=2'), '<p><a href="/ok">One</a> <a class="b" href="/two?a=1&amp;b=2">Two <em>words</em></a> <a>Three</a></p>');
  assert.equal(withHref(html, bad[1].n, '/three'), '<p><a href="/ok">One</a> <a class="b" href="#">Two <em>words</em></a> <a href="/three">Three</a></p>');
});

test('warning fixes: every warning about a picture says which picture it is', () => {
  const pic = (n, file) => ({ alt: '', changed: true, n, file });
  assert.deepEqual(itemWarnings({ tag: 'P', afterText: 'x', images: [{ alt: 'Rye', changed: true, n: 0, file: 'a.jpg' }, pic(1, 'b.jpg'), pic(2, 'c.jpg')] }),
    [{ kind: 'no-alt', text: 'The picture b.jpg has no description.', n: 1 }, { kind: 'no-alt', text: 'The picture c.jpg has no description.', n: 2 }]);
  const many = itemWarnings({ tag: '', images: [0, 1, 2, 3, 4].map(n => pic(n, `${n}.jpg`)) });
  assert.deepEqual(many, [{ kind: 'no-alt', text: '5 pictures have no description.' }], 'a whole gallery stays one line');
});

test('warning fixes: the page that was meant is found when it is surely that one, and not guessed otherwise', () => {
  const pages = ['index.html', 'menu.html', 'about-us/index.html', 'food/lunch.html', 'team.html', 'terms.html', '404.html'];
  assert.deepEqual(meantPage('/menuu', pages), { path: 'menu.html', tries: ['/menu', '/menu.html'] });
  assert.deepEqual(meantPage('/Menu.html', pages), { path: 'menu.html', tries: ['/menu.html'] });
  assert.deepEqual(meantPage('/about_us', pages), { path: 'about-us/index.html', tries: ['/about-us/'] });
  assert.deepEqual(meantPage('/lunch', pages), { path: 'food/lunch.html', tries: ['/food/lunch', '/food/lunch.html'] });
  assert.equal(meantPage('/contact', pages), null, 'nothing like it');
  assert.equal(meantPage('/teem', ['team.html', 'term.html']), null, 'two pages are as close: neither is offered');
  assert.equal(meantPage('/', pages), null);
  assert.deepEqual(meantPage('/menuu', ['docs/menu.html', 'menu.html'], 'docs'), { path: 'docs/menu.html', tries: ['/menu', '/menu.html'] }, 'only the folder that is served counts');
  assert.deepEqual(meantPage('/%C3%BCber-uns', ['ueber.html', 'über-uns.html']), { path: 'über-uns.html', tries: ['/%C3%BCber-uns', '/%C3%BCber-uns.html'] });
});

test('warning fixes: the part of a page that was meant', () => {
  assert.equal(meantPart('Contact', ['top', 'contact', 'hours']), 'contact');
  assert.equal(meantPart('contakt', ['top', 'contact']), 'contact');
  assert.equal(meantPart('faq', ['fax', 'top']), null, 'three letters are too few to call one a slip');
  assert.equal(meantPart('visit', ['hours']), null);
});
