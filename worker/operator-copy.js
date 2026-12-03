/**
 * Two things the operator does for a person, from the admin page:
 *
 *   POST /admin/cloud/customer/copy   { account_id, address, name?, theirs: true }
 *        copies the site at `address` into that person's account: the same
 *        copy their own "Bring my site in" makes, on their account, with the
 *        same free days.
 *   POST /admin/cloud/site/recopy     { account_id, site_id, over_edits?: true }
 *        runs the copy of one of their copied sites again.
 *
 * Both sit under /admin/cloud/, so the one gate in cloud.js has already
 * refused everybody but the operator before anything here runs. Both are on
 * only while OPERATOR_COPY is "on" and the copying of sites is set up
 * (engage.js); otherwise they answer that nothing is recorded, and read, make
 * and start nothing.
 *
 * What is the same as a person's own copy (bring.js, keeps.js): the address is
 * checked by the same function, so it is never a private or internal address
 * and never one of Kiln's own, and this service still never opens it (only
 * the job on a runner does); the name; everything that is counted when a site
 * is started (one site that is not paid for, the starts of an account in a
 * week, the starts of the whole service in an hour); the site's row and its
 * free days; the "copied" mail when the copy is done.
 *
 * What differs:
 *   - The copy is not held to the two limits on free copies, and a redo is
 *     held neither to "already copied" nor to the three tries.
 *   - The try's row says the operator started it, and when such a try fails
 *     its owner gets no mail: the operator is told instead.
 *   - A redo takes every file out of the site and puts the new copy in their
 *     place. When the person has published to the site it is refused
 *     (`edited_since`) until the operator sends `over_edits: true`.
 *   - Ten copies and redos together can be started from here in an hour, so
 *     that a session in the wrong hands cannot start hundreds.
 *
 * Each one writes an `operator_copied` line to the activity record (by
 * `operator`) and, while the customer card is on, one note to the person's
 * log (by `kiln`). Nothing here writes to the person.
 */
import { bringIn, bringAgain, bringSentence, COPY_MINUTES } from './bring.js';
import { operatorCopyOn, NOT_RECORDING } from './engage.js';
import { noteActivity } from './activity.js';
import { addLine, cardOn } from './customer-card.js';

export const COPIES_AN_HOUR = 10;
const hourKey = (now) => `opcopies:${Math.floor(now / 3600000)}`;

/** Whether the two actions are on, for the overview. */
export const canOperatorCopy = (env) => operatorCopyOn(env);

// What the operator reads. An address or a name that will not do, and a start that is refused, are answered
// in the words of the person's own copy (bring.js, keeps.js), with its code and status.
const SENTENCES = {
  no_such_account: 'There is no such account.',
  not_theirs: 'Tick that they told you the site is theirs.',
  too_many_copies: `${COPIES_AN_HOUR} copies have been started from here in the last hour. Wait for the hour to be over, then try again.`,
  no_such_site: 'That is not a site of this account that Kiln keeps the files of.',
  no_copy: 'This site was not copied in from another address, so there is no copy to run again.',
  still_copying: 'Kiln is still copying this site. Give it a few minutes, then look again.',
  busy: 'A copy of this site is being started just now. Give it a minute, then look again.',
  not_available: 'The copy could not be started just now. Look at the account again before trying once more.',
};
const refused = (code, status) => ({ status, body: { error: SENTENCES[code], code } });
const objectOf = (body) => (body && typeof body === 'object' && !Array.isArray(body) ? body : {});
const idOf = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 120 ? v : null);

async function knownAccount(env, id) {
  const account = idOf(id);
  if (!account) return null;
  const row = await env.kiln_cloud.prepare('SELECT id FROM accounts WHERE id = ?').bind(account).first();
  return row ? String(row.id) : null;
}

const startedThisHour = async (env, now) => Number(await env.KILN.get(hourKey(now))) || 0;
// The key-value store cannot read and write in one step, so two presses in the same moment may count as one.
async function countOne(env, now) {
  try { await env.KILN.put(hourKey(now), String((await startedThisHour(env, now)) + 1), { expirationTtl: 2 * 3600 }); }
  catch { /* the copy was started either way */ }
}

async function siteOf(env, id) {
  try { return await env.kiln_cloud.prepare('SELECT id, origin, name, repo FROM sites WHERE id = ?').bind(id).first() || null; }
  catch { return null; }
}
const shownSite = (s, id) => ({ id: s ? s.id : id, origin: s ? s.origin : null, name: (s && s.name) || null });

/** The two lines: who did it in the activity record, and a note in the person's log while the card is on. Never throws. */
async function wroteDown(env, { account, site, way, text, now }) {
  await noteActivity(env, { account_id: account, site_id: site, kind: 'operator_copied', by: 'operator', detail: { way }, at: now });
  if (!cardOn(env)) return;
  try { await addLine(env, { account_id: account, site_id: site, kind: 'note', text, by: 'kiln', at: now }); }
  catch (e) { console.warn(JSON.stringify({ evt: 'operator_copy_not_logged', detail: String(e?.message || e).slice(0, 160) })); }
}

/**
 * POST /admin/cloud/customer/copy. `register` and `forget` are cloud.js's own,
 * as the person's route hands them over, here given the account as well.
 * Answers { status, body }: { ok: true, site: { id, origin, name }, bring },
 * or { error, code } with nothing made. When the site was made and its job
 * could not be started (`no_job`), the refusal carries `site` and `bring`.
 */
export async function operatorCopy(env, body, { worker, dashboard = '', sign, pkcs1 = null, register, forget = async () => {}, note = async () => {}, now = Date.now() } = {}) {
  if (!operatorCopyOn(env)) return { status: 200, body: NOT_RECORDING };
  const b = objectOf(body);
  const account = await knownAccount(env, b.account_id);
  if (!account) return refused('no_such_account', 400);
  if (b.theirs !== true) return refused('not_theirs', 400);
  if (b.name != null && typeof b.name !== 'string') return { status: 400, body: { error: bringSentence('bad_name'), code: 'bad_name' } };
  if (await startedThisHour(env, now) >= COPIES_AN_HOUR) return refused('too_many_copies', 429);
  const out = await bringIn(env, {
    accountId: account, address: b.address, name: b.name, mine: true, operator: true, worker, dashboard, sign, pkcs1, note, now,
    // Read only in notes to the operator (keeps.js): nothing of it reaches the person's repository.
    by: `the operator, for account ${account}`,
    register: (made) => register({ ...made, accountId: account }),
    forget: (id) => forget(id, account),
  });
  if (!out.site) return { status: out.status, body: { error: out.error, code: out.code } };
  await countOne(env, now);
  const address = (out.bring && out.bring.address) || '';
  await wroteDown(env, { account, site: out.site.id, way: 'new', now,
    text: out.ok ? `Copied ${address} in for them` : `Started a site for a copy of ${address}, and the copy could not be started` });
  const site = shownSite(await siteOf(env, out.site.id) || out.site, out.site.id);
  return out.ok ? { status: 200, body: { ok: true, site, bring: out.bring } } : { status: out.status, body: { error: out.error, code: out.code, site, bring: out.bring } };
}

/**
 * POST /admin/cloud/site/recopy. The site has to be a copied site of the
 * named account that Kiln keeps the files of; any other is `no_such_site`
 * and is not touched. Answers { status, body }: { ok: true, site, bring,
 * replaces }, or { error, code }. `edited_since` (409) also carries
 * `publishes`, `last_publish` and `address`, and nothing was started.
 */
export async function operatorRecopy(env, body, { worker, sign, pkcs1 = null, note = async () => {}, now = Date.now() } = {}) {
  if (!operatorCopyOn(env)) return { status: 200, body: NOT_RECORDING };
  const b = objectOf(body);
  const account = await knownAccount(env, b.account_id);
  if (!account) return refused('no_such_account', 400);
  const id = idOf(b.site_id);
  if (!id) return refused('no_such_site', 404);
  if (await startedThisHour(env, now) >= COPIES_AN_HOUR) return refused('too_many_copies', 429);
  const out = await bringAgain(env, { accountId: account, id, worker, sign, pkcs1, note, now, operator: true, overEdits: b.over_edits === true });
  if (out.code === 'edited_since') return { status: out.status, body: { error: out.error, code: out.code, publishes: out.publishes, last_publish: out.last_publish, address: out.address } };
  // No try was written down: the refusal, in words for the operator where the person's own are about their dashboard.
  if (!out.bring) return { status: out.status, body: { error: SENTENCES[out.code] || out.error, code: out.code } };
  await countOne(env, now);
  const row = await siteOf(env, id);
  const label = (row && (row.name || row.repo)) || id;
  const had = out.replaces || {};
  const over = had.publishes > 0 ? `, over ${had.publishes} published ${had.publishes === 1 ? 'change' : 'changes'}` : had.last_publish ? ', over published changes' : '';
  await wroteDown(env, { account, site: id, way: 'again', now,
    text: out.ok ? `Redid the copy of ${label}${over}` : `Tried to redo the copy of ${label}, and the copy could not be started` });
  const site = shownSite(row, id);
  return out.ok ? { status: 200, body: { ok: true, site, bring: out.bring, replaces: out.replaces } } : { status: out.status, body: { error: out.error, code: out.code, site, bring: out.bring } };
}

/**
 * What GET /admin/cloud/customer gains while the two actions are on: `copies`,
 * the newest try of each of the account's copied sites as it really stands
 * (the person's dashboard is shown the last finished one after a redo that
 * failed), and `can`. `said` is customer-card.js's answer; anything but a
 * page that was read is handed back as it came.
 */
export async function withCopies(env, said, accountId, { now = Date.now() } = {}) {
  if (!operatorCopyOn(env) || !said || said.status !== 200 || !said.body || said.body.ok !== true) return said;
  const copies = [];
  try {
    const rows = await env.kiln_cloud.prepare(
      `SELECT c.site_id, c.address, c.state, c.reason, c.pages, c.tries, c.asked_at, c.done_at, c.by_operator, s.publishes, s.last_publish
         FROM conversions c JOIN sites s ON s.id = c.site_id AND s.account_id = c.account_id
        WHERE c.account_id = ? ORDER BY c.tries DESC, c.created_at DESC`).bind(String(accountId)).all();
    const seen = new Set();
    for (const r of rows?.results || []) {
      if (seen.has(r.site_id)) continue;
      seen.add(r.site_id);
      const under_way = r.state === 'copying' && now - Number(r.asked_at || 0) <= COPY_MINUTES * 60000;
      copies.push({
        site_id: r.site_id, address: r.address, state: r.state, reason: r.reason ?? null, pages: r.pages ?? null, tries: Number(r.tries) || 1,
        asked_at: r.asked_at ?? null, done_at: r.done_at ?? null, by_operator: Number(r.by_operator) === 1,
        // What "Redo the copy" would meet: whether it can be pressed now, and whether it will ask first.
        can_redo: !under_way, publishes: Number(r.publishes) || 0, last_publish: r.last_publish ?? null, edited: Number(r.publishes) > 0 || !!r.last_publish,
      });
    }
  } catch (e) { console.warn(JSON.stringify({ evt: 'operator_copies_not_read', detail: String(e?.message || e).slice(0, 160) })); }
  return { status: 200, body: { ...said.body, copies, can: { ...(said.body.can || {}), copy: true } } };
}
