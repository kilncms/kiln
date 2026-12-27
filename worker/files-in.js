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
 * What one send costs GitHub: the text files (pages, styles, scripts, data)
 * go inside the one request that makes the tree, up to INLINE_MOST in all;
 * every other file is one blob request, one at a time and at least
 * BLOB_GAP_MS apart, so a send stays under GitHub's limits for requests that
 * make content (about 80 a minute). Then one tree, one commit and one move of
 * the branch: 4 requests and the blobs. A site of 400 files of which 300 are
 * pictures is about 304 requests and four and a half minutes; 400 text files
 * are 4 requests.
 *
 * Memory: a Worker has 128 MB. At most one file is unpacked at a time, the
 * .zip is let go once the blobs are written, and a blob's request body is
 * built as bytes with the file's base64 written straight into it. The worst
 * allowed send (a .zip of 30 MB holding packed files of 10 MB) holds about
 * 50 MB at its peak, measured in Node 22.
 *
 * Nothing in this file ever deletes, renames or transfers a repository.
 */
import { gh, refPath, kilnConfigFile } from './prepare.js';
import { previewPattern, LIMITS, isHidden } from './hosting.js';
import { keepsReady, keepToken, forgetKeepToken, startKept } from './keeps.js';

const CONFIG_FILE = 'assets/kiln-config.js';
export const FILES_MESSAGE = 'The site, from its files';
export const MOST_FILES = 400;                       // as many as a new kept site starts with (keeps.js): each file is one request to GitHub
export const MOST_FILE_BYTES = Math.min(10 * 1024 * 1024, LIMITS.fileBytes);   // 10 MB: what one send can hold in a Worker's memory beside the .zip (hosting takes up to 25 MB)
export const MOST_BYTES = 30 * 1024 * 1024;          // all the files together, unpacked
export const MOST_ZIP_BYTES = MOST_BYTES + 2 * 1024 * 1024;   // the upload: the files, stored, and what a .zip adds to each
export const MOST_ENTRIES = 5000;                    // entries one .zip may list, the ones left out counted
export const MOST_TRIES = 5;                         // sends of one site's files that reached GitHub
export const INLINE_MOST = 4 * 1024 * 1024;          // text files written inside the one tree request, in all
const LOCK_S = 600;                                  // longer than the longest send: 400 pictures at one request every 0.9 s
const BLOB_GAP_MS = 900;                             // blob requests start at least this far apart: under 67 a minute
const MOST_WAIT_S = 60;                              // a wait GitHub asks for is waited once, up to this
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
  already_in: 'The files of this site are in already. Press Edit site on its row to change it.',
  no_more_tries: `Kiln has tried to take in the files of this site ${MOST_TRIES} times. Write to hello@kilncms.com and we will look at it with you.`,
  busy: 'Your files are still being saved from your last try, which can take up to ten minutes. Try again in a few minutes: the same site is used.',
  later: 'Kiln is saving a lot of files just now, and nothing was changed. Try again in an hour: the same site is used.',
  no_length: 'Your browser did not say how large these files are, so Kiln did not take them. Try again in another browser, or reload this page and try again.',
  not_saved: 'Kiln could not save your files just now, and nothing was changed. Press Try again: the same site is used.',
  too_big: `These files come to more than ${MB(MOST_BYTES)} MB, and a site here can have up to ${MB(MOST_BYTES)} MB in all. Leave out large videos or files the site does not use, then try again.`,
  too_many: `A site here can have up to ${MOST_FILES} files. Leave out the files the site does not use, then try again.`,
  bad_zip: 'That .zip could not be opened. Make the .zip again, or choose the folder instead, then try again.',
  locked: 'That .zip is locked with a password. Make it again without one, or choose the folder instead.',
  bad_path: "That .zip has a file whose place points outside its own folder, so Kiln did not open it. Make the .zip again from your site's folder, or choose the folder instead.",
  no_home: 'There is no index.html in these files, and that is the page a site opens with. Name your home page index.html, put it in the top folder, then try again.',
  same_name: 'Two of these files have the same name in the same folder, or a file has the same name as a folder. Rename one of them, then try again.',
  needs_build: 'These files have to be built into a website before anyone can open them, as a React or Vite project does. Download the finished site from the tool you made it with, or use Bring my site in with the address it is live at.',
};
const STATUS = { not_set_up: 409, not_hosted: 403, bad_key: 400, no_such_site: 404, not_files: 409, plan_ended: 403, already_in: 409, no_more_tries: 409, busy: 409, later: 503, no_length: 411,
  not_saved: 502, too_big: 413, too_many: 400, bad_zip: 400, locked: 400, bad_path: 400, same_name: 400, no_home: 400, needs_build: 400, home_in_folder: 400, built_inside: 400 };

/** One sentence for a refusal. `folder`: where the home page or the finished site is, for the two that name it. */
export function filesSentence(code, { folder = '', minutes = 0 } = {}) {
  if (code === 'later' && minutes > 0 && minutes < 60) return `Kiln is saving a lot of files just now, and nothing was changed. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}: the same site is used.`;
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
// Kinds of file written as text inside the tree request when they are UTF-8; others are blobs.
const TEXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'map', 'webmanifest', 'xml', 'txt', 'md', 'csv', 'svg']);
const BUILD_MARKS = /\.(tsx|jsx|vue|svelte)$/i;
const BUILT_FOLDERS = ['dist', 'build', 'out', '_site', 'docs'];
// A page that starts an app from its sources: a browser cannot run .ts, .tsx or .jsx. Only one tag's text is tested,
// with bounded repeats and no "=" inside a place, so the time grows with the page and never with its square.
const SOURCE_SRC = /\bsrc\s{0,40}=\s{0,40}["']?\.?\/?src\/[^"'\s>=]{1,500}\.(tsx|ts|jsx)["'\s>]/i;
const TAG_MOST = 2000;
export function startsFromSources(page) {
  const open = /<script\b/gi;
  for (let m = open.exec(page); m; m = open.exec(page)) {
    const end = page.indexOf('>', m.index);
    if (end < 0) return false;   // no tag is ever closed after this one
    if (SOURCE_SRC.test(page.slice(m.index, Math.min(end + 1, m.index + TAG_MOST)))) return true;
    open.lastIndex = end + 1;
  }
  return false;
}
// Lines of an uploaded _headers that would set or clear cookies for every site at the hosting's own addresses.
const COOKIE_LINE = /^[ \t]*(set-cookie|clear-site-data)[ \t]*:/i;
/** An uploaded _headers without the lines that set or clear cookies, and whether any went. */
export function headersWithoutCookies(text) {
  const lines = text.split(/(?<=\n)/);
  const kept = lines.filter(l => !COOKIE_LINE.test(l));
  return { text: kept.join(''), dropped: kept.length !== lines.length };
}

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
  if (isHidden(parts) || parts.some(s => QUIET.has(s))) return { skip: 'hidden', path: p };
  if (p.length > 300 || parts.length > 20 || parts.some(s => AWKWARD.test(s))) return { skip: 'name', path: p };
  // In the public folder /.well-known/ a file often has no ending (Apple Pay's proof of a domain, the apps that open a link).
  if (parts[0] === '.well-known' && !extensionOf(p)) return { path: p };
  if (!(TYPES.has(extensionOf(p)) || (parts.length === 1 && TOP_SETTINGS.has(p)))) return { skip: 'type', path: p };
  return { path: p };
}

// ─── The .zip ─────────────────────────────────────────────────────────────────

class ZipError extends Error { constructor(code) { super(code); this.code = code; } }

/**
 * The entries a .zip lists, read from its central directory: { name, method,
 * crc, csize, usize, at (where its bytes start), link, dir }. Refuses (ZipError)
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
  const names = new TextDecoder('utf-8', { fatal: true });
  let latin = null;   // made only for a name that is not UTF-8; byte for byte where the runtime has no such decoder
  const fromLatin = (raw) => {
    if (latin === null) { try { latin = new TextDecoder('latin1'); } catch { latin = false; } }
    if (latin) return latin.decode(raw);
    let t = ''; for (const x of raw) t += String.fromCharCode(x); return t;
  };
  const out = [];
  let o = start;
  for (let i = 0; i < count; i++) {
    if (u32(o) !== 0x02014b50) throw new ZipError('bad_zip');
    const madeBy = u16(o + 4), flags = u16(o + 8), method = u16(o + 10), crc = u32(o + 16), csize = u32(o + 20), usize = u32(o + 24);
    const nlen = u16(o + 28), xlen = u16(o + 30), clen = u16(o + 32), attrs = u32(o + 38), local = u32(o + 42);
    if (o + 46 + nlen > b.length) throw new ZipError('bad_zip');
    const raw = b.subarray(o + 46, o + 46 + nlen);
    let name;
    try { name = names.decode(raw); } catch { name = (flags & 0x800) ? null : fromLatin(raw); }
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
    out.push({ name, method, crc, csize, usize, at, link });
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

// The CRC-32 a .zip keeps for each file: a damaged .zip whose bytes were cut or changed is refused.
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }

/** A name as the .zip spells it, with "\" as "/" and a leading "./" taken off: only to find the folder around the site. */
const spelled = (raw) => { let p = String(raw).replace(/\\/g, '/'); while (p.startsWith('./')) p = p.slice(2); return p; };

/**
 * A folder every file is in, with nothing beside it: "my-site/" of
 * "my-site/index.html", as a .zip of a folder or a chosen folder has. What a
 * computer adds beside it (__MACOSX, .DS_Store, a hidden folder) does not
 * count. Its own name may hold any character: it is not part of any place.
 */
function wrapper(names) {
  const seen = names.filter(n => !(QUIET.has(n.split('/')[0]) || (!n.includes('/') && n.startsWith('.'))));
  for (const list of [seen, seen.filter(n => !n.startsWith('.'))]) {
    if (!list.length || list.some(n => !n.includes('/'))) continue;
    const top = list[0].split('/')[0];
    if (list.every(n => n.split('/')[0] === top)) return `${top}/`;
  }
  return '';
}

/**
 * The site in a .zip: which files are its pages and pictures, where its home
 * page is, and what was left out. Answers { ok: true, files: [{ path, size,
 * text? }], bytes, left: [{ path, why }], hidden, zip } or a refusal { ok:
 * false, code, status, error }. Reads nothing but `bytes`.
 *
 * Every file is unpacked once here, one at a time, to check its size and its
 * CRC-32, and let go again: only the text files that go inside the tree
 * request (`text`, up to INLINE_MOST in all) are kept. bytesOf() unpacks a
 * file again when it is written.
 */
export async function siteFromZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let entries;
  try { entries = readZip(b); } catch (e) { return refusal(e.code || 'bad_zip'); }
  // A place outside the folder is refused whatever folder is around it, so every whole name is checked first.
  const names = [];
  for (const e of entries) {
    const whole = e.dir ? e.name.replace(/[\\/]+$/, '') : e.name;
    if (e.dir && (whole === '' || whole === '.')) continue;   // a "./" folder entry, as some tools write: nothing
    const c = cleanPath(whole);
    if (c.refuse) return refusal(c.refuse);
    if (!e.dir) names.push(spelled(e.name));
  }
  // A folder all the files are in is not part of their places: "my-site/index.html" is the home page, and
  // "my-site/_redirects" is the site's own _redirects. It is found before any name is judged.
  let cut = '';
  for (let i = 0; i < 3; i++) {
    const inside = names.filter(n => n.startsWith(cut)).map(n => n.slice(cut.length));
    if (inside.includes('index.html')) break;
    const w = wrapper(inside);
    if (!w) break;
    cut += w;
  }
  const left = [];
  let hidden = 0;
  const kept = [], every = [];
  for (const e of entries) {
    if (e.dir) continue;
    const n = spelled(e.name);
    if (!n.startsWith(cut)) { hidden++; continue; }   // beside the folder around the site: what a computer adds
    const c = cleanPath(n.slice(cut.length));
    if (c.refuse) return refusal(c.refuse);
    every.push(c.path);
    if (c.skip === 'hidden') { hidden++; continue; }
    if (e.link) { left.push({ path: c.path, why: 'link' }); continue; }
    if (c.skip) { left.push({ path: c.path, why: c.skip }); continue; }
    if (e.usize > MOST_FILE_BYTES) { left.push({ path: c.path, why: 'large' }); continue; }
    kept.push({ path: c.path, e });
  }
  const files = kept.filter(f => f.path !== CONFIG_FILE);   // the site's settings file is Kiln's to write
  const built = every.includes('package.json') || every.some(p => p.startsWith('src/') || BUILD_MARKS.test(p));
  const home = files.find(f => f.path === 'index.html');
  if (!home) {
    if (built) {
      const out = BUILT_FOLDERS.find(d => files.some(f => f.path === `${d}/index.html`));
      return out ? refusal('built_inside', { folder: `${cut}${out}` }) : refusal('needs_build');
    }
    const deeper = files.filter(f => f.path.endsWith('/index.html')).sort((x, y) => x.path.split('/').length - y.path.split('/').length)[0];
    return deeper ? refusal('home_in_folder', { folder: `${cut}${deeper.path.slice(0, -'/index.html'.length)}` }) : refusal('no_home');
  }
  // One place, one file: two files at the same place (index.html twice, or x\y.html beside x/y.html), or a file
  // whose name is also a folder of another file, cannot both be written.
  const places = new Set([CONFIG_FILE]);
  for (const f of files) { if (places.has(f.path)) return refusal('same_name'); places.add(f.path); }
  for (const p of places) { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) if (places.has(parts.slice(0, i).join('/'))) return refusal('same_name'); }
  if (files.length > MOST_FILES) return refusal('too_many');
  const declared = files.reduce((n, f) => n + f.e.usize, 0);
  if (declared > MOST_BYTES) return refusal('too_big');
  const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), loose = new TextDecoder();
  const out = [];
  let total = 0, inline = 0;
  try {
    for (const f of files) {
      const got = await unpack(b, f.e);
      if (crc32(got) !== f.e.crc) throw new ZipError('bad_zip');
      total += got.byteLength;   // never more than `declared`: each entry is exactly the size it declares
      // Every home page, at the top or in a folder, is read for a page that starts an app from its sources.
      if (f.path.split('/').pop() === 'index.html' && startsFromSources(loose.decode(got))) return refusal('needs_build');
      const one = { path: f.path, size: got.byteLength, e: f.e };
      if (f.path === '_headers') {
        // Every customer's site shares the hosting's own address for cookies: a _headers line may not set or clear them.
        const h = headersWithoutCookies(loose.decode(got));
        if (h.dropped) { left.push({ path: '_headers', why: 'cookies' }); one.text = h.text; out.push(one); continue; }
      }
      if ((TEXT.has(extensionOf(f.path)) || TOP_SETTINGS.has(f.path)) && inline + got.byteLength <= INLINE_MOST) {
        try { const t = strict.decode(got); if (!t.includes('\u0000')) { one.text = t; inline += got.byteLength; } } catch { /* not UTF-8: it goes as a blob */ }
      }
      out.push(one);
    }
  } catch (e) { return refusal(e.code || 'bad_zip'); }
  return { ok: true, files: out, bytes: total, left, hidden, zip: b };
}

/** A file of siteFromZip's answer, as bytes: its text, or unpacked again from the .zip. */
export async function bytesOf(site, f) {
  if (f.text != null) return new TextEncoder().encode(f.text);
  if (!site.zip) throw new Error('the .zip was let go');
  return unpack(site.zip, f.e);
}

// ─── The request ──────────────────────────────────────────────────────────────

/**
 * The request's body as bytes, read no further than `most`. { bytes } or {
 * tooLarge: true }. With a stated length, the bytes go straight into one
 * buffer of that size, so the .zip is never held twice.
 */
export async function readBytes(request, most) {
  const said = Number(request.headers.get('Content-Length') || 0);
  if (said > most) return { tooLarge: true };
  if (!request.body) return { bytes: new Uint8Array(0) };
  const r = request.body.getReader();
  const room = said > 0 ? new Uint8Array(said) : null;
  const parts = []; let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    if (n + value.byteLength > (room ? said : most)) { try { await r.cancel(); } catch { /* closed */ } return { tooLarge: true }; }
    if (room) room.set(value, n); else parts.push(value);
    n += value.byteLength;
  }
  if (room) return { bytes: n === said ? room : room.subarray(0, n) };
  const out = new Uint8Array(n); let k = 0;
  for (const p of parts) { out.set(p, k); k += p.byteLength; }
  return { bytes: out };
}

const GITHUB_WAIT = 'filesgithub:until';   // KV: until when GitHub asked every send to wait (ms)
const later = (until) => refusal('later', { minutes: Math.max(1, Math.ceil((until - Date.now()) / 60000)) });

/** Only one of two sends that arrive together goes on: each writes its own mark, and the one still there holds it. */
async function takeLock(env, key) {
  if (await env.KILN.get(key)) return false;
  const mine = crypto.randomUUID();
  await env.KILN.put(key, mine, { expirationTtl: LOCK_S });
  return (await env.KILN.get(key)) === mine;
}

const B64 = new TextEncoder().encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
/**
 * A blob request's JSON body, as bytes, with the file's base64 written
 * straight into it: no text copy of the file and no second JSON copy is made,
 * so a file of 10 MB is one body of 13.4 MB.
 */
export function blobBody(bytes) {
  const head = new TextEncoder().encode('{"encoding":"base64","content":"'), tail = new TextEncoder().encode('"}');
  const n = bytes.length;
  const out = new Uint8Array(head.length + 4 * Math.ceil(n / 3) + tail.length);
  out.set(head, 0);
  let o = head.length, i = 0;
  for (; i + 2 < n; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out[o++] = B64[v >> 18]; out[o++] = B64[(v >> 12) & 63]; out[o++] = B64[(v >> 6) & 63]; out[o++] = B64[v & 63];
  }
  if (i < n) {
    const two = i + 1 < n;
    const v = (bytes[i] << 16) | ((two ? bytes[i + 1] : 0) << 8);
    out[o++] = B64[v >> 18]; out[o++] = B64[(v >> 12) & 63]; out[o++] = two ? B64[(v >> 6) & 63] : 61; out[o++] = 61;
  }
  out.set(tail, o);
  return out;
}

/** Its JSON when GitHub answered as `status` (or any success). The error names the step and GitHub's answer, never a file. */
async function must(res, what, status = null) {
  if (!(status ? res.status === status : res.ok)) throw new Error(`${what}: GitHub answered ${res.status}`);
  return res.json();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
/** GitHub asked for a wait longer than one send may wait: `until` is when it may be asked again (ms). */
class SlowDown extends Error { constructor(until) { super('GitHub asked for a longer wait'); this.until = until; } }
/** The seconds GitHub asks to wait in a 403 or 429 answer, or null when it asks for none. */
export function waitAsked(res) {
  if (res.status !== 403 && res.status !== 429) return null;
  const after = res.headers.get('retry-after');
  const reset = Number(res.headers.get('x-ratelimit-reset'));
  const s = after != null && after !== '' && Number.isFinite(Number(after)) ? Number(after)
    : res.headers.get('x-ratelimit-remaining') === '0' && reset ? reset - Math.floor(Date.now() / 1000) : null;
  return s == null || s < 0 ? null : s;
}
const letGo = async (res) => { try { await res.body?.cancel(); } catch { /* read already */ } };
/**
 * A request to GitHub that waits once when GitHub says to: a 403 or 429 with
 * `retry-after`, or with no requests left until `x-ratelimit-reset`, up to
 * MOST_WAIT_S. A longer wait, or one asked for again after the wait, throws
 * SlowDown; any other answer is answered as it came.
 */
async function patient(send, wait = sleep) {
  const res = await send();
  const s = waitAsked(res);
  if (s == null) return res;
  await letGo(res);   // the first answer's connection is let go before the next request
  if (s > MOST_WAIT_S) throw new SlowDown(Date.now() + s * 1000);
  await wait(s * 1000 + 250);
  const again = await send();
  const s2 = waitAsked(again);
  if (s2 == null) return again;
  await letGo(again);
  throw new SlowDown(Date.now() + Math.max(s2, MOST_WAIT_S) * 1000);
}

/** A file's git blob id, as GitHub names it: the SHA-1 of "blob <size>\0" and its bytes. */
export async function blobId(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head, 0); all.set(bytes, head.length);
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return [...sum].map(x => x.toString(16).padStart(2, '0')).join('');
}

/**
 * The files of `site` (siteFromZip's answer) as one commit on top of the
 * branch, and the branch moved to it. Text files go inside the one tree
 * request; every other file is a blob, one at a time, BLOB_GAP_MS apart.
 */
async function writeFiles(env, { site, branch, got, worker, sign, pkcs1, again = false, wait = sleep }) {
  const token = await keepToken(env, { sign, pkcs1 });
  const repo = site.repo;
  const call = (method, path, body) => patient(() => gh(token, method, path, body), wait);
  const ref = await call('GET', `/repos/${repo}/git/ref/heads/${refPath(branch)}`);
  if (ref.status === 401) await forgetKeepToken(env);
  const head = (await must(ref, 'Reading the branch'))?.object?.sha;
  if (!head) throw new Error(`${repo} has no ${branch} branch`);
  const shas = new Map();
  let slot = 0;
  for (const f of got.files.filter(x => x.text == null)) {
    const bytes = await bytesOf(got, f);
    // A send tried again first asks whether GitHub has the file already: a read makes no content, and counts
    // nothing against GitHub's limit for requests that do.
    if (again) {
      const id = await blobId(bytes);
      const had = await call('GET', `/repos/${repo}/git/blobs/${id}`);
      await letGo(had);
      if (had.ok) { shas.set(f.path, id); continue; }
    }
    const at = Math.max(Date.now(), slot);
    slot = at + BLOB_GAP_MS;
    if (at > Date.now()) await wait(at - Date.now());
    const made = await must(await call('POST', `/repos/${repo}/git/blobs`, blobBody(bytes)), 'Writing a file', 201);
    shas.set(f.path, made.sha);
  }
  got.zip = null;   // every file is at GitHub or in its text now: the .zip can go
  // A file, always: never a link, never a program.
  const tree = got.files.map(f => (f.text != null ? { path: f.path, mode: '100644', type: 'blob', content: f.text } : { path: f.path, mode: '100644', type: 'blob', sha: shas.get(f.path) }));
  tree.push({ path: CONFIG_FILE, mode: '100644', type: 'blob', content: kilnConfigFile({ repo, branch, worker, siteName: site.name || '', preview: previewPattern(env, site) || '' }) });
  const made = await must(await call('POST', `/repos/${repo}/git/trees`, { tree }), 'Writing the tree', 201);
  const commit = await must(await call('POST', `/repos/${repo}/git/commits`, { message: FILES_MESSAGE, tree: made.sha, parents: [head] }), 'Writing the commit', 201);
  await must(await call('PATCH', `/repos/${repo}/git/refs/heads/${refPath(branch)}`, { sha: commit.sha, force: false }), 'Moving the branch');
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
export async function filesStart(env, { accountId, from = '', name, key, plan = null, worker, by = '', sign, pkcs1 = null, register, forget = async () => {}, note = async () => {}, now = Date.now() } = {}) {
  if (!keepsReady(env)) return refusal('not_set_up');
  if (plan != null && plan !== '' && plan !== 'hosting' && plan !== 'managed') return refusal('not_hosted');
  if (typeof key !== 'string' || !KEY.test(key)) return refusal('bad_key');
  const had = await keyedSite(env, accountId, key);
  if (had === undefined) return refusal('not_set_up');
  if (had) return { ok: true, site: had, again: true };
  // A key whose site was removed is free again: its old row goes first, so the new site can take the key.
  try { await env.kiln_cloud.prepare('DELETE FROM uploads WHERE account_id = ? AND ukey = ? AND NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = uploads.site_id AND s.account_id = uploads.account_id AND s.kept = 1)').bind(accountId, key).run(); }
  catch { return refusal('not_set_up'); }
  return startKept(env, {
    accountId, from, name, worker, by, sign, pkcs1, register, forget, note, now, empty: true,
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
  // Files that are in already are said so first, so a send whose answer was lost goes on to the card or the hosting.
  if (row.state === 'done') return answer(refusal('already_in'));
  // The first fill of a site started from files goes in whatever its free days: the files are only kept, and
  // putting the site up still needs a card (the hosting route asks for one).
  if (!hasAccess(site) && row.state !== 'waiting') return answer(refusal('plan_ended'));
  if (Number(row.tries) >= MOST_TRIES) return answer(refusal('no_more_tries'));
  // Nothing is read before the lock: a send with no stated length, or too large by it, is refused as it is.
  const said = request.headers.get('Content-Length');
  if (said == null || said === '' || !/^\d+$/.test(said.trim())) return answer(refusal('no_length'));
  if (Number(said) > MOST_ZIP_BYTES) return answer(refusal('too_big'));
  // GitHub asked the whole service to wait: every send waits until then, without reading its body.
  const until = Number(await env.KILN.get(GITHUB_WAIT)) || 0;
  if (until > Date.now()) return answer(later(until));
  // One send of a site at a time, taken before the body is read, so concurrent sends never hold several uploads in
  // memory. The lock outlasts the longest upload and send; the row is read again under it.
  const lock = `fileslock:${site.id}`;
  if (!(await takeLock(env, lock))) return answer(refusal('busy'));
  try {
    const read = await readBytes(request, MOST_ZIP_BYTES);
    if (read.tooLarge) return answer(refusal('too_big'));
    const got = await siteFromZip(read.bytes);
    read.bytes = null;   // `got.zip` holds it until the blobs are written
    if (!got.ok) return answer(got);
    row = await env.kiln_cloud.prepare('SELECT * FROM uploads WHERE site_id = ? AND account_id = ?').bind(site.id, accountId).first();
    if (!row) return answer(refusal('not_files'));
    if (row.state === 'done') return answer(refusal('already_in'));
    if (Number(row.tries) >= MOST_TRIES) return answer(refusal('no_more_tries'));
    // The try is counted once the body is in and checked: a refused body counts none.
    await env.kiln_cloud.prepare('UPDATE uploads SET tries = tries + 1, updated_at = ? WHERE site_id = ?').bind(now, site.id).run();
    let commit;
    try { commit = await writeFiles(env, { site, branch: row.branch || 'main', got, worker, sign, pkcs1, again: Number(row.tries) > 0 }); }
    catch (e) {
      if (e instanceof SlowDown) {
        // GitHub asked for a longer wait: no try is spent, and the whole service waits (KV keeps a mark a minute at least).
        await env.kiln_cloud.prepare('UPDATE uploads SET tries = MAX(tries - 1, 0), updated_at = ? WHERE site_id = ?').bind(now, site.id).run();
        try { await env.KILN.put(GITHUB_WAIT, String(e.until), { expirationTtl: Math.max(60, Math.ceil((e.until - Date.now()) / 1000)) }); } catch { /* the next send asks GitHub again */ }
        console.warn(JSON.stringify({ evt: 'files_github_wait', repo: site.repo, until: e.until }));
        return answer(later(e.until));
      }
      const tries = Number(row.tries) + 1;
      const detail = String((e && e.message) || e).slice(0, 300);
      console.warn(JSON.stringify({ evt: 'files_not_saved', repo: site.repo, tries, detail }));
      // The operator hears once for a site, when its last try fails and its owner is told to write in. The mail
      // names the step and GitHub's answer, never a file from the .zip.
      if (tries >= MOST_TRIES) { try { await note(`Kiln could not save the files of ${site.repo}`, [`Try ${tries} of ${MOST_TRIES}, the last: its owner is told to write to hello@kilncms.com.`, `What went wrong: ${detail}`, 'The site is as it was, with no files.']); } catch { /* logged above */ } }
      return answer(refusal('not_saved'));
    }
    await env.kiln_cloud.prepare("UPDATE uploads SET state = 'done', files = ?, bytes = ?, commit_sha = ?, updated_at = ? WHERE site_id = ?")
      .bind(got.files.length, got.bytes, commit, now, site.id).run();
    return { status: 200, body: { ok: true, files: got.files.length, bytes: got.bytes, left: got.left.slice(0, 50), left_count: got.left.length, hidden: got.hidden } };
  } finally {
    try { await env.KILN.delete(lock); } catch { /* it runs out by itself */ }
  }
}

// ─── With the site ────────────────────────────────────────────────────────────

/** The site's upload row goes with the site: both removes call this, and so does a start that is undone. A database without 0040 has none. */
export async function forgetUpload(env, siteId) {
  try { await env.kiln_cloud.prepare('DELETE FROM uploads WHERE site_id = ?').bind(String(siteId)).run(); } catch { /* no table: nothing to forget */ }
}

/** The upload row of a site, or null (also where the table is missing). */
export async function uploadOf(env, siteId) {
  try { return await env.kiln_cloud.prepare('SELECT * FROM uploads WHERE site_id = ?').bind(String(siteId)).first() || null; } catch { return null; }
}

/**
 * The operator's one note when a site made from uploaded files first goes up.
 * Anyone can sign up and send any page, so the note names its address and
 * account, for an obvious phishing page to be taken down (runbook, Hosting).
 * It carries the site's repository, address and account, nothing from the .zip.
 */
export function uploadedHostingNote({ repo, url, files, by, accountId }) {
  return {
    subject: `Kiln hosts ${repo}, made from uploaded files`,
    lines: [`By: ${by}`, `Account: ${accountId}`, `Address: ${url}`, `Files: ${files}`,
      "Its files came from the person's computer. Open the address once: if it is a phishing or harmful page, take it down as the runbook's Hosting section says."],
  };
}
