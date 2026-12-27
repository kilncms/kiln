/**
 * Hosting a site's files on Kiln's Cloudflare (the Kiln Cloud + hosting plan).
 *
 * A hosted site is one Cloudflare Worker that holds nothing but the site's
 * files ("static assets"), in a Cloudflare account that holds only customers'
 * sites. This module copies a repository's files there:
 *
 *   1. list the repository's files at the head of its default branch;
 *   2. hand Cloudflare the list (path, fingerprint, size). It answers with the
 *      fingerprints it does not have yet;
 *   3. fetch only those files from GitHub and send them on;
 *   4. deploy: the Worker now serves exactly that list.
 *
 * So the first copy sends everything, and a later one sends only what an edit
 * changed, which is why a published change is live in seconds.
 *
 * A file's fingerprint is made from the id git already has for its bytes (and
 * its extension, because Cloudflare keeps the content type with the bytes), so
 * nothing has to be downloaded to know whether Cloudflare has it. The site's
 * own `_headers` and `_redirects` files are not served as files: their text is
 * handed over as settings, which is how Cloudflare applies them. All of this
 * was tried against the real service before it was written (2026-11-12).
 *
 * Nothing here knows about accounts, plans or the dashboard: cloud.js decides
 * who may host what. The names it reads from the environment:
 *
 *   HOSTING_ACCOUNT_ID   the Cloudflare account that holds customers' sites
 *   HOSTING_API_TOKEN    a token for that account alone (a secret)
 *   HOSTING_SUBDOMAIN    that account's workers.dev name ("kiln-sites")
 *   HOSTING_PREFIX       put before every site's name (staging: "stg-")
 *   HOSTING_MEMBER_KEY   switches the members area on for hosted sites (a
 *                        secret): each site's own secret is made from it
 *   HOSTING_SERVICE_URL  this service's own address, which a hosted site's
 *                        members gate asks about its members
 *
 * A site with files under members/ is uploaded with one small program beside
 * its files, the members gate (members-gate-entry.js), and Cloudflare runs it
 * only for the addresses in GATE_PATHS. Every other site, and every other
 * page, is plain files as before. See "The members area" below.
 */

import { gh, refPath, prepareSentence, readAstroSettings } from './prepare.js';
import { detectGenerators } from '../src/adapters/detect.js';
import { appKind, APP_INSTALL, withoutCatchAll } from './app-build.js';
import { membersArea, SIGN_IN_FILE, FIRST_PAGE, CLOSED_FILE } from '../src/members-area.js';
import { dayWords } from './mail.js';
import { MEMBERS_GATE_MODULE } from './members-gate.js';
import { notFoundPage, NOT_FOUND_FILE, HOME_BYTES } from './not-found.js';
import { redirectsThatFit, headersThatFit, refusedLines, withoutLines, WHY } from './settings-files.js';

const CF = 'https://api.cloudflare.com/client/v4';
const COMPATIBILITY_DATE = '2026-06-01';

export const LIMITS = {
  files: 20000,                    // files in one site
  fileBytes: 25 * 1024 * 1024,     // Cloudflare refuses a larger file
  newFiles: 5000,                  // files sent in one copy; more than this is not a small business site
  settingsBytes: 100 * 1024,       // a _headers or _redirects file larger than this is not read
  readFiles: 6,                    // files of one group read from GitHub at the same moment (a Worker waits on six connections at a time)
  readBytes: 20 * 1024 * 1024,     // and no more of them than this at the same moment, by the sizes the repository lists; a larger file is read alone
};

export class HostingError extends Error {
  /** `status` and `said` are of an answer of Cloudflare's: its HTTP status, and all it said (`detail` is cut for the log). */
  constructor(code, detail = '', { status = 0, said = detail } = {}) { super(code); this.code = code; this.detail = String(detail).slice(0, 300); this.status = status; this.said = String(said); }
}

/** True when this service is set up to host sites at all. */
export function hostingOn(env) {
  return !!(env && env.HOSTING_ACCOUNT_ID && env.HOSTING_API_TOKEN && env.HOSTING_SUBDOMAIN);
}

/**
 * The name of a site's Worker, which is also the first part of its temporary
 * address: the repository's name made safe, and the start of the site's id so
 * that two repositories of the same name never share one. Lowercase letters,
 * digits and dashes, 63 at most, as a web address allows. It never begins
 * with "pv-", which is how every preview's name begins (previewName below):
 * a repository named that way gets "s-" in front, so no site can be given the
 * name of another site's preview.
 */
const idStart = (id) => String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || '0';

// What stands before every name this service gives a Worker (staging: "stg-"), so the test service's sites and previews can be told from the live ones in the one hosting account.
const namePrefix = (env) => String((env && env.HOSTING_PREFIX) || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 8);

export function siteName(env, { repo, id }) {
  const said = String(repo || '').split('/').pop().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'site';
  const words = /^pv(-|$)/.test(said) ? `s-${said}` : said;
  const tail = idStart(id);
  const prefix = namePrefix(env);
  // A site whose files Kiln keeps already carries those eight characters at the end of its repository's name
  // (keeps.js), so they are not said twice in its address.
  return `${prefix}${words.endsWith(`-${tail}`) ? words : `${words}-${tail}`}`.replace(/^-+/, '').slice(0, 63);
}

export const siteAddress = (env, name) => `https://${name}.${env.HOSTING_SUBDOMAIN}.workers.dev`;

// ── Previews ───────────────────────────────────────────────────────────────
//
// A suggestion is written to a branch named kiln/suggest-<name>, and a shared
// draft to the branch kiln-drafts. Each such branch of a hosted site is put up
// as a second Worker of its own, so the link the editor shows leads somewhere.
// A preview never carries the pages under members/, tells search engines to
// leave it out, and is never attached to the site's own domain.

/** True for a branch the editor writes a suggestion or a shared draft to. */
export const isPreviewBranch = (branch) => typeof branch === 'string' && (branch === 'kiln-drafts' || branch.startsWith('kiln/suggest-'));

/**
 * The part of a preview's address that stands for its branch. The same rule,
 * step for step, as `previewUrl` in src/editor/suggest.js, which makes the link
 * the editor shows: the two must agree or the link leads nowhere.
 */
export function previewAlias(branch) {
  return String(branch).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
    .replace(/-+$/, '');
}

/** The name of the Worker a branch's preview is served from, or null for a branch with no usable name. */
export function previewName(env, site, branch) {
  const alias = previewAlias(branch);
  return alias ? `${namePrefix(env)}pv-${idStart(site?.id)}-${alias}` : null;
}

/**
 * The pattern a hosted site's settings file needs for its preview links
 * (`preview:` in the site's settings), with `{branch}` where the editor puts
 * the branch. Null when this service hosts nothing.
 */
export function previewPattern(env, site) {
  return hostingOn(env) && site?.id ? siteAddress(env, `${namePrefix(env)}pv-${idStart(site.id)}-{branch}`) : null;
}

/** What every preview's `_headers` ends with: no search engine lists any of its pages. */
export const PREVIEW_HEADERS = '/*\n  X-Robots-Tag: noindex\n';

const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json', xml: 'application/xml', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  pdf: 'application/pdf', zip: 'application/zip', wasm: 'application/wasm',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  // what a page links to for a visitor to keep or open: a calendar opens in the calendar only when it says it is one
  ics: 'text/calendar; charset=utf-8', vcf: 'text/vcard; charset=utf-8', rtf: 'application/rtf', epub: 'application/epub+zip',
  doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation',
};
const extensionOf = (path) => { const name = String(path).split('/').pop(); const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''; };
/** What a file is sent as. Those in /.well-known/ often have no ending: text, or for Apple's list of apps JSON. */
export const contentType = (path) => TYPES[extensionOf(path)]
  || (!/^\/?\.well-known\//.test(path) ? 'application/octet-stream' : /\/apple-app-site-association$/.test(path) ? 'application/json' : 'text/plain; charset=utf-8');

// Not part of the website: anything hidden, packages, and the folder Cloudflare
// Pages reads its functions from (they are programs, not pages, and a hosted
// site runs none).
const PROGRAM = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'json', 'wasm', 'toml', 'sql', 'map', 'md']);
/** A program in the top folder functions/. A page, a picture or a style there is the site's own: a hall's "Functions" page, say. */
const isFunction = (parts) => parts[0] === 'functions' && parts.length > 1 && (PROGRAM.has(extensionOf(parts.join('/'))) || !extensionOf(parts.join('/')));
/** Hidden files are not the website, apart from the public folder /.well-known/: who may use a domain with Apple Pay, which app opens a link, whom to tell of a fault. */
export const isHidden = (parts) => parts.some((p, i) => p.startsWith('.') && !(i === 0 && p === '.well-known' && parts.length > 1));
const SETTINGS = new Set(['_headers', '_redirects', '_routes.json']);

/**
 * Which of a repository's files are the website, from GitHub's own listing
 * (`entries`: { path, type, sha, size, mode }). The whole repository is the
 * site, as it is on a host that publishes a repository as it stands. Left out:
 * hidden files and folders (not /.well-known/), node_modules, the programs in
 * functions/, and the three settings files. A file Cloudflare would refuse, for its size or its name, is left out
 * and named: it refuses the whole list for one of them.
 */
export function publishedFiles(entries) {
  const files = [], skipped = [];
  let headers = null, redirects = null;
  for (const e of entries || []) {
    if (e.type !== 'blob') continue;
    const parts = String(e.path).split('/');
    if (isHidden(parts) || parts.includes('node_modules') || isFunction(parts)) continue;
    if (parts.length === 1 && SETTINGS.has(parts[0])) {
      if (parts[0] === '_headers') headers = e;
      if (parts[0] === '_redirects') redirects = e;
      continue;
    }
    if (Number(e.size) > LIMITS.fileBytes) { skipped.push({ path: e.path, why: 'large' }); continue; }
    if (!nameTaken(e.path)) { skipped.push({ path: e.path, why: 'name' }); continue; }
    files.push({ path: `/${e.path}`, sha: e.sha, size: Number(e.size) || 0 });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files, headers, redirects, skipped };
}

/**
 * True for a file name Cloudflare takes. It refuses a list (10304, "Manifest path must be URI encoded") with a name in it
 * that does not decode as an address: one with a % that two hex digits do not follow ("100% true.pdf"), or whose codes
 * are no letters. Sent with the % written as %25, the list is taken and the file then answers 404 at its own address,
 * because the file server decodes an address once and looks for the name as it was listed (both tried on the real service
 * on 2026-12-21). So such a file cannot be put up under its name. Every other name is served: Cloudflare's file server
 * (workers-sdk, run by wrangler 4.160) was asked for names with ? # \ and control characters in them, with spaces at
 * either end, with whole %-codes, and of 250 letters.
 */
const nameTaken = (path) => { try { decodeURIComponent(path); encodeURIComponent(path); return true; } catch { return false; } };

/** A name nobody could have anything against, for when Cloudflare refuses a list and does not say for which name. */
const plainName = (path) => path.length <= 1000 && path.split('/').every(part => part.length <= 255 && part === part.trim() && /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]*$/u.test(part) && !/[%\\]/.test(part));

/** Cloudflare refused what it was sent, and would refuse it again: not a fault of its own, nor a busy moment. */
const refusedFor = (e) => e instanceof HostingError && e.status >= 400 && e.status < 500 && ![401, 403, 404, 408, 409, 425, 429].includes(e.status);
/** That refusal under the code its sentence is said by (hostingSentence); every other error as it is. */
const lasting = (e, code) => (refusedFor(e) ? new HostingError(code, e.detail, e) : e);

const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

/** A file's fingerprint: 32 hex characters from git's id for its bytes, and its extension. */
export async function fingerprint(sha, path) {
  const data = new TextEncoder().encode(`git:${sha}.${extensionOf(path)}`);
  return hex(await crypto.subtle.digest('SHA-256', data)).slice(0, 32);
}

/** A file of ours that goes up beside the site's own: its text stands in for git's id, so the same text is sent once. */
async function ourFile(path, text) {
  const bytes = new TextEncoder().encode(text);
  return { path, sha: `ours:${hex(await crypto.subtle.digest('SHA-256', bytes))}`, size: bytes.byteLength, bytes };
}

/** The list Cloudflare is handed ({ '/path': { hash, size } }), and which file each fingerprint is. */
export async function buildManifest(files) {
  const manifest = {}, byHash = new Map();
  for (const f of files) {
    const hash = await fingerprint(f.sha, f.path);
    manifest[f.path] = { hash, size: f.size };
    if (!byHash.has(hash)) byHash.set(hash, f);
  }
  return { manifest, byHash };
}

// ─── Cloudflare, with the token for the hosting account ───────────────────────

async function cloudflare(env, method, path, { json, form, bearer } = {}) {
  const headers = { Authorization: `Bearer ${bearer || env.HOSTING_API_TOKEN}` };
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  let res;
  try { res = await fetch(`${CF}/accounts/${env.HOSTING_ACCOUNT_ID}${path}`, { method, headers, body }); }
  catch (e) { throw new HostingError('cloudflare', `${method} ${path}: ${e?.message || e}`); }
  let data = null;
  try { data = await res.json(); } catch { /* an answer that is not JSON is a failure below */ }
  if (!res.ok || !data || data.success === false) {
    const why = (data?.errors || []).map(e => `${e.code || ''} ${e.message || ''}`.trim()).join('; ') || `status ${res.status}`;
    throw new HostingError(res.status === 404 ? 'cloudflare_missing' : 'cloudflare', `${method} ${path}: ${why}`, { status: res.status });
  }
  return { status: res.status, result: data.result };
}

/** Does GitHub's answer say that we may not read the repository? A 403 for too many requests in the hour does not: it passes by itself. */
export async function noAccess(res) {
  if (res.status !== 403) return res.status === 401 || res.status === 404;
  if (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after')) return false;
  return !/rate limit/i.test(await res.clone().text().catch(() => ''));
}

/**
 * A repository's files at the head of `branch`, or of its default branch when none is named: { state, branch, head, entries }.
 * When `commit` is given, the files are that commit's, and where the branch points now is not asked. When the head is
 * `have`, the listing is not read and the state is 'same'.
 */
export async function readTree({ token, repo, branch: named = null, commit = null, have = null }) {
  const meta = await gh(token, 'GET', `/repos/${repo}`);
  if (await noAccess(meta)) return { state: 'no_access' };
  if (!meta.ok) return { state: 'github' };
  const branch = named || (await meta.json()).default_branch || 'main';
  let head = commit;
  if (!head) {
    const ref = await gh(token, 'GET', `/repos/${repo}/git/ref/heads/${refPath(branch)}`);
    if (ref.status === 404 || ref.status === 409) return { state: 'empty', branch };
    if (!ref.ok) return { state: 'github' };
    head = (await ref.json())?.object?.sha;
    if (have && head === have) return { state: 'same', branch, head };
  }
  const listing = await gh(token, 'GET', `/repos/${repo}/git/trees/${head}?recursive=1`);
  if (!listing.ok) return { state: 'github' };
  const tree = await listing.json();
  if (tree.truncated) return { state: 'too_big', branch, head };
  return { state: 'ok', branch, head, entries: tree.tree || [] };
}

/**
 * The scripts and style sheets of the copy of an app that is up (`commit`) which the new one does not have. An app's
 * build gives them new names with every change of a word, and for up to a minute after a copy Cloudflare answers some
 * requests from the old one and some from the new: a page of the old copy then asked the new one for a script it did
 * not have, and stayed white. Somebody with the app open since before needs them as well, for a part it fetches later.
 * Only names with a build's fingerprint in them, which nobody else gives a file; they are left out again with the next
 * copy. Cloudflare has them already, so nothing is sent. When GitHub does not say, the copy goes up without them.
 */
const PRINTED = /^\/(?:[\w-]+\/)*[\w.[\]-]*[-.][\w-]{8,}\.(?:m?js|css)$/;
const LAST_FILES = 300;
async function lastScripts({ token, repo, commit, files }) {
  try {
    const listing = await gh(token, 'GET', `/repos/${repo}/git/trees/${commit}?recursive=1`);
    if (!listing.ok) return [];
    const now = new Set(files.map(f => f.path.toLowerCase()));
    const last = publishedFiles((await listing.json()).tree).files.filter(f => PRINTED.test(f.path) && !f.path.startsWith('/members/') && !now.has(f.path.toLowerCase()));
    return last.length > LAST_FILES || files.length + last.length > LIMITS.files ? [] : last;
  } catch { return []; }
}

async function fileBytes(token, repo, sha) {
  const r = await gh(token, 'GET', `/repos/${repo}/git/blobs/${sha}`, null, 'application/vnd.github.raw');
  if (!r.ok) throw new HostingError('github', `blob ${sha}: ${r.status}`);
  return r.arrayBuffer();
}

/**
 * A file's bytes as base64 text, in pieces. The bytes are worked through in
 * slices whose length is a multiple of three, so each slice's text is whole
 * groups of four letters and the pieces, joined, are the very text the whole
 * file gives at once (base64() in prepare.js). Only one slice at a time is
 * held as a binary string: base64() builds that string for the whole file,
 * which is a second copy of a picture of up to 25 MB.
 */
export const BASE64_SLICE = 3 * 8192;
export function base64Pieces(buf) {
  const u = new Uint8Array(buf), pieces = [];
  for (let i = 0; i < u.length; i += BASE64_SLICE) pieces.push(btoa(String.fromCharCode.apply(null, u.subarray(i, i + BASE64_SLICE))));
  return pieces;
}

/**
 * Run `fn` over `items`, keeping their order, a few at a time: never more than
 * LIMITS.readFiles of them together, and never more than LIMITS.readBytes by
 * `sizeOf`, except that an item larger than that goes alone.
 */
async function inTurnBySize(items, sizeOf, fn) {
  const out = new Array(items.length);
  for (let i = 0; i < items.length;) {
    let n = 0, bytes = 0;
    while (i + n < items.length && n < LIMITS.readFiles) {
      const size = sizeOf(items[i + n]);
      if (n && bytes + size > LIMITS.readBytes) break;
      bytes += size;
      n++;
    }
    const part = await Promise.all(items.slice(i, i + n).map((it, j) => fn(it, i + j)));
    part.forEach((v, j) => { out[i + j] = v; });
    i += n;
  }
  return out;
}

/**
 * The page for an address that is not there (not-found.js), for a site with no /404.html of its own, or null for a site
 * that has one. Its words come from the home page, so that one file is read for every copy; the bytes that were read are
 * kept on the file's entry, and are sent from there when Cloudflare asks for it. A home page that cannot be read costs
 * the site its name on that page, never the copy.
 */
async function notFoundFor({ token, repo, files, called }) {
  if (files.length >= LIMITS.files || files.some(f => f.path === NOT_FOUND_FILE)) return null;
  const home = files.find(f => f.path === '/index.html');
  let text = null;
  if (home.size <= HOME_BYTES) {
    try { home.bytes = await fileBytes(token, repo, home.sha); text = new TextDecoder().decode(home.bytes); }
    catch { text = null; }
  }
  return ourFile(NOT_FOUND_FILE, notFoundPage({ home: text, name: called }));
}

/** The text of one of the two settings files, or why it is left out whole: { text } or { whole: 'large' | 'not_text' }. The site still goes up. */
async function settingsText(token, repo, entry) {
  if (!entry) return { text: null };
  if (Number(entry.size) > LIMITS.settingsBytes) return { text: null, whole: 'large' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(await fileBytes(token, repo, entry.sha)) }; }
  catch (e) { if (e instanceof HostingError) throw e; return { text: null, whole: 'not_text' }; }
}

/**
 * Copy a repository's files to its Worker and deploy it. Returns
 * { state: 'live', url, commit, branch, files, sent, skipped } or, when the
 * repository cannot be hosted as it is, { state } with one of: 'no_access',
 * 'github', 'empty', 'too_big', 'no_home' (no index.html at the top). A
 * failure part-way is a HostingError, and the site keeps serving what it
 * served before: Cloudflare switches to the new files only at the last step.
 *
 * A site with files under members/ also gets the members gate, and the answer
 * then carries `members: 'on'`. Where this service cannot switch the gate on
 * (membersGateOn), the files under members/ are LEFT OUT of what is published and
 * the answer carries `members: 'left_out'`, so the caller can tell the owner
 * that those pages are not on the site yet. They are never served open. `siteId` is what the site's member secret is made
 * from; without one the Worker's name stands in. A members area its owner closed (membersArea below) is left out
 * the same way, its sign-in page too, and the answer carries `members: 'closed'`.
 *
 * One bad thing never holds the rest: a file Cloudflare does not take is in `skipped`, and `left_out` says which lines of
 * `_redirects` and `_headers` did not go up: { members } those that lead past the members gate (pastTheGate), and
 * { redirects, headers } those our hosting cannot use (settings-files.js), as { whole } or { out: [{ line, why }] }. When
 * Cloudflare refuses something nobody foresaw, the copy is tried again without it, as far as its answer says what it is.
 *
 * `branch` names another branch than the default one to copy, and `preview`
 * says the Worker is a preview of it: the files under members/ are then left
 * out always and the gate is never uploaded (a preview's address is not a
 * place members can sign in), and its `_headers` ends with PREVIEW_HEADERS
 * after whatever the site's own file says. `commit` names the one commit to
 * copy: a preview is a copy of the commit that was looked at, even when its
 * branch has moved since.
 *
 * A site Astro builds ("A site that Astro builds" below) is copied from the branch its build pushes
 * the finished pages to, never from its default branch, which holds source.
 * Every answer about such a site carries `built`: { tool, source, head, from }
 * (the installer, the head of the default branch, the head of the built branch
 * and the source commit that one says it was built from). Its answers also
 * include: a refusal ('build_server', 'build_tool', 'astro_unusual'),
 * 'needs_build_file' (no build file in the repository), 'building' (the build
 * file is there and the built branch is not yet), and 'same' when `have` names
 * the commit of the built branch that is up already, so nothing is sent. What
 * is published is the built branch as it is: its files under members/ are
 * guarded or left out exactly as a plain site's are, and its `_headers` and
 * `_redirects` are the ones in the built branch. For a plain site `have` is
 * the commit that is up, and 'same' says the branch still stands there. An app
 * made with Vite and React (app-build.js) goes the same way, with two refusals
 * of its own, 'app_unusual' and 'app_settings'; an address of it that has no
 * file gets its one page, which draws every address by itself.
 *
 * A site with no /404.html is given a small page of ours for the addresses
 * that are not there (notFoundFor above); `called` is the name on the site's
 * row, for a home page that says none. It is not one of the site's files, so
 * it is not in `files` or `sent`.
 *
 * `up` is the commit that is up now. An app keeps that one's scripts for one more
 * copy (lastScripts below).
 *
 * `still` is asked before each group of files is sent, and, with true, at the
 * last moment before the deploy: may this copy go on? When it may not (another
 * copy of the site has begun meanwhile), it stops with the HostingError
 * 'overtaken' and deploys nothing, so an older copy never replaces a newer one.
 */
export async function deploySite(env, { token, repo, name, first = false, siteId = null, branch = null, commit = null, preview = false, have = null, up = null, called = '', still = async () => true }) {
  if (!hostingOn(env)) throw new HostingError('not_set_up');
  const started = Date.now();
  let tree = await readTree({ token, repo, branch, commit, have });
  if (tree.state !== 'ok') return tree;
  let built = null, app = false;
  if (!branch && !commit && !preview) {
    const kind = await builtKind({ token, repo, entries: tree.entries });
    if (kind) {
      const source = { branch: tree.branch, head: tree.head };
      if (kind.refuse) return { state: kind.refuse, ...source };
      built = { tool: kind.tool, source: tree.head, head: null, from: null };
      app = !!kind.app && !tree.entries.some(e => e.path === `public/${NOT_FOUND_FILE.replace(/^\//, '')}`);
      if (!kind.hasFile) return { state: 'needs_build_file', ...source, built };
      const pages = await readTree({ token, repo, branch: BUILT_BRANCH });
      if (pages.state === 'empty') return { state: 'building', ...source, built };
      if (pages.state !== 'ok') return { ...pages, ...source, built };
      built.head = pages.head;
      if (have && have === pages.head) return { state: 'same', ...source, built };
      built.from = await builtFrom({ token, repo, head: pages.head });
      tree = { ...pages, branch: source.branch };
    }
  }
  const say = (answer) => (built ? { ...answer, built } : answer);
  const all = publishedFiles(tree.entries);
  const { headers, redirects, skipped } = all;
  // Members-only pages are never put up without their gate. Where this service cannot switch the gate on,
  // they are left out of what is published, so nobody without the right can open them (tried for real on
  // the test service: a page under members/ that is uploaded as a plain file is served to everybody).
  const area = membersArea(tree.entries), hadMembers = hasMembersArea([...all.files, ...skipped]), closed = area.state === 'closed';
  const gate = !preview && !closed && membersGateOn(env);
  let files = hadMembers && !gate ? all.files.filter(f => !String(f.path).startsWith('/members/') && !(closed && f.path === `/${SIGN_IN_FILE}`)) : all.files;
  if (!files.some(f => f.path === '/index.html')) return say({ state: 'no_home', branch: tree.branch, head: tree.head });
  if (files.length > LIMITS.files) return say({ state: 'too_big', branch: tree.branch, head: tree.head, fileCount: files.length });

  const missing = app ? null : await notFoundFor({ token, repo, files, called });
  const last = app && up && up !== tree.head ? await lastScripts({ token, repo, commit: up, files }) : [];
  const script = `/workers/scripts/${encodeURIComponent(name)}`;
  const list = async () => {
    const made = await buildManifest([...files, ...last, ...(missing ? [missing] : [])]);
    return { ...made, session: (await cloudflare(env, 'POST', `${script}/assets-upload-session`, { json: { manifest: made.manifest } })).result || {} };
  };
  let listed;
  try { listed = await list(); }
  catch (e) {
    // Refused for a name nobody foresaw, and Cloudflare does not say which: once more without every unusual one.
    const odd = refusedFor(e) ? files.filter(f => !plainName(f.path)) : [];
    const no = (x) => lasting(x, /manifest path/i.test(x?.said || '') ? 'refused_names' : 'refused');
    if (!odd.length) throw no(e);
    files = files.filter(f => plainName(f.path));
    try { listed = await list(); } catch (again) { throw no(again); }
    skipped.push(...odd.map(f => ({ path: f.path.slice(1), why: 'name_refused' })));
  }
  const { manifest, byHash, session } = listed;
  const buckets = session.buckets || [];
  const ours = missing ? manifest[missing.path].hash : null;
  const wanted = buckets.reduce((n, b) => n + b.filter(h => h !== ours).length, 0);
  if (wanted > LIMITS.newFiles) return say({ state: 'too_big', branch: tree.branch, head: tree.head, fileCount: files.length, newFiles: wanted });

  // With nothing to send, the first answer already carries the token that
  // says "every file is here". Otherwise it comes with the last upload.
  let done = buckets.length ? null : session.jwt;
  // A Worker may hold 128 MB at one moment, for everything it is doing, so a group is held in one form only.
  // Each file is read, turned into base64 text and let go at once: until the group is sent, what is kept of a
  // file is its text (inside its File), never its bytes beside it. A group is still sent in one request, as
  // Cloudflare lays the groups out, so a whole group's text is held, and held once more while it is written out.
  let bytesSent = 0, largest = 0;
  const mayGoOn = async (last) => { if (!(await still(last))) throw new HostingError('overtaken'); };
  for (const bucket of buckets) {
    await mayGoOn(false);
    let groupBytes = 0;
    const parts = await inTurnBySize(bucket, (hash) => byHash.get(hash)?.size || 0, async (hash) => {
      const f = byHash.get(hash);
      if (!f) throw new HostingError('cloudflare', `asked for a file that is not in the list: ${hash}`);
      const bytes = f.bytes || await fileBytes(token, repo, f.sha);
      f.bytes = null;
      groupBytes += bytes.byteLength;
      return { hash, file: new File(base64Pieces(bytes), hash, { type: contentType(f.path) }) };
    });
    const form = new FormData();
    for (const p of parts) form.append(p.hash, p.file, p.hash);
    const sent = await cloudflare(env, 'POST', '/workers/assets/upload?base64=true', { form, bearer: session.jwt });
    if (sent.result?.jwt) done = sent.result.jwt;
    bytesSent += groupBytes;
    if (groupBytes > largest) largest = groupBytes;
  }
  if (!done) throw new HostingError('cloudflare', 'every file was sent but Cloudflare did not say the set is complete');

  const config = { html_handling: 'auto-trailing-slash', not_found_handling: app ? 'single-page-application' : manifest[NOT_FOUND_FILE] ? '404-page' : 'none' };
  const ownHeaders = await settingsText(token, repo, headers), ownRedirects = await settingsText(token, repo, redirects);
  if (app && ownRedirects.text) ownRedirects.text = withoutCatchAll(ownRedirects.text);
  const headersFit = headersThatFit(ownHeaders.text || '', preview ? 99 : 100), redirectsFit = redirectsThatFit(pastTheGate(ownRedirects.text, hadMembers) || '');
  const toMembers = [ownRedirects.text, redirectsFit.text].flatMap(text => leftOutRules(text, hadMembers));
  const headersText = preview ? `${headersFit.text.trimEnd()}\n\n${PREVIEW_HEADERS}`.trimStart() : headersFit.text;
  const redirectsText = pastTheGate(redirectsFit.text, hadMembers);   // asked again of the very text that is sent
  if (headersText.trim()) config._headers = headersText;
  if (redirectsText.trim()) config._redirects = redirectsText;
  const members = hadMembers ? (gate ? 'on' : closed ? 'closed' : 'left_out') : null;
  const meta = {
    compatibility_date: COMPATIBILITY_DATE,
    assets: { jwt: done, config },
    annotations: { 'workers/message': `${repo} at ${String(tree.head).slice(0, 7)}`.slice(0, 100) },
  };
  if (members === 'on') {
    config.run_worker_first = GATE_PATHS;
    meta.main_module = GATE_FILE;
    meta.bindings = [
      { type: 'assets', name: 'ASSETS' },
      { type: 'plain_text', name: 'KILN_WORKER', text: serviceAddress(env) },
      { type: 'secret_text', name: 'KILN_MEMBER_SECRET', text: await memberSecret(env, siteId ?? name) },
    ];
  }
  for (let t = 1; ; t++) {
    const metadata = new FormData();
    metadata.append('metadata', JSON.stringify(meta));
    if (members === 'on') metadata.append(GATE_FILE, new File([MEMBERS_GATE_MODULE], GATE_FILE, { type: 'application/javascript+module' }), GATE_FILE);
    await mayGoOn(true);
    try { await cloudflare(env, 'PUT', script, { form: metadata }); break; }
    catch (e) {
      // A line nobody foresaw: Cloudflare names it by its number in the text it was sent, and the copy goes up without it.
      const file = refusedFor(e) ? /Invalid _(redirects|headers)\b/.exec(e.said)?.[1] : null;
      const less = file && t < 4 ? withoutLines(config[`_${file}`] || '', refusedLines(e.said), { headers: file === 'headers' }) : null;
      if (!less?.out.length) throw lasting(e, file ? `refused_${file}` : 'refused');
      (file === 'headers' ? headersFit : redirectsFit).out.push(...less.out);
      if (less.text.trim()) config[`_${file}`] = less.text; else delete config[`_${file}`];
    }
  }
  // A new Worker has no address until it is switched on. Asked once; asking
  // again later would only repeat it.
  if (first) await cloudflare(env, 'POST', `${script}/subdomain`, { json: { enabled: true, previews_enabled: false } });

  // One line for each copy that ends, with its size, so a fault of the service can be set beside what was being copied.
  console.log(JSON.stringify({ evt: 'hosting_copied', repo, files: files.length, sent: wanted, bytes: bytesSent, groups: buckets.length, largest, ms: Date.now() - started }));
  // A built site's commit is the source commit its pages were built from: that is the one its owner knows.
  const left = Object.fromEntries([['members', { out: toMembers.map(line => ({ line })) }], ['redirects', { whole: ownRedirects.whole, out: redirectsFit.out }], ['headers', { whole: ownHeaders.whole, out: headersFit.out }]].filter(([, l]) => l.whole || l.out.length));
  return say({ state: 'live', url: siteAddress(env, name), commit: built ? built.from || built.source : tree.head, branch: tree.branch, files: files.length, sent: wanted, skipped, ...(members ? { members } : {}), ...(Object.keys(left).length ? { left_out: left } : {}) });
}

// ── The members area ───────────────────────────────────────────────────────
//
// Pages under members/ are for the people on the site's list of members. On
// Cloudflare Pages the site's own functions/ folder guards them. A hosted site
// runs no program of its own, so Kiln uploads the same gate with the files
// (Cloudflare's "run_worker_first": the program runs before the file is
// served, and only for the addresses listed). The gate signs a member's
// cookie with a secret that belongs to that one site. The secret is kept
// nowhere: it is worked out again at every upload from the site's id and
// HOSTING_MEMBER_KEY, so it is the same every time and no two sites share one.

/** The file name the gate is uploaded under. */
export const GATE_FILE = 'members-gate.js';

/**
 * The addresses of a hosted site where the gate runs before a file is served:
 * everything under members/, the address the sign-in page posts to, and every
 * address written with a %-code (so /%6Dembers/ cannot slip past as a file).
 * The same three as templates/_routes.json names for Cloudflare Pages.
 */
export const GATE_PATHS = ['/members/*', '/api/member-redeem-google', '/*%*'];

/** What a members area is, in one place for the hosting, the dashboard and the editor (src/members-area.js). */
export { membersArea, SIGN_IN_FILE, FIRST_PAGE, CLOSED_FILE };

/** True when these published files include a members area. */
export const hasMembersArea = (files) => membersArea(files).private;

/**
 * A site's `_redirects` without the lines that would show a members page at another address. A rule that answers 200
 * hands out one file at another file's address, and the gate stands in front of the members addresses only, so such a
 * rule would walk past it: one that names a members address, one whose target begins with something the visitor's
 * own address fills in, or one where that something is a piece of a word, which can hold a ".." that leads out again.
 * Every other line stays as it is, an ordinary redirect to a members page too.
 */
export function pastTheGate(text, hasMembers = true) {
  if (!text || !hasMembers) return text;
  return String(text).split('\n').filter(line => !walksPast(line)).join('\n');
}
function walksPast(line) {
  const [from, to, status] = line.trim().split(/\s+/);
  if (!from || from.startsWith('#') || Number(String(status ?? '').replace(/!$/, '')) !== 200) return false;   // as Cloudflare reads it: 0200 and 2e2 are 200 too
  const path = to.replace(/^https?:\/\/[^/]*/i, '').split(/[?#]/)[0];
  const read = (p) => { for (let i = 0; i < 3; i++) { try { p = decodeURIComponent(p); } catch { break; } } return p; };
  const parts = path.split('/').map(read).join('/').toLowerCase().split(/[/\\]+/).filter(p => p && p !== '.');
  if (parts.includes('members') || parts.includes('..') || /[:*]/.test(parts[0] || '')) return true;
  // What the visitor's address fills in may only be whole parts of an address. In "/old* /new/:splat" it is what comes
  // after the letters "old", and /old../members/plans would then be answered with /new/../members/plans.
  const whole = (a) => a.split('/').every(p => !/[*:]/.test(p) || p === '*' || /^:[A-Za-z]\w*$/.test(p));
  return /:[A-Za-z]/.test(path) && (/^[/\\]{2}/.test(path) || !whole(from.split(/[?#]/)[0]) || !whole(path));
}
/** The lines pastTheGate leaves out, for the site's owner to read. */
export const leftOutRules = (text, hasMembers = true) => (text && hasMembers ? String(text).split('\n').filter(walksPast).map(l => l.trim()) : []);

/**
 * What a copy left out, as its site's owner reads it, one entry for each kind: { what, sentence, lines: [{ line, why }], more }.
 * `kept` is what hosted.js keeps of a copy's answer (leftOutKept): { kind: { n, whole, lines } }.
 */
export function leftOutShown(kept) {
  const lines = (n) => (n === 1 ? 'one line' : `${n} lines`), it = (n) => (n === 1 ? 'it' : 'them');
  const whole = (file, why) => `We left the site's ${file} file out, because it is ${why === 'large' ? 'larger than 100 KB' : 'not saved as UTF-8 text'}.`;
  const says = {
    members: (n) => `We left ${lines(n)} of the site's _redirects file out, because ${n === 1 ? 'it' : 'they'} could show a members page to somebody who is not signed in.`,
    redirects: (n, all) => (all ? whole('_redirects', all) : `We left ${lines(n)} of the site's _redirects file out, because our hosting cannot use ${it(n)}.`),
    headers: (n, all) => (all ? whole('_headers', all) : `We left ${lines(n)} of the site's _headers file out, because our hosting cannot use ${it(n)}.`),
    files: (n) => `We left ${n === 1 ? 'one file' : `${n} files`} out of the site, because our hosting does not take ${it(n)}.`,
  };
  return Object.keys(says).filter(what => kept?.[what]).map(what => {
    const { n = 0, whole: all = null, lines: some = [] } = kept[what];
    return { what, sentence: says[what](n, all), lines: some.map(l => ({ line: l.line, ...(LEFT_WHY[l.why] ? { why: LEFT_WHY[l.why] } : {}) })), more: Math.max(0, n - some.length) };
  });
}
const LEFT_WHY = {
  ...WHY,
  large: 'It is larger than 25 MB. Make it smaller, and it goes up with the next change.',
  name: 'Its name has a % in it that our hosting does not take. Rename it, and it goes up with the next change.',
  name_refused: 'Our hosting does not take its name. Rename it with letters, numbers and dashes, and it goes up with the next change.',
};

/**
 * Whether the site in `repo` has pages under members/, from its files on GitHub: 'yes', 'no', or 'unknown' when GitHub did
 * not say. For a site Astro builds the built pages are read as well. Asked before a site leaves our hosting: the gate is
 * ours, and on a host of the person's own the same files are pages like any other.
 */
export async function membersAreaIn({ token, repo }) {
  const area = (tree) => { const { files, skipped } = publishedFiles(tree.entries); return hasMembersArea([...files, ...skipped]); };   // a file our hosting leaves out may well go up on another host
  try {
    const tree = await readTree({ token, repo });
    if (tree.state === 'empty') return 'no';
    if (tree.state !== 'ok') return 'unknown';
    if (area(tree)) return 'yes';
    const kind = await builtKind({ token, repo, entries: tree.entries });
    if (kind && kind.refuse === 'github') return 'unknown';
    if (!kind || kind.refuse || !kind.hasFile) return 'no';
    const built = await readTree({ token, repo, branch: BUILT_BRANCH });
    return built.state === 'ok' ? (area(built) ? 'yes' : 'no') : built.state === 'empty' ? 'no' : 'unknown';
  } catch { return 'unknown'; }
}

/** This service's own address as a hosted site's gate should call it, or '' when it is not set. */
export function serviceAddress(env) {
  const url = String((env && env.HOSTING_SERVICE_URL) || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^\s/]+$/.test(url) ? url : '';
}

/** True when this service can switch a hosted site's members area on. */
export function membersGateOn(env) {
  return !!(env && env.HOSTING_MEMBER_KEY && serviceAddress(env));
}

/** One site's member secret: HMAC-SHA256 of the site's id with HOSTING_MEMBER_KEY, in hex. */
export async function memberSecret(env, siteId) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(String(env.HOSTING_MEMBER_KEY)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(String(siteId))));
  return [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Shuts the gate of a site that is up: its secret is taken away, and a gate without one lets nobody in, a member with a
 * cookie neither (the gate asks for it before anything else, and has since there is a gate). One small request that needs
 * nothing of the site's files, for when the copy without the members pages cannot be made (members-area.js). The site
 * serves everything else as before. The next copy that goes up brings a gate with its secret, or no members pages at all.
 * False when there was no secret to take away: it is shut already, or never had a gate.
 */
export async function shutGate(env, name) {
  try { await cloudflare(env, 'DELETE', `/workers/scripts/${encodeURIComponent(name)}/secrets/KILN_MEMBER_SECRET`); return true; }
  catch (e) { if (e instanceof HostingError && e.code === 'cloudflare_missing') return false; throw e; }
}

/** What a person reads when a hosted site has members pages and the gate cannot be switched on. */
export const MEMBERS_OFF_SENTENCE = 'This site has pages under members/, but the members area is not switched on for Kiln\'s hosting yet, so Kiln left those pages out of the site rather than show them to everybody. Write to hello@kilncms.com and we will switch it on.';

// ── After a move to the person's own host (own-moved.js) ─────────────────────
//
// A site that moved to its own host keeps its temporary address for a while, sending visitors on to the address
// the move verified. Its Worker is replaced by this one small program, with no files: every address answers with a
// redirect to the same path at the new address. The new address is handed over as a plain-text setting, never as
// code or as a `_redirects` line, and the program checks again that what it answers with stays on that address.

/** The file name of the program a moved site's temporary address runs. */
export const MOVED_FILE = 'moved.js';
/** How long a browser may remember the redirect (a day), so a mistake is not remembered for ever. */
export const MOVED_CACHE_S = 86400;
export const MOVED_MODULE = `export default {
  fetch(request, { KILN_MOVED_TO }) {
    let to;
    try { to = new URL(String(KILN_MOVED_TO || '')); } catch { return new Response('Not found', { status: 404 }); }
    if (to.protocol !== 'https:' || to.username || to.password || !to.pathname.endsWith('/') || to.search || to.hash) return new Response('Not found', { status: 404 });
    const from = new URL(request.url);
    let target = to.href + from.pathname.replace(new RegExp('^/+'), '') + from.search;
    try { if (new URL(target).origin !== to.origin) target = to.href; } catch { target = to.href; }
    return new Response(null, { status: 301, headers: { Location: target, 'Cache-Control': 'public, max-age=${MOVED_CACHE_S}' } });
  },
};
`;

/**
 * The address a moved site's temporary address may send visitors to: the address the move verified (own_moves
 * host_origin), https only, no user name or password, no numbered or private name, written as the origin with a
 * closing slash, or a GitHub Pages project address with its one path segment. Null for anything else.
 */
export function movedTarget(address, refused = () => false) {
  let u;
  try { u = new URL(String(address || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || refused(u.href)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length > 1 || (parts.length === 1 && !/\.github\.io$/i.test(u.hostname))) return null;
  return parts.length ? `${u.origin}/${parts[0]}/` : `${u.origin}/`;
}

/**
 * An address of Kiln's own: kilncms.com and its names, any address on the hosting account's workers.dev name (a
 * hosted site or a preview of one, `*.kiln-sites.workers.dev`), and the service's own address and its workers.dev
 * name. A move is never pointed at one, and the temporary address never sends visitors to one (review L4): a
 * preview or another hosted site goes away with Kiln's hosting.
 */
export function kilnAddress(env, address) {
  let host;
  try { host = new URL(String(address || '').trim()).hostname.toLowerCase().replace(/\.$/, ''); } catch { return false; }
  if (!host) return false;
  const under = (zone) => !!zone && (host === zone || host.endsWith(`.${zone}`));
  const sub = String(env?.HOSTING_SUBDOMAIN || '').trim().toLowerCase();
  let service = '';
  try { service = new URL(String(env?.HOSTING_SERVICE_URL || '')).hostname.toLowerCase(); } catch { service = ''; }
  // A service on workers.dev: every Worker under the same account name is Kiln's.
  const serviceZone = /\.workers\.dev$/.test(service) ? service.split('.').slice(-3).join('.') : service;
  return under('kilncms.com') || under('kiln-sites.workers.dev') || (!!sub && under(`${sub}.workers.dev`)) || under(serviceZone);
}

/**
 * Replace a site's Worker with the redirect program (MOVED_MODULE): its files are no longer served, and every
 * address answers with a redirect to `target` (movedTarget). Its address stays switched on. Throws a HostingError
 * when Cloudflare does not take it, and the Worker then serves what it served before.
 */
export async function redirectSite(env, { name, target, repo = '' }) {
  if (!hostingOn(env)) throw new HostingError('not_set_up');
  if (!target || movedTarget(target) !== target) throw new HostingError('bad_target');
  const meta = {
    compatibility_date: COMPATIBILITY_DATE,
    main_module: MOVED_FILE,
    bindings: [{ type: 'plain_text', name: 'KILN_MOVED_TO', text: target }],
    annotations: { 'workers/message': `moved${repo ? ` to ${repo}` : ''}`.slice(0, 100) },
  };
  const form = new FormData();
  form.append('metadata', JSON.stringify(meta));
  form.append(MOVED_FILE, new File([MOVED_MODULE], MOVED_FILE, { type: 'application/javascript+module' }), MOVED_FILE);
  await cloudflare(env, 'PUT', `/workers/scripts/${encodeURIComponent(name)}`, { form });
  return { state: 'redirect', target };
}

/** Take a site's Worker away. True when it is gone (or was never there). */
export async function removeSite(env, name) {
  if (!hostingOn(env)) throw new HostingError('not_set_up');
  try { await cloudflare(env, 'DELETE', `/workers/scripts/${encodeURIComponent(name)}?force=true`); return true; }
  catch (e) { if (e instanceof HostingError && e.code === 'cloudflare_missing') return true; throw e; }
}

/**
 * The sentence a person reads for each way hosting can stop without the site
 * going up. `kept`: Kiln keeps the site's files (keeps.js), and its owner has
 * never seen a repository, so a site that was taken down is told where its
 * files are in those words. `paid`: the site may be edited now, so its owner
 * has subscribed since it was taken down and is told to press the button; an
 * owner who has not is told to subscribe first. `planEnded` is said in
 * `timeZone`, the operator's, as in the emails about it (mail.js).
 */
export function hostingSentence(code, { repo = 'the repository', planEnded = null, timeZone = 'UTC', kept = false, paid = false } = {}) {
  switch (code) {
    case 'no_home': return `Kiln found no home page (a file named index.html) at the top of ${repo}, so there is nothing to show at the site's address yet. Add one, and Kiln puts the site up by itself.`;
    case 'empty': return `${repo} has no files yet. Put the site's pages in it, and Kiln puts the site up by itself.`;
    case 'too_big': return `This site has more files than Kiln's hosting takes on by itself. Write to hello@kilncms.com and we will look at it with you.`;
    case 'no_access': return 'The Kiln app is not installed on that repository yet, or it was removed, so Kiln cannot read the site\'s files.';
    case 'not_set_up': return 'Hosting is not switched on for this service yet.';
    case 'site_removed': return 'This site was removed while it was being put up, so it was taken down again.';
    case 'move_unfinished': return 'The move to your own host was not finished within 21 days of subscribing, so the temporary address stopped showing the site. Its files are kept. You can carry on moving it, or press Change plan under Plan and choose Kiln Cloud + hosting to have it back up.';
    case 'trial_ended': return `Kiln took this site down from its hosting because the free days ran out. ${kept ? "Kiln keeps your site's files." : 'Your repository is untouched.'} ${paid ? 'Now that the site is subscribed, press the button to put it up again.' : 'To put the site back, subscribe and then press the button to put it up.'}`;
    case 'plan_ended': return `Kiln took this site down from its hosting because its plan ended${Number(planEnded) ? ` on ${dayWords(Number(planEnded), timeZone)}` : ''}. ${kept ? "Kiln keeps your site's files." : 'Your repository still has everything.'} ${paid ? 'Now that the site is subscribed again, press the button to put it up.' : 'To put the site back, subscribe again and then press the button to put it up.'}`;
    case 'needs_build_file': return BUILD_SENTENCES.needs_file;
    case 'building': return BUILD_SENTENCES.building;
    case 'build_server': return BUILD_REFUSALS.build_server;
    case 'build_tool': return BUILD_REFUSALS.build_tool;
    case 'app_unusual': return BUILD_REFUSALS.app_unusual;
    case 'app_settings': return BUILD_REFUSALS.app_settings;
    case 'astro_unusual': return prepareSentence('astro_unusual');
    case 'refused_names': return `Our hosting does not take the name of one of this site's files, so nothing new goes up. The site is as it was. Write to hello@kilncms.com and we will look at it with you.`;
    case 'refused_redirects': return `Our hosting does not take the site's _redirects file, so nothing new goes up. The site is as it was. Take out the lines you added last, or write to hello@kilncms.com and we will look at it with you.`;
    case 'refused_headers': return `Our hosting does not take the site's _headers file, so nothing new goes up. The site is as it was. Take out the lines you added last, or write to hello@kilncms.com and we will look at it with you.`;
    case 'refused': return `Our hosting does not take this site's files, so nothing new goes up. The site is as it was. Write to hello@kilncms.com and we will look at it with you.`;
    case 'github': return 'GitHub did not answer just now. The site is as it was. Kiln tries again by itself in a few minutes.';
    default: return 'Kiln could not put the new files up just now. The site is as it was. Kiln tries again by itself in a few minutes.';
  }
}

// ── A site that Astro builds ───────────────────────────────────────────────
//
// Such a repository holds source: the pages exist only after a build. Kiln
// builds nothing. A GitHub Actions workflow in the customer's own repository
// (BUILD_FILE, the text below) builds the site on every push to the default
// branch and pushes the finished pages to the branch BUILT_BRANCH as one fresh
// commit whose message is "Built from <the source commit>". deploySite copies
// that branch where it copies the default branch of a plain site, so no secret
// is involved and Kiln takes no files from outside: it reads a branch with the
// access its GitHub App already has.
//
// Kiln's App may not write workflow files, so the customer adds the file by
// one press: the dashboard opens GitHub's own "new file" page with the name
// and the text filled in (addUrl), and the customer presses Commit changes.
//
// What follows says which repositories are built sites and which of those
// Kiln's hosting takes (builtKind), holds the build file, and words where a
// build stands for the dashboard (buildShown). hosted.js keeps the record
// (migration 0014) and decides when to look.

export const BUILT_BRANCH = 'kiln-built';
export const BUILD_FILE = '.github/workflows/kiln-build.yml';
/** The name of the mark the build puts on the commit it builds (a commit status). */
export const BUILD_CONTEXT = 'kiln-build';
/** A build that has shown no result for this long is called late. */
export const BUILD_LATE_MS = 15 * 60 * 1000;

/** What the owner reads for each place a build can stand. A site whose build is up has no sentence. */
export const BUILD_SENTENCES = {
  needs_file: 'This site has to be built before Kiln can show it. Press Add the build file. GitHub opens with the file filled in. Press Commit changes there, then come back to this page.',
  building: 'GitHub is building your site. This usually takes one to three minutes. This page updates by itself.',
  failed: 'The last build did not finish, so your site still shows the version from before. Open the build on GitHub to see what went wrong, or undo the last change in the editor.',
  late: 'The build has not finished yet. Open the Actions tab of your repository on GitHub to see where it stands. If Actions is switched off there, switch it on, then press Build again.',
};

/** What the owner reads when Kiln's hosting cannot take a site that has to be built. */
export const BUILD_REFUSALS = {
  build_server: 'This site runs a program for each visit. Kiln\'s hosting serves ready-made pages only, so it cannot host this site. You can still use Kiln with the host you have now.',
  build_tool: 'This site installs its parts with a tool Kiln\'s build file does not know yet. Write to hello@kilncms.com and we will add it.',
  app_unusual: 'This app\'s settings put its finished pages in another place than Kiln\'s build file looks. Write to hello@kilncms.com and we will look at it with you.',
  app_settings: 'This app reads the address of its database from settings that are not in the repository, so a copy on Kiln\'s hosting would not work. You can still use Kiln with the host you have now.',
};

// The build file for a site that installs with npm and whose default branch
// is main. It is the text of templates/kiln-build.yml, line for line: a test
// holds the two together (test/cloud-built.test.js).
export const BUILD_FILE_TEXT = [
  '# Kiln\'s build file. Each time this site changes, GitHub runs the steps below:',
  '# it builds the site and puts the finished pages on a branch named',
  '# kiln-built, and Kiln\'s hosting shows those pages at your site\'s address.',
  '# It uses no password or key of yours, only the pass GitHub gives each run,',
  '# which works for this repository alone and ends when the run ends. The part',
  '# that runs your site\'s code gets a pass that cannot change the repository.',
  'name: Kiln build',
  'on:',
  '  push:',
  '    branches: [main]',
  '  workflow_dispatch:',
  'concurrency:         # one build at a time; the newest change that came in meanwhile is next',
  '  group: kiln-build',
  '  cancel-in-progress: false',
  'env:                 # marks each change as building, built or failed. Kiln and its editor read that mark.',
  '  MARK: gh api --silent repos/${{ github.repository }}/statuses/${{ github.sha }} -f context=kiln-build -f target_url=${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}',
  'jobs:',
  '  build:',
  '    runs-on: ubuntu-latest',
  '    permissions:',
  '      contents: read',
  '      statuses: write',
  '    steps:',
  '      - uses: actions/checkout@v7',
  '        with:',
  '          persist-credentials: false',
  '      - uses: actions/setup-node@v7',
  '        with:',
  '          node-version: 22',
  '          package-manager-cache: false',
  '      - run: $MARK -f state=pending',
  '        env:',
  '          GH_TOKEN: ${{ github.token }}',
  '      - run: npm ci',
  '      - run: npm run build',
  '      # The finished pages are in the folder dist.',
  '      - uses: actions/upload-artifact@v7',
  '        with:',
  '          name: pages',
  '          path: dist',
  '          include-hidden-files: true',
  '          if-no-files-found: error',
  '          retention-days: 1',
  '      - if: failure()',
  '        run: $MARK -f state=failure',
  '        env:',
  '          GH_TOKEN: ${{ github.token }}',
  '  # Runs none of the site\'s code. The pages go to the kiln-built branch as one',
  '  # fresh commit, so that branch holds only the newest pages.',
  '  hand-over:',
  '    needs: build',
  '    runs-on: ubuntu-latest',
  '    permissions:',
  '      contents: write    # to put the finished pages on the kiln-built branch',
  '      statuses: write',
  '      actions: write     # to throw the handed-over copy away, so it takes none of your storage',
  '    env:',
  '      GH_TOKEN: ${{ github.token }}',
  '    steps:',
  '      - uses: actions/download-artifact@v8',
  '        with:',
  '          name: pages',
  '          path: pages',
  '      - name: Hand the pages to Kiln',
  '        working-directory: pages',
  '        run: |',
  '          find . -name .git -prune -exec rm -rf {} +',
  '          git init -q -b kiln-built',
  '          git add -A',
  '          git -c user.name="Kiln build" -c user.email="build@kilncms.com" commit -q -m "Built from $GITHUB_SHA"',
  '          git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" kiln-built',
  '      - run: $MARK -f state=success',
  '      - if: failure()',
  '        run: $MARK -f state=failure',
  '      - if: always()',
  '        run: |',
  '          for id in $(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts" --jq \'.artifacts[].id\'); do',
  '            gh api --silent -X DELETE "repos/$GITHUB_REPOSITORY/actions/artifacts/$id" || true',
  '          done',
  '',
].join('\n');

/**
 * The build file for one site: the template, with the site's own default
 * branch where the template says main, and for a site that installs with pnpm
 * the two lines that install and build changed to pnpm's. An app (app-build.js)
 * has a line of its own to install, and builds with npm whichever tool that is.
 */
export function buildFile({ tool = 'npm', branch = 'main' } = {}) {
  let text = BUILD_FILE_TEXT;
  if (branch && branch !== 'main') text = text.replace('    branches: [main]', `    branches: [${JSON.stringify(String(branch))}]`);
  if (APP_INSTALL[tool]) text = text.replace('      - run: npm ci', `      - run: ${APP_INSTALL[tool]}`);
  if (tool === 'pnpm') {
    text = text.replace('      - run: npm ci', '      - run: corepack enable && pnpm install --frozen-lockfile')
      .replace('      - run: npm run build', '      - run: pnpm build');
  }
  return text;
}

/** GitHub's own "new file" page for a repository, with the build file's name and text filled in. */
export function addUrl({ repo, branch = 'main', tool = 'npm' }) {
  return `https://github.com/${repo}/new/${refPath(branch)}?filename=${BUILD_FILE}&value=${encodeURIComponent(buildFile({ tool, branch }))}`;
}

/** True when an Astro settings file (its text without comments) says the site runs on a server. */
export const runsOnServer = (src) => /\boutput\s*:\s*['"`]server['"`]/.test(src) || /\badapter\s*:/.test(src);

/**
 * Whether a repository is a site Astro builds, from the listing of its default
 * branch (`entries`). Null for every other repository: a plain site, and a
 * site another generator builds, are hosted as they always were. For an Astro
 * site: { refuse } with why Kiln's hosting does not take it ('build_server',
 * 'astro_unusual', 'build_tool', or 'github' when GitHub would not hand over
 * the settings file), or { tool, hasFile }: which of npm and pnpm installs its
 * parts, and whether the build file is in the repository. An app made with Vite
 * and React answers the same way (app-build.js), with `app: true`.
 */
export async function builtKind({ token, repo, entries }) {
  const files = (entries || []).filter(e => e.type === 'blob');
  const paths = files.map(e => e.path);
  const generator = detectGenerators(paths).find(g => g.confidence >= 0.5);
  if (!generator) {
    const app = await appKind({ token, repo, entries: files });
    return app && app.tool ? { ...app, hasFile: paths.includes(BUILD_FILE) } : app;
  }
  if (generator.id !== 'astro') return null;
  const settings = await readAstroSettings({ token, repo, entries: files });
  if (settings.state === 'github') return { refuse: 'github' };
  if (settings.src && runsOnServer(settings.src)) return { refuse: 'build_server' };
  if (settings.state !== 'ok') return { refuse: settings.state };
  const tool = paths.includes('pnpm-lock.yaml') ? 'pnpm' : paths.includes('package-lock.json') ? 'npm' : null;
  if (!tool) return { refuse: 'build_tool' };
  return { tool, hasFile: paths.includes(BUILD_FILE) };
}

/**
 * Whether Kiln's hosting would take a repository as it stands, read only (GET
 * /cloud/sites/look): deploySite's first checks, without its writes. { can:
 * true, needs_build_file } for a site it would put up: a site Astro builds needs
 * the build file first, and `add_url` is where to add it. { can: false, code,
 * sentence } for one it would not, and `can: null` when GitHub did not answer.
 */
export async function hostingLook({ token, repo }) {
  const no = (code, can = false) => ({ can, code, sentence: hostingSentence(code, { repo }) });
  const tree = await readTree({ token, repo });
  if (tree.state === 'github') return no('github', null);
  if (tree.state !== 'ok') return no(tree.state);
  const kind = await builtKind({ token, repo, entries: tree.entries });
  if (kind && kind.refuse) return kind.refuse === 'github' ? no('github', null) : no(kind.refuse);
  if (kind) return kind.hasFile ? { can: true, needs_build_file: false } : { can: true, needs_build_file: true, add_url: addUrl({ repo, branch: tree.branch, tool: kind.tool }), sentence: hostingSentence('needs_build_file') };
  const files = publishedFiles(tree.entries).files;
  if (!files.some(f => f.path === '/index.html')) return no('no_home');
  if (files.length > LIMITS.files) return no('too_big');
  return { can: true, needs_build_file: false };
}

/** The source commit a commit of the built branch says it was built from, or null when its message does not say. */
export async function builtFrom({ token, repo, head }) {
  try {
    const res = await gh(token, 'GET', `/repos/${repo}/git/commits/${head}`);
    if (!res.ok) return null;
    return /^Built from ([0-9a-f]{40})\b/.exec(String((await res.json())?.message || ''))?.[1] || null;
  } catch { return null; }
}

/**
 * True when the build marked a commit as failed. Only the build's own mark
 * counts (BUILD_CONTEXT), the newest one: another tool's mark on the same
 * commit says nothing about the pages. False when GitHub does not answer.
 */
export async function buildFailed({ token, repo, sha }) {
  try {
    const res = await gh(token, 'GET', `/repos/${repo}/commits/${sha}/statuses?per_page=100`);
    if (!res.ok) return false;
    const marks = await res.json();
    const mine = (Array.isArray(marks) ? marks : []).find(s => s?.context === BUILD_CONTEXT);
    return !!mine && (mine.state === 'failure' || mine.state === 'error');
  } catch { return false; }
}

/**
 * What the dashboard is told of a built site's build, from its row of the
 * hosting table: { state, sentence, add_url | runs_url }. `state` is
 * 'needs_file', 'building', 'failed', 'late' or 'built' (no sentence).
 */
export function buildShown(row, { repo, now = Date.now() } = {}) {
  let state = 'built';
  if (row.build_state === 'needs_file') state = 'needs_file';
  else if (row.build_wanted_sha) state = row.build_state === 'failed' ? 'failed' : now - Number(row.build_wanted_at || 0) > BUILD_LATE_MS ? 'late' : 'building';
  const out = { state };
  if (BUILD_SENTENCES[state]) out.sentence = BUILD_SENTENCES[state];
  if (state === 'needs_file') out.add_url = addUrl({ repo, branch: row.branch || 'main', tool: row.build_tool || 'npm' });
  else out.runs_url = `https://github.com/${repo}/actions`;
  return out;
}
