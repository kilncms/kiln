/**
 * An assistant suggests, the owner approves: the kind of an API token
 * (reads, suggests, publishes), and what a token that suggests can do. The
 * real request handlers run against a pretend GitHub that keeps its files.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORIGIN, REPO, SESSION, githubWrites } from './worker-harness.js';
import { PAGE, oldToken, world } from './assistant-world.js';
import worker from '../worker/index.js';

const TITLE = { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread' }], message: 'Say it is warm' };

test('a new token suggests unless its maker says otherwise', async () => {
  const w = world();
  await w.run(async () => {
    const kind = async (over) => { const t = await w.token(over); return [t.status, t.json.record?.kind]; };
    assert.deepEqual(await kind({}), [200, 'suggest']);
    assert.deepEqual(await kind({ readonly: false }), [200, 'suggest'], '"not read-only" does not say that it may publish');
    assert.deepEqual(await kind({ readonly: true }), [200, 'read'], 'scripts that ask for a read-only token still get one');
    for (const k of ['read', 'suggest', 'publish']) assert.deepEqual(await kind({ kind: k }), [200, k]);
    for (const over of [{ kind: 'write' }, { kind: '' }, { kind: null }, { kind: 'publish', readonly: true }]) {
      const t = await w.token(over);
      assert.equal(t.status, 400, JSON.stringify(over));
      assert.equal(t.json.code, 'bad_kind');
      assert.match(t.json.error, /\.$/);
    }
    // A service put back to the version before this one knows only `readonly`: there a token that suggests reads, and does not publish.
    assert.deepEqual((await w.token({})).json.record.readonly, true);
    assert.deepEqual((await w.token({ kind: 'publish' })).json.record.readonly, false);
  });
});

test('every token made before kinds does what it did, and the list says which kind it is', async () => {
  const old = oldToken();
  const w = world({ kv: old.kv });
  await w.run(async () => {
    const r = await w.edit(old, TITLE);
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.ok(r.json.commit.sha);
    assert.match(w.pages.get('index.html'), /Warm bread/);
    assert.deepEqual(w.commits.map(c => [c.message, c.author.name]), [['Say it is warm', 'newsletter (via Kiln API)']]);
    assert.equal(w.stored().length, 0);
    const list = await w.owner('GET', `/admin/api-tokens?repo=${encodeURIComponent(REPO)}`);
    assert.deepEqual(list.json.tokens.map(t => t.kind), ['publish']);
    assert.equal('kind' in w.stored('atok:')[0].v, false, 'and its record is left as it is');
  });
  const reads = oldToken({ readonly: true });
  const r = world({ kv: reads.kv });
  await r.run(async () => {
    const got = await r.edit(reads, TITLE);
    assert.equal(got.status, 403);
    assert.equal(got.json.error, 'read-only token');
    assert.equal((await r.owner('GET', `/admin/api-tokens?repo=${encodeURIComponent(REPO)}`)).json.tokens[0].kind, 'read');
  });
});

test('a kind the service does not know only reads', async () => {
  const odd = oldToken({ kind: 'everything' });
  const w = world({ kv: odd.kv });
  await w.run(async (calls) => {
    assert.equal((await w.edit(odd, TITLE)).status, 403);
    assert.equal(githubWrites(calls).length, 0);
  });
});

test('the edit of a token that suggests waits for the owner, and the answer cannot be taken for a publish', async () => {
  const w = world();
  await w.run(async (calls) => {
    const t = await w.token();
    const r = await w.edit(t, { ...TITLE, edits: [...TITLE.edits, { key: 'hero.img', attr: 'alt', value: 'Two loaves' }, { key: 'nowhere', html: 'x' }] });
    assert.equal(r.status, 202);
    assert.equal(r.json.suggested, true);
    assert.equal(r.json.page, 'index.html');
    assert.match(r.json.id, /^[a-f0-9]{12}$/);
    assert.deepEqual(r.json.keys, ['hero.title', 'hero.img']);
    assert.deepEqual(r.json.skipped.map(s => s.key), ['nowhere']);
    for (const no of ['ok', 'commit', 'applied']) assert.equal(no in r.json, false, no);
    assert.equal(githubWrites(calls).length, 0);
    assert.equal(w.pages.get('index.html'), PAGE);

    const [{ k, v }] = w.stored();
    assert.equal(k, `sug:${REPO}:${r.json.id}`);
    assert.equal(v.by, 'Claude for the menu (assistant)');
    assert.deepEqual(v.assistant, { id: t.id, name: 'Claude for the menu' });
    assert.equal('email' in v, false, 'an assistant has no address');
    assert.equal(v.note, 'Say it is warm');
    assert.equal(v.status, 'open');
    assert.deepEqual(v.edits, [{ key: 'hero.title', html: 'Warm bread', was: 'Fresh bread' }, { key: 'hero.img', attr: 'alt', value: 'Two loaves', was: 'Loaves' }]);

    const list = await w.list();
    assert.equal(list.counts.open, 1);
    assert.equal(list.suggestions[0].by, 'Claude for the menu (assistant)');

    // An edit the page already says is no suggestion, and no commit.
    const same = await w.edit(t, { path: '/', edits: [{ key: 'foot', html: 'Closed on Mondays' }] });
    assert.equal(same.status, 200);
    assert.equal(same.json.unchanged, true);
    assert.equal(same.json.commit, null);
    assert.equal(w.stored().length, 1);
  });
});

test('a suggestion passes the checks a publish passes', async () => {
  const w = world({ files: { 'index.html': PAGE, 'menu/index.html': PAGE } });
  await w.run(async (calls) => {
    const t = await w.token({ paths: ['menu/'], keys: ['hero'] });
    const no = async (body, status, error) => {
      const r = await w.edit(t, body);
      assert.equal(r.status, status, JSON.stringify(body));
      if (error) assert.match(r.json.error, error);
    };
    await no({ path: '/', edits: [{ key: 'hero.title', html: 'x' }] }, 403, /path scope/);
    await no({ path: '/menu/', edits: [{ key: 'foot', html: 'x' }] }, 403, /scope/);
    await no({ path: '/menu/../index.html', edits: [{ key: 'hero.title', html: 'x' }] }, 403);
    await no({ path: '/menu/feed.xml', edits: [{ key: 'hero.title', html: 'x' }] }, 400);
    await no({ path: '/menu/', edits: [{ key: 'hero.title', html: '<script>x()</script>' }] }, 422, /disallowed/);
    await no({ path: '/menu/', edits: [{ key: 'hero.title', html: '<img src=x onerror=x()>' }] }, 422);
    await no({ path: '/menu/', edits: [{ key: 'hero.nowhere', html: 'x' }] }, 422, /no edits/);
    await no({ path: '/menu/', edits: [{ key: 'hero.title', attr: 'onclick', value: 'x()' }] }, 422, /no edits/);
    await no({ path: '/menu/other', edits: [{ key: 'hero.title', html: 'x' }] }, 404);
    await no({ path: '/menu/', edits: [] }, 400);
    assert.equal(w.stored().length, 0);
    assert.equal(githubWrites(calls).length, 0);
    assert.equal((await w.edit(t, { path: '/menu/', edits: [{ key: 'hero.title', html: 'Soup' }] })).status, 202);
  });
  // and the limit on how often one address may ask
  const l = world();
  await l.run(async () => {
    const t = await l.token();
    l.env.RL = { limit: async () => ({ success: false }) };
    assert.equal((await l.edit(t, TITLE)).status, 429);
    assert.equal(l.stored().length, 0);
  });
});

test('a token that suggests reaches the site by no other way', async () => {
  const w = world();
  await w.run(async (calls) => {
    const t = await w.token();
    const { json } = await w.edit(t, TITLE);
    const before = JSON.stringify([...w.env.KILN.map]);
    const content = Buffer.from('<p>x</p>').toString('base64');
    const at = new Date(Date.now() + 3600e3).toISOString();
    const tries = [
      ['PUT', `/gh/repos/${REPO}/contents/index.html`, { message: 'x', content, branch: 'main' }],
      ['PUT', `/gh/repos/${REPO}/contents/uploads/a.png`, { message: 'x', content }],
      ['PUT', `/gh/repos/${REPO}/contents/index.html`, { message: 'x', content, branch: 'kiln-drafts' }],
      ['POST', `/gh/repos/${REPO}/git/refs`, { ref: 'refs/heads/kiln-drafts', sha: 'a'.repeat(40) }],
      ['POST', `/gh/repos/${REPO}/git/blobs`, { content: 'x' }],
      ['GET', `/gh/repos/${REPO}/contents/index.html`],
      ['POST', '/presence', { repo: REPO, page: 'index.html' }],
      ['POST', '/schedule', { repo: REPO, path: 'index.html', edits: TITLE.edits, at }],
      ['POST', '/suggestions', { repo: REPO, path: 'index.html', edits: TITLE.edits }],
      ['POST', '/suggestions/decide', { repo: REPO, id: json.id, approve: true }],
      ['GET', `/suggestions?repo=${REPO}`],
      ['POST', '/comments', { repo: REPO, path: 'index.html', text: 'x' }],
      ['POST', '/source/commit', { repo: REPO, path: 'src/content/a.md', edits: [] }],
      ['POST', '/source/revert', { repo: REPO, path: 'src/content/a.md', sha: 'a'.repeat(40) }],
      ['POST', '/source/create', { repo: REPO, path: 'src/content/b.md' }],
      ['POST', '/ai/assist', { repo: REPO, kind: 'revise', text: 'x' }],
      ['POST', '/admin/api-tokens', { repo: REPO, name: 'more', kind: 'publish' }],
      ['POST', '/admin/api-tokens/revoke', { repo: REPO, id: t.id }],
      ['GET', `/admin/api-tokens?repo=${REPO}`],
    ];
    for (const [method, path, body] of tries) {
      for (const headers of [t.as, { 'X-Kiln-Session': t.secret }, { ...t.as, 'X-Kiln-Session': t.secret }]) {
        const r = await w.ask(method, path, body, headers);
        assert.ok([400, 401, 403, 404].includes(r.status), `${method} ${path}: ${r.status}`);
      }
    }
    // Words in the request do not make it more than it is.
    for (const more of [{ kind: 'publish' }, { publish: true }, { approve: true }, { readonly: false }, { branch: 'main' }]) {
      assert.equal((await w.edit(t, { ...TITLE, ...more })).status, 202);
    }
    assert.equal(githubWrites(calls).length, 0);
    assert.equal(w.pages.get('index.html'), PAGE);
    assert.equal(JSON.stringify([...w.env.KILN.map].filter(([k]) => !k.startsWith('pres:'))), before, 'and nothing else is stored');
  });
});

test('only the owner reads an assistant’s suggestion, even when an editor without an address has its name', async () => {
  const w = world({ kv: { [`esess:${SESSION}`]: { repo: REPO, name: 'Claude for the menu (assistant)', role: 'editor', paths: [''], keys: [], features: null, mode: 'suggest' } } });
  await w.run(async () => {
    await w.edit(await w.token(), TITLE);
    const mine = await worker.fetch(new Request(`https://worker.example/suggestions?repo=${REPO}`, { headers: { Origin: ORIGIN, 'X-Kiln-Session': SESSION } }), w.env);
    assert.equal(mine.status, 200);
    assert.deepEqual((await mine.json()).suggestions, []);
  });
});

test('the owner approves: the words go live in the assistant’s name, and the record goes after a month', async () => {
  const w = world();
  await w.run(async () => {
    const { json } = await w.edit(await w.token(), TITLE);
    const r = await w.decide(json.id, { approve: true, seen: null });
    assert.equal(r.status, 200);
    assert.equal(r.json.suggestion.status, 'approved');
    assert.match(w.pages.get('index.html'), /Warm bread/);
    const [c] = w.commits;
    assert.equal(c.author.name, 'Claude for the menu (assistant) (via Kiln)');
    assert.match(c.author.email, /@users\.noreply\.github\.com$/);
    assert.equal(c.message, 'Suggestion by Claude for the menu (assistant): Say it is warm');
    const [{ k, v }] = w.stored();
    assert.deepEqual(v.edits, [{ key: 'hero.title', html: 'Warm bread' }], 'the words that were there are kept only while it waits');
    const days = (w.env.KILN.expires.get(k) - Date.now() / 1000) / 86400;
    assert.ok(days > 29 && days < 31, String(days));
  });
});

test('a declined one publishes nothing', async () => {
  const w = world();
  await w.run(async (calls) => {
    const { json } = await w.edit(await w.token(), TITLE);
    const r = await w.decide(json.id, { approve: false, note: 'No' });
    assert.equal(r.json.suggestion.status, 'declined');
    assert.equal(githubWrites(calls).length, 0);
    assert.equal((await w.list()).counts.open, 0);
  });
});

test('one token has at most thirty suggestions waiting, and another token’s are its own', async () => {
  const w = world();
  await w.run(async () => {
    const a = await w.token(), b = await w.token({ name: 'Events helper' });
    const send = (t, n) => w.edit(t, { path: '/', edits: [{ key: 'hero.title', html: `Bread ${n}` }] });
    let last;
    for (let n = 0; n < 30; n++) { last = await send(a, n); assert.equal(last.status, 202); }
    assert.equal(last.json.waiting, 30);
    const over = await send(a, 30);
    assert.equal(over.status, 409);
    assert.equal(over.json.code, 'too_many_waiting');
    assert.match(over.json.error, /30 .*\.$/);
    assert.equal(w.stored().length, 30);
    // The same suggestion sent again (an answer lost on the way) is the one that waits already.
    const again = await send(a, 29);
    assert.equal(again.status, 202);
    assert.equal(again.json.id, last.json.id);
    assert.equal(w.stored().length, 30);
    // The other assistant has room, and its name on what it sends.
    const other = await send(b, 1);
    assert.equal(other.status, 202);
    assert.equal(other.json.waiting, 1);
    assert.deepEqual([...new Set((await w.list()).suggestions.map(s => s.by))].sort(), ['Claude for the menu (assistant)', 'Events helper (assistant)']);
    // A decision makes room.
    await w.decide(last.json.id, { approve: false });
    assert.equal((await send(a, 31)).status, 202);
  });
});

test('one that waits is in the owner’s list however many were decided, and the newest of those with it', async () => {
  const w = world();
  await w.run(async () => {
    const at = Date.now();
    for (let n = 0; n < 340; n++) {
      const id = `aaaa${String(n).padStart(8, '0')}`;
      await w.env.KILN.put(`sug:${REPO}:${id}`, JSON.stringify({ id, page: 'index.html', by: 'Helper (assistant)', assistant: { id: 'aaaa0000', name: 'Helper' }, ts: at - 1e6 + n, edits: [], status: 'declined', decided: { by: 'ada', ts: at } }), { expirationTtl: 86400 });
    }
    await w.env.KILN.put(`sug:${REPO}:ffff00000001`, JSON.stringify({ id: 'ffff00000001', page: 'index.html', by: 'Bo', email: 'bo@example.com', ts: at - 9e6, edits: [], status: 'open' }));
    const got = await w.list();
    assert.deepEqual(got.counts, { open: 1 });
    assert.deepEqual(got.suggestions.filter(s => s.status === 'open').map(s => s.by), ['Bo']);
    assert.equal(got.suggestions.length, 301);
    assert.equal(got.truncated, true);
    assert.equal(got.suggestions[0].ts, at - 1e6 + 339, 'the newest first');
  });
});

test('a suggestion too large to be read with the others is refused in words, and nothing is kept', async () => {
  const w = world();
  await w.run(async () => {
    const r = await w.edit(await w.token(), { path: '/', edits: [{ key: 'hero.lead', html: 'bread '.repeat(40000) }] });
    assert.equal(r.status, 413);
    assert.match(r.json.error, /more than one suggestion may hold \(200 KB\)\. Nothing was sent\./);
    assert.equal(w.stored().length, 0);
  });
});

test('a token taken back sends nothing more; what it sent still waits, and can be decided', async () => {
  const w = world();
  await w.run(async () => {
    const t = await w.token();
    const { json } = await w.edit(t, TITLE);
    assert.equal((await w.owner('POST', '/admin/api-tokens/revoke', { repo: REPO, id: t.id })).status, 200);
    assert.equal((await w.edit(t, { path: '/', edits: [{ key: 'foot', html: 'Open' }] })).status, 401);
    assert.equal((await w.list()).suggestions[0].by, 'Claude for the menu (assistant)');
    assert.equal((await w.decide(json.id, { approve: true })).status, 200);
    assert.match(w.pages.get('index.html'), /Warm bread/);
    assert.equal(w.stored('atok:').length, 0);
  });
});

test('a token that suggests is not named with an email address', async () => {
  const w = world();
  await w.run(async () => {
    const t = await w.token({ name: 'ada@example.com' });
    assert.equal(t.status, 400);
    assert.equal(t.json.code, 'bad_name');
    assert.equal((await w.token({ name: 'Ada <ada@example.com>' })).status, 400);
    assert.equal((await w.token({ name: 'menu @ the café' })).status, 200);
    assert.equal((await w.token({ name: 'ada@example.com', kind: 'read' })).status, 200, 'the other kinds put no name in front of the owner');
  });
});

test('a token can ask what it is', async () => {
  const w = world();
  await w.run(async () => {
    const t = await w.token({ kind: 'suggest' });
    const r = await w.ask('GET', '/api/v1/pages', undefined, t.as);
    assert.deepEqual(r.json, { pages: ['index.html', 'menu/index.html'], token: { name: 'Claude for the menu', kind: 'suggest' } });
  });
});
