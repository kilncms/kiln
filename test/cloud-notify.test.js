/**
 * Operator notifications — a new site registration and an applied billing
 * webhook each send ONE short mail through the NOTIFY binding; an ignored
 * webhook sends nothing; a missing binding or a failing send changes no
 * behavior. The binding is faked here: production wraps the same fields in
 * cloudflare:email's EmailMessage (that import only exists on Workers).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { notifyOwner, mailSubject } from '../worker/cloud.js';
import { fakeKV } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

let events = 0;
/** One signed Stripe notice about a subscription of the site. A `type` that is not about a subscription is one this service does not act on. */
const hook = async (env, { type = 'customer.subscription.updated', status = 'active', site = 'site-1', sub = 'sub_77' } = {}) => {
  const now = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    id: `evt_note_${++events}`, object: 'event', type, created: now,
    data: { object: { id: sub, object: 'subscription', customer: 'cus_1', status, metadata: { site_id: site }, items: { data: [{ current_period_end: now + 30 * 86400, price: { id: 'price_cloud' } }] } } },
  });
  const header = `t=${now},v1=${createHmac('sha256', 'whsec').update(`${now}.${body}`).digest('hex')}`;
  return worker.fetch(new Request('https://worker.example/cloud/webhook/stripe', { method: 'POST', headers: { 'Stripe-Signature': header }, body }), env);
};
const withNotify = (env) => { const sent = []; env.NOTIFY = { send: async (m) => sent.push(m) }; env.NOTIFY_TO = 'owner@example.com'; return sent; };

test('notifyOwner: one plain-text mail; silent without the binding; a failing send never throws', async () => {
  const sent = [];
  await notifyOwner({ NOTIFY: { send: async (m) => sent.push(m) }, NOTIFY_TO: 'owner@example.com' }, 'New Kiln site: a/b', ['Plan: managed']);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.match(sent[0].raw, /Subject: New Kiln site: a\/b/);
  assert.match(sent[0].raw, /Plan: managed/);
  assert.match(sent[0].raw, /Content-Type: text\/plain/);
  await notifyOwner({}, 'x', ['y']);   // no binding: nothing happens, nothing throws
  await notifyOwner({ NOTIFY: { send: async () => { throw new Error('smtp down'); } }, NOTIFY_TO: 'o@e.c' }, 'x', ['y']);
});

test('notifyOwner: a subject with line breaks cannot smuggle headers', async () => {
  const sent = [];
  await notifyOwner({ NOTIFY: { send: async (m) => sent.push(m) }, NOTIFY_TO: 'o@e.c' }, 'a\r\nBcc: evil@x', ['body']);
  assert.match(sent[0].raw, /Subject: a Bcc: evil@x/);
  assert.ok(!/^Bcc:/m.test(sent[0].raw), 'no injected header line');
});

/** What a mail program shows for a Subject header: its encoded words decoded and joined (RFC 2047). */
const shown = (header) => header.split('\r\n ').map(w => { const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(w); assert.ok(m, `an encoded word: ${w}`); return Buffer.from(m[1], 'base64'); })
  .map(b => new TextDecoder('utf-8', { fatal: true }).decode(b)).join('');

/** The Subject of a raw message as a mail program shows it: the header with its continuation lines, decoded when it is encoded. */
const subjectOf = (raw) => { const h = /\r\nSubject: (.*(?:\r\n .*)*)\r\n/.exec(raw)[1]; return h.startsWith('=?UTF-8?B?') ? shown(h) : h; };

test('notifyOwner: a subject with letters outside ASCII is encoded the standard way for a mail header, in whole characters, and reads back the same', async () => {
  const sent = [];
  const env = { NOTIFY: { send: async (m) => sent.push(m) }, NOTIFY_TO: 'o@e.c' };
  const subject = 'Kiln: first publish on free days: Zoë\'s Café';
  await notifyOwner(env, subject, ['Site: Zoë\'s Café']);
  const head = sent[0].raw.split('\r\n\r\n')[0];
  assert.equal(/[^\x00-\x7f]/.test(head), false, 'the headers are ASCII only');
  assert.match(head, /\r\nSubject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=(\r\n =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=)*\r\nDate: /);
  assert.equal(shown(mailSubject(subject)), subject);
  assert.ok(sent[0].raw.includes('\r\n\r\nSite: Zoë\'s Café\r\n'), 'the text is as written: the body is declared UTF-8');
  // Plain ASCII is left exactly as it was.
  assert.equal(mailSubject('New Kiln site: a/b'), 'New Kiln site: a/b');
  // A long one: every encoded word is at most 75 characters, no character is cut in two, at most 180 characters are kept.
  const long = 'Café Zoë 日本語 🎉 '.repeat(30);
  const words = mailSubject(long).split('\r\n ');
  assert.ok(words.length > 1 && words.every(w => w.length <= 75), 'each word fits a header line');
  assert.equal(shown(mailSubject(long)), Array.from(long).slice(0, 180).join(''));
  // Line breaks still cannot add a header, encoded or not.
  assert.equal(shown(mailSubject('Zoë\r\nBcc: evil@x')), 'Zoë Bcc: evil@x');
  await notifyOwner(env, 'Zoë\r\nBcc: evil@x', ['body']);
  assert.ok(!/^Bcc:/m.test(sent[1].raw), 'no injected header line');
});

test('billing webhook: an applied event notifies the operator, an ignored one does not', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  const sent = withNotify(env);
  const res = await hook(env, { type: 'customer.subscription.created', status: 'active' });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(subjectOf(sent[0].raw), 'Kiln billing: customer.subscription.created → active', 'the arrow is outside ASCII: the header carries it encoded, and it reads the same');
  assert.equal(/[^\x00-\x7f]/.test(sent[0].raw.split('\r\n\r\n')[0]), false);
  assert.match(sent[0].raw, /Status: active/);
  await hook(env, { type: 'invoice.paid', status: 'paid' });   // a kind of event this service does not act on
  assert.equal(sent.length, 1, 'ignored events say nothing');
});

test('billing webhook without the binding: behavior unchanged', { skip: d1Skip }, async () => {
  const env = cloudEnv(fakeKV());
  addSite(env, { status: 'trialing' });
  const res = await hook(env, { type: 'customer.subscription.created', status: 'active' });
  assert.equal(res.status, 200);
  assert.equal((await env.kiln_cloud.row('SELECT status FROM sites WHERE id = ?', 'site-1')).status, 'active');
});
