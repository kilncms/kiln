/**
 * One real app, built and opened in a browser before and after its words were
 * moved. Runs only on GitHub's runner (see .github/workflows/react-apps.yml):
 * it installs and starts other people's code.
 *   node scripts/react-apps/build.mjs <id> <empty folder>
 *
 * 1. The app as it is. When it does not install, build or show words: skipped,
 *    and said so; that is not a pass.
 * 2. The same app with its words moved: the text of its first page, its tags
 *    and its picture at 1280 and 390 wide must be what they were, a type check
 *    must not find more than before, and every mark on the page must name the
 *    words its element shows.
 * 3. One word changed in one words file: only that word may differ.
 * 4. The same as 2 with the words beside tags and code moved too (`pieces`).
 * The page is opened twice in step 1; what differs between those two is the
 * page's own doing (a random picture, a moving part) and is not counted.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
import { APPS, changesFor, fetchApp, filesOf, putBack, write } from './lib.mjs';

if (!process.env.GITHUB_ACTIONS) { console.error('This installs and starts other people\'s code. It runs on GitHub\'s runner only.'); process.exit(2); }
const { chromium } = createRequire(import.meta.url)('playwright');
const app = APPS.find(a => String(a.id) === process.argv[2]), dir = join(process.argv[3], 'app'), shots = join(process.argv[3], 'pictures');
const PORT = 4173, WIDTHS = [1280, 390];
mkdirSync(shots, { recursive: true });

const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const finish = (word, code) => {
  console.log(`\nRESULT ${app.kind} ${app.id}: ${word}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${app.kind} ${app.id}: ${word}\n\n${lines.map(l => `- ${l}`).join('\n')}\n`);
  if (word.startsWith('skipped')) console.log(`::warning::${app.kind} ${app.id} ${word}`);
  process.exit(code);
};

// Made-up settings, so that an app whose own are not in its repository starts at all. They lead nowhere.
const env = { PATH: process.env.PATH, HOME: process.env.HOME, CI: '1', NODE_OPTIONS: '--max-old-space-size=6144', NEXT_TELEMETRY_DISABLED: '1', NITRO_PRESET: 'node-server' };   // Lovable's newer apps are built for Cloudflare unless told otherwise
for (const pre of ['VITE_', 'NEXT_PUBLIC_', '']) Object.assign(env, { [`${pre}SUPABASE_URL`]: 'https://example.supabase.co', [`${pre}SUPABASE_ANON_KEY`]: 'none', [`${pre}SUPABASE_PUBLISHABLE_KEY`]: 'none' });
const run = (cmd, minutes) => {
  const r = spawnSync('bash', ['-c', cmd], { cwd: dir, env, encoding: 'utf8', timeout: minutes * 60000, maxBuffer: 1e8 });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
};
const has = (f) => existsSync(join(dir, f));

async function serve() {
  let stop;
  if (next || !existsSync(join(dir, 'dist/index.html'))) {
    const cmd = next ? `npx next start -p ${PORT}` : has('.output/server/wrangler.json') ? `"${process.cwd()}/node_modules/.bin/wrangler" dev -c .output/server/wrangler.json --port ${PORT} --ip 127.0.0.1` : has('.output/server/index.mjs') ? 'node .output/server/index.mjs' : `npx vite preview --port ${PORT} --host 127.0.0.1`;
    const p = spawn('bash', ['-c', cmd], { cwd: dir, env: { ...env, PORT: String(PORT), HOST: '127.0.0.1' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { said += d; });
    stop = async () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* it ended by itself */ } await new Promise(r => setTimeout(r, 1500)); };
    for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return stop; } catch { await new Promise(r => setTimeout(r, 1000)); } }
    await stop();
    throw new Error(`the server did not start: ${said.slice(-600)}`);
  }
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };
  const server = createServer((req, res) => {
    const p = join(dir, 'dist', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\.\./g, ''));
    const file = existsSync(p) && statSync(p).isFile() ? p : join(dir, 'dist/index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
  });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  return () => new Promise(r => { server.closeAllConnections(); server.close(r); });
}

/** The first page as a visitor finds it, at both widths. `reword`: { pointer, to } is put into the page by hand, to know what the text should become. */
async function look(browser, name, reword) {
  const stop = await serve(), out = {};
  try {
    out.html = await (await fetch(`http://127.0.0.1:${PORT}/`)).text();
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC', locale: 'en-US' });
      const page = await context.newPage(), errors = [];
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
      page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
      await page.route(u => u.hostname !== '127.0.0.1', r => r.abort());      // nothing from elsewhere: it would differ from one time to the next
      await page.addInitScript(() => { let n = 1; Math.random = () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; });
      await page.clock.install({ time: new Date('2026-01-05T10:00:00Z') });   // the page's own clock, so moving parts stand at the same point
      await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load', timeout: 60000 });
      await page.waitForTimeout(1500);
      await page.clock.runFor(3000);
      const tall = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), 20000);
      for (let y = 0; y < tall; y += 600) { await page.evaluate(v => window.scrollTo(0, v), y); await page.waitForTimeout(60); await page.clock.runFor(400); }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      await page.clock.runFor(8000);
      await page.waitForTimeout(500);
      if (reword) await page.evaluate(({ pointer, to }) => { for (const el of document.querySelectorAll('[data-kiln-source]')) if (el.getAttribute('data-kiln-source') === pointer) el.textContent = to; }, reword);
      out[width] = {
        errors,
        text: await page.evaluate(() => document.body.innerText),
        tags: await page.evaluate(() => { const b = document.body.cloneNode(true); for (const x of b.querySelectorAll('script,style,link,template')) x.remove(); const w = document.createTreeWalker(b, NodeFilter.SHOW_COMMENT), gone = []; while (w.nextNode()) gone.push(w.currentNode); gone.forEach(x => x.remove()); for (const x of [b, ...b.querySelectorAll('*')]) { x.removeAttribute('data-kiln-source'); x.removeAttribute('data-kiln-pieces'); } b.normalize(); return b.innerHTML.replace(/([\w-]+)-[\w-]{8}\.(png|jpe?g|webp|svg|avif|gif|mp4)/g, '$1.$2'); }),
        marks: await page.evaluate(() => [...document.querySelectorAll('[data-kiln-source],[data-kiln-pieces]')].map(e => ({ to: e.getAttribute('data-kiln-source') || e.getAttribute('data-kiln-pieces'), pieces: e.hasAttribute('data-kiln-pieces'), text: e.textContent, own: [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data), kids: e.childElementCount, seen: !!e.offsetParent }))),
        png: (await page.screenshot({ fullPage: true, animations: 'disabled', timeout: 60000 })),
      };
      writeFileSync(join(shots, `${name}-${width}.png`), out[width].png);
      await context.close();
    }
  } finally { await stop(); }
  return out;
}

/** How many points of two pictures differ, leaving out those that differ between `a` and `twin` anyway. */
async function points(browser, a, b, twin) {
  const page = await browser.newPage();
  const n = await page.evaluate(async (all) => {
    const read = async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
    const [x, y, z] = [await read(all[0]), await read(all[1]), await read(all[2])];
    if (x.width !== y.width || x.height !== y.height) return x.height === z.height ? `height ${x.height} became ${y.height}` : 0;
    let own = 0, differ = 0;
    for (let i = 0; i < x.data.length; i += 4) {
      const off = (p, q) => Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) > 12;
      if (z.height === x.height && off(x, z)) own++; else if (off(x, y)) differ++;
    }
    return { differ, own };
  }, [a, b, twin].map(p => p.toString('base64')));
  await page.close();
  return n;
}

let browser, next = false;
try { await fetchApp(app, dir); } catch (e) { finish(`skipped: ${e.message}`, 0); }
next = ['mjs', 'js', 'ts'].some(x => has(`next.config.${x}`)) || /"next"\s*:/.test(readFileSync(join(dir, 'package.json'), 'utf8'));
const install = has('package-lock.json') ? 'npm ci --no-audit --no-fund || npm install --legacy-peer-deps --no-audit --no-fund'
  : has('pnpm-lock.yaml') ? 'npx --yes pnpm@10 install --no-frozen-lockfile' : has('yarn.lock') ? 'npx --yes yarn@1 install' : 'npx --yes bun@1 install';
console.log(`install: ${install}`);
let r = run(install, 10);
if (!r.ok) { console.log(r.out.slice(-3000)); finish('skipped: it does not install as it is', 0); }
const build = () => { for (const d of ['dist', '.next', '.output', 'node_modules/.vite']) rmSync(join(dir, d), { recursive: true, force: true }); return run('npm run build', 12); };
const types = () => { const p = has('tsconfig.app.json') ? 'tsconfig.app.json' : has('tsconfig.json') ? 'tsconfig.json' : null; if (!p || !has('node_modules/typescript')) return null; return run(`npx tsc --noEmit -p ${p}`, 8).out.split('\n').filter(l => /error TS\d+/.test(l)).map(l => l.replace(/\(\d+,\d+\)/, '')); };
r = build();
if (!r.ok) { console.log(r.out.slice(-3000)); finish('skipped: it does not build as it is', 0); }

let failed = 0;
const must = (ok, s) => { if (!ok) failed++; say(`${ok ? 'ok' : 'FAILED'}: ${s}`); };
try {
  browser = await chromium.launch();
  let was;
  try { was = await look(browser, 'before'); } catch (e) { console.log(run('ls -la . dist .output .output/server 2>&1 | head -60', 1).out); await browser.close(); finish(`skipped: it does not start here as it is (${String(e.message).slice(0, 200)})`, 0); }
  const twin = await look(browser, 'before-again');
  if (was[1280].text.trim().length < 80) { console.log(was[1280].errors.slice(0, 5)); await browser.close(); finish('skipped: its first page shows no words here', 0); }
  const typesWas = types();
  const files = filesOf(dir);

  const compare = async (now, label) => {
    for (const w of WIDTHS) {
      const a = was[w], b = now[w], t = twin[w];
      must(a.text === b.text || a.text !== t.text, `${label}, ${w} wide: ${a.text === b.text ? `the same text (${a.text.length} characters)` : a.text !== t.text ? 'the text differs by itself from one time to the next' : 'the text differs'}`);
      must(a.tags === b.tags || a.tags !== t.tags, `${label}, ${w} wide: ${a.tags === b.tags ? 'the same tags' : a.tags !== t.tags ? 'the tags differ by themselves from one time to the next' : 'the tags differ'}`);
      if (a.tags !== b.tags && a.tags === t.tags) { const k = [...a.tags].findIndex((x, i) => x !== b.tags[i]); console.log(a.tags.slice(k - 100, k + 200), '\n---\n', b.tags.slice(k - 100, k + 200)); }
      const p = await points(browser, a.png, b.png, t.png);
      must(p.differ === 0, `${label}, ${w} wide: ${typeof p === 'string' ? p : `${p.differ} points of the picture differ${p.own ? ` (${p.own} differ by themselves)` : ''}`}`);
      const more = (x) => x.errors.filter(e => /hydrat|did not match|Minified React error/i.test(e)).length;
      must(more(b) <= more(a), `${label}, ${w} wide: ${b.errors.length} messages of trouble in the browser, ${a.errors.length} before`);
    }
  };
  /** Every mark on the page names the words its element shows. */
  const marksRight = (now, label) => {
    let bad = 0, n = 0;
    const cache = {};
    for (const w of WIDTHS) for (const m of now[w].marks) {
      n++;
      const [file, at] = m.to.split('#'), words = cache[file] ||= JSON.parse(readFileSync(join(dir, file), 'utf8'));
      const v = at.split('/').slice(1).reduce((o, k) => o?.[k], words);
      const good = m.pieces ? Array.isArray(v) && v.every((s, i) => m.own.indexOf(s, i ? m.own.indexOf(v[i - 1]) + 1 : 0) >= 0) : m.text === v && m.kids === 0;
      if (!good) { bad++; if (bad < 6) console.log('mark', m, v); }
    }
    must(n > 0 && !bad, `${label}: ${n} marks on the page, ${bad} of them name other words than their element shows`);
    if (next || !existsSync(join(dir, 'dist/index.html'))) say(`${label}: ${(now.html.match(/data-kiln-source=/g) || []).length} marks in the HTML the server sends`);
  };

  const changes = changesFor(files);
  write(dir, changes);
  say(`${changes.length} components changed, ${changes.reduce((n, c) => n + c.pieces.length, 0)} strings moved`);
  r = build();
  if (!r.ok) { console.log(r.out.slice(-4000)); must(false, 'it builds after the change'); await browser.close(); finish('FAILED: it does not build after the change', 1); }
  const typesNow = types();
  if (typesWas) { const fresh = typesNow.filter(l => !typesWas.includes(l)); fresh.slice(0, 8).forEach(l => console.log(l)); must(!fresh.length, `the type check finds ${typesNow.length} faults, ${typesWas.length} before, ${fresh.length} of them new`); }
  const now = await look(browser, 'after');
  await compare(now, 'moved');
  marksRight(now, 'moved');

  // One word, in one words file.
  const once = now[1280].marks.filter(m => !m.pieces && m.seen && /\p{L}{4,}/u.test(m.text) && now[1280].marks.filter(x => x.to === m.to).length === 1 && now[1280].text.split(m.text).length === 2);
  const pick = once[Math.floor(once.length / 3)];
  if (!pick) say('no element on the first page to change one word of');
  else {
    const [file, at] = pick.to.split('#'), words = JSON.parse(readFileSync(join(dir, file), 'utf8')), keys = at.split('/').slice(1);
    const holder = keys.slice(0, -1).reduce((o, k) => o[k], words), to = pick.text.replace(/\p{L}{4,}/u, 'Changed');
    const want = await look(browser, 'one-word-by-hand', { pointer: pick.to, to });
    holder[keys.at(-1)] = to;
    writeFileSync(join(dir, file), `${JSON.stringify(words, null, 2)}\n`);
    r = build();
    must(r.ok, 'it builds with one word changed in a words file');
    const got = await look(browser, 'one-word');
    for (const w of WIDTHS) {
      must(got[w].tags === want[w].tags && got[w].tags !== now[w].tags, `one word, ${w} wide: exactly that word is different on the page`);
      must(got[w].text === want[w].text || was[w].text !== twin[w].text, `one word, ${w} wide: the text is the old one with that word`);
    }
  }
  putBack(dir, changes, rmSync);

  // The words beside tags and code as well.
  const more = changesFor(files, { pieces: true });
  write(dir, more);
  r = build();
  if (!r.ok) { console.log(r.out.slice(-4000)); must(false, 'it builds with pieces'); }
  else { const all = await look(browser, 'pieces'); await compare(all, 'pieces'); marksRight(all, 'pieces'); }
  await browser.close();
} catch (e) { console.log(e); say(`FAILED: ${String(e.message || e).slice(0, 300)}`); failed++; }
finish(failed ? `FAILED: ${failed} things are not as they were` : 'passed', failed ? 1 : 0);
