/**
 * Bring my site in: a person types the address of the site they have
 * somewhere else, and Kiln copies it into plain files that it keeps for them.
 *
 * The copying is not done here. A job on a GitHub Actions runner does it with
 * Kiln's own tool (`kiln rescue`), and this service starts that job and is
 * told how it went. So the service itself never reads the address a person
 * typed: only the runner does, from outside Kiln's own network.
 *
 * The site is started the way any site Kiln keeps the files of is started
 * (keeps.js), except that its repository is left empty for the job to fill.
 * Three more settings say where the job lives:
 *
 *   CONVERT_SECRET    a long random text shared with the runner, which signs
 *                     its answer with it
 *   CONVERT_REPO      the repository that holds the job
 *                     (<KEEP_ORG>/kiln-converter unless set)
 *   CONVERT_WORKFLOW  the job's file there (convert.yml unless set)
 *
 * The job is started with the second app's token (keeps.js), which is why that
 * app may start jobs. Each try is one row of `conversions` (migration 0009),
 * and the row's id is the job's id.
 *
 * Nothing in this file ever deletes, renames or transfers a repository.
 */
import { QUIET_MS, overJobs, watchMinutes } from './copy-jobs.js';
import { gh, kilnConfigFile } from './prepare.js';
import { previewPattern } from './hosting.js';
import { keepsReady, keepOrg, keepToken, forgetKeepToken, cleanName, startKept, keptLook } from './keeps.js';
import { operatorTimeZone } from './customer-card.js';
import { sendOnce, trialEndsAt, siteCopiedMail, copyFailedMail, accountAddress, operatorFirst } from './mail.js';
import { ownHostMailFacts } from './own-host.js';
import { subscriptionSql } from './billing.js';
import { noteProblem } from './problems.js';

const CONFIG_FILE = 'assets/kiln-config.js';
export const SETTINGS_MESSAGE = "This site's Kiln settings";
export const MOST_PAGES = 200;          // addresses the job tries for one copy
export const MOST_TRIES = 3;            // copies of one site, the first one counted
export const COPY_MINUTES = 30;         // a job that has said nothing for this long is given up on
export const BROUGHT_DAYS = 30;         // how long one free copy of a site stands in the way of the same account's next copy of it
export const MOST_ANSWER = 300000;      // bytes of the job's answer
export const MOST_REPORT = 20000;       // characters of the report that are kept
export const TELL_MINUTES = 45;         // how long the word a job says its numbers with is good for, and the numbers are kept
export const MOST_TOLD = 500;           // bytes of one such message
export const MOST_COUNTED = 5000;       // the biggest number in it
export const MOST_PICTURE = 150000;     // bytes of one picture of a page
export const PICTURE_DAYS = 30;         // how long the pictures of a copy are kept
export const HOST_SECONDS = 20;        // how long the owner's mail waits for the site to go up, where the work goes on after the answer
// How long is waited before the job is asked for again, when GitHub was busy or did not answer (ms).
export const START_WAITS = [1500, 5000];
const SWEEP_AT_ONCE = 10;
const LOCK_S = 60;
const AGAIN_WAIT_MS = 1500;

// ─── Settings ─────────────────────────────────────────────────────────────────

export const convertSecret = (env) => String((env && env.CONVERT_SECRET) || '').trim();

export function convertRepo(env) {
  const set = String((env && env.CONVERT_REPO) || '').trim();
  return /^[\w.-]+\/[\w.-]+$/.test(set) ? set : `${keepOrg(env)}/kiln-converter`;
}

export function convertWorkflow(env) {
  const set = String((env && env.CONVERT_WORKFLOW) || '').trim();
  return /^[\w.-]+\.ya?ml$/.test(set) ? set : 'convert.yml';
}

/** A site can be brought in here: a site can be started (keeps.js), and the job's answer can be checked. */
export function bringOn(env) { return keepsReady(env) && !!convertSecret(env); }

// ─── What a person reads ──────────────────────────────────────────────────────

const SENTENCES = {
  not_set_up: 'Bringing a site in is not switched on for this service yet. Write to hello@kilncms.com and we will tell you when it is.',
  not_mine: "Tick the box that says this is your site, or that you have its owner's permission to copy it.",
  no_address: 'Type the address of the site to copy, such as www.example.com.',
  bad_address: 'That does not look like the address of a site. Type the address the site opens at, such as www.example.com.',
  not_web: 'Kiln copies a site from a web address, which starts with http or https. Type the address the site opens at, such as www.example.com.',
  has_login: 'Take the name and password out of the address, then type it again, such as www.example.com.',
  not_public: 'Kiln can only copy a site that anyone can open on the web under its name. Type the address the site opens at, such as www.example.com.',
  bad_port: 'Take the port number out of the address, then type it again, such as www.example.com.',
  kiln_own: "That address is one of Kiln's own, so there is nothing to bring in. Type the address of the site you have somewhere else.",
  bad_name: 'Give your site a name of 2 to 60 characters, such as Oak Bakery, or leave the name empty, then try again.',
  not_now: 'Kiln cannot copy that site during the free days just now. Write to hello@kilncms.com and we will help you bring it in.',
  copied_often: 'This site has been copied to Kiln several times in the last 30 days. If it is yours, write to hello@kilncms.com and we will set it up with you.',
  no_job: "Kiln could not start copying the site just now. Wait a few minutes, then press Try again on the site's row.",
  no_such_site: 'That site is not on this account. Reload this page to see your sites.',
  no_picture: 'That picture is not here any more. Reload this page to see the ones that are.',
  no_copy: 'This site was not brought in from another address, so there is no copy to try again. Reload this page.',
  copied: 'This site is already copied. Press Edit site on its row to change it.',
  still_copying: 'Kiln is still copying this site. Give it a few minutes, then reload this page.',
  no_more_tries: `Kiln has tried to copy this site ${MOST_TRIES} times. Write to hello@kilncms.com and we will look at it with you.`,
  busy: 'Kiln is already starting the copy. Give it a minute, then reload this page.',
};
const STATUS = { not_set_up: 409, not_mine: 400, no_address: 400, bad_address: 400, not_web: 400, has_login: 400, not_public: 400, bad_port: 400, kiln_own: 400, bad_name: 400,
  not_now: 429, copied_often: 429, no_job: 502, no_such_site: 404, no_picture: 404, no_copy: 404, copied: 409, still_copying: 409, no_more_tries: 409, busy: 409, edited_since: 409 };

export const bringSentence = (code) => SENTENCES[code] || SENTENCES.no_job;
const refusal = (code) => ({ ok: false, code, status: STATUS[code] || 502, error: bringSentence(code) });

// Why a copy did not work, and what to try. The first is the reason in one
// sentence; the second is what to do while a try is left.
const COPY_FAILED = {
  unreachable: ['The site at that address did not answer, or it refused to be read.', 'Check that the address is right and that the site opens in a browser, then press Try again.'],
  blank: ['The pages came out blank, even when Kiln opened them in a browser.', 'If the site asks for a password or shows a coming soon page, switch that off, then press Try again.'],
  nothing: ['Kiln found no pages to copy at that address.', "Check that the address is the site's home page, then press Try again."],
  tool: ['The copy stopped before it was finished.', 'Press Try again, and write to hello@kilncms.com if it stops a second time.'],
  no_answer: [`The copy did not finish in ${COPY_MINUTES} minutes.`, 'Press Try again, and write to hello@kilncms.com if it happens a second time.'],
  no_job: ['Kiln could not start copying the site just now.', 'Wait a few minutes, then press Try again.'],
  removed: ['The site was removed before the copy was finished.', 'Start again from Bring my site in.'],
};
const NO_TRY_LEFT = `Kiln has tried ${MOST_TRIES} times. Write to hello@kilncms.com and we will look at it with you.`;

/** { why, next }: why a copy failed, and what its owner does now. `again`: a try is left. */
export function copyTrouble(reason, { again = true } = {}) {
  const [why, next] = COPY_FAILED[reason] || COPY_FAILED.tool;
  return { why, next: again || reason === 'removed' ? next : NO_TRY_LEFT };
}
export const copySentence = (reason, opts) => { const t = copyTrouble(reason, opts); return `${t.why} ${t.next}`; };

// ─── The address ──────────────────────────────────────────────────────────────

const NOT_PUBLIC_ENDS = ['.local', '.internal', '.test', '.example', '.invalid', '.localhost'];
const NOT_WEB = /^(mailto|tel|sms|javascript|data|file|blob|about|ftp|sftp|ssh|ws|wss|view-source):/i;
// A name of letters, digits and dashes with a dot in it. The address is handed
// to a job that runs commands, so nothing else is let through, in the name or
// in what follows it.
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const PATH = /^[\w\-.~/%+@,=]*$/;

/**
 * The address a person typed, as a web address a copy can be made from.
 * Answers { ok: true, address, host, source } or { ok: false, code, error }.
 * `source` is the host without "www.", which is what one copy of a site is
 * counted by. `own`: hosts of Kiln's own (the service, the dashboard);
 * `hostingSubdomain`: Kiln's hosting gives addresses that end in
 * `.<hostingSubdomain>.workers.dev`. A pure function: it reads nothing.
 */
export function cleanAddress(text, { own = [], hostingSubdomain = '' } = {}) {
  const no = (code) => ({ ok: false, code, error: SENTENCES[code] });
  if (typeof text !== 'string' || !text.trim()) return no('no_address');
  let t = text.trim();
  if (t.length > 2000 || /[\s\u0000-\u001f\u007f\\]/.test(t)) return no('bad_address');
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(t);
  if (scheme) { if (!/^https?$/i.test(scheme[1])) return no('not_web'); }
  else if (NOT_WEB.test(t)) return no('not_web');
  else t = `https://${t.replace(/^\/+/, '')}`;
  let u;
  try { u = new URL(t); } catch { return no('bad_address'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return no('not_web');
  if (u.username || u.password) return no('has_login');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return no('bad_address');
  const ours = own.map(h => String(h || '').toLowerCase()).filter(Boolean);
  const hosting = String(hostingSubdomain || '').trim().toLowerCase();
  if (ours.includes(host) || host === 'kilncms.com' || host.endsWith('.kilncms.com') || (hosting && host.endsWith(`.${hosting}.workers.dev`))) return no('kiln_own');
  if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host) || host === 'localhost' || !host.includes('.')) return no('not_public');
  if (NOT_PUBLIC_ENDS.some(end => host.endsWith(end))) return no('not_public');
  if (!HOST.test(host)) return no('bad_address');
  if (u.port && u.port !== '80' && u.port !== '443') return no('bad_port');
  if (!PATH.test(u.pathname)) return no('bad_address');
  // A port that was typed says which of the two it is; a query and a fragment are dropped.
  const protocol = u.port === '443' ? 'https:' : u.port === '80' ? 'http:' : u.protocol;
  const address = `${protocol}//${host}${u.pathname === '/' ? '' : u.pathname}`;
  if (address.length > 300) return no('bad_address');
  return { ok: true, address, host, source: host.replace(/^www\./, '') };
}

const hostOf = (address) => { try { return new URL(address).hostname.toLowerCase(); } catch { return ''; } };

/** What cleanAddress is told about this service: its own host, the dashboard's, and the hosting's addresses. */
export function ownAddresses(env, addresses = []) {
  return { own: addresses.map(hostOf).filter(Boolean), hostingSubdomain: String((env && env.HOSTING_SUBDOMAIN) || '') };
}

// ─── The job's answer is signed ───────────────────────────────────────────────

const bytesOf = (text) => new TextEncoder().encode(text);
const hexOf = (buffer) => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
const hmacKey = (secret) => crypto.subtle.importKey('raw', bytesOf(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** The header the job sends with its answer: "sha256=" and the hex HMAC-SHA256 of the body, bytes or text, with the shared secret. */
export async function signAnswer(secret, body) {
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), typeof body === 'string' ? bytesOf(body) : body);
  return `sha256=${hexOf(mac)}`;
}

/** Is `header` that signature of `body`? The comparing is WebCrypto's own, which takes the same time for a right and a wrong one. */
export async function signedRight(secret, body, header) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || '').trim());
  if (!secret || !m) return false;
  const given = new Uint8Array(m[1].match(/../g).map(h => parseInt(h, 16)));
  try { return await crypto.subtle.verify('HMAC', await hmacKey(secret), given, typeof body === 'string' ? bytesOf(body) : body); }
  catch { return false; }
}

// ─── How far a copy is ────────────────────────────────────────────────────────
//
// The job that reads the old site holds no key and no secret, because a
// stranger's pages are opened there. So each start is given a random word of
// its own, and all that word is good for is saying numbers about that one copy
// while it is being made. Only its SHA-256 is kept.

const DOING = ['reading', 'files', 'comparing', 'putting'];
const WORD = /^[0-9a-f]{64}$/;
const sayKey = async (word) => `bringsay:${hexOf(await crypto.subtle.digest('SHA-256', bytesOf(word)))}`;
const atKey = (job) => `bringat:${job}`;

/** A new word for one job, or '' when it could not be kept: the copy is then made without telling how far it is. */
async function newWord(env, job) {
  const word = hexOf(crypto.getRandomValues(new Uint8Array(32)));
  try { await env.KILN.put(await sayKey(word), job, { expirationTtl: TELL_MINUTES * 60 }); return word; }
  catch { return ''; }
}

/**
 * POST /cloud/convert/progress: the job says how far it is.
 *
 *   text   the body, at most MOST_TOLD bytes: { say, doing, done, of }. `say`
 *          is the job's word, `doing` one of DOING, and done and of are whole
 *          numbers. Anything more, less or else is refused.
 *
 * Answers { status, body }. A word nobody has, and one whose copy is not being
 * made any more, get the same 404.
 */
export async function copyTold(env, { text, now = Date.now() } = {}) {
  let told = null;
  try { told = JSON.parse(text); } catch { /* refused below */ }
  const whole = (n) => Number.isInteger(n) && n >= 0 && n <= MOST_COUNTED;
  if (!told || typeof told !== 'object' || Object.keys(told).sort().join() !== 'doing,done,of,say' || !DOING.includes(told.doing) || !whole(told.done) || !whole(told.of)) {
    return { status: 400, body: { error: 'not understood' } };
  }
  const { say, doing, done, of } = told;
  try {
    const job = typeof say === 'string' && WORD.test(say) ? await env.KILN.get(await sayKey(say)) : null;
    const row = job ? await env.kiln_cloud.prepare('SELECT state FROM conversions WHERE id = ?').bind(job).first() : null;
    if (!row || row.state !== 'copying') return { status: 404, body: { error: 'not found' } };
    await env.KILN.put(atKey(job), JSON.stringify({ doing, done, of, at: now }), { expirationTtl: TELL_MINUTES * 60 });
  } catch { return { status: 503, body: { error: 'try again' } }; }
  return { status: 200, body: { ok: true } };
}

/** What the job of a copy that is being made said last: { doing, done, of }, or null. */
async function lastTold(env, row) {
  if (!row || row.state !== 'copying') return null;
  try {
    const at = JSON.parse((await env.KILN.get(atKey(row.id))) || 'null');
    return at ? { doing: at.doing, done: at.done, of: at.of } : null;
  } catch { return null; }
}

// ─── Copies in the database ───────────────────────────────────────────────────

const newJob = () => crypto.randomUUID().replace(/-/g, '');
const changed = (r) => Number(r && r.meta && r.meta.changes) > 0;
// The mark is one account's own: it never stands in the way of anybody else who asks for the same site.
const broughtKey = (accountId, source) => `brought:${accountId}:${source}`;
// The same old site, whoever asks for it: accounts that pay for nothing may have it copied MOST_COPIES_OF_ONE
// times in 30 days between them. One key for an address, `copied:<address without www.>`, holds the times of
// its last copies as a JSON list, and goes by itself 30 days after the last of them. KV has no step that reads
// and writes at once, so two copies asked for in the same moment may both be let through.
export const MOST_COPIES_OF_ONE = 3;
const copiedKey = (source) => `copied:${source}`;
async function copiedTimes(env, source, now) {
  try {
    const list = JSON.parse((await env.KILN.get(copiedKey(source))) || '[]');
    return Array.isArray(list) ? list.map(Number).filter(t => t > now - BROUGHT_DAYS * 86400 * 1000) : [];
  } catch { return []; }
}
const base64 = (text) => btoa(String.fromCharCode(...bytesOf(text)));
const stale = (row, now) => row.state === 'copying' && now - Number(row.asked_at || 0) > COPY_MINUTES * 60000;

/** The newest try for a site, or null: also for a database migration 0009 has not reached. */
async function lastCopy(env, siteId) {
  try { return await env.kiln_cloud.prepare('SELECT * FROM conversions WHERE site_id = ? ORDER BY tries DESC, created_at DESC LIMIT 1').bind(siteId).first() || null; }
  catch { return null; }
}

/** The newest try for a site that finished, or null: the copy its files are, whatever was tried after it. */
async function lastDone(env, siteId) {
  try { return await env.kiln_cloud.prepare("SELECT * FROM conversions WHERE site_id = ? AND state = 'done' ORDER BY tries DESC, created_at DESC LIMIT 1").bind(siteId).first() || null; }
  catch { return null; }
}

/** A try the operator started for a person (operator-copy.js), marked on its row (migration 0029). */
const byOperator = (row) => Number(row && row.by_operator) === 1;

/**
 * What a person has published to a site from the editor: { publishes,
 * last_publish }. Putting a copied site up after its copy counts as neither
 * (cloud.js notePublish is called for saves from the editor alone). `publishes`
 * is counted while EDITOR_DAYS is on; `last_publish` is always written, at
 * most once a minute. null on a database migration 0029 has not reached.
 */
export async function publishedOn(env, siteId) {
  try {
    const r = await env.kiln_cloud.prepare('SELECT publishes, last_publish FROM sites WHERE id = ?').bind(siteId).first();
    return { publishes: Number(r && r.publishes) || 0, last_publish: Number(r && r.last_publish) || null };
  } catch { return null; }
}

/**
 * What the operator reads before a copy is run again over a site its owner
 * has published to. The copying job takes every file out of the repository
 * and puts the new copy in their place, as one more commit: nothing is
 * merged, and the earlier files stay in the repository's history.
 */
export function editedSentence({ publishes = 0 } = {}, address = '') {
  const n = Number(publishes) || 0;
  const what = n > 1 ? `${n} changes` : n === 1 ? '1 change' : 'changes';
  return `They have published ${what} on this site. A redo takes every page and file out of the site and puts a fresh copy of ${address} in their place, so what they changed or added goes too.`;
}
// What a site's counts were when the operator's redo started, kept two days: copyAnswered says so when more was published while it ran.
const redoKey = (job) => `recopy:${job}`;

async function ownSite(env, accountId, id) {
  if (!id) return null;
  try { return await env.kiln_cloud.prepare('SELECT id, account_id, repo, origin, name, created_at FROM sites WHERE id = ? AND account_id = ? AND kept = 1').bind(String(id), accountId).first() || null; }
  catch { return null; }
}

/** The address the account is written to: for one that signed in with Google, the address Google confirmed (mail.js). */
const ownerEmail = (env, accountId) => accountAddress(env, accountId);

/**
 * What POST /cloud/sites/bring would answer for an address before it makes
 * anything, read only (GET /cloud/sites/look): the refusal, or { ok: true,
 * address, since }, with when the account's free days began. The box the
 * person ticks and the site's name are asked about by the copy itself.
 */
export async function bringLook(env, { accountId, address, worker, dashboard = '', now = Date.now() } = {}) {
  if (!bringOn(env)) return refusal('not_set_up');
  const at = cleanAddress(address, ownAddresses(env, [worker, dashboard]));
  if (!at.ok) return refusal(at.code);
  const kept = await keptLook(env, { accountId, now });
  if (!kept.ok) return kept;
  try { await env.kiln_cloud.prepare('SELECT id FROM conversions LIMIT 1').first(); } catch { return refusal('not_set_up'); }
  if (!(await hasPaidSite(env, accountId))) {
    if (await env.KILN.get(broughtKey(accountId, at.source))) return refusal('not_now');
    if ((await copiedTimes(env, at.source, now)).length >= MOST_COPIES_OF_ONE) return refusal('copied_often');
  }
  return { ok: true, address: at.address, since: kept.since };
}

async function hasPaidSite(env, accountId) {
  try { return Number((await env.kiln_cloud.prepare(`SELECT COUNT(*) n FROM sites WHERE account_id = ? AND ${await subscriptionSql(env)} IS NOT NULL`).bind(accountId).first())?.n) > 0; }
  catch { return false; }
}

/** What the dashboard is told about a copy. `report`: with the report, for the one who asks about one site. `at`: how far it is (lastTold). */
export function shownCopy(row, { now = Date.now(), report = false, at = null } = {}) {
  if (!row) return null;
  const left = Number(row.tries) < MOST_TRIES;
  return {
    state: row.state, address: row.address, asked_at: row.asked_at ?? null, done_at: row.done_at ?? null,
    pages: row.pages ?? null, rendered: Number(row.rendered) === 1,
    error: row.state === 'failed' ? copySentence(row.reason, { again: left }) : null,
    again: left && (row.state === 'failed' || stale(row, now)),
    ...(at && row.state === 'copying' ? { at } : {}),
    ...(report ? { report: row.report || '', tries: Number(row.tries) || 1 } : {}),
    // A copy that reached the most pages one copy reads very likely left some of the site behind: the dashboard says so.
    ...(row.state === 'done' && Number(row.pages) >= MOST_PAGES ? { stopped_at: MOST_PAGES } : {}),
  };
}

/** The newest copy of each of an account's sites that was brought in, by site id (for /cloud/me). */
export async function copiesForAccount(env, accountId, { now = Date.now() } = {}) {
  const out = {};
  try {
    const rows = await env.kiln_cloud.prepare(
      'SELECT id, site_id, address, state, reason, pages, rendered, tries, asked_at, done_at FROM conversions WHERE account_id = ? ORDER BY tries DESC, created_at DESC').bind(accountId).all();
    const newest = {}, done = {};
    for (const r of rows?.results || []) {
      if (!newest[r.site_id]) newest[r.site_id] = r;
      if (r.state === 'done' && !done[r.site_id]) done[r.site_id] = r;
    }
    // A try that failed after one that finished (the operator's redo) changed nothing in the site's files:
    // the site still is its last finished copy, and that is the one its owner is shown.
    for (const [id, r] of Object.entries(newest)) out[id] = shownCopy(r.state === 'failed' && done[id] ? done[id] : r, { now, at: await lastTold(env, r) });
  } catch { /* a database migration 0009 has not reached: no site was brought in */ }
  return out;
}

/** GET /cloud/sites/bring?site=<id>: the same, with the report. */
export async function copyOf(env, { accountId, id, now = Date.now() } = {}) {
  const site = await ownSite(env, accountId, id);
  if (!site) return refusal('no_such_site');
  let row = await lastCopy(env, site.id);
  if (row && row.state === 'failed') row = await lastDone(env, site.id) || row;   // as copiesForAccount: a failed redo leaves the finished copy standing
  const pictures = row && row.state === 'done' ? await picturesOf(env, row, now) : [];
  return { ok: true, bring: { ...shownCopy(row, { now, report: true, at: await lastTold(env, row) }), ...(pictures.length ? { pictures } : {}) } };
}

// ─── The old pages and the new ones side by side ──────────────────────────────
//
// For the pages that came out most different, the job sends a small picture of
// the old page and one of the copy, once its answer was taken. They are signed
// like the answer. One key for each, `bringpic:<job>:<n>:<side>`, where n is
// the place in the order (0 the most different) and side is old or new. Which
// pictures came, and of which page, is written on the copy's own row
// (conversions.pictures, migration 0045): a list of the keys can be a minute
// behind, and the owner opens the report as soon as the copy is ready.

const SIDES = ['old', 'new'];
const PAGE = /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]{0,199}$/;   // a path of the site itself, never another site's address
const picturesFrom = (job) => `bringpic:${job}:`;
const pictureKey = (job, n, side) => `${picturesFrom(job)}${n}:${side}`;

/** What the signature of a picture covers: which one it is, a line each, and then its bytes. */
export function signedPicture({ job, n, side, page }, bytes) {
  const head = bytesOf(`${job}\n${n}\n${side}\n${page}\n`), all = new Uint8Array(head.length + bytes.length);
  all.set(head); all.set(bytes, head.length);
  return all;
}

/**
 * POST /cloud/convert/picture?job=&n=&side=&page=: one picture, a JPEG of at
 * most MOST_PICTURE bytes, for a copy of a site that is still there. Answers
 * { status, body }; a wrong or missing signature is 401.
 */
export async function copyPictured(env, { job, n, side, page, bytes, signature } = {}) {
  if (!(await signedRight(convertSecret(env), signedPicture({ job, n, side, page }, bytes), signature))) return { status: 401, body: { error: 'bad signature' } };
  if (!/^[0-9a-f]{32}$/.test(job) || !/^[0-6]$/.test(n) || !SIDES.includes(side) || !PAGE.test(page)) return { status: 400, body: { error: 'not understood' } };
  if (bytes.length > MOST_PICTURE) return { status: 413, body: { error: 'too large' } };
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return { status: 415, body: { error: 'not a JPEG' } };
  try {
    const row = await env.kiln_cloud.prepare("SELECT c.id FROM conversions c JOIN sites s ON s.id = c.site_id WHERE c.id = ? AND c.state IN ('copying', 'done')").bind(job).first();
    if (!row) return { status: 404, body: { error: 'not found' } };
    await env.KILN.put(pictureKey(job, n, side), bytes, { expirationTtl: PICTURE_DAYS * 86400, metadata: { page } });
    await env.kiln_cloud.prepare("UPDATE conversions SET pictures = json_set(COALESCE(pictures, '{}'), ?, ?) WHERE id = ?").bind(`$."${n}:${side}"`, page, job).run();
  } catch { return { status: 503, body: { error: 'try again' } }; }
  return { status: 200, body: { ok: true } };
}

/** The pictures of a copy, the most different page first: [{ n, page, old, new }], where old and new say whether that one came. None once they are too old to be kept. */
async function picturesOf(env, row, now) {
  const by = new Map(), add = (at, page) => {
    const [n, side] = at.split(':');
    if (page && SIDES.includes(side)) by.set(n, { n: Number(n), page, old: false, new: false, ...by.get(n), [side]: true });
  };
  try {
    if (row.pictures) { if (now - Number(row.done_at) < PICTURE_DAYS * 86400e3) for (const [at, page] of Object.entries(JSON.parse(row.pictures))) add(at, page); }
    // A copy from before migration 0045 has them in its keys alone.
    else for (const { name, metadata } of (await env.KILN.list({ prefix: picturesFrom(row.id) })).keys) add(name.slice(picturesFrom(row.id).length), metadata?.page);
  } catch { /* the report says it in words */ }
  return [...by.values()].sort((a, b) => a.n - b.n);
}

/** GET /cloud/sites/bring/picture?site=&n=&side=: one picture of the copy the site is, for its own account: { ok: true, bytes }. */
export async function pictureOf(env, { accountId, id, n, side } = {}) {
  const site = await ownSite(env, accountId, id), row = site && await lastDone(env, site.id);
  const bytes = row && /^[0-6]$/.test(n || '') && SIDES.includes(side) ? await env.KILN.get(pictureKey(row.id, n, side), 'arrayBuffer') : null;
  return bytes ? { ok: true, bytes } : refusal(site ? 'no_picture' : 'no_such_site');
}

/** The pictures of every copy of a site go when the site is removed. Never throws: what is left goes by itself after PICTURE_DAYS. */
export async function forgetPictures(env, siteId) {
  try {
    for (const { id } of (await env.kiln_cloud.prepare('SELECT id FROM conversions WHERE site_id = ?').bind(siteId).all()).results || []) {
      for (const { name } of (await env.KILN.list({ prefix: picturesFrom(id) })).keys) await env.KILN.delete(name);
    }
  } catch { /* said above */ }
}

// ─── Starting the job ─────────────────────────────────────────────────────────

/**
 * Starts the job for one row of `conversions`. true when GitHub took it. A
 * 401 means the remembered token is dead: it is forgotten (keeps.js) and the
 * start is tried once more with a new one. When GitHub is busy (429), fails on
 * its side (500 and up) or does not answer, it is asked again after each of
 * START_WAITS. That cannot make two copies: the job looks for its own id in
 * the repository before it writes. The job is also given its word (newWord).
 * GitHub answers 422 when the job's file does not know that input, as one from
 * before it does not, and then the job is started without it: 422 means that
 * nothing was started. When GitHub still did not take it, the row is failed with `no_job`, the operator is told, and the site and its
 * repository are left as they are.
 */
async function startJob(env, { job, address, repo, worker, sign, pkcs1, note, now }) {
  const where = `/repos/${convertRepo(env)}/actions/workflows/${convertWorkflow(env)}/dispatches`;
  let say = await newWord(env, job);
  const start = async () => gh(await keepToken(env, { sign, pkcs1 }), 'POST', where,
    { ref: 'main', inputs: { job, address, repo, back: `${worker}/cloud/convert/done`, pages: String(MOST_PAGES), ...(say ? { say } : {}) } });
  let detail;
  for (let n = 0; ; n++) {
    let passing = true;   // a trouble that may be over in a moment
    try {
      let r = await start();
      // 401: the remembered token is dead before its 50 minutes are over. It is forgotten, and the start is tried once more with a new one.
      if (r.status === 401) { await forgetKeepToken(env); r = await start(); }
      if (r.status === 422 && say) { say = ''; r = await start(); }
      if (r.ok) return true;
      detail = `POST ${where} answered ${r.status}`;
      passing = r.status === 429 || r.status >= 500;
    } catch (e) { detail = String((e && (e.detail || e.message)) || e).slice(0, 300); }
    if (!passing || n >= START_WAITS.length) break;
    await new Promise(done => setTimeout(done, START_WAITS[n]));
  }
  console.warn(JSON.stringify({ evt: 'bring_job_not_started', job, repo, detail }));
  await noteProblem(env, { kind: 'copy_failed', repo, detail: 'not_started' });   // the problem tally (problems.js)
  try { await env.kiln_cloud.prepare("UPDATE conversions SET state = 'failed', reason = 'no_job', done_at = ?, updated_at = ? WHERE id = ? AND state = 'copying'").bind(now, now, job).run(); }
  catch { /* the five-minute job gives it up in half an hour */ }
  try {
    await note(`Kiln could not start copying ${address} into ${repo}`, [`Job: ${job}`, `What went wrong: ${detail}`,
      `The site and the repository ${repo} were left as they are. Its owner can press Try again.`]);
  } catch { /* logged above */ }
  return false;
}

// A try the operator started says so on its row (`by_operator`, migration 0029). A person's own try names no such
// column, so it is written the same on a database that migration has not reached.
const writeRow = (env, { job, siteId, accountId, address, branch, tries, now, operator = false }) => env.kiln_cloud.prepare(operator
  ? 'INSERT INTO conversions (id, site_id, account_id, address, branch, state, tries, asked_at, created_at, updated_at, by_operator) VALUES (?,?,?,?,?,?,?,?,?,?,1)'
  : 'INSERT INTO conversions (id, site_id, account_id, address, branch, state, tries, asked_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
  .bind(job, siteId, accountId, address, branch || 'main', 'copying', tries, now, now, now).run();

/**
 * POST /cloud/sites/bring: starts a site Kiln keeps the files of, empty, and
 * the job that fills it from `address`.
 *
 *   address, name, mine   what the person sent: the old site's address, what
 *                         they call the site (or nothing), and the tick
 *   worker                this service's address: the job answers there
 *   dashboard             the dashboard's address, which is not a site to copy
 *   by, sign, pkcs1, register, forget, note   as startKept takes them
 *   operator              true when the operator runs the copy for the person
 *                         (operator-copy.js). The copy is then not held to the
 *                         two limits on free copies (one of a site in 30 days
 *                         for an account, three of a site between the accounts
 *                         that pay for nothing); both marks are still written,
 *                         and its row says who started it. Everything else is
 *                         the same: the tick, the address, the name, and all
 *                         that startKept counts.
 *
 * Answers { ok: true, site, bring }, or { ok: false, code, status, error }.
 * When the site was made and the job could not be started, the refusal also
 * carries `site` and `bring`: the site stays, and its owner can try again.
 */
export async function bringIn(env, { accountId, from = '', address, name, mine, worker, dashboard = '', by = '', sign, pkcs1 = null, register, forget = async () => {},
  note = async () => {}, now = Date.now(), operator = false } = {}) {
  if (!bringOn(env)) return refusal('not_set_up');
  if (mine !== true) return refusal('not_mine');
  const at = cleanAddress(address, ownAddresses(env, [worker, dashboard]));
  if (!at.ok) return refusal(at.code);
  let called = at.source.slice(0, 60);
  if (name != null && String(name).trim() !== '') {
    called = cleanName(name);
    if (!called) return refusal('bad_name');
  }
  const job = newJob();
  let paid = false;
  const out = await startKept(env, {
    accountId, from, name: called, worker, by, sign, pkcs1, register, forget, note, now, empty: true,
    about: [`Being copied from: ${at.address}`, `Job: ${job}`],
    mayStart: async () => {
      // The table the copy is written down in, before anything is made.
      try { await env.kiln_cloud.prepare('SELECT id FROM conversions LIMIT 1').first(); } catch { return refusal('not_set_up'); }
      // The operator's copy is marked on its row, so the column is looked for before anything is made (migration 0029).
      if (operator) { try { await env.kiln_cloud.prepare('SELECT by_operator FROM conversions LIMIT 1').first(); } catch { return refusal('not_set_up'); } }
      // One free copy of a site in 30 days for an account, so that it cannot copy the same site again and again.
      // The mark holds that account alone: whoever else asks for the site is not held by it, and what one
      // account may start over time is counted in startKept. An account that pays for a site is not held to it.
      paid = await hasPaidSite(env, accountId);
      if (paid) return null;
      // The operator copying a site in for a person is held to neither of the two. The marks are written below all the same.
      if (operator) return null;
      if (await env.KILN.get(broughtKey(accountId, at.source))) return refusal('not_now');
      // And across all accounts that pay for nothing: the same old site is copied three times in 30 days at most.
      return (await copiedTimes(env, at.source, now)).length >= MOST_COPIES_OF_ONE ? refusal('copied_often') : null;
    },
    onMade: ({ id, branch }) => writeRow(env, { job, siteId: id, accountId, address: at.address, branch, tries: 1, now, operator }),
  });
  if (!out.ok) return out;
  if (!paid) { try { await env.KILN.put(broughtKey(accountId, at.source), String(now), { expirationTtl: BROUGHT_DAYS * 86400 }); } catch { /* the copy goes on */ } }
  if (!paid) { try { await env.KILN.put(copiedKey(at.source), JSON.stringify([...(await copiedTimes(env, at.source, now)), now].slice(-10)), { expirationTtl: BROUGHT_DAYS * 86400 }); } catch { /* the copy goes on */ } }
  const started = await startJob(env, { job, address: at.address, repo: out.repo, worker, sign, pkcs1, note, now });
  const bring = shownCopy(await lastCopy(env, out.site.id), { now });
  return started ? { ok: true, site: out.site, bring } : { ...refusal('no_job'), site: out.site, bring };
}

/**
 * POST /cloud/sites/bring/again: one more try for a copy that failed, or that
 * has said nothing for 30 minutes.
 *
 * A person's own try is for a site that was never copied: once any try of the
 * site has finished, theirs is refused (`copied`), whatever was tried after
 * it, because a new copy takes the place of every file of the site.
 *
 * `operator`: the operator runs the copy again for the person
 * (operator-copy.js). A finished copy can then be run again, and the three
 * tries do not hold. What still holds: the site is a copied site of that
 * account, no try is under way, and one start at a time. When the person has
 * published to the site, the redo is refused (`edited_since`, with the counts)
 * unless `overEdits` is true: nothing is merged, the new copy replaces
 * everything. The answer of a redo that started carries `replaces`.
 */
export async function bringAgain(env, { accountId, id, worker, sign, pkcs1 = null, note = async () => {}, now = Date.now(), operator = false, overEdits = false } = {}) {
  if (!bringOn(env)) return refusal('not_set_up');
  const site = await ownSite(env, accountId, id);
  if (!site) return refusal('no_such_site');
  const last = await lastCopy(env, site.id);
  if (!last) return refusal('no_copy');
  if (!operator && (last.state === 'done' || await lastDone(env, site.id))) return refusal('copied');
  const late = stale(last, now);
  if (last.state === 'copying' && !late) return refusal('still_copying');
  if (!operator && Number(last.tries) >= MOST_TRIES) return refusal('no_more_tries');
  let had = null;
  if (operator) {
    had = await publishedOn(env, site.id);
    if (!had) return refusal('not_set_up');   // a database migration 0029 has not reached
    if ((had.publishes > 0 || had.last_publish) && overEdits !== true) return { ...refusal('edited_since'), error: editedSentence(had, last.address), ...had, address: last.address };
  }
  const lock = `bringlock:${site.id}`;
  if (await env.KILN.get(lock)) return refusal('busy');
  await env.KILN.put(lock, '1', { expirationTtl: LOCK_S });
  try {
    // The try that said nothing is given up on first, so its answer, if it ever comes, changes nothing.
    if (late) await env.kiln_cloud.prepare("UPDATE conversions SET state = 'failed', reason = 'no_answer', done_at = ?, updated_at = ? WHERE id = ? AND state = 'copying'").bind(now, now, last.id).run();
    const job = newJob();
    await writeRow(env, { job, siteId: site.id, accountId, address: last.address, branch: last.branch, tries: Number(last.tries) + 1, now, operator });
    if (operator) { try { await env.KILN.put(redoKey(job), JSON.stringify(had), { expirationTtl: 2 * 86400 }); } catch { /* the redo goes on */ } }
    const started = await startJob(env, { job, address: last.address, repo: site.repo, worker, sign, pkcs1, note, now });
    const bring = shownCopy(await lastCopy(env, site.id), { now });
    // What a redo that works puts a new copy in place of: every file, and with them whatever was published.
    const more = operator ? { replaces: { everything: true, ...had, address: last.address } } : {};
    return started ? { ok: true, site: site.id, bring, ...more } : { ...refusal('no_job'), site: site.id, bring };
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'bring_again_failed', site: site.id, detail: String((e && e.message) || e).slice(0, 300) }));
    return refusal('no_job');
  } finally {
    try { await env.KILN.delete(lock); } catch { /* it runs out by itself in a minute */ }
  }
}

/**
 * A copy that stopped for no reason of the old site's ('tool': GitHub had not
 * finished making the repository, a download broke off, the machine went away)
 * is started once more by itself before anybody is told that it stopped. The
 * second start is a row of its own with the same `tries`, so it takes none of
 * the person's three, and it is how a stop is known to be the second one.
 * 'started'; 'theirs' when somebody pressed "Try again" at this very moment,
 * so that two jobs never write into one repository; 'not_started' when GitHub
 * would not start it, which startJob has told the operator; 'error' when
 * something else went wrong; '' when this was the second start already. Never
 * throws.
 */
async function startedAgain(env, row, { site, worker, sign, pkcs1, note, now }) {
  const lock = `bringlock:${row.site_id}`;
  let mine = false;
  try {
    const had = await env.kiln_cloud.prepare('SELECT COUNT(*) n FROM conversions WHERE site_id = ? AND tries = ?').bind(row.site_id, row.tries).first();
    if (Number(had && had.n) !== 1) return '';
    // The lock of "Try again". A mark can be left over from a minute ago, so the newest copy says whether somebody is at it.
    const newest = async () => (await lastCopy(env, row.site_id))?.id === row.id;
    if (await env.KILN.get(lock)) { if (await newest()) await new Promise(r => setTimeout(r, AGAIN_WAIT_MS)); }
    if (!(await newest())) return 'theirs';
    mine = true;
    await env.KILN.put(lock, '1', { expirationTtl: LOCK_S });
    const job = newJob(), at = Math.max(now, Number(row.created_at || 0) + 1);
    await writeRow(env, { job, siteId: row.site_id, accountId: row.account_id, address: row.address, branch: row.branch, tries: Number(row.tries) || 1, now: at, operator: byOperator(row) });
    // what the site's owner had published when the operator's redo started goes with it (publishedMeanwhile)
    if (byOperator(row)) { try { const was = await env.KILN.get(redoKey(row.id)); if (was) await env.KILN.put(redoKey(job), was, { expirationTtl: 2 * 86400 }); } catch { /* the redo goes on */ } }
    console.warn(JSON.stringify({ evt: 'bring_started_again', job, after: row.id, repo: site.repo }));
    return await startJob(env, { job, address: row.address, repo: site.repo, worker, sign, pkcs1, note, now: at }) ? 'started' : 'not_started';
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'bring_not_started_again', job: row.id, detail: String((e && e.message) || e).slice(0, 300) }));
    return 'error';
  } finally {
    if (mine) try { await env.KILN.delete(lock); } catch { /* it runs out by itself in a minute */ }
  }
}

// ─── The job's answer ─────────────────────────────────────────────────────────

/** The report as the dashboard shows it: without the steps written for a person at a terminal, and no longer than it may be. */
export function cutReport(report) {
  if (typeof report !== 'string') return '';
  const at = report.search(/^## Next steps/m);
  return inOwnersWords(withoutCommands(at >= 0 ? report.slice(0, at) : report)).trimEnd().slice(0, MOST_REPORT);
}

/**
 * What is left of the report in the words of somebody who owns a shop and not
 * a server: the names of files and tags go, since an owner can do nothing with
 * them, and a page is called what an owner calls it. What a sentence says
 * about the site stays. cli/rescue.mjs, visible.mjs and menus.mjs write the
 * sentences; test/bring.test.js holds the two together.
 */
const OWNER = [
  [/ \(\/[\w./-]*\.xml\)/g, ''],
  [/ \(and [\d,]+ leftover tags? of the tool that built the site\)/g, ''],
  [/^- The picture for link previews \(og:image, twitter:image\) is in the copy, and the pages name it.*$/gm, '- The picture that shows when somebody shares a link to your site is in the copy. It does not show in shared links yet.'],
  [/^- The picture for link previews \(og:image, twitter:image\) is written with this site's full address, (\S+?)\/assets\/rescued\/\S*, because.*$/gm, '- The picture that shows when somebody shares a link to your site is in the copy. It shows in shared links once this copy is live at $1.'],
  [/ Some are kept visible by one small style sheet added to the copy, [^ ]+, and its first lines say what it is for\./g, ''],
  [/,? through (?:a small script of Kiln's own, )?assets\/kiln-[a-z]+\.js(?:, a small script of Kiln's own,?)?/g, ''],
  [/ \(the canonical link and og:url, \d+ in all\)/g, ''],
  [/ \(wp-login, wp-admin\)/g, ''],
  [/((?:\b(?:on|and|to|at|of|from)|,) |\()\/(?=[\s,.;:)]|$)/gm, '$1the home page'],
];
export const inOwnersWords = (text) => OWNER.reduce((t, [from, to]) => t.replace(from, to), String(text || ''));

/**
 * The report is written by a tool for a person at a terminal, and some of its
 * sentences tell the reader to run a command. A customer reading it in the
 * dashboard has no terminal, and the job has already made those choices for
 * them, so those sentences are left out: a block of commands, a sentence that
 * names an option of the tool (--render, --max-pages) or a command, one that
 * speaks of running the tool ("the rescue"), of what it needs on a computer, or
 * of its own report file, one for a person who runs a copy on their own, and
 * the option's name in brackets after a sentence that is otherwise plain. The
 * tool writes what an owner has to know in sentences of their own.
 */
const COMMAND = /(^|[^\w-])--[a-z][a-z-]+|\bnpx\b|\bnpm (install|i)\b|\bnode_modules\b|\bgit (init|add|commit|push)\b|\bgh repo\b|\bthe rescue\b|\bkiln rescue\b|playwright|\bon this (machine|computer)\b|\bRESCUE-REPORT\b|\bcopy you run yourself\b|\bthe folder you ran it in\b/i;
export function withoutCommands(text) {
  const out = [];
  let code = false;
  for (const raw of String(text || '').split('\n')) {
    if (/^\s*```/.test(raw)) { code = !code; continue; }
    if (code) continue;
    let line = raw.replace(/\s*\((?:`?--[a-z][a-z-]+`?(?:,\s*)?)+\)/g, '');
    if (COMMAND.test(line)) {
      const lead = (line.match(/^\s*(?:[-*]|\d+\.)\s+/) || [''])[0];
      const kept = line.slice(lead.length).split(/(?<=[.!?:])\s+/).filter(part => !COMMAND.test(part));
      // A sentence that only led up to a command ("Run this instead:") goes with it.
      while (kept.length && /:$/.test(kept[kept.length - 1])) kept.pop();
      if (!kept.length) continue;
      line = lead + kept.join(' ');
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Writes the site's own settings file into its repository, over the one the copy may have brought. */
async function writeSettings(env, { site, branch, worker, sign, pkcs1 }) {
  const token = await keepToken(env, { sign, pkcs1 });
  const on = branch || 'main';
  const where = `/repos/${site.repo}/contents/${CONFIG_FILE}`;
  const have = await gh(token, 'GET', `${where}?ref=${encodeURIComponent(on)}`);
  if (!have.ok && have.status !== 404) throw new Error(`GET ${where} answered ${have.status}`);
  const sha = have.ok ? ((await have.json())?.sha || null) : null;
  const content = base64(kilnConfigFile({ repo: site.repo, branch: on, worker, siteName: site.name || '', preview: previewPattern(env, site) || '' }));
  const r = await gh(token, 'PUT', where, { message: SETTINGS_MESSAGE, content, branch: on, ...(sha ? { sha } : {}) });
  if (!r.ok) throw new Error(`PUT ${where} answered ${r.status}`);
}

/** The mail a copy ends with: once for a try, and only where customer mail is on and the account has an address (sendOnce). */
async function tellOwner(env, row, { site, state, reason, pages = 0, dashboard, trialDays, up = false, address = null }) {
  if (state === 'failed') await noteProblem(env, { kind: 'copy_failed', site_id: site?.id, detail: reason });   // the problem tally (problems.js)
  try {
    const to = await ownerEmail(env, row.account_id);
    if (state === 'done') {
      // `up`: the site is on Kiln's hosting already, at `address`. Otherwise the mail says which button puts it up.
      await sendOnce(env, `copied:${row.id}`, to, siteCopiedMail({ name: site.name, address: (up && address) || site.origin, up, from: row.address, pages, endsAt: trialEndsAt(site.created_at, trialDays), dashboard, operator: operatorFirst(env), own: site?.id ? await ownHostMailFacts(env, site.id) : null, timeZone: operatorTimeZone(env) }), { site_id: site?.id });
    } else {
      // A try the operator started: when it fails its owner is not written to. The operator is (copyAnswered, sweepCopies).
      if (byOperator(row)) return;
      const again = Number(row.tries) < MOST_TRIES;
      await sendOnce(env, `copyfailed:${row.id}`, to, copyFailedMail({ address: row.address, ...copyTrouble(reason, { again }), again, dashboard }), { site_id: site?.id });
    }
  } catch { /* a mail that could not go changes nothing about the copy */ }
}

/**
 * `failed(row, reason)`, the caller's, for a person's try that failed: "set it
 * up for me" asks the operator when it started the copy (asks.js
 * setUpCopyFailed). Not for a try the operator started. Never throws.
 */
async function copyFailed(failed, row, reason) {
  if (typeof failed !== 'function' || byOperator(row)) return;
  try { await failed(row, reason); } catch { /* the copy's failure is told as before */ }
}

/**
 * What follows a copy that worked: the site is put on Kiln's hosting, and then
 * its owner is written to. A site that could not be put up changes nothing
 * about the copy, which stays done: the mail says which button puts it up, and
 * the operator is told. `wait` (ms) is how long the mail waits for the site,
 * where this runs after the answer and has little time left: a site that is
 * slower than that is written about as not up yet, and may still go up.
 * Never throws.
 */
async function putUpAndTell(env, row, { site, pages, dashboard, trialDays, host, note, wait = 0 }) {
  let up = null, timer = null;
  try {
    const going = Promise.resolve().then(() => host(site));
    going.catch(() => {});
    const slow = new Promise((answer) => { if (wait > 0) timer = setTimeout(() => answer({ ok: false, code: 'slow', detail: `the site was not up after ${Math.round(wait / 1000)} seconds, and it may still go up` }), wait); });
    up = await Promise.race([going, slow]);
  } catch (e) { up = { ok: false, code: 'error', detail: String((e && (e.detail || e.message)) || e).slice(0, 300) }; }
  finally { if (timer) clearTimeout(timer); }
  const isUp = !!up && up.ok === true;
  await tellOwner(env, row, { site, state: 'done', pages, dashboard, trialDays, up: isUp, address: isUp ? up.url : null });
  if (isUp) return;
  const detail = `${(up && up.code) || 'not_up'}: ${String((up && up.detail) || 'no reason was given').replace(/\s+/g, ' ').slice(0, 300)}`;
  console.warn(JSON.stringify({ evt: 'bring_not_hosted', job: row.id, repo: site.repo, detail }));
  try {
    await note(`Kiln could not put ${site.repo} on its hosting after its copy`, [`Job: ${row.id}`, `What went wrong: ${detail}`,
      "The copy is done and stays done. Its owner was told that Put it on Kiln's hosting on the site's row puts the site up."]);
  } catch { /* logged above */ }
}

/**
 * POST /cloud/convert/done: the job says how a copy went.
 *
 *   body        the request's body as it arrived, bytes or text
 *   signature   its X-Kiln-Signature header
 *   worker      this service's address, for the site's settings file
 *   dashboard, trialDays   for the mail
 *   host        (site) → puts the copied site on Kiln's hosting (cloud.js
 *               hostCopied) and answers { ok: true, url } or { ok: false,
 *               code, detail }. Without it the site is not put up, and the
 *               mail says which button does that.
 *   later       (promise) → lets work go on after the answer is sent
 *               (`ctx.waitUntil`). With it the job has its answer at once and
 *               the site goes up afterwards; without it the answer waits.
 *
 * A copy that worked is marked done first. Then the site is put on Kiln's
 * hosting and its owner is written to: that the site is up and where, or,
 * when it could not be put up, that the copy is there and which button puts
 * it up. The copy is done either way.
 *
 * Answers { status, body }. A wrong or missing signature is 401 and changes
 * nothing. A copy that stopped for no reason of the old site's is started once
 * more first (startedAgain): `again: true`, and nobody is written to.
 * An answer for a job that is not being copied any more (a second
 * delivery, a try that was given up on, a job nobody knows) is 200 with
 * `already: true` and changes nothing.
 */
export async function copyAnswered(env, { body, signature, worker, dashboard = '', trialDays = 7, sign, pkcs1 = null, note = async () => {}, host = null, later = null,
  hostWait = HOST_SECONDS * 1000, now = Date.now(), failed = null } = {}) {
  const size = typeof body === 'string' ? body.length : (body ? body.byteLength : 0);
  if (size > MOST_ANSWER) return { status: 413, body: { error: 'too large' } };
  if (!(await signedRight(convertSecret(env), body || '', signature))) return { status: 401, body: { error: 'bad signature' } };
  let said = null;
  try { said = JSON.parse(typeof body === 'string' ? body : new TextDecoder().decode(body)); } catch { /* answered below */ }
  if (!said || typeof said !== 'object' || Array.isArray(said)) return { status: 400, body: { error: 'not JSON' } };
  const job = String(said.job || '');
  let row = null;
  if (/^[0-9a-f]{32}$/.test(job)) {
    try { row = await env.kiln_cloud.prepare('SELECT * FROM conversions WHERE id = ?').bind(job).first() || null; }
    catch { return { status: 503, body: { error: 'try again' } }; }
  }
  if (!row || row.state !== 'copying') return { status: 200, body: { ok: true, already: true } };

  const site = await ownSite(env, row.account_id, row.site_id);
  const pages = Math.max(0, Math.min(100000, Math.floor(Number(said.pages) || 0)));
  const rendered = said.rendered === true ? 1 : 0;
  let state = 'failed', reason = null;
  if (!site) reason = 'removed';
  else if (said.ok === true && pages >= 1) state = 'done';
  else reason = said.ok === true ? 'nothing' : (['unreachable', 'blank', 'nothing'].includes(said.reason) ? said.reason : 'tool');

  if (state === 'done') {
    // The settings first: a copy is not called done while its editor could not open.
    try { await writeSettings(env, { site, branch: row.branch, worker, sign, pkcs1 }); }
    catch (e) {
      const detail = String((e && (e.detail || e.message)) || e).slice(0, 300);
      console.warn(JSON.stringify({ evt: 'bring_settings_failed', job, repo: site.repo, detail }));
      try { await note(`Kiln could not write the settings of ${site.repo} after its copy`, [`Job: ${job}`, `What went wrong: ${detail}`, 'The copy is still marked as being made. The job may send its answer again.']); } catch { /* logged above */ }
      return { status: 502, body: { error: 'settings not written, send the answer again' } };
    }
  }
  const took = await env.kiln_cloud.prepare("UPDATE conversions SET state = ?, reason = ?, pages = ?, rendered = ?, report = ?, done_at = ?, updated_at = ? WHERE id = ? AND state = 'copying'")
    .bind(state, reason, pages, rendered, cutReport(said.report), now, now, job).run();
  if (!changed(took)) return { status: 200, body: { ok: true, already: true } };
  const again = site && reason === 'tool' ? await startedAgain(env, row, { site, worker, sign, pkcs1, note, now }) : '';
  if (again === 'started' || again === 'theirs') return { status: 200, body: { ok: true, state, again: true } };
  if (site && state === 'done' && byOperator(row)) await publishedMeanwhile(env, row, site, note);
  if (site && state === 'done' && typeof host === 'function') {
    const waits = typeof later === 'function';
    const work = putUpAndTell(env, row, { site, pages, dashboard, trialDays, host, note, wait: waits ? hostWait : 0 });
    if (waits) later(work); else await work;
  } else if (site) await tellOwner(env, row, { site, state, reason, pages, dashboard, trialDays });
  if (site && state === 'failed') await copyFailed(failed, row, reason);
  if (reason === 'tool' && again !== 'not_started') {   // the start that did not work was told by startJob
    try { await note(`Kiln's copy of ${row.address} stopped`, [`Job: ${job}`, `Repository: ${site.repo}`, `What the job said: ${String(said.reason || 'nothing').replace(/\s+/g, ' ').slice(0, 300)}`, `Try: ${row.tries} of ${MOST_TRIES}`,
      ...(again === '' ? ['This try had been started a second time by itself, and it stopped again.'] : []), ...(byOperator(row) ? [STARTED_BY_OPERATOR] : [])]); }
    catch { /* the row says it */ }
  } else if (state === 'failed' && byOperator(row)) {
    // Its owner got no mail (tellOwner), so the operator is told of every try of theirs that did not work, whatever the reason.
    try { await note(`The copy of ${row.address} that you started did not work`, [`Job: ${job}`, `Repository: ${site ? site.repo : 'the site was removed'}`, `Why: ${reason}`, `Try: ${row.tries}`, STARTED_BY_OPERATOR]); }
    catch { /* the row says it */ }
  }
  return { status: 200, body: { ok: true, state } };
}

const STARTED_BY_OPERATOR = 'You started this copy, so its owner was not written to. A copy that did not work changes nothing in the repository.';

/**
 * After the operator's redo finished: when the site was published to while the
 * job ran, the operator is told, because the new copy took the place of that
 * too and nobody was asked. Never throws.
 */
async function publishedMeanwhile(env, row, site, note) {
  try {
    const was = JSON.parse((await env.KILN.get(redoKey(row.id))) || 'null');
    if (!was) return;
    const is = await publishedOn(env, site.id);
    if (!is || !(is.publishes > (Number(was.publishes) || 0) || (Number(is.last_publish) || 0) > (Number(was.last_publish) || 0))) return;
    await note(`${site.repo} was published to while its copy was being run again`, [`Job: ${row.id}`,
      `Changes published when the redo started: ${Number(was.publishes) || 0}. Now: ${is.publishes}.`,
      'The new copy took the place of every file, so what was published in between is not on the site any more.',
      `It is still in the history of ${site.repo}, before the commit that says "Your site, copied from ${row.address}".`]);
  } catch { /* the copy is done either way */ }
}

// ─── The five-minute job ──────────────────────────────────────────────────────

/**
 * Gives up on a copy whose job has said nothing for 30 minutes (`no_answer`),
 * and, sooner, on one whose job GitHub has ended without a word to Kiln
 * (copy-jobs.js: `no_job` when it was never begun, `tool` when it stopped).
 * The row is failed, its owner gets the mail, and the operator is told. Ten at
 * most in one run. With `sign`, GitHub is asked about the jobs, and the month's
 * minutes are counted now and then. Never throws.
 */
export async function sweepCopies(env, { now = Date.now(), note = async () => {}, dashboard = '', failed = null, sign = null, pkcs1 = null } = {}) {
  const out = { failed: 0 };
  if (!env || !env.kiln_cloud || !convertSecret(env)) return out;
  const ask = sign && bringOn(env) ? async (path) => {
    const r = await gh(await keepToken(env, { sign, pkcs1 }), 'GET', `/repos/${convertRepo(env)}${path}`);
    if (r.status === 401) await forgetKeepToken(env);   // the remembered token is dead before its time: the next run asks with a new one
    return r;
  } : null;
  try {
    const rows = (await env.kiln_cloud.prepare("SELECT * FROM conversions WHERE state = 'copying' AND asked_at < ? ORDER BY asked_at LIMIT ?").bind(now - (ask ? QUIET_MS : COPY_MINUTES * 60000), SWEEP_AT_ONCE).all())?.results || [];
    const over = ask ? await overJobs(rows.filter(r => !stale(r, now)), { ask, now }) : new Map();
    for (const row of rows) {
      const reason = stale(row, now) ? 'no_answer' : over.get(row.id);
      if (!reason) continue;
      try {
        const took = await env.kiln_cloud.prepare("UPDATE conversions SET state = 'failed', reason = ?, done_at = ?, updated_at = ? WHERE id = ? AND state = 'copying'").bind(reason, now, now, row.id).run();
        if (!changed(took)) continue;
        out.failed++;
        const site = await ownSite(env, row.account_id, row.site_id);
        if (site) await tellOwner(env, row, { site, state: 'failed', reason, dashboard });
        if (site) await copyFailed(failed, row, reason);
        const repo = convertRepo(env), org = repo.split('/')[0];
        try {
          await note(reason === 'no_answer' ? `Kiln's copy of ${row.address} gave no answer in ${COPY_MINUTES} minutes` : reason === 'no_job' ? `GitHub did not run the job that copies ${row.address}` : `GitHub ended the job that copies ${row.address}`,
            [`Job: ${row.id}`, `Repository: ${site ? site.repo : 'the site was removed'}`, `Try: ${row.tries} of ${MOST_TRIES}`,
              ...(reason === 'no_job' ? [`GitHub ended it at once. Most often the month's minutes of ${org} are used up, or a payment failed: https://github.com/organizations/${org}/settings/billing. Until that is put right no site can be copied.`] : []),
              byOperator(row) ? `Look for the job's run in ${repo} on GitHub. ${STARTED_BY_OPERATOR}`
                : `Look for the job's run in ${repo} on GitHub. The site's owner was told and can press Try again while a try is left.`]);
        } catch { /* the row says it */ }
      } catch (e) { console.warn(JSON.stringify({ evt: 'bring_sweep_row_failed', job: row.id, detail: String((e && e.message) || e).slice(0, 300) })); }
    }
  } catch (e) { console.warn(JSON.stringify({ evt: 'bring_sweep_failed', detail: String((e && e.message) || e).slice(0, 300) })); }
  if (ask) await watchMinutes(env, { ask, repo: convertRepo(env), note, now });
  return out;
}
