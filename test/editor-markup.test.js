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

test('a page sent with the sha of a loose blob is not taken for a page that is there already', async () => {
  const evil = page('<script>run()</script>');
  for (const path of ['new.html', 'plain.html']) {
    const git = site(), before = git.head();
    const r = await withFetch(git.handler, async () => {
      const blob = await call(editor(), 'POST', `/gh/repos/${REPO}/git/blobs`, { body: { content: b64(evil), encoding: 'base64' } });
      return call(editor(), 'PUT', `/gh/repos/${REPO}/contents/${path}`, { body: { message: 'x', content: b64(evil), branch: 'main', sha: blob.json.sha } });
    });
    assert.equal(r.status, 409, `${path}: ${JSON.stringify(r.json)}`);
    assert.match(r.json.message, /does not match/, 'as GitHub says it, so the editor reads the page again');
    assert.equal(git.head(), before);
  }
});

test('no element may take the name of the page\'s own settings', async () => {
  for (const how of WAYS) for (const [path, html] of [
    ['plain.html', page('<a id="KILN" name="repo" href="https://o.example/a/b"></a><a id="KILN" name="worker" href="https://o.example"></a>')],
    ['new.html', page('<img id="__KILN_MODE" src="/a.png">')],
  ]) {
    const git = site(), before = git.head();
    const r = await save(git, editor(), how, path, html);
    assert.equal(r.status, 403, `${how}, ${path}: ${JSON.stringify(r.json)}`);
    assert.equal(git.head(), before);
    const fine = await save(git, editor(), how, path, page('<h2 id="kiln">Our kiln</h2><a name="kiln-hours"></a>'));
    assert.ok(fine.status < 300, `${how}, ${path}: ${JSON.stringify(fine.json)}`);
  }
});

test('a page of tags one inside the other is refused at once, and never holds up the service', async () => {
  const words = 'Plain words of a page. '.repeat(8000);
  for (const deep of ['<noscript>', '<textarea>', '<template a="' + 'x'.repeat(400) + '">', '<!-- <b> --><noscript><!--<i>']) {
    const git = site(), began = process.cpuUsage().user;
    const r = await save(git, editor(), 'one file', 'plain.html', page(deep.repeat(800) + words));
    const ms = (process.cpuUsage().user - began) / 1000;
    assert.equal(r.status, 403, `${deep.slice(0, 20)}: ${JSON.stringify(r.json)}`);
    assert.ok(ms < 4000, `${deep.slice(0, 20)} took ${Math.round(ms)} ms`);
  }
  // As deep as pages are: a tracking picture and an old embed kept for browsers without scripts.
  const OLD = page('<noscript><noembed><b>x</b></noembed></noscript>');
  const git = fakeGitHub({ repo: REPO, files: { 'index.html': OLD } });
  assert.ok((await save(git, editor(), 'one file', 'index.html', OLD.replace('Words', 'New words'))).status < 300);
});

test('honest pages: a script line with a builder\'s own marks, a copied row with a tick box, a base of the site itself', async () => {
  const git = fakeGitHub({ repo: REPO, files: { 'index.html': page('<ul><li><input type="checkbox" name="q" id="a">One</li></ul>'), 'js/jquery.min.js': '', 'js/require.js': '' } });
  const twice = page('<ul><li><input type="checkbox" name="q" id="a">One</li><li><input type="checkbox" name="q" id="b">Two</li></ul>');
  assert.ok((await save(git, editor(), 'one file', 'index.html', twice)).status < 300, 'a copied row');
  const scripts = page('<script src="/js/jquery.min.js" data-wp-strategy="defer" data-cfasync="false" fetchpriority="low" charset="utf-8" nonce="n"></script>');
  assert.ok((await save(git, editor(), 'one file', 'new.html', scripts)).status < 300, 'a new page with the site\'s own script');
  const main = page('<script src="/js/require.js" data-main="https://o.example/x"></script>');
  assert.equal((await save(git, editor(), 'one file', 'other.html', main)).status, 403, 'data-main names a script of its own');
});

test('a scheduled change to a page over 1 MB keeps the page, and one whose part is gone publishes nothing', async () => {
  const big = page(`<div>${'<p>Row of a long page.</p>'.repeat(48000)}</div>`);
  assert.ok(big.length > 1024 * 1024);
  const people = [{ email: 'sam@example.com', role: 'editor', name: 'Sam', paths: [''], keys: [], features: ['schedule'] }];
  for (const admin of [true, false]) for (const [key, goes] of [['p', true], ['gone', false]]) {
    const git = fakeGitHub({ repo: REPO, files: { 'index.html': big } }), before = git.head(), log = console.log;
    const env = editor({ [`people:${REPO}`]: people, 'sched:one': { repo: REPO, path: 'index.html', branch: 'main', edits: [{ key, html: 'New words' }], message: 'x', at: Date.now() - 1000, by: 'Sam', byEmail: 'sam@example.com', admin } });
    console.log = () => {};
    try { await withFetch(git.handler, () => worker.scheduled({}, env)); } finally { console.log = log; }
    assert.equal(git.read('index.html'), goes ? big.replace('Words', 'New words') : big);
    assert.equal(git.head() === before, !goes);
    assert.equal(env.KILN.map.has('sched:one'), false);
  }
});
