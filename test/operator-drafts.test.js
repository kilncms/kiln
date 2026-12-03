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
const QUIET = ['no_site_last', 'cancel_why', 'site_taken_off'];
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

test('drafts: there are twenty, each with the words the compose dialog lists it by, and anything else is no draft', () => {
  assert.deepEqual(DRAFT_KINDS, ['blank', 'say_hello', 'not_set_up', 'no_site_last', 'copied_for_you', 'stuck_setup', 'not_published', 'first_publish', 'invite', 'trial_ending', 'trial_ended', 'site_taken_off', 'cancel_why', 'more_days_given', 'come_back', 'check_in', 'payment_failed', 'thank_you_paid', 'paid_month', 'its_live']);
  assert.deepEqual(VOICED.filter(k => !DRAFT_KINDS.includes(k)), []);
  assert.deepEqual(DRAFTS.map(d => d[1]), ['A blank note', 'Say hello', 'Not set up yet', 'Still want to try Kiln?', 'Your site is copied in', 'Stuck in set-up', 'Try one change', 'First change is live', 'Let someone else edit', 'Trial ending', 'Trial ended: what stopped you', 'Took their site off: why', 'Cancelled: why', '7 more days added', 'Come back, with a reason', 'Check in', 'Payment failed', 'Thank you for subscribing', 'A month in', 'What you asked for is live']);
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
  fourWays('say_hello', 'Welcome to Kiln! Quick question', (hi, end, operator) => `${hi}

${operator ? 'This is Olive, the founder of Kiln, and I wanted to say thanks for signing up!' : 'Thanks so much for signing up for Kiln!'}

I'm curious what brought you here. What's the site you have in mind, and what would you love to be able to change on it yourself?

If you'd rather skip the setup, just reply with your site's address and I'll get it into Kiln for you. Happy to do it.${end}`);
});

test('drafts: not_set_up', () => {
  fourWays('not_set_up', 'Want a hand getting your site in?', (hi, end) => `${hi}

I noticed your site isn't in Kiln yet. No worries at all, that first step is where most people pause.

If you send me your site's address (or your GitHub repository), I'll set it up for you. It usually takes me a few minutes, and then you can start clicking on things and changing them.

Just hit reply!${end}`);
});

test('drafts: no_site_last, invite, cancel_why, site_taken_off and more_days_given', () => {
  fourWays('no_site_last', 'Still thinking about Kiln?', (hi, end) => `${hi}

Last note from me on this, I promise! If you'd still like to try Kiln on your site, reply with its address and I'll take care of the setup.

And if the timing isn't right, no hard feelings at all. Thanks for stopping by!${end}`);
  fourWays('invite', 'Want someone else to edit Rowing Club too?', (hi, end) => `${hi}

You mentioned other people will be editing Rowing Club, so here's how to let them in: open the Kiln menu on your site and choose People & access. They sign in with Google or a link sent to their email. No GitHub account, no passwords to hand out.

Shout if you'd like me to add them for you.${end}`);
  fourWays('cancel_why', 'Sorry to see you go', (hi, end) => `${hi}

I saw that you cancelled Kiln for Rowing Club. You're paid up until the end of your billing period, and everything stays exactly as it is until then.

Would you tell me what made you cancel? One line is plenty. I'd much rather hear the hard truth than guess.

Thank you for being a customer. It meant a lot.${end}`);
  fourWays('site_taken_off', 'Did something go wrong?', (hi, end) => `${hi}

I noticed Rowing Club came off Kiln, and I wanted to ask what happened. Did something break, or was it just not the right fit?

Either way, thanks for trying it. If there's anything I could have done better, I'd love to know.${end}`, { removed_site: 'Rowing Club' });
  fourWays('more_days_given', 'Done! You have another week', (hi, end) => `${hi}

You asked for more time, and you've got it: Rowing Club is back on its free trial until Thursday, December 10, and editing is on again.

If I can help with anything while you're trying it, just reply.${end}`);
  assert.match(draftFor('more_days_given', {}).text, /^Hi there!\n\nYou asked for more time, and you've got it: your site is back on its free trial for another week, and editing is on again\./);
});

test('drafts: stuck_setup', () => {
  fourWays('stuck_setup', 'Almost there with Rowing Club!', (hi, end) => `${hi}

Rowing Club is in Kiln, but the setup isn't quite finished, so nothing can be edited yet. You're one step away!

Open your dashboard and press Finish set-up on the site's row:
https://app.example

Or just reply and I'll finish it for you. Either way works for me.${end}`);
  assert.deepEqual(draftFor('stuck_setup', {}), { subject: 'Almost there with your site!', text: 'Hi there!\n\nYour site is in Kiln, but the setup isn\'t quite finished, so nothing can be edited yet. You\'re one step away!\n\nOpen your dashboard and press Finish set-up on the site\'s row.\n\nOr just reply and I\'ll finish it for you. Either way works for me.' });
});

test('drafts: not_published, with the link the editor opens at', () => {
  fourWays('not_published', 'Try changing one thing on Rowing Club', (hi, end) => `${hi}

Rowing Club is all set up in Kiln, which is the hard part done. Nice!

Now the fun bit: open the link below, click on any heading, change a word, and press Publish. That's really all there is to it, and it's the quickest way to see if Kiln is right for you.

https://club.example/kiln

If anything looks odd, tell me what you see and I'll sort it out.${end}`);
  // A site Kiln keeps is opened from the dashboard.
  assert.match(draftFor('not_published', { ...FACTS, editor_link: 'https://app.example' }).text, /if Kiln is right for you\.\n\nhttps:\/\/app\.example\n\nIf anything/);
  assert.equal(draftFor('not_published', { site_label: 'Rowing Club' }).text, 'Hi there!\n\nRowing Club is all set up in Kiln, which is the hard part done. Nice!\n\nNow the fun bit: open Rowing Club from your dashboard, click on any heading, change a word, and press Publish. That\'s really all there is to it, and it\'s the quickest way to see if Kiln is right for you.\n\nIf anything looks odd, tell me what you see and I\'ll sort it out.');
});

test('drafts: first_publish, for a site on GitHub and for one Kiln hosts', () => {
  fourWays('first_publish', 'Your first change is live!', (hi, end) => `${hi}

I just saw your first change go live on Rowing Club. That's great!

From here, most people swap a photo or tidy up the footer next. And if you ran into anything you couldn't change, please tell me. That's exactly the kind of thing I want to fix.${end}`);
  fourWays('first_publish', 'Your first change is live!', (hi, end) => `${hi}

I just saw your first change go live on Rowing Club. That's great!

When you're ready to put Rowing Club on your own domain, just reply and I'll walk you through it.${end}`, { hosted: true });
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

${operator ? 'It\'s Olive from Kiln. ' : ''}Your trial for Rowing Club wrapped up a couple of days ago, and I'm honestly curious what got in the way. Was it the setup? Something Kiln couldn't do? The price? Or just bad timing?

Whatever it was, you won't hurt my feelings. A one-line answer helps me make Kiln better for the next person.

And if you simply ran out of time, reply "more time" and I'll switch your trial back on for a week.

Thanks for giving Kiln a try!${end}`;
  fourWays('trial_ended', 'Can I ask what happened?', words);
  fourWays('trial_ended', 'Can I ask what happened?', words, { published: true });
});

test('drafts: come_back, with their own words and the two parts only the operator can fill', () => {
  fourWays('come_back', 'You were right about [the thing]', (hi, end) => `${hi}

When your Kiln trial ended, you told me "I could not change the menu". I've fixed that: [what changed].

If you'd like to try again, reply and I'll turn your trial back on for 7 days. Sign in at https://app.example and it's all where you left it.

Either way, thanks for telling me. It made Kiln better.${end}`);
  assert.match(draftFor('come_back', { ...FACTS, told: null }).text, /you told me "\[what they told you\]"\. I've fixed that/);
});

test('drafts: check_in', () => {
  fourWays('check_in', 'Checking in on Rowing Club', (hi, end) => `${hi}

It's been a little while since you were last in Kiln, so I wanted to check in. Is everything working the way you need for Rowing Club?

If something's in the way, or there's a change you've been meaning to make and haven't gotten to, tell me and I'll help.${end}`);
  assert.equal(draftFor('check_in', {}).subject, 'Checking in on your site');
});

test('drafts: payment_failed, with the day editing stops when there is one', () => {
  fourWays('payment_failed', 'Your Kiln payment didn\'t go through', (hi, end) => `${hi}

The last charge for Rowing Club didn't go through, and editing stops on Saturday, December 12 unless a later one does.

You can update the card under Manage billing in your dashboard: https://app.example

If something else is going on, reply and tell me.${end}`);
  fourWays('payment_failed', 'Your Kiln payment didn\'t go through', (hi, end) => `${hi}

The last charge for Rowing Club didn't go through.

You can update the card under Manage billing in your dashboard: https://app.example

If something else is going on, reply and tell me.${end}`, { stops_day: null });
});

test('drafts: thank_you_paid', () => {
  fourWays('thank_you_paid', 'Thank you!', (hi, end) => `${hi}

I just saw that you subscribed for Rowing Club, and I wanted to say thank you. Kiln is a small company and I'm the person behind it, so every single customer genuinely matters to me.

If anything is ever slow, confusing or missing, please tell me. You've got a direct line: just reply to any email from Kiln.${end}`);
});

test('drafts: paid_month', () => {
  fourWays('paid_month', 'A month in! How\'s it going?', (hi, end) => `${hi}

You've had Rowing Club on Kiln for a month now. Thank you for sticking with it!

I'd love to hear one thing: what do you wish Kiln did better? Big or small, I read everything, and a lot of what I build comes straight from notes like yours.${end}`);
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
