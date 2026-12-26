/**
 * Anonymous usage from copies of Kiln that people install and run themselves,
 * and the public npm and GitHub numbers, one line a day (migration 0033).
 *
 * It names no one. A ping carries a random install id the copy made for
 * itself, the Kiln version, the command, the adapter, Node's major version,
 * the operating system family and, from a self-hosted service once a week,
 * rough counts in buckets. Anything else in a ping is dropped. No address is
 * written anywhere: the connection is counted only in Cloudflare's rate
 * limiter (index.js), and the count per install is kept under its random id.
 *
 * Switched off until the operator turns USAGE_RECEIVER on (engage.js): then
 * POST /usage/ping answers 404 and the daily numbers are not fetched. The
 * clean-up runs wherever there is a database, also after the switch was
 * turned off again, so that nothing is kept longer because recording stopped.
 *
 *   readPing          a body checked against the fixed lists: what may be stored, or why it is refused
 *   receivePing       one row per install per day (POST /usage/ping in index.js)
 *   runPublicNumbers  the day's npm and GitHub numbers, each source once a day (the five-minute schedule)
 *   prunePings        rows older than 400 days go (the five-minute schedule)
 *   usagePage         the operator's figures (GET /admin/cloud/usage in cloud.js)
 */
import { take } from './gates.js';
import { usageReceiverOn, notReady } from './engage.js';

export const PING_MAX_BYTES = 1024;
export const PINGS_PER_INSTALL_DAY = 24;
export const KEEP_DAYS = 400;
export const PUBLIC_DAYS = 90;
/** The daily numbers are fetched from this hour (UTC) on: npm has the day before ready by then. */
export const NUMBERS_FROM_HOUR = 8;
const DAY = 86400e3;
const HOUR = 3600e3;
const WEEKS = 12;

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,6}(-[0-9A-Za-z.]{1,20})?$/;
export const COMMANDS = Object.freeze(['create', 'update', 'worker-weekly']);
export const ADAPTERS = Object.freeze(['html', 'astro', 'react']);
export const OSES = Object.freeze(['linux', 'darwin', 'win32', 'other']);
export const BUCKETS = Object.freeze(['0', '1', '2-5', '6+']);

/** The date in UTC, YYYY-MM-DD. */
export const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (day) => Date.parse(`${day}T00:00:00Z`);

const pick = (v, list) => (typeof v === 'string' && list.includes(v) ? v : null);

/**
 * `{ ping }` with only the fields Kiln keeps, each on its fixed list, or
 * `{ error, status }`. The id, the version and the command must be right; any
 * other field that is not is left out, and so is every field not named here.
 */
export function readPing(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > PING_MAX_BYTES) return { error: 'too_large', status: 413 };
  let body;
  try { body = JSON.parse(text); } catch { return { error: 'not_json', status: 400 }; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'not_an_object', status: 400 };
  if (typeof body.id !== 'string' || !ID_RE.test(body.id)) return { error: 'id', status: 400 };
  if (typeof body.v !== 'string' || !VERSION_RE.test(body.v)) return { error: 'v', status: 400 };
  const command = pick(body.cmd, COMMANDS);
  if (!command) return { error: 'cmd', status: 400 };
  const weekly = command === 'worker-weekly';
  return {
    ping: {
      id: body.id,
      version: body.v,
      command,
      adapter: pick(body.adapter, ADAPTERS),
      node: Number.isInteger(body.node) && body.node >= 14 && body.node <= 99 ? body.node : null,
      os: pick(body.os, OSES),
      sites: weekly ? pick(body.sites, BUCKETS) : null,
      editors: weekly ? pick(body.editors, BUCKETS) : null,
      published: weekly && typeof body.published === 'boolean' ? (body.published ? 1 : 0) : null,
    },
  };
}

// A second ping the same day: the newest version, adapter and system win, a
// `create` stays the day's command, and a ping without buckets keeps them.
const UPSERT_PING = `INSERT INTO usage_pings (install_id, day, version, command, adapter, node_major, os, sites, editors, published, pings)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  ON CONFLICT(install_id, day) DO UPDATE SET
    version = excluded.version,
    command = CASE WHEN usage_pings.command = 'create' THEN 'create' ELSE excluded.command END,
    adapter = COALESCE(excluded.adapter, usage_pings.adapter),
    node_major = COALESCE(excluded.node_major, usage_pings.node_major),
    os = COALESCE(excluded.os, usage_pings.os),
    sites = COALESCE(excluded.sites, usage_pings.sites),
    editors = COALESCE(excluded.editors, usage_pings.editors),
    published = COALESCE(excluded.published, usage_pings.published),
    pings = usage_pings.pings + 1`;

/**
 * Stores a ping that readPing let through. `{ status: 204 }` when kept,
 * `{ status: 429 }` when the install has sent too many today, `{ status: 404 }`
 * while the switch is off or on a database migration 0033 has not reached.
 * It throws when the database cannot be asked otherwise (index.js answers 503).
 */
export async function receivePing(env, ping, { now = Date.now() } = {}) {
  if (!usageReceiverOn(env)) return { status: 404 };
  const db = env.kiln_cloud;
  const day = utcDay(now);
  try {
    if (!(await take(db, `usage_ping:${ping.id}:${day}`, { most: PINGS_PER_INSTALL_DAY, until: dayStart(day) + DAY, now }))) return { status: 429 };
    await db.prepare(UPSERT_PING).bind(ping.id, day, ping.version, ping.command, ping.adapter, ping.node, ping.os, ping.sites, ping.editors, ping.published).run();
    return { status: 204 };
  } catch (e) {
    if (notReady(e)) return { status: 404 };
    throw e;
  }
}

/** Rows older than 400 days go. `{ ran: false }` with no database, or one migration 0033 has not reached. */
export async function prunePings(env, { now = Date.now() } = {}) {
  if (!env?.kiln_cloud) return { ran: false };
  try {
    const r = await env.kiln_cloud.prepare('DELETE FROM usage_pings WHERE day < ?').bind(utcDay(now - KEEP_DAYS * DAY)).run();
    return { ran: true, removed: Number(r?.meta?.changes) || 0 };
  } catch (e) {
    if (notReady(e)) return { ran: false };
    throw e;
  }
}

// ── The public numbers ──

export const REPO = 'kilncms/kiln';
export const PACKAGES = Object.freeze(['@kilncms/create', 'kiln-mcp']);
/** The sources, each fetched once a day. `github:traffic` needs GITHUB_STATS_TOKEN (Administration: read). */
export const SOURCES = Object.freeze([...PACKAGES.map(p => `npm:${p}`), 'github:repo', 'github:traffic']);

const count = (n) => {
  if (!Number.isInteger(n) || n < 0) throw new Error('an answer with a number Kiln could not read');
  return n;
};
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'kiln-cloud', ...headers }, signal: AbortSignal.timeout(10_000) });
  if (!res || !res.ok) throw new Error(`${url} answered ${res ? res.status : 'nothing'}`);
  return res.json();
}

const ghHeaders = (env) => {
  const token = String(env?.GITHUB_STATS_TOKEN || '').trim();
  return token ? { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' } : { 'X-GitHub-Api-Version': '2022-11-28' };
};

/** Each source: the rows it gives ([{ day, source, n }]), or null when it cannot be asked here (no token). */
const FETCH = {
  // Each of the last seven days in one answer, so a day the schedule missed, or npm was late with, is filled in the next day.
  ...Object.fromEntries(PACKAGES.map(p => [`npm:${p}`, async () => {
    const r = await getJson(`https://api.npmjs.org/downloads/range/last-week/${p}`);
    if (!Array.isArray(r?.downloads)) throw new Error('an npm answer without days');
    return r.downloads.filter(d => isDay(d?.day)).map(d => ({ day: d.day, source: `npm:${p}`, n: count(d.downloads) }));
  }])),
  'github:repo': async (env, day) => {
    const r = await getJson(`https://api.github.com/repos/${REPO}`, ghHeaders(env));
    return [['github:stars', r?.stargazers_count], ['github:forks', r?.forks_count], ['github:issues', r?.open_issues_count]]
      .map(([source, n]) => ({ day, source, n: count(n) }));
  },
  // GitHub keeps fourteen days of traffic: every day of the answer is stored, and corrected when read again.
  'github:traffic': async (env) => {
    if (!String(env?.GITHUB_STATS_TOKEN || '').trim()) return null;
    const rows = [];
    for (const [kind, total, people] of [['views', 'github:views', 'github:viewers'], ['clones', 'github:clones', 'github:cloners']]) {
      const r = await getJson(`https://api.github.com/repos/${REPO}/traffic/${kind}?per=day`, ghHeaders(env));
      if (!Array.isArray(r?.[kind])) throw new Error(`a GitHub ${kind} answer without days`);
      for (const d of r[kind]) {
        const day = String(d?.timestamp || '').slice(0, 10);
        if (!isDay(day)) continue;
        rows.push({ day, source: total, n: count(d.count) }, { day, source: people, n: count(d.uniques) });
      }
    }
    return rows;
  },
};

const UPSERT_NUMBER = `INSERT INTO public_numbers (day, source, n, at) VALUES (?, ?, ?, ?)
  ON CONFLICT(day, source) DO UPDATE SET n = excluded.n, at = excluded.at`;

/**
 * The day's public numbers. From NUMBERS_FROM_HOUR (UTC) on, each source not
 * yet stored today is asked once; one that fails is asked again at most once
 * an hour that day. A source failing says so in one log line and the others
 * go on. Never throws for a source; throws only when the database cannot be
 * asked (the schedule's cronJob says so and goes on).
 */
export async function runPublicNumbers(env, { now = Date.now() } = {}) {
  if (!usageReceiverOn(env)) return { ran: false };
  if (new Date(now).getUTCHours() < NUMBERS_FROM_HOUR) return { ran: true, due: false };
  const db = env.kiln_cloud;
  const day = utcDay(now);
  // A database migration 0033 has not reached is asked for nothing, and nothing is fetched for it.
  try { await db.prepare('SELECT 1 AS y FROM public_numbers LIMIT 1').first(); }
  catch (e) { if (notReady(e)) return { ran: false, not_ready: true }; throw e; }
  const sources = {};
  for (const source of SOURCES) {
    const done = `public_numbers_done:${source}:${day}`;
    try {
      if (await db.prepare('SELECT 1 AS y FROM gates WHERE key = ? AND until > ?').bind(done, now).first()) { sources[source] = 'done'; continue; }
      if (!(await take(db, `public_numbers_try:${source}:${day}`, { until: Math.floor(now / HOUR) * HOUR + HOUR, now }))) { sources[source] = 'tried'; continue; }
    } catch (e) {
      if (notReady(e)) return { ran: false, not_ready: true };
      throw e;
    }
    let rows;
    try { rows = await FETCH[source](env, day); }
    catch (e) {
      console.warn(JSON.stringify({ evt: 'public_numbers_failed', source, detail: String(e?.message || e).slice(0, 160) }));
      sources[source] = 'failed';
      continue;
    }
    if (rows && rows.length) await db.batch(rows.map(r => db.prepare(UPSERT_NUMBER).bind(r.day, r.source, r.n, now)));
    await take(db, done, { until: dayStart(day) + DAY, now });
    sources[source] = rows ? rows.length : 'no_token';
  }
  return { ran: true, due: true, day, sources };
}

// ── The operator's figures ──

const tally = (rows, key, name) => {
  const m = new Map();
  for (const r of rows) if (r[key] != null) m.set(r[key], (m.get(r[key]) || 0) + 1);
  return [...m].map(([v, n]) => ({ [name]: v, n })).sort((a, b) => b.n - a.n || String(a[name]).localeCompare(String(b[name])));
};

/**
 * The last 90 days of public numbers, newest first, one object a day; and
 * from the pings: installs active this week and last week (rolling seven-day
 * windows ending today, UTC), new installs in each of the last twelve such
 * weeks, and, counting each install once by its newest row this week, the
 * versions, adapters and commands in use and the buckets of its newest weekly
 * service ping. It throws when the tables cannot be read (cloud.js says so).
 */
export async function usagePage(env, { now = Date.now() } = {}) {
  const db = env.kiln_cloud;
  const today = utcDay(now);
  const nums = (await db.prepare('SELECT day, source, n FROM public_numbers WHERE day >= ? ORDER BY day DESC, source').bind(utcDay(now - (PUBLIC_DAYS - 1) * DAY)).all())?.results || [];
  const byDay = new Map();
  for (const r of nums) {
    if (!byDay.has(r.day)) byDay.set(r.day, { day: r.day });
    byDay.get(r.day)[r.source] = Number(r.n);
  }
  const weekFrom = utcDay(now - 6 * DAY);
  const recent = (await db.prepare(`SELECT install_id, day, version, command, adapter, sites, editors, published FROM usage_pings
    WHERE day >= ? ORDER BY day DESC`).bind(utcDay(now - 13 * DAY)).all())?.results || [];
  const thisWeek = recent.filter(r => r.day >= weekFrom);
  const lastWeek = recent.filter(r => r.day < weekFrom);
  const newest = new Map(), weekly = new Map();
  for (const r of thisWeek) {
    if (!newest.has(r.install_id)) newest.set(r.install_id, r);
    if (r.sites != null && !weekly.has(r.install_id)) weekly.set(r.install_id, r);
  }
  const firsts = (await db.prepare(`SELECT first, COUNT(*) AS n FROM (SELECT MIN(day) AS first FROM usage_pings GROUP BY install_id)
    WHERE first >= ? GROUP BY first`).bind(utcDay(now - (WEEKS * 7 - 1) * DAY)).all())?.results || [];
  const newByWeek = Array.from({ length: WEEKS }, (_, k) => ({ week_ending: utcDay(now - k * 7 * DAY), n: 0 }));
  for (const f of firsts) {
    const k = Math.floor((dayStart(today) - dayStart(f.first)) / (7 * DAY));
    if (k >= 0 && k < WEEKS) newByWeek[k].n += Number(f.n);
  }
  const services = [...weekly.values()];
  return {
    today,
    public: [...byDay.values()],
    installs: {
      this_week: new Set(thisWeek.map(r => r.install_id)).size,
      last_week: new Set(lastWeek.map(r => r.install_id)).size,
      new_by_week: newByWeek,
      versions: tally([...newest.values()], 'version', 'version'),
      adapters: tally([...newest.values()], 'adapter', 'adapter'),
      commands: tally([...newest.values()], 'command', 'command'),
      sites: tally(services, 'sites', 'bucket'),
      editors: tally(services, 'editors', 'bucket'),
      published: { yes: services.filter(r => r.published === 1).length, no: services.filter(r => r.published === 0).length },
    },
  };
}

// ─── The weekly ping from a copy of the service someone runs themselves ─────
//
// Once a week, at a moment each copy picks at random within its first week (so
// that all copies do not ping at once), a self-hosted service tells Kiln its
// version and three rough counts in buckets: its sites, the people with editor
// access on them, and whether anything was published in the last 7 days. No
// name, address, repository or count more exact than a bucket leaves it.
//
// Never from Kiln's own service: a worker with the Kiln Cloud database bound
// (`kiln_cloud`, which the self-hosted setup never writes) or with the receiver
// on is Kiln's, and sends nothing. Off where USAGE_PINGS is off (0, off, false,
// no) or DO_NOT_TRACK is set. What it keeps, in its own KV: `usage:weekly`
// ({ id, next }: its random id and the moment of the next ping) and
// `usage:published` (the moment a publish last wrote it, gone by itself after
// 8 days). A publish writes that marker at most once in 7 days, so a busy site
// costs one KV write a week: Cloudflare's free plan allows only a small
// number of KV writes a day, and they belong to the editors.

export const PING_URL = 'https://auth.kilncms.com/usage/ping';
export const PING_LIMIT_MS = 1500;
const WEEK = 7 * DAY;
const PINGS_OFF = new Set(['0', 'off', 'false', 'no']);
const LIST_PAGES = 5;
const READ_SITES = 20;

/** True where this copy may send its weekly ping. */
export function weeklyPingsOn(env) {
  if (!env || !env.KILN || env.kiln_cloud || usageReceiverOn(env)) return false;
  if (PINGS_OFF.has(String(env.USAGE_PINGS ?? '').trim().toLowerCase())) return false;
  const dnt = String(env.DO_NOT_TRACK ?? '').trim().toLowerCase();
  return !dnt || dnt === '0' || dnt === 'false';
}

export const bucket = (n) => (n <= 0 ? '0' : n === 1 ? '1' : n <= 5 ? '2-5' : '6+');

const MARK_EVERY = WEEK;             // a publish rewrites the marker only once it is a week old
const MARK_KEEP_S = 8 * 86400;       // seconds: the marker goes by itself after this

/**
 * A publish on a self-hosted service, for the weekly ping's "published this
 * week". One read; a write only when the marker is missing or at least 7 days
 * old, so at most one write a week however often the site publishes. Nothing
 * at all where the weekly ping is off or on Kiln's own service. Never throws.
 */
export async function markPublished(env, { now = Date.now() } = {}) {
  try {
    if (!weeklyPingsOn(env)) return;
    const at = Date.parse(await env.KILN.get('usage:published') || '');
    if (Number.isFinite(at) && now - at < MARK_EVERY) return;
    await env.KILN.put('usage:published', new Date(now).toISOString(), { expirationTtl: MARK_KEEP_S });
  } catch { /* the publish is what matters */ }
}

async function keysUnder(kv, prefix) {
  const names = [];
  let cursor;
  for (let i = 0; i < LIST_PAGES; i++) {
    const page = await kv.list({ prefix, ...(cursor ? { cursor } : {}) });
    for (const k of page.keys || []) names.push(k.name.slice(prefix.length));
    if (page.list_complete !== false || !page.cursor) break;
    cursor = page.cursor;
  }
  return names;
}

/** The three buckets, read from this copy's own KV. */
export async function weeklyCounts(env) {
  const withPeople = await keysUnder(env.KILN, 'people:');
  const sites = new Set([...withPeople, ...await keysUnder(env.KILN, 'ebuild:')].map(r => r.toLowerCase()));
  let editors = 0;
  for (const repo of withPeople.slice(0, READ_SITES)) {
    if (editors >= 6) break;   // the top bucket: no need to read on
    const list = await env.KILN.get(`people:${repo}`, 'json').catch(() => null);
    if (Array.isArray(list)) editors += list.filter(p => p && p.role === 'editor').length;
  }
  const published = !!(await env.KILN.get('usage:published').catch(() => null));
  return { sites: bucket(sites.size), editors: bucket(editors), published };
}

/**
 * The five-minute schedule's turn: nothing until this copy's moment comes,
 * then one ping, and the next moment a week on. The moment is moved on before
 * sending, so a ping that fails is not tried again. Never throws; the send
 * gives up after 1.5 seconds. `{ ran }` says whether a ping went out.
 */
export async function weeklyPing(env, { now = Date.now(), version, fetchImpl = globalThis.fetch, random = Math.random } = {}) {
  if (!weeklyPingsOn(env)) return { ran: false, off: true };
  try {
    const had = await env.KILN.get('usage:weekly', 'json').catch(() => null);
    const id = had && ID_RE.test(had.id || '') ? had.id : crypto.randomUUID();
    if (!had || !Number.isFinite(had.next)) {
      await env.KILN.put('usage:weekly', JSON.stringify({ id, next: now + Math.floor(random() * WEEK) }));
      return { ran: false, first: true };
    }
    if (now < had.next) return { ran: false };
    const next = had.next + WEEK * Math.max(1, Math.ceil((now - had.next + 1) / WEEK));
    await env.KILN.put('usage:weekly', JSON.stringify({ id, next }));
    if (typeof version !== 'string' || !VERSION_RE.test(version)) return { ran: false };
    const body = { id, v: version, cmd: 'worker-weekly', ...await weeklyCounts(env) };
    const sent = Promise.resolve()
      .then(() => fetchImpl(PING_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(PING_LIMIT_MS) }))
      .then((res) => { try { res?.body?.cancel?.(); } catch { /* nothing to free */ } }, () => {});
    await Promise.race([sent, new Promise((resolve) => setTimeout(resolve, PING_LIMIT_MS))]);
    return { ran: true, body };
  } catch { return { ran: false }; }
}
