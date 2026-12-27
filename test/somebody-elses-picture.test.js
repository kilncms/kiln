// A picture, its description and a link's address are compared with what somebody else published meanwhile, as words
// are: until 0.22.5 only the words of a part were, and their new picture was replaced without a question.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planSet } from '../src/editor/publish-set.js';
import { pageRecord, savedMore } from '../src/editor/saved-edits.js';
import { changedUnder, changedSinceLook, comparedAs, partNamed, withAttrs, reviewed, priorFacts } from '../src/editor/before.js';
import { readValues, readHead, editHead, pageFileCandidates } from '../src/engine.js';
import { daysOf } from '../src/editor/whole-site.js';
import { withLastLive } from '../src/editor/went-live.js';
import { editFile } from '../src/github.js';

const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40);
const page = (src, href, alt = 'The shop') => `<!doctype html>\n<html><body><img data-cms="photo" src="${src}" alt="${alt}"><a data-cms="order" href="${href}">Order</a></body></html>`;
const mine = (attrs = { photo: { src: '/uploads/mine.jpg' }, order: { href: '/mine' } }, sha = OLD) => pageRecord(
  { ts: 1, edits: Object.fromEntries(Object.entries(attrs).map(([k, a]) => [k, { attrs: a }])) },
  { page: { path: 'a.html', sha }, more: { photo: { attrs: { src: '/uploads/old.jpg' } }, order: { was: 'Order', attrs: { href: '/old' } } } });
const plan = (copy, text, answers = []) => planSet({ copies: [copy], files: new Map([['a.html', NEW]]), read: async () => text, answers });

test('a set asks about another picture and another address somebody published', async () => {
  const theirs = page('/uploads/ben.jpg', '/ben');
  const asked = await plan(mine(), theirs);
  assert.deepEqual(asked.conflicts.map(c => [c.key, c.attr, c.was, c.theirs, c.mine]), [['photo', 'src', '/uploads/old.jpg', '/uploads/ben.jpg', '/uploads/mine.jpg'], ['order', 'href', '/old', '/ben', '/mine']]);
  assert.deepEqual(asked.files, [], 'nothing is written before the answer');
  // Each answer counts for its own: their picture stays, my address goes in.
  const picks = asked.conflicts.map(c => ({ ...c, pick: c.attr === 'src' ? 'theirs' : 'mine' }));
  const done = await plan(mine(), theirs, picks);
  assert.deepEqual(done.conflicts, []);
  assert.equal(done.files[0].text, page('/uploads/ben.jpg', '/mine'));
  assert.deepEqual(done.dropped, [{ path: 'a.html', key: 'photo', reason: 'theirs' }]);
  // Their picture changed once more since the answer: asked again.
  assert.equal((await plan(mine(), page('/uploads/third.jpg', '/ben'), picks)).conflicts.length, 1);
});

test('no question where nobody touched the same thing, where both chose the same, or where the copy does not say what was there', async () => {
  const other = page('/uploads/old.jpg', '/old', 'The new shop');   // they wrote another description
  assert.equal((await plan(mine(), other)).files[0].text, page('/uploads/mine.jpg', '/mine', 'The new shop'));
  assert.deepEqual((await plan(mine({ photo: { src: '/uploads/ben.jpg' } }), page('/uploads/ben.jpg', '/old'))).conflicts, []);
  const before = mine(); delete before.more.photo.attrs; delete before.more.order.attrs;   // kept by an editor from before 0.22.5
  assert.deepEqual((await plan(before, page('/uploads/ben.jpg', '/ben'))).conflicts, []);
});

test('the copy in the browser keeps only what a changed attribute was', () => {
  const m = savedMore({ edits: { photo: { attrs: { src: 'x' } }, a: { html: 'b' } }, more: { photo: { attrs: { src: '/old.jpg', alt: 'no edit to it', onload: 3 } }, a: { attrs: { href: '/x' } } } });
  assert.deepEqual(m, { photo: { attrs: { src: '/old.jpg' } } });
});

test('one page published by itself compares attributes the same way, also after a reload', () => {
  const edits = [{ key: 'photo', attr: 'src', value: '/uploads/mine.jpg' }, { key: 'order', html: 'Buy' }];
  const keys = edits.map(comparedAs), was = page('/uploads/old.jpg', '/old'), now = page('/uploads/ben.jpg', '/old');
  const read = (t) => withAttrs(readValues(t), t, edits);
  assert.deepEqual(changedUnder({ keys, freshSha: NEW, freshValues: () => read(now), pageSha: OLD, baseline: read(was) }).map(partNamed), ['photo']);
  assert.deepEqual(changedSinceLook({ keys, seen: read(was), now: read(now) }).map(partNamed), ['photo']);
  assert.deepEqual(changedSinceLook({ keys, seen: read(now), now: read(now) }), []);
  // The page was loaded again and shows Ben's picture; the edit rests on the old one, so it is asked about.
  const prior = priorFacts(mine());
  assert.deepEqual(changedUnder({ keys, freshSha: NEW, freshValues: () => read(now), pageSha: NEW, baseline: read(now), prior }).map(partNamed), ['photo']);
  // "Reload & review": what was shown is agreed to, and the rest of what is known about the part stays.
  const seen = reviewed(prior, { path: 'a.html', sha: NEW, keys: [keys[0]], values: read(now) });
  assert.equal(seen.more.photo.attrs.src, '/uploads/ben.jpg');
  assert.deepEqual(seen.more.order, { was: 'Order', attrs: { href: '/old' } });
  assert.deepEqual(changedUnder({ keys, freshSha: NEW, freshValues: () => read(now), pageSha: NEW, baseline: read(now), prior: seen }), []);
});

test('the title of an icon is not the title of the page', () => {
  const icon = '<svg viewBox="0 0 1 1"><title>Facebook</title><path d="M0 0"/></svg>';
  const own = `<!doctype html><html><head><title>Hill Bakery</title><meta name="Description" content="Bread"></head><body>${icon}</body></html>`;
  assert.deepEqual([readHead(own).title, readHead(own).description], ['Hill Bakery', 'Bread']);
  const next = editHead(own, { title: 'Hill Bakery, Atlanta', description: 'Fresh bread' });
  assert.ok(next.includes('<title>Hill Bakery, Atlanta</title>') && next.includes(icon));
  assert.equal((next.match(/<meta name="description"/gi) || []).length, 1, 'no second description beside the old one');
  const none = editHead(`<!doctype html><html><head></head><body>${icon}</body></html>`, { title: 'Hill Bakery' });
  assert.ok(none.includes(icon), 'the icon keeps its name');
  assert.equal(readHead(none).title, 'Hill Bakery');
  assert.ok(none.indexOf('Hill Bakery') < none.indexOf('</head>'));
});

test('a page whose name has a dot is looked for as a page', () => {
  assert.deepEqual(pageFileCandidates('/team/dr.-smith'), ['team/dr.-smith', 'team/dr.-smith.html', 'team/dr.-smith/index.html']);
  assert.deepEqual(pageFileCandidates('/about.html'), ['about.html']);
  assert.doesNotThrow(() => pageFileCandidates('/50%-off'));
});

test('the newest change\'s day offers "Before the last change", every earlier day its end', () => {
  const at = (sha, date, parent) => ({ sha, parents: parent ? [{ sha: parent }] : [], commit: { message: sha, author: { name: 'Ada', date }, committer: { date } } });
  const list = [at('c4', '2026-12-26T18:00:00', 'c3'), at('c3', '2026-12-26T12:00:00', 'c2'), at('c2', '2026-12-25T12:00:00', 'c1'), at('c1', '2026-12-24T12:00:00')];
  assert.deepEqual(daysOf(list, { now: 'c4' }).map(d => [d.changes[0].sha, !!d.unfinished]), [['c3', true], ['c2', false], ['c1', false]]);
  assert.deepEqual(daysOf([at('c4', '2026-12-26T18:00:00', 'c0'), at('c0', '2026-12-20T12:00:00')], { now: 'c4' }).map(d => !!d.unfinished), [false]);
});

test('when the last publish went live is said once, on every clock', () => {
  let line = 'Signed in as Ada';
  for (let i = 0; i < 3; i++) line = withLastLive(line, { at: Date.UTC(2026, 11, 27, 20, 53 + i) }, { locale: 'en-CA' });
  assert.equal((line.match(/Your last publish/g) || []).length, 1, line);
  assert.ok(!/\.\.$/.test(line), line);
  assert.match(withLastLive('Signed in as Ada', { at: Date.now() }, { locale: 'en-US' }), /^Signed in as Ada\. Your last publish went live at .*[AP]M\.$/);
});

test('the mark some programs put first in a file stays when a change is published', async () => {
  let put = null;
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const gh = { request: async (method, path, body) => { if (method === 'GET') return { content: b64('\ufeff<p>Café</p>'), sha: OLD }; put = body; return { commit: { sha: NEW } }; } };
  const r = await editFile(gh, 'o/r', 'a.html', 'main', (t) => { assert.equal(t, '<p>Café</p>'); return '<p>Cafés</p>'; }, 'm');
  assert.equal(Buffer.from(put.content, 'base64').toString('utf8'), '\ufeff<p>Cafés</p>');
  assert.equal(r.text, '<p>Cafés</p>');
});
