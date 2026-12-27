/**
 * Visitor numbers for the owner of a site: how many visits, which pages, where
 * from (migration 0046). Off for every site until its owner switches them on
 * in the dashboard.
 *
 * It is built so that nothing about a person is ever known, and not only not
 * shown. The page's small script (src/kiln.js) sends which page was opened,
 * the other site a visit came from, and whether the screen is a phone's. It
 * stores nothing in the browser and sends no id. Here that becomes a count in
 * a row for the day, and nothing else is written: no address, no browser, no
 * time of day. So two visits by one person are two visits, and nobody, Kiln
 * included, can tell that they were.
 *
 * A VISIT is a page opened from somewhere that is not the site itself: a
 * search, a link on another site, an address typed. A VIEW is any page opened.
 * A page loaded again or gone back to is not counted, and neither is anybody
 * who is signed in to edit.
 *
 * The switch is one line in the site's settings file (`visits: true`), so a
 * site whose owner never asked sends nothing at all; sites.visits_on says the
 * same here, and what comes for a site that is off is dropped.
 *
 *   takeVisit      POST /visit, from a visitor's browser: always 204, so it tells a stranger nothing
 *   readVisit      a body checked and cleaned, or null
 *   countVisit     one visit or view into the day's rows
 *   visitsPage     what the owner is shown (GET /cloud/sites/visits in cloud.js)
 *   switchVisits   the owner's switch: the line in the settings file, and the site's row
 *   forgetVisits   a site's rows, when it is removed or the owner deletes its numbers
 *   pruneVisits    rows older than KEEP_DAYS, and those of sites no longer on Kiln (the five-minute schedule)
 *
 * Nothing here ever throws into a request, but for visitsPage, whose caller
 * says so, and nothing is read or written unless VISITS is exactly "on".
 */
import { formHosts } from './forms.js';
import { connectionGroup } from './prospects.js';
import { readBodyCapped } from './body.js';
import { readSettingsFile, commitChange, withVisits, PrepareError } from './prepare.js';

export const VISIT_MAX_BYTES = 1024;
export const KEEP_DAYS = 400;
export const RANGES = Object.freeze([7, 30, 90, 364]);   // whole weeks for the last one, so the chart can draw it week by week
/** More pages opened than this in one day are not counted for a site, and the owner sees that the day is full. */
export const VIEWS_A_DAY = 100000;
/** Different names one day of a site may have, by kind. What comes after them is counted under OTHERS. */
export const NAMES_A_DAY = Object.freeze({ page: 300, from: 150, on: 2 });
export const OTHERS = '*';
/** Pages one connection may open on one site in a minute and have counted. A household or an office stays under it; a script that makes up visits does not. */
export const VIEWS_A_MINUTE = 30;
const SITE_KEPT_MS = 5 * 60 * 1000, NONE_KEPT_MS = 60 * 1000, SITES_KEPT = 500;
const DAY = 24 * 3600 * 1000;
const REPO = /^[A-Za-z0-9][\w-]{0,99}\/(?!\.{1,2}$)[\w.-]{1,100}$/;
const HOST = /^(?=.{1,100}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,61}$/;
const TAG = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
// Programs that open pages and are nobody's visit. Those that say so in their name, which is most that run a page's scripts.
const ROBOT = /bot\b|bot[/;]|crawl|spider|slurp|headless|lighthouse|preview|prerender|monitor|pingdom|uptime|phantomjs|puppeteer|playwright|facebookexternalhit|embedly|google-inspectiontool|chrome-lighthouse/i;

export const visitsOn = (env) => String(env?.VISITS || '').trim() === 'on' && !!env?.kiln_cloud;

/** The day it is in `zone`, as 2026-12-26. In UTC where the zone is no zone. */
export function dayIn(zone, at = Date.now()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at)); }
  catch { return new Date(at).toISOString().slice(0, 10); }
}
const dayPlus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** Is this a time zone? The owner's browser says which one it is in. */
export const zoneOr = (zone, or = 'America/New_York') => {
  if (typeof zone !== 'string' || !/^[A-Za-z0-9_+/-]{1,60}$/.test(zone)) return or;
  try { new Intl.DateTimeFormat('en-CA', { timeZone: zone }); return zone; } catch { return or; }
};

/** Could this name a person, or open something of theirs? An email address, a long number, a key. Such a part of an address is never kept. */
const private_ = (s) => /@/.test(s) || /\d{9,}/.test(s) || /[0-9a-f]{16,}/i.test(s) || /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i.test(s) || /^(?=.*\d)(?=.*[a-z])[a-z\d~+=.%]{24,}$/i.test(s);

/** A page's address as one name: /about.html, /about/ and /about/index.html are /about. Null for what is no address. */
export function pageName(v) {
  if (typeof v !== 'string' || !v.startsWith('/') || v.length > 600) return null;
  let p = v.split(/[?#]/)[0];
  try { p = decodeURIComponent(p); } catch { /* left as it came */ }
  p = p.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\/{2,}/g, '/')
    .replace(/(^|\/)index\.html?$/i, '$1').replace(/\.html?$/i, '').replace(/\/+$/, '').split('/').map(s => (private_(s) ? '…' : s)).join('/');
  return [...(p || '/')].slice(0, 120).join('');
}

/** The body a page sends, checked: { repo, page, visit, from, on }, or null. Anything else in it is dropped. */
export function readVisit(text) {
  let b;
  try { b = JSON.parse(text); } catch { return null; }
  if (!b || typeof b !== 'object' || Array.isArray(b) || typeof b.repo !== 'string' || !REPO.test(b.repo)) return null;
  const page = pageName(b.path);
  if (!page) return null;
  const host = typeof b.from === 'string' ? b.from.toLowerCase().replace(/^(?:www|m|l|lm|out|amp)\./, '') : '';
  const tag = typeof b.tag === 'string' && TAG.test(b.tag.trim()) && !private_(b.tag) ? b.tag.trim() : '';
  return { repo: b.repo, page, visit: b.first === true, from: tag || (HOST.test(host) ? host : ''), on: b.phone === true ? 'phone' : 'computer' };
}

// Which site a visit is for, by its repository and the address the browser says it is on. Kept for some minutes, so
// that a busy site does not ask the database for the same answer at every page. Only what is needed is kept.
const sites = new Map();
export const forgetKnownSites = () => sites.clear();   // for tests, and after the switch is used on this instance

async function siteFor(env, repo, host, hasAccess, now) {
  const key = `${host}\n${repo.toLowerCase()}`, had = sites.get(key);
  if (had && had.until > now) return had.site;
  let site = null;
  const named = async (name) => (await env.kiln_cloud.prepare(
    'SELECT id, origin, status, access_until, visits_zone FROM sites WHERE lower(repo) = lower(?) AND visits_on IS NOT NULL ORDER BY created_at LIMIT 5').bind(name).all()).results || [];
  let rows = await named(repo);
  // A site whose settings file still has the name its repository had before: the records say what it is called now (rname, rid in index.js).
  if (!rows.length) {
    const id = (await env.KILN.get(`rname:${repo.toLowerCase()}`, 'json'))?.id, called = id && (await env.KILN.get(`rid:${id}`, 'json'))?.name;
    if (typeof called === 'string' && called.toLowerCase() !== repo.toLowerCase()) rows = await named(called);
  }
  for (const r of rows) {
    if (!hasAccess(r, now) || !(await formHosts(env.kiln_cloud, r.id, r.origin)).includes(host)) continue;
    site = { id: r.id, zone: r.visits_zone || 'UTC' };
    break;
  }
  if (sites.size >= SITES_KEPT) sites.delete(sites.keys().next().value);
  sites.set(key, { site, until: now + (site ? SITE_KEPT_MS : NONE_KEPT_MS) });
  return site;
}

const ONE_DAY = `INSERT INTO visit_days (site_id, day, visits, views) VALUES (?, ?, ?, 1)
  ON CONFLICT (site_id, day) DO UPDATE SET visits = visits + excluded.visits, views = views + 1`;
// The name is counted as it is while it has a row already or there is room for one more, and under OTHERS after that.
const ONE_PART = `INSERT INTO visit_parts (site_id, day, kind, name, n)
  SELECT ?1, ?2, ?3, CASE WHEN EXISTS (SELECT 1 FROM visit_parts WHERE site_id = ?1 AND day = ?2 AND kind = ?3 AND name = ?4)
    OR (SELECT COUNT(*) FROM visit_parts WHERE site_id = ?1 AND day = ?2 AND kind = ?3) < ?5 THEN ?4 ELSE '${OTHERS}' END, 1
  WHERE true
  ON CONFLICT (site_id, day, kind, name) DO UPDATE SET n = n + 1`;

/** One page opened, into the day's rows. True when it was counted. */
export async function countVisit(env, site, visit, now = Date.now()) {
  const db = env.kiln_cloud, day = dayIn(site.zone, now);
  const had = await db.prepare('SELECT views FROM visit_days WHERE site_id = ? AND day = ?').bind(site.id, day).first();
  if (Number(had?.views) >= VIEWS_A_DAY) return false;
  const part = (kind, name) => db.prepare(ONE_PART).bind(site.id, day, kind, name, NAMES_A_DAY[kind]);
  await db.batch([
    db.prepare(ONE_DAY).bind(site.id, day, visit.visit ? 1 : 0),
    part('page', visit.page),
    ...(visit.visit ? [part('from', visit.from), part('on', visit.on)] : []),
  ]);
  return true;
}

// Any page may read it, because it says nothing: without that a browser would write an error in the page's console.
const nothing = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });

/**
 * POST /visit. The answer is always the same empty one: whether the site
 * exists, is on, or was counted is nobody's business. The connection is
 * counted in Cloudflare's rate limiter for a minute and written nowhere.
 */
export async function takeVisit(request, env, { hasAccess, address = '', now = Date.now() } = {}) {
  try {
    if (!visitsOn(env) || request.method !== 'POST') return nothing();
    let host = '';
    try { host = new URL(request.headers.get('Origin') || '').host.toLowerCase(); } catch { return nothing(); }
    const agent = request.headers.get('User-Agent') || '';
    if (!host || !agent || ROBOT.test(agent)) return nothing();
    const limiter = env.RL_ROOMY || env.RL;
    if (limiter && !(await limiter.limit({ key: `visit:${connectionGroup(address)}` })).success) return nothing();
    const got = await readBodyCapped(request, VISIT_MAX_BYTES);
    const visit = got.tooLarge ? null : readVisit(got.text);
    if (!visit) return nothing();
    const site = await siteFor(env, visit.repo, host, hasAccess, now);
    if (site && hereOften(`${connectionGroup(address)}\n${site.id}`, now)) return nothing();
    if (site) await countVisit(env, site, visit, now);
  } catch (e) { say('visit_not_counted', e); }
  return nothing();
}
// How many views each connection had counted on each site in the minute that runs. It is kept in the memory of this copy
// of the service and nowhere else, and is gone with the minute: the privacy page says no address is written down.
let minute = 0, seen = new Map();
export const forgetConnections = () => { minute = 0; seen = new Map(); };   // for tests
function hereOften(key, now) {
  const m = Math.floor(now / 60e3);
  if (m !== minute || seen.size > 5000) { minute = m; seen = new Map(); }
  const n = (seen.get(key) || 0) + 1;
  seen.set(key, n);
  return n > VIEWS_A_MINUTE;
}
function say(evt, e) { try { console.warn(JSON.stringify({ evt, detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ } }

/**
 * The numbers of one site for the last `days` days, today among them:
 * { on, since, zone, days, series: [{ day, visits, views }], visits, views,
 *   before, pages, from, phone, full }.
 * `before` is the visits of as many days before those, or null when the
 * numbers do not reach back that far. A day with nothing is there with zeros.
 * It throws when the tables cannot be read.
 */
export async function visitsPage(env, siteId, { days = 30, now = Date.now() } = {}) {
  const db = env.kiln_cloud, many = RANGES.includes(Number(days)) ? Number(days) : 30;
  const row = await db.prepare('SELECT visits_on, visits_zone FROM sites WHERE id = ?').bind(siteId).first();
  const zone = row?.visits_zone || 'America/New_York', today = dayIn(zone, now), first = dayPlus(today, 1 - many), earlier = dayPlus(first, -many);
  const [all, oldest, pages, from, on] = await db.batch([
    db.prepare('SELECT day, visits, views FROM visit_days WHERE site_id = ? AND day >= ? AND day <= ? ORDER BY day').bind(siteId, earlier, today),
    db.prepare('SELECT MIN(day) AS day FROM visit_days WHERE site_id = ?').bind(siteId),
    ...[['page', 12], ['from', 12], ['on', 2]].map(([kind, n]) => db.prepare(
      'SELECT name, SUM(n) AS n FROM visit_parts WHERE site_id = ? AND kind = ? AND day >= ? AND day <= ? GROUP BY name ORDER BY n DESC, name LIMIT ?').bind(siteId, kind, first, today, n)),
  ]);
  const rows = (r) => (r?.results || []).map(x => ({ ...x }));
  const by = new Map(rows(all).map(r => [r.day, r])), series = [];
  for (let d = first; d <= today; d = dayPlus(d, 1)) series.push({ day: d, visits: Number(by.get(d)?.visits) || 0, views: Number(by.get(d)?.views) || 0 });
  const sum = (list, k) => list.reduce((n, r) => n + (Number(r[k]) || 0), 0), start = rows(oldest)[0]?.day || null;
  const devices = Object.fromEntries(rows(on).map(r => [r.name, Number(r.n)])), counted = (devices.phone || 0) + (devices.computer || 0);
  return {
    on: Number(row?.visits_on) > 0, since: start, zone, days: many, series,
    visits: sum(series, 'visits'), views: sum(series, 'views'),
    before: start && start <= earlier ? sum(rows(all).filter(r => r.day < first), 'visits') : null,
    pages: rows(pages), from: rows(from), phone: counted ? (devices.phone || 0) / counted : null,
    full: series.some(d => d.views >= VIEWS_A_DAY),
  };
}

const SWITCHED = { on: 'Kiln: count the visits to this site', off: 'Kiln: stop counting the visits to this site' };

/** The sentence a person reads when the switch could not be used. */
export function visitsSentence(code, { repo = 'the repository', branch = 'main', on = true } = {}) {
  const so = on ? 'Nothing is counted yet.' : 'Nothing is counted any more, but the site’s pages still ask.';
  switch (code) {
    case 'no_settings': return `Kiln found no settings file (assets/kiln-config.js) in ${repo}. Add Kiln to the site first, then try again. ${so}`;
    case 'settings': return `Kiln could not tell where its line belongs in the settings file of this site. ${so}`;
    case 'protected': return `The ${branch} branch of ${repo} does not take a direct change, because it is protected. ${so}`;
    case 'no_access': return `The Kiln app is not installed on ${repo}, or it was removed. ${so}`;
    case 'moved': return `The site changed while Kiln was working on it. Please try again. ${so}`;
    default: return `GitHub did not answer just now. Please try again in a minute. ${so}`;
  }
}

/**
 * The owner's switch. On: the line goes into the site's settings file, then
 * the row says so. Off: the row first, so that counting ends at once whatever
 * GitHub says, then the line. Answers { ok, commit? } or { ok: false, code, branch? }.
 */
export async function switchVisits(env, { site, token, on, zone = null, author = null, now = Date.now() }) {
  const db = env.kiln_cloud;
  const mark = () => (on
    ? db.prepare('UPDATE sites SET visits_on = COALESCE(visits_on, ?), visits_zone = COALESCE(visits_zone, ?) WHERE id = ?').bind(now, zoneOr(zone), site.id).run()
    : db.prepare('UPDATE sites SET visits_on = NULL WHERE id = ?').bind(site.id).run());
  if (!on) { await mark(); forgetKnownSites(); }
  let file = null;
  try {
    file = await readSettingsFile({ token, repo: site.repo });
    if (file.state === 'missing' || file.state === 'empty') return { ok: false, code: 'no_settings' };
    if (file.state !== 'ok') return { ok: false, code: file.state === 'not_text' ? 'settings' : file.state };
    const out = withVisits(file.text, on);
    if (out.state === 'unknown') return { ok: false, code: 'settings' };
    let commit = null;
    if (out.state === 'done') {
      const done = await commitChange({ token, repo: site.repo, branch: file.branch, head: file.head, treeSha: file.treeSha,
        texts: [{ path: file.path, mode: file.mode, text: out.text }], message: on ? SWITCHED.on : SWITCHED.off, author });
      commit = { sha: done.sha, url: done.url };
    }
    if (on) { await mark(); forgetKnownSites(); }
    return { ok: true, commit };
  } catch (e) {
    const code = e instanceof PrepareError ? e.code : 'github';
    say('visits_switch_failed', e instanceof PrepareError ? `${code} ${e.detail || ''}` : e);
    return { ok: false, code, branch: file?.branch };
  }
}

/** A site's numbers go. `true` when they did. Never throws: a removal goes on whatever happens here. */
export async function forgetVisits(env, siteId) {
  if (!visitsOn(env) || !siteId) return false;
  try {
    await env.kiln_cloud.batch(['visit_days', 'visit_parts'].map(t => env.kiln_cloud.prepare(`DELETE FROM ${t} WHERE site_id = ?`).bind(String(siteId))));
    return true;
  } catch (e) { say('visits_not_removed', e); return false; }
}

/** Days older than KEEP_DAYS go, and so do the rows of a site no longer on Kiln. It reads every row, so once a day does (the run at 08:00 UTC). It throws when the database cannot be asked; cronJob says so. */
export async function pruneVisits(env, { now = Date.now() } = {}) {
  const at = new Date(now);
  if (!visitsOn(env) || at.getUTCHours() !== 8 || at.getUTCMinutes() >= 5) return { ran: false };
  const old = dayIn('UTC', now - KEEP_DAYS * DAY);
  await env.kiln_cloud.batch(['visit_days', 'visit_parts'].map(t => env.kiln_cloud.prepare(`DELETE FROM ${t} WHERE day < ? OR site_id NOT IN (SELECT id FROM sites)`).bind(old)));
  return { ran: true };
}
