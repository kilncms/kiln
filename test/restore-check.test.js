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

test('brought back: nothing that could run, whatever it stands in; and a site\'s ordinary parts come back', { skip: PW ? false : 'needs KILN_PLAYWRIGHT' }, async () => {
  const fn = /^function safeToRestore[\s\S]*?^}/m.exec(MAIN)[0];
  const js = (await build({ stdin: { contents: `import DOMPurify from 'dompurify'; import { RESTORE_CHECK } from './src/editor/sanitize.js';\n${fn}\nwindow.safe = safeToRestore;`, resolveDir: ROOT }, bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
  const browser = await createRequire(import.meta.url)(PW)[process.env.KILN_BROWSER || 'chromium'].launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><p></p><div></div><ul></ul><my-list></my-list><table><tbody><tr></tr></tbody></table><svg><text></text></svg>' }));
    await page.goto('https://site.test/');
    await page.addScriptTag({ content: js });
    const ask = ([tag, html]) => page.evaluate(([t, h]) => window.safe(h, t ? document.querySelector(t) : null), [tag, html]);
    for (const c of NO) assert.equal(await ask(c), false, c.join(': '));
    for (const c of YES) assert.equal(await ask(c), true, c.join(': '));
    assert.equal(await page.evaluate(() => window.RAN), undefined, 'and the check itself runs nothing');
  } finally { await browser.close(); }
});
