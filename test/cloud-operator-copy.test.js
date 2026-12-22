/**
 * Two things the operator does for a person (worker/operator-copy.js):
 * POST /admin/cloud/customer/copy copies a site in for them, on their
 * account, and POST /admin/cloud/site/recopy runs a copied site's copy again.
 *
 * Nothing here touches the network: the real handlers run over a SQLite-backed
 * D1 stand-in and a stand-in GitHub that answers only what starting a site and
 * a copying job needs, and writes down everything else it is asked. The
 * address that is copied is never fetched by the service, and the test says so.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { editedSentence, bringSentence, MOST_TRIES, COPY_MINUTES } from '../worker/bring.js';
import { sweepBrings } from '../worker/cloud.js';
import { COPIES_AN_HOUR, canOperatorCopy } from '../worker/operator-copy.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, addAccount, schemaFiles, d1Skip } from './d1-fake.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const SECRET = 'a-long-random-text-shared-with-the-runner';
const JWT = /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const JOBS = '/repos/kiln-sites/kiln-converter/actions/workflows/convert.yml/dispatches';
const OP = 'op-token';
const ADA = 'ada-google';   // ada signed in to the dashboard with Google, for her own presses
const MINUTE = 60000;

/** GitHub, as far as starting an empty site and its copying job needs it. `hub.fail = 'job'` breaks the start of the job. */
function fakeHub() {
  const hub = { repos: new Map(), made: [], jobs: [], unsafe: [], other: [], fail: null, n: 0 };
  hub.handler = async (url, init) => {
    const u = new URL(url);
    if (u.hostname !== 'api.github.com') { hub.other.push(url); return jsonRes({}, 500); }
    const p = u.pathname, m = init.method, auth = (init.headers && init.headers.Authorization) || '';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (m === 'DELETE' || /\/transfer$/.test(p) || (m === 'PATCH' && /^\/repos\/[^/]+\/[^/]+$/.test(p))) { hub.unsafe.push(`${m} ${p}`); return jsonRes({}, 500); }
    if ((p === '/orgs/kiln-sites/installation' && m === 'GET') || (p === '/app/installations/77/access_tokens' && m === 'POST')) {
      if (!JWT.test(auth)) return jsonRes({ message: 'A JSON web token could not be decoded' }, 401);
      return m === 'GET' ? jsonRes({ id: 77 }) : jsonRes({ token: 'keep-token' }, 201);
    }
    if (auth !== 'Bearer keep-token') return jsonRes({ message: 'Bad credentials' }, 401);
    if (p === '/orgs/kiln-sites/repos' && m === 'POST') {
      const full = `kiln-sites/${body.name}`;
      hub.repos.set(full, { asked: body, files: new Map() });
      hub.made.push(full);
      return jsonRes({ full_name: full, name: body.name, private: body.private === true, default_branch: 'main' }, 201);
    }
    if (p === JOBS && m === 'POST') {
      if (hub.fail === 'job') return jsonRes({ message: 'Workflow does not have a workflow_dispatch trigger' }, 422);
      hub.jobs.push(body);
      return new Response(null, { status: 204 });
    }
    const hit = p.match(/^\/repos\/(kiln-sites\/[^/]+)\/contents\/(.+)$/);
    const repo = hit && hub.repos.get(hit[1]);
    if (repo && m === 'GET') { const f = repo.files.get(hit[2]); return f ? jsonRes({ path: hit[2], sha: f.sha }) : jsonRes({ message: 'Not Found' }, 404); }
    if (repo && m === 'PUT') {
      const had = repo.files.get(hit[2]);
      if (had && body.sha !== had.sha) return jsonRes({ message: '"sha" wasn\'t supplied.' }, 422);
      repo.files.set(hit[2], { sha: `sha-${++hub.n}`, text: Buffer.from(body.content, 'base64').toString() });
      return jsonRes({ content: { path: hit[2] } }, had ? 200 : 201);
    }
    hub.other.push(`${m} ${p}`);
    return jsonRes({ message: 'Not Found' }, 404);
  };
  return hub;
}

/**
 * A service that copies sites in, with the operator's two actions on. The
 * operator (acct-op), ada (acct-1, the account the copies are for) and ben
 * (acct-ben). `notes` is what the operator is told, `sent` what customers are
 * mailed.
 */
function world({ env: extra = {} } = {}) {
  const hub = fakeHub();
  const notes = [], sent = [];
  const kv = fakeKV();
  const env = cloudEnv(kv, {
    CLOUD_ADMIN: 'operator', CLOUD_ADMIN_ID: '4242', CLOUD_DASHBOARD: 'https://app.example', KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '4242', KEEP_APP_KEY: PEM,
    HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: SECRET,
    OPERATOR_COPY: 'on', CUSTOMER_CARD: 'on', ACTIVITY_RECORD: 'on', SECURITY_LOG: 'on', CUSTOMER_MAIL_FROM: 'hello@kilncms.com',
    NOTIFY: { send: async (m) => { if (m && m.subject) sent.push(m); else notes.push(String(m.raw)); return { messageId: `<${sent.length}@kilncms.com>` }; } }, NOTIFY_TO: 'ops@example.com',
    ...extra,
  });
  addAccount(env, { id: 'acct-op', github_login: 'operator', email: 'op@example.com' });
  addAccount(env, { id: 'acct-ben', github_login: 'ben-example', email: 'ben@example.com' });
  kv.map.set(`csess:${OP}`, JSON.stringify({ account_id: 'acct-op', login: 'operator', uid: 4242, gh: 'gho_op' }));
  kv.map.set('csess:google', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, google: { sub: 'g-1', email: 'op@example.com', name: 'Op' } }));
  kv.map.set('csess:email', JSON.stringify({ account_id: 'acct-op', login: null, uid: 4242, gh: null, byEmail: { email: 'op@example.com' } }));
  kv.map.set('csess:renamed', JSON.stringify({ account_id: 'acct-ben', login: 'operator', uid: 999, gh: 'gho_x' }));
  kv.map.set(`csess:${ADA}`, JSON.stringify({ account_id: 'acct-1', login: null, uid: null, gh: null, google: { sub: 'g-ada', email: 'ada@example.com', name: 'Ada' } }));
  return { hub, env, kv, notes, sent };
}

const call = (w, method, pathname, body, token = OP) => withFetch(w.hub.handler, async (calls) => {
  const res = await worker.fetch(new Request(`https://worker.example${pathname}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined,
  }), w.env);
  return { status: res.status, json: await res.json().catch(() => null), calls };
});
const COPY = { account_id: 'acct-1', address: 'example.com', theirs: true };
const copyIn = (w, over = {}, token = OP) => call(w, 'POST', '/admin/cloud/customer/copy', { ...COPY, ...over }, token);
const redo = (w, body, token = OP) => call(w, 'POST', '/admin/cloud/site/recopy', body, token);
const sig = (raw) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
/** The runner's answer for a job. */
const answer = (w, said) => withFetch(w.hub.handler, async () => {
  const raw = JSON.stringify(said);
  const res = await worker.fetch(new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kiln-Signature': sig(raw) }, body: raw }), w.env);
  return { status: res.status, json: await res.json().catch(() => null) };
});
const all = (env, sql, ...args) => env.kiln_cloud.db.prepare(sql).all(...args).map(r => ({ ...r }));
const sites = (env) => all(env, 'SELECT * FROM sites ORDER BY created_at, id');
const tries = (env) => all(env, 'SELECT * FROM conversions ORDER BY tries, created_at');
const acts = (env) => all(env, 'SELECT account_id, site_id, kind, "by", detail FROM activity WHERE kind IN (\'operator_copied\', \'site_added\') ORDER BY rowid');
const log = (env, account = 'acct-1') => all(env, 'SELECT kind, text, "by", site_id FROM customer_log WHERE account_id = ? ORDER BY id', account);
/** Everything a refused press must leave as it was. */
const everything = (w) => JSON.stringify([sites(w.env), tries(w.env), all(w.env, 'SELECT * FROM activity ORDER BY rowid'), all(w.env, 'SELECT * FROM customer_log ORDER BY id'),
  all(w.env, 'SELECT * FROM kept_starts ORDER BY id'), w.hub.made, w.hub.jobs, w.sent.length, [...w.kv.map.keys()].filter(k => /^(opcopies|recopy|brought|copied):/.test(k)).sort()]);
/** A site the operator copied in for ada, and its first try. `done`: the job has answered that it worked. */
async function copied(w, { done = true, over = {} } = {}) {
  const made = await copyIn(w, over);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const job = tries(w.env).at(-1).id;
  if (done) assert.deepEqual((await answer(w, { job, ok: true, pages: 5, report: '' })).json, { ok: true, state: 'done' });
  return { id: made.json.site.id, job, repo: w.hub.made.at(-1) };
}

// ─── Who may ──────────────────────────────────────────────────────────────────

test('operator copy (B37): both routes are refused to the signed out, a customer, a Google or email sign-in with the operator\'s GitHub id, and an unknown session; the security log gets its line and nothing is made', { skip: d1Skip }, async () => {
  const w = world();
  const { id } = await copied(w);
  const before = everything(w);
  const logged = () => all(w.env, "SELECT account_id FROM security_log WHERE kind = 'cross_account'").map(r => r.account_id);
  assert.deepEqual(logged(), []);
  for (const token of [null, ADA, 'tok', 'google', 'email', 'renamed', 'nobody-has-this-token']) {
    for (const r of [await copyIn(w, { address: 'example.org' }, token), await redo(w, { account_id: 'acct-1', site_id: id, over_edits: true }, token)]) {
      assert.deepEqual([r.status, r.json, r.calls.length], [403, { error: 'forbidden' }, 0], `as ${token}`);
    }
  }
  assert.equal(everything(w), before, 'nothing was made, started, written or counted');
  // The security log keeps one line for an account in a stretch of time, not one a request: each of the four who asked has theirs.
  assert.deepEqual(new Set(logged()), new Set(['', 'acct-1', 'acct-op', 'acct-ben']), 'the security log has a line for each of them, the signed out with no account');
});

// ─── Copy a site in for them ──────────────────────────────────────────────────

test('operator copy (B32): a site on the person\'s account with the free days their own copy would get, the try marked as the operator\'s, the two lines, and exactly one "copied" mail when the job is done', { skip: d1Skip }, async () => {
  const w = world();
  const began = Date.now();
  const r = await copyIn(w);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const [site] = sites(w.env);
  assert.deepEqual(r.json, { ok: true, site: { id: site.id, origin: site.origin, name: 'example.com' }, bring: r.json.bring });
  assert.deepEqual([r.json.bring.state, r.json.bring.address], ['copying', 'https://example.com']);
  // the site is ada's, as her own press would make it
  assert.deepEqual([sites(w.env).length, site.account_id, site.kept, site.plan, site.status, site.repo], [1, 'acct-1', 1, 'managed', 'trialing', w.hub.made[0]]);
  assert.ok(site.created_at >= began && site.created_at <= Date.now(), 'her free days begin now');
  const own = world();
  const hers = await call(own, 'POST', '/cloud/sites/bring', { address: 'example.com', mine: true }, ADA);
  assert.equal(hers.status, 200, JSON.stringify(hers.json));
  const [mine] = sites(own.env);
  assert.deepEqual([site.kept, site.plan, site.status, site.name], [mine.kept, mine.plan, mine.status, mine.name], 'the same row');
  assert.ok(Math.abs(site.created_at - mine.created_at) < 60000, 'the same free days');
  assert.equal(tries(own.env)[0].by_operator, null, 'her own try is not marked');
  // the try, the job, and the address never opened by the service
  const [copy] = tries(w.env);
  assert.deepEqual([tries(w.env).length, copy.by_operator, copy.tries, copy.account_id, copy.site_id, copy.address, copy.state], [1, 1, 1, 'acct-1', site.id, 'https://example.com', 'copying']);
  assert.deepEqual(w.hub.jobs.map(j => [j.inputs.address, j.inputs.repo, j.inputs.job]), [['https://example.com', site.repo, copy.id]]);
  assert.deepEqual([w.hub.other, w.hub.unsafe], [[], []], 'only GitHub was asked, and only what a start needs');
  assert.ok(r.calls.every(c => new URL(c.url).hostname === 'api.github.com'));
  // the lines
  assert.deepEqual(acts(w.env), [
    { account_id: 'acct-1', site_id: site.id, kind: 'site_added', by: 'operator', detail: '{"way":"copied"}' },
    { account_id: 'acct-1', site_id: site.id, kind: 'operator_copied', by: 'operator', detail: '{"way":"new"}' },
  ]);
  assert.deepEqual(log(w.env), [{ kind: 'note', text: 'Copied https://example.com in for them', by: 'kiln', site_id: site.id }]);
  assert.ok(w.notes.some(n => n.includes('Started by: the operator, for account acct-1')), 'the operator\'s own note says who started it');
  assert.equal(acts(own.env)[0].by, 'person', 'her own press is still hers');
  // the mail: nothing until the job is done, then one, and a second delivery of the answer sends no second
  assert.equal(w.sent.length, 0);
  assert.deepEqual((await answer(w, { job: copy.id, ok: true, pages: 5, report: '' })).json, { ok: true, state: 'done' });
  assert.deepEqual(w.sent.map(m => [m.to, m.subject]), [['ada@example.com', 'Your site is copied']]);
  await answer(w, { job: copy.id, ok: true, pages: 5, report: '' });
  assert.equal(w.sent.length, 1);
  assert.equal(w.kv.map.get(`opcopies:${Math.floor(Date.now() / 3600000)}`) ?? w.kv.map.get(`opcopies:${Math.floor(Date.now() / 3600000) - 1}`), '1', 'one start counted this hour');
});

test('operator copy: without the tick, for no such account, or with an address or a name that will not do, nothing is made and nothing is counted', { skip: d1Skip }, async () => {
  const w = world();
  const before = everything(w);
  const no = async (over, status, code, error) => {
    const r = await copyIn(w, over);
    assert.deepEqual([r.status, r.json.code, r.calls.length], [status, code, 0], JSON.stringify(over));
    assert.deepEqual(Object.keys(r.json).sort(), ['code', 'error']);
    if (error) assert.equal(r.json.error, error);
  };
  await no({ theirs: undefined }, 400, 'not_theirs', 'Tick that they told you the site is theirs.');
  for (const theirs of [false, 'true', 1, null]) await no({ theirs }, 400, 'not_theirs');
  for (const account_id of ['acct-nobody', '', null, 42, { id: 'acct-1' }, 'x'.repeat(200)]) await no({ account_id }, 400, 'no_such_account', 'There is no such account.');
  // the address is checked as a person's own is: nothing private or internal, nothing of Kiln's own, a web address only
  for (const address of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.1', '169.254.169.254', 'http://[::1]/', 'intranet', 'printer.local', 'db.internal']) await no({ address }, 400, 'not_public', bringSentence('not_public'));
  for (const address of ['app.example', 'https://worker.example/admin/cloud/overview', 'kilncms.com', 'app.kilncms.com', 'oak-bakery-1a2b3c4d.kiln-sites.workers.dev']) await no({ address }, 400, 'kiln_own', bringSentence('kiln_own'));
  for (const address of ['ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)']) await no({ address }, 400, 'not_web');
  await no({ address: 'ada:secret@example.com' }, 400, 'has_login');
  await no({ address: 'example.com:8080' }, 400, 'bad_port');
  for (const address of ['example.com/<script>alert(1)</script>', 'exa mple.com', 'x'.repeat(2100)]) await no({ address }, 400, 'bad_address');
  for (const address of ['', '   ', undefined, null, 42, ['example.com']]) await no({ address }, 400, 'no_address');
  for (const name of [42, {}, ['Oak'], 'x']) await no({ name }, 400, 'bad_name', bringSentence('bad_name'));
  const empty = await call(w, 'POST', '/admin/cloud/customer/copy', undefined);
  assert.deepEqual([empty.status, empty.json.code], [400, 'no_such_account'], 'no body at all');
  assert.equal(everything(w), before);
});

test('operator copy (B33): the two limits on free copies are passed over and their marks still written; what starting a site counts still holds, and so does ten an hour', { skip: d1Skip }, async () => {
  const w = world();
  const now = Date.now();
  // ada had her free copy of the site yesterday, and three accounts that pay for nothing copied it too
  w.kv.map.set('brought:acct-1:example.com', String(now - 86400000));
  w.kv.map.set('copied:example.com', JSON.stringify([now - 3000, now - 2000, now - 1000]));
  const hers = await call(w, 'POST', '/cloud/sites/bring', { address: 'example.com', mine: true }, ADA);
  assert.deepEqual([hers.status, hers.json.code, w.hub.made.length], [429, 'not_now', 0], 'her own press is refused');
  const r = await copyIn(w);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(JSON.parse(w.kv.map.get('copied:example.com')).length, 4, 'this copy is counted among the copies of that site');
  assert.ok(Number(w.kv.map.get('brought:acct-1:example.com')) >= now, 'and marked as her copy of it');
  assert.equal(all(w.env, 'SELECT * FROM kept_starts WHERE account_id = ? AND site_id = ?', 'acct-1', r.json.site.id).length, 1, 'the start is counted for her account, which is where her free days are counted from');
  // one site that is not paid for, for an account: the operator's copy is held to it as hers would be
  const second = await copyIn(w, { address: 'example.org' });
  assert.deepEqual([second.status, second.json.code, w.hub.made.length, sites(w.env).length], [409, 'one_unpaid', 1, 1]);
  // three starts in seven days for an account
  const week = world();
  for (const n of [1, 2, 3]) week.env.kiln_cloud.exec('INSERT INTO kept_starts (id, account_id, at) VALUES (?,?,?)', `start-${n}`, 'acct-1', now - n * 3600000);
  const third = await copyIn(week);
  assert.deepEqual([third.status, third.json.code, week.hub.made.length], [429, 'your_limit', 0]);
  // thirty starts an hour for the whole service
  const hour = world();
  for (const h of [0, 1]) hour.kv.map.set(`keepstarts:${Math.floor(now / 3600000) + h}`, '30');
  const many = await copyIn(hour);
  assert.deepEqual([many.status, many.json.code, hour.hub.made.length], [429, 'too_many', 0]);
  // ten from the operator's routes in an hour, copies and redos together
  const ten = world();
  const { id } = await copied(ten);
  for (const h of [0, 1]) ten.kv.map.set(`opcopies:${Math.floor(now / 3600000) + h}`, String(COPIES_AN_HOUR));
  const before = everything(ten);
  const eleventh = await copyIn(ten, { account_id: 'acct-ben', address: 'example.org' });
  assert.deepEqual([eleventh.status, eleventh.json.code, eleventh.calls.length], [429, 'too_many_copies', 0]);
  const again = await redo(ten, { account_id: 'acct-1', site_id: id });
  assert.deepEqual([again.status, again.json.code, again.calls.length], [429, 'too_many_copies', 0]);
  assert.equal(everything(ten), before);
  for (const h of [0, 1]) ten.kv.map.set(`opcopies:${Math.floor(now / 3600000) + h}`, String(COPIES_AN_HOUR - 1));
  assert.equal((await redo(ten, { account_id: 'acct-1', site_id: id })).status, 200, 'the tenth goes');
});

test('operator copy: a job that cannot be started leaves the site on the person\'s account, says so, writes the lines, and mails nobody', { skip: d1Skip }, async () => {
  const w = world();
  w.hub.fail = 'job';
  const r = await copyIn(w);
  const [site] = sites(w.env);
  assert.deepEqual([r.status, r.json.code, r.json.site, r.json.bring.state], [502, 'no_job', { id: site.id, origin: site.origin, name: 'example.com' }, 'failed']);
  assert.deepEqual([site.account_id, tries(w.env)[0].by_operator, tries(w.env)[0].reason], ['acct-1', 1, 'no_job']);
  assert.deepEqual(acts(w.env).map(a => [a.kind, a.by]), [['site_added', 'operator'], ['operator_copied', 'operator']]);
  assert.deepEqual(log(w.env).map(l => l.text), ['Started a site for a copy of https://example.com, and the copy could not be started']);
  assert.equal(w.sent.length, 0);
  w.hub.fail = null;
  const again = await redo(w, { account_id: 'acct-1', site_id: site.id });
  assert.deepEqual([again.status, again.json.ok, tries(w.env).map(t => [t.tries, t.state, t.by_operator])], [200, true, [[1, 'failed', 1], [2, 'copying', 1]]]);
});

// ─── Redo the copy ────────────────────────────────────────────────────────────

test('operator redo (B34): a finished copy whose three tries are used is copied again; a try under way, a site that was never copied, and a site of another account are refused and not touched', { skip: d1Skip }, async () => {
  const w = world();
  const { id, repo } = await copied(w);
  w.env.kiln_cloud.exec('UPDATE conversions SET tries = ? WHERE site_id = ?', MOST_TRIES, id);
  // her own Try again stays refused
  const hers = await call(w, 'POST', '/cloud/sites/bring/again', { id }, ADA);
  assert.deepEqual([hers.status, hers.json.code], [409, 'copied']);
  // not hers to name: another account, an unknown one, no site, a site that was never copied, a site Kiln does not keep
  addSite(w.env, { id: 'site-plain', repo: 'kiln-sites/plain-1', origin: 'https://plain.example', kept: 1 });
  addSite(w.env, { id: 'site-own', repo: 'ada/own', origin: 'https://own.example' });
  const before = everything(w);
  for (const [body, status, code] of [
    [{ account_id: 'acct-ben', site_id: id }, 404, 'no_such_site'], [{ account_id: 'acct-ben', site_id: id, over_edits: true }, 404, 'no_such_site'],
    [{ account_id: 'acct-nobody', site_id: id }, 400, 'no_such_account'], [{ site_id: id }, 400, 'no_such_account'],
    [{ account_id: 'acct-1' }, 404, 'no_such_site'], [{ account_id: 'acct-1', site_id: 'site-nowhere' }, 404, 'no_such_site'], [{ account_id: 'acct-1', site_id: { id } }, 404, 'no_such_site'],
    [{ account_id: 'acct-1', site_id: 'site-plain' }, 404, 'no_copy'], [{ account_id: 'acct-1', site_id: 'site-own' }, 404, 'no_such_site'],
  ]) {
    const r = await redo(w, body);
    assert.deepEqual([r.status, r.json.code, r.calls.length, Object.keys(r.json).sort()], [status, code, 0, ['code', 'error']], JSON.stringify(body));
    assert.equal(/Reload this page|your sites/.test(r.json.error), false, 'in words for the operator');
  }
  assert.equal(everything(w), before);
  // the redo
  const r = await redo(w, { account_id: 'acct-1', site_id: id });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.ok, r.json.site.id, r.json.bring.state, r.json.replaces], [true, id, 'copying', { everything: true, publishes: 0, last_publish: null, address: 'https://example.com' }]);
  assert.deepEqual(tries(w.env).map(t => [t.tries, t.state, t.by_operator, t.address]), [[3, 'done', 1, 'https://example.com'], [4, 'copying', 1, 'https://example.com']]);
  assert.deepEqual(w.hub.jobs.map(j => [j.inputs.address, j.inputs.repo]), [['https://example.com', repo], ['https://example.com', repo]], 'a job for the same address and the same repository');
  assert.deepEqual([w.hub.made.length, sites(w.env).filter(s => s.account_id === 'acct-1' && s.kept === 1 && s.id === id).length], [1, 1], 'no new site and no new repository');
  assert.deepEqual(acts(w.env).at(-1), { account_id: 'acct-1', site_id: id, kind: 'operator_copied', by: 'operator', detail: '{"way":"again"}' });
  assert.deepEqual(log(w.env).at(-1), { kind: 'note', text: 'Redid the copy of example.com', by: 'kiln', site_id: id });
  // a try under way and under 30 minutes old
  const soon = await redo(w, { account_id: 'acct-1', site_id: id });
  assert.deepEqual([soon.status, soon.json.code, soon.calls.length, tries(w.env).length], [409, 'still_copying', 0, 2]);
  // one that has said nothing for 30 minutes is given up on, and the copy is started once more
  w.env.kiln_cloud.exec('UPDATE conversions SET asked_at = asked_at - ? WHERE tries = 4', (COPY_MINUTES + 1) * MINUTE);
  const late = await redo(w, { account_id: 'acct-1', site_id: id });
  assert.deepEqual([late.status, tries(w.env).map(t => [t.tries, t.state, t.reason])], [200, [[3, 'done', null], [4, 'failed', 'no_answer'], [5, 'copying', null]]]);
});

test('operator redo (B35): a site its owner has published to is not copied over until the operator says so, and the answer says what goes', { skip: d1Skip }, async () => {
  const w = world();
  const { id } = await copied(w);
  const published = Date.now();
  w.env.kiln_cloud.exec('UPDATE sites SET publishes = 2, last_publish = ? WHERE id = ?', published, id);
  const before = everything(w);
  for (const over_edits of [undefined, false, 'true', 1]) {
    const r = await redo(w, { account_id: 'acct-1', site_id: id, over_edits });
    assert.deepEqual([r.status, r.calls.length], [409, 0], String(over_edits));
    assert.deepEqual(r.json, { error: editedSentence({ publishes: 2 }, 'https://example.com'), code: 'edited_since', publishes: 2, last_publish: published, address: 'https://example.com' });
  }
  assert.equal(everything(w), before, 'no job, no try, no line, nothing counted');
  assert.equal(editedSentence({ publishes: 2 }, 'https://example.com'),
    'They have published 2 changes on this site. A redo takes every page and file out of the site and puts a fresh copy of https://example.com in their place, so what they changed or added goes too.');
  assert.match(editedSentence({ publishes: 1 }, 'https://example.com'), /^They have published 1 change on this site\./);
  // a site whose publishes are not counted (EDITOR_DAYS off) is known by the moment of its last one
  w.env.kiln_cloud.exec('UPDATE sites SET publishes = NULL WHERE id = ?', id);
  const uncounted = await redo(w, { account_id: 'acct-1', site_id: id });
  assert.deepEqual([uncounted.status, uncounted.json.code, uncounted.json.publishes, uncounted.json.error.startsWith('They have published changes on this site.')], [409, 'edited_since', 0, true]);
  w.env.kiln_cloud.exec('UPDATE sites SET publishes = 2 WHERE id = ?', id);
  // said so: the redo runs, and the log says what it went over
  const r = await redo(w, { account_id: 'acct-1', site_id: id, over_edits: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.replaces, { everything: true, publishes: 2, last_publish: published, address: 'https://example.com' });
  assert.deepEqual([w.hub.jobs.length, tries(w.env).map(t => [t.tries, t.state])], [2, [[1, 'done'], [2, 'copying']]]);
  assert.equal(log(w.env).at(-1).text, 'Redid the copy of example.com, over 2 published changes');
  // she published once more while the job ran: the operator is told when it is done, and she gets the mail any finished copy sends
  w.env.kiln_cloud.exec('UPDATE sites SET publishes = 3 WHERE id = ?', id);
  const notes = w.notes.length;
  assert.deepEqual((await answer(w, { job: tries(w.env).at(-1).id, ok: true, pages: 6, report: '' })).json, { ok: true, state: 'done' });
  const told = w.notes.slice(notes).find(n => /was published to while its copy was being run again/.test(n));
  assert.ok(told && told.includes('Changes published when the redo started: 2. Now: 3.') && told.includes('before the commit that says "Your site, copied from https://example.com"'), w.notes.slice(notes).join('\n---\n'));
  assert.deepEqual(w.sent.map(m => [m.to, m.subject]), [['ada@example.com', 'Your site is copied'], ['ada@example.com', 'Your site is copied']]);
  // a redo nobody published during says nothing of the kind
  const quiet = world();
  const first = await copied(quiet);
  await redo(quiet, { account_id: 'acct-1', site_id: first.id });
  await answer(quiet, { job: tries(quiet.env).at(-1).id, ok: true, pages: 6, report: '' });
  assert.equal(quiet.notes.some(n => /was published to while/.test(n)), false);
});

// ─── A try of the operator's that fails ───────────────────────────────────────

test('operator copy (B36): a try the operator started that fails sends its owner no mail and tells the operator; a person\'s own failed try still sends theirs', { skip: d1Skip }, async () => {
  for (const [said, reason] of [[{ ok: false, reason: 'unreachable' }, 'unreachable'], [{ ok: false, reason: 'blank', rendered: true }, 'blank'], [{ ok: true, pages: 0 }, 'nothing'], [{ ok: false, reason: 'npm ERR! code 1' }, 'tool']]) {
    const w = world();
    const { job } = await copied(w, { done: false });
    const notes = w.notes.length;
    let last = job;
    if (reason === 'tool') {   // started once more by itself first, still as the operator's
      assert.deepEqual((await answer(w, { job, ...said })).json, { ok: true, state: 'failed', again: true });
      assert.equal(w.notes.length, notes);
      last = tries(w.env).at(-1).id;
      assert.notEqual(last, job);
    }
    assert.deepEqual((await answer(w, { job: last, ...said })).json, { ok: true, state: 'failed' }, reason);
    assert.equal(w.sent.length, 0, `no mail to its owner (${reason})`);
    const told = w.notes.slice(notes);
    assert.equal(told.length, 1, 'one note to the operator');
    assert.ok(told[0].includes('You started this copy, so its owner was not written to.'), told[0]);
    if (reason !== 'tool') assert.ok(told[0].includes('The copy of https://example.com that you started did not work') && told[0].includes(`Why: ${reason}`), told[0]);
  }
  // the five-minute job gives up on one that said nothing: the same
  const w = world();
  await copied(w, { done: false });
  const notes = w.notes.length;
  assert.deepEqual(await withFetch(w.hub.handler, () => sweepBrings(w.env, { now: tries(w.env)[0].asked_at + (COPY_MINUTES + 1) * MINUTE })), { failed: 1 });
  assert.deepEqual([tries(w.env)[0].state, tries(w.env)[0].reason, w.sent.length], ['failed', 'no_answer', 0]);
  assert.ok(w.notes.slice(notes).some(n => n.includes('You started this copy, so its owner was not written to.')) && !w.notes.slice(notes).some(n => n.includes("The site's owner was told")));
  // her own failed try sends her the mail, as before
  const own = world();
  assert.equal((await call(own, 'POST', '/cloud/sites/bring', { address: 'example.com', mine: true }, ADA)).status, 200);
  await answer(own, { job: tries(own.env)[0].id, ok: false, reason: 'unreachable' });
  assert.deepEqual(own.sent.map(m => [m.to, m.subject]), [['ada@example.com', 'The copy of example.com did not work']]);
});

test('operator redo that fails after a finished copy: no mail, the person\'s dashboard still shows the copy that stands, and their own Try again cannot copy over it', { skip: d1Skip }, async () => {
  const w = world();
  const { id } = await copied(w);
  assert.equal(w.sent.length, 1);
  assert.equal((await redo(w, { account_id: 'acct-1', site_id: id })).status, 200);
  const during = await call(w, 'GET', '/cloud/me', undefined, ADA);
  assert.equal(during.json.sites.find(s => s.id === id).bring.state, 'copying', 'while it runs she is told the truth');
  await answer(w, { job: tries(w.env).at(-1).id, ok: false, reason: 'unreachable' });
  assert.deepEqual([tries(w.env).map(t => [t.tries, t.state]), w.sent.length], [[[1, 'done'], [2, 'failed']], 1]);
  const me = await call(w, 'GET', '/cloud/me', undefined, ADA);
  const shown = me.json.sites.find(s => s.id === id).bring;
  assert.deepEqual([shown.state, shown.error, shown.again, shown.pages], ['done', null, false, 5]);
  const one = await call(w, 'GET', `/cloud/sites/bring?site=${id}`, undefined, ADA);
  assert.deepEqual([one.json.bring.state, one.json.bring.tries], ['done', 1]);
  const before = everything(w);
  const hers = await call(w, 'POST', '/cloud/sites/bring/again', { id }, ADA);
  assert.deepEqual([hers.status, hers.json.code, hers.calls.length], [409, 'copied', 0], 'two tries are used and one is left, and it is still refused');
  assert.equal(everything(w), before);
});

// ─── The switch, and what the admin page reads ────────────────────────────────

test('operator copy: switched off, or with no copying of sites, both routes answer that nothing is recorded and read, make and start nothing', { skip: d1Skip }, async () => {
  for (const extra of [{ OPERATOR_COPY: 'off' }, { OPERATOR_COPY: undefined }, { OPERATOR_COPY: 'yes' }, { CONVERT_SECRET: undefined }]) {
    const w = world({ env: extra });
    assert.equal(canOperatorCopy(w.env), false);
    addSite(w.env, { id: 'site-kept', repo: 'kiln-sites/kept-1', origin: 'https://kept.example', kept: 1, status: 'trialing' });
    const before = everything(w);
    for (const r of [await copyIn(w), await copyIn(w, { theirs: false }), await redo(w, { account_id: 'acct-1', site_id: 'site-kept', over_edits: true }), await redo(w, {})]) {
      assert.deepEqual([r.status, r.json, r.calls.length], [200, { ok: true, recording: false }, 0], JSON.stringify(extra));
    }
    assert.equal(everything(w), before);
    const page = await call(w, 'GET', '/admin/cloud/customer?account=acct-1');
    assert.deepEqual([page.status, 'copies' in page.json, 'can' in page.json], [200, false, false], 'the customer page gains nothing');
    assert.equal((await copyIn(w, {}, ADA)).status, 403, 'and the gate comes first');
  }
});

test('operator copy: a database the migration has not reached refuses both before anything is made', { skip: d1Skip }, async () => {
  const at = schemaFiles().findIndex(f => String((f && f.name) || f).includes('0029'));
  assert.ok(at > 0, 'the migration is one of the files');
  const w = world({ env: { d1: { upTo: at } } });
  const r = await copyIn(w);
  assert.deepEqual([r.status, r.json.code, w.hub.made.length, sites(w.env).length, w.hub.jobs.length], [409, 'not_set_up', 0, 0, 0]);
});

test('operator copy: the customer page says how each copied site\'s copy stands and whether a redo would ask first', { skip: d1Skip }, async () => {
  const w = world();
  const { id } = await copied(w);
  const published = Date.now();
  w.env.kiln_cloud.exec('UPDATE sites SET publishes = 2, last_publish = ? WHERE id = ?', published, id);
  const page = await call(w, 'GET', '/admin/cloud/customer?account=acct-1');
  assert.equal(page.status, 200);
  const [copy] = tries(w.env);
  assert.deepEqual(page.json.copies, [{ site_id: id, address: 'https://example.com', state: 'done', reason: null, pages: 5, tries: 1, asked_at: copy.asked_at, done_at: copy.done_at, by_operator: true,
    can_redo: true, publishes: 2, last_publish: published, edited: true }]);
  assert.deepEqual(page.json.can, { copy: true });
  assert.equal(page.json.log.some(l => l.text === 'Copied https://example.com in for them' && l.by === 'kiln'), true, 'the note is on the page, as text');
  const ben = await call(w, 'GET', '/admin/cloud/customer?account=acct-ben');
  assert.deepEqual([ben.json.copies, ben.json.can], [[], { copy: true }], 'another account sees none of them');
  assert.equal(canOperatorCopy(w.env), true);
});
