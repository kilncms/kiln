/**
 * What an app is not told of the pointer while its words are changed
 * (src/editor/app-dialog.js). The browser is played: a window that keeps its
 * listeners, and elements that answer closest(). In a real browser, with the
 * real Radix parts: scripts/react-try/parts-check.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietPointer } from '../src/editor/app-dialog.js';

const CHROME = '#kiln-toolbar';
/** An element that is, or is in, the things named. */
const el = (...is) => ({ nodeType: 1, closest: (sel) => is.find(x => sel.includes(x)) || null });
function page({ typing = null, takes = () => true } = {}) {
  const heard = {};
  const win = { addEventListener: (type, fn, o) => { assert.equal(o === true || o.capture, true, `${type} is heard before the app hears it`); (heard[type] ??= []).push(fn); } };
  quietPointer({ win, chrome: CHROME, typing: () => typing, takes });
  /** Whether the app hears of it. */
  return (type, target) => { let on = true; for (const fn of heard[type] || []) fn({ type, target, stopImmediatePropagation: () => { on = false; } }); return on; };
}

test('while a text is typed in, the app is not told that the pointer moves; Kiln’s own parts are', () => {
  const send = page({ typing: el() });
  for (const type of ['pointermove', 'pointerover', 'pointerout', 'pointerleave', 'mousemove', 'mouseover', 'mouseout', 'mouseleave']) {
    assert.equal(send(type, el('role=menuitem')), false, type);
    assert.equal(send(type, el(CHROME)), true, `${type} in the toolbar`);
  }
  assert.equal(send('pointermove', { nodeType: 9 }), false, 'the page itself is no element, and nothing breaks on it');
  assert.equal(send('pointerdown', el('role=menuitem')), true, 'a press is still told');
});

test('while nothing is typed in, every move is told', () => {
  const send = page();
  assert.equal(send('pointermove', el('role=menuitem')), true);
  assert.equal(send('mouseout', el()), true);
});

test('a press on the words of a button that opens a menu is the editor’s, and no other press is', () => {
  const opener = el('[aria-haspopup]');
  for (const type of ['pointerdown', 'mousedown', 'touchstart']) assert.equal(page()(type, opener), false, type);
  assert.equal(page({ takes: () => false })('pointerdown', opener), true, '“Press the button”, and a click with Ctrl or Command, go to the app');
  assert.equal(page()('mousedown', el('role=tab')), true, 'a tab is still changed by the press');
  assert.equal(page()('pointerdown', { nodeType: 9 }), true);
});
