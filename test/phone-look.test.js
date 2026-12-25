import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newTrouble, saysTrouble, PHONE } from '../src/editor/phone-look.js';

const ok = { slides: 0, right: 0, cut: 0, over: 0, tall: 0 };

test('phone look: only what an edit caused is trouble', () => {
  assert.equal(newTrouble(ok, ok), null);
  assert.equal(newTrouble(ok, { ...ok, slides: 180, right: 180 }), 'wide');
  assert.equal(newTrouble({ ...ok, slides: 180, right: 180 }, { ...ok, slides: 190, right: 190 }), null, 'it was too wide already');
  assert.equal(newTrouble({ ...ok, slides: 200 }, { ...ok, slides: 200 }), null, 'something else on the page is too wide');
  assert.equal(newTrouble({ ...ok, slides: 200 }, { ...ok, slides: 200, right: 60 }), 'wide', 'this part is now, too');
  assert.equal(newTrouble(ok, { ...ok, right: 40 }), null, 'past the edge without the page sliding is a slider or a banner');
  assert.equal(newTrouble(ok, { ...ok, cut: 30 }), 'cut');
  assert.equal(newTrouble({ ...ok, cut: 12 }, { ...ok, cut: 30 }), null, 'it was cut off already');
  assert.equal(newTrouble(ok, { ...ok, over: 900 }), 'over');
  assert.equal(newTrouble({ ...ok, over: 20 }, { ...ok, over: 900 }), null, 'slides that lie over each other always did');
  assert.equal(newTrouble({ ...ok, tall: 300 }, { ...ok, tall: PHONE.height * 1.5 }), 'tall');
  assert.equal(newTrouble({ ...ok, tall: PHONE.height * 1.4 }, { ...ok, tall: PHONE.height * 1.9 }), null, 'the picture before it was as tall');
});

test('phone look: a pixel or two is rounding, and a part that is not in the file is not judged', () => {
  assert.equal(newTrouble(ok, { slides: 2, right: 2, cut: 2, over: 40, tall: 0 }), null);
  assert.equal(newTrouble(undefined, ok), null);
  assert.equal(newTrouble(ok, undefined), null);
});

test('phone look: every kind of trouble has a sentence that says it is about a phone', () => {
  for (const kind of ['wide', 'cut', 'over', 'tall']) assert.match(saysTrouble(kind), /^On a phone, .*\.$/);
});
