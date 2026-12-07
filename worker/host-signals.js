/**
 * Host signals: whether a person's own host publishes their site from GitHub.
 *
 * On Kiln Cloud a site's own host (Netlify, Vercel, GitHub Pages, Cloudflare)
 * publishes it from its GitHub repository. Kiln cannot see the host, but most
 * hosts leave marks on the commits they publish: a GitHub Deployment with its
 * statuses (Netlify, Vercel, GitHub Pages) and commit statuses (Netlify,
 * Vercel). These are read here with the app's installation token, which may
 * read both (deployments: read, statuses: read). Cloudflare Pages and Workers
 * Builds report with check runs, which the app may not read, so a site that
 * Cloudflare publishes usually shows nothing here.
 *
 * Reading writes nothing, anywhere (noteMade, below, records Kiln's own
 * commits when they are made, and is the one write). A refusal from GitHub, or GitHub
 * not answering, is `unknown`, never an error for the person. Answers are kept
 * for a short while in this worker's own memory, per repository and commits,
 * so a screen that asks every few seconds does not ask GitHub every time.
 *
 * The names of hosts: netlify, vercel, github_pages, cloudflare, other.
 * States of a host on a commit: pending, in_progress, success, failure, error,
 * and unknown (a deployment whose state GitHub would not say).
 */

const GH = 'https://api.github.com';
const UA = 'kiln-cloud';

export const HOST_NAMES = Object.freeze(['netlify', 'vercel', 'github_pages', 'cloudflare', 'other']);

/** Each host's own how-to for publishing a site from a GitHub repository. Kiln points to it; it never sets a host up. */
export const HOST_GUIDES = Object.freeze({
  netlify: 'https://docs.netlify.com/deploy/create-deploys/',
  vercel: 'https://vercel.com/docs/git',
  github_pages: 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site',
  cloudflare: 'https://developers.cloudflare.com/pages/configuration/git-integration/',
});

/** Hosts whose marks the app cannot read (check runs): seeing nothing says nothing about them. */
export const CANNOT_SEE = Object.freeze(['cloudflare']);

/** With no mark at all this long after Kiln's commit, the host is probably not publishing from GitHub. */
export const QUIET_AFTER_MS = 3 * 60 * 1000;
/** A host still working on (or not yet started on) Kiln's commit this long after it: stalled. */
export const STALLED_AFTER_MS = 20 * 60 * 1000;

// Where a link to a host's log may point: the known hosts' own domains, and GitHub's.
const DOMAINS = [
  ['netlify', ['netlify.app', 'netlify.com']],
  ['vercel', ['vercel.app', 'vercel.com']],
  ['github_pages', ['github.io']],
  ['cloudflare', ['pages.dev', 'workers.dev', 'cloudflare.com']],
  [null, ['github.com']],
];
const LINK_DOMAINS = DOMAINS.flatMap(([, d]) => d);
const onDomain = (host, d) => host === d || host.endsWith(`.${d}`);

/** An https address on a known host's domain or GitHub's, or null. */
export function safeLink(text) {
  if (typeof text !== 'string' || !text || text.length > 600) return null;
  let u; try { u = new URL(text); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  return LINK_DOMAINS.some(d => onDomain(host, d)) ? u.href : null;
}

function hostOfLink(text) {
  let host; try { host = new URL(String(text)).hostname.toLowerCase(); } catch { return null; }
  for (const [name, ds] of DOMAINS) if (name && ds.some(d => onDomain(host, d))) return name;
  return null;
}

/** Which host made a deployment: its environment, the app that made it, then where its links point. */
export function deploymentHost(d, latest = null) {
  const env = String(d?.environment || '').toLowerCase();
  const by = String(d?.creator?.login || '').toLowerCase();
  if (env === 'github-pages' || by === 'github-pages[bot]') return 'github_pages';
  if (by.startsWith('netlify')) return 'netlify';
  if (by.startsWith('vercel')) return 'vercel';
  if (by.startsWith('cloudflare')) return 'cloudflare';
  for (const link of [latest?.environment_url, latest?.target_url, latest?.log_url, d?.payload?.web_url]) {
    const h = link ? hostOfLink(link) : null;
    if (h) return h;
  }
  if (/netlify/.test(env)) return 'netlify';
  if (/vercel/.test(env)) return 'vercel';
  if (/cloudflare/.test(env)) return 'cloudflare';
  return 'other';
}

/** Which host left a commit status, or null for a status that is not a host's (a test run, a code check). */
export function statusHost(s) {
  const ctx = String(s?.context || '').toLowerCase();
  if (ctx.startsWith('netlify')) return 'netlify';
  if (ctx.startsWith('vercel')) return 'vercel';
  if (ctx.includes('cloudflare')) return 'cloudflare';
  if (ctx.includes('github pages') || ctx.startsWith('pages build')) return 'github_pages';
  return s?.target_url ? hostOfLink(s.target_url) : null;
}

const DEPLOY_STATES = { success: 'success', inactive: 'success', failure: 'failure', error: 'error', in_progress: 'in_progress', queued: 'pending', pending: 'pending' };
const STATUS_STATES = { success: 'success', failure: 'failure', error: 'error', pending: 'pending' };
const when = (t) => { const n = Date.parse(t || ''); return Number.isFinite(n) ? n : null; };
const short = (t) => (typeof t === 'string' && t ? t.slice(0, 80) : null);

async function ask(token, path, fetchImpl) {
  try {
    const r = await fetchImpl(`${GH}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
    if (!r || !r.ok) return { ok: false };
    return { ok: true, data: await r.json() };
  } catch { return { ok: false }; }
}

const repoPath = (repo) => String(repo).split('/').map(encodeURIComponent).join('/');

/**
 * The marks hosts left on these commits (newest first). Deployments are read
 * once for the repository and matched to the commits; each matched deployment's
 * newest status is read for the newest deployment of each environment (at most
 * four); commit statuses are read for the newest commit, then for older ones
 * only while nothing has been seen. Answers { bySha, failed }.
 */
async function readMarks({ token, repo, shas, fetchImpl }) {
  const p = repoPath(repo);
  const bySha = Object.fromEntries(shas.map(s => [s, []]));
  let failed = false;
  const deps = await ask(token, `/repos/${p}/deployments?per_page=50`, fetchImpl);
  if (!deps.ok || !Array.isArray(deps.data)) failed = true;
  else {
    const picked = [];
    const seen = new Set();
    for (const sha of shas) {
      for (const d of deps.data) {
        if (d?.sha !== sha) continue;
        const key = `${sha}|${String(d.environment || '')}`;
        if (seen.has(key)) continue;   // GitHub lists the newest first: the newest of each environment is the one that counts
        seen.add(key);
        if (picked.length < 4) picked.push(d);
      }
    }
    await Promise.all(picked.map(async (d) => {
      const st = await ask(token, `/repos/${p}/deployments/${encodeURIComponent(d.id)}/statuses?per_page=1`, fetchImpl);
      const latest = st.ok && Array.isArray(st.data) ? st.data[0] || null : null;
      const state = !st.ok || !Array.isArray(st.data) ? 'unknown' : latest ? (DEPLOY_STATES[latest.state] || 'unknown') : 'pending';
      bySha[d.sha].push({
        host: deploymentHost(d, latest), state, via: 'deployment', name: short(d.environment),
        at: when(latest?.created_at) || when(d.updated_at) || when(d.created_at),
        url: safeLink(latest?.log_url) || safeLink(latest?.target_url) || safeLink(latest?.environment_url) || null,
      });
    }));
  }
  for (const [i, sha] of shas.entries()) {
    if (i > 0 && Object.values(bySha).some(l => l.length)) break;
    const st = await ask(token, `/repos/${p}/commits/${encodeURIComponent(sha)}/status`, fetchImpl);
    if (!st.ok || !Array.isArray(st.data?.statuses)) { failed = true; continue; }
    for (const s of st.data.statuses) {
      const host = statusHost(s);
      if (!host) continue;
      bySha[sha].push({ host, state: STATUS_STATES[s.state] || 'unknown', via: 'status', name: short(s.context), at: when(s.updated_at) || when(s.created_at), url: safeLink(s.target_url) });
    }
  }
  for (const l of Object.values(bySha)) l.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { bySha, failed };
}

// Kept in this worker's memory for a short while: per repository and commits. Unknown answers are not kept.
const kept = new Map();
const KEEP_MAX = 500;
function remembered(key, ms, now) {
  const hit = kept.get(key);
  return hit && now - hit.at < ms ? hit.value : null;
}
function remember(key, value, now) {
  if (kept.size >= KEEP_MAX) kept.delete(kept.keys().next().value);
  kept.set(key, { at: now, value });
  return value;
}
/** For tests: forget every kept answer. */
export function forgetHostSignals() { kept.clear(); }

/**
 * The one thing this file writes: Kiln's own recent commits on a site's
 * repository (adding Kiln, the character-set line, the first pass), so the
 * waiting step knows which commit to ask about and how long ago it was made.
 * KV `kilnmade:<site id>`, the newest three, for two weeks. Never throws.
 */
const MADE_TTL = 14 * 86400;
export async function noteMade(env, siteId, sha, step, now = Date.now()) {
  if (!siteId || typeof sha !== 'string' || !/^[0-9a-f]{7,64}$/i.test(sha)) return;
  try {
    const key = `kilnmade:${siteId}`;
    let list = [];
    try { list = JSON.parse(await env.KILN.get(key) || '[]'); } catch { list = []; }
    if (!Array.isArray(list)) list = [];
    list = [{ sha, at: now, step: step || null }, ...list.filter(m => m && m.sha !== sha)].slice(0, 3);
    await env.KILN.put(key, JSON.stringify(list), { expirationTtl: MADE_TTL });
  } catch { /* the commit stands; the waiting step falls back to what the site's row records */ }
}

/** Kiln's recent commits on a site's repository, newest first: the KV record, else the site's row (prepared_commit, firstpass_commit). */
export async function madeFor(env, siteId) {
  try {
    const list = JSON.parse(await env.KILN.get(`kilnmade:${siteId}`) || '[]');
    if (Array.isArray(list) && list.length) return list;
  } catch { /* read the row instead */ }
  try {
    const r = await env.kiln_cloud.prepare('SELECT prepared_commit, prepared_at, firstpass_commit, firstpass_at FROM sites WHERE id = ?').bind(siteId).first();
    const out = [];
    if (r?.firstpass_commit) out.push({ sha: r.firstpass_commit, at: Number(r.firstpass_at) || null, step: 'first_pass' });
    if (r?.prepared_commit) out.push({ sha: r.prepared_commit, at: Number(r.prepared_at) || null, step: 'kiln_added' });
    return out.sort((a, b) => (b.at || 0) - (a.at || 0));
  } catch { return []; }
}

/** One line per host, the newest mark of each: what a screen shows. */
function perHost(marks) {
  const out = new Map();
  for (const m of marks) if (!out.has(m.host)) out.set(m.host, { host: m.host, state: m.state, at: m.at, url: m.url, via: m.via, name: m.name });
  return [...out.values()];
}

/**
 * Before a GitHub site is added: has a host published from this repository's
 * default branch lately? Reads its last five commits. Answers
 *   { state: 'seen', hosts: [...] }  a host left marks (named in `hosts`)
 *   { state: 'none', hosts: [], cannot_see: ['cloudflare'] }  no deployments or host statuses on recent commits
 *   { state: 'unknown', hosts: [] }  GitHub did not say (refused, down, or an empty repository)
 * Never throws.
 */
export async function publishingLook({ token, repo, fetchImpl = fetch, now = Date.now() }) {
  const unknown = { state: 'unknown', hosts: [] };
  if (!token || !repo) return unknown;
  const key = `look|${String(repo).toLowerCase()}`;
  const hit = remembered(key, 60 * 1000, now);
  if (hit) return hit;
  try {
    const commits = await ask(token, `/repos/${repoPath(repo)}/commits?per_page=5`, fetchImpl);
    if (!commits.ok || !Array.isArray(commits.data) || !commits.data.length) return unknown;
    const shas = commits.data.map(c => c?.sha).filter(s => typeof s === 'string' && /^[0-9a-f]{7,64}$/i.test(s)).slice(0, 5);
    if (!shas.length) return unknown;
    const { bySha, failed } = await readMarks({ token, repo, shas, fetchImpl });
    const hosts = perHost(shas.flatMap(s => bySha[s]).sort((a, b) => (b.at || 0) - (a.at || 0)));
    if (hosts.length) return remember(key, { state: 'seen', hosts }, now);
    if (failed) return unknown;
    return remember(key, { state: 'none', hosts: [], cannot_see: [...CANNOT_SEE] }, now);
  } catch { return unknown; }
}

/**
 * While the dashboard waits for the person's host to publish what Kiln just
 * committed: what the hosts have done with it. `made` is Kiln's recent commits
 * on the site's repository, newest first: [{ sha, at, step }]. `said` is the
 * host the person said they use (own-host.js names), when known. Answers
 *   state  'seen' | 'none' | 'unknown', as publishingLook
 *   say    what the screen should say (see the list at `SAYS`)
 *   hosts  the hosts' marks on the newest commit, one per host
 *   connected  a host left marks on one of Kiln's recent commits (it publishes from GitHub, even if it has not reached the newest)
 *   commit { sha, url, step, at }, since (seconds since that commit)
 * Never throws.
 */
export const SAYS = Object.freeze(['published', 'publishing', 'failed', 'waiting', 'stalled', 'no_signs', 'cannot_see', 'unknown']);
export async function publishSignal({ token, repo, made = [], said = null, fetchImpl = fetch, now = Date.now() }) {
  const list = (Array.isArray(made) ? made : []).filter(m => m && typeof m.sha === 'string' && /^[0-9a-f]{7,64}$/i.test(m.sha)).slice(0, 3);
  const newest = list[0] || null;
  const since = newest && Number(newest.at) > 0 ? Math.max(0, Math.round((now - Number(newest.at)) / 1000)) : null;
  const commit = newest ? { sha: newest.sha, url: `https://github.com/${repoPath(repo)}/commit/${newest.sha}`, step: newest.step || null, at: Number(newest.at) || null } : null;
  const base = { commit, since };
  const unknown = { state: 'unknown', say: 'unknown', hosts: [], connected: false, ...base };
  if (!token || !repo || !newest) return unknown;
  const key = `signal|${String(repo).toLowerCase()}|${list.map(m => m.sha).join(',')}`;
  let read = remembered(key, 15 * 1000, now);
  if (!read) {
    try { read = await readMarks({ token, repo, shas: list.map(m => m.sha), fetchImpl }); }
    catch { return unknown; }
    if (!read.failed || Object.values(read.bySha).some(l => l.length)) remember(key, read, now);
  }
  const hosts = perHost(read.bySha[newest.sha] || []);
  const connected = Object.values(read.bySha).some(l => l.length);
  const late = (ms) => since !== null && since * 1000 >= ms;
  const saidHost = said === 'cloudflare_pages' ? 'cloudflare' : String(said || '');
  let state, say;
  if (hosts.length) {
    state = 'seen';
    const has = (...s) => hosts.some(h => s.includes(h.state));
    say = has('success') ? 'published'
      : has('pending', 'in_progress', 'unknown') ? (late(STALLED_AFTER_MS) ? 'stalled' : 'publishing')
        : 'failed';
  } else if (connected) {
    state = 'seen';
    say = late(STALLED_AFTER_MS) ? 'stalled' : 'waiting';
  } else if (read.failed) {
    return unknown;
  } else {
    state = 'none';
    say = !late(QUIET_AFTER_MS) ? 'waiting' : CANNOT_SEE.includes(saidHost) ? 'cannot_see' : 'no_signs';
  }
  return { state, say, hosts, connected, ...base, ...(state === 'none' ? { cannot_see: [...CANNOT_SEE] } : {}) };
}
