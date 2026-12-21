/**
 * Bring your own host, S3c (OWN_HOST_MOVE): the re-check of S3b's fixes.
 *
 *   · RM1: a site whose move waits on the Kiln Cloud price cannot set up a domain on Kiln.
 *   · RL1: the take-down parks the row only while the site still waits, before the address comes down; a hosting-price
 *     notice that lands in between leaves the address up, or puts the row back for the sweep.
 *   · RL2: the day-14 notice to a subscription set to end says to resume it before switching.
 *   · The move's notes follow the move's audience (whoever OWN_HOST_MOVE is on for), whatever the account's off-list
 *     value; every other note keeps its audience; OWN_HOST_MOVE off changes nothing.
 *   · RL3: why the staging proof's Ask list was empty: staging has no customer mail, and AUTO_NOTES needs it, so the
 *     notes read as off there.
 *
 * Over a SQLite-backed D1 stand-in and recorded fetches. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { unfinishedMoves, endMoveWait } from '../worker/own-moved.js';
import { siteHasAccess, autoNotesPeople } from '../worker/cloud.js';
import { runAutoNotes, saveNoteSetting, FOOTER } from '../worker/auto-notes.js';
import { moveStopsMail } from '../worker/mail.js';
import { domainSentence } from '../worker/domain.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400 * 1000, HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 6, 15, 0, 0);
const HOSTING = { HOSTING_ACCOUNT_ID: 'acct-hosting', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
const OWNER_TO = 'owner@kiln.example';
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};
const cfOk = () => jsonRes({ success: true, result: {} });
function world(mode = 'on', extra = {}) {
  const sent = [];
  const env = cloudEnv(fakeKV(), { OWN_HOST_MOVE: mode, ...HOSTING, STRIPE_PRICE_MANAGED: 'price_managed', ACTIVITY_RECORD: 'on',
    CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async (m) => { sent.push(m); } }, NOTIFY_TO: OWNER_TO, OPERATOR_NAME: 'Erik Wilder', CLOUD_DASHBOARD: 'https://app.example', ...extra });
  env.sent = sent;
  return env;
}
function keptSite(env, id, { account = 'acct-1', plan = 'cloud', status = 'active', moveState = 'waiting', waitingAt = null, state = 'live', chosen = 'cloud', noticeAt = null, created = T0 - 30 * DAY } = {}) {
  addSite(env, { id, account_id: account, repo: `kiln-sites/${id}`, origin: `https://${id}.kiln-sites.workers.dev`, plan, status, stripe_subscription_id: `sub_${id}`, created_at: created });
  env.kiln_cloud.exec("UPDATE sites SET kept = 1, billing_period = 'month', name = ?, own_host = 'netlify', chosen_plan = ?, move_state = ?, move_waiting_at = ?, move_notice_at = ? WHERE id = ?", id === 'site-1' ? 'Oak Bakery' : id, chosen, moveState, waitingAt, noticeAt, id);
  if (state) env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, commit_sha, deployed_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'abc', 5, 1, 1)", id, id, `https://${id}.kiln-sites.workers.dev`, state);
}
const one = (env, sql, ...a) => ({ ...env.kiln_cloud.db.prepare(sql).get(...a) });
const job = (env, now, handler = cfOk) => hushed(() => withFetch(handler, async (calls) => ({ out: await unfinishedMoves(env, { hasAccess: siteHasAccess, now }), calls })));
const removals = (calls) => calls.filter(c => c.method === 'DELETE' && c.url.includes('/workers/scripts/'));
/** What Stripe's hosting-price notice writes for a waiting site (cloud.js stripeSubscriptionChanged, then endMoveWait's first statement). */
const noticeLands = (env, id) => env.kiln_cloud.exec("UPDATE sites SET plan = 'managed', move_state = NULL, chosen_plan = 'hosting', move_waiting_at = NULL, move_parked_at = NULL, move_notice_at = NULL, move_tried_at = NULL WHERE id = ?", id);
const domainSetUp = (env, site) => hushed(() => withFetch((url) => cfOk(), async (calls) => {
  const res = await worker.fetch(new Request('https://worker.example/cloud/sites/domain', { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json', Origin: 'https://app.example' }, body: JSON.stringify({ site, action: 'setup', name: 'oakbakery.com' }) }), env);
  return { status: res.status, body: JSON.parse(await res.text()), calls };
}));

test('RM1: a site whose move waits on the Kiln Cloud price cannot set up a domain on Kiln; a site not in a move goes past that check as before', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-1', { waitingAt: T0 - 3 * DAY });
  const r = await domainSetUp(env, 'site-1');
  assert.equal(r.status, 409);
  assert.deepEqual([r.body.code, r.body.error], ['move_waiting', domainSentence('move_waiting')]);
  assert.equal(domainSentence('move_waiting'), 'This site is moving to your own host, so please connect your domain there once the move is finished. Nothing was changed. If you would rather we host the site, please switch it to Kiln Cloud + hosting on your Kiln account page first.');
  assert.deepEqual(r.calls.filter(c => c.url.includes('cloudflare')), []);
  assert.equal(env.kiln_cloud.row('SELECT COUNT(*) AS n FROM domains').n, 0);
  // Not in a move (a kept site on the hosting price): not this refusal.
  keptSite(env, 'site-k', { plan: 'managed', moveState: null, chosen: 'hosting' });
  assert.notEqual((await domainSetUp(env, 'site-k')).body.code, 'move_waiting');
});

test('RL1: a hosting-price notice between the re-read and the take-down leaves the address up; one during the take-down puts the row back for the sweep; Cloudflare failing takes the mark back', { skip: d1Skip }, async () => {
  const due = { waitingAt: T0 - 22 * DAY, noticeAt: T0 - 8 * DAY };
  // (a) The notice lands right after the job read the site again: nothing is parked and nothing comes down.
  {
    const env = world('on');
    keptSite(env, 'site-1', due);
    const prep = env.kiln_cloud.prepare;
    env.kiln_cloud.prepare = (sql) => {
      const st = prep(sql);
      if (!sql.startsWith('SELECT move_state, move_notice_at FROM sites')) return st;
      return { ...st, bind: (...a) => { const b = st.bind(...a); return { ...b, first: async () => { const got = await b.first(); noticeLands(env, 'site-1'); return got; } }; } };
    };
    const { out, calls } = await job(env, T0);
    assert.equal(out.parked, 0);
    assert.deepEqual(removals(calls), []);
    const h = one(env, 'SELECT state, reason, deployed_at FROM hosting WHERE site_id = ?', 'site-1');
    assert.deepEqual([h.state, h.reason, h.deployed_at], ['live', null, 5]);
    const s = one(env, 'SELECT plan, move_state, move_parked_at FROM sites WHERE id = ?', 'site-1');
    assert.deepEqual([s.plan, s.move_state, s.move_parked_at], ['managed', null, null]);
  }
  // (b) The notice lands while the address is coming down: the row was parked first, so endMoveWait finds it and hands it to the sweep.
  {
    const env = world('on');
    keptSite(env, 'site-1', due);
    let raced = false;
    const { out, calls } = await job(env, T0, async (url, init) => {
      if (!raced && init.method === 'DELETE' && url.includes('/workers/scripts/')) { raced = true; noticeLands(env, 'site-1'); env.kiln_cloud.exec("UPDATE sites SET move_state = 'waiting' WHERE id = 'site-1'"); env.kiln_cloud.exec("UPDATE sites SET plan = 'managed' WHERE id = 'site-1'"); await endMoveWait(env, 'site-1', { now: T0 }); }
      return cfOk();
    });
    assert.equal(raced, true);
    assert.equal(removals(calls).length >= 1, true);
    assert.equal(out.parked, 1);
    assert.equal(one(env, 'SELECT state FROM hosting WHERE site_id = ?', 'site-1').state, 'failed');
    const s = one(env, 'SELECT plan, move_state, chosen_plan, move_parked_at FROM sites WHERE id = ?', 'site-1');
    assert.deepEqual([s.plan, s.move_state, s.chosen_plan, s.move_parked_at], ['managed', null, 'hosting', null]);
  }
  // (c) Cloudflare fails: the mark is taken back exactly, and the next run takes it down.
  {
    const env = world('on');
    keptSite(env, 'site-1', due);
    const failed = await job(env, T0, (url, init) => (init.method === 'DELETE' ? jsonRes({ success: false, errors: [{ message: 'down' }] }, 500) : cfOk()));
    assert.equal(failed.out.failed, 1);
    const h = one(env, 'SELECT state, reason, deployed_at FROM hosting WHERE site_id = ?', 'site-1');
    assert.deepEqual([h.state, h.reason, h.deployed_at], ['live', null, 5]);
    assert.equal(one(env, 'SELECT move_parked_at FROM sites WHERE id = ?', 'site-1').move_parked_at, null);
    const again = await job(env, T0 + 10 * 60e3);
    assert.equal(again.out.parked, 1);
    assert.equal(one(env, 'SELECT state FROM hosting WHERE site_id = ?', 'site-1').state, 'parked');
  }
});

test('RL2: the day-14 notice to a subscription set to end says to resume it under Manage billing before switching; an open one keeps today\'s words', { skip: d1Skip }, async () => {
  const words = (ending) => moveStopsMail({ origin: 'https://site-1.kiln-sites.workers.dev', site: 'Oak Bakery', stopsAt: T0 + 7 * DAY, dashboard: 'https://app.example', operator: 'Erik Wilder', first: 'Ada', ending }).text;
  const RESUME = 'If you would like us to host the site instead, please open the site on that page and choose Plan. Resume your subscription under Manage billing, then press Change plan and choose Kiln Cloud + hosting, and we will keep it up.';
  const SWITCH = 'If you would like us to host the site instead, please open the site on that page, choose Plan, then press Change plan. You see what it costs before anything changes, and we will keep the site up.';
  assert.ok(words(true).includes(RESUME) && !words(true).includes(SWITCH));
  assert.ok(words(false).includes(SWITCH) && !words(false).includes(RESUME));
  assert.equal(words(false), moveStopsMail({ origin: 'https://site-1.kiln-sites.workers.dev', site: 'Oak Bakery', stopsAt: T0 + 7 * DAY, dashboard: 'https://app.example', operator: 'Erik Wilder', first: 'Ada' }).text);
  const env = world('on');
  keptSite(env, 'site-1', { status: 'canceled', waitingAt: T0 - 14 * DAY - HOUR });
  env.kiln_cloud.exec('UPDATE sites SET access_until = ? WHERE id = ?', T0 + 10 * DAY, 'site-1');
  keptSite(env, 'site-2', { waitingAt: T0 - 14 * DAY - HOUR });
  const { out } = await job(env, T0);
  assert.equal(out.told, 2);
  const mail = env.sent.filter(m => m.to !== OWNER_TO);
  const of = (label) => mail.find(m => String(m.subject).startsWith(label)).text;
  assert.ok(of('Oak Bakery').includes(RESUME) && !of('Oak Bakery').includes(SWITCH));
  assert.ok(of('site-2').includes(SWITCH) && !of('site-2').includes(RESUME));
});

// ─── The audience of the move's notes, and RL3 ─────────────────────────────────────────────────────────────────────
async function admin({ notes = 'on', move = 'test', mail = true, now = Date.now() } = {}) {
  const kv = fakeKV();
  const sent = [];
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', CUSTOMER_CARD: 'on', AUTO_NOTES: notes, ACTIVITY_RECORD: 'on', OWN_HOST_MOVE: move, ...HOSTING, STRIPE_PRICE_MANAGED: 'price_managed',
    NOTIFY: { send: async (m) => { sent.push(m); } }, NOTIFY_TO: OWNER_TO, ...(mail ? { CUSTOMER_MAIL_FROM: 'hello@kiln.example', OPERATOR_NAME: 'Erik Wilder' } : {}),
    OPERATOR_TIMEZONE: 'UTC', HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example' });
  env.sent = sent;
  env.kiln_cloud.exec('DELETE FROM accounts');
  addAccount(env, { id: 'acct-op', github_login: 'operator', github_id: 4242, email: 'op@example.com', created_at: now - 400 * DAY });
  kv.map.set('csess:op-token', JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242 }));
  // "on" counts the getting-started notes from the moment the notes were first switched on (rule 4): switched on long ago here.
  if (notes === 'on') await hushed(() => withFetch(async () => undefined, () => runAutoNotes(env, { now: now - 60 * DAY, people: () => autoNotesPeople(env, { now: now - 60 * DAY }), invited: async () => false })));
  return env;
}
const overview = async (env) => {
  const res = await hushed(() => withFetch(async () => undefined, () => worker.fetch(new Request('https://worker.example/admin/cloud/overview', { headers: { Authorization: 'Bearer op-token' } }), env)));
  assert.equal(res.status, 200);
  const body = JSON.parse(await res.text());
  return { ready: (body.needs_you || []).filter(n => n.kind === 'note_ready').map(n => [n.note, n.account_id, n.site_id]).sort(), customers: body.customers || [] };
};
/** acct-1 marked mine and acct-2 not, each with a site whose move waits since day 3, and a site added two days ago and not set up. */
function people(env, now) {
  addAccount(env, { id: 'acct-1', github_login: 'ada', email: 'ada@example.com', name: 'Ada Example', created_at: now - 30 * DAY });
  addAccount(env, { id: 'acct-2', github_login: 'bo', email: 'bo@example.com', name: 'Bo Example', created_at: now - 30 * DAY });
  env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list) VALUES ('acct-1', 'mine')");
  keptSite(env, 'site-1', { waitingAt: now - 3 * DAY - HOUR });
  keptSite(env, 'site-2', { account: 'acct-2', waitingAt: now - 3 * DAY - HOUR });
  addSite(env, { id: 'site-1b', account_id: 'acct-1', repo: 'ada/new', origin: 'https://new.example', plan: 'cloud', status: 'trialing', created_at: now - 2 * DAY });
  addSite(env, { id: 'site-2b', account_id: 'acct-2', repo: 'bo/new', origin: 'https://bo.example', plan: 'cloud', status: 'trialing', created_at: now - 2 * DAY });
}

test('the move\'s notes follow the move\'s audience: under AUTO_NOTES "on" and OWN_HOST_MOVE "test" an account marked mine has its move notes waiting and nothing else; other notes keep their audience; OWN_HOST_MOVE off changes nothing; "mine" as before', { skip: d1Skip }, async () => {
  const now = Date.now();
  const lists = {};
  for (const [notes, move] of [['on', 'test'], ['on', 'off'], ['mine', 'test']]) {
    const env = await admin({ notes, move, now });
    people(env, now);
    await saveNoteSetting(env, 'finish_setup', { mode: 'ask' }, { now });
    lists[`${notes}/${move}`] = await overview(env);
  }
  assert.deepEqual(lists['on/test'].ready, [['finish_setup', 'acct-2', 'site-2b'], ['move_step_left', 'acct-1', 'site-1']]);
  assert.deepEqual(lists['on/off'].ready, [['finish_setup', 'acct-2', 'site-2b']]);
  assert.deepEqual(lists['mine/test'].ready, [['finish_setup', 'acct-1', 'site-1b'], ['move_step_left', 'acct-1', 'site-1']]);
  // The admin's card says the same: left off the list, and its next note is the move's.
  const ada = (k) => lists[k].customers.find(c => c.id === 'acct-1');
  assert.equal(ada('on/test').auto?.never, 'off_list');
  assert.equal(ada('on/test').next_note?.key, 'move_step_left');
  assert.equal(ada('on/off').next_note, null);
  assert.equal(lists['on/test'].customers.find(c => c.id === 'acct-2').next_note?.key, 'finish_setup');
});

test('the move\'s notes in auto go by themselves to the move\'s audience, in the notes\' own mail with the stop link; the stop link, OWN_HOST_MOVE off and Ask still hold', { skip: d1Skip }, async () => {
  const run = async ({ move = 'test', mode = 'auto', stopped = false } = {}) => {
    const env = await admin({ notes: 'on', move, now: T0 });
    addAccount(env, { id: 'acct-1', github_login: 'ada', email: 'ada@example.com', name: 'Ada Example', created_at: T0 - 30 * DAY });
    addAccount(env, { id: 'acct-2', github_login: 'bo', email: 'bo@example.com', name: 'Bo Example', created_at: T0 - 30 * DAY });
    env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list) VALUES ('acct-1', 'mine')");
    keptSite(env, 'site-1', { waitingAt: T0 - 3 * DAY - HOUR });
    keptSite(env, 'site-2', { account: 'acct-2', waitingAt: T0 - 3 * DAY - HOUR });
    if (stopped) env.kiln_cloud.exec('UPDATE accounts SET notes_stopped_at = ? WHERE id = ?', T0 - DAY, 'acct-1');
    await saveNoteSetting(env, 'move_step_left', { mode }, { now: T0 });
    env.sent.length = 0;
    const out = await hushed(() => withFetch(async () => undefined, () => runAutoNotes(env, { now: T0, people: () => autoNotesPeople(env, { now: T0 }), invited: async () => false })));
    return { out, mail: env.sent.filter(m => m.to !== OWNER_TO) };
  };
  const auto = await run();
  assert.deepEqual(auto.out.notes, ['move_step_left']);
  assert.deepEqual(auto.mail.map(m => m.to), ['ada@example.com']);
  assert.ok(auto.mail[0].text.includes(FOOTER) && auto.mail[0].headers?.['List-Unsubscribe']);
  assert.deepEqual((await run({ stopped: true })).mail, []);
  assert.deepEqual((await run({ move: 'off' })).mail, []);
  assert.deepEqual((await run({ mode: 'ask' })).mail, []);
});

test('RL3: the staging proof\'s rows through the real overview route: with no customer mail (as on staging) AUTO_NOTES reads as off and the Ask list is empty; with mail, day 3 and day 10 wait for the Send', { skip: d1Skip }, async () => {
  const lists = [];
  for (const mail of [false, true]) {
    const now = Date.now();
    const env = await admin({ notes: 'mine', move: 'on', mail, now });
    const ID = (k) => `stg-proof-${k}`;
    for (const [i, k] of ['a1', 'a2', 'a3', 'a4'].entries()) addAccount(env, { id: ID(k), github_login: ID(k), github_id: 9200000000 + i, email: `${ID(k)}@example.com`, name: `Proof ${k}`, created_at: now - 30 * DAY, last_seen: now - HOUR });
    for (const k of ['a1', 'a2', 'a4']) env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list, updated_at) VALUES (?, 'mine', ?)", ID(k), now);
    const site = (id, acct, waitingAt, x = {}) => {
      addSite(env, { id, account_id: acct, repo: `stg/${id}`, origin: `https://${id}.example.com`, plan: x.plan || 'cloud', status: 'active', created_at: now - 30 * DAY });
      env.kiln_cloud.exec('UPDATE sites SET kept = 1, own_host = ?, chosen_plan = ?, move_state = ?, move_waiting_at = ? WHERE id = ?', x.plan ? null : 'netlify', x.plan ? 'hosting' : 'cloud', x.plan ? null : 'waiting', waitingAt, id);
      env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, branch, commit_sha, wanted_sha, files, deployed_at, checked_at, created_at, updated_at) VALUES (?, ?, ?, 'live', 'main', 'abc123', 'abc123', 1, ?, ?, ?, ?)", id, id, `https://${id}.kiln-sites.workers.dev`, now, now, now, now);
    };
    site('w3', ID('a1'), now - 3 * DAY - 2 * HOUR);
    site('w10', ID('a4'), now - 10 * DAY - 2 * HOUR);
    site('n', ID('a2'), now - 14 * DAY - 2 * HOUR);
    site('x', ID('a3'), null, { plan: 'managed' });
    lists.push((await overview(env)).ready);
  }
  assert.deepEqual(lists[0], []);
  assert.deepEqual(lists[1], [['move_step_left', 'stg-proof-a1', 'w3'], ['move_step_left_again', 'stg-proof-a4', 'w10']]);
});
