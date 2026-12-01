// Choosing "Several pages together" shows what is already waiting on other pages, once, before Publish counts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wayShowsWaiting, showWaitingLater, waitingLaterOpens } from '../src/editor/waiting.js';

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

/** A sessionStorage of one tab. */
function tab() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

test('a Save that cannot show what waits leaves a one-time mark, and the next start shows it once', () => {
  // Reloaded for a new layout: the mark is read at the next start, opens the sheet, and is gone.
  const reload = tab();
  showWaitingLater(reload);
  assert.equal(reload.map.size, 1);
  assert.equal(waitingLaterOpens(reload, 'together', 2), true, 'shown at the next start');
  assert.equal(reload.map.size, 0, 'the mark is cleared once used');
  assert.equal(waitingLaterOpens(reload, 'together', 2), false, 'and not shown again');
  // The site settings were not saved: the same mark, the same once; cleared even when nothing is left to show.
  const failed = tab();
  showWaitingLater(failed);
  assert.equal(waitingLaterOpens(failed, 'one', 2), false, 'the way was changed back before the next start');
  assert.equal(failed.map.size, 0);
  showWaitingLater(failed);
  assert.equal(waitingLaterOpens(failed, 'together', 0), false, 'nothing waits elsewhere any more');
  assert.equal(failed.map.size, 0);
  // No mark, or a browser that refuses the storage: nothing opens and nothing throws.
  assert.equal(waitingLaterOpens(tab(), 'together', 2), false);
  const refuses = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  showWaitingLater(refuses);
  assert.equal(waitingLaterOpens(refuses, 'together', 2), false);
  showWaitingLater(null);
  assert.equal(waitingLaterOpens(null, 'together', 2), false);
});

test('Settings: both reloads and a failed site-settings save leave the mark when the sheet was due; the editor reads it once it has started', () => {
  const at = main.indexOf("m.querySelector('#kiln-set-save').onclick");
  const save = main.slice(at, main.indexOf('\n  };\n', at));
  assert.equal((save.match(/if \(uiChanged\) \{ if \(showWaiting\) showWaitingLater\(tabStorage\(\)\); setTimeout\(\(\) => location\.reload\(\), \d+\); \}/g) || []).length, 2, 'both reloads');
  const failed = save.slice(save.lastIndexOf('} catch (err) {'));
  assert.match(failed, /if \(showWaiting\) showWaitingLater\(tabStorage\(\)\);/, 'the failed save');
  const init = main.slice(main.indexOf('async function init()'), main.indexOf("window.addEventListener('beforeunload'"));
  const started = init.indexOf('startedUp = true;');
  const opens = init.indexOf('if (waitingLaterOpens(tabStorage(), way(), otherWaiting().length)) openWaitingSheet();');
  assert.ok(started > 0 && opens > started, 'read once the editor has started');
  assert.equal((main.match(/waitingLaterOpens\(/g) || []).length, 1, 'nothing else reads the mark');
});
