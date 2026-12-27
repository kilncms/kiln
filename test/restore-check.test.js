/**
 * What a draft, an earlier version or this browser's own copy may bring back onto the page (safeToRestore in
 * src/editor/main.js): nothing in it may run here. In a real browser: KILN_PLAYWRIGHT=<folder of playwright>.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = readFileSync(path.join(ROOT, 'src', 'editor', 'main.js'), 'utf8');
const PW = process.env.KILN_PLAYWRIGHT;
const X = '<img src=x onerror="window.RAN=1">';

const NO = [['p', X], ['p', `<noscript><style></noscript>${X}</style></noscript>Hello`], ['p', '<link rel="stylesheet" href="https://evil.test/a.css">Hello'],
  ['p', '<base href="https://evil.test/">Hello'], ['p', '<meta http-equiv="refresh" content="0;url=https://evil.test/">Hello'], ['text', `<textarea>${X}</textarea>`],
  ['tbody', '<tr onclick="window.RAN=1"><td>x</td></tr>'], ['tr', '<td onclick="window.RAN=1">x</td>'], ['my-list', X], ['', '<tr onclick="window.RAN=1"><td>x</td></tr>'], ['', X],
  ['p', '<a href="javascript:alert(1)">x</a>'], ['div', '<iframe src="https://evil.test/"></iframe>']];
const YES = [['p', 'Hello <b>there</b> <a href="/x" target="_blank" rel="noopener">go</a><!-- note -->'], ['tbody', '<tr class="r"><td data-cms="a">x</td></tr>'], ['tr', '<td>x</td><th>y</th>'],
  ['text', 'Logo'], ['text', '<tspan x="0">Logo</tspan>'], ['ul', '<li><img src="/a.webp" alt="" loading="lazy" decoding="async"></li>'], ['my-list', '<article><h3>T</h3></article>'],
  ['div', '<article><svg viewBox="0 0 1 1"><path d="M0 0"/></svg><h3>T</h3></article>'], ['', '<tr><td>x</td></tr>'], ['', '<li>One</li><li>Two</li>'], ['', 'Words & more']];

// The same question where the page's own file has something of its own in the part: [tag, the file's inside, what is brought back].
const MAP = '<iframe src="https://maps.test/a"></iframe>', FILM = '<video controls=""><source src="/a.mp4"></video>', OWN = '<script>window.own = 1</script>', PRESS = '<div onclick="own()">Open</div>';
const WITH_FILE_NO = [['div', `<p>Old</p>${MAP}`, `<p>New</p><iframe src="https://evil.test/"></iframe>`], ['div', `<p>Old</p>${MAP}`, `<p>New</p><iframe src="https://maps.test/a" srcdoc="<script>1</script>"></iframe>`],
  ['div', `<p>Old</p>${MAP}`, `<p>New</p>${MAP}${X}`], ['div', `<p>Old</p>${MAP}`, `<p>New</p>${MAP}${MAP}`], ['div', `<p>Old</p>${MAP}`, `<p>New</p><iframe src="https://maps.test/a">${X}</iframe>`],
  ['div', `<p>Old</p>${OWN}`, '<p>New</p><script>window.RAN = 1</script>'], ['div', `<p>Old</p>${FILM}`, `<p>New</p><video controls=""><source src="/a.mp4" onerror="window.RAN=1"></video>`],
  ['div', PRESS, '<div onclick="window.RAN=1">Open</div>'], ['div', PRESS, `<div onclick="own()">${X}</div>`], ['div', PRESS, `${PRESS}<p onclick="own()">Open</p>`],
  ['div', '<noscript>Turn it on</noscript>', `<noscript><style></noscript>${X}</style></noscript>`], ['div', '<svg viewBox="0 0 1 1"><path d="M0 0"></path></svg>', '<svg viewBox="0 0 1 1"><script>window.RAN=1</script></svg>'],
  ['div', '<textarea>Words</textarea>', `<textarea></textarea>${X}`], ['div', '<a href="javascript:own()">Go</a>', '<a href="javascript:window.RAN=1">Go</a>'], ['tbody', `<tr><td>${MAP}</td></tr>`, `<tr><td>${X}</td></tr>`]];
const WITH_FILE_YES = [['div', `<p>Old</p>${MAP}`, `<p>New <b>words</b></p>${MAP}`], ['div', `<p>Old</p>${FILM}`, `<p>New</p>${FILM}`], ['div', `<p>Old</p>${OWN}`, `<p>New</p>${OWN}`], ['div', PRESS, '<div onclick="own()">Open it</div>'],
  ['div', `<p>Old</p>${MAP}`, '<p>New, and the map is gone</p>'], ['tbody', `<tr><td>${MAP}</td></tr>`, `<tr><td>${MAP}</td></tr><tr><td>x</td></tr>`]];

test('brought back: nothing that could run, whatever it stands in; and a site\'s ordinary parts come back', { skip: PW ? false : 'needs KILN_PLAYWRIGHT' }, async () => {
  const fn = /^function safeToRestore[\s\S]*?^}/m.exec(MAIN)[0];
  const js = (await build({ stdin: { contents: `import DOMPurify from 'dompurify'; import { RESTORE_CHECK } from './src/editor/sanitize.js'; import { standIn } from './src/editor/own-parts.js';\nlet FILE = null; const inFile = () => FILE;   // what the page's file has in the part\n${fn}\nwindow.safe = (html, el, file = null) => { FILE = file; return safeToRestore(html, el); };`, resolveDir: ROOT }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
  const browser = await createRequire(import.meta.url)(PW)[process.env.KILN_BROWSER || 'chromium'].launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><p></p><div></div><ul></ul><my-list></my-list><table><tbody><tr></tr></tbody></table><svg><text></text></svg>' }));
    await page.goto('https://site.test/');
    await page.addScriptTag({ content: js });
    const ask = ([tag, html]) => page.evaluate(([t, h]) => window.safe(h, t ? document.querySelector(t) : null), [tag, html]);
    for (const c of NO) assert.equal(await ask(c), false, c.join(': '));
    for (const c of YES) assert.equal(await ask(c), true, c.join(': '));
    const beside = ([tag, file, html]) => page.evaluate(([t, f, h]) => window.safe(h, document.querySelector(t), f), [tag, file, html]);
    for (const c of WITH_FILE_NO) assert.equal(await beside(c), false, c.join(': '));
    for (const c of WITH_FILE_YES) assert.equal(await beside(c), true, c.join(': '));
    assert.equal(await page.evaluate(() => window.RAN), undefined, 'and the check itself runs nothing');
  } finally { await browser.close(); }
});
