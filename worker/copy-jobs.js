/**
 * The jobs that copy sites, as GitHub sees them.
 *
 * A site is copied by a job on a GitHub Actions machine (bring.js), in a
 * private repository, and GitHub gives an organization a fixed number of free
 * minutes a month for those (2,000 on the free plan). When they are used up,
 * GitHub still takes the order for a job, answers that all is well, and ends
 * the job in a few seconds without starting it. Nobody is told: the person waits
 * half an hour for a copy that was never begun. Two things are done here, from
 * the five-minute schedule, with the token of the app that makes repositories:
 *
 *   overJobs      which of the copies being made are over at GitHub with
 *                 nothing said to Kiln, so that they are given up on within
 *                 minutes (bring.js sweepCopies does the giving up)
 *   watchMinutes  how many minutes the month's copies have used, every six
 *                 hours. The operator is told once at 60 and once at 90 in a
 *                 hundred of the month's minutes
 *
 * CONVERT_MONTH_MINUTES says how many minutes a month there are, once a budget
 * on GitHub has made them more than the free ones. Neither ever throws.
 */

export const FREE_MINUTES = 2000;
export const TELL_AT = [0.9, 0.6];                  // the higher one first: whoever passes both at once is told of that one only
export const LOOK_EVERY_MS = 6 * 3600 * 1000;
export const QUIET_MS = 3 * 60000;                  // a copy younger than this is not asked after: GitHub may not have it in its list yet
const ANSWER_MS = 90000;                            // what a job that is over has had to send its answer in
const MOST_PAGES = 10;                              // of 100 runs each: GitHub lists a thousand at most
const KEEP_S = 40 * 86400;

const said = (evt, e) => console.warn(JSON.stringify({ evt, detail: String((e && e.message) || e).slice(0, 200) }));
const at = (text) => { const n = Date.parse(text || ''); return Number.isFinite(n) ? n : null; };
const ranFor = (run) => { const a = at(run.run_started_at || run.created_at), b = at(run.updated_at); return a === null || b === null || b < a ? 0 : Math.round((b - a) / 1000); };

export function monthMinutes(env) {
  const n = Number(String((env && env.CONVERT_MONTH_MINUTES) || '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n) : FREE_MINUTES;
}

/** What a run costs: GitHub counts its two jobs apart and rounds each up, so one minute more than the clock says, rounded up. Never too low. */
export const runMinutes = (run) => Math.ceil(ranFor(run) / 60) + 1;

/** A job GitHub refused to run is over with no steps at all. A list that cannot be read says nothing, and the run counts as begun. */
async function neverBegan(run, ask) {
  try {
    const r = await ask(`/actions/runs/${Number(run.id)}/jobs`);
    const jobs = r.ok ? (await r.json()).jobs || [] : [];
    return jobs.length > 0 && jobs.every(j => !(j.steps || []).length);
  } catch { return false; }
}

/**
 * Which of these copies are over at GitHub without a word to Kiln:
 * Map of the copy's id → 'no_job' (never begun) or 'tool' (begun, and stopped).
 *
 *   rows   the copies being made: { id, asked_at }
 *   ask    (path) => GitHub's answer, asked in the copying repository
 *
 * A run is known by its name, which holds the copy's id (`run-name` in the
 * job's file). One that ended well is left to the half hour: its answer is
 * still on the way, or was refused for a reason that is noted elsewhere.
 */
export async function overJobs(rows, { ask, now = Date.now() } = {}) {
  const over = new Map();
  const quiet = (rows || []).filter(r => now - Number(r.asked_at || 0) >= QUIET_MS);
  if (!quiet.length || !ask) return over;
  try {
    const r = await ask('/actions/runs?event=workflow_dispatch&per_page=100');
    if (!r.ok) throw new Error(`the list of runs answered ${r.status}`);
    const runs = (await r.json()).workflow_runs || [];
    for (const row of quiet) {
      const run = runs.find(x => x && x.display_title === `copy ${row.id}`);
      if (!run || run.status !== 'completed' || run.conclusion === 'success') continue;
      const ended = at(run.updated_at);
      if (ended === null || now - ended < ANSWER_MS) continue;
      over.set(row.id, await neverBegan(run, ask) ? 'no_job' : 'tool');
    }
  } catch (e) { said('copy_jobs_not_read', e); }
  return over;
}

/**
 * Counts the minutes the month's copies have used and tells the operator when
 * they run short. Answers { looked, used, of } and never throws.
 */
export async function watchMinutes(env, { ask, repo, note = async () => {}, now = Date.now() } = {}) {
  const month = new Date(now).toISOString().slice(0, 7), key = `copymins:${month}`, of = monthMinutes(env);
  try {
    const last = await env.KILN.get(key, 'json');
    if (last && now - Number(last.at || 0) < LOOK_EVERY_MS) return { looked: false, used: Number(last.used) || 0, of };
    let used = 0, listed = 0, all = 0;
    for (let page = 1; page <= MOST_PAGES; page++) {
      const r = await ask(`/actions/runs?created=${encodeURIComponent(`>=${month}-01`)}&per_page=100&page=${page}`);
      if (!r.ok) throw new Error(`the month's runs answered ${r.status}`);
      const said = await r.json(), runs = said.workflow_runs || [];
      listed += runs.length; all = Math.max(all, Number(said.total_count) || 0);
      for (const run of runs) used += runMinutes(run);
      if (runs.length < 100) break;
    }
    // GitHub lists a thousand runs for one question and says how many there were: the rest are counted at the same average.
    if (listed && all > listed) used = Math.round(used * all / listed);
    const told = Number(last && last.told) || 0, now_at = TELL_AT.find(x => used >= x * of) || 0;
    // Kept before the note is sent: a note that fails is one mail less, and a record that fails would be a mail every five minutes.
    await env.KILN.put(key, JSON.stringify({ at: now, used, told: Math.max(told, now_at) }), { expirationTtl: KEEP_S });
    if (now_at > told) {
      const org = String(repo || '').split('/')[0], n = (x) => x.toLocaleString('en-US');
      try {
        await note(`Copying sites has used ${n(used)} of this month's ${n(of)} GitHub minutes`, [
          'When they are used up, GitHub stops starting the jobs that copy sites, and nobody can bring a site in until the first of next month. Sites that are up, and editing them, are not touched.',
          `A copy takes about five minutes, so about ${n(Math.max(0, Math.floor((of - used) / 5)))} more copies fit in this month.`,
          `To have more: give ${org} a payment method and a budget for Actions at https://github.com/organizations/${org}/settings/billing. A minute costs $0.006, so a copy costs about three cents.`,
          'Then set CONVERT_MONTH_MINUTES on the service to the new number of minutes, so that this note comes at the right time.',
        ]);
      } catch { /* the record says it was told */ }
    }
    return { looked: true, used, of };
  } catch (e) { said('copy_minutes_not_counted', e); return { looked: false, used: 0, of }; }
}
