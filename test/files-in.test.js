/**
 * Files from my computer, the service side (worker/files-in.js and its two
 * routes): a person on Kiln Cloud + hosting drops a folder or a .zip of their
 * site, Kiln starts a site it keeps the files of, empty, and the files are
 * checked and written into it as one commit.
 *
 * Nothing here touches the network: the real handlers run over a
 * SQLite-backed D1 stand-in and a stand-in GitHub that answers only the calls
 * the design allows, wants the second app's token for all of them, and writes
 * down anything that would delete, rename or transfer a repository.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import worker from '../worker/index.js';
import { cleanPath, siteFromZip, bytesOf, blobBody, uploadedHostingNote, filesUploadOn, filesSentence, MOST_FILES, MOST_FILE_BYTES, MOST_BYTES, MOST_ZIP_BYTES, MOST_TRIES, INLINE_MOST, FILES_MESSAGE } from '../worker/files-in.js';
import { RUNBOOK_HTML } from '../worker/runbook.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, d1Skip } from './d1-fake.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const ROSA = { sub: 'g-1001', email: 'rosa@example.com', name: 'Rosa Diaz' };
const OMAR = { sub: 'g-2002', email: 'omar@example.com', name: 'Omar Haddad' };
const JWT = /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const KEY = 'k-0123456789abcdef';
const PAGE = (t) => `<!doctype html><html><head><title>${t}</title></head><body><h1>${t}</h1></body></html>`;

// ─── A .zip, made here byte by byte (not with the service's own code) ─────────

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
/**
 * entries: [{ name, data, deflate, link, locked, usize (a lie about the unpacked size), method, crc (a wrong CRC-32) }].
 * `zip64`: the end record says the large form.
 */
function zip(entries, { zip64 = false } = {}) {
  const locals = [], centrals = [];
  let at = 0;
  for (const e of entries) {
    const name = e.raw || Buffer.from(e.name, 'utf8');   // `raw`: the name's own bytes, not marked as UTF-8
    const data = Buffer.from(e.data ?? '');
    const packed = e.deflate ? deflateRawSync(data) : data;
    const method = e.method ?? (e.deflate ? 8 : 0);
    const usize = e.usize ?? data.length;
    const flags = (e.raw ? 0 : 0x800) | (e.locked ? 1 : 0);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(flags, 6); l.writeUInt16LE(method, 8);
    l.writeUInt32LE(e.crc ?? crc32(data), 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(usize, 22); l.writeUInt16LE(name.length, 26);
    locals.push(l, name, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE((3 << 8) | 20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(flags, 8); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(e.crc ?? crc32(data), 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(usize, 24); c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(((e.link ? 0o120777 : e.name.endsWith('/') ? 0o40755 : 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(at, 42);
    centrals.push(c, name);
    at += 30 + name.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(zip64 ? 0xffff : entries.length, 8); end.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}
const SITE = [
  { name: 'oak-bakery/', data: '' },
  { name: 'oak-bakery/index.html', data: PAGE('Home'), deflate: true },
  { name: 'oak-bakery/about.html', data: PAGE('About'), deflate: true },
  { name: 'oak-bakery/css/site.css', data: 'h1{color:brown}' },
  { name: 'oak-bakery/img/café menu.png', data: 'png-bytes' },
  { name: 'oak-bakery/.DS_Store', data: 'junk' },
  { name: 'oak-bakery/.git/config', data: '[core]' },
  { name: 'oak-bakery/node_modules/x/index.js', data: 'module.exports=1' },
  { name: '__MACOSX/oak-bakery/._index.html', data: 'junk' },
  { name: 'oak-bakery/assets/kiln-config.js', data: 'window.KILN={repo:"someone/else"}' },
  { name: 'oak-bakery/menu.psd', data: 'layers' },
  { name: 'oak-bakery/link.html', data: '/etc/passwd', link: true },
  { name: 'oak-bakery/what?.html', data: PAGE('Odd') },
];

// ─── GitHub, as far as starting a site and writing its files needs it ────────

/**
 * `fail`: 'blobs' breaks every blob write until `fail` is cleared. `failAt`: that many blob writes go through, and the
 * ones after fail. `slow`: that many blob writes are answered 429 with retry-after `slowFor` (0 unless set). Blobs are
 * named by their git id, as GitHub names them, and a GET of one answers whether GitHub has it.
 */
function fakeHub() {
  const hub = { repos: new Map(), made: [], unsafe: [], other: [], fail: null, failAt: null, slow: 0, slowFor: '0', n: 0, blobBodies: [], writes: [] };
  hub.handler = async (url, init) => {
    const u = new URL(url);
    if (u.hostname !== 'api.github.com') { hub.other.push(url); return jsonRes({}, 500); }
    const p = u.pathname, m = init.method, auth = (init.headers && init.headers.Authorization) || '';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body instanceof Uint8Array ? JSON.parse(new TextDecoder().decode(init.body)) : null;
    if (m === 'DELETE' || /\/transfer$/.test(p) || (m === 'PATCH' && /^\/repos\/[^/]+\/[^/]+$/.test(p))) { hub.unsafe.push(`${m} ${p}`); return jsonRes({}, 500); }
    if ((p === '/orgs/kiln-sites/installation' && m === 'GET') || (p === '/app/installations/77/access_tokens' && m === 'POST')) {
      if (!JWT.test(auth)) return jsonRes({ message: 'A JSON web token could not be decoded' }, 401);
      return m === 'GET' ? jsonRes({ id: 77 }) : jsonRes({ token: 'keep-token' }, 201);
    }
    if (auth !== 'Bearer keep-token') return jsonRes({ message: 'Bad credentials' }, 401);
    if (p === '/orgs/kiln-sites/repos' && m === 'POST') {
      const full = `kiln-sites/${body.name}`;
      hub.repos.set(full, { head: 'c0', blobs: new Map(), trees: new Map(), commits: new Map() });
      hub.made.push(full);
      return jsonRes({ full_name: full, name: body.name, private: body.private === true, default_branch: 'main' }, 201);
    }
    const hit = p.match(/^\/repos\/(kiln-sites\/[^/]+)\/git\/(.+)$/);
    const repo = hit && hub.repos.get(hit[1]);
    if (repo && m === 'GET' && hit[2] === 'ref/heads/main') return jsonRes({ object: { sha: repo.head } });
    if (repo) hub.writes.push(`${m} ${hit[2]}`);
    if (repo && m === 'GET' && hit[2].startsWith('blobs/')) {
      const had = repo.blobs.get(hit[2].slice(6));
      return had ? jsonRes({ sha: hit[2].slice(6), size: had.length, encoding: 'base64', content: had.toString('base64') }) : jsonRes({ message: 'Not Found' }, 404);
    }
    if (repo && m === 'POST' && hit[2] === 'blobs') {
      hub.blobBodies.push(init.body instanceof Uint8Array ? 'bytes' : typeof init.body);
      if (hub.slow > 0) { hub.slow--; return new Response('{"message":"You have exceeded a secondary rate limit."}', { status: 429, headers: { 'retry-after': hub.slowFor, 'Content-Type': 'application/json' } }); }
      if (hub.fail === 'blobs') return jsonRes({ message: 'Server Error' }, 500);
      if (hub.failAt != null) { if (hub.failAt <= 0) return jsonRes({ message: 'Server Error' }, 500); hub.failAt--; }
      const bytes = Buffer.from(body.content, 'base64');
      const sha = createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes])).digest('hex');
      repo.blobs.set(sha, bytes); return jsonRes({ sha }, 201);
    }
    if (repo && m === 'POST' && hit[2] === 'trees') { const sha = `t${++hub.n}`; repo.trees.set(sha, body); return jsonRes({ sha }, 201); }
    if (repo && m === 'POST' && hit[2] === 'commits') { const sha = `c${++hub.n}`; repo.commits.set(sha, body); return jsonRes({ sha }, 201); }
    if (repo && m === 'PATCH' && hit[2] === 'refs/heads/main') { repo.head = body.sha; return jsonRes({ object: { sha: body.sha } }); }
    hub.other.push(`${m} ${p}`);
    return jsonRes({ message: 'Not Found' }, 404);
  };
  return hub;
}

function person(env, token, who, id) {
  try { env.kiln_cloud.exec('INSERT INTO accounts (id, github_login, email, name, google_sub, google_email, created_at) VALUES (?, NULL, ?, ?, ?, ?, 1)', id, who.email, who.name, who.sub, who.email); }
  catch { env.kiln_cloud.exec('INSERT INTO accounts (id, github_login, email, name, google_sub, created_at) VALUES (?, NULL, ?, ?, ?, 1)', id, who.email, who.name, who.sub); }
  env.KILN.map.set(`csess:${token}`, JSON.stringify({ account_id: id, login: null, uid: null, gh: null, google: who }));
}

function world({ on = 'on' } = {}) {
  const hub = fakeHub();
  const notes = [];
  const env = cloudEnv(fakeKV(), {
    CLOUD_DASHBOARD: 'https://app.example', KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '4242', KEEP_APP_KEY: PEM,
    HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites',
    NOTIFY: { send: async (m) => { notes.push(String(m.raw || m.subject)); return { messageId: '<1@kilncms.com>' }; } }, NOTIFY_TO: 'ops@example.com',
    ...(on == null ? {} : { FILES_UPLOAD: on }),
  });
  person(env, 'rosa', ROSA, 'acct-g');
  person(env, 'omar', OMAR, 'acct-o');
  return { hub, env, notes };
}
const call = (w, method, pathname, { json, bytes, token = 'rosa', headers = {} } = {}) => withFetch(w.hub.handler, async () => {
  const res = await worker.fetch(new Request(`https://worker.example${pathname}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}), ...(bytes ? { 'Content-Type': 'application/zip', 'Content-Length': String(bytes.length) } : {}), ...headers },
    body: json ? JSON.stringify(json) : bytes,
  }), w.env);
  return { status: res.status, json: await res.json().catch(() => null) };
});
const start = (w, body = { name: 'Oak Bakery', key: KEY }, token = 'rosa') => call(w, 'POST', '/cloud/sites/files/start', { json: body, token });
const send = (w, site, bytes, token = 'rosa') => call(w, 'POST', `/cloud/sites/files?site=${encodeURIComponent(site)}`, { bytes, token });
const sites = (env) => env.kiln_cloud.db.prepare('SELECT * FROM sites ORDER BY created_at').all().map(r => ({ ...r }));
const uploads = (env) => env.kiln_cloud.db.prepare('SELECT * FROM uploads').all().map(r => ({ ...r }));
const plain = (t) => { assert.equal(/[{}<>]|undefined|null\b|—|–/.test(t), false, `a plain sentence: ${t}`); assert.match(t, /\.$/, `a whole sentence: ${t}`); };
/** The files of a repository's head commit, by place. */
function headFiles(hub, repo) {
  const r = hub.repos.get(repo);
  const c = r.commits.get(r.head);
  if (!c) return null;
  return Object.fromEntries(r.trees.get(c.tree).tree.map(e => [e.path, { mode: e.mode, inline: e.content != null, text: e.content != null ? e.content : r.blobs.get(e.sha).toString() }]));
}
const startedSite = async (w) => { const s = await start(w); assert.equal(s.status, 200, JSON.stringify(s.json)); return s.json.site; };

// ─── The checks, without a database ───────────────────────────────────────────

test('a name from a .zip: a place inside the folder, a hidden or awkward or unknown file left out, a place outside refused', () => {
  assert.deepEqual(cleanPath('index.html'), { path: 'index.html' });
  assert.deepEqual(cleanPath('./img/café menu.png'), { path: 'img/café menu.png' });
  assert.deepEqual(cleanPath('css\\site.css'), { path: 'css/site.css' });
  for (const bad of ['../evil.html', 'a/../../evil.html', '/etc/evil.html', 'C:/evil.html', 'c:evil.html', 'a\\..\\evil.html', 'a//b.html', 'a/./b.html', 'a\u0000b.html', 'a\nb.html']) {
    assert.deepEqual(cleanPath(bad), { refuse: 'bad_path' }, bad);
  }
  for (const quiet of ['.DS_Store', '.git/config', 'a/.env', '__MACOSX/._a.html', 'node_modules/x/a.js', 'Thumbs.db', 'img/desktop.ini']) assert.equal(cleanPath(quiet).skip, 'hidden', quiet);
  for (const odd of ['what?.html', 'a#b.html', '50%.html', 'ab:c.html', `${'x'.repeat(300)}.html`]) assert.equal(cleanPath(odd).skip, 'name', odd);
  for (const kind of ['index.php', 'run.sh', 'app.exe', 'menu.psd', 'site.zip', 'app.tsx', 'README']) assert.equal(cleanPath(kind).skip, 'type', kind);
  assert.deepEqual(cleanPath('_headers'), { path: '_headers' });
  assert.equal(cleanPath('sub/_headers').skip, 'type');
});

test('the site in a .zip: the folder around it is dropped, what it does not need is left out and named, links are never files', async () => {
  const got = await siteFromZip(zip(SITE));
  assert.equal(got.ok, true, JSON.stringify(got));
  assert.deepEqual(got.files.map(f => f.path).sort(), ['about.html', 'css/site.css', 'img/café menu.png', 'index.html']);
  assert.equal(new TextDecoder().decode(await bytesOf(got, got.files.find(f => f.path === 'index.html'))), PAGE('Home'));
  assert.equal(new TextDecoder().decode(await bytesOf(got, got.files.find(f => f.path === 'img/café menu.png'))), 'png-bytes');
  assert.deepEqual(got.left, [{ path: 'menu.psd', why: 'type' }, { path: 'link.html', why: 'link' }, { path: 'what?.html', why: 'name' }]);
  assert.equal(got.hidden, 4);
  assert.equal(got.bytes, PAGE('Home').length + PAGE('About').length + 'h1{color:brown}'.length + 'png-bytes'.length);
});

test('where the home page is: at the top, one folder down, deeper (named), missing, or a project that needs building', async () => {
  assert.equal((await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') }]))).ok, true);
  assert.equal((await siteFromZip(zip([{ name: 'a/b/index.html', data: PAGE('A') }, { name: 'a/b/x.css', data: '' }]))).ok, true, 'two wrapping folders');
  let r = await siteFromZip(zip([{ name: 'notes.txt', data: 'hi' }, { name: 'site/public_html/index.html', data: PAGE('A') }]));
  assert.equal(r.code, 'home_in_folder'); assert.equal(r.folder, 'site/public_html'); plain(r.error); assert.match(r.error, /site\/public_html/);
  r = await siteFromZip(zip([{ name: 'about.html', data: PAGE('A') }, { name: 'contact.html', data: PAGE('C') }]));
  assert.equal(r.code, 'no_home'); plain(r.error); assert.match(r.error, /index\.html/);
  r = await siteFromZip(zip([{ name: 'app/package.json', data: '{}' }, { name: 'app/src/App.tsx', data: 'x' }, { name: 'app/dist/index.html', data: PAGE('A') }, { name: 'app/dist/a.js', data: '' }]));
  assert.equal(r.code, 'built_inside'); assert.equal(r.folder, 'app/dist'); plain(r.error);
  r = await siteFromZip(zip([{ name: 'package.json', data: '{}' }, { name: 'src/main.jsx', data: 'x' }, { name: 'public/favicon.ico', data: '' }]));
  assert.equal(r.code, 'needs_build'); plain(r.error); assert.match(r.error, /Bring my site in/);
  r = await siteFromZip(zip([{ name: 'index.html', data: '<div id="root"></div><script type="module" src="/src/main.tsx"></script>' }, { name: 'src/main.tsx', data: 'x' }]));
  assert.equal(r.code, 'needs_build', 'a Vite page that starts from its sources');
});

test('a .zip that is not a plain .zip, is locked, lists a place outside its folder, or unpacks past what it declares is refused', async () => {
  for (const [bytes, code] of [
    [new TextEncoder().encode('not a zip at all'), 'bad_zip'],
    [zip([{ name: 'index.html', data: PAGE('A') }], { zip64: true }), 'bad_zip'],
    [zip([{ name: 'index.html', data: PAGE('A'), locked: true }]), 'locked'],
    [zip([{ name: 'index.html', data: PAGE('A') }, { name: '../../outside.html', data: 'x' }]), 'bad_path'],
    [zip([{ name: 'index.html', data: PAGE('A') }, { name: '/abs/outside.html', data: 'x' }]), 'bad_path'],
    [zip([{ name: 'index.html', data: PAGE('A'), method: 12 }]), 'bad_zip'],
    // a bomb: 10 MB of zeros that says it is 100 bytes
    [zip([{ name: 'index.html', data: PAGE('A') }, { name: 'bomb.txt', data: Buffer.alloc(10 * 1024 * 1024), deflate: true, usize: 100 }]), 'bad_zip'],
    // and one that says how large it is: more than a site may be, refused before anything is unpacked
    [zip([{ name: 'index.html', data: PAGE('A') }, ...['a', 'b', 'c', 'd'].map(n => ({ name: `${n}.mp4`, data: Buffer.alloc(9 * 1024 * 1024), deflate: true }))]), 'too_big'],
    // one that unpacks to less than it declares
    [zip([{ name: 'index.html', data: PAGE('A') }, { name: 'short.txt', data: 'abc', deflate: true, usize: 1000 }]), 'bad_zip'],
    // the sizes declared are read before anything is unpacked: these two are not even deflated data
    [zip([{ name: 'index.html', data: PAGE('A') }, ...['c', 'd', 'e', 'f'].map(n => ({ name: `${n}.mp4`, data: 'not deflated', method: 8, usize: 9 * 1024 * 1024 }))]), 'too_big'],
    // a damaged .zip: the bytes are not the ones its CRC-32 was made from
    [zip([{ name: 'index.html', data: PAGE('A'), crc: 12345 }]), 'bad_zip'],
    [zip([{ name: 'index.html', data: PAGE('A') }, { name: 'a.png', data: 'png', deflate: true, crc: 1 }]), 'bad_zip'],
  ]) {
    const r = await siteFromZip(bytes);
    assert.equal(r.ok, false); assert.equal(r.code, code, `${code}: ${JSON.stringify(r).slice(0, 200)}`); plain(r.error);
  }
});

test('the limits: one file over 10 MB is left out and named, more than 400 files are refused', async () => {
  assert.equal(MOST_FILE_BYTES, 10 * 1024 * 1024, 'what one send can hold in a Worker beside the .zip');
  const big = await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') }, { name: 'film.mp4', data: Buffer.alloc(MOST_FILE_BYTES + 1), deflate: true }]));
  assert.equal(big.ok, true); assert.deepEqual(big.left, [{ path: 'film.mp4', why: 'large' }]);
  const many = [{ name: 'index.html', data: PAGE('A') }, ...Array.from({ length: MOST_FILES }, (_, i) => ({ name: `p/${i}.html`, data: 'x' }))];
  const r = await siteFromZip(zip(many));
  assert.equal(r.code, 'too_many'); plain(r.error); assert.match(r.error, /400 files/);
  assert.equal((await siteFromZip(zip(many.slice(0, MOST_FILES)))).ok, true, 'exactly 400 is fine');
  assert.equal(MOST_BYTES, 30 * 1024 * 1024);
  for (const code of ['not_set_up', 'not_hosted', 'bad_key', 'no_such_site', 'not_files', 'plan_ended', 'already_in', 'no_more_tries', 'busy', 'not_saved', 'too_big', 'too_many', 'bad_zip', 'locked', 'bad_path', 'same_name', 'no_home', 'needs_build']) plain(filesSentence(code));
});

// ─── The routes ───────────────────────────────────────────────────────────────

test('the switch: off by default and for anything but "on"; off, neither route is read and /cloud/me says nothing of it', { skip: d1Skip }, async () => {
  for (const on of [null, 'off', 'yes', 'true', 'ON ']) {
    const w = world({ on });
    assert.equal(filesUploadOn(w.env), false);
    assert.equal((await start(w)).status, 404, String(on));
    assert.equal((await send(w, 'x', zip(SITE))).status, 404, String(on));
    const me = await call(w, 'GET', '/cloud/me');
    assert.equal('files_upload' in (me.json || {}), false);
    assert.deepEqual(w.hub.made, []); assert.deepEqual(sites(w.env), []);
  }
  const w = world();
  assert.equal(filesUploadOn(w.env), true);
  assert.equal((await call(w, 'GET', '/cloud/me')).json.files_upload, true);
  assert.equal(filesUploadOn({ FILES_UPLOAD: 'on' }), false, 'no site can be kept here');
});

test('signing in: both routes want the person signed in, and the files go only to the account\'s own site', { skip: d1Skip }, async () => {
  const w = world();
  assert.equal((await start(w, { name: 'Oak Bakery', key: KEY }, null)).status, 401);
  assert.equal((await send(w, 'x', zip(SITE), null)).status, 401);
  const site = await startedSite(w);
  const theirs = await send(w, site.id, zip(SITE), 'omar');
  assert.equal(theirs.status, 404); assert.equal(theirs.json.code, 'no_such_site');
  assert.equal(uploads(w.env)[0].state, 'waiting');
});

test('the plan: files are kept only on Kiln Cloud + hosting', { skip: d1Skip }, async () => {
  const w = world();
  const r = await start(w, { name: 'Oak Bakery', key: KEY, plan: 'cloud' });
  assert.equal(r.status, 403); assert.equal(r.json.code, 'not_hosted'); plain(r.json.error);
  assert.deepEqual(w.hub.made, []);
  const site = await startedSite(w);
  assert.equal(sites(w.env)[0].plan, 'managed');
  w.env.kiln_cloud.db.prepare("UPDATE sites SET plan = 'cloud'").run();
  const s = await send(w, site.id, zip(SITE));
  assert.equal(s.status, 403); assert.equal(s.json.code, 'not_hosted');
});

test('a start makes one empty site at a hosting address, and the same key again answers that site and makes nothing', { skip: d1Skip }, async () => {
  const w = world();
  const bad = await start(w, { name: 'Oak Bakery', key: 'short' });
  assert.equal(bad.status, 400); assert.equal(bad.json.code, 'bad_key');
  const one = await start(w);
  assert.equal(one.status, 200);
  const two = await start(w);
  assert.equal(two.status, 200); assert.equal(two.json.again, true); assert.equal(two.json.site.id, one.json.site.id);
  assert.equal(w.hub.made.length, 1); assert.equal(sites(w.env).length, 1);
  const row = sites(w.env)[0];
  assert.equal(row.kept, 1);
  // Customers' pages are served at the hosting's own addresses, never at the service's or the dashboard's.
  assert.match(row.origin, /^https:\/\/[a-z0-9-]+\.kiln-sites\.workers\.dev$/);
  assert.deepEqual(uploads(w.env).map(u => [u.site_id, u.state, u.tries]), [[row.id, 'waiting', 0]]);
  assert.deepEqual(w.hub.unsafe, []);
});

test('the files go in as one commit on the site\'s branch, with its own settings file, every one a plain file, and only once', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  const r = await send(w, site.id, zip(SITE));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.files, 4); assert.equal(r.json.hidden, 4); assert.equal(r.json.left_count, 3);
  const repo = sites(w.env)[0].repo;
  const files = headFiles(w.hub, repo);
  assert.deepEqual(Object.keys(files).sort(), ['about.html', 'assets/kiln-config.js', 'css/site.css', 'img/café menu.png', 'index.html']);
  assert.equal(files['index.html'].text, PAGE('Home'));
  assert.match(files['assets/kiln-config.js'].text, new RegExp(repo.replace('/', '\\/')));
  assert.doesNotMatch(files['assets/kiln-config.js'].text, /someone\/else/);
  assert.equal(Object.values(files).every(f => f.mode === '100644'), true);
  // The pages, the style and the settings go inside the tree request; only the picture is a blob, sent as bytes.
  assert.deepEqual(Object.keys(files).filter(k => !files[k].inline), ['img/café menu.png']);
  assert.deepEqual(w.hub.blobBodies, ['bytes']);
  assert.deepEqual(w.hub.writes, ['POST blobs', 'POST trees', 'POST commits', 'PATCH refs/heads/main']);
  const c = w.hub.repos.get(repo).commits.get(w.hub.repos.get(repo).head);
  assert.deepEqual(c.parents, ['c0']); assert.equal(c.message, FILES_MESSAGE);
  assert.deepEqual(uploads(w.env).map(u => [u.state, u.tries, u.files]), [['done', 1, 4]]);
  const again = await send(w, site.id, zip(SITE));
  assert.equal(again.status, 409); assert.equal(again.json.code, 'already_in');
  assert.deepEqual(w.hub.unsafe, []);
});

test('a send that failed is sent again to the same site, never a second one, and the tries run out', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  w.hub.fail = 'blobs';
  const r = await send(w, site.id, zip(SITE));
  assert.equal(r.status, 502); assert.equal(r.json.code, 'not_saved'); plain(r.json.error);
  assert.deepEqual(uploads(w.env).map(u => [u.state, u.tries]), [['waiting', 1]]);
  const failed = () => w.notes.filter(n => /could not save/.test(n));
  assert.deepEqual(failed(), [], 'no mail to the operator for a try that is not the last');
  w.env.kiln_cloud.db.prepare('UPDATE uploads SET tries = ?').run(MOST_TRIES - 1);
  assert.equal((await send(w, site.id, zip(SITE))).json.code, 'not_saved');
  assert.equal(failed().length, 1, 'one mail, when the last try fails');
  assert.doesNotMatch(failed()[0], /café|menu\.png/, 'no name from the .zip in the mail');
  w.env.kiln_cloud.db.prepare('UPDATE uploads SET tries = 1').run();
  w.hub.fail = null;
  const ok = await send(w, site.id, zip(SITE));
  assert.equal(ok.status, 200);
  assert.equal(w.hub.made.length, 1); assert.equal(sites(w.env).length, 1);
  const w2 = world();
  const s2 = await startedSite(w2);
  w2.env.kiln_cloud.db.prepare('UPDATE uploads SET tries = ?').run(MOST_TRIES);
  const out = await send(w2, s2.id, zip(SITE));
  assert.equal(out.status, 409); assert.equal(out.json.code, 'no_more_tries');
});

test('two sends at once: the second is told to wait', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  w.env.KILN.map.set(`fileslock:${site.id}`, 'someone-else');
  const r = await send(w, site.id, zip(SITE));
  assert.equal(r.status, 409); assert.equal(r.json.code, 'busy'); plain(r.json.error);
  assert.match(r.json.error, /ten minutes/, 'the wait is named as long as it can be');
  assert.equal(uploads(w.env)[0].tries, 0);
});

test('a site that was not started from files takes none, and a .zip refused by the checks changes nothing and counts no try', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  w.env.kiln_cloud.db.prepare('DELETE FROM uploads').run();
  const r = await send(w, site.id, zip(SITE));
  assert.equal(r.status, 409); assert.equal(r.json.code, 'not_files');
  const w2 = world();
  const s2 = await startedSite(w2);
  for (const [bytes, code] of [[zip([{ name: '../x.html', data: 'x' }, { name: 'index.html', data: PAGE('A') }]), 'bad_path'], [zip([{ name: 'about.html', data: PAGE('A') }]), 'no_home']]) {
    const out = await send(w2, s2.id, bytes);
    assert.equal(out.json.code, code); assert.equal(out.status, 400);
  }
  assert.deepEqual(uploads(w2.env).map(u => [u.state, u.tries]), [['waiting', 0]]);
  assert.equal(w2.hub.repos.get(sites(w2.env)[0].repo).head, 'c0');
});

test('an upload larger than the limit is refused by its stated length, and one with no stated length is refused before it is read', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  const said = await call(w, 'POST', `/cloud/sites/files?site=${site.id}`, { bytes: new Uint8Array(16), headers: { 'Content-Length': String(MOST_ZIP_BYTES + 1) } });
  assert.equal(said.status, 413); assert.equal(said.json.code, 'too_big');
  const body = new ReadableStream({ start(c) { for (let i = 0; i < 9; i++) c.enqueue(new Uint8Array(4 * 1024 * 1024)); c.close(); } });
  const streamed = await withFetch(w.hub.handler, async () => {
    const res = await worker.fetch(new Request(`https://worker.example/cloud/sites/files?site=${site.id}`, { method: 'POST', headers: { Authorization: 'Bearer rosa' }, body, duplex: 'half' }), w.env);
    return { status: res.status, json: await res.json() };
  });
  assert.equal(streamed.status, 411); assert.equal(streamed.json.code, 'no_length'); plain(streamed.json.error);
  assert.equal(uploads(w.env)[0].tries, 0);
});

// ─── Review fixes ─────────────────────────────────────────────────────────────

test('a removed site takes its upload row with it, and its key starts one new site with no repository left behind', { skip: d1Skip }, async () => {
  const w = world();
  const first = await startedSite(w);
  const gone = await call(w, 'POST', '/cloud/sites/remove', { json: { id: first.id } });
  assert.equal(gone.status, 200, JSON.stringify(gone.json));
  assert.deepEqual(uploads(w.env), [], 'the row goes with the site');
  // A row left from before (a site deleted by hand): the start frees the key rather than meet the unique index.
  w.env.kiln_cloud.db.prepare("INSERT INTO uploads (site_id, account_id, ukey, branch, state, tries, created_at, updated_at) VALUES ('site-gone', 'acct-g', ?, 'main', 'waiting', 0, 1, 1)").run(KEY);
  const again = await start(w);
  assert.equal(again.status, 200, JSON.stringify(again.json)); assert.equal(again.json.again, undefined);
  assert.equal(w.hub.made.length, 2, 'one repository for each site');
  assert.deepEqual(sites(w.env).map(s => s.repo), [w.hub.made[1]], 'the new repository has its site: no orphan');
  assert.deepEqual(uploads(w.env).map(u => u.site_id), [again.json.site.id]);
  assert.equal((await send(w, again.json.site.id, zip(SITE))).status, 200);
  assert.deepEqual(w.hub.unsafe, []);
});

test('two files at one place, or a file that is also a folder, are refused before anything is made; every index.html is read for a build', async () => {
  for (const entries of [
    [{ name: 'index.html', data: PAGE('A') }, { name: 'index.html', data: PAGE('B') }],
    [{ name: 'index.html', data: PAGE('A') }, { name: 'x\\y.html', data: 'a' }, { name: 'x/y.html', data: 'b' }],
    [{ name: 'index.html', data: PAGE('A') }, { name: 'a.html', data: 'a' }, { name: 'a.html/b.html', data: 'b' }],
    [{ name: 'index.html', data: PAGE('A') }, { name: 'assets/kiln-config.js/x.png', data: 'p' }],
  ]) {
    const r = await siteFromZip(zip(entries));
    assert.equal(r.code, 'same_name', entries.map(e => e.name).join(' ')); assert.equal(r.status, 400); plain(r.error);
  }
  const r = await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') }, { name: 'shop/index.html', data: '<script type="module" src="./src/main.tsx"></script>' }]));
  assert.equal(r.code, 'needs_build', 'a home page in a folder that starts an app from its sources');
});

test('the folder around a chosen folder is taken off before names are judged: its _headers and _redirects stay, and its own name spoils nothing', async () => {
  const r = await siteFromZip(zip([
    { name: 'Client #3/', data: '' }, { name: 'Client #3/index.html', data: PAGE('A') }, { name: 'Client #3/_redirects', data: '/old /new 301' },
    { name: 'Client #3/_headers', data: '/*\n  X-Frame-Options: DENY' }, { name: 'Client #3/sub/_redirects', data: 'x' },
    { name: '__MACOSX/Client #3/._index.html', data: 'junk' }, { name: '.DS_Store', data: 'junk' },
  ]));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.files.map(f => f.path).sort(), ['_headers', '_redirects', 'index.html']);
  assert.deepEqual(r.left, [{ path: 'sub/_redirects', why: 'type' }]);
  assert.equal(r.hidden, 2);
  const dot = await siteFromZip(zip([{ name: '.site/index.html', data: PAGE('A') }, { name: '.site/a.css', data: 'a{}' }]));
  assert.deepEqual(dot.files?.map(f => f.path).sort(), ['a.css', 'index.html'], 'a folder whose name starts with a dot');
  const wrapped = await siteFromZip(zip([{ name: '../site/index.html', data: PAGE('A') }]));
  assert.equal(wrapped.code, 'bad_path', 'the whole name is checked: a place outside stays refused');
  const n1 = await siteFromZip(zip([{ name: './', data: '' }, { name: './index.html', data: PAGE('A') }]));
  assert.equal(n1.ok, true, 'a "./" folder entry is nothing');
});

test('GitHub: text goes inside the tree request, other files are blobs sent as bytes, and a 429 with retry-after is waited out once', { skip: d1Skip }, async () => {
  const body = blobBody(new Uint8Array([0, 1, 2, 250, 251, 252, 253]));
  const parsed = JSON.parse(new TextDecoder().decode(body));
  assert.deepEqual(parsed, { encoding: 'base64', content: Buffer.from([0, 1, 2, 250, 251, 252, 253]).toString('base64') });
  for (let n = 0; n < 7; n++) { const b = new Uint8Array(n).map((_, i) => i * 37); assert.equal(JSON.parse(new TextDecoder().decode(blobBody(b))).content, Buffer.from(b).toString('base64')); }
  const w = world();
  const site = await startedSite(w);
  w.hub.slow = 1;
  const files = [{ name: 'index.html', data: PAGE('Home') }, { name: 'a.css', data: 'a{}' }, { name: 'b.js', data: 'let x' }, { name: 'bom.txt', data: '﻿hi\r\n' },
    { name: 'p1.png', data: Buffer.from([137, 80, 78, 71, 0, 255]) }, { name: 'bad.txt', data: Buffer.from([0xff, 0xfe, 0x00]) }];
  const r = await send(w, site.id, zip(files));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const repo = sites(w.env)[0].repo;
  const got = headFiles(w.hub, repo);
  assert.deepEqual(Object.keys(got).filter(k => !got[k].inline).sort(), ['bad.txt', 'p1.png'], 'only what is not UTF-8 text is a blob');
  assert.equal(got['bom.txt'].text, '﻿hi\r\n', 'a byte order mark and CRLF are kept');
  assert.deepEqual(w.hub.writes.filter(x => x === 'POST blobs').length, 3, 'two blobs, one of them sent again after the 429');
  assert.deepEqual(w.hub.blobBodies, ['bytes', 'bytes', 'bytes']);
  assert.equal(INLINE_MOST, 4 * 1024 * 1024);
});

test('the operator hears when a site made from files first goes up, with its address and account and nothing from the .zip; the runbook says how to take it down and delete its row', () => {
  const told = uploadedHostingNote({ repo: 'kiln-sites/oak-bakery', url: 'https://oak-bakery.kiln-sites.workers.dev', files: 4, by: 'rosa@example.com', accountId: 'acct-g' });
  assert.match(told.subject, /uploaded files/);
  assert.equal(told.lines.includes('Account: acct-g'), true); assert.equal(told.lines.includes('Address: https://oak-bakery.kiln-sites.workers.dev'), true);
  assert.match(told.lines.join('\n'), /take it down/);
  assert.match(RUNBOOK_HTML, /made from uploaded files/);
  assert.match(RUNBOOK_HTML, /DELETE FROM uploads WHERE account_id = 'ACCOUNT_ID';/);
  assert.match(RUNBOOK_HTML, /<code>uploads<\/code>/);
});

// ─── Second look 2 fixes ──────────────────────────────────────────────────────

test('a page of 1 MB of "<script" or "<title" is read in well under a second, and a page that starts from its sources is still refused', async () => {
  for (const page of ['<script'.repeat(150000), '<script src=src/a'.repeat(62000) + '>', '<script src="/src/' + 'a'.repeat(1000000) + '>', '<title'.repeat(170000), `<script>${'<script '.repeat(120000)}</script>`]) {
    const t = Date.now();
    const r = await siteFromZip(zip([{ name: 'index.html', data: page, deflate: true }]));
    const ms = Date.now() - t;
    assert.equal(r.ok, true, `${page.slice(0, 20)}: ${r.code}`);
    assert.ok(ms < 1000, `${page.slice(0, 20)}… took ${ms} ms`);
  }
  for (const tag of ["<SCRIPT TYPE=module SRC='/src/main.jsx'></SCRIPT>", '<script\n  type="module"\n  src="src/index.ts"></script>', '<script src=./src/main.tsx>']) {
    const r = await siteFromZip(zip([{ name: 'index.html', data: `<!doctype html><div id="root"></div>${tag}` }]));
    assert.equal(r.code, 'needs_build', tag);
  }
  assert.equal((await siteFromZip(zip([{ name: 'index.html', data: '<script src="/assets/index-4f2a.js"></script><script src="https://cdn.example/src/x.ts.js"></script>' }]))).ok, true, 'a built page goes in');
});

test('free days used up: the first fill of a waiting upload goes in, nothing goes up until a card is added, and a second fill stays refused', { skip: d1Skip }, async () => {
  const w = world();
  // A kept start 9 days ago whose site has since been removed, and no paid site: the free days are over.
  w.env.kiln_cloud.db.prepare("INSERT INTO kept_starts (id, account_id, at, site_id) VALUES ('ks-old', 'acct-g', ?, 'site-removed')").run(Date.now() - 9 * 86400000);
  const s = await start(w);
  assert.equal(s.status, 200, JSON.stringify(s.json));
  const row = sites(w.env)[0];
  assert.equal(row.status, 'canceled'); assert.equal(row.access_until, null);
  const r = await send(w, s.json.site.id, zip(SITE));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(uploads(w.env).map(u => [u.state, u.tries]), [['done', 1]]);
  assert.equal(headFiles(w.hub, row.repo)['index.html'].text, PAGE('Home'), 'the files are in');
  const up = await call(w, 'POST', '/cloud/sites/hosting', { json: { id: s.json.site.id } });
  assert.equal(up.status, 403); assert.equal(up.json.code, 'plan_ended', 'going up still needs a card');
  assert.deepEqual(w.env.kiln_cloud.db.prepare('SELECT * FROM hosting').all(), [], 'nothing is hosted');
  const again = await send(w, s.json.site.id, zip(SITE));
  assert.equal(again.status, 409); assert.equal(again.json.code, 'already_in', 'a second fill on a site with no plan is refused, and the wizard goes on to the card');
  assert.deepEqual(uploads(w.env).map(u => [u.state, u.tries]), [['done', 1]]);
});

test('with the lock held, a second send is refused busy before its body is read', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  w.env.KILN.map.set(`fileslock:${site.id}`, 'someone-else');
  let pulled = 0;
  const body = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1024)); if (pulled >= 4) c.close(); } }, { highWaterMark: 0 });
  const r = await withFetch(w.hub.handler, async () => {
    const res = await worker.fetch(new Request(`https://worker.example/cloud/sites/files?site=${site.id}`, { method: 'POST', headers: { Authorization: 'Bearer rosa', 'Content-Length': '4096' }, body, duplex: 'half' }), w.env);
    return { status: res.status, json: await res.json() };
  });
  assert.equal(r.status, 409); assert.equal(r.json.code, 'busy');
  assert.equal(pulled, 0, 'the body was not read');
  assert.equal(uploads(w.env)[0].tries, 0);
});

test('a send tried again writes only the files GitHub does not have yet, by their git ids, and asks with reads only', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  const pics = [1, 2, 3].map(i => ({ name: `p${i}.png`, data: Buffer.from([137, 80, 78, 71, i, 0, 255]) }));
  const files = [{ name: 'index.html', data: PAGE('Home') }, ...pics];
  w.hub.failAt = 2;
  const first = await send(w, site.id, zip(files));
  assert.equal(first.json.code, 'not_saved');
  const posts = () => w.hub.writes.filter(x => x === 'POST blobs').length;
  const reads = () => w.hub.writes.filter(x => x.startsWith('GET blobs/')).length;
  assert.equal(posts(), 3); assert.equal(reads(), 0, 'a first send asks nothing');
  w.hub.failAt = null;
  const again = await send(w, site.id, zip(files));
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal(posts(), 4, 'only the picture GitHub did not have is written again');
  assert.equal(reads(), 3, 'each picture is asked about once');
  const got = headFiles(w.hub, sites(w.env)[0].repo);
  for (const p of pics) assert.equal(got[p.name].text, p.data.toString());
});

test('GitHub asks for a longer wait: the send is busy, counts no try, and every send waits until then without reading a body', { skip: d1Skip }, async () => {
  const w = world();
  const site = await startedSite(w);
  w.hub.slow = 1; w.hub.slowFor = '3600';
  const r = await send(w, site.id, zip([{ name: 'index.html', data: PAGE('Home') }, { name: 'p.png', data: Buffer.from([137, 80]) }]));
  assert.equal(r.status, 503, JSON.stringify(r.json)); assert.equal(r.json.code, 'later'); plain(r.json.error);
  assert.equal(uploads(w.env)[0].tries, 0, 'no try counted');
  assert.ok(Number(await w.env.KILN.get('filesgithub:until')) > Date.now() + 3000 * 1000, 'the service-wide mark');
  const writes = w.hub.writes.length;
  const w2 = { ...w };
  const r2 = await send(w2, site.id, zip([{ name: 'index.html', data: PAGE('Home') }]));
  assert.equal(r2.status, 503); assert.equal(r2.json.code, 'later');
  assert.equal(w.hub.writes.length, writes, 'GitHub was not asked');
  assert.equal(uploads(w.env)[0].tries, 0);
});

test('an uploaded _headers keeps no line that sets or clears cookies, and says so in what was left out', async () => {
  const r = await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') },
    { name: '_headers', data: '/*\n  X-Frame-Options: DENY\n  Set-Cookie: kiln_member=x; Domain=kiln-sites.workers.dev\n  clear-site-data: "cookies"\n/a\n  X-Robots-Tag: noindex\n' }]));
  assert.equal(r.ok, true);
  assert.equal(r.files.find(f => f.path === '_headers').text, '/*\n  X-Frame-Options: DENY\n/a\n  X-Robots-Tag: noindex\n');
  assert.deepEqual(r.left, [{ path: '_headers', why: 'cookies' }]);
  const plainOne = await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') }, { name: '_headers', data: '/*\n  X-Frame-Options: DENY\n' }]));
  assert.deepEqual(plainOne.left, []);
});

test('a name that is not UTF-8 is read byte for byte, and a .zip opens where the old decoder cannot be made', async () => {
  const Real = globalThis.TextDecoder;
  globalThis.TextDecoder = class extends Real { constructor(label, o) { if (/latin1|8859|1252|ascii/i.test(String(label))) throw new RangeError('unknown encoding'); super(label, o); } };
  try {
    assert.equal((await siteFromZip(zip(SITE))).ok, true, 'a .zip of UTF-8 names never needs it');
    const r = await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') }, { name: 'caf.css', raw: Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x2e, 0x63, 0x73, 0x73]), data: 'a{}' }]));
    assert.deepEqual(r.files.map(f => f.path).sort(), ['caf\u00e9.css', 'index.html']);
  } finally { globalThis.TextDecoder = Real; }
  const r = await siteFromZip(zip([{ name: 'index.html', data: PAGE('A') }, { name: 'caf.css', raw: Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x2e, 0x63, 0x73, 0x73]), data: 'a{}' }]));
  assert.deepEqual(r.files.map(f => f.path).sort(), ['caf\u00e9.css', 'index.html']);
});
