import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newWords, newDetails } from '../src/editor/new-words.js';
import { BACK_WITHIN, BROUGHT_BACK } from '../src/editor/deleted-pages.js';

const page = (title, details) => `New page: ${title} (via Kiln)\n\n${newDetails(details)}\n\nMade from about/index.html`;

test('a new page: its own history says it was made, the other pages say what happened to their menu', () => {
  const made = page('Classes', { pages: ['classes/index.html'], menu: 'Classes' });
  assert.equal(newWords(made, 'classes/index.html'), 'Made this page');
  assert.equal(newWords(made, 'index.html'), 'Added Classes to the menu');
  assert.equal(newWords(made, 'classes.html'), 'Added Classes to the menu', 'the file that was made, and not one with a name like it');
});

test('undoing a new page says what happened, on the page and on the others', () => {
  const undone = `Undo "New page: Classes" (via Kiln)\n\n${newDetails({ pages: ['classes/index.html'], menu: 'Classes' })}`;
  assert.equal(newWords(undone, 'index.html'), 'Took Classes off the menu');
  assert.equal(newWords(undone, 'classes/index.html'), 'Took this page away again');
});

test('a new post: the post, the page that lists it, and the menu when the blog is new', () => {
  const on = `New post: First frost (via Kiln)\n\n${newDetails({ pages: ['blog/first-frost.html'], list: 'journal.html' })}\n\nMade from about.html`;
  assert.equal(newWords(on, 'blog/first-frost.html'), 'Made this post');
  assert.equal(newWords(on, 'journal.html'), 'Added the post “First frost” to this page');
  const first = `New post: First frost (via Kiln)\n\n${newDetails({ pages: ['blog/first-frost.html', 'blog.html'], menu: 'Blog' })}\n\nMade from about.html`;
  assert.equal(newWords(first, 'blog.html'), 'Made this page, with the post “First frost” on it');
  assert.equal(newWords(first, 'about.html'), 'Added Blog to the menu');
  assert.equal(newWords(first.replace(/^New post: First frost/, 'Undo "New post: First frost"'), 'about.html'), 'Took Blog off the menu');
});

test('a change made before the pages were named in it: the address of the page tells', () => {
  const old = (what) => `${what} (via Kiln)\n\nMade from about/index.html`;
  assert.equal(newWords(old('New page: Öffnungszeiten & more'), 'site/offnungszeiten-more/index.html'), 'Made this page');
  assert.equal(newWords(old('New page: Classes'), 'index.html'), 'Added Classes to the menu');
  assert.equal(newWords(old('New post: Say "hi"'), 'blog/say-hi.html'), 'Made this post');
  assert.equal(newWords(old('New post: Say "hi"'), 'blog/index.html'), 'Added the post “Say "hi"” to this page');
  assert.equal(newWords(old('New post: Say "hi"'), 'about.html'), 'Added Blog to the menu');
  assert.equal(newWords(old('New page: 営業時間'), 'page-x1/index.html'), 'Made this page');
  assert.equal(newWords('Undo "New page: Classes" (via Kiln)', 'index.html'), 'Took Classes off the menu');
});

test('any other change is left to the words it had', () => {
  for (const m of ['Edit index.html: hero_title (via Kiln)', 'Undo "Edit index.html: hero_title" (via Kiln)', 'New page', '', undefined]) assert.equal(newWords(m, 'index.html'), '');
});

// ─── What the editor says while it works ─────────────────────────────────────

const MAIN = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');

test('a page brought back: the list and the notice say the same time, and none they cannot keep', () => {
  // main.js's own function, run with stand-ins for what it reads around it
  const source = `${MAIN.slice(MAIN.indexOf('function deletedDeps(')).split('\n}\n')[0]}\n}`;
  const said = [];
  const around = { state: {}, cfg: {}, location: { host: 'acme.test' }, modal: 0, escapeHtml: 0, stopped: 0, notDone: 0, whileSending: 0, fetchScheduled: 0, forgetPages: () => {}, djb2: () => 1, saidAddress: (u) => u, journalAdd: (e) => said.push(e), BACK_WITHIN };
  const deps = new Function(...Object.keys(around), `let _sitePagesCache;\n${source}\nreturn deletedDeps();`)(...Object.values(around));
  deps.watch({ url: '/classes/', text: 'x', sha: 'a', still: false });
  deps.watch({ url: '/classes/', text: 'x', sha: 'a', still: true });
  assert.deepEqual(said.map(e => e.going), Array(2).fill('Brought back. “/classes/” is going live, usually in under a minute'));
  assert.ok(said[1].notYet > Date.now(), 'the old copy that is still there is not taken for the page');
  assert.equal(BROUGHT_BACK, 'Brought back. It is going live, usually in under a minute.');
});

test('the line about a picture that was put in names the buttons that are there', () => {
  const lines = [...MAIN.matchAll(/setStatus\('(Image added\. Resize[^']*)'/g)].map(m => m[1]);
  assert.equal(lines.length, 2);
  const done = /class="kiln-tb-save"[^>]*>([^<]+)</.exec(MAIN)[1].trim();
  for (const l of lines) assert.equal(l, `Image added. Resize it now if you like, then press ${done} and Publish`);
});
