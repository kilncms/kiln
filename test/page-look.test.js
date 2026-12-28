/**
 * The look of the pages the service draws itself (worker/page-look.js): the sign-in by email, a link that no longer
 * works, /setup, the page that stops the notes. These check that a page asks nothing of any other address, that what
 * somebody typed is never taken for a part of the page, and that every page has one heading, a language and its look.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { lookPage } from '../worker/page-look.js';
import { stopNotesPage } from '../worker/auto-notes.js';
import { fakeKV } from './worker-harness.js';
import { cloudEnv, d1Skip } from './d1-fake.js';

const world = () => cloudEnv(fakeKV(), { CLOUD_DASHBOARD: 'https://app.example', CUSTOMER_MAIL_FROM: 'hello@kilncms.com', NOTIFY: { send: async () => ({ messageId: '1' }) } });
const get = async (env, path) => (await worker.fetch(new Request(`https://worker.example${path}`, { redirect: 'manual' }), env)).text();
/** The page without the letters and the K it carries, for a message somebody can read. */
const bare = (page) => page.replace(/data:[\w/]+;base64,[\w+/=]+/g, 'DATA');

test('every page of the family has the look, one heading, a language and a tab named after it', { skip: d1Skip }, async () => {
  const env = world();
  const pages = {
    ask: await get(env, '/email/login?for=dashboard'), gone: await get(env, `/email/open?t=${'a'.repeat(64)}&for=dashboard`), setup: await get(env, '/setup'),
    half: await get(env, '/auth/callback'), notes: await stopNotesPage(new URL(`https://worker.example/notes/stop?t=${'a'.repeat(32)}`)).text(),
  };
  for (const [name, page] of Object.entries(pages)) {
    assert.match(page, /<html lang="en">/, name);
    assert.equal((page.match(/<h1/g) || []).length, 1, name);
    const heading = /<h1>([^<]+)<\/h1>/.exec(page)[1];
    assert.ok(page.includes(`<title>${heading} · Kiln</title>`), `${name}: ${heading}`);
    assert.match(page, /<img class="mark" src="data:image\/webp;base64,/, name);
    assert.match(page, /name="viewport"/, name);
  }
});

test('a page fetches nothing: the letters and the K are in it, so no other address learns who is signing in', () => {
  const page = bare(lookPage('<h1>Hello</h1>', { mid: true, kick: 'site.example' }));
  assert.doesNotMatch(page, /https?:|url\((?!DATA)|@import|<script/);
  assert.equal((page.match(/DATA/g) || []).length, 3, 'the letters, the K and the same K for the tab');
});

test('the page that stops the notes lets its own letters and K through its rules, and nothing else', () => {
  const rules = stopNotesPage(new URL('https://worker.example/notes/stop')).headers.get('Content-Security-Policy');
  assert.match(rules, /default-src 'none'/); assert.match(rules, /img-src data:;/); assert.match(rules, /font-src data:;/);
  assert.doesNotMatch(rules, /https|\*/);
});

test('no script runs on a page of the service, and nothing on the way may write one into it', { skip: d1Skip }, async () => {
  const env = world();
  for (const path of ['/email/login?for=dashboard', `/email/open?t=${'a'.repeat(64)}&for=dashboard`, '/setup', '/auth/callback', `/notes/stop?t=${'a'.repeat(32)}`]) {
    const res = await worker.fetch(new Request(`https://worker.example${path}`, { redirect: 'manual' }), env);
    const rules = res.headers.get('Content-Security-Policy');
    assert.match(rules, /default-src 'none'/, path); assert.doesNotMatch(rules, /script-src/, path); assert.match(rules, /frame-ancestors 'none'/, path);
    assert.match(res.headers.get('Cache-Control'), /no-transform/, path);
  }
  const answer = await worker.fetch(new Request('https://worker.example/healthz'), env);
  assert.doesNotMatch(answer.headers.get('Cache-Control') || '', /no-transform/, 'only pages');
});

test('the line over the heading and the tab hold words, never a part of the page', () => {
  const page = bare(lookPage('<h1>A <em>b</em> c</h1>', { kick: '"><script>x</script>' }));
  assert.match(page, /<p class="kick">&quot;&gt;&lt;script&gt;x&lt;\/script&gt;<\/p>/);
  assert.match(page, /<title>A b c · Kiln<\/title>/);
});

test('a wrong address or code is said over its field, and read out with it', { skip: d1Skip }, async () => {
  const env = world();
  const res = await worker.fetch(new Request('https://worker.example/email/login', { method: 'POST', body: new URLSearchParams({ for: 'dashboard', email: '"><b>eve' }) }), env);
  const page = bare(await res.text());
  assert.equal(res.status, 400);
  assert.match(page, /<p class="note" id="note" role="alert">That does not look like an email address/);
  assert.match(page, /value="&quot;&gt;&lt;b&gt;eve" aria-invalid="true" aria-describedby="note"/);
  assert.ok(page.indexOf('id="note"') < page.indexOf('id="email"'));
});
