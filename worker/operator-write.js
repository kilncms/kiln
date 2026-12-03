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
import { mailAddress, addressSql, dayWords, trialEndsAt } from './mail.js';
import { pastSites } from './past-sites.js';
import { noteActivity } from './activity.js';
import { subscriptionOf } from './billing.js';
import { firstQuestionsOn, editorDaysOn, operatorCopyOn } from './engage.js';
import { Refusal, answering, chars, lineId, cardOn, addLine, sentBefore, wroteFromKilnAfter, dropLine, askedLine, hasAsked, tellAsked, clearNextStep, cardFieldsOf } from './customer-card.js';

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
].map(Object.freeze));
export const DRAFT_KINDS = Object.freeze(DRAFTS.map(([kind]) => kind));

const oneLine = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const cutTo = (s, max) => (chars(s) > max ? Array.from(s).slice(0, max).join('') : s);
/** The first word of a name, or nothing: an address or a handle is not a name to greet by. */
export function firstName(name) {
  const first = oneLine(name).split(' ')[0] || '';
  return first && !/[@<>]/.test(first) ? cutTo(first, 40) : '';
}
/** The operator's name as the service is told it: one line, nothing a mail header could be bent with. */
const operatorName = (env) => cutTo(oneLine(String(env?.OPERATOR_NAME || '').replace(/[<>"]+/g, ' ')), 80);

/**
 * One draft: { subject, text }, or null for a kind that is not a draft.
 * `facts`: { first, operator, site_label, editor_link, day, stops_day, price,
 * dashboard, published, hosted, told, asked, removed_site }. `first` is the person's first
 * name (the greeting is "Hi," without one), `operator` the operator's (the
 * note is signed with it, and unsigned without one). Parts only the operator
 * can fill stay in square brackets.
 */
export function draftFor(kind, facts = {}) {
  if (!DRAFT_KINDS.includes(kind)) return null;
  const f = facts || {};
  const hi = f.first ? `Hi ${f.first},` : 'Hi,';
  const site = f.site_label || 'your site';
  const Site = f.site_label || 'Your site';
  const price = f.price || '$4.99';
  const dashboard = f.dashboard || 'your dashboard';
  const said = (words, blank) => `"${words ? cutTo(oneLine(words), WORDS_MAX) : blank}"`;
  const made = {
    blank: () => ['', [hi, '']],
    say_hello: () => ['Question', [hi,
      `${f.operator ? `I'm ${f.operator}. ` : ''}I built Kiln, and I read every reply.`,
      'What made you sign up today, and what\'s the first thing you want to change on your site?',
      'If you send me your site\'s link, I\'ll set it up in Kiln for you.']],
    not_set_up: () => ['Want me to connect it?', [hi,
      'Your site isn\'t in Kiln yet. That step trips people up.',
      'Reply with your site\'s address or GitHub repository and I\'ll set it up for you.']],
    no_site_last: () => ['Still want to try Kiln?', [hi,
      'Still want to try Kiln on your site? Reply with its address and it is set up for you.',
      'If not, no need to answer: this is the last note about it.']],
    stuck_setup: () => ['Want me to finish the set-up?', [hi,
      `${Site} is added to Kiln, but the set-up isn't finished, so nothing can be edited yet. That step trips people up.`,
      'Reply and I\'ll finish it for you.']],
    not_published: () => ['Try one change', [hi,
      Number(f.editor_days) > 0 ? `I can see the editor was opened on ${site}, and nothing was published. Where did it get stuck? One line is plenty.`
        : `${Site} is in Kiln. The quickest way to know if Kiln is for you: open it, click any heading, change a word, press Publish.`,
      ...(f.editor_link || f.dashboard ? [f.editor_link || f.dashboard] : []),
      'If anything looks wrong, reply and tell me what you see.']],
    first_publish: () => ['Your change is live', [hi,
      `Nice. Your change is live on ${site}.`,
      f.hosted ? `The next step is putting ${site} on your own domain. Reply and I'll walk you through it.`
        : 'Most people next swap a picture or fix the footer. Anything you couldn\'t change? Reply and tell me.']],
    invite: () => ['Letting someone else edit', [hi,
      `You said other people will edit ${site} too. To let them in, open ${site} on your dashboard and choose People & access: ${dashboard}`,
      'Add each person there. They sign in on their own and can edit, and you can take them off again at any time.',
      'If anything gets in the way, reply and tell me.']],
    cancel_why: () => ['Quick question', [hi,
      'What made you cancel? One line is plenty. I read every answer.']],
    trial_ending: () => (f.published
      ? ['2 days left on your trial', [hi,
        `You've published changes with Kiln. Your trial ends ${f.day ? `on ${f.day}` : 'soon'}.`,
        `To keep editing, it's ${price} a month for this site: ${dashboard}`,
        'Need longer to decide? Reply "more time" and I\'ll add a week.']]
      : ['Need more time?', [hi,
        `Your trial ends ${f.day ? `on ${f.day}` : 'soon'}, and it looks like you haven't published a change yet. That's fine.`,
        'If you need more time, reply and I\'ll add a week. If something got in the way, tell me what, and I\'ll help.']]),
    trial_ended: () => ['Quick question about Kiln', [hi,
      `Your Kiln trial for ${site} ended${f.day ? ` on ${f.day}` : ''}. I can see you ${f.published ? 'published changes' : 'added the site'}.`,
      ['What stopped you from keeping it? A number is plenty:', '1. I didn\'t get it set up', '2. It couldn\'t do something I needed (what?)', `3. Not worth ${price} a month to me`, '4. I got what I needed and was done', '5. Bad timing', '6. Something else'].join('\n'),
      'If you just need more time, reply "more" and I\'ll add 7 days.']],
    site_taken_off: () => ['Quick question about Kiln', [hi,
      `I saw ${f.removed_site || 'your site'} came off Kiln. What made you take it off? One line is plenty, and it helps me a lot.`]],
    more_days_given: () => [`7 more days for ${site}`, [hi,
      `I've added 7 more days for ${site}. Editing is back on${f.day ? ` until ${f.day}` : ''}.`,
      'If something got in your way the first time, reply and tell me. I read every reply.']],
    copied_for_you: () => ['Your site is in Kiln', [hi,
      `I've copied ${f.copied_from || site} into Kiln for you. It is on your dashboard: ${dashboard}`,
      'Open it, click any outlined words, change them and press Publish. If anything came across wrong, reply and tell me.']],
    come_back: () => ['You were right about [the thing]', [hi,
      `When your Kiln trial ended, you told me ${said(f.told, '[what they told you]')}. I've fixed that: [what changed].`,
      `If you'd like to try again, reply and I'll turn your trial back on for 7 days. Sign in at ${dashboard} and it's all where you left it.`,
      'Either way, thanks for telling me. It made Kiln better.']],
    check_in: () => ['How is it going with Kiln?', [hi,
      `How is ${site} going in Kiln? If something got in the way, tell me what, and I'll help.`]],
    payment_failed: () => ['Your Kiln payment didn\'t go through', [hi,
      `The last charge for ${site} didn't go through${f.stops_day ? `, and editing stops on ${f.stops_day} unless a later one does` : ''}.`,
      `You can update the card under Manage billing in your dashboard: ${dashboard}`,
      'If something else is going on, reply and tell me.']],
    thank_you_paid: () => ['Thank you', [hi,
      `Thank you for subscribing to Kiln for ${site}. I build Kiln myself, so it matters.`,
      'If anything is slow, confusing or missing, reply and tell me. I read every reply.']],
    paid_month: () => ['A month with Kiln', [hi,
      `You've had ${site} on Kiln for a month. What's one thing you wish it did better?`,
      'One line is plenty. I read every reply.']],
    its_live: () => ['What you asked for is live', [hi,
      `You asked: ${said(f.asked, '[their words]')}. It's live now: [what changed, in a sentence].`,
      '[What they need to do to get it, if anything.]',
      'Thanks for asking. It made Kiln better.']],
  }[kind];
  const [subject, paragraphs] = made();
  // Somebody who said another person will edit the site is asked about that person, in the notes about getting going.
  const more = f.editors === 'someone_else' && ['say_hello', 'not_set_up', 'check_in'].includes(kind) ? ['You said someone else will edit the site. Is anything waiting on them?'] : [];
  return { subject, text: [...paragraphs, ...more, ...(f.operator ? [f.operator] : [])].join('\n\n') };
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
  // What is known of sites this account no longer has (past-sites.js): null for one that has never had a site.
  const past = (await pastSites(env, { account })).get(account) || null;
  return { id: row.id, login: row.github_login || null, name: row.name || null, address: mailAddress(row.email), sites, said, opened, copied, past };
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
  return {
    first: firstName(who.name) || null,
    operator: firstName(operatorName(env)) || null,
    site_label: site ? site.name || site.repo || SITE_HOST(site.origin) || site.id : null,
    site_origin: origin,
    // Where the editor opens: on the site itself when its files are on GitHub, from the dashboard when Kiln keeps them.
    editor_link: site ? (site.kept || !origin ? dashboard : `${origin}/kiln`) : null,
    day: freeDaysEnd ? dayWords(freeDaysEnd) : null,
    stops_day: site?.status === 'past_due' && Number(site.access_until) ? dayWords(Number(site.access_until)) : null,
    price: site?.plan === 'managed' ? '$14.99' : '$4.99',
    dashboard,
    published: !!site?.last_publish,
    hosted: !!(site && (site.kept || site.plan === 'managed')),
    told, asked,
    // Each of these is there only while its piece is on: what they said at first sign-in, the editor's days and the publishes, a copy the operator made.
    ...(who.said ? { site_now: who.said.site_now, editors: who.said.editors } : {}),
    ...(who.opened ? { editor_days: site ? who.opened[site.id] || 0 : 0, publishes: Number(site?.publishes) || 0 } : {}),
    ...(site && who.copied?.[site.id] ? { copied_from: who.copied[site.id] } : {}),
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
        if (!earlier) await env.NOTIFY.send({ to: who.address, from: { email: mail.email, name: mail.name }, replyTo: mail.replyTo, subject, text });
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
