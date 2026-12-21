/**
 * "Write to these people today": the lines of the operator's `needs_you`.
 * Each line is one person the operator would do well to write to today, with
 * the reason in a sentence and the draft the compose dialog opens with
 * (operator-write.js). Nothing here reads, writes or sends anything: these
 * are pure functions of what the overview already read, with `now` given, so
 * every condition can be tried at its edge.
 *
 * The kinds, in the order of the list:
 *
 *   payment_failed  a site's last charge failed
 *   wants_setup     the person asked from the dashboard to have their site set up
 *   wants_days      the person asked from the dashboard for 7 more free days
 *   follow_up_due   the next step the operator set on the person's card is due
 *   say_thanks      a subscription began in the last week and the operator has not written since
 *   trial_ending    free days end within two days and the operator has not written since they came that close
 *   trial_ended     free days ran out in the last week, nobody subscribed, and the operator has not written since
 *   site_taken_off  the person removed their last site in the last thirty days, and the operator has not written or called since
 *   say_hello       signed up in the last three days and never written to
 *   not_set_up      no site a day after signing up, for an account that has never had one
 *   stuck_setup     a site added more than two days ago that cannot be edited yet
 *   not_published   a site that can be edited, added more than two days ago, with nothing published
 *   trial_quiet     on free days and not seen for three days
 *   paid_month      a subscription a month old, and no word either way for three weeks
 *   paying_quiet    paying and not seen for thirty days
 *
 * A failed payment, something the person asked for, a follow-up that is due
 * and a new subscription show beside whatever else is so. Of the others a person gets one line: free
 * days that end or ended (one line for each such site), or else the first of
 * the rest in the order above. A person the operator was in contact with in
 * the last three days is left alone by the kinds that are only a nudge
 * ("resting"), and a failed payment the operator wrote or called about in
 * the last three days does not come straight back: it returns after that if
 * the charge has still not gone through.
 *
 * Every day in a sentence here is the operator's day (`timeZone`, the
 * service's OPERATOR_TIMEZONE): these sentences are read by the operator and
 * by nobody else. A line about free days that are ending says the day in its
 * few words: "Trial ends today", "Trial ends tomorrow", "Trial ends on Friday".
 *
 * One person, one place: where a follow-up is due, the person's other lines
 * are folded into it (foldNeeds), all but a failed payment.
 *
 * `at` in what the card facts give is, for one account, the moment of its
 * newest line of each kind in the operator's log (customer-card.js cardFacts).
 * With no log (CUSTOMER_CARD off) nobody was ever written to as far as this
 * can tell, and no follow-up is due.
 */
import { dayIn, isDay, operatorTimeZone } from './customer-card.js';

const DAY = 86400 * 1000;

/** Each kind with the few words the admin page puts on it and the draft its Write button opens. */
export const NEEDS = Object.freeze([
  ['payment_failed', 'Payment failed', 'payment_failed'],
  ['wants_setup', 'Asked to be set up', 'blank'],
  ['wants_days', 'Asked for 7 more days', 'more_days_given'],
  ['follow_up_due', 'Follow-up due', 'blank'],
  ['say_thanks', 'Just subscribed', 'thank_you_paid'],
  ['trial_ending', 'Trial ends soon', 'trial_ending'],   // a line says the day instead: "Trial ends today" (endsWords)
  ['trial_ended', 'Trial ended, not subscribed', 'trial_ended'],
  ['site_taken_off', 'Took their site off Kiln', 'site_taken_off'],
  ['say_hello', 'Say hello', 'say_hello'],
  ['not_set_up', 'Not set up after a day', 'not_set_up'],
  ['stuck_setup', 'Stuck in set-up', 'stuck_setup'],
  ['not_published', 'Nothing published yet', 'not_published'],
  ['trial_quiet', 'Quiet on free days', 'check_in'],
  ['paid_month', 'A month in', 'paid_month'],
  ['paying_quiet', 'Paying, not seen in 30 days', 'check_in'],
].map(Object.freeze));
const LABEL = Object.fromEntries(NEEDS.map(([kind, label]) => [kind, label]));
const DRAFT = Object.fromEntries(NEEDS.map(([kind, , draft]) => [kind, draft]));
/** These show beside whatever else a person has a line for. */
export const ALWAYS = ['payment_failed', 'wants_setup', 'wants_days', 'follow_up_due', 'say_thanks'];
/** These are never folded into a follow-up that is due (foldNeeds). */
const NEVER_FOLDED = ['payment_failed', 'note_ready'];   // a note waiting for the Send keeps its own line and buttons
/** What a follow-up line keeps of the one line folded into it, so what the page offers for that line is still offered. */
const FOLDED_KEEPS = ['more_days', 'record_why', 'asked_at', 'site_address', 'site_name'];
/** These show once for each site they are so for. */
const EVERY_SITE = ['trial_ending', 'trial_ended'];

export const NEEDS_REST_DAYS = 3;        // a person in contact within this many days is left alone by the nudges
export const NEEDS_TRIAL_DAYS = 2;       // free days that end within this many days
export const NEEDS_ENDED_DAYS = 7;       // free days that ran out with nobody subscribing are news for a week
export const NEEDS_HELLO_DAYS = 3;       // a new person is greeted in their first three days
export const NEEDS_NO_SITE_HOURS = 24;   // an account is left alone for its first day
export const NEEDS_UNTIL_DAYS = 30;      // an account with no site is no longer news after a month
export const NEEDS_TAKEN_OFF_DAYS = 30;  // a person who removed their last site is asked why for a month
export const NEEDS_AFTER_DAYS = 2;       // a site is left alone for its first two days
export const NEEDS_QUIET_DAYS = 3;       // on free days and not seen this long
export const NEEDS_PAYING_QUIET_DAYS = 30;
export const NEEDS_THANKS_DAYS = 7;      // a new subscription is thanked for within a week
export const NEEDS_MONTH_FROM_DAYS = 30; // "a month in" is asked between these two
export const NEEDS_MONTH_TO_DAYS = 45;
export const NEEDS_MONTH_REST_DAYS = 21; // and only when nothing was said either way for three weeks
export const NEEDS_SETUP_DAYS = 30;      // an ask to be set up is on the list for a month
export const NEEDS_HIDE_DAYS = 30;       // a line the operator hid stays hidden this long, and comes back if it is still so then

/**
 * What a line is known and hidden by: its kind, the account, and the site or
 * "-". A line about a day or a moment (free days that end or ended, the day
 * editing stops after a failed charge, the day a follow-up was set for, the
 * moment a subscription began) carries it too, so hiding the line hides this
 * occurrence only.
 */
export const needKey = (kind, accountId, siteId, when = null) => `${kind}:${accountId}:${siteId || '-'}${Number(when) > 0 ? `:${Math.floor(Number(when))}` : ''}`;
// A note waiting for the operator's Send (auto-notes-admin.js noteReadyLines) is a line too: note_ready:<account>:<site or ->:<note>.
export const NEED_KEY_RE = new RegExp(`^(?:(${NEEDS.map(([kind]) => kind).join('|')}):[\\w-]{1,80}:[\\w-]{1,80}(:\\d{1,16})?|note_ready:[\\w-]{1,80}:[\\w-]{1,80}:[a-z_]{1,40})$`);

/**
 * Two kinds were renamed: "Trial ending, no address" is now part of
 * `trial_ending`, and "No site yet" is `not_set_up`. A line the operator hid
 * under the old name stays hidden: this is the old key of a line, or null
 * when its kind never had another name.
 */
const RETIRED = { trial_ending: 'trial_no_address', not_set_up: 'no_site' };
export function carriedKey(key) {
  const kind = String(key || '').split(':', 1)[0];
  return RETIRED[kind] ? `${RETIRED[kind]}${String(key).slice(kind.length)}` : null;
}

/** "Their site is …", from what a person said at their first sign-in (`site_now`). */
const SITE_NOW = new Map([['github', 'in a GitHub repository'], ['files', 'files on their computer or a server'], ['web_host', 'on a web host'], ['builder', 'on a site builder'], ['ai', 'made with an AI tool'], ['builder_or_ai', 'on a site builder or made with an AI tool']]);

/** A moment in words, as the day it is in a time zone. A zone nobody knows is read as UTC, as dayIn reads it. */
function inWords(t, how, timeZone = 'UTC') {
  const say = (zone) => new Date(Number(t)).toLocaleDateString('en-US', { ...how, timeZone: zone });
  try { return say(timeZone || 'UTC'); } catch { return say('UTC'); }
}
const MONTH_DAY = { month: 'long', day: 'numeric' };
/** The first moment, in UTC, of a day written 2026-12-03. */
const dayStart = (day) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d); };
/** "December 3" for a day written 2026-12-03. */
const dayOfDate = (day) => inWords(dayStart(day), MONTH_DAY);
/** When a moment to come is, counted in the days of a time zone: "today", "tomorrow", or "on Friday". */
export function endsWords(t, now, timeZone) {
  const days = Math.round((dayStart(dayIn(t, timeZone)) - dayStart(dayIn(now, timeZone))) / DAY);
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `on ${inWords(t, { weekday: 'long' }, timeZone)}`;
}

/**
 * One person's lines, each as { kind, at, row }: `row` is what the overview
 * answers, `at` orders the lines of one kind (needsInOrder).
 *
 * `p` is { id, who, address, login, since, last_seen, sites }, each site as
 * the overview lists it plus `added` (when it was added), `editor_seen`,
 * `paying` (a subscription that runs or whose last charge failed) and
 * `sub_started` (when that subscription began, where the activity record
 * says), and `card_note_at` when Kiln has emailed them by itself about the
 * payment that failed. `card` is the person's card or null, `at` their newest line of each
 * kind, `recorded` whether a card and a log are kept at all. `asks` is what
 * the person asked for from the dashboard (asks.js asksFacts): `days`, their
 * newest ask for more days for each site as { site_id, at }, `setup`, their
 * newest ask to be set up as { at, address } or null, and `given`, when each
 * site was last given free days. `p.site_now` is what they said at their
 * first sign-in, where they did, and a site's `editor_days` the days its
 * editor was opened in the last 30, where that is counted. `p.had_site` is
 * true for an account that has had a site, whatever it has now, and
 * `p.taken_off` is { at, name } when the person removed a site themselves:
 * the moment of the last such removal and the site's name where it is known
 * (past-sites.js). `timeZone` is the operator's: every day in a sentence is
 * said in it.
 */
export function needsFor(p, { now = Date.now(), timeZone, card = null, at = {}, recorded = false, asks = null } = {}) {
  const lines = [];
  const zone = timeZone || operatorTimeZone();
  const dayOf = (t) => inWords(t, MONTH_DAY, zone);
  const daysAgo = (t) => { const n = Math.floor((now - Number(t)) / DAY); return n <= 0 ? 'today' : n === 1 ? '1 day ago' : `${n} days ago`; };
  // How each sentence ends: what the operator can do, given how this person can be reached.
  const reach = (then, alone) => p.address ? `write to them at ${p.address}${then}`
    : p.login ? `Kiln has no address for them, so reach them on GitHub as @${p.login}${then}`
      : `Kiln has no address for them and they have no GitHub login, so ${alone}`;
  const nobody = 'there is nobody to write to';
  // `when`: the day or moment the line is about, where it has one (it goes into the key).
  const add = (kind, site, order, detail, { when = null, more_days = false, record_why = false, extra = null, label = null } = {}) => lines.push({ kind, at: order, row: {
    kind, account_id: p.id, site_id: site ? site.id : null, key: needKey(kind, p.id, site ? site.id : null, when), who: p.who, label: label || LABEL[kind], detail, draft: DRAFT[kind],
    ...(more_days ? { more_days: true } : {}), ...(record_why ? { record_why: true } : {}), ...(extra || {}),
  } });
  const wroteOrCalled = Math.max(Number(at.wrote) || 0, Number(at.call) || 0);
  const contact = Math.max(wroteOrCalled, Number(at.replied) || 0);
  const resting = contact > 0 && now - contact < NEEDS_REST_DAYS * DAY;
  // A line the operator has just written or called about does not come straight back.
  const justWritten = wroteOrCalled > 0 && now - wroteOrCalled < NEEDS_REST_DAYS * DAY;
  const since = Number(p.since) || 0;
  const sites = p.sites || [];
  // When the person was last seen doing anything: at the dashboard, publishing, or with an editor open. Else the day they signed up.
  const seen = Math.max(Number(p.last_seen) || 0, ...sites.map(s => Math.max(Number(s.last_publish) || 0, Number(s.editor_seen) || 0))) || since;

  for (const s of sites) {
    const added = Number(s.added) || 0;
    const began = Number(s.sub_started) || 0;
    // Kiln's own email about it (card-failed.js, `card_note_at`) rests the line as the operator's note does; after that the line says it went.
    const told = Number(s.card_note_at) || 0;
    if (s.status === 'past_due' && !justWritten && !(told && now - told < NEEDS_REST_DAYS * DAY)) {
      add('payment_failed', s, s.access_until || Infinity, `The last charge for ${s.label} did not go through${s.access_until ? ` and editing ${told && s.access_until <= now ? 'stopped' : 'stops'} on ${dayOf(s.access_until)}${told && s.access_until <= now ? '' : ' unless a later one does'}` : ''}${told ? `. Kiln emailed them about it on ${dayOf(told)}, and it is still not paid` : ''}: ${reach(', or look at the subscription in Stripe', 'look at the subscription in Stripe')}.`, { when: s.access_until });
    }
    if (s.paying && s.status === 'active' && began && began <= now && now - began < NEEDS_THANKS_DAYS * DAY && wroteOrCalled < began) {
      add('say_thanks', s, -began, `Subscribed for ${s.label} on ${dayOf(began)} and has not heard from you since: ${reach(' and say thank you', nobody)}.`, { when: began });
    }
    if (s.trial_ends && s.trial_ends > now && s.trial_ends - now <= NEEDS_TRIAL_DAYS * DAY && wroteOrCalled < s.trial_ends - NEEDS_TRIAL_DAYS * DAY) {
      const what = p.address ? 'nobody has subscribed' : 'Kiln\'s reminder cannot reach this person';
      add('trial_ending', s, s.trial_ends, `The free days of ${s.label} end on ${dayOf(s.trial_ends)} and ${what}: ${reach(', or give the site seven more free days', 'all you can do is give the site seven more free days')}.`, { when: s.trial_ends, more_days: true, label: `Trial ends ${endsWords(s.trial_ends, now, zone)}` });
    }
    if (s.trial_ended && s.trial_ended <= now && now - s.trial_ended < NEEDS_ENDED_DAYS * DAY && wroteOrCalled < s.trial_ended) {
      add('trial_ended', s, -s.trial_ended, `The free days of ${s.label} ended on ${dayOf(s.trial_ended)} and nobody subscribed, so editing is off: ${reach(' and ask what held them back, or give the site seven more free days', 'all you can do is give the site seven more free days')}.`, { when: s.trial_ended, more_days: true, record_why: recorded && !card?.left_reason });
    }
    const waited = s.status !== 'canceled' && added && now - added > NEEDS_AFTER_DAYS * DAY;
    if (!resting && waited && s.set_up !== 'ready to edit') {
      const where = s.set_up === 'kiln added' ? 'Kiln is in its repository, but nothing is marked for editing yet' : 'Kiln is not in its repository yet';
      add('stuck_setup', s, added, `${s.label} was added ${daysAgo(added)} and ${where}: ${reach(' and offer to help', nobody)}.`);
    }
    if (!resting && waited && s.set_up === 'ready to edit' && !s.last_publish) {
      // Where the days an editor was opened are counted, the sentence says whether it ever was.
      const opened = typeof s.editor_days === 'number' ? s.editor_days : null;
      const never = opened === 0 && !s.editor_first && !s.editor_seen;
      add('not_published', s, added, never ? `${s.label} was added ${daysAgo(added)} and can be edited, but the editor has never been opened: ${reach(' and show them where to start', nobody)}.`
        : opened ? `${s.label} was added ${daysAgo(added)}. The editor was opened on ${opened === 1 ? '1 day' : `${opened} days`}${s.editor_seen ? `, last on ${dayOf(s.editor_seen)}` : ''}, and no change has been published: ${reach(' and ask where it got stuck', nobody)}.`
          : `${s.label} was added ${daysAgo(added)} and can be edited, but no change has been published: ${reach(' and suggest one small change', nobody)}.`);
    }
    const months = now - began;
    if (s.paying && s.status === 'active' && began && months >= NEEDS_MONTH_FROM_DAYS * DAY && months <= NEEDS_MONTH_TO_DAYS * DAY && now - contact >= NEEDS_MONTH_REST_DAYS * DAY) {
      add('paid_month', s, began, `Has paid for ${s.label} for a month, since ${dayOf(began)}: ${reach(' and ask what could be better', nobody)}.`, { when: began });
    }
  }

  // What the person asked for from the dashboard (asks.js). Nothing was given or started by the ask itself.
  // More days for a site: until the days are given (the site is on free days again), somebody subscribes, or the
  // operator writes or calls. The oldest ask comes first.
  const way = p.address ? `write to them at ${p.address}` : p.login ? `reach them on GitHub as @${p.login}` : null;
  const givenAt = (id) => Number(asks?.given instanceof Map ? asks.given.get(id) : asks?.given?.[id]) || 0;
  for (const a of asks?.days || []) {
    const s = sites.find(x => x.id === a.site_id);
    const asked = Number(a.at) || 0;
    if (!s || !asked || !s.trial_ended || asked < s.trial_ended || wroteOrCalled > asked) continue;
    const before = givenAt(s.id);
    add('wants_days', s, asked, `Asked for 7 more free days for ${s.label} on ${dayOf(asked)}: give them with 7 more days${way ? `, or ${way}` : ''}.${before && before < asked ? ` They were given 7 more days on ${dayOf(before)} already.` : ''}`,
      { when: asked, more_days: true, extra: { asked_at: asked } });
  }
  // To be set up: for a month, until a site is added to the account or the operator writes or calls.
  const sent = Number(asks?.setup?.at) || 0;
  if (sent && sent <= now && now - sent < NEEDS_SETUP_DAYS * DAY && !sites.some(s => (Number(s.added) || 0) > sent) && wroteOrCalled <= sent) {
    // `why_text`: it was to copy by itself (SET_UP_AUTOMATIC) and could not, for this reason (asks.js setUpWhy).
    const why = asks.setup.why_text ? `; it did not copy by itself, because ${asks.setup.why_text}` : '';
    add('wants_setup', null, sent, `Sent ${asks.setup.address} on ${dayOf(sent)} and asked to have it set up${why}: copy it in for them${way ? `, or ${way}` : ''}.`,
      { when: sent, extra: { asked_at: sent, site_address: asks.setup.address, ...(asks.setup.why ? { setup_why: asks.setup.why } : {}) } });
  }

  const due = recorded && card && isDay(card.next_step_on) && card.next_step_on <= dayIn(now, zone) ? card.next_step_on : null;
  if (due) {
    add('follow_up_due', null, Number(due.replace(/-/g, '')), `The next step you set for ${dayOfDate(due)} is due${card.next_step ? `, "${card.next_step}"` : ''}: ${reach('', nobody)}.`, { when: due.replace(/-/g, '') });
  }
  if (since && since <= now && now - since < NEEDS_HELLO_DAYS * DAY && !at.wrote) {
    add('say_hello', null, -since, `Signed up ${daysAgo(since)} and has not heard from you yet: ${reach(' and say hello', nobody)}.`);
  }
  // Somebody who removed their last site is asked why, for a month. They are not somebody who never got set up.
  // Once the operator has written or called since the removal the line is gone, as the one for free days that
  // ended is: it does not come back when three days have passed.
  const off = !sites.length ? Number(p.taken_off?.at) || 0 : 0;
  if (off && off <= now && now - off < NEEDS_TAKEN_OFF_DAYS * DAY && wroteOrCalled < off) {
    const name = p.taken_off.name || null;
    add('site_taken_off', null, -off, `Took ${name || 'their site'} off Kiln on ${dayOf(off)}: ${reach(' and ask what made them take it off', nobody)}.`, { when: off, extra: name ? { site_name: name } : null });
  }
  // "Not set up" is for an account that has never had a site: one whose sites were all removed is not asked what stopped it.
  const hadSite = !!p.had_site || !!p.taken_off;
  if (!resting && !sites.length && !hadSite && since && now - since > NEEDS_NO_SITE_HOURS * 3600 * 1000 && now - since < NEEDS_UNTIL_DAYS * DAY) {
    const theirs = p.site_now === 'none' ? ' They said they do not have a site yet.' : SITE_NOW.has(p.site_now) ? ` They said their site is ${SITE_NOW.get(p.site_now)}.` : '';
    add('not_set_up', null, -since, `Signed up ${daysAgo(since)} and has not added a site: ${reach(' and ask what stopped them', nobody)}.${theirs}`);
  }
  const onFreeDays = sites.find(s => s.trial_ends && s.trial_ends > now);
  if (!resting && onFreeDays && seen && now - seen >= NEEDS_QUIET_DAYS * DAY) {
    add('trial_quiet', null, seen, `Has ${onFreeDays.label} on free days and was last seen ${daysAgo(seen)}: ${reach(' and ask how it is going', nobody)}.`);
  }
  const paidFor = sites.find(s => s.paying);
  if (!resting && paidFor && seen && now - seen >= NEEDS_PAYING_QUIET_DAYS * DAY) {
    add('paying_quiet', null, seen, `Pays for ${paidFor.label} and was last seen ${daysAgo(seen)}: ${reach(' and ask how it is going', nobody)}.`);
  }

  // One line a person, beside the ones that always show.
  const always = lines.filter(l => ALWAYS.includes(l.kind));
  const others = lines.filter(l => !ALWAYS.includes(l.kind));
  const everySite = others.filter(l => EVERY_SITE.includes(l.kind));
  if (everySite.length) return [...always, ...everySite];
  for (const [kind] of NEEDS) {
    const first = others.filter(l => l.kind === kind).sort((x, y) => x.at - y.at)[0];
    if (first) return [...always, first];
  }
  return always;
}

/**
 * Everybody's lines as the list shows them: the kinds in their order, and
 * within a kind the most pressing first (the access that stops soonest, the
 * follow-up due longest, the newest subscription, the trial that ends
 * soonest, the trial that ended last, the newest sign-up, the site waiting
 * longest, the person quiet longest, the subscription a month old longest).
 */
export function needsInOrder(lines) {
  return NEEDS.flatMap(([kind]) => lines.filter(l => l.kind === kind).sort((x, y) => x.at - y.at).map(l => l.row));
}

/**
 * One person, one place. Where a person has a "Follow-up due" line, their
 * other lines are folded into it: the follow-up line gets `also`, the few
 * words of each line folded (["Trial ends today"]), and `folded`, those lines
 * themselves. With exactly one line folded, the follow-up opens that line's
 * draft about that line's site and keeps what the page offers for it (7 more
 * days, why they left); with more than one it opens a blank note. A failed
 * payment is never folded: it stays a line of its own.
 *
 * `rows` are the lines in the order of the list with the ones the operator
 * hid already taken out, so a hidden follow-up folds nothing (the person's
 * other lines show as themselves) and a hidden line is not brought back as
 * an `also`. The follow-up line keeps its own `key`.
 */
export function foldNeeds(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const due = new Set(list.filter(r => r.kind === 'follow_up_due').map(r => r.account_id));
  if (!due.size) return list;
  const folds = (r) => r.kind !== 'follow_up_due' && !NEVER_FOLDED.includes(r.kind) && due.has(r.account_id);
  const foldedBy = new Map();
  for (const r of list) if (folds(r)) { if (!foldedBy.has(r.account_id)) foldedBy.set(r.account_id, []); foldedBy.get(r.account_id).push(r); }
  return list.filter(r => !folds(r)).map(r => {
    const folded = r.kind === 'follow_up_due' ? foldedBy.get(r.account_id) : null;
    if (!folded) return r;
    const only = folded.length === 1 ? folded[0] : null;
    const kept = only ? Object.fromEntries(FOLDED_KEEPS.filter(k => k in only).map(k => [k, only[k]])) : {};
    return {
      ...r, ...kept, ...(only ? { site_id: only.site_id, draft: only.draft } : { draft: 'blank' }),
      also: folded.map(f => f.label),
      folded: folded.map(({ who, account_id, ...line }) => line),
    };
  });
}
