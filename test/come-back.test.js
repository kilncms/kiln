/**
 * An app that could not draw itself (comeBack in src/kiln.js): for some seconds after a publish a host may send the
 * new page while the script it names is not there yet. The page is loaded again by itself, and only then.
 * In a real browser: KILN_PLAYWRIGHT=<folder of playwright>, and KILN_BROWSER=webkit or firefox for the other two.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(path.join(ROOT, 'src', 'kiln.js'), 'utf8');
const PW = process.env.KILN_PLAYWRIGHT, skip = PW ? false : 'needs KILN_PLAYWRIGHT';

test('coming back: only in a React app', () => {
  assert.match(SRC, /if \(cfg\.adapter === 'react'\) comeBack\(\);/);
  assert.equal(SRC.match(/comeBack\(/g).length, 2);
});

/** Opens an app whose host answers for its script with `answers`, one after the other, the last one from then on. Gives { loads, words, later } */
async function opened(answers, { adapter = 'react', wait = 1500, keep = 'public, max-age=0, must-revalidate', twice = false, app = 'document.getElementById("root").textContent = "Bread";', then = null, before = null } = {}) {
  let loads = 0, asked = 0;
  const server = http.createServer((q, res) => {
    const send = (status, type, body) => { res.writeHead(status, { 'content-type': type, 'cache-control': q.url.startsWith('/assets/') ? keep : 'no-cache' }); res.end(body); };
    if (q.url === '/kiln-config.js') return send(200, 'text/javascript', `window.KILN = ${JSON.stringify({ adapter, repo: 'a/b' })};`);
    if (q.url === '/kiln.js') return send(200, 'text/javascript', SRC);
    const page = `<!doctype html><title>x</title><script type="module" crossorigin src="/assets/index-Ab12Cd34.js"></script><body><div id="root"></div>\n<script src="/kiln-config.js" defer></script><script src="/kiln.js" defer></script></body>`;
    if (q.url.startsWith('/assets/')) {
      const at = answers[Math.min(asked++, answers.length - 1)], a = typeof at === 'function' ? at() : at;
      return a === 'there' ? send(200, 'text/javascript', app) : a === 'gone' ? send(404, 'text/html', '<h1>Not found</h1>') : send(200, 'text/html', page);
    }
    if (q.url !== '/') return send(404, 'text/plain', '');
    loads++;
    return send(200, 'text/html', page);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await createRequire(import.meta.url)(PW)[process.env.KILN_BROWSER || 'chromium'].launch();
  try {
    const page = await browser.newPage();
    if (before) await page.addInitScript(before);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForTimeout(wait);
    if (twice) { await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForTimeout(wait); }
    if (then) { await page.evaluate(then); await page.waitForTimeout(1500); }
    return { loads, words: (await page.evaluate(() => document.body.innerText)).trim() };
  } finally { await browser.close(); server.close(); }
}

test('coming back: the app’s script is not there at first; the page is loaded again and stands', { skip }, async () => {
  const [missing, twice, page] = await Promise.all([opened(['gone', 'there'], { wait: 3000 }), opened(['gone', 'gone', 'there'], { wait: 6000 }), opened(['page', 'there'], { wait: 3000 })]);
  assert.deepEqual(missing, { loads: 2, words: 'Bread' });
  assert.equal(twice.words, 'Bread');
  assert.ok(twice.loads === 3 || (twice.loads === 2 && process.env.KILN_BROWSER === 'webkit'), 'Safari does not say how it was answered, so it is asked once more, which takes the second answer');
  assert.deepEqual(page, { loads: 2, words: 'Bread' }, 'a host that sends the front page for whatever it does not have');
});

test('coming back: the script is not there for ten seconds and more, as after a publish some browsers saw it', { skip, timeout: 60000 }, async () => {
  const until = Date.now() + 11000, got = await opened([() => (Date.now() < until ? 'page' : 'there')], { wait: 24000 });
  assert.equal(got.words, 'Bread'); assert.ok(got.loads >= 5 && got.loads <= 7, `loaded ${got.loads} times`);
});

test('coming back: what the app has drawn by then is not taken away', { skip }, async () => {
  // between the look and the reload
  const got = await opened(['gone', 'there'], { wait: 2500, before: () => addEventListener('load', () => setTimeout(() => { document.getElementById('root').textContent = 'Drawn after all'; }, 330)) });
  assert.deepEqual(got, { loads: 1, words: 'Drawn after all' });
});

test('coming back: never where nothing is wrong, and not for ever', { skip, timeout: 90000 }, async () => {
  const [fine, slow, empty, stored, plain, never] = await Promise.all([
    opened(['there']),
    opened(['there'], { app: 'setTimeout(() => { document.getElementById("root").textContent = "Bread"; }, 2500);', wait: 4000 }),
    opened(['there'], { app: 'void 0;', wait: 4000 }),
    opened(['there'], { app: 'void 0;', wait: 2000, keep: 'public, max-age=31536000, immutable', twice: true }),
    opened(['gone'], { adapter: 'html', wait: 3000 }),
    opened(['gone'], { wait: 44000 }),
  ]);
  assert.deepEqual(fine, { loads: 1, words: 'Bread' });
  assert.deepEqual(slow, { loads: 1, words: 'Bread' }, 'an app that takes its time');
  assert.equal(empty.loads, 1, 'an app that shows nothing on this page');
  assert.equal(stored.loads, 2, 'the same with its script from the browser’s own store: opened twice, loaded twice');
  assert.equal(plain.loads, 1, 'a site that is no app');
  assert.equal(never.loads, 7, 'six times at most');
});

test('coming back: a part the app fetches later is missing: the page is there and stays, with what is typed on it', { skip }, async () => {
  const { loads } = await opened(['there'], { then: () => { dispatchEvent(new Event('vite:preloadError')); } });
  assert.equal(loads, 1);
});
