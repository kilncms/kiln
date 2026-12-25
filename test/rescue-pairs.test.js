/** kiln rescue --pictures: the pages that came out most different, old and new side by side (cli/pairs.mjs), and the report in the same order. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { MOST_PAIRS, pagesToShow, takePairs } from '../cli/pairs.mjs';
import { checkLines } from '../cli/visible.mjs';
import { findBrowser, loadPlaywright } from '../cli/render.mjs';

const TMP = mkdtempSync(path.join(os.tmpdir(), 'kiln-pairs-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
const page = (href, far, more = {}) => ({ href, checked: true, distance: [far + 500, far], missing: [`On ${href}, something is missing.`], ...more });

test('pairs: the most different pages first, six at most, and the home page always', () => {
  const hrefs = (l) => pagesToShow(l).map(p => p.href);
  assert.deepEqual(hrefs([page('/', 0), page('/a/', 10), page('/b/', 900), page('/c/', 0)]), ['/b/', '/a/', '/'], 'a page that came out the same is not shown, the home page is');
  const many = Array.from({ length: 12 }, (_, i) => page(`/p${i}/`, i + 1));
  assert.deepEqual(hrefs([page('/', 1), ...many]), ['/p11/', '/p10/', '/p9/', '/p8/', '/p7/', '/p6/', '/']);
  assert.equal(hrefs([page('/', 5000), ...many]).length, MOST_PAIRS, 'the home page is one of the six when it is that different');
  assert.deepEqual(hrefs([page('/', 5, { checked: false }), page('//elsewhere.example/', 9), page(`/${'a'.repeat(200)}`, 9), page('/a b', 9)]), [], 'not compared, or no path the service would take');
});

test('pairs: "What to check" names the pages in the same order, so what there is no room for is on the pages most alike', () => {
  const pages = new Map([page('/', 0), page('/a/', 10), page('/b/', 900)].map(p => [p.href, { ...p, opens: 0 }]));
  assert.deepEqual(checkLines({ pages, unchecked: [] }).slice(0, 3), ['- On /b/, something is missing.', '- On /a/, something is missing.', '- On /, something is missing.']);
  const many = new Map(Array.from({ length: 50 }, (_, i) => [`/p${i}/`, page(`/p${i}/`, i)]));
  const lines = checkLines({ pages: many, unchecked: [] });
  assert.deepEqual([lines[0], lines[39], lines[40]], ['- On /p49/, something is missing.', '- On /p10/, something is missing.', '- And 10 more parts like these.']);
});

test('pairs: a page of which one picture did not come is left out, the numbers have no gap, and no pair is begun when the time is up', async () => {
  const dir = path.join(TMP, 'fake'), list = ['/a/', '/b/', '/c/', '/d/'].map(href => ({ href, url: `https://old.example${href}` }));
  let clock = 0;
  const picture = async ({ url, href }) => { clock += 5; if (url?.endsWith('/a/')) return null; if (href === '/b/') throw new Error('the browser went away'); return Buffer.from(url || href); };
  assert.equal(await takePairs({ list, dir, picture, until: 25, now: () => clock }), 1);
  assert.deepEqual(readdirSync(dir).sort(), ['0-new.jpg', '0-old.jpg', 'pictures.json']);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8')), [{ n: 0, page: '/c/' }]);
  assert.equal(readFileSync(path.join(dir, '0-old.jpg'), 'utf8'), 'https://old.example/c/');
});

const pw = loadPlaywright(), browser = pw ? findBrowser() : { error: 'no playwright-core' };
const SKIP = !pw ? 'needs playwright-core: set KILN_PLAYWRIGHT=/path/to/node_modules/playwright-core to run these tests' : browser.error ? 'needs a browser' : false;
/** Width and height as the JPEG itself says them. */
function sizeOf(b) {
  assert.deepEqual([...b.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  for (let i = 2; i < b.length;) { const kind = b[i + 1]; if (kind >= 0xc0 && kind <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); }
  return null;
}

test('pairs, in a browser: a whole run keeps the pictures beside the copy, and a page only a script draws comes first', { skip: SKIP, timeout: 120000 }, async () => {
  const words = 'A line of words that every visitor of this page can read. '.repeat(6);
  const html = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body style="margin:0"><p><a href="/">Home</a> <a href="/lost/">Lost</a></p><h1>${title}</h1>${body}</body></html>`;
  const server = http.createServer((req, res) => {
    const p = req.url.replace(/\/$/, '') || '/';
    if (p === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html('Home', `<p>${words}</p><div style="height:4000px;background:#468"></div>`));
    // two scripts write over each other's words for ever: no copy of a moment is the page
    if (p === '/lost') return res.writeHead(200, { 'content-type': 'text/html' }).end(html('Lost', `<p>${words}</p><canvas id="c" width="900" height="500"></canvas><script>const x = document.getElementById('c').getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 900, 500);</script>`));
    return res.writeHead(404).end('no');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const out = path.join(TMP, 'copy'), dir = path.join(TMP, 'kept');
    const child = spawn(process.execPath, [fileURLToPath(new URL('../cli/index.mjs', import.meta.url)), 'rescue', `http://127.0.0.1:${server.address().port}`, `--out=${out}`, '--delay=0', `--pictures=${dir}`], { env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0' } });
    let said = ''; child.stdout.on('data', d => { said += d; }); child.stderr.on('data', d => { said += d; });
    assert.equal(await new Promise(r => child.on('close', r)), 0, said);
    const list = JSON.parse(readFileSync(path.join(dir, 'pictures.json'), 'utf8'));
    assert.ok(list.some(p => p.page === '/'), said);
    for (const { n } of list) for (const side of ['old', 'new']) {
      const shot = readFileSync(path.join(dir, `${n}-${side}.jpg`)), [w, h] = sizeOf(shot);
      assert.equal(w, 640);
      assert.ok(h <= 800 && h >= 100, `${h} high`);
      assert.ok(shot.length <= 120 * 1024, `${shot.length} bytes`);
    }
    assert.deepEqual(sizeOf(readFileSync(path.join(dir, `${list.find(p => p.page === '/').n}-old.jpg`))), [640, 800], 'a long page is cut');
    assert.equal(existsSync(path.join(out, 'pictures.json')), false, 'nothing of it is in the copy');
    if (process.env.KILN_SAY) console.log(said, list);
  } finally { server.closeAllConnections?.(); server.close(); }
});
