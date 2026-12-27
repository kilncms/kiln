/**
 * The members area of a hosted site, switched on and off by its owner from the dashboard.
 *
 *   GET  /cloud/sites/members?site=ID   → { ok, area }: how it stands (areaLook); changes nothing
 *   POST /cloud/sites/members           { id, action, ... } → { ok, area } or { error, code }
 *          action 'on'     makes it: a first page at /members/ and a page to sign in at, both made from one of the
 *                          site's own pages, in one commit; an area that was closed is opened again as it was, and one
 *                          whose sign-in page has gone gets it back
 *          action 'off'    { pages: 'keep' | 'delete' }: closed with its pages kept, or taken out of the site's files
 *          action 'open'   (a site we keep) the address that opens the members pages with the owner's own sign-in
 *
 * Off unless MEMBERS_AREA is exactly "on" and the service can guard members pages at all (hosting.js membersGateOn).
 * Pages set up by hand before, or while the switch is off, are guarded all the same: the guarding is in hosting.js
 * and asks nobody's leave.
 *
 * Why no page is ever public, not for a moment:
 *   - The pages come into the site under members/ only, and a site's files are copied to its address by one piece of
 *     code (hosting.js deploySite), which sends the gate and the files in one upload. Where the gate cannot go up the
 *     files under members/ stay behind, so the worst is "not found".
 *   - The first page carries no words of the owner's. After it is up we ask for it as a stranger would (gateAnswers),
 *     at every address the site has. If it is ever handed out, the area is closed again at once and the owner is told.
 *   - Where somebody else could show the files, nothing is made: a repository anyone can read, one GitHub Pages
 *     publishes, and one whose owner has not said that no other host publishes it.
 *   - Switching off closes the area with a file of its own (CLOSED_FILE), which travels with the pages. As long as they
 *     exist they count as private (hosting.js membersArea), wherever the site goes next.
 *   - Closed is said once nobody is let in any more, and not before (areaLook `closing`). Until the copy without the
 *     pages is up the service owes it, whatever has become of the plan (closingsOwed, hosted.js sweepHosting).
 *
 * KV:
 *   memclose:<site id>   { sha, at, open?, late? }  a closing that is not known to be up yet: the commit that closed the
 *                        area (none while that commit could not be made), whether the area had been found open, and
 *                        whether the first copy without its pages did not go up
 *
 * `gates` (gates.js):
 *   memarea:<site id>    one change to an area at a time
 *   memswap:<site id>    until when a copy without the pages, or a shut gate, may not be at every address yet
 *   memshut:<site id>    when its gate was last told to let nobody in: a copy that began before that does not go up (shutSince)
 *
 * Switching off always ends in closed. The way there is a copy of the site without the pages. When that copy cannot be
 * made, whatever the reason, the gate that is up is told to let nobody in (hosting.js shutGate), which needs nothing of
 * the site's files; the copy stays owed, and the five-minute run goes on trying both.
 *
 * Nothing about a person is stored here: who may come in is the site's People list, as before.
 */

import { hostingOn, membersGateOn, shutGate, hostingSentence, membersArea, readTree, builtKind, BUILT_BRANCH, SIGN_IN_FILE, FIRST_PAGE, CLOSED_FILE, noAccess } from './hosting.js';
import { isSignInPage } from '../src/members-area.js';
import { gh, commitChange, prepareSentence, PrepareError, VIA_KILN } from './prepare.js';
import { publishingLook } from './host-signals.js';
import { hold, noteUntil, notedUntil } from './gates.js';
import { branchHead, getFile } from '../src/github.js';
import { lookAtSite, offers, hrefOf } from '../src/editor/new-from-site.js';
import { pageFrom } from '../src/editor/page-from-page.js';
import { readyPage } from '../src/editor/new-page.js';

/** The switch: MEMBERS_AREA exactly "on", on a service that hosts sites and can guard members pages. */
export const membersAreaOn = (env) => String((env && env.MEMBERS_AREA) || '').trim() === 'on' && hostingOn(env) && membersGateOn(env);

export const TITLE = 'Members';
const HOSTS = { netlify: 'Netlify', vercel: 'Vercel', github_pages: 'GitHub Pages', cloudflare: 'Cloudflare', other: 'another host' };
const LOCK_MS = 2 * 60 * 1000;
const lockKey = (id) => `memarea:${id}`;
/**
 * After a copy has gone up Cloudflare answers for a while now from the new one and now from the one before, address by
 * address and moment by moment: for up to 25 seconds when it was watched (2026-12-21). So an area is not called closed
 * before this much has gone by, and then only when several looks in a row are turned away.
 */
export const SWAP_MS = 30 * 1000;
const swapKey = (id) => `memswap:${id}`;
const shutKey = (id) => `memshut:${id}`;
const LATELY_MS = 5 * 60 * 1000;      // and for this long after it, one look is not enough
const IN_A_ROW = 3;

/** What the owner reads for each way this ends without a change, or with one they should know of. */
export function areaSentence(code, { repo = 'the repository', folder = 'members', files = 0, pages = 0, branch = 'main' } = {}) {
  const its = pages === 1 ? 'its page' : pages ? `its ${pages} pages` : 'its pages';
  switch (code) {
    case 'not_switched_on': return 'A members area cannot be made on this service yet.';
    case 'not_hosted': return 'A members area needs the site to be on our hosting.';
    case 'not_up': return 'This site is not online yet. Put it online first, then make the members area.';
    case 'public_repo': return `Anyone can read ${repo} on GitHub, and with it any members page. Make the repository private in its settings on GitHub, then look again.`;
    case 'github_pages': return `GitHub Pages publishes ${repo} too, and would show the members pages to everybody. Switch it off in the repository's settings on GitHub, then look again.`;
    case 'closed_public_repo': return `Closed on your site, but anyone can still read ${its} in ${repo} on GitHub. Make the repository private in its settings there.`;
    case 'closed_github_pages': return `Closed on your site, but GitHub Pages publishes ${repo} too and still shows ${its} to everybody. Switch it off in the repository's settings on GitHub.`;
    case 'other_host': return 'Another host that publishes this repository would show the members pages to everybody. Say that none does, then press again.';
    case 'folder': return `Your site already has a folder named ${folder}, with ${files === 1 ? 'one file' : `${files} files`} in it, and we leave it as it is. Rename or delete it, then look again.`;
    case 'signin_taken': return 'Your site already has a page named members-login, which is where members would sign in, and we leave it as it is. Rename or delete it, then look again.';
    case 'built': return 'Astro builds this site, so its members pages are made in its source: put them in src/pages/members, and members-login.html in the public folder.';
    case 'too_big': return 'This site has more files than we can look through from here, so nothing was changed.';
    case 'no_page': return 'We found no page on this site to make the members pages from, so nothing was changed.';
    case 'not_there': return 'This site has no members area now. Load the page again to see how it stands.';
    case 'choose': return 'Say whether the members pages are kept or deleted.';
    case 'not_private': return 'We could not confirm that the members pages are private, so we closed the area again. Nobody can open them. Try again in a few minutes.';
    case 'still_open': return 'We could not confirm that the members pages are private, so we are closing the area. That can take a few minutes, and until then somebody who is not signed in may be able to open them.';
    case 'still_closing': return 'We are still closing this members area. Give it a few minutes, then switch it on again.';
    case 'busy': return 'We are already changing this site\'s members area. Give it a minute, then look again.';
    case 'moved': return 'The site changed while we were working on it, so nothing was changed. Press again.';
    case 'protected': return `The ${branch} branch of ${repo} does not take a direct change (it is protected), so nothing was changed.`;
    case 'no_access': return prepareSentence('no_access');
    default: return 'GitHub did not answer just now, so nothing was changed. Try again in a minute.';
  }
}

// ─── The page where members sign in ───────────────────────────────────────────

const BUTTON = 'display:flex;align-items:center;justify-content:center;gap:10px;width:100%;box-sizing:border-box;margin:0 0 10px;background:#fff;color:#1c1c28;border:1.5px solid #d9d9e0;border-radius:10px;padding:12px;font:600 15px/1.3 -apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer';

/** What stands on the page: one line, and the two ways to sign in. */
export const SIGN_IN_WAYS = `<p id="kiln-m-msg" role="status">Sign in with the email address the owner of this site added for you.</p>
<div id="kiln-m-ways" style="max-width:340px">
<button type="button" id="kiln-m-google" style="${BUTTON}">Continue with Google</button>
<button type="button" id="kiln-m-email" style="${BUTTON}">Get a sign-in link by email</button>
</div>`;

/**
 * What the page does. A member comes back from the sign-in service with a one-time code in the address and is given
 * this site's cookie for it. Somebody who already edits the site in this browser (the owner, or an editor) is given
 * the same code for that sign-in (/members/pass), so they need no second one: tried once a minute at most, so a no
 * cannot send the browser round in a circle. templates/members-login.html carries the same words (a test holds the
 * two together).
 */
export const SIGN_IN_SCRIPT = `(function () {
  var msg = document.getElementById('kiln-m-msg'), ways = document.getElementById('kiln-m-ways');
  var to = new URLSearchParams(location.search).get('to') || '/members/';
  // Only a members page of this site: a browser reads "//evil.com", "/\\evil.com" and "/<tab>/evil.com" as another one.
  if (!/^\\/members(?:[/?#]|$)/.test(to)) to = '/members/';
  // Only settings a script wrote count: an element called KILN can stand in their place.
  function cfg() { return {}.toString.call(window.KILN) === '[object Object]' ? window.KILN : {}; }
  function say(words, busy) { msg.textContent = words; ways.hidden = !!busy; }
  function post(url, body, headers) {
    headers = headers || {}; headers['Content-Type'] = 'application/json';
    return fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function redeem(code) {
    return post('/api/member-redeem-google', { code: code }).then(function (d) {
      if (!d.ok) return false;
      say('Welcome, ' + d.name + '! Taking you in…', true);
      location.replace(to);
      return true;
    });
  }
  // Someone who edits this site and is signed in here already: true, false, or 'other' for an editor kept to other pages.
  function pass(keys) {
    var held = null, key = keys.shift();
    if (!key) return Promise.resolve(false);
    try { held = JSON.parse(localStorage.getItem(key)); } catch (e) { held = null; }
    if (!held || !/^[a-f0-9]{64}$/.test(held.session || '')) return pass(keys);
    return post(cfg().worker + '/members/pass', { repo: cfg().repo }, { 'X-Kiln-Session': held.session })
      .then(function (d) { return d.ok ? redeem(d.code) : pass(keys).then(function (ok) { return ok || (d.code === 'other_pages' ? 'other' : false); }); });
  }
  function start() {
    var ask = msg.textContent, code = location.hash.match(/kiln-gcode=([a-f0-9]{32})/);
    if (code) {
      history.replaceState(null, '', location.pathname + location.search);
      say('Finishing sign-in…', true);
      redeem(code[1]).then(function (ok) { if (!ok) say('That sign-in ran out. Press a button to sign in again.'); })
        .catch(function () { say('We could not reach the site. Press a button to try again.'); });
      return;
    }
    var last = 0, was = '', other = 'Your sign-in as an editor does not open the members pages. Ask the owner of this site to let you change them too, or sign in with an address they added as a member.';
    try { was = sessionStorage.getItem('kiln_m_pass') || ''; last = parseInt(was, 10) || 0; } catch (e) { last = Date.now(); }
    if (!cfg().worker) return;
    if (Date.now() - last < 60000) { if (/other/.test(was)) say(other); return; }
    try { if (!localStorage.getItem('kiln_admin') && !localStorage.getItem('kiln_editor')) return; sessionStorage.setItem('kiln_m_pass', String(Date.now())); } catch (e) { return; }
    say('Opening the members area…', true);
    pass(['kiln_admin', 'kiln_editor']).then(function (ok) {
      if (ok === 'other') { say(other); try { sessionStorage.setItem('kiln_m_pass', Date.now() + ' other'); } catch (e) { /* said once */ } }
      else if (!ok) say(ask);
    }).catch(function () { say(ask); });
  }
  function go(way) {
    location.href = cfg().worker + '/' + way + '/login?origin=' + encodeURIComponent(location.origin) +
      '&return_to=' + encodeURIComponent(to) + '&repo=' + encodeURIComponent(cfg().repo || '');
  }
  document.getElementById('kiln-m-google').onclick = function () { go('google'); };
  document.getElementById('kiln-m-email').onclick = function () { go('email'); };
  // After Kiln's own script has read a sign-in out of the address.
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();`;

const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const beforeBodyEnds = (html, text) => { const at = [...html.matchAll(/<\/body>/gi)].pop()?.index ?? -1; return at < 0 ? `${html}\n${text}\n` : `${html.slice(0, at)}${text}\n${html.slice(at)}`; };

/** A page with nothing of the site's look, for a site none of whose pages can be read apart from its own words. */
const barePage = (title, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>body{margin:0;font:17px/1.6 -apple-system,BlinkMacSystemFont,sans-serif;color:#1c1c28}main{max-width:640px;margin:0 auto;padding:64px 24px}</style>
</head>
<body>
<main>
<h1 data-cms="page_title">${title}</h1>
${body}
</main>
</body>
</html>
`;

/**
 * The two pages of a new area, made from one of the site's own pages as "New post or page" makes one
 * (src/editor/page-from-page.js): { first, signIn }. `texts` maps each page looked at to its text, the best start first.
 */
export function areaPages({ texts, origin = '', worker, repo }) {
  const all = [...texts];
  let first = null, door = null;
  for (const [from, source] of all) {
    const others = all.filter(([p]) => p !== from).map(([, t]) => t);
    const base = { source, others, from, fromHref: hrefOf(from), origin, title: TITLE, kind: 'page' };
    const a = pageFrom({ ...base, to: FIRST_PAGE, href: '/members/' });
    const b = a && pageFrom({ ...base, to: SIGN_IN_FILE, href: `/${SIGN_IN_FILE}`, list: () => SIGN_IN_WAYS });
    const block = b && `<div data-cms-repeat="${escAttr(b.keys.body)}">${SIGN_IN_WAYS}</div>`;
    // The buttons are the page's workings, not words to edit, so the block they are in is not marked.
    if (block && b.html.includes(block)) { first = a.html; door = b.html.replace(block, () => `<div>${SIGN_IN_WAYS}</div>`); break; }
  }
  if (!first) { first = barePage(TITLE, '<div data-cms="page_body"><p><br></p></div>'); door = barePage(TITLE, SIGN_IN_WAYS); }
  // The site's settings file says where the sign-in service is; should a page not load one, the page says it itself.
  const settings = `<script>window.KILN = window.KILN || ${JSON.stringify({ repo, worker }).replace(/</g, '\\u003c')};</script>`;
  return { first: readyPage(first).html, signIn: beforeBodyEnds(readyPage(door).html, `${settings}\n<script>\n${SIGN_IN_SCRIPT}\n</script>`) };
}

// ─── Looking ──────────────────────────────────────────────────────────────────

/** GitHub as the editor's own code asks it: { request } that answers the data or throws an error with its status. */
const asked = (token) => ({
  request: async (method, path, body) => {
    const res = await gh(token, method, path, body);
    const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status}: ${data?.message || ''}`), { status: res.status, data });
    return data;
  },
});

/**
 * What a stranger gets at /members/ of each address: 'guarded' (sent to the sign-in page), 'gone' (not found, or a gate
 * that lets nobody in), 'open'
 * (handed out: never by design), or null when an address did not answer. One 'open' among them is the answer; all have
 * to be guarded for 'guarded'.
 */
export async function gateAnswers(addresses, fetchImpl = fetch) {
  const say = await answers(addresses, fetchImpl);
  return say.includes('open') ? 'open' : say.length && say.every(s => s === say[0]) ? say[0] : null;
}
/** The same of each address by itself. */
const answers = (addresses, fetchImpl) => Promise.all([...new Set(addresses.filter(Boolean))].map(async (address) => {
    try {
      const at = `${String(address).replace(/\/+$/, '')}/members/`;
      const res = await fetchImpl(at, { redirect: 'manual', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(6000) });
      if (res.status >= 300 && res.status < 400) {
        const to = new URL(res.headers.get('Location') || '', at);
        return to.origin === new URL(at).origin && isSignInPage(to.pathname) ? 'guarded' : null;
      }
      // A gate that was shut (hosting.js shutGate) says it has no secret, to a member as to a stranger.
      if (res.status === 503 && /^Members area not configured/.test(await res.text())) return 'gone';
      return res.ok ? 'open' : res.status === 404 ? 'gone' : null;
    } catch { return null; }
  }));

/** The same asked `times` in a row, the looks a moment apart: the first in which an address does not turn everybody away, or else the last. */
async function inARow(addresses, fetchImpl, times) {
  let got = await answers(addresses, fetchImpl);
  for (let t = 1; t < times && got.every(a => a === 'gone'); t++) { await new Promise(r => setTimeout(r, 400)); got = await answers(addresses, fetchImpl); }
  return got;
}

/** How the site's hosting stands at this moment, or null when that cannot be read. */
async function upNow(env, id) { try { return await env.kiln_cloud.prepare('SELECT name, state, reason, deployed_at FROM hosting WHERE site_id = ?').bind(id).first(); } catch { return null; } }
/** What was up until now may still be answered for a while (SWAP_MS). */
async function swapping(env, id) { try { await noteUntil(env.kiln_cloud, swapKey(id), Date.now() + SWAP_MS); } catch { /* a database without `gates`: the looks in a row have to do */ } }
async function swapUntil(env, id) { try { return await notedUntil(env.kiln_cloud, swapKey(id)); } catch { return 0; } }

/** The site's repository as it stands: { meta, tree, area, built } or { code }. */
async function read({ token, repo }) {
  const res = await gh(token, 'GET', `/repos/${repo}`);
  if (await noAccess(res)) return { code: 'no_access' };
  if (!res.ok) return { code: 'github' };
  const meta = await res.json();
  const tree = await readTree({ token, repo, branch: meta.default_branch || 'main' });
  if (tree.state !== 'ok') return { code: tree.state === 'too_big' || tree.state === 'no_access' ? tree.state : tree.state === 'empty' ? 'no_page' : 'github' };
  const kind = await builtKind({ token, repo, entries: tree.entries });
  if (!kind) return { meta, tree, area: membersArea(tree.entries), built: false };
  const pages = await readTree({ token, repo, branch: BUILT_BRANCH });
  return { meta, tree, area: membersArea(pages.state === 'ok' ? pages.entries : []), built: true };
}

/** Who else could show the files of a repository that is the owner's own: a code, or null. */
const exposure = (meta, kept) => (kept ? null : meta.private !== true ? 'public_repo' : meta.has_pages === true ? 'github_pages' : null);

/**
 * How a site's members area stands: { area } for the dashboard, or { code }. `site` is the row, `kept` whether we keep
 * its files, `hosting` its row of the hosting table, `addresses` the addresses it answers at.
 *   state     'none' | 'on' | 'closed' | 'no_sign_in' | 'folder' (hosting.js membersArea)
 *   guarded   for an area that is on: true once a stranger is turned away at every address, false should one be let
 *             in, null while that cannot be told (it is still going up)
 *   closing   for an area that is closed or deleted, while an address still lets somebody in or the copy without the
 *             pages is owed, and until that copy is at every address: 'open' when a stranger is let in, 'guarded' when
 *             only members are
 *   stuck     while it is closing or going up: the sentence on what holds the site's copy, when its last one failed
 *   refused   { code, sentence }: why it cannot be switched on as things are
 *   exposed   { code, sentence }: an area that is on, or closed, whose files can be read somewhere else
 *   alone     true when the owner has to say that no other host publishes the repository; `hosts` those seen lately
 */
export async function areaLook({ env, token, site, kept, hosting, addresses, fetchImpl = fetch }) {
  const now = await read({ token, repo: site.repo });
  if (now.code) return { code: now.code };
  const { area, built, meta } = now, words = { repo: site.repo, folder: area.folder, files: area.files, pages: area.pages };
  const said = (code) => (code ? { code, sentence: areaSentence(code, words) } : null);
  const out = { state: area.state, pages: area.pages, files: area.files, address: `${addresses[0]}/members/`, ...(built ? { built: true } : {}) };
  const seen = exposure(meta, kept), owed = await closingOf(env, site.id);
  const row = await upNow(env, site.id) || hosting;   // read here: a copy may have been made since the caller read it
  const stuck = row && ['failed', 'waiting'].includes(row.state) && row.reason ? hostingSentence(row.reason, { repo: site.repo, kept }) : null;
  if (area.state === 'on') {
    const got = await gateAnswers(addresses, fetchImpl);
    out.guarded = got === 'guarded' ? true : got === 'open' ? false : null;
    if (owed && !owed.sha) out.closing = got === 'open' ? 'open' : 'guarded';   // found open, and not even the commit that closes it could be made yet
    if (seen) out.exposed = said(seen);
    if (stuck && (out.closing || out.guarded === null)) out.stuck = stuck;
    return { area: out, branch: now.tree.branch };
  }
  const up = !!row && !!row.deployed_at && row.state !== 'ended';
  // A copy that went up after the closing began took the place of one with the pages, unless the gate was shut by then.
  const swapping = Math.max(await swapUntil(env, site.id), owed && up && row.deployed_at >= owed.at && !(await shutThrough(env, site.id, owed)) ? Number(row.deployed_at) + SWAP_MS : 0), lately = !!owed || swapping > Date.now() - LATELY_MS;
  if (up && (lately || area.state === 'closed')) {
    const got = await inARow(addresses, fetchImpl, lately ? IN_A_ROW : 1);
    if (got.includes('open')) out.closing = 'open';
    else if (got.includes('guarded') || swapping > Date.now() || (lately && !got.every(a => a === 'gone'))) out.closing = 'guarded';
    if (stuck && out.closing) out.stuck = stuck;
  }
  if (area.state === 'closed' && seen) out.exposed = said(`closed_${seen}`);
  out.refused = said(area.state === 'folder' ? 'folder' : built ? 'built' : !up ? 'not_up' : seen || (area.state === 'none' && area.sign_in && !(await ourSignIn({ token, repo: site.repo, tree: now.tree })) ? 'signin_taken' : null));
  if (!kept && !out.refused) {
    out.alone = true;
    out.hosts = [...new Set((await publishingLook({ token, repo: site.repo })).hosts.map(h => HOSTS[h.host] || HOSTS.other))];
  }
  return { area: out, branch: now.tree.branch };
}

/** Is the page at members-login.html a Kiln sign-in page (this one, or the template's)? */
async function ourSignIn({ token, repo, tree }) {
  const f = await getFile(asked(token), repo, SIGN_IN_FILE, tree.head).catch(() => null);
  return !!f && f.text.includes('/api/member-redeem-google');
}

// ─── Changing ─────────────────────────────────────────────────────────────────

const closingKey = (id) => `memclose:${id}`;
const closingOf = async (env, id) => { try { return await env.KILN.get(closingKey(id), 'json'); } catch { return null; } };
/** Written down, or said in the log: what has just been committed is not undone because this could not be kept. */
const oweClosing = async (env, id, what) => {
  try { await env.KILN.put(closingKey(id), JSON.stringify({ at: Date.now(), ...what })); }
  catch (e) { console.error(JSON.stringify({ evt: 'members_close_not_kept', site: id, detail: String(e?.message || e).slice(0, 200) })); }
};
/** The closings that are not known to be up yet, as { id, sha, at, open?, late? }. Never throws. */
export async function closingsOwed(env) {
  const out = [];
  try {
    for (let cursor; ;) {
      const page = await env.KILN.list({ prefix: closingKey(''), cursor });
      for (const k of page.keys) { const v = await env.KILN.get(k.name, 'json'); if (v) out.push({ ...v, id: k.name.slice(closingKey('').length) }); }
      if (page.list_complete !== false) return out;
      cursor = page.cursor;
    }
  } catch { return out; }
}
/** `up`: when the copy without the pages went up, for one that somebody else made (GitHub's notice), and `owed` the closing it ended. */
export async function forgetClosing(env, id, { up = 0, owed = null } = {}) {
  if (Number(up) + SWAP_MS > Date.now() && !(await shutThrough(env, id, owed))) await swapping(env, id);
  try { await env.KILN.delete(closingKey(id)); } catch { /* the next run looks again */ }
}

const failed = (e) => (e instanceof PrepareError && ['moved', 'protected'].includes(e.code) ? e.code : 'github');

/** Runs `fn` as the only change to this site's members area. Never throws: { code } when it could not be made. */
async function alone(env, site, fn) {
  let lock = null;
  try {
    lock = await hold(env.kiln_cloud, lockKey(site.id), LOCK_MS);
    return lock ? await fn() : { code: 'busy' };
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'members_area_failed', site: site.id, detail: String(e?.detail || e?.message || e).slice(0, 300) }));
    return { code: failed(e) };
  } finally { try { if (lock) await lock.drop(); } catch { /* it runs out by itself */ } }
}

/**
 * Makes the area, or opens a closed one again. `said.alone` is the owner's word that no other host publishes the
 * repository. `publish(sha)` copies the site to its address and answers how that went (hosted.js publishSite).
 * Answers { area, commit } or { code }.
 */
export async function switchOn(env, { token, site, kept, hosting, addresses, author, worker, said = {}, publish, fetchImpl = fetch }) {
  return alone(env, site, async () => {
    const look = await areaLook({ env, token, site, kept, hosting, addresses, fetchImpl });
    if (look.code || (look.area.state === 'on' && !look.area.closing)) return look;
    if (look.area.closing) return { code: 'still_closing' };
    if (look.area.refused) return { code: look.area.refused.code, sentence: look.area.refused.sentence };
    if (look.area.alone && said.alone !== true) return { code: 'other_host' };
    const g = asked(token), branch = look.branch;
    const files = await lookAtSite({ gh: g, repo: site.repo, branch });
    if (!files.whole) return { code: 'too_big' };
    // Looked at again in the very files the commit is built on: a folder somebody made meanwhile is not written into.
    if (membersArea([...files.files.keys()].map(path => ({ path }))).state !== look.area.state) return { code: 'moved' };
    if (!files.pages.length) return { code: 'no_page' };
    const pick = await offers({ gh: g, repo: site.repo, site: files, kind: 'page' });
    const order = [...pick.starts].sort((a, b) => Number(b.picked) - Number(a.picked)).map(s => s.rel);
    const texts = new Map();
    for (const rel of new Set([...order, ...pick.compare])) { const f = await getFile(g, site.repo, rel, files.head.sha).catch(() => null); if (f) texts.set(rel, f.text); }
    const pages = areaPages({ texts, origin: addresses[0], worker, repo: site.repo });
    const has = (p) => files.files.has(p);
    const commit = await commitChange({
      token, repo: site.repo, branch, head: files.head.sha, treeSha: files.head.tree, author,
      entries: has(CLOSED_FILE) ? [{ path: CLOSED_FILE, mode: '100644', type: 'blob', sha: null }] : [],
      texts: [[FIRST_PAGE, pages.first], [SIGN_IN_FILE, pages.signIn]].filter(([p]) => !has(p)).map(([path, text]) => ({ path, mode: '100644', text })),
      message: `Members area ${look.area.state === 'closed' ? 'opened again' : look.area.state === 'no_sign_in' ? 'given the page to sign in at' : 'made'}${VIA_KILN}`,
    });
    await forgetClosing(env, site.id);   // of a closing before this
    await publish(commit.sha);
    if (await gateAnswers(addresses, fetchImpl) === 'open') {
      console.error(JSON.stringify({ evt: 'members_area_open', site: site.id }));
      // Owed from this moment: whatever fails from here on, the five-minute run closes it.
      await oweClosing(env, site.id, { open: true, late: true });
      let sent = false, gateShut = false;
      try { ({ sent, gateShut } = await takeDown(env, { site, commit: await commitClosed({ token, repo: site.repo, author, why: WAS_OPEN }), publish, open: true })); }
      catch (e) {
        console.error(JSON.stringify({ evt: 'members_area_not_closed', site: site.id, detail: String(e?.detail || e?.message || e).slice(0, 300) }));
        gateShut = await shut(env, site);
      }
      if (sent && await turnedAway(addresses, fetchImpl)) { await forgetClosing(env, site.id); return { code: 'not_private' }; }
      const after = await areaLook({ env, token, site, kept, hosting, addresses, fetchImpl });
      return { code: 'still_open', sent, gateShut, ...(after.area ? { area: { ...after.area, closing: after.area.closing || 'guarded' } } : {}) };
    }
    const after = await areaLook({ env, token, site, kept, hosting, addresses, fetchImpl });
    // Made, whatever GitHub answers now: the dashboard looks again.
    return { ...(after.code ? { area: { ...look.area, state: 'on', refused: null, guarded: null } } : after), commit, made: true };
  });
}

const WAS_OPEN = 'closed: it was not private';
/** Keeps the pages and shows them to nobody: the mark goes in beside them, and the next copy leaves them out. */
async function commitClosed({ token, repo, author, why }) {
  const meta = await asked(token).request('GET', `/repos/${repo}`), branch = meta.default_branch || 'main';
  for (let t = 1; ; t++) {
    const head = await branchHead(asked(token), repo, branch);
    try {
      return await commitChange({
        token, repo, branch, head: head.sha, treeSha: head.tree, author,
        texts: [{ path: CLOSED_FILE, mode: '100644', text: 'This members area is switched off. While this file is here, our hosting shows its pages to nobody.\n' }],
        message: `Members area ${why}${VIA_KILN}`,
      });
    } catch (e) { if (t >= 3 || e?.code !== 'moved') throw e; }   // somebody saved meanwhile: on top of theirs
  }
}

/** Copies the site without the pages, after the commit that closed or deleted them. `sent`: that very copy is up. When it is not, the gate is shut (`gateShut`). */
async function takeDown(env, { site, commit, publish, open = false }) {
  const owe = (late) => oweClosing(env, site.id, { sha: commit.sha, ...(open ? { open } : {}), ...(late ? { late } : {}) });
  await owe(false);
  const out = await publish(commit.sha);
  const sent = out?.state === 'live' && out.commit === commit.sha;
  if (sent) { await swapping(env, site.id); return { sent, gateShut: false }; }
  await owe(true);
  return { sent, gateShut: await shut(env, site) };
}

/** When the site's gate was last shut, or 0. */
async function shutAt(env, id) { try { return await notedUntil(env.kiln_cloud, shutKey(id)); } catch { return 0; } }
/**
 * Was the gate shut after the commit of this closing (`owed`) was made? Then no copy with the pages has let anybody in
 * since (hosted.js publishSite), and the copy without them changes nothing at any address that has to be waited for.
 */
const shutThrough = async (env, id, owed) => !!owed?.sha && await shutAt(env, id) >= owed.at;

/**
 * The last resort: whatever holds the copy, nobody is let in from here on. True when that was done; never throws, and
 * the five-minute run shuts it again. The note goes first, so that a copy under way, which holds the pages and a gate
 * with its secret, stops before it goes up. No new note when it was shut before and nothing has gone up since: a copy
 * under way then is the one without the pages.
 */
export async function shut(env, site) {
  try {
    const row = await upNow(env, site.id);
    if (!row?.name) return false;
    const note = async (at) => { try { await noteUntil(env.kiln_cloud, shutKey(site.id), at); } catch { /* a database without `gates` */ } };
    const already = await shutAt(env, site.id) > (Number(row.deployed_at) || 0);
    if (!already) await note(Date.now());
    let was;
    try { was = await shutGate(env, row.name); } catch (e) { if (!already) await note(0); throw e; }   // it is not shut, and is not called so
    if (was && already) await note(Date.now());
    // What is up is no copy of any commit now: whatever becomes of the area, the next look at the site copies it afresh, and a gate that should be open gets its secret back.
    await env.kiln_cloud.prepare('UPDATE hosting SET commit_sha = NULL WHERE site_id = ?').bind(site.id).run();
    if (was) await swapping(env, site.id);   // shut already: nothing changes at any address
    console.log(JSON.stringify({ evt: 'members_gate_shut', site: site.id }));
    return true;
  } catch (e) { console.warn(JSON.stringify({ evt: 'members_gate_not_shut', site: site.id, detail: String(e?.detail || e?.message || e).slice(0, 200) })); return false; }
}

/** Was the site's gate shut after `at`? A copy that began before that is of the site as it was with its members area (hosted.js publishSite). */
export const shutSince = async (env, id, at) => await shutAt(env, id) > at;

/** After an area was found open and a copy without it went up: is a stranger turned away at every address, several times in a row? Asked for ten seconds at most. */
async function turnedAway(addresses, fetchImpl, wait = 1000) {
  for (let t = 0, row = 0; t < 10; t++) {
    if (t) await new Promise(r => setTimeout(r, wait));
    row = (await answers(addresses, fetchImpl)).every(a => a === 'gone') ? row + 1 : 0;
    if (row > IN_A_ROW) return true;
  }
  return false;
}

/**
 * The five-minute run's part (hosted.js sweepHosting): a closing that is owed is done, with the commit first when that
 * could not be made. `owed` is from closingsOwed, `address` the site's own at our hosting. True when a copy without the
 * pages has gone up; an area that had been found open has to have stopped answering a stranger as well. It waits its turn
 * as every change to an area does: an owner who switches it on again at this moment is not shut out by it.
 */
export async function finishClosing(env, at) {
  const out = await alone(env, at.site, async () => ({ done: !!(await closingOf(env, at.site.id)) && await finish(env, at) }));
  return out.done === true;
}
async function finish(env, { token, site, owed, address, publish }) {
  let { sha } = owed;
  if (!sha) {
    const now = await read({ token, repo: site.repo });
    if (now.code) { await shut(env, site); return false; }
    sha = ['on', 'no_sign_in'].includes(now.area.state) ? (await commitClosed({ token, repo: site.repo, why: WAS_OPEN })).sha : now.tree.head;
    await oweClosing(env, site.id, { at: owed.at, sha, open: true, late: true });
  }
  const wasShut = await shutThrough(env, site.id, owed);
  const out = await publish(sha);
  if (!(out?.state === 'live' && out.deployed_at !== site.deployed_at)) { await shut(env, site); return false; }
  if (!wasShut) await swapping(env, site.id);
  if (owed.open && await gateAnswers([address]) === 'open') return false;
  await forgetClosing(env, site.id);
  return true;
}

/**
 * Switches the area off: its pages kept and closed ('keep'), or out of the site's files ('delete'). Answers { area, commit,
 * sent } or { code }; `sent` is false while the copy without the pages has not gone up.
 */
export async function switchOff(env, { token, site, kept, hosting, addresses, author, pages, publish, fetchImpl = fetch }) {
  if (pages !== 'keep' && pages !== 'delete') return { code: 'choose' };
  return alone(env, site, async () => {
    const now = await read({ token, repo: site.repo });
    if (now.code) return { code: now.code };
    if (now.built) return { code: 'built' };
    if (!['on', 'no_sign_in'].includes(now.area.state) && !(now.area.state === 'closed' && pages === 'delete')) return { code: 'not_there' };
    let commit;
    if (pages === 'keep') commit = await commitClosed({ token, repo: site.repo, author, why: 'switched off' });
    else {
      const head = await branchHead(asked(token), site.repo, now.tree.branch);
      // The listing the pages are taken from is the one the commit is built on, so a page added meanwhile is not missed.
      if (head.sha !== now.tree.head) return { code: 'moved' };
      const ours = await ourSignIn({ token, repo: site.repo, tree: now.tree });
      const gone = now.tree.entries.filter(e => e.type === 'blob' && (e.path.startsWith('members/') || (ours && e.path === SIGN_IN_FILE)));
      commit = await commitChange({
        token, repo: site.repo, branch: now.tree.branch, head: head.sha, treeSha: head.tree, author,
        entries: gone.map(e => ({ path: e.path, mode: '100644', type: 'blob', sha: null })),
        message: `Members area and its pages deleted${VIA_KILN}`,
      });
    }
    const { sent, gateShut } = await takeDown(env, { site, commit, publish });
    const after = await areaLook({ env, token, site, kept, hosting, addresses, fetchImpl });
    if (sent) await forgetClosing(env, site.id);   // up: what is left is the time it takes to be at every address
    // The change is made, whatever GitHub answers now: the dashboard looks again.
    const area = after.code ? {  state: pages === 'keep' ? 'closed' : 'none', pages: pages === 'keep' ? now.area.pages : 0, files: pages === 'keep' ? now.area.files : 0, address: `${addresses[0]}/members/`, refused: null, closing: 'guarded' } : after.area;
    return { area, commit, sent, gateShut, made: true };
  });
}
