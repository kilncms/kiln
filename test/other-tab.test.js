// Two tabs, one person: another tab's "published" notice, and "Publish all" pressed after the list changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { otherTabClears, noticeValues, setSeen, SET_CHANGED_TEXT } from '../src/editor/set-sheet.js';
import { openSetSheet } from '../src/editor/publish-sheet.js';

const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
const between = (from, to) => { const a = main.indexOf(from); return main.slice(a, main.indexOf(to, a)); };

const PAGE = 'kiln_pending:o/r:/about.html';

test('the race: tab 2 publishes a part while tab 1 is typing in it again; tab 1 keeps the newer words waiting', () => {
  // Tab 1 staged "Hello", the saved copy holds "Hello", and the person is typing again: the open box reads "Hello there".
  const mine = new Map([['hero', { html: 'Hello there' }], ['intro', { html: 'Intro' }]]);
  // Tab 2 read the copy before tab 1 saved the new words, and published "Hello" and "Intro".
  const said = { how: 'published', pages: { [PAGE]: ['hero', 'intro'] }, values: { [PAGE]: { hero: { html: 'Hello' }, intro: { html: 'Intro' } } } };
  assert.deepEqual(otherTabClears(said, PAGE, mine), ['intro'], 'only the part whose words here are the ones that went');
  // Had nothing been typed since, both go.
  assert.deepEqual(otherTabClears(said, PAGE, new Map([['hero', { html: 'Hello' }], ['intro', { html: 'Intro' }]])), ['hero', 'intro']);
});

test('another tab\'s notice unstages nothing it carries no value for, and nothing of another page', () => {
  const mine = new Map([['hero', { html: 'Hello' }]]);
  assert.deepEqual(otherTabClears({ pages: { [PAGE]: ['hero'] } }, PAGE, mine), [], 'a notice from an older editor, without values');
  assert.deepEqual(otherTabClears({ pages: { [PAGE]: ['hero'] }, values: { [PAGE]: {} } }, PAGE, mine), []);
  assert.deepEqual(otherTabClears({ pages: { other: ['hero'] }, values: { other: { hero: { html: 'Hello' } } } }, PAGE, mine), []);
  assert.deepEqual(otherTabClears({ pages: { [PAGE]: ['gone', 7] }, values: { [PAGE]: { gone: { html: 'x' } } } }, PAGE, mine), [], 'not waiting here');
  assert.deepEqual(otherTabClears(null, PAGE, mine), []);
  assert.deepEqual(otherTabClears('nonsense', PAGE, null), []);
  // Attributes compare as whole values too.
  const link = new Map([['cta', { attrs: { href: '/new' } }]]);
  assert.deepEqual(otherTabClears({ pages: { [PAGE]: ['cta'] }, values: { [PAGE]: { cta: { attrs: { href: '/old' } } } } }, PAGE, link), []);
});

test('the notice carries each value that went', () => {
  assert.deepEqual(noticeValues({ a: { html: 'A' }, b: { html: 'B' } }, ['a', 'c']), { a: { html: 'A' } });
  assert.deepEqual(noticeValues(null, ['a']), {});
  const tell = between('function tellOtherTabs(', '\n}\n');
  assert.match(tell, /JSON\.stringify\(\{ ts, how, pages, values \}\)/);
  assert.match(tell, /localStorage\.removeItem\(setDoneKey\(\)\)/, 'the values are not left in storage');
  const after = between('async function afterSet(', '\n}\n');
  assert.match(after, /values\[e\.key\] = noticeValues\(e\.copy\.edits, keys\)/);
  assert.match(after, /values\[here\.key\] = noticeValues\(here\.copy\?\.edits, hereKeys\)/);
  assert.match(after, /tellOtherTabs\(told, 'published', values\)/);
  for (const name of ['function dropSavedKey(', 'async function askDropPage(']) assert.match(between(name, '\n}\n'), /tellOtherTabs\([^\n]*'dropped', \{ \[p\.key\]: noticeValues\(/);
  const hear = between('function onOtherTabStorage(', '\n}\n');
  assert.match(hear, /otherTabClears\(said, pendingStorageKey\(\), withOpenBox\(state\.pending\)\)/, 'compared with the words in a box still open');
  assert.match(hear, /if \(kept\) savePendingToStorage\(\);/, 'the newer words are written back to the saved copy');
});

test('what the set sheet shows changes with any page, part or value, not with a time', () => {
  const a = [{ key: 'k1', at: 1, path: 'a.html', copy: { ts: 1, edits: { x: { html: 'One' } } } }];
  const b = [{ key: 'k1', at: 2, path: 'a.html', copy: { ts: 9, edits: { x: { html: 'One' } } } }];
  assert.equal(setSeen(a), setSeen(b));
  assert.notEqual(setSeen(a), setSeen([{ ...a[0], copy: { edits: { x: { html: 'One, and more' } } } }]));
  assert.notEqual(setSeen(a), setSeen([...a, { key: 'k2', path: 'b.html', copy: { edits: { y: { html: 'Two' } } } }]));
  assert.notEqual(setSeen(a), setSeen([]));
  assert.match(between('function openWaitingSheet(', '\n}\n'), /seen: \(\) => setSeen\(setEntries\(\)\)/);
});

// A small stand-in for the page, enough for the set sheet.
function fakeEl() {
  const e = { children: [], style: {}, dataset: {}, hidden: false, disabled: false, textContent: '', value: '', isConnected: true, on: {},
    classList: { add() {}, remove() {} }, setAttribute() {}, focus() {},
    append(...c) { e.children.push(...c); }, addEventListener(t, f) { (e.on[t] ||= []).push(f); },
    click() { return Promise.all((e.on.click || []).map(f => f())); } };
  return e;
}

test('"Publish all" pressed after another tab changed what is waiting draws the list again and sends nothing; the next press sends', async () => {
  globalThis.document = { createElement: () => fakeEl() };
  try {
    const parts = { '#kiln-ss-title': fakeEl(), '#kiln-ss-list': fakeEl(), '#kiln-ss-go': fakeEl(), '#kiln-ss-only': fakeEl(), '#kiln-ss-note': fakeEl(),
      '#kiln-ss-say': fakeEl(), '.kiln-modal-card': fakeEl(), '.kiln-modal-actions [data-close]': fakeEl(), '[data-close]': fakeEl() };
    const m = fakeEl();
    m.querySelector = (q) => parts[q] || null;
    let waiting = [{ key: 'k1', path: 'a.html', copy: { edits: { x: { html: 'One' } } } }];
    let drawn = 0;
    const sent = [];
    openSetSheet({
      modal: () => m, note: '',
      groups: () => { drawn++; return waiting.map(w => ({ id: w.key, title: w.path, items: [] })); },
      label: () => `Publish ${waiting.length}`, limit: () => '', only: () => false,
      seen: () => setSeen(waiting),
      publishAll: async () => { sent.push(waiting.map(w => w.path)); return true; },
      onlyThis: () => {},
    });
    assert.equal(drawn, 1);
    // Another tab adds a page while the sheet is open.
    waiting = [...waiting, { key: 'k2', path: 'b.html', copy: { edits: { y: { html: 'Two' } } } }];
    await parts['#kiln-ss-go'].click();
    assert.deepEqual(sent, [], 'nothing goes that was not shown');
    assert.equal(drawn, 2, 'the list is drawn again');
    assert.equal(parts['#kiln-ss-say'].textContent, SET_CHANGED_TEXT);
    assert.equal(parts['#kiln-ss-go'].textContent, 'Publish 2');
    await parts['#kiln-ss-go'].click();
    assert.deepEqual(sent, [['a.html', 'b.html']], 'the second press sends what is shown');
  } finally { delete globalThis.document; }
});
