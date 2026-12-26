/** Words with tags or code beside them in an app React draws (src/editor/react-page.js): where they are found, and what is typed keeps. In a browser: scripts/ui-check.mjs --only react. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { piecesRef, piecesIn, keepEdges, onIconBeside } from '../src/editor/react-page.js';

/** An element as React leaves it: what it was last asked to show, and what it drew for each child. */
function drawn(children, { stale = false } = {}) {
  const el = {};
  const fibers = (all) => {
    let first, last;
    all.forEach((c, index) => {
      if (c === null || c === undefined || typeof c === 'boolean' || c === '') return;
      const f = Array.isArray(c) ? { tag: 7, index, child: fibers(c) } : typeof c === 'object' ? { tag: 5, index, stateNode: { nodeType: 1 } } : { tag: 6, index, stateNode: { nodeType: 3, data: String(c) } };
      if (last) last.sibling = f; else first = f;
      last = f;
    });
    return first;
  };
  const good = { child: fibers(Array.isArray(children) ? children : [children]) };
  el.__reactFiber$x1 = stale ? { child: null, alternate: good } : good;
  el.__reactProps$x1 = { children };
  return el;
}
const words = (el, at) => piecesIn(el, at)?.map(p => { assert.equal(p.node.data, p.words); return p.words; }) ?? null;

test('the mark of a text in parts', () => {
  assert.deepEqual(piecesRef('src/kiln/Hero.json#/h1?at=0,2'), { ref: 'src/kiln/Hero.json#/h1', at: [0, 2] });
  for (const bad of ['src/kiln/Hero.json#/h1', 'src/kiln/Hero.json#/h1?at=', 'src/kiln/Hero.json#/h1?at=a', '', null]) assert.equal(piecesRef(bad), null, String(bad));
});

test('the parts are found by their place among the children, not by how they read', () => {
  const b = { type: 'b' };
  assert.deepEqual(words(drawn(['Build ', b, ' sites']), [0, 2]), ['Build ', ' sites']);
  assert.deepEqual(words(drawn(['© ', 2026, ' Acme']), [0, 2]), ['© ', ' Acme'], 'a number from code is not a part');
  assert.deepEqual(words(drawn([false, ' Open ', 6, ' days']), [1, 3]), [' Open ', ' days'], 'a place where nothing is drawn counts');
  assert.deepEqual(words(drawn([b, 'Same', b, 'Same']), [1, 3]), ['Same', 'Same']);
  assert.deepEqual(words(drawn('Alone'), [0]), ['Alone']);
  assert.deepEqual(words(drawn([b, [b, ' Save']]), [1]), [' Save'], 'children a component handed on beside a part of its own');
  assert.deepEqual(words(drawn(['a ', b], { stale: true }), [0]), ['a '], 'React keeps two of everything; one may be older');
});

test('no answer rather than a wrong one', () => {
  const b = { type: 'b' };
  assert.equal(words(drawn([b, 'x']), [0]), null);
  assert.equal(words(drawn(['x']), [0, 2]), null);
  assert.equal(piecesIn({}, [0]), null, 'not React\'s');
  assert.equal(piecesIn(drawn(['x']), []), null);
});

test('a finger on the arrow beside the words means the arrow; a picture behind them, or a large one, does not count', () => {
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const beside = (icon, words, x, y, part = true) => {
    const button = { querySelectorAll: () => [{ getBoundingClientRect: () => icon }] };
    const el = { parentElement: { closest: () => (part ? button : null) }, contains: () => false, ownerDocument: { createRange: () => ({ selectNodeContents() {}, getClientRects: () => words }) } };
    return onIconBeside(el, x, y);
  };
  const words = [box(16, 10, 320, 20), box(16, 30, 200, 20)], arrow = box(336, 22, 16, 16);
  assert.equal(beside(arrow, words, 344, 30), true);
  assert.equal(beside(arrow, words, 300, 20), false, 'on the words');
  assert.equal(beside(box(0, 0, 60, 60), [box(4, 20, 50, 20)], 20, 5), false, 'a small pattern behind the words');
  assert.equal(beside(box(0, 0, 360, 200), [box(16, 210, 300, 20)], 100, 199), false, 'a card’s picture');
  assert.equal(beside(arrow, words, 344, 30, false), false, 'in nothing that can be pressed');
});

test('what is typed keeps the space towards the part beside it', () => {
  assert.equal(keepEdges('Loaves for', 'Bread for '), 'Loaves for ');
  assert.equal(keepEdges('and noon', ' mornings'), ' and noon');
  assert.equal(keepEdges(' x ', ' a '), ' x ');
  assert.equal(keepEdges('Go ', 'Go'), 'Go ', 'a space that was typed on purpose');
  assert.equal(keepEdges('  ', ' a '), '  ', 'nothing typed stays nothing');
});
