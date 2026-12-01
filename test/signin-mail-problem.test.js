/**
 * A sign-in link that could not be sent names the site it was asked for in the
 * problem tally (worker/problems.js, email_not_sent / customer), so that the
 * operator can tell its owner; the address it was for is never kept.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, ORIGIN } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const REPO = 'acme/club';

test('a sign-in link that cannot be sent leaves one problem row for its site, and no address', { skip: d1Skip }, async () => {
  const kv = fakeKV({
    [`rid:42`]: { id: 42, name: REPO, at: 1 }, [`rname:${REPO}`]: { id: 42, at: 1 },
    [`people:${REPO}`]: [{ email: 'ada@example.com', name: 'Ada', role: 'editor', days: 30, paths: [''], keys: [], features: [] }],
  });
  const cloud = cloudEnv(kv);
  addSite(cloud, { id: 'site-7', repo: REPO, origin: ORIGIN });
  const env = { KILN: kv, kiln_cloud: cloud.kiln_cloud, PROBLEM_TALLY: 'on', ALLOWED_ORIGINS: ORIGIN, CUSTOMER_MAIL_FROM: 'hello@kiln.example', NOTIFY: { send: async () => { throw new Error('mail is down'); } } };
  const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try {
    await withFetch(async () => undefined, () => worker.fetch(new Request('https://worker.example/email/login', { method: 'POST', body: new URLSearchParams({ origin: ORIGIN, return_to: '/', repo: REPO, email: 'ada@example.com' }) }), env));
  } finally { [console.log, console.warn, console.error] = was; }
  const rows = cloud.kiln_cloud.db.prepare('SELECT kind, site_id, detail, count FROM problem_tally').all().map(r => ({ ...r }));
  assert.deepEqual(rows, [{ kind: 'email_not_sent', site_id: 'site-7', detail: 'customer', count: 1 }]);
  assert.ok(!JSON.stringify(cloud.kiln_cloud.db.prepare('SELECT * FROM problem_tally').all()).includes('ada@example.com'));
});
