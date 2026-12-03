/**
 * The drafts of the operator's notes (worker/operator-write.js draftFor):
 * the exact words of each, for a person with a name and one without, on a
 * service that has the operator's name and one that has not. A draft is
 * plain text, greets with "Hi <first name>," or "Hi,", and ends with the
 * operator's first name on a line of its own, or with no signature.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFTS, DRAFT_KINDS, draftFor, firstName } from '../worker/operator-write.js';

const FACTS = {
  site_label: 'Rowing Club', site_origin: 'https://club.example', editor_link: 'https://club.example/kiln', day: 'Thursday, December 10', stops_day: 'Saturday, December 12',
  price: '$4.99', dashboard: 'https://app.example', published: false, hosted: false, told: 'I could not change the menu', asked: 'Can I edit the footer?',
};
/** Each draft four ways: with and without the person's name, with and without the operator's. */
function fourWays(kind, subject, words, facts = {}) {
  for (const first of ['Ben', null]) {
    for (const operator of ['Olive', null]) {
      const hi = first ? 'Hi Ben,' : 'Hi,';
      const end = operator ? '\n\nOlive' : '';
      assert.deepEqual(draftFor(kind, { ...FACTS, ...facts, first, operator }), { subject, text: words(hi, end, operator) }, `${kind}, name ${first}, operator ${operator}`);
    }
  }
}

test('drafts: there are twenty, each with the words the compose dialog lists it by, and anything else is no draft', () => {
  assert.deepEqual(DRAFT_KINDS, ['blank', 'say_hello', 'not_set_up', 'no_site_last', 'copied_for_you', 'stuck_setup', 'not_published', 'first_publish', 'invite', 'trial_ending', 'trial_ended', 'site_taken_off', 'cancel_why', 'more_days_given', 'come_back', 'check_in', 'payment_failed', 'thank_you_paid', 'paid_month', 'its_live']);
  assert.deepEqual(DRAFTS.map(d => d[1]), ['A blank note', 'Say hello', 'Not set up yet', 'Still want to try Kiln?', 'Your site is copied in', 'Stuck in set-up', 'Try one change', 'First change is live', 'Let someone else edit', 'Trial ending', 'Trial ended: what stopped you', 'Took their site off: why', 'Cancelled: why', '7 more days added', 'Come back, with a reason', 'Check in', 'Payment failed', 'Thank you for subscribing', 'A month in', 'What you asked for is live']);
  for (const [kind] of DRAFTS) {
    const d = draftFor(kind, { ...FACTS, first: 'Ben', operator: 'Olive' });
    assert.equal(typeof d.subject, 'string');
    assert.equal(/\r|<[a-z]/i.test(d.subject + d.text), false, `${kind} is plain text`);
    assert.equal(d.text.endsWith('\n\nOlive'), true, `${kind} ends with the signature on a line of its own`);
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
  fourWays('say_hello', 'Question', (hi, end, operator) => `${hi}

${operator ? 'I\'m Olive. ' : ''}I built Kiln, and I read every reply.

What made you sign up today, and what's the first thing you want to change on your site?

If you send me your site's link, I'll set it up in Kiln for you.${end}`);
});

test('drafts: not_set_up', () => {
  fourWays('not_set_up', 'Want me to connect it?', (hi, end) => `${hi}

Your site isn't in Kiln yet. That step trips people up.

Reply with your site's address or GitHub repository and I'll set it up for you.${end}`);
});

test('drafts: stuck_setup', () => {
  fourWays('stuck_setup', 'Want me to finish the set-up?', (hi, end) => `${hi}

Rowing Club is added to Kiln, but the set-up isn't finished, so nothing can be edited yet. That step trips people up.

Reply and I'll finish it for you.${end}`);
  assert.match(draftFor('stuck_setup', {}).text, /^Hi,\n\nYour site is added to Kiln, but/);
});

test('drafts: not_published, with the link the editor opens at', () => {
  fourWays('not_published', 'Try one change', (hi, end) => `${hi}

Rowing Club is in Kiln. The quickest way to know if Kiln is for you: open it, click any heading, change a word, press Publish.

https://club.example/kiln

If anything looks wrong, reply and tell me what you see.${end}`);
  // A site Kiln keeps is opened from the dashboard.
  assert.match(draftFor('not_published', { ...FACTS, editor_link: 'https://app.example' }).text, /press Publish\.\n\nhttps:\/\/app\.example\n\nIf anything/);
  assert.equal(draftFor('not_published', { site_label: 'Rowing Club' }).text, 'Hi,\n\nRowing Club is in Kiln. The quickest way to know if Kiln is for you: open it, click any heading, change a word, press Publish.\n\nIf anything looks wrong, reply and tell me what you see.');
});

test('drafts: first_publish, for a site on GitHub and for one Kiln hosts', () => {
  fourWays('first_publish', 'Your change is live', (hi, end) => `${hi}

Nice. Your change is live on Rowing Club.

Most people next swap a picture or fix the footer. Anything you couldn't change? Reply and tell me.${end}`);
  fourWays('first_publish', 'Your change is live', (hi, end) => `${hi}

Nice. Your change is live on Rowing Club.

The next step is putting Rowing Club on your own domain. Reply and I'll walk you through it.${end}`, { hosted: true });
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

test('drafts: trial_ended, with the six answers a number is plenty for', () => {
  const words = (did) => (hi, end) => `${hi}

Your Kiln trial for Rowing Club ended on Thursday, December 10. I can see you ${did}.

What stopped you from keeping it? A number is plenty:
1. I didn't get it set up
2. It couldn't do something I needed (what?)
3. Not worth $4.99 a month to me
4. I got what I needed and was done
5. Bad timing
6. Something else

If you just need more time, reply "more" and I'll add 7 days.${end}`;
  fourWays('trial_ended', 'Quick question about Kiln', words('added the site'));
  fourWays('trial_ended', 'Quick question about Kiln', words('published changes'), { published: true });
  assert.match(draftFor('trial_ended', { ...FACTS, price: '$14.99' }).text, /3\. Not worth \$14\.99 a month to me/);
  assert.match(draftFor('trial_ended', { ...FACTS, day: null }).text, /Your Kiln trial for Rowing Club ended\. I can see/);
});

test('drafts: come_back, with their own words and the two parts only the operator can fill', () => {
  fourWays('come_back', 'You were right about [the thing]', (hi, end) => `${hi}

When your Kiln trial ended, you told me "I could not change the menu". I've fixed that: [what changed].

If you'd like to try again, reply and I'll turn your trial back on for 7 days. Sign in at https://app.example and it's all where you left it.

Either way, thanks for telling me. It made Kiln better.${end}`);
  assert.match(draftFor('come_back', { ...FACTS, told: null }).text, /you told me "\[what they told you\]"\. I've fixed that/);
});

test('drafts: check_in', () => {
  fourWays('check_in', 'How is it going with Kiln?', (hi, end) => `${hi}

How is Rowing Club going in Kiln? If something got in the way, tell me what, and I'll help.${end}`);
  assert.equal(draftFor('check_in', {}).text, 'Hi,\n\nHow is your site going in Kiln? If something got in the way, tell me what, and I\'ll help.');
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
  fourWays('thank_you_paid', 'Thank you', (hi, end) => `${hi}

Thank you for subscribing to Kiln for Rowing Club. I build Kiln myself, so it matters.

If anything is slow, confusing or missing, reply and tell me. I read every reply.${end}`);
});

test('drafts: paid_month', () => {
  fourWays('paid_month', 'A month with Kiln', (hi, end) => `${hi}

You've had Rowing Club on Kiln for a month. What's one thing you wish it did better?

One line is plenty. I read every reply.${end}`);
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
