// Choosing "Several pages together" shows what is already waiting on other pages, once, before Publish counts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wayShowsWaiting } from '../src/editor/waiting.js';

const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');

test('the sheet opens when "Several pages together" is chosen with edits waiting on other pages, and only then', () => {
  assert.equal(wayShowsWaiting('one', 'together', 2), true);
  assert.equal(wayShowsWaiting('one', 'together', 0), false, 'nothing waiting elsewhere');
  assert.equal(wayShowsWaiting('together', 'together', 3), false, 'not changed: Save again does not open it');
  assert.equal(wayShowsWaiting('together', 'one', 3), false);
  assert.equal(wayShowsWaiting('one', 'one', 3), false);
});

test('Settings: the way before the change is read first, and the change only opens the sheet (it publishes nothing)', () => {
  const at = main.indexOf("m.querySelector('#kiln-set-save').onclick");
  const save = main.slice(at, main.indexOf('\n  };\n', at));
  const was = save.indexOf('const was = way();');
  assert.ok(was > 0 && was < save.indexOf('setWay(localStorage, wayPicked.value);'));
  assert.match(save, /showWaiting = wayShowsWaiting\(was, way\(\), otherWaiting\(\)\.length\);/);
  assert.equal((save.match(/else if \(showWaiting\) openWaitingSheet\(\);/g) || []).length, 2, 'both ways Save ends without a reload');
  assert.doesNotMatch(save, /runSet\(|publishTogether\(/);
});
