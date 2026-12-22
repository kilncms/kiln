/**
 * The drafts of the operator's notes (worker/operator-write.js draftFor):
 * the exact words of each, for a person with a name and one without, on a
 * service that has the operator's name and one that has not. A draft is
 * plain text. The drafts the automatic notes use (VOICED) greet "Hi <first
 * name>!" or "Hi there!" (a quieter few with a comma) and end with the
 * operator's full name and "Kiln" on the line below; the others greet "Hi
 * <first name>," or "Hi," and end with the operator's first name. Without
 * the operator's name there is no signature.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFTS, DRAFT_KINDS, VOICED, draftFor, firstName } from '../worker/operator-write.js';

const FACTS = {
  site_label: 'Rowing Club', site_origin: 'https://club.example', editor_link: 'https://club.example/kiln', day: 'Thursday, December 10', stops_day: 'Saturday, December 12',
  price: '$4.99', dashboard: 'https://app.example', published: false, hosted: false, told: 'I could not change the menu', asked: 'Can I edit the footer?',
};
/** The automatic notes that greet with a comma. */
const QUIET = ['no_site_last', 'cancel_why', 'site_taken_off', 'signin_changed'];
/** Each draft four ways: with and without the person's name, with and without the operator's. */
function fourWays(kind, subject, words, facts = {}) {
  for (const first of ['Ben', null]) {
    for (const operator of ['Olive', null]) {
      const voiced = VOICED.includes(kind), mark = QUIET.includes(kind) ? ',' : '!';
      const hi = voiced ? `Hi ${first || 'there'}${mark}` : first ? 'Hi Ben,' : 'Hi,';
      const end = !operator ? '' : voiced ? '\n\nOlive Example\nKiln' : '\n\nOlive';
      assert.deepEqual(draftFor(kind, { ...FACTS, ...facts, first, operator, operator_name: operator ? 'Olive Example' : null }), { subject, text: words(hi, end, operator) }, `${kind}, name ${first}, operator ${operator}`);
    }
  }
}

test('drafts: there are twenty-three (two about a move to their own host, one the sign-in notice; the day-14 notice is a service mail), each with the words the compose dialog lists it by, and anything else is no draft', () => {
  assert.deepEqual(DRAFT_KINDS, ['blank', 'say_hello', 'not_set_up', 'no_site_last', 'copied_for_you', 'stuck_setup', 'not_published', 'first_publish', 'invite', 'trial_ending', 'trial_ended', 'site_taken_off', 'cancel_why', 'more_days_given', 'come_back', 'check_in', 'payment_failed', 'thank_you_paid', 'paid_month', 'its_live', 'move_step_left', 'move_done', 'signin_changed']);
  assert.deepEqual(VOICED.filter(k => !DRAFT_KINDS.includes(k)), []);
  assert.deepEqual(DRAFTS.map(d => d[1]), ['A blank note', 'Say hello', 'Not set up yet', 'Still want to try Kiln?', 'Your site is copied in', 'Stuck in set-up', 'Try one change', 'First change is live', 'Let someone else edit', 'Trial ending', 'Trial ended: what stopped you', 'Took their site off: why', 'Cancelled: why', '7 more days added', 'Come back, with a reason', 'Check in', 'Payment failed', 'Thank you for subscribing', 'A month in', 'What you asked for is live', 'One step left to publish from their host', 'Now published by their host', 'A way to sign in was added or removed']);
  for (const [kind] of DRAFTS) {
    const d = draftFor(kind, { ...FACTS, first: 'Ben', operator: 'Olive', operator_name: 'Olive Example' });
    assert.equal(typeof d.subject, 'string');
    assert.equal(/\r|<[a-z]/i.test(d.subject + d.text), false, `${kind} is plain text`);
    assert.equal(d.text.endsWith(VOICED.includes(kind) ? '\n\nOlive Example\nKiln' : '\n\nOlive'), true, `${kind} ends with the signature`);
    // Without the full name, a voiced note is signed with the first name.
    if (VOICED.includes(kind)) assert.equal(draftFor(kind, { ...FACTS, operator: 'Olive' }).text.endsWith('\n\nOlive\nKiln'), true, kind);
    assert.equal(d.text.includes('—'), false);
    assert.equal(draftFor(kind, {}).text.includes('undefined'), false, `${kind} with nothing known`);
    assert.equal(draftFor(kind, undefined).text.includes('null'), false);
  }
  for (const not of ['', 'welcome', 'trial_quiet', 'toString', null, undefined, 5]) assert.equal(draftFor(not, FACTS), null, String(not));
});

test('drafts: the greeting uses the first word of a name, and an address or a handle is no name', () => {
  assert.equal(firstName('Ben Example'), 'Ben');
  assert.equal(firstName('  Ben\n Example '), 'Ben');
  assert.equal(firstName('Ben'), 'Ben');
  for (const none of ['', '   ', null, undefined, 'ben@example.com', '@ben-example', '<b>Ben</b> Example']) assert.equal(firstName(none), '', String(none));
  assert.equal(firstName('x'.repeat(90)).length, 40);
});

test('drafts: blank is a greeting, room to write, and the signature', () => {
  fourWays('blank', '', (hi, end) => `${hi}\n\n${end}`);
  assert.equal(draftFor('blank', { first: 'Ben', operator: 'Olive' }).text, 'Hi Ben,\n\n\n\nOlive');
  assert.equal(draftFor('blank', {}).text, 'Hi,\n\n');
});

test('drafts: say_hello', () => {
  fourWays('say_hello', 'Welcome to Kiln!', (hi, end, operator) => `${hi}

${operator ? 'This is Olive, the founder of Kiln. Thank you for signing up!' : 'Thank you for signing up for Kiln!'}

I'd love to hear what you're hoping to do with Kiln. Knowing that helps me make sure it works well for you.

When you're ready, the wizard on your Kiln account page will guide you through adding your site:
https://app.example

If you have any questions along the way, please reply to this email. It comes straight to me.

Thanks again for taking the time to explore Kiln!${end}`);
});

test('drafts: not_set_up', () => {
  fourWays('not_set_up', 'Adding your site to Kiln', (hi, end) => `${hi}

I noticed you haven't added your site to Kiln yet, so I wanted to make sure you have what you need.

On your Kiln account page, there's a wizard that will guide you through the steps to add your site:
https://app.example

We're also happy to offer free setup. On that page, choose "Have us set it up for you" and enter your site's address. We'll make a copy of your site's pages in Kiln, get it ready for you to edit, and email you as soon as it's ready, usually within a few minutes.

Thanks again for taking the time to explore Kiln!${end}`);
});

test('drafts: no_site_last, invite, cancel_why, site_taken_off and more_days_given', () => {
  fourWays('no_site_last', 'Your Kiln account', (hi, end) => `${hi}

I wanted to follow up one last time about adding your site to Kiln. If you'd still like to try it, everything is ready for you on your Kiln account page:
https://app.example

If now isn't the right time, we understand, and I won't send more reminders about it. If something about Kiln wasn't what you expected, I'd be grateful to hear what it was.

Thank you for your interest in Kiln!${end}`);
  fourWays('invite', 'Inviting someone to edit Rowing Club', (hi, end) => `${hi}

When you signed up, you mentioned that other people will be editing Rowing Club. When you're ready to bring them in, open the Kiln menu on your site and choose People & access. They can sign in with Google or with a link sent to their email, so they don't need a GitHub account.

If you'd like help setting this up, please reply to this email and let me know how I can help.

Thanks again for taking the time to explore Kiln!${end}`);
  fourWays('cancel_why', 'Your Kiln subscription', (hi, end) => `${hi}

I saw that you cancelled your Kiln subscription for Rowing Club. You're paid up until the end of your billing period, and everything will keep working until then.

Would you tell me what led you to cancel? A short answer is plenty, and it helps me understand what to improve. Please reply to this email whenever you have a minute.

Thank you for being a Kiln customer!${end}`);
  fourWays('site_taken_off', 'Rowing Club and Kiln', (hi, end) => `${hi}

Yesterday, Rowing Club was removed from Kiln, and I wanted to ask whether something went wrong. If it did, I'd like to know so I can fix it. Please reply to this email and let me know.

Thank you for trying Kiln!${end}`, { removed_site: 'Rowing Club' });
  // With no site named, the subject and the sentence say "your site", capitalised where it starts the subject.
  assert.deepEqual(draftFor('site_taken_off', {}), { subject: 'Your site and Kiln', text: 'Hi there,\n\nYesterday, your site was removed from Kiln, and I wanted to ask whether something went wrong. If it did, I\'d like to know so I can fix it. Please reply to this email and let me know.\n\nThank you for trying Kiln!' });
  fourWays('more_days_given', 'Your trial has been extended', (hi, end) => `${hi}

As you asked, I've switched your free trial for Rowing Club back on. It now runs until Thursday, December 10, and you can edit your site again.

If there's anything I can help with while you try it, please reply to this email and let me know.

Thanks again for taking the time to explore Kiln!${end}`);
  assert.match(draftFor('more_days_given', {}).text, /^Hi there!\n\nAs you asked, I've switched your free trial for your site back on\. It now runs for another week, and you can edit your site again\./);
});

test('drafts: stuck_setup', () => {
  fourWays('stuck_setup', 'Finishing the set-up of Rowing Club', (hi, end) => `${hi}

I see that you added Rowing Club to Kiln, but its set-up isn't finished yet, so it can't be edited.

To finish, open your Kiln account page and press Finish set-up on the site's row:
https://app.example

If you ran into trouble setting it up, please reply to this email and tell me what you saw. I'll help you get it working.

Thanks again for taking the time to explore Kiln!${end}`);
  assert.deepEqual(draftFor('stuck_setup', {}), { subject: 'Finishing the set-up of your site', text: 'Hi there!\n\nI see that you added your site to Kiln, but its set-up isn\'t finished yet, so it can\'t be edited.\n\nTo finish, open your Kiln account page and press Finish set-up on the site\'s row.\n\nIf you ran into trouble setting it up, please reply to this email and tell me what you saw. I\'ll help you get it working.\n\nThanks again for taking the time to explore Kiln!' });
});

test('drafts: not_published, with the account page link (never the editor link)', () => {
  fourWays('not_published', 'Making your first change on Rowing Club', (hi, end) => `${hi}

Rowing Club is set up in Kiln and ready to edit.

The best way to see how Kiln works is to make one small change. Open Rowing Club from your Kiln account page, click on any text on the page, change a word, and press Publish:
https://app.example

If anything doesn't look right, or you're not sure where to start, please reply and let me know. I'm glad to help!

Thanks again for taking the time to explore Kiln!${end}`);
  // The link is always the account page, whatever the editor's address is.
  for (const editor_link of ['https://club.example/kiln', 'https://app.example']) {
    const t = draftFor('not_published', { ...FACTS, editor_link }).text;
    assert.match(t, /and press Publish:\nhttps:\/\/app\.example\n\nIf anything/);
    assert.equal(t.includes('club.example/kiln'), false);
  }
  assert.equal(draftFor('not_published', { site_label: 'Rowing Club' }).text, 'Hi there!\n\nRowing Club is set up in Kiln and ready to edit.\n\nThe best way to see how Kiln works is to make one small change. Open Rowing Club from your Kiln account page, click on any text on the page, change a word, and press Publish.\n\nIf anything doesn\'t look right, or you\'re not sure where to start, please reply and let me know. I\'m glad to help!\n\nThanks again for taking the time to explore Kiln!');
  // With no site named, the sentence that starts with it says "Your site".
  assert.match(draftFor('not_published', {}).text, /^Hi there!\n\nYour site is set up in Kiln and ready to edit\.\n\nThe best way to see how Kiln works is to make one small change\. Open your site from/);
});

test('drafts: first_publish, for a site on GitHub and for one Kiln hosts', () => {
  fourWays('first_publish', 'Your first change is live', (hi, end) => `${hi}

I saw that your first change on Rowing Club is live. Thank you for giving Kiln a real try!

You can change any text or picture the same way. If you come across something you can't change, or anything that doesn't work as you'd expect, please tell me. Those are exactly the things I want to fix.

Thanks again for taking the time to explore Kiln!${end}`);
  fourWays('first_publish', 'Your first change is live', (hi, end) => `${hi}

I saw that your first change on Rowing Club is live. Thank you for giving Kiln a real try!

You can change any text or picture the same way. If you come across something you can't change, or anything that doesn't work as you'd expect, please tell me. Those are exactly the things I want to fix.

When you'd like to use your own domain for Rowing Club, please reply and I'll walk you through it.

Thanks again for taking the time to explore Kiln!${end}`, { hosted: true });
});

test('drafts: trial_ending, for someone who has published and for someone who has not', () => {
  fourWays('trial_ending', '2 days left on your trial', (hi, end) => `${hi}

You've published changes with Kiln. Your trial ends on Thursday, December 10.

To keep editing, it's $4.99 a month for this site: https://app.example

Need longer to decide? Reply "more time" and I'll add a week.${end}`, { published: true });
  fourWays('trial_ending', 'Need more time?', (hi, end) => `${hi}

Your trial ends on Thursday, December 10, and it looks like you haven't published a change yet. That's fine.

If you need more time, reply and I'll add a week. If something got in the way, tell me what, and I'll help.${end}`);
  assert.match(draftFor('trial_ending', { ...FACTS, published: true, price: '$14.99' }).text, /it's \$14\.99 a month for this site/);
});

test('drafts: trial_ended, asking what got in the way, with more time offered', () => {
  const words = (hi, end, operator) => `${hi}

${operator ? 'This is Olive from Kiln. ' : ''}Your free trial for Rowing Club ended a couple of days ago, and I'd like to understand what didn't work for you. Was it the set-up, something you needed that wasn't there, the price, or simply the timing?

Any answer, even a few words, helps me improve Kiln.

And if you'd like more time to try it, please reply to this email and I'll switch your trial back on for another week.

Thank you for trying Kiln!${end}`;
  fourWays('trial_ended', 'A question about your Kiln trial', words);
  fourWays('trial_ended', 'A question about your Kiln trial', words, { published: true });
});

test('drafts: come_back, with their own words and the two parts only the operator can fill', () => {
  fourWays('come_back', 'You were right about [the thing]', (hi, end) => `${hi}

When your Kiln trial ended, you told me "I could not change the menu". I've fixed that: [what changed].

If you'd like to try again, reply and I'll turn your trial back on for 7 days. Sign in at https://app.example and it's all where you left it.

Either way, thanks for telling me. It made Kiln better.${end}`);
  assert.match(draftFor('come_back', { ...FACTS, told: null }).text, /you told me "\[what they told you\]"\. I've fixed that/);
});

test('drafts: check_in', () => {
  fourWays('check_in', 'Checking in about Rowing Club', (hi, end) => `${hi}

It's been a while since you were last in Kiln, so I wanted to check that everything is working the way you need for Rowing Club.

If something is getting in the way, or there's a change you'd like help with, please reply to this email and let me know how I can help.

Thank you for being a Kiln customer!${end}`);
  assert.equal(draftFor('check_in', {}).subject, 'Checking in about your site');
});

test('drafts: payment_failed, with the day editing stops when there is one', () => {
  fourWays('payment_failed', 'Your Kiln payment didn\'t go through', (hi, end) => `${hi}

The last charge for Rowing Club didn't go through, and editing stops on Saturday, December 12 unless a later one does.

To pay with a new card, press Update the card on the site's row on your Kiln account page: https://app.example

On Stripe's page, press your plan, then Update payment method. Add your card and press Pay and save. That pays the open bill, and the new card is used from then on.

If something else is going on, reply and tell me.${end}`);
  fourWays('payment_failed', 'Your Kiln payment didn\'t go through', (hi, end) => `${hi}

The last charge for Rowing Club didn't go through.

To pay with a new card, press Update the card on the site's row on your Kiln account page: https://app.example

On Stripe's page, press your plan, then Update payment method. Add your card and press Pay and save. That pays the open bill, and the new card is used from then on.

If something else is going on, reply and tell me.${end}`, { stops_day: null });
});

test('drafts: thank_you_paid', () => {
  fourWays('thank_you_paid', 'Thank you!', (hi, end) => `${hi}

I saw that you subscribed to Kiln for Rowing Club, and I wanted to thank you personally. It means a lot to have you as a customer.

If anything is ever confusing, slow, or missing, please reply to any of our emails. They come straight to me.

Thank you for being a Kiln customer!${end}`);
});

test('drafts: paid_month', () => {
  fourWays('paid_month', 'Your first month with Kiln', (hi, end) => `${hi}

You've been using Kiln for Rowing Club for a month now, and I have one question, if you have a moment: what's one thing Kiln could do better for you?

Your answer comes straight to me and helps decide what I work on next. Please reply to this email whenever you have a minute.

Thank you for being a Kiln customer!${end}`);
});

test('drafts: its_live, with what they asked for in their words', () => {
  fourWays('its_live', 'What you asked for is live', (hi, end) => `${hi}

You asked: "Can I edit the footer?". It's live now: [what changed, in a sentence].

[What they need to do to get it, if anything.]

Thanks for asking. It made Kiln better.${end}`);
  assert.match(draftFor('its_live', { ...FACTS, asked: null }).text, /You asked: "\[their words\]"\. It's live now/);
  // Their words go in as one line of text, cut where a card's field would be.
  const long = draftFor('its_live', { ...FACTS, asked: `a footer\n\n<script>alert(1)</script> ${'x'.repeat(400)}` }).text;
  assert.match(long, /You asked: "a footer <script>alert\(1\)<\/script> x+"\. It's live now/);
  assert.equal(long.split('"')[1].length, 280);
});
