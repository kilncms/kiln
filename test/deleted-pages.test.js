/**
 * A deleted page can be brought back in the editor (src/editor/deleted-pages.js).
 *
 * The editor said "History keeps it recoverable" when a page was deleted, and
 * nothing in Kiln did it: History is opened from a page, and the page was
 * gone. An owner whose files Kiln keeps has no GitHub to go to either.
 *
 * Search & jump lists "Deleted pages" after the site's pages, for whoever may
 * delete one, and the dialog right after a delete offers it at once. Both end
 * in one write: the file as it was, byte for byte, as one new change, and
 * never over a page made at that address since.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeGh } from '../src/github.js';
import worker from '../worker/index.js';
import { DRAFT_BRANCH, draftSaveMessage, draftOfPage } from '../src/editor/draft-state.js';
import { fakeGitHub } from './github-fake.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import {
  isSitePage, deletedPath, broughtBackPath, pageEvent, bringBackMessage, besideIt, deletedPager, bringBack, bringPageBack, takenWords,
  deletedWho, scheduledNote, offersDeletedPages, COMMITS_PER_READ, READS_AT_ONCE, ASKED_AT_ONCE,
} from '../src/editor/deleted-pages.js';

const REPO = 'acme/site';
const page = (h) => `<!doctype html>\n<title>${h}</title>\n<h1 data-cms="t">${h}</h1>\n`;
const FILES = {
  'index.html': page('Home'), 'about.html': page('About'), 'hours.html': page('Hours'), 'blog/index.html': page('Blog'),
  'blog/pie.html': page('Pie'), '_templates/page.html': page('{{title}}'), 'assets/site.css': 'h1{}', 'img/pie.jpg': 'jpg',
};
/** The editor's own calls, straight to the repository. */
const direct = (g) => makeGh({ token: () => 't', fetchImpl: async (url, init) => (await g.handler(url, init)) || new Response('{}', { status: 404 }) });
const start = (files = FILES) => { const g = fakeGitHub({ repo: REPO, files }); return { g, gh: direct(g) }; };
const from = (gh, repo = REPO) => ({ gh, repo, branch: 'main' });
const at = (name, date) => ({ name, email: 'x@example.com', date });
const now = () => Promise.resolve();
/** Every deleted page, as pressing "Show older" to the end finds them. */
async function all(gh, repo) { const p = deletedPager(from(gh, repo)); const rows = []; do rows.push(...await p.next()); while (!p.done); return rows; }

test('messages: a delete and a page brought back are told from every other change', () => {
  assert.equal(deletedPath('Delete about.html (via Kiln)'), 'about.html');
  assert.equal(deletedPath('Delete blog/a b.html (via Kiln)\n\nmore'), 'blog/a b.html');
  for (const other of ['Delete about.html', 'Discard draft: about.html (via Kiln)', 'Undo "Delete about.html" (via Kiln)', 'Delete img/x.png (via Kiln)', 'Delete _templates/page.html (via Kiln)', '', null]) assert.equal(deletedPath(other), '', String(other));
  assert.equal(bringBackMessage('about.html'), 'Bring back about.html (via Kiln)');
  assert.equal(broughtBackPath(bringBackMessage('about.html')), 'about.html');
  assert.equal(pageEvent('Delete about.html (via Kiln)'), 'gone');
  assert.equal(pageEvent(bringBackMessage('about.html')), 'back');
  assert.equal(pageEvent('Edit about.html: title (via Kiln)'), '');
});

test('the list: pages deleted in Kiln, on GitHub or by a push, with who and when, newest first', async () => {
  const { g, gh } = start();
  g.commit({ 'blog/pie.html': null }, { by: at('Dev', '2026-12-01T10:00:00Z'), message: 'tidy up' });
  g.commit({ 'hours.html': null }, { by: at('Sam', '2026-12-02T10:00:00Z'), message: 'Delete hours.html' });
  const before = g.head();
  g.commit({ 'about.html': null }, { by: at('Rosa (via Kiln)', '2026-12-03T10:00:00Z'), message: 'Delete about.html (via Kiln)' });
  g.commit({ 'assets/site.css': null, 'img/pie.jpg': null, '_templates/page.html': null }, { message: 'not pages' });
  const rows = await all(gh);
  assert.deepEqual(rows.map(r => [r.path, r.by, r.when]), [
    ['about.html', 'Rosa', '2026-12-03T10:00:00Z'], ['hours.html', 'Sam', '2026-12-02T10:00:00Z'], ['blog/pie.html', 'Dev', '2026-12-01T10:00:00Z']]);
  assert.deepEqual(rows[0].from, [before]);
});

test('the list: a page that is there again, or was only moved, is not a deleted one', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  g.commit({ 'about.html': page('About, again') }, { message: 'New page: About (via Kiln)' });
  g.commit({ 'hours.html': null, 'opening-hours.html': FILES['hours.html'] }, { message: 'better address' });
  assert.deepEqual(await all(gh), []);
});

test('the list: a page made and deleted on GitHub between two reads is found, and a message about no page lists nothing', async () => {
  const { g, gh } = start({ 'index.html': page('Home') });
  g.commit({ 'sale.html': page('Sale') });
  g.commit({ 'sale.html': null }, { message: 'Delete sale.html' });
  g.commit({ 'index.html': page('Home 2') }, { message: 'Delete the old banner.html' });
  assert.deepEqual((await all(gh)).map(r => r.path), ['sale.html']);
});

test('the list: a page added and then removed by pushes, whatever they said, is found', async () => {
  const { g, gh } = start({ 'README.md': 'A site' });
  g.commit(FILES, { message: 'the site' });
  g.commit({ 'about.html': null }, { by: at('Dev', '2026-12-01T10:00:00Z'), message: 'tidy up' });
  g.commit({ 'index.html': page('Home 2') }, { message: 'Edit index.html (via Kiln)' });
  assert.deepEqual((await all(gh)).map(r => [r.path, r.by]), [['about.html', 'Dev']]);
});

test('the list: a page deleted twice is listed once, by its last delete', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { by: at('First', '2026-11-01T10:00:00Z'), message: 'Delete about.html (via Kiln)' });
  g.commit({ 'about.html': page('Second') });
  g.commit({ 'about.html': null }, { by: at('Second', '2026-12-01T10:00:00Z'), message: 'Delete about.html (via Kiln)' });
  assert.deepEqual((await all(gh)).map(r => r.by), ['Second']);
});

test('the list: a long history is read a bounded piece at a time, and a page deleted long ago is still reached', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  for (let i = 0; i < COMMITS_PER_READ * READS_AT_ONCE + 5; i++) g.commit({ 'index.html': page(`Home ${i}`) });
  g.commit({ 'hours.html': null }, { message: 'Delete hours.html (via Kiln)' });
  g.calls.length = 0;
  const p = deletedPager(from(gh));
  assert.deepEqual((await p.next()).map(r => r.path), ['hours.html']);
  assert.equal(p.done, false);
  assert.ok(g.calls.length <= READS_AT_ONCE + 2 + 10, `${g.calls.length} requests`);   // the commits, the files now, the files then, and before ten changes from elsewhere
  assert.deepEqual((await p.next()).map(r => r.path), ['about.html']);
  assert.equal(p.done, true);
  assert.deepEqual(await p.next(), []);
});

test('the list: many pages deleted by one push are looked up a few at a time, and a failed read loses none', async () => {
  const files = { 'index.html': page('Home') };
  for (let i = 0; i < ASKED_AT_ONCE + 3; i++) files[`old/${i}.html`] = page(`Old ${i}`);
  const { g, gh } = start(files);
  g.commit(Object.fromEntries(Object.keys(files).filter(f => f !== 'index.html').map(f => [f, null])), { message: 'spring clean' });
  const p = deletedPager(from(gh));
  let n = 0;
  g.failOn((m, path) => path === '/commits' && ++n === 4);
  await assert.rejects(p.next());
  g.failOn(null);
  const first = await p.next();
  assert.equal(first.length, ASKED_AT_ONCE);
  assert.equal(p.done, false);
  assert.equal((await p.next()).length, 3);
  assert.equal(p.done, true);
});

test('bringing back: the file as it was, byte for byte, as one change to one file', async () => {
  // a page that is not UTF-8, with Windows line ends: nothing reads or rewrites it on the way
  const old = Buffer.from([0x3c, 0x70, 0x3e, 0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a, 0x00, 0x3c, 0x2f, 0x70, 0x3e]);
  const { g, gh } = start({ ...FILES, 'menu/cafe page.html': old });
  g.commit({ 'menu/cafe page.html': null }, { message: 'Delete menu/cafe page.html (via Kiln)' });
  g.commit({ 'index.html': page('Published since') });
  const [row] = await all(gh);
  const head = g.head();
  const r = await bringBack({ ...from(gh), ...row, wait: now });
  assert.equal(r.ok, true);
  assert.equal(r.commit.sha, g.head());
  const c = g.commits.get(g.head());
  assert.deepEqual(c.parents, [head]);
  assert.equal(c.message, 'Bring back menu/cafe page.html (via Kiln)');
  assert.deepEqual(g.blobs.get(g.trees.get(c.tree).get('menu/cafe page.html').sha), old);
  assert.equal(g.read('index.html'), page('Published since'));
  assert.deepEqual(g.paths(), [...Object.keys(FILES), 'menu/cafe page.html'].sort());
  assert.deepEqual(await all(gh), []);
});

test('bringing back: never over a page made at that address since, at the same file or beside it', async () => {
  for (const [made, path] of [['about.html', 'about.html'], ['about/index.html', 'about.html'], ['blog.html', 'blog/index.html']]) {
    const { g, gh } = start();
    g.commit({ [path]: null }, { message: `Delete ${path} (via Kiln)` });
    const [row] = await all(gh);
    g.commit({ [made]: page('New one') });
    const head = g.head();
    assert.deepEqual(await bringBack({ ...from(gh), ...row, wait: now }), { ok: false, reason: 'taken', by: made });
    assert.equal(g.head(), head, 'nothing is written');
    assert.equal(g.read(made), page('New one'));
  }
  // a page that was already beside it when it was deleted is no reason to refuse
  const { g, gh } = start({ ...FILES, 'about/index.html': page('Folder') });
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  const [row] = await all(gh);
  assert.equal((await bringBack({ ...from(gh), ...row, wait: now })).ok, true);
  assert.equal(besideIt('index.html'), '');
  assert.equal(besideIt('public/index.html', 'public'), '');
  assert.equal(besideIt('about.html'), 'about/index.html');
  assert.equal(besideIt('about/index.html'), 'about.html');
});

test('bringing back: made anew after its delete and deleted again by a push, it is the later page that comes back', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { by: at('Rosa', '2026-12-01T10:00:00Z'), message: 'Delete about.html (via Kiln)' });
  g.commit({ 'about.html': page('Later') }, { by: at('Dev', '2026-12-02T10:00:00Z') });
  g.commit({ 'about.html': null }, { by: at('Dev', '2026-12-03T10:00:00Z'), message: 'tidy' });
  const [row] = await all(gh);
  assert.equal((await bringBack({ ...from(gh), ...row, wait: now })).ok, true);
  assert.equal(g.read('about.html'), page('Later'));
  // and one brought back in Kiln and then deleted by a push is listed by that push
  g.commit({ 'about.html': null }, { by: at('Dev', '2026-12-05T10:00:00Z'), message: 'tidy again' });
  assert.deepEqual((await all(gh)).map(r => [r.path, r.when]), [['about.html', '2026-12-05T10:00:00Z']]);
});

test('bringing back: a page made in the moment before the write is kept, and one already brought back is said so', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  const [row] = await all(gh);
  const racing = { request: async (m, p, b) => { if (m === 'PUT') g.commit({ 'about.html': page('Just made') }); return gh.request(m, p, b); } };
  assert.deepEqual(await bringBack({ ...from(racing), ...row, wait: now }), { ok: false, reason: 'taken', by: 'about.html' });
  assert.equal(g.read('about.html'), page('Just made'));
  g.commit({ 'about.html': FILES['about.html'] });
  assert.deepEqual(await bringBack({ ...from(gh), ...row, wait: now }), { ok: false, reason: 'back' });
});

test('bringing back right after the delete: GitHub still answering with the file as it was is asked again', async () => {
  const { g, gh } = start();
  const blob = g.trees.get(g.commits.get(g.head()).tree).get('about.html').sha;
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  let refusals = 2, waited = 0;
  const lagging = { request: async (m, p, b) => {
    if (m === 'PUT' && refusals-- > 0) throw Object.assign(new Error('GitHub 422'), { status: 422, data: { message: '"sha" wasn\'t supplied.' } });
    if (m === 'GET' && p.includes('/contents/about.html') && refusals >= 0) return { sha: blob, content: '' };
    return gh.request(m, p, b);
  } };
  const r = await bringBack({ ...from(lagging), path: 'about.html', blob, wait: async () => { waited++; } });
  assert.equal(r.ok, true);
  assert.equal(waited, 2);
  assert.equal(g.read('about.html'), FILES['about.html']);
});

test('bringing back: a file over a megabyte is read whole, and a version that cannot be read writes nothing', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  const [row] = await all(gh);
  const big = { request: async (m, p, b) => { const r = await gh.request(m, p, b); return m === 'GET' && p.includes('/contents/') ? { ...r, content: '' } : r; } };
  assert.equal((await bringBack({ ...from(big), ...row, wait: now })).ok, true);
  assert.equal(g.read('about.html'), FILES['about.html']);
  const head = g.head();
  await assert.rejects(bringBack({ ...from(gh), path: 'never.html', from: [head], wait: now }), { status: 404 });
  assert.equal(g.head(), head);
});

test('what the page had: a draft of it is offered again as it was, not as one from before a later publish', async () => {
  const { g, gh } = start();
  const blob = g.trees.get(g.commits.get(g.head()).tree).get('about.html').sha;
  g.refs.set(`heads/${DRAFT_BRANCH}`, g.head());
  g.commit({ 'about.html': page('About, drafted') }, { branch: DRAFT_BRANCH, by: at('Rosa', '2026-12-01T10:00:00Z'), message: draftSaveMessage('about.html', blob) });
  g.commit({ 'about.html': null }, { by: at('Rosa', '2026-12-02T10:00:00Z'), message: 'Delete about.html (via Kiln)' });
  const [row] = await all(gh);
  assert.equal((await bringBack({ ...from(gh), ...row, wait: now })).ok, true);
  const draft = await draftOfPage({ gh, repo: REPO, path: 'about.html', branch: 'main', pageText: g.read('about.html') });
  assert.equal(draft.by, 'Rosa');
  assert.equal(draft.older, false);
});

test('words: who deleted it, why it was not brought back, and what is still scheduled for it', () => {
  assert.equal(deletedWho({ by: 'Rosa', when: '' }), 'Deleted by Rosa');
  assert.equal(deletedWho({ by: '', when: '' }), 'Deleted');
  assert.match(deletedWho({ by: 'Rosa', when: '2026-12-03T10:00:00Z' }, { now: Date.parse('2026-12-21') }), /^Deleted by Rosa · Dec 3, \d/);
  assert.match(deletedWho({ by: 'Rosa', when: '2024-12-03T10:00:00Z' }, { now: Date.parse('2026-12-21') }), /2024/);
  assert.equal(takenWords({ reason: 'taken', by: 'about/index.html' }), 'There is a page at /about/ now, so this one was not brought back.');
  assert.equal(takenWords({ reason: 'back' }), 'This page is on the site again already.');
  const t = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(scheduledNote([], 'about.html', t), '');
  assert.equal(scheduledNote([{ path: 'other.html', at: t + 1000 }], 'about.html', t), '');
  assert.match(scheduledNote([{ path: 'about.html', at: t + 86400000 }], 'about.html', t), /^A change to it is still scheduled for \w+ 22 December at /);
  assert.equal(scheduledNote([{ path: 'about.html', at: t - 86400000 }], 'about.html', t), 'A change to it was due while it was deleted, and goes out soon after the page comes back.');
});

test('who is offered it: whoever may delete a page, on a real site whose pages are its files', () => {
  assert.equal(offersDeletedPages({ mode: 'admin', gh: true }), true);
  assert.equal(offersDeletedPages({ mode: 'editor', gh: true }), false);
  assert.equal(offersDeletedPages({ mode: 'admin', gh: true, sandbox: true }), false);
  assert.equal(offersDeletedPages({ mode: 'admin', gh: true, generated: true }), false);
  assert.equal(isSitePage('_blocks/card.html'), false);
});

// ─── The service: an owner whose files Kiln keeps ────────────────────────────

const CLUB = 'https://club.example';
const OWNER = 'a'.repeat(64), EDITOR = 'c'.repeat(64);
function service() {
  const g = fakeGitHub({ repo: 'ada/club', files: FILES });
  const kv = fakeKV({ [`itok:ada/club`]: 'installation-token' });
  const env = cloudEnv(kv);
  addSite(env);   // site-1 of acct-1, ada/club, https://club.example
  env.kiln_cloud.exec('UPDATE sites SET kept = 1 WHERE id = ?', 'site-1');
  kv.map.set(`osess:${OWNER}`, JSON.stringify({ v: 1, kept: true, account_id: 'acct-1', login: 'Ada', email: 'ada@example.com', repo: 'ada/club', rid: 31, origin: CLUB, created: Date.now() }));
  kv.map.set('people:ada/club', JSON.stringify([{ email: 'eve@example.com', name: 'Eve', role: 'editor', days: 30, paths: [''], features: ['newpost', 'history'] }]));
  kv.map.set(`esess:${EDITOR}`, JSON.stringify({ role: 'editor', repo: 'ada/club', name: 'Eve', email: 'eve@example.com', paths: [''], keys: [], features: ['newpost', 'history'], exp: Date.now() + 86400e3 }));
  const as = (session) => makeGh({ mode: 'proxy', worker: 'https://worker.example', session,
    fetchImpl: (url, init) => worker.fetch(new Request(url, { method: init.method, body: init.body, headers: { ...init.headers, Origin: CLUB } }), env, { waitUntil() {} }) });
  const ask = async (method, path, body) => (await worker.fetch(new Request(`https://worker.example${path}`, { method, body: body && JSON.stringify(body),
    headers: { Origin: CLUB, 'X-Kiln-Session': OWNER, 'Content-Type': 'application/json' } }), env, { waitUntil() {} })).json();
  return { g, as, ask };
}

test('the service: an owner with no GitHub finds the page they deleted and brings it back, in their name', { skip: d1Skip }, async () => {
  const { g, as, ask } = service();
  await withFetch((url, init) => g.handler(String(url), init), async () => {
    const gh = as(OWNER);
    // a comment and a scheduled change on the page wait through all of it
    await ask('POST', '/comments', { repo: 'ada/club', path: 'about.html', text: 'Is this still true?' });
    await ask('POST', '/schedule', { repo: 'ada/club', path: 'about.html', edits: [{ key: 't', html: 'About us' }], at: new Date(Date.now() + 86400e3).toISOString() });
    const blob = g.trees.get(g.commits.get(g.head()).tree).get('about.html').sha;
    await gh.request('DELETE', `/repos/ada/club/contents/about.html`, { message: 'Delete about.html (via Kiln)', sha: blob, branch: 'main' });
    assert.equal(g.read('about.html'), null);
    const [row] = await all(gh, 'ada/club');
    assert.deepEqual([row.path, row.by], ['about.html', 'Ada']);
    assert.equal((await bringBack({ ...from(gh, 'ada/club'), ...row, wait: now })).ok, true);
    assert.equal(g.read('about.html'), FILES['about.html']);
    const c = g.commits.get(g.head());
    assert.equal(c.message, 'Bring back about.html (via Kiln)');
    assert.equal(c.author.name, 'Ada (via Kiln)');
    assert.deepEqual((await ask('GET', '/comments?repo=ada/club&path=about.html')).threads.map(t => t.messages[0].text), ['Is this still true?']);
    assert.deepEqual((await ask('GET', '/schedules?repo=ada/club')).schedules.map(s => s.path), ['about.html']);
  });
});

test('the service: an invited editor may still delete nothing, so there is nothing of theirs to bring back', { skip: d1Skip }, async () => {
  const { g, as } = service();
  await withFetch((url, init) => g.handler(String(url), init), async () => {
    const head = g.head();
    await assert.rejects(as(EDITOR).request('DELETE', `/repos/ada/club/contents/about.html`, { message: 'Delete about.html (via Kiln)', sha: 'x', branch: 'main' }), { status: 403 });
    assert.equal(g.head(), head);
  });
});

// ─── The editor ──────────────────────────────────────────────────────────────

test('one press: the write counts as a save, the site is watched for the page, and why not is said in a sentence', async () => {
  const { g, gh } = start();
  g.commit({ 'about.html': null }, { message: 'Delete about.html (via Kiln)' });
  const [row] = await all(gh);
  const watched = [];
  let sends = 0;
  const deps = { ...from(gh), root: '', sending: (fn) => { sends++; return fn(); }, watch: (w) => watched.push(w), wait: now };
  assert.equal(await bringPageBack(deps, row), '');
  assert.equal(sends, 1);
  assert.deepEqual(watched, [{ path: 'about.html', url: '/about.html', text: FILES['about.html'], sha: g.head(), still: false }]);
  assert.equal(await bringPageBack(deps, row), 'This page is on the site again already.');
  assert.equal(watched.length, 1);
});

const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
const palette = readFileSync(new URL('../src/editor/palette.js', import.meta.url), 'utf8');

test('the editor: offered after the site’s pages in Search & jump, and right after a delete', () => {
  assert.match(main, /openDeleted: offersDeletedPages\(/);
  assert.match(palette, /name: 'Deleted pages'/);
  const settings = main.slice(main.indexOf('function pageSettingsPanel('), main.indexOf('function findReplacePanel('));
  assert.match(settings, /tell\(modal, gone, \(\) => bringPageBack\(/);
  assert.match(settings, /if \(did !== 'other'\) location\.href = '\/';/);
  // nothing says any more that History does what History cannot
  assert.doesNotMatch(settings, /History keeps it recoverable/);
});

test('History of a page that was deleted once: the delete is a line in it, not an error', () => {
  const hist = main.slice(main.indexOf('async function historyPanel('), main.indexOf('function olderVersionsControl('));
  assert.match(hist, /const event = pageEvent\(c\.commit\.message, state\.page\.path\);/);
  // one part's history steps over the time the page was not there
  const part = main.slice(main.indexOf('async function fieldHistoryPanel('), main.indexOf('function histPreview('));
  assert.match(part, /err\.status === 404/);
});
