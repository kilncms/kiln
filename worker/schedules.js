/**
 * What is waiting to be published at a time somebody chose: sched:<id> in KV.
 *
 * All sites' schedules lie under one prefix, and KV can only list keys. So each one carries a note beside it (KV
 * metadata, which a listing brings along): whose it is, when it is due and who made it. A look at all of them then
 * reads only the ones it is about. Without the note every look read every site's schedules, and enough of them from one
 * site would have used up the calls a request or a five-minute run may make, and stopped everybody's.
 */
import { STATIC_SITES } from './whose-address.js';

/** The most one site can have waiting. */
export const SCHEDULES_A_SITE = 100;
/** The most one five-minute run publishes; what is left goes out in the next. */
export const SCHEDULES_A_RUN = 60;
/** How many sites one run asks about; a site whose plan has ended is held and costs one question, not a publish. */
export const SITES_A_RUN = 150;
/** Schedules stored before they had a note are read to know whose they are: so many in one look. */
const UNNOTED_A_LOOK = 200;

const GH = 'https://api.github.com';
const noted = (m) => !!m && typeof m.repo === 'string' && Number.isFinite(m.at);

/** Stores a schedule with its note. `keep` is how long it lives ({ expirationTtl } or { expiration }). */
export async function putSchedule(env, key, v, keep) {
  await env.KILN.put(key, JSON.stringify(v), { ...keep, metadata: { repo: v.repo, at: Number(v.at) || 0, ...(v.byEmail && { by: String(v.byEmail).slice(0, 254) }) } });
}

/**
 * Every stored schedule, by its note: { all: [{ key, name, repo, at, by, v? }], missed }. `key` is the listing's entry
 * (its expiry), `v` the record itself where it had to be read. `missed`: there were more without a note than one look reads.
 */
export async function schedulesNoted(env) {
  const all = [];
  let cursor, read = 0, missed = false;
  do {
    const page = await env.KILN.list({ prefix: 'sched:', cursor });
    for (const k of page.keys) {
      if (noted(k.metadata)) { all.push({ key: k, name: k.name, repo: k.metadata.repo, at: k.metadata.at, by: k.metadata.by }); continue; }
      if (read >= UNNOTED_A_LOOK) { missed = true; continue; }
      read++;
      const v = await env.KILN.get(k.name, 'json');
      if (v) all.push({ key: k, name: k.name, repo: v.repo, at: Number(v.at) || 0, by: v.byEmail, v });
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return { all, missed };
}

/** The record of one of them, read now when it was not yet. Null when it is gone. */
export const scheduleOf = async (env, s) => s.v || await env.KILN.get(s.name, 'json');

/**
 * The due ones in the order they go out: one of each site in turn, each site's own earliest first, and the sites in no
 * fixed order. So a site with a hundred due at once delays its own, and the same site is not last every time.
 */
export function inTurns(due, random = Math.random) {
  const by = new Map();
  for (const s of due) by.set(s.repo, [...(by.get(s.repo) || []), s]);
  const sites = [...by.values()].map(list => ({ list: list.sort((a, b) => a.at - b.at), r: random() })).sort((a, b) => a.r - b.r).map(x => x.list);
  const out = [];
  for (let i = 0; sites.some(list => i < list.length); i++) for (const list of sites) if (i < list.length) out.push(list[i]);
  return out;
}

/** Is this repository one of the sites this service knew before there were rows for them? */
export const listedByName = (repo) => Object.values(STATIC_SITES).some(r => r.toLowerCase() === String(repo || '').toLowerCase());

/**
 * May the person who scheduled this with their GitHub sign-in still change the repository? They could when they set it,
 * and a schedule goes out with the service's own token, so GitHub is asked again. True or false, or null when GitHub
 * cannot say now. A person who changed their GitHub name is found by their number.
 */
export async function stillMayPush(headers, repo, gh) {
  const ask = async (login) => {
    const r = await fetch(`${GH}/repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`, { headers });
    if (r.status === 404) return 'nobody';
    if (!r.ok) return null;
    const got = await r.json().catch(() => null);
    if (!got) return null;
    if (got.user && Number.isInteger(got.user.id) && got.user.id !== gh.id) return 'nobody';   // the name is somebody else's now
    return got.permission === 'admin' || got.permission === 'write';
  };
  const first = await ask(gh.login);
  if (first !== 'nobody') return first;
  const who = await fetch(`${GH}/user/${Number(gh.id)}`, { headers });
  if (who.status === 404) return false;
  if (!who.ok) return null;
  const login = (await who.json().catch(() => null))?.login;
  if (typeof login !== 'string' || login.toLowerCase() === String(gh.login).toLowerCase()) return false;
  const again = await ask(login);
  return again === 'nobody' ? false : again;
}
