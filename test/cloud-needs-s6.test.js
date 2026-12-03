/**
 * Five corrections to "Write to these people today" (worker/needs.js). Each
 * has the line that was wrong and is gone, and the line that is right and
 * still shows:
 *
 *   1. "Not set up" is only for an account that has never had a site.
 *      Somebody who took their site off Kiln is asked why instead
 *      (`site_taken_off`), with its own note.
 *   2. The operator can leave an account off the list: his own, or another
 *      login of a person who stays on it.
 *   3. A line about free days that are ending says the day.
 *   4. The days in the operator's sentences are the operator's days.
 *   5. One person, one place: a follow-up that is due folds the person's
 *      other lines into itself, all but a failed payment.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { buildCustomers } from '../worker/cloud.js';
import { NEEDS, NEED_KEY_RE, NEEDS_TAKEN_OFF_DAYS, endsWords, foldNeeds } from '../worker/needs.js';
import { DRAFTS, draftFor } from '../worker/operator-write.js';
import { CSV_COLUMNS, OFF_LIST, dayIn } from '../worker/customer-card.js';
import { pastSites } from '../worker/past-sites.js';
import { noteActivity } from '../worker/activity.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip, schemaFiles } from './d1-fake.js';

const DAY = 86400 * 1000;
const HOUR = 3600 * 1000;
const NOW = Date.UTC(2026, 11, 3, 17);   // Thursday, December 3, noon in New York
const ZONE = 'America/New_York';

/** Someone nothing is due for: signed up long ago, seen an hour ago, one site that is open and published to, paid for by nobody. */
const account = (over = {}) => ({ id: 'a1', github_login: null, name: null, google_sub: null, signin_email: null, linked_at: null, created_at: NOW - 60 * DAY, last_seen: NOW - HOUR, email: 'ada@example.com', ...over });
const site = (over = {}) => ({ id: 's1', account_id: 'a1', repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', status: 'active', created_at: NOW - 50 * DAY, kept: 1, last_publish: NOW - DAY, ...over });
/** What the operator keeps: a1's newest line of each kind given, and the cards given. */
const kept = (newest = {}, cards = []) => ({
  cards: cards.map(c => ({ came_for: null, left_reason: null, left_note: null, next_step: null, next_step_on: null, ...c })),
  newest: Object.entries(newest).map(([kind, at]) => ({ account_id: 'a1', kind, at })), asked: [],
});
const view = (accounts, sites, more = {}) => buildCustomers(accounts, sites, { now: NOW, card: kept(), timeZone: ZONE, ...more });
const kinds = (out) => out.needs_you.map(n => n.kind);
const onFreeDays = (endsIn, over = {}) => site({ status: 'trialing', created_at: NOW - 7 * DAY + endsIn, ...over });
/** What is known of a1's site that is gone: the person removed it `ago` before now. */
const gone = (ago, more = {}) => new Map([['a1', { had_site: true, taken_off: { at: NOW - ago, site_id: 's-gone', name: null, ...more } }]]);

// ── 1. Not set up, or took their site off ───────────────────────────────────

test('1. somebody who took their site off Kiln is not "not set up": they are asked why, for thirty days, until the operator has written or called since', () => {
  const ben = account({ created_at: NOW - 6 * DAY, email: 'ben@example.com' });
  // What was wrong: with nothing known of the site that is gone, the account read as one that never got set up.
  assert.deepEqual(kinds(view([ben], [])), ['not_set_up']);
  const out = view([ben], [], { past: gone(2 * DAY) }).needs_you;
  assert.deepEqual(out, [{
    kind: 'site_taken_off', account_id: 'a1', site_id: null, key: `site_taken_off:a1:-:${NOW - 2 * DAY}`, who: 'ben@example.com', label: 'Took their site off Kiln',
    detail: 'Took their site off Kiln on December 1: write to them at ben@example.com and ask what made them take it off.', draft: 'site_taken_off',
  }]);
  assert.match(out[0].key, NEED_KEY_RE, 'and the line can be hidden by its key');
  // Where the site's name is known, the sentence and the line say it.
  const named = view([ben], [], { past: gone(2 * DAY, { name: 'example.com' }) }).needs_you[0];
  assert.deepEqual([named.detail, named.site_name], ['Took example.com off Kiln on December 1: write to them at ben@example.com and ask what made them take it off.', 'example.com']);
  // For thirty days after the removal, and then no line at all: "not set up" does not come back.
  assert.deepEqual(kinds(view([ben], [], { past: gone(NEEDS_TAKEN_OFF_DAYS * DAY - 1) })), ['site_taken_off']);
  assert.deepEqual(kinds(view([ben], [], { past: gone(NEEDS_TAKEN_OFF_DAYS * DAY) })), []);
  // Once the operator has written or called since the removal the line is gone, and three days on it has not come back.
  assert.deepEqual(kinds(view([ben], [], { past: gone(5 * DAY), card: kept({ wrote: NOW - DAY }) })), []);
  assert.deepEqual(kinds(view([ben], [], { past: gone(5 * DAY), card: kept({ wrote: NOW - 3 * DAY }) })), []);
  assert.deepEqual(kinds(view([ben], [], { past: gone(5 * DAY), card: kept({ call: NOW - 4 * DAY }) })), []);
  // Writing before the removal, however lately, was not about the removal: the line is there, with no three days' rest.
  assert.deepEqual(kinds(view([ben], [], { past: gone(5 * DAY), card: kept({ wrote: NOW - 5 * DAY - HOUR }) })), ['site_taken_off']);
  assert.deepEqual(kinds(view([ben], [], { past: gone(2 * DAY), card: kept({ wrote: NOW - 2 * DAY - HOUR }) })), ['site_taken_off']);
  // A reply of theirs is not the operator writing or calling.
  assert.deepEqual(kinds(view([ben], [], { past: gone(5 * DAY), card: kept({ replied: NOW - DAY }) })), ['site_taken_off']);
  // A site the operator removed, or one known only by a row that outlived it: had a site, and nothing to ask about.
  assert.deepEqual(kinds(view([ben], [], { past: new Map([['a1', { had_site: true, taken_off: null }]]) })), []);
  // Somebody who removed one site and still has another is not asked.
  assert.deepEqual(kinds(view([account()], [site()], { past: gone(2 * DAY) })), []);
  // A new person who added a site and took it off within their first days gets this line, not "say hello" beside it.
  assert.deepEqual(kinds(view([account({ created_at: NOW - 2 * DAY })], [], { past: gone(DAY) })), ['site_taken_off']);
});

test('1. an account that has never had a site is still "not set up" after a day, and the new kind sits after "trial ended"', () => {
  const fresh = account({ created_at: NOW - 6 * DAY });
  assert.deepEqual(kinds(view([fresh], [], { past: new Map() })), ['not_set_up']);
  assert.deepEqual(kinds(view([fresh], [], { past: new Map([['someone-else', { had_site: true, taken_off: null }]]) })), ['not_set_up']);
  const order = NEEDS.map(([kind]) => kind);
  assert.equal(order.indexOf('site_taken_off'), order.indexOf('trial_ended') + 1);
  assert.deepEqual(NEEDS.find(([kind]) => kind === 'site_taken_off').slice(1), ['Took their site off Kiln', 'site_taken_off']);
});

test('1. the note for somebody who took their site off: its exact words, with the site\'s name and without', () => {
  assert.deepEqual(draftFor('site_taken_off', { first: 'Ben', operator: 'Ada', removed_site: 'example.com' }), {
    subject: 'Did something go wrong?',
    text: 'Hi Ben,\n\nI noticed example.com came off Kiln, and I wanted to ask what happened. Did something break, or was it just not the right fit?\n\nEither way, thanks for trying it. If there\'s anything I could have done better, I\'d love to know.\n\nAda\nKiln',
  });
  assert.deepEqual(draftFor('site_taken_off', { first: 'Ben', operator: 'Ada' }), {
    subject: 'Did something go wrong?',
    text: 'Hi Ben,\n\nI noticed your site came off Kiln, and I wanted to ask what happened. Did something break, or was it just not the right fit?\n\nEither way, thanks for trying it. If there\'s anything I could have done better, I\'d love to know.\n\nAda\nKiln',
  });
  assert.equal(draftFor('site_taken_off', {}).text, 'Hi there,\n\nI noticed your site came off Kiln, and I wanted to ask what happened. Did something break, or was it just not the right fit?\n\nEither way, thanks for trying it. If there\'s anything I could have done better, I\'d love to know.');
  // It never says the site is not in Kiln yet, which is what the wrong line's note said.
  assert.doesNotMatch(draftFor('site_taken_off', {}).text, /isn't in Kiln yet/);
  const order = DRAFTS.map(([kind]) => kind);
  assert.equal(order.indexOf('site_taken_off'), order.indexOf('trial_ended') + 1);
});

// ── The service ─────────────────────────────────────────────────────────────

const OP = 'op-token';
const quiet = (fn) => withFetch(async () => undefined, fn);   // nothing outside the worker answers

/** The operator (acct-op) and ada (acct-1, who signed up long ago), with the card and the activity record on. */
function world(extra = {}) {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on', ...extra });
  const now = Date.now();
  addAccount(env, { id: 'acct-op', github_login: 'operator', email: 'op@example.com', created_at: now - 90 * DAY });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:ada', JSON.stringify({ account_id: 'acct-1', login: 'ada', uid: 101, gh: 'gho_ada' }));
  return { env, kv, now };
}
async function call(env, method, path, { body, token = OP } = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
  const res = await quiet(() => worker.fetch(new Request(`https://worker.example${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env));
  const text = await res.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: res.status, body: parsed, text };
}
const overview = async (env) => (await call(env, 'GET', '/admin/cloud/overview')).body;
const card = (env, body, token = OP) => call(env, 'POST', '/admin/cloud/customer/card', { body, token });
const page = async (env, id) => (await call(env, 'GET', `/admin/cloud/customer?account=${id}`)).body;
const linesOf = (o, id) => o.needs_you.filter(n => n.account_id === id).map(n => n.kind);
const cards = (env) => JSON.stringify(env.kiln_cloud.db.prepare('SELECT * FROM customer_card ORDER BY 1').all());

test('1. through the service: a removal on record is enough, whoever never had a site is still "not set up", and the note offered is the right one', { skip: d1Skip }, async () => {
  const { env, now } = world();
  // ben-example had a site before the activity record began, and took it off after: only the removal is on record.
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', name: 'Ben Example', email: 'ben@example.com', created_at: now - 6 * DAY, last_seen: now - 2 * DAY });
  await noteActivity(env, { account_id: 'acct-ben', site_id: 'site-ben', kind: 'site_removed', by: 'person', at: now - 2 * DAY });
  // cy's site was removed by the operator. dee's was one Kiln kept the files of, started and removed before the record began.
  addAccount(env, { id: 'acct-cy', email: 'cy@example.com', created_at: now - 6 * DAY });
  await noteActivity(env, { account_id: 'acct-cy', site_id: 'site-cy', kind: 'site_removed', by: 'operator', at: now - 2 * DAY });
  addAccount(env, { id: 'acct-dee', email: 'dee@example.com', created_at: now - 6 * DAY });
  env.kiln_cloud.exec('INSERT INTO kept_starts (id, account_id, at, site_id) VALUES (?, ?, ?, ?)', 'k1', 'acct-dee', now - 5 * DAY, 'site-dee');
  // eve tried a copy that failed: a row and no site. She never had one.
  addAccount(env, { id: 'acct-eve', email: 'eve@example.com', created_at: now - 6 * DAY });
  env.kiln_cloud.exec('INSERT INTO conversions (id, site_id, account_id, address, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', 'c1', 'site-eve', 'acct-eve', 'https://example.org/', 'failed', now, now);

  const past = await pastSites(env);
  assert.deepEqual([...past.keys()].sort(), ['acct-ben', 'acct-cy', 'acct-dee']);
  assert.deepEqual(past.get('acct-ben'), { had_site: true, taken_off: { at: now - 2 * DAY, site_id: 'site-ben', name: null } });
  assert.deepEqual([past.get('acct-cy'), past.get('acct-dee')], [{ had_site: true, taken_off: null }, { had_site: true, taken_off: null }]);
  assert.deepEqual([...(await pastSites(env, { account: 'acct-ben' })).keys()], ['acct-ben'], 'one account can be asked about by itself');

  let o = await overview(env);
  assert.deepEqual(['acct-ben', 'acct-cy', 'acct-dee', 'acct-eve'].map(id => linesOf(o, id)), [['site_taken_off'], [], [], ['not_set_up']]);
  const line = o.needs_you.find(n => n.account_id === 'acct-ben');
  assert.deepEqual([line.label, line.draft, line.site_id], ['Took their site off Kiln', 'site_taken_off', null]);
  assert.match(line.detail, /^Took their site off Kiln on \w+ \d+: write to them at ben@example\.com and ask what made them take it off\.$/);

  // The note the Write button opens, and the notes offered: "Not set up yet" is not one of them for him.
  let write = (await call(env, 'GET', '/admin/cloud/write?account=acct-ben&kind=site_taken_off')).body;
  assert.equal(write.text, 'Hi Ben,\n\nI noticed your site came off Kiln, and I wanted to ask what happened. Did something break, or was it just not the right fit?\n\nEither way, thanks for trying it. If there\'s anything I could have done better, I\'d love to know.');
  assert.equal(write.subject, 'Did something go wrong?');
  const offered = write.kinds.map(k => k.kind);
  assert.deepEqual([offered.includes('site_taken_off'), offered.includes('not_set_up')], [true, false]);
  const eve = (await call(env, 'GET', '/admin/cloud/write?account=acct-eve&kind=blank')).body.kinds.map(k => k.kind);
  assert.deepEqual([eve.includes('site_taken_off'), eve.includes('not_set_up')], [false, true]);

  // The site's name is known where the site was copied in: the address it was copied from.
  env.kiln_cloud.exec('INSERT INTO conversions (id, site_id, account_id, address, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', 'c2', 'site-ben', 'acct-ben', 'https://example.com/', 'done', now - 5 * DAY, now - 5 * DAY);
  o = await overview(env);
  assert.match(o.needs_you.find(n => n.account_id === 'acct-ben').detail, /^Took example\.com off Kiln on /);
  write = (await call(env, 'GET', '/admin/cloud/write?account=acct-ben&kind=site_taken_off')).body;
  assert.equal(write.text, 'Hi Ben,\n\nI noticed example.com came off Kiln, and I wanted to ask what happened. Did something break, or was it just not the right fit?\n\nEither way, thanks for trying it. If there\'s anything I could have done better, I\'d love to know.');

  // With the activity record off, a removal is not on record: only the kept start still tells.
  assert.deepEqual([...(await pastSites({ ...env, ACTIVITY_RECORD: 'off' })).keys()], ['acct-dee']);
});

// ── 2. Leave a person off the list ──────────────────────────────────────────

test('2. the operator leaves his own test account and a customer\'s second login off the list, sees why on their pages, and can undo it', { skip: d1Skip }, async () => {
  const { env, now } = world();
  // The operator's test sign-up from another domain of his, and ada's second login. Her site is on her first.
  addAccount(env, { id: 'acct-test', signin_email: 'op@example.org', email: 'op@example.org', created_at: now - 4 * DAY });
  addAccount(env, { id: 'acct-ada2', google_sub: 'g-ada', google_email: 'ada@example.org', name: 'Ada Example', email: 'ada@example.org', created_at: now - 5 * DAY });
  addSite(env, { id: 'site-1', status: 'active', created_at: now - 20 * DAY, kept: 1, last_publish: now - DAY });

  // What was wrong: both read as people who never got set up.
  const before = await overview(env);
  assert.deepEqual(linesOf(before, 'acct-test'), ['not_set_up']);
  assert.deepEqual(linesOf(before, 'acct-ada2'), ['not_set_up']);

  const mine = await card(env, { account_id: 'acct-test', off_list: 'mine' });
  assert.deepEqual([mine.status, mine.body.card.off_list, 'same_as' in mine.body.card], [200, 'mine', false]);
  const same = await card(env, { account_id: 'acct-ada2', off_list: 'same_person', same_as: 'acct-1' });
  assert.deepEqual([same.status, same.body.card.off_list, same.body.card.same_as, same.body.card.same_as_who], [200, 'same_person', 'acct-1', '@ada']);

  const o = await overview(env);
  assert.deepEqual([linesOf(o, 'acct-test'), linesOf(o, 'acct-ada2')], [[], []], 'neither has a line');
  assert.equal(o.funnel.signed_up, before.funnel.signed_up - 2, 'neither is counted in the funnel');
  const by = (id) => o.customers.find(c => c.id === id);
  assert.deepEqual(by('acct-test').off_list, { reason: 'mine' });
  assert.deepEqual(by('acct-ada2').off_list, { reason: 'same_person', same_as: 'acct-1', same_as_who: '@ada' });
  assert.deepEqual(by('acct-1').also_signs_in_as, [{ account_id: 'acct-ada2', who: 'Ada Example' }]);
  assert.deepEqual([by('acct-test').card.off_list, by('acct-ada2').card.same_as, 'off_list' in by('acct-1').card], ['mine', 'acct-1', false]);
  // The pages say why, and the other account's page says who else it is.
  assert.equal((await page(env, 'acct-test')).card.off_list, 'mine');
  assert.deepEqual((await page(env, 'acct-1')).card.also_signs_in_as, [{ account_id: 'acct-ada2', who: 'Ada Example' }]);
  // The download carries it.
  const file = (await call(env, 'GET', '/admin/cloud/customers.csv')).text;
  assert.ok(CSV_COLUMNS.includes('Left off the list') && file.split('\r\n')[0].includes('"Left off the list"'));
  assert.ok(file.includes('"The operator\'s own account"') && file.includes('"Same person as @ada"'));

  // A site of an account that is left off is in none of Insights' counts.
  addSite(env, { id: 'site-test', account_id: 'acct-test', repo: 'operator/test', origin: 'https://test.example', status: 'trialing', created_at: now - DAY });
  assert.equal((await overview(env)).insights.byStatus.trialing, 0);

  // Undone: the account is back on the list and in the counts, and the rest of its card was never touched.
  await card(env, { account_id: 'acct-ada2', next_step: 'ask which login she uses' });
  const undone = await card(env, { account_id: 'acct-ada2', off_list: null });
  assert.deepEqual([undone.status, 'off_list' in undone.body.card, undone.body.card.next_step], [200, false, 'ask which login she uses']);
  await card(env, { account_id: 'acct-test', off_list: null });
  const after = await overview(env);
  assert.deepEqual(linesOf(after, 'acct-ada2'), ['not_set_up']);
  assert.equal(after.insights.byStatus.trialing, 1);
  assert.equal(after.customers.find(c => c.id === 'acct-1').also_signs_in_as, undefined);
  assert.equal(after.funnel.signed_up, before.funnel.signed_up);
  // Somebody nobody left off is listed as before: the right lines still show.
  assert.deepEqual(OFF_LIST, ['mine', 'same_person']);
});

test('2. leaving an account off the list: what is refused, with nothing written, and only the operator may', { skip: d1Skip }, async () => {
  const { env, now } = world();
  addAccount(env, { id: 'acct-test', email: 'op@example.org', created_at: now - 2 * DAY });
  addAccount(env, { id: 'acct-ada2', name: 'Ada Example', email: 'ada@example.org', created_at: now - 5 * DAY });
  await card(env, { account_id: 'acct-test', off_list: 'mine' });
  const held = cards(env);
  for (const [body, code] of [
    [{ account_id: 'acct-ada2', off_list: 'yes' }, 'bad_off_list'],
    [{ account_id: 'acct-ada2', off_list: 42 }, 'bad_off_list'],
    [{ account_id: 'acct-ada2', off_list: 'same_person' }, 'no_other_account'],
    [{ account_id: 'acct-ada2', off_list: 'same_person', same_as: 'acct-nobody' }, 'no_other_account'],
    [{ account_id: 'acct-ada2', off_list: 'same_person', same_as: 'acct-ada2' }, 'same_account'],
    [{ account_id: 'acct-ada2', off_list: 'same_person', same_as: 'acct-test' }, 'other_off_list'],
    [{ account_id: 'acct-ada2', off_list: 'mine', same_as: 'acct-1' }, 'not_same_person'],
    [{ account_id: 'acct-ada2', off_list: null, same_as: 'acct-1' }, 'not_same_person'],
    [{ account_id: 'acct-ada2', same_as: 'acct-1' }, 'no_reason'],
    [{ account_id: 'acct-nobody', off_list: 'mine' }, 'no_such_account'],
    // Refused with the rest of what was sent: a next step that came with it is not kept either.
    [{ account_id: 'acct-ada2', off_list: 'yes', next_step: 'call' }, 'bad_off_list'],
  ]) {
    const r = await card(env, body);
    assert.deepEqual([r.status, r.body.code, typeof r.body.error], [400, code, 'string'], JSON.stringify(body));
    assert.equal(cards(env), held, `nothing written for ${JSON.stringify(body)}`);
  }
  // Only the operator: a customer signed in, and nobody signed in, change nothing.
  for (const token of ['ada', null]) {
    const r = await card(env, { account_id: 'acct-ada2', off_list: 'mine' }, token);
    assert.equal(r.status, 403, String(token));
    assert.equal(cards(env), held);
  }
});

test('2. on a database migration 0029 has not reached: nobody is left off, the card works as before, and leaving off says it cannot yet', { skip: d1Skip }, async () => {
  const { env, now } = world({ d1: { upTo: schemaFiles().findIndex(f => /0029_engage_b\.sql$/.test(f)) } });
  addAccount(env, { id: 'acct-test', email: 'op@example.org', created_at: now - 2 * DAY });
  const r = await card(env, { account_id: 'acct-test', off_list: 'mine' });
  assert.deepEqual([r.status, r.body.code], [503, 'off_list_not_available']);
  const step = await card(env, { account_id: 'acct-test', next_step: 'call' });
  assert.deepEqual([step.status, step.body.card.next_step, 'off_list' in step.body.card], [200, 'call', false]);
  const o = await overview(env);
  assert.ok(linesOf(o, 'acct-test').length > 0 && !('off_list' in o.customers.find(c => c.id === 'acct-test')));
  assert.equal((await page(env, 'acct-test')).card.next_step, 'call');
});

// ── 3. The trial-ending label says the day ──────────────────────────────────

test('3. free days that end today, tomorrow or the day after are labelled by the operator\'s day, never "in 2 days"', () => {
  const label = (endsIn, timeZone = ZONE) => { const [n] = view([account()], [onFreeDays(endsIn)], { timeZone }).needs_you; return [n.kind, n.label]; };
  // What was wrong: free days that end today were labelled "Trial ends in 2 days".
  assert.deepEqual(label(5 * HOUR), ['trial_ending', 'Trial ends today']);
  assert.deepEqual(label(20 * HOUR), ['trial_ending', 'Trial ends tomorrow']);
  assert.deepEqual(label(44 * HOUR), ['trial_ending', 'Trial ends on Saturday']);
  // 10 in the evening in New York is already the next day in UTC: the operator's zone decides.
  assert.deepEqual([label(10 * HOUR)[1], label(10 * HOUR, 'UTC')[1]], ['Trial ends today', 'Trial ends tomorrow']);
  assert.equal(NEEDS.some(([, words]) => /in 2 days/.test(words)), false);
  // The words by themselves, at the edges of a day in New York (midnight there is 05:00 UTC in December).
  const midnight = Date.UTC(2026, 11, 4, 5);
  assert.deepEqual([endsWords(midnight - 1, NOW, ZONE), endsWords(midnight, NOW, ZONE), endsWords(midnight + DAY - 1, NOW, ZONE), endsWords(midnight + DAY, NOW, ZONE)], ['today', 'tomorrow', 'tomorrow', 'on Saturday']);
  assert.equal(endsWords(NOW + DAY, NOW, 'Nowhere/Nothing'), 'tomorrow', 'a zone nobody knows is read as UTC');
  // The right line still shows, with its draft and its button, and its sentence says the day too.
  const [n] = view([account()], [onFreeDays(5 * HOUR)]).needs_you;
  assert.deepEqual([n.draft, n.more_days, n.site_id], ['trial_ending', true, 's1']);
  assert.equal(n.detail, 'The free days of ada/club end on December 3 and nobody has subscribed: write to them at ada@example.com, or give the site seven more free days.');
});

// ── 4. The operator's days ──────────────────────────────────────────────────

test('4. the days in the operator\'s sentences are the days of the operator\'s time zone', () => {
  // Free days that ended at 03:00 UTC on November 30 ended on November 29 in New York.
  const endedAt = Date.UTC(2026, 10, 30, 3);
  const gave = (timeZone) => view([account()], [site({ status: 'canceled', created_at: endedAt - 7 * DAY })], { timeZone }).needs_you[0];
  assert.equal(gave(ZONE).kind, 'trial_ended');
  // What was wrong: the sentence said November 30, the day in UTC.
  assert.match(gave(ZONE).detail, /^The free days of ada\/club ended on November 29 and nobody subscribed/);
  assert.match(gave('UTC').detail, /ended on November 30 /, 'an operator whose days are UTC days is told the UTC day');
  assert.match(gave(undefined).detail, /ended on November 29 /, 'with no zone set, the days are New York\'s');
  assert.match(gave('Nowhere/Nothing').detail, /ended on November 30 /, 'a zone nobody knows is read as UTC');
  // The day editing stops after a failed charge: 02:00 UTC on December 6 is December 5 for the operator.
  const failed = view([account()], [site({ status: 'past_due', stripe_subscription_id: 'sub_secret_1', access_until: Date.UTC(2026, 11, 6, 2) })]).needs_you[0];
  assert.deepEqual([failed.kind, /editing stops on December 5 unless/.test(failed.detail)], ['payment_failed', true]);
  // The day free days end, and the day a site was taken off.
  assert.match(view([account()], [onFreeDays(10 * HOUR)]).needs_you[0].detail, /end on December 3 and/);
  assert.match(view([account({ created_at: NOW - 6 * DAY })], [], { past: gone(NOW - Date.UTC(2026, 11, 2, 2)) }).needs_you[0].detail, /off Kiln on December 1:/);
  // A day the operator wrote himself is that day, whatever the hour: the right line still says it.
  const due = view([account()], [site()], { card: kept({}, [{ account_id: 'a1', next_step: 'call', next_step_on: '2026-12-02' }]) }).needs_you[0];
  assert.equal(due.detail, 'The next step you set for December 2 is due, "call": write to them at ada@example.com.');
});

// ── 5. One person, one place ────────────────────────────────────────────────

const stepDue = (id = 'a1') => ({ account_id: id, next_step: 'ask about the menu', next_step_on: '2026-12-02' });

test('5. a follow-up that is due folds the person\'s other line into itself and still opens that line\'s note', () => {
  const out = view([account()], [onFreeDays(5 * HOUR)], { card: kept({}, [stepDue()]) }).needs_you;
  // What was wrong: the person showed twice.
  assert.deepEqual(out.map(n => n.kind), ['follow_up_due', 'trial_ending']);
  const folded = foldNeeds(out);
  assert.equal(folded.length, 1);
  const [line] = folded;
  assert.deepEqual([line.kind, line.key, line.label, line.also, line.draft, line.site_id, line.more_days],
    ['follow_up_due', 'follow_up_due:a1:-:20261202', 'Follow-up due', ['Trial ends today'], 'trial_ending', 's1', true]);
  assert.equal(line.detail, out[0].detail, 'the sentence is the follow-up\'s own');
  const { who, account_id, ...rest } = out[1];
  assert.deepEqual(line.folded, [rest], 'and the folded line is carried whole, with its own key');
  assert.deepEqual([who, account_id], [line.who, line.account_id]);
});

test('5. more than one line folded opens a blank note, a failed payment is never folded, and nobody else\'s lines are touched', () => {
  // Two sites whose free days are ending, and a follow-up due.
  const two = foldNeeds(view([account()], [onFreeDays(5 * HOUR), onFreeDays(20 * HOUR, { id: 's2', repo: 'ada/shop' })], { card: kept({}, [stepDue()]) }).needs_you);
  assert.deepEqual(two.map(n => [n.kind, n.draft, n.site_id, n.also, n.more_days]), [['follow_up_due', 'blank', null, ['Trial ends today', 'Trial ends tomorrow'], undefined]]);
  assert.deepEqual(two[0].folded.map(f => [f.kind, f.site_id, f.draft]), [['trial_ending', 's1', 'trial_ending'], ['trial_ending', 's2', 'trial_ending']]);
  // A failed payment stays its own line, beside the follow-up, which folds only the other.
  const failing = site({ status: 'past_due', stripe_subscription_id: 'sub_secret_1', access_until: NOW + 3 * DAY });
  const mixed = foldNeeds(view([account()], [failing, onFreeDays(5 * HOUR, { id: 's2', repo: 'ada/shop' })], { card: kept({}, [stepDue()]) }).needs_you);
  assert.deepEqual(mixed.map(n => [n.kind, n.also]), [['payment_failed', undefined], ['follow_up_due', ['Trial ends today']]]);
  const alone = foldNeeds(view([account()], [failing], { card: kept({}, [stepDue()]) }).needs_you);
  assert.deepEqual(alone.map(n => [n.kind, n.also, n.draft]), [['payment_failed', undefined, 'payment_failed'], ['follow_up_due', undefined, 'blank']]);
  // Somebody with no follow-up keeps their line as it is, and so does somebody else beside a person who has one.
  const ben = account({ id: 'a2', email: 'ben@example.com' });
  const both = view([account(), ben], [onFreeDays(5 * HOUR), onFreeDays(5 * HOUR, { id: 's2', account_id: 'a2', repo: 'ben-example/shop' })], { card: kept({}, [stepDue()]) }).needs_you;
  const after = foldNeeds(both);
  assert.deepEqual(after.map(n => [n.kind, n.account_id]), [['follow_up_due', 'a1'], ['trial_ending', 'a2']]);
  assert.deepEqual(after[1], both.find(n => n.account_id === 'a2'));
  const none = view([account()], [onFreeDays(5 * HOUR)]).needs_you;
  assert.equal(foldNeeds(none), none);
  assert.deepEqual(foldNeeds(null), []);
});

test('5. through the service: one line for the person, and hiding the follow-up shows their other line as itself', { skip: d1Skip }, async () => {
  const { env, now } = world();
  addSite(env, { id: 'site-1', status: 'trialing', created_at: now - 7 * DAY + 5 * HOUR, kept: 1, last_publish: now - DAY });
  assert.deepEqual(linesOf(await overview(env), 'acct-1'), ['trial_ending'], 'with no follow-up, the line is as it was');
  await card(env, { account_id: 'acct-1', next_step: 'ask about the menu', next_step_on: dayIn(now - DAY, ZONE) });
  const mine = (await overview(env)).needs_you.filter(n => n.account_id === 'acct-1');
  assert.deepEqual(mine.map(n => [n.kind, n.draft, n.site_id, n.also.length, n.folded[0].kind]), [['follow_up_due', 'trial_ending', 'site-1', 1, 'trial_ending']]);
  assert.match(mine[0].also[0], /^Trial ends (today|tomorrow)$/);
  const hid = await call(env, 'POST', '/admin/cloud/needs/hide', { body: { key: mine[0].key } });
  assert.equal(hid.status, 200);
  const shown = (await overview(env)).needs_you.filter(n => n.account_id === 'acct-1');
  assert.deepEqual(shown.map(n => [n.kind, n.also]), [['trial_ending', undefined]]);
});
