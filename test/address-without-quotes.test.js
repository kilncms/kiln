/**
 * <a class=btn href=/>: a page made small ends its tag in "/>" and the "/" is the address (Hugo and html-minifier write so).
 * Nothing that is added to such a tag may fall between the two.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attrsEnd, applyEdits, indexHtml } from '../src/engine.js';
import { autotag } from '../src/autotag.js';

test('where a new attribute goes', () => {
  const put = (tag) => tag.slice(0, attrsEnd(tag)) + ' x=1' + tag.slice(attrsEnd(tag));
  assert.equal(put('<a class=btn href=/>'), '<a class=btn href=/ x=1>');
  assert.equal(put('<a href=/shop/>'), '<a href=/shop/ x=1>');
  assert.equal(put('<a href = />'), '<a href = / x=1>');
  assert.equal(put('<img src="a.jpg"/>'), '<img src="a.jpg" x=1/>');
  assert.equal(put('<img src="a=b.jpg" />'), '<img src="a=b.jpg"  x=1/>');
  assert.equal(put('<br/>'), '<br x=1/>');
  assert.equal(put('<input disabled />'), '<input disabled  x=1/>');
  assert.equal(put('<p>'), '<p x=1>');
});

test('marking a page, and editing one, keeps the address', () => {
  const page = '<!doctype html><html><head><title>t</title></head><body><main><p>Words here.</p><a class=btn href=/>Home</a></main></body></html>';
  const marked = autotag(page).html;
  assert.match(marked, /<a class=btn href=\/ data-cms=[^>]+>Home<\/a>/);
  const key = [...indexHtml(marked).fields.keys()].find(k => /href=\/ data-cms="?([^" >]+)/.exec(marked)[1] === k);
  const out = applyEdits(marked, [{ key, attr: 'title', value: 'Go home' }]);
  assert.match(out.text ?? out.html, /href=\/ [^>]*title="Go home"/);
});
