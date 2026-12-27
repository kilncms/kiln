/**
 * What the reading of the copier found on 2026-12-27: pages whose letters, style sheets or words were lost in the copy while
 * the report said that nothing was missing, and code of the old site that came along.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textIn, cssUrls, rewriteCssUrls, mapUrls, extractRefs, cleanPage } from '../cli/rescue.mjs';
import { missingLines } from '../cli/visible.mjs';

const CLI = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'cli', 'index.mjs');
const root = mkdtempSync(path.join(tmpdir(), 'kiln-lost-'));
after(() => rmSync(root, { recursive: true, force: true }));

test('a page is read in the encoding it was written in', () => {
  const old = Buffer.from('<title>Caf\xe9</title>5 \xa3', 'latin1');
  assert.equal(textIn(old, 'text/html; charset=ISO-8859-1'), '<title>Café</title>5 £');
  assert.equal(textIn(old, 'text/html'), '<title>Café</title>5 £', 'named nowhere, and not UTF-8');
  assert.equal(textIn(Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">\xcf\xf0', 'latin1')).slice(-2), 'Пр');
  assert.equal(textIn(Buffer.from('<meta charset="x-nobody">Zoë')), '<meta charset="x-nobody">Zoë');
  assert.equal(textIn(Buffer.from('\ufeffZoë')), 'Zoë');
  assert.equal(textIn(Buffer.from('@charset "iso-8859-1";a{content:"\xe9"}', 'latin1'), 'text/css').at(-3), 'é');
});

test('the copy names the encoding it is written in', () => {
  assert.match(cleanPage('<head><meta charset="windows-1252"><title>Café</title></head>').html, /<meta charset="utf-8">/);
  assert.match(cleanPage('<head><meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1"></head>é').html, /content="text\/html; charset=utf-8"/);
  assert.match(cleanPage('<head><title>Café</title></head>').html, /<head><meta charset="utf-8"><title>/);
  assert.doesNotMatch(cleanPage('<head><title>Plain</title></head>').html, /charset/);
});

test('every way a style sheet can name a file is found and written anew', () => {
  const css = `a{background:url('/i/hero (1).png')} b{background:url(/i/it\\'s.png)} c{background:url( "/i/two words.png" )} d{background-image:image-set("/i/a.png" 1x, url(/i/b.png) 2x)} @import "/c/t.css"; e{fill:url(#g)}`;
  assert.deepEqual(cssUrls(css).sort(), ['/c/t.css', '/i/a.png', '/i/b.png', '/i/hero (1).png', "/i/it's.png", '/i/two words.png']);
  const assetMap = new Map(['/i/hero%20(1).png', "/i/it's.png", '/i/two%20words.png', '/i/a.png', '/i/b.png', '/c/t.css'].map((p, i) => [`https://old.example${p}`, `assets/rescued/${i}.x`]));
  const out = rewriteCssUrls(css, { base: 'https://old.example/', assetMap }).css;
  assert.doesNotMatch(out, /\/i\/|\/c\//, out);
  assert.match(out, /image-set\("[^"]*3\.x" 1x, url\([^)]*4\.x\) 2x\)/);
  assert.match(out, /fill:url\(#g\)/);
});

test('pictures of older pages, and a home page that only leads on', () => {
  const html = '<head><meta http-equiv="refresh" content="0; url=/home.html"><style>@import "/t.css";</style></head><body background="/bg.gif"><table><td background="/td.gif"></td></table><input type="image" src="/go.png"><svg><image href="/in.png"/></svg>';
  const r = extractRefs(html, 'https://old.example/');
  assert.deepEqual(r.pages, ['/home.html']);
  assert.deepEqual(r.assets.map(a => new URL(a).pathname).sort(), ['/bg.gif', '/go.png', '/in.png', '/t.css', '/td.gif']);
  const c = cleanPage(html, { baseUrl: 'https://old.example/', pageMap: new Map([['/home.html', 'home.html']]), assetMap: new Map(r.assets.map((a, i) => [a, `assets/rescued/${i}`])) }).html;
  assert.match(c, /content="0; url=\/home\.html"/);
  assert.doesNotMatch(c, /(gif|png|t\.css)/, c);
  assert.doesNotMatch(cleanPage('<head><meta http-equiv="Content-Security-Policy" content="script-src \'nonce-a\'"></head>x').html, /Content-Security/i, 'it would keep the editor out');
});

test('a page beside a folder of the same name, and a very long address', () => {
  for (const ids of [['/post.html', '/post.html/2'], ['/post.html/2', '/post.html']]) {
    const files = [...mapUrls(ids).values()];
    assert.equal(new Set(files).size, 2);
    for (const f of files) for (const g of files) assert.ok(!g.startsWith(`${f}/`), files.join(' '));
  }
  assert.ok(mapUrls([`/${'long-'.repeat(80)}`]).get(`/${'long-'.repeat(80)}`).length < 120);
  assert.match(mapUrls([`/${'long-'.repeat(80)}.html`]).values().next().value, /\.html$/);
});

const part = (words, over = {}) => ({ see: 2, end: 2, op: 1, full: 1, off: [], words, chars: words.length, kind: '', src: '', nw: 0, bg: '', box: [0, 0, 300, 40], cut: 0, out: 0, ...over });
function lines(orig, copy) {
  const tree = new Map(Object.keys(orig).map(k => [k, { tag: 'p', parent: null, kids: [], words: '', cls: '', style: '' }]));
  const side = (parts) => ({ wide: { parts, height: 800, chars: 90 }, narrow: { parts, height: 800, chars: 90 } });
  return missingLines({ href: '/p', orig: side(orig), copy: side(copy), tree }).join('\n');
}
test('the report names words that are cut off, words that are others, and short ones too', () => {
  assert.match(lines({ 1: part('The third chapter of the story') }, { 1: part('The third chapter of the story', { see: 1 }) }), /are cut off, and nothing on the page opens them: "The third chapter/);
  assert.match(lines({ 1: part('Open until six') }, { 1: part('Our hours') }), /shows others: "Our hours" where it said "Open until six"/);
  assert.match(lines({ 1: part('$49 a night') }, { 1: part('$49 a night', { see: 0, off: ['display'] }) }), /do not show: "\$49 a night"/);
  assert.equal(lines({ 1: part('The same words') }, { 1: part('The same  words') }), '');
});

const run = (args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [CLI, 'rescue', ...args], { cwd: root, env: { ...process.env, KILN_TELEMETRY: '0', DO_NOT_TRACK: '1' } });
  let said = ''; c.stdout.on('data', d => { said += d; }); c.stderr.on('data', d => { said += d; });
  c.on('close', (code) => resolve({ code, said }));
});

test('the whole run: letters kept, no code left, one page for one page, and an edited copy is not written over', async (t) => {
  const pages = {
    '/': [302, '/home'],
    '/home': ['text/html; charset=windows-1252', Buffer.from('<title>Caf\xe9</title><body onload="steal()"><h1>Cr\xe8me</h1><a href="/home">Home</a><a href="/post.html">P</a><a href="/post.html/2">2</a><iframe srcdoc="<script>steal()</script>"></iframe><img src="/promo.html" onerror="steal()"><link rel="stylesheet" href="/style.php">', 'latin1')],
    '/post.html': ['text/html', '<title>P</title><p>One</p>'], '/post.html/2': ['text/html', '<title>P2</title><p>Two</p>'],
    '/promo.html': ['text/html', '<script>steal()</script>'], '/style.php': ['text/css', 'h1{color:red}'],
  };
  const srv = http.createServer((q, s) => { const r = pages[q.url]; if (!r) { s.writeHead(404); return s.end(); } if (r[0] === 302) { s.writeHead(302, { location: r[1] }); return s.end(); } s.writeHead(200, { 'content-type': r[0] }); s.end(r[1]); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  const out = path.join(root, 'copy'), args = [`http://127.0.0.1:${srv.address().port}/`, `--out=${out}`, '--delay=0', '--no-check'];
  const r = await run(args);
  assert.equal(r.code, 0, r.said);
  const home = readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(home, /<title>Café<\/title>/);
  assert.match(home, />Crème<\/h1>/);
  assert.doesNotMatch(home, /steal|srcdoc|onload|onerror/);
  assert.match(home, /href="\/assets\/rescued\/[^"]+\.css"/);
  assert.equal(existsSync(path.join(out, 'home')), false, 'the address it forwards to is the same page');
  assert.match(readFileSync(path.join(out, 'RESCUE-REPORT.md'), 'utf8'), /Pages copied: 3\./);
  const again = await run(args);
  assert.equal(again.code, 1);
  assert.match(again.said, /already holds a copy/);
  assert.equal((await run([...args, '--again'])).code, 0);
});
