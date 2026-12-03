/**
 * The sites an account no longer has, for the operator's list (needs.js) and
 * the notes the operator writes (operator-write.js). A removed site's row is
 * gone, so this reads what is kept beside it and keeps nothing itself:
 *
 *   - the activity record's lines that say a site was added or removed. A
 *     line that says a site was removed is enough by itself: on a database
 *     where the record began after the account, the line that said the site
 *     was added was never written.
 *   - the starts of sites Kiln keeps the files of (kept_starts), whose rows
 *     stay when the site is removed, and are older than the activity record.
 *
 * The mark a removal leaves for a repository (`cloudgone:`) names no account,
 * and a copy that failed leaves a row and no site, so neither is read as a
 * sign that an account has had a site.
 *
 * pastSites(env, { account }) answers a Map: account id → { had_site: true,
 * taken_off }. An account that is not in it has never had a site as far as
 * anything kept can tell. `taken_off` is { at, site_id, name } for the last
 * site the person removed themselves, else null (a site the operator removed
 * is not something to ask the person about). `name` is the address the site
 * was copied in from, where it was copied in; nothing else keeps the name of
 * a site that is gone. With `account`, only that account is read. It never
 * throws: what cannot be read is done without.
 */
import { activityOn } from './activity.js';

const hostOf = (address) => { try { return new URL(address).host || null; } catch { return null; } };
const notRead = (what, e) => { try { console.warn(JSON.stringify({ evt: 'past_sites_not_read', what, detail: String(e?.message || e).slice(0, 160) })); } catch { /* never */ } };

export async function pastSites(env, { account = null } = {}) {
  const past = new Map();
  const db = env?.kiln_cloud;
  if (!db) return past;
  const of = (id) => { if (!past.has(id)) past.set(id, { had_site: true, taken_off: null }); return past.get(id); };
  const all = async (sql, binds = []) => { const st = db.prepare(sql); return (await (binds.length ? st.bind(...binds) : st).all())?.results || []; };
  const only = account ? ' AND account_id = ?' : '';
  const who = account ? [String(account)] : [];
  if (activityOn(env)) {
    try {
      // Oldest first, so the last removal by the person is the one that stays.
      for (const l of await all(`SELECT account_id, site_id, kind, "by", at FROM activity WHERE kind IN ('site_added', 'site_removed') AND account_id IS NOT NULL${only} ORDER BY at, id`, who)) {
        const p = of(l.account_id);
        if (l.kind === 'site_removed' && l.by === 'person' && Number(l.at) > 0) p.taken_off = { at: Number(l.at), site_id: l.site_id || null, name: null };
      }
    } catch (e) { notRead('activity', e); }
  }
  try { for (const r of await all(`SELECT DISTINCT account_id FROM kept_starts WHERE site_id IS NOT NULL${only}`, who)) of(r.account_id); }
  catch (e) { notRead('kept_starts', e); }
  const gone = [...past.values()].filter(p => p.taken_off?.site_id);
  if (gone.length) {
    try {
      const from = new Map((await all(`SELECT site_id, address FROM conversions WHERE site_id IN (SELECT site_id FROM activity WHERE kind = 'site_removed')`)).map(r => [r.site_id, hostOf(r.address)]));
      for (const p of gone) p.taken_off.name = from.get(p.taken_off.site_id) || null;
    } catch (e) { notRead('conversions', e); }
  }
  return past;
}
