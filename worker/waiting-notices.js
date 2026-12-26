/**
 * The email that tells a site's owner something waits for them
 * (WAITING_NOTICES, migration 0047): a suggestion from an invited editor or an
 * assistant, or a comment by somebody else.
 *
 * When one arrives, a row of `waiting_items` says which it is, never what it
 * says (waitsForOwner). When it is answered the row goes (waitingDone). The
 * five-minute run (sendWaiting) writes one email for all that came:
 *
 *   · once nothing more has come for QUIET, or LATEST after the first;
 *   · at most one for a site in EVERY. What comes in between is in the next;
 *   · each item is read again first, by its own key. One that was approved,
 *     declined, resolved, answered by the owner or deleted is not in it, and
 *     with nothing left there is no email;
 *   · what is told is marked before the email is handed over and unmarked when
 *     it did not go, so a failed one is tried again (after TRY_AGAIN, for
 *     KEEP_TRYING) and one that went never goes twice.
 *
 * It goes to the account that has the site on Kiln Cloud. None goes for a
 * site whose plan has ended, to an account with no address, or to one that
 * switched these emails off in the dashboard. The count on the site's card
 * (waitingForAccount) is there for all of them.
 *
 * However much arrives, a site has at most ROWS_A_SITE rows, a run looks at
 * SITES_A_RUN sites that have a row, and reads READ items of each. Nothing is
 * ever listed.
 */
import { take, noteUntil } from './gates.js';
import { waitingNoticesOn, notReady } from './engage.js';
import { accountAddress, addressSql, customerMailOn, mailAddress, sendMail, waitingMail } from './mail.js';
import { noteEmailSent } from './activity.js';

const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const QUIET = 10 * MINUTE;
export const LATEST = 30 * MINUTE;
export const EVERY = 6 * HOUR;
export const TRY_AGAIN = 30 * MINUTE;
export const KEEP_TRYING = 3 * DAY;
export const KEEP_DAYS = 180;
export const ROWS_A_SITE = 200;
export const SITES_A_RUN = 10;
export const READ = 25;

const GATE = 'waiting:';
const say = (evt, e) => console.warn(JSON.stringify({ evt, detail: String(e?.message || e).slice(0, 160) }));

export const suggestionItem = (id) => `s:${id}`;
export const commentItem = (page, id) => `c:${id}:${encodeURIComponent(page)}`;
/** What an item is and the end of its key in KV: `sug:<repo>:<id>`, `cmt:<repo>:<page>:<id>` (index.js). */
function keyOf(item) {
  const [kind, id, page] = String(item).split(':');
  return kind === 's' ? { kind, key: (repo) => `sug:${repo}:${id}` } : { kind: 'c', page, key: (repo) => `cmt:${repo}:${page}:${id}` };
}

// ─── Where a waiting thing is answered ───────────────────────────────────────

// A page's file under one of these is served without it.
const ROOTS = /^(?:public|dist|site|www|out|build|docs|src\/pages|src\/app|src|app|pages)\//i;
/** The address a page's file has on the site, as far as its name tells: about.html is /about.html, blog/index.html is /blog/. */
export function addressOf(page) {
  const file = String(page || '').replace(/^\/+/, '').replace(ROOTS, '');
  if (!/\.html?$/i.test(file)) return '/';
  return `/${file.replace(/(^|\/)index\.html?$/i, '$1')}`;
}
/** A path of the site's own, and nothing that could lead anywhere else. */
export const ownPath = (v) => (typeof v === 'string' && v.length <= 300 && /^\/(?![/\\])[^\s\\?#\u0000-\u001f]*$/.test(v) ? v : null);

/**
 * The link to the panel of the editor where it is answered: the site's own sign-in page, which goes on to that page
 * with the panel open (src/kiln.js, src/editor/open-asked.js). A visitor who is not signed in is asked to sign in.
 */
export const answerLink = (origin, panel, path = '/') => `${String(origin).replace(/\/+$/, '')}/kiln?to=${encodeURIComponent(`${ownPath(path) || '/'}?kiln-open=${panel}`)}`;

// ─── Something arrives, something is answered ────────────────────────────────

/** `names`: every name the repository may be on record under (index.js shelf). As { holes, args } for `lower(repo) IN (…)`. */
const named = (names) => { const args = [...new Set(names.filter(n => typeof n === 'string' && n).map(n => n.toLowerCase()))].slice(0, 20); return { holes: args.map(() => '?').join(', '), args }; };

/** The site of a repository on Kiln Cloud, with its owner's GitHub name: one that is paid or on its free days before one that is not. */
async function siteOf(env, names) {
  const { holes, args } = named(names);
  if (!args.length) return null;
  return env.kiln_cloud.prepare(`SELECT s.id, s.account_id, a.github_login FROM sites s JOIN accounts a ON a.id = s.account_id WHERE lower(s.repo) IN (${holes})
    ORDER BY (s.status IN ('active', 'trialing')) DESC, s.created_at LIMIT 1`).bind(...args).first();
}

/**
 * Is the person who wrote this the site's owner? An owner's sign-in is anybody's who can push to the repository: one
 * with another GitHub name than the account's is a colleague. Where the two cannot be compared it is the owner, who is
 * not told of their own words. An invited editor with the owner's address is the owner trying things out.
 */
async function isOwner(env, site, actor) {
  if (!actor) return false;
  if (actor.admin) {
    const theirs = String(site.github_login || '').toLowerCase(), name = String(actor.name || '').toLowerCase();
    return !!actor.kept || !theirs || !name || name === 'admin' || name === theirs;
  }
  if (!actor.email) return false;
  return String(await accountAddress(env, site.account_id) || '').toLowerCase() === String(actor.email).toLowerCase();
}

/**
 * Something arrived. `item`: suggestionItem or commentItem; `at`: its own time; `actor`: who wrote it (null for an
 * assistant). The owner's own words are an answer, so what waited there is done. Never throws, and answers whether
 * a row was written.
 */
export async function waitsForOwner(env, { names, item, at = Date.now(), actor = null }) {
  if (!waitingNoticesOn(env)) return false;
  try {
    const db = env.kiln_cloud, site = await siteOf(env, names);
    if (!site) return false;
    if (await isOwner(env, site, actor)) { await db.prepare('DELETE FROM waiting_items WHERE site_id = ? AND item = ?').bind(site.id, item).run(); return false; }
    const r = await db.prepare(`INSERT INTO waiting_items (site_id, item, first_at, at) SELECT ?1, ?2, ?3, ?3 WHERE (SELECT COUNT(*) FROM waiting_items WHERE site_id = ?1) < ${ROWS_A_SITE}
      ON CONFLICT (site_id, item) DO UPDATE SET first_at = CASE WHEN told_at IS NULL THEN first_at ELSE excluded.first_at END, at = excluded.at, told_at = NULL`).bind(site.id, item, at).run();
    return !!r?.meta?.changes;
  } catch (e) { if (!notReady(e)) say('waiting_not_noted', e); return false; }
}

/** It was answered: approved, declined, resolved or deleted. Never throws. */
export async function waitingDone(env, { names, item }) {
  if (!waitingNoticesOn(env)) return;
  try {
    const { holes, args } = named(names);
    if (args.length) await env.kiln_cloud.prepare(`DELETE FROM waiting_items WHERE item = ? AND site_id IN (SELECT id FROM sites WHERE lower(repo) IN (${holes}))`).bind(item, ...args).run();
  } catch (e) { if (!notReady(e)) say('waiting_not_cleared', e); }
}

/** The page `from` has the address `to` now, or is gone (no `to`): the comments that wait there go along, or wait for nobody any more. Never throws. */
export async function waitingMoved(env, { names, from, to = null }) {
  if (!waitingNoticesOn(env)) return;
  const { holes, args } = named(names), old = `:${encodeURIComponent(from)}`;
  if (!args.length) return;
  const here = `item LIKE 'c:%' AND substr(item, -length(?)) = ? AND site_id IN (SELECT id FROM sites WHERE lower(repo) IN (${holes}))`;
  try {
    const db = env.kiln_cloud;
    await (to === null ? db.prepare(`DELETE FROM waiting_items WHERE ${here}`).bind(old, old, ...args)
      : db.prepare(`UPDATE OR REPLACE waiting_items SET item = substr(item, 1, length(item) - length(?)) || ? WHERE ${here}`).bind(old, `:${encodeURIComponent(to)}`, old, old, ...args)).run();
  } catch (e) { if (!notReady(e)) say('waiting_not_moved', e); }
}

/** A site was removed. Never throws. */
export async function forgetWaiting(env, siteId) {
  if (!env?.kiln_cloud || !siteId) return;
  try { await env.kiln_cloud.prepare('DELETE FROM waiting_items WHERE site_id = ?').bind(String(siteId)).run(); } catch { /* pruneWaiting takes them */ }
}

/** Rows of sites no longer on Kiln, and those older than KEEP_DAYS, go: wherever there is a database, also after the setting was turned off. */
export async function pruneWaiting(env, { now = Date.now() } = {}) {
  try {
    const r = await env.kiln_cloud.prepare('DELETE FROM waiting_items WHERE at < ? OR site_id NOT IN (SELECT id FROM sites)').bind(now - KEEP_DAYS * DAY).run();
    return Number(r?.meta?.changes) || 0;
  } catch (e) { if (notReady(e)) return 0; throw e; }
}

// ─── The email ───────────────────────────────────────────────────────────────

// Tags and the few signs written as names, taken out of the words an edit puts on the page.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#160': ' ' };
const wordsOf = (html) => String(html ?? '').slice(0, 2000).replace(/<[^>]*(>|$)/g, ' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#160);/g, (_, n) => NAMED[n]);

/** What the email says of one item as it stands now, or null when nothing of it waits any more. */
function asItStands(row, v) {
  const { kind } = keyOf(row.item);
  if (!v || v.status !== 'open') return null;
  if (kind === 's') {
    const edits = Array.isArray(v.edits) ? v.edits : [];
    const worded = edits.find(e => e && typeof e.html === 'string') || edits.find(e => e && e.attr === 'alt');
    return { kind: 'suggestion', by: v.by, path: addressOf(v.page), words: v.note || (worded ? wordsOf(worded.html ?? worded.value) : ''), n: Math.max(1, edits.length), at: row.at };
  }
  // The row has the time of the newest words by somebody else. Later ones are the owner's: they have answered.
  const said = Array.isArray(v.messages) ? v.messages : [], last = said[said.length - 1];
  if (!last || Number(last.ts) > Number(row.at)) return null;
  const fresh = said.filter(m => Number(m.ts) >= Number(row.first_at));
  return { kind: 'comment', by: last.by, path: ownPath(v.at) || addressOf(v.page), words: last.text, n: Math.max(1, fresh.length), reply: said.length > fresh.length, at: row.at };
}

/** One item, under whichever name the repository's things are filed: the home name last, as an unfinished move copies there before it removes. */
async function readItem(env, names, item) {
  const { key } = keyOf(item);
  for (const name of [...names.slice(1), names[0]]) {
    const v = await env.KILN.get(key(name), 'json');
    if (v) return v;
  }
  return null;
}

/** One site whose items are due: 'sent', 'nothing' (all answered meanwhile), 'failed', 'blocked', 'no_address' or 'taken' (another run has it). */
async function oneSite(env, site, { now, names, dashboard }) {
  const db = env.kiln_cloud, gate = `${GATE}${site.site_id}`;
  const again = (ms) => noteUntil(db, gate, now + ms);
  if (!mailAddress(site.email)) { await again(DAY); return 'no_address'; }
  if (!await take(db, gate, { until: now + EVERY, now })) return 'taken';
  let told = false;
  try {
    const rows = (await db.prepare('SELECT item, first_at, at FROM waiting_items WHERE site_id = ? AND told_at IS NULL AND at > ? ORDER BY at DESC, item LIMIT ?').bind(site.site_id, now - KEEP_TRYING, READ).all())?.results || [];
    const under = await names(site.repo);
    const found = await Promise.all(rows.map(async (r) => asItStands(r, await readItem(env, under, r.item))));
    // By its time too: one that somebody added to while this was read stays.
    for (const [i, r] of rows.entries()) if (!found[i]) await db.prepare('DELETE FROM waiting_items WHERE site_id = ? AND item = ? AND at = ?').bind(site.site_id, r.item, r.at).run();
    const items = found.filter(Boolean);
    if (!items.length) { await again(0); return 'nothing'; }   // more than were read: the next run reads those
    const total = items.length + Math.max(0, Number(site.n) - rows.length);
    const first = items.find(i => i.kind === 'suggestion') || items[0];
    const mail = waitingMail({ origin: site.origin, items, total, dashboard,
      link: first.kind === 'suggestion' ? answerLink(site.origin, 'suggestions') : answerLink(site.origin, 'comments', first.path) });
    await db.prepare('UPDATE waiting_items SET told_at = ? WHERE site_id = ? AND told_at IS NULL AND at <= ?').bind(now, site.site_id, Math.max(...rows.map(r => Number(r.at)))).run();
    told = true;
    const sent = await sendMail(env, site.email, mail, { repo: site.repo, site_id: site.site_id });
    if (sent.ok) { await noteEmailSent(env, `waiting:${site.site_id}`); return 'sent'; }
    if (sent.reason === 'address blocked') return 'blocked';   // no email reaches this address: the card on the dashboard says it
    throw new Error(sent.reason);
  } catch (e) {
    if (told) await db.prepare('UPDATE waiting_items SET told_at = NULL WHERE site_id = ? AND told_at = ?').bind(site.site_id, now).run();
    await again(TRY_AGAIN);
    say('waiting_not_sent', e);
    return 'failed';
  }
}

/**
 * The five-minute run. `names(repo)`: every name a repository's things are filed under (index.js shelf); `hasAccess`:
 * whether a site may be edited now (cloud.js siteHasAccess). Answers how many sites went which way.
 */
export async function sendWaiting(env, { now = Date.now(), names = async (repo) => [repo], hasAccess = () => true } = {}) {
  const out = {};
  if (!waitingNoticesOn(env) || !customerMailOn(env)) return out;
  let due;
  try {
    due = (await env.kiln_cloud.prepare(`SELECT w.site_id, COUNT(*) AS n, s.repo, s.origin, s.status, s.access_until, ${await addressSql(env)}
      FROM waiting_items w JOIN sites s ON s.id = w.site_id JOIN accounts a ON a.id = s.account_id
      WHERE w.told_at IS NULL AND w.at > ?1 AND a.waiting_off_at IS NULL
        AND (s.status IN ('active', 'trialing') OR (s.status IN ('canceled', 'past_due') AND s.access_until > ?2))
        AND NOT EXISTS (SELECT 1 FROM gates g WHERE g.key = '${GATE}' || w.site_id AND g.until > ?2)
      GROUP BY w.site_id HAVING MAX(w.at) <= ?3 OR MIN(w.first_at) <= ?4 ORDER BY MIN(w.first_at) LIMIT ${SITES_A_RUN}`)
      .bind(now - KEEP_TRYING, now, now - QUIET, now - LATEST).all())?.results || [];
  } catch (e) { if (notReady(e)) return out; throw e; }
  const dashboard = env.CLOUD_DASHBOARD || 'https://app.kilncms.com';
  for (const site of due) {
    if (!hasAccess(site, now)) continue;
    let how = 'failed';
    try { how = await oneSite(env, site, { now, names, dashboard }); } catch (e) { say('waiting_one_failed', e); }   // one site never stops the others
    out[how] = (out[how] || 0) + 1;
  }
  return out;
}

// ─── The dashboard ───────────────────────────────────────────────────────────

/**
 * For /cloud/me: { sites: { site id: { n, suggestions (how many of them are; the rest are comments), panel, path } }, mail: whether this account gets the emails }, or null while the
 * setting is off or the database is not ready (the dashboard then shows nothing of it). `panel` and `path` are where the
 * editor opens. Never throws.
 */
export async function waitingForAccount(env, accountId) {
  if (!waitingNoticesOn(env)) return null;
  try {
    const off = (await env.kiln_cloud.prepare('SELECT waiting_off_at FROM accounts WHERE id = ?').bind(accountId).first())?.waiting_off_at;
    const rows = (await env.kiln_cloud.prepare("SELECT w.site_id, COUNT(*) AS n, SUM(w.item LIKE 's:%') AS suggestions, MAX(w.item) AS item FROM waiting_items w JOIN sites s ON s.id = w.site_id WHERE s.account_id = ? GROUP BY w.site_id").bind(accountId).all())?.results || [];
    const sites = {};
    for (const r of rows) {
      const { kind, page } = keyOf(r.item);   // 's:' sorts after 'c:': one suggestion, and the panel is Suggestions
      sites[r.site_id] = { n: Number(r.n), suggestions: Number(r.suggestions) || 0, panel: kind === 's' ? 'suggestions' : 'comments', path: kind === 's' ? '/' : addressOf(decodeURIComponent(page)) };
    }
    return { sites, mail: !off };
  } catch (e) { if (!notReady(e)) say('waiting_not_read', e); return null; }
}

/** POST /cloud/account/waiting: { on: true | false }, the owner's own switch. Answers { status, body }. */
export async function setWaitingMail(env, accountId, body, { now = Date.now() } = {}) {
  if (!waitingNoticesOn(env)) return { status: 404, body: { error: 'not found' } };
  if (typeof body?.on !== 'boolean') return { status: 400, body: { error: 'Say whether to send these emails: on, true or false.' } };
  await env.kiln_cloud.prepare('UPDATE accounts SET waiting_off_at = CASE WHEN ?1 = 1 THEN NULL ELSE COALESCE(waiting_off_at, ?2) END WHERE id = ?3').bind(body.on ? 1 : 0, now, accountId).run();
  return { status: 200, body: { ok: true, on: body.on } };
}
