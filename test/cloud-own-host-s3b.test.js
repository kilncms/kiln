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
 * Over a SQLite-backed D1 stand-in and recorded fetches. Nothing is sent anywhere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { unfinishedMoves, switchPlan, movedThenCancelled, waitingWindows, WAIT_MS, PLAN_SAID, PARKED_REASON, OVERLAP_MS } from '../worker/own-moved.js';
import { publishSite, siteForHostingAddress, sweepHosting, PARKED, MOVED_OVERLAP_MS } from '../worker/hosted.js';
import { siteHasAccess } from '../worker/cloud.js';
import { notesDue, noteSettings, notesWaiting, sendAsked, MOVE_NOTES, ASK_BY_DEFAULT, AUTO_KEYS, FOOTER } from '../worker/auto-notes.js';
import { draftFor, notePerson, moveNoteFacts } from '../worker/operator-write.js';
import { siteCopiedMail, trialEndingMail, POSTAL } from '../worker/mail.js';
import { ownHostMailFacts, MOVE_WAIT_DAYS, MOVE_OVERLAP_DAYS } from '../worker/own-host.js';
import { stripeChangePrice } from '../worker/billing.js';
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

function world(mode = 'on', extra = {}) {
  const env = cloudEnv(fakeKV(), { OWN_HOST_MOVE: mode, ...HOSTING, STRIPE_PRICE_MANAGED: 'price_managed', ACTIVITY_RECORD: 'on', ...extra });
  return env;
}
/** A site we keep, paid at the Kiln Cloud price, its move waiting (or as `over` says), on Kiln's hosting. */
function keptSite(env, id, { account = 'acct-1', plan = 'cloud', status = 'active', moveState = 'waiting', waitingAt = null, host = 'netlify', state = 'live', period = 'month', kept = 1, chosen = 'cloud' } = {}) {
  addSite(env, { id, account_id: account, repo: `kiln-sites/${id}`, origin: `https://${id}.kiln-sites.workers.dev`, plan, status, stripe_subscription_id: `sub_${id}`, kept, billing_period: period, name: id === 'site-1' ? 'Oak Bakery' : id, created_at: T0 - 30 * DAY });
  env.kiln_cloud.exec('UPDATE sites SET own_host = ?, chosen_plan = ?, move_state = ?, move_waiting_at = ? WHERE id = ?', host, chosen, moveState, waitingAt, id);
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

test('the unfinished move: the clock starts at first sight, day 21 the temporary address comes down with its files kept, a rerun changes nothing, sites not in a move see nothing', { skip: d1Skip }, async () => {
  const env = world('on');
  keptSite(env, 'site-1');
  const ids = others(env);
  const before = rows(env, ids);
  let r = await job(env, T0);
  assert.deepEqual(r.out, { started: 1, parked: 0, failed: 0 });
  assert.deepEqual(r.calls, []);
  assert.equal(env.kiln_cloud.row("SELECT move_waiting_at FROM sites WHERE id = 'site-1'").move_waiting_at, T0);
  r = await job(env, T0 + 5 * 60e3);
  assert.deepEqual(r.out, { started: 0, parked: 0, failed: 0 }, 'a rerun starts no second clock');
  assert.deepEqual(waitingWindows(T0), { remind: [T0 + 3 * DAY, T0 + 10 * DAY], notice: T0 + 14 * DAY, downAt: T0 + 21 * DAY });
  r = await job(env, T0 + WAIT_MS - 1);
  assert.deepEqual(r.out, { started: 0, parked: 0, failed: 0 });
  assert.deepEqual(r.calls, []);
  r = await job(env, T0 + WAIT_MS);
  assert.deepEqual(r.out, { started: 0, parked: 1, failed: 0 });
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
  assert.deepEqual(r.out, { started: 0, parked: 0, failed: 0 });
  assert.deepEqual(r.calls, [], 'a rerun changes nothing');
  assert.deepEqual(rows(env, ids), before, 'sites not in a move: every column as before');
});

test('the unfinished move: off and "test" for somebody else read nothing; a live domain holds; Cloudflare failing is tried again; no access is the sweep\'s', { skip: d1Skip }, async () => {
  for (const mode of ['off', 'test']) {
    const env = world(mode);
    keptSite(env, 'site-1', { waitingAt: T0 - 30 * DAY });
    const before = rows(env, ['site-1']);
    const r = await job(env, T0);
    assert.deepEqual(r.out, { started: 0, parked: 0, failed: 0 }, mode);
    assert.deepEqual(r.calls, [], mode);
    assert.deepEqual(rows(env, ['site-1']), before, mode);
  }
  // "test" for a test account (the card says mine): as on.
  const t = world('test');
  keptSite(t, 'site-1', { waitingAt: T0 - 30 * DAY });
  t.kiln_cloud.exec("INSERT INTO customer_card (account_id, off_list) VALUES ('acct-1', 'mine')");
  assert.equal((await job(t, T0)).out.parked, 1);
  // A live domain on Kiln: held (it would come down with the address).
  const d = world('on');
  keptSite(d, 'site-1', { waitingAt: T0 - 30 * DAY });
  d.kiln_cloud.exec("INSERT INTO domains (site_id, name, state, created_at, updated_at) VALUES ('site-1', 'oak.example', 'live', 1, 1)");
  assert.deepEqual((await job(d, T0)).out, { started: 0, parked: 0, failed: 0 });
  assert.equal(d.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, 'live');
  // Cloudflare refusing: nothing marked, tried again next run.
  const f = world('on');
  keptSite(f, 'site-1', { waitingAt: T0 - 30 * DAY });
  keptSite(f, 'site-2', { waitingAt: T0 - 29 * DAY });
  const r = await job(f, T0, (url) => (String(url).includes('site-1') ? jsonRes({ success: false, errors: [{ code: 10000, message: 'no' }] }, 500) : cfOk()));
  assert.deepEqual(r.out, { started: 0, parked: 1, failed: 1 }, 'one failure never stops the others');
  assert.equal(f.kiln_cloud.row("SELECT state FROM hosting WHERE site_id = 'site-1'").state, 'live');
  assert.equal((await job(f, T0 + 300e3)).out.parked, 1);
  // A cancelled site whose paid time is over is not parked here (the sweep's usual take-down applies).
  const c = world('on');
  keptSite(c, 'site-1', { waitingAt: T0 - 30 * DAY, status: 'canceled' });
  c.kiln_cloud.exec("UPDATE sites SET access_until = 1 WHERE id = 'site-1'");
  assert.deepEqual((await job(c, T0)).out, { started: 0, parked: 0, failed: 0 });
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

const entryOf = (move, site = {}) => ({ p: { id: 'acct-1', since: T0 - 60 * DAY, sites: [{ id: 'site-1', status: 'active', added: T0 - 60 * DAY, set_up: 'ready to edit', last_publish: T0 - 50 * DAY, ...site, ...(move ? { move } : {}) }] }, at: {} });
const keysAt = (entry, now) => notesDue(entry, { now }).map(n => n.key).filter(k => MOVE_NOTES.includes(k));

test('the notes: day 3 and day 10 reminders, the day-14 notice, none once the address came down or the plan is ending; the move done; a site not in a move has none', () => {
  const w = T0;
  const mv = { state: 'waiting', waiting_at: w, parked_at: null, done_at: null };
  assert.deepEqual(keysAt(entryOf(mv), w + 3 * DAY - 1), []);
  assert.deepEqual(keysAt(entryOf(mv), w + 3 * DAY), ['move_step_left']);
  assert.deepEqual(keysAt(entryOf(mv), w + 10 * DAY), ['move_step_left_again']);
  assert.deepEqual(keysAt(entryOf(mv), w + 14 * DAY), ['move_stops']);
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
  const move = moveNoteFacts({ own_host: 'netlify', move_state: 'waiting', move_waiting_at: Date.UTC(2026, 11, 6) }, { step: 'host', repo: 'erik/oak-bakery', copy_commit: 'c1' });
  assert.equal(move.step, 'connecting Netlify to the repository erik/oak-bakery');
  assert.equal(move.stops_day, 'Sunday, December 27');
  const left = draftFor('move_step_left', { ...facts, move });
  assert.equal(left.subject, 'One step left to publish Oak Bakery from Netlify');
  assert.equal(left.text, 'Hi Ada!\n\nThank you for subscribing to Kiln Cloud for Oak Bakery. Your site is still up at its temporary address, and there is one step left before Netlify publishes it from your GitHub: connecting Netlify to the repository erik/oak-bakery.\n\nThe steps on your Kiln account page will guide you through it:\nhttps://app.kilncms.com\n\nIf anything is unclear, please reply to this email and let me know how I can help.\n\nThank you for being a Kiln customer!\n\nErik Wilder\nKiln');
  const stops = draftFor('move_stops', { ...facts, move });
  assert.equal(stops.subject, "Oak Bakery's temporary address stops on Sunday, December 27");
  assert.match(stops.text, /That address will stop showing the site on Sunday, December 27\.\n\nNothing is deleted\. Your site's files stay in your GitHub repository erik\/oak-bakery, and you can finish connecting your host on your Kiln account page at any time:\nhttps:\/\/app\.kilncms\.com\n\nIf you would like us to host the site instead, you can switch to Kiln Cloud \+ hosting there, and we will keep it up\./);
  const early = moveNoteFacts({ own_host: 'netlify', move_state: 'waiting', move_waiting_at: Date.UTC(2026, 11, 6) }, null);
  assert.equal(early.step, "connecting your GitHub account, so we can move the site's files into it");
  assert.match(draftFor('move_stops', { ...facts, move: early }).text, /Your site's files stay with us,/);
  const moved = moveNoteFacts({ own_host: 'netlify', move_state: 'done', move_waiting_at: 1 }, { step: 'done', repo: 'erik/oak-bakery', host_origin: 'https://oak-bakery.netlify.app', done_at: Date.UTC(2026, 11, 9) });
  const done = draftFor('move_done', { ...facts, move: moved });
  assert.equal(done.subject, 'Oak Bakery is now published by Netlify');
  assert.match(done.text, /^Hi Ada!\n\nYour site has moved\. Oak Bakery's files are now in your GitHub repository erik\/oak-bakery, and Netlify publishes the site at oak-bakery\.netlify\.app\. Each edit you save in Kiln goes to that repository, and Netlify usually has it on the web within a minute\.\n\nThe temporary address will keep showing the copy until Wednesday, December 16, and after that it sends visitors to your new address for 30 days\.\n\nFrom now on, please sign in to the editor with your GitHub account\./);
  for (const kind of ['move_step_left', 'move_stops', 'move_done']) assert.match(`${draftFor(kind, facts).subject}\n${draftFor(kind, facts).text}`, /\[[^\]]+\]/, kind);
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
  assert.match(today.text, /Kiln copied 9 pages from oakbakery\.wixsite\.com\/home/);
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
    calls.push({ m: init.method || 'GET', path: u.pathname, body: init.body ? new URLSearchParams(String(init.body)) : null });
    if (u.hostname !== 'api.stripe.com') return cfOk();
    if (down) throw new Error('unreachable');
    if ((init.method || 'GET') === 'GET') return jsonRes({ id: u.pathname.split('/').pop(), status, items: { data: [{ id: 'si_1', price: { id: price } }] } });
    return post ? post() : jsonRes({ id: 'sub', status });
  };
  return { calls, handler };
}
const switching = (env, fake, body, extra = {}) => hushed(() => withFetch(fake.handler, () => switchPlan(env, { accountId: 'acct-1', siteId: body.site, plan: body.plan, now: T0, ...extra })));

test('the price switch: the item gets the other price by the same period at Stripe; the notice writes the plan; refusals and Stripe refusing change nothing', { skip: d1Skip }, async () => {
  const env = world('on', { STRIPE_PRICE_MANAGED_YEARLY: 'price_managed_year' });
  keptSite(env, 'site-1', { waitingAt: T0 });
  let fake = stripeFake();
  let out = await switching(env, fake, { site: 'site-1', plan: 'managed' });
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { ok: true, plan: 'managed', period: 'month', back_up: false, stripe: 'changed' });
  const post = fake.calls.find(c => c.m === 'POST');
  assert.equal(post.path, '/v1/subscriptions/sub_site-1');
  assert.deepEqual(Object.fromEntries(post.body), { 'items[0][id]': 'si_1', 'items[0][price]': 'price_managed', 'metadata[plan]': 'managed', proration_behavior: 'create_prorations' });
  const s = env.kiln_cloud.row("SELECT * FROM sites WHERE id = 'site-1'");
  assert.equal(s.plan, 'cloud', 'the plan on record waits for Stripe\'s notice');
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
  for (const [body, status, code] of [[{ site: 'site-g', plan: 'cloud' }, 409, 'not_kept'], [{ site: 'site-p', plan: 'cloud' }, 409, 'github_host'], [{ site: 'site-y', plan: 'nope' }, 400, 'bad_plan'],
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
  assert.deepEqual([s.move_state, s.move_waiting_at, s.move_parked_at, s.chosen_plan], [null, null, null, 'hosting']);
  // The job does not take it down again.
  assert.deepEqual((await job(env, T0 + DAY)).out, { started: 0, parked: 0, failed: 0 });
});

test('the price switch\'s path: off, and "test" for somebody else, answer as a path the service does not have', { skip: d1Skip }, async () => {
  const ask = async (env, path) => {
    const res = await hushed(() => withFetch(stripeFake().handler, () => worker.fetch(new Request(`https://worker.example${path}`, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json', Origin: 'https://app.example' }, body: JSON.stringify({ site: 'site-1', plan: 'managed' }) }), env)));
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
