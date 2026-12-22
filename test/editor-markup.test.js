/**
 * What an invited editor saves is judged as the page a visitor's browser will
 * make of it. These tests drive the real request handlers by every way an
 * editor's page can reach the site (one file, a commit of several, an old
 * version put back, a schedule), against the in-memory GitHub. The rules
 * themselves are tested one by one in sanitize-guard.test.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { REPO, ORIGIN, SESSION, editorEnv, fakeKV, withFetch, call, b64 } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body><h1 data-cms="h">Hi</h1><p data-cms="p">Words</p>${body}</body></html>`;
const OWN = page('<form action="/subscribe"><input name="e"></form><script>own()</script>');
const utf16 = (text, big) => { const b = Buffer.from('\uFEFF' + text, 'utf16le'); return big ? b.swap16() : b; };
const editor = (seed) => editorEnv({ features: ['newpost', 'schedule', 'history'] }, seed);
const site = () => fakeGitHub({ repo: REPO, files: { 'index.html': OWN, 'plain.html': page('') } });

async function save(git, env, how, path, bytes) {
  return withFetch(git.handler, async () => {
    const content = b64(bytes), head = git.head(), was = git.trees.get(git.commits.get(head).tree).get(path);
    if (how === 'one file') return call(env, 'PUT', `/gh/repos/${REPO}/contents/${path}`, { body: { message: 'x', content, branch: 'main', ...(was && { sha: was.sha }) } });
    const blob = await call(env, 'POST', `/gh/repos/${REPO}/git/blobs`, { body: { content, encoding: 'base64' } });
    const tree = await call(env, 'POST', `/gh/repos/${REPO}/git/trees`, { body: { base_tree: git.commits.get(head).tree, tree: [{ path, mode: '100644', type: 'blob', sha: blob.json.sha }] } });
    const made = await call(env, 'POST', `/gh/repos/${REPO}/git/commits`, { body: { message: 'x', tree: tree.json.sha, parents: [head] } });
    if (made.status >= 300) return made;
    return call(env, 'PATCH', `/gh/repos/${REPO}/git/refs/heads/main`, { body: { sha: made.json.sha } });
  });
}
const WAYS = ['one file', 'a commit'];

test('a page in another encoding is refused by both ways a page is saved, new or not', async () => {
  const evil = page('<script>run()</script>');
  for (const how of WAYS) for (const path of ['plain.html', 'new.html']) {
    for (const [name, bytes] of [['UTF-16LE', utf16(evil)], ['UTF-16BE', utf16(evil, true)], ['Latin-1', Buffer.from(page('caf\xe9'), 'latin1')]]) {
      const git = site(), before = git.head();
      const r = await save(git, editor(), how, path, bytes);
      assert.equal(r.status, 403, `${how}, ${path}, ${name}: ${JSON.stringify(r.json)}`);
      assert.equal(r.json.code, 'not_utf8');
      assert.match(r.json.error, /Save it as UTF-8, or ask the site owner/);
      assert.equal(git.head(), before);
    }
    const git = site();
    const r = await save(git, editor(), how, path, '\uFEFF' + page('café 🎈'));   // UTF-8 with its own mark
    assert.ok(r.status < 300, `${how}, ${path}: ${JSON.stringify(r.json)}`);
  }
});

test('markup that only a browser sees, and an address that only looks like the site\'s, are refused by both ways', async () => {
  for (const how of WAYS) for (const [path, html] of [
    ['index.html', OWN.replace('Words', '<select><img src=x onerror="run()"></select>')],
    ['index.html', OWN.replace('<script>own()</script>', '<svg><script href="https://evil.example/x.js">own()</script></svg>')],
    ['index.html', OWN.replace('<form action="/subscribe">', '<form data="/subscribe" action="https://evil.example/">')],
    ['index.html', OWN.replace('Words', '<img name="currentScript" src="https://evil.example/kiln.js">')],
    ['new.html', page('<script src="/\\evil.example/x.js"></script>')],
    ['new.html', page('<script src="/uploads/menu.pdf"></script>')],
  ]) {
    const git = site(), before = git.head();
    const r = await save(git, editor(), how, path, html);
    assert.equal(r.status, 403, `${how}: ${html}`);
    assert.match(r.json.error, /cannot add scripts/);
    assert.equal(git.head(), before);
  }
  for (const how of WAYS) {
    const git = site();
    assert.ok((await save(git, editor(), how, 'index.html', OWN.replace('Words', 'Other <b>words</b>, 5 &lt; 6'))).status < 300, how);
    assert.match(git.read('index.html'), /Other <b>words/);
  }
});

test('an old version in another encoding is not put back by an editor', async () => {
  const git = fakeGitHub({ repo: REPO, files: { 'index.html': utf16(page('<script>run()</script>')) } });
  const old = git.head();
  git.commit({ 'index.html': page('') });
  for (const body of [{ file: 'index.html' }, { files: ['index.html'] }]) {
    const r = await withFetch(git.handler, () => call(editor(), 'POST', '/source/revert', { body: { repo: REPO, branch: 'main', toSha: old, ...body } }));
    assert.equal(r.status, 403, JSON.stringify(r.json));
    assert.equal(r.json.code, 'not_utf8');
  }
});

test('a schedule goes out only when the whole page it makes passes: parts that are harmless alone can add up', async () => {
  const people = [{ email: 'sam@example.com', role: 'editor', name: 'Sam', paths: [''], keys: [], features: ['schedule'] }];
  const due = (edits, more = {}) => ({ [`people:${REPO}`]: people, 'sched:one': { repo: REPO, path: 'index.html', branch: 'main', edits, message: 'x', at: Date.now() - 1000, by: 'Sam', byEmail: 'sam@example.com', admin: false, ...more } });
  const fire = async (seed) => {
    const git = site(), env = editor(seed), log = console.log;
    console.log = () => {};
    try { await withFetch(git.handler, () => worker.scheduled({}, env)); } finally { console.log = log; }
    return { page: git.read('index.html'), left: env.KILN.map.has('sched:one') };
  };
  const good = await fire(due([{ key: 'p', html: 'New words' }]));
  assert.match(good.page, /New words/);
  assert.equal(good.left, false);
  // Two parts, neither with a whole tag in it.
  const PARTS = [{ key: 'h', html: "<img title='" }, { key: 'p', html: "' src=x onerror=run()>" }];
  const bad = await fire(due(PARTS));
  assert.equal(bad.page, OWN);
  assert.equal(bad.left, false, 'it is not tried again');
  // What the owner scheduled is not held to this.
  const owner = await fire(due(PARTS, { admin: true }));
  assert.match(owner.page, /onerror=run/);
});

test('an owner\'s own save is not held to any of this', async () => {
  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV({ [`itok:${REPO}`]: 'installation-token',
    [`osess:${SESSION}`]: { v: 1, token: 'gho_owner', login: 'rosa', repo: REPO, origin: ORIGIN, created: Date.now() } }) };
  for (const how of WAYS) {
    const git = site();
    const r = await save(git, env, how, 'index.html', OWN.replace('Words', '<select><img src=x onerror="mine()"></select><script src="https://w.example/w.js"></script>'));
    assert.ok(r.status < 300, `${how}: ${JSON.stringify(r.json)}`);
    assert.match(git.read('index.html'), /mine\(\)/);
  }
});

test('a page in a folder called "contents" is judged by its whole name, by both ways a page is saved', async () => {
  const evil = page('<script>run()</script>');
  for (const how of WAYS) for (const path of ['a.css/contents/new.html', 'contents/new.html', 'blog/contents/contents/new.html']) {
    const git = site(), before = git.head();
    const bad = await save(git, editor(), how, path, evil);
    assert.equal(bad.status, 403, `${how}, ${path}: ${JSON.stringify(bad.json)}`);
    assert.match(bad.json.error, /cannot add scripts/);
    assert.equal(git.head(), before);
    const good = await save(git, editor(), how, path, page(''));
    assert.ok(good.status < 300, `${how}, ${path}: ${JSON.stringify(good.json)}`);
  }
});

test('a write whose address is not a plain path to a file is refused before anything is asked of GitHub', async () => {
  for (const tail of ['a.css//new.html', 'new.html/', '/new.html', 'a%5Cnew.html', 'new.html%00.css', 'new.html%0A', '%E0%A4%A']) {
    const git = site(), before = git.head();
    const r = await withFetch(git.handler, () => call(editor(), 'PUT', `/gh/repos/${REPO}/contents/${tail}`, { body: { message: 'x', content: b64(page('')), branch: 'main' } }));
    assert.ok(r.status === 400 || r.status === 403, `${tail}: ${r.status} ${JSON.stringify(r.json)}`);
    assert.equal(git.head(), before);
  }
});
