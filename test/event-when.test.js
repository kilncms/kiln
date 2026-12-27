import test from 'node:test';
import assert from 'node:assert/strict';
import { writtenIn, daySaid, showsHour } from '../src/editor/event-when.js';

const APRIL = '2027-04-10T10:00', SEPT = '2027-09-05T12:00';

test('an event is written in the language of its page, and in the browser\'s form of it when both speak the same', () => {
  assert.equal(writtenIn('de', 'en-US'), 'de');
  assert.equal(writtenIn('en', 'en-GB'), undefined);
  assert.equal(writtenIn('', 'en-US'), undefined);
  assert.equal(writtenIn('not a language', 'en-US'), undefined);
  assert.match(daySaid(APRIL, { locale: 'de' }), /^Sa\.?, 10\. Apr\.? 2027$/);
  assert.equal(daySaid(APRIL, { locale: 'en-US' }), 'Sat, Apr 10, 2027');
});

test('an event in the site\'s own words keeps its way of writing the day', () => {
  const say = (was, locale = 'en-US') => daySaid(APRIL, { locale, was, wasAt: SEPT });
  assert.equal(say('5 September'), '10 April');
  assert.equal(say('September 5'), 'April 10');
  assert.equal(say('Sunday, September 5, 2027'), 'Saturday, April 10, 2027');
  assert.equal(say('Sun, Sep 5'), 'Sat, Apr 10');
  assert.equal(say('5th of September 2027'), '10 April 2027');
  assert.equal(say('5. September', 'de'), '10. April');
  // no month's name in it: nothing to go by, so Kiln's own form
  assert.equal(say('05/09/2027'), 'Sat, Apr 10, 2027');
  assert.equal(say(''), 'Sat, Apr 10, 2027');
  assert.equal(daySaid(APRIL, { locale: 'en-US', was: 'September', wasAt: '' }), 'Sat, Apr 10, 2027');
});

test('an hour is written where the site showed one', () => {
  for (const t of ['5 September, 7:30 PM', '19.30', '7pm', '7 p.m.', '19h30']) assert.equal(showsHour(t), true, t);
  for (const t of ['5 September', 'September 5, 2027', '5.9.2027', '05.09.2027']) assert.equal(showsHour(t), false, t);
});
