/**
 * Bring your own host, S3b (OWN_HOST_MOVE; worker/own-moved.js, migration 0038): the unfinished move, the notes about
 * the move, the price switch on a running subscription, and the admin's count.
 *
 *   · A site paid at the Kiln Cloud price whose move waits: its clock starts when the job first sees it, its temporary
 *     address comes down on day 21 (files kept, the row `parked`, left alone by publishing and the sweep), a rerun
 *     changes nothing, and sites not in a move are read and written exactly as before. Off reads nothing.
 *   · The notes: day 3 and day 10 reminders, the day-14 notice, the move done; waiting for the operator's Send by
 *     default; sent through the notes' own mail (footer, stop link, List-Unsubscribe, the card's line).
 *   · The price switch: Stripe's item changed by the same period, refusals, Stripe refusing or not answering; a waiting
 *     site switched to hosting ends its wait and is put back up.
 *   · "Moved, then cancelled within 35 days".
 *
 *   · The review fixes (S3b review H1, H2, M1-M4; S3a review L7-L9): the day-14 notice is a service mail sent once
 *     whatever the notes say, the take-down waits 7 days after it and never comes without it; the plan becoming hosting
 *     by Stripe's notice ends the wait; the reminders only on the Kiln Cloud price; no hosting price after the move; not
 *     Kiln Cloud with a live domain; an upgrade charged now; every charge of the period checked; the Ask list through
 *     the real overview route.
 *
 * Over a SQLite-backed D1 stand-in and recorded fetches. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { unfinishedMoves, switchPlan, movedThenCancelled, waitingWindows, WAIT_MS, PLAN_SAID, PARKED_REASON, OVERLAP_MS, NOTICE_LEAD_MS } from '../worker/own-moved.js';
import { publishSite, siteForHostingAddress, sweepHosting, PARKED, MOVED_OVERLAP_MS } from '../worker/hosted.js';
import { siteHasAccess, autoNotesPeople } from '../worker/cloud.js';
import { notesDue, noteSettings, notesWaiting, sendAsked, runAutoNotes, MOVE_NOTES, ASK_BY_DEFAULT, AUTO_KEYS, FOOTER } from '../worker/auto-notes.js';
import { draftFor, notePerson, moveNoteFacts } from '../worker/operator-write.js';
import { siteCopiedMail, trialEndingMail, moveStopsMail, dayWords, POSTAL } from '../worker/mail.js';
import { ownHostMailFacts, MOVE_WAIT_DAYS, MOVE_OVERLAP_DAYS } from '../worker/own-host.js';
import { stripeChangePrice, stripeMovePaid } from '../worker/billing.js';
import { domainOnKiln, domainWaiting, liveDomainOnKiln, MOVE_SAID } from '../worker/own-move.js';
import { domainSentence } from '../worker/domain.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400 * 1000;
const T0 = Date.UTC(2026, 11, 6, 15, 0, 0);
const HOSTING = { HOSTING_ACCOUNT_ID: 'acct-hosting', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites' };
const hushed = async (fn) => {
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { [console.log, console.warn, console.error] = was; }
};
const cfOk = () => jsonRes({ success: true, result: {} });

const OWNER_TO = 'owner@kiln.example';
/** Mail on (Kiln's own mails and the operator's), every message kept on `env.sent`. */
function world(mode = 'on', extra = {}) {
  const sent = [];
  const env = cloudEnv(fakeKV(), { OWN_HOST_MOVE: mode, ...HOSTING, STRIPE_PRICE_MANAGED: 'price_managed', ACTIVITY_RECORD: 'on',
    CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async (m) => { sent.push(m); } }, NOTIFY_TO: OWNER_TO, OPERATOR_NAME: 'Erik Wilder', CLOUD_DASHBOARD: 'https://app.example', ...extra });
  env.sent = sent;
  return env;
}
const toCustomer = (env) => env.sent.filter(m => m.to !== OWNER_TO);
const toOwner = (env) => env.sent.filter(m => m.to === OWNER_TO);
const NONE = Object.freeze({ started: 0, told: 0, parked: 0, failed: 0 });
/** A site we keep, paid at the Kiln Cloud price, its move waiting (or as `over` says), on Kiln's hosting. */
function keptSite(env, id, { account = 'acct-1', plan = 'cloud', status = 'active', moveState = 'waiting', waitingAt = null, host = 'netlify', state = 'live', period = 'month', kept = 1, chosen = 'cloud', noticeAt = null } = {}) {
  addSite(env, { id, account_id: account, repo: `kiln-sites/${id}`, origin: `https://${id}.kiln-sites.workers.dev`, plan, status, stripe_subscription_id: `sub_${id}`, kept, billing_period: period, name: id === 'site-1' ? 'Oak Bakery' : id, created_at: T0 - 30 * DAY });
  env.kiln_cloud.exec('UPDATE sites SET own_host = ?, chosen_plan = ?, move_state = ?, move_waiting_at = ?, move_notice_at = ? WHERE id = ?', host, chosen, moveState, waitingAt, noticeAt, id);
  if (state) env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, commit_sha, deployed_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'abc', 5, 1, 1)", id, id, `https://${id}.kiln-sites.workers.dev`, state);
}
const rows = (env, ids) => ids.map(id => [{ ...env.kiln_cloud.db.prepare('SELECT * FROM sites WHERE id = ?').get(id) }, { ...(env.kiln_cloud.db.prepare('SELECT * FROM hosting WHERE site_id = ?').get(id) || {}) }]);
const job = (env, now, handler = cfOk) => hushed(() => withFetch(handler, async (calls) => ({ out: await unfinishedMoves(env, { hasAccess: siteHasAccess, now }), calls })));
/** Beside site-1: a site we host that is not in a move, a kept site never in a move, a moved site, one whose subscription ended. */
function others(env) {
  addSite(env, { id: 'site-h', plan: 'managed', status: 'active', repo: 'ada/hosted', origin: 'https://hosted.kiln-sites.workers.dev', stripe_subscription_id: 'sub_h' });
  env.kiln_cloud.exec("INSERT INTO hosting (site_id, name, url, state, commit_sha, deployed_at, created_at, updated_at) VALUES ('site-h', 'hosted', 'https://hosted.kiln-sites.workers.dev', 'live', 'abc', 5, 1, 1)");
  keptSite(env, 'site-k', { plan: 'managed', moveState: null, chosen: null, host: null });
  keptSite(env, 'site-d', { moveState: 'done', state: 'moved' });
  keptSite(env, 'site-x', { status: 'canceled', waitingAt: T0 - 40 * DAY });
  env.kiln_cloud.exec("UPDATE sites SET access_until = 1 WHERE id = 'site-x'");
  return ['site-h', 'site-k', 'site-d', 'site-x'];
}

test('the unfinished move: the clock starts at first sight; day 14 the notice goes once, a service mail; day 21, 7 days after it, the temporary address comes down with its files kept; a rerun changes nothing; sites not in a move see nothing', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-1');
  const ids = others(env);
  const before = rows(env, ids);
  let r = await job(env, T0);
  assert.deepEqual(r.out, { ...NONE, started: 1 });
  assert.deepEqual(r.calls, []);
  assert.equal(env.kiln_cloud.row("SELECT move_waiting_at FROM sites WHERE id = 'site-1'").move_waiting_at, T0);
  r = await job(env, T0 + 5 * 60e3);
  assert.deepEqual(r.out, NONE, 'a rerun starts no second clock');
  assert.deepEqual(waitingWindows(T0), { remind: [T0 + 3 * DAY, T0 + 10 * DAY], notice: T0 + 14 * DAY, downAt: T0 + 21 * DAY });
  r = await job(env, T0 + 14 * DAY - 1);
  assert.deepEqual(r.out, NONE);
  assert.deepEqual(toCustomer(env), []);
  // Day 14 (review H1): the notice goes as a service mail, once, through sendOnce; nothing comes down with it.
  r = await job(env, T0 + 14 * DAY);
  assert.deepEqual(r.out, { ...NONE, told: 1 });
  assert.deepEqual(r.calls, []);
  let mails = toCustomer(env);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'ada@example.com');
  assert.equal(mails[0].subject, `Oak Bakery's temporary address stops on ${dayWords(T0 + WAIT_MS)}`);
  assert.equal(mails[0].subject, "Oak Bakery's temporary address stops on Sunday, December 27", 'the day it names is day 21');
  assert.match(mails[0].text, /^Hi there!\n\nI'm writing because Oak Bakery is on Kiln Cloud, where your own host publishes the site, and the move to your host isn't finished yet\. Until it is, we have kept the copy up at its temporary address\. That address will stop showing the site on Sunday, December 27\.\n\nNothing is deleted\. Your site's files stay with us, and you can finish connecting your host on your Kiln account page at any time:\nhttps:\/\/app\.example\n\n/);
  assert.ok(mails[0].text.includes('Thank you for being a Kiln customer!\n\nErik Wilder\nKiln'));
  assert.ok(mails[0].text.includes(POSTAL), 'the postal address, as the trial mails');
  assert.ok(!/notes\/stop/.test(mails[0].text) && !(mails[0].headers && mails[0].headers['List-Unsubscribe']), 'a service mail: no stop link');
  assert.equal(env.kiln_cloud.row("SELECT move_notice_at FROM sites WHERE id = 'site-1'").move_notice_at, T0 + 14 * DAY);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM activity WHERE site_id = 'site-1' AND kind = 'email_sent'").n, 1);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM customer_log WHERE kind = 'wrote'").n, 0, 'not one of the notes');
  r = await job(env, T0 + 14 * DAY + 5 * 60e3);
  assert.deepEqual(r.out, NONE);
  assert.equal(toCustomer(env).length, 1, 'sent once');
  r = await job(env, T0 + WAIT_MS - 1);
  assert.deepEqual(r.out, NONE);
  assert.deepEqual(r.calls, []);
  r = await job(env, T0 + WAIT_MS);
  assert.deepEqual(r.out, { ...NONE, parked: 1 });
  assert.deepEqual(r.calls.map(c => `${c.method} ${new URL(c.url).pathname}${new URL(c.url).search}`), ['DELETE /client/v4/accounts/acct-hosting/workers/scripts/site-1?force=true']);
  const h = env.kiln_cloud.row("SELECT * FROM hosting WHERE site_id = 'site-1'");
  assert.equal(h.state, PARKED);
  assert.equal(h.reason, PARKED_REASON);
  assert.equal(h.deployed_at, null);
  assert.equal(h.commit_sha, 'abc', 'what was published is still on record');
  const s = env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  assert.equal(s.move_parked_at, T0 + WAIT_MS);
  assert.equal(s.move_state, 'waiting', 'the move can still be finished');
  assert.equal(s.repo, 'kiln-sites/site-1', 'the files stay where we keep them');
  assert.equal(s.plan, 'cloud', 'the subscription and the plan are never changed by themselves');
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM activity WHERE site_id = 'site-1' AND kind = 'hosting_down'").n, 1);
  r = await job(env, T0 + WAIT_MS + DAY);
  assert.deepEqual(r.out, NONE);
  assert.deepEqual(r.calls, [], 'a rerun changes nothing');
  assert.equal(toCustomer(env).length, 1);
  assert.deepEqual(rows(env, ids), before, 'sites not in a move: every column as before');
});

test('the unfinished move: off and "test" for somebody else read nothing; a live domain holds; Cloudflare failing is tried again; no access is the sweep\'s', { skip: d1Skip }, async () => {
  for (const mode of ['off', 'test']) {
    const env = world(mode);
    keptSite(env, 'site-1', { waitingAt: T0 - 30 * DAY, noticeAt: T0 - 8 * DAY });
    const before = rows(env, ['site-1']);
    // Every row the job's reads hand back, and every write it makes.
    const seen = [], writes = [], real = env.kiln_cloud.prepare;
    env.kiln_cloud.prepare = (sql) => {
      const st = real(sql);
      if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) writes.push(sql);
      const wrap = (x) => ({ ...x, bind: (...a) => wrap(x.bind(...a)), all: async () => { const res = await x.all(); seen.push(...(res.results || [])); return res; }, first: async () => { const one = await x.first(); if (one) seen.push(one); return one; } });
      return wrap(st);
    };
    const r = await job(env, T0);
    env.kiln_cloud.prepare = real;
    assert.deepEqual(r.out, NONE, mode);
    assert.deepEqual(r.calls, [], mode);
    assert.deepEqual(toCustomer(env), [], mode);
    // Off, and "test" for an account not marked mine: no row of it is read, nothing is written, not one column changes.
    assert.deepEqual(seen.filter(x => x.site_id === 'site-1' || x.id === 'site-1' || x.account_id === 'acct-1'), [], mode);
    assert.deepEqual(writes, [], mode);
    assert.deepEqual(rows(env, ['site-1']), before, mode);
  }
  // "test" for a test account (the card says mine): as on.
  const t = world('test');
  keptSite(t, 'site-1', { waitingAt: T0 - 30 * DAY, noticeAt: T0 - 8 * DAY });
  t.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list) VALUES ('acct-1', 'mine')");
  assert.equal((await job(t, T0)).out.parked, 1);
  // A live domain on Kiln: held (it would come down with the address).
  const d = world('on');
  keptSite(d, 'site-1', { waitingAt: T0 - 30 * DAY });
  d.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-1', 'oak.example', 'live', 1, 1)");
  assert.deepEqual((await job(d, T0)).out, NONE);
  assert.deepEqual(toCustomer(d), [], 'review M3: no notice of a take-down that a live domain holds');
  assert.equal(d.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, 'live');
  // Cloudflare refusing: nothing marked, tried again next run.
  const f = world('on');
  keptSite(f, 'site-1', { waitingAt: T0 - 30 * DAY, noticeAt: T0 - 8 * DAY });
  keptSite(f, 'site-2', { waitingAt: T0 - 29 * DAY, noticeAt: T0 - 8 * DAY });
  const r = await job(f, T0, (url) => (String(url).includes('site-1') ? jsonRes({ success: false, errors: [{ code: 10000, message: 'no' }] }, 500) : cfOk()));
  assert.deepEqual(r.out, { ...NONE, parked: 1, failed: 1 }, 'one failure never stops the others');
  assert.equal(f.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, 'live');
  assert.equal((await job(f, T0 + 300e3)).out.parked, 1);
  // A cancelled site whose paid time is over is not parked here (the sweep's usual take-down applies).
  const c = world('on');
  keptSite(c, 'site-1', { waitingAt: T0 - 30 * DAY, status: 'canceled', noticeAt: T0 - 8 * DAY });
  c.kiln_cloud.exec("UPDATE sites SET access_until = 1 WHERE id = 'site-1'");
  assert.deepEqual((await job(c, T0)).out, NONE);
});

test('a parked site: nothing publishes it, the sweep does not take it down again or look at it, its temporary address edits nothing', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-1', { waitingAt: T0 - 30 * DAY, state: PARKED });
  const before = rows(env, ['site-1']);
  const calls = await hushed(() => withFetch(cfOk, async (seen) => {
    const out = await publishSite(env, { site: { id: 'site-1', repo: 'kiln-sites/site-1' }, token: 'tok' });
    assert.equal(out.state, PARKED);
    await sweepHosting(env, { installationToken: async () => 'tok', hasAccess: (s) => siteHasAccess(s) });
    return seen;
  }));
  assert.deepEqual(calls.filter(c => String(c.url).includes('site-1')), []);
  assert.deepEqual(rows(env, ['site-1'])[0], before[0]);
  assert.equal(env.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, PARKED);
  assert.equal(await siteForHostingAddress(env, 'https://site-1.kiln-sites.workers.dev', () => true), null);
  assert.equal(MOVED_OVERLAP_MS, OVERLAP_MS);
  assert.equal(MOVE_WAIT_DAYS * DAY, WAIT_MS);
  assert.equal(MOVE_OVERLAP_DAYS * DAY, OVERLAP_MS);
});

// ─── The notes ─────────────────────────────────────────────────────────────────────────────────────────────────────

const entryOf = (move, site = {}) => ({ p: { id: 'acct-1', since: T0 - 60 * DAY, sites: [{ id: 'site-1', status: 'active', plan: 'cloud', added: T0 - 60 * DAY, set_up: 'ready to edit', last_publish: T0 - 50 * DAY, ...site, ...(move ? { move } : {}) }] }, at: {} });
const keysAt = (entry, now) => notesDue(entry, { now }).map(n => n.key).filter(k => MOVE_NOTES.includes(k));

test('the notes: day 3 and day 10 reminders (the day-14 notice is a service mail now), none on the hosting price, none once the address came down or the plan is ending; the move done; a site not in a move has none', () => {
  const w = T0;
  const mv = { state: 'waiting', waiting_at: w, parked_at: null, done_at: null };
  assert.deepEqual(keysAt(entryOf(mv), w + 3 * DAY - 1), []);
  assert.deepEqual(keysAt(entryOf(mv), w + 3 * DAY), ['move_step_left']);
  assert.deepEqual(keysAt(entryOf(mv), w + 10 * DAY), ['move_step_left_again']);
  assert.deepEqual(keysAt(entryOf(mv), w + 14 * DAY), [], 'review H1: the day-14 notice is not a note');
  assert.deepEqual(keysAt(entryOf(mv, { plan: 'managed' }), w + 3 * DAY), [], 'review M1: not on the hosting price');
  assert.deepEqual(keysAt(entryOf(mv, { plan: 'managed' }), w + 10 * DAY), []);
  assert.deepEqual(keysAt(entryOf(mv), w + 21 * DAY), []);
  assert.deepEqual(keysAt(entryOf({ ...mv, parked_at: w + 21 * DAY }), w + 15 * DAY), []);
  assert.deepEqual(keysAt(entryOf(mv, { status: 'canceled' }), w + 3 * DAY), []);
  // Each counts from its own day: an answer on day 5 does not cancel day 10.
  assert.equal(notesDue(entryOf(mv), { now: w + 10 * DAY }).find(n => n.key === 'move_step_left_again').base, w + 10 * DAY);
  const done = { state: 'done', waiting_at: w, parked_at: null, done_at: w + 5 * DAY };
  assert.deepEqual(keysAt(entryOf(done), w + 5 * DAY), ['move_done']);
  assert.deepEqual(keysAt(entryOf(done), w + 12 * DAY), []);
  // Not in a move: exactly what it was.
  for (const now of [w, w + 3 * DAY, w + 10 * DAY, w + 14 * DAY]) assert.deepEqual(notesDue(entryOf(null), { now }), notesDue(entryOf(undefined), { now }));
  assert.deepEqual(keysAt(entryOf(null), w + 3 * DAY), []);
});

test('the words: as the design writes them, in the voice; without the move\'s facts a note has square brackets and never goes', () => {
  const facts = { first: 'Ada', site_label: 'Oak Bakery', dashboard: 'https://app.kilncms.com', operator: 'Erik', operator_name: 'Erik Wilder', auto: true };
  const move = moveNoteFacts({ own_host: 'netlify', move_state: 'waiting', move_waiting_at: Date.UTC(2026, 11, 6, 15) }, { step: 'host', repo: 'erik/oak-bakery', copy_commit: 'c1' });
  assert.equal(move.step, 'connecting Netlify to the repository erik/oak-bakery');
  assert.equal(move.stops_day, 'Sunday, December 27');
  const left = draftFor('move_step_left', { ...facts, move });
  assert.equal(left.subject, 'One step left to publish Oak Bakery from Netlify');
  assert.equal(left.text, 'Hi Ada!\n\nThank you for subscribing to Kiln Cloud for Oak Bakery. Your site is still up at its temporary address, and there is one step left before Netlify publishes it from your GitHub: connecting Netlify to the repository erik/oak-bakery.\n\nThe steps on your Kiln account page will guide you through it:\nhttps://app.kilncms.com\n\nIf anything is unclear, please reply to this email and let me know how I can help.\n\nThank you for being a Kiln customer!\n\nErik Wilder\nKiln');
  // The day-14 notice: a service mail (review H1), the same words.
  assert.equal(draftFor('move_stops', { ...facts, move }), null);
  const stops = moveStopsMail({ origin: 'https://oak.kiln-sites.workers.dev', site: 'Oak Bakery', stopsAt: Date.UTC(2026, 11, 27, 15), filesMoved: move.files_moved, repo: move.repo, dashboard: 'https://app.kilncms.com', operator: 'Erik Wilder', first: 'Ada' });
  assert.equal(stops.subject, "Oak Bakery's temporary address stops on Sunday, December 27");
  assert.match(stops.text, /^Hi Ada!\n\nI'm writing because Oak Bakery is on Kiln Cloud/);
  assert.ok(stops.text.includes('Please reply to this email and let me know how I can help.\n\nThank you for being a Kiln customer!\n\nErik Wilder\nKiln'));
  assert.ok(stops.text.includes(POSTAL) && !stops.text.includes('/notes/stop'));
  assert.match(stops.text, /That address will stop showing the site on Sunday, December 27\.\n\nNothing is deleted\. Your site's files stay in your GitHub repository erik\/oak-bakery, and you can finish connecting your host on your Kiln account page at any time:\nhttps:\/\/app\.kilncms\.com\n\nIf you would like us to host the site instead, please open the site on that page, choose Plan, then press Change plan\. You see what it costs before anything changes, and we will keep the site up\./);
  const early = moveNoteFacts({ own_host: 'netlify', move_state: 'waiting', move_waiting_at: Date.UTC(2026, 11, 6, 15) }, null);
  assert.equal(early.step, "connecting your GitHub account, so we can move the site's files into it");
  assert.match(moveStopsMail({ origin: 'https://oak.kiln-sites.workers.dev', site: 'Oak Bakery', stopsAt: Date.UTC(2026, 11, 27, 15), filesMoved: early.files_moved, repo: early.repo }).text, /Your site's files stay with us,/);
  const moved = moveNoteFacts({ own_host: 'netlify', move_state: 'done', move_waiting_at: 1 }, { step: 'done', repo: 'erik/oak-bakery', host_origin: 'https://oak-bakery.netlify.app', done_at: Date.UTC(2026, 11, 9, 15) });
  const done = draftFor('move_done', { ...facts, move: moved });
  assert.equal(done.subject, 'Oak Bakery is now published by Netlify');
  assert.match(done.text, /^Hi Ada!\n\nYour site has moved\. Oak Bakery's files are now in your GitHub repository erik\/oak-bakery, and Netlify publishes the site at oak-bakery\.netlify\.app\. Each edit you save in Kiln goes to that repository, and Netlify usually has it on the web within a minute\.\n\nThe temporary address will keep showing the copy until Wednesday, December 16, and after that it sends visitors to your new address for 30 days\.\n\nFrom now on, please sign in to the editor with your GitHub account\./);
  for (const kind of ['move_step_left', 'move_done']) assert.match(`${draftFor(kind, facts).subject}\n${draftFor(kind, facts).text}`, /\[[^\]]+\]/, kind);
});

test('the notes wait for the operator\'s Send by default, are listed waiting, and go through the notes\' own mail with the footer, stop link and List-Unsubscribe, logged on the card', { skip: d1Skip }, async () => {
  const sent = [];
  const env = world('on', { AUTO_NOTES: 'on', CUSTOMER_CARD: 'on', CUSTOMER_MAIL_FROM: 'notes@kiln.example', OPERATOR_NAME: 'Erik Wilder', CLOUD_DASHBOARD: 'https://app.example', NOTIFY: { send: async (m) => { sent.push(m); } } });
  const set = await noteSettings(env);
  for (const key of AUTO_KEYS) assert.equal(set[key].mode, ASK_BY_DEFAULT.includes(key) ? 'ask' : key === 'come_back' ? 'off' : 'auto', key);
  keptSite(env, 'site-1', { waitingAt: T0 - 3 * DAY });
  const entry = entryOf({ state: 'waiting', waiting_at: T0 - 3 * DAY, parked_at: null, done_at: null });
  const waiting = await notesWaiting(env, [entry], { now: T0 });
  assert.deepEqual(waiting.map(w => [w.key, w.site_id]), [['move_step_left', 'site-1']]);
  const out = await hushed(() => sendAsked(env, { key: 'move_step_left', account_id: 'acct-1', site_id: 'site-1', send_id: 'press-0123456789abcdef' }, { now: T0, people: { people: [entry], ending: {}, origin: 'https://svc.example' }, origin: 'https://svc.example', dashboard: 'https://app.example' }));
  assert.equal(out.ok, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'One step left to publish Oak Bakery from Netlify');
  assert.match(sent[0].text, /^Hi there!\n\nThank you for subscribing to Kiln Cloud for Oak Bakery\./);
  assert.match(sent[0].text, /connecting your GitHub account, so we can move the site's files into it\./);
  assert.ok(sent[0].text.includes(`\n\nErik Wilder\nKiln\n\n${FOOTER} https://svc.example/notes/stop?t=`));
  assert.ok(sent[0].text.endsWith(`\n${POSTAL}`));
  assert.match(sent[0].headers['List-Unsubscribe'], /^<https:\/\/svc\.example\/notes\/stop\?t=[\w-]+>$/);
  const line = env.kiln_cloud.row("SELECT * FROM customer_log WHERE account_id = 'acct-1' AND kind = 'wrote'");
  assert.equal(line.via, 'approved');
  assert.equal(line.site_id, 'site-1');
  assert.ok(line.text.includes('(stop link)') && !line.text.includes('t='), 'the card keeps the words, never the token');
  // The operator's notes page lists them, and a person outside any move has none of them waiting.
  assert.deepEqual(await notesWaiting(env, [entryOf(null)], { now: T0 }), []);
});

test('the person\'s facts carry the move only while the switch is on for the account', { skip: d1Skip }, async () => {
  for (const [mode, has] of [['off', false], ['test', false], ['on', true]]) {
    const env = world(mode);
    keptSite(env, 'site-1', { waitingAt: T0 });
    const who = await notePerson(env, 'acct-1');
    assert.equal(!!who.sites[0].own_move, has, mode);
  }
});

// ─── Kiln's own mails ──────────────────────────────────────────────────────────────────────────────────────────────

test('"Your site is copied" and the trial price: today\'s words without a host of their own, the design\'s with one; off reads nothing', { skip: d1Skip }, async () => {
  const base = { name: 'Oak Bakery', address: 'https://oak.kiln-sites.workers.dev', up: true, from: 'https://oakbakery.wixsite.com/home', pages: 9, endsAt: Date.now() + 5 * DAY, dashboard: 'https://app.example' };
  const today = siteCopiedMail(base);
  assert.deepEqual(siteCopiedMail({ ...base, own: null }), today);
  assert.match(today.text, /We copied 9 pages from oakbakery\.wixsite\.com\/home/);
  assert.match(today.text, /Kiln Cloud \+ hosting is \$14\.99 a month for the site/);
  const own = siteCopiedMail({ ...base, own: { host: 'Netlify' } });
  assert.match(own.text, /We copied 9 pages from oakbakery\.wixsite\.com\/home into a new site called Oak Bakery\./);
  assert.match(own.text, /It is a copy as of today, so changes made later at oakbakery\.wixsite\.com\/home will not reach it\. You chose Kiln Cloud with Netlify as your host: when you subscribe, we move the copy into your GitHub and guide you through connecting Netlify\./);
  assert.match(own.text, /It is \$4\.99 a month on Kiln Cloud, with Netlify publishing it, and you can cancel any time\./);
  assert.doesNotMatch(own.text, /\$14\.99/);
  const trial = { origin: 'https://oak.kiln-sites.workers.dev', plan: 'managed', kept: true, endsAt: Date.now() + 2 * DAY, dashboard: 'https://app.example', published: true };
  assert.deepEqual(trialEndingMail({ ...trial, own: null }), trialEndingMail(trial));
  assert.match(trialEndingMail(trial).text, /It's \$14\.99 a month, and you can cancel at any time/);
  assert.match(trialEndingMail({ ...trial, own: { host: 'Netlify' } }).text, /It's \$4\.99 a month on Kiln Cloud, with Netlify publishing it, and you can cancel at any time/);
  // Who gets the host's words.
  const throwing = { OWN_HOST_MOVE: 'off', kiln_cloud: { prepare() { throw new Error('read while off'); } } };
  assert.equal(await ownHostMailFacts(throwing, 'site-1'), null);
  for (const [mode, host, chosen, want] of [['on', 'netlify', 'cloud', { host: 'Netlify' }], ['on', 'plain', 'cloud', null], ['on', 'netlify', 'hosting', null], ['test', 'netlify', 'cloud', null], ['off', 'netlify', 'cloud', null]]) {
    const env = world(mode);
    keptSite(env, 'site-1', { host, chosen, moveState: null, plan: 'managed' });
    assert.deepEqual(await ownHostMailFacts(env, 'site-1'), want, `${mode} ${host} ${chosen}`);
  }
});

// ─── The price switch ──────────────────────────────────────────────────────────────────────────────────────────────

function stripeFake({ price = 'price_cloud', status = 'active', post = null, down = false } = {}) {
  const calls = [];
  const handler = (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'api.github.com') return cfOk();
    calls.push({ m: init.method || 'GET', path: u.pathname, body: init.body ? new URLSearchParams(String(init.body)) : null });
    if (u.hostname !== 'api.stripe.com') return cfOk();
    if (down) throw new Error('unreachable');
    if ((init.method || 'GET') === 'GET') return jsonRes({ id: u.pathname.split('/').pop(), status, items: { data: [{ id: 'si_1', price: { id: price } }] } });
    if (post) return post();
    price = new URLSearchParams(String(init.body)).get('items[0][price]');
    return jsonRes({ id: 'sub', status });
  };
  return { calls, handler };
}
const switching = (env, fake, body, extra = {}) => hushed(() => withFetch(fake.handler, () => switchPlan(env, { accountId: 'acct-1', siteId: body.site, plan: body.plan, at: T0, now: T0, installationToken: async () => 'ghs_app', ...extra })));

test('the price switch: the item gets the other price by the same period at Stripe; the notice writes the plan; refusals and Stripe refusing change nothing', { skip: d1Skip }, async () => {
  const env = world('on', { STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_year' });
  keptSite(env, 'site-1', { waitingAt: T0 });
  let fake = stripeFake();
  let out = await switching(env, fake, { site: 'site-1', plan: 'managed' });
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { ok: true, plan: 'managed', period: 'month', back_up: false, stripe: 'changed', recorded: true });
  const post = fake.calls.find(c => c.m === 'POST');
  assert.equal(post.path, '/v1/subscriptions/sub_site-1');
  // Review M4: up to hosting in a paid month is charged now, and made only when that charge goes through.
  assert.deepEqual(Object.fromEntries(post.body), { 'items[0][id]': 'si_1', 'items[0][price]': 'price_managed', 'metadata[plan]': 'managed', proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete', proration_date: String(T0 / 1000) });
  const s = env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  assert.equal(s.plan, 'managed', 'the plan on record is written at once; Stripe\'s notice writes the same one again');
  assert.equal(s.move_state, null, 'the wait is over: no reminders, no take-down');
  assert.equal(s.chosen_plan, 'hosting');
  // Yearly stays yearly.
  keptSite(env, 'site-y', { period: 'year' });
  fake = stripeFake();
  out = await switching(env, fake, { site: 'site-y', plan: 'managed' });
  assert.equal(out.status, 200);
  assert.equal(fake.calls.find(c => c.m === 'POST').body.get('items[0][price]'), 'price_managed_year');
  // No yearly price for Kiln Cloud here: refused before Stripe is asked.
  keptSite(env, 'site-z', { plan: 'managed', period: 'year', moveState: null });
  fake = stripeFake({ price: 'price_managed_year' });
  out = await switching(env, fake, { site: 'site-z', plan: 'cloud' });
  assert.deepEqual([out.status, out.body.code], [409, 'no_price']);
  assert.deepEqual(fake.calls, []);
  // Refusals, each before Stripe.
  addSite(env, { id: 'site-g', plan: 'managed', status: 'active', repo: 'ada/gh', origin: 'https://gh.example', stripe_subscription_id: 'sub_g' });
  keptSite(env, 'site-p', { plan: 'managed', host: 'plain', moveState: null });
  keptSite(env, 'site-f', { plan: 'managed', moveState: null });
  env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = NULL WHERE id = 'site-f'");
  addAccount(env, { id: 'acct-2' });
  keptSite(env, 'site-o', { account: 'acct-2' });
  for (const [body, status, code] of [[{ site: 'site-p', plan: 'cloud' }, 409, 'github_host'], [{ site: 'site-y', plan: 'nope' }, 400, 'bad_plan'],
    [{ site: 'site-f', plan: 'cloud' }, 409, 'not_subscribed'], [{ site: 'site-o', plan: 'managed' }, 404, 'not_found'], [{ site: 'site-g', plan: 'managed' }, 409, 'same']]) {
    fake = stripeFake();
    out = await switching(env, fake, body);
    assert.deepEqual([out.status, out.body.code, out.body.error], [status, code, PLAN_SAID[code]], JSON.stringify(body));
    assert.deepEqual(fake.calls, [], JSON.stringify(body));
  }
  // $14.99 back to $4.99 for a kept site with a GitHub host: Stripe is asked; the notice marks the move waiting.
  keptSite(env, 'site-b', { plan: 'managed', moveState: null });
  fake = stripeFake({ price: 'price_managed' });
  out = await switching(env, fake, { site: 'site-b', plan: 'cloud' });
  assert.equal(out.status, 200);
  assert.equal(fake.calls.find(c => c.m === 'POST').body.get('items[0][price]'), 'price_cloud');
  assert.equal(fake.calls.find(c => c.m === 'POST').body.get('proration_behavior'), 'create_prorations', 'review M4: down is a credit on the next invoice');
  assert.equal(fake.calls.find(c => c.m === 'POST').body.get('payment_behavior'), null);
  // Stripe refusing, and Stripe not answering: nothing changed.
  keptSite(env, 'site-r', { waitingAt: T0 });
  const before = rows(env, ['site-r']);
  out = await switching(env, stripeFake({ post: () => jsonRes({ error: { message: 'no' } }, 400) }), { site: 'site-r', plan: 'managed' });
  assert.deepEqual([out.status, out.body.code], [502, 'refused']);
  out = await switching(env, stripeFake({ down: true }), { site: 'site-r', plan: 'managed' });
  assert.deepEqual([out.status, out.body.code], [503, 'billing_try_again']);
  assert.deepEqual(rows(env, ['site-r']), before);
  assert.deepEqual(await hushed(() => withFetch(stripeFake({ status: 'canceled' }).handler, () => stripeChangePrice(env, 'sub_x', 'price_managed', 'managed'))), { ok: false, state: 'not_running' });
  assert.deepEqual(await hushed(() => withFetch(stripeFake({ price: 'price_managed' }).handler, () => stripeChangePrice(env, 'sub_x', 'price_managed', 'managed'))), { ok: true, state: 'same' });
});

test('the price switch puts a parked site back on Kiln\'s hosting: out of parked, and a publish that cannot go now is left to the sweep', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-1', { waitingAt: T0 - 22 * DAY, state: PARKED });
  env.kiln_cloud.exec("UPDATE sites SET move_parked_at = ? WHERE id = 'site-1'", T0 - DAY);
  const out = await switching(env, stripeFake(), { site: 'site-1', plan: 'managed' }, { installationToken: async () => null });
  assert.equal(out.status, 200);
  const h = env.kiln_cloud.row("SELECT * FROM hosting WHERE site_id = 'site-1'");
  assert.equal(h.state, 'failed', 'out of parked: the five-minute sweep publishes a failed row again');
  const s = env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  assert.deepEqual([s.move_state, s.move_waiting_at, s.move_tried_at, s.move_parked_at, s.chosen_plan], [null, T0 - 22 * DAY, T0, null, 'hosting'], 'how long it waited stays on the row, for a later wait');
  // The job does not take it down again.
  assert.deepEqual((await job(env, T0 + DAY)).out, NONE);
});

test('the price switch\'s path: off, and "test" for somebody else, answer as a path the service does not have', { skip: d1Skip }, async () => {
  const ask = async (env, path) => {
    const res = await hushed(() => withFetch(stripeFake().handler, () => worker.fetch(new Request(`https://worker.example${path}`, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json', Origin: 'https://app.example' }, body: JSON.stringify({ site: 'site-1', plan: 'managed', at: Date.now() }) }), env)));
    return { status: res.status, text: await res.text() };
  };
  for (const mode of ['off', 'test']) {
    const env = world(mode);
    keptSite(env, 'site-1', { waitingAt: T0 });
    const before = rows(env, ['site-1']);
    assert.deepEqual(await ask(env, '/cloud/sites/plan'), await ask(env, '/cloud/sites/no-such-path'), mode);
    assert.deepEqual(rows(env, ['site-1']), before, mode);
  }
  const env = world('on');
  keptSite(env, 'site-1', { waitingAt: T0 });
  const res = await ask(env, '/cloud/sites/plan');
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.text).plan, 'managed');
});

// ─── The admin's count ─────────────────────────────────────────────────────────────────────────────────────────────

test('moved, then cancelled within 35 days: counted from the move, left-off accounts not counted', { skip: d1Skip }, async () => {
  const env = world('on');
  const moved = (site, account, doneAt) => env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, started_at, updated_at, done_at) VALUES (?, ?, 'done', 1, 1, ?)", site, account, doneAt);
  const act = (site, kind, at) => env.kiln_cloud.exec('INSERT INTO activity (at, site_id, kind, "by") VALUES (?, ?, ?, \'stripe\')', at, site, kind);
  moved('m1', 'a1', T0); act('m1', 'subscription_ending', T0 + 10 * DAY);
  moved('m2', 'a1', T0); act('m2', 'subscription_ending', T0 + 36 * DAY);
  moved('m3', 'a2', T0); act('m3', 'subscription_ended', T0 + 35 * DAY);
  moved('m4', 'a3', T0);
  moved('m5', 'mine', T0); act('m5', 'subscription_ending', T0 + DAY);
  act('m4', 'subscription_ending', T0 - DAY);   // before the move: not counted
  env.kiln_cloud.exec("INSERT INTO own_moves (site_id, account_id, step, started_at, updated_at) VALUES ('m6', 'a3', 'host', 1, 1)");
  assert.deepEqual(await movedThenCancelled(env, { leftOff: new Set(['mine']) }), { label: 'Moved, then cancelled within 35 days', moved: 4, cancelled: 2 });
  assert.equal(await movedThenCancelled({ kiln_cloud: { prepare() { throw new Error('no such table: own_moves'); } } }), null);
});

// ─── The review fixes (S3b review H1, H2, M1-M4; S3a review L7-L9) ────────────────────────────────────────────────

test('review H1: the day-14 notice goes whatever the notes say (all off; on but paused, with their tables unreadable), once per wait', { skip: d1Skip }, async () => {
  for (const [label, extra, after] of [['notes off', { AUTO_NOTES: 'off' }, null],
    ['notes paused, their tables unreadable', { AUTO_NOTES: 'on', CUSTOMER_CARD: 'on' }, (env) => {
      env.kiln_cloud.exec('INSERT INTO auto_notes_paused (id, at) VALUES (1, 1)');
      const real = env.kiln_cloud.prepare;
      env.kiln_cloud.prepare = (sql) => { if (/auto_notes|customer_log|customer_card/.test(sql)) throw new Error('read the notes'); return real(sql); };
    }]]) {
    const env = world('on', extra);
    keptSite(env, 'site-1', { waitingAt: T0 });
    if (after) after(env);
    assert.deepEqual((await job(env, T0 + 14 * DAY)).out, { ...NONE, told: 1 }, label);
    assert.equal(toCustomer(env).length, 1, label);
    assert.deepEqual((await job(env, T0 + 15 * DAY)).out, NONE, label);
    assert.equal(toCustomer(env).length, 1, label);
    assert.equal((await job(env, T0 + WAIT_MS)).out.parked, 1, label);
  }
});

test('review H1: no address on record, so no notice: the operator is told once for that wait and the address never comes down by itself; a notice that goes late names, and waits for, the day 7 days after it', { skip: d1Skip }, async () => {
  const env = world('on');
  env.kiln_cloud.exec("UPDATE accounts SET email = NULL WHERE id = 'acct-1'");
  keptSite(env, 'site-1', { waitingAt: T0 });
  for (const at of [T0 + 14 * DAY, T0 + 14 * DAY + 300e3, T0 + WAIT_MS, T0 + 40 * DAY]) {
    const r = await job(env, at);
    assert.deepEqual(r.out, NONE, String((at - T0) / DAY));
    assert.deepEqual(r.calls, []);
  }
  assert.deepEqual(toCustomer(env), []);
  assert.equal(toOwner(env).length, 1, 'told once for this wait');
  assert.ok(JSON.stringify(toOwner(env)[0]).includes('Site: site-1'));
  assert.equal(env.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, 'live');
  assert.equal(env.kiln_cloud.row("SELECT move_notice_at FROM sites WHERE id = 'site-1'").move_notice_at, null);
  // The address is given on day 40: the notice goes on the next run and names day 47; nothing comes down before it.
  env.kiln_cloud.exec("UPDATE accounts SET email = 'ada@example.com' WHERE id = 'acct-1'");
  const told = T0 + 40 * DAY + 300e3;
  assert.deepEqual((await job(env, told)).out, { ...NONE, told: 1 });
  assert.equal(toCustomer(env)[0].subject, `Oak Bakery's temporary address stops on ${dayWords(told + NOTICE_LEAD_MS)}`);
  assert.deepEqual((await job(env, told + NOTICE_LEAD_MS - 1)).out, NONE);
  assert.equal((await job(env, told + NOTICE_LEAD_MS)).out.parked, 1);
  assert.equal(toOwner(env).length, 1);
});

let seq = 0;
/** Stripe's notice, signed as Stripe signs it, through the real webhook route. */
const stripeNotice = (env, type, object) => {
  const t = Math.floor(Date.now() / 1000) + (++seq);
  const body = JSON.stringify({ id: `evt_s3b_${seq}`, object: 'event', type, created: t, data: { object } });
  const header = `t=${t},v1=${createHmac('sha256', 'whsec').update(`${t}.${body}`).digest('hex')}`;
  return hushed(() => withFetch(async () => jsonRes({}), () => worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), env)));
};
const subAt = (site, price, { id = `sub_${site}`, status = 'active' } = {}) => {
  const now = Math.floor(Date.now() / 1000);
  return { id, object: 'subscription', status, customer: 'cus_1', metadata: { site_id: site }, created: now, current_period_end: now + 30 * 86400, items: { data: [{ id: 'si_1', price: { id: price }, current_period_end: now + 30 * 86400 }] } };
};

test('review H2: the plan becomes hosting by Stripe\'s notice (a price changed in Stripe; subscribing again after it ended): the wait ends and a parked address goes back up by the sweep; off, and sites not waiting, untouched', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-1', { waitingAt: T0 - 22 * DAY, noticeAt: T0 - 8 * DAY, state: PARKED });
  env.kiln_cloud.exec("UPDATE sites SET move_parked_at = ? WHERE id = 'site-1'", T0 - DAY);
  keptSite(env, 'site-k', { plan: 'managed', moveState: null, chosen: null, host: null });
  assert.equal((await stripeNotice(env, 'customer.subscription.updated', subAt('site-1', 'price_managed'))).status, 200);
  const s = env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  assert.deepEqual([s.plan, s.move_state, s.chosen_plan, s.move_waiting_at, s.move_parked_at, s.move_notice_at], ['managed', null, 'hosting', T0 - 22 * DAY, null, T0 - 8 * DAY]);
  const h = env.kiln_cloud.row("SELECT * FROM hosting WHERE site_id = 'site-1'");
  assert.deepEqual([h.state, h.reason], ['failed', null], 'the five-minute sweep publishes a failed row again');
  assert.deepEqual((await job(env, T0)).out, NONE);
  await stripeNotice(env, 'customer.subscription.updated', subAt('site-k', 'price_managed'));
  assert.deepEqual([env.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-k'").state, { ...env.kiln_cloud.row("SELECT move_state, chosen_plan FROM sites WHERE id = 'site-k'") }], ['live', { move_state: null, chosen_plan: null }]);
  // Subscribing again at the hosting price after the subscription ended, with the address parked.
  keptSite(env, 'site-2', { waitingAt: T0 - 40 * DAY, noticeAt: T0 - 26 * DAY, state: PARKED, status: 'canceled' });
  env.kiln_cloud.exec("UPDATE sites SET access_until = 1 WHERE id = 'site-2'");
  assert.equal((await stripeNotice(env, 'customer.subscription.created', subAt('site-2', 'price_managed', { id: 'sub_again' }))).status, 200);
  assert.deepEqual({ ...env.kiln_cloud.row("SELECT plan, move_state, chosen_plan FROM sites WHERE id = 'site-2'") }, { plan: 'managed', move_state: null, chosen_plan: 'hosting' });
  assert.equal(env.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-2'").state, 'failed');
  // Off: nothing read or written by it.
  const off = world('off');
  keptSite(off, 'site-1', { waitingAt: T0 - 22 * DAY, state: PARKED });
  await stripeNotice(off, 'customer.subscription.updated', subAt('site-1', 'price_managed'));
  assert.equal(off.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, PARKED);
  assert.equal(off.kiln_cloud.row("SELECT move_state FROM sites WHERE id = 'site-1'").move_state, 'waiting');
});

const brokenDomains = (env, message = 'D1_ERROR: overloaded') => {
  const real = env.kiln_cloud.prepare;
  env.kiln_cloud.prepare = (sql) => { if (/FROM domains WHERE site_id = \? AND state IN/.test(sql)) throw new Error(message); return real(sql); };
  return () => { env.kiln_cloud.prepare = real; };
};

test('review M2-M4: no hosting price after the move; not Kiln Cloud while a domain is live on Kiln (switch and payment page), a database error is "try again"; up is charged now, a declined card changes nothing; a trial is not charged now', { skip: d1Skip }, async () => {
  const env = world('on');
  // M2: moved. It can come back to our hosting (cloud-change-plan.test.js), and never without our app on its repository.
  keptSite(env, 'site-m', { moveState: 'done', state: 'moved', kept: 0 });
  let fake = stripeFake();
  let out = await switching(env, fake, { site: 'site-m', plan: 'managed' }, { installationToken: async () => null });
  assert.deepEqual([out.status, out.body.code], [409, 'no_access']);
  assert.deepEqual(fake.calls, []);
  // M3: a live domain on Kiln. The switch, then the payment page.
  keptSite(env, 'site-c', { plan: 'managed', moveState: null });
  env.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-c', 'oak.example', 'live', 1, 1)");
  fake = stripeFake({ price: 'price_managed' });
  out = await switching(env, fake, { site: 'site-c', plan: 'cloud' });
  assert.deepEqual([out.status, out.body.code, out.body.error, out.body.domain], [409, 'has_domain', domainOnKiln('oak.example', 'netlify'), 'oak.example']);
  assert.deepEqual(fake.calls, []);
  let fix = brokenDomains(env);
  out = await switching(env, stripeFake({ price: 'price_managed' }), { site: 'site-c', plan: 'cloud' });
  assert.deepEqual([out.status, out.body.code, out.body.error], [503, 'check_try_again', PLAN_SAID.check_try_again]);
  fix();
  keptSite(env, 'site-q', { plan: 'managed', moveState: null, status: 'trialing' });
  env.kiln_cloud.exec("UPDATE sites SET stripe_subscription_id = NULL WHERE id = 'site-q'");
  env.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-q', 'q.example', 'live', 1, 1)");
  const checkout = async () => {
    const calls = [];
    const res = await hushed(() => withFetch((url) => { calls.push(String(url)); return jsonRes({ id: 'cs_1', url: 'https://checkout.stripe.com/c/1' }); }, () => worker.fetch(new Request('https://worker.example/cloud/checkout?site=site-q&plan=cloud', { method: 'POST', headers: { Authorization: 'Bearer tok', Origin: 'https://app.example' } }), env)));
    return { status: res.status, body: JSON.parse(await res.text()), stripe: calls.filter(u => u.includes('stripe.com')) };
  };
  let co = await checkout();
  assert.deepEqual([co.status, co.body.code, co.body.error, co.stripe], [409, 'has_domain', domainOnKiln('q.example', 'netlify'), []]);
  // One that is still being connected would go live after the payment and keep our hosting on a plan without it.
  env.kiln_cloud.exec("UPDATE domains SET state = 'waiting' WHERE site_id = 'site-q'");
  co = await checkout();
  assert.deepEqual([co.status, co.body.code, co.body.error, co.stripe], [409, 'domain_waiting', domainWaiting('q.example'), []]);
  env.kiln_cloud.exec("UPDATE domains SET state = 'live' WHERE site_id = 'site-q'");
  fix = brokenDomains(env);
  co = await checkout();
  assert.deepEqual([co.status, co.body.code, co.body.error, co.stripe], [503, 'check_try_again', MOVE_SAID.check_try_again, []]);
  fix();
  // M4: a trial is not charged now; a declined card answers 402 and nothing changes.
  keptSite(env, 'site-t', { waitingAt: T0, status: 'trialing' });
  fake = stripeFake({ status: 'trialing' });
  out = await switching(env, fake, { site: 'site-t', plan: 'managed' });
  assert.equal(out.status, 200);
  assert.equal(fake.calls.find(c => c.m === 'POST').body.get('proration_behavior'), 'create_prorations');
  assert.equal(fake.calls.find(c => c.m === 'POST').body.get('payment_behavior'), null);
  keptSite(env, 'site-d2', { waitingAt: T0 });
  const before = rows(env, ['site-d2']);
  for (const declined of [() => jsonRes({ error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } }, 402), () => jsonRes({ error: { type: 'card_error', message: 'needs confirming' } }, 400)]) {
    out = await switching(env, stripeFake({ post: declined }), { site: 'site-d2', plan: 'managed' });
    assert.deepEqual([out.status, out.body.code, out.body.error], [402, 'charge_failed', PLAN_SAID.charge_failed]);
  }
  assert.deepEqual(rows(env, ['site-d2']), before, 'nothing changed');
  // Moving down asks no charge, so the same answer from Stripe is a refusal, not a declined card.
  assert.deepEqual(await hushed(() => withFetch(stripeFake({ price: 'price_managed', post: () => jsonRes({ error: { type: 'card_error' } }, 402) }).handler, () => stripeChangePrice(env, 'sub_x', 'price_cloud', 'cloud'))), { ok: false, state: 'change_refused' });
});

test('S3a review L8 (the shared check): only a missing table reads as no domain; any other database error throws', async () => {
  const env = (message) => ({ kiln_cloud: { prepare() { throw new Error(message); } } });
  assert.equal(await liveDomainOnKiln(env('D1_ERROR: no such table: domains'), 'site-1'), null);
  await assert.rejects(liveDomainOnKiln(env('D1_ERROR: overloaded'), 'site-1'), (e) => e.code === 'check_try_again');
});

test('S3a review L7: a site that has moved cannot set up a domain on Kiln; its domain belongs with its own host', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-d', { moveState: 'done', state: 'moved' });
  const calls = [];
  const res = await hushed(() => withFetch((url) => { calls.push(String(url)); return cfOk(); }, () => worker.fetch(new Request('https://worker.example/cloud/sites/domain', { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json', Origin: 'https://app.example' }, body: JSON.stringify({ site: 'site-d', action: 'setup', name: 'oakbakery.com' }) }), env)));
  assert.equal(res.status, 409);
  const body = JSON.parse(await res.text());
  assert.deepEqual([body.code, body.error], ['site_moved', domainSentence('site_moved')]);
  assert.deepEqual(calls.filter(u => u.includes('cloudflare')), []);
  assert.equal(env.kiln_cloud.row("SELECT COUNT(*) AS n FROM domains").n, 0);
});

test('S3a review L9: every charge of the period paid now is checked: a yearly charge refunded behind a later proration is not paid; a refund in an earlier period is not this one\'s', async () => {
  const P = 1780000000;   // the yearly period's start, in Stripe's seconds
  const ask = async ({ invoices, charges = {}, disputes = {} }) => {
    const asked = [];
    const out = await withFetch((url) => {
      const u = new URL(String(url));
      if (u.pathname === '/v1/subscriptions/sub_y') return jsonRes({ id: 'sub_y', status: 'active', cancel_at_period_end: false, cancel_at: null, items: { data: [{ id: 'si_1', current_period_start: P }] }, latest_invoice: { id: 'in_prorate', status: 'paid', amount_paid: 10001, created: P + 100 * 86400 } });
      if (u.pathname === '/v1/invoices') return jsonRes({ data: invoices, has_more: false });
      if (u.pathname === '/v1/invoice_payments') {
        const inv = u.searchParams.get('invoice');
        asked.push(inv);
        const ch = { id: `ch_${inv}`, amount: 1000, amount_refunded: 0, refunded: false, disputed: false, ...(charges[inv] || {}) };
        return jsonRes({ data: [{ status: 'paid', payment: { type: 'payment_intent', payment_intent: { id: `pi_${inv}`, latest_charge: ch } } }] });
      }
      if (u.pathname === '/v1/disputes') return jsonRes({ data: disputes[u.searchParams.get('charge')] || [] });
      return jsonRes({ error: { message: 'no' } }, 404);
    }, () => stripeMovePaid({ STRIPE_SECRET_KEY: 'sk_test_key' }, 'sub_y'));
    return { out, asked };
  };
  const year = { id: 'in_year', amount_paid: 14999, created: P + 2 };
  const prorate = { id: 'in_prorate', amount_paid: 10001, created: P + 100 * 86400 };
  const old = { id: 'in_old', amount_paid: 14999, created: P - 365 * 86400 };
  let r = await ask({ invoices: [prorate, year, old], charges: { in_year: { refunded: true, amount_refunded: 14999 } } });
  assert.deepEqual(r.out, { state: 'not_paid', why: 'refund' }, 'the yearly charge refunded, a later proration paid');
  r = await ask({ invoices: [prorate, year, old], charges: { in_year: { disputed: true } }, disputes: { ch_in_year: [{ id: 'dp_1', status: 'lost' }] } });
  assert.deepEqual(r.out, { state: 'not_paid', why: 'dispute' });
  r = await ask({ invoices: [prorate, year, old], charges: { in_old: { refunded: true, amount_refunded: 14999 } } });
  assert.deepEqual(r.out, { state: 'paid' }, 'last year\'s refund is not this period\'s');
  assert.deepEqual(r.asked, ['in_prorate', 'in_year']);
});

test('Proof A through the real overview route: AUTO_NOTES "mine", OWN_HOST_MOVE "test", a day-3 waiting site of a "mine" account is on the Ask list as move_step_left; a waiting site on the hosting price is not (review M1); AUTO_NOTES off lists none', { skip: d1Skip }, async () => {
  const now = Date.now();
  const quiet = (fn) => hushed(() => withFetch(async () => undefined, fn));
  const make = async (notes) => {
    const kv = fakeKV();
    const env = cloudEnv(kv, { CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', CUSTOMER_CARD: 'on', AUTO_NOTES: notes, ACTIVITY_RECORD: 'on', OWN_HOST_MOVE: 'test', ...HOSTING, STRIPE_PRICE_MANAGED: 'price_managed',
      NOTIFY: { send: async () => {} }, NOTIFY_TO: OWNER_TO, CUSTOMER_MAIL_FROM: 'hello@kiln.example', OPERATOR_NAME: 'Erik Wilder', OPERATOR_TIMEZONE: 'UTC', HOSTING_SERVICE_URL: 'https://kiln.example', CLOUD_DASHBOARD: 'https://app.example' });
    env.kiln_cloud.exec('DELETE FROM accounts');
    addAccount(env, { id: 'acct-op', github_login: 'operator', github_id: 4242, email: 'op@example.com', created_at: now - 400 * DAY });
    kv.map.set('csess:op-token', JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
    if (notes !== 'off') await quiet(() => runAutoNotes(env, { now: now - 60 * DAY, people: () => autoNotesPeople(env, { now: now - 60 * DAY }), invited: async () => false }));
    addAccount(env, { id: 'acct-1', github_login: 'ada', email: 'ada@example.com', name: 'Ada Example', created_at: now - 30 * DAY });
    env.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list) VALUES ('acct-1', 'mine')");
    keptSite(env, 'site-1', { waitingAt: now - 3 * DAY - 3600e3 });
    keptSite(env, 'site-2', { waitingAt: now - 3 * DAY - 3600e3, plan: 'managed' });
    return env;
  };
  const ready = async (env) => {
    const res = await quiet(() => worker.fetch(new Request('https://worker.example/admin/cloud/overview', { headers: { Authorization: 'Bearer op-token' } }), env));
    assert.equal(res.status, 200);
    return (JSON.parse(await res.text()).needs_you || []).filter(n => n.kind === 'note_ready').map(n => [n.note, n.account_id, n.site_id]);
  };
  assert.deepEqual(await ready(await make('mine')), [['move_step_left', 'acct-1', 'site-1']]);
  assert.deepEqual(await ready(await make('off')), []);
});

test('the day a move\'s email and drafts name is the operator\'s day', { skip: d1Skip }, async () => {
  // Day 21 is 3 in the afternoon of December 27 in London, and already December 28 on Kiritimati.
  const env = world('on', { OPERATOR_TIMEZONE: 'Pacific/Kiritimati' });
  keptSite(env, 'site-1');
  await job(env, T0);
  await job(env, T0 + 14 * DAY);
  assert.equal(toCustomer(env)[0].subject, "Oak Bakery's temporary address stops on Monday, December 28");
  const evening = Date.UTC(2026, 11, 7, 1, 30);   // the evening of December 6 in Atlanta
  const waits = { own_host: 'netlify', move_state: 'waiting', move_waiting_at: evening };
  assert.equal(moveNoteFacts(waits, null, 'America/New_York').stops_day, 'Sunday, December 27');
  const done = { step: 'done', repo: 'ada/oak-bakery', host_origin: 'https://oak-bakery.netlify.app', done_at: evening };
  assert.equal(moveNoteFacts({ ...waits, move_state: 'done' }, done, 'America/New_York').until_day, 'Sunday, December 13');
  assert.equal((await notePerson(env, 'acct-1')).sites.find(s => s.id === 'site-1').own_move.stops_day, 'Monday, December 28');
});
