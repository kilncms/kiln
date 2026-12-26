/**
 * Whose site an address is.
 *
 * Anyone may add a site for a trial and type an address for it, and nothing asks for proof: the address may be a
 * customer's own, one their site answers at as well (its pages.dev address, its www). For most of what Kiln does that is
 * harmless, because what a person may do is tied to the repository. Two things go by the address, and they are here:
 *
 *   addressOfAnother   may this address be typed for this site? Not when it is one Kiln itself gave another site, or
 *                      another site's own domain, or on another site's row
 *   siteAnswersFor     is what answers at this address, for certain, the site of this repository? Asked before a
 *                      sign-in is handed to a site's members gate, which only says its address and believes the answer
 */
import { visit } from './sitecheck.js';

/** Sites this service knew before there were rows for them: address → repository. */
export const STATIC_SITES = { 'https://npu-i-site.pages.dev': 'NPU-I/npu-i' };

const low = (s) => String(s || '').trim().toLowerCase();
const hostOf = (origin) => { try { return new URL(origin).host.toLowerCase(); } catch { return ''; } };
const bare = (host) => host.replace(/^www\./, '');

/** The repository of the site Kiln itself put at this address: a hosted site's temporary address, or its own domain once live. */
async function hostedAt(env, origin) {
  const host = hostOf(origin);
  if (!host) return null;
  for (const [sql, ...of] of [
    ['SELECT s.id, s.repo FROM hosting h JOIN sites s ON s.id = h.site_id WHERE h.url = ? LIMIT 1', origin],
    ["SELECT s.id, s.repo FROM domains d JOIN sites s ON s.id = d.site_id WHERE d.state = 'live' AND d.name IN (?, ?) LIMIT 1", host, bare(host)],   // not one that has left (put_away): its owner may use it anywhere
  ]) {
    try { const row = await env.kiln_cloud.prepare(sql).bind(...of).first(); if (row) return row; }
    catch { /* a database the table has not reached: nothing is hosted from it */ }
  }
  return null;
}

/**
 * Does this address belong to another site than `siteId` (null: a site that is being added) of the repository `repo`?
 * An address under the name of Kiln's own hosting is only ever given by the hosting (`given`), so it is nobody's to type.
 */
export async function addressOfAnother(env, origin, { siteId = null, repo = '', given = false } = {}) {
  if (await env.kiln_cloud.prepare('SELECT id FROM sites WHERE origin = ? AND id <> ?').bind(origin, String(siteId || '')).first()) return true;
  if (STATIC_SITES[origin] && low(STATIC_SITES[origin]) !== low(repo)) return true;
  const hosted = await hostedAt(env, origin);
  if (hosted) return hosted.id !== siteId;
  const ours = given ? '' : low(env.HOSTING_SUBDOMAIN);
  return !!ours && hostOf(origin).endsWith(`.${ours}.workers.dev`);
}

const CONFIG_AT = '/assets/kiln-config.js';
const COMMENTS = /\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/[^\n]*/g;
const repoIn = (text) => /\brepo['"]?\s*:\s*['"`]([\w.-]+\/[\w.-]+)['"`]/.exec(String(text || '').replace(COMMENTS, ''))?.[1] || null;

/** The repository the site at `origin` names in its own settings file, or null when none can be read there. */
async function repoNamedAt(origin) {
  const read = async (path) => { const got = await visit(`${origin}${path}`, { read: true }); return got && !got.problem && got.status === 200 ? String(got.text || '') : ''; };
  const usual = repoIn(await read(CONFIG_AT));
  if (usual) return usual;
  // The file may live in another folder: the sign-in page says where, as an address on the same site.
  const at = /<script[^>]+src=["']?([^"'\s>]*kiln-config\.js)/i.exec(await read('/kiln'))?.[1];
  if (!at) return null;
  try { const u = new URL(at, `${origin}/kiln`); return u.origin === origin && u.pathname !== CONFIG_AT ? repoIn(await read(u.pathname)) : null; }
  catch { return null; }
}

/**
 * True when the site that answers at `origin` is the site of `repo`. What Kiln hosts, and what is on the list above, it
 * knows. Any other site is asked: its settings file, which only the people who can change the site can write, names its
 * repository. A site that cannot be asked, or names another, gets no. `same(a, b)` says whether two names are one
 * repository (a renamed one is). A service with no Kiln Cloud has one owner's sites and nobody to keep apart.
 */
export async function siteAnswersFor(env, origin, repo, same = async (a, b) => low(a) === low(b)) {
  if (!env.kiln_cloud) return true;
  const known = STATIC_SITES[origin] || (await hostedAt(env, origin))?.repo || await repoNamedAt(origin);
  return !!known && (low(known) === low(repo) || !!(await same(known, repo)));
}
