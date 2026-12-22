/**
 * Marks and counts that hold when requests arrive at the same moment.
 *
 * A cap that is read and then written lets every request of a burst read the
 * old count before any of them writes the new one. Here each mark and each
 * count is one row of `gates` (migration 0029), and taking one is one
 * statement that checks and writes together. The database says how many rows
 * the statement changed: 1 when this request got the mark or a place in the
 * count, 0 when it did not.
 *
 *   · A key is a word for what is held, then ids, days and hashes. Never an
 *     address, a name or anything a person typed.
 *   · `most` is how many may be taken in one window (1 for a mark).
 *   · `until` is when the window ends (ms). From then on the next take
 *     starts a new window, and pruneGates removes the row a day later.
 *
 * Nothing here catches: a caller decides what a database that cannot count
 * means, and none of them takes it to mean "go ahead".
 */

const DAY = 86400e3;

const TAKE = `INSERT INTO gates (key, n, until) VALUES (?, 1, ?)
  ON CONFLICT(key) DO UPDATE SET
    n = CASE WHEN gates.until <= ? THEN 1 ELSE gates.n + 1 END,
    until = CASE WHEN gates.until <= ? THEN excluded.until ELSE gates.until END
  WHERE gates.until <= ? OR gates.n < ?`;

/** Takes the mark, or one place in the count. True when this call got it. */
export async function take(db, key, { most = 1, until, now = Date.now() } = {}) {
  const r = await db.prepare(TAKE).bind(key, Number(until), now, now, now, most).run();
  return !!(r && r.meta && r.meta.changes);
}

/** Gives back what `take` got, for a thing that then did not happen (an email that did not leave). */
export async function giveBack(db, key) {
  await db.prepare('UPDATE gates SET n = n - 1 WHERE key = ? AND n > 0').bind(key).run();
}

/**
 * A lock on something one request at a time may do, or null while another holds it. It is held for `ms` from its last
 * sign of life. `still(sure)` says it is held by this caller yet and holds it for longer; it asks the database when a
 * quarter of that time has gone by, and always when `sure`. False means the time ran out and another has begun. `drop`
 * lets it go, and never takes away a lock that is another's by now.
 *
 * Not a key of KV: that goes on answering what it held for up to a minute after it was written or deleted, and two
 * requests that read it at the same moment both go ahead.
 */
export async function hold(db, key, ms) {
  let until = Date.now() + ms;
  try { if (!(await take(db, key, { until }))) return null; }
  catch (e) {
    if (!/no such table/i.test(String(e?.message || e))) throw e;
    return { still: async () => true, drop: async () => {} };   // a database migration 0029 has not reached: everything goes on as ever, with nothing to hold it by
  }
  return {
    still: async (sure = false) => {
      if (!sure && until - Date.now() > ms * 0.75) return true;
      const next = Math.max(Date.now() + ms, until + 1);
      const r = await db.prepare('UPDATE gates SET until = ? WHERE key = ? AND until = ?').bind(next, key, until).run();
      if (!r?.meta?.changes) return false;
      until = next;
      return true;
    },
    drop: async () => { await db.prepare('DELETE FROM gates WHERE key = ? AND until = ?').bind(key, until).run(); },
  };
}

/** Notes a moment under a key, whatever stood there, and reads it: 0 when none is noted. */
export async function noteUntil(db, key, until) {
  await db.prepare('INSERT INTO gates (key, n, until) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET until = excluded.until').bind(key, Number(until)).run();
}
export async function notedUntil(db, key) {
  return Number((await db.prepare('SELECT until FROM gates WHERE key = ?').bind(key).first())?.until) || 0;
}

/** Removes the rows whose window ended more than a day ago. `{ ran: false }` for a database migration 0029 has not reached. */
export async function pruneGates(env, { now = Date.now() } = {}) {
  try {
    const r = await env.kiln_cloud.prepare('DELETE FROM gates WHERE until < ?').bind(now - DAY).run();
    return { ran: true, removed: Number(r?.meta?.changes) || 0 };
  } catch (e) {
    if (/no such (column|table)/i.test(String(e?.message || e))) return { ran: false };
    throw e;
  }
}
