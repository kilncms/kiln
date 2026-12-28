// "Waiting on other pages": the sheet's words and sorting (src/editor/set-sheet.js),
// the set's commit message and History line (src/editor/firstrun.js), and the
// one reader of a saved copy in publish-set.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDITOR_SET_PAGES_MAX, waitingItemLabel, editedAgo, setLabel, dropPageCopy, HELD_TEXT, editorLimitText, firstPagesLabel,
  overText, blockedText, setDoneText, holdBack, withoutKeys, copyPath, canJoinSet, firstPages, sentKeys, setClears, setDropped,
} from '../src/editor/set-sheet.js';
import { readFileSync } from 'node:fs';
import * as sheetAll from '../src/editor/set-sheet.js';
import { setCommitMessage, setCommitLine, editCommitMessage } from '../src/editor/firstrun.js';
import { planSet } from '../src/editor/publish-set.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SHA = 'a'.repeat(40);

test('the menu item counts pages', () => {
  assert.equal(waitingItemLabel(4), 'Waiting on other pages (4)');
  assert.equal(waitingItemLabel(1), 'Waiting on other pages (1)');
});

test('how long ago a page was edited', () => {
  assert.equal(editedAgo(10 * 1000), 'edited just now');
  assert.equal(editedAgo(MIN), 'edited 1 minute ago');
  assert.equal(editedAgo(5 * MIN), 'edited 5 minutes ago');
  assert.equal(editedAgo(3 * HOUR), 'edited 3 hours ago');
  assert.equal(editedAgo(DAY + HOUR), 'edited yesterday');
  assert.equal(editedAgo(2 * DAY + 1), 'edited 2 days ago');
  assert.equal(editedAgo(null), '');
  assert.equal(editedAgo(-5), '');
});

test('the main button carries edits and pages', () => {
  assert.equal(setLabel({ edits: 7, pages: 3 }), 'Publish 7 edits on 3 pages');
  assert.equal(setLabel({ edits: 1, pages: 2 }), 'Publish 1 edit on 2 pages');
  assert.equal(setLabel({ edits: 2, pages: 1 }), 'Publish 2 edits');
});

test('dropping a page asks first, in plain words', () => {
  const c = dropPageCopy(2, 'About us');
  assert.equal(c.body, 'Discard the 2 waiting changes on About us? They have not been published.');
  assert.equal(c.cancel, 'Keep them');
  assert.equal(c.go, 'Discard');
  assert.equal(dropPageCopy(1, '').body, 'Discard the waiting change on this page? It has not been published.');
});

test('limits and blocks are said in full sentences, with no dash as punctuation', () => {
  assert.equal(EDITOR_SET_PAGES_MAX, 20);
  assert.equal(editorLimitText(), 'Kiln publishes 20 pages at a time for an invited editor. Publish these 20 first, then the rest.');
  assert.equal(firstPagesLabel(100), 'Publish these 100 first');
  assert.match(overText({ what: 'files', count: 130, max: 100 }), /Publish these 100 first/);
  assert.match(overText({ what: 'pictures', count: 25, max: 20 }), /20 new pictures/);
  assert.equal(overText(null), '');
  assert.match(blockedText([{ path: 'a.html', key: 'menu', reason: 'list' }], () => 'Our menu'), /A list on Our menu cannot/);
  assert.match(blockedText([{ path: 'img/x.png', key: null, reason: 'picture' }]), /x\.png/);
  for (const t of [editorLimitText(), HELD_TEXT, setDoneText({ pages: 3, left: [{ reason: 'part_gone' }] })]) assert.doesNotMatch(t, / [-–—] /);
});

test('the done line says what went and what is still waiting', () => {
  assert.equal(setDoneText({ pages: 3 }), 'Published 3 pages as one change. The site is rebuilding once.');
  assert.equal(setDoneText({ pages: 3, left: [{ path: 'a.html', key: 'x', reason: 'part_gone' }] }),
    'Published 3 pages as one change. 1 edit is still waiting: the part it changed is no longer on the page.');
  assert.equal(setDoneText({ pages: 1, left: [{ reason: 'part_gone' }, { reason: 'page_gone' }] }), 'Published 1 page as one change. 2 edits are still waiting.');
  assert.match(setDoneText({ pages: 0 }), /already read that way/);
});

test('a value that fails the check is held back and stays waiting; the rest goes', () => {
  const saved = { ts: 1, edits: { a: { html: 'Hello' }, b: { html: '<img src=x onerror=alert(1)>' }, c: { attrs: { href: 'javascript:alert(1)' } }, d: { attrs: { href: '/about' } } },
    source: { 'x.md#title': { value: 'T' } }, page: { path: 'a.html' } };
  const safe = (html) => !/onerror|<script/i.test(String(html ?? ''));
  const { copy, held } = holdBack(saved, safe);
  assert.deepEqual(held.sort(), ['b', 'c']);
  assert.deepEqual(Object.keys(copy.edits).sort(), ['a', 'd']);
  assert.equal(copy.source, undefined, 'a content-file edit is never in a set in this step');
  assert.equal(saved.edits.b.html.includes('onerror'), true, 'the saved copy itself is not changed');
  assert.equal(holdBack({ ts: 1, edits: { b: { html: '<script>x</script>' } } }, safe).copy, null);
  assert.equal(holdBack({ edits: { a: { html: 'x' } } }, () => { throw new Error('no'); }).held[0], 'a', 'a check that throws holds the value back');
  assert.equal(holdBack(null, safe).copy, null);
});

test('what was published comes out of a saved copy, and nothing else', () => {
  const saved = { ts: 5, n: 3, edits: { a: { html: '1' }, b: { html: '2' } }, more: { a: { was: '0' }, b: { was: '9' } }, page: { path: 'a.html' } };
  const out = withoutKeys(saved, ['a']);
  assert.deepEqual(out.edits, { b: { html: '2' } });
  assert.deepEqual(out.more, { b: { was: '9' } });
  assert.equal(out.n, undefined, 'the old number no longer counts what is left');
  assert.deepEqual(out.page, { path: 'a.html' });
  assert.equal(withoutKeys(saved, ['a', 'b']), null);
  assert.ok(withoutKeys({ ...saved, source: { r: { value: 'x' } } }, ['a', 'b']), 'a content-file edit stays waiting');
});

test('which pages go, and whether this page can join', () => {
  assert.equal(copyPath({ edits: {}, page: { path: 'de/about.html' } }), 'de/about.html');
  assert.equal(copyPath({ edits: {}, page: { path: '../x.html' } }), null);
  assert.equal(canJoinSet({ path: 'a.html' }), true);
  assert.equal(canJoinSet({ path: 'a.html', structural: 1 }), false);
  assert.equal(canJoinSet({ path: 'a.html', restoring: true }), false);
  assert.equal(canJoinSet({ path: 'a.html', source: 2 }), false);
  assert.equal(canJoinSet({ path: null }), false);
  const pages = Array.from({ length: 25 }, (_, i) => ({ path: `p${i}.html` }));
  assert.equal(firstPages(pages, 20).length, 20);
  assert.equal(firstPages(pages, 20)[0], 'p0.html');
  assert.equal(firstPages([{ path: 'a' }, { path: 'a' }, { path: null }], null).length, 1);
});

test('the commit message: the note first, else "Publish N pages together", then a line a page', () => {
  const pages = [{ path: 'de/about.html', keys: ['hero_title', 'hero_text'] }, { path: 'index.html', keys: ['intro'] }];
  assert.equal(setCommitMessage('', pages), 'Publish 2 pages together (via Kiln)\n\nEdit de/about.html: hero_title, hero_text\nEdit index.html: intro');
  assert.equal(setCommitMessage('Spring prices (via Kiln)', pages).split('\n')[0], 'Spring prices (via Kiln)');
  assert.match(setCommitMessage('', [...pages, { path: 'c.html', keys: [] }]), /Edit c\.html: shared part$/);
});

test('History reads a set as "Published with N other pages"', () => {
  const pages = Array.from({ length: 30 }, (_, i) => ({ path: `p${i}.html`, keys: ['x'] }));
  assert.equal(setCommitLine(setCommitMessage('', pages)), 'Published with 29 other pages');
  assert.equal(setCommitLine(setCommitMessage('Spring prices (via Kiln)', pages)), 'Published with 29 other pages: Spring prices');
  assert.equal(setCommitLine('Publish 2 pages together (via Kiln)'), 'Published with 1 other page', 'the first line alone is enough');
  assert.equal(setCommitLine(editCommitMessage('a.html', ['x'])), null, 'a one-page publish reads as it did');
  assert.equal(setCommitLine('Upload 2 files (via Kiln)'), null);
  assert.equal(setCommitLine(setCommitMessage('Note (via Kiln)', pages.slice(0, 1))), null, 'one page is not a set');
});

test('a saved copy with no version of its file is compared part by part, never taken as unchanged', async () => {
  const text = '<h1 data-cms="t">Theirs now</h1>';
  const copy = { ts: 1, edits: { t: { html: 'Mine' } }, more: { t: { was: 'Before' } }, page: { path: 'a.html' } };
  const files = new Map([['a.html', SHA]]);
  const plan = await planSet({ copies: [copy], files, read: async () => text });
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.files.length, 0);
  // the same copy with a version that matches the file: the person saw this file, nothing to compare
  const same = await planSet({ copies: [{ ...copy, page: { path: 'a.html', sha: SHA } }], files, read: async () => text });
  assert.equal(same.conflicts.length, 0);
  assert.equal(same.files.length, 1);
  // a tampered version (not a sha) is not read as one
  const bad = await planSet({ copies: [{ ...copy, page: { path: 'a.html', sha: 'x' } }], files: new Map([['a.html', 'x']]), read: async () => text });
  assert.equal(bad.conflicts.length, 1);
});

test('after a set, the older of two edits to one shared part stops waiting with the newer one, and is not asked about at the next publish', async () => {
  const html = (words) => `<!doctype html>\n<html><body><header><p data-cms="tagline">${words}</p></header><h1 data-cms="title">Title</h1></body></html>`;
  const texts = { 'a.html': html('Old words'), 'b.html': html('Old words') };
  const copy = (path, words, ts) => ({ ts, edits: { tagline: { html: words } }, more: { tagline: { was: 'Old words', shared: true } }, page: { path, sha: SHA } });
  const kept = { 'a.html': copy('a.html', 'older words', 1000), 'b.html': copy('b.html', 'newer words', 2000) };
  const plan = await planSet({ copies: Object.values(kept), files: new Map([['a.html', SHA], ['b.html', SHA]]), read: async (p) => texts[p] });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.dropped, [{ path: 'a.html', key: 'tagline', reason: 'older' }]);
  assert.deepEqual(plan.files.map(f => f.path).sort(), ['a.html', 'b.html']);
  assert.ok(plan.files.every(f => f.text.includes('newer words')), 'the newer words went to both pages');

  // What the editor clears after the set (main.js afterSet): both copies, the older edit with the newer.
  const clear = setClears(plan);
  assert.deepEqual([clear.get('a.html'), clear.get('b.html')], [['tagline'], ['tagline']]);
  const left = Object.entries(kept).map(([path, c]) => withoutKeys(c, sentKeys(c, c, clear.get(path) || []))).filter(Boolean);
  assert.deepEqual(left, [], 'nothing is still counted on the Publish button');

  // The next publish finds nothing to ask about the person's own newer words.
  for (const f of plan.files) texts[f.path] = f.text;
  const NEXT = 'c'.repeat(40);
  const again = await planSet({ copies: left, files: new Map([['a.html', NEXT], ['b.html', NEXT]]), read: async (p) => texts[p] });
  assert.deepEqual([again.conflicts, again.files], [[], []]);
});

test('what a set clears: the parts published, those dropped for theirs or for a newer edit, and nothing that was left waiting', () => {
  const res = {
    published: [{ path: 'a.html', keys: ['title', 'intro'] }],
    dropped: [{ path: 'a.html', key: 'lede', reason: 'theirs' }, { path: 'b.html', key: 'tagline', reason: 'older' }, { path: 'b.html', key: 'odd', reason: 'something else' }],
    left: [{ path: 'c.html', key: 'title', reason: 'part_gone' }],
  };
  assert.deepEqual([...setClears(res)], [['a.html', ['title', 'intro', 'lede']], ['b.html', ['tagline']]]);
  assert.deepEqual([...setClears(null)], []);
  assert.deepEqual([{ reason: 'theirs' }, { reason: 'older' }, { reason: 'page_gone' }, null].map(d => setDropped(d)), [true, true, false, false]);
  // The newer edit could not go (its page is gone): the older one waits with it, and no words are lost.
  const stuck = { published: [], dropped: [{ path: 'a.html', key: 'tagline', reason: 'older' }], left: [{ path: 'gone.html', key: 'tagline', reason: 'page_gone' }] };
  assert.deepEqual([...setClears(stuck)], []);
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const after = main.slice(main.indexOf('async function afterSet('), main.indexOf('function onOtherTabStorage('));
  assert.ok(after.includes('const clear = setClears(res);'), 'afterSet clears by the one rule');
  assert.ok(after.includes('res.dropped.filter(d => setDropped(d, res.left) && d.path === state.page.path)'), 'and the open page shows the words the file holds');
  assert.ok(!after.includes("d.reason === 'theirs'"), 'no second rule of its own');
});

test('a shared part that takes a set over the limit is said as that, and the way on is the pages without it', async () => {
  assert.equal(sheetAll.sharedOverText({ what: 'files', count: 37, max: 20 }, true),
    'Kiln publishes 20 pages at a time for an invited editor, and a part shared across pages would change 37. Publish that part from its own page with “Only this page”.');
  assert.equal(sheetAll.sharedOverText({ what: 'files', count: 104, max: 100 }, false),
    'Kiln publishes 100 pages at a time, and a part shared across pages would change 104. Publish that part from its own page with “Only this page”.');

  // 25 pages carry the shared part; the set holds two pages, and one of them changed it.
  const html = (i) => `<!doctype html>\n<html><body><p data-cms="tagline">Old words</p><h1 data-cms="title">Title ${i}</h1></body></html>`;
  const texts = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`p${i}.html`, html(i)]));
  const files = new Map(Object.keys(texts).map(p => [p, SHA]));
  const entries = [
    { path: 'p0.html', copy: { ts: 2, edits: { tagline: { html: 'New words' } }, more: { tagline: { was: 'Old words', shared: true } }, page: { path: 'p0.html', sha: SHA } } },
    { path: 'p1.html', copy: { ts: 1, edits: { title: { html: 'New title' } }, more: { title: { was: 'Title 1' } }, page: { path: 'p1.html', sha: SHA } } },
  ];
  const plan = (list) => planSet({ copies: list.map(e => e.copy), files, read: async (p) => texts[p], maxFiles: EDITOR_SET_PAGES_MAX });
  assert.deepEqual((await plan(entries)).over, { what: 'files', count: 25, max: 20 });
  assert.deepEqual((await plan(entries.slice(0, 1))).over, { what: 'files', count: 25, max: 20 }, 'fewer pages change nothing: the offer that was made before');
  const withShared = sheetAll.sharedPagePaths(entries);
  assert.deepEqual(withShared, ['p0.html']);
  const rest = await plan(entries.filter(e => !withShared.includes(e.path)));
  assert.deepEqual([rest.ok, rest.files.map(f => f.path)], [true, ['p1.html']], 'the other pages can go');
  assert.deepEqual(sheetAll.sharedPagePaths([{ path: 'x.html', copy: { edits: { a: { html: 'b' } } } }, null]), []);

  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const run = main.slice(main.indexOf('async function runSet('), main.indexOf('async function afterSet('));
  assert.ok(run.includes("if (res.over.what === 'files') {") && run.includes("ui.stop(sharedOverText(res.over, mode === 'editor'),"));
  assert.ok(run.includes("{ label: 'Publish the other pages', run: (n, u) => runSet(n, u, answers, [...skip, ...withShared], max) }"));
});

test('words beside the site\'s own map or video go with "Publish all" from another page, checked against that page\'s file', async () => {
  const { planSet } = await import('../src/editor/publish-set.js');
  const map = '<iframe src="https://maps.example/hall"></iframe>', bad = '<iframe src="https://evil.example/"></iframe>';
  const frames = (h) => String(h ?? '').match(/<iframe[^>]*>/g) || [];
  const may = (html, was) => frames(html).every(f => frames(was).includes(f));
  const saved = (html, was) => ({ ts: 1, page: { path: 'b.html' }, edits: { t: { html } }, more: { t: { was } } });
  assert.deepEqual(holdBack(saved(`New ${map}`, `Old ${map}`), may).held, []);
  assert.deepEqual(holdBack(saved(`New ${bad}`, `Old ${map}`), may).held, ['t']);
  // what the browser kept is not taken at its word: the file decides
  const plan = (html, was) => planSet({ copies: [holdBack(saved(html, was), may).copy], files: new Map([['b.html', 'sha']]), read: async () => `<div data-cms="t">Old ${map}</div>`, mayHold: may });
  const good = await plan(`New ${map}`, `Old ${map}`);
  assert.equal(good.files.length, 1);
  const lie = await plan(`New ${bad}`, `Old ${map}${bad}`);
  assert.deepEqual([lie.files.length, lie.left.map(l => l.reason)], [0, ['not_in_file']]);
});
