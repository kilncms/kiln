/** The browser side of the try-out: one server, one browser, and Kiln's service played here (no real one, no real GitHub). */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import adapter from '../../src/adapters/react.js';

export const PORT = Number(process.env.PORT || 8971);
export const ORIGIN = `http://127.0.0.1:${PORT}`;
const WORKER = 'https://worker.invalid';
const REPO = 'acme/oven';
export const SIZES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

export async function serve(folder, name) {
  const p = spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url)), folder, name, String(PORT)], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  p.stderr.on('data', d => { said += d; });
  const until = Date.now() + 30000;
  for (;;) {
    try { const r = await fetch(`${ORIGIN}/robots.txt`); if (r.ok) break; } catch { /* not yet */ }
    if (Date.now() > until || p.exitCode !== null) throw new Error(`the server did not start: ${said.slice(-500)}`);
    await new Promise(r => setTimeout(r, 150));
  }
  return { errors: () => said, stop: () => new Promise(done => { p.on('exit', done); p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 4000).unref(); }) };
}

export async function world(folder, sizeName) {
  const app = JSON.parse(readFileSync(join(resolve(folder), 'try.json'), 'utf8'));
  const size = SIZES[sizeName];
  const engine = process.env.BROWSER || 'chromium';
  const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_DIR || '/Users/shmergle/repos/atlcare.org/node_modules/playwright');
  const browser = await pw[engine].launch();
  const phone = size.width < 600;
  const shots = join(resolve(folder), '..', 'shots');
  mkdirSync(shots, { recursive: true });
  let bad = 0;
  const check = (what, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${app.kind} ${engine} ${sizeName}: ${what}${ok || !more ? '' : ` -- ${String(more).slice(0, 600)}`}`); };

  /** One person's browser. `as`: null, 'owner' or 'editor'. */
  const person = async (as) => {
    const context = await browser.newContext({ viewport: size, hasTouch: phone, ...(engine === 'firefox' ? {} : { isMobile: phone }) });
    const worker = { files: { ...app.words }, uploads: {}, blobs: [], commits: [], other: [], status: { total_count: 0 } };
    if (as) await context.addInitScript(([key, value]) => {
      try { localStorage.setItem('kiln_guide', '1'); if (location.pathname !== '/kiln') localStorage.setItem(key, value); } catch { /* ignore */ }
    }, as === 'owner' ? ['kiln_admin', JSON.stringify({ session: 'a'.repeat(64), login: 'ada', repo: REPO, exp: Date.now() + 9e9 })] : ['kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo: REPO, role: 'editor' })]);
    const outside = [];
    await context.route((u) => u.origin !== ORIGIN, async (route) => {
      const req = route.request(), u = new URL(req.url());
      if (u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.pathname.endsWith('/dist/VERSION')) return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: '' });   // the owner's editor asks whether a newer one is out
      if (u.origin !== WORKER) { outside.push(u.href); return route.abort(); }
      const p = decodeURIComponent(u.pathname);
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro', 'react'], sourceWas: true, sourceMarkdown: true, sourceMedia: true, sourceEntries: true, sourceAddresses: true, googleSignIn: true, emailSignIn: true });
      if (p === '/auth/session') return json({ ok: true, login: 'ada' });
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: ['history'], mode: null } });
      if (p === '/source/commit') {
        const b = JSON.parse(req.postData());
        const r = adapter.applyEdits(worker.files[b.file], b.edits, b.file);
        worker.commits.push({ file: b.file, edits: b.edits, skipped: r.skipped });
        if (!r.applied.length) return json({ error: 'no edits could be applied', skipped: r.skipped }, 422);
        worker.files[b.file] = r.content;
        return json({ ok: true, file: b.file, commit: { sha: String(1000 + worker.commits.length).padEnd(40, 'd'), parent: 'c'.repeat(40) }, applied: r.applied, skipped: r.skipped });
      }
      if (p === '/source/read') { const b = JSON.parse(req.postData()); return json({ value: b.pointer.split('/').slice(1).reduce((o, k) => o?.[k], JSON.parse(worker.files[b.file])), sha: 'f'.repeat(40) }); }
      // A picture that was chosen: its bytes, then the commit that names it.
      const git = p.startsWith(`/gh/repos/${REPO}/`) ? p.slice(`/gh/repos/${REPO}/`.length) : '';
      if (git === 'git/ref/heads/main') return json({ object: { sha: 'a'.repeat(40) } });
      if (git.startsWith('git/commits/') && req.method() === 'GET') return json({ sha: 'a'.repeat(40), tree: { sha: 'b'.repeat(40) } });
      if (git === 'git/blobs') { worker.blobs.push(JSON.parse(req.postData()).content); return json({ sha: `blob${worker.blobs.length - 1}` }, 201); }
      if (git === 'git/trees' && req.method() === 'POST') { for (const t of JSON.parse(req.postData()).tree) worker.uploads[t.path] = t.content ?? worker.blobs[Number(t.sha.slice(4))]; return json({ sha: 'c'.repeat(40) }, 201); }
      if (git === 'git/commits') return json({ sha: 'd'.repeat(40) }, 201);
      if (git.startsWith('git/refs/')) return json({ object: { sha: 'd'.repeat(40) } });
      if (git.startsWith('contents/public/')) { const at = git.slice('contents/'.length); return worker.uploads[at] ? json({ path: at, content: worker.uploads[at], encoding: 'base64' }) : json({ message: 'Not Found' }, 404); }
      if (p.startsWith(`/gh/repos/${REPO}/git/trees/`)) return json({ tree: Object.keys(worker.files).map(x => ({ path: x, type: 'blob' })), truncated: false });
      if (p === `/gh/repos/${REPO}`) return json({ full_name: REPO, permissions: { push: true, admin: true }, default_branch: 'main' });
      if (p.endsWith('/status')) return json(worker.status);
      if (p.includes('/deployments')) return json([]);
      worker.other.push(`${req.method()} ${p}`);
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`thrown: ${String(e).slice(0, 300)}`));
    page.on('console', (m) => { if (/error|warning/.test(m.type()) && !(as && /Failed to load resource/.test(m.text()))) errors.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const ref = (e) => `${e.file}#${e.pointer}`;
    const part = (r) => page.locator(`[data-kiln-source="${r}"]`).first();
    const press = (l) => (phone ? l.tap({ timeout: 5000 }) : l.click({ timeout: 5000 }));
    const me = {
      page, context, worker, errors, outside, part, press, ref, phone,
      go: async (at) => {
        await page.goto(ORIGIN + at, { waitUntil: 'load' });
        if (as) { await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(500); }
      },
      shows: (r) => part(r).evaluate(el => ({ text: el.textContent, staged: el.classList.contains('kiln-modified'), field: el.classList.contains('kiln-field'), typing: el.isContentEditable, why: el.title })).catch(() => null),
      open: async (r) => { await part(r).scrollIntoViewIfNeeded({ timeout: 5000 }); await press(part(r)); await page.waitForTimeout(150); },
      done: async () => { await press(page.locator('#kiln-toolbar .kiln-tb-save')); await page.waitForTimeout(150); },
      type: async (text) => { await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A'); await page.keyboard.type(text); },
      retype: async (r, text) => { await me.open(r); await me.type(text); await me.done(); },
      status: () => page.evaluate(() => { const el = document.getElementById('kiln-status'); return el && !el.hidden ? el.textContent.trim() : ''; }),
      publish: async () => {
        await press(page.locator('#kiln-publish-quick'));
        await page.waitForTimeout(450);
        if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
        await page.waitForTimeout(900);
      },
      /** After a reload Kiln offers what was not published. */
      takeBack: async () => { const b = page.locator('#kiln-modal .kiln-btn-publish'); await b.waitFor({ state: 'visible', timeout: 15000 }); await press(b); await page.waitForTimeout(500); },
      shot: (n) => page.screenshot({ path: join(shots, `${app.kind}-${engine}-${sizeName}-${n}.png`) }).catch(() => {}),
      close: () => context.close(),
    };
    return me;
  };
  return { app, person, check, bad: () => bad, close: () => browser.close() };
}
/** A step that breaks says so and the next ones go on. */
export const step = async (w, what, fn) => { try { await fn(); } catch (e) { w.check(what, false, String(e).split('\n').slice(0, 4).join(' | ')); } };
