/**
 * What a new person says on their first visit, before their first site
 * (migration 0029: `site_now`, `editors`, `heard` and `welcomed_at` on their
 * account): where their site is now, who will edit it, and how they heard of
 * Kiln in their own words. Asked once, on one screen of the dashboard; every
 * question can be skipped. On only while the service's FIRST_QUESTIONS
 * setting is "on" (engage.js); while it is off nothing here reads or writes.
 *
 *   SITE_NOW, EDITORS  the choices, each a code with the words the operator reads
 *   saveWelcome        POST /cloud/account/welcome: a person's own answers
 *   welcomeFor         the `welcome` field of /cloud/me
 *   readAnswers        every account's answers, for the operator
 *   withAnswers        the overview's customers with what each said, what people heard of Kiln from, and the counts
 *   overviewAnswers    the same, as what the overview adds to its answer
 *   CSV_ANSWERS        the three columns of the customers' download
 *
 * The answers are kept on the account's own row and go with it. What a person
 * typed is kept as text and shown as text; it is never written to the
 * activity record or to a log.
 */
import { firstQuestionsOn, OFF, NOT_READY, notReady } from './engage.js';
import { Refusal, chars } from './customer-card.js';

const choices = (list) => Object.freeze(list.map(([code, label]) => Object.freeze({ code, label })));

/** Where a person's site is now. `builder_or_ai` is what one choice of a way in says when it does not tell the two apart. */
export const SITE_NOW = choices([
  ['github', 'In a GitHub repository'],
  ['files', 'Files on my computer or a server'],
  ['web_host', 'On a web host'],
  ['builder', 'On a site builder'],
  ['ai', 'Made with an AI tool'],
  ['builder_or_ai', 'On a site builder or made with an AI tool'],
  ['none', "I don't have a site yet"],
]);
/** Who will edit the site. */
export const EDITORS = choices([
  ['me', 'Just me'],
  ['few', 'Me and a few others'],
  ['someone_else', 'Someone else (this person is setting it up)'],
]);
/** Both lists, as the overview hands them to the operator's pages. */
export const FIRST_ANSWERS = Object.freeze({ site_now: SITE_NOW, editors: EDITORS });
/** The longest "How did you hear about Kiln?", in characters. */
export const HEARD_MAX = 200;
/** How often a day one account's answers can be written. */
export const WELCOME_WRITES_A_DAY = 20;
/** The most lines of people's own words the overview answers. */
export const HEARD_LIST_MAX = 500;

const CODES = { site_now: SITE_NOW.map(c => c.code), editors: EDITORS.map(c => c.code) };
const LABEL = { site_now: Object.fromEntries(SITE_NOW.map(c => [c.code, c.label])), editors: Object.fromEntries(EDITORS.map(c => [c.code, c.label])) };
/** The words for a code, or nothing for no answer. A code nobody knows is shown as it is. */
export const answerLabel = (question, code) => (code ? LABEL[question]?.[code] || String(code) : '');

const has = (body, key) => Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;

/** One of the two choices: undefined when it was not sent, null when it was sent empty (it is cleared), else its code. */
function choice(body, key) {
  if (!has(body, key)) return undefined;
  const v = body[key];
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !CODES[key].includes(v)) throw new Refusal('That answer is not one of the choices.', 'bad_answer');
  return v;
}

/**
 * Their own words, as one line: trimmed, with every line break, tab and other control character, and the characters
 * that turn the direction of the text after them, made one space. At most HEARD_MAX characters.
 */
function words(body) {
  if (!has(body, 'heard')) return undefined;
  const v = body.heard;
  if (v === null) return null;
  if (typeof v !== 'string') throw new Refusal('How you heard about Kiln has to be text.', 'not_text');
  const text = v.replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (chars(text) > HEARD_MAX) throw new Refusal(`How you heard about Kiln can be at most ${HEARD_MAX} characters.`, 'too_long');
  return text;
}

/** What /cloud/me says: whether to ask, the two choices made, and whether they wrote how they heard (never the words). */
const welcomeOf = (row, sites) => ({
  ask: !sites && (row.welcomed_at === null || row.welcomed_at === undefined),
  site_now: row.site_now || null,
  editors: row.editors || null,
  heard: !!row.heard,
});

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const countKey = (accountId, now) => `welcomen:${accountId}:${dayOf(now)}`;

/**
 * POST /cloud/account/welcome, for the signed-in account and no other:
 * `{ site_now?, editors?, heard?, done?: true }`. Each field sent is saved
 * over what was there (null or "" clears it); `done: true` marks the screen
 * as seen, once. Answers are taken only while the account has no site; with
 * one, `done` is still honoured and nothing else changes. Answers
 * `{ status, body }`.
 */
export async function saveWelcome(env, accountId, body, { now = Date.now() } = {}) {
  if (!firstQuestionsOn(env)) return { status: 200, body: OFF };
  const sent = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  let set;
  try { set = { site_now: choice(sent, 'site_now'), editors: choice(sent, 'editors'), heard: words(sent) }; }
  catch (e) { if (e instanceof Refusal) return { status: e.status || 400, body: { error: e.message, code: e.code } }; throw e; }
  const done = sent.done === true;
  const fields = Object.keys(set).filter(k => set[k] !== undefined);
  if (!fields.length && !done) return { status: 200, body: { ok: true, recorded: false, reason: 'none' } };

  // No more than WELCOME_WRITES_A_DAY writes a day for one account. A count that cannot be read lets the person through.
  const key = countKey(accountId, now);
  let written = 0;
  try { written = Number(await env.KILN.get(key)) || 0; } catch { written = 0; }
  if (written >= WELCOME_WRITES_A_DAY) return { status: 429, body: { error: 'Your answers were changed many times today. Please try again tomorrow.', code: 'asked_often' } };
  const counted = async () => { try { await env.KILN.put(key, String(written + 1), { expirationTtl: 2 * 24 * 3600 }); } catch { /* the answers are still saved */ } };

  const db = env.kiln_cloud;
  try {
    const row = await db.prepare('SELECT site_now, editors, heard, welcomed_at, (SELECT COUNT(*) FROM sites WHERE sites.account_id = accounts.id) AS sites FROM accounts WHERE id = ?').bind(accountId).first();
    if (!row) return { status: 401, body: { error: 'not signed in' } };
    const seen = async () => {
      if (!done || (row.welcomed_at !== null && row.welcomed_at !== undefined)) return;
      await db.prepare('UPDATE accounts SET welcomed_at = ? WHERE id = ? AND welcomed_at IS NULL').bind(now, accountId).run();
      await counted();
    };
    const hasSite = { status: 200, body: { ok: true, recorded: false, reason: 'has_site' } };
    if (Number(row.sites) > 0) { await seen(); return hasSite; }
    if (!fields.length) {
      await seen();
      return { status: 200, body: { ok: true, recorded: true, welcome: welcomeOf({ ...row, welcomed_at: row.welcomed_at ?? now }, 0) } };
    }
    // The answers and the mark go in one statement, and only while the account still has no site.
    const sets = fields.map(k => `${k} = ?`).concat(done ? ['welcomed_at = COALESCE(welcomed_at, ?)'] : []);
    const values = fields.map(k => set[k]).concat(done ? [now] : []);
    const r = await db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ? AND NOT EXISTS (SELECT 1 FROM sites WHERE sites.account_id = accounts.id)`).bind(...values, accountId).run();
    if (!(r && r.meta && r.meta.changes)) { await seen(); return hasSite; }   // a site was added in the same moment
    await counted();
    const after = { ...row, ...Object.fromEntries(fields.map(k => [k, set[k]])), welcomed_at: row.welcomed_at ?? (done ? now : null) };
    return { status: 200, body: { ok: true, recorded: true, welcome: welcomeOf(after, 0) } };
  } catch (e) {
    if (notReady(e)) return { status: 200, body: NOT_READY };
    console.warn(JSON.stringify({ evt: 'first_answers_not_saved', detail: String(e?.message || e).slice(0, 160) }));
    return { status: 503, body: { error: 'Your answers could not be saved just now.', code: 'try_again' } };
  }
}

/**
 * The `welcome` field of /cloud/me for one account that has `sites` sites.
 * Undefined (the field is left out) while the setting is off, on a database
 * migration 0029 has not reached, or when the account cannot be read.
 */
export async function welcomeFor(env, accountId, { sites = 0 } = {}) {
  if (!firstQuestionsOn(env)) return undefined;
  try {
    const row = await env.kiln_cloud.prepare('SELECT site_now, editors, heard, welcomed_at FROM accounts WHERE id = ?').bind(accountId).first();
    return row ? welcomeOf(row, Number(sites) || 0) : undefined;
  } catch (e) {
    if (!notReady(e)) console.warn(JSON.stringify({ evt: 'first_answers_not_read', detail: String(e?.message || e).slice(0, 160) }));
    return undefined;
  }
}

/**
 * Every account that answered or skipped, for the operator: `[{ id,
 * site_now, editors, heard, welcomed_at }]`. Null while the setting is off
 * and when the columns cannot be read, so whoever asked goes on without.
 */
export async function readAnswers(env) {
  if (!firstQuestionsOn(env)) return null;
  try {
    return (await env.kiln_cloud.prepare('SELECT id, site_now, editors, heard, welcomed_at FROM accounts WHERE site_now IS NOT NULL OR editors IS NOT NULL OR heard IS NOT NULL OR welcomed_at IS NOT NULL').all())?.results || [];
  } catch (e) {
    if (!notReady(e)) console.warn(JSON.stringify({ evt: 'first_answers_not_read', detail: String(e?.message || e).slice(0, 160) }));
    return null;
  }
}

/**
 * The overview's customers, each with `said` (`{ site_now, editors, heard,
 * at }`, or null for someone who neither answered nor skipped), and beside
 * them `heard` (people's own words, newest first, at most HEARD_LIST_MAX) and
 * a count of each answer to the two choices (every code, 0 when nobody chose
 * it). The operator's own accounts keep their `said` and are in no list and
 * no count. Nothing is read here.
 */
export function withAnswers(customers, rows = []) {
  const by = new Map(rows.map(r => [r.id, r]));
  const heard = [];
  const site_now_counts = Object.fromEntries(CODES.site_now.map(code => [code, 0]));
  const editors_counts = Object.fromEntries(CODES.editors.map(code => [code, 0]));
  const listed = customers.map(c => {
    const r = by.get(c.id);
    const said = r ? { site_now: r.site_now || null, editors: r.editors || null, heard: r.heard || null, at: r.welcomed_at ?? null } : null;
    if (said && !c.operator && !c.off_list) {
      if (said.site_now in site_now_counts) site_now_counts[said.site_now]++;
      if (said.editors in editors_counts) editors_counts[said.editors]++;
      if (said.heard) heard.push({ account_id: c.id, who: c.who, text: said.heard, at: said.at, campaign: c.came_from?.campaign || null, landing: c.came_from?.landing || null, referrer: c.came_from?.referrer || null });
    }
    return { ...c, said };
  });
  heard.sort((x, y) => (Number(y.at) || 0) - (Number(x.at) || 0) || String(x.account_id).localeCompare(String(y.account_id)));
  return { customers: listed, heard: heard.slice(0, HEARD_LIST_MAX), site_now_counts, editors_counts };
}

/**
 * What the operator's overview adds for the first answers: its `customers`
 * with `said`, `first_answers` (the choices with their words), and in
 * `reasons` (beside whatever is there) `heard`, `site_now_counts` and
 * `editors_counts`. An empty object, so nothing is added, while the setting
 * is off or the answers cannot be read.
 */
export async function overviewAnswers(env, people) {
  if (!Array.isArray(people?.customers)) return {};
  const rows = await readAnswers(env);
  if (!rows) return {};
  const { customers, ...said } = withAnswers(people.customers, rows);
  return { customers, first_answers: FIRST_ANSWERS, reasons: { ...(people.reasons || {}), ...said } };
}

/** The three columns of the customers' download (customersCsv's `extra`), right after the campaign's: the two choices in words, and the person's own. */
export const CSV_ANSWERS = Object.freeze({
  after: 'Came from: campaign',
  columns: Object.freeze(['Site is now', 'Who edits', 'Heard of Kiln from']),
  cells: (c) => [answerLabel('site_now', c.said?.site_now), answerLabel('editors', c.said?.editors), c.said?.heard || ''],
});
