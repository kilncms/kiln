/** kiln rescue: the copy is compared with the original in a browser, and what the visitor saw is made visible (cli/visible.mjs). */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { findBrowser, loadPlaywright, startBrowser } from '../cli/render.mjs';
import { changeMenu } from '../cli/menus.mjs';
import { getPatiently, hiddenEmail, extractRefs, cleanPage, lanes } from '../cli/rescue.mjs';
import { applyLearned, causesOf, changePage, checkLines, compareAll, comparedLine, distance, forceOf, heapsOf, keptClasses, learn, lostParts, missingLines, newRules, openChecker, replayOf, shapeOf, spansOf, spreadOf, stampPage, treeOf, unstampPage, widthClasses, wroteData, wroteSettings, waitsOf, withinWork } from '../cli/visible.mjs';

const TMP = mkdtempSync(path.join(os.tmpdir(), 'kiln-visible-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

// ─── without a browser ───────────────────────────────────────────────────────

const seen = (more = {}) => ({ see: 2, end: 2, op: 1, full: 1, off: [], words: '', chars: 0, kind: '', src: '', nw: 0, bg: '', box: [0, 0, 200, 100], cut: 0, display: 'block', transform: '', clipPath: '', filter: '', out: 0, cls: '', style: '', hid: 0, ...more });

test('visible: numbering a page and taking the numbers off again changes nothing else', () => {
  const html = '<!DOCTYPE html><html lang="en"><head><title>A</title></head><body class="x"><p>One <b>two</b></p><script>let a = 1;</script></body></html>';
  const stamped = stampPage(html);
  assert.match(stamped, /<html lang="en" data-kx="0">/);
  assert.match(stamped, /<b data-kx="3">two<\/b>/);
  assert.ok(!/<script data-kx/.test(stamped));
  assert.equal(unstampPage(stamped), html);
  assert.equal(treeOf(stamped).get('3').parent, '2');
});

test('visible: what is hidden is traced to the part that hides it, whatever its class is called', () => {
  const tree = treeOf(stampPage('<body><section class="qq"><h2>Our rooms</h2><p>Three of them, by the lake.</p></section></body>'));
  const [, , box, head, para] = [...tree.keys()];
  const orig = { [box]: seen({ see: 1, cls: 'qq seen-now' }), [head]: seen({ words: 'Our rooms', chars: 9 }), [para]: seen({ words: 'Three of them, by the lake.', chars: 27 }) };
  const copy = { [box]: seen({ see: 0, off: ['opacity'], op: 0 }), [head]: seen({ see: 0, words: 'Our rooms', chars: 9 }), [para]: seen({ see: 0, words: 'Three of them, by the lake.', chars: 27 }) };
  const lost = lostParts(orig, copy, tree);
  assert.deepEqual(lost, [{ k: head, why: 'hidden' }, { k: para, why: 'hidden' }]);
  assert.deepEqual([...causesOf(lost, orig, copy, tree)], [[box, ['opacity']]]);
  assert.deepEqual(replayOf(orig[box], tree.get(box)), { add: ['seen-now'], off: [], style: {}, unhide: false });
  // a notice, or something that floats over the page, is nobody's loss
  orig[head].out = 1; orig[para].out = 1;
  assert.deepEqual(lostParts(orig, copy, tree), []);
});

test('visible: an address a script wrote into the page, and the copy holds in an element inside, is not said to be cut off', () => {
  const tree = treeOf(stampPage('<body><p><a href="mailto:hello@site.test"><span>hello@site.test</span></a></p></body>'));
  const [, , , link, span] = [...tree.keys()];
  const orig = { [link]: seen({ words: 'hello@site.test', chars: 15 }) };
  assert.deepEqual(lostParts(orig, { [link]: seen({ see: 1 }), [span]: seen({ words: 'hello@site.test', chars: 15 }) }, tree), []);
  assert.deepEqual(lostParts(orig, { [link]: seen({ see: 1 }), [span]: seen({ see: 1, words: 'hello@site.test', chars: 15 }) }, tree), [{ k: link, why: 'cut' }], 'where the element inside is cut off, it is said');
  assert.deepEqual(lostParts(orig, { [link]: seen({ see: 1 }), [span]: seen({ words: 'other words', chars: 11 }) }, tree), [{ k: link, why: 'cut' }]);
  // "Sale" cut off beside a line that always said "Sale ends Friday", and a picture lost behind the words, are said.
  const sale = { [link]: seen({ words: 'Sale', chars: 4 }), [span]: seen({ words: 'Sale ends Friday', chars: 16 }) };
  assert.deepEqual(lostParts(sale, { ...sale, [link]: seen({ see: 1 }) }, tree), [{ k: link, why: 'cut' }]);
  assert.equal(lostParts({ [link]: seen({ words: 'hello@site.test', chars: 15, bg: '/a.png' }) }, { [link]: seen({ see: 1 }), [span]: seen({ words: 'hello@site.test', chars: 15 }) }, tree).length, 1);
});

test('visible: a script that only wrote styles is repeated in the style, and one that did neither gets a rule', () => {
  assert.deepEqual(replayOf(seen({ style: 'opacity: 1; color: red' }), { cls: '', style: 'opacity: 0; color: red', hidden: false }).style, { opacity: '1' });
  assert.equal(replayOf(seen({ cls: 'a' }), { cls: 'a', style: '', hidden: false }), null);
  assert.equal(replayOf(seen(), { cls: '', style: '', hidden: true }).unhide, true);
  const d = forceOf(['opacity', 'visibility', 'display', 'clip', 'filter', 'content', 'size'], seen({ display: 'grid' }));
  assert.deepEqual([d.opacity, d.visibility, d.display, d['clip-path'], d.filter, d['content-visibility'], d['max-height'], d.animation], ['1', 'visible', 'grid', 'none', 'none', 'visible', 'none', 'none']);
  assert.equal(forceOf(['opacity'], seen({ op: 0.4 })).opacity, '0.4', 'a part that rests half faded stays half faded');
});

test('visible: a shape in shares of the box is kept, one in pixels is not', () => {
  const was = { cls: '', style: '', hidden: false };
  assert.deepEqual(shapeOf(seen({ style: 'padding-bottom: 66.6%; width: 412px; overflow: hidden; height: 100%' }), was), { 'padding-bottom': '66.6%', height: '100%', overflow: 'hidden' });
});

test('visible: a rule is written once, and one for a single width stays at that width', () => {
  const r = newRules();
  assert.equal(r.name({ opacity: '1' }), r.name({ opacity: '1' }));
  const phone = r.name({ display: 'block' }, 'narrow');
  assert.match(r.css(), /\[data-kiln-shown~="s1"\] \{\n {2}opacity: 1 !important;/);
  assert.match(r.css(new Set([phone])), /^[^@]*@media \(max-width: 767\.98px\) \{\n\[data-kiln-shown~="s2"\]/);
  assert.ok(!r.css(new Set([phone])).includes('"s1"'));
});

test('visible: the page is changed where the parts are: a gallery filled, a piece moved into its place', () => {
  const stamped = stampPage('<body><main><div id="g"></div><p>Loading</p></main><div hidden id="late"><h2>Late words</h2></div></body>');
  const tree = treeOf(stamped), k = (tag, n = 0) => [...tree].filter(([, v]) => v.tag === tag)[n][0];
  const html = unstampPage(changePage(stamped, { replay: new Map(), force: new Map([[k('main'), ['s1']]]), pictures: new Map(), backs: new Map(), moves: [{ k: k('h2'), to: k('main'), after: k('div') }], fills: [{ k: k('div'), html: '<img src="https://a.example/1.jpg">' }], made: [], drop: new Set([k('p')]), opens: [] }));
  assert.match(html, /<main data-kiln-shown="s1"><div id="g"><img src="https:\/\/a\.example\/1\.jpg"><\/div><h2>Late words<\/h2><\/main>/);
  assert.ok(!html.includes('Loading'));
});

test('visible: what is still missing is named in plain words, one line for a gallery', () => {
  const tree = treeOf(stampPage(`<body><h2>Photos</h2><div>${'<img>'.repeat(5)}</div><h2>Prices</h2><p>A night costs less in winter than in summer.</p></body>`));
  const parts = {}, none = {};
  for (const [k, v] of tree) {
    if (v.tag === 'img') { parts[k] = seen({ kind: 'picture', nw: 800, src: 'x' }); none[k] = seen({ see: 0, kind: 'picture', nw: 0 }); }
    if (v.words) { parts[k] = seen({ words: v.words, chars: v.words.length }); none[k] = v.tag === 'p' ? seen({ see: 0, off: ['display'], words: v.words, chars: v.words.length }) : parts[k]; }
  }
  const side = (p) => ({ wide: { parts: p, chars: 0, height: 900 }, narrow: { parts: {}, chars: 0, height: 900 } });
  const lines = missingLines({ href: '/', orig: side(parts), copy: side(none), tree });
  assert.deepEqual(lines, ['The photo gallery under "Photos" on the home page did not come across: 5 of its pictures are missing.', 'Some words under "Prices" on the home page do not show: "A night costs less in winter than in summer.".']);
  assert.ok(distance(side(parts), side(none), tree) > distance(side(parts), side(parts), tree));
  const page = (more) => ({ checked: true, parts: 0, opens: 0, missing: [], ...more });
  const r = { pages: new Map([['a', page({ missing: lines })], ['b', page({ checked: false })]]), unchecked: ['/b/'] };
  assert.match(checkLines(r).join('\n'), /^- The photo gallery under "Photos"[\s\S]*One page was copied and not compared with the original[^\n]*\/b\//);
  assert.match(comparedLine(r), /1 of the 2 pages were opened in a browser beside the old one/);
  assert.match(checkLines({ error: 'No browser.' })[0], /was not compared with the original in a browser/);
  assert.ok(!/[\u2013\u2014]/.test(checkLines(r).join() + comparedLine(r)));
});

test('visible: a picture whose file is in the copy is never called missing, one whose file is not there is', () => {
  const tree = treeOf(stampPage('<body><h2>Soak</h2><img src="/a.jpg"><img src="/b.jpg"></body>')), [a, b] = [...tree].filter(([, v]) => v.tag === 'img').map(([k]) => k);
  const pic = (more) => seen({ kind: 'picture', nw: 800, src: 'https://old.example/a.jpg', ...more }), late = { see: 1, end: 1, nw: 0 };
  const orig = { wide: { parts: { [a]: pic(), [b]: pic() }, height: 900, chars: 0 }, narrow: { parts: {}, height: 900, chars: 0 } };
  const copy = { wide: { parts: { [a]: pic({ ...late, src: 'http://copy/assets/rescued/a.jpg' }), [b]: pic({ ...late, src: 'http://copy/b.jpg' }) }, height: 900, chars: 0 }, narrow: { parts: {}, height: 900, chars: 0 } };
  assert.deepEqual(missingLines({ href: '/', orig, copy, tree, there: (u) => u.endsWith('/rescued/a.jpg') }), ['A picture under "Soak" on the home page did not come across.']);
  assert.deepEqual(missingLines({ href: '/', orig, copy, tree, there: () => true }), []);
});

test('visible: a page nobody opened gets what the others taught, and only when every part agreed', () => {
  const page = (body) => { const stamped = stampPage(`<body>${body}</body>`); return { stamped, tree: treeOf(stamped) }; };
  const { tree } = page('<p class="up">One</p><p class="up">Two</p><p class="menu">Three</p><p class="menu">Four</p>');
  const k = [...tree].filter(([, v]) => v.tag === 'p').map(([x]) => x);
  const parts = Object.fromEntries(k.map((x, i) => [x, seen(i === 3 ? { see: 0, off: ['display'] } : {})]));
  const replay = new Map([k[0], k[1], k[2]].map((x, i) => [x, { add: [i < 2 ? 'on' : 'open'], off: [], style: {}, unhide: false }]));
  const before = { parts: Object.fromEntries(k.map(x => [x, seen({ see: 0, op: 0, off: ['opacity'] })])) };
  const learned = learn([{ tree, orig: { wide: { parts } }, copy: { wide: before, narrow: before }, changes: { replay, force: new Map() } }]);
  assert.deepEqual([...learned.fades.keys()], ['up'], 'a class that is hidden in one place for good teaches nothing');
  const next = page('<h1 class="up big">Not opened</h1><p class="menu">Shut</p>');
  const html = unstampPage(changePage(next.stamped, applyLearned(next.stamped, learned)));
  assert.match(html, /<h1 class="up big on">/);
  assert.match(html, /<p class="menu">/);
});

test('visible: words the old site kept hidden stay hidden on a page nobody opened, and the page is named', () => {
  const page = (body) => { const stamped = stampPage(`<body><main>${body}</main></body>`); return { stamped, tree: treeOf(stamped) }; };
  // on the opened page a script takes "hidden" off two offers, and "open" goes on two more
  const { tree } = page('<div class="promo hidden"><p>One</p></div><div class="promo hidden"><p>Two</p></div><p class="hidden">Three</p><p class="hidden">Four</p><div class="note"><p>Five</p></div><div class="note"><p>Six</p></div>');
  const parts = Object.fromEntries([...tree].filter(([, v]) => v.cls).map(([k]) => [k, seen()])), was = { parts: Object.fromEntries(Object.keys(parts).map(k => [k, seen({ see: 0, off: ['display'] })])) };
  const replay = new Map(Object.keys(parts).map(k => [k, tree.get(k).cls === 'note' ? { add: ['open'], off: [], style: {}, unhide: false } : { add: [], off: ['hidden'], style: {}, unhide: false }]));
  const learned = learn([{ tree, orig: { wide: { parts } }, copy: { wide: was, narrow: was }, changes: { replay, force: new Map() } }]);
  const next = page('<div class="promo hidden"><p>Free delivery</p></div><p class="hidden">Staff only: the wholesale price</p><p class="promo hidden">Not said yet</p><div class="promo hidden staff"><p>For staff</p></div><aside><div class="note"><p>Kept back</p></div></aside><div class="note"><p>Known</p></div>');
  const ch = applyLearned(next.stamped, learned), html = unstampPage(changePage(next.stamped, ch));
  assert.match(html, /<div class="promo"><p>Free delivery/, 'the same part in the same place is shown as on the pages that were opened');
  assert.match(html, /<div class="note open"><p>Known/);
  for (const kept of ['<p class="hidden">Staff only', '<p class="promo hidden">Not said yet', '<div class="promo hidden staff"><p>For staff', '<div class="note"><p>Kept back']) assert.ok(html.includes(kept), `${kept} was shown`);
  assert.equal(ch.doubt, 4);
  const says = checkLines({ pages: new Map([['a', { checked: false, href: '/price.html', missing: [], doubt: ch.doubt }]]), unchecked: ['/price.html'] }).join('\n');
  assert.match(says, /Hidden parts on \/price\.html: the copy leaves them hidden/);
  assert.ok(!says.includes('Staff'), 'the hidden words are not in the report either');
});

test('visible: what a script drew goes into the copy with nothing in it that a browser runs', () => {
  const evil = '<p onclick="a()">Words</p><a href="javascript:alert(1)">One</a><a href=" java\nscript:alert(1)">Two</a><a href="&#106;avascript:alert(1)">Three</a><iframe srcdoc="<script>parent.a=1<\/script>words"></iframe><iframe src="https://maps.example/1" srcdoc="<p>x"></iframe><iframe src="data:text/html,<script>1<\/script>"></iframe>'
    + '<img src="/x.png" onerror="a()"><svg><a xlink:href="javascript:a()"><text>Four</text></a><animate attributeName="href" values="#;javascript:a()"></animate><script>a()<\/script></svg><form action="javascript:a()"><button formaction="javascript:a()">Go</button></form><template><b onmouseover="a()">Five</b></template><script>a()<\/script><a href="/kept.html" title="javascript: the book">Six</a>';
  const stamped = stampPage('<body><main><div></div></main></body>'), k = (tag) => [...treeOf(stamped)].find(([, v]) => v.tag === tag)[0];
  const none = { replay: new Map(), force: new Map(), pictures: new Map(), backs: new Map(), moves: [], drop: new Set(), opens: [] };
  const pages = [changePage(stamped, { ...none, fills: [{ k: k('div'), html: evil }], made: [{ k: k('main'), after: null, html: evil }] }),
    changeMenu(stamped, { sets: new Map(), marks: new Map(), styles: new Map(), css: '', pieces: [{ parent: k('main'), after: null, kind: '', state: 'menu', html: `<nav>${evil}</nav>` }] }).html];
  for (const html of pages) {
    assert.ok(!/\son\w+=|srcdoc|<script|data:text/i.test(html), html);
    assert.ok(!/(href|values|action)="[^"]*script:/i.test(html), html);
    for (const words of ['Words', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'https://maps.example/1', 'href="/kept.html" title="javascript: the book"']) assert.ok(html.includes(words), `${words} went too`);
  }
});

test('rescue: the browser is asked to keep its sandbox, and starts without it on a machine that refuses', async () => {
  const asked = [], pw = (refuses) => ({ chromium: { launch: async (o) => { asked.push(o.chromiumSandbox); if (refuses && o.chromiumSandbox) throw new Error('No usable sandbox!'); return {}; } } });
  assert.equal((await startBrowser(pw(false), '/browser')).sandboxed, true);
  assert.equal((await startBrowser(pw(true), '/browser')).sandboxed, false);
  assert.deepEqual(asked, [true, true, false]);
  await assert.rejects(startBrowser({ chromium: { launch: async () => { throw new Error('gone'); } } }, '/browser'), /gone/);
});

test('rescue: an address Cloudflare hides comes back, in the words and in the link', () => {
  const code = (s, key = 0x2a) => Buffer.from([key, ...Buffer.from(s).map(b => b ^ key)]).toString('hex');
  assert.equal(hiddenEmail(code('hello@example.com')), 'hello@example.com');
  assert.equal(hiddenEmail(code('not an address')), '');
  assert.equal(hiddenEmail('zz'), '');
  const { html } = cleanPage(`<body><a href="/cdn-cgi/l/email-protection#${code('hello@example.com')}"><span class="__cf_email__" data-cfemail="${code('hello@example.com')}">[email&#160;protected]</span></a></body>`, { baseUrl: 'https://a.example/' });
  assert.match(html, /<a href="mailto:hello@example\.com"><span class="__cf_email__">hello@example\.com<\/span><\/a>/);
});

test('rescue: a copied style sheet loses the checksum of the old one, which a browser would hold against it', () => {
  const map = new Map([['https://a.example/site.css', 'assets/rescued/1-site.css'], ['https://a.example/f.woff2', 'assets/rescued/2-f.woff2']]);
  const { html } = cleanPage('<head><link rel="stylesheet" href="/site.css" integrity="sha384-abc" crossorigin="anonymous"><link rel="preload" as="font" href="/f.woff2" crossorigin><link rel="stylesheet" href="https://cdn.example/x.css" integrity="sha384-def" crossorigin="anonymous"></head><body></body>', { baseUrl: 'https://a.example/', assetMap: map });
  assert.match(html, /<link rel="stylesheet" href="\/?assets\/rescued\/1-site\.css">/);
  assert.match(html, /as="font" href="\/?assets\/rescued\/2-f\.woff2" crossorigin/);
  assert.match(html, /cdn\.example\/x\.css" integrity="sha384-def" crossorigin="anonymous"/, 'one that stays where it was keeps it');
});

test('visible: a copy far longer than the original is said to look different', () => {
  const side = (height) => ({ wide: { parts: {}, chars: 0, height }, narrow: { parts: {}, chars: 0, height } });
  assert.deepEqual(missingLines({ href: '/', orig: side(4000), copy: side(40000), tree: new Map() }), ['The copy of the home page is about 10 times as long as the original, so it does not look like it. Open the two side by side.']);
});

test('rescue: the big picture a small one opens is copied too, and a link in words to a picture is not', () => {
  const r = extractRefs('<body><a href="/big/1.jpg"><img src="/small/1.jpg"></a><a href="/big/2.jpg">the plan</a></body>', 'https://a.example/');
  assert.equal(r.linked.length, 1);
  assert.match(r.linked[0], /\/big\/1\.jpg$/);
});

test('rescue: a fetch that fails in passing is asked again, one that is refused is not', async () => {
  const run = async (answers) => {
    const waited = []; let n = 0;
    const res = await getPatiently('https://a.example/', [10, 20], { get: async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a instanceof Error) throw a; return { status: a, ok: a < 400 }; }, sleep: async (ms) => { waited.push(ms); } }).catch(e => e);
    return { res, waited, n };
  };
  const cured = await run([503, new Error('socket hang up'), 200]);
  assert.deepEqual([cured.res.status, cured.waited, cured.n], [200, [10, 20], 3]);
  const refused = await run([404]);
  assert.deepEqual([refused.res.status, refused.n], [404, 1]);
  const down = await run([502]);
  assert.deepEqual([down.res.status, down.n], [502, 3]);
});

test('rescue: a run that reaches its minutes while files are still coming ends as a smaller copy and says so', { timeout: 60000 }, async () => {
  const slow = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Slow</title><h1>Many pictures</h1>${Array.from({ length: 30 }, (_, i) => `<img src="/p${i}.png" alt="">`).join('')}`); return; }
    if (!/^\/p\d+\.png$/.test(req.url)) { res.writeHead(404).end(); return; }
    setTimeout(() => res.writeHead(200, { 'content-type': 'image/png' }).end('png'), 700);
  });
  await new Promise(r => slow.listen(0, '127.0.0.1', r));
  try {
    const dir = path.join(TMP, 'slow'), r = await run([`http://127.0.0.1:${slow.address().port}`, `--out=${dir}`, '--delay=0', '--max-minutes=0.05', '--no-check']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /stopped copying files: the run may take 0\.05 minutes in all/);
    assert.match(readFileSync(path.join(dir, 'index.html'), 'utf8'), /Many pictures/);
    assert.match(readFileSync(path.join(dir, 'RESCUE-REPORT.md'), 'utf8'), /Files not copied/);
  } finally { slow.closeAllConnections?.(); slow.close(); }
});

// ─── with a browser ──────────────────────────────────────────────────────────
// One small site, a page for each family of patterns. Needs playwright-core
// (set KILN_PLAYWRIGHT to its folder when it is not installed here) and a
// Chromium-based browser. Nothing is asked of the network.

const pw = loadPlaywright(), browser = pw ? findBrowser() : { error: 'no playwright-core' };
const SKIP = !pw ? 'needs playwright-core: set KILN_PLAYWRIGHT=/path/to/node_modules/playwright-core to run these tests'
  : browser.error ? 'needs a browser: install Chrome, or set KILN_BROWSER=/path/to/browser to run these tests' : false;

const svg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${color}"/></svg>`;
const page = (title, body, css = '', js = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0;font:18px/1.5 sans-serif}section{min-height:420px;padding:20px}img{width:300px;height:200px}${css}</style></head><body>
<p><a href="/">Home</a> <a href="/ways/">Ways</a> <a href="/quiet/">Quiet</a> <a href="/open/">Open</a> <a href="/still/">Still</a> <a href="/each/">Each</a></p>${body}<script>${js}</script></body></html>`;
// each part gets the class its own page made up, once it scrolls into view
const ARRIVE = `const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) e.target.classList.add('arrived'); }, { threshold: 0 });
document.querySelectorAll('.zq').forEach(e => io.observe(e));`;
const SITE = {
  // a made-up reveal class, a gallery drawn by script, pictures and a background whose address waits, a loading screen, a held scroll
  '/': page('Home', `<div id="veil">Just a moment</div><section><h1>The first words</h1></section>
<section class="zq"><h2>Faded in heading</h2><p>Words that fade in as the page scrolls.</p></section>
<section><h2>Photos</h2><div id="gallery"></div></section>
<section><h2>Late picture</h2><img id="late" alt="late" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" data-original="/pics/late.svg"><div id="back" data-back="/pics/back.svg" style="height:200px"></div></section>
<section><h2>Guests say</h2><div id="review" class="zq"></div></section>
<section><h2>Sent bare</h2><img id="bare" alt="bare" style="opacity:0"></section>
<section><h2>Counted</h2><p><b id="count">0</b> guests so far</p></section>`,
  '#veil{position:fixed;inset:0;background:#fff;z-index:9}body.held{overflow:hidden;height:100vh}.zq{opacity:0;transform:translateY(60px);transition:all .3s}.zq.arrived{opacity:1;transform:none}#gallery{display:flex;gap:8px;flex-wrap:wrap}',
  `document.body.classList.add('held'); setTimeout(() => { document.getElementById('veil').remove(); document.body.classList.remove('held'); }, 150); ${ARRIVE}
for (const n of [1, 2, 3, 4]) { const i = document.createElement('img'); i.src = '/pics/g' + n + '.svg'; i.alt = 'room ' + n; document.getElementById('gallery').append(i); }
new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) e.target.src = e.target.dataset.original; }).observe(document.getElementById('late'));
new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) e.target.style.backgroundImage = 'url(' + e.target.dataset.back + ')'; }).observe(document.getElementById('back'));
document.getElementById('review').innerHTML = '<p>The quietest week of our year.</p>';
const bare = document.getElementById('bare'); bare.src = '/pics/bare.svg'; bare.style.opacity = 1;
document.getElementById('count').textContent = '1,204';`).replace('<body>', '<body class="held">'),
  // every way of hiding a part until it is reached
  '/ways/': page('Ways', ['seen by visibility', 'seen by clip path', 'seen by its height', 'seen by display', 'seen by content visibility', 'seen by blur', 'seen by its size', 'seen from the side']
    .map((w, i) => `<section><div class="zq w${i}"><p>It is ${w}.</p></div><div style="height:300px"></div></section>`).join(''),
  `.w0{visibility:hidden}.w1{clip-path:inset(0 100% 0 0)}.w2{max-height:0;overflow:hidden}.w3 p{display:none}.w4{content-visibility:hidden}.w5{filter:blur(20px)}.w6{transform:scale(0)}.w7{transform:translateX(-200vw)}
.arrived{visibility:visible;clip-path:none;max-height:none;content-visibility:visible;filter:none;transform:none}.arrived p{display:block}section{overflow:hidden}`, `${ARRIVE} setTimeout(() => document.querySelectorAll('.zq').forEach(e => e.classList.add('arrived')), 400);`),
  // what a visitor does not see
  '/quiet/': page('Quiet', `<header><nav id="full">Full menu here</nav><button id="burger" aria-expanded="false" aria-haspopup="menu">Menu</button><div id="tap">Tap menu words</div></header>
<section class="zq"><h1>Quiet page heading</h1><p>Words that show by script.</p><p class="sr">Only for screen readers</p><p class="paper">Only on paper</p></section>
<form><input name="name"><div style="position:absolute;left:-9999px"><label>Leave this empty <input name="trap"></label></div></form>
<dialog>Dialog words</dialog><div role="dialog" class="pop" style="display:none">Popup words</div><div id="cookie-bar">We use cookies here</div><div id="small">For phones alone</div>`,
  '.zq{opacity:0}.zq.arrived{opacity:1}#tap{display:none}#tap.open{display:block}#burger{display:none}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.paper{display:none}#cookie-bar{display:none;position:fixed;bottom:0}#cookie-bar.on{display:block}#small{display:none}@media print{.paper{display:block}}@media (max-width:767px){#full{display:none}#burger,#small{display:block}}',
  `${ARRIVE} document.getElementById('burger').onclick = () => document.getElementById('tap').classList.toggle('open'); setTimeout(() => document.getElementById('cookie-bar').classList.add('on'), 100);`),
  // an accordion, tabs and a slider
  '/open/': page('Open', `<section><h2>Questions</h2><button class="q" aria-expanded="false" aria-controls="a1">Do you take dogs?</button><div id="a1" class="a">Dogs are welcome in every room.</div></section>
<section><div role="tablist"><button role="tab" aria-selected="true" aria-controls="t1">Summer</button><button role="tab" aria-selected="false" aria-controls="t2">Winter</button></div><div id="t1" class="t on">Summer costs more.</div><div id="t2" class="t">Winter costs less.</div></section>
<section><div class="swiper"><div class="swiper-wrapper">${[1, 2, 3].map(n => `<div class="swiper-slide"><p>Slide number ${n}</p><img src="/pics/g${n}.svg" alt=""></div>`).join('')}</div></div></section>`,
  '.a{display:none}.a.on{display:block}.t{display:none}.t.on{display:block}.swiper{overflow:hidden;width:600px;max-width:100%}.swiper-slide{opacity:0}.ready .swiper-wrapper{display:flex}.ready .swiper-slide{flex:0 0 100%;opacity:1}',
  `document.querySelector('.q').onclick = (e) => { const on = document.getElementById('a1').classList.toggle('on'); e.target.setAttribute('aria-expanded', on); };
document.querySelectorAll('[role=tab]').forEach(t => t.onclick = () => { document.querySelectorAll('[role=tab]').forEach(o => { o.setAttribute('aria-selected', o === t); document.getElementById(o.getAttribute('aria-controls')).classList.toggle('on', o === t); }); });
document.querySelector('.swiper').classList.add('ready');`),
  // one layout sent for each width: the script keeps the one that fits, in the same element
  '/each/': page('Each', '<div id="v"><div class="layout for-wide"><p class="zz">Laid out for a computer</p></div><div class="layout for-phone"><p class="zz">Laid out for a phone</p></div></div>',
    '.zz{opacity:0}@media (max-width:767px){.for-wide{display:none}}@media (min-width:768px){.for-phone{display:none}}',
    `const v = document.getElementById('v'), one = v.children[0]; v.children[1].remove();
const fit = () => { const wide = innerWidth > 767; one.className = 'layout ' + (wide ? 'for-wide' : 'for-phone'); one.innerHTML = '<p class="zz" style="opacity: 1">Laid out for a ' + (wide ? 'computer' : 'phone') + '</p>'; }; fit(); addEventListener('resize', fit);`),
  // nothing to mend
  '/still/': page('Still', '<section><h1>A page without tricks</h1><p>It came out right before and comes out the same now.</p></section>'),
};

let site, asked = [];
const looks = {};
/** The words and pictures a visitor of the finished copy sees at each width. */
async function look(dir, href, checker) {
  const stamped = stampPage(readFileSync(path.join(dir, href, 'index.html'), 'utf8'));
  const r = await checker.copy(stamped, href);
  const at = (w) => ({ words: Object.values(r[w].parts).filter(p => p.see === 2).map(p => p.words).join(' '), pictures: Object.values(r[w].parts).filter(p => p.see === 2 && (p.kind === 'picture' || p.bg)).length, cover: r[w].cover, locked: r[w].locked });
  return { wide: at('wide'), narrow: at('narrow') };
}
const run = (args, cwd = process.cwd()) => new Promise((resolve) => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../cli/index.mjs', import.meta.url)), 'rescue', ...args], { cwd, env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0' } });
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  child.on('close', code => resolve({ code, out }));
});

/** The site is copied three times, once for all the tests below: with the small scripts, without them, and not compared. */
let made = null;
const ready = () => (made ||= (async () => {
  await new Promise(resolve => {
    const server = http.createServer((req, res) => {
      let p = new URL(req.url, 'http://x').pathname;
      if (SITE[`${p}/`]) p += '/';
      asked.push(p);
      const pic = /^\/pics\/\w+\.svg$/.test(p);
      if (!SITE[p] && !pic) { res.writeHead(404).end('no'); return; }
      res.writeHead(200, { 'content-type': pic ? 'image/svg+xml' : 'text/html; charset=utf-8' });
      res.end(pic ? svg('#468') : SITE[p]);
    }).listen(0, '127.0.0.1', () => { site = { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections?.(); server.close(); } }; resolve(); });
  });
  for (const [name, more] of [['with', ['--menu-shim']], ['without', []], ['unchecked', ['--no-check']]]) {
    const dir = path.join(TMP, name), r = await run([site.url, `--out=${dir}`, '--delay=0', ...more]);
    assert.equal(r.code, 0, r.out);
    if (process.env.KILN_SAY) console.log(r.out);
    looks[name] = { dir, out: r.out };
  }
  for (const n of ['with', 'without', 'unchecked']) {
    const checker = await openChecker({ out: looks[n].dir });
    assert.ok(!checker.error, checker.error);
    try { for (const href of n === 'unchecked' ? ['/', '/still/'] : Object.keys(SITE)) looks[n][href] = await look(looks[n].dir, href, checker); }
    finally { await checker.close(); }
  }
})());
after(() => site?.close());

test('visible, in a browser: the fault these tests are for is there without the comparing', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  assert.ok(!looks.unchecked['/'].wide.words.includes('Faded in heading'));
  assert.ok(looks.unchecked['/'].wide.pictures < 2);
});

test('visible, in a browser: a made-up reveal class, a script\'s gallery, late pictures and a loading screen', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  for (const w of ['wide', 'narrow']) {
    const l = looks.with['/'][w];
    for (const words of ['The first words', 'Faded in heading', 'Words that fade in as the page scrolls.', 'The quietest week of our year.', '1,204']) assert.ok(l.words.includes(words), `${words} at ${w}`);
    assert.ok(!l.words.includes('Just a moment'));
    assert.deepEqual([l.pictures, l.cover, l.locked], [7, null, false], w);
  }
  const html = readFileSync(path.join(looks.with.dir, 'index.html'), 'utf8');
  assert.ok(!html.includes('data-kx') && !html.includes(site.url), 'no numbers and no address of the old site are left');
  assert.equal((html.match(/<img[^>]+src="\/?assets\/rescued\//g) || []).length, 6, 'the pictures are in the copy');
});

test('visible, in a browser: every way of hiding a part until it is reached', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  for (const w of ['wide', 'narrow']) for (const how of ['by visibility', 'by clip path', 'by its height', 'by display', 'by content visibility', 'by blur', 'by its size', 'from the side']) {
    assert.ok(looks.with['/ways/'][w].words.includes(`It is seen ${how}.`), `${how} at ${w}`);
  }
});

test('visible, in a browser: what the visitor did not see stays out of sight', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  for (const n of ['with', 'without']) for (const w of ['wide', 'narrow']) {
    const l = looks[n]['/quiet/'][w].words;
    assert.ok(l.includes('Quiet page heading') && l.includes('Words that show by script.'), w);
    for (const words of ['Tap menu words', 'Only on paper', 'Leave this empty', 'Dialog words', 'Popup words', 'We use cookies here']) assert.ok(!l.includes(words), `${words} at ${w}`);
    assert.equal(l.includes('Full menu here'), w === 'wide');
    assert.equal(l.includes('For phones alone'), w === 'narrow');
  }
  const html = readFileSync(path.join(looks.with.dir, 'quiet/index.html'), 'utf8');
  assert.match(html, /<p class="sr"[^>]*>Only for screen readers<\/p>/);
});

test('visible, in a browser: tabs and an accordion open in the copy, and a slider is a row of slides', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  const w = looks.with['/open/'].wide.words;
  assert.ok(w.includes('Summer costs more.') && w.includes('Slide number 1') && w.includes('Slide number 3'));
  assert.ok(!w.includes('Dogs are welcome') && !w.includes('Winter costs less.'), 'shut until it is pressed');
  const all = looks.without['/open/'].wide.words;
  assert.ok(all.includes('Dogs are welcome in every room.') && all.includes('Winter costs less.'), 'without a script in the copy they stand open');
  assert.ok(existsSync(path.join(looks.with.dir, 'assets/kiln-open.js')) && !existsSync(path.join(looks.without.dir, 'assets/kiln-open.js')));
  const b = await pw.chromium.launch({ executablePath: browser.path, headless: true });
  try {
    const p = await b.newPage();
    await p.route('**/*', (route) => { const u = new URL(route.request().url()).pathname, f = path.join(looks.with.dir, u.endsWith('/') ? u + 'index.html' : u); return existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' }); });
    await p.goto('http://copy.kiln.invalid/open/');
    await p.click('text=Do you take dogs?');
    assert.ok(await p.isVisible('text=Dogs are welcome in every room.'));
    await p.click('text=Do you take dogs?');
    assert.ok(!await p.isVisible('text=Dogs are welcome in every room.'));
    await p.click('text=Winter >> nth=0');
    assert.ok(await p.isVisible('text=Winter costs less.'));
    assert.ok(!await p.isVisible('text=Summer costs more.'));
  } finally { await b.close(); }
});

test('visible, in a browser: a page sent with a layout for each width shows each at its own width only', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  const l = looks.with['/each/'];
  assert.deepEqual(['wide', 'narrow'].map(w => [l[w].words.includes('for a computer'), l[w].words.includes('for a phone')]), [[true, false], [false, true]]);
});

test('visible, in a browser: a page with nothing to mend is written as it was', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  const [now, was] = ['with', 'unchecked'].map(n => readFileSync(path.join(looks[n].dir, 'still/index.html'), 'utf8').replace(/<script[^>]*kiln-[^>]*><\/script>|<link[^>]*rescued[^>]*>/g, ''));
  assert.equal(now, was);
  assert.match(looks.with.out + readFileSync(path.join(looks.with.dir, 'RESCUE-REPORT.md'), 'utf8'), /all 6 pages were opened in a browser beside the old one/);
});

test('visible, in a browser: a folder named from where the command runs (--out=site) is compared like any other, and no picture that came across is called missing', { skip: SKIP, timeout: 240000 }, async () => {
  await ready();
  const r = await run([site.url, '--out=beside', '--delay=0', '--menu-shim'], TMP);
  assert.equal(r.code, 0, r.out);
  const report = readFileSync(path.join(TMP, 'beside', 'RESCUE-REPORT.md'), 'utf8');
  assert.ok(!/did not come across|do not show/.test(report), report);
  // (three pages are looked at side by side, and a rule is named s1, s2... by the page that needed it first: the names may change places from run to run)
  const page = (...at) => { const names = []; return readFileSync(path.join(...at, 'index.html'), 'utf8').replace(/(?<=data-kiln-shown=")[^"]*/g, v => v.split(' ').map(n => { if (!names.includes(n)) names.push(n); return `rule ${names.indexOf(n) + 1}`; }).join(' ')); };
  for (const href of ['', 'still/']) assert.equal(page(TMP, 'beside', href), page(looks.with.dir, href), 'the same pages as with the folder named in full');
});

// ─── what moves, and what changes as the page is scrolled (cli/moves.mjs) ─────

const says = (n) => ['The quietest week of our whole year, and the best bread.', 'We came for one night and stayed for three of them.', 'Our dog has asked to go back there ever since May.', 'The lake was warm and the people were warmer still.'][n];
const LONG = Array.from({ length: 7 }, (_, n) => `<section><h2>Part ${n + 1}</h2><p>Some words that say what part ${n + 1} of the page is about.</p></section>`).join('');
const TURN = `const go = (list, i) => list.forEach((e, j) => e.classList.toggle('on', j === i));`;
const HERO = `<div class="hero"><h1>Over the picture</h1></div>`, BAR = `.hero{height:500px;background:#234;color:#fff;padding-top:100px}.bar{position:fixed;top:0;left:0;right:0;height:60px;z-index:5;transition:all .3s}.bar a{color:#fff;margin:20px;line-height:60px}`, LINKS = '<a href="/">Start here</a><a href="/arrows/">Rooms</a>';
const MOVES = {
  '/': page('Moves', `<p>${['timer', 'arrows', 'dots', 'fade', 'swap', 'calm', 'body', 'self', 'style', 'hard', 'more', 'widget', 'cycle', 'names', 'tabs', 'loop', 'leave', 'now', 'items', 'pair', 'wait', 'width', 'steps', 'once', 'bricks', 'tiles', 'sized'].map(x => `<a href="/${x}/">${x}</a>`).join(' ')}</p>`),
  // a script writes the reviews and the dots, and a timer changes them
  '/timer/': page('Timer', `<section class="t"><h2>Guests say</h2><div class="rv">Five stars from everybody who came</div><div id="stage" class="rv"></div><div id="dots"></div></section><section><h2>After it</h2><p>What follows the reviews on this page.</p></section>`,
    '#stage{position:relative;min-height:120px}.review{position:absolute;inset:0;opacity:0;transition:opacity .4s}.review.on{opacity:1;position:relative}#dots button{width:12px;height:12px;padding:0;border:0;background:#ccc}#dots button.on{background:#c00}',
    `${TURN} stage.innerHTML = ${JSON.stringify([0, 1, 2, 3].map(n => `<div class="review"><blockquote>${says(n)}</blockquote><cite>Guest ${n + 1}</cite></div>`).join(''))}; dots.innerHTML = '<button aria-label="1"></button>'.repeat(4);
let at = 0; const show = (i) => { at = i % 4; go(document.querySelectorAll('.review'), at); go(document.querySelectorAll('#dots button'), at); }; show(2); setInterval(() => show(at + 1), 6500);
dots.addEventListener('click', (e) => { const i = [...dots.children].indexOf(e.target); if (i >= 0) show(i); });`),
  // the parts are in the page; a heading and the arrows stand among them; nothing moves by itself
  '/arrows/': page('Arrows', `<section class="s"><h2>What they wrote</h2>${[0, 1, 2, 3].map(n => `<div class="say${n ? '' : ' on'}"${n ? ' aria-hidden="true"' : ''}><p>${says(n)}</p></div>`).join('')}<button class="p" aria-label="Previous">&lt;</button><button class="n" aria-label="Next">&gt;</button></section>${LONG}`,
    '.say{display:none;background:#eee;padding:20px}.say.on{display:block}',
    `${TURN} const l = document.querySelectorAll('.say'); let at = 0; document.querySelector('.n').onclick = () => go(l, at = (at + 1) % 4); document.querySelector('.p').onclick = () => go(l, at = (at + 3) % 4);`),
  // a strip of pictures moved by its transform, with dots
  '/dots/': page('Dots', `<section><h2>The house</h2><div class="win"><div class="strip">${[1, 2, 3].map(n => `<figure><img src="/pics/g${n}.svg" alt="room ${n}"><figcaption>Caption of picture ${n}</figcaption></figure>`).join('')}</div></div><ul class="d">${'<li></li>'.repeat(3)}</ul></section>`,
    '.win{overflow:hidden;max-width:600px}.strip{display:flex;transition:transform .5s}.strip figure{flex:0 0 100%;margin:0}.strip img{width:100%;height:240px}.d li{display:inline-block;width:14px;height:14px;background:#bbb;cursor:pointer}.d li.on{background:#000}',
    `${TURN} const d = [...document.querySelectorAll('.d li')]; go(d, 0); d.forEach((e, i) => e.onclick = () => { go(d, i); document.querySelector('.strip').style.transform = 'translateX(-' + i * 100 + '%)'; });`),
  // pictures that fade into each other behind words that stay
  '/fade/': page('Fade', `<div class="top"><div class="pics">${[1, 2, 3].map(n => `<div class="pic${n === 1 ? ' on' : ''}" style="background-image:url(/pics/f${n}.svg)"><span class="cap">Season number ${n} by the lake</span></div>`).join('')}</div><h1>Stay with us</h1></div>${LONG}`,
    '.top{position:relative;height:420px}.pics{position:absolute;inset:0}.pic{position:absolute;inset:0;background-size:cover;opacity:0;transition:opacity 1s}.pic.on{opacity:1}.cap{position:absolute;bottom:10px;left:10px}.top h1{position:relative;color:#fff}',
    `${TURN} let at = 0; const turn = () => { at = (at + 1) % 3; go(document.querySelectorAll('.pic'), at); setTimeout(turn, 5000); }; setTimeout(turn, 5000);`),
  // one box, and other words in it every few seconds
  '/swap/': page('Swap', `<section><h2>Kind words</h2><div class="card"><p class="q">${says(0)}</p><p class="w">Guest number 1</p></div></section>${LONG}`, '.card{padding:20px;background:#eee}',
    `const all = ${JSON.stringify([0, 1, 2].map(n => [says(n), `Guest named ${'ABC'[n]}`]))}; let at = 0; setInterval(() => { at = (at + 1) % 3; document.querySelector('.q').textContent = all[at][0]; document.querySelector('.w').textContent = all[at][1]; }, 4000);`),
  // what is no set: a clock, a counter, a word in a heading, a notice, an advert
  '/calm/': page('Calm', `<section><h1>We bake <span class="r"><b class="on">bread</b><b>cakes</b><b>pies</b></span></h1><p>It is <span id="clock">10:00:00</span> here.</p><p>Guests so far: <b id="n">12</b></p></section>
<div class="cookie-notice"><div class="c on">We use cookies for this site to work.</div><div class="c">We use cookies to count our visitors.</div></div><div class="adsbygoogle"><div class="c on">Buy a very good hat from us today.</div><div class="c">Buy a very good coat from us today.</div></div>${LONG}`,
    '.r b,.c{display:none}.r b.on{display:inline}.c.on{display:block}',
    `${TURN} let at = 0; setInterval(() => { at++; go(document.querySelectorAll('.r b'), at % 3); document.querySelectorAll('.cookie-notice, .adsbygoogle').forEach(x => go(x.querySelectorAll('.c'), at % 2)); clock.textContent = '10:00:0' + at % 10; n.textContent = 12 + at; }, 2000);`),
  // headers: changed by a class on <body>, by one of their own (and hidden on the way down), by their style, and in a way that cannot be written down
  '/body/': page('Body', `<header class="bar">${LINKS}</header>${HERO}${LONG}`, `${BAR} body.down .bar{background:#fff8e8}body.down .bar a{color:#222}`, `addEventListener('scroll', () => document.body.classList.toggle('down', scrollY > 40));`),
  '/self/': page('Self', `<header class="bar">${LINKS}</header>${HERO}${LONG}`, `${BAR} .bar.solid{background:#fff8e8}.bar.solid a{color:#222}.bar.away{transform:translateY(-100%)}`, `const b = document.querySelector('.bar'); let was = 0; addEventListener('scroll', () => { b.classList.toggle('solid', scrollY > 300); b.classList.toggle('away', scrollY > was && scrollY > 300); was = scrollY; });`),
  '/style/': page('Style', `<div class="bar" style="color: #fff">${LINKS}</div>${HERO}${LONG}`, `${BAR.replace('.bar a{color:#fff;', '.bar a{color:inherit;')}`, `const b = document.querySelector('.bar'); addEventListener('scroll', () => { b.style.background = scrollY > 100 ? '#fff8e8' : ''; b.style.color = scrollY > 100 ? '#222' : '#fff'; });`),
  '/hard/': page('Hard', `<header class="bar">${LINKS}</header>${HERO}${LONG}`, BAR, `const b = document.querySelector('.bar'); addEventListener('scroll', () => { const y = Math.min(1, scrollY / 900); b.style.background = 'rgba(255, 248, 232, ' + (y - scrollY / 1e6) + ')'; b.querySelectorAll('a').forEach(a => a.style.color = 'rgb(' + [1, 1, 1].map(() => Math.round(255 - 220 * y + scrollY / 1000)) + ')'); });`),
  // a button that shows more of the same: found, named and left as it is
  '/more/': page('More', `<section><h2>Our walks</h2><div class="walks">${[0, 1, 2, 3].map(n => `<div class="walk${n < 2 ? ' on' : ''}"><p>${says(n)}</p></div>`).join('')}</div><button class="m">Show the rest</button></section>`, '.walk{display:none}.walk.on{display:block}', `document.querySelector('.m').onclick = () => document.querySelectorAll('.walk').forEach(e => e.classList.add('on'));`),
  // a review widget: the reviews, and the style sheet that makes cards of them, both come from its script
  '/widget/': page('Widget', `<section><h2>Reviews</h2><div class="w"></div></section>${LONG}`, '',
    `const s = document.createElement('style'); s.textContent = '.wg-in{overflow:hidden;width:600px;max-width:100%}.wg-row{display:flex;transition:transform .4s}.wg{flex:0 0 100%;box-sizing:border-box;padding:24px;background:#dfe8d8}.wg p{font-size:19px}.never-there{color:red}'; document.head.append(s);
document.querySelector('.w').innerHTML = '<div class="wg-in"><div class="wg-row">' + ${JSON.stringify([0, 1, 2, 3].map(n => `<div class="wg"><p>${says(n)}</p></div>`).join(''))} + '</div></div>'; let at = 0; setInterval(() => { at = (at + 1) % 4; document.querySelector('.wg-row').style.transform = 'translateX(-' + at * 100 + '%)'; }, 5000);`),
  // a slider that puts a hidden double of the tallest part first, to keep the height
  '/cycle/': page('Cycle', `<section><h2>Letters we got</h2><div class="cy">${[0, 1, 2, 3].map(n => `<div class="sl"><p>${says(n)}</p></div>`).join('')}</div></section>${LONG}`, '.cy{position:relative}.sl{background:#eee;padding:20px}',
    `const box = document.querySelector('.cy'), l = [...box.children], d = l[2].cloneNode(true); d.style.visibility = 'hidden'; d.classList.add('sentinel'); box.prepend(d); let at = 0;
const show = () => l.forEach((e, i) => { e.style.cssText = 'position:absolute;left:0;top:0;width:100%;box-sizing:border-box;visibility:' + (i === at ? 'visible' : 'hidden') + ';display:' + (i === at ? 'block' : 'none'); }); show(); setInterval(() => { at = (at + 1) % 4; show(); }, 5000);`),
  // tabs: four buttons with names, each in a list item, and a part of the page for each
  '/tabs/': page('Tabs', `<section><h2>What we cook</h2><ul class="tl">${['Starters', 'Breakfast', 'Lunch', 'Dinner'].map((t, n) => `<li><button class="tb${n ? '' : ' on'}" data-bs-target="#dish${n}">${t}</button></li>`).join('')}</ul><div class="tc">${[0, 1, 2, 3].map(n => `<div class="tp${n ? '' : ' on'}" id="dish${n}"><h3>Plate ${n}</h3><p>${says(n)}</p></div>`).join('')}</div></section>${LONG}`,
    '.tl{display:flex;list-style:none}.tp{display:none}.tp.on{display:block}.tb.on{font-weight:bold}', `${TURN} const b = [...document.querySelectorAll('.tb')]; b.forEach((x, i) => x.onclick = () => { go(b, i); go(document.querySelectorAll('.tp'), i); });`),
  // a slider that goes round and moves its slides about to do so
  '/loop/': page('Loop', `<section><h2>Letters we got</h2><div class="lw"><div class="lt">${[0, 1, 2, 3].map(n => `<div class="ls"><p>${says(n)}</p><b>Guest ${n + 1}</b></div>`).join('')}</div></div></section>${LONG}`,
    '.lw{overflow:hidden}.lt{display:flex;transform:translateX(-100%)}.ls{flex:0 0 100%;box-sizing:border-box;padding:20px;background:#eee}', `const t = document.querySelector('.lt'); setInterval(() => t.append(t.firstElementChild), 4000);`),
  // buttons that go to another page, beside parts that take turns; and a part further down that fades in
  '/wait/': page('Wait', `<style>@keyframes hold { 0%, 99% { opacity: 0; } } @keyframes rise { 0% { opacity: 0; } 90% { opacity: 0; } to { opacity: 1; } }
    .held { animation: hold 2s; } body[data-go] .held { animation: none; } .own { animation: rise 1s both; }</style><section class="held"><h2>What waits</h2><p>Out of sight until the script has started.</p></section><p class="own">It comes up by itself on the old site too.</p><script>document.body.dataset.go = 1;</script>`),
  '/width/': page('Width', `<section><figure class="side"><img src="/pics/a.svg" alt="" width="600" height="300"><figcaption><h2>Beside it on a computer</h2><p>Under it on a phone, because a script says that the page is narrow.</p></figcaption></figure><p class="sized">Words whose size a script reckons.</p></section><section class="grid">${'<img src="/pics/b.svg" alt="" width="300" height="300">'.repeat(3)}</section><section class="count"><p>One</p><p>Two</p></section>`,
    '.side:not(.narrow-look){display:flex}.side:not(.narrow-look)>*{width:50%}.side img{height:auto}.side.narrow-look img{width:100%}.sized{font-size:calc(var(--share, 4) * 10px)}.grid{display:grid}.grid img{width:100%;height:auto}.count p{width:100%;float:left}.count[data-stand="2"] p{width:50%}', `const g = document.querySelector('.grid'); g.style.gridTemplateColumns = 'repeat(3, 1fr)'; document.querySelector('.count').dataset.stand = 2; document.querySelector('.sized').style.cssText = '--share: 1.6; --seen-at: ' + innerWidth + 'px'; const f = document.querySelector('.side'), set = () => f.classList.toggle('narrow-look', f.offsetWidth < 600); set(); addEventListener('resize', set);`),
  '/steps/': page('Steps', `<section class="row">${['Birmingham', 'Wolverhampton', 'Southampton', 'Peterborough', 'Middlesbrough'].map(t => `<div class="card">${t}</div>`).join('')}</section><section class="side"><figure><img src="/pics/a.svg" alt="" width="600" height="300"></figure><p>Beside the picture on a big window only, for as long as the script says that it is one.</p></section>`,
    '.row{display:grid;gap:16px;grid-template-columns:repeat(var(--n,1),minmax(230px,1fr))}.card{background:#eee;padding:20px 12px;font-size:20px}.side figure{margin:0}.side img{max-width:100%;height:auto}.roomy .side{display:flex}.roomy .side>*{flex:0 0 560px}', `const say = () => { const w = innerWidth; document.querySelector('.row').style.setProperty('--n', w > 1300 ? 5 : w > 1150 ? 4 : w > 700 ? 2 : 1); document.body.classList.toggle('roomy', w > 1150); document.body.classList.toggle('handy', w <= 1150); }; say(); addEventListener('resize', say);`),
  '/once/': page('Once', `<section class="row">${['Rye', 'Oat', 'Malt', 'Barley', 'Spelt'].map(t => `<div class="card">${t} loaf, baked every day but Monday</div>`).join('')}</section><section class="pair"><p>Beside the other on a computer.</p><p>Under it on a phone.</p></section>`,
    '.row{display:grid;gap:16px}.card{background:#eee;padding:20px 12px;min-width:180px}.wide-look .pair{display:flex;gap:20px}.wide-look .pair p{flex:0 0 420px}', `const w = innerWidth; document.querySelector('.row').style.gridTemplateColumns = 'repeat(' + (w > 1200 ? 5 : w > 700 ? 2 : 1) + ', 1fr)'; if (w > 1200) document.body.classList.add('wide-look');`),
  '/sized/': page('Sized', `<div class="wall">${[260, 0, 210, 260, 0, 230].map((h) => (h ? `<a class="tile" href="/tiles/" aria-label="A picture" data-h="${h}" style="background-image:url('/pics/c.svg')"></a>` : '<div class="tile"><p>Words on a tile, two lines or three of them in all.</p></div>')).join('')}</div><p>What comes after.</p>`,
    '.wall{position:relative}.tile{position:absolute;box-sizing:border-box;background-size:cover;background-color:#eee}',
    `const lay = () => { const wall = document.querySelector('.wall'), n = wall.clientWidth > 700 ? 3 : 1, g = 16, w = (wall.clientWidth - g * (n - 1)) / n, at = Array(n).fill(0); for (const f of wall.children) { f.style.width = w + 'px'; if (f.dataset.h) f.style.height = f.dataset.h + 'px'; const i = at.indexOf(Math.min(...at)); f.style.left = i * (w + g) + 'px'; f.style.top = at[i] + 'px'; at[i] += f.offsetHeight + g; } wall.style.height = Math.max(...at) - g + 'px'; }; addEventListener('load', lay); addEventListener('resize', lay);`),
  '/tiles/': page('Tiles', `<div class="wall">${[260, 150, 210, 260, 180].map((h, i) => `<div class="tile" style="position:absolute;height:${h}px${i % 2 ? '' : ";background-image:url('/pics/c.svg')"}">${i % 2 ? '<p>Words on a tile, two lines or three of them in all.</p>' : ''}</div>`).join('')}</div><p>What comes after.</p>`,
    '.wall{position:relative}.tile{padding:14px;box-sizing:border-box;background-size:cover;background-color:#eee}',
    `const lay = () => { const wall = document.querySelector('.wall'), n = wall.clientWidth > 700 ? 3 : 1, g = 16, w = (wall.clientWidth - g * (n - 1)) / n, at = Array(n).fill(0); for (const f of wall.children) { f.style.width = w + 'px'; const i = at.indexOf(Math.min(...at)); f.style.left = i * (w + g) + 'px'; f.style.top = at[i] + 'px'; at[i] += f.offsetHeight + g; } wall.style.height = Math.max(...at) - g + 'px'; }; addEventListener('load', lay); addEventListener('resize', lay);`),
  '/bricks/': page('Bricks', `<section><h2>Same height</h2><div class="wall one">${[0, 1, 2, 3].map(() => '<figure style="position:absolute"><img src="/pics/c.svg" alt="" width="300" height="200"></figure>').join('')}</div></section>
      <section><h2>Bricks</h2><div class="wall two">${[200, 120, 260, 160, 220].map(h => `<figure style="position:absolute"><img src="/pics/d.svg" alt="" width="300" height="${h}" style="aspect-ratio:300/${h}"></figure>`).join('')}</div></section><p>What comes after the walls.</p>`,
    '.wall{position:relative;width:100%}.wall figure{margin:0;width:200px}.wall img{display:block;width:100%;height:auto}',
    `const lay = () => { for (const wall of document.querySelectorAll('.wall')) { const n = wall.clientWidth > 700 ? 4 : 2, g = 16, w = (wall.clientWidth - g * (n - 1)) / n, at = Array(n).fill(0); for (const f of wall.children) { f.style.width = w + 'px'; const i = at.indexOf(Math.min(...at)); f.style.transform = 'translate3d(' + i * (w + g) + 'px,' + at[i] + 'px,0)'; at[i] += f.offsetHeight + g; } wall.style.height = Math.max(...at) - g + 'px'; } }; addEventListener('load', lay); addEventListener('resize', lay);`),
  '/leave/': page('Leave', `<section class="s"><h2>What they wrote</h2>${[0, 1, 2].map(n => `<div class="say${n ? '' : ' on'}"><p>${says(n)}</p></div>`).join('')}<a href="/arrows/"><button class="all">View all</button></a><button class="away">More of it</button><button class="n" aria-label="Next">&gt;</button></section>${LONG}<section class="late"><h2>Further down</h2><p>This part fades in when it is reached.</p></section>`,
    '.say{display:none;background:#eee;padding:20px}.say.on{display:block}.late{opacity:0}.late.in{opacity:1}', `${TURN} const l = document.querySelectorAll('.say'); let at = 0; document.querySelector('.n').onclick = () => go(l, at = (at + 1) % 3); document.querySelector('.away').onclick = () => { location.href = '/dots/'; };
new IntersectionObserver(e => e.forEach(x => x.isIntersecting && x.target.classList.add('in'))).observe(document.querySelector('.late'));`),
  // lines that are true for one visitor or for this minute
  '/now/': page('Now', `<section><h2>Come in</h2><div class="live"><p>We bake bread and cakes every day of the week</p></div></section>${LONG}`, '.live{padding:20px;background:#eee}',
    `const l = ['Five folks have this room in their basket', 'Somebody in Atlanta booked this an hour ago', 'Good evening, visitor from Atlanta, come in']; let i = 0; const p = document.querySelector('.live p'); setInterval(() => { p.textContent = l[i++ % 3]; }, 3000);`),
  // dots that stand each in a list item, and the item wears the look of the lit one
  '/items/': page('Items', `<section><h2>Rooms</h2><div class="pics">${[0, 1, 2].map(n => `<div class="say${n ? '' : ' on'}"><p>${says(n)}</p></div>`).join('')}</div><ul class="dl">${[1, 2, 3].map(n => `<li class="${n === 1 ? 'lit' : 'dim'}"><button aria-label="${n}"></button></li>`).join('')}</ul></section>${LONG}`,
    '.say{display:none;background:#eee;padding:20px}.say.on{display:block}.dl{display:flex;list-style:none}.dl button{width:14px;height:14px;padding:0;border:0;background:#ccc}.dl .lit button{background:#c00}',
    `${TURN} const l = document.querySelectorAll('.pics .say'), d = [...document.querySelectorAll('.dl li')]; d.forEach((x, i) => x.firstChild.onclick = () => { go(l, i); d.forEach((y, j) => { y.className = j === i ? 'lit' : 'dim'; }); });`),
  // two parts and two arrows
  '/pair/': page('Pair', `<section class="s"><h2>What they wrote</h2>${[0, 1].map(n => `<div class="say${n ? '' : ' on'}"><p>${says(n)}</p></div>`).join('')}<button class="p" aria-label="Previous">&lt;</button><button class="n" aria-label="Next">&gt;</button></section>${LONG}`,
    '.say{display:none;background:#eee;padding:20px}.say.on{display:block}', `${TURN} const l = document.querySelectorAll('.say'); let at = 0; for (const c of ['.p', '.n']) document.querySelector(c).onclick = () => go(l, at = 1 - at);`),
  // one name over the picture, another once the page is scrolled
  '/names/': page('Names', `<header class="bar">${LINKS}<b class="n1">First name</b><b class="n2">Second name</b></header>${HERO}${LONG}`, `${BAR} .n1{color:#fff}.n2{color:#222}.bar.solid{background:#fff8e8}.bar.solid a{color:#222}`,
    `const b = document.querySelector('.bar'), set = () => { const on = scrollY > 80; b.classList.toggle('solid', on); b.querySelector('.n1').style.display = on ? 'none' : 'inline'; b.querySelector('.n2').style.display = on ? 'inline' : 'none'; }; set(); addEventListener('scroll', set);`),
};
for (const k of Object.keys(MOVES)) MOVES[k] = MOVES[k].replace(/<p><a href="\/">Home[\s\S]*?<\/p>/, '<p><a href="/">Home</a></p>');
const SETS = { timer: 4, arrows: 4, dots: 3, fade: 3, swap: 3, widget: 4, cycle: 4 };
let moved = null, shut = null;
after(() => shut?.());
const watched = () => (moved ||= (async () => {
  const server = http.createServer((req, res) => {
    let p = new URL(req.url, 'http://x').pathname;
    if (MOVES[`${p}/`]) p += '/';
    const pic = /^\/pics\/\w+\.svg$/.test(p);
    if (!MOVES[p] && !pic) { res.writeHead(404).end('no'); return; }
    res.writeHead(200, { 'content-type': pic ? 'image/svg+xml' : 'text/html; charset=utf-8' }).end(pic ? svg('#468') : MOVES[p]);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`, b = await pw.chromium.launch({ executablePath: browser.path, headless: true }), out = { url };
  shut = async () => { await b.close(); server.closeAllConnections?.(); server.close(); };
  await Promise.all([['shim', ['--menu-shim']], ['bare', []], ['unchecked', ['--no-check']]].map(async ([name, more]) => {
    const dir = path.join(TMP, `moves-${name}`), r = await run([url, `--out=${dir}`, '--delay=0', ...more]);
    assert.equal(r.code, 0, r.out);
    if (process.env.KILN_SAY) console.log(r.out);
    out[name] = { dir, out: r.out, report: readFileSync(path.join(dir, 'RESCUE-REPORT.md'), 'utf8') };
  }));
  /** A page of the original ("old") or of a copy, open at a width. */
  out.open = async (which, href, width) => {
    const p = await b.newPage({ viewport: { width, height: width > 700 ? 900 : 844 } });
    if (which !== 'old') await p.route('**/*', (route) => { const u = new URL(route.request().url()).pathname, f = path.join(out[which].dir, u.endsWith('/') ? u + 'index.html' : u); return existsSync(f) && !/kiln(-editor|-features|-config)?\.js$/.test(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' }); });
    await p.goto((which === 'old' ? url : 'http://copy.kiln.invalid') + href);
    return p;
  };
  return out;
})());
/** The bar at a place of the page: does it stay in sight, its ground, its ink. */
const barAt = (p, y) => p.evaluate(async (to) => { scrollTo(0, Math.max(0, to + 200)); await new Promise(r => setTimeout(r, 60)); scrollTo(0, to); await new Promise(r => setTimeout(r, 450)); const e = document.querySelector('.bar'), r = e.getBoundingClientRect(); return { seen: r.bottom > 5, ground: getComputedStyle(e).backgroundColor.replace(/^rgba\(.*, 0\)$/, 'none'), ink: getComputedStyle(e.querySelector('a')).color }; }, y);

test('moves, in a browser: parts that take turns by a timer, by arrows, by dots, fading, sliding or not displayed stand in a row that is moved by hand, and none lies over another', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const which of ['shim', 'bare']) for (const [name, n] of Object.entries(SETS)) for (const width of [1440, 390]) {
    const p = await m.open(which, `/${name}/`, width), at = `${name} at ${width}, ${which}`;
    const got = await p.evaluate(() => {
      const row = document.querySelector('[data-kiln-row]');
      if (!row) return null;
      const r = row.getBoundingClientRect(), box = (e) => { const x = e.getBoundingClientRect(); return [Math.round(x.left), Math.round(x.right), Math.round(x.top), Math.round(x.bottom)]; };
      const next = row.closest('section, .top').nextElementSibling;
      const words = (s) => [...s.querySelectorAll('p, blockquote, figcaption, .cap')].filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map(e => e.textContent).join(' ');
      const out = { slides: [...row.children].map(s => ({ box: box(s), words: words(s) })), wide: r.width, room: document.documentElement.clientWidth, page: document.documentElement.scrollWidth, bottom: r.bottom, next: next?.tagName === 'SECTION' ? next.getBoundingClientRect().top : 1e9, moves: row.scrollWidth > row.clientWidth };
      row.scrollLeft = 1e6; out.end = box(row.lastElementChild); out.edge = r.right; return out;
    });
    assert.ok(got, `no row: ${at}`);
    assert.equal(got.slides.length, n, at);
    assert.equal(new Set(got.slides.map(s => s.words)).size, n, `each with its own words: ${at}`);
    assert.ok(got.slides.every(s => s.words.length > 10 && s.box[1] - s.box[0] > 200 && s.box[3] - s.box[2] > 20), `${at} ${JSON.stringify(got)}`);
    got.slides.forEach((s, i) => { if (i) assert.ok(s.box[0] >= got.slides[i - 1].box[1] - 1, `over each other: ${at}`); });
    assert.ok(got.moves && got.end[1] <= got.edge + 45 && got.bottom <= got.next + 1 && got.page <= got.room, `${at} ${JSON.stringify(got)}`);
    await p.close();
  }
  const p = await m.open('bare', '/widget/', 1440);
  assert.deepEqual(await p.$$eval('.wg', l => l.map(e => getComputedStyle(e).backgroundColor + getComputedStyle(e.firstChild).fontSize)), Array(4).fill('rgb(223, 232, 216)19px'), 'the look a script gave them comes along');
  await p.close();
  assert.ok(!/never-there/.test(readFileSync(path.join(m.bare.dir, 'widget/index.html'), 'utf8')), 'and nothing else of its style sheet');
  const html = readFileSync(path.join(m.shim.dir, 'arrows/index.html'), 'utf8');
  assert.ok(!html.includes('aria-hidden') && !/data-kx/.test(html), 'a slide that can be reached is not hidden from a screen reader');
  assert.match(readFileSync(path.join(m.unchecked.dir, 'arrows/index.html'), 'utf8'), /aria-hidden/);
});

test('moves, in a browser: the arrows and dots of the old site move the row, with the small script', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), at = (p) => p.evaluate(() => { const r = document.querySelector('[data-kiln-row]'), x = r.getBoundingClientRect().left; return [...r.children].findIndex(s => Math.abs(s.getBoundingClientRect().left - x) < 60); });
  for (const width of [1440, 390]) {
    let p = await m.open('shim', '/arrows/', width);
    await p.click('.n'); await p.waitForTimeout(700); assert.equal(await at(p), 1);
    await p.click('.p'); await p.waitForTimeout(700); assert.equal(await at(p), 0);
    assert.ok(await p.isVisible('text=What they wrote'));
    await p.close();
    for (const [href, dot] of [['/dots/', '.d li'], ['/timer/', '#dots button']]) {
      p = await m.open('shim', href, width);
      await p.click(`${dot} >> nth=2`); await p.waitForTimeout(800);
      assert.equal(await at(p), 2, `${href} at ${width}`);
      assert.deepEqual(await p.$$eval(dot, l => l.map(e => e.classList.contains('on'))).then(l => l.indexOf(true)), 2, 'the dot of the part that shows is the lit one');
      await p.close();
    }
  }
  assert.ok(!readFileSync(path.join(m.bare.dir, 'timer/index.html'), 'utf8').includes('<button'), 'no dead dots without the script');
});

test('moves, in a browser: a clock, a counter, a word that changes in a heading, a notice and an advert are left as they are', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), body = (n) => readFileSync(path.join(m[n].dir, 'calm/index.html'), 'utf8').replace(/<script[^>]*kiln[^>]*><\/script>\s*/g, '').replace(/10:00:0\d|<b id="n">\d+/g, '');
  assert.equal(body('shim'), body('unchecked'));
  assert.ok(!/the page \/calm\//.test(m.shim.report), m.shim.report);
});

test('moves, in a browser: a header that turns solid once the page is scrolled does so in the copy, and back again at the top', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const name of ['body', 'self', 'style']) for (const width of [1440, 390]) {
    const old = await m.open('old', `/${name}/`, width), now = await m.open('shim', `/${name}/`, width);
    for (const y of [0, name === 'self' ? 200 : 20, name === 'self' ? 360 : 160, 1100, 0]) assert.deepEqual(await barAt(now, y), await barAt(old, y), `${name} at ${width}, ${y} down`);
    await old.close(); await now.close();
  }
  assert.ok(!/addEventListener\('scroll'/.test(readFileSync(path.join(m.shim.dir, 'body/index.html'), 'utf8')));
});

test('moves, in a browser: a header whose change cannot be written down, or a copy without the script, scrolls away with the page and looks the same at the top', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const [which, names] of [['shim', ['hard']], ['bare', ['body', 'self', 'style', 'hard']]]) for (const name of names) for (const width of [1440, 390]) {
    const old = await m.open('old', `/${name}/`, width), now = await m.open(which, `/${name}/`, width);
    assert.deepEqual(await barAt(now, 0), await barAt(old, 0), `${name} at ${width}, ${which}`);
    assert.equal((await barAt(now, 1100)).seen, false, `${name} at ${width}, ${which}`);
    await old.close(); await now.close();
  }
  assert.match(m.shim.report, /the bar at the top of the page \/hard\/ stays in sight on the old site/i);
});

test('moves, in a browser: a header that has another name once the page is scrolled has it in the copy, and only then', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), names = (p, y) => p.evaluate(async (to) => { scrollTo(0, to + 100); await new Promise(r => setTimeout(r, 60)); scrollTo(0, to); await new Promise(r => setTimeout(r, 450)); return [...document.querySelectorAll('.bar b')].filter(e => e.checkVisibility()).map(e => e.textContent); }, y);
  for (const width of [1440, 390]) {
    const old = await m.open('old', '/names/', width), now = await m.open('shim', '/names/', width), bare = await m.open('bare', '/names/', width);
    for (const y of [0, 400, 0]) assert.deepEqual(await names(now, y), await names(old, y), `${width}, ${y} down`);
    assert.deepEqual(await names(bare, 0), ['First name'], `${width}, without the script`);
    for (const p of [old, now, bare]) await p.close();
  }
});

test('moves, in a browser: tabs stay tabs, and each opens its own part', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const width of [1440, 390]) {
    const p = await m.open('shim', '/tabs/', width);
    assert.equal(await p.locator('[data-kiln-row]').count(), 0);
    assert.equal(await p.evaluate(() => [...document.querySelectorAll('.tp')].filter(e => e.checkVisibility()).length), 1, `${width}`);
    for (const n of [1, 3, 0, 2]) { await p.locator('.tb').nth(n).click(); await p.waitForTimeout(80); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.tp')].filter(e => e.checkVisibility()).map(e => e.querySelector('h3').textContent)), [`Plate ${n}`], `${width}`); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.tb')].map(e => e.className)), [0, 1, 2, 3].map(i => (i === n ? 'tb on' : 'tb')), `the look of the open one, ${width}`); }
    await p.close();
  }
});

test('moves, in a browser: a slider that moves its slides about has each of them once; a page that a press would leave is watched and mended all the same', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), words = (p) => p.evaluate(() => document.body.innerText);
  for (const which of ['shim', 'bare']) for (const width of [1440, 390]) {
    const p = await m.open(which, '/loop/', width), t = await p.evaluate(() => document.body.textContent);
    for (const n of [0, 1, 2, 3]) assert.equal(t.split(says(n)).length - 1, 1, `${says(n)} ${width}, ${which}`);
    const q = await m.open(which, '/leave/', width), u = await words(q);
    for (const n of [0, 1, 2]) assert.ok(u.includes(says(n)), `${says(n)} ${width}, ${which}`);
    assert.equal(await q.evaluate(() => getComputedStyle(document.querySelector('.late')).opacity), '1', `${width}, ${which}`);
    assert.equal(await q.locator('.all[data-kiln-goes], .away[data-kiln-goes]').count(), 0);
    await p.close(); await q.close();
  }
});

test('visible, in a browser: what the style sheet keeps out of sight until the old script has started is there at once', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const which of ['shim', 'bare']) for (const width of [1440, 390]) {
    const p = await m.open(which, '/wait/', width);
    assert.deepEqual(await p.evaluate(() => ['.held', '.own'].map(s => getComputedStyle(document.querySelector(s)).animationName)), ['none', 'rise'], `${width}, ${which}`);
    assert.equal(await p.locator('.own[data-kiln-shown]').count(), 0);
    await p.close();
  }
});

test('visible, in a browser: a look the old site has at one width only, because its script says so, is there in the copy with the small script', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), look = (p) => p.evaluate(() => { const [a, b] = ['.side img', '.side figcaption'].map(s => document.querySelector(s).getBoundingClientRect()); return b.top >= a.bottom - 1 ? 'under' : 'beside'; });
  for (const which of ['old', 'shim']) {
    const p = await m.open(which, '/width/', 1440);
    assert.equal(await look(p), 'beside', which);
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.sized')).fontSize), '16px', which);
    assert.deepEqual(await p.evaluate(() => ['.grid img', '.count p'].map(s => new Set([...document.querySelectorAll(s)].map(e => Math.round(e.getBoundingClientRect().top))).size)), [1, 1], which);
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(100);
    assert.equal(await look(p), 'under', which);
    await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(100);
    assert.equal(await look(p), 'beside', which);
    await p.close();
  }
});

test('visible, in a browser: what a script writes for a big window does not reach a smaller one, where the copy would be wider than the window', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const width of [390, 700, 768, 820, 912, 1024, 1180, 1280, 1440]) {
    const at = {};
    for (const which of ['old', 'shim']) {
      const p = await m.open(which, '/steps/', width);
      await p.waitForTimeout(80);
      at[which] = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, n: new Set([...document.querySelectorAll('.card')].map(e => Math.round(e.getBoundingClientRect().left))).size, flex: getComputedStyle(document.querySelector('.side')).display }));
      await p.close();
    }
    assert.ok(at.shim.over <= Math.max(0, at.old.over), `${width}: ${JSON.stringify(at)}`);
    if (![700, 1180].includes(width)) assert.deepEqual([at.shim.n, at.shim.flex], [at.old.n, at.old.flex], String(width));
  }
});

test('visible, in a browser: what a script reads off the window once, as the page comes, is what a phone gets when the page comes to a phone', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const width of [390, 700, 800, 1024, 1280, 1440]) {
    const at = {};
    for (const which of ['old', 'shim']) {
      const p = await m.open(which, '/once/', width);
      at[which] = await p.evaluate(() => ({ over: Math.max(0, document.documentElement.scrollWidth - innerWidth), n: new Set([...document.querySelectorAll('.card')].map(e => Math.round(e.getBoundingClientRect().left))).size, beside: getComputedStyle(document.querySelector('.pair')).display }));
      await p.close();
    }
    if (width === 1280) at.old.n = at.shim.n;       // (the last step is taken at 1440)
    assert.deepEqual(at.shim, at.old, String(width));
  }
});

test('visible: a class that stays when the window is made narrower is one to ask about, one that comes and goes is not', () => {
  const part = (cls) => ({ cls, style: '', data: {} }), tree = new Map([['1', { cls: 'page', kids: [] }], ['2', { cls: '', kids: [] }]]);
  const orig = { wide: { parts: { 1: part('page js desk is-loaded'), 2: part('wide') } }, narrow: { parts: { 1: part('page js desk is-loaded'), 2: part('') } } };
  assert.deepEqual(keptClasses(orig, tree), [{ k: '1', c: 'js' }, { k: '1', c: 'desk' }]);
});

test('visible, in a browser: tiles whose size and place the script writes, pictures and words by turns, stand under and beside each other', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const width of [1440, 390]) {
    const p = await m.open('shim', '/sized/', width), at = await p.evaluate(() => [...document.querySelectorAll('.tile')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }));
    for (const [i, b] of at.entries()) { assert.ok(b[2] - b[0] > 250 && b[3] - b[1] > 40, `${width}: ${i}: ${b}`); for (const c of at.slice(i + 1)) assert.ok(b[2] <= c[0] + 1 || c[2] <= b[0] + 1 || b[3] <= c[1] + 1 || c[3] <= b[1] + 1, `${width}: ${b} on ${c}`); }
    assert.equal(new Set(at.map(b => b[0])).size, width === 390 ? 1 : 3, `${width}: as many columns`);
    await p.close();
  }
});

test('visible, in a browser: a tile with only a picture behind it keeps its height beside tiles with words', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const width of [1440, 390]) {
    const p = await m.open('shim', '/tiles/', width), tall = await p.evaluate(() => [...document.querySelectorAll('.tile')].map(e => Math.round(e.getBoundingClientRect().height)));
    assert.ok(tall[0] >= 255 && tall[2] >= 205 && tall[4] >= 175, `${width}: ${tall}`);
    await p.close();
  }
});

test('visible: from the widths the old page was asked at comes from where to where each thing holds', () => {
  assert.deepEqual(spansOf([1, 1, 1, 1, 1]), [{ v: 1, w: '' }]);
  assert.deepEqual(spansOf([1, 2, 2, 4, 5]), [{ v: 1, w: 'narrow' }, { v: 2, w: '768-1279' }, { v: 4, w: '1280-1439' }, { v: 5, w: '1440-' }]);
  assert.deepEqual(spansOf([undefined, 3, 3, 3, 3]), [{ v: 3, w: 'wide' }]);
  assert.deepEqual(spansOf([7, 7, undefined, 7, 7]), [{ v: 7, w: '0-1023' }, { v: 7, w: '1280-' }]);
  const rules = newRules(); rules.name({ '--n': '4' }, '1200-1439'); rules.name({ '--n': '5' }, '1440-'); rules.name({ '--n': '1' }, 'narrow'); rules.name({ '--n': '2' }, 'wide');
  assert.deepEqual(rules.css().match(/@media[^{]*/g).map(x => x.trim()), ['@media (min-width: 1200px) and (max-width: 1439.98px)', '@media (min-width: 1440px)', '@media (max-width: 767.98px)', '@media (min-width: 768px)']);
});

test('visible: a setting a script wrote for its style sheet is kept, one in pixels of that one window is not', () => {
  const tree = treeOf(stampPage('<body><p style="--own: 2; color: red">One</p></body>')), k = [...tree].find(([, v]) => v.tag === 'p')[0], at = (style) => ({ parts: { [k]: seen({ style }) } });
  const wrote = (a, b) => wroteSettings({ wide: at(`--own: 2; color: red; ${a}`), narrow: at(`--own: 2; color: red; ${b}`) }, tree).map(x => [x.w, x.d]);
  assert.deepEqual(wrote('--size: 26.6%', '--size: 26.6%'), [['', { '--size': '26.6%' }]]);
  assert.deepEqual(wrote('--size: 40%', '--size: 90%'), [['narrow', { '--size': '90%' }], ['wide', { '--size': '40%' }]]);
  assert.deepEqual(wrote('--vh: 9px', '--vh: 8.44px'), []);
  assert.deepEqual(wrote('--header-height: 134px', '--header-height: 134px'), [['wide', { '--header-height': '134px' }]], 'the phone may have been told nothing new');
  assert.deepEqual(wrote('grid-template-columns: repeat(3, 1fr); grid-column-gap: 3vw', 'grid-template-columns: repeat(2, 1fr); grid-column-gap: 3vw'), [['narrow', { 'grid-template-columns': 'repeat(2, 1fr)' }], ['wide', { 'grid-template-columns': 'repeat(3, 1fr)' }], ['', { 'grid-column-gap': '3vw' }]]);
  assert.deepEqual(wrote('', ''), []);
});

test('visible: parts on a heap that stood apart are found, those that lay over each other before are not', () => {
  const tree = treeOf(stampPage('<body><div><figure></figure><figure></figure><figure></figure></div></body>')), [wall] = [...tree].find(([, v]) => v.tag === 'div'), kids = tree.get(wall).kids;
  const at = (boxes) => { const parts = { [wall]: seen({ see: 1, box: [0, 0, 900, 200] }) }; kids.forEach((k, i) => { parts[k] = seen({ see: 1, box: boxes[i] }); }); return { wide: { parts }, narrow: { parts: {} } }; };
  const apart = at([[0, 0, 280, 200], [310, 0, 280, 200], [620, 0, 280, 200]]), heap = at([[0, 0, 280, 200], [0, 0, 280, 200], [0, 0, 280, 200]]);
  assert.deepEqual(heapsOf(apart, heap, tree).map(h => [h.p, h.w, h.kids.length]), [[wall, 'wide', 3]]);
  assert.deepEqual(heapsOf(heap, heap, tree), []);
  assert.deepEqual(heapsOf(apart, apart, tree), []);
  assert.deepEqual(heapsOf(apart, heap, tree, new Set(kids)), [], 'slides have a row of their own');
  const [h] = heapsOf(apart, heap, tree), d = spreadOf(h, [0, 0, 900, 200], []);
  assert.deepEqual([d.get(wall).display, d.get(wall).gap, d.get(kids[0]).width], ['flex', '30px 3.33%', '31.11%']);
  const lines = missingLines({ href: '/', orig: { wide: { parts: apart.wide.parts, chars: 0, height: 900 }, narrow: { parts: {}, chars: 0, height: 900 } }, copy: { wide: { parts: apart.wide.parts, chars: 0, height: 900 }, narrow: { parts: {}, chars: 0, height: 900 } }, tree, heap: [h] });
  assert.deepEqual(lines, ['3 parts on the home page lie on top of one another in the copy. A script of the old site gave each its place.']);
});

test('visible: a data attribute a script wrote is kept where the style sheet asks for it', () => {
  const tree = treeOf(stampPage('<body><div data-own="1"></div></body>')), k = [...tree].find(([, v]) => v.tag === 'div')[0], at = (data) => ({ parts: { [k]: seen({ data }) } });
  const wrote = (a, b, asked) => wroteData({ wide: at(a), narrow: at(b) }, tree, asked).map(x => [x.w, x.set]);
  const both = { 'data-own': '1', 'data-images': '3', 'data-id': 'x1' };
  assert.deepEqual(wrote(both, both, ['data-images', 'data-own']), [['', { 'data-images': '3' }]]);
  assert.deepEqual(wrote({ 'data-cols': '3' }, { 'data-cols': '2' }, ['data-cols']), [['narrow', { 'data-cols': '2' }], ['wide', { 'data-cols': '3' }]]);
  assert.deepEqual(wrote({ 'data-state': 'open' }, { 'data-state': 'open' }, ['data-state']), [], 'what a part is doing just now is not kept');
  assert.deepEqual(wrote(both, both, []), []);
});

test('visible: only a name that one width has and the page did not come with is taken for a look of that width', () => {
  const tree = treeOf(stampPage('<body class="site"><figure class="pic"></figure></body>')), k = [...tree].find(([, v]) => v.tag === 'figure')[0], b = [...tree].find(([, v]) => v.tag === 'body')[0];
  const at = (cls, body = 'site') => ({ parts: { [k]: seen({ cls }), [b]: seen({ cls: body }) } });
  assert.deepEqual(widthClasses({ wide: at('pic loaded'), narrow: at('pic loaded sqs-narrow-width') }, tree), [{ k, w: 'narrow', c: 'sqs-narrow-width' }]);
  assert.deepEqual(widthClasses({ wide: at('pic is-active', 'site is-desktop'), narrow: at('pic in-view') }, tree), [{ k: b, w: 'wide', c: 'is-desktop' }]);
  assert.deepEqual(widthClasses({ wide: at('pic'), narrow: at('pic') }, tree), []);
});

test('visible, in a browser: a gallery whose script gave each picture its place stands in as many columns in the copy, and nothing lies on anything', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), see = (p) => p.evaluate(() => [...document.querySelectorAll('.wall')].map(w => { const b = [...w.children].map(f => f.getBoundingClientRect()), on = (a, c) => a.left < c.right - 2 && c.left < a.right - 2 && a.top < c.bottom - 2 && c.top < a.bottom - 2;
    return { columns: new Set(b.map(x => Math.round(x.left / 8))).size, over: b.some((a, i) => b.some((c, j) => j > i && on(a, c))), under: document.querySelector('.wall.two').closest('section').nextElementSibling.getBoundingClientRect().top >= Math.max(...b.map(x => x.bottom)) - 1 }; }));
  for (const which of ['old', 'shim', 'bare']) for (const [width, n] of [[1440, 4], [390, 2], [900, 4]]) {
    const p = await m.open(which, '/bricks/', width);
    await p.waitForTimeout(100);
    assert.deepEqual(await see(p), [{ columns: n, over: false, under: true }, { columns: n, over: false, under: true }], `${width}, ${which}`);
    await p.close();
  }
  assert.ok(!/lie on top of one another/.test(m.shim.report));
});

test('moves, in a browser: a line that is true for one visit is not written in for everybody', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  for (const which of ['shim', 'bare']) { const p = await m.open(which, '/now/', 1440); assert.equal(await p.locator('[data-kiln-row]').count(), 0); assert.ok((await p.evaluate(() => document.querySelectorAll('.live p').length)) === 1); await p.close(); }
});

test('moves, in a browser: dots in a list go each to its own part and the lit one follows; two arrows move two parts', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched(), shown = (p) => p.evaluate(() => { const r = document.querySelector('[data-kiln-row]'), x = r.getBoundingClientRect().left; return [...r.children].findIndex(s => Math.abs(s.getBoundingClientRect().left - x) < 4); });
  for (const width of [1440, 390]) {
    const p = await m.open('shim', '/items/', width);
    for (const n of [2, 0, 1]) { await p.locator('.dl button').nth(n).click(); await p.waitForTimeout(900); assert.equal(await shown(p), n, `${width}`); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.dl li')].map(x => x.className)), [0, 1, 2].map(i => (i === n ? 'lit' : 'dim')), `${width}`); }
    const q = await m.open('shim', '/pair/', width);
    for (const [c, n] of [['.n', 1], ['.n', 0], ['.p', 1], ['.p', 0]]) { await q.locator(c).click(); await q.waitForTimeout(900); assert.equal(await shown(q), n, `${c} ${width}`); }
    await p.close(); await q.close();
  }
});

test('moves, in a browser: the report says what was looked at, and names what was found and not mended by page and heading', { skip: SKIP, timeout: 300000 }, async () => {
  const m = await watched();
  assert.match(m.shim.report, /Under "Our walks" on the page \/more\/, more shows on the old site when a button is pressed/);
  assert.ok(!/Everything a visitor sees/.test(m.shim.report));
  assert.match(m.shim.report, /at the top and scrolled down/);
  assert.ok(!/[\u2013\u2014]/.test(m.shim.report));
});

test("the old site's own phone menu is not tried out or written into a copy unless it is asked for (it could show what the old site kept hidden)", async () => {
  const asked = [], page = { id: 'a', url: 'https://old.example/', href: '/', html: '<!doctype html><body><p>Hello</p></body>', stamped: '<!doctype html><body><p data-kx="0">Hello</p></body>' };
  const run = async (o) => { try { await compareAll({ checker: { original: async (w) => { asked.push(w.menu); throw new Error('far enough'); } }, rules: [], pages: [page], clean: (_, h) => h, fetch: async () => {}, until: Date.now() + 5000, ...o }); } catch { /* only what the browser was asked for counts here */ } };
  await run({}); await run({ menus: true }); await run({ menus: true, shim: false });
  assert.deepEqual(asked, [false, true, false]);
  assert.doesNotMatch(readFileSync(new URL('../cli/rescue.mjs', import.meta.url), 'utf8'), /menus: true/);
});

test('the time a page waits for its files is not held against it, and never past the end of the run', async () => {
  const nap = (ms) => new Promise(r => setTimeout(r, ms)), late = /it took too long/;
  let w = waitsOf();
  assert.equal(await withinWork(150, w, (async () => { await nap(40); await Promise.all([w.wait(nap(300)), w.wait(nap(260))]); await nap(30); return 'done'; })()), 'done');
  assert.ok(w.spent() >= 290 && w.spent() < 420, `two at once are counted once: ${w.spent()}`);
  w = waitsOf();
  await assert.rejects(withinWork(100, w, w.wait(nap(60)).then(() => nap(400))), late, 'its own work still has a limit');
  w = waitsOf();
  await assert.rejects(withinWork(80, w, w.wait(nap(700)), Date.now() + 200), late, 'nor does it wait past the end');
  w = waitsOf(); await w.wait(nap(50));
  await assert.rejects(withinWork(60, w, nap(300)), late, 'what was waited before this limit began does not lengthen it');
});

test('a few files are fetched at once and no more, in the order they were asked for, and one that fails holds up nobody', async () => {
  const lane = lanes(3), order = []; let now = 0, most = 0;
  const all = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => lane(async () => { order.push(i); most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 15)); now--; if (i === 4) throw new Error('no'); return i; })));
  assert.equal(most, 3);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(all.map(r => r.value ?? 'no'), [0, 1, 2, 3, 'no', 5, 6, 7, 8, 9]);
});

test('visible, in a browser: a page with many late pictures does not keep the other pages waiting', { skip: SKIP, timeout: 240000 }, async () => {
  const many = Array.from({ length: 48 }, (_, i) => `/late/${i}.svg`), shared = many.slice(0, 6), gallery = (l) => `<main>${l.map(u => `<p><img data-late="${u}" width="200" height="120" alt=""></p>`).join('')}</main><script>for (const i of document.querySelectorAll('[data-late]')) i.src = i.dataset.late;</script>`;
  const pages = { '/': `<h1>Home</h1><a href="/many/">Many</a> <a href="/few/">Few</a>`, '/many/': gallery(many), '/few/': gallery(shared) }, times = new Map(); let now = 0, most = 0;
  const server = http.createServer((req, res) => {
    const at = new URL(req.url, 'http://x').pathname, p = pages[`${at}/`] ? `${at}/` : at, tool = !/Chrome\//.test(req.headers['user-agent'] || '');
    if (pages[p]) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html><head><title>x</title></head><body>${pages[p]}</body></html>`);
    if (!many.includes(p)) return res.writeHead(404).end('no');
    if (tool) { times.set(p, (times.get(p) || 0) + 1); most = Math.max(most, ++now); }
    setTimeout(() => { if (tool) now--; res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(svg('#468')); }, tool ? 60 : 0);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const dir = path.join(TMP, 'late');
  try {
    const r = await run([`http://127.0.0.1:${server.address().port}`, `--out=${dir}`, '--delay=0']);
    assert.equal(r.code, 0, r.out);
    assert.match(readFileSync(path.join(dir, 'RESCUE-REPORT.md'), 'utf8'), /all 3 pages were opened/);
  } finally { server.closeAllConnections?.(); server.close(); }
  assert.deepEqual([...times.keys()].sort(), [...many].sort(), 'every picture was fetched');
  assert.ok([...times.values()].every(n => n === 1), 'and none twice, though two pages name some of them');
  assert.ok(most > 1 && most <= 4, `a few at once: ${most}`);
  const html = readFileSync(path.join(dir, 'many', 'index.html'), 'utf8'), few = readFileSync(path.join(dir, 'few', 'index.html'), 'utf8');
  for (const u of many) assert.match(html, new RegExp(`src="[^"]*assets/rescued/[0-9a-f]{8}-${u.split('/').pop().replace('.', '\\.')}"`), u);
  for (const u of shared) assert.match(few, new RegExp(`src="[^"]*assets/rescued/[0-9a-f]{8}-${u.split('/').pop().replace('.', '\\.')}"`), u);
});
