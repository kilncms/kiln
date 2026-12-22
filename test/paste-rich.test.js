/**
 * What a rich part takes of a paste (src/editor/paste-rich.js): the words,
 * headings, lists, bold, italic and links, and none of the look they had. The
 * clipboards are those of test/pasted.js; scripts/ui-check.mjs pastes the same
 * ones into the editor in a browser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { richHtml, headingsOf } from '../src/editor/paste-rich.js';
import * as PASTED from './pasted.js';
import { page } from './tiny-dom.js';

const body = (html) => page(`<div>${html.replace(/^[\s\S]*<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '')}</div>`);
const take = (html, opts = {}) => richHtml(body(html), { heading: headingsOf([]), ...opts });

for (const [name, clip] of Object.entries(PASTED)) {
  test(`a paste from ${name}: what the words are is kept, how they looked is not`, () => {
    const got = take(clip.html);
    assert.equal(got, clip.gives);
    assert.doesNotMatch(got.replace(/ style="max-width:100%"/g, ''), /style=|class=|mso|<span|<font|<o:p|<div|<table|onclick|onerror|javascript:|<script|<iframe|file:/i);
    assert.doesNotMatch(got, /<(p|h\d|li)>(\s|&nbsp;|<br>)*<\/\1>/, 'no empty paragraph');
  });
}

test('a pasted heading becomes one the site has, and never the page\'s title', () => {
  const h = '<h1>One</h1><h2>Two</h2><h4>Four</h4><h6>Six</h6>';
  assert.equal(take(h), '<h2>One</h2><h2>Two</h2><h3>Four</h3><h3>Six</h3>');
  assert.equal(take(h, { heading: headingsOf([2, 4]) }), '<h2>One</h2><h2>Two</h2><h4>Four</h4><h4>Six</h4>');
  assert.equal(take('<p class="MsoTitle" style="font-size:28pt">The plan</p><p>x</p>'), '<h2>The plan</h2><p>x</p>');
  assert.equal(take('<h2><b><span style="font-weight:700">Bold</span></b> as headings are</h2><p>x</p>'), '<h2>Bold as headings are</h2><p>x</p>');
});

test('words with a style the site offers keep it; a picture not yet published keeps its place', () => {
  assert.equal(take('<p>A <span class="accent x" style="color:red">bright</span> day</p>', { classes: ['accent'] }), 'A <span class="accent">bright</span> day');
  assert.equal(take('<p>a</p><p><img src="blob:x" data-kiln-src="/assets/a.webp" alt="A"></p>'), '<p>a</p><p><img src="blob:x" data-kiln-src="/assets/a.webp" alt="A" style="max-width:100%"></p>');
  assert.equal(take('<p>a <u>b</u></p>', { underline: false }), 'a b');
});

test('lines of code, a quote of several paragraphs, and a list with two paragraphs in an item', () => {
  assert.equal(take('<pre style="font-family:Menlo">one\n\ntwo &lt;b&gt;</pre>'), 'one<br><br>two &lt;b&gt;');
  assert.equal(take('<blockquote><p>One</p><p>Two</p></blockquote>'), '<blockquote><p>One</p><p>Two</p></blockquote>');
  assert.equal(take('<ol><li><p>One</p><p>more</p></li><li></li><li>Two</li></ol>'), '<ol><li>One<br>more</li><li>Two</li></ol>');
});

test('a line that only begins like a list is a line', () => {
  assert.equal(take('<p>1. Do not open</p><p>- a dash</p>'), '<p>1. Do not open</p><p>- a dash</p>');
  assert.equal(take('<p class="MsoListParagraph">Indented, with no mark</p><p>x</p>'), '<p>Indented, with no mark</p><p>x</p>');
});

test('the editor pastes into a rich part through these rules, and leaves plain text to the browser', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const fn = main.slice(main.indexOf('function pasteRich('), main.indexOf('/** What the list buttons work with'));
  assert.match(fn, /const pasted = e\.clipboardData\.getData\('text\/html'\);\s*\n\s*if \(!pasted\) return;/);
  assert.match(fn, /execCommand\('insertHTML', false, DOMPurify\.sanitize\(put, SANITIZE\)\)/);
});
