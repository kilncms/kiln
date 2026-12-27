/**
 * The few emails Kiln Cloud writes to a customer.
 *
 *   site added       the one next step first, and the day the free trial ends
 *   trial ends soon  two days before that day
 *   trial ended      editing is off, and what turns it back on
 *   editing stopped  a site Kiln hosts, when its paid plan has ended: the day
 *                    the site comes down, and what keeps it up
 *   comes down soon  seven days before that day
 *   payment failed   a charge did not go through: the day editing stops if
 *                    none does, and where the bill is paid (card-failed.js)
 *   something waits  suggestions and comments the owner has not answered, in
 *                    one email with one button (waiting-notices.js)
 *   name servers     a hosted site that is being put on its owner's own
 *                    domain: the two name servers to enter where the domain
 *                    was bought
 *
 * A free trial needs no card, so the payment company knows nothing of it and
 * cannot remind anyone: before these, a trial ended in silence and the owner
 * found out when the editor would not start. Each is sent once, to the address
 * on the dashboard account, about that person's own site. Besides these, the automatic notes
 * (auto-notes.js) write about the person's own site and how it's going, and
 * every note has a link that stops them.
 *
 * They go out through Cloudflare's own sending service, by the same
 * `send_email` binding the operator's notes use (NOTIFY), from an address of
 * a domain that is set up for sending in the same Cloudflare account. That
 * address is CUSTOMER_MAIL_FROM. Without the binding or without that name
 * nothing is sent and nothing fails: a worker somebody runs themselves, and
 * the staging worker, stay silent.
 *
 * The words are built by pure functions, tested in node; `sendMail` is the
 * only part that touches the binding.
 */

import { noteEmailSent } from './activity.js';
import { noteProblem } from './problems.js';

const DAY = 86400 * 1000;
export const TRIAL_NOTICE_DAYS = 2;   // "ends soon" goes out this many days before the end
/** The company's postal address, at the foot of every email Kiln sends to a person: these, the sign-in links, the notes, the "how Kiln works" email. */
export const POSTAL = 'Kiln, Wilder Idea LLC, 1445 Woodmont Ln NW #603, Atlanta, GA 30318';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** An address a notice may be sent to: one plain address, nothing that could carry a second header. */
export function mailAddress(v) {
  const s = String(v ?? '').trim();
  return s.length <= 254 && /^[^\s@<>,;:"'()\\[\]]+@[^\s@<>,;:"'()\\[\]]+\.[^\s@<>,;:"'()\\[\]]{2,}$/.test(s) ? s : null;
}

/**
 * The address Kiln writes to for an account, and puts on what it publishes in
 * the account's name. An account that signed in with Google is written to at
 * the address Google confirmed at its last sign-in (`google_email`, migration
 * 0009) and at no other, whatever `email` holds: nobody confirmed that one. An
 * account an email sign-in made is written to at the address that sign-in
 * confirmed (`signin_email`, migration 0018), until it signs in with Google
 * too. An account that signed in with GitHub is written to at `email`, as
 * before.
 *
 * `addressSql` is that rule as SQL, for a query that reads `accounts a`: it
 * gives one column named `email`. A database the column has not reached is
 * asked the nearest thing it can answer: before 0018 no account was made by
 * an email sign-in, with migration 0008 alone a Google
 * account has no address Kiln may use, and before 0008 every account signed in
 * with GitHub.
 */
const ADDRESS_SQL = [
  'CASE WHEN a.google_sub IS NOT NULL THEN a.google_email WHEN a.signin_email IS NOT NULL THEN a.signin_email ELSE a.email END AS email',
  'CASE WHEN a.google_sub IS NOT NULL THEN a.google_email ELSE a.email END AS email',
  'CASE WHEN a.google_sub IS NOT NULL THEN NULL ELSE a.email END AS email',
  'a.email AS email',
];
const hasSigninEmail = new WeakSet();   // databases known to have the newest column, so most queries ask nothing first
export async function addressSql(env) {
  const db = env.kiln_cloud;
  if (hasSigninEmail.has(db)) return ADDRESS_SQL[0];
  const has = async (column) => { try { await db.prepare(`SELECT ${column} FROM accounts LIMIT 1`).first(); return true; } catch { return false; } };
  if (!(await has('signin_email'))) {
    if (await has('google_email')) return ADDRESS_SQL[1];
    return (await has('google_sub')) ? ADDRESS_SQL[2] : ADDRESS_SQL[3];
  }
  try { hasSigninEmail.add(db); } catch { /* asked again next time */ }
  return ADDRESS_SQL[0];
}

/** The address Kiln writes to for one account (see addressSql), or null. Never throws. */
export async function accountAddress(env, accountId) {
  try { return (await env.kiln_cloud.prepare(`SELECT ${await addressSql(env)} FROM accounts a WHERE a.id = ?`).bind(accountId).first())?.email || null; }
  catch { return null; }
}

/**
 * The zone a day is named in where the caller gives none: the one the operator's days are counted in by default
 * (customer-card.js operatorTimeZone, which a caller with the service's settings passes). In UTC an evening in the
 * United States is already the next day, so an email would name another day than the dashboard and Stripe's page do.
 */
const DAY_ZONE = 'America/New_York';
/** "Tuesday, November 17": the day alone, the same for everyone who reads it. In `timeZone` (UTC where that is no zone). */
export function dayWords(ms, timeZone = DAY_ZONE) {
  const say = (zone) => new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: zone });
  try { return say(timeZone); } catch { return say('UTC'); }
}

/** "November 13, 2027": a day with its year. In UTC, as a registry gives the day a domain runs out, or in `timeZone`. */
export function dateWords(ms, timeZone = 'UTC') {
  const say = (zone) => new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });
  try { return say(timeZone); } catch { return say('UTC'); }
}

const hostOf = (origin) => { try { return new URL(origin).host; } catch { return String(origin || 'your site'); } };
const priceOf = (plan) => (plan === 'managed' ? '$14.99' : '$4.99');
export const planOf = (plan) => (plan === 'managed' ? 'Kiln Cloud + hosting' : 'Kiln Cloud');

/**
 * Paragraphs → the plain text and the simple HTML of one message. A line that is only a web address becomes a link.
 * `signed`: the last paragraph is the signature (the operator's name, and Kiln under it), so no "Kiln" line is added.
 * A paragraph that is { label, link } is a button, and in the plain text the words with the link under them.
 * `off`: { label, link }, the link in the small print that leads to where the email is switched off.
 * The postal address (POSTAL) is the last line of every message.
 */
function message(subject, paragraphs, why, { signed = false, off = null } = {}) {
  const text = `${paragraphs.map(p => (typeof p === 'object' ? `${p.label}:\n${p.link}` : p)).join('\n\n')}\n\n${signed ? '' : 'Kiln\n'}${why}\n${off ? `${off.label}: ${off.link}\n` : ''}${POSTAL}\n`;
  const line = (l) => (/^https?:\/\/\S+$/.test(l) ? `<a href="${esc(l)}" style="color:#1d4ed8">${esc(l)}</a>` : esc(l));
  const html = [
    '<div style="font:16px/1.55 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2330;max-width:560px;overflow-wrap:break-word;word-break:break-word">',
    ...paragraphs.map(p => (typeof p === 'object'
      ? `<p style="margin:24px 0"><a href="${esc(p.link)}" style="display:inline-block;background:#1d2330;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${esc(p.label)}</a></p>`
      : `<p style="margin:0 0 16px">${String(p).split('\n').map(line).join('<br>')}</p>`)),
    ...(signed ? [] : ['<p style="margin:24px 0 4px">Kiln</p>']),
    `<p style="margin:${signed ? '24px 0 0' : '0'};color:#6b7280;font-size:13px">${esc(why)}${off ? ` <a href="${esc(off.link)}" style="color:#6b7280">${esc(off.label)}</a>` : ''}</p>`,
    `<p style="margin:4px 0 0;color:#6b7280;font-size:13px">${esc(POSTAL)}</p>`,
    '</div>',
  ].join('\n');
  return { subject, text, html };
}

// What the end of the free days means for a site Kiln hosts (cloud.js: HOSTING_AFTER_TRIAL_DAYS, 3 days; KEPT_AFTER_TRIAL, 30 days).
// `kept`: Kiln keeps the site's files (keeps.js), and its owner has never seen a repository.
const hostedAfterEnding = (host, kept) => `Because we host ${host}, it will stay online for three days after that and then go offline. ${kept ? "We'll keep its files for 30 days in case you come back." : 'Its files stay in your repository, and subscribing puts it back online.'}`;
// The same once they have ended. `downAt`: when the site goes offline (ms), or null where that is not known.
const hostedAfterEnded = (host, kept, downAt, timeZone = DAY_ZONE) => {
  const down = Number(downAt) > 0 ? Number(downAt) : null;
  const files = kept
    ? (down ? `We'll keep its files until ${dateWords(down + 30 * DAY, timeZone)}, and subscribing before then brings everything back.` : "We'll keep its files for 30 days after that, and subscribing before then brings everything back.")
    : 'Its files stay in your repository, and subscribing before then brings it back online.';
  return `${host} will stay ${down ? `online until ${dateWords(down, timeZone)}` : 'online for three more days'} and then go offline. ${files}`;
};

// Where the files of a site are that Kiln keeps the files of, in an email about a site that was paid for.
const KEPT_FILES = "We keep your site's files. You can download them from the site's row on your Kiln account page at any time.";
// One more paragraph for a site that is live at a domain of its own: what becomes of the domain, and where the steps for moving are.
const liveAtDomain = (domain) => `Your site is at ${domain}. When the site comes down, ${domain} stops showing it, and email at ${domain} keeps working. If you would rather move, press Moving away on the site's row on your Kiln account page for the three steps.`;

// One more sentence for a site whose domain Kiln registered (register.js): `registered` is { name, until }, the name and the day its year ends.
const staysRegistered = ({ name, until }, timeZone) => `${name} stays registered until ${dateWords(until, timeZone)}. Reply to this email and we hand it over to you at no charge.`;

const whyLine = (host) => `You are getting this because ${host} was added to Kiln Cloud with this email address. Reply to this email to reach a person.`;

// ── The operator's own lines (the customer plan, 2026-12) ──
// A welcome mail asks one question in the operator's name, and the "ends soon" mail offers one more week for a
// reply. Both only where the service has an operator's name (OPERATOR_NAME): a reply to either is work for a
// person, and a service somebody runs themselves, with no such person, reads as before.
const firstWord = (v) => String(v || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim().split(' ')[0].slice(0, 40) || null;
/** The first word of the operator's name ("Ada" of "Ada Lovelace"), or null when the service has none. */
export const operatorFirst = (env) => firstWord(env && env.OPERATOR_NAME);
/** The one question a welcome mail asks, and who asks it. [] when the service has no operator's name. */
const whatBroughtYou = (operator) => (firstWord(operator)
  ? ['One question, if you have a second: what made you try Kiln today? Just reply, it comes straight to me.', firstWord(operator)]
  : []);
// The trial emails read as notes from the operator (the wording page, third version): a greeting, a closing line, a signature.
const TRIAL_THANKS = 'Thank you for trying Kiln!';
/** "Hi Ada!" ("Hi there!" with no first name); `quiet`: "Hi Ada," / "Hi there,". */
const greet = (first, quiet = false) => `Hi ${firstWord(first) || 'there'}${quiet ? ',' : '!'}`;
/** The operator's full name on one line and Kiln under it; Kiln alone when the service has no operator's name. */
const signature = (operator) => { const n = String(operator || '').replace(/[\s\u0000-\u001f<>"]+/g, ' ').trim().slice(0, 80); return n ? `${n}\nKiln` : 'Kiln'; };
/** "Words:" with the link on the next line, or the words with a full stop when there is no link. */
const toLink = (words, link) => (link ? `${words}:\n${link}` : `${words}.`);
const THE_REST = 'The rest, when you need it:';
const ONE_CHANGE = 'Click any outlined words or picture, change them, and press Publish.';

/**
 * Sent once when a site is added. `endsAt`: when its free trial runs out (ms).
 * The one next step comes first: a site in its owner's repository is set up
 * from the dashboard (Kiln adds itself, then marks what can be edited) before
 * anything on it can be changed. `operator`: the operator's name, when the
 * service has one.
 */
export function siteAddedMail({ origin, plan, endsAt, dashboard, operator = null, timeZone = DAY_ZONE }) {
  const host = hostOf(origin), day = dayWords(endsAt, timeZone);
  return message(`${host} is on Kiln: what to do next`, [
    'Hello,',
    `${host} is added to Kiln. The next step is to finish the set-up on the site's row on your Kiln account page. We add Kiln to the site and mark what can be edited, each as one change in your own repository.`,
    dashboard,
    `Then try one change: open ${String(origin).replace(/\/+$/, '')}/kiln and sign in with GitHub. ${ONE_CHANGE}`,
    `The free trial runs until ${day}. No card is needed for the trial. To keep editing after ${day}, press Subscribe on the site's row on your Kiln account page. ${planOf(plan)} is ${priceOf(plan)} a month for the site, and you can cancel any time.`,
    ...whatBroughtYou(operator),
    THE_REST,
    'To let someone else edit, open the Kiln menu on your site and choose People & access. They sign in with Google, or with a link sent to their email, and need no GitHub account.',
    'The guide for site owners:',
    'https://kilncms.com/owners',
  ], whyLine(host));
}

// The same for a site whose files Kiln keeps: it is always on Kiln's hosting, and its owner has no repository of their own.
const KEPT_AFTER_TRIAL = 'The site then stays up at its temporary address for three more days and comes down after that. We keep its files for 30 days after that, and subscribing in that time puts the site back up.';

/** The free days of a site Kiln keeps, in the two paragraphs each of its welcome mails says them in. `day`: when they end, in words. */
// `own` (S3b): the person chose Kiln Cloud with a host of their own ({ host }), so the price is that plan's.
const ownPrice = (own) => `$4.99 a month on Kiln Cloud, with ${own.host} publishing it`;
const keptFreeDays = (day, over = false, own = null) => (own ? keptFreeDaysOwn(day, over, own) : over
  // A person's free days begin with the first site they start. A later site started after they ran out has none, and a day in the past is not named.
  ? [`Your free days began with the first site you started here, and they are over. To edit this site and keep it up, press Subscribe on the site's row. ${planOf('managed')} is ${priceOf('managed')} a month for the site, and you can cancel any time.`]
  : [
    `The site is free until ${day}, and no card is needed for that time. To keep it after ${day}, press Subscribe on the site's row. ${planOf('managed')} is ${priceOf('managed')} a month for the site, and you can cancel any time.`,
    `If you do not subscribe by ${day}, editing is switched off. ${KEPT_AFTER_TRIAL}`,
  ]);
const keptFreeDaysOwn = (day, over, own) => (over
  ? [`Your free days began with the first site you started here, and they are over. To edit this site and keep it, press Subscribe on the site's row. It is ${ownPrice(own)}, and you can cancel any time.`]
  : [
    `The site is free until ${day}, and no card is needed for that time. To keep it after ${day}, press Subscribe on the site's row. It is ${ownPrice(own)}, and you can cancel any time.`,
    `If you do not subscribe by ${day}, editing is switched off. ${KEPT_AFTER_TRIAL}`,
  ]);
const daysOver = (endsAt) => Number(endsAt) <= Date.now();

/**
 * Sent once when a person starts a site whose files Kiln keeps (cloud.js,
 * POST /cloud/sites/start). Its reader may have no GitHub account and has
 * never seen a repository, so nothing here speaks of either. `name`: the
 * site's name as its owner typed it. `address`: its temporary address.
 * `endsAt`: when its free trial runs out (ms).
 */
/**
 * Sent once to the kept account's address after a person joined two of their accounts (cloud.js,
 * /cloud/join/finish); with `by: 'operator'`, once to each account's address after we joined them on the
 * person's written ask (/admin/cloud/customer/join). `ways`: how they can sign in now, as words ("GitHub (@ada)", "a link sent to a@b.c").
 */
export function accountsJoinedMail({ ways = [], dashboard, operator = null, by = 'person' }) {
  const list = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}` : (ways[0] || 'the way you signed in today');
  const ours = by === 'operator';   // we joined them, because the person wrote and asked us to (/admin/cloud/customer/join)
  return message('Your two Kiln accounts are now one', [
    operator ? `Hello, this is ${operator} at Kiln.` : 'Hello,',
    ours ? 'You asked us to join your two Kiln accounts, and we have. They are now one account, with your sites, your billing and your settings for our emails from both.'
      : 'Your two Kiln accounts are now one account. Your sites, your billing and your settings for our emails from both are all in it.',
    `You can sign in with ${list}. Each of them opens the same account.`,
    dashboard,
    ours ? "If that isn't what you asked for, reply to this email and we'll sort it out." : "If you didn't ask for this, reply to this email and we'll sort it out.",
  ], ours ? 'You are getting this because you asked us to join two Kiln accounts, and this address belongs to one of them. Reply to this email to reach a person.'
    : 'You are getting this because two Kiln accounts were joined into this one by a person signed in to both. Reply to this email to reach a person.');
}

export function siteStartedMail({ name, address, endsAt, dashboard, operator = null, timeZone = DAY_ZONE }) {
  const site = String(name || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim() || 'Your new site';
  const day = dayWords(endsAt, timeZone), at = String(address).replace(/\/+$/, '');
  return message(`${site} is started on Kiln: what to do next`, [
    'Hello,',
    `${site} is started. Try one change now: open your Kiln account page and press Edit site on the site's row. There is no password. ${ONE_CHANGE}`,
    dashboard,
    ...keptFreeDays(day, daysOver(endsAt)),
    ...whatBroughtYou(operator),
    THE_REST,
    'We made the site\'s files and keep them for you, so there is nothing to install and nothing to store.',
    `Its temporary address is ${at}. The site is up there about a minute after it is put on Kiln's hosting. If the site's row on your Kiln account page has a button that says Put it on Kiln's hosting, press it.`,
    'To use a domain of your own for the site, add it from the same row on your Kiln account page and follow the steps there.',
  ], `You are getting this because ${site} was started on Kiln Cloud with this email address. Reply to this email to reach a person.`);
}

const pagesWords = (n) => `${n} page${n === 1 ? '' : 's'}`;
const bareAddress = (address) => String(address || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '') || 'your site';

/**
 * Sent once when a site that was brought in from somewhere else is copied
 * (bring.js, the job's answer). Its reader may have no GitHub account, so
 * nothing here speaks of one or of a repository. `name`: the site's name.
 * `address`: its temporary address on Kiln's hosting. `up`: Kiln has put the
 * site up there already; when it could not, the mail says which button does.
 * `from`: the old site's address. `pages`: how many pages were copied.
 * `endsAt`: when its free trial runs out (ms).
 */
export function siteCopiedMail({ name, address, up = false, from, pages, endsAt, dashboard, operator = null, own = null, timeZone = DAY_ZONE }) {
  const site = String(name || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim() || 'Your site';
  const day = dayWords(endsAt, timeZone), at = String(address).replace(/\/+$/, '');
  return message('Your site is copied', [
    'Hello,',
    `We copied ${pagesWords(Number(pages) || 0)} from ${bareAddress(from)} into a new site called ${site}. Your old site was only read, and nothing on it was changed.`,
    // S3b: Kiln Cloud with a host of their own (ownHostMailFacts): the copy is as of today, and what subscribing does.
    ...(own ? [`It is a copy as of today, so changes made later at ${bareAddress(from)} will not reach it. You chose Kiln Cloud with ${own.host} as your host: when you subscribe, we move the copy into your GitHub and guide you through connecting ${own.host}.`] : []),
    up
      ? `The copy is up at its temporary address, ${at}. Open that address to see your site.`
      : `The copy is not up yet. Open your Kiln account page and press Put it on Kiln's hosting on the site's row. The site is then up at its temporary address, ${at}, about a minute later.`,
    `Then try one change: open your Kiln account page and press Edit site on the site's row. There is no password. ${ONE_CHANGE}`,
    dashboard,
    ...keptFreeDays(day, daysOver(endsAt), own),
    ...whatBroughtYou(operator),
    THE_REST,
    'We keep the copy\'s files for you, so there is nothing to install and nothing to store.',
    "Some things did not come across: shops and carts, forms that posted to the old site, logins and members' areas. The report on the site's row on your Kiln account page lists what to check.",
  ], `You are getting this because a copy of ${bareAddress(from)} was asked for on Kiln Cloud with this email address. Reply to this email to reach a person.`);
}

/**
 * Sent once when a copy did not work (bring.js: the job said so, or said
 * nothing for 30 minutes). `address`: the old site's address. `why`: the
 * reason in one sentence. `next`: what to try. `again`: a try is left, so the
 * site's row has a Try again button.
 */
export function copyFailedMail({ address, why, next, again = true, dashboard }) {
  const shown = bareAddress(address);
  return message(`The copy of ${shown} did not work`, [
    'Hello,',
    `We tried to copy ${shown}, and it did not work. ${why}`,
    next,
    again
      ? "The Try again button is on the site's row on your Kiln account page. Nothing was charged for this, and your old site was not changed."
      : 'Nothing was charged for this, and your old site was not changed.',
    'Your Kiln account page:',
    dashboard,
  ], `You are getting this because a copy of ${shown} was asked for on Kiln Cloud with this email address. Reply to this email to reach a person.`);
}

/**
 * Sent once, TRIAL_NOTICE_DAYS before the free days end. `published`: whether a change has been published through
 * Kiln (true or false), or null where that is not known (then the words for somebody who has). `first`: the person's
 * first name. `operator`: the operator's full name; the offer of another week is made only where there is one, since
 * a reply asking for it is work for a person (replies-in.js gives the days for a plain ask).
 */
export function trialEndingMail({ origin, plan, endsAt, dashboard, kept = false, domain = null, published = null, operator = null, first = null, own = null, timeZone = DAY_ZONE }) {
  const host = hostOf(origin), day = dayWords(endsAt, timeZone), person = !!firstWord(operator);
  const hosted = plan === 'managed' ? ` ${hostedAfterEnding(host, kept)}` : '';
  const said = published === false
    ? [
      `This is a reminder that your free trial for ${host} ends on ${day}. It looks like you haven't had a chance to publish a change yet.`,
      toLink(`If you'd like to see how Kiln works before then, open ${host} from your Kiln account page, click on any text, change a word, and press Publish. It takes about a minute`, dashboard),
      `${person ? "If you'd like more time, please reply to this email and I'll add another week. " : ''}If you do nothing, editing will be switched off on ${day}, and your site will stay as it is.${hosted}`,
    ]
    : [
      `This is a reminder that your free trial for ${host} ends on ${day}.`,
      toLink(`To keep editing, open your Kiln account page and press Subscribe on the site's row. It's ${kept && own ? ownPrice(own) : `${priceOf(plan)} a month`}, and you can cancel at any time`, dashboard),
      `${person ? "If you'd like more time to decide, please reply to this email and I'll add another week. " : ''}If you do nothing, editing will be switched off on ${day}, and your site and everything you've published will stay as they are.${hosted}`,
    ];
  return message(`Your Kiln trial for ${host} ends ${day}`, [
    greet(first), ...said, ...(plan === 'managed' && domain ? [liveAtDomain(domain)] : []), TRIAL_THANKS, signature(operator),
  ], whyLine(host), { signed: true });
}

/**
 * OWN_HOST_MOVE (S3b review H1): the notice that a site's temporary address stops, because its move to the person's
 * own host is not finished. A service mail like the trial-ending ones: sent once (own-moved.js, by sendOnce) whatever
 * the automatic notes' settings, with their footer and the postal address, and no stop link. The words are the ones on
 * the wording page. `stopsAt`: the moment the address stops (ms). `site`: the site's name (its address when it has
 * none). `filesMoved` with `repo`: the files are in the person's own repository already. `timeZone`: as in editingStoppedMail.
 */
export function moveStopsMail({ origin, site = null, stopsAt, filesMoved = false, repo = null, dashboard = null, operator = null, first = null, ending = false, timeZone = DAY_ZONE }) {
  const host = hostOf(origin), day = dayWords(stopsAt, timeZone), label = site || host;
  const link = (words) => (dashboard ? `${words}:\n${dashboard}` : `${words}.`);
  return message(`${label}'s temporary address stops on ${day}`, [
    greet(first),
    `I'm writing because ${label} is on Kiln Cloud, where your own host publishes the site, and the move to your host isn't finished yet. Until it is, we have kept the copy up at its temporary address. That address will stop showing the site on ${day}.`,
    link(`Nothing is deleted. Your site's files stay ${filesMoved && repo ? `in your GitHub repository ${repo}` : 'with us'}, and you can finish connecting your host on your Kiln account page at any time`),
    // S3c (re-check RL2): a subscription set to end cannot switch plans until it is resumed.
    ending
      ? 'If you would like us to host the site instead, please open the site on that page and choose Plan. Resume your subscription under Manage billing, then press Change plan and choose Kiln Cloud + hosting, and we will keep it up.'
      : 'If you would like us to host the site instead, please open the site on that page, choose Plan, then press Change plan. You see what it costs before anything changes, and we will keep the site up.',
    'Please reply to this email and let me know how I can help.',
    'Thank you for being a Kiln customer!', signature(operator),
  ], whyLine(host), { signed: true });
}

/** Sent once, when a free trial has run out and nobody subscribed. `downAt`: when a site Kiln hosts goes offline (ms). */
export function trialEndedMail({ origin, plan, dashboard, kept = false, domain = null, operator = null, first = null, downAt = null, timeZone = DAY_ZONE }) {
  const host = hostOf(origin);
  const hosted = plan === 'managed' ? ` ${hostedAfterEnded(host, kept, downAt, timeZone)}` : '';
  return message(`Your Kiln trial for ${host} has ended`, [
    greet(first, true),
    `Your free trial for ${host} has ended, so editing through Kiln is now switched off. Nothing was charged. Your site and everything you published are unchanged.${hosted}`,
    toLink("If you'd like to continue, open your Kiln account page and press Subscribe on the site's row. Editing will be switched back on right away", dashboard),
    ...(plan === 'managed' && domain ? [liveAtDomain(domain)] : []),
    firstWord(operator)
      ? "If Kiln wasn't the right fit, I'd be grateful to know what was missing. Please reply to this email; I read every answer."
      : "If Kiln wasn't the right fit, we'd be grateful to know what was missing. Please reply to this email.",
    TRIAL_THANKS,
    signature(operator),
  ], whyLine(host), { signed: true });
}

/**
 * How a failed payment is put right on Stripe's billing page (tried in the sandbox on 21 December 2026). A card added
 * under Wallet, or Pay now on the bill, leaves the old card on the subscription, and the next payment fails again.
 * The plan's own page there changes the card, pays the open bill and brings the subscription back, in one press.
 */
export const CARD_STEPS = 'On Stripe\'s page, press your plan, then Update payment method. Add your card and press Pay and save. That pays the open bill, and the new card is used from then on.';

// How a plan that has ended is taken up again. A plan that was cancelled and
// has run out is subscribed for anew; one whose payment failed still exists,
// so its card is put right under Manage billing (cloud.js: /cloud/checkout).
const takeUpAgain = (plan, pastDue, before = '') => (pastDue
  ? `open your Kiln account page${before} and press Update the card on the site's row. ${CARD_STEPS}`
  : `press Subscribe on the site's row on your Kiln account page${before}. ${planOf(plan)} is ${priceOf(plan)} a month for the site.`);

/**
 * Sent once when a site Kiln hosts, and that was paid for, may not be edited
 * any more. `endsAt`: when the site comes down (ms). `pastDue`: a payment
 * failed, as against a plan that was cancelled and has run out. `kept`:
 * Kiln keeps the site's files. `domain`: the domain of its own the site is
 * live at, if it is. `timeZone`: the operator's, which the day is counted in,
 * as in the email about the failed payment before it (cardFailedMail).
 */
export function editingStoppedMail({ origin, plan, repo, endsAt, pastDue = false, dashboard, kept = false, domain = null, registered = null, timeZone = DAY_ZONE }) {
  const host = hostOf(origin), day = dayWords(endsAt, timeZone);
  return message(`Editing is off for ${host}, and the site stays online until ${day}`, [
    'Hello,',
    pastDue
      ? `The last payment for ${host} has not gone through, so editing through Kiln is switched off for now.`
      : `The Kiln plan for ${host} has ended, so editing through Kiln is switched off for now.`,
    `We still host the site. It stays online at its address until ${day}, and then it comes down.`,
    `To turn editing back on and keep the site up, ${takeUpAgain(plan, pastDue)} Editing comes back as soon as the payment is confirmed. Until then a form you made with Kiln takes no entries, and a visitor who sends one is told so.`,
    dashboard,
    // With a domain of its own, the last paragraph says how to move, so this one does not say it a second time.
    `${kept ? KEPT_FILES : `Everything on the site is still in your own GitHub repository${repo ? ` (${repo})` : ''}.`}${domain ? '' : ' If you would rather move the site to another host, you can do that at any time.'}`,
    ...(domain ? [liveAtDomain(domain)] : []),
    ...(registered && registered.name ? [staysRegistered(registered, timeZone)] : []),
  ], whyLine(host));
}

/**
 * Sent once for a bill that could not be charged (card-failed.js). `stopsAt`: when editing stops if nothing is
 * paid (ms), or null when it has stopped already (a bill that failed after an earlier one was never paid). Then, for
 * a site Kiln hosts, `downAt` is when the site comes down (ms), and `isDown` says it has. `timeZone`: the
 * operator's, which the days are counted in, as in the operator's own alert.
 * The button opens Stripe's billing portal (cloud.js billingPage); CARD_STEPS says which way there pays the open bill.
 */
export function cardFailedMail({ origin, stopsAt = null, downAt = null, isDown = false, dashboard, timeZone = DAY_ZONE }) {
  const host = hostOf(origin);
  const hosting = isDown ? " The site is offline too. Once a payment goes through, press Put it back up on the site's row on your Kiln account page."
    : downAt ? ` We still host the site. It comes down on ${dayWords(downAt, timeZone)} unless a payment goes through before then.` : '';
  return message(`Your Kiln payment for ${host} didn't go through`, [
    'Hello,',
    stopsAt
      ? `The last charge for ${host} didn't go through. Nothing has been switched off yet, and you can keep editing. Editing stops on ${dayWords(stopsAt, timeZone)} unless a payment goes through before then.`
      : `The last charge for ${host} didn't go through. Editing is off for now, and it comes back once a payment goes through.${hosting}`,
    `To pay, open your Kiln account page and press Update the card on the site's row:\n${dashboard}`,
    CARD_STEPS,
    'If something else is going on, reply to this email and tell us.',
  ], whyLine(host));
}

/** Sent once, seven days before a site Kiln hosts comes down because its paid plan has ended. `timeZone`: as in editingStoppedMail. */
export function hostingEndingMail({ origin, plan, repo, endsAt, pastDue = false, dashboard, kept = false, domain = null, registered = null, timeZone = DAY_ZONE }) {
  const host = hostOf(origin), day = dayWords(endsAt, timeZone);
  return message(`${host} comes down on ${day}`, [
    'Hello,',
    pastDue
      ? `We host ${host}, and the last payment for it has not gone through. The site comes down on ${day}.`
      : `We host ${host}, and its plan has ended. The site comes down on ${day}.`,
    `To keep it up, ${takeUpAgain(plan, pastDue, ' before then')} Editing comes back too, as soon as the payment is confirmed.`,
    dashboard,
    kept
      ? `If you do nothing, the site goes offline on ${day}. Nothing is lost. ${KEPT_FILES} You can subscribe later and put the site back up, or move it to another host.`
      : `If you do nothing, the site goes offline on ${day}. Nothing is lost. Every file stays in your own GitHub repository${repo ? ` (${repo})` : ''}, so you can subscribe later and put the site back up, or move it to another host.`,
    ...(domain ? [liveAtDomain(domain)] : []),
    ...(registered && registered.name ? [staysRegistered(registered, timeZone)] : []),
  ], whyLine(host));
}

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Sent once when a hosted site's own domain has been made ready on Kiln's
 * side: the two name servers its owner enters where the domain was bought.
 * `seller` is { name } or null when nobody could say who sold the domain;
 * `helpUrl` a page on changing name servers (the seller's own when Kiln knows
 * it); `records` the records Kiln kept, each with its `kind`; `givesUpAt`
 * (ms) the day the set-up is put away if the name servers are not changed.
 */
export function domainNameServersMail({ origin, name, nameServers = [], seller = null, helpUrl = null, records = [], givesUpAt = null, dashboard, timeZone = DAY_ZONE }) {
  const host = hostOf(origin);
  const at = seller?.name || 'the company you bought the domain from';
  const mail = records.filter(r => r && r.kind === 'mail').length;
  const others = records.length - mail;
  const noMail = 'If the domain has email, do not change the name servers yet: reply to this email, and we will add the records with you first.';
  const kept = !records.length ? `We found no records to copy for ${name}. ${noMail}`
    : !mail ? `We copied ${count(others, 'record')} of ${name} and saw none for email. ${noMail} The list is on the site's row on your Kiln account page.`
      : `We copied ${count(mail, 'email record')} and ${count(others, 'other record')} of ${name}, so that email and everything else on the domain keep working after the change. We cannot always see every record, so before you change the name servers, compare the list on the site's row on your Kiln account page with the list at ${at}.`;
  return message(`Two name servers to enter for ${name}`, [
    'Hello,',
    `We have made everything ready for your site to answer at ${name}. One step is left, and only you can take it: sign in at ${at}, and replace the name servers of ${name} with these two.`,
    ...nameServers,
    ...(helpUrl ? [seller?.name ? `The domain was bought at ${seller.name}. This page explains how to change its name servers:` : 'This page explains how to change a domain\'s name servers:', helpUrl] : []),
    `Until that change takes hold, your site and your email keep working exactly where they are now. It takes from a few minutes to a day. We check for the change ourselves, put your site at ${name}, and write to you again when it is live.`,
    kept,
    dashboard,
    ...(givesUpAt ? [`If the name servers are not changed by ${dayWords(givesUpAt, timeZone)}, we put this set-up away. Nothing of yours is changed by that, and you can start again any time.`] : []),
  ], whyLine(host));
}

const trimmed = (url) => String(url || '').replace(/\/+$/, '');

/**
 * Sent once when a hosted site has gone live at its owner's domain. `address`
 * is the site's address from now on (https://<name>, or the `www` one),
 * `tempUrl` the address Kiln's hosting gave it, and `oneAddress` true when
 * the other of the two names is sent on to `address` and HTTPS is always on.
 */
export function domainLiveMail({ name, address, tempUrl = null, oneAddress = false, dashboard }) {
  const at = trimmed(address), other = hostOf(at) === name ? `www.${name}` : name;
  return message(`Your site is live at ${name}`, [
    'Hello,',
    `The name servers of ${name} now point at Kiln, and your site is live at its new address.`,
    at,
    ...(oneAddress ? [`A visitor who types ${other} is sent on to that address, and everyone gets the secure https version of it.`] : []),
    ...(tempUrl ? ['The temporary address keeps working, so a link you have already shared still opens the site.', trimmed(tempUrl)] : []),
    `Your email and the other records of ${name} are untouched. They answer the way they did before the change.`,
    `To edit the site, open ${at}/kiln and sign in the way you did before. Click any outlined words or picture, change them, and press Publish.`,
    'The site\'s row on your Kiln account page shows the domain and the records we keep for it.',
    dashboard,
  ], whyLine(name));
}

/**
 * Sent once when a name Kiln registered for a site on the yearly hosting plan
 * is its owner's (register.js). `runsUntil` is the day its first year ends,
 * and `origin` the site's address today, for the line that says why this
 * person is written to. Kiln's company holds the name for the customer to
 * use, and the email says so in the words the confirming press used.
 */
export function nameYoursMail({ name, origin = null, runsUntil = null, dashboard, timeZone }) {
  return message(`${name} is yours`, [
    'Hello,',
    `${name} is yours. We are putting your site on it now. That usually takes a few minutes and sometimes up to an hour. You will get an email when it is live.`,
    ...(runsUntil ? [`Registered through Kiln until ${dateWords(runsUntil, timeZone)}. It renews by itself while your yearly plan is paid.`] : []),
    'The name is registered to Wilder Idea LLC, the company behind Kiln, for you to use. It is yours to take with you: when you ask, we hand it over at no charge. The rules for domain names allow that from 60 days after it is registered.',
    'If your plan ends, the name stops renewing and stays registered until the end of its year. Ask us before then and we hand it over to you at no charge.',
    'The site\'s row on your Kiln account page shows the name.',
    dashboard,
  ], whyLine(origin ? hostOf(origin) : name));
}

/**
 * Sent once when registering a name failed (`kind` 'failed'), and once when
 * it stopped part way and a person at Kiln must look ('stuck'). `sentence` is
 * register.js's own, the one the dashboard shows.
 */
export function nameNewsMail({ kind, name, sentence, origin = null, dashboard }) {
  return message(kind === 'stuck' ? `Registering ${name} stopped part way` : `${name} could not be registered`, [
    'Hello,',
    sentence,
    dashboard,
  ], whyLine(origin ? hostOf(origin) : name));
}

/** Sent 30 days and again 7 days before a name Kiln registered runs out, when it will not renew. */
export function nameRunsOutMail({ name, runsUntil, origin = null, dashboard, timeZone }) {
  const day = dateWords(runsUntil, timeZone);
  return message(`${name} runs out on ${day}`, [
    'Hello,',
    `${name} runs out on ${day} and will not renew. To keep it, pay for a yearly plan again or ask us to hand it over. After that day the name can be lost for good.`,
    dashboard,
  ], whyLine(origin ? hostOf(origin) : name));
}

/**
 * Sent once when an address at a hosted site's own domain has begun to reach
 * its owner's inbox: the inbox confirmed, and the rule is made. `address` is
 * the forwarded one (hello@<name>) and `inbox` where its mail arrives.
 */
export function forwardOnMail({ address, inbox, dashboard }) {
  return message(`${address} now reaches ${inbox}`, [
    'Hello,',
    `Mail sent to ${address} now arrives in the inbox ${inbox}. The inbox has confirmed, so there is nothing more for you to do.`,
    `The address only receives mail. To answer a message, reply from ${inbox} as you always do. Your reply is sent from that inbox.`,
    'To send the mail to a different inbox, to change the address, or to stop the forwarding, open your Kiln account page and use the email line on the site\'s row.',
    dashboard,
  ], whyLine(String(address).split('@')[1]));
}

/**
 * Sent once, 7 days after an address was asked for whose inbox has still not
 * confirmed: whose inbox must press the button, where "Send it again" is, and
 * the day Kiln stops waiting (`givesUpAt`). When it is a change that waits
 * beside an address that works, `keeps` is { address, inbox } of the one that
 * works, and the mail says that it keeps working.
 */
export function forwardWaitingMail({ address, inbox, givesUpAt = null, dashboard, keeps = null, timeZone = DAY_ZONE }) {
  return message(`${address} is waiting for ${inbox} to confirm`, [
    'Hello,',
    `You asked us to forward ${address} to the inbox ${inbox}. That has not started yet, because the inbox has not confirmed.`,
    ...(keeps ? [`Until it does, mail sent to ${keeps.address} keeps arriving in the inbox ${keeps.inbox}, as it does today.`] : []),
    `Cloudflare, the company that carries the mail, sent an email to ${inbox}. Whoever reads that inbox needs to open that email and press the button in it. That is the only step. We then switch the forwarding on and write to you when it is done.`,
    'If the email is not there, look in the spam folder. To have it sent again, open your Kiln account page and press "Send it again" on the site\'s row.',
    dashboard,
    ...(givesUpAt ? [`If the inbox has not confirmed by ${dayWords(givesUpAt, timeZone)}, we stop waiting. Nothing of yours is changed by that, and you can ask again from your Kiln account page any time.`] : []),
  ], whyLine(String(address).split('@')[1]));
}

/**
 * Sent once, 14 days into a set-up whose name servers have not been changed:
 * the two name servers again, the seller's page, and the day the set-up is
 * put away. The fields are the ones domainNameServersMail takes.
 */
export function domainReminderMail({ origin, name, nameServers = [], seller = null, helpUrl = null, givesUpAt = null, dashboard, timeZone = DAY_ZONE }) {
  const at = seller?.name || 'the company you bought the domain from';
  return message(`${name} is still waiting for its two name servers`, [
    'Hello,',
    `We have everything ready for your site to answer at ${name}, and the name servers of ${name} have not been changed yet. That one step is left, and only you can take it: sign in at ${at}, and replace the name servers of ${name} with these two.`,
    ...nameServers,
    ...(helpUrl ? [seller?.name ? `The domain was bought at ${seller.name}. This page explains how to change its name servers:` : 'This page explains how to change a domain\'s name servers:', helpUrl] : []),
    `Until that change takes hold, your site and your email keep working exactly where they are now. We check for the change ourselves and write to you when your site is live at ${name}.`,
    ...(givesUpAt ? [`If the name servers are not changed by ${dayWords(givesUpAt, timeZone)}, we put this set-up away. Nothing of yours is changed by that, and you can start again any time.`] : []),
    `If you no longer want to use ${name}, you can stop the set-up on the site's row on your Kiln account page.`,
    dashboard,
  ], whyLine(hostOf(origin)));
}

/**
 * Sent once when a set-up that never went live is put away. `reason` says
 * why: 'not_changed' (the name servers were not changed within `waitDays`),
 * 'moved' (they were changed and then changed away again), or anything else
 * for a set-up Kiln's hosting no longer holds.
 */
export function domainPutAwayMail({ origin, name, reason = 'not_changed', waitDays = 25, dashboard }) {
  const site = trimmed(origin);
  const why = reason === 'not_changed' ? `because the name servers of ${name} were not changed within ${waitDays} days`
    : reason === 'moved' ? `because the name servers of ${name} were pointed at Kiln and then pointed somewhere else before your site was live there`
      : 'because Cloudflare, which runs Kiln\'s hosting, no longer holds it';
  return message(`The set-up for ${name} was put away`, [
    'Hello,',
    `We put the set-up for ${name} away, ${why}.`,
    `We changed nothing of yours. ${name}, its email and its other records are where you keep them, and your site is still up at the address it had.`,
    site,
    `To start again, open your Kiln account page and set up ${name} on the site's row. It takes a minute, and we will write to you again with the two name servers to enter.`,
    dashboard,
  ], whyLine(hostOf(origin)));
}

/**
 * Sent once when a domain that was live has had its name servers pointed
 * away from Kiln. `tempUrl` is the address Kiln's hosting gave the site,
 * which is its address on record again.
 */
export function domainMovedMail({ name, tempUrl, dashboard }) {
  const back = trimmed(tempUrl);
  return message(`${name} was moved away from Kiln`, [
    'Hello,',
    `The name servers of ${name} no longer point at Kiln, so your site does not answer at ${name} any more.`,
    ...(back ? ['Your site is back at its temporary address, and it is still up there.', back] : []),
    `Nothing was deleted. Your pages and your repository are as they were.${back ? ` To edit the site, open ${back}/kiln and sign in the way you did before.` : ''}`,
    `If email at ${name} has stopped arriving, the company whose name servers the domain uses now needs its email records. Reply to this email and we will help you with that.`,
    `To bring ${name} back, open your Kiln account page and set it up again on the site's row. We will then write to you again with the two name servers to enter.`,
    dashboard,
  ], whyLine(name));
}

/**
 * A piece of somebody else's words for an email: one line, shortened at a word, and nothing a mail program would make
 * a link of. A whole web address becomes "(link)"; a dot between letters, as in a site's bare name, gets a space after
 * it, and an @ a space on each side. The caller still escapes it.
 */
export function plainPiece(v, max = 140) {
  const s = String(v ?? '').slice(0, 4000)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\p{Cf}+/gu, '')
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, '(link)').replace(/\bwww\.\S+/gi, '(link)').replace(/\b(?:mailto|tel|sms|javascript|data):(?=\S)/gi, '')
    .replace(/([\p{L}\p{N}_-])[.\u3002\uff0e\uff61](?=[\p{L}\p{N}-]*\p{L})/gu, '$1. ').replace(/\s*@\s*/g, ' @ ')
    .replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max), at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\ud800-\udbff]$/, '').replace(/[\s,.;:]+$/, '')}\u2026`;
}

const countWords = (n, one, many = `${one}s`) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const WAITING_SHOWN = 5;   // that many people and pages are named; the rest are counted
/**
 * Sent when suggestions or comments wait for a site's owner (waiting-notices.js), one email for all of them. `items`,
 * the newest first: { kind: 'suggestion' | 'comment', by, path (the page's address on the site), words, n (changes in a
 * suggestion, new messages in a comment's thread), reply }. `total`: how many wait, which may be more than `items`.
 * `link`: the place in the editor where they are answered.
 */
export function waitingMail({ origin, items, total = items.length, link, dashboard }) {
  const host = hostOf(origin);
  const page = (path) => { const p = String(path || '/').replace(/\.html?$/i, '').replace(/(.)\/$/, '$1'); let read = p; try { read = decodeURIComponent(p); } catch { /* as it is written */ } return read === '/' ? 'the home page' : `the page ${plainPiece(read, 60)}`; };
  const did = (g) => (g.kind === 'suggestion' ? `suggested ${g.n === 1 ? 'a change' : `${g.n} changes`}` : g.reply && g.items === 1 ? 'replied to a comment' : `left ${g.n === 1 ? 'a comment' : `${g.n} comments`}`);
  // One line for a person on a page, however many they left there, with the newest of their words.
  const groups = new Map();
  for (const i of items) {
    const by = plainPiece(i.by, 60) || 'Somebody', where = page(i.path), key = JSON.stringify([i.kind, by, where]);
    const g = groups.get(key);
    if (g) { g.n += i.n; g.items++; g.words = g.words || plainPiece(i.words); }
    else groups.set(key, { kind: i.kind, by, where, n: i.n, items: 1, reply: !!i.reply, words: plainPiece(i.words) });
  }
  const all = [...groups.values()], shown = all.slice(0, WAITING_SHOWN);
  const suggested = items.filter(i => i.kind === 'suggestion').length, said = items.length - suggested, only = total === 1 && all.length === 1 ? all[0] : null;
  const rest = total - shown.reduce((n, g) => n + g.items, 0);
  const many = total > items.length || (suggested && said);   // both kinds, or more than were read
  const waits = total > items.length ? `${total} things wait` : [suggested && countWords(suggested, 'suggestion'), said && countWords(said, 'comment')].filter(Boolean).join(' and ') + (total === 1 ? ' waits' : ' wait');
  return message(only ? `${only.by} ${did(only)} on ${host}` : many ? `${total} things wait for you on ${host}` : `${countWords(total, suggested ? 'suggestion' : 'comment')} wait for you on ${host}`, [
    'Hello,',
    `${waits} for you on ${host}.`,
    ...shown.map(g => `${g.by} ${did(g)} on ${g.where}${g.words ? `:\n\u201c${g.words}\u201d` : '.'}`),
    ...(rest > 0 ? [`And ${rest} more.`] : []),
    ...(suggested ? ['Your site stays as it is until you approve a suggestion.'] : []),
    { label: suggested ? (total === 1 ? 'See the suggestion' : 'See what waits') : (total === 1 ? 'See the comment' : 'See the comments'), link },
  ], `You are getting this because ${host} is on Kiln Cloud with this email address. We gather what arrives, so you get one email and not one for each.`,
  { off: { label: 'Switch these emails off', link: `${String(dashboard).replace(/\/+$/, '')}/#/account` } });
}

/**
 * Sent when a person on a site's list asks to sign in by email (index.js,
 * POST /email/login), and only then. `site`: the site's address as it is
 * read, such as example.com. `link`: the page that signs them in. `code`: the
 * six digits they can type instead, in the window that asked.
 */
export function signInLinkMail({ site, link, code, dashboard = false, confirm = false, hours = 24 }) {
  // `confirm`: not a sign-in. Someone signed in to Kiln typed this address as the one to write to (address.js), and
  // it is used for nothing until the link is opened and Confirm pressed there. No code: there is no window to type one in.
  if (confirm) {
    return message('Confirm your email address for Kiln', [
      'Hello,',
      'Someone signed in to Kiln asked us to write to this address about their own sites. If that was you, open this link and press Confirm:',
      link,
      `The link works once, for ${hours} hours. Until you confirm, we send nothing else here.`,
      'If it was not you, ignore this email. Nothing changes without the link.',
    ], 'You are getting this because this address was typed into a Kiln account.');
  }
  const name = String(site || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim() || 'your site';
  // `code` null: an address asked for many times in a day gets the link alone (index.js, EMAIL_LINKS_PER_DAY).
  const lines = (to) => (code ? [
    'Hello,',
    `To sign in to ${to}, open this link and press Sign in:`,
    link,
    `Or type this code in the window where you asked for the link: ${code}`,
    'The link and the code work once, for 15 minutes.',
    'If you did not ask to sign in, you can ignore this email. Nobody can sign in without the link or the code.',
  ] : [
    'Hello,',
    `To sign in to ${to}, open this link and press Sign in:`,
    link,
    'The link works once, for 15 minutes. This email has no code to type, because several sign-in links were asked for with this address today.',
    'If you did not ask to sign in, you can ignore this email. Nobody can sign in without the link.',
  ]);
  // `dashboard`: asked for from the Kiln dashboard's sign-in (index.js, for=dashboard), where any address may sign in.
  if (dashboard) return message('Your sign-in link for Kiln', lines('your Kiln dashboard'), 'You are getting this because someone asked for a sign-in link for the Kiln dashboard with this email address.');
  return message(`Your sign-in link for ${name}`, lines(name), `You are getting this because someone asked for a sign-in link for ${name} with this email address, which can sign in there.`);
}

/** True when this worker is set up to write to customers at all. */
export function customerMailOn(env) {
  return !!(env && env.NOTIFY && typeof env.NOTIFY.send === 'function' && mailAddress(env.CUSTOMER_MAIL_FROM));
}

// The codes of Cloudflare's sending service (developers.cloudflare.com/email-service/api/send-emails/workers-api, read 2026-12-21).
/** The address is on Cloudflare's list of blocked ones (an email to it came back, or was called spam). Sending works; this address gets nothing. */
export const addressBlocked = (e) => e?.code === 'E_RECIPIENT_SUPPRESSED';
const DOWN = new Set(['E_DAILY_LIMIT_EXCEEDED', 'E_RATE_LIMIT_EXCEEDED', 'E_INTERNAL_SERVER_ERROR', 'E_ACCOUNT_SUSPENDED', 'E_EMAIL_SENDING_NOT_READY',
  'E_SENDER_NOT_VERIFIED', 'E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_SENDER_DOMAIN_NOT_CONFIGURED']);
/** Nothing can be sent to anybody just now: the fault is not the address's. */
export const sendingDown = (e) => DOWN.has(e?.code);

// The postal address is the one of the company behind the hosted service. Somebody who runs the sign-in service themselves
// has no database of customers (kiln_cloud), and the sign-in links they send carry no address of ours.
const ours = (env) => !!env.kiln_cloud;
const withoutPostal = (words) => String(words ?? '').split('\n').filter(l => !l.includes(POSTAL) && !l.includes(esc(POSTAL))).join('\n');

/**
 * Send one message. Never throws and never fails the request or the cron run
 * it is part of: the answer says whether it went, and a failure leaves a line
 * for the operator. `reason` is 'address blocked' when Cloudflare refuses
 * the address itself (addressBlocked), which is no outage.
 */
export async function sendMail(env, to, mail, { repo = null, site_id = null } = {}) {
  const address = mailAddress(to);
  if (!customerMailOn(env) || !address || !mail) return { ok: false, reason: !address ? 'no address' : 'mail is off' };
  try {
    const res = await env.NOTIFY.send({
      to: address,
      from: { email: mailAddress(env.CUSTOMER_MAIL_FROM), name: 'Kiln' },
      replyTo: mailAddress(env.CUSTOMER_MAIL_REPLY_TO) || mailAddress(env.CUSTOMER_MAIL_FROM),
      subject: String(mail.subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
      text: ours(env) ? mail.text : withoutPostal(mail.text),
      html: ours(env) ? mail.html : withoutPostal(mail.html),
    });
    return { ok: true, id: res?.messageId || null };
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'customer_mail_failed', subject: String(mail.subject).slice(0, 80), err: String(e?.message || e).slice(0, 200) }));
    await noteProblem(env, { kind: 'email_not_sent', repo, site_id, detail: 'customer' });   // the problem tally (problems.js)
    return { ok: false, reason: addressBlocked(e) ? 'address blocked' : 'send failed' };
  }
}

/**
 * Send one message once: `key` names it (kind and site), and a marker in KV
 * says it has gone. The marker is written only after a send that worked, so a
 * failure is tried again on a later run; it is kept for 60 days, which is
 * longer than anything here could come round again.
 */
export async function sendOnce(env, key, to, mail, about = null) {
  if (!customerMailOn(env) || !mailAddress(to)) return { ok: false, reason: 'not sent' };
  const marker = `mail:${key}`;
  try { if (await env.KILN.get(marker)) return { ok: false, reason: 'already sent' }; } catch { /* a read that fails is not a reason to stay silent */ }
  // The site goes with it, so a mail that fails is counted with its site (the problem tally, problems.js).
  const sent = await sendMail(env, to, mail, { repo: about?.repo || null, site_id: about?.site_id || null });
  if (sent.ok) { try { await env.KILN.put(marker, String(Date.now()), { expirationTtl: 60 * 86400 }); } catch { /* the mail went: at worst it goes once more */ } }
  // The activity record (activity.js): the kind of email and the site it was about, nothing else.
  if (sent.ok) await noteEmailSent(env, key, about || {});
  return sent;
}

export const trialEndsAt = (createdAt, trialDays) => Number(createdAt) + trialDays * DAY;
