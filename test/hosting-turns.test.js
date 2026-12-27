// A copy of a site to the hosting meets something else: the site is removed while its copy goes up, or other sites'
// copies fail run after run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { sweepHosting, hostingRow } from '../worker/hosted.js';
import { siteHasAccess } from '../worker/cloud.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';

const post = (env, path, body) => worker.fetch(new Request(`https://worker.example${path}`, { method: 'POST',
  headers: { Origin: 'https://app.example', Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env)
  .then(async (r) => ({ status: r.status, json: await r.json() }));

for (const [when, step] of [
  ['before its row is written', (m, u) => /\/git\/trees\//.test(u)],
  ['while its files go up', (m, u) => m === 'POST' && /assets-upload-session$/.test(u)],
  ['as it is put on its address', (m, u) => m === 'PUT' && /\/workers\/scripts\/[^/]+$/.test(u)],
]) {
  test(`a site removed ${when} does not stay on the web`, { skip: d1Skip }, async () => {
    const cf = fakeCloudflare();
    const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token' }), { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites', NOTIFY: { send: async () => ({}) } });
    const gh = fakeGitHub({ repo: 'ada/club', files: { 'index.html': '<title>Club</title><h1>Private words</h1>' } });
    addSite(env, { id: 'site1', plan: 'managed', status: 'trialing', repo: 'ada/club', origin: 'https://club1.example' });
    let removed = null;
    await withFetch(async (url, init = {}) => {
      if (!removed && step((init.method || 'GET').toUpperCase(), url)) { removed = 'asked'; removed = await post(env, '/cloud/sites/remove', { id: 'site1' }); }
      return (await cf.handler(url, init)) || await gh.handler(url, init);
    }, async () => {
      const r = await post(env, '/cloud/sites/hosting', { id: 'site1' });
      assert.equal(removed.status, 200, 'the owner is told it is removed');
      assert.equal(r.status, 502);
      assert.equal(r.json.code, 'site_removed');
      await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env);
      assert.equal(cf.scripts.size, 0, 'nothing of it is served');
      assert.equal(env.kiln_cloud.row('SELECT COUNT(*) n FROM hosting').n, 0, 'and no row is left behind');
    });
  });
}

for (const why of ['Cloudflare refuses them', 'Kiln was taken off their repositories']) {
  test(`five sites that fail every time (${why}) do not hold up another site's copy`, { skip: d1Skip }, async () => {
    const mode = why.startsWith('Kiln') ? 'gone' : 'refused';
    const cf = fakeCloudflare();
    const env = cloudEnv(fakeKV({}), { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites' });
    const gh = fakeGitHub({ repo: 'ada/club', files: { 'index.html': '<h1>new words</h1>' } });
    const put = (id, name, state, extra) => { addSite(env, { id, plan: 'managed', status: 'active', repo: 'ada/club', origin: `https://${id}.example` }); env.kiln_cloud.exec("UPDATE sites SET firstpass_at = 1 WHERE id = ?", id); env.kiln_cloud.exec(`INSERT INTO hosting (site_id, name, url, state, reason, commit_sha, deployed_at, checked_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, id, name, `https://${name}.kiln-sites.workers.dev`, state, ...extra, 1, 1); };
    const T = Date.now();
    for (let i = 1; i <= 5; i++) put(`bad${i}`, `bad-${i}`, 'failed', ['refused', null, null, null]);
    put('good', 'good', 'failed', ['cloudflare', 'a'.repeat(40), T - 3600e3, T - 3600e3]);
    if (mode === 'gone') env.kiln_cloud.exec("UPDATE sites SET repo = 'ada/gone' WHERE id LIKE 'bad%'");
    cf.failOn((m, p) => /\/workers\/scripts\/bad-/.test(p));
    await withFetch(async (u, i) => (await cf.handler(u, i)) || await gh.handler(u, i), async () => {
      for (let run = 1; run <= 24; run++) {   // two hours
        env.kiln_cloud.exec('UPDATE hosting SET updated_at = updated_at - 300000');
        await sweepHosting(env, { installationToken: async (e, repo) => (repo === 'ada/gone' ? null : 'inst-token'), hasAccess: siteHasAccess });
      }
      assert.equal((await hostingRow(env, 'good')).state, 'live');
      assert.ok(cf.scripts.has('good'), 'its new files are up');
    });
  });
}
