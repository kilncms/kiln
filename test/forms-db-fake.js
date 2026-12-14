/**
 * A small stand-in for the forms tables, for the forms tests that must also
 * run where node:sqlite is missing (Node 20). It is not a database: it plays
 * only the statements listed here, on plain arrays, and a statement it does
 * not know throws and is kept in `unplayed`, which every test checks is empty,
 * so a statement the worker changes fails here instead of passing unseen.
 * test/d1-fake.js runs the worker's real SQL on Node 22. Not a test file.
 */
const norm = (sql) => String(sql).replace(/\s+/g, ' ').trim();
const low = (v) => String(v).toLowerCase();
const TAKE_HEAD = 'INSERT INTO gates (key, n, until) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET';

export function formsDb({ sites = [], forms = [], entries = [] } = {}) {
  const t = { sites: sites.map(r => ({ ...r })), forms: forms.map(r => ({ ...r })), entries: entries.map(r => ({ ...r })), gates: new Map() };
  const unplayed = [];
  const count = { asked: 0, entry: entries.reduce((m, e) => Math.max(m, e.id), 0) };
  const siteCols = (s) => (s ? { id: s.id, account_id: s.account_id, origin: s.origin, status: s.status, access_until: s.access_until ?? null } : null);
  const of = (id) => t.entries.filter(e => e.form_id === id);
  const counted = (f) => (f ? { ...f, entries: of(f.id).length, newest: of(f.id).reduce((m, e) => Math.max(m, e.at), 0) || null } : null);
  const inOrder = (a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1);
  const plays = new Map(Object.entries({
    'SELECT id, account_id, origin, status, access_until FROM sites WHERE lower(repo) = lower(?) AND account_id = ? AND kept = 1':
      { first: ([repo, acct]) => siteCols(t.sites.find(s => low(s.repo) === low(repo) && s.account_id === acct && s.kept === 1)) },
    'SELECT id, account_id, origin, status, access_until FROM sites WHERE lower(repo) = lower(?)':
      { all: ([repo]) => t.sites.filter(s => low(s.repo) === low(repo)).map(siteCols) },
    'SELECT id, origin, status, access_until FROM sites WHERE id = ? AND account_id = ?':
      { first: ([id, acct]) => { const s = siteCols(t.sites.find(x => x.id === id && x.account_id === acct)); if (s) delete s.account_id; return s; } },
    // A site's other addresses (formHosts): this stand-in has none, so a site answers on the address on record and its www twin.
    "SELECT url AS v FROM hosting WHERE site_id = ? AND state != 'removing'": { first: () => null },
    "SELECT name AS v FROM domains WHERE site_id = ? AND state = 'live'": { first: () => null },
    'SELECT host_origin AS v FROM own_moves WHERE site_id = ? AND (seen_at IS NOT NULL OR done_at IS NOT NULL)': { first: () => null },
    'SELECT * FROM forms WHERE site_id = ? ORDER BY created_at, id': { all: ([site]) => t.forms.filter(f => f.site_id === site).sort(inOrder).map(f => ({ ...f })) },
    'SELECT * FROM forms WHERE id = ? AND site_id = ?': { first: ([id, site]) => { const f = t.forms.find(x => x.id === id && x.site_id === site); return f ? { ...f } : null; } },
    'SELECT COUNT(*) AS n FROM forms WHERE site_id = ?': { first: ([site]) => ({ n: t.forms.filter(f => f.site_id === site).length }) },
    'SELECT f.*, 0 AS entries, NULL AS newest FROM forms f WHERE f.id = ?': { first: ([id]) => { const f = t.forms.find(x => x.id === id); return f ? { ...f, entries: 0, newest: null } : null; } },
    'UPDATE forms SET name = ?, fields = ?, thanks = ?, redirect = ?, notify_owner = ?, off = ?, updated_at = ?, fields_prev = ? WHERE id = ? AND site_id = ? AND updated_at = ?':
      { run: ([name, fields, thanks, redirect, notify_owner, off, updated_at, fields_prev, id, site, was]) => { const f = t.forms.find(x => x.id === id && x.site_id === site && x.updated_at === was); if (!f) return 0; Object.assign(f, { name, fields, thanks, redirect, notify_owner, off, updated_at, fields_prev }); return 1; } },
    'UPDATE forms SET name = ?, fields = ?, thanks = ?, redirect = ?, notify_owner = ?, off = ?, updated_at = ? WHERE id = ? AND site_id = ? AND updated_at = ?':
      { run: ([name, fields, thanks, redirect, notify_owner, off, updated_at, id, site, was]) => { const f = t.forms.find(x => x.id === id && x.site_id === site && x.updated_at === was); if (!f) return 0; Object.assign(f, { name, fields, thanks, redirect, notify_owner, off, updated_at }); return 1; } },
    'INSERT INTO forms (id, site_id, name, fields, thanks, redirect, notify_owner, off, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM forms WHERE site_id = ?) < ?':
      { run: ([id, site_id, name, fields, thanks, redirect, notify_owner, off, created_at, updated_at, site, most]) => { if (t.forms.filter(f => f.site_id === site).length >= most) return 0; t.forms.push({ id, site_id, name, fields, thanks, redirect, notify_owner, off, created_at, updated_at, owner_stop: null }); return 1; } },
    'DELETE FROM forms WHERE id = ? AND site_id = ? AND NOT EXISTS (SELECT 1 FROM form_entries WHERE form_id = ?)':
      { run: ([id, site, form]) => { const i = t.forms.findIndex(x => x.id === id && x.site_id === site); if (i === -1 || of(form).length) return 0; t.forms.splice(i, 1); return 1; } },
    'UPDATE forms SET owner_stop = NULL WHERE id = ? AND site_id = ?': { run: ([id, site]) => { const f = t.forms.find(x => x.id === id && x.site_id === site); if (f) f.owner_stop = null; return f ? 1 : 0; } },
    'SELECT f.*, (SELECT COUNT(*) FROM form_entries e WHERE e.form_id = f.id) AS entries, (SELECT MAX(at) FROM form_entries e WHERE e.form_id = f.id) AS newest FROM forms f WHERE f.id = ?':
      { first: ([id]) => counted(t.forms.find(x => x.id === id)) },
    'SELECT * FROM form_recipients WHERE form_id = ? ORDER BY id': { all: () => [] },
    'SELECT f.id, f.site_id, f.name, f.fields, f.thanks, f.redirect, f.notify_owner, f.off, s.account_id, s.origin, s.status, s.access_until FROM forms f JOIN sites s ON s.id = f.site_id WHERE f.id = ?':
      { first: ([id]) => { const f = t.forms.find(x => x.id === id), s = f && t.sites.find(x => x.id === f.site_id); return s ? { id: f.id, site_id: f.site_id, name: f.name, fields: f.fields, thanks: f.thanks, redirect: f.redirect, notify_owner: f.notify_owner, off: f.off, account_id: s.account_id, origin: s.origin, status: s.status, access_until: s.access_until ?? null } : null; } },
    'SELECT f.*, s.account_id, s.origin, s.status, s.access_until FROM forms f JOIN sites s ON s.id = f.site_id WHERE f.id = ?':
      { first: ([id]) => { const f = t.forms.find(x => x.id === id), s = f && t.sites.find(x => x.id === f.site_id); return s ? { ...f, account_id: s.account_id, origin: s.origin, status: s.status, access_until: s.access_until ?? null } : null; } },
    'UPDATE forms SET off = ?, updated_at = ? WHERE id = ? AND site_id = ?': { run: ([off, updated_at, id, site]) => { const f = t.forms.find(x => x.id === id && x.site_id === site); if (f) Object.assign(f, { off, updated_at }); return f ? 1 : 0; } },
    'DELETE FROM form_recipients WHERE form_id = ?': { run: () => 0 },
    'UPDATE gates SET n = n - 1 WHERE key = ? AND n > 0': { run: ([key]) => { const g = t.gates.get(key); if (!g || g.n <= 0) return 0; g.n--; return 1; } },
    'SELECT COUNT(*) AS n FROM form_entries WHERE site_id = ?': { first: ([site]) => ({ n: t.entries.filter(e => e.site_id === site).length }) },
    'INSERT INTO form_entries (form_id, site_id, at, expires_at, data, page, emailed) SELECT ?, ?, ?, ?, ?, ?, 0 WHERE EXISTS (SELECT 1 FROM forms WHERE id = ? AND off = 0) RETURNING id':
      { first: ([form_id, site_id, at, expires_at, data, page, open]) => { const f = t.forms.find(x => x.id === open); if (!f || Number(f.off)) return null; const id = ++count.entry; t.entries.push({ id, form_id, site_id, at, expires_at, data, page, emailed: 0, not_emailed: null, copies: 0 }); return { id }; } },
    'UPDATE form_entries SET not_emailed = ? WHERE id = ?': { run: ([why, id]) => { const e = t.entries.find(x => x.id === id); if (e) e.not_emailed = why; return e ? 1 : 0; } },
    'SELECT * FROM form_entries WHERE form_id = ? AND expires_at > ? ORDER BY id DESC LIMIT ?':
      { all: ([form, now, most]) => of(form).filter(e => e.expires_at > now).sort((a, b) => b.id - a.id).slice(0, most).map(e => ({ ...e })) },
  }));
  // gates.js take: a place under `most` until `until`; a count whose time has passed starts again.
  const take = { run: ([key, until, now, , , most]) => {
    const g = t.gates.get(key);
    if (!g) { t.gates.set(key, { n: 1, until }); return 1; }
    if (g.until <= now) { g.n = 1; g.until = until; return 1; }
    if (g.n < most) { g.n++; return 1; }
    return 0;
  } };
  const statement = (sql, args = []) => {
    const key = norm(sql);
    const play = plays.get(key) || (key.startsWith(TAKE_HEAD) ? take : null);
    const go = (kind) => {
      count.asked++;
      if (!play || !play[kind]) { unplayed.push(`${kind}: ${key}`); throw new Error(`forms-db-fake does not play this (${kind}): ${key}`); }
      return play[kind](args);
    };
    return {
      bind: (...a) => statement(sql, a),
      async first() { return go('first') ?? null; },
      async all() { return { results: go('all') }; },
      async run() { return { success: true, meta: { changes: Number(go('run')) || 0 } }; },
    };
  };
  return {
    tables: t, unplayed,
    get asked() { return count.asked; },
    prepare: (sql) => statement(sql),
    async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; },
  };
}
