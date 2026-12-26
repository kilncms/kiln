/** What people left on a page goes along to its new address (worker/page-moved.js, POST /page/moved). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPO, editorEnv, withFetch, call, jsonRes } from './worker-harness.js';
import { pathsMoved } from '../worker/page-moved.js';

const inScope = (f, paths) => paths.map(p => p.replace(/^\/+|\/+$/g, '')).some(p => !p || f === p || f.startsWith(`${p}/`));

test('who may edit it: exactly this page, or the folder and this page beside it', () => {
  const go = (paths, from = 'about/index.html', to = 'our/index.html') => pathsMoved(paths, from, to, inScope);
  assert.deepEqual(go(['about/index.html', 'c.html']), ['our/index.html', 'c.html']);
  assert.deepEqual(go(['/about/index.html/']), ['our/index.html']);
  assert.deepEqual(go(['about']), ['about', 'our/index.html']);
  assert.deepEqual(go(['about', 'our']), ['about', 'our']);
  assert.deepEqual(go(['blog'], 'blog/a.html', 'blog/b.html'), ['blog']);
  const same = ['c.html'], all = [''];
  assert.equal(go(same), same); assert.equal(go(all), all); assert.equal(go(undefined), undefined); assert.equal(go([]).length, 0);
});

test('comments, waiting suggestions, scheduled changes, people and tokens go along; other pages and other sites stay', async () => {
  const env = editorEnv();
  const put = (k, v, o) => env.KILN.put(k, JSON.stringify(v), o), get = (k) => env.KILN.get(k, 'json');
  const c = (page, id, repo = REPO) => `cmt:${repo}:${encodeURIComponent(page)}:${id}`;
  await put(`people:${REPO}`, [{ email: 'a@b.c', role: 'editor', paths: ['about.html'] }, { email: 'd@b.c', role: 'editor', paths: ['c.html'] }, { email: 'm@b.c', role: 'member' }]);
  await put(c('about.html', 'aaaaaaaaaaaa'), { id: 'aaaaaaaaaaaa', page: 'about.html', status: 'open', messages: [{ text: 'hi' }] });
  await put(c('c.html', 'bbbbbbbbbbbb'), { id: 'bbbbbbbbbbbb', page: 'c.html' });
  await put(c('about.html', 'cccccccccccc', 'other/site'), { id: 'cccccccccccc', page: 'about.html' });
  await put(`sug:${REPO}:111111111111`, { id: '111111111111', page: 'about.html', status: 'open' });
  await put(`sug:${REPO}:222222222222`, { id: '222222222222', page: 'about.html', status: 'approved' });
  await put(`sug:${REPO}:333333333333`, { id: '333333333333', page: 'c.html', status: 'open' });
  await put('sched:1', { repo: REPO, path: 'about.html', desc: 'about.html', at: Date.now() + 9e6 });
  await put('sched:2', { repo: 'other/site', path: 'about.html', at: Date.now() + 9e6 });
  await put('sched:3', { repo: REPO, kind: 'source', path: 'about.html', at: Date.now() + 9e6 });
  await put('atok:x', { id: 'x', repo: REPO, name: 'T', paths: ['about.html'], kind: 'publish' }, { metadata: { repo: REPO } });
  let there = false, push = true;
  const github = async (url) => {
    if (/\/contents\/our-story\.html\?ref=main$/.test(url)) return there ? jsonRes({ sha: 'x' }) : jsonRes({ message: 'Not Found' }, 404);
    if (url === `https://api.github.com/repos/${REPO}`) return jsonRes({ id: 7, full_name: REPO, permissions: { push }, default_branch: 'main' });
  };
  await withFetch(github, async () => {
    const ask = (body, headers = { Authorization: 'Bearer gho_owner', 'X-Kiln-Session': '' }) => call(env, 'POST', '/page/moved', { headers, body: { repo: REPO, from: 'about.html', to: 'our-story.html', ...body } });
    // An invited editor, or somebody who may not change the repository: refused, and nothing is touched.
    assert.equal((await call(env, 'POST', '/page/moved', { body: { repo: REPO, from: 'about.html', to: 'our-story.html' } })).status, 403);
    push = false;
    assert.equal((await ask({}, { Authorization: 'Bearer gho_stranger', 'X-Kiln-Session': '' })).status, 403);
    push = true;
    assert.deepEqual((await ask({ ask: true })).json, { ok: true });
    const early = await ask({});
    assert.deepEqual([early.status, early.json.code], [409, 'not_there']);
    for (const bad of [{ to: 'about.html' }, { to: '../x.html' }, { to: '.github/x.html' }, { to: 'a.js' }, { branch: 'a..b' }, { part: 'all' }, { skip: -1 }]) assert.equal((await ask(bad)).status, 400, JSON.stringify(bad));
    assert.deepEqual((await get(`people:${REPO}`))[0].paths, ['about.html']);
    there = true;
    let next = {}, moved = [];
    while (next) { const r = await ask(next); assert.equal(r.status, 200, JSON.stringify(r.json)); moved.push(r.json.moved); next = r.json.next; }
    assert.deepEqual(moved, [2, 1, 1, 1]);
  });
  assert.deepEqual((await get(`people:${REPO}`)).map(p => p.paths), [['our-story.html'], ['c.html'], undefined]);
  assert.deepEqual((await get('atok:x')).paths, ['our-story.html']);
  assert.equal(await get(c('about.html', 'aaaaaaaaaaaa')), null);
  assert.deepEqual([(await get(c('our-story.html', 'aaaaaaaaaaaa'))).page, (await get(c('our-story.html', 'aaaaaaaaaaaa'))).messages.length], ['our-story.html', 1]);
  assert.ok(await get(c('c.html', 'bbbbbbbbbbbb')) && await get(c('about.html', 'cccccccccccc', 'other/site')));
  assert.deepEqual([(await get(`sug:${REPO}:111111111111`)).page, (await get(`sug:${REPO}:222222222222`)).page, (await get(`sug:${REPO}:333333333333`)).page], ['our-story.html', 'about.html', 'c.html']);
  assert.deepEqual([(await get('sched:1')).path, (await get('sched:1')).desc, (await get('sched:2')).path, (await get('sched:3')).path], ['our-story.html', 'our-story.html', 'about.html', 'about.html']);
});
