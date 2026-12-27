// What a waiting edit was made against is kept from when it was made (src/editor/before.js), so a page
// loaded again with its edits put back never publishes over words someone else published meanwhile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priorFacts, carried, keepWaiting, factsSha, changedUnder, changedSinceLook, CHANGED_JUST_NOW, reviewed } from '../src/editor/before.js';
import { pageRecord } from '../src/editor/saved-edits.js';
import { planSet } from '../src/editor/publish-set.js';
import { repoInMemory } from './repo-in-memory.js';
import { commitFresh } from '../src/github.js';
import { menuPages } from '../src/editor/menu-save.js';
import { patient, WAITS } from '../src/github.js';
import { applyEdits } from '../src/engine.js';
import { said, whyNot } from '../src/editor/plain-failure.js';

const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40);
const piece = (a, b) => { const i = main.indexOf(a); assert.ok(i >= 0, a); return main.slice(i, main.indexOf(b, i)); };

const stored = {
  edits: { about_headline: { html: 'Mine' }, team: { html: '<li>Ann</li><li>Bo</li>' } },
  source: { 'src/content/a.md#title': { value: 'T' } },
  ts: 1,
  page: { path: 'en/about.html', url: '/en/about.html', title: 'About', sha: OLD },
  more: { about_headline: { was: 'About' }, team: { was: '<li>Ann</li>', base: '<li>Ann</li>' } },
  sourceWas: { 'src/content/a.md#title': 'Old title' },
};

test('priorFacts reads what a kept copy says its edits were made against', () => {
  const p = priorFacts(stored);
  assert.equal(p.path, 'en/about.html');
  assert.equal(p.sha, OLD);
  assert.deepEqual(carried(p, 'about_headline'), { was: 'About' });
  assert.deepEqual(carried(p, 'team'), { was: '<li>Ann</li>', base: '<li>Ann</li>' });
  assert.equal(p.sourceWas['src/content/a.md#title'], 'Old title');
  assert.equal(carried(p, 'nothing_here'), null);
  // A copy from an editor before these facts were kept, or one that names no file, says nothing.
  assert.equal(priorFacts({ edits: stored.edits, ts: 1 }), null);
  assert.equal(priorFacts({ ...stored, page: { path: '../x' } }), null);
  assert.equal(priorFacts(null), null);
});

test('keepWaiting keeps only the parts still waiting', () => {
  const p = priorFacts(stored);
  const left = keepWaiting(p, { team: { html: 'x' } }, {});
  assert.deepEqual(Object.keys(left.more), ['team']);
  assert.deepEqual(left.sourceWas, {});
  assert.equal(keepWaiting(p, {}, {}), null, 'nothing waiting: nothing kept');
  assert.equal(keepWaiting(null, { team: {} }, {}), null);
});

test('factsSha keeps the older version while an edit rests on it', () => {
  const p = priorFacts(stored);
  assert.equal(factsSha(p, 'en/about.html', NEW), OLD);
  assert.equal(factsSha(null, 'en/about.html', NEW), NEW);
  assert.equal(factsSha(p, 'fi/about.html', NEW), NEW, 'another page');
  assert.equal(factsSha({ ...p, more: {} }, 'en/about.html', NEW), NEW, 'no edit rests on it any more');
});

test('without a put-back edit, the check is the one a one-page publish always made', () => {
  const values = () => ({ about_headline: 'Theirs', other: 'Same' });
  assert.deepEqual(changedUnder({ keys: ['about_headline'], freshSha: NEW, freshValues: () => { throw new Error('not read'); }, pageSha: NEW, baseline: { about_headline: 'About' } }), [], 'nothing changed under us');
  assert.deepEqual(changedUnder({ keys: ['about_headline'], freshSha: NEW, freshValues: values, pageSha: OLD, baseline: { about_headline: 'About' } }), ['about_headline']);
  assert.deepEqual(changedUnder({ keys: ['other'], freshSha: NEW, freshValues: values, pageSha: OLD, baseline: { other: 'Same' } }), [], 'their change is to another part');
});

test('an edit put back after a reload is compared with what it was made against (the defect found on staging)', () => {
  // I changed the heading while it read "About". Someone else published "About THEIRS". I reloaded:
  // the page now reads theirs and its version is the newest, and my edit was put back.
  const prior = priorFacts(stored);
  const freshValues = () => ({ about_headline: 'About THEIRS' });
  const got = changedUnder({ keys: ['about_headline'], freshSha: NEW, freshValues, pageSha: NEW, baseline: { about_headline: 'About THEIRS' }, prior });
  assert.deepEqual(got, ['about_headline'], 'asked, not written over');
  // Nobody changed it: the put-back edit rests on the same words the page reads, and nothing is asked.
  assert.deepEqual(changedUnder({ keys: ['about_headline'], freshSha: NEW, freshValues: () => ({ about_headline: 'About' }), pageSha: NEW, baseline: { about_headline: 'About' }, prior }), []);
});

test('"Reload & review": what was shown becomes what the edits rest on, so the question does not come back', () => {
  const prior = priorFacts(stored);
  const after = reviewed(prior, { path: 'en/about.html', sha: NEW, keys: ['about_headline'], values: { about_headline: 'About THEIRS' } });
  assert.equal(carried(after, 'about_headline').was, 'About THEIRS');
  assert.deepEqual(carried(after, 'team'), { was: '<li>Ann</li>', base: '<li>Ann</li>' }, 'the other parts keep theirs');
  assert.equal(after.sha, NEW);
  assert.deepEqual(changedUnder({ keys: ['about_headline'], freshSha: NEW, freshValues: () => ({ about_headline: 'About THEIRS' }), pageSha: NEW, baseline: { about_headline: 'About THEIRS' }, prior: after }), []);
  // With nothing put back before, the reviewed parts are all it holds.
  const fresh = reviewed(null, { path: 'en/about.html', sha: NEW, keys: ['about_headline'], values: { about_headline: 'T' } });
  assert.deepEqual(Object.keys(fresh.more), ['about_headline']);
});

test('the editor keeps and uses these facts in both publish paths', () => {
  const between = (a, b) => { const i = main.indexOf(a); assert.ok(i >= 0, a); return main.slice(i, main.indexOf(b, i)); };
  const facts = between('function pageFacts(record)', '\n}\n');
  assert.ok(facts.includes('keepWaiting(priorHere(), record.edits, record.source)'), 'pageFacts starts from what came back');
  assert.ok(facts.includes('carried(prior, key)') && facts.includes('factsSha(prior, state.page.path, state.page.sha)'));
  const offer = between('function offerPendingRestore()', '\n}\n');
  assert.ok(offer.includes('prior = priorFacts(stored)'), 'read when the copy is read, before any answer');
  assert.equal((offer.match(/restoreSaved\([^)]*prior\)/g) || []).length, 4, 'every way of putting edits back carries it, closing the question without an answer too');
  const restore = between('async function restoreSaved(', '\n}\n');
  assert.ok(restore.indexOf('state.before = prior') > restore.indexOf("n.classList.add('kiln-modified')"), 'set once the edits are staged again');
  const save = between('function savePendingToStorage()', '\n}\n');
  assert.ok(save.includes('state.before = record ? keepWaiting(priorHere(), record.edits, record.source) : null'));
  const confirm = between('async function confirmOverwrites(', '\n}\n');
  assert.ok(confirm.includes('changedUnder({') && confirm.includes('prior: priorHere()'), 'a one-page publish compares the same way');
  assert.ok(confirm.includes('state.before = reviewed(priorHere()'), '"Reload & review" keeps what was shown');
});

test('an edit put back from a copy with no file version keeps none, so a set still asks about someone else\'s words', async () => {
  // A copy has no version after a publish whose read-back failed. The edit in it still rests on "Old".
  const kept = { ts: 1, edits: { headline: { html: 'Mine' } }, more: { headline: { was: 'Old' } }, page: { path: 'a.html' } };
  const prior = priorFacts(kept);
  assert.equal(prior.sha, null);
  const sha = factsSha(prior, 'a.html', NEW);
  assert.equal(sha, null, 'this newer reading\'s version is not written beside what the older copy said');
  assert.equal(factsSha({ ...prior, more: {} }, 'a.html', NEW), NEW, 'with no edit resting on the copy, this reading\'s version');

  // The copy as the page writes it again, and the set that publishes it: the file holds someone else's words now.
  const copy = pageRecord({ ts: 2, edits: kept.edits }, { page: { path: 'a.html', sha }, more: prior.more });
  assert.equal(copy.page.sha, undefined);
  const text = '<!doctype html>\n<html><body><h1 data-cms="headline">Theirs</h1></body></html>';
  const plan = await planSet({ copies: [copy], files: new Map([['a.html', NEW]]), read: async () => text });
  assert.deepEqual(plan.conflicts.map(c => [c.key, c.was, c.theirs, c.mine]), [['headline', 'Old', 'Theirs', 'Mine']]);
  assert.deepEqual(plan.files, [], 'nothing is written over them without the question');
});

test('words published between the look and the write are never written over', () => {
  const keys = ['price'];
  // The look found $4 and nothing to ask about; by the time of the write the file says $5.
  assert.deepEqual(changedSinceLook({ keys, seen: { price: '$4' }, now: { price: '$5' }, baseline: { price: '$4' } }), ['price']);
  assert.deepEqual(changedSinceLook({ keys, seen: { price: '$4' }, now: { price: '$4', hours: 'new' }, baseline: { price: '$4' } }), [], 'their change is to another part');
  // "Publish mine anyway": what was shown is agreed to, and only that.
  assert.deepEqual(changedSinceLook({ keys, seen: { price: '$5' }, now: { price: '$5' }, baseline: { price: '$4' } }), []);
  assert.deepEqual(changedSinceLook({ keys, seen: { price: '$5' }, now: { price: '$6' }, baseline: { price: '$4' } }), ['price']);
  // The look could not be made (no answer): the write compares with what the page was loaded with, or what the edit rests on.
  assert.deepEqual(changedSinceLook({ keys, now: { price: '$5' }, baseline: { price: '$4' } }), ['price']);
  assert.deepEqual(changedSinceLook({ keys, now: { price: '$4' }, sameFile: true, baseline: { price: '$4' } }), []);
  assert.deepEqual(changedSinceLook({ keys, now: { price: '$5' }, sameFile: true, baseline: { price: '$5' }, prior: { path: 'a.html', more: { price: { was: '$4' } } } }), ['price']);
  // A part this publish itself marks is not in the file yet.
  assert.deepEqual(changedSinceLook({ keys: ['new_part'], seen: {}, now: { price: '$4' }, baseline: {} }), []);
  assert.equal(whyNot(said(CHANGED_JUST_NOW)), CHANGED_JUST_NOW, 'said as it stands');
  const publish = piece('async function publishNow(', '\n}\n');
  assert.ok(publish.indexOf('changedSinceLook({') > publish.indexOf('result = await editFile('), 'asked inside the write, of the text that is written over');
  assert.ok(publish.indexOf('changedSinceLook({') < publish.indexOf('textBefore = text;'));
});

test('a shared part goes into every page as the pages are when it is written', async () => {
  // publishPartials itself, out of the editor, on a repository somebody else publishes to meanwhile.
  const body = piece('async function publishPartials(', '\n}\n') + '\n}';
  const foot = (words, more = '') => `<html><body>${more}<footer data-cms-partial="foot"><p data-cms="foot_hours">${words}</p></footer></body></html>`;
  const repo = repoInMemory({ 'index.html': foot('Mon to Fri'), 'menu.html': foot('Mon to Fri', '<p data-cms="soup">Soup $4</p>'), 'plain.html': '<html><body><p>None.</p></body></html>' });
  let done = false;
  repo.beforeEach(({ method, path }) => { if (!done && method === 'POST' && path.endsWith('/git/trees')) { done = true; repo.publish('menu.html', foot('Mon to Fri', '<p data-cms="soup">Soup $5</p>')); } });
  const run = new Function('state', 'cfg', 'commitFresh', 'applyEdits', 'menuPages', 'patient', 'WAITS', 'setStatus', 'editsForFile', `${body}; return publishPartials;`)({ gh: repo.gh }, { repo: 'o/r', branch: 'main' }, commitFresh, applyEdits, menuPages, patient, WAITS, () => {}, (text, edits) => edits);
  await run([{ key: 'foot_hours', html: 'Every day' }]);
  assert.equal(repo.live().get('menu.html'), foot('Every day', '<p data-cms="soup">Soup $5</p>'), 'the new price stays');
  assert.equal(repo.live().get('index.html'), foot('Every day'));
  assert.equal([...repo.commits.values()].filter(c => c.message === 'Update shared content on 2 pages (via Kiln)').length, 2, 'worked out twice, live once');
  // A site of more pages than one change holds: every page has it, and a byte order mark stays.
  const big = repoInMemory(Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`p${i}.html`, (i === 129 ? '\ufeff' : '') + foot('Mon to Fri')])));
  await new Function('state', 'cfg', 'commitFresh', 'applyEdits', 'menuPages', 'patient', 'WAITS', 'setStatus', 'editsForFile', `${body}; return publishPartials;`)({ gh: big.gh }, { repo: 'o/r', branch: 'main' }, commitFresh, applyEdits, menuPages, patient, WAITS, () => {}, (text, edits) => edits)([{ key: 'foot_hours', html: 'Every day' }]);
  assert.equal([...big.live().values()].filter(t => t.includes('Every day')).length, 130);
  assert.equal(big.live().get('p129.html'), '\ufeff' + foot('Every day'));
});
