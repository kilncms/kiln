/**
 * The notice on every page: what is written into a page's file and where
 * (src/site-notice.js), and the one change that puts it on every page, changes
 * it or takes it off (src/editor/notice-save.js).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { NOTICE_COLORS, contrast, isOver, keepNotice, noticeHtml, noticeLink, noticeText, readNotice, todayHere, withNotice, withoutOver, wordsOn } from '../src/site-notice.js';
import { saveNoticeEverywhere } from '../src/editor/notice-save.js';
import { everyPage } from '../src/editor/every-page.js';
import { noticeRest, offersNotice, siteBase, typedLink } from '../src/editor/notice-panel.js';
import { annotateNthTag, applyEdits, findNthTag } from '../src/engine.js';
import { autotag } from '../src/autotag.js';
import { factsOf } from '../src/editor/site-check.js';
import { replaceWords } from '../src/editor/find-replace.js';
import { pageFrom } from '../src/editor/page-from-page.js';
import { readyPage } from '../src/editor/new-page.js';
import { restoreStart } from '../src/editor/restore-page.js';
import { bringBack } from '../src/editor/deleted-pages.js';
import { checkDocumentWrite, checkNewPageWrite } from '../worker/sanitize-guard.js';
import { repoInMemory } from './repo-in-memory.js';

const BOM = '\ufeff';
const CLOSED = { text: 'Closed December 24 to January 2', href: '/contact.html', until: '2027-01-02', color: '#b8472a' };
const piece = noticeHtml(CLOSED);
const page = (n, before = '') => `<!doctype html>\n<html lang="en"><head><title>Page ${n}</title></head>\n<body class="home">${before}\n  <header><nav><a href="/">Home</a></nav></header>\n  <main><h1>Page ${n}</h1><p>Words &amp; more on page ${n}.</p></main>\n</body></html>\n`;
const count = (html) => html.split('data-kiln-notice').length - 1;
const save = (repo, notice, more = {}) => saveNoticeEverywhere({ gh: repo.gh, repo: 'o/r', branch: 'main', notice, wait: async () => {}, ...more });
const writes = (repo) => repo.calls.filter(c => c.method !== 'GET').map(c => c.method + c.path.replace('/repos/o/r/git', ''));

test('it is plain HTML with its look on itself, and reads back as it was written', () => {
  assert.match(piece, /^<div data-kiln-notice data-until="2027-01-02" role="region" aria-label="Notice" style="[^"]+"><a href="\/contact\.html" style="[^"]+">Closed December 24 to January 2<\/a><\/div>$/);
  assert.deepEqual(readNotice(withNotice(page(1), piece)), CLOSED);
  const bare = noticeHtml({ text: 'Back soon' });
  assert.ok(!bare.includes('data-until') && !bare.includes('<a'));
  assert.deepEqual(readNotice(withNotice(page(1), bare)), { text: 'Back soon', href: '', until: '', color: '#1f2430' });
  assert.equal(readNotice(page(1)), null);
  assert.equal(readNotice(undefined), null);
});

test('hostile words, links, colors and days are words, or nothing', () => {
  const bad = noticeHtml({ text: '</div><script>alert(1)</script>"><img src=x onerror=alert(1)> {{ secret }} <% x %>', href: 'javascript:alert(1)', until: '"><script>', color: 'red;background:url(//x)' });
  const doc = parse(`<body>${bad}</body>`), tags = [];
  (function walk(n) { if (n.tagName) tags.push(n.tagName); (n.childNodes || []).forEach(walk); })(doc);
  assert.deepEqual(tags, ['html', 'head', 'body', 'div']);
  assert.ok(!/\{\{|<%|url\(|javascript:/.test(bad));
  assert.match(readNotice(`<body>${bad}</body>`).text, /^<\/div><script>alert\(1\)<\/script>"><img src=x onerror=alert\(1\)> \{\{ secret \}\}/);
  for (const no of ['javascript:alert(1)', 'JAVA\tSCRIPT:alert(1)', 'java script:x', 'data:text/html,x', 'vbscript:x', '/\\evil.example', 'https:///x', 'contact us', 'mailto:', 'ftp://x.example/a']) for (const link of [noticeLink, typedLink]) assert.equal(link(no), null, no);
  assert.equal(noticeLink('https://x.example/"onmouseover="x'), 'https://x.example/"onmouseover="x');
  assert.match(noticeHtml({ text: 'x', href: 'https://x.example/"onmouseover="x' }), /href="https:\/\/x\.example\/&quot;onmouseover=&quot;x"/);
  assert.equal(noticeText('  two\nlines\u202e and   spaces '), 'two lines and spaces');
  assert.equal([...noticeText('é😀'.repeat(200))].length, 140);
});

test('a link works from every folder of the site', () => {
  const to = { '': '', '/contact.html': '/contact.html', 'contact.html': '/contact.html', './a/b/': '/a/b/', '../hours.html': '/hours.html', '#hours': '/#hours', 'example.com/x': 'https://example.com/x', '//x.example/y': 'https://x.example/y',
    'pat@example.com': 'mailto:pat@example.com', '+1 (404) 555-0100': 'tel:+14045550100', 'tel:+14045550100': 'tel:+14045550100', 'https://x.example/?a=1&b=2': 'https://x.example/?a=1&b=2' };
  for (const [typed, link] of Object.entries(to)) { assert.equal(typedLink(typed), link, typed); assert.equal(noticeLink(link), link, 'kept as it is when it is written'); }
  assert.equal(typedLink('contact.html', '/shop'), '/shop/contact.html');
  assert.equal(typedLink('/contact.html', '/shop'), '/contact.html');
  assert.equal(siteBase('/about.html', 'about.html'), '');
  assert.equal(siteBase('/about', 'about.html'), '');
  assert.equal(siteBase('/', 'index.html'), '');
  assert.equal(siteBase('/shop/blog/', 'blog/index.html'), '/shop');
  assert.equal(siteBase('/shop', 'index.html'), '');
});

test('the words can be read on any color: 4.5 to 1 at least', () => {
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 51) {
    const c = `#${[r, g, b].map(x => x.toString(16).padStart(2, '0')).join('')}`;
    assert.ok(contrast(c, wordsOn(c)) >= 4.5, c);
  }
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  for (const { color } of NOTICE_COLORS) assert.match(noticeHtml({ text: 'x', color }), new RegExp(`background:${color};color:${wordsOn(color)}`));
});

test('it stands first in the body, or after a skip link, and every other byte stays', () => {
  const put = (html) => { const out = withNotice(html, piece); assert.equal(count(out), 1); assert.equal(withNotice(out, ''), html, 'taken off, the file is what it was'); assert.equal(withNotice(out, piece), out, 'put again, nothing changes'); return out; };
  assert.equal(put(page(1)), page(1).replace('<body class="home">', `<body class="home">\n${piece}`));
  const skip = page(1, '\n  <a class="skip" href="#main">Skip to content</a>');
  assert.equal(put(skip), skip.replace('Skip to content</a>', `Skip to content</a>\n${piece}`));
  const wrapped = page(1, '<!-- x --><script>a()</script>\n<div class="skips"><a href="#main">Skip to content</a> <a href="#nav">Skip to menu</a></div>');
  assert.equal(put(wrapped), wrapped.replace('menu</a></div>', `menu</a></div>\n${piece}`));
  // A first link that goes somewhere else, or a header with such a link in it, is no skip link.
  for (const first of ['<a href="/">Smith Bakery</a>', '<a href="#">Top</a>', '<header><a href="#main">Skip</a><h1>Smith</h1></header>']) assert.ok(put(page(1, first)).includes(`<body class="home">\n${piece}${first}`), first);
  const crlf = page(1).replace(/\n/g, '\r\n');
  assert.equal(put(crlf), crlf.replace('<body class="home">', `<body class="home">\r\n${piece}`));
  assert.equal(put('<!doctype html><title>x</title><body><p>one line</p>'), `<!doctype html><title>x</title><body>\n${piece}<p>one line</p>`);
  assert.equal(put('<!doctype html>\n<title>No body tag</title>\n<h1>Hello</h1>\n<p>Words'), `<!doctype html>\n<title>No body tag</title>\n\n${piece}<h1>Hello</h1>\n<p>Words`);
  assert.equal(put('<!doctype html><title>Empty</title>'), `<!doctype html><title>Empty</title>\n${piece}`);
});

test('changing it changes the bar and nothing else; two become one; one opened by hand is not cut', () => {
  const on = withNotice(page(1), piece), next = noticeHtml({ text: 'Open again' });
  assert.equal(withNotice(on, next), on.replace(piece, next));
  const twice = on.replace('<main>', `${piece}<main>`);
  assert.equal(count(withNotice(twice, next)), 1);
  assert.equal(count(withNotice(twice, '')), 0);
  const open = on.replace('</a></div>', '</a>');   // its </div> is gone: it reaches to the end of the page
  assert.equal(withNotice(open, next), null);
  assert.equal(withNotice(open, ''), null);
  assert.equal(readNotice(open), null);
  // Words about it in a comment or a script are not it.
  const talk = page(1, '<!-- <div data-kiln-notice>old</div> --><script>var a = "<div data-kiln-notice>x</div>"</script>');
  assert.equal(withNotice(talk, ''), talk);
  assert.equal(readNotice(talk), null);
});

test('pieces of HTML and pages that only lead on are left alone', () => {
  for (const none of ['<header><a href="/">Home</a></header>', '---\nlayout: x\n---\n<h1>Hi</h1>', '<!doctype html><meta http-equiv="refresh" content="0; url=/new.html"><title>Moved</title><body><a href="/new.html">New</a></body>', '<!doctype html><frameset cols="1,2"><frame src="a.html"></frameset>'])
    assert.equal(withNotice(none, piece), null, none);
});

test('the last day still shows it; the day after it is over, by the visitor\'s own calendar', () => {
  assert.equal(isOver(CLOSED, '2027-01-02'), false);
  assert.equal(isOver(CLOSED, '2027-01-03'), true);
  assert.equal(isOver({ ...CLOSED, until: '' }, '2099-01-01'), false);
  assert.equal(todayHere(new Date(2027, 0, 2, 23, 59)), '2027-01-02');
  // kiln.js itself, on its own: the few lines that hide it.
  const shim = readFileSync(new URL('../src/kiln.js', import.meta.url), 'utf8');
  const at = (now, until) => {
    let gone = false;
    const n = { dataset: until ? { until } : {}, remove() { gone = true; } };
    class Clock extends Date { static now() { return now.getTime(); } }
    const lines = /    var n = document\.querySelector\('\[data-kiln-notice\]'\);\n.*\n/.exec(shim)[0];
    vm.runInNewContext(lines, { document: { querySelector: () => n }, Date: Clock });
    return gone;
  };
  assert.equal(at(new Date(2027, 0, 2, 23, 30), '2027-01-02'), false);
  assert.equal(at(new Date(2027, 0, 3, 0, 1), '2027-01-02'), true);
  assert.equal(at(new Date(2030, 0, 1), ''), false);
});

test('every page once, in one commit, with a BOM, CRLF and everything else as it was', async () => {
  const before = { 'index.html': page(0), 'about.html': BOM + page(1), 'blog/post.html': page(2).replace(/\n/g, '\r\n'), '404.html': page(4), 'members/area.html': page(5), '_templates/page.html': page(6), 'no-body.htm': '<!doctype html>\n<title>x</title>\n<h1>Hi</h1>' };
  const others = { 'kiln.html': page(7), 'kiln/index.html': page(8), 'members-login.html': page(9), '_templates/post-card.html': '<article>{{title}}</article>', '_blocks/a.html': '<section>x</section>', 'partials/head.html': '<header>x</header>', 'google0123456789abcdef.html': 'google-site-verification', 'node_modules/x/a.html': page(3), 'old/index.html': '<!doctype html><title>x</title><meta http-equiv="refresh" content="0; url=/">', 'assets/site.css': 'body{}' };
  const repo = repoInMemory({ ...before, ...others });
  const out = await save(repo, CLOSED);
  assert.deepEqual([out.changed.length, out.same, out.left], [Object.keys(before).length, 0, 0]);
  assert.deepEqual(writes(repo), ['POST/trees', 'POST/commits', 'PATCH/refs/heads%2Fmain']);
  assert.equal(repo.commits.get(repo.head()).message, 'Put a notice on 7 pages (via Kiln)\n\nClosed December 24 to January 2');
  for (const [p, was] of Object.entries(before)) {
    const now = repo.live().get(p), nl = was.includes('\r\n') ? '\r\n' : '\n';
    assert.equal(count(now), 1, p);
    assert.equal(now.replace(nl + piece, ''), was, p);
  }
  assert.ok(repo.live().get('about.html').startsWith(BOM));
  for (const [p, was] of Object.entries(others)) assert.equal(repo.live().get(p), was, p);

  // The same again writes nothing; another line changes it; taken off, every file is what it was.
  const head = repo.head();
  assert.equal((await save(repo, CLOSED)).commit, null);
  assert.equal(repo.head(), head);
  await save(repo, { text: 'Open again' });
  for (const p of Object.keys(before)) assert.equal(readNotice(repo.live().get(p)).text, 'Open again', p);
  const off = await save(repo, null);
  assert.equal(repo.commits.get(repo.head()).message, 'Take the notice off 7 pages (via Kiln)');
  assert.equal(off.changed.length, 7);
  for (const [p, was] of Object.entries({ ...before, ...others })) assert.equal(repo.live().get(p), was, p);
  assert.equal((await save(repo, null)).commit, null);
});

test('a page somebody saves meanwhile keeps their words, and a refusal leaves the site as it was', async () => {
  const repo = repoInMemory({ 'index.html': page(0), 'about.html': page(1) });
  let once = true;
  const gh = { request: async (method, path, body) => { if (once && method === 'POST' && path.endsWith('/git/commits')) { once = false; repo.publish('about.html', page(1).replace('Words', 'Their words')); } return repo.gh.request(method, path, body); } };
  const out = await save({ gh }, CLOSED);
  assert.equal(out.tries, 2);
  assert.match(repo.live().get('about.html'), /Their words/);
  for (const p of ['index.html', 'about.html']) assert.equal(count(repo.live().get(p)), 1);

  const other = repoInMemory({ 'index.html': page(0), 'about.html': page(1) });
  other.refuseWhen(({ method }) => method === 'PATCH');
  await assert.rejects(save(other, CLOSED), (e) => e.status === 429);
  assert.deepEqual([...other.live().values()], [page(0), page(1)]);
});

test('a site in a folder; more pages than one change holds; a listing GitHub cuts short', async () => {
  const repo = repoInMemory({ 'site/index.html': page(0), 'site/a.html': page(1), 'other.html': page(2) });
  await save(repo, CLOSED, { root: '/site/' });
  assert.deepEqual([...repo.live()].filter(([, t]) => count(t)).map(([p]) => p), ['site/index.html', 'site/a.html']);
  const big = { tree: Array.from({ length: 240 }, (_, i) => ({ type: 'blob', path: `deep/er/p${i}.html`, sha: `s${i}` })).concat(['z.html', '_templates/page.html', 'index.html'].map(path => ({ type: 'blob', path, sha: path }))) };
  const { pages, of } = everyPage(big, { here: 'deep/er/p99.html' });
  assert.equal(of, 243);
  assert.equal(pages.length, 243);
  assert.deepEqual(pages.slice(0, 4).map(p => p.path), ['deep/er/p99.html', 'index.html', '_templates/page.html', 'z.html']);
  assert.match(noticeRest({ of: 1243, looked: 1000, left: 0 }), /more than 1000 pages, so the notice is on the first 1000/);
  assert.match(noticeRest({ of: 1243, looked: 1000, left: 1 }, true), /open this there\. 1 page could not be changed safely and was left as it is\.$/);
  assert.equal(noticeRest({ of: 3, looked: 3, left: 0 }), '');
  assert.equal(noticeRest({ of: 243, looked: 100, left: 0, err: new Error('x') }), 'The connection failed after the first 100 of 243 pages. Press the button again for the others.');
  const cut = { gh: { request: async (m, p) => (/\/git\/trees\//.test(p) ? { tree: [], truncated: true } : repo.gh.request(m, p)) } };
  assert.equal((await save(cut, CLOSED)).tooMany, true);
});

test('the editor\'s other tools leave it alone', () => {
  const was = page(1).replace('<h1>', '<h1 data-cms="title">'), on = withNotice(was, piece);
  // An ordinary publish leaves it byte for byte, and so does a restore of a version from before it, or with another.
  const edited = applyEdits(on, [{ key: 'title', html: 'New' }]).html;
  assert.equal(edited, on.replace('>Page 1</h1>', '>New</h1>'));
  assert.equal(keepNotice(on, edited), edited);
  const old = withNotice(was, noticeHtml({ text: 'Summer hours' }));
  for (const then of [was, old]) assert.equal(keepNotice(on, restoreStart(on, [], { text: then }).text), on);
  assert.equal(keepNotice(was, old), was);
  // The count of the page's tags is the same with it and without it.
  for (const tag of ['a', 'p', 'h1']) assert.equal(findNthTag(on, tag, 0).innerText, findNthTag(was, tag, 0).innerText);
  assert.equal(withNotice(annotateNthTag(on, 'a', 0, ' data-cms="home"'), ''), annotateNthTag(was, 'a', 0, ' data-cms="home"'));
  // "Make this whole page editable" marks what it marked before, and not the notice; three blocks beside it do not make a list of the body.
  assert.equal(withNotice(autotag(on).html, ''), autotag(was).html);
  const blocks = `<!doctype html><title>x</title><body><div><p>One thing</p></div><div><p>Another thing</p></div></body>`;
  assert.equal(withNotice(autotag(withNotice(blocks, noticeHtml({ text: 'x' }))).html, ''), autotag(blocks).html);
  assert.ok(!/data-kiln-notice[^>]*data-cms|<body[^>]*data-cms/.test(autotag(withNotice(blocks + '<div><p>Third</p></div>', piece)).html));
  assert.deepEqual(factsOf(on).links.map(l => l.href), factsOf(was).links.map(l => l.href));
  const words = replaceWords(on, 'December', 'May');
  assert.deepEqual([words.text, words.count, words.left], [on, 0, 0]);
});

test('the service takes a page with it from an invited editor, who can change nothing in it that runs', () => {
  const was = page(1).replace('<h1>', '<h1 data-cms="title">'), on = withNotice(was, piece);
  assert.equal(checkDocumentWrite(on, on.replace('Page 1</h1>', 'New</h1>')), null);
  assert.equal(checkNewPageWrite(on, [on]), null);
});

test('a page made from another has it, and not one that is over', () => {
  const later = noticeHtml({ ...CLOSED, until: '2099-01-02' });
  const words = (n) => page(n).replace('</main>', '<p>A longer paragraph of this page, so that its own words can be told from the rest of it.</p><p>And one more of them.</p></main>');
  const make = (one) => pageFrom({ source: withNotice(words(1), one), others: [withNotice(words(2), one), withNotice(words(3), one)], from: 'contact.html', to: 'new/index.html', fromHref: '/contact.html', href: '/new/', title: 'Our news' }).html;
  assert.ok(make(later).includes(`<body class="home">\n${later}`));
  assert.equal(count(make(later)), 1);
  assert.equal(count(make(noticeHtml({ ...CLOSED, until: '2020-01-02' }))), 0);
  // From a template, too.
  const files = { config: '/assets/kiln-config.js', editor: '/assets/kiln.js' };
  assert.equal(count(readyPage(withNotice(page(1), later), files).html), 1);
  assert.equal(count(readyPage(withNotice(page(1), noticeHtml({ ...CLOSED, until: '2020-01-02' })), files).html), 0);
  assert.equal(withoutOver(page(1)), page(1));
});

test('a deleted page that is brought back has today\'s notice', async () => {
  const old = withNotice(page(1), noticeHtml({ text: 'Summer hours' })), today = withNotice(page(0), piece);
  const put = [];
  const b64 = (t) => Buffer.from(t).toString('base64');
  const gh = { request: async (method, path, body) => {
    if (method === 'GET' && path.includes('/git/blobs/')) return { content: b64(BOM + old) };
    if (method === 'PUT') { put.push(Buffer.from(body.content, 'base64').toString()); return { commit: { sha: 'c1' } }; }
    throw Object.assign(new Error('Not Found'), { status: 404 });
  } };
  for (const [now, want] of [[today, BOM + withNotice(page(1), piece)], [page(0), BOM + page(1)], ['', BOM + old]]) {
    put.length = 0;
    const r = await bringBack({ gh, repo: 'o/r', branch: 'main', path: 'about.html', blob: 'b1', today: now });
    assert.equal(r.ok, true);
    assert.deepEqual(put, [want]);
  }
});

test('who is offered it', () => {
  const at = { path: 'index.html' };
  assert.equal(offersNotice({ mode: 'admin', cfg: {}, page: at }), true);
  assert.equal(offersNotice({ mode: 'editor', cfg: {}, page: at }), false);
  assert.equal(offersNotice({ mode: 'editor', cfg: { sandbox: true }, page: null }), true);
  assert.equal(offersNotice({ mode: 'admin', cfg: { adapter: 'astro' }, page: at }), false);
  assert.equal(offersNotice({ mode: 'admin', cfg: { adapter: 'react' }, page: at }), false);
  assert.equal(offersNotice({ mode: 'admin', cfg: {}, page: { path: null } }), false);
});
