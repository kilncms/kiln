/** The adapter for a React app's words files, and the worker's rules for them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import react, { WORDS_MAX } from '../src/adapters/react.js';
import { getAdapter, detectAll } from '../src/adapters/index.js';
import { isWordsFile } from '../src/adapters/words-file.js';
import { validateSourceRequest, typedEditProblems, changedSinceRead, markdownProblems, isMarkdownEdit, entryRequest, refuseSourcePath, wordsPutBack } from '../worker/source.js';
import { isSensitivePath, pathInScope } from '../worker/index.js';
import { safeUrl } from '../src/engine.js';
import { checkFragment, checkFragmentWrite } from '../worker/sanitize-guard.js';

const FILE = 'src/kiln/components/Hero.json';
const TEXT = '{\n  "h1": "Build faster",\n  "body": "Plain *words*",\n  "n": 3,\n  "features": [\n    { "title": "Fast",   "about": "It\\u2019s quick" },\n    { "title": "Safe", "about": "" }\n  ]\n}\n';
const one = (pointer, value, more = {}) => react.applyEdits(TEXT, [{ pointer, value, ...more }], FILE);

test('it writes words files and no other JSON', () => {
  for (const p of [FILE, 'kiln/app/page.json', 'src/kiln/App.json', 'apps/web/src/kiln/App.json', 'web/kiln/app/(shop)/[slug]/page.json', 'src/kiln/routes/__root.json', 'src/kiln/components/Project.json', 'src/kiln/components/project-2.json', 'kiln/App.json', 'kiln/App-2.json',
    'src/kiln/Package.json', 'src/kiln/components/Vercel.json', 'kiln/components/Now.json', 'src/kiln/components/tsconfig-panel.json', 'src/kiln/tsconfig-panel.json']) assert.ok(react.canEdit(p), p);
  for (const p of ['package.json', 'tsconfig.json', 'src/kiln/package.json', 'packages/kiln/package.json', 'src/kiln/components/vercel.json', 'kiln/now.json', 'kiln/tsconfig.app.json', 'packages/kiln/tsconfig-base.json', 'src/Package.json', 'apps/kiln/project.json', 'src/kiln/components/project.json', 'kiln/wrangler.json', 'packages/kiln/turbo.json', 'kiln/app/firebase.json', 'packages/kiln/anything.json', 'kiln/app.json', 'packages/kiln/api-spec.json', 'kiln/web/appsettings.Production.json', 'Vercel.json', 'src/kiln/package-lock.json', 'src/data/words.json', 'src/locales/kiln/en.json', 'src/locales/en.json',
    'public/kiln/a.json', 'dist/kiln/a.json', 'node_modules/kiln/a.json', '.next/kiln/a.json', 'src/kiln/.cache/a.json', 'kiln.json', 'src/kiln.json', 'src/kiln/Hero.tsx', 'src/kiln/Hero.json.js', 'src/kiln/.json', '', null]) assert.ok(!react.canEdit(p), String(p));
  assert.equal(getAdapter('react'), react);
  assert.deepEqual(detectAll(['package.json', 'src/App.tsx']), []);
});

test('one string for another, and every other byte as it was', () => {
  const r = one('/features/0/title', 'Quick “and” "sure"\nyes');
  assert.deepEqual(r.applied, ['/features/0/title']);
  assert.equal(r.content, TEXT.replace('"Fast"', '"Quick “and” \\"sure\\"\\nyes"'));
  assert.equal(JSON.parse(r.content).features[0].about, 'It’s quick');
  const crlf = TEXT.replace(/\n/g, '\r\n');
  assert.equal(react.applyEdits(crlf, [{ pointer: '/h1', value: 'x' }], FILE).content, crlf.replace('"Build faster"', '"x"'));
});

test('an address that runs code is no text; a word that only looks like one is', () => {
  for (const v of ['javascript:alert(1)', ' JaVa\tScript:x', 'vbscript:x', 'data:text/html,x']) assert.match(one('/h1', v).skipped[0].reason, /script markup/, v);
  for (const v of ['Learn JavaScript: a short course', 'Data: what we keep', 'https://example.com', 'Open: 9 to 5']) assert.deepEqual(one('/h1', v).applied.length, 1, v);
});

test('no key is added or removed, and only a string takes words', () => {
  const why = (r) => { assert.equal(r.content, TEXT); assert.deepEqual(r.applied, []); return r.skipped[0].reason; };
  assert.equal(why(one('/new', 'x', { add: true })), 'pointer not found in source');
  assert.equal(why(one('/features/2/title', 'x')), 'pointer not found in source');
  assert.equal(why(one('/features/00/title', 'x')), 'pointer not found in source');
  assert.equal(why(one('/features/length', 'x')), 'pointer not found in source');
  assert.equal(why(one('/h1/0', 'x')), 'pointer not found in source');
  assert.equal(why(one('/toString', 'x')), 'pointer not found in source');
  for (const p of ['/__proto__/x', '/constructor/prototype/x', '/features/__proto__', '', 'h1', '/a~2']) assert.equal(why(one(p, 'x')), 'malformed pointer', p);
  assert.equal(why(one('/features', 'x')), 'type mismatch');
  assert.equal(why(one('/features/0', 'x')), 'type mismatch');
  assert.equal(why(one('/n', 'x')), 'type mismatch');
  for (const v of [5, true, null, undefined, { a: 1 }, ['x']]) assert.equal(why(one('/h1', v)), 'unsupported value type');
  assert.equal(why(one('/h1', '5', { type: 'number' })), 'unsupported value type');
  assert.equal(why(one('/h1', 'x'.repeat(WORDS_MAX + 1))), 'too long');
  for (const v of ['', ' \n']) assert.equal(why(one('/h1', v)), 'empty');
  assert.equal(why(react.applyEdits(TEXT, [{ pointer: '/h1', value: 'x' }], 'package.json')), 'file type not editable by this adapter');
  assert.equal(react.applyEdits('[broken', [{ pointer: '/h1', value: 'x' }], FILE).skipped[0].reason, 'file is not a words file');
  // The app reads the last of two keys with one name; an edit to the first would never be seen.
  assert.equal(react.applyEdits('{"h1":"a","h1":"b"}', [{ pointer: '/h1', value: 'x' }], FILE).skipped[0].reason, 'edit would corrupt the file');
  // One that cannot be made does not hold up the rest.
  const r = react.applyEdits(TEXT, [{ pointer: '/zzz', value: 'x' }, { pointer: '/h1', value: 'Sooner' }], FILE);
  assert.deepEqual(r.applied, ['/h1']);
  assert.equal(JSON.parse(r.content).h1, 'Sooner');
});

test('reading a value goes by the file\'s own keys', () => {
  const p = react.parse(TEXT);
  assert.equal(react.read(p, '/features/1/title'), 'Safe');
  for (const at of ['/toString', '/__proto__', '/features/length', '/h1/length', '/features/-1']) assert.equal(react.read(p, at), undefined, at);
  assert.deepEqual(react.fields(TEXT).fields, { h1: 'Build faster', body: 'Plain *words*', 'features 1 title': 'Fast', 'features 1 about': 'It’s quick', 'features 2 title': 'Safe', 'features 2 about': '' });
  assert.equal(react.validate(TEXT), null);
  assert.match(react.validate('{'), /not valid JSON/);
});

const deps = { isSensitivePath, pathInScope };
const ask = (over = {}) => validateSourceRequest({ adapter: 'react', file: FILE, edits: [{ pointer: '/h1', value: 'New' }], actor: { name: 'Sam', paths: [''], admin: false }, ...over }, deps);

test('the worker: the same door as every content file', () => {
  assert.equal(ask().error, undefined);
  assert.equal(ask({ file: 'package.json' }).error, 'forbidden path for editor');
  assert.equal(ask({ file: 'src/data/a.json' }).error, 'file type not editable by this adapter');
  assert.equal(ask({ file: '../src/kiln/a.json' }).error, 'bad file path');
  assert.equal(ask({ actor: { paths: ['src/kiln/pages'], admin: false } }).error, 'outside your editing scope');
  assert.equal(ask({ actor: { mode: 'suggest', paths: [''] } }).status, 403);
  // The Astro adapter gained nothing.
  assert.equal(ask({ adapter: 'astro' }).error, 'file type not editable by this adapter');
});

test('the worker: a key called body is words, never Markdown', () => {
  const v = ask({ edits: [{ pointer: '/body', value: 'Plain \\*words\\*', was: 'Plain *words*' }] });
  assert.equal(isMarkdownEdit(v.cleanEdits[0]), false);
  assert.deepEqual(markdownProblems(v.cleanEdits, () => '', { checkFragmentWrite }), []);
  const moved = changedSinceRead(v.adapter, TEXT.replace('*words*', '\\\\*words\\\\*x'), FILE, ask({ edits: [{ pointer: '/body', value: 'Mine', was: 'Plain *words*' }] }).cleanEdits);
  assert.equal(moved.length, 1);
  assert.equal(typedEditProblems([{ ...v.cleanEdits[0], value: '<script>x()</script>' }], { safeUrl, checkFragment }).length, 1);
});

test('the worker: words files are not entries', () => {
  assert.equal(entryRequest({ file: 'src/kiln/New.json', fields: {}, adapter: 'react', actor: { admin: true } }, { ...deps, checkFragment, checkFragmentWrite }).error, 'unknown adapter');
  assert.equal(refuseSourcePath('src/data/a.json', { admin: true }, deps, { anyEditable: true }).error, 'file type not editable');
  assert.equal(refuseSourcePath('src/content/a.md', { admin: true }, deps, { anyEditable: true }).file, 'src/content/a.md');
});

test('going back to an earlier version puts the words back and keeps the keys the code reads now', () => {
  const then = '{"h1":"Old","gone":"x","features":[{"title":"Was fast"}]}';
  const r = wordsPutBack(FILE, TEXT, then);
  assert.equal(r.text, TEXT.replace('"Build faster"', '"Old"'), 'a list with other items by now stays as it is: its places mean other items');
  const same = wordsPutBack(FILE, TEXT, '{"features":[{"title":"Was fast"},{"title":"Safe"}]}');
  assert.deepEqual(same, { text: TEXT.replace('"Fast"', '"Was fast"'), kept: false });
  assert.equal(wordsPutBack(FILE, TEXT, TEXT).text, TEXT);
  assert.deepEqual([r.kept, wordsPutBack(FILE, TEXT, TEXT).kept], [true, false], 'the list had one item then and has two now');
  assert.equal(wordsPutBack(FILE, null, then).status, 404);
  assert.equal(wordsPutBack(FILE, TEXT, 'nonsense').status, 422);
  assert.equal(wordsPutBack('src/content/a.md', 'a', 'b'), null);
  assert.ok(isWordsFile(FILE));
});

test('the words of a component called Package or Vercel are written; the files a host reads by name never are', () => {
  const deps = { isSensitivePath, pathInScope };
  const ask = (file, actor = { paths: [''] }) => validateSourceRequest({ file, edits: [{ pointer: '/h1', value: 'x' }], adapter: 'react', actor }, deps);
  for (const f of ['src/kiln/components/Package.json', 'src/kiln/Vercel.json', 'kiln/app/Now.json', 'src/kiln/components/tsconfig-panel.json']) assert.equal(ask(f).file, f, f);
  for (const f of ['package.json', 'vercel.json', 'src/kiln/package.json', 'packages/kiln/package.json', 'apps/kiln/web/vercel.json', 'src/kiln/now.json', 'src/Package.json', 'public/kiln/Package.json',
    'functions/kiln/Package.json', 'kiln/functions/Package.json']) assert.ok(ask(f).error, f);
  // The person's own part of the site still counts, and Astro's files are judged as before.
  assert.equal(ask('src/kiln/components/Package.json', { paths: ['src/kiln/pages'] }).status, 403);
  assert.equal(refuseSourcePath('src/kiln/components/Package.json', { paths: [''] }, deps, { adapter: getAdapter('astro') }).status, 400);
  // The rule itself is as strict as it was, for every other way of writing a file.
  for (const f of ['src/kiln/components/Package.json', 'src/kiln/Vercel.json', 'Package.json']) assert.ok(isSensitivePath(f), f);
});

const PLACES = '{\n  "img": { "src": "/images/a.jpg", "alt": "A loaf" },\n  "own": { "src": "" },\n  "linkTo": { "href": "/menu" },\n  "news": [{ "src": "The Bakery Times", "href": "Read it" }],\n  "href": "Words"\n}\n';
const place = (pointer, value, more = {}) => { const r = react.applyEdits(PLACES, [{ pointer, value, ...more }], FILE); return r.applied.length ? JSON.parse(r.content) : r.skipped[0].reason; };

test('what a place holds is decided by its last key and what stands there now, and an address takes only an address', () => {
  const p = react.parse(PLACES);
  assert.deepEqual(['/img/src', '/img/alt', '/own/src', '/linkTo/href', '/news/0/src', '/news/0/href', '/href', '/img', '/nothing/src'].map(x => react.kindAt(p, x)), ['src', 'alt', 'src', 'href', null, null, null, null, null]);
  assert.equal(place('/img/src', 'https://x.example/b.png').img.src, 'https://x.example/b.png');
  assert.equal(place('/linkTo/href', 'tel:+1404').linkTo.href, 'tel:+1404');
  assert.equal(place('/news/0/src', 'The Daily Loaf').news[0].src, 'The Daily Loaf');
  assert.equal(place('/href', 'Other words').href, 'Other words');
  assert.equal(place('/img/src', 'A loaf'), 'needs to be a picture on this site');
  assert.equal(place('/linkTo/href', 'menu'), 'not a safe URL');
  assert.equal(place('/img/src', 'javascript:x.png'), 'script markup is not allowed');
  assert.equal(place('/linkTo/href', '//evil.example'), 'not a safe URL');
  // Empty: a picture that needs no description, or one of the code's own, for whoever has read the code.
  assert.equal(place('/img/alt', '').img.alt, '');
  assert.equal(place('/img/alt', ' '), 'empty');
  for (const at of ['/img/src', '/linkTo/href', '/href', '/news/0/src']) assert.equal(place(at, ''), 'empty', at);
  assert.equal(place('/img/src', '', { ownPicture: true }).img.src, '');
  assert.equal(place('/linkTo/href', '', { ownPicture: true }), 'empty');
  assert.equal(place('/own/src', '').own.src, '', 'as it was');
});

test('an earlier address comes back only when it may stand there', () => {
  const back = (then, options) => { const r = react.putBack(PLACES, then, FILE, options); return [JSON.parse(r.text), r.kept]; };
  assert.deepEqual(back('{"linkTo":{"href":"javascript:x"},"img":{"src":"","alt":""},"news":[{"src":"The Loaf"}]}').map(x => x.linkTo?.href ?? x), ['/menu', true]);
  const [w] = back('{"linkTo":{"href":"/old"},"img":{"src":"","alt":""},"news":[{"src":"The Loaf"}]}', { ownPicture: (s) => s.join('/') === 'img/src' });
  assert.deepEqual([w.linkTo.href, w.img, w.news[0].src], ['/old', { src: '', alt: '' }, 'The Loaf']);
  assert.deepEqual(back('{"linkTo":{"href":"/old"},"img":{"alt":"x"},"href":"Then"}', { addresses: false }), [{ ...JSON.parse(PLACES), href: 'Then' }, true]);
});

test('an earlier version of a list written with its numbers as names: with an item more or less by now it stays as it is', () => {
  const now = '{"list":{"0":{"t":"New"},"1":{"t":"Two"}},"h1":"Now"}', back = (then) => { const r = react.putBack(now, then, 'src/kiln/data/a.json'); return [JSON.parse(r.text), r.kept]; };
  assert.deepEqual(back('{"list":{"0":{"t":"Old"},"1":{"t":"Two"}},"h1":"Then"}'), [{ list: { 0: { t: 'Old' }, 1: { t: 'Two' } }, h1: 'Then' }, false]);
  assert.deepEqual(back('{"list":{"0":{"t":"Old"}},"h1":"Then"}'), [{ list: { 0: { t: 'New' }, 1: { t: 'Two' } }, h1: 'Then' }, true]);
});
