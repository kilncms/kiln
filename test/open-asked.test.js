/**
 * The link of the owner's email: /kiln?to=<page>?kiln-open=suggestions
 * (src/editor/open-asked.js, and src/kiln.js for the way there).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askedPanel, withoutAsked, openAsked } from '../src/editor/open-asked.js';

test('only the two panels, and only the word itself leaves the address', () => {
  assert.equal(askedPanel('?kiln-open=suggestions'), 'suggestions');
  assert.equal(askedPanel('?a=1&kiln-open=comments'), 'comments');
  for (const no of ['', '?kiln-open=', '?kiln-open=people', '?kiln-open=constructor', '?open=comments', null]) assert.equal(askedPanel(no), null, String(no));
  assert.equal(withoutAsked('?a=1&kiln-open=comments&b=%2Fx+y'), '?a=1&b=%2Fx+y');
  assert.equal(withoutAsked('?kiln-open=comments'), '');
});

test('the panel opens once; not for a person who has none, and not over something that is open', () => {
  const at = (search) => { const said = []; return { said, loc: { pathname: '/about', search, hash: '#x' }, hist: { state: { k: 1 }, replaceState: (...a) => said.push(a) } }; };
  const opened = [], panels = { suggestions: () => opened.push('s'), comments: () => opened.push('c') };
  const a = at('?kiln-open=suggestions');
  assert.equal(openAsked(panels, a), 'suggestions');
  assert.deepEqual(a.said, [[{ k: 1 }, '', '/about#x']], 'what the page keeps there stays');
  assert.equal(openAsked({ ...panels, suggestions: null }, at('?kiln-open=suggestions')), null);
  assert.equal(openAsked(panels, { ...at('?kiln-open=comments'), busy: () => true }), null);
  const plain = at('?a=1');
  assert.equal(openAsked(panels, plain), null);
  assert.deepEqual(plain.said, []);
  assert.deepEqual(opened, ['s']);
});

/** src/kiln.js on /kiln, for somebody who is signed in: where it goes. */
function entry(search) {
  const went = [], store = { kiln_admin: JSON.stringify({ session: 'a'.repeat(64) }) };
  const location = { origin: 'https://site.example', pathname: '/kiln', search, hash: '', replace: (u) => went.push(u) };
  const document = { readyState: 'complete', currentScript: null, querySelector: () => null, addEventListener() {} };
  const window = { KILN: { repo: 'a/b', worker: 'https://w.example' } };
  new Function('window', 'document', 'location', 'localStorage', 'sessionStorage', 'history', readFileSync(new URL('../src/kiln.js', import.meta.url), 'utf8'))(
    window, document, location, { getItem: (k) => store[k] ?? null, setItem() {}, removeItem() {} }, { getItem: () => null }, { replaceState() {} });
  return went;
}
test('/kiln?to=: a person who is signed in goes on to that page of this site, and to no other site', () => {
  assert.deepEqual(entry('?to=%2Fabout%3Fkiln-open%3Dcomments'), ['https://site.example/about?kiln-open=comments']);
  assert.deepEqual(entry(''), ['/']);
  assert.deepEqual(entry('?to=https%3A%2F%2Fevil.example'), ['/']);
  assert.deepEqual(entry('?to=%2F%2Fevil.example'), ['https://site.example//evil.example']);
  assert.deepEqual(entry('?to=%2F%5Cevil.example').map(u => new URL(u).host), ['site.example']);
  assert.deepEqual(entry('?to=%2F%E0%A4%A'), ['/'], 'not readable: the home page');
});
