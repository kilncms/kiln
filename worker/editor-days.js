/**
 * What Kiln records by itself about the editing of a site (migration 0029),
 * so the operator can tell a site whose editor nobody opened from one that
 * was opened and never published:
 *
 *   - the days a site's editor was opened: one row for a site and a day
 *     (`editor_days`), with the first moment of that day. Never who opened
 *     it, what they looked at or changed, or for how long.
 *   - how many changes were published on a site, and the moment of the first
 *     (`sites.publishes`, `sites.first_publish`), on the site's own row.
 *
 * Both are written, and read for the operator, only while the service's
 * EDITOR_DAYS setting is "on" (engage.js editorDaysOn). Nothing that writes
 * here ever throws: a day or a count that cannot be kept is said in one log
 * line and dropped, and the editor's ping and the publish go on as before. On
 * a database migration 0029 has not reached nothing is kept and nothing is
 * said.
 *
 * Removing does not wait for the setting. A site's days go when the site is
 * removed, and days older than EDITOR_DAYS_KEEP go on the five-minute
 * schedule, also after the setting was turned off again: what was kept is
 * never kept longer because the recording stopped.
 *
 *   noteEditorDay     the editor was opened on a site today (index.js noteEditorBuild)
 *   countPublish      one more publish on a site (cloud.js notePublish)
 *   forgetEditorDays  a site's days, when the site is removed
 *   pruneEditorDays   days older than EDITOR_DAYS_KEEP, and those of sites no longer on Kiln (the five-minute schedule)
 *   editorDaysBySite  for the operator: per site, the days in the last EDITOR_DAYS_WINDOW, the first moment and the last day
 */
import { editorDaysOn, notReady } from './engage.js';
import { dayIn, operatorTimeZone } from './customer-card.js';

export const EDITOR_DAYS_KEEP = 400;     // days a row is kept, as feature use
export const EDITOR_DAYS_WINDOW = 30;    // the operator is told the days in the last 30, today among them
const DAY = 24 * 3600 * 1000;
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

function notKept(evt, e) {
  if (notReady(e)) return;   // migration 0029 has not reached this database: there is nowhere to keep it
  try { console.warn(JSON.stringify({ evt, detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ }
}

/**
 * The editor of the site of `repo` was opened at `now`. One row for the site
 * and the day (the operator's time zone), holding the first moment: a second
 * call that day changes nothing. `had` is the day the caller already knows
 * was written (index.js keeps it beside the editor build it reads anyway), so
 * a site costs about one statement a day and no read. A repository that is no
 * site on Kiln matches nothing.
 *
 * Answers the day when it is on record or was asked for just now, and null
 * while the setting is off or when it could not be written (the next ping
 * tries again).
 */
export async function noteEditorDay(env, repo, { now = Date.now(), had = null } = {}) {
  if (!editorDaysOn(env)) return null;
  try {
    if (typeof repo !== 'string' || !REPO.test(repo)) return null;
    const at = Number(now) || Date.now();
    const day = dayIn(at, operatorTimeZone(env));
    if (had === day) return day;
    await env.kiln_cloud.prepare('INSERT OR IGNORE INTO editor_days (site_id, day, at) SELECT id, ?, ? FROM sites WHERE lower(repo) = lower(?)').bind(day, at, repo).run();
    return day;
  } catch (e) { notKept('editor_day_not_written', e); return null; }
}

/**
 * One more publish on every site of `repo`, and the moment of the first. It
 * counts what the activity record counts: one for each call of notePublish,
 * not held to once a minute. Answers true when a site's row was changed.
 */
export async function countPublish(env, repo, { now = Date.now() } = {}) {
  if (!editorDaysOn(env)) return false;
  try {
    if (typeof repo !== 'string' || !repo) return false;
    const r = await env.kiln_cloud.prepare('UPDATE sites SET publishes = COALESCE(publishes, 0) + 1, first_publish = COALESCE(first_publish, ?) WHERE lower(repo) = lower(?)')
      .bind(Number(now) || Date.now(), repo).run();
    return !!r?.meta?.changes;
  } catch (e) { notKept('publish_not_counted', e); return false; }
}

/** A site's days go when the site does, whatever the setting says. It never throws: a removal goes on whatever happens here. */
export async function forgetEditorDays(env, siteId) {
  if (!env?.kiln_cloud || !siteId) return false;
  try { await env.kiln_cloud.prepare('DELETE FROM editor_days WHERE site_id = ?').bind(String(siteId)).run(); return true; }
  catch (e) { notKept('editor_days_not_removed', e); return false; }
}

/**
 * Days more than EDITOR_DAYS_KEEP days back go, and so do the days of a site
 * no longer on Kiln, whatever the setting says. A day exactly that old stays
 * one more day. It throws when the database cannot be asked (cronJob says
 * so); a database without the table has nothing to remove.
 */
export async function pruneEditorDays(env, { now = Date.now() } = {}) {
  if (!env?.kiln_cloud) return { ran: false };
  try {
    await env.kiln_cloud.prepare('DELETE FROM editor_days WHERE day < ? OR site_id NOT IN (SELECT id FROM sites)')
      .bind(dayIn((Number(now) || Date.now()) - EDITOR_DAYS_KEEP * DAY, operatorTimeZone(env))).run();
    return { ran: true };
  } catch (e) { if (notReady(e)) return { ran: false }; throw e; }
}

/**
 * For the operator only: a Map of site id to { days, first, last }: on how
 * many days of the last EDITOR_DAYS_WINDOW the editor was opened, the first
 * moment on record (ms) and the last day (YYYY-MM-DD). A site with no row is
 * not in it. Null while the setting is off or the table cannot be read, and
 * then nothing is said about any site.
 */
export async function editorDaysBySite(env, { now = Date.now() } = {}) {
  if (!editorDaysOn(env)) return null;
  try {
    const since = dayIn((Number(now) || Date.now()) - (EDITOR_DAYS_WINDOW - 1) * DAY, operatorTimeZone(env));
    const rows = (await env.kiln_cloud.prepare('SELECT site_id, MIN(at) AS first, MAX(day) AS last, SUM(CASE WHEN day >= ? THEN 1 ELSE 0 END) AS days FROM editor_days GROUP BY site_id').bind(since).all())?.results || [];
    return new Map(rows.map(r => [r.site_id, { days: Number(r.days) || 0, first: Number(r.first) || null, last: r.last || null }]));
  } catch (e) { notKept('editor_days_not_read', e); return null; }
}
