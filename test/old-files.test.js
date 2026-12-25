/**
 * Before a domain moves to Kiln: the files the pages still use from the old
 * site at that very address (worker/old-files.js), and what the dashboard is
 * told of them (GET and POST /cloud/sites/domain).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare, fakeLookups } from './cloudflare-fake.js';
import { filesNamedAt, filesAtOldAddress, oldFilesSentence, pageAddress, LIMITS } from '../worker/old-files.js';

const N = 'oakbakery.test';
const HOME = `<!doctype html><a href="https://${N}/files/Dinner%20Menu.pdf#page=2">Menu</a><a href="/about/">About</a><a href="https://${N}/about">Old page</a>
  <meta property="og:image" content="https://${N}/assets/rescued/1-a.jpg"><a href="https://shop.${N}/x.pdf">Shop</a><a href="https://notoakbakery.test/y.pdf">No</a>`;
const ABOUT = `<!doctype html><a href="http://www.${N}/files/Dinner%20Menu.pdf">Menu</a><img srcset="https://${N}/a.jpg 1x, https://${N}/b.jpg 2x">`;
const FILES = { 'index.html': HOME, 'about/index.html': ABOUT, 'assets/rescued/1-a.jpg': 'x', 'kiln.html': `<a href="https://${N}/no.pdf">` };

test('old files: a page\'s files at the domain, and nobody else\'s', () => {
  assert.deepEqual(filesNamedAt(HOME, N), ['/files/Dinner%20Menu.pdf', '/assets/rescued/1-a.jpg']);
  assert.deepEqual(filesNamedAt(ABOUT, `www.${N}`), ['/files/Dinner%20Menu.pdf', '/a.jpg', '/b.jpg']);
  assert.deepEqual(filesNamedAt(HOME, ''), []);
  assert.deepEqual([pageAddress('index.html'), pageAddress('menu/index.html'), pageAddress('a.html')], ['/', '/menu/', '/a.html']);
});

test('old files: counted once each, with the page that uses them; a file the site has itself does not count', async () => {
  const gh = fakeGitHub({ repo: 'ada/club', files: FILES });
  await withFetch(gh.handler, async (calls) => {
    const old = await filesAtOldAddress({ token: 'inst-token', repo: 'ada/club', name: N });
    assert.ok(old.sentence.endsWith(old.advice) && old.advice.startsWith('Before you change the name servers, please save each one '));
    assert.deepEqual({ ...old, sentence: null, advice: null }, { count: 3, all: true, sentence: null, advice: null, files: [
      { name: 'Dinner Menu.pdf', address: `https://${N}/files/Dinner%20Menu.pdf`, page: '/', more_pages: 1 },
      { name: 'a.jpg', address: `https://${N}/a.jpg`, page: '/about/', more_pages: 0 },
      { name: 'b.jpg', address: `https://${N}/b.jpg`, page: '/about/', more_pages: 0 }] });
    assert.match(old.sentence, /^This site still uses 3 files that are only on your old website at oakbakery\.test: Dinner Menu\.pdf \(on the home page and 1 more page\), a\.jpg \(on \/about\/\), b\.jpg \(on \/about\/\)\. Once /);
    assert.ok(calls.every(c => c.method === 'GET'), 'nothing is written');
  });
  const seven = oldFilesSentence({ name: N, count: 7, all: false, files: [{ name: 'a.pdf', page: '/', more_pages: 0 }] });
  assert.match(seven, /still uses at least 7 files .*: a\.pdf \(on the home page\) and 6 more\. /);
  assert.doesNotMatch(seven, /[—–]|undefined/);
});

test('old files: no answer from GitHub, or a slow one, is no list and no error', async () => {
  const ask = (more) => filesAtOldAddress({ token: 't', repo: 'ada/club', name: N, ...more });
  await withFetch(() => new Response('no', { status: 500 }), async () => assert.equal(await ask(), null));
  await withFetch(() => { throw new Error('down'); }, async () => assert.equal(await ask(), null));
  await withFetch(() => new Promise(() => {}), async () => { const t0 = Date.now(); assert.equal(await ask({ ms: 50 }), null); assert.ok(Date.now() - t0 < 2000); });
  assert.equal(await ask({ token: null }), null);
  assert.ok(LIMITS.ms <= 5000 && LIMITS.pages <= 50, 'it stays cheap');
});

const dns = { [N]: { seller: { name: 'GoDaddy.com, LLC', id: 146 }, nameServers: ['ns51.domaincontrol.com', 'ns52.domaincontrol.com'], dnssec: false, dns: [] } };
function world(files, broken = () => false) {
  const gh = fakeGitHub({ repo: 'ada/club', files }), cf = fakeCloudflare(), look = fakeLookups(dns, {});
  cf.scanFinds(N, [{ type: 'A', name: N, content: '203.0.113.10' }]);
  const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token' }), { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites' });
  addSite(env, { id: 'site1', plan: 'managed', status: 'trialing' });
  cf.addScript('club-site1');
  env.kiln_cloud.exec('INSERT INTO hosting (site_id, name, url, state, deployed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', 'site1', 'club-site1', 'https://club-site1.kiln-sites.workers.dev', 'live', 1, 1, 1);
  const handler = async (url, init) => (broken(url) ? new Response('no', { status: 500 }) : (await cf.handler(url, init)) || (await look.handler(url, init)) || gh.handler(url, init));
  const ask = async (method, more = '', body) => (await worker.fetch(new Request(`https://worker.example/cloud/sites/domain${more}`, { method, headers: { Authorization: 'Bearer tok', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env)).json();
  return { handler, look: () => ask('GET', `?site=site1&name=${N}`), standing: () => ask('GET', '?site=site1'), setup: () => ask('POST', '', { id: 'site1', action: 'setup', name: N }), check: () => ask('POST', '', { id: 'site1', action: 'check' }) };
}

test('old files: the dashboard is told at the look, at the set-up and while the domain waits; the set-up goes on either way', { skip: d1Skip }, async () => {
  const w = world(FILES);
  await withFetch(w.handler, async () => {
    assert.equal((await w.look()).look.old_files.count, 3);
    const made = await w.setup();
    assert.deepEqual([made.ok, made.domain.state, made.domain.old_files.count], [true, 'waiting', 3]);
    assert.equal((await w.standing()).domain.old_files.files[0].name, 'Dinner Menu.pdf');
    assert.equal((await w.check()).domain.old_files.count, 3, 'also after "check now", so the list does not go away');
  });
  const clean = world({ 'index.html': '<h1>Home</h1>' });
  await withFetch(clean.handler, async () => assert.ok(!('old_files' in (await clean.look()).look), 'nothing to say, nothing said'));
  const down = world(FILES, (url) => /\/git\/trees\//.test(url));
  await withFetch(down.handler, async () => {
    const { ok, look } = await down.look();
    assert.deepEqual([ok, look.stop, 'old_files' in look], [true, null, false]);
    assert.equal((await down.setup()).domain.state, 'waiting', 'GitHub not answering does not stop a move');
  });
});

test('old files: a style sheet or a script is ours to look at, not the owner\'s to add', () => {
  const say = (count, works) => oldFilesSentence({ name: N, count, works, files: [{ name: 'a', page: '/', more_pages: 0 }] });
  assert.match(say(1, 0), /please save it from the old website and add it to its page in the editor\.$/);
  assert.match(say(1, 1), /can no longer be opened\. Before you change the name servers, please write to hello@kilncms\.com: it is part of how the site looks or works, and cannot be added in the editor\.$/);
  assert.match(say(3, 2), /please save the document or picture from the old website .* About the rest, please write to hello@kilncms\.com: they are part of/);
  for (const s of [say(1, 1), say(4, 1), say(4, 4)]) assert.doesNotMatch(s, /[—–]|undefined|false|0 /);
});

test('old files: a page made to be slow is read all the same', () => {
  const t0 = Date.now();
  assert.deepEqual(filesNamedAt(`https://${N}/a${'.'.repeat(300000)}x https://${N}/b.pdf...`, N), ['/b.pdf']);
  assert.ok(Date.now() - t0 < 1000, `${Date.now() - t0} ms`);
});
