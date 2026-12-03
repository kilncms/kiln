/**
 * "Write to these people today" (worker/needs.js): the lines of the
 * operator's `needs_you`. For each kind, one person who gets the line and
 * one who just misses it, at each edge of its condition; one line a person;
 * the order of the list; and, through the service, hiding a line of each
 * kind and showing it again, with lines hidden under a kind's earlier name
 * staying hidden.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { buildCustomers } from '../worker/cloud.js';
import { NEEDS, NEED_KEY_RE, carriedKey, needsFor } from '../worker/needs.js';
import { DRAFT_KINDS } from '../worker/operator-write.js';
import { addLine, dayIn } from '../worker/customer-card.js';
import { noteActivity } from '../worker/activity.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, d1Skip } from './d1-fake.js';

const DAY = 86400 * 1000;
const HOUR = 3600 * 1000;
const NOW = Date.UTC(2026, 11, 3, 17);   // Thursday, December 3, noon in New York
const ZONE = 'America/New_York';

/** Someone nothing is due for: signed up long ago, seen an hour ago, one site that is open and published to, paid for by nobody. */
const account = (over = {}) => ({ id: 'a1', github_login: null, name: null, google_sub: null, signin_email: null, linked_at: null, created_at: NOW - 60 * DAY, last_seen: NOW - HOUR, email: 'ada@example.com', ...over });
const site = (over = {}) => ({ id: 's1', account_id: 'a1', repo: 'ada/club', origin: 'https://club.example', plan: 'cloud', status: 'active', created_at: NOW - 50 * DAY, kept: 1, last_publish: NOW - DAY, ...over });
/** What the operator's log holds for a1: the newest line of each kind given, and the card. */
const kept = (newest = {}, card = null) => ({ cards: card ? [{ account_id: 'a1', came_for: null, left_reason: null, left_note: null, next_step: null, next_step_on: null, ...card }] : [], newest: Object.entries(newest).map(([kind, at]) => ({ account_id: 'a1', kind, at })), asked: [] });
const view = (accounts, sites, more = {}) => buildCustomers(accounts, sites, { now: NOW, card: kept(), timeZone: ZONE, ...more });
const kinds = (out) => out.needs_you.map(n => n.kind);
const one = (acct = {}, sites = [site()], more = {}) => kinds(view([account(acct)], sites, more));
const paid = (over = {}) => site({ stripe_subscription_id: 'sub_secret_1', ...over });
const onFreeDays = (endsIn, over = {}) => site({ status: 'trialing', created_at: NOW - 7 * DAY + endsIn, ...over });
const ended = (ago, over = {}) => site({ status: 'canceled', created_at: NOW - 7 * DAY - ago, ...over });

test('needs: someone nothing is due for has no line, and the kinds are the fifteen in their order, each with its words and its draft', () => {
  assert.deepEqual(one(), []);
  assert.deepEqual(NEEDS.map(n => [...n]), [
    ['payment_failed', 'Payment failed', 'payment_failed'],
    ['wants_setup', 'Asked to be set up', 'blank'],
    ['wants_days', 'Asked for 7 more days', 'more_days_given'],
    ['follow_up_due', 'Follow-up due', 'blank'],
    ['say_thanks', 'Just subscribed', 'thank_you_paid'],
    ['trial_ending', 'Trial ends soon', 'trial_ending'],   // a line says the day instead (cloud-needs-s6.test.js)
    ['trial_ended', 'Trial ended, not subscribed', 'trial_ended'],
    ['site_taken_off', 'Took their site off Kiln', 'site_taken_off'],
    ['say_hello', 'Say hello', 'say_hello'],
    ['not_set_up', 'Not set up after a day', 'not_set_up'],
    ['stuck_setup', 'Stuck in set-up', 'stuck_setup'],
    ['not_published', 'Nothing published yet', 'not_published'],
    ['trial_quiet', 'Quiet on free days', 'check_in'],
    ['paid_month', 'A month in', 'paid_month'],
    ['paying_quiet', 'Paying, not seen in 30 days', 'check_in'],
  ]);
  for (const [, , draft] of NEEDS) assert.ok(DRAFT_KINDS.includes(draft), `${draft} is a draft the compose dialog has`);
});

test('needs: payment_failed is a site whose last charge failed; it shows beside whatever else is so, and rests for three days after the operator wrote or called', () => {
  assert.deepEqual(one({}, [paid({ status: 'past_due', access_until: NOW + 2 * DAY })]), ['payment_failed']);
  const failed = (newest) => one({}, [paid({ status: 'past_due' })], { card: kept(newest) });
  assert.deepEqual(failed({ wrote: NOW - 3 * DAY + 1 }), [], 'written to a moment less than three days ago: it does not come straight back');
  assert.deepEqual(failed({ call: NOW - HOUR }), [], 'or called');
  assert.deepEqual(failed({ wrote: NOW - 3 * DAY }), ['payment_failed'], 'three days to the millisecond, and the charge has still not gone through');
  assert.deepEqual(failed({ replied: NOW - HOUR, note: NOW - HOUR }), ['payment_failed'], 'their reply, or a note of the operator\'s own, does not rest it');
  assert.deepEqual(one({}, [paid({ status: 'active' })]), [], 'a charge that went through');
  const [row] = view([account()], [paid({ id: 's9', status: 'past_due', access_until: NOW + 2 * DAY })]).needs_you;
  assert.deepEqual(row, {
    kind: 'payment_failed', account_id: 'a1', site_id: 's9', key: `payment_failed:a1:s9:${NOW + 2 * DAY}`, who: 'ada@example.com', label: 'Payment failed', draft: 'payment_failed',
    detail: 'The last charge for ada/club did not go through and editing stops on December 5 unless a later one does: write to them at ada@example.com, or look at the subscription in Stripe.',
  });
  assert.notEqual(row.key, view([account()], [paid({ id: 's9', status: 'past_due', access_until: NOW + 32 * DAY })]).needs_you[0].key, 'next month\'s failed charge is a new line');
  // Beside a follow-up that is due and the one other line a person gets.
  assert.deepEqual(one({ last_seen: NOW - 40 * DAY }, [paid({ status: 'past_due', last_publish: 5 })], { card: kept({}, { next_step_on: '2026-12-01' }) }), ['payment_failed', 'follow_up_due', 'paying_quiet']);
});

test('needs: follow_up_due is a next step whose day is today or earlier in the operator\'s time zone', () => {
  const due = (day, more = {}) => one({}, [site()], { card: kept({}, { next_step_on: day, next_step: 'send the link' }), ...more });
  assert.deepEqual(due('2026-12-03'), ['follow_up_due'], 'today');
  assert.deepEqual(due('2026-12-02'), ['follow_up_due'], 'yesterday, and still not done');
  assert.deepEqual(due('2026-12-04'), [], 'tomorrow');
  assert.deepEqual(due(null), [], 'no day set');
  assert.deepEqual(due('soon'), [], 'not a day');
  // Ten in the evening in New York on December 3 is already December 4 elsewhere.
  const evening = Date.UTC(2026, 11, 4, 3);
  assert.deepEqual(due('2026-12-04', { now: evening }), [], 'not yet December 4 for the operator');
  assert.deepEqual(due('2026-12-04', { now: evening, timeZone: 'UTC' }), ['follow_up_due'], 'an operator on UTC is a day ahead');
  assert.deepEqual(one({}, [site()], { card: null }), [], 'with no card kept, nothing is due');
  const [row] = view([account()], [site()], { card: kept({ replied: NOW - HOUR }, { next_step_on: '2026-12-03', next_step: 'send the link' }) }).needs_you;
  assert.deepEqual(row, { kind: 'follow_up_due', account_id: 'a1', site_id: null, key: 'follow_up_due:a1:-:20261203', who: 'ada@example.com', label: 'Follow-up due', draft: 'blank', detail: 'The next step you set for December 3 is due, "send the link": write to them at ada@example.com.' });
  assert.equal(view([account()], [site()], { card: kept({}, { next_step_on: '2026-12-01' }) }).needs_you[0].detail, 'The next step you set for December 1 is due: write to them at ada@example.com.');
});

test('needs: say_thanks is a subscription that began in the last seven days with no note or call from the operator since', () => {
  const thanks = (began, newest = {}, over = {}) => one({}, [paid(over)], { starts: { s1: began }, card: kept(newest) });
  assert.deepEqual(thanks(NOW - 2 * DAY), ['say_thanks']);
  assert.deepEqual(thanks(NOW), ['say_thanks'], 'this moment');
  assert.deepEqual(thanks(NOW - 7 * DAY + 1), ['say_thanks'], 'a moment less than seven days');
  assert.deepEqual(thanks(NOW - 7 * DAY), [], 'seven days to the millisecond is no longer new');
  assert.deepEqual(thanks(NOW - 2 * DAY, { wrote: NOW - 2 * DAY }), [], 'written to since it began');
  assert.deepEqual(thanks(NOW - 2 * DAY, { call: NOW - DAY }), [], 'or called');
  assert.deepEqual(thanks(NOW - 2 * DAY, { wrote: NOW - 2 * DAY - 1 }), ['say_thanks'], 'a note from before it began is not a thank-you');
  assert.deepEqual(thanks(NOW - 2 * DAY, { replied: NOW - DAY }), ['say_thanks'], 'their reply is not the operator\'s word');
  assert.deepEqual(one({}, [paid()], {}), [], 'nothing says when it began');
  assert.deepEqual(one({}, [site()], { starts: { s1: NOW - DAY } }), [], 'no subscription');
  assert.deepEqual(thanks(NOW - 2 * DAY, {}, { status: 'past_due' }), ['payment_failed'], 'a failed charge is its own line, and no thanks beside it');
  const out = view([account()], [paid({ id: 's9', name: 'Rowing Club' })], { starts: { s9: NOW - 2 * DAY } });
  assert.deepEqual(out.needs_you, [{ kind: 'say_thanks', account_id: 'a1', site_id: 's9', key: `say_thanks:a1:s9:${NOW - 2 * DAY}`, who: 'ada@example.com', label: 'Just subscribed', draft: 'thank_you_paid', detail: 'Subscribed for Rowing Club on December 1 and has not heard from you since: write to them at ada@example.com and say thank you.' }]);
  assert.equal(/sub_secret/.test(JSON.stringify(out)), false, 'no id at Stripe is answered, in the key or anywhere');
});

test('needs: trial_ending is free days that end within two days, with no note or call since they came that close', () => {
  const ending = (endsIn, newest = {}, over = {}, acct = {}) => one(acct, [onFreeDays(endsIn, over)], { card: kept(newest) });
  assert.deepEqual(ending(2 * DAY), ['trial_ending'], 'two days left, to the millisecond');
  assert.deepEqual(ending(2 * DAY + 1), [], 'a moment more than two days left');
  assert.deepEqual(ending(1), ['trial_ending'], 'a moment left');
  assert.deepEqual(ending(0), [], 'the days are over: nothing is left to warn of');
  assert.deepEqual(ending(DAY, {}, { stripe_subscription_id: 'sub_1' }), [], 'someone subscribed');
  assert.deepEqual(ending(DAY, { wrote: NOW - DAY }), [], 'written to since two days before the end, to the millisecond');
  assert.deepEqual(ending(DAY, { call: NOW }), [], 'or called');
  assert.deepEqual(ending(DAY, { wrote: NOW - DAY - 1 }), ['trial_ending'], 'a note from before that is about something else');
  assert.deepEqual(ending(DAY, { replied: NOW }), ['trial_ending'], 'their reply does not take the line away');
  const [row] = view([account()], [onFreeDays(2 * DAY, { id: 's9', name: 'Rowing Club' })]).needs_you;
  assert.deepEqual(row, { kind: 'trial_ending', account_id: 'a1', site_id: 's9', key: `trial_ending:a1:s9:${NOW + 2 * DAY}`, who: 'ada@example.com', label: 'Trial ends on Saturday', draft: 'trial_ending', more_days: true, detail: 'The free days of Rowing Club end on December 5 and nobody has subscribed: write to them at ada@example.com, or give the site seven more free days.' });
  // Nobody Kiln's own reminder can reach.
  const [login] = view([account({ email: null, github_login: 'ada' })], [onFreeDays(2 * DAY, { name: 'Rowing Club' })]).needs_you;
  assert.equal(login.detail, 'The free days of Rowing Club end on December 5 and Kiln\'s reminder cannot reach this person: Kiln has no address for them, so reach them on GitHub as @ada, or give the site seven more free days.');
  const [bare] = view([account({ email: null, name: 'Eve Park' })], [onFreeDays(DAY)]).needs_you;
  assert.match(bare.detail, /Kiln's reminder cannot reach this person: Kiln has no address for them and they have no GitHub login, so all you can do is give the site seven more free days\.$/);
  assert.notEqual(view([account()], [onFreeDays(DAY)]).needs_you[0].key, view([account()], [onFreeDays(2 * DAY)]).needs_you[0].key, 'free days given later end on another day: a new line');
});

test('needs: trial_ended is free days that ran out in the last week with nobody subscribing and no note or call since, and asks why when the card does not say', () => {
  const over = (ago, newest = {}, s = {}, card = null) => one({}, [ended(ago, s)], { card: kept(newest, card) });
  assert.deepEqual(over(0), ['trial_ended'], 'the moment they ended');
  assert.deepEqual(over(7 * DAY - 1), ['trial_ended']);
  assert.deepEqual(over(7 * DAY), [], 'after a week it is no longer news');
  assert.deepEqual(over(DAY, {}, { stripe_subscription_id: 'sub_1' }), [], 'a plan that ended is not free days that ran out');
  assert.deepEqual(over(DAY, {}, { access_until: NOW - 5 }), [], 'nor is a site that had a day from a plan');
  assert.deepEqual(over(DAY, { wrote: NOW - DAY }), [], 'written to since the end, to the millisecond');
  assert.deepEqual(over(DAY, { call: NOW - HOUR }), [], 'or called');
  assert.deepEqual(over(DAY, { wrote: NOW - DAY - 1 }), ['trial_ended'], 'a note from before the end did not ask');
  const row = (card, facts = undefined) => view([account()], [ended(DAY, { id: 's9', name: 'Rowing Club' })], facts === null ? { card: null } : { card: kept({}, card) }).needs_you[0];
  assert.deepEqual(row(null), { kind: 'trial_ended', account_id: 'a1', site_id: 's9', key: `trial_ended:a1:s9:${NOW - DAY}`, who: 'ada@example.com', label: 'Trial ended, not subscribed', draft: 'trial_ended', more_days: true, record_why: true, detail: 'The free days of Rowing Club ended on December 2 and nobody subscribed, so editing is off: write to them at ada@example.com and ask what held them back, or give the site seven more free days.' });
  assert.equal(row({ left_reason: null, came_for: 'a shop' }).record_why, true, 'a card that does not say why');
  assert.equal('record_why' in row({ left_reason: 'price' }), false, 'the card says why already');
  assert.equal('record_why' in row(null, null), false, 'no card is kept on this service: there is nowhere to record it');
});

test('needs: say_hello is someone who signed up in the last three days and was never written to', () => {
  const hello = (ago, newest = {}, sites = [site({ created_at: NOW - ago })]) => one({ created_at: NOW - ago }, sites, { card: kept(newest) });
  assert.deepEqual(hello(HOUR), ['say_hello']);
  assert.deepEqual(hello(0), ['say_hello'], 'this moment');
  assert.deepEqual(hello(3 * DAY - 1), ['say_hello'], 'a moment less than three days');
  assert.deepEqual(hello(3 * DAY), [], 'three days to the millisecond');
  assert.deepEqual(hello(HOUR, { wrote: NOW - 60 }), [], 'written to');
  assert.deepEqual(hello(HOUR, { replied: NOW - 60, call: NOW - 60, note: NOW - 60 }), ['say_hello'], 'only a note written to them counts');
  assert.deepEqual(hello(2 * DAY, {}, []), ['say_hello'], 'with no site yet it is still hello first');
  assert.deepEqual(one({ created_at: NOW - HOUR }, [], { card: null }), ['say_hello'], 'with no log kept, nobody was written to as far as Kiln can tell');
  const [row] = view([account({ created_at: NOW - HOUR, email: null, github_login: 'ada' })], []).needs_you;
  assert.deepEqual(row, { kind: 'say_hello', account_id: 'a1', site_id: null, key: 'say_hello:a1:-', who: '@ada', label: 'Say hello', draft: 'say_hello', detail: 'Signed up today and has not heard from you yet: Kiln has no address for them, so reach them on GitHub as @ada and say hello.' });
});

test('needs: not_set_up is someone with no site more than a day and less than thirty days after signing up, who is not resting', () => {
  // A note older than the rest takes "say hello" out of the way without resting the person.
  const lone = (ago, newest = { wrote: NOW - 3 * DAY }, sites = []) => one({ created_at: NOW - ago }, sites, { card: kept(newest) });
  assert.deepEqual(lone(24 * HOUR), [], 'a day to the millisecond is still the first day');
  assert.deepEqual(lone(24 * HOUR + 1), ['not_set_up']);
  assert.deepEqual(lone(30 * DAY - 1), ['not_set_up']);
  assert.deepEqual(lone(30 * DAY), [], 'after a month it is no longer news');
  assert.deepEqual(lone(5 * DAY, {}, [site()]), [], 'a site is there');
  assert.deepEqual(lone(5 * DAY, { replied: NOW - 3 * DAY + 1 }), [], 'in contact a moment less than three days ago: resting');
  assert.deepEqual(lone(5 * DAY, { call: NOW - HOUR }), [], 'a call rests them too');
  assert.deepEqual(lone(5 * DAY, { replied: NOW - 3 * DAY }), ['not_set_up'], 'three days to the millisecond: no longer resting');
  assert.deepEqual(lone(5 * DAY, { note: NOW - HOUR, asked: NOW - HOUR, came_for: NOW - HOUR }), ['not_set_up'], 'the operator\'s own notes are not contact');
  const [row] = view([account({ created_at: NOW - 4 * DAY, email: null, name: 'Eve Park' })], []).needs_you;
  assert.deepEqual(row, { kind: 'not_set_up', account_id: 'a1', site_id: null, key: 'not_set_up:a1:-', who: 'Eve Park', label: 'Not set up after a day', draft: 'not_set_up', detail: 'Signed up 4 days ago and has not added a site: Kiln has no address for them and they have no GitHub login, so there is nobody to write to.' });
  assert.equal(view([account({ created_at: NOW - 4 * DAY })], []).needs_you[0].detail, 'Signed up 4 days ago and has not added a site: write to them at ada@example.com and ask what stopped them.');
});

test('needs: stuck_setup is a site added more than two days ago that cannot be edited yet, for someone who is not resting', () => {
  const stuck = (s, newest = {}) => one({}, [site({ kept: 0, last_publish: null, ...s })], { card: kept(newest) });
  assert.deepEqual(stuck({ created_at: NOW - 2 * DAY }), [], 'two days to the millisecond is still its first two days');
  assert.deepEqual(stuck({ created_at: NOW - 2 * DAY - 1 }), ['stuck_setup']);
  assert.deepEqual(stuck({ created_at: NOW - 5 * DAY, prepared_at: 5 }), ['stuck_setup'], 'Kiln is added, nothing is marked');
  assert.deepEqual(stuck({ created_at: NOW - 5 * DAY, prepared_at: 5, firstpass_at: 6, last_publish: 7 }), [], 'ready, and published to');
  assert.deepEqual(stuck({ created_at: NOW - 5 * DAY, prepared_at: 5, editor_seen: NOW - DAY, last_publish: 7 }), [], 'someone is editing it');
  assert.deepEqual(stuck({ created_at: NOW - 40 * DAY, status: 'canceled', access_until: 5 }), [], 'a site that ended is not waiting for anything');
  assert.deepEqual(stuck({ created_at: NOW - 5 * DAY }, { wrote: NOW - DAY }), [], 'resting');
  assert.deepEqual(stuck({ created_at: NOW - 5 * DAY }, { wrote: NOW - 3 * DAY }), ['stuck_setup'], 'no longer resting');
  const [row] = view([account()], [site({ kept: 0, last_publish: null, created_at: NOW - 5 * DAY, prepared_at: 5 })]).needs_you;
  assert.deepEqual(row, { kind: 'stuck_setup', account_id: 'a1', site_id: 's1', key: 'stuck_setup:a1:s1', who: 'ada@example.com', label: 'Stuck in set-up', draft: 'stuck_setup', detail: 'ada/club was added 5 days ago and Kiln is in its repository, but nothing is marked for editing yet: write to them at ada@example.com and offer to help.' });
});

test('needs: not_published is a site that can be edited, added more than two days ago, with nothing published, for someone who is not resting', () => {
  const quiet = (s, newest = {}) => one({}, [site({ last_publish: null, ...s })], { card: kept(newest) });
  assert.deepEqual(quiet({ created_at: NOW - 2 * DAY }), [], 'two days to the millisecond');
  assert.deepEqual(quiet({ created_at: NOW - 2 * DAY - 1 }), ['not_published']);
  assert.deepEqual(quiet({ created_at: NOW - 5 * DAY, last_publish: NOW - HOUR }), [], 'a change was published');
  assert.deepEqual(quiet({ created_at: NOW - 5 * DAY, kept: 0, prepared_at: 5 }), ['stuck_setup'], 'a site that cannot be edited yet is stuck, which is another line');
  assert.deepEqual(quiet({ created_at: NOW - 5 * DAY, kept: 0, prepared_at: 5, editor_seen: NOW - HOUR }), ['not_published'], 'an editor was open on it: it can be edited');
  assert.deepEqual(quiet({ created_at: NOW - 40 * DAY, status: 'canceled', access_until: 5 }), [], 'a site that ended');
  assert.deepEqual(quiet({ created_at: NOW - 5 * DAY }, { replied: NOW - DAY }), [], 'resting');
  const [row] = view([account()], [site({ last_publish: null, created_at: NOW - 5 * DAY })]).needs_you;
  assert.deepEqual(row, { kind: 'not_published', account_id: 'a1', site_id: 's1', key: 'not_published:a1:s1', who: 'ada@example.com', label: 'Nothing published yet', draft: 'not_published', detail: 'ada/club was added 5 days ago and can be edited, but no change has been published: write to them at ada@example.com and suggest one small change.' });
});

test('needs: trial_quiet is someone on free days who was last seen three or more days ago and is not resting', () => {
  const days = (acct, s = {}, newest = {}, endsIn = 3 * DAY) => one(acct, [onFreeDays(endsIn, { last_publish: 5, ...s })], { card: kept(newest) });
  assert.deepEqual(days({ last_seen: NOW - 3 * DAY }), ['trial_quiet'], 'three days to the millisecond');
  assert.deepEqual(days({ last_seen: NOW - 3 * DAY + 1 }), [], 'a moment less');
  assert.deepEqual(days({ last_seen: NOW - 10 * DAY }, { last_publish: NOW - DAY }), [], 'a change published yesterday is being seen');
  assert.deepEqual(days({ last_seen: NOW - 10 * DAY }, { last_publish: NOW - 9 * DAY, editor_seen: NOW - DAY }), [], 'so is an editor open yesterday');
  assert.deepEqual(days({ last_seen: null, created_at: NOW - 4 * DAY }, { last_publish: null, editor_seen: null, created_at: NOW - 4 * DAY }, { wrote: NOW - 3 * DAY }), ['not_published'], 'one line a person: the earlier kind stands');
  // A site added yesterday, with six days left: nothing was ever seen of this person but the sign-up.
  assert.deepEqual(days({ last_seen: null, created_at: NOW - 4 * DAY }, { last_publish: null }, {}, 6 * DAY), ['trial_quiet'], 'never seen since: the day they signed up counts');
  assert.deepEqual(days({ last_seen: null, created_at: NOW - 3 * DAY + 1 }, { last_publish: null }, { wrote: NOW - 3 * DAY }, 6 * DAY), [], 'signed up a moment less than three days ago');
  assert.deepEqual(days({ last_seen: NOW - 5 * DAY }, {}, { call: NOW - DAY }), [], 'resting');
  assert.deepEqual(one({ last_seen: NOW - 5 * DAY }, [site()]), [], 'not on free days');
  const [row] = view([account({ last_seen: NOW - 5 * DAY })], [onFreeDays(3 * DAY, { last_publish: NOW - 6 * DAY })]).needs_you;
  assert.deepEqual(row, { kind: 'trial_quiet', account_id: 'a1', site_id: null, key: 'trial_quiet:a1:-', who: 'ada@example.com', label: 'Quiet on free days', draft: 'check_in', detail: 'Has ada/club on free days and was last seen 5 days ago: write to them at ada@example.com and ask how it is going.' });
});

test('needs: paid_month is a subscription thirty to forty-five days old with no word either way for three weeks', () => {
  const month = (began, newest = {}, over = {}, acct = {}) => one(acct, [paid(over)], { starts: { s1: NOW - began }, card: kept(newest) });
  assert.deepEqual(month(30 * DAY), ['paid_month'], 'thirty days to the millisecond');
  assert.deepEqual(month(30 * DAY - 1), [], 'a moment less');
  assert.deepEqual(month(45 * DAY), ['paid_month'], 'forty-five days to the millisecond');
  assert.deepEqual(month(45 * DAY + 1), [], 'a moment more');
  assert.deepEqual(month(35 * DAY, { replied: NOW - 21 * DAY }), ['paid_month'], 'their last word was three weeks ago to the millisecond');
  assert.deepEqual(month(35 * DAY, { replied: NOW - 21 * DAY + 1 }), [], 'a moment less: they have been heard from');
  assert.deepEqual(month(35 * DAY, { wrote: NOW - 10 * DAY }), [], 'written to ten days ago');
  assert.deepEqual(month(35 * DAY, { call: NOW - 20 * DAY }), [], 'called');
  assert.deepEqual(month(35 * DAY, {}, { status: 'past_due' }), ['payment_failed'], 'a failed charge is not the moment to ask');
  assert.deepEqual(one({}, [paid()]), [], 'nothing says when it began');
  assert.deepEqual(month(35 * DAY, {}, {}, { last_seen: NOW - 40 * DAY }), ['paid_month'], 'a person gets one of "a month in" and "paying, not seen", and it is the first');
  const [row] = view([account()], [paid({ id: 's9', name: 'Rowing Club' })], { starts: { s9: NOW - 32 * DAY } }).needs_you;
  assert.deepEqual(row, { kind: 'paid_month', account_id: 'a1', site_id: 's9', key: `paid_month:a1:s9:${NOW - 32 * DAY}`, who: 'ada@example.com', label: 'A month in', draft: 'paid_month', detail: 'Has paid for Rowing Club for a month, since November 1: write to them at ada@example.com and ask what could be better.' });
});

test('needs: paying_quiet is someone with a subscription who was last seen thirty or more days ago and is not resting', () => {
  const gone = (seen, over = {}, newest = {}) => one({ last_seen: NOW - seen }, [paid({ last_publish: 5, ...over })], { card: kept(newest) });
  assert.deepEqual(gone(30 * DAY), ['paying_quiet'], 'thirty days to the millisecond');
  assert.deepEqual(gone(30 * DAY - 1), [], 'a moment less');
  assert.deepEqual(gone(40 * DAY, { last_publish: NOW - DAY }), [], 'a change published yesterday');
  assert.deepEqual(gone(40 * DAY, { stripe_subscription_id: null }), [], 'a site the operator set to active is paid for by nobody');
  assert.deepEqual(gone(40 * DAY, { status: 'past_due' }), ['payment_failed', 'paying_quiet'], 'a subscription whose last charge failed is still one');
  assert.deepEqual(gone(40 * DAY, {}, { replied: NOW - 2 * DAY }), [], 'resting');
  const [row] = view([account({ last_seen: NOW - 31 * DAY })], [paid({ last_publish: 5 })]).needs_you;
  assert.deepEqual(row, { kind: 'paying_quiet', account_id: 'a1', site_id: null, key: 'paying_quiet:a1:-', who: 'ada@example.com', label: 'Paying, not seen in 30 days', draft: 'check_in', detail: 'Pays for ada/club and was last seen 31 days ago: write to them at ada@example.com and ask how it is going.' });
});

test('needs: one line a person, beside the three kinds that always show; two sites can each have a line about their free days', () => {
  // Free days about to end, on a site with nothing published, for someone not seen in a week: one line, the first.
  assert.deepEqual(one({ last_seen: NOW - 7 * DAY }, [onFreeDays(DAY, { last_publish: null, created_at: NOW - 6 * DAY })]), ['trial_ending']);
  // The same person once written to about it: resting, so none of the nudges takes its place.
  assert.deepEqual(one({ last_seen: NOW - 7 * DAY }, [onFreeDays(DAY, { last_publish: null })], { card: kept({ wrote: NOW - HOUR }) }), []);
  // Two sites, one whose days end tomorrow and one whose days ended yesterday: a line each, and no third.
  const two = view([account({ last_seen: NOW - 7 * DAY })], [onFreeDays(DAY, { id: 'ending', last_publish: null }), ended(DAY, { id: 'over' }), site({ id: 'stuck', kept: 0, last_publish: null })]);
  assert.deepEqual(two.needs_you.map(n => [n.kind, n.site_id]), [['trial_ending', 'ending'], ['trial_ended', 'over']]);
  // Two sites whose days both end: a line each.
  assert.deepEqual(view([account()], [onFreeDays(DAY, { id: 'x' }), onFreeDays(2 * DAY, { id: 'y' })]).needs_you.map(n => n.site_id), ['x', 'y']);
  // Two sites stuck in set-up: one line, for the one stuck longest.
  const stuck = view([account()], [site({ id: 'newer', kept: 0, last_publish: null, created_at: NOW - 4 * DAY }), site({ id: 'older', kept: 0, last_publish: null, created_at: NOW - 9 * DAY })]);
  assert.deepEqual(stuck.needs_you.map(n => [n.kind, n.site_id]), [['stuck_setup', 'older']]);
  // The three that always show, each beside the one other line: a failed charge on one site, a new subscription on another, a follow-up, and a site with nothing published.
  const all = view([account()], [paid({ id: 'failed', status: 'past_due' }), paid({ id: 'new' }), site({ id: 'bare', last_publish: null })], { starts: { new: NOW - DAY }, card: kept({}, { next_step_on: '2026-12-03' }) });
  assert.deepEqual(all.needs_you.map(n => [n.kind, n.site_id]), [['payment_failed', 'failed'], ['follow_up_due', null], ['say_thanks', 'new'], ['not_published', 'bare']]);
});

test('needs: the list is in the order of the kinds, the most pressing of each first, and every line has a key the hide route takes', () => {
  const people = [
    [account({ id: 'quiet-paying', last_seen: NOW - 40 * DAY }), paid({ id: 's-pq', account_id: 'quiet-paying', last_publish: 5 })],
    [account({ id: 'month' }), paid({ id: 's-pm', account_id: 'month' })],
    [account({ id: 'quiet-trial', last_seen: NOW - 5 * DAY }), onFreeDays(3 * DAY, { id: 's-tq', account_id: 'quiet-trial', last_publish: 5 })],
    [account({ id: 'unpublished' }), site({ id: 's-np', account_id: 'unpublished', last_publish: null })],
    [account({ id: 'stuck' }), site({ id: 's-ss', account_id: 'stuck', kept: 0, last_publish: null })],
    [account({ id: 'lone-old', created_at: NOW - 9 * DAY }), null],
    [account({ id: 'lone-new', created_at: NOW - 5 * DAY }), null],
    [account({ id: 'new', created_at: NOW - HOUR }), null],
    [account({ id: 'over' }), ended(DAY, { id: 's-td', account_id: 'over' })],
    [account({ id: 'ending-later' }), onFreeDays(2 * DAY, { id: 's-te2', account_id: 'ending-later' })],
    [account({ id: 'ending-soon' }), onFreeDays(HOUR, { id: 's-te1', account_id: 'ending-soon' })],
    [account({ id: 'thanks' }), paid({ id: 's-st', account_id: 'thanks' })],
    [account({ id: 'follow' }), site({ id: 's-fu', account_id: 'follow' })],
    [account({ id: 'failed' }), paid({ id: 's-pf', account_id: 'failed', status: 'past_due' })],
  ];
  const card = { cards: [{ account_id: 'follow', next_step_on: '2026-12-02', next_step: null, left_reason: null }], newest: [], asked: [] };
  const out = view(people.map(p => p[0]), people.map(p => p[1]).filter(Boolean), { card, starts: { 's-st': NOW - DAY, 's-pm': NOW - 33 * DAY } });
  assert.deepEqual(out.needs_you.map(n => [n.kind, n.account_id]), [
    ['payment_failed', 'failed'], ['follow_up_due', 'follow'], ['say_thanks', 'thanks'], ['trial_ending', 'ending-soon'], ['trial_ending', 'ending-later'], ['trial_ended', 'over'],
    ['say_hello', 'new'], ['not_set_up', 'lone-new'], ['not_set_up', 'lone-old'], ['stuck_setup', 'stuck'], ['not_published', 'unpublished'], ['trial_quiet', 'quiet-trial'], ['paid_month', 'month'], ['paying_quiet', 'quiet-paying'],
  ]);
  const drafts = Object.fromEntries(NEEDS.map(([kind, , draft]) => [kind, draft]));
  for (const n of out.needs_you) {
    assert.match(n.key, NEED_KEY_RE, n.key);
    assert.equal(n.key.startsWith(`${n.kind}:${n.account_id}:${n.site_id || '-'}`), true, n.key);
    assert.equal(n.draft, drafts[n.kind]);
    assert.equal(n.detail.includes('—'), false);
    assert.match(n.detail, /\.$/);
  }
  assert.equal(/sub_secret/.test(JSON.stringify(out)), false);
  assert.equal(new Set(out.needs_you.map(n => n.key)).size, out.needs_you.length, 'no two lines share a key');
  // The operator's own account gets none of them, whatever is so for it.
  for (const [a, s] of people) assert.deepEqual(view([a], s ? [s] : [], { asking: a.id, card, starts: { 's-st': NOW - DAY, 's-pm': NOW - 33 * DAY } }).needs_you, [], a.id);
});

test('needs: a key is a kind that is made today, an account, a site or "-", and at most one number; the two kinds that were renamed carry their old key', () => {
  for (const [kind] of NEEDS) assert.match(`${kind}:acct-1:-`, NEED_KEY_RE);
  for (const not of ['trial_no_address:a1:s1:5', 'no_site:a1:-', 'other:a1:-', 'say_hello', 'say_hello:a1', 'say_hello:a 1:-', 'say_thanks:a1:s1:sub_123', 'say_hello:a1:-:1:2', ' say_hello:a1:-']) assert.doesNotMatch(not, NEED_KEY_RE, not);
  assert.equal(carriedKey('trial_ending:a1:s9:1700000000000'), 'trial_no_address:a1:s9:1700000000000');
  assert.equal(carriedKey('not_set_up:a1:-'), 'no_site:a1:-');
  for (const [kind] of NEEDS) if (kind !== 'trial_ending' && kind !== 'not_set_up') assert.equal(carriedKey(`${kind}:a1:-`), null, kind);
  assert.deepEqual(needsFor({ id: 'a1', who: 'x', address: null, login: null, since: 0, sites: [] }, { now: NOW }), [], 'someone with nothing known about them has no line');
});

// ─── through the service ─────────────────────────────────────────────────────

const ask = async (env, path) => (await worker.fetch(new Request(`https://worker.example${path}`, { headers: { Authorization: 'Bearer tok' } }), env)).json();
const hide = async (env, body, token = 'tok') => { const r = await worker.fetch(new Request('https://worker.example/admin/cloud/needs/hide', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }), env); return { status: r.status, body: await r.json() }; };

/** One customer for each kind, on a service that keeps the card and the activity record. The operator is ada (acct-1). */
async function world() {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on' });
  const now = Date.now();
  const person = (id, over = {}) => addAccount(env, { id: `acct-${id}`, email: `${id}@example.com`, created_at: now - 60 * DAY, last_seen: now - HOUR, ...over });
  const place = (id, over = {}) => addSite(env, { id: `site-${id}`, account_id: `acct-${id}`, repo: `ben-example/${id}`, origin: `https://${id}.example`, status: 'active', created_at: now - 50 * DAY, kept: 1, last_publish: now - DAY, ...over });
  person('pf'); place('pf', { status: 'past_due', stripe_subscription_id: 'sub_pf', access_until: now + 3 * DAY });
  person('fu'); place('fu');
  env.kiln_cloud.exec('INSERT INTO customer_card (account_id, next_step, next_step_on, updated_at) VALUES (?, ?, ?, ?)', 'acct-fu', 'send the link', dayIn(now - DAY), now);
  person('st'); place('st', { stripe_subscription_id: 'sub_st' });
  await noteActivity(env, { account_id: 'acct-st', site_id: 'site-st', kind: 'subscription_started', by: 'stripe', detail: { plan: 'cloud' }, at: now - 2 * DAY });
  person('te'); place('te', { status: 'trialing', created_at: now - 5.5 * DAY });
  person('td'); place('td', { status: 'canceled', created_at: now - 8 * DAY });
  person('sh', { created_at: now - HOUR });
  person('ns', { created_at: now - 5 * DAY });
  person('ss'); place('ss', { status: 'trialing', created_at: now - 3 * DAY, kept: 0, last_publish: null });
  person('np'); place('np', { status: 'trialing', created_at: now - 3 * DAY, last_publish: null });
  person('tq', { created_at: now - 4 * DAY, last_seen: null }); place('tq', { status: 'trialing', created_at: now - 4 * DAY, last_publish: now - 3.5 * DAY });
  person('pm'); place('pm', { stripe_subscription_id: 'sub_pm' });
  await noteActivity(env, { account_id: 'acct-pm', site_id: 'site-pm', kind: 'subscription_started', by: 'stripe', detail: { plan: 'cloud' }, at: now - 35 * DAY });
  person('pq', { created_at: now - 100 * DAY, last_seen: now - 40 * DAY }); place('pq', { stripe_subscription_id: 'sub_pq', last_publish: now - 60 * DAY });
  return { env, kv, now };
}

test('needs, through the service: each kind shows for its person with its draft, each line can be hidden for thirty days and shown again, and a line the operator writes about leaves by itself', { skip: d1Skip }, async () => {
  const { env, kv, now } = await world();
  await withFetch(async () => undefined, async () => {
    const first = await ask(env, '/admin/cloud/overview');
    assert.deepEqual(first.needs_you.map(n => [n.kind, n.account_id, n.draft]), [
      ['payment_failed', 'acct-pf', 'payment_failed'], ['follow_up_due', 'acct-fu', 'blank'], ['say_thanks', 'acct-st', 'thank_you_paid'], ['trial_ending', 'acct-te', 'trial_ending'],
      ['trial_ended', 'acct-td', 'trial_ended'], ['say_hello', 'acct-sh', 'say_hello'], ['not_set_up', 'acct-ns', 'not_set_up'], ['stuck_setup', 'acct-ss', 'stuck_setup'],
      ['not_published', 'acct-np', 'not_published'], ['trial_quiet', 'acct-tq', 'check_in'], ['paid_month', 'acct-pm', 'paid_month'], ['paying_quiet', 'acct-pq', 'check_in'],
    ]);
    assert.equal(first.needs_you.find(n => n.kind === 'trial_ended').record_why, true);
    assert.equal(/sub_(pf|st|pm|pq)/.test(JSON.stringify(first.needs_you)), false, 'no id at Stripe in any line');
    assert.deepEqual(first.needs_hidden, { count: 0, lines: [] });
    // Hide and Undo, for every kind.
    for (const line of first.needs_you) {
      const hidden = await hide(env, { key: line.key });
      assert.equal(hidden.status, 200, line.key);
      assert.ok(Math.abs(hidden.body.until - (Date.now() + 30 * DAY)) < 60 * 1000, 'for thirty days');
      const without = await ask(env, '/admin/cloud/overview');
      assert.equal(without.needs_you.some(n => n.key === line.key), false, `${line.kind} is hidden`);
      assert.equal(without.needs_you.length, first.needs_you.length - 1, 'and only it');
      assert.deepEqual(without.needs_hidden.lines.map(l => l.kind), [line.kind]);
      assert.deepEqual(await hide(env, { key: line.key, undo: true }), { status: 200, body: { ok: true, hidden: false } });
      assert.deepEqual((await ask(env, '/admin/cloud/overview')).needs_you.map(n => n.key), first.needs_you.map(n => n.key), `${line.kind} is back`);
    }
    // Nobody but the operator hides or shows a line.
    kv.map.set('csess:other', JSON.stringify({ account_id: 'acct-ns', login: 'ben-example', uid: 7, gh: 'gho_y' }));
    assert.equal((await hide(env, { key: first.needs_you[0].key }, 'other')).status, 403);
    assert.equal((await hide(env, { key: first.needs_you[0].key }, null)).status, 403);
    // A line the operator hid when its kind had another name stays hidden, and Undo shows it again.
    const ending = first.needs_you.find(n => n.kind === 'trial_ending');
    const until = now + 20 * DAY;
    kv.map.set(`nhide:trial_no_address:acct-te:site-te:${ending.key.split(':')[3]}`, JSON.stringify({ at: now, until }));
    kv.map.set('nhide:no_site:acct-ns:-', JSON.stringify({ at: now, until }));
    const carried = await ask(env, '/admin/cloud/overview');
    assert.deepEqual(carried.needs_you.map(n => n.kind).filter(k => k === 'trial_ending' || k === 'not_set_up'), []);
    assert.deepEqual(carried.needs_hidden, { count: 2, lines: [{ kind: 'trial_ending', until }, { kind: 'not_set_up', until }] });
    assert.equal((await hide(env, { key: 'no_site:acct-ns:-', undo: true })).status, 400, 'the old name is no key any more');
    assert.equal((await hide(env, { key: 'not_set_up:acct-ns:-', undo: true })).status, 200);
    assert.equal((await hide(env, { key: ending.key, undo: true })).status, 200);
    assert.equal([...kv.map.keys()].some(k => k.startsWith('nhide:')), false, 'the old marks went with the Undo');
    assert.deepEqual((await ask(env, '/admin/cloud/overview')).needs_you.map(n => n.key), first.needs_you.map(n => n.key));
    // Once the operator has written (a line of the log), the lines that wait for a word from them leave.
    for (const id of ['st', 'te', 'td', 'sh', 'ns', 'ss', 'np', 'tq', 'pm', 'pq']) await addLine(env, { account_id: `acct-${id}`, kind: 'wrote', text: 'Hello', by: 'operator', via: 'mail' });
    const after = await ask(env, '/admin/cloud/overview');
    assert.deepEqual(after.needs_you.map(n => n.kind), ['payment_failed', 'follow_up_due'], 'the two that were not written to');
    // A failed charge the operator has just written about rests too; a follow-up stays until its step is done.
    await addLine(env, { account_id: 'acct-pf', kind: 'wrote', text: 'About the card', by: 'operator', via: 'kiln' });
    await addLine(env, { account_id: 'acct-fu', kind: 'wrote', text: 'The link', by: 'operator', via: 'kiln' });
    assert.deepEqual((await ask(env, '/admin/cloud/overview')).needs_you.map(n => n.kind), ['follow_up_due']);
    assert.equal(after.customers.find(c => c.id === 'acct-te').card.written, true);
  });
});

test('needs, through the service: with no card kept the list still answers, from the sites and accounts alone', { skip: d1Skip }, async () => {
  const kv = fakeKV();
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada' });
  const now = Date.now();
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com', created_at: now - HOUR });
  addAccount(env, { id: 'acct-2', email: 'eve@example.com', created_at: now - 20 * DAY, last_seen: now - HOUR });
  addSite(env, { id: 'site-2', account_id: 'acct-2', repo: 'ben-example/shop', origin: 'https://shop.example', status: 'active', stripe_subscription_id: 'sub_2', kept: 1, last_publish: now - DAY, created_at: now - 20 * DAY });
  addSite(env, { id: 'site-3', account_id: 'acct-2', repo: 'ben-example/old', origin: 'https://old.example', status: 'canceled', kept: 1, created_at: now - 9 * DAY });
  await withFetch(async () => undefined, async () => {
    const o = await ask(env, '/admin/cloud/overview');
    assert.deepEqual(o.needs_you.map(n => [n.kind, n.account_id, 'record_why' in n]), [['trial_ended', 'acct-2', false], ['say_hello', 'acct-ben', false]]);
    assert.equal('card' in o.customers[0], false);
    assert.deepEqual(o.write, { send: false, from: null, name: null });
  });
});
