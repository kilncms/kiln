/**
 * Files from my computer: a person on Kiln Cloud + hosting drops a folder or a
 * .zip of their site in the dashboard, and Kiln makes it a site it keeps the
 * files of, the way "Bring my site in" does (bring.js), from those files
 * instead of a live address.
 *
 * Two requests, so that a retry never makes a second site:
 *
 *   POST /cloud/sites/files/start  { name, key, plan? }
 *       starts the site the way any kept site starts (keeps.js startKept),
 *       with its repository left empty, and writes down its `uploads` row
 *       (migration 0040). `key` is a random text the browser makes once for
 *       this upload: the same key again answers the same site.
 *   POST /cloud/sites/files?site=<id>   the body is a .zip
 *       checks every file, then writes them into the site's repository as one
 *       commit, with the site's own settings file. Refused, failed or cut
 *       off, the site stays as it was and the same request may be sent again.
 *
 * The dashboard then puts the site on Kiln's hosting with the route every
 * kept site uses (POST /cloud/sites/hosting), and customers' pages are served
 * only at the hosting's own addresses (`*.<HOSTING_SUBDOMAIN>.workers.dev`, or
 * the customer's own domain), never at an address of Kiln's that holds a
 * session.
 *
 * The browser makes the .zip of a folder itself, and sends a .zip it was given
 * after leaving out what the site does not need, but nothing it sends is
 * trusted here: every name, size, type and count is checked again, a link is
 * never written as a link, and nothing is unpacked past the sizes the .zip
 * declares or the limits below.
 *
 * Off unless the service's FILES_UPLOAD setting is exactly "on": then neither
 * route is read, and /cloud/me says nothing of it.
 *
 * Nothing in this file ever deletes, renames or transfers a repository.
 */
import { gh, refPath, kilnConfigFile } from './prepare.js';
import { previewPattern, LIMITS } from './hosting.js';
import { keepsReady, keepToken, forgetKeepToken, startKept } from './keeps.js';

const CONFIG_FILE = 'assets/kiln-config.js';
export const FILES_MESSAGE = 'The site, from its files';
export const MOST_FILES = 400;                       // as many as a new kept site starts with (keeps.js): each file is one request to GitHub
export const MOST_FILE_BYTES = LIMITS.fileBytes;     // 25 MB: Cloudflare's hosting refuses a larger file
export const MOST_BYTES = 30 * 1024 * 1024;          // all the files together, unpacked
export const MOST_ZIP_BYTES = MOST_BYTES + 2 * 1024 * 1024;   // the upload: the files, stored, and what a .zip adds to each
export const MOST_ENTRIES = 5000;                    // entries one .zip may list, the ones left out counted
export const MOST_TRIES = 5;                         // sends of one site's files that reached GitHub
const LOCK_S = 120;
const AT_ONCE = 6;                                   // a Worker waits on six connections at a time
const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const MB = (n) => Math.round((n / 1048576) * 10) / 10;

/** The switch: FILES_UPLOAD exactly "on", where a kept site can be started. */
export const filesUploadOn = (env) => String((env && env.FILES_UPLOAD) || '').trim() === 'on' && keepsReady(env);

// ─── What a person reads ──────────────────────────────────────────────────────

const SENTENCES = {
  not_set_up: 'Adding a site from your files is not switched on just now. Write to hello@kilncms.com and we will help you add it.',
  not_hosted: 'Kiln keeps the files of a site only on Kiln Cloud + hosting. On Kiln Cloud, put the files in a GitHub repository of your own, then add that repository.',
  bad_key: 'This page is out of date. Reload it, then try again.',
  no_such_site: 'That site is not on this account. Reload this page to see your sites.',
  not_files: 'This site was not started from your files, so files cannot be sent to it. Reload this page.',
  plan_ended: 'Editing is switched off for this site, so its files cannot be changed. Subscribe for the site to switch it on again.',
  already_in: 'The files of this site are in already. Open the editor on its row to change it.',
  no_more_tries: `Kiln has tried to take in the files of this site ${MOST_TRIES} times. Write to hello@kilncms.com and we will look at it with you.`,
  busy: 'Kiln is already taking in the files of this site. Give it a minute, then reload this page.',
  not_saved: 'Kiln could not save your files just now, and nothing was changed. Press Try again: the same site is used.',
  too_big: `These files come to more than ${MB(MOST_BYTES)} MB, and a site here can have up to ${MB(MOST_BYTES)} MB in all. Leave out large videos or files the site does not use, then try again.`,
  too_many: `A site here can have up to ${MOST_FILES} files. Leave out the files the site does not use, then try again.`,
  bad_zip: 'That .zip could not be opened. Make the .zip again, or choose the folder instead, then try again.',
  locked: 'That .zip is locked with a password. Make it again without one, or choose the folder instead.',
  bad_path: "That .zip has a file whose place points outside its own folder, so Kiln did not open it. Make the .zip again from your site's folder, or choose the folder instead.",
  no_home: 'There is no index.html in these files, and that is the page a site opens with. Name your home page index.html, put it in the top folder, then try again.',
  needs_build: 'These files have to be built into a website before anyone can open them, as a React or Vite project does. Download the finished site from the tool you made it with, or use Bring my site in with the address it is live at.',
};
const STATUS = { not_set_up: 409, not_hosted: 403, bad_key: 400, no_such_site: 404, not_files: 409, plan_ended: 403, already_in: 409, no_more_tries: 409, busy: 409,
  not_saved: 502, too_big: 413, too_many: 400, bad_zip: 400, locked: 400, bad_path: 400, no_home: 400, needs_build: 400, home_in_folder: 400, built_inside: 400 };

/** One sentence for a refusal. `folder`: where the home page or the finished site is, for the two that name it. */
export function filesSentence(code, { folder = '' } = {}) {
  if (code === 'home_in_folder') return `Your home page is inside the folder ${folder}. Choose that folder, or a .zip of it, instead.`;
  if (code === 'built_inside') return `These are the files a site is built from, and the finished site is in the folder ${folder}. Choose that folder, or a .zip of it, instead.`;
  return SENTENCES[code] || SENTENCES.not_saved;
}
const refusal = (code, more = {}) => ({ ok: false, code, status: STATUS[code] || 502, error: filesSentence(code, more), ...(more.folder ? { folder: more.folder } : {}) });
const answer = (r) => ({ status: r.status, body: { error: r.error, code: r.code, ...(r.folder ? { folder: r.folder } : {}) } });

// ─── Which files are the site ─────────────────────────────────────────────────

// The kinds of file a hosted site serves (hosting.js), less a .zip in the .zip and programs.
const TYPES = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'map', 'webmanifest', 'xml', 'txt', 'md', 'csv',
  'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp', 'woff', 'woff2', 'ttf', 'otf', 'eot',
  'pdf', 'mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg', 'm4a']);
const TOP_SETTINGS = new Set(['_headers', '_redirects']);
// Never part of the website, and not worth naming: hidden files and folders (.git, .DS_Store, .env), what macOS adds
// to a .zip, packages, and what Windows leaves in a folder.
const QUIET = new Set(['__MACOSX', 'node_modules', 'Thumbs.db', 'desktop.ini']);
// Characters a web address cannot carry as they are, and Windows cannot keep in a name.
const AWKWARD = /[#?%"<>|*:]/;
const BUILD_MARKS = /\.(tsx|jsx|vue|svelte)$/i;
const BUILT_FOLDERS = ['dist', 'build', 'out', '_site', 'docs'];
// A page that starts an app from its sources: a browser cannot run .ts, .tsx or .jsx.
const SOURCE_SCRIPT = /<script\b[^>]*\bsrc\s*=\s*["']?\.?\/?src\/[^"'\s>]+\.(tsx|ts|jsx)["'\s>]/i;

const extensionOf = (p) => { const n = p.split('/').pop(); const d = n.lastIndexOf('.'); return d > 0 ? n.slice(d + 1).toLowerCase() : ''; };

/**
 * A name from the .zip, as the place its file takes in the site. Answers
 * { path }, { skip: why } with why 'hidden', 'name' or 'type', or { refuse:
 * 'bad_path' } for a name that points outside the folder or cannot be a name.
 * A pure function.
 */
export function cleanPath(raw) {
  let p = String(raw).replace(/\\/g, '/');
  if (/[\u0000-\u001f\u007f]/.test(p)) return { refuse: 'bad_path' };
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p)) return { refuse: 'bad_path' };
  while (p.startsWith('./')) p = p.slice(2);
  const parts = p.split('/');
  if (parts.some(s => s === '..' || s === '.' || s === '')) return { refuse: 'bad_path' };
  if (parts.some(s => s.startsWith('.') || QUIET.has(s))) return { skip: 'hidden', path: p };
  if (p.length > 300 || parts.length > 20 || parts.some(s => AWKWARD.test(s))) return { skip: 'name', path: p };
  if (!(TYPES.has(extensionOf(p)) || (parts.length === 1 && TOP_SETTINGS.has(p)))) return { skip: 'type', path: p };
  return { path: p };
}

// ─── The .zip ─────────────────────────────────────────────────────────────────

class ZipError extends Error { constructor(code) { super(code); this.code = code; } }

/**
 * The entries a .zip lists, read from its central directory: { name, method,
 * csize, usize, at (where its bytes start), link, dir }. Refuses (ZipError)
 * what is not a plain .zip: no directory, more than one disk, the large form
 * (ZIP64), a password, a way of packing other than stored or deflated, or
 * places outside the bytes.
 */
export function readZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o) => { if (o + 2 > b.length) throw new ZipError('bad_zip'); return v.getUint16(o, true); };
  const u32 = (o) => { if (o + 4 > b.length) throw new ZipError('bad_zip'); return v.getUint32(o, true); };
  let end = -1;
  for (let o = b.length - 22; o >= Math.max(0, b.length - 22 - 65535); o--) { if (v.getUint32(o, true) === 0x06054b50) { end = o; break; } }
  if (end < 0) throw new ZipError('bad_zip');
  const count = u16(end + 10), size = u32(end + 12), start = u32(end + 16);
  if (u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== count) throw new ZipError('bad_zip');
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) throw new ZipError('bad_zip');
  if (count > MOST_ENTRIES) throw new ZipError('too_many');
  if (start + size > end) throw new ZipError('bad_zip');
  const names = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('latin1');
  const out = [];
  let o = start;
  for (let i = 0; i < count; i++) {
    if (u32(o) !== 0x02014b50) throw new ZipError('bad_zip');
    const madeBy = u16(o + 4), flags = u16(o + 8), method = u16(o + 10), csize = u32(o + 20), usize = u32(o + 24);
    const nlen = u16(o + 28), xlen = u16(o + 30), clen = u16(o + 32), attrs = u32(o + 38), local = u32(o + 42);
    if (o + 46 + nlen > b.length) throw new ZipError('bad_zip');
    const raw = b.subarray(o + 46, o + 46 + nlen);
    let name;
    try { name = names.decode(raw); } catch { name = (flags & 0x800) ? null : latin.decode(raw); }
    if (name == null) throw new ZipError('bad_zip');
    o += 46 + nlen + xlen + clen;
    const dir = name.endsWith('/') || name.endsWith('\\');
    if (flags & 1) throw new ZipError('locked');
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) throw new ZipError('bad_zip');
    const link = (madeBy >> 8) === 3 && ((attrs >>> 16) & 0xf000) === 0xa000;
    if (dir) { out.push({ name, dir: true }); continue; }
    if (method !== 0 && method !== 8) throw new ZipError('bad_zip');
    if (u32(local) !== 0x04034b50) throw new ZipError('bad_zip');
    const at = local + 30 + u16(local + 26) + u16(local + 28);
    if (at + csize > start) throw new ZipError('bad_zip');
    if (method === 0 && csize !== usize) throw new ZipError('bad_zip');
    out.push({ name, method, csize, usize, at, link });
  }
  return out;
}

/** One entry's bytes, never more than it declares: a .zip whose entry unpacks to more (or less) is refused. */
async function unpack(b, e) {
  const packed = b.subarray(e.at, e.at + e.csize);
  if (e.method === 0) return packed;
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(packed).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader();
  const parts = []; let n = 0;
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      n += value.byteLength;
      if (n > e.usize) { r.cancel().catch(() => {}); throw new ZipError('bad_zip'); }
      parts.push(value);
    }
  } catch (err) { throw err instanceof ZipError ? err : new ZipError('bad_zip'); }
  if (n < e.usize) throw new ZipError('bad_zip');   // more than it declares is stopped above, as it arrives
  const out = new Uint8Array(n); let k = 0;
  for (const p of parts) { out.set(p, k); k += p.byteLength; }
  return out;
}

/** A folder every file is in, with nothing beside it: "my-site/" of "my-site/index.html", as a .zip of a folder has. */
function wrapper(paths) {
  if (!paths.length || paths.some(p => !p.includes('/'))) return '';
  const top = paths[0].split('/')[0];
  return paths.every(p => p.split('/')[0] === top) ? `${top}/` : '';
}

/**
 * The site in a .zip: which files are its pages and pictures, where its home
 * page is, and what was left out. Answers { ok: true, files: [{ path, bytes }],
 * bytes, left: [{ path, why }], hidden } or a refusal { ok: false, code,
 * status, error }. Reads nothing but `bytes`.
 */
export async function siteFromZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let entries;
  try { entries = readZip(b); } catch (e) { return refusal(e.code || 'bad_zip'); }
  const left = [];
  let hidden = 0;
  const kept = [], every = [];
  for (const e of entries) {
    if (e.dir) { const c = cleanPath(e.name.replace(/[\\/]+$/, '')); if (c.refuse) return refusal(c.refuse); continue; }
    const c = cleanPath(e.name);
    if (c.refuse) return refusal(c.refuse);
    every.push(c.path);
    if (c.skip === 'hidden') { hidden++; continue; }
    if (e.link) { left.push({ path: c.path, why: 'link' }); continue; }
    if (c.skip) { left.push({ path: c.path, why: c.skip }); continue; }
    if (e.usize > MOST_FILE_BYTES) { left.push({ path: c.path, why: 'large' }); continue; }
    kept.push({ path: c.path, e });
  }
  // A folder all the files are in is not part of their places: "my-site/index.html" is the home page.
  let cut = '';
  for (let i = 0; i < 3; i++) {
    const w = wrapper(kept.map(f => f.path.slice(cut.length)));
    if (!w || kept.some(f => f.path.slice(cut.length) === 'index.html')) break;
    cut += w;
  }
  const at = (p) => p.slice(cut.length);
  const files = kept.map(f => ({ path: at(f.path), e: f.e })).filter(f => f.path !== CONFIG_FILE);   // the site's settings file is Kiln's to write
  const inside = every.filter(p => p.startsWith(cut)).map(at);
  const built = inside.includes('package.json') || inside.some(p => p.startsWith('src/') || BUILD_MARKS.test(p));
  const home = files.find(f => f.path === 'index.html');
  if (!home) {
    if (built) {
      const out = BUILT_FOLDERS.find(d => files.some(f => f.path === `${d}/index.html`));
      return out ? refusal('built_inside', { folder: `${cut}${out}` }) : refusal('needs_build');
    }
    const deeper = files.filter(f => f.path.endsWith('/index.html')).sort((x, y) => x.path.split('/').length - y.path.split('/').length)[0];
    return deeper ? refusal('home_in_folder', { folder: `${cut}${deeper.path.slice(0, -'/index.html'.length)}` }) : refusal('no_home');
  }
  if (files.length > MOST_FILES) return refusal('too_many');
  const declared = files.reduce((n, f) => n + f.e.usize, 0);
  if (declared > MOST_BYTES) return refusal('too_big');
  const out = [];
  let total = 0;
  try {
    for (const f of files) {
      const got = await unpack(b, f.e);
      total += got.byteLength;   // never more than `declared`: each entry is exactly the size it declares
      out.push({ path: f.path, bytes: got });
    }
  } catch (e) { return refusal(e.code || 'bad_zip'); }
  const page = new TextDecoder().decode(out.find(f => f.path === 'index.html').bytes);
  if (SOURCE_SCRIPT.test(page)) return refusal('needs_build');
  return { ok: true, files: out, bytes: total, left: left.map(l => ({ path: l.path.startsWith(cut) ? at(l.path) : l.path, why: l.why })), hidden };
}

// ─── The request ──────────────────────────────────────────────────────────────

/** The request's body as bytes, read no further than `most`. { bytes } or { tooLarge: true }. */
export async function readBytes(request, most) {
  if (Number(request.headers.get('Content-Length') || 0) > most) return { tooLarge: true };
  if (!request.body) return { bytes: new Uint8Array(0) };
  const r = request.body.getReader();
  const parts = []; let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.byteLength;
    if (n > most) { try { await r.cancel(); } catch { /* closed */ } return { tooLarge: true }; }
    parts.push(value);
  }
  const out = new Uint8Array(n); let k = 0;
  for (const p of parts) { out.set(p, k); k += p.byteLength; }
  return { bytes: out };
}

/** Only one of two sends that arrive together goes on: each writes its own mark, and the one still there holds it. */
async function takeLock(env, key) {
  if (await env.KILN.get(key)) return false;
  const mine = crypto.randomUUID();
  await env.KILN.put(key, mine, { expirationTtl: LOCK_S });
  return (await env.KILN.get(key)) === mine;
}

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function must(res, what, status = null) {
  if (!(status ? res.status === status : res.ok)) throw new Error(`${what} answered ${res.status}`);
  return res.json();
}

/** Every file as a blob, then one tree of them and nothing else, one commit on top of the branch, and the branch moved to it. */
async function writeFiles(env, { site, branch, files, worker, sign, pkcs1 }) {
  const token = await keepToken(env, { sign, pkcs1 });
  const repo = site.repo;
  const ref = await gh(token, 'GET', `/repos/${repo}/git/ref/heads/${refPath(branch)}`);
  if (ref.status === 401) await forgetKeepToken(env);
  const head = (await must(ref, `GET /repos/${repo}/git/ref/heads/${branch}`))?.object?.sha;
  if (!head) throw new Error(`${repo} has no ${branch} branch`);
  const settings = new TextEncoder().encode(kilnConfigFile({ repo, branch, worker, siteName: site.name || '', preview: previewPattern(env, site) || '' }));
  const all = [...files, { path: CONFIG_FILE, bytes: settings }];
  const entries = new Array(all.length);
  let next = 0;
  const one = async () => {
    for (;;) {
      const i = next++;
      if (i >= all.length) return;
      const f = all[i];
      const made = await must(await gh(token, 'POST', `/repos/${repo}/git/blobs`, { content: base64(f.bytes), encoding: 'base64' }), `POST /repos/${repo}/git/blobs (${f.path})`, 201);
      entries[i] = { path: f.path, mode: '100644', type: 'blob', sha: made.sha };   // a file, always: never a link, never a program
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, all.length) }, one));
  const tree = await must(await gh(token, 'POST', `/repos/${repo}/git/trees`, { tree: entries }), `POST /repos/${repo}/git/trees`, 201);
  const commit = await must(await gh(token, 'POST', `/repos/${repo}/git/commits`, { message: FILES_MESSAGE, tree: tree.sha, parents: [head] }), `POST /repos/${repo}/git/commits`, 201);
  await must(await gh(token, 'PATCH', `/repos/${repo}/git/refs/heads/${refPath(branch)}`, { sha: commit.sha, force: false }), `PATCH /repos/${repo}/git/refs/heads/${branch}`);
  return commit.sha;
}

// ─── The two routes ───────────────────────────────────────────────────────────

/** The site an upload's key already started for this account, or null; undefined where the table is missing. */
async function keyedSite(env, accountId, key) {
  try {
    return await env.kiln_cloud.prepare('SELECT s.* FROM uploads u JOIN sites s ON s.id = u.site_id WHERE u.account_id = ? AND u.ukey = ? AND s.account_id = ? AND s.kept = 1')
      .bind(accountId, key, accountId).first() || null;
  } catch { return undefined; }
}

/**
 * POST /cloud/sites/files/start: the site, made empty. `register`, `forget`
 * and `note` are startKept's. Answers startKept's answer, with `again: true`
 * when this key had already started the site (nothing is made then).
 */
export async function filesStart(env, { accountId, name, key, plan = null, worker, by = '', sign, pkcs1 = null, register, forget = async () => {}, note = async () => {}, now = Date.now() } = {}) {
  if (!keepsReady(env)) return refusal('not_set_up');
  if (plan != null && plan !== '' && plan !== 'hosting' && plan !== 'managed') return refusal('not_hosted');
  if (typeof key !== 'string' || !KEY.test(key)) return refusal('bad_key');
  const had = await keyedSite(env, accountId, key);
  if (had === undefined) return refusal('not_set_up');
  if (had) return { ok: true, site: had, again: true };
  return startKept(env, {
    accountId, name, worker, by, sign, pkcs1, register, forget, note, now, empty: true,
    about: ["Its files: from a folder or a .zip on the person's computer"],
    onMade: ({ id, branch }) => env.kiln_cloud.prepare("INSERT INTO uploads (site_id, account_id, ukey, branch, state, tries, created_at, updated_at) VALUES (?, ?, ?, ?, 'waiting', 0, ?, ?)")
      .bind(id, accountId, key, branch || 'main', now, now).run(),
  });
}

/**
 * POST /cloud/sites/files?site=: the files. `site` is the account's own kept
 * site (or null), read by the caller; `hasAccess(site)` says whether it may be
 * changed. Answers { status, body }.
 */
export async function filesIn(env, { site, accountId, request, worker, sign, pkcs1 = null, hasAccess = () => true, note = async () => {}, now = Date.now() } = {}) {
  if (!keepsReady(env)) return answer(refusal('not_set_up'));
  if (!site) return answer(refusal('no_such_site'));
  let row;
  try { row = await env.kiln_cloud.prepare('SELECT * FROM uploads WHERE site_id = ? AND account_id = ?').bind(site.id, accountId).first(); }
  catch { return answer(refusal('not_set_up')); }
  if (!row) return answer(refusal('not_files'));
  if (site.plan !== 'managed') return answer(refusal('not_hosted'));
  if (!hasAccess(site)) return answer(refusal('plan_ended'));
  if (row.state === 'done') return answer(refusal('already_in'));
  if (Number(row.tries) >= MOST_TRIES) return answer(refusal('no_more_tries'));
  const lock = `fileslock:${site.id}`;
  if (!(await takeLock(env, lock))) return answer(refusal('busy'));
  try {
    const read = await readBytes(request, MOST_ZIP_BYTES);
    if (read.tooLarge) return answer(refusal('too_big'));
    const got = await siteFromZip(read.bytes);
    if (!got.ok) return answer(got);
    await env.kiln_cloud.prepare('UPDATE uploads SET tries = tries + 1, updated_at = ? WHERE site_id = ?').bind(now, site.id).run();
    let commit;
    try { commit = await writeFiles(env, { site, branch: row.branch || 'main', files: got.files, worker, sign, pkcs1 }); }
    catch (e) {
      const detail = String((e && e.message) || e).slice(0, 300);
      console.warn(JSON.stringify({ evt: 'files_not_saved', repo: site.repo, detail }));
      try { await note(`Kiln could not save the files of ${site.repo}`, [`Try: ${Number(row.tries) + 1} of ${MOST_TRIES}`, `What went wrong: ${detail}`, 'The site is as it was. Its owner was told to press Try again, which sends the files to the same site.']); } catch { /* logged above */ }
      return answer(refusal('not_saved'));
    }
    await env.kiln_cloud.prepare("UPDATE uploads SET state = 'done', files = ?, bytes = ?, commit_sha = ?, updated_at = ? WHERE site_id = ?")
      .bind(got.files.length, got.bytes, commit, now, site.id).run();
    return { status: 200, body: { ok: true, files: got.files.length, bytes: got.bytes, left: got.left.slice(0, 50), left_count: got.left.length, hidden: got.hidden } };
  } finally {
    try { await env.KILN.delete(lock); } catch { /* it runs out by itself */ }
  }
}
