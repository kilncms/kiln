// The small faults that reading every line of Kiln left on the list, each held by a test (2026-12-28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as md from '../src/adapters/markdown.js';
import { editHead } from '../src/engine.js';
import { livePieces } from '../worker/live-match.js';
import { OPEN_SHIM } from '../cli/visible.mjs';

test('Markdown: a number that is no letter reads as the sign for that, and the rest of the text is still read', () => {
  for (const [src, want] of [['A &#9999999; b', 'A \ufffd b'], ['A &#xffffff; b', 'A \ufffd b'], ['A &#55296; b', 'A \ufffd b'], ['A &#65; b', 'A A b']]) assert.equal(md.textOf(md.parseInline(src)), want, src);
});

test('Markdown: a heading that ends in # keeps it', async () => {
  const { JSDOM } = await import('jsdom').catch(() => ({}));
  const h = (words) => (JSDOM ? new JSDOM(`<h2>${words}</h2>`).window.document.querySelector('h2') : { tagName: 'H2', nodeType: 1, attributes: [], getAttribute: () => null, childNodes: [{ nodeType: 3, nodeValue: words }] });
  for (const [words, want] of [['Room #', '## Room \\#'], ['Room ##', '## Room \\##'], ['C#', '## C#'], ['Room # 4', '## Room # 4']]) assert.equal(md.blockMarkdown(h(words), {}, {}), want, words);
});

test('a page whose shared picture is taken off no longer says "show it large"', () => {
  const plain = '<!doctype html><html><head>\n  <title>Hill Bakery</title>\n</head><body></body></html>';
  const on = editHead(plain, { ogImage: 'https://hill.example/a.jpg' });
  assert.match(on, /twitter:card/);
  assert.equal(editHead(on, { ogImage: null }), plain);
  const own = plain.replace('</head>', '  <meta name="twitter:card" content="summary">\n</head>');
  assert.match(editHead(editHead(own, { ogImage: 'https://hill.example/a.jpg' }), { ogImage: null }), /content="summary"/, "a site's own small card stays");
});

test('the words of a live page: text full of "<p=" and no ">" takes no time, and ordinary pages read as before', () => {
  const t0 = performance.now();
  livePieces('<body>' + '<p='.repeat(22000));
  livePieces('<body>' + '<style '.repeat(22000));
  assert.ok(performance.now() - t0 < 300, `${Math.round(performance.now() - t0)} ms`);
  assert.deepEqual(livePieces('<title>Hill Bakery</title><body><h1 title="x">Bread for <b>the whole</b> street</h1><p>Open when 5 < 6 and every day but Monday</p>').lines, ['bread for the whole street', 'open when 5 < 6 and every day but monday']);
});

test('a link of its own inside the title of a folded part leads where it says', () => {
  const listeners = {}, title = { attrs: { 'data-kiln-opens': 'o1', 'data-kiln-is-open': 'no' }, tagName: 'DIV', hasAttribute(n) { return n in this.attrs; }, getAttribute(n) { return this.attrs[n] ?? (/^data-kiln-/.test(n) ? '' : null); }, setAttribute(n, v) { this.attrs[n] = v; }, contains: (x) => x === link || x === title };
  const link = { getAttribute: (n) => (n === 'href' ? link.href : null), href: '/rooms/' };
  const document = { querySelector: () => null, querySelectorAll: (q) => (/data-kiln-opens/.test(q) ? [title] : []), addEventListener: (n, f) => { (listeners[n] ||= []).push(f); }, documentElement: { classList: { add() {} }, setAttribute() {} } };
  new Function('document', 'window', OPEN_SHIM)(document, { addEventListener() {} });
  const press = (on) => { let kept = true; listeners.click[0]({ target: { closest: (q) => (q === 'a[href]' ? on : title) }, preventDefault: () => { kept = false; } }); return kept; };
  assert.equal(press(link), true, 'the browser follows the link');
  assert.equal(title.attrs['data-kiln-is-open'], 'no');
  assert.equal(press(null), false); assert.equal(title.attrs['data-kiln-is-open'], 'yes', 'and a press beside it opens the part');
  link.href = '#'; assert.equal(press(link), false, 'a link that leads nowhere is the button');
});

test('a name that leads home at the moment of asking is not asked, nor kept from the browser', async () => {
  const dns = (await import('node:dns')).default, was = dns.lookup;
  const { createServer } = await import('node:http');
  let asked = 0;
  const server = createServer((q, r) => { asked++; r.end('private'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  // the first question (leadsHome) hears a public address; the request itself is led home
  dns.lookup = (host, o, cb) => { const all = [{ address: '127.0.0.1', family: 4 }]; (typeof o === 'function' ? o : cb)(null, ...(o?.all ? [all] : ['127.0.0.1', 4])); };
  try {
    const { get } = await import('../cli/rescue.mjs');
    await assert.rejects(get(`http://turns-round.invalid:${server.address().port}/`));
    assert.equal(asked, 0);
  } finally { dns.lookup = was; server.close(); }
  assert.match(readFileSync(new URL('../cli/render.mjs', import.meta.url), 'utf8'), /if \(from && !opts\.keepFrom\(from\.ipAddress\) && !\(await viaProxy\)\) return;/);
});

test('an invited editor cannot add code behind the inner end of a script that holds "<!--<script>"', async () => {
  const { checkFragmentWrite } = await import('../worker/sanitize-guard.js');
  const own = (more) => `Words.\n\n<script>\n<!--<script>\nown();\n</script>\n${more}\n--></script>\n`;
  assert.ok(!refused(checkFragmentWrite(own('rest();'), own('rest();').replace('Words.', 'Other words.'))), 'the words beside it can change');
  assert.ok(refused(checkFragmentWrite(own('rest();'), own('rest();steal();'))), 'the code cannot');
  const plain = '<script>a()</script><p>Words</p><!-- <script -->';
  assert.ok(!refused(checkFragmentWrite(plain, plain.replace('Words', 'More'))), 'an ordinary script ends where it ends');
});
const refused = (r) => (r && typeof r === 'object' && 'ok' in r ? !r.ok : !!r);

test('comments: one that waits is listed and counted however many are resolved, and keeps its place through a rename', async () => {
  const { REPO, editorEnv, withFetch, call } = await import('./worker-harness.js');
  const page = 'index.html', at = (id) => `cmt:${REPO}:${encodeURIComponent(page)}:${id}`, id = (n) => n.toString(16).padStart(12, '0');
  const seed = {};
  for (let n = 0; n < 1100; n++) seed[at(id(n))] = { id: id(n), page, status: n === 1099 ? 'open' : 'resolved', created: n, messages: [{ by: 'A', ts: n, text: 'x' }] };
  const env = editorEnv({ features: ['comments'] }, seed);
  // as the service itself writes them: resolved ones are marked beside the key
  for (let n = 0; n < 1099; n++) await env.KILN.put(at(id(n)), JSON.stringify(seed[at(id(n))]), { metadata: { decided: true } });
  await withFetch(async () => undefined, async () => {
    const list = await call(env, 'GET', `/comments?repo=${REPO}&path=${page}`);
    assert.ok(list.json.threads.some(t => t.id === id(1099)), 'the open one is in the list');
    assert.equal(list.json.truncated, true);
    assert.deepEqual((await call(env, 'GET', `/comments/counts?repo=${REPO}`)).json, { counts: { [page]: 1 }, total: 1 });
    // resolving marks, reopening takes the mark off
    const marked = async () => (await env.KILN.list({ prefix: at(id(1099)) })).keys[0].metadata?.decided === true;
    for (const resolved of [true, false]) {
      assert.equal((await call(env, 'POST', '/comments/resolve', { body: { repo: REPO, path: page, thread: id(1099), resolved } })).status, 200);
      assert.equal(await marked(), resolved);
    }
  });
});

test('an editor with parts of their own can add a link after an old <a name="top"> nobody closed, and still cannot end a box early', async () => {
  const { checkSectionWrite } = await import('../worker/section-scope.js');
  const page = (words) => `<!doctype html><html><body><a name="top"><div class="hero"><h1 data-cms="t">${words}</h1><p>Fixed</p></div><h2>Hours</h2><p>Nine to five</p></body></html>`;
  assert.equal(checkSectionWrite(page('Welcome'), page('Welcome <a href="/in">in</a>'), ['t']), null);
  assert.equal(checkSectionWrite(page('Welcome <a href="/in">in</a>'), page('Welcome'), ['t']), null, 'and take it out again');
  // One that gives the rest of the page a look is no such anchor: a link in the part would take the look off all that follows.
  const dark = (words) => page(words).replace('<a name="top">', '<a class="dark" style="color:red">');
  assert.ok(checkSectionWrite(dark('Welcome'), dark('Welcome <a href="/in">in</a>'), ['t']), 'the look of the rest goes');
  assert.equal(checkSectionWrite(dark('Welcome'), dark('Hello'), ['t']), null, 'words can change there all the same');
  for (const bad of ['Welcome</h1></div>', 'Welcome <a href="/in">in</a></h1></div>', 'Welcome<a href="https://evil.example">', '<b hidden>Welcome']) assert.ok(checkSectionWrite(page('Welcome'), page(bad), ['t']), bad);
});

test('a picture that came only as its small stand-in is told, though the stand-in is a file of the copy', async () => {
  const { missingLines, treeOf, stampPage } = await import('../cli/visible.mjs');
  const tree = treeOf(stampPage('<body><h2>Soak</h2><img src="/a.jpg"></body>')), a = [...tree].find(([, v]) => v.tag === 'img')[0];
  const pic = (more) => ({ box: [0, 0, 600, 400], see: 2, end: 0, off: [], words: '', chars: 0, kind: 'picture', bg: '', nw: 1600, src: 'blob:https://old.example/1', ...more });
  const side = (p) => ({ wide: { parts: { [a]: p }, height: 900, chars: 0 }, narrow: { parts: {}, height: 900, chars: 0 } });
  const say = (copy) => missingLines({ href: '/', orig: side(pic()), copy: side(pic(copy)), tree, there: () => true });
  assert.deepEqual(say({ nw: 40, src: 'data:image/png;base64,AAAA' }), ['A picture under "Soak" on the home page did not come across.']);
  assert.deepEqual(say({ nw: 1600, src: 'http://copy/assets/a.jpg' }), []);
});

test('a clock and a counter that ran on are no words a script put there; a year, a price and other words are', async () => {
  const { ticks } = await import('../cli/visible.mjs');
  for (const [a, b] of [['10:00:00', '10:00:01'], ['Now 9:59 am', 'Now 10:00 am'], ['12', '13'], ['Guests so far: 12', 'Guests so far: 15']]) assert.ok(ticks(a, b), `${a} | ${b}`);
  for (const [a, b] of [['© 2024', '© 2026'], ['$12', '$13'], ['12', '40'], ['13', '12'], ['Open', 'Closed'], ['5 rooms left', '5 rooms free']]) assert.ok(!ticks(a, b), `${a} | ${b}`);
});
