// The automatic notes, the trial emails and the "how Kiln works" email in the words the owner approved
// (the wording page, third version, Dec 5 2026), and the company's postal address at the foot of every email.
// The page's words are below as it has them: {first name}, {site}, {account page link}, {day}, {price}, and the
// operator's name ({operator_name} signs, {operator} in "This is {operator}").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOVE_NOTES, SERVICE_NOTES, wordsFor, previewNote, footer, FOOTER, AUTO_KEYS } from '../worker/auto-notes.js';
import { CLOSINGS } from '../worker/operator-write.js';
import { POSTAL, dayWords, dateWords, trialEndingMail, trialEndedMail, siteAddedMail, siteStartedMail, siteCopiedMail, copyFailedMail, signInLinkMail, editingStoppedMail, hostingEndingMail } from '../worker/mail.js';
import { prospectMail } from '../worker/prospects.js';

const PAGE = [
 [
  "hello",
  "Welcome to Kiln!",
  "Hi {first name}!\n\nThis is {operator}, the founder of Kiln. Thank you for signing up!\n\nI'd love to hear what you're hoping to do with Kiln. Knowing that helps me make sure it works well for you.\n\nWhen you're ready, the wizard on your Kiln account page will guide you through adding your site:\n{account page link}\n\nIf you have any questions along the way, please reply to this email. It comes straight to me.\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "no_site",
  "Adding your site to Kiln",
  "Hi {first name}!\n\nI noticed you haven't added your site to Kiln yet, so I wanted to make sure you have what you need.\n\nOn your Kiln account page, there's a wizard that will guide you through the steps to add your site:\n{account page link}\n\nWe're also happy to offer free setup. On that page, choose \"Have us set it up for you\" and enter your site's address. We'll make a copy of your site's pages in Kiln, get it ready for you to edit, and email you as soon as it's ready, usually within a few minutes.\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "no_site_last",
  "Your Kiln account",
  "Hi {first name},\n\nI wanted to follow up one last time about adding your site to Kiln. If you'd still like to try it, everything is ready for you on your Kiln account page:\n{account page link}\n\nIf now isn't the right time, we understand, and I won't send more reminders about it. If something about Kiln wasn't what you expected, I'd be grateful to hear what it was.\n\nThank you for your interest in Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "finish_setup",
  "Finishing the set-up of {site}",
  "Hi {first name}!\n\nI see that you added {site} to Kiln, but its set-up isn't finished yet, so it can't be edited.\n\nTo finish, open your Kiln account page and press Finish set-up on the site's row:\n{account page link}\n\nIf you ran into trouble setting it up, please reply to this email and tell me what you saw. I'll help you get it working.\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "try_one_change",
  "Making your first change on {site}",
  "Hi {first name}!\n\n{site} is set up in Kiln and ready to edit.\n\nThe best way to see how Kiln works is to make one small change. Open {site} from your Kiln account page, click on any text on the page, change a word, and press Publish:\n{account page link}\n\nIf anything doesn't look right, or you're not sure where to start, please reply and let me know. I'm glad to help!\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "first_publish",
  "Your first change is live",
  "Hi {first name}!\n\nI saw that your first change on {site} is live. Thank you for giving Kiln a real try!\n\nYou can change any text or picture the same way. If you come across something you can't change, or anything that doesn't work as you'd expect, please tell me. Those are exactly the things I want to fix.\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "invite",
  "Inviting someone to edit {site}",
  "Hi {first name}!\n\nWhen you signed up, you mentioned that other people will be editing {site}. When you're ready to bring them in, open the Kiln menu on your site and choose People & access. They can sign in with Google or with a link sent to their email, so they don't need a GitHub account.\n\nIf you'd like help setting this up, please reply to this email and let me know how I can help.\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "trial-soon:published",
  "Your Kiln trial for {site} ends {day}",
  "Hi {first name}!\n\nThis is a reminder that your free trial for {site} ends on {day}.\n\nTo keep editing, open your Kiln account page and press Subscribe on the site's row. It's {price} a month, and you can cancel at any time:\n{account page link}\n\nIf you'd like more time to decide, please reply to this email and I'll add another week. If you do nothing, editing will be switched off on {day}, and your site and everything you've published will stay as they are.\n\nThank you for trying Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "trial-soon:not",
  "Your Kiln trial for {site} ends {day}",
  "Hi {first name}!\n\nThis is a reminder that your free trial for {site} ends on {day}. It looks like you haven't had a chance to publish a change yet.\n\nIf you'd like to see how Kiln works before then, open {site} from your Kiln account page, click on any text, change a word, and press Publish. It takes about a minute:\n{account page link}\n\nIf you'd like more time, please reply to this email and I'll add another week. If you do nothing, editing will be switched off on {day}, and your site will stay as it is.\n\nThank you for trying Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "trial-ended",
  "Your Kiln trial for {site} has ended",
  "Hi {first name},\n\nYour free trial for {site} has ended, so editing through Kiln is now switched off. Nothing was charged. Your site and everything you published are unchanged.\n\nIf you'd like to continue, open your Kiln account page and press Subscribe on the site's row. Editing will be switched back on right away:\n{account page link}\n\nIf Kiln wasn't the right fit, I'd be grateful to know what was missing. Please reply to this email; I read every answer.\n\nThank you for trying Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "what_stopped_you",
  "A question about your Kiln trial",
  "Hi {first name}!\n\nThis is {operator} from Kiln. Your free trial for {site} ended a couple of days ago, and I'd like to understand what didn't work for you. Was it the set-up, something you needed that wasn't there, the price, or simply the timing?\n\nAny answer, even a few words, helps me improve Kiln.\n\nAnd if you'd like more time to try it, please reply to this email and I'll switch your trial back on for another week.\n\nThank you for trying Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "more_days_given",
  "Your trial has been extended",
  "Hi {first name}!\n\nAs you asked, I've switched your free trial for {site} back on. It now runs until {day}, and you can edit your site again.\n\nIf there's anything I can help with while you try it, please reply to this email and let me know.\n\nThanks again for taking the time to explore Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "thank_you",
  "Thank you!",
  "Hi {first name}!\n\nI saw that you subscribed to Kiln for {site}, and I wanted to thank you personally. It means a lot to have you as a customer.\n\nIf anything is ever confusing, slow, or missing, please reply to any of our emails. They come straight to me.\n\nThank you for being a Kiln customer!\n\n{operator_name}\nKiln"
 ],
 [
  "month_in",
  "Your first month with Kiln",
  "Hi {first name}!\n\nYou've been using Kiln for {site} for a month now, and I have one question, if you have a moment: what's one thing Kiln could do better for you?\n\nYour answer comes straight to me and helps decide what I work on next. Please reply to this email whenever you have a minute.\n\nThank you for being a Kiln customer!\n\n{operator_name}\nKiln"
 ],
 [
  "quiet_paying",
  "Checking in about {site}",
  "Hi {first name}!\n\nIt's been a while since you were last in Kiln, so I wanted to check that everything is working the way you need for {site}.\n\nIf something is getting in the way, or there's a change you'd like help with, please reply to this email and let me know how I can help.\n\nThank you for being a Kiln customer!\n\n{operator_name}\nKiln"
 ],
 [
  "cancel_why",
  "Your Kiln subscription",
  "Hi {first name},\n\nI saw that you cancelled your Kiln subscription for {site}. You're paid up until {day}, and everything will keep working until then.\n\nWould you tell me what led you to cancel? A short answer is plenty, and it helps me understand what to improve. Please reply to this email whenever you have a minute.\n\nThank you for being a Kiln customer!\n\n{operator_name}\nKiln"
 ],
 [
  "took_site_off",
  "{site} and Kiln",
  "Hi {first name},\n\nYesterday, {site} was removed from Kiln, and I wanted to ask whether something went wrong. If it did, I'd like to know so I can fix it. Please reply to this email and let me know.\n\nThank you for trying Kiln!\n\n{operator_name}\nKiln"
 ],
 [
  "prospect",
  "How Kiln works",
  "Hello,\n\nThis is {operator}, the founder of Kiln. Thank you for asking how Kiln would work for your site!\n\nWith Kiln, you change the words and pictures on your website by clicking on them, right on the page, and publishing when you're ready. If your site was made with a site builder, we make a copy of its pages in Kiln for you. If your site's files are on GitHub, Kiln works with them where they are.\n\nTo try it, sign up and tell us where your site is now. The first 7 days are free, and we don't ask for a card:\nhttps://app.kilncms.com/\n\nIf you have a question first, please reply to this email. It comes straight to me.\n\nThanks again for your interest in Kiln!\n\n{operator_name}\nKiln"
 ]
];
const page = Object.fromEntries(PAGE.map(([k, subject, body]) => [k, { subject, body }]));

const OP = { name: 'Grace Hopper', first: 'Grace' };
const env = { OPERATOR_NAME: OP.name, CLOUD_DASHBOARD: 'https://app.kilncms.com' };
const SITE = 'ada.example.com', LINK = 'https://app.kilncms.com', DAY = 'Friday, December 12';
const facts = (first) => ({ first, site_label: SITE, removed_site: SITE, dashboard: LINK, day: DAY, paid_until: DAY, operator: OP.first, operator_name: OP.name });
const filled = (s, { first = 'Ada', day = DAY, price = '$4.99' } = {}) => s
  .replace(/\{first name\}/g, first || 'there').replace(/\{site\}/g, SITE).replace(/\{account page link\}/g, LINK)
  .replace(/\{day\}/g, day).replace(/\{price\}/g, price).replace(/\{operator_name\}/g, OP.name).replace(/\{operator\}/g, OP.first);
const plain = (text) => {
  assert.doesNotMatch(text, /\{[^{}\n]*\}/, 'nothing left to fill');
  assert.doesNotMatch(text, /\[[^\]\n]*\]/, 'no square brackets');
  assert.doesNotMatch(text, /your dashboard asks|Kiln does|just reply|If you'd rather/i, 'none of the phrases the page took out');
};
const CLOSING_OF = { no_site_last: CLOSINGS.interest, what_stopped_you: CLOSINGS.trial, took_site_off: CLOSINGS.trial, thank_you: CLOSINGS.paid, month_in: CLOSINGS.paid, quiet_paying: CLOSINGS.paid, cancel_why: CLOSINGS.paid };

test('every automatic note on the page has a key, and come_back alone has no words of Kiln\'s', () => {
  const onPage = PAGE.map(([k]) => k).filter(k => AUTO_KEYS.includes(k));
  // The notes about a move (S3b) are on their own page (kiln-own-host-emails); their words are tested in cloud-own-host-s3b.test.js.
  // The sign-in notice (a service mail) is on its own page too; its words are tested in cloud-signin-notice.test.js.
  assert.deepEqual([...onPage, 'come_back', ...MOVE_NOTES, ...SERVICE_NOTES].sort(), [...AUTO_KEYS].sort());
  assert.equal(wordsFor('come_back', facts('Ada')), null);
});

for (const first of ['Ada', null]) {
  test(`each automatic note says the page's words exactly (${first ? 'with' : 'without'} a first name)`, () => {
    for (const key of AUTO_KEYS.filter(k => k !== 'come_back' && !MOVE_NOTES.includes(k) && !SERVICE_NOTES.includes(k))) {
      const w = wordsFor(key, facts(first));
      assert.equal(w.subject, filled(page[key].subject, { first }), `${key}: subject`);
      assert.equal(w.text, filled(page[key].body, { first }), `${key}: words`);
      assert.ok(w.text.startsWith(first ? `Hi ${first}` : 'Hi there'), `${key}: greeting`);
      assert.ok(w.text.endsWith(`\n\n${CLOSING_OF[key] || CLOSINGS.new}\n\n${OP.name}\nKiln`), `${key}: closing line, then the signature`);
      plain(w.subject + '\n' + w.text);
    }
  });
}

test('the note after a first publish adds the page\'s own-domain line for a site Kiln hosts, before the closing line', () => {
  const w = wordsFor('first_publish', { ...facts('Ada'), hosted: true });
  const line = `When you'd like to use your own domain for ${SITE}, please reply and I'll walk you through it.`;
  assert.equal(w.text, filled(page.first_publish.body).replace(`\n\n${CLOSINGS.new}`, `\n\n${line}\n\n${CLOSINGS.new}`));
});

test('a note as it goes: the words, the stop line, and the postal address under it', () => {
  assert.equal(FOOTER, "You're receiving this because you have a Kiln account. Stop these emails:");
  assert.equal(POSTAL, 'Kiln, Wilder Idea LLC, 1445 Woodmont Ln NW #603, Atlanta, GA 30318');
  for (const key of AUTO_KEYS.filter(k => k !== 'come_back' && !SERVICE_NOTES.includes(k))) {
    const p = previewNote(env, key);
    assert.equal(p.text, `${p.body}\n\n${footer('https://kiln.example/notes/stop?t=…')}`);
    assert.ok(p.text.endsWith(`\n\n${FOOTER} https://kiln.example/notes/stop?t=…\n${POSTAL}`), `${key}: stop line, then the postal address`);
    plain(p.text.replace('{', '(').replace('}', ')').replace(/\?t=…/, ''));
  }
  // A service mail (the sign-in notice) has no stop line: the postal address alone, under the words.
  for (const key of SERVICE_NOTES) {
    const p = previewNote(env, key);
    assert.equal(p.text, `${p.body}\n\n${POSTAL}`, key);
    assert.doesNotMatch(p.text, /Stop these emails/, key);
  }
});

const ENDS = Date.UTC(2026, 11, 12, 15);
const about = { origin: `https://${SITE}`, endsAt: ENDS, dashboard: LINK, operator: OP.name };
const mailEnd = (m) => { assert.ok(m.text.endsWith(`\n${POSTAL}\n`), 'the postal address is the last line'); assert.ok(m.html.includes(POSTAL)); plain(m.text); };

for (const first of ['Ada', null]) {
  test(`the two "ends soon" emails and the "ended" email say the page's words (${first ? 'with' : 'without'} a first name)`, () => {
    const day = dayWords(ENDS);
    const cases = [
      [trialEndingMail({ ...about, plan: 'cloud', published: true, first }), 'trial-soon:published'],
      [trialEndingMail({ ...about, plan: 'cloud', published: null, first }), 'trial-soon:published'],
      [trialEndingMail({ ...about, plan: 'cloud', published: false, first }), 'trial-soon:not'],
      [trialEndedMail({ ...about, plan: 'cloud', first }), 'trial-ended'],
    ];
    for (const [m, key] of cases) {
      assert.equal(m.subject, filled(page[key].subject, { first, day }), key);
      assert.ok(m.text.startsWith(`${filled(page[key].body, { first, day })}\n\nYou are getting this because ${SITE}`), `${key}: the page's words, then why it came`);
      assert.ok(m.text.includes(`\n\n${CLOSINGS.trial}\n\n${OP.name}\nKiln\n\n`), `${key}: closing line and signature`);
      mailEnd(m);
    }
  });
}

test('for a site Kiln hosts, the trial emails carry the page\'s sentences about staying online and the files, and its price', () => {
  const day = dayWords(ENDS);
  const soon = trialEndingMail({ ...about, plan: 'managed', kept: true, published: true, first: 'Ada' });
  const hosted = ` Because we host ${SITE}, it will stay online for three days after that and then go offline. We'll keep its files for 30 days in case you come back.`;
  const body = filled(page['trial-soon:published'].body, { day, price: '$14.99' }).replace(`as they are.\n\n${CLOSINGS.trial}`, `as they are.${hosted}\n\n${CLOSINGS.trial}`);
  assert.ok(soon.text.startsWith(body + '\n\n'), soon.text);
  const not = trialEndingMail({ ...about, plan: 'managed', kept: true, published: false, first: 'Ada' });
  assert.ok(not.text.includes(`your site will stay as it is.${hosted}\n\n`));
  const down = ENDS + 3 * 86400e3;
  const ended = trialEndedMail({ ...about, plan: 'managed', kept: true, first: 'Ada', downAt: down });
  const sentence = ` ${SITE} will stay online until ${dateWords(down)} and then go offline. We'll keep its files until ${dateWords(down + 30 * 86400e3)}, and subscribing before then brings everything back.`;
  assert.ok(ended.text.includes(`published are unchanged.${sentence}\n\n`), ended.text);
  for (const m of [soon, not, ended]) mailEnd(m);
});

test('the offer of more time stays in words the reply check knows, and only where there is an operator to read the reply', () => {
  const OFFERS_TIME = /\bmore (free )?(time|days)\b|\b(7|seven) (more|extra) (free )?days\b/i;   // replies-in.js
  for (const published of [true, false, null]) {
    assert.match(trialEndingMail({ ...about, plan: 'cloud', published, first: 'Ada' }).text, OFFERS_TIME);
    const none = trialEndingMail({ ...about, operator: null, plan: 'cloud', published, first: 'Ada' }).text;
    assert.doesNotMatch(none, /more time/);
    assert.ok(none.includes('\n\nThank you for trying Kiln!\n\nKiln\n\n'), 'signed Kiln alone');
  }
  assert.match(wordsFor('what_stopped_you', facts('Ada')).text, OFFERS_TIME);
});

test('the "how Kiln works" email says the page\'s words, with its own line and the postal address at the foot', () => {
  const m = prospectMail(env);
  assert.equal(m.subject, page.prospect.subject);
  const body = filled(page.prospect.body).replace('https://app.kilncms.com\n', 'https://app.kilncms.com/\n');
  assert.ok(m.text.startsWith(body + '\n\n'));
  assert.ok(m.text.endsWith("You're receiving this because this address was entered on kilncms.com to ask how Kiln works. We won't email you again unless you sign up.\n" + POSTAL));
});

test('every other email Kiln sends to a person ends with the postal address', () => {
  const mails = [
    siteAddedMail({ origin: about.origin, plan: 'cloud', endsAt: ENDS, dashboard: LINK }),
    siteStartedMail({ name: 'Ada', address: 'https://ada.kiln.site', endsAt: ENDS, dashboard: LINK }),
    siteCopiedMail({ name: 'Ada', address: 'https://ada.kiln.site', from: 'https://ada.example.com', pages: 3, endsAt: ENDS, dashboard: LINK }),
    copyFailedMail({ address: 'https://ada.example.com', why: 'It did not answer.', next: 'Try again later.', dashboard: LINK }),
    signInLinkMail({ site: SITE, link: 'https://auth.example/l', code: '123456' }),
    signInLinkMail({ dashboard: true, link: 'https://auth.example/l', code: '123456' }),
    signInLinkMail({ confirm: true, link: 'https://auth.example/l' }),
    editingStoppedMail({ origin: about.origin, plan: 'managed', endsAt: ENDS, dashboard: LINK }),
    hostingEndingMail({ origin: about.origin, plan: 'managed', endsAt: ENDS, dashboard: LINK }),
  ];
  for (const m of mails) { assert.ok(m.text.endsWith(`\n${POSTAL}\n`), m.subject); assert.ok(m.html.includes(POSTAL), m.subject); }
});
