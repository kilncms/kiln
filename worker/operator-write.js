/**
 * A note from the operator to one person.
 *
 * The operator's page lists whom to write to today (needs.js). Its Write
 * button opens a draft for that person (GET /admin/cloud/write), which the
 * operator edits and then sends from here, or sends from their own mail and
 * says so (POST /admin/cloud/write). Either way the person's log gets a
 * `wrote` line with the words, and the activity record a line that says the
 * operator wrote, never what.
 *
 * This is the only place where the operator's own words go to a customer,
 * and it is one message to one address for one press of Send:
 *   - the address is the account's, read here (mail.js addressSql). Nothing
 *     in the request can name another one;
 *   - the line is written first, under the compose dialog's id, which the
 *     database takes once. The same id again is answered "already sent";
 *   - a second note to the same person within ten seconds is refused;
 *   - a send that fails takes its line away again, and nothing is logged.
 * No rule, job or alert calls this: only the operator's own request does.
 *
 * It goes out as plain text, exactly as typed, by the service's `send_email`
 * binding (NOTIFY), from OPERATOR_MAIL_FROM (else CUSTOMER_MAIL_FROM) under
 * the name OPERATOR_NAME, with replies going to CUSTOMER_MAIL_REPLY_TO (else
 * the From address). Without the binding or an address nothing can be sent
 * from here, and a note can still be logged as sent from the operator's mail.
 *
 * The drafts are pure functions: `draftFor(kind, facts)`.
 */
import { mailAddress, addressSql, dayWords, trialEndsAt, POSTAL, CARD_STEPS } from './mail.js';
import { pastSites } from './past-sites.js';
import { noteActivity } from './activity.js';
import { subscriptionOf, neverCharged } from './billing.js';
import { firstQuestionsOn, editorDaysOn, operatorCopyOn, ownHostMoveMode, ownHostMoveFor } from './engage.js';
import { cardNotesSent, cardNoteAt } from './card-failed.js';
import { ownHostName, MOVE_WAIT_DAYS, MOVE_OVERLAP_DAYS } from './own-host.js';
import { Refusal, answering, chars, lineId, cardOn, addLine, sentBefore, wroteFromKilnAfter, dropLine, askedLine, hasAsked, tellAsked, clearNextStep, cardFieldsOf, operatorTimeZone } from './customer-card.js';

export const SUBJECT_MAX = 200;
export const NOTE_MAX = 5000;
/** A second note to the same person from Kiln waits this long. */
export const SEND_GAP_MS = 10 * 1000;
const SEND_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const WORDS_MAX = 280;

/** Every draft, in the order the compose dialog lists them, with the few words it puts on each. */
export const DRAFTS = Object.freeze([
  ['blank', 'A blank note'],
  ['say_hello', 'Say hello'],
  ['not_set_up', 'Not set up yet'],
  ['no_site_last', 'Still want to try Kiln?'],
  ['copied_for_you', 'Your site is copied in'],
  ['stuck_setup', 'Stuck in set-up'],
  ['not_published', 'Try one change'],
  ['first_publish', 'First change is live'],
  ['invite', 'Let someone else edit'],
  ['trial_ending', 'Trial ending'],
  ['trial_ended', 'Trial ended: what stopped you'],
  ['site_taken_off', 'Took their site off: why'],
  ['cancel_why', 'Cancelled: why'],
  ['more_days_given', '7 more days added'],
  ['come_back', 'Come back, with a reason'],
  ['check_in', 'Check in'],
  ['payment_failed', 'Payment failed'],
  ['thank_you_paid', 'Thank you for subscribing'],
  ['paid_month', 'A month in'],
  ['its_live', 'What you asked for is live'],
  ['move_step_left', 'One step left to publish from their host'],
  ['move_done', 'Now published by their host'],
  ['signin_changed', 'A way to sign in was added or removed'],
].map(Object.freeze));
export const DRAFT_KINDS = Object.freeze(DRAFTS.map(([kind]) => kind));

const oneLine = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
/**
 * Text a person typed (a name, a site's name) as plain letters on one line, for filling into a note, a draft or
 * the operator's alerts: control characters (C0 and C1) become a space; zero-width characters (U+200B to U+200F,
 * U+2060 to U+2064, U+FEFF, and the blanks U+2800 and U+3164 that show as nothing) and the ones that change the direction of text (U+202A to U+202E, U+2066 to U+2069)
 * are taken out; runs of whitespace become one space. What is stored is not changed.
 */
export function plainName(v) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/[\u200b-\u200f\u2060-\u2064\ufeff\u202a-\u202e\u2066-\u2069\u2800\u3164]+/g, '').replace(/\s+/g, ' ').trim();
}
const cutTo = (s, max) => (chars(s) > max ? Array.from(s).slice(0, max).join('') : s);
/** The first word of a name, or nothing: an address or a handle is not a name to greet by. */
export function firstName(name) {
  const first = plainName(name).split(' ')[0] || '';
  return first && !/[@<>]/.test(first) ? cutTo(first, 40) : '';
}
/** The operator's name as the service is told it: one line, nothing a mail header could be bent with. */
export const operatorName = (env) => cutTo(oneLine(String(env?.OPERATOR_NAME || '').replace(/[<>"]+/g, ' ')), 80);

/**
 * The drafts the automatic notes use (auto-notes.js AUTO_NOTES). Their words
 * are the operator's own voice: they greet "Hi Ada!" ("Hi there!" without a
 * name; a few quieter ones "Hi Ada," and "Hi there,"), and are signed with the
 * operator's full name and "Kiln" on the line below. The other drafts greet
 * "Hi Ada," ("Hi," without a name) and are signed with the operator's first name.
 */
/** The closing line above the signature of each automatic note (the wording page, third version): for somebody new, at the trial's end, for a paying customer. */
export const CLOSINGS = Object.freeze({
  new: 'Thanks again for taking the time to explore Kiln!',
  trial: 'Thank you for trying Kiln!',
  paid: 'Thank you for being a Kiln customer!',
  interest: 'Thank you for your interest in Kiln!',
});
export const VOICED = Object.freeze(['say_hello', 'not_set_up', 'no_site_last', 'stuck_setup', 'not_published', 'first_publish', 'invite',
  'trial_ended', 'thank_you_paid', 'paid_month', 'check_in', 'cancel_why', 'site_taken_off', 'more_days_given', 'move_step_left', 'move_done', 'signin_changed']);

/**
 * One draft: { subject, text }, or null for a kind that is not a draft.
 * `facts`: { first, operator, operator_name, site_label, editor_link, day, paid_until,
 * free_cancel, free_until, stops_day, card_note_day, editing_off, price, dashboard, published, hosted, told,
 * asked, removed_site, auto }. `first` is the person's first name, `operator` the operator's first
 * name and `operator_name` their full name (the note is unsigned without
 * either). `auto`: the note goes by itself, so the lines only the compose
 * dialog adds are left out. Parts only the operator can fill stay in square
 * brackets.
 */
export function draftFor(kind, facts = {}) {
  if (!DRAFT_KINDS.includes(kind)) return null;
  const f = facts || {};
  const hi = f.first ? `Hi ${f.first},` : 'Hi,';
  const hey = f.first ? `Hi ${f.first}!` : 'Hi there!';
  const heyQuiet = f.first ? `Hi ${f.first},` : 'Hi there,';
  const me = f.operator || null;
  const site = f.site_label || 'your site';
  const Site = f.site_label || 'Your site';
  const price = f.price || '$4.99';
  const dashboard = f.dashboard || 'your dashboard';
  // "Words:" with the account page's link on the next line, or the words with a full stop when there is no link.
  const toLink = (words) => (f.dashboard ? `${words}:\n${f.dashboard}` : `${words}.`);
  const { new: NEW, trial: TRIAL, paid: PAID } = CLOSINGS;
  const said = (words, blank) => `"${words ? cutTo(oneLine(words), WORDS_MAX) : blank}"`;
  const made = {
    blank: () => ['', [hi, '']],
    say_hello: () => ['Welcome to Kiln!', [hey,
      me ? `This is ${me}, the founder of Kiln. Thank you for signing up!` : 'Thank you for signing up for Kiln!',
      'I\'d love to hear what you\'re hoping to do with Kiln. Knowing that helps me make sure it works well for you.',
      toLink('When you\'re ready, the wizard on your Kiln account page will guide you through adding your site'),
      'If you have any questions along the way, please reply to this email. It comes straight to me.'], NEW],
    not_set_up: () => ['Adding your site to Kiln', [hey,
      'I noticed you haven\'t added your site to Kiln yet, so I wanted to make sure you have what you need.',
      toLink('On your Kiln account page, there\'s a wizard that will guide you through the steps to add your site'),
      'We\'re also happy to offer free setup. On that page, choose "Have us set it up for you" and enter your site\'s address. We\'ll make a copy of your site\'s pages in Kiln, get it ready for you to edit, and email you as soon as it\'s ready, usually within a few minutes.'], NEW],
    no_site_last: () => ['Your Kiln account', [heyQuiet,
      toLink('I wanted to follow up one last time about adding your site to Kiln. If you\'d still like to try it, everything is ready for you on your Kiln account page'),
      'If now isn\'t the right time, we understand, and I won\'t send more reminders about it. If something about Kiln wasn\'t what you expected, I\'d be grateful to hear what it was.'], CLOSINGS.interest],
    stuck_setup: () => [`Finishing the set-up of ${site}`, [hey,
      `I see that you added ${site} to Kiln, but its set-up isn't finished yet, so it can't be edited.`,
      toLink('To finish, open your Kiln account page and press Finish set-up on the site\'s row'),
      'If you ran into trouble setting it up, please reply to this email and tell me what you saw. I\'ll help you get it working.'], NEW],
    not_published: () => [`Making your first change on ${site}`, [hey,
      // In the compose dialog, somebody whose editor was opened is asked where it got stuck instead.
      ...(!f.auto && Number(f.editor_days) > 0 ? [`I can see the editor was opened on ${site}, and nothing was published. Where did it get stuck? One line is plenty.`] : [
        `${Site} is set up in Kiln and ready to edit.`,
        toLink(`The best way to see how Kiln works is to make one small change. Open ${site} from your Kiln account page, click on any text on the page, change a word, and press Publish`)]),
      'If anything doesn\'t look right, or you\'re not sure where to start, please reply and let me know. I\'m glad to help!'], NEW],
    first_publish: () => ['Your first change is live', [hey,
      `I saw that your first change on ${site} is live. Thank you for giving Kiln a real try!`,
      'You can change any text or picture the same way. If you come across something you can\'t change, or anything that doesn\'t work as you\'d expect, please tell me. Those are exactly the things I want to fix.',
      ...(f.hosted ? [`When you'd like to use your own domain for ${site}, please reply and I'll walk you through it.`] : [])], NEW],
    invite: () => [`Inviting someone to edit ${site}`, [hey,
      `When you signed up, you mentioned that other people will be editing ${site}. When you're ready to bring them in, open the Kiln menu on your site and choose People & access. They can sign in with Google or with a link sent to their email, so they don't need a GitHub account.`,
      'If you\'d like help setting this up, please reply to this email and let me know how I can help.'], NEW],
    cancel_why: () => ['Your Kiln subscription', [heyQuiet,
      f.free_cancel
        ? `I saw that you cancelled your Kiln subscription for ${site}. No charge was made, and your site will keep working until your free days end${f.free_until ? ` on ${f.free_until}` : ''}.`
        : `I saw that you cancelled your Kiln subscription for ${site}. You're paid up until ${f.paid_until || 'the end of your billing period'}, and everything will keep working until then.`,
      'Would you tell me what led you to cancel? A short answer is plenty, and it helps me understand what to improve. Please reply to this email whenever you have a minute.'], f.free_cancel ? TRIAL : PAID],
    trial_ending: () => (f.published
      ? ['2 days left on your trial', [hi,
        `You've published changes with Kiln. Your trial ends ${f.day ? `on ${f.day}` : 'soon'}.`,
        `To keep editing, it's ${price} a month for this site: ${dashboard}`,
        'Need longer to decide? Reply "more time" and I\'ll add a week.']]
      : ['Need more time?', [hi,
        `Your trial ends ${f.day ? `on ${f.day}` : 'soon'}, and it looks like you haven't published a change yet. That's fine.`,
        'If you need more time, reply and I\'ll add a week. If something got in the way, tell me what, and I\'ll help.']]),
    trial_ended: () => ['A question about your Kiln trial', [hey,
      `${me ? `This is ${me} from Kiln. ` : ''}Your free trial for ${site} ended a couple of days ago, and I'd like to understand what didn't work for you. Was it the set-up, something you needed that wasn't there, the price, or simply the timing?`,
      'Any answer, even a few words, helps me improve Kiln.',
      'And if you\'d like more time to try it, please reply to this email and I\'ll switch your trial back on for another week.'], TRIAL],
    site_taken_off: () => [`${f.removed_site || 'Your site'} and Kiln`, [heyQuiet,
      `Yesterday, ${f.removed_site || 'your site'} was removed from Kiln, and I wanted to ask whether something went wrong. If it did, I'd like to know so I can fix it. Please reply to this email and let me know.`], TRIAL],
    more_days_given: () => ['Your trial has been extended', [hey,
      `As you asked, I've switched your free trial for ${site} back on. It now runs ${f.day ? `until ${f.day}` : 'for another week'}, and you can edit your site again.`,
      'If there\'s anything I can help with while you try it, please reply to this email and let me know.'], NEW],
    copied_for_you: () => ['Your site is in Kiln', [hi,
      `I've copied ${f.copied_from || site} into Kiln for you. It is on your dashboard: ${dashboard}`,
      'Open it, click any outlined words, change them and press Publish. If anything came across wrong, reply and tell me.']],
    come_back: () => ['You were right about [the thing]', [hi,
      `When your Kiln trial ended, you told me ${said(f.told, '[what they told you]')}. I've fixed that: [what changed].`,
      `If you'd like to try again, reply and I'll turn your trial back on for 7 days. Sign in at ${dashboard} and it's all where you left it.`,
      'Either way, thanks for telling me. It made Kiln better.']],
    check_in: () => [`Checking in about ${site}`, [hey,
      `It's been a while since you were last in Kiln, so I wanted to check that everything is working the way you need for ${site}.`,
      'If something is getting in the way, or there\'s a change you\'d like help with, please reply to this email and let me know how I can help.'], PAID],
    // `card_note_day`: Kiln's own email about it went that day (card-failed.js), so this one follows it up. `editing_off`: the days ran out.
    payment_failed: () => (f.card_note_day ? ['Your Kiln payment still hasn\'t gone through', [hi,
      `We emailed you on ${f.card_note_day} because the last charge for ${site} didn't go through. It still hasn't${f.editing_off ? ', and editing is off until a payment goes through' : f.stops_day ? `, and editing stops on ${f.stops_day} unless a later one does` : ''}.`,
      `To pay with a new card, press Update the card on the site's row on your Kiln account page: ${dashboard}`,
      CARD_STEPS,
      'If something else is going on, reply and tell me.']] : ['Your Kiln payment didn\'t go through', [hi,
      `The last charge for ${site} didn't go through${f.stops_day ? `, and editing stops on ${f.stops_day} unless a later one does` : ''}.`,
      `To pay with a new card, press Update the card on the site's row on your Kiln account page: ${dashboard}`,
      CARD_STEPS,
      'If something else is going on, reply and tell me.']]),
    thank_you_paid: () => ['Thank you!', [hey,
      `I saw that you subscribed to Kiln for ${site}, and I wanted to thank you personally. It means a lot to have you as a customer.`,
      'If anything is ever confusing, slow, or missing, please reply to any of our emails. They come straight to me.'], PAID],
    paid_month: () => ['Your first month with Kiln', [hey,
      `You've been using Kiln for ${site} for a month now, and I have one question, if you have a moment: what's one thing Kiln could do better for you?`,
      'Your answer comes straight to me and helps decide what I work on next. Please reply to this email whenever you have a minute.'], PAID],
    // OWN_HOST_MOVE (S3b). `f.move` (person's own_move): the host's name, the repository, the step left, where the files
    // are, the day the temporary address stops, the host's address and the last day of the overlap. Without it the
    // words keep parts in square brackets, so the note is never sent and has no template.
    move_step_left: () => (!f.move?.host || !f.move?.step ? [`One step left to publish ${site} from [their host]`, [hey, '[The step left.]']]
      : [`One step left to publish ${site} from ${f.move.host}`, [hey,
        `Thank you for subscribing to Kiln Cloud for ${site}. Your site is still up at its temporary address, and there is one step left before ${f.move.host} publishes it from your GitHub: ${f.move.step}.`,
        toLink('The steps on your Kiln account page will guide you through it'),
        'If anything is unclear, please reply to this email and let me know how I can help.'], PAID]),
    move_done: () => (!f.move?.host || !f.move?.repo || !f.move?.address || !f.move?.until_day ? [`${Site} is now published by [their host]`, [hey, '[Where it is now.]']]
      : [`${Site} is now published by ${f.move.host}`, [hey,
        `Your site has moved. ${Site}'s files are now in your GitHub repository ${f.move.repo}, and ${f.move.host} publishes the site at ${f.move.address}. Each edit you save in Kiln goes to that repository, and ${f.move.host} usually has it on the web within a minute.`,
        `The temporary address will keep showing the copy until ${f.move.until_day}, and after that it sends visitors to your new address for 30 days.`,
        'From now on, please sign in to the editor with your GitHub account.',
        'If anything looks different from what you expect, please reply to this email and let me know how I can help.'], PAID]),
    // Review L6: a way to sign in was added to the account or taken off it. `f.signin.changes`: [{ change: added|removed,
    // way (signin-notice.js wayWord), when }]. Without them the words keep a part in square brackets: never sent, no template.
    signin_changed: () => {
      const c = f.signin?.changes || [];
      if (!c.length) return ['A way to sign in to your Kiln account changed', [heyQuiet, '[What changed, and when.]']];
      const adds = c.filter(x => x.change === 'added').length, offs = c.length - adds;
      const said = (x) => `${x.way} was ${x.change === 'added' ? 'added as a way to sign in' : 'removed as a way to sign in'}`;
      const first = c.length === 1
        ? `We're writing to let you know that ${said(c[0])} to your Kiln account on ${c[0].when}.`
        : `We're writing to let you know about these changes to the ways to sign in to your Kiln account:\n${c.map(x => `- ${said(x)} on ${x.when}`).join('\n')}`;
      const you = adds && offs ? 'made these changes' : adds ? (adds === 1 ? 'added it' : 'added them') : (offs === 1 ? 'removed it' : 'removed them');
      return [adds && !offs ? (adds === 1 ? 'A new way to sign in was added to your Kiln account' : 'New ways to sign in were added to your Kiln account')
        : offs && !adds ? (offs === 1 ? 'A way to sign in was removed from your Kiln account' : 'Ways to sign in were removed from your Kiln account')
          : 'The ways to sign in to your Kiln account changed', [heyQuiet,
        first,
        `If you ${you}, there is nothing else you need to do.`,
        'If you did not, please reply to this email or write to hello@kilncms.com right away, and we will help you secure your account.',
        toLink('You can see every way to sign in, and remove any you do not recognize, on your Kiln account page')], 'Thank you for using Kiln!'];
    },
    its_live: () => ['What you asked for is live', [hi,
      `You asked: ${said(f.asked, '[their words]')}. It's live now: [what changed, in a sentence].`,
      '[What they need to do to get it, if anything.]',
      'Thanks for asking. It made Kiln better.']],
  }[kind];
  const [subject, paragraphs, closing = null] = made();
  // In the compose dialog, somebody who said another person will edit the site is asked about that person, in the notes about getting going.
  const more = !f.auto && f.editors === 'someone_else' && ['say_hello', 'not_set_up', 'check_in'].includes(kind) ? ['You said someone else will edit the site. Is anything waiting on them?'] : [];
  const voiced = VOICED.includes(kind);
  const name = voiced ? f.operator_name || f.operator : f.operator;
  const signed = name ? [voiced ? `${name}\nKiln` : name] : [];
  return { subject, text: [...paragraphs, ...more, ...(closing ? [closing] : []), ...signed].join('\n\n') };
}

/** How a note goes out from here: { ok, email, name, replyTo, from }. `ok` is false when it cannot. */
function sender(env) {
  const email = mailAddress(env?.OPERATOR_MAIL_FROM) || mailAddress(env?.CUSTOMER_MAIL_FROM);
  const bound = !!(env && env.NOTIFY && typeof env.NOTIFY.send === 'function');
  const name = operatorName(env) || 'Kiln';
  return { ok: bound && !!email && cardOn(env), email, name, replyTo: mailAddress(env?.CUSTOMER_MAIL_REPLY_TO) || email, from: email ? `${name} <${email}>` : null };
}

/** The overview's `write`: whether a note can be sent from here, as whom, and the operator's name (null when none is set). */
export function writeSetup(env) {
  const mail = sender(env);
  return { send: mail.ok, from: mail.ok ? mail.from : null, name: operatorName(env) || null };
}

const SITE_HOST = (origin) => { try { return new URL(origin).host; } catch { return null; } };

/** The account a note is for: who they are, the one address Kiln may write to, and their sites, newest first. */
async function person(env, id) {
  const account = typeof id === 'string' && id && id.length <= 120 ? id : null;
  if (!account) throw new Refusal('There is no such account.', 'no_such_account');
  const address = await addressSql(env);
  let row = null;
  // `name` came with a later migration: a database it has not reached is asked without it.
  try { row = await env.kiln_cloud.prepare(`SELECT a.id, a.github_login, a.name, ${address} FROM accounts a WHERE a.id = ?`).bind(account).first(); }
  catch { row = await env.kiln_cloud.prepare(`SELECT a.id, a.github_login, NULL AS name, ${address} FROM accounts a WHERE a.id = ?`).bind(account).first(); }
  if (!row) throw new Refusal('There is no such account.', 'no_such_account');
  const sites = (await env.kiln_cloud.prepare('SELECT * FROM sites WHERE account_id = ? ORDER BY created_at DESC, id').bind(account).all())?.results || [];
  // What the person said at their first sign-in, the days each site's editor was opened in the last 30, and the
  // addresses the operator copied in for them. Each is read only while its piece is on (engage.js), and is
  // null on a database the piece has not reached.
  const db = env.kiln_cloud;
  let said = null, opened = null, copied = null;
  if (firstQuestionsOn(env)) {
    try { const a = await db.prepare('SELECT site_now, editors FROM accounts WHERE id = ?').bind(account).first(); said = { site_now: a?.site_now || null, editors: a?.editors || null }; } catch { said = null; }
  }
  if (editorDaysOn(env)) {
    try {
      opened = {};
      const days = await db.prepare('SELECT site_id, COUNT(*) AS n FROM editor_days WHERE at > ? AND site_id IN (SELECT id FROM sites WHERE account_id = ?) GROUP BY site_id').bind(Date.now() - 30 * 86400 * 1000, account).all();
      for (const r of days?.results || []) opened[r.site_id] = Number(r.n) || 0;
    } catch { opened = null; }
  }
  if (operatorCopyOn(env)) {
    try {
      copied = {};
      const made = await db.prepare('SELECT site_id, address FROM conversions WHERE account_id = ? AND by_operator = 1 ORDER BY created_at').bind(account).all();
      for (const r of made?.results || []) copied[r.site_id] = r.address;
    } catch { copied = null; }
  }
  // OWN_HOST_MOVE (S3b): where a move to the person's own host stands, for the notes about it (moveNoteFacts). Only
  // while the switch is on for the account and only on a site in a move; off reads nothing.
  if (ownHostMoveMode(env) !== 'off' && sites.some(s => s.move_state === 'waiting' || s.move_state === 'done') && await ownHostMoveFor(env, account)) {
    try {
      const moves = new Map(((await db.prepare('SELECT site_id, step, repo, host_origin, copy_commit, done_at FROM own_moves WHERE account_id = ?').bind(account).all())?.results || []).map(m => [m.site_id, m]));
      for (const s of sites) if (s.move_state === 'waiting' || s.move_state === 'done') s.own_move = moveNoteFacts(s, moves.get(s.id) || null, operatorTimeZone(env));
    } catch { /* no facts: the notes about the move keep their square brackets and do not go */ }
  }
  // When Kiln emailed them by itself about a payment that failed (card-failed.js), so a note about it follows that one up.
  if (sites.some(s => s.status === 'past_due')) {
    const sent = await cardNotesSent(env);
    for (const s of sites) { const at = cardNoteAt(s, sent); if (at) s.card_note_at = at; }
  }
  // What is known of sites this account no longer has (past-sites.js): null for one that has never had a site.
  const past = (await pastSites(env, { account })).get(account) || null;
  return { id: row.id, login: row.github_login || null, name: row.name || null, address: mailAddress(row.email), sites, said, opened, copied, past };
}

const MOVE_DAY_MS = 86400 * 1000;
const bareOrigin = (o) => String(o || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '') || null;
/** What the notes about a move say (S3b), from the site's row and its own_moves row (null before the move started). `timeZone`: the operator's. */
export function moveNoteFacts(site, m, timeZone) {
  const host = ownHostName(site.own_host);
  const repo = m?.repo && ['install', 'copying', 'host', 'checking', 'done'].includes(m.step) ? m.repo : null;
  const there = repo || 'your new repository';
  const step = !m || m.step === 'github' ? 'connecting your GitHub account, so we can move the site\'s files into it'
    : m.step === 'repo' ? 'making an empty repository on GitHub for the site\'s files'
      : m.step === 'install' ? `adding our app to ${there}`
        : m.step === 'copying' ? `pressing Carry on, so we finish copying the site's files to ${there}`
          : `connecting ${host} to the repository ${there}`;
  const waiting = Number(site.move_waiting_at) || 0;
  const done = Number(m?.done_at) || 0;
  return {
    state: site.move_state, host, repo, step,
    files_moved: !!(m && (m.copy_commit || ['host', 'checking', 'done'].includes(m.step))),
    stops_day: waiting ? dayWords(waiting + MOVE_WAIT_DAYS * MOVE_DAY_MS, timeZone) : null,
    address: site.move_state === 'done' ? bareOrigin(m?.host_origin) : null,
    until_day: done ? dayWords(done + MOVE_OVERLAP_DAYS * MOVE_DAY_MS, timeZone) : null,
  };
}

/** The site a note is about: the one named, which has to be this account's, else their newest that is not closed, else their newest. */
function siteFor(who, id) {
  if (id === undefined || id === null || id === '') return who.sites.find(s => s.status !== 'canceled') || who.sites[0] || null;
  const site = typeof id === 'string' ? who.sites.find(s => s.id === id) : null;
  if (!site) throw new Refusal('That site is not one of this account\'s.', 'not_their_site');
  return site;
}

/** What a draft is filled from, for one person and one of their sites. */
function factsFor(env, who, site, { trialDays, dashboard, told = null, asked = null }) {
  const freeDaysEnd = site && !subscriptionOf(site) && Number(site.created_at) ? trialEndsAt(site.created_at, trialDays) : null;
  const origin = site?.origin ? String(site.origin).replace(/\/+$/, '') : null;
  // Cancelled during the free days with a card added early, before any charge: nothing was paid, so no paid-until day.
  const freeCancel = neverCharged(site, Number(trialDays) || 7);
  const dayOf = (ms) => dayWords(Number(ms), operatorTimeZone(env));   // every day in a draft is the operator's day, as in the list beside it and in Kiln's own emails
  return {
    first: firstName(who.name) || null,
    operator: firstName(operatorName(env)) || null,
    operator_name: operatorName(env) || null,
    site_label: site ? plainName(site.name) || site.repo || SITE_HOST(site.origin) || site.id : null,
    site_origin: origin,
    // Where the editor opens: on the site itself when its files are on GitHub, from the dashboard when Kiln keeps them.
    editor_link: site ? (site.kept || !origin ? dashboard : `${origin}/kiln`) : null,
    day: freeDaysEnd ? dayOf(freeDaysEnd) : null,
    stops_day: site?.status === 'past_due' && Number(site.access_until) ? dayOf(site.access_until) : null,
    ...(site?.card_note_at ? { card_note_day: dayOf(site.card_note_at), editing_off: Number(site.access_until) <= Date.now() } : {}),
    // The last day a cancelled site is paid for (its `access_until`), for the note that asks why they cancelled.
    paid_until: !freeCancel && site?.status === 'canceled' && Number(site.access_until) ? dayOf(site.access_until) : null,
    // For such a site instead: the day its free days end (its `access_until`), and the note says no charge was made.
    free_cancel: freeCancel, free_until: freeCancel ? dayOf(site.access_until) : null,
    price: site?.plan === 'managed' ? '$14.99' : '$4.99',
    dashboard,
    published: !!site?.last_publish,
    hosted: !!(site && (site.kept || site.plan === 'managed')),
    told, asked,
    // Each of these is there only while its piece is on: what they said at first sign-in, the editor's days and the publishes, a copy the operator made.
    ...(who.said ? { site_now: who.said.site_now, editors: who.said.editors } : {}),
    ...(who.opened ? { editor_days: site ? who.opened[site.id] || 0 : 0, publishes: Number(site?.publishes) || 0 } : {}),
    ...(site && who.copied?.[site.id] ? { copied_from: who.copied[site.id] } : {}),
    // A move to the person's own host (S3b): only on a site in one, while the switch is on for the account.
    ...(site?.own_move ? { move: site.own_move } : {}),
    // The name of the last site the person took off Kiln, where it is known, for somebody who has none left.
    ...(!who.sites.length && who.past?.taken_off?.name ? { removed_site: who.past.taken_off.name } : {}),
  };
}

/** The drafts that make sense for this person and site, and always the one asked for. */
function kindsFor(who, site, { kind, asked }) {
  const on = new Set(['blank', 'say_hello', 'check_in', kind]);
  // "Not set up yet" is for somebody who has never had a site; somebody who took theirs off is asked why instead.
  if (!who.sites.length && !who.past) on.add('not_set_up');
  if (!who.sites.length && who.past?.taken_off) on.add('site_taken_off');
  if (asked) on.add('its_live');
  if (site && who.copied?.[site.id]) on.add('copied_for_you');   // the operator copied this site in for them
  if (site) {
    const paidFor = !!subscriptionOf(site);
    const open = site.status !== 'canceled';
    const ready = !!(site.firstpass_at || site.kept || site.last_publish);
    if (open && !ready) on.add('stuck_setup');
    if (open && ready && !site.last_publish) on.add('not_published');
    if (site.last_publish) on.add('first_publish');
    if (site.status === 'trialing' && !paidFor) on.add('trial_ending');
    if (site.status === 'canceled' && !paidFor && !Number(site.access_until)) on.add('trial_ended');
    if (site.status === 'canceled') on.add('come_back');
    if (site.status === 'past_due') on.add('payment_failed');
    if ((site.status === 'active' || site.status === 'past_due') && paidFor) { on.add('thank_you_paid'); on.add('paid_month'); }
  }
  return DRAFTS.filter(([k]) => on.has(k)).map(([k, label]) => ({ kind: k, label }));
}

/**
 * GET /admin/cloud/write?account=&site=&kind=&about_log_id=: the draft of one note.
 * `to` is the account's address, or null when Kiln has none (then nothing
 * can be sent, only logged). `about_log_id` (the name the send takes too;
 * `about` is read as the same thing) is the number of something they asked
 * for: its words go into the draft. What the person said on leaving (the
 * card's left_note) is the only thing a draft quotes as said on leaving:
 * what they came for was said on another day, and with no leaving note the
 * draft keeps its square brackets for the operator to fill.
 */
export function writePage(env, params, { trialDays = 7, dashboard = '' } = {}) {
  return answering(async () => {
    const who = await person(env, params.get('account'));
    const kind = params.get('kind') || 'blank';
    if (!DRAFT_KINDS.includes(kind)) throw new Refusal('That is not one of the notes.', 'bad_kind');
    const site = siteFor(who, params.get('site'));
    const about = params.get('about_log_id') || params.get('about');
    const line = about ? await askedLine(env, who.id, lineId(about)) : null;
    if (about && !line) throw new Refusal('That is not something this person asked for.', 'bad_line');
    const card = await cardFieldsOf(env, who.id);
    const facts = factsFor(env, who, site, { trialDays, dashboard, told: card.left_note || null, asked: line?.text || null });
    const mail = sender(env);
    return {
      ok: true, recording: true, to: who.address, login: who.login, can_send: mail.ok && !!who.address,
      from: mail.ok ? mail.from : null, reply_to: mail.ok ? mail.replyTo : null,
      kind, kinds: kindsFor(who, site, { kind, asked: !!line || await hasAsked(env, who.id) }),
      ...draftFor(kind, facts), facts, site_id: site ? site.id : null,
    };
  });
}

const ALREADY = () => new Refusal('That note was already sent.', 'already_sent', 409);

/** The line of a note that did not go is taken away again, tried twice. False when it is still there. */
async function takeBack(env, id) {
  for (let tries = 0; tries < 2; tries++) {
    try { await dropLine(env, id); return true; }
    catch (gone) { if (tries) console.warn(JSON.stringify({ evt: 'operator_note_line_kept', detail: String(gone?.message || gone).slice(0, 160) })); }
  }
  return false;
}

/**
 * POST /admin/cloud/write: { account_id, site_id?, kind, subject, text, send_id, via, about_log_id?, clear_next_step? }.
 * via "kiln": one plain-text email to the account's address, then the two
 * lines. via "mail": the operator sent it themselves, or reached the person
 * some other way; the two lines only, and no address is needed.
 * `about_log_id`: the note tells the person about something they asked for,
 * and its line is marked told. `clear_next_step: true`: the note was the
 * next step on the person's card, which is cleared with its day.
 * Everything is checked before anything is written or sent, in this order:
 * the request, the ten seconds, the line (the database takes a `send_id`
 * once), the send, the activity line. Anything that fails between the line
 * and a send that worked takes the line away again and answers 502; the log
 * keeps the whole note, subject and text.
 */
export function writeNote(env, body, { now = Date.now() } = {}) {
  return answering(async () => {
    const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    const who = await person(env, b.account_id);
    const site = b.site_id === undefined || b.site_id === null || b.site_id === '' ? null : siteFor(who, b.site_id);
    if (!DRAFT_KINDS.includes(b.kind)) throw new Refusal('That is not one of the notes.', 'bad_kind');
    if (b.via !== 'kiln' && b.via !== 'mail') throw new Refusal('A note is sent from Kiln or from your own mail.', 'bad_via');
    if ((b.subject !== undefined && typeof b.subject !== 'string') || (b.text !== undefined && typeof b.text !== 'string')) throw new Refusal('The subject and the note have to be text.', 'not_text');
    const subject = String(b.subject ?? '').replace(/[\r\n]+/g, ' ').trim();
    const text = String(b.text ?? '');
    if (!subject) throw new Refusal('Give the note a subject first.', 'no_subject');
    if (!text.trim()) throw new Refusal('Write the note first.', 'no_text');
    if (chars(subject) > SUBJECT_MAX) throw new Refusal(`The subject can be at most ${SUBJECT_MAX} characters.`, 'too_long');
    if (chars(text) > NOTE_MAX) throw new Refusal(`A note can be at most ${NOTE_MAX.toLocaleString('en-US')} characters.`, 'too_long');
    if (typeof b.send_id !== 'string' || !SEND_ID_RE.test(b.send_id)) throw new Refusal('This note has no number of its own. Close it, open it again and send it from there.', 'bad_send_id');
    const about = b.about_log_id === undefined || b.about_log_id === null || b.about_log_id === '' ? null : await askedLine(env, who.id, lineId(b.about_log_id));
    if (!about && !(b.about_log_id === undefined || b.about_log_id === null || b.about_log_id === '')) throw new Refusal('That is not something this person asked for.', 'bad_line');
    if (b.clear_next_step !== undefined && typeof b.clear_next_step !== 'boolean') throw new Refusal('Whether the next step is done is true or false.', 'bad_clear_next_step');
    const fromKiln = b.via === 'kiln';
    const mail = sender(env);
    if (fromKiln && !who.address) throw new Refusal('Kiln has no address for this person, so nothing can be sent from here.', 'no_address');
    if (fromKiln && !mail.ok) throw new Refusal('Sending from Kiln is not set up on this service. Send the note from your own mail, then say that you sent it.', 'sending_not_set_up', 503);

    if (await sentBefore(env, b.send_id)) throw ALREADY();
    if (fromKiln && await wroteFromKilnAfter(env, who.id, now - SEND_GAP_MS)) throw ALREADY();
    let line;
    try { line = await addLine(env, { account_id: who.id, site_id: site ? site.id : null, kind: 'wrote', text: `${subject}\n\n${text}`, by: 'operator', via: b.via, send_key: b.send_id, at: now }); }
    catch (e) { if (await sentBefore(env, b.send_id)) throw ALREADY(); throw e; }   // the same press, twice at once

    if (fromKiln) {
      // From the line to a send that worked, whatever goes wrong takes the line away again:
      // nothing is recorded as sent that did not go.
      let earlier = null, failed = null;
      try {
        // Two different notes to one person in the same moment: the one written first stands.
        earlier = await wroteFromKilnAfter(env, who.id, now - SEND_GAP_MS, { before: line.id });
        if (!earlier) await env.NOTIFY.send({ to: who.address, from: { email: mail.email, name: mail.name }, replyTo: mail.replyTo, subject, text: `${text}\n\n${POSTAL}` });
      } catch (e) { failed = e; }
      if (earlier || failed) {
        if (failed) console.warn(JSON.stringify({ evt: 'operator_note_not_sent', err: String(failed?.message || failed).slice(0, 200) }));
        if (!await takeBack(env, line.id)) throw new Refusal('Kiln could not take back the line that says this note went. Remove that line from the person\'s log, then try again.', 'line_kept', 500);
        if (earlier) throw ALREADY();
        throw new Refusal('The note could not be sent just now. Nothing went out and nothing was logged. Try again in a minute, or send it from your own mail.', 'send_failed', 502);
      }
    }
    // The note has gone (or the operator says it has): what follows only records it, and never fails the answer.
    await noteActivity(env, { account_id: who.id, site_id: site ? site.id : null, kind: 'operator_wrote', by: 'operator', detail: { mail: 'personal', way: b.via }, at: now });
    let told = null;
    if (about) { try { told = await tellAsked(env, who.id, about.id, now); } catch (e) { console.warn(JSON.stringify({ evt: 'customer_log_not_written', detail: String(e?.message || e).slice(0, 160) })); } }
    let cleared = false;
    if (b.clear_next_step === true) { try { await clearNextStep(env, who.id, now); cleared = true; } catch (e) { console.warn(JSON.stringify({ evt: 'customer_card_not_written', detail: String(e?.message || e).slice(0, 160) })); } }
    return { ok: true, sent: fromKiln, line, ...(told ? { told } : {}), ...(cleared ? { next_step_cleared: true } : {}) };
  });
}

/** For the automatic notes (auto-notes.js): the same person and the same facts a draft is filled from here. */
export { person as notePerson, factsFor as noteFacts };
