/**
 * Owner sessions, in the boot shim (src/kiln.js): the site owner's GitHub
 * token stays on the worker. The sign-in asks for that (keep=server), the
 * address the worker comes back to carries a session and no token, and the
 * browser stores { session, login, repo, exp } with no token in it. A worker
 * that keeps no owner sessions still answers with a token, which is stored
 * the old way. Signing out ends the session on the worker too.
 *
 * The shim itself is run here, against a stand-in page.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHIM = readFileSync(path.join(ROOT, 'src', 'kiln.js'), 'utf8');
const SESSION = 'ab'.repeat(32);

function loadShim(pathname, store, { hash = '', answer = Promise.resolve({ ok: true }), referrer = 'https://worker.example/', worker = 'https://worker.example', search = '' } = {}) {
  const replaced = [], added = [], sent = [], urls = [], made = [];
  const el = () => made[made.push({ style: {}, children: [], innerHTML: '', querySelector() { return el(); }, appendChild(c) { this.children.push(c); } }) - 1];
  const window = { KILN: { repo: 'acme/site', worker, siteName: 'Acme' } };
  const location = { pathname, hash, search, origin: 'https://site.example', replace: (to) => replaced.push(to), reload() { replaced.push('again'); } };
  const context = {
    window,
    document: {
      readyState: 'complete', referrer, currentScript: { src: 'https://site.example/assets/kiln.js' },
      querySelector: () => null, createElement: () => el(), addEventListener() {},
      head: { appendChild: (c) => added.push({ to: 'head', el: c }) },
      body: { appendChild: (c) => added.push({ to: 'body', el: c }) },
    },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location,
    history: { replaceState: (a, b, url) => { urls.push(url); location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''; } },
    fetch: (url, init) => { sent.push({ url, ...init }); return answer; },
    setTimeout: () => 0,
  };
  vm.runInNewContext(SHIM, context);
  return { window, replaced, added, sent, urls, location, get buttons() { return made.filter(m => typeof m.onclick === 'function'); } };
}

test('owner session: the GitHub sign-in asks the worker to keep the token, for this repository', async () => {
  const page = loadShim('/kiln', {});
  await new Promise(r => setTimeout(r, 5));   // the card asks the service which ways there are
  // Each sign-in button sends the browser to its address.
  const hrefs = page.buttons.map(b => { b.onclick(); return page.location.href; });
  const github = new URL(hrefs.find(h => /\/auth\/login\?/.test(h)));
  assert.equal(github.searchParams.get('keep'), 'server');
  assert.equal(github.searchParams.get('repo'), 'acme/site');
  assert.equal(github.searchParams.get('origin'), 'https://site.example');
  const google = new URL(hrefs.find(h => /\/google\/login\?/.test(h)));
  assert.equal(google.searchParams.get('repo'), 'acme/site');
  assert.equal(google.searchParams.has('keep'), false, 'invited editors sign in as before');
  const email = new URL(hrefs.find(h => /\/email\/login\?/.test(h)));
  assert.equal(email.searchParams.get('repo'), 'acme/site');
  assert.equal(email.searchParams.get('return_to'), '/');
  assert.equal(email.searchParams.has('keep'), false);
});

test('owner session: the address the worker comes back to is read, stored with no token, and cleaned', () => {
  const store = {};
  const exp = Date.now() + 3600e3;
  const page = loadShim('/about.html', store, { hash: `#kiln-owner=${SESSION}&kiln-login=sam%2Dk&kiln-exp=${exp}&keep=me` });
  assert.deepEqual(JSON.parse(store.kiln_admin), { session: SESSION, login: 'sam-k', repo: 'acme/site', exp });
  assert.equal(/token|sid/.test(store.kiln_admin), false, 'no GitHub token and no renewal id in the browser');
  assert.equal(page.location.hash, '#keep=me', 'only Kiln\'s parts of the address are taken away');
  assert.equal(page.window.__KILN_MODE, 'admin', 'the editor starts for the owner');
});

test('owner session: a worker that keeps no owner sessions still answers with a token, stored the old way', () => {
  const store = {};
  loadShim('/', store, { hash: '#kiln-token=ghu_old&kiln-sid=s1&kiln-exp=99999999999999' });
  assert.deepEqual(JSON.parse(store.kiln_admin), { token: 'ghu_old', exp: 99999999999999, sid: 's1' });
});

test('owner session: a session past its end is dropped on the next page, and the page is told so', () => {
  const store = { kiln_admin: JSON.stringify({ session: SESSION, login: 'sam', repo: 'acme/site', exp: Date.now() - 1000 }) };
  const page = loadShim('/about.html', store);
  assert.equal('kiln_admin' in store, false);
  assert.equal(page.window.__KILN_OVER, 1);
});

test('owner session: signing out forgets it at once and ends it on the worker before the page is left', async () => {
  const store = { kiln_admin: JSON.stringify({ session: SESSION, login: 'sam', repo: 'acme/site', exp: Date.now() + 3600e3 }) };
  let answered;
  const page = loadShim('/about.html', store, { answer: new Promise(r => { answered = r; }) });
  page.window.Kiln.logout();
  assert.equal('kiln_admin' in store, false, 'nothing is left in the browser');
  assert.equal(page.sent.length, 1);
  assert.equal(page.sent[0].url, 'https://worker.example/auth/logout');
  assert.equal(page.sent[0].method, 'POST');
  assert.equal(page.sent[0].headers['X-Kiln-Session'], SESSION);
  assert.deepEqual(page.replaced, [], 'the page waits for the worker');
  answered({ ok: true });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(page.replaced, ['/kiln#out']);
});

test('owner session: the old way\'s sign-out still sends the renewal id, and an invited editor\'s session is ended at the service too', async () => {
  const old = { kiln_admin: JSON.stringify({ token: 'ghu_x', sid: 's1', exp: Date.now() + 3600e3 }) };
  const a = loadShim('/about.html', old);
  a.window.Kiln.logout();
  assert.deepEqual(JSON.parse(a.sent[0].body), { sid: 's1' });
  assert.equal('X-Kiln-Session' in a.sent[0].headers, false);
  const ed = { kiln_editor: JSON.stringify({ session: 'c'.repeat(64), name: 'Sam', repo: 'acme/site', role: 'editor' }) };
  const b = loadShim('/about.html', ed);
  b.window.Kiln.logout();
  assert.equal('kiln_editor' in ed, false);
  assert.equal(b.sent[0].url, 'https://worker.example/auth/logout');
  assert.equal(b.sent[0].headers['X-Kiln-Session'], 'c'.repeat(64));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(b.replaced, ['/kiln#out']);
});

// ─── A sign-in in the address that nobody asked for in this browser ──────────
const LINK = { owner: `#kiln-owner=${'ee'.repeat(32)}&kiln-login=stranger&kiln-exp=99999999999999`, old: '#kiln-token=ghu_theirs&kiln-exp=99999999999999', editor: `#kiln-esession=${'ff'.repeat(32)}&kiln-name=The%20Owner&kiln-repo=acme%2Fsite` };
const MINE = JSON.stringify({ session: SESSION, login: 'sam', repo: 'acme/site', exp: 99999999999999 });

test('a link that holds a sign-in changes nothing until the person says yes, whoever sent it', () => {
  for (const [kind, hash] of Object.entries(LINK)) for (const referrer of ['', 'https://evil.example/', 'https://worker.example.evil.example/', 'https://worker.exampl/']) {
    const store = { kiln_admin: MINE };
    const page = loadShim('/about.html', store, { hash, referrer });
    assert.deepEqual(store, { kiln_admin: MINE }, `${kind} from ${referrer || 'nowhere'}`);
    assert.equal(page.window.__KILN_MODE, undefined, 'no editor is loaded behind the question');
    assert.equal(page.location.hash, '', 'the sign-in is gone from the address');
    const [yes, no] = page.buttons;
    no.onclick();
    assert.deepEqual([store, page.replaced], [{ kiln_admin: MINE }, ['again']]);
    yes.onclick();
    const got = JSON.parse(store[kind === 'editor' ? 'kiln_editor' : 'kiln_admin']);
    assert.match(got.session || got.token, /^(ee|ff|ghu_theirs)/);
  }
});

test('a sign-in this browser asked for within the hour is kept without a question, once', () => {
  const store = {};
  loadShim('/kiln', store).buttons;
  store.kiln_began = String(Date.now() - 59 * 60e3);
  loadShim('/', store, { hash: LINK.editor, referrer: 'https://accounts.google.com/' });
  assert.equal(JSON.parse(store.kiln_editor).name, 'The Owner');
  assert.equal('kiln_began' in store, false, 'one press is good for one sign-in');
  const late = { kiln_began: String(Date.now() - 61 * 60e3) };
  loadShim('/', late, { hash: LINK.editor, referrer: '' });
  assert.equal('kiln_editor' in late, false);
});

test('pressing a sign-in button says so in this browser', async () => {
  const store = {};
  const page = loadShim('/kiln', store);
  await new Promise(r => setTimeout(r, 5));
  page.buttons[0].onclick();
  assert.ok(Math.abs(Number(store.kiln_began) - Date.now()) < 5000);
});

test('Edit site in the dashboard, and the page the emailed link opens, sign in without a question', () => {
  for (const [worker, referrer, kept] of [
    ['https://auth.kilncms.com', 'https://app.kilncms.com/', true], ['https://auth.kilncms.com', 'https://auth.kilncms.com/', true],
    ['https://staging-auth.kilncms.com', 'https://staging-app.kilncms.com/', true], ['https://auth.kilncms.com', 'https://kilncms.com/', false],
    ['https://auth.kilncms.com', 'https://app.kilncms.co/', false], ['https://auth.kilncms.com', 'http://app.kilncms.com/', false],
  ]) {
    const store = {};
    loadShim('/kiln', store, { hash: LINK.owner, worker, referrer });
    assert.equal('kiln_admin' in store, kept, `${referrer} for ${worker}`);
  }
});

// Two ways round the question, found before the release: a link to the site's own sign-in page that sends the person on to
// an address with a stranger's sign-in in it, and a sign-in that comes back behind one the link already held.
test('the sign-in page sends nobody on to an address that holds a sign-in, and what stands before the service\'s own is not read', async () => {
  const store = {};
  const page = loadShim('/kiln', store, { search: `?to=${encodeURIComponent('/blog/' + LINK.editor)}` });
  await new Promise(r => setTimeout(r, 5));
  for (const b of page.buttons) b.onclick();
  assert.ok(String(page.location.href).includes('return_to=%2Fblog%2F&'), page.location.href);
  assert.equal(/esession/.test(String(page.location.href)), false);
  const mine = { kiln_admin: MINE };
  assert.deepEqual(loadShim('/kiln', mine, { search: `?to=${encodeURIComponent('/blog/' + LINK.editor)}` }).replaced, ['https://site.example/blog/']);
  const began = { kiln_began: String(Date.now()) };
  const two = loadShim('/', began, { hash: `${LINK.editor}#kiln-esession=${'cd'.repeat(32)}&kiln-name=Sam&kiln-exp=99999999999999` });
  assert.equal(JSON.parse(began.kiln_editor).session, 'cd'.repeat(32));
  assert.equal(two.location.hash, '');
});
