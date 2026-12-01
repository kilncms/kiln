// Waiting edits belong to the person who made them (src/editor/saved-edits.js
// copyIsMine, src/editor/waiting.js waitingPages, and the places in
// src/editor/main.js that count, list, publish and put back waiting edits).
//
// The copies are kept per browser. On a shared computer the next person to
// sign in used to have the last person's unfinished edits counted on their
// Publish button, listed as their own, sent by "Publish all", and put back on
// the page as "your waiting edits".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as saved from '../src/editor/saved-edits.js';
import { waitingPages, pendingKey } from '../src/editor/waiting.js';
import { holdBack, withoutKeys } from '../src/editor/set-sheet.js';

const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
const between = (from, to) => { const a = main.indexOf(from); assert.ok(a >= 0, from); return main.slice(a, main.indexOf(to, a + from.length)); };
const REPO = 'someone/site', NOW = 1_700_000_000_000, SHA = 'a'.repeat(40);
const storage = (items) => {
  const m = new Map(Object.entries(items));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
};
/** A page's saved copy as the editor writes it, made by `by` ('' for a copy from before names were kept). */
function copy(path, by) {
  const record = saved.draftRecord(new Map([['title', { html: 'New words' }], ['intro', { html: 'More' }]]), new Map(), NOW - 3600000);
  return saved.pageRecord(record, { page: { path, url: `/${path}`, title: path, sha: SHA }, more: { title: { was: 'Old words' } }, ...(by ? { by } : {}) });
}

test('a saved copy says who made it, beside its page facts, and keeps saying so when parts of it are published or held back', () => {
  const c = copy('a.html', 'owner:ann');
  assert.equal(c.by, 'owner:ann');
  assert.equal(saved.savedBy(c), 'owner:ann');
  assert.equal(saved.savedBy(JSON.parse(JSON.stringify(c))), 'owner:ann', 'as read back from storage');
  assert.equal(copy('a.html', '').by, undefined, 'nobody known: nothing is written');
  assert.equal(saved.pageRecord({ ...c }, { page: c.page }).by, undefined, 'a name is never carried over from an older copy');
  assert.deepEqual([null, {}, { by: 7 }, { by: '  ' }, { by: 'x'.repeat(500) }].map(saved.savedBy), ['', '', '', '', ''], 'what storage holds is not taken on trust');
  assert.equal(withoutKeys(c, ['title']).by, 'owner:ann');
  assert.equal(holdBack(c, () => true).copy.by, 'owner:ann');
});

test('a copy is the signed-in person\'s own when it names them, names nobody, or nobody is known to be signed in', () => {
  const c = copy('a.html', 'owner:ann');
  assert.equal(saved.copyIsMine(c, 'owner:ann'), true);
  assert.equal(saved.copyIsMine(c, 'owner:Ann'), true, 'a login or an address is the same in capitals');
  assert.equal(saved.copyIsMine(c, 'editor:ann'), false, 'an invited editor of that name is another person');
  assert.equal(saved.copyIsMine(c, 'editor:Bo Lee'), false);
  assert.equal(saved.copyIsMine(copy('a.html', ''), 'editor:Bo Lee'), true, 'made before names were kept: as it always was');
  assert.equal(saved.copyIsMine(c, ''), true, 'not known who is signed in: as it always was');
});

test('the pages with edits waiting leave out a copy another person made in this browser', () => {
  const s = storage({
    [pendingKey(REPO, 'a.html')]: JSON.stringify(copy('a.html', 'owner:ann')),
    [pendingKey(REPO, 'b.html')]: JSON.stringify(copy('b.html', 'editor:Bo Lee')),
    [pendingKey(REPO, 'c.html')]: JSON.stringify(copy('c.html', '')),
  });
  const at = (opts) => waitingPages(s, REPO, { now: NOW, ...opts }).map(p => p.at).sort();
  assert.deepEqual(at({ me: 'editor:Bo Lee' }), ['b.html', 'c.html'], 'the owner\'s unfinished edits are not the editor\'s to publish');
  assert.deepEqual(at({ me: 'owner:ann' }), ['a.html', 'c.html']);
  assert.deepEqual(at({ me: '' }), ['a.html', 'b.html', 'c.html']);
  assert.deepEqual(at({}), ['a.html', 'b.html', 'c.html'], 'asked without a name: every copy, as before');
  assert.equal(s.length, 3, 'nothing is removed: the other person finds their edits when they sign in again');
});

test('the editor counts, lists and publishes only the signed-in person\'s copies, and asks before putting back anyone else\'s', () => {
  // The Publish button's count, the sheet and "Publish all" all read the other pages through otherWaiting.
  assert.ok(between('function otherWaiting()', '\n}\n').includes("waitingPages(localStorage, cfg.repo, { keep: keptFor(way()), me: signedInAs(), except:"));
  for (const fn of ['function setGroups()', 'function setEntries()']) assert.ok(between(fn, '\n}\n').includes('otherWaiting()'), fn);
  // The mark: made from the owner's login or address, or the name an invited editor's sign-in carries; none in the demo.
  const who = between('function signedInAs()', '\n}\n');
  assert.ok(who.includes("return cfg.sandbox ? '' : personMark(mode === 'editor' ? 'editor' : 'owner', state.user);"));
  // Written beside the page facts, also for a page whose file is not known.
  const facts = between('function pageFacts(record)', '\n}\n');
  assert.ok(facts.includes('if (!state.page?.path) return { by: signedInAs() };') && facts.includes('by: signedInAs(),'));
  // On its own page another person's copy is neither put back after "Sign in again" nor on arrival: it is offered with the question.
  const offer = between('function offerPendingRestore()', '\n}\n');
  assert.ok(offer.includes('mine = copyIsMine(stored, signedInAs());'));
  assert.ok(offer.includes('if (back && mine) { restoreSaved(saved, kept, true, false, prior); return; }'));
  assert.ok(offer.includes("if (mine && way() === 'together' && saved.count) { restoreSaved(saved, kept, false, true, prior); return; }"));
  assert.ok(offer.indexOf('if (mine && way()') < offer.indexOf('<h3>Pick up where you left off?</h3>'), 'the question, in the words it always had');
  assert.ok(offer.includes("${mine ? 'You have' : 'Someone else who used this browser left'} ${saved.count} unpublished edit"), 'and it says whose edits they are');
});

test('a kept copy carries a one-way mark of its maker, never the name', () => {
  const { personMark, copyIsMine } = saved;
  const ada = personMark('owner', 'Ada'), club = personMark('owner', 'ada@club.example');
  assert.match(ada, /^p[0-9a-z]{6,12}$/);
  for (const [mark, name] of [[ada, 'ada'], [club, 'club'], [club, '@']]) assert.ok(!mark.toLowerCase().includes(name), 'the name is not in the mark');
  assert.equal(personMark('owner', ' ADA '), ada, 'capitals and outer spaces aside, the same person has the same mark');
  assert.notEqual(personMark('editor', 'Ada'), ada, 'an invited editor of the same name is somebody else');
  assert.notEqual(personMark('owner', 'Adb'), ada);
  for (const nobody of ['', '   ', null, undefined]) assert.equal(personMark('owner', nobody), '', 'nobody known: no mark');
  // The mark is what copyIsMine compares, so a copy is still told apart by person.
  assert.equal(copyIsMine({ by: ada }, ada), true);
  assert.equal(copyIsMine({ by: ada }, personMark('owner', 'Bo')), false);
});


test('with nothing waiting on a page, a copy another person made there stays; the person\'s own goes as before', () => {
  const copy = (by) => JSON.stringify({ ts: NOW, edits: { title: { html: 'Hers' } }, n: 1, ...(by ? { by } : {}) });
  const ada = saved.personMark('editor', 'Ada'), ben = saved.personMark('editor', 'Ben');
  // Ben opened Ada's page and was asked about her edits. He has not answered, and nothing of his waits there.
  assert.equal(saved.emptyPageClears(copy(ada), ben), false);
  // Her own copy goes once nothing of hers waits on the page: published, dropped or undone.
  assert.equal(saved.emptyPageClears(copy(ada), ada), true);
  // A copy from before marks were kept, and a browser with nobody known to be signed in: as before.
  assert.equal(saved.emptyPageClears(copy(''), ben), true);
  assert.equal(saved.emptyPageClears(copy(ada), ''), true);
  assert.equal(saved.emptyPageClears(null, ben), true);
  assert.equal(saved.emptyPageClears('not a copy', ben), true);
  // The editor asks this before it removes the copy of a page with nothing waiting.
  const save = between('function savePendingToStorage()', '\nfunction ');
  assert.ok(save.includes('if (!record) { if (emptyPageClears(localStorage.getItem(pendingStorageKey()), signedInAs())) localStorage.removeItem(pendingStorageKey()); return; }'), 'savePendingToStorage removes a copy with nothing waiting only when emptyPageClears says so');
});
