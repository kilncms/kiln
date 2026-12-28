/**
 * One real app, built and opened in a browser before and after its words were
 * moved. Runs only on GitHub's runner (see .github/workflows/react-apps.yml):
 * it installs and starts other people's code.
 *   node scripts/react-apps/build.mjs <id> <empty folder>
 *
 * 1. The app as it is. When it does not install, build or show words: skipped,
 *    and said so; that is not a pass.
 * 2. The same app with its words moved. Its first page and up to three more,
 *    found from the app's own links, are opened at 1280 and 390 wide: the text,
 *    the tags, the picture and the HTML its server sends must be what they were,
 *    a type check must not find more than before, and every mark on a page must
 *    name the words its element shows.
 * 3. Up to three strings changed in the words files: one of the first page, one
 *    of another page, and one that has tags or code beside it. Exactly those
 *    may differ, on every page.
 * The pages are opened twice in step 1; what differs between those two is the
 * page's own doing (a moving part) and is not counted.
 * The other way of moving words, without pieces, is only read (read.mjs).
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
import { piecesIn } from '../../src/editor/react-page.js';
import { APPS, fetchApp, planFor, writePlan } from './lib.mjs';
import { attrsRefs } from '../../src/adapters/app-address.js';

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
const env = { PATH: process.env.PATH, HOME: process.env.HOME, CI: '1', NODE_OPTIONS: '--max-old-space-size=6144', NEXT_TELEMETRY_DISABLED: '1', NITRO_PRESET: 'node-server', ...app?.env };   // Lovable's newer apps are built for Cloudflare unless told otherwise
for (const pre of ['VITE_', 'NEXT_PUBLIC_', '']) Object.assign(env, { [`${pre}SUPABASE_URL`]: 'https://example.supabase.co', [`${pre}SUPABASE_ANON_KEY`]: 'none', [`${pre}SUPABASE_PUBLISHABLE_KEY`]: 'none' });
const run = (cmd, minutes) => {
  const r = spawnSync('bash', ['-c', cmd], { cwd: dir, env, encoding: 'utf8', timeout: minutes * 60000, maxBuffer: 1e8 });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
};
const has = (f) => existsSync(join(dir, f));

/** The folder of an app that is only files, or null when a server draws its pages. */
const plainFiles = () => (next ? ['out'] : ['dist']).map(d => join(dir, d)).find(d => existsSync(join(d, 'index.html'))) || null;

async function serve() {
  let stop;
  const root = plainFiles();
  if (!root) {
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
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\.\./g, ''));
    const file = [p, `${p}.html`, join(p, 'index.html')].find(x => existsSync(x) && statSync(x).isFile()) || join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
  });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  return () => new Promise(r => { server.closeAllConnections(); server.close(r); });
}

const HOME = `http://127.0.0.1:${PORT}`, MOST = 4;
/** What the server sends, without scripts, addresses of built files, comments and Kiln's marks. */
const sent = (html) => html.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<link\b[^>]*>|<!--[\s\S]*?-->| data-kiln-(?:source|pieces|inside|attrs)="[^"]*"/g, '').replace(/([\w-]+)-[\w-]{8}\.(png|jpe?g|webp|svg|avif|gif|mp4)/g, '$1.$2');

/**
 * The pages as a visitor finds them, at both widths: { pages, [address]: { html, 1280, 390 } }.
 * `pages`: which; without it the first page and what it links to, and so on, up to four.
 * `reword`: [{ to, strings, n, now }], put into the pages by hand, to know what they should become.
 */
async function look(browser, name, pages, reword = []) {
  const stop = await serve(), out = { pages: [] }, todo = pages ? [...pages] : ['/'], met = new Set(todo);
  try {
    while (todo.length && out.pages.length < MOST) {
      const address = todo.shift(), one = {}, links = [];
      try {
        one.html = await (await fetch(HOME + address, { signal: AbortSignal.timeout(60000) })).text();
        for (const width of WIDTHS) {
          one[width] = await open(browser, address, width, reword, links);
          writeFileSync(join(shots, `${name}${address.replace(/[^\w-]+/g, '_')}${width}.png`), one[width].png);
        }
      } catch (e) {
        if (pages || !out.pages.length) throw e;
        console.log(`${address} cannot be opened as it is: ${String(e.message).slice(0, 200)}`);
        continue;
      }
      out.pages.push(address); out[address] = one;
      if (!pages) for (const l of links) {
        const u = new URL(l), path = u.pathname.replace(/(.)\/+$/, '$1');
        if (u.origin !== HOME || met.has(path) || /\.\w+$|^\/api\//.test(path)) continue;
        met.add(path); todo.push(path);
      }
    }
  } finally { await stop(); }
  return out;
}

async function open(browser, address, width, reword, links) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC', locale: 'en-US' });
  try {
    const page = await context.newPage(), errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    await page.route(u => u.hostname !== '127.0.0.1', r => r.abort());      // nothing from elsewhere: it would differ from one time to the next
    await page.addInitScript(() => { let n = 1; Math.random = () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; });
    await page.clock.install({ time: new Date('2026-01-05T10:00:00Z') });
    await page.goto(HOME + address, { waitUntil: 'load', timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1500);
    // From here on time only passes when told to, so that moving parts stand at the same point every time.
    await page.clock.pauseAt(new Date('2026-01-05T10:01:00Z'));
    await page.clock.runFor(3000);
    // Down the page twice: what appears when it comes into view is told so by the browser in its own time, and may miss the first.
    for (const wait of [80, 120]) for (let y = 0; y < Math.min(await page.evaluate(() => document.documentElement.scrollHeight), 20000); y += 450) { await page.evaluate(v => window.scrollTo(0, v), y); await page.waitForTimeout(wait); await page.clock.runFor(400); }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.clock.pauseAt(new Date('2026-01-05T10:05:00Z'));   // however long the page was
    await page.clock.runFor(8000);
    await page.waitForTimeout(500);
    if (await page.evaluate(() => { const all = [...document.querySelectorAll('video')]; for (const v of all) { v.pause(); v.currentTime = 0; } return all.length; })) await page.waitForTimeout(500);   // a film plays in its own time
    // A strip of logos that slides along for ever: where it stands depends on when its script began. Put at its start.
    await page.evaluate(() => { window.__stood = new Map([...document.querySelectorAll('[style*="translate"]')].map(e => [e, e.style.transform])); });
    await page.clock.runFor(700);
    await page.waitForTimeout(100);
    await page.evaluate(() => { for (const [e, was] of window.__stood) if (e.style.transform !== was) e.style.transform = 'none'; });
    links.push(...await page.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.href)));
    if (reword.length) await page.evaluate((all) => {
      for (const { to, strings, n, now } of all) for (const el of document.querySelectorAll('[data-kiln-source],[data-kiln-pieces],[data-kiln-inside]')) {
        if (el.getAttribute('data-kiln-source') === to) el.textContent = now;
        if (el.getAttribute('data-kiln-inside') === to) { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (w.currentNode.data.trim()) { w.currentNode.data = now; break; } }
        if (el.getAttribute('data-kiln-pieces') !== to) continue;
        const own = [...el.childNodes].filter(x => x.nodeType === 3);
        for (let i = 0, k = 0; i < strings.length; i++, k++) { while (own[k] && own[k].data !== strings[i]) k++; if (i === n && own[k]) own[k].data = now; }
      }
    }, reword);
    const seen = {
      errors,
      text: await page.evaluate(() => document.body.innerText),
      tags: await page.evaluate(() => { const b = document.body.cloneNode(true); for (const x of b.querySelectorAll('script,style,link,template')) x.remove(); const w = document.createTreeWalker(b, NodeFilter.SHOW_COMMENT), gone = []; while (w.nextNode()) gone.push(w.currentNode); gone.forEach(x => x.remove()); for (const x of [b, ...b.querySelectorAll('*')]) { x.removeAttribute('data-kiln-source'); x.removeAttribute('data-kiln-pieces'); x.removeAttribute('data-kiln-inside'); x.removeAttribute('data-kiln-attrs'); } b.normalize(); return b.innerHTML.replace(/\brecharts\d+-/g, 'recharts-').replace(/\b(recharts-[a-z]+-)\d+/g, '$1n').replace(/([\w-]+)-[\w-]{8}\.(png|jpe?g|webp|svg|avif|gif|mp4)/g, '$1.$2'); }),
      // `asked`: the words of a text in parts as the editor finds them, by what React keeps.
      marks: await page.evaluate(`(() => { const piecesIn = ${piecesIn};
        const at = (e) => (/\\?at=([\\d,]+)$/.exec(e.getAttribute('data-kiln-pieces') || '') || [0, ''])[1].split(',').map(Number);
        return [...document.querySelectorAll('[data-kiln-source],[data-kiln-pieces],[data-kiln-inside]')].map(e => ({ inside: e.hasAttribute('data-kiln-inside'), asked: e.hasAttribute('data-kiln-pieces') ? (piecesIn(e, at(e)) || []).map(p => p.node.isConnected && p.node.data === p.words ? p.words : '') : null,  to: e.getAttribute('data-kiln-source') || e.getAttribute('data-kiln-pieces') || e.getAttribute('data-kiln-inside'), pieces: e.hasAttribute('data-kiln-pieces'), text: e.textContent, own: [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data), kids: e.childElementCount, seen: !!e.offsetParent })); })()`),
      // Each marked picture and link: the mark, and what the element has.
      places: await page.evaluate(() => [...document.querySelectorAll('[data-kiln-attrs]')].map(e => ({ mark: e.getAttribute('data-kiln-attrs'), src: e.getAttribute('src'), alt: e.getAttribute('alt'), href: e.getAttribute('href') }))),
      alive: await page.evaluate(() => [...document.querySelectorAll('body *')].some(e => Object.keys(e).some(k => k.startsWith('__reactFiber$')))),   // React has taken the page over
      boxes: await page.evaluate(() => [...document.body.querySelectorAll('*')].filter(e => !/^(?:script|style|link|template)$/i.test(e.tagName)).map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })),
      png: await page.screenshot({ fullPage: true, animations: 'disabled', timeout: 60000 }),
    };
    // The answers that are shut, opened one after another: what each shows, and by which mark.
    seen.opened = await page.evaluate(async () => {
      const out = [];
      for (const b of [...document.querySelectorAll('button[data-kiln-inside][aria-expanded="false"]')].slice(0, 12)) {
        b.click();
        await new Promise(r => setTimeout(r, 350));
        for (const e of document.getElementById(b.getAttribute('aria-controls'))?.parentElement.querySelectorAll('[data-kiln-inside]') || []) if (e !== b && e.textContent) out.push({ to: e.getAttribute('data-kiln-inside'), text: e.textContent });
      }
      return out;
    });
    return seen;
  } finally { await context.close(); }
}

/** How many points of two pictures differ, leaving out the lines that differ between `a` and `twin` anyway. */
async function points(browser, a, b, twin) {
  const page = await browser.newPage();
  const n = await page.evaluate(async (all) => {
    const read = async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
    const [x, y, z] = [await read(all[0]), await read(all[1]), await read(all[2])];
    if (x.width !== y.width || x.height !== y.height) return x.height === z.height ? { differ: `all (the height ${x.height} became ${y.height})`, own: 0 } : { differ: 0, own: 'all' };
    let own = 0, differ = 0, shade = 0;
    const off = (p, q, i) => Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) > 12;
    // `od{" "}` is two texts to the browser and becomes one, and the letters after it may stand a hundredth of a point elsewhere:
    // their edges get another shade. A letter that moved by one point differs by far more than a quarter of the range.
    const far = (p, q, i) => Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2])) > 64;
    // A strip that runs along (a row of logos, say) stands somewhere else every time: its lines are left out, whole. Its text and tags are compared all the same.
    const moving = new Set(), high = x.height;
    if (z.height === high) for (let i = 0; i < x.data.length; i += 4) if (off(x, z, i)) { own++; const line = Math.floor(i / 4 / x.width); for (let l = line - 6; l <= line + 6; l++) moving.add(l); }
    for (let i = 0; i < x.data.length; i += 4) if (!moving.has(Math.floor(i / 4 / x.width)) && off(x, y, i)) { if (far(x, y, i)) differ++; else shade++; }
    if (moving.size > high / 5) return { differ: differ || 'more than a fifth of the page moves by itself, so nothing is known about its', own };
    return { differ, own, shade };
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
const build = () => { for (const d of ['dist', 'out', '.next', '.output', 'node_modules/.vite']) rmSync(join(dir, d), { recursive: true, force: true }); return run('npm run build', 12); };
const types = () => { const p = has('tsconfig.app.json') ? 'tsconfig.app.json' : has('tsconfig.json') ? 'tsconfig.json' : null; if (!p || !has('node_modules/typescript')) return null; const r = run(`npx tsc --noEmit -p ${p}`, 8), said = r.out.split('\n').filter(l => /error TS\d+/.test(l)).map(l => l.replace(/\(\d+,\d+\)/, '')); return r.ok || said.length ? said : ['the type check itself stopped']; };
r = build();
if (!r.ok) { console.log(r.out.slice(-3000)); finish('skipped: it does not build as it is', 0); }

let failed = 0;
const must = (ok, s) => { if (!ok) failed++; say(`${ok ? 'ok' : 'FAILED'}: ${s}`); };
try {
  browser = await chromium.launch();
  let was;
  try { was = await look(browser, 'before'); } catch (e) { console.log(run('ls -la . dist .output .output/server 2>&1 | head -60', 1).out); await browser.close(); finish(`skipped: it does not start here as it is (${String(e.message).slice(0, 200)})`, 0); }
  const twin = await look(browser, 'before-again', was.pages);
  if (was['/'][1280].text.trim().length < 80) { console.log(was['/'][1280].errors.slice(0, 5)); await browser.close(); finish('skipped: its first page shows no words here', 0); }
  const typesWas = types();
  const plan = planFor(dir);   // before anything is built: a build leaves files of its own in the app

  say(`${was.pages.length} pages opened: ${was.pages.join(' ')}`);
  for (const at of was.pages) if (!was[at][1280].alive) say(`${at}: React does not take this page over here, before the change either (${was[at][1280].errors.slice(0, 2).join(' | ')})`);
  const drawn = !plainFiles();
  const calm = (tags) => tags.replace(/ style="[^"]*"/g, '');
  /** What of two things that should be equal is not. What differs between `a` and its twin differs by itself. */
  const differ = (a, b, t, what) => (a === b ? '' : a !== t ? `${what} differs by itself` : `${what.toUpperCase()} DIFFERS`);
  const tagsDiffer = (a, b, own, other) => { const d = own === other ? differ(a, b, a, 'tags') : differ(calm(a), calm(b), calm(own) === calm(other) ? calm(a) : null, 'tags without styles'); if (/DIFFERS/.test(d)) { const [x, y] = own === other ? [a, b] : [calm(a), calm(b)], k = Array.from({ length: x.length }, (_, i) => i).find(i => x[i] !== y[i]) ?? x.length; console.log(x.slice(Math.max(0, k - 100), k + 200), '\n---\n', y.slice(Math.max(0, k - 100), k + 200)); } return d; };
  /** How far any element stands from where it stood. One that moves by itself is left out. */
  const shift = (a, b, t) => {
    if (a.length !== b.length || a.length !== t.length) return a.length === t.length ? 'ANOTHER NUMBER OF ELEMENTS' : '';
    let most = 0;
    a.forEach((x, i) => x.forEach((v, k) => { if (Math.abs(v - t[i][k]) < 0.01) most = Math.max(most, Math.abs(v - b[i][k])); }));
    return most >= 0.25 ? `ELEMENTS STAND ELSEWHERE: up to ${most.toFixed(2)} points` : most >= 0.005 ? `elements stand up to ${most.toFixed(3)} points elsewhere` : '';
  };
  /** Pages that settled into the same thing only at a second look: a chart that was still being drawn, a letter a hair aside. */
  const restless = new Set();
  const compare = async (now, label) => {
    for (const at of was.pages) {
      let again = null;
      if (drawn) { const d = differ(sent(was[at].html), sent(now[at].html), sent(twin[at].html), 'the HTML the server sends'); must(!/DIFFERS/.test(d), `${label}, ${at}: ${d || 'the same HTML from the server'}, ${(now[at].html.match(/data-kiln-(?:source|pieces|inside|attrs)=/g) || []).length} marks in it`); }
      for (const w of WIDTHS) {
        const a = was[at][w], t = twin[at][w];
        const faultsOf = async (b) => {
          const p = await points(browser, a.png, b.png, t.png);
          const more = (x) => x.errors.filter(e => /hydrat|did not match|Minified React error/i.test(e)).length;
          return [differ(a.text, b.text, t.text, 'text'), tagsDiffer(a.tags, b.tags, a.tags, t.tags), p.differ ? `PICTURE DIFFERS: ${p.differ} points` : '', p.own ? `${p.own} points of the picture differ by themselves` : '', p.shade ? `${p.shade} points at the edges of letters have another shade` : '', shift(a.boxes, b.boxes, t.boxes), more(b) > more(a) ? `REACT COMPLAINS: ${b.errors.slice(0, 3).join(' | ')}` : '', a.alive && !b.alive ? 'REACT DOES NOT TAKE IT OVER' : ''].filter(Boolean);
        };
        let faults = await faultsOf(now[at][w]);
        const wrong = () => faults.some(x => /[A-Z]{4}/.test(x));
        if (wrong()) {
          say(`${label}, ${at}, ${w} wide: ${faults.join('; ')}: looked at once more`);
          again = again || await look(browser, 'after-again', [at]);
          faults = await faultsOf(again[at][w]);
          if (!wrong()) restless.add(at);
        }
        must(!wrong(), `${label}, ${at}, ${w} wide: ${faults.length ? faults.join('; ') : `the same text (${a.text.length} characters), tags and picture`}`);
      }
    }
  };
  const valueAt = (to) => { const [file, at] = to.replace(/\?.*$/, '').split('#'); return at.split('/').slice(1).reduce((o, k) => o?.[k], JSON.parse(readFileSync(join(dir, file), 'utf8'))); };
  /** Every mark on the pages names the words its element shows. */
  const marksRight = (now, label) => {
    let bad = 0, n = 0, pieces = 0;
    for (const at of now.pages) for (const w of WIDTHS) for (const m of now[at][w].marks) {
      n++; if (m.pieces) pieces++;
      const v = valueAt(m.to);
      let k = -1;
      const good = m.pieces ? Array.isArray(v) && v.every(s => (k = m.own.indexOf(s, k + 1)) >= 0) && JSON.stringify(m.asked) === JSON.stringify(v) : m.inside ? m.text === v || m.text === '' : m.text === v && m.kids === 0;   // '': an answer that is shut
      if (!good) { bad++; if (bad < 6) console.log('mark', at, m, v); }
    }
    const opened = now.pages.flatMap(at => WIDTHS.flatMap(w => now[at][w].opened)), wrong = opened.filter(m => m.text !== valueAt(m.to));
    if (opened.length) must(!wrong.length, `${label}: ${opened.length} answers opened, ${wrong.length} show other words than their mark names${wrong.length ? JSON.stringify(wrong[0]) : ''}`);
    // A picture or link: what its place holds is what the element has. '' is the picture the code itself brings; next/image writes the address into one of its own.
    let places = 0, off = 0;
    for (const at of now.pages) for (const w of WIDTHS) for (const m of now[at][w].places) for (const { name, ref } of attrsRefs(m.mark) || [{ name: 'mark', ref: null }]) {
      places++;
      const v = ref ? valueAt(ref) : null, has = m[name === 'page' ? 'href' : name];
      const good = typeof v === 'string' && ((name === 'src' && (v === '' || (has || '').includes(encodeURIComponent(v)))) || has === v || (name === 'page' && (has || '').replace(/\/$/, '') === v.replace(/\/$/, '')));
      if (!good) { off++; if (off < 6) console.log('place', at, m, name, v); }
    }
    must(!off, `${label}: ${places} addresses and descriptions marked, ${off} are not what their element has`);
    must(n > 0 && !bad, `${label}: ${n} marks on the pages, ${pieces} of them pieces; ${bad} name other words than their element shows`);
  };

  const changed = plan.changes.map(c => c.path).filter(p => !p.endsWith('.json'));
  writePlan(dir, plan);
  say(`${changed.length} files changed, ${plan.react.pieces} texts, ${plan.react.pictures} pictures and ${plan.react.links} links moved; lists that stand in a file of their own: ${changed.filter(p => /\.[cm]?[jt]s$/.test(p)).join(', ') || 'none'}`);
  r = build();
  if (!r.ok) { console.log(r.out.slice(-4000)); must(false, 'it builds after the change'); await browser.close(); finish('FAILED: it does not build after the change', 1); }
  const typesNow = types();
  if (typesWas) { const fresh = typesNow.filter(l => !typesWas.includes(l)); fresh.slice(0, 8).forEach(l => console.log(l)); must(!fresh.length, `the type check finds ${typesNow.length} faults, ${typesWas.length} before, ${fresh.length} of them new`); }
  const now = await look(browser, 'after', was.pages);
  await compare(now, 'moved');
  marksRight(now, 'moved');

  // A few words changed in the words files. Only strings that stand on the pages nowhere but in their own elements (not in an alt text too).
  const inTags = (s) => s.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const own = (m, s) => /\p{L}{4,}/u.test(s) && m.seen && now.pages.every(at => WIDTHS.every(w => now[at][w].tags.split(inTags(s)).length - 1 === now[at][w].marks.filter(x => x.to === m.to).length));
  const reword = [];
  const change = (at, pieces, but = []) => {
    const all = now[at][1280].marks.filter(m => m.pieces === pieces && !but.includes(m.to)).flatMap(m => (pieces ? valueAt(m.to) : [m.text]).map((s, n) => ({ to: m.to, strings: pieces ? valueAt(m.to) : null, n, s, m }))).filter(x => own(x.m, x.s));
    const x = all[Math.floor(all.length / 3)];
    if (!x) return false;
    reword.push({ to: x.to, strings: x.strings, n: x.n, now: x.s.replace(/\p{L}{4,}/u, 'Changed'), at });
    return true;
  };
  change('/', false);
  const first = now['/'][1280].marks.map(m => m.to);
  now.pages.slice(1).some(at => change(at, false, first));
  now.pages.some(at => change(at, true));
  if (!reword.length) say('no words on these pages to change');
  else {
    const want = await look(browser, 'words-by-hand', was.pages, reword);
    for (const x of reword) {
      const [file, at] = x.to.replace(/\?.*$/, '').split('#'), words = JSON.parse(readFileSync(join(dir, file), 'utf8')), keys = [...at.split('/').slice(1), ...(x.strings ? [x.n] : [])];
      keys.slice(0, -1).reduce((o, k) => o[k], words)[keys.at(-1)] = x.now;
      writeFileSync(join(dir, file), `${JSON.stringify(words, null, 2)}\n`);
    }
    r = build();
    must(r.ok, 'it builds with words changed in the words files');
    const got = await look(browser, 'words', was.pages);
    for (const at of was.pages) for (const w of WIDTHS) {
      const mine = reword.filter(x => x.at === at), d = [restless.has(at) ? '' : tagsDiffer(want[at][w].tags, got[at][w].tags, was[at][w].tags, twin[at][w].tags), differ(want[at][w].text, got[at][w].text, was[at][w].text === twin[at][w].text ? want[at][w].text : null, 'text')].filter(Boolean);
      must(!d.some(x => /DIFFERS/.test(x)) && (!mine.length || got[at][w].tags !== now[at][w].tags), `words changed, ${at}, ${w} wide: ${d.join('; ') || 'exactly those words are different'}${mine.length ? ` (${mine.map(x => (x.strings ? 'a piece' : 'an element')).join(', ')} chosen here)` : ''}`);
    }
  }
  await browser.close();
} catch (e) { console.log(e); say(`FAILED: ${String(e.message || e).slice(0, 300)}`); failed++; }
finish(failed ? `FAILED: ${failed} things are not as they were` : 'passed', failed ? 1 : 0);
