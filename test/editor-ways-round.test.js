/**
 * Ways an invited editor could once get code onto the owner's site past the guard, tried against the real handlers:
 *
 *   · A page saved as x.js/index.html or x.js.html, which a host answers at /x.js, and a new page that names it.
 *   · A new page that names a script the site does not have.
 *   · A settings block (front matter) at the top of an .html file, in any spelling, that a site's build would act on.
 *   · "Restore" of a commit that was never on the site (GitHub answers for any fork's), and of Markdown with a script in it.
 *   · A copy of a page by somebody who may not add pages.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDocumentWrite, checkNewPageWrite, scriptThere } from '../worker/sanitize-guard.js';
import { isSensitivePath } from '../worker/index.js';
import { editorEnv, withFetch, call, REPO, b64 } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';

const page = (body, head = '') => `<!doctype html><html><head><title>t</title>${head}</head><body>${body}</body></html>`;
const ADDS = { features: ['newpost', 'history', 'draft'] };
const put = (gh, env, path, content, more = {}) => withFetch(gh.handler, () => call(env, 'PUT', `/gh/repos/${REPO}/contents/${path}`, { body: { message: 'x', branch: 'main', content: b64(content), ...more } }));
/** The same file as a commit made of blobs, a tree and a commit, as "New post or page" sends it. */
const commit = (gh, env, files) => withFetch(gh.handler, async () => {
  const head = (await call(env, 'GET', `/gh/repos/${REPO}/git/ref/heads/main`)).json.object.sha, tree = [];
  for (const [path, text] of Object.entries(files)) tree.push({ path, mode: '100644', type: 'blob', sha: (await call(env, 'POST', `/gh/repos/${REPO}/git/blobs`, { body: { content: b64(text), encoding: 'base64' } })).json.sha });
  const base = (await call(env, 'GET', `/gh/repos/${REPO}/git/commits/${head}`)).json.tree.sha;
  const t = await call(env, 'POST', `/gh/repos/${REPO}/git/trees`, { body: { base_tree: base, tree } });
  return t.status > 299 ? t : call(env, 'POST', `/gh/repos/${REPO}/git/commits`, { body: { message: 'New page', tree: t.json.sha, parents: [head] } });
});

test('a script is a sensitive path; a page in a folder named like one is not', () => {
  for (const p of ['app.js', 'a/b.MJS', 'x.tsx', 'x.wasm']) assert.equal(isSensitivePath(p), true, p);
  for (const p of ['blog/next.js/index.html', 'blog/next.js/index.md', 'blog/about-js.html', 'js/index.html', 'news/v1.2/index.html']) assert.equal(isSensitivePath(p), false, p);
});

test('a new page a host would answer as a script: refused, alone and in a commit; one that is there is edited as any', async () => {
  const old = page('<h1 data-cms="t">Hi</h1>');
  const gh = fakeGitHub({ repo: REPO, files: { 'index.html': old, 'blog/next.js/index.html': old, 'assets/kiln.js': 'x' } }), env = editorEnv(ADDS);
  for (const p of ['blog/two.js/index.html', 'blog/one.js.html', 'x.mjs/index.html', 'a/b.JS.HTM', 'x.wasm/y.html', 'app.tsx/index.html']) {
    assert.equal((await put(gh, env, p, 'steal()')).status, 403, p);
    assert.equal((await commit(gh, env, { [p]: 'steal()' })).status, 403, p);
  }
  assert.ok((await commit(gh, env, { 'blog/next.js/index.html': old.replace('Hi', 'Hello') })).status < 300);
  assert.equal((await commit(gh, env, { 'blog/next.js/index.html': old.replace('<h1', '<script>steal()</script><h1') })).status, 403);
  assert.ok((await commit(gh, env, { 'blog/about-js.html': old })).status < 300);
});

test('a new page may name a script the site has, and no other', async () => {
  const files = { 'index.html': page('<h1 data-cms="t">Hi</h1>'), 'assets/kiln.js': 'x' };
  const gh = fakeGitHub({ repo: REPO, files }), env = editorEnv(ADDS);
  assert.ok((await put(gh, env, 'blog/good.html', page('<p>Hi</p>', '<script src="/assets/kiln.js" defer></script>'))).status < 300);
  assert.ok((await commit(gh, env, { 'blog/also.html': page('<p>Hi</p>', '<script src="../assets/kiln.js" defer></script>') })).status < 300);
  const none = page('<p>Hi</p>', '<script src="/nothing/here.js"></script>');
  assert.equal((await put(gh, env, 'blog/bad.html', none)).status, 403);
  assert.equal((await commit(gh, env, { 'blog/bad.html': none })).status, 403);
  assert.equal(gh.read('blog/bad.html'), null);
});

test('where a script is looked for: from the page, in a folder the site lies in, and under the repository\'s name', () => {
  const has = scriptThere(['public/assets/kiln.js', 'js/a b.js'], 'public/blog/post.html', 'ada/shop');
  assert.deepEqual(['/assets/kiln.js', '../assets/kiln.js?v=3', '/shop/assets/kiln.js', '/js/a%20b.js'].map(has), [true, true, true, true]);
  assert.deepEqual(['./assets/kiln.js', '/x/kiln.js', '/kiln.js/', '/', '/other/assets/kiln.js', '/%E0%A4%A'].map(has), [false, false, false, false, false, false]);
  assert.equal(scriptThere(['kiln.js'], 'post.html')('./kiln.js'), true);
  assert.ok(checkDocumentWrite(null, page('<script src="/x.js"></script>'), { has: () => false }));
  assert.equal(checkNewPageWrite(page('<script src="/built/app-1.js"></script>'), [page('<script src="/built/app-1.js"></script>')], { has: () => false }), null, 'one of its own pages has it, so a copy may');
});

test('a settings block at the top of a page: none is added and none is changed, however it is written', () => {
  const plain = page('<p>Hi</p>');
  const own = '---\ntitle: Hi\nlayout: base\n---\n' + plain;
  assert.equal(checkDocumentWrite(own, own.replace('<p>Hi', '<p>Hello')), null, 'the words below it change');
  for (const top of ['---js\n{}\n---\n', '---\u00a0js\nx()\n---\n', '---\fjs\nx()\n---\n', '---\u2003js\nx()\n---\n', '---\npermalink: /evil.js\n---\n', '---\ntemplateEngineOverride: pug\n---\n', '\ufeff---\npermalink: /evil.js\n---\n',
    '---\r\npermalink: /evil.js\r\n---\r\n', '+++\nurl = "/evil.js"\n+++\n', '{\n"url": "/evil.js"\n}\n', '---\npermalink: /evil.js\n']) {
    assert.ok(checkDocumentWrite(plain, top + plain), `${JSON.stringify(top)} on a page that has none`);
    assert.ok(checkDocumentWrite(own, top + plain), `${JSON.stringify(top)} in place of its own`);
    assert.ok(checkDocumentWrite(null, top + plain), `${JSON.stringify(top)} on a new page`);
    assert.ok(checkNewPageWrite(top + plain, [own]), `${JSON.stringify(top)} on a page from a template`);
  }
  assert.ok(checkDocumentWrite(own, own.replace('title: Hi', 'title: Hi\npermalink: /evil.js')));
  assert.equal(checkNewPageWrite(own.replace('<p>Hi', '<p>New'), [own]), null, 'a page made from a template keeps the template\'s');
  assert.equal(checkDocumentWrite('---\ntitle: a\n---\nBody', '---\ntitle: b\n---\nBody', { page: false }), null, 'a content file\'s is there to be edited');
});

test('restore: only a version the site has had, and none that brings a script back into Markdown', async () => {
  const md = '---\ntitle: Fair\n---\n\nOn the green.\n', file = 'src/content/blog/fair.md', mdx = 'src/content/blog/fair.mdx';
  const files = { 'index.html': page('<h1 data-cms="t">Hi</h1>'), [file]: md, [mdx]: md };
  const gh = fakeGitHub({ repo: REPO, files }), env = editorEnv(ADDS);
  const back = (f, toSha, set) => withFetch(gh.handler, () => call(env, 'POST', '/source/revert', { body: { repo: REPO, branch: 'main', toSha, ...(set ? { files: [f] } : { file: f }) } }));
  const first = gh.head('main');
  gh.refs.set('heads/side', first);
  const stranger = gh.commit({ [file]: md.replace('green', 'moon'), [mdx]: md + '\nexport const x = 1;\n' }, { branch: 'side', message: 'a fork\'s' });
  gh.commit({ [file]: md.replace('green', 'square'), [mdx]: md.replace('green', 'square') });
  for (const set of [false, true]) {
    const no = await back(file, stranger, set);
    assert.deepEqual([no.status, no.json.code], [403, 'not_in_history'], set ? 'a set' : 'one file');
  }
  assert.equal((await back(file, first)).status, 200);
  assert.equal(gh.read(file), md);
  // A script the owner once had in it and took out.
  const withCode = gh.commit({ [file]: md + '\n<img src=x onerror="own()">\n', [mdx]: md + '\n{globalThis.own()}\n' });
  gh.commit({ [file]: md, [mdx]: md });
  for (const f of [file, mdx]) for (const set of [false, true]) assert.equal((await back(f, withCode, set)).status, 403, `${f} ${set}`);
  assert.equal(gh.read(mdx), md);
});

test('a copy of an entry is a new page: it takes the New posts & pages tool', async () => {
  const file = 'src/content/blog/fair.md', gh = fakeGitHub({ repo: REPO, files: { [file]: '---\ntitle: Fair\n---\n\nBody\n' } });
  const copy = (features) => withFetch(gh.handler, () => call(editorEnv({ features }), 'POST', '/source/duplicate', { body: { repo: REPO, file } }));
  const no = await copy(['history']);
  assert.deepEqual([no.status, no.json.code], [403, 'grant_required']);
  assert.ok((await copy(['newpost'])).status < 300);
});
