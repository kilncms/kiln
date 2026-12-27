/**
 * The small faults of the December reading: each one a person could meet, none
 * that loses a site. One test each, named by what the person saw.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { inlineMarkdown } from '../src/adapters/markdown.js';
import { entryForm, entryValues } from '../src/editor/source-entries.js';
import { readableName } from '../src/editor/names.js';
import { publicAddress } from '../src/editor/site-map.js';
import { menuLinks, rewriteMenu } from '../src/editor/menu-links.js';
import { withGoogle } from '../src/editor/settings-line.js';
import { checkFragment, checkFragmentOver } from '../worker/sanitize-guard.js';
import { changedUnder, comparedAs, reviewed, withAttrs } from '../src/editor/before.js';
import { readValues } from '../src/engine.js';
import { cssUrls } from '../cli/rescue.mjs';
import { readFileSync } from 'node:fs';
import { overText } from '../src/editor/set-sheet.js';
import { editorEnv, SESSION, withFetch, jsonRes, call, REPO, ORIGIN, fakeKV } from './worker-harness.js';
import { cloudEnv, addAccount, addSite, d1Skip } from './d1-fake.js';

const text = (s) => ({ nodeType: 3, nodeValue: s });
const el = (tag, ...kids) => ({ nodeType: 1, tagName: tag, childNodes: kids.map(k => (typeof k === 'string' ? text(k) : k)), getAttribute: () => null });

test('Markdown: bold and italics never show their marks to a visitor', () => {
  const md = (...kids) => inlineMarkdown(el('P', ...kids), { strong: '**', em: '_' });
  assert.equal(md(el('STRONG', 'Preis:'), '10 Euro'), '<strong>Preis:</strong>10 Euro');
  assert.equal(md('これは', el('STRONG', '「重要」'), 'です'), 'これは<strong>「重要」</strong>です');
  assert.equal(md('un', el('EM', 'believ'), 'able'), 'un*believ*able');
  // Where Markdown reads the marks they stay marks.
  assert.equal(md('a ', el('STRONG', 'b'), ' c'), 'a **b** c');
  assert.equal(md('x', el('STRONG', 'bold'), 'y'), 'x**bold**y');
  assert.equal(md('Say (', el('EM', 'hi'), ').'), 'Say (_hi_).');
  assert.equal(md(el('STRONG', el('EM', 'both')), ' z'), '**_both_** z');
  assert.equal(md('one ', el('STRONG', 'two '), 'three'), 'one **two** three');
});

test('a new entry: what the site would turn away is said in the box, and numbers are numbers', () => {
  const doc = { version: 1, collections: { blog: { type: 'object', required: ['title', 'day', 'seats', 'level', 'sizes'], properties: {
    title: { type: 'string' }, day: { type: 'string', format: 'date' }, seats: { type: 'integer' }, level: { enum: [1, 2, 3] }, sizes: { type: 'array', items: { type: 'integer' } } } } } };
  const form = entryForm(doc, 'blog');
  const typed = { title: 'A', day: '2026-12-05', seats: '2', level: '2', sizes: '4, 5' };
  const take = (over) => entryValues(form, { ...typed, ...over }, { doc, collection: 'blog' });
  assert.ok(form.schema, 'the schema is read');
  assert.deepEqual(take({}).fields, { title: 'A', day: '2026-12-05', seats: 2, level: 2, sizes: [4, 5] });
  assert.match(take({ day: '2026-13-05' }).problem.sentence, /date/);
  assert.match(take({ seats: '2.5' }).problem.sentence, /whole number/);
  assert.match(take({ sizes: '4, big' }).problem.sentence, /whole numbers/);
});

test('parts numbered in one word keep their number, and a stamp of the editor’s is still left out', () => {
  const three = ['card1_title', 'card2_title', 'card3_title'].map(readableName);
  assert.equal(new Set(three).size, 3, three.join(', '));
  assert.equal(readableName('gallery_mf3k2a9x'), 'Gallery');
});

test('a home page that calls itself /home is in no folder of that name', () => {
  const home = '<link rel="canonical" href="https://shop.example.org/home">';
  assert.equal(publicAddress({ home, here: 'https://shop.example.org/', at: 'index.html' }), null);
  const folder = '<link rel="canonical" href="https://shop.example.org/en/">';
  assert.deepEqual(publicAddress({ home: folder, here: 'https://shop.example.org/en/about', at: 'about.html' }), { origin: 'https://shop.example.org', top: '/en' });
});

test('a new link in a menu with a dropdown is written with its list item', () => {
  const inner = '<li><a href="/">Home</a></li><li class="has"><span><a href="/shop.html">Shop</a></span></li><li><a href="/contact.html">Contact</a></li>';
  const was = menuLinks(inner);
  const out = rewriteMenu(inner, was, [...was.map((l, from) => ({ ...l, from })), { from: null, label: 'New page', href: '/new.html' }]);
  assert.match(out, /<li><a href="\/new\.html">New page<\/a><\/li>/);
});

test('one page with too many new pictures is sent to the page itself, not round in circles', () => {
  const over = { what: 'pictures', max: 20, count: 23 };
  assert.match(overText(over, 1), /Open the page and publish it there/);
  assert.match(overText(over, 3), /Publish the first pages now/);
});

test('a waiting suggestion is on the owner’s list behind any number of decided ones', async () => {
  const id = 'b'.repeat(64), seed = { 'app:creds': { app_id: 1, slug: 'k', client_id: 'c', client_secret: 's' }, [`rsee:${REPO}`]: { id: 42, name: REPO }, [`itok:${REPO}`]: 'inst',
    [`osess:${id}`]: { v: 1, token: 'ghu_live', token_exp: Date.now() + 8 * 3600e3, refresh_token: 'r', login: 'rosa', uid: 7, repo: REPO, rid: 42, origin: ORIGIN, created: Date.now() } };
  const kv = fakeKV(seed);
  const one = (n, status) => ({ id: n, page: 'index.html', by: 'Susan', email: 's@x.example', ts: 1000, note: '', edits: [{ key: 'a', html: 'x' }], status, decided: status === 'open' ? null : { by: 'rosa', ts: 2000 } });
  for (let i = 0; i < 950; i++) { const n = i.toString(16).padStart(12, '0'); await kv.put(`sug:${REPO}:${n}`, JSON.stringify(one(n, 'declined')), { metadata: { decided: true } }); }
  await kv.put(`sug:${REPO}:fedcba987654`, JSON.stringify(one('fedcba987654', 'open')));
  await withFetch(async (url) => (url.includes('/repos/') ? jsonRes({ id: 42, full_name: REPO, permissions: { push: true } }) : undefined), async () => {
    const r = await call({ ALLOWED_ORIGINS: ORIGIN, KILN: kv }, 'GET', `/suggestions?repo=${REPO}`, { session: id });
    assert.equal(r.status, 200);
    assert.equal(r.json.counts.open, 1);
    assert.ok(r.json.suggestions.some(s => s.id === 'fedcba987654'));
  });
});

test('free days that began with a site since removed are said to the dashboard, and a new person hears nothing of them', { skip: d1Skip }, async () => {
  const kv = fakeKV(), env = cloudEnv(kv, { CLOUD_ADMIN: 'ada' });
  addAccount(env, { id: 'acct-n', github_login: 'ben-example', email: 'ben@example.com', created_at: Date.now() - 60 * 1000 });
  kv.map.set('csess:tok-n', JSON.stringify({ account_id: 'acct-n', login: 'ben-example', uid: 9, gh: 'gho_n' }));
  const me = () => withFetch(async () => undefined, async () => (await worker.fetch(new Request('https://worker.example/cloud/me', { headers: { Authorization: 'Bearer tok-n' } }), env)).json());
  assert.equal('days_begun' in await me(), false);
  await env.kiln_cloud.prepare('INSERT INTO kept_starts (id, account_id, at, site_id) VALUES (?, ?, ?, ?)').bind('start-1', 'acct-n', Date.now() - 3 * 86400e3, 'site-gone').run();
  assert.equal((await me()).days_begun, true);
  addSite(env, { id: 'site-new', account_id: 'acct-n', repo: 'ben-example/shop', origin: 'https://shop.example' });
  assert.equal('days_begun' in await me(), false, 'with a site on the list its own row says the days');
});

test('every link of a menu taken out and new ones put in: the new ones stand in the list, and its tags stay whole', () => {
  for (const inner of ['<ul>\n<li><a href="/a">A</a></li>\n</ul>', '<ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li></ul>', '\n  <a href="/a">A</a>\n  <a href="/b">B</a>\n', '<div class="i"><span><a href="/a">A</a></span></div>']) {
    const out = rewriteMenu(inner, menuLinks(inner), [{ from: null, label: 'Z', href: '/z' }]);
    assert.deepEqual(menuLinks(out).map(l => l.label), ['Z'], out);
    assert.doesNotMatch(out, /<\/<|<\s|>ul>/, out);
    assert.equal((out.match(/<ul/g) || []).length, (inner.match(/<ul/g) || []).length, out);
    if (/<ul/.test(inner)) assert.match(out, /<ul>\s*<li><a href="\/z">Z<\/a><\/li>\s*<\/ul>/);
  }
});

test('a settings file with sign-in on the same line is left alone, not said to be saved', () => {
  assert.equal(withGoogle("window.KILN = { repo: 'a/b', auth: { google: true } };", false), null);
  assert.match(withGoogle("window.KILN = {\n  repo: 'a/b',\n};", true), /auth: \{ google: true \}/);
  for (const line of ['  "auth": { google: true },', "  'auth': { google: true },", '  /* ours */ auth: { google: true },']) assert.equal(withGoogle(`window.KILN = {\n${line}\n};`, false), null, line);
  assert.ok(withGoogle("window.KILN = {\n  author: 'Ada',\n};", true));
});

test('a style sheet’s image-set is read once: the file, not its kind and not the address inside url()', () => {
  assert.deepEqual(cssUrls('.x{background-image:image-set(URL("a.png") 1x)}'), ['a.png']);
  assert.deepEqual(cssUrls('.x{background-image:image-set(url("a.png") 1x, "b.png" 2x, "c.avif" type("image/avif"))}').sort(), ['a.png', 'b.png', 'c.avif']);
});

test('a film or a form of the site’s own may stay in words that are scheduled or suggested; nothing may join it', () => {
  const film = '<p>Watch.</p><iframe src="https://www.youtube.com/embed/x"></iframe><form action="/go"><input name="a"></form>';
  assert.ok(checkFragment(film), 'by itself it is refused');
  assert.equal(checkFragmentOver(film, film.replace('Watch.', 'Watch now.')), null);
  assert.ok(checkFragmentOver(film, film.replace('embed/x', 'embed/y')), 'another film');
  assert.ok(checkFragmentOver(film, `${film}<iframe src="https://www.youtube.com/embed/x"></iframe>`), 'the same film twice');
  assert.ok(checkFragmentOver(film, `${film}<img src="x" onerror="go()">`), 'a handler');
  assert.ok(checkFragmentOver(film, `${film}<a href="javascript:go()">x</a>`), 'a script address');
  assert.ok(checkFragmentOver(film, `${film}<a href="`), 'a tag left open');
  assert.ok(checkFragmentOver('', film), 'where the part holds none');
  assert.ok(checkFragment('<p>Hello</p><template><p>'), 'a <template> left open would take in the page after it');
  assert.equal(checkFragment('<p>Hello <b>you</b></p>'), null);
});

test('after the page’s file is read again, a waiting change still rests on what it was made against', () => {
  const page = (words, src) => `<h1 data-cms="a">${words}</h1><img data-cms="b" src="${src}">`;
  const before = page('Old', '/old.png'), theirs = page('Theirs', '/theirs.png'), edits = [{ key: 'a' }, { key: 'b', attr: 'src' }], keys = edits.map(comparedAs);
  const prior = reviewed(null, { path: 'index.html', sha: 'one', keys, values: withAttrs(readValues(before), before, edits) });
  const now = withAttrs(readValues(theirs), theirs, edits);
  assert.deepEqual(changedUnder({ keys, freshSha: 'two', pageSha: 'two', freshValues: () => now, baseline: now, prior }), keys);
  const same = withAttrs(readValues(before), before, edits);
  assert.deepEqual(changedUnder({ keys, freshSha: 'two', pageSha: 'two', freshValues: () => same, baseline: same, prior }), [], 'nothing of theirs there: no question');
  assert.match(readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8'), /state\.before = reviewed\(prior, \{ path: old\.path, sha: prior \? prior\.sha : old\.sha/);
});

test('the service reads the page before it says no: a film of the site’s own may be suggested and scheduled beside', async () => {
  const film = '<p>Watch.</p><iframe src="https://www.youtube.com/embed/x"></iframe>', page = `<!doctype html><body><div data-cms="a">${film}</div></body>`;
  const asked = [];
  const gh = async (url) => { if (/\/contents\//.test(url)) { asked.push(url); return jsonRes({ sha: 's', content: Buffer.from(page).toString('base64'), encoding: 'base64' }); } return undefined; };
  const suggests = editorEnv({ mode: 'suggest' }), edits = editorEnv({ features: ['schedule'] });
  await withFetch(gh, async () => {
    const send = (html) => call(suggests, 'POST', '/suggestions', { session: SESSION, body: { repo: REPO, path: 'index.html', edits: [{ key: 'a', html }] } });
    const plan = (html) => call(edits, 'POST', '/schedule', { session: SESSION, body: { repo: REPO, path: 'index.html', edits: [{ key: 'a', html }], at: new Date(Date.now() + 3600e3).toISOString() } });
    assert.equal((await send(film.replace('Watch.', 'Watch now.'))).status, 200);
    const planned = await plan(film.replace('Watch.', 'Watch now.')); assert.equal(planned.status, 200, JSON.stringify(planned.json));
    assert.equal((await send(film.replace('embed/x', 'embed/y'))).status, 422);
    assert.equal((await plan(`${film}<script>go()</script>`)).status, 403);
    const n = asked.length;
    assert.equal((await send('<p>Plain words.</p>')).status, 200);
    assert.equal((await plan('<p>Plain words.</p>')).status, 200);
    assert.ok(asked.length - n <= 1, 'plain words ask for no more than before');
  });
});
