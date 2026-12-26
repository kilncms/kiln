/**
 * Changes to a hosted site that come close together (worker/hosted.js
 * publishSite, publishOwed). A publish that came while another copy of the
 * site ran, or up to a minute after it had ended, was told that one runs and
 * waited for the five-minute job. Here each notice comes at a chosen moment of
 * a running copy, through the real webhook, over the SQLite-backed D1
 * stand-in, an in-memory GitHub and an in-memory Cloudflare. No sweep runs
 * unless a test says so. Nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';

const SECRET = 'whsec-github';
const page = (n) => `<!doctype html><title>Club</title><h1>Version ${n}</h1>`;

function world({ sites = 1 } = {}) {
  const cf = fakeCloudflare();
  const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token' }), { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites', GH_WEBHOOK_SECRET: SECRET });
  const gh = fakeGitHub({ repo: 'ada/club', files: { 'index.html': page(0) } });
  const w = { cf, env, gh, n: 0, on: null, went: [] };   // `went`: the home page after each deploy, in order
  for (let i = 1; i <= sites; i++) {
    addSite(env, { id: `site${i}`, plan: 'managed', status: 'active', repo: 'ada/club', origin: `https://club${i}.example` });
    env.kiln_cloud.exec('UPDATE sites SET firstpass_at = 1, stripe_subscription_id = ? WHERE id = ?', `sub_${i}`, `site${i}`);
  }
  // `w.on(what)` is asked at each step: 'copying' before the files are listed at Cloudflare, 'deploy' before the last
  // step, 'look' when the branch is asked for after a deploy (the answer is fixed before it is asked).
  let deployed = false;
  w.handler = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'POST' && /assets-upload-session$/.test(url)) { deployed = false; await w.on?.('copying'); }
    if (method === 'PUT' && /\/workers\/scripts\/[^/]+$/.test(url)) { await w.on?.('deploy'); deployed = true; }
    const res = (await cf.handler(url, init)) || await gh.handler(url, init);
    if (method === 'PUT' && /\/workers\/scripts\/club-site1$/.test(url)) w.went.push(w.up());
    if (deployed && method === 'GET' && /\/git\/ref\/heads\/main$/.test(url)) { deployed = false; await w.on?.('look'); }
    return res;
  };
  w.row = (id = 'site1') => env.kiln_cloud.row('SELECT * FROM hosting WHERE site_id = ?', id);
  w.up = () => cf.serve('club-site1', '/index.html')?.bytes.toString();
  w.deploys = () => cf.scripts.get('club-site1').deploys;
  w.locked = () => !!env.kiln_cloud.row("SELECT * FROM gates WHERE key = 'hostcopy:site1'");
  /** A change on GitHub, and the notice about it: answered at once, its work in the background (`w.work`). */
  w.work = [];
  w.notice = async (sha, ref = 'refs/heads/main') => {
    const body = JSON.stringify({ ref, after: sha, deleted: false, repository: { full_name: 'ada/club', default_branch: 'main' } });
    const res = await worker.fetch(new Request('https://worker.example/gh/webhook', { method: 'POST', headers: { 'X-GitHub-Event': 'push', 'X-Hub-Signature-256': `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}` }, body }), env, { waitUntil: (p) => w.work.push(p) });
    assert.equal(res.status, 202);
    return w.work[w.work.length - 1];
  };
  w.change = () => { gh.commit({ 'index.html': page(++w.n) }); return gh.head(); };
  /** The next time `what` happens, do this once. */
  w.once = (what, fn) => { w.on = async (now) => { if (now === what) { w.on = null; await fn(); } }; };
  w.start = async (id = 'site1') => assert.equal((await worker.fetch(new Request('https://worker.example/cloud/sites/hosting', { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }), env)).status, 200);
  w.minute = () => worker.scheduled({ cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 21, 12, 3) }, env);
  w.settle = async () => { for (let i = 0; i < w.work.length; i++) await w.work[i]; };
  return w;
}
const run = (w, fn) => withFetch(w.handler, fn);

test('close together: a change published while a copy runs goes up as soon as that copy ends, and so does a third during the second', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    const at = w.deploys();
    w.once('deploy', async () => {
      await w.notice(w.change());
      w.once('deploy', async () => { await w.notice(w.change()); });
    });
    await w.notice(w.change());
    await w.settle();
    assert.equal(w.up(), page(3));
    assert.equal(w.deploys() - at, 3, 'one copy for each, none twice');
    assert.deepEqual([w.row().commit_sha, w.row().wanted_sha, w.row().state, w.locked()], [w.gh.head(), null, 'live', false]);
  });
});

test('close together: a change that comes in the moment between the last look and the end of a copy is not left behind', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    w.once('look', async () => { await w.notice(w.change()); });
    await w.notice(w.change());
    await w.settle();
    assert.equal(w.up(), page(2));
    assert.deepEqual([w.row().wanted_sha, w.locked()], [null, false]);
  });
});

test('close together: a change whose notice has not come yet is taken along, and its notice then copies nothing', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    let second = null;
    w.once('deploy', async () => { second = w.change(); });
    await w.notice(w.change());
    await w.settle();
    assert.equal(w.up(), page(2));
    const at = w.deploys();
    await w.notice(second);
    await w.settle();
    assert.equal(w.deploys(), at);
  });
});

test('close together: notices that come in the wrong order never put the older change up, and cost no copy', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    const at = w.deploys();
    const one = w.change(), two = w.change();
    w.once('copying', async () => { await w.notice(one); });   // the first change's notice comes after the second's
    await w.notice(two);
    await w.settle();
    assert.equal(w.up(), page(2));
    assert.equal(w.deploys() - at, 1);
    assert.deepEqual([w.row().commit_sha, w.row().wanted_sha], [two, null]);
    // And one that comes when nothing runs any more.
    await w.notice(one);
    await w.settle();
    assert.equal(w.up(), page(2));
    assert.equal(w.deploys() - at, 1);
    assert.equal(w.row().wanted_sha, null);
  });
});

test('close together: GitHub still answering from before the push does not lose the change', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    const old = w.gh.head(), sha = w.change();
    let stale = 2;
    const real = w.handler;
    const slow = async (url, init) => (stale > 0 && /\/git\/ref\/heads\/main$/.test(url) ? (stale--, new Response(JSON.stringify({ object: { sha: old } }), { status: 200 })) : real(url, init));
    await withFetch(slow, async () => { await w.notice(sha); await w.settle(); });
    assert.equal(w.up(), page(1));
  });
});

test('close together: the storage that answers from a minute ago has no say in whether a copy runs', { skip: d1Skip }, async () => {
  const w = world();
  // KV as it is: what a key held when it was first asked for goes on being answered here, whatever has been written since.
  const seen = new Map(), get = w.env.KILN.get;
  await run(w, async () => {
    await w.start();
    w.env.KILN.get = async (key, ...a) => { if (!String(key).startsWith('host')) return get.call(w.env.KILN, key, ...a); if (!seen.has(key) || seen.get(key) === null) seen.set(key, await get.call(w.env.KILN, key, ...a)); return seen.get(key); };
    w.once('deploy', async () => { await w.notice(w.gh.head()); });   // asked for while it runs
    await w.notice(w.change());
    await w.settle();
    await w.notice(w.change());   // and this one half a minute after it has ended
    await w.settle();
    assert.equal(w.up(), page(2));
  });
});

test('close together: a copy whose time ran out never puts its older files over a newer copy', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    w.once('copying', async () => {
      // It hangs here for longer than it may hold the site, and another copy begins and ends.
      w.env.kiln_cloud.exec("UPDATE gates SET until = 1 WHERE key = 'hostcopy:site1'");
      await (await w.notice(w.change()));
      assert.equal(w.up(), page(2));
    });
    await w.notice(w.change());
    await w.settle();
    assert.deepEqual(w.went, [page(0), page(2)], 'the first copy stopped before its deploy');
    assert.deepEqual([w.row().commit_sha, w.row().state, w.locked()], [w.gh.head(), 'live', false]);
  });
});

test('close together: one run goes again a few times at most, and never late; the minute job makes the copy that is left', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    // A change comes during every copy.
    const at = w.deploys();
    w.on = async (now) => { if (now === 'deploy') await w.notice(w.change()); };
    await w.notice(w.change());
    await w.settle();
    assert.equal(w.deploys() - at, 4);
    assert.ok(w.row().wanted_sha, 'that there is one more is on record');
    assert.notEqual(w.up(), page(w.n));
    w.on = null;
    await w.minute();
    assert.equal(w.up(), page(w.n));
    assert.deepEqual([w.row().wanted_sha, w.locked()], [null, false]);
    const quiet = w.deploys();
    await w.minute();
    assert.equal(w.deploys(), quiet, 'and then there is nothing left to do');

    // A copy that took twenty seconds is not followed by another in the same run.
    const real = Date.now;
    try {
      w.once('deploy', async () => { w.change(); Date.now = () => real() + 20000; });   // no notice of it has come yet
      await w.notice(w.change());
      await w.settle();
      assert.equal(w.up(), page(w.n - 1));
      assert.ok(w.row().wanted_sha);
      await w.minute();
      assert.equal(w.up(), page(w.n));
    } finally { Date.now = real; }
  });
});

test('close together: a copy that was cut off is made again by the minute job once its time has run out, and a failed one waits for the five-minute job', { skip: d1Skip }, async () => {
  const w = world();
  await run(w, async () => {
    await w.start();
    const real = Date.now;
    try {
      // The run is stopped in the middle: nothing after this moment happens.
      // Waiting for the moment itself, not for a fixed time: on a busy machine the run gets there later.
      const reached = new Promise(r => w.once('deploy', () => { r(); return new Promise(() => {}); }));
      w.notice(w.change());
      await reached;
      assert.equal(w.up(), page(0));
      await w.minute();
      assert.equal(w.up(), page(0), 'it may still be running');
      Date.now = () => real() + 121 * 1000;
      await w.minute();
      assert.equal(w.up(), page(1));
    } finally { Date.now = real; }
    w.cf.failOn((method) => method === 'PUT');
    await w.notice(w.change()); await w.work[w.work.length - 1];
    assert.equal(w.row().state, 'failed');
    w.cf.failOn(null);
    await w.minute();
    assert.equal(w.up(), page(1));
    await worker.scheduled({}, w.env);
    assert.equal(w.up(), page(2));
  });
});

test('every copy: what we add to one reaches a site nobody edits, one site a run, and each site once', { skip: d1Skip }, async () => {
  const w = world({ sites: 3 });
  await run(w, async (calls) => {
    for (const id of ['site1', 'site2', 'site3']) await w.start(id);
    // As they stand after years without a change: copied long ago, with nothing at a wrong address.
    ['site1', 'site2', 'site3'].forEach((id, i) => w.env.kiln_cloud.exec('UPDATE hosting SET deployed_at = ? WHERE site_id = ?', 1000 + i, id));
    const copies = () => w.cf.calls.filter(c => c.method === 'PUT').length;
    const five = async () => { const n = copies(); await worker.scheduled({}, w.env); return copies() - n; };
    assert.equal(await five(), 0, 'the first run notes the time');
    const at = calls.length;
    assert.deepEqual([await five(), await five(), await five(), await five(), await five()], [1, 1, 1, 0, 0]);
    assert.equal(calls.slice(at).filter(c => /assets\/upload/.test(c.url)).length, 0, 'none of their files is sent again');
    assert.ok(['site1', 'site2', 'site3'].every(id => w.row(id).deployed_at > 5000 && w.row(id).state === 'live'));
  });
});
