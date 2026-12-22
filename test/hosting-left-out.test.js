/**
 * Nothing a customer writes into their site's files may stop its copies: what Cloudflare refuses is left out and named,
 * and the rest goes up (worker/settings-files.js, worker/hosting.js deploySite).
 *
 * The stand-in for Cloudflare refuses as the real service was seen to refuse on 2026-12-21, by Cloudflare's own reader
 * of the two settings files (cloudflare-settings.js). Nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFetch } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';
import { fakeCloudflare } from './cloudflare-fake.js';
import { readRedirects, readHeaders } from './cloudflare-settings.js';
import { deploySite, leftOutShown, pastTheGate, hostingSentence, HostingError } from '../worker/hosting.js';
import { redirectsThatFit, headersThatFit, refusedLines, withoutLines, WHY } from '../worker/settings-files.js';

const REPO = 'ada/shop', NAME = 'shop-1';
const site = (more) => ({ 'index.html': '<h1>Home</h1>', 'about.html': 'About', '404.html': 'Not here', ...more });
function world(files) {
  const gh = fakeGitHub({ repo: REPO, files }), cf = fakeCloudflare();
  const env = { HOSTING_ACCOUNT_ID: cf.account, HOSTING_API_TOKEN: cf.token, HOSTING_SUBDOMAIN: 'kiln-sites', HOSTING_MEMBER_KEY: 'k', HOSTING_SERVICE_URL: 'https://auth.example' };
  const go = (extra = {}) => withFetch(async (url, init) => (await cf.handler(url, init)) || gh.handler(url, init), () => deploySite(env, { token: 't', repo: REPO, name: NAME, first: true, siteId: 's1', ...extra }));
  return { gh, cf, go, sent: (file) => cf.scripts.get(NAME).config[file] };
}
const asked = (cf, method, path) => cf.calls.filter(c => c.method === method && path.test(c.path)).length;

const GOOD = ['# moved pages', '/old /new', '/a /b 301 # since May', '/c https://other.example/x 0302', '/d /about.html 200', '/blog/* /news/:splat 301'];
const SENT = ['# moved pages', '/old /new', '/a /b 301', '/c https://other.example/x 0302', '/d /about.html 200', '/blog/* /news/:splat 301'];
const BAD = [['/e /f 200!', 'status'], ['/g /h 2e2', 'status'], ['/i /j 404', 'status'], ['/k', 'shape'], ['/l /m 301 Country=fr', 'shape'], ['http://old.example/n /n 301', 'from'], ['https://old.example/n /n 301', 'from'],
  ['/o http://other.example', 'to'], ['/p other', 'to'], ['/q https://other.example/ 200', 'elsewhere'], ['/* /index.html 200', 'loop'], ['/ /index.html 200', 'loop'], ['/old /newer', 'again'], ['/x/:id/:id /y 301', 'names'], [`/long /${'z'.repeat(2000)}`, 'long']];

test('_redirects: every line Cloudflare refuses is left out with the reason, and the others go up, with and without a members area', async () => {
  for (const [line] of BAD.filter(([line, why]) => why !== 'names' && !line.startsWith('http:'))) assert.equal(readRedirects(`/old /new\n${line}`).invalid.length, 1, `Cloudflare refuses ${line.slice(0, 40)}`);
  for (const members of [{}, { 'members-login.html': 'in', 'members/index.html': 'M' }]) {
    const w = world(site({ _redirects: [...GOOD.slice(0, 3), ...BAD.map(b => b[0]), ...GOOD.slice(3), ''].join('\n'), ...members }));
    const out = await w.go();
    assert.equal(out.state, 'live');
    assert.equal(w.sent('_redirects').trim(), SENT.join('\n'));
    assert.deepEqual(out.left_out, { redirects: { whole: undefined, out: BAD.map(([line, why]) => ({ line: line.slice(0, 300), why })) } });
    assert.equal(asked(w.cf, 'PUT', /scripts/), 1, 'nothing had to be refused first');
  }
});

test('_redirects: too many lines, line ends of Windows and old Macs, odd white space, and a file with nothing in it we can use', async () => {
  const many = Array.from({ length: 2003 }, (_, i) => `/p${i} /q${i} 301`), after = Array.from({ length: 103 }, (_, i) => `/r${i}/* /s 301`);
  for (const [lines, kept, left] of [[many, 2000, 3], [after, 100, 3], [['/z/* /y 301', ...many.slice(0, 150)], 100, 51]]) {
    const fit = redirectsThatFit(lines.join('\n')), read = readRedirects(fit.text);
    assert.deepEqual([read.rules.length, read.invalid.length, fit.out.length], [kept, 0, left]);
    assert.ok(fit.out.every(o => o.why === 'many'));
  }
  assert.equal(redirectsThatFit('/a /b\r\n/c /d\r/e\u00a0/f\u2003301\n').text, '/a /b\n/c /d\n/e /f 301\n');
  const w = world(site({ _redirects: '/a /b 200!\n' }));
  assert.equal((await w.go()).state, 'live');
  assert.equal(w.sent('_redirects'), undefined);
});

test('an address with letters beyond a to z is sent as a browser asks for it, in both files', () => {
  assert.equal(redirectsThatFit('/café /menü 301\n/über/* /neu/:splat\n/plain /ok 301\n/x https://other.example/é').text, '/caf%C3%A9 /men%C3%BC 301\n/%C3%BCber/* /neu/:splat\n/plain /ok 301\n/x https://other.example/%C3%A9');
  assert.equal(headersThatFit('/café/*\n  X-A: é').text, '/caf%C3%A9/*\n  X-A: é');
  assert.deepEqual(redirectsThatFit('/café /a\n/caf%C3%A9 /b').out, [{ line: '/caf%C3%A9 /b', why: 'again' }]);
});

test('_headers: what Cloudflare refuses is left out, an address with what stands under it, and a preview still tells search engines to stay away', async () => {
  const own = ['X-Early: 1', '/*', '  X-Frame-Options: DENY', '  !X-Powered-By', '  ! Server', '  X-Empty:', '  Bad Name: 1', '/a/*/b/*', '  X-Lost: 1', 'https://site.example:8080/', '  X-Lost: 2', '/nothing', '  # only a note', '/ok', '  Cache-Control: no-store'].join('\n');
  assert.ok(readHeaders(own).invalid.length >= 6);
  const w = world(site({ _headers: own })), out = await w.go();
  assert.equal(w.sent('_headers'), ['/*', '  X-Frame-Options: DENY', '  ! Server', '/ok', '  Cache-Control: no-store'].join('\n'));
  assert.deepEqual(out.left_out.headers.out.map(o => [o.line, o.why]), [['X-Early: 1', 'no_address'], ['!X-Powered-By', 'header'], ['X-Empty:', 'header'], ['Bad Name: 1', 'header'], ['/a/*/b/*', 'names'], ['https://site.example:8080/', 'address'], ['/nothing', 'nothing']]);
  const many = Array.from({ length: 120 }, (_, i) => `/p${i}\n  X-A: ${i}`).join('\n');
  assert.equal(readHeaders(headersThatFit(many).text).rules.length, 100);
  const p = world(site({ _headers: many }));
  assert.equal((await p.go({ preview: true })).state, 'live');
  const read = readHeaders(p.sent('_headers'));
  assert.deepEqual([read.invalid.length, read.rules.length, read.rules.at(-1)], [0, 100, { path: '/*', headers: { 'x-robots-tag': 'noindex' }, unset: [] }]);
});

test('_headers: a line with no space before its address is named as that, and the lines below it stay', () => {
  const fit = headersThatFit('/*\n  Access-Control-Allow-Origin:https://shop.example\n  X-Frame-Options: DENY\n  X-Robots-Tag: noindex\nhttps://site.example/*\n  X-B: 1');
  assert.equal(fit.text, '/*\n  X-Frame-Options: DENY\n  X-Robots-Tag: noindex\nhttps://site.example/*\n  X-B: 1');
  assert.deepEqual(fit.out, [{ line: 'Access-Control-Allow-Origin:https://shop.example', why: 'space' }]); assert.equal(WHY.space, 'Put a space after the colon.');
});

test('no line a customer can write keeps the service busy: the two files are read in no time, whatever is in them', async () => {
  const n = 100000;
  for (const text of [`/a${' '.repeat(n)}/b`, `/a${'\t'.repeat(n)}#`, `/a ${'# '.repeat(n / 2)}`, `/*\n X-A: 1${'\n'.repeat(n)} X-B: 2`, '/'.repeat(n), ':a'.repeat(n / 2), `! ${' '.repeat(n)}x`, `X-A:${'b:/'.repeat(n / 3)}`, `/${'*'.repeat(n)} /b 200`, `/${':a/'.repeat(n / 3)} /${':a/'.repeat(9)} 200`, `/a /${'%25'.repeat(n / 3)} 200`]) {
    const from = performance.now();
    redirectsThatFit(text); headersThatFit(text); headersThatFit(`/*\n${text}`); pastTheGate(text); withoutLines(text, [1, 2], { headers: true });
    assert.ok(performance.now() - from < 1000, `${text.slice(0, 12)}: ${Math.round(performance.now() - from)} ms`);
  }
  const w = world(site({ _headers: `/*\n  X-A: 1${'\n'.repeat(n)}  X-B: 2` })), from = performance.now();
  assert.equal((await w.go({ preview: true })).state, 'live');
  assert.ok(performance.now() - from < 2000);
});

test('whatever is made up, what we send is taken by Cloudflare\'s own reader', () => {
  let seed = 11;
  const rnd = (n) => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }, one = (a) => a[rnd(a.length)];
  const from = ['/a', '/b/', '/*', '/x/:id', '/x/:id/:id', '/*/y/*', 'old', 'https://a.example/x', '/\u00fc', '//x', '/', '#x', '', '/%zz'], to = ['/', '/index', '/q/index.html', '/n', 'https://n.example:80/x', 'http://n.example', 'n', '', '//evil', 'https://'];
  const status = ['', '200', '301', '404', '200!', '2e2', '0200', '301.0', '0x12D', '# moved', '301 x', '\u0663\u0660\u0661'], space = [' ', '\t', '\u00a0', '\ufeff'], end = ['\n', '\r\n', '\r'];
  const under = ['X-A: 1', 'X-A:', ': x', 'X A: 1', '! X-A', '!X-A', 'nothing', '# x', '', 'X\u00a0C: 1'];
  for (let i = 0; i < 3000; i++) {
    let r = '', h = '';
    for (let n = 1 + rnd(8); n--;) r += one(from) + one(space) + one(to) + one(space) + one(status) + one(end);
    for (let n = 1 + rnd(5); n--;) { if (rnd(6)) h += one(from) + one(end); for (let m = rnd(4); m--;) h += `  ${one(under)}${one(end)}`; }
    assert.deepEqual(readRedirects(redirectsThatFit(r).text).invalid, [], JSON.stringify(r));
    assert.deepEqual(readHeaders(headersThatFit(h).text).invalid, [], JSON.stringify(h));
  }
});

test('a file that is too large or is no text is left out whole, and said so', async () => {
  const w = world(site({ _redirects: `# ${'x'.repeat(101 * 1024)}` })), out = await w.go();
  assert.deepEqual([out.state, out.left_out], ['live', { redirects: { whole: 'large', out: [] } }]);
  assert.equal(leftOutShown({ redirects: { whole: 'large' }, headers: { whole: 'not_text' } }).map(l => l.sentence).join(' '), 'We left the site\'s _redirects file out, because it is larger than 100 KB. We left the site\'s _headers file out, because it is not saved as UTF-8 text.');
});

test('refused for what nobody foresaw: the lines Cloudflare names go, an unusual file name goes, and the site is up', async () => {
  const w = world(site({ _redirects: '# a\n\n/a /b\n/strange /c\n/d /e', _headers: '/*\n  X-A: 1\n/strange\n  X-B: 2\n/z\n  X-C: 3', 'we\\ird.pdf': 'x', 'fine (1).pdf': 'y' }));
  w.cf.alsoRefuse({ line: (l) => l.trim().startsWith('/strange'), name: (p) => p.includes('\\') });
  const out = await w.go();
  assert.equal(out.state, 'live');
  assert.equal(w.sent('_redirects'), '# a\n\n/a /b\n/d /e'); assert.equal(w.sent('_headers'), '/*\n  X-A: 1\n/z\n  X-C: 3');
  assert.deepEqual(out.skipped, [{ path: 'we\\ird.pdf', why: 'name_refused' }]);
  assert.deepEqual([out.left_out.redirects.out, out.left_out.headers.out], [[{ line: '/strange /c', why: 'refused' }], [{ line: '/strange', why: 'refused' }]]);
  assert.ok(w.cf.serve(NAME, '/fine (1).pdf')); assert.equal(w.cf.serve(NAME, '/we\\ird.pdf'), null);
  assert.deepEqual(refusedLines('Invalid _redirects configuration:\nLine 6: Valid status codes are 200. Got 0.\nLine 8: x\nLine 6: y'), [6, 8]);
  // An address with nothing left under it goes too: Cloudflare would refuse it next, by the number of the address below it.
  assert.deepEqual(withoutLines('/a\n  X: 1\n/b\n  X: 2', [2], { headers: true }), { text: '/b\n  X: 2', out: [{ line: 'X: 1', why: 'refused' }, { line: '/a', why: 'nothing' }] });
});

test('refused, and not for anything we can take out: the reason is a lasting one, in words the owner can act on; a bad moment of Cloudflare\'s is not', async () => {
  const failed = async (also, more = {}) => { const w = world(site(more)); w.cf.alsoRefuse(also); try { await w.go(); } catch (e) { assert.ok(e instanceof HostingError); assert.equal(w.cf.scripts.has(NAME), false); return e.code; } return 'up'; };
  assert.equal(await failed({ deploy: 'Something new.' }), 'refused');
  assert.equal(await failed({ name: () => true }), 'refused_names');
  assert.equal(await failed({ deploy: 'Invalid _redirects configuration: no.' }, { _redirects: '/a /b' }), 'refused_redirects');
  assert.equal(await failed({ deploy: 'Invalid _headers configuration: no.' }), 'refused_headers');
  const w = world(site()); w.cf.failOn(() => true);
  await assert.rejects(w.go(), (e) => e.code === 'cloudflare');
  for (const code of ['refused', 'refused_names', 'refused_redirects', 'refused_headers']) {
    const said = hostingSentence(code);
    assert.match(said, /nothing new goes up\. The site is as it was\./); assert.match(said, /hello@kilncms\.com/); assert.doesNotMatch(said, /Kiln |in a few minutes/);
  }
});

test('what the owner reads: one sentence for each kind, the first lines with the reason beside each, and how many more there are', () => {
  const shown = leftOutShown({ members: { n: 1, lines: [{ line: '/a /members/a 200' }] }, redirects: { n: 7, lines: [{ line: '/e /f 200!', why: 'status' }] }, files: { n: 1, lines: [{ line: '100% true.pdf', why: 'name' }] } });
  assert.deepEqual(shown, [
    { what: 'members', sentence: 'We left one line of the site\'s _redirects file out, because it could show a members page to somebody who is not signed in.', lines: [{ line: '/a /members/a 200' }], more: 0 },
    { what: 'redirects', sentence: 'We left 7 lines of the site\'s _redirects file out, because our hosting cannot use them.', lines: [{ line: '/e /f 200!', why: WHY.status }], more: 6 },
    { what: 'files', sentence: 'We left one file out of the site, because our hosting does not take it.', lines: [{ line: '100% true.pdf', why: 'Its name has a % in it that our hosting does not take. Rename it, and it goes up with the next change.' }], more: 0 },
  ]);
  assert.deepEqual(leftOutShown(null), []);
});
