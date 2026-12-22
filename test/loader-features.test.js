/**
 * Which pages get the second script (kiln-features.js: tag filters, galleries, events, document chips, forms). The
 * loader is run here as a visitor's browser runs it, its source and the built file that sites carry: a page that has one
 * of these things loads the script, and a page that has none does not.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseFragment } from 'parse5';

/** Does the loader ask for the second script on a page with this in it? The few selectors it uses are matched by hand. */
function asks(code, html) {
  const all = []; (function walk(n) { for (const c of n.childNodes || []) { if (c.tagName) all.push(c); walk(c); } })(parseFragment(html));
  const one = (el, sel) => {
    const [, tag, cls, attr] = sel.match(/^([a-z]*)(?:\.([\w-]+))?(?:\[([\w-]+)\])?$/), at = (n) => el.attrs.find(a => a.name === n);
    return (!tag || el.tagName === tag) && (!cls || (at('class')?.value || '').split(/\s+/).includes(cls)) && (!attr || !!at(attr));
  };
  const added = [], el = (tag) => ({ tagName: tag, style: {}, appendChild() {} });
  vm.runInNewContext(code, {
    window: { KILN: { repo: 'acme/site', worker: 'https://worker.example' } },
    document: {
      readyState: 'complete', currentScript: { nodeName: 'SCRIPT', src: 'https://site.example/assets/kiln.js?v=3' }, addEventListener() {},
      querySelector: (list) => all.find(e => list.split(',').some(s => one(e, s.trim()))) || null, createElement: el,
      head: { appendChild: (c) => added.push(c.src) }, body: { appendChild() {} },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { pathname: '/about.html', hash: '', search: '', origin: 'https://site.example', replace() {}, reload() {} }, history: { replaceState() {} },
  });
  return added;
}

for (const file of ['src/kiln.js', 'dist/kiln.js']) {
  const code = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  test(`${file}: a visitor's page with a gallery, events, tags, a document or a form loads the second script, from beside this one`, () => {
    for (const html of ['<div data-kiln-tags="a"></div>', '<div data-kiln-filters></div>', '<div data-kiln-gallery></div>', '<div data-kiln-events></div>', '<a class="x kiln-doc" href="a.pdf">A</a>', '<form class="kiln-form" data-kiln-form="abc"></form>']) {
      assert.deepEqual(asks(code, `<main><h1>Hi</h1>${html}</main>`), ['https://site.example/assets/kiln-features.js'], html);
    }
  });
  test(`${file}: a page with none of them loads nothing more`, () => {
    for (const html of ['<main><h1>Hi</h1><p data-cms="a">Words</p></main>', '<form class="kiln-form"></form>', '<form action="/x"></form>']) assert.deepEqual(asks(code, html), [], html);
  });
}
