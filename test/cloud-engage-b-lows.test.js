// Small faults a review of the customer questions found, each held here by one test.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { cameFromPages } from '../worker/cloud.js';
import { cleanName } from '../worker/keeps.js';
import { STOPPED_ASK_DAYS } from '../worker/asks.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addAccount, addSite, d1Skip } from './d1-fake.js';

const DAY = 86400e3, SELF = 'https://worker.example';
function world(extra = {}) {
  const kv = fakeKV(), sent = [];
  const env = cloudEnv(kv, { CLOUD_ADMIN: 'ada', CLOUD_DASHBOARD: 'https://app.example', ACTIVITY_RECORD: 'on', CUSTOMER_MAIL_FROM: 'kiln@example.com', CUSTOMER_CARD: 'on',
    NOTIFY: { send: async (m) => { sent.push(m); return { messageId: 'm1' }; } }, ...extra });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: null, created_at: Date.now() - 300 * DAY });
  kv.map.set('csess:tok-ben', JSON.stringify({ account_id: 'acct-ben', login: 'ben-example', uid: 7, gh: 'gho_b' }));
  return { env, kv, sent };
}
const post = (env, path, data) => withFetch(async () => undefined, () => worker.fetch(new Request(`${SELF}${path}`, { method: 'POST', headers: { Authorization: 'Bearer tok-ben', 'Content-Type': 'application/json' }, body: JSON.stringify(data) }), env));

test('"what stopped you" is answered for 90 days after the free days ended, and an answer that comes later changes nothing', { skip: d1Skip }, async () => {
  const { env } = world({ LEAVING_QUESTIONS: 'on' });
  const ended = (id, ago) => addSite(env, { id, account_id: 'acct-ben', repo: `ben-example/${id}`, origin: `https://${id}.example`, name: id, status: 'canceled', created_at: Date.now() - ago });
  ended('late', (STOPPED_ASK_DAYS + 30) * DAY);
  const late = await post(env, '/cloud/sites/stopped', { site: 'late', reason: 'price', note: 'much later' });
  assert.deepEqual([late.status, (await late.json()).code], [409, 'not_asked']);
  assert.equal(env.kiln_cloud.row('SELECT COUNT(*) AS n FROM customer_log').n, 0);
  assert.equal(env.kiln_cloud.row('SELECT COUNT(*) AS n FROM customer_card WHERE left_reason IS NOT NULL').n, 0);
  ended('fresh', 8 * DAY);
  const fresh = await post(env, '/cloud/sites/stopped', { site: 'fresh', reason: 'price' });
  assert.deepEqual([fresh.status, (await fresh.json()).recorded], [200, true]);
});

test('how they heard of Kiln is kept as one plain line: no tab, no control character, nothing that turns the text around', { skip: d1Skip }, async () => {
  const { env } = world({ FIRST_QUESTIONS: 'on' });
  const res = await post(env, '/cloud/account/welcome', { heard: ' a\tfriend‮ told\u0000me\r\n at  work⁦ ' });
  assert.equal(res.status, 200);
  assert.equal(env.kiln_cloud.row("SELECT heard FROM accounts WHERE id = 'acct-ben'").heard, 'a friend told me at work');
});

test('the page a person landed on is kept only when it is one of Kiln\'s own', () => {
  assert.deepEqual(cameFromPages({ landing: 'kilncms.com/pricing?x=1', referrer: 'https://news.example/item' }), { landing: 'kilncms.com/pricing', referrer: 'news.example' });
  assert.equal(cameFromPages({ landing: 'www.kilncms.com/docs/start' }).landing, 'www.kilncms.com/docs/start');
  for (const other of ['anything.example.com/login', 'notkilncms.com/pricing', 'kilncms.com.example.org/', 'kilncms.comx']) {
    assert.equal(cameFromPages({ landing: other }), null, other);
    assert.deepEqual(cameFromPages({ landing: other, referrer: 'news.example' }), { landing: null, referrer: 'news.example' }, other);
  }
});

test('a site\'s name loses the characters nobody sees that turn its text around, and keeps the joiners that scripts and emoji are written with', () => {
  assert.equal(cleanName('Oak‮ Bakery​'), 'Oak Bakery');
  assert.equal(cleanName('⁦‏‎‪'), null);
  assert.equal(cleanName('Family \u{1F468}‍\u{1F469}‍\u{1F467} site'), 'Family \u{1F468}‍\u{1F469}‍\u{1F467} site');
  assert.equal(cleanName('می‌خواهم'), 'می‌خواهم');
});

test('deleting an account by hand puts back on the list an account that was left off as another login of the same person', { skip: d1Skip }, async () => {
  const UPDATE = (id) => `UPDATE customer_card SET off_list = NULL, same_as = NULL WHERE same_as = '${id}'`;
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(read('docs/deleting-data.md').includes(UPDATE('<id>')));
  assert.ok(read('worker/runbook.js').includes(`${UPDATE('ACCOUNT_ID')} AND NOT EXISTS (SELECT 1 FROM accounts WHERE id = 'ACCOUNT_ID');`));
  const { env } = world();
  const db = env.kiln_cloud;
  db.exec("INSERT INTO customer_card (account_id, off_list, same_as, updated_at) VALUES ('acct-ben', 'same_person', 'acct-gone', 1), ('acct-1', 'same_person', 'acct-ben', 1)");
  db.exec(`${UPDATE('acct-gone')} AND NOT EXISTS (SELECT 1 FROM accounts WHERE id = 'acct-gone')`);
  const cards = Object.fromEntries(db.db.prepare('SELECT account_id, off_list, same_as FROM customer_card').all().map(c => [c.account_id, [c.off_list, c.same_as]]));
  assert.deepEqual(cards, { 'acct-ben': [null, null], 'acct-1': ['same_person', 'acct-ben'] });
});
