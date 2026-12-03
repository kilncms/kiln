// "Leave off my list" and a payment that failed: the one line an account left off the list still has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCustomers } from '../worker/cloud.js';

const DAY = 86400e3, NOW = Date.UTC(2026, 11, 3, 17);
const accounts = [
  { id: 'a1', github_login: 'second-login', email: 'p@example.com', created_at: NOW - 60 * DAY },
  { id: 'a2', github_login: 'first-login', email: 'p@example.com', created_at: NOW - 90 * DAY },
];
const paid = { id: 's1', account_id: 'a1', repo: 'second-login/site', origin: 'https://paid.example', name: 'Paid site', plan: 'cloud', status: 'past_due', stripe_subscription_id: 'sub_1', subscription_id: 'sub_1', created_at: NOW - 50 * DAY, access_until: NOW + 5 * DAY };
const view = (rows, cards) => buildCustomers(accounts, rows, { now: NOW, card: { cards, newest: [], asked: [], asks: null }, timeZone: 'America/New_York' });
const lines = (rows, cards) => view(rows, cards).needs_you.filter(n => n.account_id === 'a1').map(n => n.kind);
const SAME = [{ account_id: 'a1', off_list: 'same_person', same_as: 'a2' }], MINE = [{ account_id: 'a1', off_list: 'mine', same_as: null }];

test('an account left off the list keeps the line of a payment that failed, as "mine" and as "same person"', () => {
  assert.ok(lines([paid], []).includes('payment_failed'));
  assert.deepEqual(lines([paid], SAME), ['payment_failed']);
  assert.deepEqual(lines([paid], MINE), ['payment_failed']);
  const line = view([paid], SAME).needs_you.find(n => n.kind === 'payment_failed');
  assert.deepEqual([line.account_id, line.site_id], ['a1', 's1']);
});

test('every other line of an account left off the list stays off, and it is in no count', () => {
  const ended = { ...paid, status: 'canceled', stripe_subscription_id: null, subscription_id: null, created_at: NOW - 9 * DAY, access_until: null };
  assert.ok(lines([ended], []).length > 0, 'on the list there is something to write about');
  assert.deepEqual([lines([ended], SAME), lines([ended], MINE)], [[], []]);
  const on = view([paid], []).funnel, off = view([paid], MINE).funnel;
  assert.equal(Object.values(on).reduce((a, b) => a + b, 0) > Object.values(off).reduce((a, b) => a + b, 0), true);
});
