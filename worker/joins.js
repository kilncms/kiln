/**
 * One person, one account: two accounts of the same person made into one,
 * and the rule for which addresses prove a person by themselves.
 *
 *   keptAccount      which of two accounts stays (the one with billing, else
 *                    the older), or why they cannot be joined
 *   joinAccounts     the join itself: one D1 batch, all or nothing, leaving a
 *                    row in account_joins (migration 0034) that reads back
 *   afterJoin        the key-value store afterwards: the joined account's
 *                    marks copied, its counters and sign-ins deleted
 *   joinedAway       whether an account id was joined into another (a sign-in
 *                    that still names it is signed out)
 *   accountByOldToken the account a joined account's stop link now stops
 *   provedAddress    an address that proves a person by itself, or null
 *   mayAddWay        whether an account may take a new way to sign in
 *
 * Nothing here is called by a route yet: the sign-in paths, the person's join
 * and the operator's join come later. Every function answers "not ready" on a
 * database migration 0034 has not reached.
 *
 * The rule (docs: the one-account design). A person is known by an address
 * proved to be theirs. An address proves a person by itself only when it comes
 * from whoever runs the mailbox: Google for a Gmail address or for a Workspace
 * account whose `hd` is the address's domain, or our own emailed link opened
 * just now. Nothing GitHub gives proves anything by itself. Addresses are
 * lower-cased and trimmed, nothing else: dots and +tags are left as typed.
 */

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const COLUMN_RE = /^[a-z_][a-z0-9_]*$/;
const BY = new Set(['person', 'operator']);

// What an account carries, as SQL about the row named `a`.
const set = (a, c) => `(COALESCE(${a}.${c}, '') <> '')`;
const HAS_GITHUB = (a) => `(${a}.github_id IS NOT NULL OR ${set(a, 'github_login')})`;
/** Billing: a customer at Stripe or Lemon Squeezy on the account, or on any of its sites a customer or a subscription. */
const BILLS = (a) => `(${set(a, 'stripe_customer_id')} OR ${set(a, 'ls_customer_id')} OR EXISTS (SELECT 1 FROM sites s WHERE s.account_id = ${a}.id AND (${set('s', 'stripe_customer_id')} OR ${set('s', 'stripe_subscription_id')} OR ${set('s', 'ls_subscription_id')})))`;

const missingTable = (e) => /no such table: account_joins/i.test(String(e?.message || e));
const refused = (why, more = {}) => ({ ok: false, refused: why, ...more });

/**
 * Which of two accounts stays when they are joined. The one with billing; if
 * neither has billing, the older (`created_at`; the same moment keeps `a`).
 * Refused: `same`, `missing` (either is not there), `both_billing` (done by
 * hand), `both_github` | `both_google` | `both_email` (one way of each kind
 * per account), `operator` (the operator's own account, in an operator's join).
 */
export async function keptAccount(env, a, b, { by = 'person', adminId = env?.CLOUD_ADMIN_ID } = {}) {
  if (!env?.kiln_cloud) return refused('not_ready');
  if (!ID_RE.test(String(a || '')) || !ID_RE.test(String(b || ''))) return refused('missing');
  if (a === b) return refused('same');
  const rows = (await env.kiln_cloud.prepare(`SELECT x.id, x.created_at, x.github_id, ${BILLS('x')} AS bills, ${HAS_GITHUB('x')} AS gh, ${set('x', 'google_sub')} AS google, ${set('x', 'signin_email')} AS email
    FROM accounts x WHERE x.id IN (?, ?)`).bind(a, b).all())?.results || [];
  const A = rows.find(r => r.id === a), B = rows.find(r => r.id === b);
  if (!A || !B) return refused('missing');
  const admin = String(adminId || '').trim();
  if (by === 'operator' && admin && [A, B].some(r => r.github_id !== null && String(r.github_id) === admin)) return refused('operator');
  if (A.bills && B.bills) return refused('both_billing');
  for (const [kind, why] of [['gh', 'both_github'], ['google', 'both_google'], ['email', 'both_email']]) if (A[kind] && B[kind]) return refused(why);
  if (A.bills || B.bills) return A.bills ? { ok: true, kept: a, joined: b } : { ok: true, kept: b, joined: a };
  return Number(B.created_at) < Number(A.created_at) ? { ok: true, kept: b, joined: a } : { ok: true, kept: a, joined: b };
}

/**
 * Join `joined` into `kept`, in one D1 batch: every statement is carried out,
 * or none is. The caller names which stays, as keptAccount said; when the rule
 * now keeps the other one (billing came since), it is refused as `other_stays`.
 * `by` is 'person' or 'operator'.
 *
 * The first statement writes the account_joins row, and the rule is checked
 * inside it: if either account is gone, the rule no longer holds, or this
 * account was joined already, it fails and so does the whole batch. Thirty
 * joins of one pair at once give one join; two opposite joins give one.
 *
 * Moves: ways to sign in (only where the kept account has none of that kind),
 * the billing reference, the automatic notes' stop (the earlier of two), pause
 * (the later) and stop-link token (when the kept account has none), the rows
 * of sites, forwards, registrations, kept_starts, conversions, activity,
 * uploads (where migration 0040 is in: a database without it joins as before),
 * security_log and customer_log, the card (the kept card's fields stay, blank
 * ones take the other's), the marks in gates keyed by the account (once marks
 * stay once, counts take the higher). One `accounts_joined` line on the kept
 * account. Then the joined row is deleted.
 *
 * Answers { ok: true, kept, joined } or { ok: false, refused }.
 */
export async function joinAccounts(env, kept, joined, by, { now = Date.now(), adminId = env?.CLOUD_ADMIN_ID } = {}) {
  if (!BY.has(by)) return refused('bad_by');
  const choice = await keptAccount(env, kept, joined, { by, adminId });
  if (!choice.ok) return choice;
  if (choice.kept !== kept) return refused('other_stays', { stays: choice.kept });
  const db = env.kiln_cloud;
  const row = await db.prepare('SELECT * FROM accounts WHERE id = ?').bind(joined).first();
  if (!row) return refused('missing');
  const columns = Object.keys(row).filter(c => COLUMN_RE.test(c));
  const at = Math.floor(Number(now)) || Date.now();
  const K = kept, J = joined;
  const s = (sql, ...args) => db.prepare(sql).bind(...args);
  // Sites made from files (migration 0040) carry the account on their upload row too.
  let uploads = true;
  try { await db.prepare('SELECT 1 FROM uploads LIMIT 1').first(); } catch { uploads = false; }
  // The addresses that pressed Stop on a form (form_stops, migration 0042) are kept by account.
  let stops = true;
  try { await db.prepare('SELECT 1 FROM form_stops LIMIT 1').first(); } catch { stops = false; }
  // The joined row as it was, read from the record the first statement writes (its ways are cleared next).
  const jv = (c) => `json_extract((SELECT from_row FROM account_joins WHERE from_id = '${J}'), '$.${c}')`;
  const NO_GH = `(github_id IS NULL AND COALESCE(github_login, '') = '')`;
  const blank = (c) => `COALESCE(${c}, '') = ''`;
  const stopEarlier = `(${jv('notes_stopped_at')} IS NOT NULL AND (notes_stopped_at IS NULL OR ${jv('notes_stopped_at')} < notes_stopped_at))`;
  // D1 refuses a GLOB or LIKE pattern longer than 50 bytes, and an account id is 36, so the id is never part of a
  // pattern: a short fixed prefix, then the id found with instr (":id:" after the prefix) or at the very end (":id").
  const mid = (n) => `instr(substr(key, ${n + 1}), ':' || ?1 || ':') > 0`;
  const end = (n) => `(length(key) >= ${n + 1} + length(?1) AND substr(key, -1 - length(?1)) = ':' || ?1)`;
  // Forms: frcpt-month:<account>:<address>:<place> and frcpt-asks:<account>:<day> (confirm emails to extra
  // addresses), fmail:acct:<account> (entry emails this hour).
  const gateKeys = `((key GLOB 'auto*' AND (${mid(4)} OR ${end(4)})) OR (key GLOB 'asks:*' AND ${mid(5)}) OR (key GLOB 'oalert:auto_*' AND (${mid(12)} OR ${end(12)}))
    OR (key GLOB 'frcpt-month:*' AND ${mid(11)}) OR (key GLOB 'frcpt-asks:*' AND ${mid(10)}) OR (key GLOB 'fmail:acct:*' AND ${end(10)}))`;
  // Of two stop records for one address, the earlier stop and the earlier once-more ask are kept, so a stop on
  // either account still holds and a once-more ask made by either counts as made.
  const earlier = (c) => `COALESCE(min(form_stops.${c}, excluded.${c}), form_stops.${c}, excluded.${c})`;
  const cardFields = ['came_for', 'left_reason', 'left_note', 'next_step', 'next_step_on'];
  const other = (c) => `(SELECT ${c} FROM customer_card WHERE account_id = ?2)`;
  const batch = [
    // 1. The record, and the rule, in one statement: a NULL into_id or from_row fails the batch.
    s(`INSERT INTO account_joins (from_id, into_id, from_row, at, "by") VALUES (?1,
        (SELECT k.id FROM accounts k, accounts j WHERE k.id = ?2 AND j.id = ?1 AND k.id <> j.id
           AND NOT (${BILLS('k')} AND ${BILLS('j')})
           AND NOT (${BILLS('j')} AND NOT ${BILLS('k')})
           AND NOT (NOT ${BILLS('k')} AND NOT ${BILLS('j')} AND COALESCE(j.created_at, 0) < COALESCE(k.created_at, 0))
           AND NOT (${HAS_GITHUB('k')} AND ${HAS_GITHUB('j')})
           AND NOT (${set('k', 'google_sub')} AND ${set('j', 'google_sub')})
           AND NOT (${set('k', 'signin_email')} AND ${set('j', 'signin_email')})),
        (SELECT json_object(${columns.map(c => `'${c}', "${c}"`).join(', ')}) FROM accounts WHERE id = ?1),
        ?3, ?4)`, J, K, at, by),
    // 2. The joined row lets go of its ways and its token first, so every UNIQUE index holds at each statement.
    s('UPDATE accounts SET github_id = NULL, github_login = NULL, google_sub = NULL, google_email = NULL, signin_email = NULL, notes_token = NULL WHERE id = ?', J),
    // 3. The kept row takes what it has none of. A way of one kind never replaces another of the same kind.
    s(`UPDATE accounts SET
        github_id = CASE WHEN ${NO_GH} THEN ${jv('github_id')} ELSE github_id END,
        github_login = CASE WHEN ${NO_GH} THEN ${jv('github_login')} ELSE github_login END,
        linked_at = CASE WHEN ${NO_GH} AND (${jv('github_id')} IS NOT NULL OR COALESCE(${jv('github_login')}, '') <> '') THEN COALESCE(linked_at, ${at}) ELSE linked_at END,
        google_sub = CASE WHEN ${blank('google_sub')} THEN ${jv('google_sub')} ELSE google_sub END,
        google_email = CASE WHEN ${blank('google_sub')} THEN ${jv('google_email')} ELSE google_email END,
        signin_email = CASE WHEN ${blank('signin_email')} THEN ${jv('signin_email')} ELSE signin_email END,
        stripe_customer_id = CASE WHEN ${blank('stripe_customer_id')} THEN ${jv('stripe_customer_id')} ELSE stripe_customer_id END,
        ls_customer_id = CASE WHEN ${blank('ls_customer_id')} THEN ${jv('ls_customer_id')} ELSE ls_customer_id END,
        notes_token = CASE WHEN notes_token IS NULL THEN ${jv('notes_token')} ELSE notes_token END,
        notes_stopped_at = CASE WHEN ${stopEarlier} THEN ${jv('notes_stopped_at')} ELSE notes_stopped_at END,
        notes_stopped_by = CASE WHEN ${stopEarlier} THEN ${jv('notes_stopped_by')} ELSE notes_stopped_by END,
        notes_paused_until = CASE WHEN ${jv('notes_paused_until')} IS NOT NULL AND (notes_paused_until IS NULL OR ${jv('notes_paused_until')} > notes_paused_until) THEN ${jv('notes_paused_until')} ELSE notes_paused_until END${columns.includes('waiting_off_at') ? `,
        waiting_off_at = COALESCE(waiting_off_at, ${jv('waiting_off_at')})` : ''}
      WHERE id = ?`, K),
    // 4. The rows that carry the account's id.
    ...['sites', 'forwards', 'registrations', 'kept_starts', 'conversions', 'activity', 'customer_log', ...(uploads ? ['uploads'] : [])]
      .map(t => s(`UPDATE ${t} SET account_id = ? WHERE account_id = ?`, K, J)),
    // The security log counts by hour: a line both accounts have is added together, then the rest move.
    s(`UPDATE security_log SET count = count + COALESCE((SELECT j.count FROM security_log j WHERE j.account_id = ?1 AND j.hour = security_log.hour
        AND j.kind = security_log.kind AND j.site_id = security_log.site_id AND j.detail = security_log.detail), 0) WHERE account_id = ?2`, J, K),
    s('UPDATE OR IGNORE security_log SET account_id = ? WHERE account_id = ?', K, J),
    s('DELETE FROM security_log WHERE account_id = ?', J),
    // 5. The card: moved when the kept account has none; else blank fields take the other's, and it goes.
    s('UPDATE customer_card SET account_id = ?1 WHERE account_id = ?2 AND NOT EXISTS (SELECT 1 FROM customer_card WHERE account_id = ?1)', K, J),
    s(`UPDATE customer_card SET ${cardFields.map(c => `${c} = COALESCE(NULLIF(${c}, ''), ${other(c)})`).join(', ')},
        same_as = CASE WHEN ${blank('off_list')} THEN ${other('same_as')} ELSE same_as END,
        off_list = CASE WHEN ${blank('off_list')} THEN ${other('off_list')} ELSE off_list END,
        updated_at = max(COALESCE(updated_at, 0), COALESCE(${other('updated_at')}, 0))
      WHERE account_id = ?1`, K, J),
    s('DELETE FROM customer_card WHERE account_id = ?', J),
    s('UPDATE customer_card SET same_as = ? WHERE same_as = ?', K, J),
    s("UPDATE customer_card SET off_list = NULL, same_as = NULL WHERE account_id = ?1 AND same_as = ?1", K),
    // 6. Marks and counts in gates: once marks stay once, counts take the higher.
    s(`INSERT INTO gates (key, n, until) SELECT replace(key, ':' || ?1, ':' || ?2), n, until FROM gates WHERE ${gateKeys}
        ON CONFLICT(key) DO UPDATE SET n = max(gates.n, excluded.n), until = max(gates.until, excluded.until)`, J, K),
    s(`DELETE FROM gates WHERE ${gateKeys}`, J),
    // Stops pressed on the joined account's forms hold for the kept account's forms (the five-minute job would
    // otherwise remove them with the joined account).
    ...(stops ? [
      s(`INSERT INTO form_stops (account_id, email_hash, stopped_at, reasked_at) SELECT ?2, email_hash, stopped_at, reasked_at FROM form_stops WHERE account_id = ?1
          ON CONFLICT (account_id, email_hash) DO UPDATE SET stopped_at = ${earlier('stopped_at')}, reasked_at = ${earlier('reasked_at')}`, J, K),
      s('DELETE FROM form_stops WHERE account_id = ?', J),
    ] : []),
    // 7. One line on the kept account's record. Which account came in is in account_joins.
    s('INSERT INTO activity (at, account_id, site_id, kind, "by", detail) VALUES (?, ?, NULL, \'accounts_joined\', ?, NULL)', at, K, by),
    // 8. The joined row goes.
    s('DELETE FROM accounts WHERE id = ?', J),
  ];
  try {
    await db.batch(batch);
  } catch (e) {
    if (missingTable(e)) return refused('not_ready');
    let done = null;
    try { done = await db.prepare('SELECT into_id FROM account_joins WHERE from_id = ?').bind(J).first(); } catch { done = null; }
    return done ? refused('already_joined', { into: done.into_id }) : refused('changed');
  }
  return { ok: true, kept: K, joined: J };
}

/**
 * The key-value store after a join. Not part of the batch: if it stops half way,
 * nothing is lost (a sign-in that names the joined account is signed out anyway,
 * joinedAway). Copies the joined account's copy marks (`brought:`) and kept-site
 * marks (`keptup:`) to the kept id where it has none, renames the automatic
 * notes' alert marks, deletes its counters, caches, lock and hidden lines, and
 * deletes every dashboard sign-in whose value names it.
 */
export async function afterJoin(env, kept, joined) {
  const kv = env?.KILN, out = { copied: 0, deleted: 0, sessions: 0 };
  if (!kv || !ID_RE.test(String(kept || '')) || !ID_RE.test(String(joined || ''))) return out;
  const keys = async (prefix) => {
    const found = []; let cursor;
    do { const r = await kv.list({ prefix, cursor }); found.push(...(r.keys || [])); cursor = r.list_complete ? undefined : r.cursor; } while (cursor);
    return found;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const move = async ({ name, expiration }, to) => {
    if (to !== name && (await kv.get(to)) === null && !(expiration && expiration - nowSec < 60)) {
      const v = await kv.get(name);
      if (v !== null) { await kv.put(to, v, expiration ? { expiration } : undefined); out.copied++; }
    }
    await kv.delete(name); out.deleted++;
  };
  const step = async (fn) => { try { await fn(); } catch (e) { console.warn(JSON.stringify({ evt: 'after_join_step_failed', detail: String(e?.message || e).slice(0, 160) })); } };
  for (const p of ['brought:', 'keptup:']) await step(async () => { for (const k of await keys(`${p}${joined}:`)) await move(k, `${p}${kept}:${k.name.slice(p.length + joined.length + 1)}`); });
  await step(async () => { for (const k of await keys('oalert:auto_')) if (k.name.includes(`:${joined}`)) await move(k, k.name.replaceAll(`:${joined}`, `:${kept}`)); });
  for (const p of [`keeplock:${joined}`, `welcomen:${joined}:`, `cgh:${joined}`, `cghn:${joined}:`, `linkn:${joined}:`, `regsearch:d:${joined}`, `regsearch:h:${joined}`, `addr-again:${joined}:`, `addr-asks:${joined}:`]) {
    await step(async () => { for (const k of await keys(p)) { await kv.delete(k.name); out.deleted++; } });
  }
  await step(async () => { for (const k of await keys('nhide:')) if (k.name.includes(`:${joined}:`) || k.name.endsWith(`:${joined}`)) { await kv.delete(k.name); out.deleted++; } });
  await step(async () => {
    for (const k of await keys('csess:')) {
      let s = null;
      try { s = JSON.parse((await kv.get(k.name)) || 'null'); } catch { s = null; }
      if (s && s.account_id === joined) { await kv.delete(k.name); out.sessions++; }
    }
  });
  return out;
}

/** Whether this account id was joined into another. False when the database cannot say (not reached 0034, or not there). */
export async function joinedAway(env, accountId) {
  if (!env?.kiln_cloud || typeof accountId !== 'string' || !accountId) return false;
  try { return (await env.kiln_cloud.prepare('SELECT from_id FROM account_joins WHERE from_id = ?').bind(accountId).first())?.from_id === accountId; }
  catch { return false; }
}

/** The account standing now for an id that may have been joined, once or more: null when there is none. */
export async function liveAccount(env, accountId) {
  let id = accountId;
  for (let hop = 0; hop < 20 && typeof id === 'string' && id; hop++) {
    if (await env.kiln_cloud.prepare('SELECT id FROM accounts WHERE id = ?').bind(id).first()) return id;
    id = (await env.kiln_cloud.prepare('SELECT into_id FROM account_joins WHERE from_id = ?').bind(id).first())?.into_id || null;
  }
  return null;
}

/** The account a joined account's stop-link token now stops, or null. */
export async function accountByOldToken(env, token) {
  if (!env?.kiln_cloud || typeof token !== 'string' || !token) return null;
  try {
    const row = await env.kiln_cloud.prepare("SELECT into_id FROM account_joins WHERE json_extract(from_row, '$.notes_token') = ?").bind(token).first();
    return row ? await liveAccount(env, row.into_id) : null;
  } catch { return null; }
}

// ─── Which addresses prove a person by themselves ──────────────────────────

const GMAIL = new Set(['gmail.com', 'googlemail.com']);

/** Lower-cased and trimmed, nothing else (no dot or +tag folding); null when it is not an address. */
export function cleanAddress(value) {
  const a = String(value ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) ? a : null;
}

/**
 * The address a sign-in proves by itself, or null.
 *   way 'google': Google's claims (`email`, `email_verified`, `hd`). Proved for
 *     a verified Gmail address, or when `hd` is present and is the address's own
 *     domain. An outside address on a personal Google account proves nothing
 *     (the mailbox may have gone to somebody else since Google checked it).
 *   way 'email': our emailed link or code, opened just now (`byOurLink: true`).
 *   way 'github', and anything else: never, verified or not.
 */
export function provedAddress(way, { email, email_verified, hd, byOurLink } = {}) {
  const address = cleanAddress(email);
  if (!address) return null;
  if (way === 'email') return byOurLink === true ? address : null;
  if (way !== 'google' || !(email_verified === true || email_verified === 'true')) return null;
  const domain = address.slice(address.lastIndexOf('@') + 1);
  if (GMAIL.has(domain)) return address;
  const h = typeof hd === 'string' ? hd.trim().toLowerCase() : '';
  return h && h === domain ? address : null;
}

/**
 * Whether an account may take a new way to sign in of this kind by itself: only
 * when it has none of that kind (a recycled Workspace address arrives with a new
 * Google id and never replaces the old holder's), and never the operator's
 * account, which no automatic join targets: by its account id (`opId`, from
 * operatorAccountId, which also knows the operator by CLOUD_ADMIN when no id
 * is set) and by `github_id` = CLOUD_ADMIN_ID.
 */
export function mayAddWay(account, way, { adminId, opId } = {}) {
  if (!account) return false;
  if (opId && account.id === opId) return false;
  const admin = String(adminId ?? '').trim();
  if (admin && account.github_id !== null && account.github_id !== undefined && String(account.github_id) === admin) return false;
  if (way === 'google') return !account.google_sub;
  if (way === 'github') return (account.github_id === null || account.github_id === undefined) && !account.github_login;
  if (way === 'email') return !account.signin_email;
  return false;
}

/** Whether an account has billing, by the rule keptAccount goes by (for the preview of a person's join). */
export async function hasBilling(env, id) {
  const r = await env.kiln_cloud.prepare(`SELECT ${BILLS('x')} AS bills FROM accounts x WHERE x.id = ?`).bind(id).first();
  return !!(r && r.bills);
}
