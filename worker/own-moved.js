/**
 * After the move (design v2, "What happens to the copy on Kiln's hosting, and when"; migration 0037): a site that
 * moved to its own host (own-move.js, `own_moves.done_at`) keeps its temporary address on Kiln's hosting
 *
 *   for 7 days as it is (the overlap: nothing goes dark while the person checks their host and points their domain),
 *   then for 30 days that address sends visitors to the address the move verified (hosting.js redirectSite),
 *   then the temporary address comes down and its hosting row goes.
 *
 * A moved site without access any more (its subscription ended, or it was cancelled and its paid time is over) has
 * no overlap left: the redirect starts at once, or the address comes down at once when the 37 days are over. It gets
 * no 30 days of Kiln's hosting after its plan ends and no email from the hosting path: it is not hosted by Kiln.
 *
 * The editor at the temporary address answers until the overlap ends (hosted.js siteForHostingAddress, from the
 * same clock), and never once the site has no access.
 *
 * Every five minutes (index.js). Safe to run twice: each step is marked (`redirect_at`, `down_at`) only after it
 * went through, a step that is marked is not done again, and one site's failure is logged and never stops the
 * others. Only rows of moves that are `done` and whose hosting row is `moved` (or already gone) are read, so a site
 * that has not moved is never looked at, and of those only the rows with something due now (review M1): a redirect
 * whose day came (or whose site lost its access), or a take-down whose day came (a failed one is tried again until
 * it goes through). The rows tried longest ago go first (`tried_at`), so a row that keeps failing never holds up
 * the others.
 *
 * A site whose own domain is live on Kiln is held (review M2): its temporary address is neither redirected nor taken
 * down, so the domain keeps showing the site. The move refuses to start, and to finish, while the site has one
 * (own-move.js), so only a domain connected some other way after the move is held here, and the log says so. The repository Kiln kept the files in is not touched here: the operator's
 * note at the move (own-move.js afterDone) says it may go by hand after 30 days, as for a kept site that is removed.
 */
import { hostingOn, redirectSite, removeSite, movedTarget, kilnAddress } from './hosting.js';
import { domainComesDown, forgetPreviews, MOVED_OVERLAP_MS } from './hosted.js';
import { domainRow } from './domain.js';
import { refusedAddress } from './sitecheck.js';

const DAY_MS = 86400 * 1000;
export const OVERLAP_MS = MOVED_OVERLAP_MS;   // 7 days, one clock with the editor's (hosted.js)
export const OVERLAP_DAYS = OVERLAP_MS / DAY_MS;
export const REDIRECT_DAYS = 30;
export const REDIRECT_MS = REDIRECT_DAYS * DAY_MS;
/** Rows read in one run. A take-down is about 5 to 15 calls to Cloudflare, well inside one run's budget. */
export const SITES_A_RUN = 20;
/** The hosting row's state after a move (own-move.js HOSTING_MOVED). */
const MOVED = 'moved';

/** When the overlap of a site moved at `doneAt` ends, and when its temporary address comes down. */
export function movedWindows(doneAt) {
  const at = Number(doneAt) || 0;
  return { redirectAt: at + OVERLAP_MS, downAt: at + OVERLAP_MS + REDIRECT_MS };
}

/**
 * What is due for one moved site now: 'overlap' (nothing), 'redirect' or 'down'. `access`: the site may be edited
 * now (cloud.js siteHasAccess); without it the overlap is over.
 */
export function movedPhase({ doneAt, now = Date.now(), access = true }) {
  const { redirectAt, downAt } = movedWindows(doneAt);
  if (now >= downAt) return 'down';
  if (now >= redirectAt || !access) return 'redirect';
  return 'overlap';
}

/**
 * The scheduled job. `hasAccess(site)` is cloud.js siteHasAccess. Answers { redirected, down, failed }; never
 * throws (a database without migration 0037 answers zeros).
 */
/**
 * cloud.js siteHasAccess written in SQL (it reads only `status` and `access_until`), so the rows read are only the
 * ones with something due. The JavaScript check stays the one that decides.
 */
const ACCESS_SQL = `(COALESCE(s.status, '') IN ('active', 'trialing') OR (COALESCE(s.status, '') IN ('canceled', 'past_due') AND COALESCE(s.access_until, 0) > ?))`;
/** A domain on Kiln that still shows the site: while there is one, the job leaves the site's temporary address as it is. */
const LIVE_DOMAIN = 'live';

export async function afterMoves(env, { hasAccess = () => true, now = Date.now(), limit = SITES_A_RUN } = {}) {
  const out = { redirected: 0, down: 0, failed: 0 };
  if (!env?.kiln_cloud || !hostingOn(env)) return out;
  let rows = [];
  try {
    rows = (await env.kiln_cloud.prepare(
      `SELECT m.site_id, m.repo AS moved_repo, m.host_origin, m.done_at, m.redirect_at, s.status, s.access_until, h.name, h.state
       FROM own_moves m JOIN sites s ON s.id = m.site_id LEFT JOIN hosting h ON h.site_id = m.site_id
       WHERE m.step = 'done' AND m.done_at IS NOT NULL AND m.down_at IS NULL AND s.move_state = 'done' AND (h.site_id IS NULL OR h.state = '${MOVED}')
         AND (m.done_at <= ? OR (m.redirect_at IS NULL AND (m.done_at <= ? OR NOT ${ACCESS_SQL})))
         AND NOT EXISTS (SELECT 1 FROM domains d WHERE d.site_id = m.site_id AND d.state = '${LIVE_DOMAIN}')
       ORDER BY COALESCE(m.tried_at, 0), m.done_at LIMIT ?`)
      .bind(now - OVERLAP_MS - REDIRECT_MS, now - OVERLAP_MS, now, Math.max(1, Math.min(SITES_A_RUN, Number(limit) || SITES_A_RUN))).all())?.results || [];
  } catch { return out; }   // migration 0037 has not reached this database: nothing has moved there
  const tried = (siteId) => env.kiln_cloud.prepare('UPDATE own_moves SET tried_at = ? WHERE site_id = ?').bind(now, siteId).run();
  // Kiln's own addresses are never a target either (review L4): a preview, another hosted site, kilncms.com.
  const refused = (href) => refusedAddress(href) || kilnAddress(env, href);
  for (const r of rows) {
    try {
      const phase = movedPhase({ doneAt: r.done_at, now, access: !!hasAccess(r, now) });
      if (phase === 'overlap') continue;
      if (!r.name) {
        // Nothing of Kiln's hosting is left for it: marked, so it is not read again.
        await env.kiln_cloud.prepare('UPDATE own_moves SET redirect_at = COALESCE(redirect_at, ?), down_at = ?, tried_at = ? WHERE site_id = ? AND down_at IS NULL').bind(now, now, now, r.site_id).run();
        continue;
      }
      if (phase === 'redirect' && r.redirect_at) continue;
      // Belt and braces for review M2: a domain that went live on Kiln since the rows were read is never redirected
      // or taken off. The row goes to the back of the line and is held until the domain has moved away.
      const domain = await domainRow(env, r.site_id);
      if (domain && domain.state === LIVE_DOMAIN) {
        await tried(r.site_id);
        console.warn(JSON.stringify({ evt: 'own_moved_domain_held', site: r.site_id }));
        continue;
      }
      if (phase === 'redirect') {
        const target = movedTarget(r.host_origin, refused);
        if (target) await redirectSite(env, { name: r.name, target, repo: r.moved_repo || '' });
        // An address that is no longer a safe target is never redirected to: the temporary address keeps its last
        // files until it comes down, and the editor there stopped answering with the overlap all the same.
        else console.warn(JSON.stringify({ evt: 'own_moved_no_target', site: r.site_id }));
        await env.kiln_cloud.prepare('UPDATE own_moves SET redirect_at = ?, tried_at = ? WHERE site_id = ? AND redirect_at IS NULL').bind(now, now, r.site_id).run();
        console.log(JSON.stringify({ evt: 'own_moved_redirect', site: r.site_id, redirected: !!target }));
        out.redirected++;
        continue;
      }
      // Down: a domain that was only waiting (its name servers never came to Kiln) first, while the Worker its names
      // are attached to is still there. `strict`: a detach that fails stops here and is tried again next run (review
      // L3). `removed: true`, so the site's address on record (its own host's now) is never set back.
      await domainComesDown(env, r.site_id, { reason: 'hosting_ended', removed: true, strict: true });
      await forgetPreviews(env, r.site_id, 'site_moved');
      await removeSite(env, r.name);
      await env.kiln_cloud.batch([
        env.kiln_cloud.prepare(`DELETE FROM hosting WHERE site_id = ? AND state = '${MOVED}'`).bind(r.site_id),
        env.kiln_cloud.prepare('UPDATE own_moves SET redirect_at = COALESCE(redirect_at, ?), down_at = ?, tried_at = ? WHERE site_id = ? AND down_at IS NULL').bind(now, now, now, r.site_id),
      ]);
      console.log(JSON.stringify({ evt: 'own_moved_down', site: r.site_id }));
      out.down++;
    } catch (e) {
      out.failed++;
      try { await tried(r.site_id); } catch { /* the log line below is what the operator goes on */ }
      console.warn(JSON.stringify({ evt: 'own_moved_failed', site: r.site_id, detail: String(e?.detail || e?.message || e).slice(0, 200) }));
    }
  }
  return out;
}
