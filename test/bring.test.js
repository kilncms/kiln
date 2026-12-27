/**
 * Bring my site in, the service side (worker/bring.js and its routes): a
 * person types the address of the site they have somewhere else, Kiln starts
 * a site it keeps the files of, empty, and starts a job on a GitHub Actions
 * runner that copies the old site into it. The job answers on a signed route.
 *
 * Nothing here touches the network: the real handlers run over a SQLite-backed
 * D1 stand-in and a stand-in GitHub, which answers only the calls the design
 * allows, wants the second app's token for all of them, and writes down
 * anything that would delete, rename or transfer a repository, and anything
 * else it is asked. The address a person types is never fetched.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, createHmac } from 'node:crypto';
import worker from '../worker/index.js';
import { START_WAITS, copyAnswered, bringOn, convertRepo, convertWorkflow, cleanAddress, bringSentence, copySentence, copyTrouble, cutReport, inOwnersWords, signAnswer, signedRight, sweepCopies, copyTold, MOST_TRIES, COPY_MINUTES, withoutCommands, shownCopy, MOST_PAGES } from '../worker/bring.js';
import { againCommand, blankLines, elsewhereOf, folderLines, fontServiceLines, leftOutLine, lostLines, notCopiedLines, plainMenuLine, renderCommand, staticLostLines } from '../cli/rescue.mjs';
import { NO_BROWSER, NO_PLAYWRIGHT } from '../cli/render.mjs';
import { checkLines } from '../cli/visible.mjs';
import { sweepBrings, accountAuthor } from '../worker/cloud.js';
import { keepSentence } from '../worker/keeps.js';
import { kilnConfigFile } from '../worker/prepare.js';
import { siteCopiedMail, copyFailedMail, siteStartedMail, POSTAL } from '../worker/mail.js';
import { fakeKV, withFetch, jsonRes } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const SECRET = 'a-long-random-text-shared-with-the-runner';
const ROSA = { sub: 'g-1001', email: 'rosa@example.com', name: 'Rosa Diaz' };
const OMAR = { sub: 'g-2002', email: 'omar@example.com', name: 'Omar Haddad' };
const JWT = /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const SETTINGS = 'assets/kiln-config.js';
const JOBS = '/repos/kiln-sites/kiln-converter/actions/workflows/convert.yml/dispatches';

/** GitHub, as far as bringing a site in needs it. `hub.fail` breaks one step: 'job' or 'settings'. */
function fakeHub({ fail = null } = {}) {
  const hub = { repos: new Map(), made: [], jobs: [], unsafe: [], other: [], fail, n: 0 };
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
    if (auth !== 'Bearer keep-token') return jsonRes({ message: 'Bad credentials' }, 401);   // everything else is asked with the second app's token
    if (p === '/orgs/kiln-sites/repos' && m === 'POST') {
      const full = `kiln-sites/${body.name}`;
      hub.repos.set(full, { asked: body, files: new Map() });
      hub.made.push(full);
      return jsonRes({ full_name: full, name: body.name, private: body.private === true, default_branch: 'main' }, 201);
    }
    if (p === JOBS && m === 'POST') {
      if (hub.busy > 0) { hub.busy--; return jsonRes({ message: 'Server Error' }, 502); }
      if (hub.old && 'say' in body.inputs) { hub.unknown = (hub.unknown || 0) + 1; return jsonRes({ message: 'Unexpected inputs provided: ["say"]' }, 422); }
      if (hub.fail === 'job') return jsonRes({ message: 'Workflow does not have a workflow_dispatch trigger' }, 422);
      if (hub.fail === 'job401') { hub.refused = (hub.refused || 0) + 1; return jsonRes({ message: 'Bad credentials' }, 401); }
      hub.jobs.push(body);
      return new Response(null, { status: 204 });
    }
    if (p === '/repos/kiln-sites/kiln-converter/actions/runs' && m === 'GET') return jsonRes({ workflow_runs: hub.runs || [] });
    if (p === '/repos/kiln-sites/kiln-converter/actions/runs/7/jobs' && m === 'GET') return jsonRes({ jobs: [{ steps: [] }] });   // the five-minute job looks how the copying jobs stand
    const hit = p.match(/^\/repos\/(kiln-sites\/[^/]+)\/contents\/(.+)$/);
    const repo = hit && hub.repos.get(hit[1]);
    if (repo && m === 'GET') { const f = repo.files.get(hit[2]); return f ? jsonRes({ path: hit[2], sha: f.sha }) : jsonRes({ message: 'Not Found' }, 404); }
    if (repo && m === 'PUT') {
      if (hub.fail === 'settings') return jsonRes({ message: 'Server Error' }, 500);
      const had = repo.files.get(hit[2]);
      if (had && body.sha !== had.sha) return jsonRes({ message: '"sha" wasn\'t supplied.' }, 422);
      repo.files.set(hit[2], { sha: `sha-${++hub.n}`, text: Buffer.from(body.content, 'base64').toString(), message: body.message, branch: body.branch });
      return jsonRes({ content: { path: hit[2] } }, had ? 200 : 201);
    }
    hub.other.push(`${m} ${p}`);   // the starter site is never read, and nothing else is asked
    return jsonRes({ message: 'Not Found' }, 404);
  };
  return hub;
}

/** A person signed in to the dashboard with Google. */
function person(env, token, who, id) {
  // `google_email` is what a sign-in writes down (migration 0009). A database it has not reached has no such column.
  try { env.kiln_cloud.exec('INSERT INTO accounts (id, github_login, email, name, google_sub, google_email, created_at) VALUES (?, NULL, ?, ?, ?, ?, 1)', id, who.email, who.name, who.sub, who.email); }
  catch { env.kiln_cloud.exec('INSERT INTO accounts (id, github_login, email, name, google_sub, created_at) VALUES (?, NULL, ?, ?, ?, 1)', id, who.email, who.name, who.sub); }
  env.KILN.map.set(`csess:${token}`, JSON.stringify({ account_id: id, login: null, uid: null, gh: null, google: who }));
}

/** A service that brings sites in, Rosa signed in with Google (token 'rosa'). `notes` is what the operator is told, `sent` what customers are mailed. */
function world({ fail = null, mail = false, env: extra = {} } = {}) {
  const hub = fakeHub({ fail });
  const notes = [], sent = [];
  const env = cloudEnv(fakeKV(), {
    CLOUD_DASHBOARD: 'https://app.example', KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '4242', KEEP_APP_KEY: PEM,
    HOSTING_ACCOUNT_ID: 'cf-acct', HOSTING_API_TOKEN: 'cf-token', HOSTING_SUBDOMAIN: 'kiln-sites', CONVERT_SECRET: SECRET,
    NOTIFY: { send: async (m) => { if (m && m.subject) sent.push(m); else notes.push(String(m.raw)); return { messageId: `<${sent.length}@kilncms.com>` }; } }, NOTIFY_TO: 'ops@example.com',
    ...(mail ? { CUSTOMER_MAIL_FROM: 'hello@kilncms.com' } : {}), ...extra,
  });
  person(env, 'rosa', ROSA, 'acct-g');
  return { hub, env, notes, sent };
}
const send = async (env, method, pathname, body, token) => {
  const res = await worker.fetch(new Request(`https://worker.example${pathname}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
};
const ask = (w, method, pathname, body, token = 'rosa') => withFetch(w.hub.handler, async (calls) => ({ ...(await send(w.env, method, pathname, body, token)), calls }));
const OAK = { address: 'www.oakbakery.com', name: 'Oak Bakery', mine: true };
const bring = (w, body = OAK, token = 'rosa') => ask(w, 'POST', '/cloud/sites/bring', body, token);
const again = (w, id, token = 'rosa') => ask(w, 'POST', '/cloud/sites/bring/again', { id }, token);
const asked = (calls) => calls.map(c => `${c.method} ${new URL(c.url).pathname}`);
const sites = (env) => env.kiln_cloud.db.prepare('SELECT * FROM sites ORDER BY created_at').all().map(r => ({ ...r }));
const copies = (env) => env.kiln_cloud.db.prepare('SELECT * FROM conversions ORDER BY tries, created_at').all().map(r => ({ ...r }));
const plain = (t) => {
  assert.equal(/[{}<>]|undefined|null\b|—|–/.test(t), false, `a plain sentence: ${t}`);
  assert.match(t, /\.$/, `a whole sentence: ${t}`);
};

/** The signature as a shell script would make it: HMAC-SHA256 of the body's bytes, in hex. Not the service's own code. */
const sig = (raw, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
/** The runner's answer. `signature: null` sends none; `raw` sends other bytes than were signed. */
const answer = (w, said, { signature, raw = JSON.stringify(said), handler = w.hub.handler } = {}) => withFetch(handler, async (calls) => {
  const res = await worker.fetch(new Request('https://worker.example/cloud/convert/done', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(signature === null ? {} : { 'X-Kiln-Signature': signature || sig(raw) }) }, body: raw,
  }), w.env);
  return { status: res.status, json: await res.json().catch(() => null), calls };
});
const REPORT = '# What was copied\n\n25 pages.\n\n## Check these\n\n- The contact form posted to the old site.\n\n## Next steps\n\ngit init && gh repo create\n';
/** Kiln's release branch, as far as putting a site up reads it. */
const RELEASE = 'https://raw.githubusercontent.com/kilncms/kiln/release';
const OUT = {
  'dist/VERSION': Buffer.from('r2\n'), 'dist/kiln.js': Buffer.from('(function(){"use strict";var t=window.KILN||{};window.KILN_VERSION="r2";})();\n'),
  'dist/kiln-editor.js': Buffer.from('/* editor r2 */\n'), 'dist/kiln-features.js': Buffer.from('/* features r2 */\n'), 'templates/_headers': Buffer.from('/*\n  X-Content-Type-Options: nosniff\n'),
};
const copiedPage = (title) => `<!doctype html>\n<html lang="en">\n<head>\n  <title>${title}</title>\n</head>\n<body>\n  <h1>${title}</h1>\n  <p>Words about ${title} that its owner will want to change one day.</p>\n</body>\n</html>\n`;
/**
 * The same world once the runner has pushed the copy: a GitHub that holds the
 * copied files of `repo` and a Cloudflare that takes them, so the site can go
 * up. Everything else is still asked of `w.hub`.
 */
function copied(w, repo) {
  const gh = fakeGitHub({ repo, files: { 'index.html': copiedPage('Home'), 'about.html': copiedPage('About'), 'assets/site.css': 'h1{}' } });
  const cf = fakeCloudflare({ account: 'cf-acct', token: 'cf-token' });
  w.env.KILN.map.set(`itok:${repo}`, 'inst-token');
  const handler = async (url, init) => {
    if (url.startsWith(`${RELEASE}/`)) { const f = OUT[url.slice(RELEASE.length + 1)]; return f ? new Response(f) : undefined; }
    return (await cf.handler(url, init)) || (await gh.handler(url, init)) || w.hub.handler(url, init);
  };
  return { gh, cf, handler };
}
const SHOWN_REPORT = '# What was copied\n\n25 pages.\n\n## Check these\n\n- The contact form posted to the old site.';

// ─── Settings, the address, the sentences ─────────────────────────────────────

test('the settings: bringing a site in is on when a site can be started and the shared secret is set, and the job lives in the organization unless told otherwise', () => {
  const env = { KEEP_ORG: 'kiln-sites', KEEP_APP_ID: '1', KEEP_APP_KEY: 'k', HOSTING_ACCOUNT_ID: 'a', HOSTING_API_TOKEN: 't', HOSTING_SUBDOMAIN: 'kiln-sites' };
  assert.equal(bringOn(env), false);
  assert.equal(bringOn({ ...env, CONVERT_SECRET: '  ' }), false);
  assert.equal(bringOn({ ...env, CONVERT_SECRET: 's3cret' }), true);
  assert.equal(bringOn({ CONVERT_SECRET: 's3cret' }), false, 'no site can be started here');
  assert.equal(bringOn({ ...env, CONVERT_SECRET: 's3cret', HOSTING_SUBDOMAIN: '' }), false);
  assert.equal(convertRepo(env), 'kiln-sites/kiln-converter');
  assert.equal(convertRepo({ ...env, CONVERT_REPO: 'acme/copier' }), 'acme/copier');
  assert.equal(convertRepo({ ...env, CONVERT_REPO: 'not a repository' }), 'kiln-sites/kiln-converter');
  assert.equal(convertWorkflow(env), 'convert.yml');
  assert.equal(convertWorkflow({ CONVERT_WORKFLOW: 'copy.yaml' }), 'copy.yaml');
  assert.equal(convertWorkflow({ CONVERT_WORKFLOW: '../other' }), 'convert.yml');
});

test('an address a person typed becomes a web address a copy can be made from, and everything else is refused with one sentence', () => {
  const ours = { own: ['worker.example', 'app.example'], hostingSubdomain: 'kiln-sites' };
  const good = [
    ['oakbakery.com', 'https://oakbakery.com', 'oakbakery.com'],
    ['  WWW.OakBakery.com/ ', 'https://www.oakbakery.com', 'oakbakery.com'],
    ['http://oakbakery.com', 'http://oakbakery.com', 'oakbakery.com'],
    ['https://www.oakbakery.com/shop/index.html?utm=1#top', 'https://www.oakbakery.com/shop/index.html', 'oakbakery.com'],
    ['https://oakbakery.com:443/', 'https://oakbakery.com', 'oakbakery.com'],
    ['oakbakery.com:80', 'http://oakbakery.com', 'oakbakery.com'],
    ['https://oakbakery.com.', 'https://oakbakery.com', 'oakbakery.com'],
    ['//oakbakery.com', 'https://oakbakery.com', 'oakbakery.com'],
    ['oak-bakery.squarespace.com', 'https://oak-bakery.squarespace.com', 'oak-bakery.squarespace.com'],
    ['https://oak-bakery.lovable.app/', 'https://oak-bakery.lovable.app', 'oak-bakery.lovable.app'],
    ['someone-else.workers.dev', 'https://someone-else.workers.dev', 'someone-else.workers.dev'],
  ];
  for (const [typed, address, source] of good) {
    const out = cleanAddress(typed, ours);
    assert.deepEqual([out.ok, out.address, out.source], [true, address, source], typed);
  }
  const refused = [
    [undefined, 'no_address'], ['', 'no_address'], ['   ', 'no_address'], [42, 'no_address'],
    ['ftp://oakbakery.com', 'not_web'], ['mailto:rosa@oakbakery.com', 'not_web'], ['javascript:alert(1)', 'not_web'], ['file:///etc/passwd', 'not_web'],
    ['http://127.0.0.1', 'not_public'], ['http://2130706433', 'not_public'], ['http://0x7f.0.0.1/', 'not_public'], ['https://[::1]/', 'not_public'],
    ['localhost', 'not_public'], ['localhost:8787', 'not_public'], ['https://intranet', 'not_public'],
    ['printer.local', 'not_public'], ['wiki.corp.internal', 'not_public'], ['site.test', 'not_public'], ['www.example', 'not_public'], ['a.invalid', 'not_public'],
    ['oakbakery.com:8080', 'bad_port'], ['https://oakbakery.com:8443/x', 'bad_port'],
    ['https://rosa:secret@oakbakery.com', 'has_login'], ['rosa@oakbakery.com', 'has_login'],
    ['https://worker.example/cloud/me', 'kiln_own'], ['app.example', 'kiln_own'], ['kilncms.com', 'kiln_own'], ['https://demo.kilncms.com/x', 'kiln_own'],
    ['oak-bakery-1a2b3c4d.kiln-sites.workers.dev', 'kiln_own'],
    ['oak bakery.com', 'bad_address'], ['https://', 'bad_address'], ['https://oak_bakery.com', 'bad_address'],
    ['oakbakery.com/$(id)', 'bad_address'], ["oakbakery.com/a';x", 'bad_address'], ['oakbakery.com\\x', 'bad_address'], [`oakbakery.com/${'a'.repeat(400)}`, 'bad_address'],
  ];
  for (const [typed, code] of refused) {
    const out = cleanAddress(typed, ours);
    assert.deepEqual([out.ok, out.code], [false, code], String(typed));
    assert.equal(out.error, bringSentence(code));
    plain(out.error);
  }
  assert.equal(cleanAddress('kilncms.com').code, 'kiln_own', 'with nothing told about this service');
});

test('a copy that reached the most pages one copy reads says so to the dashboard, and a smaller one says nothing', () => {
  const row = { state: 'done', address: 'https://www.oakbakery.com', asked_at: 1, done_at: 2, rendered: 0, tries: 1 };
  assert.equal(shownCopy({ ...row, pages: MOST_PAGES }).stopped_at, MOST_PAGES);
  assert.equal(shownCopy({ ...row, pages: MOST_PAGES + 3 }).stopped_at, MOST_PAGES);
  assert.equal('stopped_at' in shownCopy({ ...row, pages: MOST_PAGES - 1 }), false);
  assert.equal('stopped_at' in shownCopy({ ...row, state: 'copying', pages: null }), false);
  assert.equal('stopped_at' in shownCopy({ ...row, state: 'failed', pages: MOST_PAGES, reason: 'tool' }), false, 'a copy that failed has other words');
});

test('every sentence a person can read is a plain one that says what to do', () => {
  for (const code of ['not_set_up', 'not_mine', 'no_address', 'bad_address', 'not_web', 'has_login', 'not_public', 'bad_port', 'kiln_own', 'bad_name', 'not_now', 'no_job',
    'no_such_site', 'no_copy', 'copied', 'still_copying', 'no_more_tries', 'busy']) plain(bringSentence(code));
  for (const reason of ['unreachable', 'blank', 'nothing', 'tool', 'no_answer', 'no_job']) {
    plain(copySentence(reason));
    assert.match(copySentence(reason), /Try again/);
    plain(copySentence(reason, { again: false }));
    assert.match(copySentence(reason, { again: false }), /Write to hello@kilncms\.com/);
    assert.equal(/Try again/.test(copySentence(reason, { again: false })), false, 'no button is named that is not there');
  }
  assert.equal(copySentence('something new'), copySentence('tool'));
  assert.equal(bringSentence('not_mine'), "Tick the box that says this is your site, or that you have its owner's permission to copy it.");
  assert.equal(/other|another|someone|already|before/i.test(bringSentence('not_now')), false, 'nothing about anybody else');
});

// ─── POST /cloud/sites/bring ──────────────────────────────────────────────────

test('a person brings a site in: an empty private repository, the site\'s row, the copy written down, the mark, and the job started with the right inputs', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  const { status, json, calls } = await bring(w, { address: ' WWW.OakBakery.com/?ref=old#top ', name: '  Oak   Bakery ', mine: true });
  assert.equal(status, 200, JSON.stringify(json));
  assert.equal(json.ok, true);
  const site = json.site;

  // GitHub, in order: the second app's token, the repository, the job. The starter is not read and nothing is written.
  const repo = w.hub.made[0];
  assert.match(repo, /^kiln-sites\/oak-bakery-[0-9a-f]{8}$/);
  assert.deepEqual(asked(calls), ['GET /orgs/kiln-sites/installation', 'POST /app/installations/77/access_tokens', 'POST /orgs/kiln-sites/repos', `POST ${JOBS}`]);
  assert.equal(calls.every(c => c.url.startsWith('https://api.github.com/')), true, 'the address itself is never read by the service');
  assert.deepEqual([w.hub.other, w.hub.unsafe], [[], []]);
  assert.deepEqual(w.hub.repos.get(repo).asked, { name: repo.split('/')[1], private: true, auto_init: true, has_issues: false, has_projects: false, has_wiki: false, description: 'Oak Bakery: a site whose files Kiln keeps' });
  assert.equal(w.hub.repos.get(repo).files.size, 0);

  // the rows
  const [row] = sites(w.env);
  assert.deepEqual([sites(w.env).length, row.id, row.account_id, row.repo, row.kept, row.name, row.plan, row.status], [1, site.id, 'acct-g', repo, 1, 'Oak Bakery', 'managed', 'trialing']);
  const [copy] = copies(w.env);
  assert.match(copy.id, /^[0-9a-f]{32}$/);
  assert.deepEqual({ ...copy, id: 0, asked_at: 0, created_at: 0, updated_at: 0 },
    { id: 0, site_id: site.id, account_id: 'acct-g', address: 'https://www.oakbakery.com', branch: 'main', state: 'copying', reason: null, pages: null, pictures: null, rendered: null, report: null, tries: 1, asked_at: 0, done_at: null, created_at: 0, updated_at: 0, by_operator: null });

  // the job
  const { say } = w.hub.jobs[0].inputs;
  assert.match(say, /^[0-9a-f]{64}$/);
  assert.deepEqual(w.hub.jobs, [{ ref: 'main', inputs: { job: copy.id, address: 'https://www.oakbakery.com', repo, back: 'https://worker.example/cloud/convert/done', pages: '200', say } }]);

  // one free copy of that site for 30 days, counted without "www."
  assert.equal(w.env.KILN.map.has('brought:acct-g:oakbakery.com'), true);
  assert.equal(Math.round((w.env.KILN.expires.get('brought:acct-g:oakbakery.com') - Date.now() / 1000) / 86400), 30);

  // the answer: the site as /cloud/me lists it
  assert.deepEqual([site.kept, site.name, site.repo], [true, 'Oak Bakery', repo]);
  assert.match(site.origin, /\.kiln-sites\.workers\.dev$/);
  assert.deepEqual(site.bring, { state: 'copying', address: 'https://www.oakbakery.com', asked_at: copy.asked_at, done_at: null, pages: null, rendered: false, error: null, again: false });
  const me = await ask(w, 'GET', '/cloud/me');
  assert.deepEqual(me.json.sites, [site]);
  assert.equal(w.notes.length, 1, 'the operator is told a site was started');
  assert.equal(w.sent.length, 0, 'the owner is written to when the copy is done, not before');
});

test('a site brought in with no name is called by its address, without www', { skip: d1Skip }, async () => {
  const w = world();
  const { status, json } = await bring(w, { address: 'https://www.oakbakery.com/', mine: true });
  assert.equal(status, 200, JSON.stringify(json));
  assert.equal(json.site.name, 'oakbakery.com');
  assert.match(w.hub.made[0], /^kiln-sites\/oakbakery-com-[0-9a-f]{8}$/);
  assert.equal((await bring(world(), { address: 'oakbakery.com', name: '   ', mine: true })).json.site.name, 'oakbakery.com', 'a name of spaces is no name');
});

test('each refusal is a sentence, and nothing is made: nobody signed in, a service that brings nothing in, no tick, an address or a name that will not do', { skip: d1Skip }, async () => {
  const w = world();
  assert.equal((await bring(w, OAK, null)).status, 401);
  for (const mine of [undefined, false, 'true', 1]) {
    const no = await bring(w, { ...OAK, mine });
    assert.deepEqual([no.status, no.json], [400, { error: "Tick the box that says this is your site, or that you have its owner's permission to copy it.", code: 'not_mine' }]);
  }
  for (const [address, code] of [['', 'no_address'], ['http://127.0.0.1/admin', 'not_public'], ['https://worker.example', 'kiln_own'], ['https://app.example', 'kiln_own'],
    ['bakery-1a2b3c4d.kiln-sites.workers.dev', 'kiln_own'], ['oakbakery.com:8080', 'bad_port'], ['ftp://oakbakery.com', 'not_web']]) {
    const no = await bring(w, { ...OAK, address });
    assert.deepEqual([no.status, no.json], [400, { error: bringSentence(code), code }], address);
  }
  const name = await bring(w, { ...OAK, name: 'x' });
  assert.deepEqual([name.status, name.json.code, name.json.error], [400, 'bad_name', bringSentence('bad_name')]);
  assert.deepEqual([w.hub.made, w.hub.jobs, sites(w.env), copies(w.env), w.notes], [[], [], [], [], []]);
  assert.equal([...w.env.KILN.map.keys()].some(k => k.startsWith('brought:')), false);

  const off = world({ env: { CONVERT_SECRET: '' } });
  const no = await bring(off);
  assert.deepEqual([no.status, no.json, no.calls.length], [409, { error: bringSentence('not_set_up'), code: 'not_set_up' }, 0]);

  // A database migration 0009 has not reached: nothing is made, and the dashboard still lists.
  const old = world({ env: { d1: { upTo: 8 } } });
  const early = await bring(old);
  assert.deepEqual([early.status, early.json.code, old.hub.made.length, sites(old.env).length], [409, 'not_set_up', 0, 0]);
  assert.equal((await ask(old, 'GET', '/cloud/me')).status, 200);
});

test('fair use: the limits of starting a site, and one free copy of a site in 30 days, which an account that pays is not held to', { skip: d1Skip }, async () => {
  const w = world();
  assert.equal((await bring(w)).status, 200);
  // Rosa has a site that is not paid for
  const second = await bring(w, { address: 'rosas-other-site.com', mine: true });
  assert.deepEqual([second.status, second.json], [409, { error: keepSentence('one_unpaid'), code: 'one_unpaid' }]);
  // Omar asks for the same site, typed another way: Rosa's mark does not stand in his way
  person(w.env, 'omar', OMAR, 'acct-o');
  const omar = await bring(w, { address: 'http://oakbakery.com/about', mine: true }, 'omar');
  assert.equal(omar.status, 200, JSON.stringify(omar.json));
  assert.deepEqual([w.hub.made.length, w.hub.jobs.length, sites(w.env).length], [2, 2, 2]);
  assert.equal(w.hub.jobs[1].inputs.address, 'http://oakbakery.com/about');
  assert.deepEqual([...w.env.KILN.map.keys()].filter(k => k.startsWith('brought:')).sort(), ['brought:acct-g:oakbakery.com', 'brought:acct-o:oakbakery.com'], 'a mark for each account, and none that holds everybody');
  // Rosa removes her site and asks for the same one again: her own mark holds her, and the try is not counted against her
  const hers = sites(w.env).find(x => x.account_id === 'acct-g');
  assert.equal((await ask(w, 'POST', '/cloud/sites/remove', { id: hers.id })).status, 200);
  const again = await bring(w, { address: 'https://www.oakbakery.com/', mine: true });
  assert.deepEqual([again.status, again.json], [429, { error: 'Kiln cannot copy that site during the free days just now. Write to hello@kilncms.com and we will help you bring it in.', code: 'not_now' }]);
  assert.deepEqual([w.hub.made.length, w.hub.jobs.length, sites(w.env).length, again.calls.length], [2, 2, 1, 0], 'refused before anything was made or asked');
  assert.equal(w.env.kiln_cloud.row("SELECT COUNT(*) n FROM kept_starts WHERE account_id = 'acct-g'").n, 1);
  // Rosa pays for a site: the mark does not hold her, and her copy leaves the mark as it was
  w.env.kiln_cloud.exec("INSERT INTO sites (id, account_id, repo, origin, plan, status, stripe_subscription_id, created_at, kept, name) VALUES ('paid-1', 'acct-g', 'kiln-sites/paid-1', 'https://paid.example', 'managed', 'active', 'sub-1', 1, 1, 'Paid')");
  const mark = w.env.KILN.map.get('brought:acct-g:oakbakery.com');
  const paid = await bring(w, { address: 'https://www.oakbakery.com/', mine: true });
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  assert.deepEqual([w.hub.made.length, w.hub.jobs.length, w.env.KILN.map.get('brought:acct-g:oakbakery.com')], [3, 3, mark]);
  // 30 new sites an hour for the whole service, counted with the sites that start from the starter
  person(w.env, 'lena', { sub: 'g-3003', email: 'lena@example.com', name: 'Lena' }, 'acct-l');
  w.env.KILN.map.set(`keepstarts:${Math.floor(Date.now() / 3600000)}`, '30');
  const late = await bring(w, { address: 'lenas-site.com', mine: true }, 'lena');
  assert.deepEqual([late.status, late.json], [429, { error: keepSentence('too_many'), code: 'too_many' }]);
  assert.equal(w.env.KILN.map.has('brought:acct-l:lenas-site.com'), false);
  assert.deepEqual(w.hub.unsafe, []);
});

test('the hour\'s new sites used up: the operator is told once that hour, whichever way a customer was turned away, and the customer reads what they did before', { skip: d1Skip }, async () => {
  const ways = {
    copy: (w) => bring(w, { address: 'lenas-site.com', mine: true }),
    start: (w) => ask(w, 'POST', '/cloud/sites/start', { name: 'Oak Bakery' }),
    files: (w) => ask(w, 'POST', '/cloud/sites/files/start', { name: 'Oak Bakery', key: 'k'.repeat(32) }),
    look: async (w) => { const r = await ask(w, 'GET', '/cloud/sites/look?origin=https%3A%2F%2Flenas-site.com'); return { status: r.json.copy.status, json: { error: r.json.copy.error, code: r.json.copy.code } }; },
  };
  const real = Date.now;
  try {
    for (const [way, go] of Object.entries(ways)) {
      const w = world({ env: { OWNER_ALERTS: 'on', FILES_UPLOAD: 'on' } });
      const told = () => w.notes.filter(n => /Subject: Kiln: new sites hit the limit of 30 an hour/.test(n));
      for (const [i, h] of [15, 16].entries()) {
        const at = Date.UTC(2026, 11, 21, h, 30);
        Date.now = () => at;
        w.env.KILN.map.set(`keepstarts:${Math.floor(at / 3600000)}`, '29');
        if (way === 'look') { await go(w); assert.equal(told().length, i, 'nobody was turned away yet'); }
        w.env.KILN.map.set(`keepstarts:${Math.floor(at / 3600000)}`, '30');
        for (let n = 0; n < 2; n++) {
          const r = await go(w);
          assert.deepEqual([r.status, r.json], [429, { error: keepSentence('too_many'), code: 'too_many' }], way);
          assert.equal(told().length, i + 1, `${way}: once that hour`);
        }
      }
      assert.match(told()[0], /New sites can be started again after Dec 21, 11:00/, 'the end of the hour, in the operator\'s time zone');
      assert.equal(w.hub.made.length, 0);
    }
  } finally { Date.now = real; }
});

test('a job that cannot be started: one sentence, the copy failed with its reason, the site and its repository left for another try, and the operator told', { skip: d1Skip }, async () => {
  const w = world({ fail: 'job', mail: true });
  const { status, json } = await bring(w);
  assert.equal(status, 502);
  assert.deepEqual([json.code, json.error], ['no_job', "Kiln could not start copying the site just now. Wait a few minutes, then press Try again on the site's row."]);
  assert.deepEqual([w.hub.made.length, sites(w.env).length, w.hub.unsafe.length], [1, 1, 0]);
  const [copy] = copies(w.env);
  assert.deepEqual([copy.state, copy.reason, copy.tries, typeof copy.done_at], ['failed', 'no_job', 1, 'number']);
  assert.deepEqual([json.site.id, json.site.bring.state, json.site.bring.error, json.site.bring.again], [sites(w.env)[0].id, 'failed', copySentence('no_job'), true]);
  assert.equal(w.notes.length, 2, 'that the site was started, and that its job was not');
  assert.equal(w.sent.length, 0, 'the person is told on the page they are looking at');
  // GitHub is well again: Try again starts it
  w.hub.fail = null;
  const next = await again(w, json.site.id);
  assert.deepEqual([next.status, next.json.bring.state, w.hub.jobs.length, w.hub.made.length], [200, 'copying', 1, 1]);
});

test('a remembered token GitHub no longer takes is forgotten, and the job is started once more with a new one', { skip: d1Skip }, async () => {
  const w = world({ fail: 'job' });
  const first = await bring(w);
  assert.equal(first.status, 502);
  const KEY = 'keeptok:kiln-sites:4242';
  assert.equal(await w.env.KILN.get(KEY), 'keep-token', 'the token is remembered');
  // the remembered token dies before its 50 minutes are over
  await w.env.KILN.put(KEY, 'dead-token');
  w.hub.fail = null;
  const next = await again(w, first.json.site.id);
  assert.deepEqual([next.status, next.json.bring.state, w.hub.jobs.length], [200, 'copying', 1]);
  assert.deepEqual(asked(next.calls).filter(c => !c.includes('/contents/')), [`POST ${JOBS}`, 'GET /orgs/kiln-sites/installation', 'POST /app/installations/77/access_tokens', `POST ${JOBS}`]);
  assert.deepEqual(next.calls.filter(c => new URL(c.url).pathname === JOBS).map(c => c.headers.Authorization), ['Bearer dead-token', 'Bearer keep-token']);
  assert.equal(await w.env.KILN.get(KEY), 'keep-token', 'the new token is the one remembered now');
  assert.deepEqual(w.hub.unsafe, []);
});

test('a job start GitHub answers 401 to twice is tried twice and no more, and the copy fails as any job that cannot be started', { skip: d1Skip }, async () => {
  const w = world({ fail: 'job401' });
  const { status, json } = await bring(w);
  assert.deepEqual([status, json.code], [502, 'no_job']);
  assert.equal(w.hub.refused, 2, 'the first try and one more');
  const [copy] = copies(w.env);
  assert.deepEqual([copy.state, copy.reason], ['failed', 'no_job']);
  assert.match(w.notes.at(-1), /answered 401/);
  assert.deepEqual([w.hub.made.length, sites(w.env).length, w.hub.unsafe.length], [1, 1, 0]);
});

// ─── POST /cloud/convert/done ─────────────────────────────────────────────────

test('the job\'s answer is taken only with the right signature of the very bytes that arrived', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  const job = copies(w.env)[0].id;
  const said = { job, ok: true, pages: 25, rendered: false, report: REPORT };
  const raw = JSON.stringify(said);
  assert.equal(await signAnswer(SECRET, raw), sig(raw), 'the service signs as a shell script would');
  assert.deepEqual([await signedRight(SECRET, raw, sig(raw)), await signedRight(SECRET, raw, sig(raw, 'another secret')), await signedRight('', raw, sig(raw, '')), await signedRight(SECRET, raw, undefined)], [true, false, false, false]);
  const refused = [
    await answer(w, said, { signature: null }),                                   // none
    await answer(w, said, { signature: sig(raw, 'another secret') }),             // made with another secret
    await answer(w, said, { signature: sig(raw).slice(7) }),                      // without "sha256="
    await answer(w, said, { signature: 'sha256=abc' }),
    await answer(w, said, { signature: sig(raw), raw: raw.replace('25', '26') }), // the body changed after it was signed
    await answer(w, said, { signature: sig(raw), raw: `${raw}\n` }),
  ];
  for (const r of refused) assert.deepEqual([r.status, r.json, r.calls.length], [401, { error: 'bad signature' }, 0]);
  assert.deepEqual([copies(w.env)[0].state, w.sent.length], ['copying', 0], 'nothing changed');
  // too long an answer is refused, signed or not
  const long = await answer(w, { ...said, report: 'x'.repeat(300001) });
  assert.deepEqual([long.status, copies(w.env)[0].state], [413, 'copying']);
  // signed, and not JSON
  assert.equal((await answer(w, null, { raw: 'ok=true' })).status, 400);
  // a service with no secret takes no answer at all
  const off = world({ env: { CONVERT_SECRET: '' } });
  assert.equal((await answer(off, said, { signature: sig(raw, '') })).status, 401);
  // the right one
  const good = await answer(w, said);
  assert.deepEqual([good.status, good.json], [200, { ok: true, state: 'done' }]);
});

test('a copy that worked: this site\'s settings are written over the copy\'s own, the copy is done with its pages and its report, and its owner is written to once. A site that could not be put up leaves the copy done, and its owner and the operator are told', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  const { json } = await bring(w);
  const repo = w.hub.made[0], job = copies(w.env)[0].id;
  // the runner pushed the copy, which came with a settings file of its own
  w.hub.repos.get(repo).files.set(SETTINGS, { sha: 'from-the-copy', text: 'window.KILN = { repo: "someone/else" };' });
  const said = { job, ok: true, pages: 25, rendered: true, report: REPORT };
  const first = await answer(w, said);
  assert.deepEqual([first.status, first.json], [200, { ok: true, state: 'done' }]);
  assert.deepEqual(asked(first.calls), [`GET /repos/${repo}/contents/${SETTINGS}`, `PUT /repos/${repo}/contents/${SETTINGS}`], 'with the token it already has');
  const file = w.hub.repos.get(repo).files.get(SETTINGS);
  assert.equal(file.text, kilnConfigFile({ repo, branch: 'main', worker: 'https://worker.example', siteName: 'Oak Bakery', preview: `https://pv-${repo.split('-').pop()}-{branch}.kiln-sites.workers.dev` }),
    'with the line that gives a suggestion on this site a preview of its own');
  assert.deepEqual([file.branch, first.calls[1].body.sha], ['main', 'from-the-copy']);
  const [copy] = copies(w.env);
  assert.deepEqual([copy.state, copy.reason, copy.pages, copy.rendered, copy.report, typeof copy.done_at], ['done', null, 25, 1, SHOWN_REPORT, 'number']);
  // the mail
  assert.equal(w.sent.length, 1);
  const expected = siteCopiedMail({ name: 'Oak Bakery', address: json.site.origin, up: false, from: 'https://www.oakbakery.com', pages: 25, endsAt: sites(w.env)[0].created_at + 7 * 86400e3, dashboard: 'https://app.example' });
  assert.deepEqual({ to: w.sent[0].to, subject: w.sent[0].subject, text: w.sent[0].text }, { to: 'rosa@example.com', subject: 'Your site is copied', text: expected.text });
  // this GitHub and this Cloudflare cannot put a site up: the copy is done all the same, and the mail says which button puts it up
  assert.ok(w.sent[0].text.includes(`The copy is not up yet. Open your Kiln account page and press Put it on Kiln's hosting on the site's row. The site is then up at its temporary address, ${json.site.origin}, about a minute later.`));
  assert.equal(w.env.kiln_cloud.row('SELECT COUNT(*) n FROM hosting WHERE site_id = ?', json.site.id).n, 0);
  assert.match(w.notes.at(-1), /What went wrong: \w+: /);
  assert.match(w.notes.at(-1), /The copy is done and stays done\. Its owner was told that Put it on Kiln's hosting on the site's row puts the site up\./);

  // the same answer again, another answer for the same job, and an answer for a job nobody knows
  for (const more of [said, { job, ok: false, reason: 'unreachable' }, { job: 'f'.repeat(32), ok: true, pages: 3 }, { job: 'not a job', ok: true, pages: 3 }, { ok: true }]) {
    const r = await answer(w, more);
    assert.deepEqual([r.status, r.json, r.calls.length], [200, { ok: true, already: true }, 0]);
  }
  assert.deepEqual([copies(w.env)[0].state, copies(w.env)[0].pages, w.sent.length, w.hub.unsafe.length, w.hub.other.length], ['done', 25, 1, 0, 0]);

  // the report: cut where the steps for a person at a terminal begin, then at 20,000 characters
  assert.equal(cutReport(REPORT), SHOWN_REPORT);
  assert.equal(cutReport('a'.repeat(25000)).length, 20000);
  assert.equal(cutReport('Pages\nSee ## Next steps below\n'), 'Pages\nSee ## Next steps below', 'only a line that starts with it');
  assert.equal(cutReport(undefined), '');
});

test('a copy that worked goes up on Kiln\'s hosting by itself: Kiln is added in the account\'s own name, the operator reads who did it, and the mail says the site is up and where', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  const { json } = await bring(w);
  const repo = w.hub.made[0], job = copies(w.env)[0].id, before = w.notes.length;
  const up = copied(w, repo);
  const done = await answer(w, { job, ok: true, pages: 2, report: REPORT }, { handler: up.handler });
  assert.deepEqual([done.status, done.json], [200, { ok: true, state: 'done' }]);
  assert.equal(copies(w.env)[0].state, 'done');
  // the site is up, made from files Kiln was added to and marked for editing
  const hosting = w.env.kiln_cloud.row('SELECT * FROM hosting WHERE site_id = ?', json.site.id);
  assert.equal(hosting.state, 'live');
  const home = up.gh.read('index.html');
  assert.match(home, /<h1 [^>]*data-cms/);
  assert.equal(up.cf.serve(hosting.name, '/index.html')?.bytes.toString(), home);
  assert.ok(up.gh.read('assets/kiln-config.js').includes(repo), 'the settings are this site\'s own');
  // nobody is signed in: the changes carry the account's own name and address
  const by = [...up.gh.commits.values()].filter(c => c.author.name !== 'Site Owner').map(c => `${c.author.name} <${c.author.email}>`);
  assert.ok(by.length >= 2, `${by.length} changes`);
  assert.deepEqual([...new Set(by)], ['Rosa Diaz (via Kiln) <rosa@example.com>']);
  const told = w.notes.slice(before);
  assert.equal(told.length, 1);
  assert.match(told[0], /By: Kiln, after a copy/);
  assert.ok(told[0].includes(`Address: ${json.site.origin}`));
  // the mail
  assert.equal(w.sent.length, 1);
  const expected = siteCopiedMail({ name: 'Oak Bakery', address: json.site.origin, up: true, from: 'https://www.oakbakery.com', pages: 2, endsAt: sites(w.env)[0].created_at + 7 * 86400e3, dashboard: 'https://app.example' });
  assert.deepEqual({ to: w.sent[0].to, subject: w.sent[0].subject, text: w.sent[0].text }, { to: 'rosa@example.com', subject: 'Your site is copied', text: expected.text });
  assert.ok(w.sent[0].text.includes(`The copy is up at its temporary address, ${json.site.origin}. Open that address to see your site.`));
  // its owner can still publish it again from the dashboard, as before
  const again = await withFetch(up.handler, () => send(w.env, 'POST', '/cloud/sites/hosting', { id: json.site.id }, 'rosa'));
  assert.deepEqual([again.status, again.json.ok, again.json.hosting.state], [200, true, 'live']);
  assert.deepEqual([w.sent.length, w.hub.unsafe.length], [1, 0]);
});

test('the job waits for its answer while the site is put up, so nothing is handed on to run after the answer and the mail tells the truth', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  const repo = w.hub.made[0], job = copies(w.env)[0].id;
  const up = copied(w, repo), waits = [], raw = JSON.stringify({ job, ok: true, pages: 2 });
  await withFetch(up.handler, async () => {
    const res = await worker.fetch(new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'X-Kiln-Signature': sig(raw) }, body: raw }), w.env, { waitUntil: (work) => waits.push(work) });
    assert.deepEqual([res.status, await res.json()], [200, { ok: true, state: 'done' }]);
    // Work handed on to run after the answer is cut off by Cloudflare about 30 seconds in, which could stop the publishing half way.
    assert.deepEqual([copies(w.env)[0].state, w.sent.length, waits.length], ['done', 1, 0], 'done, up and written to before the answer; nothing goes on afterwards');
  });
  assert.equal(w.env.kiln_cloud.row('SELECT state FROM hosting WHERE site_id = ?', sites(w.env)[0].id).state, 'live');
  assert.equal(w.sent.length, 1);
  assert.ok(w.sent[0].text.includes('The copy is up at its temporary address, '));
});

test('a site that is slow to go up after the answer: its owner is written to in time, told which button puts it up, and the operator is told', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  const job = copies(w.env)[0].id, raw = JSON.stringify({ job, ok: true, pages: 2 }), waits = [], notes = [];
  const out = await withFetch(w.hub.handler, async () => {
    const r = await copyAnswered(w.env, { body: raw, signature: sig(raw), worker: 'https://worker.example', dashboard: 'https://app.example', note: async (subject, lines) => { notes.push([subject, ...lines].join('\n')); },
      host: () => new Promise(() => {}), later: (work) => waits.push(work), hostWait: 5 });
    await Promise.all(waits);
    return r;
  });
  assert.deepEqual([out.status, out.body, copies(w.env)[0].state], [200, { ok: true, state: 'done' }, 'done']);
  assert.equal(w.sent.length, 1);
  assert.ok(w.sent[0].text.includes("The copy is not up yet. Open your Kiln account page and press Put it on Kiln's hosting on the site's row."));
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^Kiln could not put kiln-sites\/oak-bakery-[0-9a-f]{8} on its hosting after its copy\n/);
  assert.match(notes[0], /What went wrong: slow: the site was not up after 0 seconds, and it may still go up/);
  // a host that throws is the same to its owner
  const w2 = world({ mail: true });
  await bring(w2);
  const raw2 = JSON.stringify({ job: copies(w2.env)[0].id, ok: true, pages: 1 });
  const out2 = await withFetch(w2.hub.handler, () => copyAnswered(w2.env, { body: raw2, signature: sig(raw2), worker: 'https://worker.example', dashboard: 'https://app.example', host: async () => { throw new Error('Cloudflare is away'); } }));
  assert.deepEqual([out2.body, copies(w2.env)[0].state, w2.sent.length], [{ ok: true, state: 'done' }, 'done', 1]);
  assert.ok(w2.sent[0].text.includes('The copy is not up yet.'));
});

test('whose name a change carries when nobody is signed in: the account\'s own, as a signed-in person\'s would be', { skip: d1Skip }, async () => {
  const w = world();
  assert.deepEqual(await accountAuthor(w.env, 'acct-g'), { name: 'Rosa Diaz (via Kiln)', email: 'rosa@example.com' });
  w.env.kiln_cloud.exec('INSERT INTO accounts (id, github_login, email, name, google_sub, created_at) VALUES (?, ?, ?, NULL, NULL, 1)', 'acct-h', 'grace', 'grace@example.com');
  assert.deepEqual(await accountAuthor(w.env, 'acct-h'), { name: 'grace', email: 'grace@users.noreply.github.com' });
  w.env.kiln_cloud.exec('INSERT INTO accounts (id, github_login, email, name, google_sub, google_email, created_at) VALUES (?, NULL, ?, NULL, ?, ?, 1)', 'acct-n', 'lena@example.com', 'g-3003', 'lena@example.com');
  assert.deepEqual(await accountAuthor(w.env, 'acct-n'), { name: 'lena (via Kiln)', email: 'lena@example.com' });
  // an address that was typed for a Google account, which nobody confirmed, goes on nothing
  w.env.kiln_cloud.exec("UPDATE accounts SET email = 'somebody-else@example.org' WHERE id IN ('acct-g', 'acct-n')");
  assert.deepEqual(await accountAuthor(w.env, 'acct-g'), { name: 'Rosa Diaz (via Kiln)', email: 'rosa@example.com' });
  assert.deepEqual(await accountAuthor(w.env, 'acct-n'), { name: 'lena (via Kiln)', email: 'lena@example.com' });
  // and a Google account with no confirmed address written down has none
  w.env.kiln_cloud.exec("UPDATE accounts SET google_email = NULL WHERE id = 'acct-n'");
  assert.deepEqual(await accountAuthor(w.env, 'acct-n'), { name: 'Somebody (via Kiln)', email: null });
});

test('settings that cannot be written leave the copy as it was, so the job can answer again', { skip: d1Skip }, async () => {
  const w = world({ fail: 'settings', mail: true });
  await bring(w);
  const said = { job: copies(w.env)[0].id, ok: true, pages: 4, rendered: false, report: '' };
  const first = await answer(w, said);
  assert.deepEqual([first.status, copies(w.env)[0].state, w.sent.length, w.notes.length], [502, 'copying', 0, 2]);
  w.hub.fail = null;
  const second = await answer(w, said);
  assert.deepEqual([second.status, second.json, copies(w.env)[0].state, w.sent.length], [200, { ok: true, state: 'done' }, 'done', 1]);
});

test('a copy that did not work: failed with its reason, nothing written to the repository, and its owner told why and what to try', { skip: d1Skip }, async () => {
  for (const [said, reason] of [[{ ok: false, reason: 'unreachable' }, 'unreachable'], [{ ok: false, reason: 'blank', pages: 0, rendered: true }, 'blank'], [{ ok: false, reason: 'nothing' }, 'nothing'],
    [{ ok: false, reason: 'npm ERR! code 1' }, 'tool'], [{ ok: false }, 'tool'], [{ ok: true, pages: 0 }, 'nothing'], [{ ok: 'yes', pages: 9 }, 'tool']]) {
    const w = world({ mail: true });
    const { json } = await bring(w);
    let r = await answer(w, { job: copies(w.env)[0].id, ...said });
    if (reason === 'tool') {
      // it stopped for no reason of the old site's: started once more by itself, and nobody is told yet
      assert.deepEqual([r.status, r.json, copies(w.env).length, copies(w.env)[1].state, copies(w.env)[1].tries, w.sent.length, w.notes.length], [200, { ok: true, state: 'failed', again: true }, 2, 'copying', 1, 0, 1]);
      assert.equal((await ask(w, 'GET', '/cloud/me')).json.sites[0].bring.state, 'copying', 'the person sees a copy that is still being made');
      r = await answer(w, { job: copies(w.env)[1].id, ...said });
    }
    assert.deepEqual([r.status, r.json, r.calls.length], [200, { ok: true, state: 'failed' }, 0], reason);
    assert.deepEqual([copies(w.env).at(-1).state, copies(w.env).at(-1).reason], ['failed', reason]);
    assert.equal(w.sent.length, 1);
    const trouble = copyTrouble(reason);
    const expected = copyFailedMail({ address: 'https://www.oakbakery.com', ...trouble, again: true, dashboard: 'https://app.example' });
    assert.deepEqual({ to: w.sent[0].to, subject: w.sent[0].subject, text: w.sent[0].text }, { to: 'rosa@example.com', subject: 'The copy of www.oakbakery.com did not work', text: expected.text });
    const me = await ask(w, 'GET', '/cloud/me');
    assert.deepEqual([me.json.sites[0].id, me.json.sites[0].bring.state, me.json.sites[0].bring.error, me.json.sites[0].bring.again], [json.site.id, 'failed', `${trouble.why} ${trouble.next}`, true]);
    assert.equal(w.notes.length, reason === 'tool' ? 2 : 1, 'the operator hears of a copy that stopped for a reason nobody named');
    assert.equal(sites(w.env).length, 1, 'the site stays, for another try');
  }
});

test('GitHub busy when the job is asked for: asked again after a wait, and the person sees a copy being made', { skip: d1Skip }, async () => {
  const waits = START_WAITS.splice(0, START_WAITS.length, 1, 1);
  try {
    const w = world({ mail: true });
    w.hub.busy = 2;
    assert.equal((await bring(w)).status, 200);
    assert.deepEqual([w.hub.busy, copies(w.env).length, copies(w.env)[0].state], [0, 1, 'copying']);
    const down = world({ mail: true });
    down.hub.busy = 9;
    await bring(down);
    assert.deepEqual([down.hub.busy, copies(down.env)[0].state, copies(down.env)[0].reason], [6, 'failed', 'no_job'], 'three times in all, then it says so');
  } finally { START_WAITS.splice(0, START_WAITS.length, ...waits); }
});

test('a copy that stopped and was started again by itself: the second one finishes, and it took none of the three tries', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  const said = { job: copies(w.env)[0].id, ok: false, reason: 'tool' };
  assert.equal((await answer(w, said)).json.again, true);
  assert.deepEqual([(await answer(w, said)).json, copies(w.env).length], [{ ok: true, already: true }, 2], 'the same answer sent twice starts nothing more');
  assert.deepEqual((await answer(w, { job: copies(w.env)[1].id, ok: true, pages: 4, rendered: false, report: '' })).json, { ok: true, state: 'done' });
  assert.deepEqual([copies(w.env).map(c => [c.state, c.tries]), w.sent.map(m => m.subject)], [[['failed', 1], ['done', 1]], ['Your site is copied']]);
});

test('a copy that stopped while "Try again" is being pressed: the press has it, and two jobs never write into one repository', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  const first = copies(w.env)[0], lock = `bringlock:${first.site_id}`;
  const get = w.env.KILN.get.bind(w.env.KILN);
  // The press holds the lock and writes its row a moment later.
  w.env.KILN.get = async (k, ...a) => {
    if (k !== lock) return get(k, ...a);
    w.env.KILN.get = get;
    w.env.kiln_cloud.prepare("INSERT INTO conversions (id, site_id, account_id, address, branch, state, tries, created_at, updated_at) SELECT 'pressed', site_id, account_id, address, branch, 'copying', 2, created_at + 5, updated_at FROM conversions").run();
    return '1';
  };
  const jobs = w.hub.jobs?.length;
  assert.deepEqual((await answer(w, { job: first.id, ok: false, reason: 'tool' })).json, { ok: true, state: 'failed', again: true });
  assert.deepEqual([copies(w.env).map(c => c.id), w.sent.length, w.hub.jobs?.length], [[first.id, 'pressed'], 0, jobs]);
});

test('a second start that GitHub does not take is told to the operator once, and in true words', { skip: d1Skip }, async () => {
  const waits = START_WAITS.splice(0, START_WAITS.length, 1, 1);
  try {
    const w = world({ mail: true });
    await bring(w);
    const before = w.notes.length;
    w.hub.busy = 9;
    await answer(w, { job: copies(w.env)[0].id, ok: false, reason: 'tool' });
    assert.equal(w.notes.length, before + 1);
    assert.doesNotMatch(JSON.stringify(w.notes.at(-1)), /stopped again/);
    assert.equal(w.sent.length, 1, 'the owner reads once that it did not work');
  } finally { START_WAITS.splice(0, START_WAITS.length, ...waits); }
});

test('a site removed while it was being copied: the answer fails the copy and nobody is written to', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  w.env.kiln_cloud.exec('DELETE FROM sites');
  const r = await answer(w, { job: copies(w.env)[0].id, ok: true, pages: 25 });
  assert.deepEqual([r.status, r.json, r.calls.length, copies(w.env)[0].reason, w.sent.length], [200, { ok: true, state: 'failed' }, 0, 'removed', 0]);
});

// ─── POST /cloud/sites/bring/again ────────────────────────────────────────────

test('try again: a new job for the same address and repository, three tries for a site at most, and an earlier try\'s late answer changes nothing', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  const { json } = await bring(w);
  const id = json.site.id, repo = w.hub.made[0];
  const refusedWith = async (code, status, token = 'rosa', site = id) => {
    const r = await again(w, site, token);
    assert.deepEqual([r.status, r.json.code, r.json.error], [status, code, bringSentence(code)]);
  };
  assert.equal((await again(w, id, null)).status, 401);
  await refusedWith('still_copying', 409);
  const first = copies(w.env)[0].id;
  await answer(w, { job: first, ok: false, reason: 'unreachable' });

  const two = await again(w, id);
  assert.deepEqual([two.status, two.json.ok, two.json.site, two.json.bring.state, two.json.bring.error], [200, true, id, 'copying', null]);
  assert.deepEqual(copies(w.env).map(c => [c.state, c.tries, c.address, c.site_id]), [['failed', 1, 'https://www.oakbakery.com', id], ['copying', 2, 'https://www.oakbakery.com', id]]);
  const second = copies(w.env)[1].id;
  assert.notEqual(second, first);
  assert.deepEqual(w.hub.jobs[1], { ref: 'main', inputs: { job: second, address: 'https://www.oakbakery.com', repo, back: 'https://worker.example/cloud/convert/done', pages: '200', say: w.hub.jobs[1].inputs.say } });
  assert.notEqual(w.hub.jobs[1].inputs.say, w.hub.jobs[0].inputs.say, 'each start has a word of its own');
  assert.equal(w.hub.made.length, 1, 'the same repository');
  // the first job answers after all
  const late = await answer(w, { job: first, ok: true, pages: 25 });
  assert.deepEqual([late.json, copies(w.env).map(c => c.state)], [{ ok: true, already: true }, ['failed', 'copying']]);

  // somebody else, a site that was not brought in, and a site that is not there
  person(w.env, 'omar', OMAR, 'acct-o');
  await refusedWith('no_such_site', 404, 'omar');
  await refusedWith('no_such_site', 404, 'rosa', 'no-such-site');
  w.env.kiln_cloud.exec("INSERT INTO sites (id, account_id, repo, origin, plan, status, created_at, kept, name) VALUES ('started-1', 'acct-g', 'kiln-sites/started-1', 'https://started.example', 'managed', 'trialing', 1, 1, 'Started')");
  await refusedWith('no_copy', 404, 'rosa', 'started-1');

  // the second try says nothing for more than half an hour: it can be tried again before the five-minute job has seen it
  w.env.kiln_cloud.exec('UPDATE conversions SET asked_at = ? WHERE id = ?', Date.now() - (COPY_MINUTES + 1) * 60000, second);
  assert.equal((await ask(w, 'GET', '/cloud/me')).json.sites.find(s => s.id === id).bring.again, true);
  const three = await again(w, id);
  assert.equal(three.status, 200, JSON.stringify(three.json));
  assert.deepEqual(copies(w.env).map(c => [c.state, c.reason, c.tries]), [['failed', 'unreachable', 1], ['failed', 'no_answer', 2], ['copying', MOST_TRIES, MOST_TRIES]].map(([s, r, t]) => [s, s === 'copying' ? null : r, t]));
  assert.equal(w.hub.jobs.length, 3);

  // the third fails: no fourth, and the row says to write instead of naming a button
  const third = copies(w.env)[2].id;
  await answer(w, { job: third, ok: false, reason: 'blank' });
  await refusedWith('no_more_tries', 409);
  const shown = (await ask(w, 'GET', '/cloud/me')).json.sites.find(s => s.id === id).bring;
  assert.deepEqual([shown.state, shown.again, shown.error], ['failed', false, copySentence('blank', { again: false })]);
  assert.equal(w.sent.at(-1).text.includes('Try again'), false);
  assert.deepEqual([w.hub.jobs.length, w.hub.made.length, w.hub.unsafe.length], [3, 1, 0]);

  // a copy that is done is not made again
  const done = world();
  const made = await bring(done);
  await answer(done, { job: copies(done.env)[0].id, ok: true, pages: 2 });
  const r = await again(done, made.json.site.id);
  assert.deepEqual([r.status, r.json.code, done.hub.jobs.length], [409, 'copied', 1]);
});

// ─── What the dashboard is told ───────────────────────────────────────────────

test('what the dashboard is told: brings on /cloud/me and /healthz, bring on a site that was brought in, and the report for its owner alone', { skip: d1Skip }, async () => {
  const w = world();
  assert.equal((await ask(w, 'GET', '/healthz', null, null)).json.brings, true, 'known before anybody is signed in');
  const off = world({ env: { CONVERT_SECRET: '' } });
  assert.deepEqual([(await ask(off, 'GET', '/healthz', null, null)).json.brings, (await ask(off, 'GET', '/cloud/me')).json.brings], [false, false]);
  let me = await ask(w, 'GET', '/cloud/me');
  assert.deepEqual([me.json.brings, me.json.sites], [true, []]);

  const { json } = await bring(w);
  const id = json.site.id, [copy] = copies(w.env);
  const copying = { state: 'copying', address: 'https://www.oakbakery.com', asked_at: copy.asked_at, done_at: null, pages: null, rendered: false, error: null, again: false };
  assert.deepEqual((await ask(w, 'GET', '/cloud/me')).json.sites[0].bring, copying);
  assert.deepEqual((await ask(w, 'GET', `/cloud/sites/bring?site=${id}`)).json, { ok: true, bring: { ...copying, report: '', tries: 1 } });

  await answer(w, { job: copy.id, ok: true, pages: 25, rendered: true, report: REPORT });
  const done = { ...copying, state: 'done', done_at: copies(w.env)[0].done_at, pages: 25, rendered: true };
  me = await ask(w, 'GET', '/cloud/me');
  assert.deepEqual(me.json.sites[0].bring, done, 'no report in the list of sites');
  const one = await ask(w, 'GET', `/cloud/sites/bring?site=${id}`);
  assert.deepEqual([one.status, one.json], [200, { ok: true, bring: { ...done, report: SHOWN_REPORT, tries: 1 } }]);

  // nobody else is told
  person(w.env, 'omar', OMAR, 'acct-o');
  const other = await ask(w, 'GET', `/cloud/sites/bring?site=${id}`, null, 'omar');
  assert.deepEqual([other.status, other.json], [404, { error: bringSentence('no_such_site'), code: 'no_such_site' }]);
  assert.equal((await ask(w, 'GET', `/cloud/sites/bring?site=${id}`, null, null)).status, 401);
  // a site that was not brought in says nothing about it
  addSite(w.env);
  me = await ask(w, 'GET', '/cloud/me', null, 'tok');
  assert.deepEqual([me.json.brings, me.json.sites.length, 'bring' in me.json.sites[0]], [true, 1, false]);
});

// ─── The five-minute job ──────────────────────────────────────────────────────

test('the five-minute job gives up on a copy that has said nothing for 30 minutes, tells its owner and the operator once, takes ten at a time, and never throws', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  const { json } = await bring(w);
  const [copy] = copies(w.env);
  const at = (minutes) => copy.asked_at + minutes * 60000;
  await withFetch(w.hub.handler, async (calls) => {
    assert.deepEqual(await sweepBrings(w.env), { failed: 0 });
    assert.deepEqual(await sweepBrings(w.env, { now: at(29) }), { failed: 0 });
    assert.deepEqual([copies(w.env)[0].state, w.sent.length, w.notes.length], ['copying', 0, 1]);
    assert.deepEqual(await sweepBrings(w.env, { now: at(31) }), { failed: 1 });
    assert.deepEqual([copies(w.env)[0].state, copies(w.env)[0].reason, copies(w.env)[0].done_at], ['failed', 'no_answer', at(31)]);
    assert.equal(w.sent.length, 1);
    const expected = copyFailedMail({ address: 'https://www.oakbakery.com', ...copyTrouble('no_answer'), again: true, dashboard: 'https://app.example' });
    assert.deepEqual({ to: w.sent[0].to, subject: w.sent[0].subject, text: w.sent[0].text }, { to: 'rosa@example.com', subject: 'The copy of www.oakbakery.com did not work', text: expected.text });
    assert.ok(w.sent[0].text.includes('The copy did not finish in 30 minutes.'));
    assert.equal(w.notes.length, 2, 'the operator is told');
    assert.deepEqual(await sweepBrings(w.env, { now: at(40) }), { failed: 0 });
    assert.deepEqual([w.sent.length, w.notes.length], [1, 2], 'once');
    assert.equal(calls.every(c => c.method === 'GET' || /access_tokens$/.test(c.url)), true, 'GitHub is only asked how the jobs stand');
  });
  // the job answers after all: too late, and Try again is there
  assert.deepEqual((await answer(w, { job: copy.id, ok: true, pages: 25 })).json, { ok: true, already: true });
  assert.equal((await ask(w, 'GET', '/cloud/me')).json.sites[0].bring.again, true);
  assert.equal((await again(w, json.site.id)).status, 200);

  // ten at most in one run
  const many = world();
  for (let i = 0; i < 12; i++) {
    many.env.kiln_cloud.exec("INSERT INTO conversions (id, site_id, account_id, address, branch, state, tries, asked_at, created_at, updated_at) VALUES (?, ?, 'acct-g', 'https://old.example.org', 'main', 'copying', 1, ?, 1, 1)",
      String(i).padStart(32, '0'), `gone-${i}`, 1000 + i);
  }
  assert.deepEqual(await sweepBrings(many.env), { failed: 10 });
  assert.deepEqual(await sweepBrings(many.env), { failed: 2 });
  assert.equal(copies(many.env).every(c => c.state === 'failed' && c.reason === 'no_answer'), true);

  // never throws
  assert.deepEqual(await sweepCopies(undefined), { failed: 0 });
  assert.deepEqual(await sweepCopies({ CONVERT_SECRET: 's' }), { failed: 0 });
  assert.deepEqual(await sweepCopies({ CONVERT_SECRET: 's', kiln_cloud: { prepare() { throw new Error('the database is away'); } } }), { failed: 0 });
  assert.deepEqual(await sweepCopies(world({ env: { d1: { upTo: 8 } } }).env), { failed: 0 });
  assert.deepEqual(await sweepCopies(many.env, { note: async () => { throw new Error('no mail today'); } }), { failed: 0 });
});

test('the five-minute job gives up at once on a copy whose job GitHub ended without running it, and says why', { skip: d1Skip }, async () => {
  const w = world({ mail: true });
  await bring(w);
  const [copy] = copies(w.env);
  const at = (minutes) => copy.asked_at + minutes * 60000, iso = (minutes) => new Date(at(minutes)).toISOString();
  const run = (over) => ({ id: 7, display_title: `copy ${copy.id}`, status: 'completed', conclusion: 'failure', created_at: iso(0), run_started_at: iso(0), updated_at: iso(0.04), ...over });
  await withFetch(w.hub.handler, async (calls) => {
    w.hub.runs = [run({ status: 'in_progress', conclusion: null })];
    assert.deepEqual(await sweepBrings(w.env, { now: at(5) }), { failed: 0 }, 'still at work');
    w.hub.runs = [run()];
    assert.deepEqual(await sweepBrings(w.env, { now: at(2) }), { failed: 0 }, 'too young to be asked after');
    assert.deepEqual(await sweepBrings(w.env, { now: at(5) }), { failed: 1 });
    assert.deepEqual([copies(w.env)[0].state, copies(w.env)[0].reason], ['failed', 'no_job']);
    assert.deepEqual([w.sent.length, w.sent[0].subject], [1, 'The copy of www.oakbakery.com did not work']);
    assert.ok(w.sent[0].text.includes('Kiln could not start copying the site just now.'));
    const note = w.notes.at(-1);
    assert.match(note, /Subject: GitHub did not run the job that copies https:\/\/www\.oakbakery\.com/);
    assert.match(note.replace(/=\r?\n/g, ''), /organizations\/kiln-sites\/settings\/billing/);
    assert.equal(calls.some(c => c.method === 'POST' && !/access_tokens$/.test(c.url)), false, 'nothing is started');
    assert.deepEqual([(await sweepBrings(w.env, { now: at(9) })).failed, w.sent.length], [0, 1], 'told once');
  });
  // the owner can try again, and the count of the month was kept
  assert.equal((await ask(w, 'GET', '/cloud/me')).json.sites[0].bring.again, true);
  assert.equal([...w.env.KILN.map.keys()].filter(k => k.startsWith('copymins:')).length, 1);
});

// ─── The two mails ────────────────────────────────────────────────────────────

test('the mail for a copy that worked: how many pages, that the site is up and where or which button puts it up, what did not come across, how the editor opens, and the free days as the welcome mail says them', (t) => {
  // The mail words the free days by today's date, and the day in this example is fixed. So today is fixed here too, a week before it.
  const today = Date.now;
  Date.now = () => Date.UTC(2026, 10, 13, 12);
  t.after(() => { Date.now = today; });
  const endsAt = Date.UTC(2026, 10, 20, 12);
  const mail = siteCopiedMail({ name: 'Oak Bakery', address: 'https://oak-bakery-1a2b3c4d.kiln-sites.workers.dev/', up: true, from: 'https://www.oakbakery.com/', pages: 25, endsAt, dashboard: 'https://app.example' });
  const welcome = siteStartedMail({ name: 'Oak Bakery', address: 'https://x.example', endsAt, dashboard: 'https://app.example' }).text.split('\n\n');
  const free = welcome.filter(p => p.startsWith('The site is free until') || p.startsWith('If you do not subscribe by'));
  assert.equal(free.length, 2);
  assert.equal(mail.subject, 'Your site is copied');
  assert.deepEqual(mail.text.split('\n\n'), [
    'Hello,',
    'We copied 25 pages from www.oakbakery.com into a new site called Oak Bakery. Your old site was only read, and nothing on it was changed.',
    'The copy is up at its temporary address, https://oak-bakery-1a2b3c4d.kiln-sites.workers.dev. Open that address to see your site.',
    "Then try one change: open your Kiln account page and press Edit site on the site's row. There is no password. Click any outlined words or picture, change them, and press Publish.",
    'https://app.example',
    ...free,
    'The rest, when you need it:',
    "We keep the copy's files for you, so there is nothing to install and nothing to store.",
    "Some things did not come across: shops and carts, forms that posted to the old site, logins and members' areas. The report on the site's row on your Kiln account page lists what to check.",
    'Kiln\nYou are getting this because a copy of www.oakbakery.com was asked for on Kiln Cloud with this email address. Reply to this email to reach a person.\n' + POSTAL + '\n',
  ]);
  assert.match(siteCopiedMail({ name: 'Oak Bakery', address: 'https://a.example', from: 'https://b.example.org', pages: 1, endsAt, dashboard: 'https://app.example' }).text, /We copied 1 page from b\.example\.org /);
  assert.equal(/GitHub|repositor|—|–|undefined/.test(mail.text + mail.html), false);
  assert.ok(mail.html.includes('<a href="https://app.example"'));
  // the site could not be put up: the same mail, except for the one paragraph that says which button does it
  const notUp = siteCopiedMail({ name: 'Oak Bakery', address: 'https://oak-bakery-1a2b3c4d.kiln-sites.workers.dev/', from: 'https://www.oakbakery.com/', pages: 25, endsAt, dashboard: 'https://app.example' });
  const [was, is] = [mail.text.split('\n\n'), notUp.text.split('\n\n')];
  assert.equal(notUp.subject, 'Your site is copied');
  assert.equal(is[2], "The copy is not up yet. Open your Kiln account page and press Put it on Kiln's hosting on the site's row. The site is then up at its temporary address, https://oak-bakery-1a2b3c4d.kiln-sites.workers.dev, about a minute later.");
  assert.deepEqual(is.filter((_, i) => i !== 2), was.filter((_, i) => i !== 2));
  assert.equal(/GitHub|repositor|—|–|undefined/.test(notUp.text + notUp.html), false);
});

test('the mail for a copy that did not work: the reason, what to try, that nothing was charged, and where Try again is', () => {
  const mail = copyFailedMail({ address: 'https://www.oakbakery.com', ...copyTrouble('unreachable'), again: true, dashboard: 'https://app.example' });
  assert.equal(mail.subject, 'The copy of www.oakbakery.com did not work');
  assert.deepEqual(mail.text.split('\n\n'), [
    'Hello,',
    'We tried to copy www.oakbakery.com, and it did not work. The site at that address did not answer, or it refused to be read.',
    'Check that the address is right and that the site opens in a browser, then press Try again.',
    "The Try again button is on the site's row on your Kiln account page. Nothing was charged for this, and your old site was not changed.",
    'Your Kiln account page:',
    'https://app.example',
    'Kiln\nYou are getting this because a copy of www.oakbakery.com was asked for on Kiln Cloud with this email address. Reply to this email to reach a person.\n' + POSTAL + '\n',
  ]);
  const last = copyFailedMail({ address: 'https://www.oakbakery.com/shop', ...copyTrouble('blank', { again: false }), again: false, dashboard: 'https://app.example' });
  assert.equal(last.subject, 'The copy of www.oakbakery.com/shop did not work');
  assert.deepEqual(last.text.split('\n\n').slice(1, 4), [
    'We tried to copy www.oakbakery.com/shop, and it did not work. The pages came out blank, even when Kiln opened them in a browser.',
    'Kiln has tried 3 times. Write to hello@kilncms.com and we will look at it with you.',
    'Nothing was charged for this, and your old site was not changed.',
  ]);
  for (const m of [mail, last]) assert.equal(/GitHub|repositor|—|–|undefined/.test(m.text + m.html), false);
});

test('the report a customer reads leaves out what only a person at a terminal could do', () => {
  const report = [
    '# What was copied from https://oakbakery.example',
    '',
    '- Pages copied: 12. 30 more addresses were found and not tried, because the run was set to stop after 200 pages (--max-pages). To copy them too, run again with a bigger --max-pages.',
    '- Marked so you can edit them: 240 pieces of text, 31 pictures, 4 lists of blocks, 12 menus',
    '',
    '## What to check',
    '',
    '- Phone menu: the button does not open the menu on a phone. Run again with --menu-shim to add a small script that opens it.',
    'To copy the pages as they look once they are drawn, run the rescue again with `--render`, from the same folder you ran it in:',
    '',
    '```',
    'npx github:kilncms/kiln#release rescue https://oakbakery.example --render --out=site',
    '```',
    '',
    '- Forms that posted into the old site: 1, on /contact. It no longer sends anything.',
    '',
    '## Next steps',
    '',
    '1. Create a GitHub repo and push (`gh repo create my-site --private --source . --push`).',
  ].join('\n');
  const said = cutReport(report);
  assert.equal(said, [
    '# What was copied from https://oakbakery.example',
    '',
    '- Pages copied: 12. 30 more addresses were found and not tried, because the run was set to stop after 200 pages.',
    '- Marked so you can edit them: 240 pieces of text, 31 pictures, 4 lists of blocks, 12 menus',
    '',
    '## What to check',
    '',
    '- Phone menu: the button does not open the menu on a phone.',
    '',
    '- Forms that posted into the old site: 1, on /contact. It no longer sends anything.',
  ].join('\n'));
  assert.equal(/--|npx|```|Next steps/.test(said), false);
  // a report with nothing of the kind is as it was
  assert.equal(withoutCommands('- Pages copied: 3.\n- Scripts taken out: 2.'), '- Pages copied: 3.\n- Scripts taken out: 2.');
});

test('whatever the copying tool writes, no sentence for a person at a terminal reaches an owner, and that person still gets the command', () => {
  const again = { url: 'https://oakbakery.example', args: { out: 'site', 'menu-shim': true }, totalBytes: 9e6, maxAssetBytes: 2e7, maxTotalBytes: 25e7, capped: true };
  const cmds = { shim: againCommand(again.url, {}, ['menu-shim']), render: againCommand(again.url, {}, ['render', 'menu-shim']) };
  const lost = { forms: [{ label: 'Contact us', fields: 3, action: '' }], controls: [], styles: 0, invisible: [], shadow: 0, canvases: 0, blobs: 0 };
  const whole = [
    ...folderLines({ origin: 'https://host.example', folder: '/shop', outside: ['/'] }), leftOutLine(['/wp-login.php'], ['/feed/']),
    elsewhereOf([{ movedTo: 'https://new.example' }], 1).sentence,
    ...blankLines({ ids: ['/'], read: 1, drawn: true, command: renderCommand(again.url), rendered: false }),
    ...notCopiedLines([{ url: 'https://a.example/a.mp4', reason: 'a kind of file that is not copied' }, { url: 'https://a.example/b.jpg', reason: 'the limit', bytes: 5, capped: true }], again),
    ...fontServiceLines([{ url: 'https://fonts.example/a.css', name: 'Fonts', why: 'unread' }]),
    ...staticLostLines([{ href: '/contact/', html: '<form action="/send"><input name="a"></form>' }], again.url, { menuLine: plainMenuLine([{ href: '/', found: true, known: false, label: 'Toggle menu' }], true, cmds) }),
    plainMenuLine([{ href: '/', found: true, known: true, label: 'Menu' }], false, cmds),
    ...lostLines([{ href: '/', rendered: { lost, menu: { found: true, label: 'Menu', shimmed: false, tried: true }, changed: null } }]),
    ...checkLines({ error: NO_PLAYWRIGHT }), ...checkLines({ error: NO_BROWSER }),
  ].join('\n');
  assert.match(whole, /npx github:kilncms\/kiln#release rescue .*--menu-shim/, 'the command is there for who can use it');
  assert.match(whole, /point the old form at a form service/);
  const owner = cutReport(whole);
  assert.equal(/--[a-z]|npx|npm|git |`|playwright|the rescue|\brescue\b|terminal|this machine|this computer|copy you run yourself/i.test(owner), false, owner);
  // what an owner has to know is still there, whole
  for (const says of ['With Kiln Cloud you can make an old form work where it stands: open its page in the editor, press the form, then press "Make it work".', 'so they were not opened. Take the links to them out of the pages.', '1 could not be downloaded, or is a kind of file that is not copied', 'It still works.']) assert.ok(owner.includes(says), says);
  assert.ok(!/(^|\n)\s*[-*]\s*(\n|$)/.test(owner), 'no empty line of a list is left');
});

test('the report an owner reads names no file, tag or address of ours: a page is called what an owner calls it, and what they have to know stays', () => {
  const tool = readFileSync(new URL('../cli/rescue.mjs', import.meta.url), 'utf8');
  for (const says of ['leftover tag', '(og:image, twitter:image)', 'Parts made visible: ']) assert.ok(tool.includes(says), `the copying tool no longer says "${says}": change inOwnersWords in worker/bring.js with it`);
  const whole = [
    "- The site's own list of its pages (/sitemap.xml) names 3 pages.",
    "- The site's own list of its pages (/shop/wp-sitemap.xml) names 19 pages. The list is split into 6 files, and all of them were read.",
    "- Scripts taken out: 7 (and 10 leftover tags of the tool that built the site). Of these, 2 were the old site's own, 5 were written into the pages themselves.",
    '- Parts made visible: 51, on /. The old site kept these parts hidden until one of its scripts showed them.',
    '- Parts made visible: 9, on /, /rooms/ and /about/.',
    "- The picture for link previews (og:image, twitter:image) is written with this site's full address, https://oakbakery.example/assets/rescued/…, because the services that draw previews need a full address. If the copy goes live at a different address, change it on each page.",
    '  - "bookForm" (7 fields) on /',
  ].join('\n');
  const owner = cutReport(whole);
  assert.equal(/sitemap|\.xml|og:|twitter:|leftover tag|on \/(?![a-z])|assets\/|\.js\b|\.css\b/.test(owner), false, owner);
  assert.match(owner, /^- The site's own list of its pages names 3 pages\.$/m);
  assert.match(owner, /^- Scripts taken out: 7\. Of these/m);
  assert.match(owner, /Parts made visible: 51, on the home page\. The old site/);
  assert.match(owner, /on the home page, \/rooms\/ and \/about\/\./);
  assert.match(owner, /"bookForm" \(7 fields\) on the home page$/m);
  assert.match(owner, /^- The picture that shows when somebody shares a link to your site is in the copy\. It shows in shared links once this copy is live at https:\/\/oakbakery\.example\.$/m);
  // an address, a date and a fraction are not the home page
  assert.equal(inOwnersWords('See https://a.example/ and 1/2 and/or 3 / 4.'), 'See https://a.example/ and 1/2 and/or 3 / 4.');
});

// ─── The answer route reads no more than it takes (security review 0.6.7, L1) ─

test('an answer sent in pieces with no length is given up on at 300,000 bytes, before the rest is read', { skip: d1Skip }, async () => {
  const w = world();
  const piece = new Uint8Array(50000).fill(0x61);
  let sent = 0, stopped = false;
  const body = new ReadableStream({
    pull(c) { if (sent >= 200) { c.close(); return; } sent++; c.enqueue(piece); },   // 10,000,000 bytes if all of it were read
    cancel() { stopped = true; },
  }, { highWaterMark: 0 });
  const req = new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'X-Kiln-Signature': 'sha256=00' }, body, duplex: 'half' });
  assert.equal(req.headers.get('Content-Length'), null, 'nothing says how long it is');
  const res = await worker.fetch(req, w.env);
  assert.deepEqual([res.status, await res.json()], [413, { error: 'too large' }]);
  assert.equal(stopped, true, 'the rest was not waited for');
  assert.ok(sent <= 8, `read ${sent} pieces of 50,000 bytes, and 7 are already too many`);
});

test('an answer of the right size is read the same whether or not it says its length, and its signature still holds over words that are not plain ASCII', { skip: d1Skip }, async () => {
  const w = world();
  const raw = JSON.stringify({ job: 'f'.repeat(32), state: 'done', report: 'Café Zoë: señal ✓' });
  const sig = await signAnswer(SECRET, raw);
  const bytes = new TextEncoder().encode(raw);
  const inPieces = () => new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 31)); c.enqueue(bytes.slice(31)); c.close(); } });
  for (const body of [raw, inPieces()]) {
    const res = await worker.fetch(new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'X-Kiln-Signature': sig }, body, duplex: 'half' }), w.env);
    assert.deepEqual([res.status, await res.json()], [200, { ok: true, already: true }], 'signed right, and a job nobody knows changes nothing');
  }
  // a wrong signature is still refused
  const bad = await worker.fetch(new Request('https://worker.example/cloud/convert/done', { method: 'POST', headers: { 'X-Kiln-Signature': sig }, body: raw + ' ' }), w.env);
  assert.equal(bad.status, 401);
});

test('bring my site in, fair use: the same old site is copied three times in 30 days between the accounts that pay for nothing, the next one is told why, and an account that pays for a site is not held back', { skip: d1Skip }, async () => {
  const w = world();
  for (const n of [2, 3, 4, 5, 6]) person(w.env, `p${n}`, { sub: `g-900${n}`, email: `p${n}@example.com`, name: `Person ${n}` }, `acct-p${n}`);
  // three accounts, the address typed three ways
  const typed = [['rosa', 'https://www.oakbakery.com/'], ['p2', 'http://oakbakery.com/about'], ['p3', 'www.oakbakery.com']];
  for (const [token, address] of typed) { const r = await bring(w, { address, mine: true }, token); assert.equal(r.status, 200, JSON.stringify(r.json)); }
  assert.equal(JSON.parse(w.env.KILN.map.get('copied:oakbakery.com')).length, 3, 'one key for the address, without www.');
  // a fourth account is told why, before anything is made or asked
  const fourth = await bring(w, { address: 'oakbakery.com', mine: true }, 'p4');
  assert.deepEqual([fourth.status, fourth.json], [429, { error: 'This site has been copied to Kiln several times in the last 30 days. If it is yours, write to hello@kilncms.com and we will set it up with you.', code: 'copied_often' }]);
  assert.deepEqual([w.hub.made.length, w.hub.jobs.length, sites(w.env).length, fourth.calls.length], [3, 3, 3, 0]);
  // an account that pays for a site is not held back, and its copy is not counted
  w.env.kiln_cloud.exec("INSERT INTO sites (id, account_id, repo, origin, plan, status, stripe_subscription_id, created_at, kept, name) VALUES ('paid-5', 'acct-p5', 'kiln-sites/paid-5', 'https://paid5.example', 'managed', 'active', 'sub-5', 1, 1, 'Paid')");
  const paid = await bring(w, { address: 'oakbakery.com', mine: true }, 'p5');
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  assert.equal(JSON.parse(w.env.KILN.map.get('copied:oakbakery.com')).length, 3);
  // another site is nobody's business here
  const other = await bring(w, { address: 'elmbakery.com', mine: true }, 'p4');
  assert.equal(other.status, 200, JSON.stringify(other.json));
  // and copies older than 30 days are not counted
  w.env.KILN.map.set('copied:oakbakery.com', JSON.stringify([1, 2, 3].map(() => Date.now() - 31 * 86400 * 1000)));
  const next = await bring(w, { address: 'oakbakery.com', mine: true }, 'p6');
  assert.equal(next.status, 200, JSON.stringify(next.json));
  assert.equal(JSON.parse(w.env.KILN.map.get('copied:oakbakery.com')).length, 1);
});

// ─── How far a copy is ────────────────────────────────────────────────────────

/** What the copying job says while it is at it. `raw` sends other bytes. */
const tell = async (w, told, raw = JSON.stringify(told)) => {
  const res = await worker.fetch(new Request('https://worker.example/cloud/convert/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw }), w.env);
  return { status: res.status, json: await res.json().catch(() => null) };
};
const toldKeys = (w) => [...w.env.KILN.map.keys()].filter(k => k.startsWith('bringat:'));

test('how far a copy is: the job says it with a word of its own, the dashboard is told while the copy is being made, and only the word\'s scrambled copy is kept', { skip: d1Skip }, async () => {
  const w = world();
  const { json } = await bring(w);
  assert.equal('at' in json.site.bring, false, 'nothing was said yet');
  const { say, job } = w.hub.jobs[0].inputs;
  assert.equal([...w.env.KILN.map].some(([k, v]) => k.includes(say) || String(v).includes(say)), false, 'the word itself is written nowhere');
  const [key] = [...w.env.KILN.map.keys()].filter(k => k.startsWith('bringsay:'));
  assert.equal(w.env.KILN.map.get(key), job);
  assert.equal(Math.round((w.env.KILN.expires.get(key) - Date.now() / 1000) / 60), 45);

  assert.deepEqual(await tell(w, { say, doing: 'reading', done: 12, of: 40 }), { status: 200, json: { ok: true } });
  assert.deepEqual((await ask(w, 'GET', '/cloud/me')).json.sites[0].bring.at, { doing: 'reading', done: 12, of: 40 });
  assert.equal(Math.round((w.env.KILN.expires.get(`bringat:${job}`) - Date.now() / 1000) / 60), 45);
  await tell(w, { say, doing: 'putting', done: 0, of: 0 });
  const one = await ask(w, 'GET', `/cloud/sites/bring?site=${json.site.id}`);
  assert.deepEqual(one.json.bring.at, { doing: 'putting', done: 0, of: 0 });

  // Once the copy is done the word is good for nothing, and what was said last is not shown.
  assert.equal((await answer(w, { job, ok: true, pages: 40, rendered: false, reason: null, report: REPORT })).status, 200);
  const late = await tell(w, { say, doing: 'comparing', done: 1, of: 2 });
  assert.deepEqual(late, { status: 404, json: { error: 'not found' } });
  assert.equal(JSON.parse(w.env.KILN.map.get(`bringat:${job}`)).doing, 'putting', 'nothing was written after the end');
  assert.equal('at' in (await ask(w, 'GET', '/cloud/me')).json.sites[0].bring, false);
});

test('how far a copy is: a wrong word is answered like an old one, and anything but the four things in their bounds is refused and written nowhere', { skip: d1Skip }, async () => {
  const w = world();
  await bring(w);
  const { say, job } = w.hub.jobs[0].inputs, good = { say, doing: 'reading', done: 1, of: 2 };
  for (const wrong of ['0'.repeat(64), job, '', say.toUpperCase(), 7, null, [say]]) assert.deepEqual(await tell(w, { ...good, say: wrong }), { status: 404, json: { error: 'not found' } }, String(wrong));
  for (const bad of [{ ...good, doing: 'sleeping' }, { ...good, done: -1 }, { ...good, done: 1.5 }, { ...good, done: '1' }, { ...good, of: 5001 }, { ...good, words: 'hello' }, { say, doing: 'reading', done: 1 }, [good], 'reading', null]) {
    assert.equal((await tell(w, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await tell(w, null, 'not json')).status, 400);
  assert.equal((await tell(w, null, JSON.stringify({ ...good, say: 'a'.repeat(600) }))).status, 413);
  assert.deepEqual(toldKeys(w), []);
  assert.equal((await tell(w, { ...good, done: 5000, of: 5000 })).status, 200, 'the biggest numbers are taken');
  // a word whose copy nobody knows any more
  w.env.kiln_cloud.exec('DELETE FROM conversions');
  assert.equal((await tell(w, good)).status, 404);
});

test('how far a copy is: the route is counted for the address like the job\'s answer, and a store that fails is said as a fault of the moment', { skip: d1Skip }, async () => {
  const w = world();
  await bring(w);
  const { say } = w.hub.jobs[0].inputs, good = { say, doing: 'files', done: 1, of: 2 };
  w.env.RL = { limit: async () => ({ success: false }) };
  assert.equal((await tell(w, good)).status, 429);
  delete w.env.RL;
  assert.equal((await copyTold({ ...w.env, KILN: { get: async () => { throw new Error('down'); } } }, { text: JSON.stringify(good) })).status, 503);
});

test('a job\'s file from before the word: GitHub refuses the input it does not know, and the job is started once more without it', { skip: d1Skip }, async () => {
  const w = world();
  w.hub.old = true;
  const { status, json } = await bring(w);
  assert.deepEqual([status, json.site.bring.state, w.hub.unknown, w.hub.jobs.length], [200, 'copying', 1, 1]);
  assert.deepEqual(Object.keys(w.hub.jobs[0].inputs), ['job', 'address', 'repo', 'back', 'pages']);
});

test('a word that cannot be kept does not stop the copy: the job is started without one', { skip: d1Skip }, async () => {
  const w = world();
  const put = w.env.KILN.put;
  w.env.KILN.put = async (key, ...rest) => { if (key.startsWith('bringsay:')) throw new Error('down'); return put(key, ...rest); };
  assert.equal((await bring(w)).status, 200);
  assert.equal('say' in w.hub.jobs[0].inputs, false);
});

// ─── The old pages and the new ones side by side ──────────────────────────────

const JPEG = (n = 40, fill = 7) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, fill)]);
/** A picture as the job sends it, signed as its script does: not the service's own code. */
const picture = async (w, { job, n = '0', side = 'old', page = '/menu/' }, bytes = JPEG(), { secret = SECRET, signature } = {}) => {
  const sig = signature === undefined ? `sha256=${createHmac('sha256', secret).update(`${job}\n${n}\n${side}\n${page}\n`).update(bytes).digest('hex')}` : signature;
  const res = await worker.fetch(new Request(`https://worker.example/cloud/convert/picture?${new URLSearchParams({ job, n, side, page })}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', ...(sig ? { 'X-Kiln-Signature': sig } : {}) }, body: bytes }), w.env);
  return res.status;
};
const seePicture = (w, site, n, side, token = 'rosa') => worker.fetch(new Request(`https://worker.example/cloud/sites/bring/picture?${new URLSearchParams({ site, n, side })}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), w.env);
const pictureKeys = (w) => [...w.env.KILN.map.keys()].filter(k => k.startsWith('bringpic:'));
/** A copy that is done, with its site's id and its job's. */
const copiedSite = async (w) => {
  const { json } = await bring(w), { job } = w.hub.jobs[0].inputs;
  assert.equal((await answer(w, { job, ok: true, pages: 4, rendered: false, reason: null, report: REPORT })).status, 200);
  return { id: json.site.id, job };
};

test('side by side: the pictures the job sends are kept for 30 days, listed with the report in their order, and shown to the site\'s own account alone', { skip: d1Skip }, async () => {
  const w = world(), { id, job } = await copiedSite(w);
  assert.equal('pictures' in (await ask(w, 'GET', `/cloud/sites/bring?site=${id}`)).json.bring, false, 'none came yet');
  assert.equal(await picture(w, { job, n: '1', side: 'new', page: '/' }, JPEG(50, 3)), 200);
  assert.equal(await picture(w, { job, n: '0', side: 'old' }, JPEG(60, 200)), 200);
  assert.equal(await picture(w, { job, n: '0', side: 'new' }, JPEG(60, 9)), 200);
  assert.equal(Math.round((w.env.KILN.expires.get(`bringpic:${job}:0:old`) - Date.now() / 1000) / 86400), 30);
  assert.deepEqual((await ask(w, 'GET', `/cloud/sites/bring?site=${id}`)).json.bring.pictures, [{ n: 0, page: '/menu/', old: true, new: true }, { n: 1, page: '/', old: false, new: true }]);
  assert.equal('pictures' in (await ask(w, 'GET', '/cloud/me')).json.sites[0].bring, false, 'the list of sites stays small');

  const res = await seePicture(w, id, '0', 'old');
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), JPEG(60, 200), 'the very bytes');
  assert.deepEqual(['Content-Type', 'X-Content-Type-Options', 'Cache-Control', 'Content-Security-Policy'].map(h => res.headers.get(h)), ['image/jpeg', 'nosniff', 'private', "default-src 'none'"]);

  person(w.env, 'omar', OMAR, 'acct-o');
  assert.equal((await seePicture(w, id, '0', 'old', 'omar')).status, 404, 'another account');
  assert.equal((await seePicture(w, id, '0', 'old', '')).status, 401, 'nobody signed in');
  for (const [n, side] of [['1', 'old'], ['7', 'old'], ['0', 'both'], ['', ''], ['0:new', 'old']]) assert.equal((await seePicture(w, id, n, side)).status, 404, `${n} ${side}`);
  plain(bringSentence('no_picture'));
});

test('side by side: the pictures are there as soon as they came, though the list of the keys is a minute behind; a copy from before has them by its keys; none is promised once they are gone', { skip: d1Skip }, async () => {
  const w = world(), { id, job } = await copiedSite(w), shown = async () => (await ask(w, 'GET', `/cloud/sites/bring?site=${id}`)).json.bring.pictures;
  const list = w.env.KILN.list; w.env.KILN.list = async () => ({ keys: [], list_complete: true });
  for (const side of ['old', 'new']) assert.equal(await picture(w, { job, side }), 200);
  assert.equal(await picture(w, { job, side: 'new' }), 200, 'sent a second time');
  const both = [{ n: 0, page: '/menu/', old: true, new: true }];
  assert.deepEqual(await shown(), both);
  w.env.KILN.list = list;
  w.env.kiln_cloud.exec('UPDATE conversions SET pictures = NULL');
  assert.deepEqual(await shown(), both, 'by its keys');
  w.env.kiln_cloud.exec(`UPDATE conversions SET pictures = '{"0:old":"/menu/"}', done_at = done_at - ${31 * 86400e3}`);
  assert.equal(await shown(), undefined, 'the pictures are kept for 30 days');
  w.env.kiln_cloud.exec("UPDATE conversions SET pictures = 'not json'");
  assert.equal(await shown(), undefined);
});

test('side by side: a picture with a wrong signature, one that is too big, one that is no JPEG and one for a copy that is not there are refused and kept nowhere', { skip: d1Skip }, async () => {
  const w = world(), { job } = await copiedSite(w);
  assert.equal(await picture(w, { job }, JPEG(), { secret: 'another' }), 401);
  assert.equal(await picture(w, { job }, JPEG(), { signature: '' }), 401);
  // the signature is of this picture in this place: it is good for no other
  const sig = `sha256=${createHmac('sha256', SECRET).update(`${job}\n0\nold\n/menu/\n`).update(JPEG()).digest('hex')}`;
  assert.equal(await picture(w, { job, side: 'new' }, JPEG(), { signature: sig }), 401);
  assert.equal(await picture(w, { job, page: '/about/' }, JPEG(), { signature: sig }), 401);
  assert.equal(await picture(w, { job }, JPEG(41), { signature: sig }), 401);
  assert.equal(await picture(w, { job }, JPEG(150000)), 413);
  for (const bytes of [Buffer.from('<svg onload="alert(1)">'), Buffer.from([0xff, 0xd8]), Buffer.alloc(0)]) assert.equal(await picture(w, { job }, bytes), 415);
  for (const odd of [{ n: '7' }, { n: '-1' }, { n: '01' }, { side: 'both' }, { page: '//elsewhere.example/' }, { page: '/\\elsewhere.example' }, { page: 'https://elsewhere.example/' }, { page: '/a b' }, { page: '' }, { page: `/${'a'.repeat(200)}` }]) {
    assert.equal(await picture(w, { job, ...odd }), 400, JSON.stringify(odd));
  }
  assert.equal(await picture(w, { job: 'f'.repeat(32) }), 404);
  assert.deepEqual(pictureKeys(w), []);
  w.env.kiln_cloud.exec("UPDATE conversions SET state = 'failed'");
  assert.equal(await picture(w, { job }), 404, 'a copy that did not work');
});

test('side by side: the pictures go when the site is removed, and none is taken after that', { skip: d1Skip }, async () => {
  const w = world(), { id, job } = await copiedSite(w);
  for (const side of ['old', 'new']) assert.equal(await picture(w, { job, side }), 200);
  w.env.KILN.map.set('bringpic:somebody-else:0:old', 'x');
  assert.equal((await ask(w, 'POST', '/cloud/sites/remove', { id })).json.ok, true);
  assert.deepEqual(pictureKeys(w), ['bringpic:somebody-else:0:old']);
  assert.equal(await picture(w, { job }), 404);
});
