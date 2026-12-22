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
import { getPatiently, hiddenEmail, extractRefs, cleanPage } from '../cli/rescue.mjs';
import { applyLearned, causesOf, changePage, checkLines, compareAll, comparedLine, distance, forceOf, learn, lostParts, missingLines, newRules, openChecker, replayOf, shapeOf, stampPage, treeOf, unstampPage } from '../cli/visible.mjs';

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

test("the old site's own phone menu is tried out in a copy that may have the small script for it, and kiln rescue asks for that", async () => {
  const asked = [], page = { id: 'a', url: 'https://old.example/', href: '/', html: '<!doctype html><body><p>Hello</p></body>', stamped: '<!doctype html><body><p data-kx="0">Hello</p></body>' };
  const run = async (o) => { try { await compareAll({ checker: { original: async (w) => { asked.push(w.menu); throw new Error('far enough'); } }, rules: [], pages: [page], clean: (_, h) => h, fetch: async () => {}, until: Date.now() + 5000, ...o }); } catch { /* only what the browser was asked for counts here */ } };
  await run({}); await run({ menus: true }); await run({ menus: true, shim: false });
  assert.deepEqual(asked, [false, true, false]);
  assert.match(readFileSync(new URL('../cli/rescue.mjs', import.meta.url), 'utf8'), /shim: !!args\['menu-shim'\], menus: true/);
});
