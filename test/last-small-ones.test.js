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
import { overText } from '../src/editor/set-sheet.js';
import { withFetch, jsonRes, call, REPO, ORIGIN, fakeKV } from './worker-harness.js';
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
