/** kiln rescue: the phone menu of a copy opens as it did on the old site, whatever it is made of (cli/menus.mjs, MENU_SHIM in cli/render.mjs). */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { findBrowser, loadPlaywright, startBrowser } from '../cli/render.mjs';
import { attrsByNumber, carryMenu, changeMenu, graft, menuLines, opsOf, planMenu, unmarked, without } from '../cli/menus.mjs';
import * as MENUS from '../cli/menus.mjs';
import { changedPoints, inkWatch, leftOut, neverStood, partsOf, saidBy, strangers, toldOf } from '../cli/seen.mjs';
import { withoutCommands } from '../worker/bring.js';
import { stampPage, treeOf, unstampPage } from '../cli/visible.mjs';
import { autotag } from '../src/autotag.js';
import { applyEdits } from '../src/engine.js';
import { menuInner } from '../src/editor/menu-save.js';
import { menuLinks, rewriteMenu } from '../src/editor/menu-links.js';

const TMP = mkdtempSync(path.join(os.tmpdir(), 'kiln-menus-'));
const ends = [];
after(async () => { for (const end of ends) await end(); rmSync(TMP, { recursive: true, force: true }); });

// ─── without a browser ───────────────────────────────────────────────────────

test('menus: what a press changed is written as what to put on and take off, and only what says how a part stands', () => {
  assert.deepEqual(opsOf({ class: 'nav shut', style: 'height: 0', 'aria-hidden': 'true', href: '/a' }, { class: 'nav open', style: 'height: 844px; width: 390px', 'aria-hidden': null, href: '/b', onclick: 'x()' }),
    { c: ['+open', '-shut'], s: { height: '100dvh', width: '100vw' }, a: { 'aria-hidden': null } });
  assert.equal(opsOf({ class: 'a b' }, { class: 'b a' }), null);
});

test('menus: a part the press drew waits in a template at the end of the page, so no part gets another neighbour and the editor finds the menu of a computer', () => {
  const html = '<body><header><div id="slot"></div><nav><a href="/">Home</a><a href="/a/">A</a><a href="/b/">B</a></nav></header><main><h1>Hello there</h1></main></body>';
  const stamped = stampPage(html), k = (tag) => [...treeOf(stamped)].find(([, v]) => v.tag === tag)[0];
  const plan = planMenu({ toggle: k('nav'), box: 'm0-0', closers: [], changes: [], away: [], texts: [], subs: [], stay: [], css: '.x{color:red}',
    pieces: [{ parent: k('div'), after: null, kind: '', html: '<nav data-kx="m0-0"><a href="/">Home</a><a href="/a/">A</a><a href="/b/">B</a></nav>' }] }, attrsByNumber(stamped));
  const done = autotag(unstampPage(changeMenu(stamped, plan).html)).html;
  assert.match(done, /<div id="slot" data-kiln-menu-spot="p1"><\/div><nav data-kiln-menu-toggle="" data-cms-menu="main">/, 'the old menu is the one the owner edits, and nothing stands before it');
  assert.match(done, /<\/main><template data-kiln-menu-piece="p1" data-kiln-menu-for="menu"><nav data-kiln-menu-panel="" data-kiln-menu-box="">/);
  assert.equal((done.match(/data-cms-menu=/g) || []).length, 1);
  assert.ok(!/data-kx/.test(done));
});

/** The parts of a numbered page by what is in them: k(tag, words). */
const finder = (html) => { const by = partsOf(html); return (tag, words = '') => [...by].find(([, p]) => p.tag === tag && JSON.stringify(p.n.childNodes.map(c => c.value || c.childNodes?.map(d => d.value))).includes(words))?.[0]; };
const HEAD = (items, cls = 'top') => `<header class="${cls}"><button class="btn">Menu</button><nav id="n"><ul>${items.map(([t, h, more = '']) => `<li${more}><a href="${h}">${t}</a></li>`).join('')}</ul></nav></header>`;
const FOUR = [['Home', '/'], ['Bread', '/b/'], ['Cakes', '/c/'], ['Contact', '/d/']];
/** A page whose menu was tried: its button puts "open" on the menu, and Bread gets a style of its own. */
const TRIED = (items = FOUR) => {
  const html = stampPage(`<body class="page-1">${HEAD(items)}<h1>One</h1></body>`), k = finder(html), li = partsOf(html).get(k('a', 'Bread')).up;
  const plan = planMenu({ toggle: k('button'), box: k('nav'), changes: [{ k: k('nav'), from: { class: null }, to: { class: 'open' } }, { k: li, from: { style: null }, to: { style: 'opacity: 1' } }], away: [], pieces: [], closers: [] }, attrsByNumber(html));
  return { plan, toggle: k('button'), box: k('nav'), html, url: 'http://x/', links: [...partsOf(html)].filter(([, p]) => p.tag === 'a').map(([n]) => n) };
};

test('menus: a page nobody opened gets the menu of a page where it was tried when the two menus are the same, and nothing when they are not', () => {
  const on = (head) => stampPage(`<body class="page-2"><div class="bar">New</div>${head}<h1>Two</h1></body>`), tried = TRIED(), b = on(HEAD(FOUR)), k = finder(b), got = carryMenu(tried, b, 'http://x/two/');
  assert.deepEqual([[...got.plan.marks.keys()], [...got.plan.sets.keys()], got.out], [[k('button'), k('nav')], [k('nav'), partsOf(b).get(k('a', 'Bread')).up], []]);
  const no = (head, why) => assert.equal(carryMenu(tried, on(head), 'http://x/two/'), null, why);
  no(HEAD(FOUR, 'other'), 'another header');
  no(HEAD([['Eins', '/x/'], ['Zwei', '/y/'], ['Drei', '/z/']]), 'other links');
  no(HEAD(FOUR).replace('>Menu<', '>Shop<'), 'another button');
  no(HEAD([['Home', '/'], ['Bread', '/other/'], ['Cakes', '/else/'], ['Contact', '/d/']]), 'the same words at other addresses');
});

test('menus: on a page nobody opened, a part of the menu that no tried page has is left out of the open menu, wherever it stands', () => {
  for (const at of [0, 2, 4]) {
    const items = [...FOUR.slice(0, at), ['Staff', '/staff/'], ...FOUR.slice(at)], b = stampPage(`<body>${HEAD(items)}</body>`), k = finder(b), got = carryMenu(TRIED(), b, 'http://x/two/'), li = (t) => partsOf(b).get(k('a', t)).up;
    assert.deepEqual(got.out, ['Staff']);
    assert.deepEqual(got.plan.sets.get(li('Staff')), { menu: { s: { display: 'none !important' } } });
    assert.deepEqual(got.plan.sets.get(li('Bread')), { menu: { s: { opacity: '1' } } }, 'and each other row keeps its own');
  }
  // what the tried page left out is left out here too, and a row this page hides by a style of its own is not brought out
  const items = [...FOUR, ['Trade', '/t/']], tried = TRIED(items), li = partsOf(tried.html).get(finder(tried.html)('a', 'Trade')).up;
  tried.plan = without(tried.plan, [li]);
  const b = stampPage(`<body>${HEAD(items.map(x => (x[0] === 'Bread' ? [...x, ' style="display:none"'] : x)))}</body>`), k = finder(b), got = carryMenu(tried, b, 'http://x/'), up = (t) => partsOf(b).get(k('a', t)).up;
  assert.equal(got.plan.sets.get(up('Trade')).menu.s.display, 'none !important');
  assert.equal(got.plan.sets.get(up('Bread')).menu.s.display, 'none !important');
});

test('menus: a part that went elsewhere as the old menu opened is told to go there, its own place stays, and a page nobody opened holds back what is new in it', () => {
  const body = (more = '') => `<body><header><button class="btn">Menu</button><nav id="n"><a href="/">Home</a><a href="/b/">Bread</a><a href="/c/">Cakes</a>${more}</nav></header><h1>One</h1></body>`;
  const html = stampPage(body()), k = finder(html), page = partsOf(html), head = page.get(k('nav')).up;
  const menu = { toggle: k('button'), box: 'm0-0', closers: [], away: [], texts: [], css: '', changes: [{ k: k('nav'), full: { id: 'n', class: 'on' } }], pieces: [{ parent: head, after: k('nav'), kind: '', html: '<div class="over" data-kx="m0-0"></div>' }],
    places: [{ k: k('nav'), parent: 'm0-0', after: null }, { k: k('a', 'Home'), parent: k('nav'), after: null }, { k: head, parent: k('nav'), after: null }, { k: k('a', 'Bread'), parent: null, after: null }] };
  const plan = planMenu(menu, attrsByNumber(html), { page });
  assert.deepEqual(plan.moves, [{ k: k('nav'), parent: 'm0-0', after: null, state: 'menu' }], 'only what stands elsewhere, and nothing goes into itself');
  const done = graft(unstampPage(html), changeMenu(html, plan).html);
  assert.match(done, /<nav id="n"[^>]* data-kiln-menu-move="p2" data-kiln-menu-for="menu"/);
  assert.match(done, /<div class="over"[^>]* data-kiln-menu-spot="p2"/);
  assert.equal(unmarked(done), unstampPage(html), 'the page itself is the same');
  // carried over: the nav is not in the menu's box on the page, and is looked at all the same
  const tried = { plan, toggle: k('button'), box: 'm0-0', html, url: 'http://x/', links: [k('a', 'Home'), k('a', 'Bread'), k('a', 'Cakes')] }, two = stampPage(body('<a href="/staff/">Staff</a>')), got = carryMenu(tried, two, 'http://x/two/');
  assert.deepEqual([got.out, got.plan.moves[0].k], [['Staff'], finder(two)('nav')]);
  assert.deepEqual(got.plan.sets.get(finder(two)('a', 'Staff')), { menu: { s: { display: 'none !important' } } });
  // what is left out of a part that went elsewhere is not looked for around the place it has on the page
  assert.deepEqual(leftOut({ odd: [{ k: k('nav') }], shut: [], open: [{ k: k('nav') }], seen: { list: [] }, page, roots: [k('nav')] }), [k('nav')]);
});

test('menus: the menu is written into the finished page beside what is there, and not a letter of the rest changes', () => {
  const page = '<!DOCTYPE html><html lang="en"><head><title>A &amp; B</title></head><body class="x"><header><button class="b">Menu</button><nav data-cms-menu="main"><a href="/">Home</a><br><img src="/a.png" alt=""></nav></header><pre>\n\n one\n</pre><template><b>own</b></template><p>1 &lt; 2&nbsp;</p>\n\n</body></html>';
  const stamped = stampPage(page.replace(' data-cms-menu="main"', '')), k = finder(stamped);
  const plan = planMenu({ toggle: k('button'), box: 'm0-0', closers: [], changes: [{ k: k('body'), from: { class: 'x' }, to: { class: 'x open' } }, { k: k('img'), from: { style: null }, to: { style: 'content: "a & b"' } }], away: [], texts: [], subs: [], css: '.x{color:red}', pieces: [{ parent: k('body'), after: null, kind: '', html: '<nav data-kx="m0-0"><a href="/">Home</a></nav>' }] }, attrsByNumber(stamped));
  const done = graft(page, changeMenu(stamped, plan).html);
  assert.match(done, /<button class="b" data-kiln-menu-toggle="">Menu/);
  assert.match(done, /<img src="\/a\.png" alt="" data-kiln-menu-set="[^"]*content[^"]*a &amp; b[^"]*">/);
  assert.match(done, /\n\n<template data-kiln-menu-piece="p1"[^]*<\/template><\/body><\/html>$/);
  assert.ok(!/data-kx/.test(done));
  assert.equal(bare(done), page);
  assert.equal(unmarked(done), page);
  assert.equal(bare(graft(done, changeMenu(stamped, plan).html)), page, 'the marks of an earlier menu make way');
  assert.equal(graft(page.replace('<br>', ''), changeMenu(stamped, plan).html), null, 'and it is not put into another page');
});
/** The page with the menu's marks, its waiting parts, its style and its script taken out. */
function bare(html) { return html.replace(/<template data-kiln-menu-piece=[^]*?<\/template>/g, '').replace(/ data-kiln-menu-[a-z]+="[^"]*"/g, '').replace(/<style data-kiln-menu>[^<]*<\/style>/, '').replace('<script src="/assets/kiln-menu.js" defer></script>\n', ''); }

test('menus: the report says where the menu works, "every page" only when it is every page, and nothing of a page without one', () => {
  const m = (state, more) => ({ state, label: 'Menu', ...more });
  assert.match(menuLines([{ href: '/', menu: m('works') }, { href: '/a/', menu: m('works') }])[0], /^- Phone menu: works on every page\. The button "Menu" opens it through assets\/kiln-menu\.js/);
  assert.match(menuLines([{ href: '/', menu: m('works') }], 2)[0], /works on the home page\./);
  const L = menuLines([{ href: '/b/', menu: m('shut', { button: true, why: 'press' }) }, { href: '/m/', menu: m('shut', { button: true, why: 'more', shows: ['Trade prices'] }) }, { href: '/e/', menu: m('unknown', { button: false }) }, { href: '/c/', menu: m('none') }, { href: '/d/', menu: m('none', { lost: true }) }]).join('\n');
  for (const says of [/look at \/b\/ on a phone\. We could not copy the old site's own menu/, /look at \/m\/ on a phone\. We could not copy the old site's menu there without showing "Trade prices"/, /no menu button on a phone on \/d\//]) assert.match(L, says);
  assert.ok(!L.includes('/c/') && !L.includes('/e/') && !/[\u2013\u2014]|--|npx/.test(L));
  assert.equal(withoutCommands(L), L);
});

test('menus: a style is read once from front to back, and a semicolon inside brackets or quotes ends nothing', () => {
  const m = MENUS.parseStyle('color: red; background: url("data:image/png;base64,AA;BB)") no-repeat; --x: "a;b"; MAX-height : 3px');
  assert.deepEqual([...m], [['color', 'red'], ['background', 'url("data:image/png;base64,AA;BB)") no-repeat'], ['--x', '"a;b"'], ['max-height', '3px']]);
  const t0 = Date.now(); MENUS.parseStyle(';'.repeat(200000));
  assert.ok(Date.now() - t0 < 500, `${Date.now() - t0} ms`);
});

/** A look at a page: these parts are in sight, each with its words and the address it is under. */
const look = (html, url, words, change = {}) => { const page = partsOf(html); return [...page].flatMap(([k, p]) => p.n.childNodes.filter(c => c.nodeName === '#text' && c.value.trim() && words.includes(c.value.trim())).map((c, i) => { let a = k; while (a !== null && page.get(a).tag !== 'a') a = page.get(a).up; return { k, at: k, kind: '', t: c.value.trim(), i, h: a === null ? '' : new URL(page.get(a).href, url).href, a, src: '', ...change[c.value.trim()] }; })); };
const sight = (list, html) => ({ list, whole: list.filter(x => !x.kind).map(x => [x.k, [x.t.replace(/\s+/g, '').toLowerCase()]]), here: [...partsOf(html).keys()] });

test('seen: what comes in sight when the menu opens and was not in the old open menu is a stranger, and the same words at another address are no excuse', () => {
  const html = stampPage('<body><nav><ul><li><a href="/shop/">Shop</a></li><li><a href="/trade/">Shop</a></li><li>Rye 1.10 <a href="/r/">Rye</a></li><li><b>Hello Anna</b><a href="/out/">Log out</a></li></ul></nav><p>Dealer price 12</p></body>'), page = partsOf(html), url = 'http://x/';
  const all = look(html, url, ['Shop', 'Rye', 'Log out', 'Hello Anna', 'Dealer price 12']), shut = all.filter(x => x.t === 'Dealer price 12'), open = all;
  const seen = sight(all.filter(x => x.t === 'Rye' || x.h === 'http://x/shop/'), html), odd = strangers({ shut, open, seen, page, url });
  assert.deepEqual(odd.map(x => [x.t, x.h]), [['Shop', 'http://x/trade/'], ['Hello Anna', ''], ['Log out', 'http://x/out/']], 'the price shows with the menu shut too, and is no matter of the menu');
  const out = leftOut({ odd, shut, open, seen, page }).map(k => page.get(k).tag);
  assert.deepEqual(out, ['li', 'li'], 'the whole row goes');
  // words beside a link a visitor did see, in the same part: nothing can be left out without the other
  const mixed = strangers({ shut: [], open: look(html, url, ['Rye 1.10', 'Rye']), seen, page, url });
  assert.deepEqual(mixed.map(x => x.t), ['Rye 1.10']);
  assert.equal(leftOut({ odd: mixed, shut: [], open: look(html, url, ['Rye 1.10', 'Rye']), seen, page }), null);
  // other words, or another address, put there by a script
  const other = (change) => strangers({ shut: [], open: look(html, url, ['Rye']), seen: sight(look(html, url, ['Rye'], { Rye: change }), html), page, url }).length;
  assert.deepEqual([other({}), other({ t: 'Sign in' }), other({ h: 'http://x/account/' })], [0, 1, 1]);
  // a part the old script had drawn anew has no number any more
  const anew = { list: [{ ...look(html, url, ['Rye'])[0], k: null, at: '0' }], whole: [], here: [] };
  assert.equal(strangers({ shut: [], open: look(html, url, ['Rye']), seen: anew, page, url }).length, 0);
});

test('seen: what never had a place in the old menu is found with the row it stood in, words as well as links, and what a script drew anew is not', () => {
  const html = stampPage('<body><nav><ul><li><a href="/a/">A page</a></li><li><b>Staff</b><a href="/s/">Staff door</a></li><li><a href="/b/">Drawn anew</a></li><li><a href="/c/">Bread</a><p>Trade price 1.10</p><select><option>One</option></select></li></ul></nav></body>'), page = partsOf(html), k = (tag, words) => [...page].filter(([x, p]) => p.tag === tag && saidBy(page, x).includes(words)).at(-1)[0];
  const nav = k('nav', 'Staff'), row = k('li', 'Staff'), url = 'https://old.example/', away = [row, k('b', 'Staff'), k('a', 'Staff'), k('a', 'Drawn'), k('p', 'Trade')], stood = [...page.keys()].filter(x => !away.includes(x) && page.get(x).tag !== 'option');
  const seen = { stood, list: [{ k: null, at: nav, kind: '', t: 'Drawn anew', h: 'https://old.example/b/' }], whole: [], links: [] }, of = (more = {}) => neverStood({ seen: { ...seen, ...more }, page, url, roots: [nav] });
  assert.deepEqual(of(), [row, k('p', 'Trade')], 'a row whole, and in another only the words; an option has no place of its own');
  assert.deepEqual(toldOf(page, of(), seen), ['Staff', 'Staff door', 'Trade price 1.10']);
  assert.deepEqual(of({ links: [[null, 'staffdoor', 'https://old.example/s/']] }), [k('b', 'Staff'), k('p', 'Trade')], 'the link was drawn anew, the word beside it was not');
  assert.deepEqual(neverStood({ seen: { list: [], whole: [] }, page, url, roots: [nav] }), [], 'nothing is told of a menu nobody looked at');
});
test('seen: a link whose address a script only hung something on, and a basket with another number, are no strangers', () => {
  const html = stampPage('<body><nav><a href="/shop/">Shop</a><a href="/basket/">Basket (0)</a><a href="/door/">Door 12</a></nav></body>'), page = partsOf(html), url = 'https://old.example/', ks = [...page].filter(([, p]) => p.tag === 'a').map(([x]) => x), text = (i, t, h) => ({ k: ks[i], at: ks[i], a: ks[i], kind: '', i: 0, t, h });
  const open = [text(0, 'Shop'), text(1, 'Basket (0)'), text(2, 'Door 12')], old = (...h) => ({ here: [...page.keys()], whole: [], list: [text(0, 'Shop', h[0]), text(1, 'Basket (2)', h[1]), text(2, 'Door 14', h[2])] });
  const odd = (seen) => strangers({ shut: [], open, seen, page, url }).map(x => x.t);
  assert.deepEqual(odd(old('https://old.example/shop/?ref=menu', 'https://old.example/basket/', 'https://old.example/door/')), ['Door 12']);
  assert.deepEqual(odd(old('https://old.example/shop/sale/', 'https://old.example/checkout/', 'https://old.example/door/')), ['Shop', 'Basket (0)', 'Door 12'], 'another page is another page');
});

test('seen: two pictures are the same but for what changes on them, and what moves by itself does not count', () => {
  const pic = (...on) => { const data = new Uint8Array(400); for (const i of on) data[i * 4] = 200; return { w: 10, h: 10, n: 4, data }; }, all = [{ l: 0, t: 0, r: 10, b: 10 }];
  assert.equal(changedPoints(pic(1, 2, 3), pic(), pic(1, 2, 3), all), 3);
  assert.equal(changedPoints(pic(1, 2, 3), pic(), pic(1), all), 1);
  assert.equal(changedPoints(pic(1, 2, 3), pic(), null, [{ l: 0, t: 5, r: 10, b: 10 }]), 0);
});

test('menus: a page on a computer is compared with itself', () => {
  const x = (k, t) => ({ k, t, kind: '', i: 0, b: [0, 0, 9, 9], o: true }), a = [x('1', 'Bread'), x('2', 'Rye')];
  assert.deepEqual(MENUS.differs(a, a), []);
  assert.deepEqual(MENUS.differs(a, [{ ...a[0], b: [0, 9, 9, 9] }, { ...a[1], o: false }, x('3', 'New')]), ['Bread', 'Rye', 'New']);
});

test('menus: a menu as broad as a phone is no broader on a computer than the old one was there', () => {
  const menu = { toggle: '1', box: '2', changes: [{ k: '2', from: { style: '' }, to: { style: 'width: 390px' } }], away: [], pieces: [] }, width = (m) => planMenu({ ...menu, ...m }, new Map()).sets.get('2').menu.s.width;
  assert.equal(width({}), '100vw');
  assert.equal(width({ broad: 432 }), 'min(100vw, 432px)');
  assert.equal(width({ broad: 1440 }), '100vw');
});

test('menus: the report says where the menu was not tried, what is left out of it and what does not open, in sentences an owner gets to read', () => {
  const p = (href, menu) => ({ href, menu: { label: 'Menu', ...menu } });
  const L = menuLines([p('/', { state: 'works', out: ['Trade prices'], closed: ['Cakes'], late: ['Rye'], missed: ['Oat rolls', 'Trade prices'], others: ['Shop categories'], apart: true }), p('/a/', { state: 'works', carried: true, out: ['Staff'] }), p('/b/', { state: 'untried' })], 4), text = L.join('\n');
  assert.match(L[0], /works on the home page\. /);
  assert.match(text, /- Phone menu: \/a\/ has the same menu as a page we opened, and it was put in there too\. We did not open that page/);
  assert.ok(!L.some(l => /works/.test(l) && /not tried|\/a\//.test(l)), 'never "works" and "not tried" of one page');
  assert.match(text, /not tried on \/b\/, where the menu is not the same/);
  assert.match(text, /"Trade prices", "Staff" are in the page, and we did not see them when we opened the old site's menu, so the phone menu of the copy leaves them out\. Look at the menu on a computer too: they may show there/);
  assert.match(text, /the list under "Cakes" does not open in the copy/);
  assert.match(text, /no time to open every list in the old menu, so "Rye" does not show/);
  assert.match(text, /we did not find what opens "Oat rolls" in the old site's menu, so it may not show in the phone menu of the copy/);
  assert.match(text, /another button that looks like one for a menu, "Shop categories"\. That one was not made to work/);
  assert.match(text, /its own list of links.*After a change in Site menu/);
  assert.equal(withoutCommands(text), text, 'nothing of it is cut from the report in the dashboard');
  assert.ok(!/every page/.test(text));
});

// ─── with a browser ──────────────────────────────────────────────────────────
// A page for each kind of phone menu. Nothing is asked of the network.

const pw = loadPlaywright(), browser = pw ? findBrowser() : { error: 'no playwright-core' };
const SKIP = !pw ? 'needs playwright-core: set KILN_PLAYWRIGHT=/path/to/node_modules/playwright-core to run these tests'
  : browser.error ? 'needs a browser: install Chrome, or set KILN_BROWSER=/path/to/browser to run these tests' : false;

const KINDS = ['class', 'style', 'far', 'side', 'drawn', 'body', 'native', 'subs', 'long', 'div', 'made', 'over', 'broken', 'never', 'none', 'width'];
const NAMES = ['First', 'Second', 'Third', 'Fourth'], HREFS = ['/', '/class/', '/style/', '/far/'];
const li = NAMES.map((n, i) => `<li><a href="${HREFS[i]}">${n}</a></li>`).join('');
const BASE = 'body{margin:0;font:18px/1.5 sans-serif}header{display:flex;justify-content:space-between;align-items:center;height:60px;padding:0 16px;background:#123;position:relative}header a{color:#fff}ul{list-style:none;margin:0;padding:0}.wide ul{display:flex;gap:20px}main{padding:20px;min-height:1500px}.b{width:44px;height:44px;background:none;border:0;color:#fff;font-size:24px}@media(min-width:800px){.b{display:none}}@media(max-width:799px){.wide{display:none}}';
const doc = ({ header, css = '', js = '', after = '', title, all = KINDS, body = '' }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>${BASE}${css}</style></head><body${body}><header><a href="/" class="logo">Bakery</a>${header}</header><main><h1>Page ${title}</h1><p>Bread, buns and good coffee, every day from seven.</p><p>${all.map(k => `<a href="/${k}/">Go to ${k}</a>`).join(' ')}</p></main>${after}<script>${js}</script></body></html>`;
const WIDE = `<nav class="wide"><ul>${li}</ul></nav>`, B = (more = '') => `<button class="b" id="b" aria-label="Open the menu" ${more}>&#9776;</button>`;
const PANEL = '.p{position:absolute;top:60px;left:0;right:0;background:#246;padding:12px}.p a{display:block;padding:10px;color:#fff}';
const on = (what) => `const b = document.getElementById('b'), p = document.getElementById('p'); b.addEventListener('click', () => { ${what} });`;
const SITE = {
  // a class on the panel, a word and a cross on the button
  class: { header: `${WIDE}${B('aria-expanded="false"')}<nav class="p" id="p"><ul>${li}</ul></nav>`, css: `${PANEL}.p{display:none}.p.zz{display:block}`, js: on("const o = p.classList.toggle('zz'); b.setAttribute('aria-expanded', o); b.textContent = o ? '\\u00d7' : '\\u2630';") },
  // styles written by the script, worked out in pixels
  style: { header: `${WIDE}${B()}<nav class="p" id="p" style="display:none"><ul>${li}</ul></nav>`, css: PANEL, js: on("if (p.style.display === 'none') { p.style.display = 'block'; p.style.height = innerHeight - 60 + 'px'; } else { p.style.display = 'none'; p.style.height = ''; }") },
  // the panel is the last thing on the page, with a shade over the rest
  far: { header: WIDE + B(), after: `<div class="shade" id="s"></div><aside class="far" id="p"><button id="x" aria-label="Close">&#215;</button><ul>${li}</ul></aside>`, css: '.shade{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none}.shade.q{opacity:.5;pointer-events:auto}.far{visibility:hidden;opacity:0;position:fixed;top:40px;left:20px;right:60px;background:#fff;padding:20px;transition:all .3s}.far.q{visibility:visible;opacity:1}.far a{display:block;padding:9px;color:#111}', js: "const go = () => { document.getElementById('p').classList.toggle('q'); document.getElementById('s').classList.toggle('q'); }; for (const i of ['b', 'x', 's']) document.getElementById(i).addEventListener('click', go);" },
  // slides in from the right
  side: { header: `${WIDE}${B()}<nav class="d" id="p"><ul>${li}</ul></nav>`, css: '.d{position:fixed;top:0;right:0;bottom:0;width:260px;background:#fff;transform:translateX(100%);transition:transform .35s;padding:60px 20px;z-index:5;box-sizing:border-box}.d.in{transform:none}.d a{display:block;padding:9px;color:#111}body.fixed{overflow:hidden}#b{position:relative;z-index:6}', js: on("p.classList.toggle('in'); document.body.classList.toggle('fixed'); b.style.color = p.classList.contains('in') ? '#111' : '';") },
  // drawn only when it is pressed, its style sheet too, and taken away again
  drawn: { header: WIDE + B(), js: `let n = null; document.getElementById('b').addEventListener('click', () => { if (n) { n.remove(); n = null; return; } const s = document.createElement('style'); s.textContent = '.dr7{position:fixed;top:60px;left:0;right:0;background:#642;padding:10px}.dr7 a{display:block;padding:8px;color:#fff}'; document.head.append(s); n = document.createElement('div'); n.className = 'dr7'; n.innerHTML = '<nav onclick="stat()">${NAMES.map((x, i) => `<a href="${HREFS[i]}">${x}</a>`).join('')}</nav>'; document.body.append(n); });` },
  body: { header: `${WIDE}${B()}<nav class="p" id="p"><ul>${li}</ul></nav>`, css: `${PANEL}.p{max-height:0;overflow:hidden;padding:0}.shown .p{max-height:600px}`, js: on("document.documentElement.classList.toggle('shown');") },
  native: { header: `${WIDE}<details class="b" style="width:auto"><summary aria-label="Menu">&#9776;</summary><nav class="p"><ul>${li}</ul></nav></details>`, css: `${PANEL}` },
  subs: { header: `${WIDE}${B()}<nav class="p" id="p"><ul><li><a href="/">First</a></li><li><a href="#" class="up">More <i class="arrow">v</i></a><ul class="in"><li><a href="/class/">Inner one</a></li><li><a href="/style/">Inner two</a></li></ul></li><li><a href="/far/">Fourth</a></li></ul></nav>`, css: `${PANEL}.p{display:none}.p.o{display:block}.in{display:none}.in.o{display:block}.arrow{padding:4px 12px}`, js: `${on("p.classList.toggle('o');")} document.querySelector('.arrow').addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); document.querySelector('.in').classList.toggle('o'); }); document.querySelectorAll('#p a').forEach(a => a.addEventListener('click', () => p.classList.remove('o')));` },
  long: { header: `${WIDE}${B()}<nav class="p" id="p"><ul>${li}${Array.from({ length: 22 }, (_, i) => `<li><a href="/class/#n${i}">Number ${i + 5}</a></li>`).join('')}</ul></nav>`, css: `${PANEL}.p{display:none;position:fixed}.p.o{display:block}`, js: on("p.classList.toggle('o');") },
  div: { header: `${WIDE}<div class="b menu-btn" id="b"><i></i><i></i><i></i></div><nav class="p" id="p"><ul>${li}</ul></nav>`, css: `${PANEL}.p{display:none}.p.o{display:block}.menu-btn i{display:block;height:3px;margin:8px;background:#fff}`, js: on("p.classList.toggle('o');") },
  // the button itself is made by a script
  made: { header: `${WIDE}<nav class="p" id="p"><ul>${li}</ul></nav>`, css: `${PANEL}.p{display:none}.p.o{display:block}`, js: "const b = document.createElement('button'); b.className = 'b'; b.setAttribute('aria-label', 'Menu'); b.innerHTML = '&#9776;'; b.onclick = () => document.getElementById('p').classList.toggle('o'); document.querySelector('header').append(b);" },
  // the browser draws it over the page
  over: { header: WIDE + B(), after: `<dialog id="p"><ul>${li}</ul></dialog>`, css: 'dialog{margin:0;max-width:none;width:280px;height:100%;max-height:none;border:0}dialog a{display:block;padding:9px;color:#111}', js: "const p = document.getElementById('p'); document.getElementById('b').addEventListener('click', () => p.showModal());" },
  // the old button does nothing the tool can see
  broken: { header: WIDE + B(), css: '.wide a{text-transform:uppercase}' },
  // no button at all on a phone
  never: { header: WIDE },
  none: { header: '' },
  // a script gives the header its classes by the width of the window, and the page comes with those of a phone
  width: { header: `<nav class="p" id="p"><ul>${li}</ul></nav><button class="t" id="b" aria-label="Menu">&#9776;</button>`, css: '.t{display:none}.is-small .t{display:block}.p ul{display:flex;gap:9px}.is-small .p{display:none}.is-small .p.o{display:block;position:absolute;top:60px;left:0;right:0;background:#246}.is-small .p ul{display:block}', js: `document.body.className = 'is-small'; const fit = () => { document.body.className = innerWidth < 900 ? 'is-small' : 'is-large'; }; fit(); addEventListener('resize', fit); ${on("p.classList.toggle('o');")}` },
};
// Pages with something the old site keeps to itself, and menus a copy got wrong once. Not one word is in the copy's sight that is not in the original's.
const T = '<button class="t" aria-label="Menu" aria-expanded="false">&#9776;</button>', NAV = (more = '') => `<nav id="p" class="q"><ul>${li}${more}</ul></nav>`;
const Q = '.t{display:none;background:none;border:0;color:#fff;font-size:24px}.q a{color:#fff}.q ul{display:flex;gap:14px}.in{display:none}.plus{display:none}.staff{display:none}body.signed .staff{display:block}@media(max-width:799px){.t{display:block}.q{display:none;position:absolute;top:60px;left:0;right:0;background:#246;padding:12px;z-index:3}.q.o{display:block}.q ul{display:block}.q .in.o{display:block}.plus{display:inline-block}}';
const OPENS = "const p = document.getElementById('p'); document.querySelector('.t').onclick = () => p.classList.toggle('o'); for (const x of document.querySelectorAll('.plus')) x.onclick = () => x.nextElementSibling.classList.toggle('o');";
const branch = (name, inside) => `<li><a href="/keeps/#${name}">${name}</a><button class="plus" aria-label="Open the list">+</button><ul class="in">${inside}</ul></li>`;
const KEEPS = {
  // links and words only members see, a draft, and a list that does open (a hidden link beside it once stopped every list)
  keeps: { header: T + NAV(`${branch('Cakes', '<li><a href="/keeps/#w">Wedding cake</a></li><li class="staff"><a href="/keeps/#c">Cost list</a></li>')}<li class="staff"><a href="/keeps/#m">My account</a></li><li style="display:none"><a href="/keeps/#d">Summer draft</a></li><li class="gone"><a href="/keeps/#o">Log out</a></li><li class="soft"><a href="/keeps/#e">Dealer prices</a></li>`).replace('</nav>', '<div class="staff"><p>Rye 1.10, code MILL22</p><a href="/keeps/#t">Trade order form</a></div></nav>'), css: Q, js: `document.querySelectorAll('.gone').forEach(e => e.remove()); document.querySelectorAll('.soft').forEach(e => { e.style.display = 'none'; }); ${OPENS}` },
  // more lists than there is patience for
  lists: { header: T + NAV(Array.from({ length: 17 }, (_, i) => branch(`Group${i + 1}`, `<li><a href="/keeps/#g${i}">Thing${i + 1}</a></li>`)).join('') + branch('Last', '<li><a href="/keeps/#z">Zebra</a></li><li class="staff"><a href="/keeps/#k">Staff rota</a></li>')), css: Q, js: OPENS },
  // no menu on a phone, and none is made up
  plain: { header: `<nav class="wide"><ul>${li}<li class="has"><a href="/keeps/#b">Bread<span hidden> for resellers</span></a><ul class="fly"><li><a href="/keeps/#r">Rye loaf</a></li><li class="staff"><a href="/keeps/#s">Staff loaf</a></li></ul></li><li style="display:none"><a href="/keeps/#p">Staff prices</a></li></ul></nav>`, css: '.fly{display:none;position:absolute}.has:hover .fly{display:block}.staff{display:none!important}' },
  // the bar with the button is drawn by a script, on a phone only
  bar: { header: `<nav id="top"><ul>${li}</ul></nav>`, css: '#top ul{display:flex;gap:20px}.mean{position:absolute;top:0;left:0;width:100%;min-height:60px;background:#0c1923;z-index:50}.mean a{display:block;color:#fff;padding:10px}.reveal{position:absolute!important;right:10px;top:8px;width:26px;height:26px}.reveal span{display:block;height:3px;background:#fff;margin-top:4px}.mean nav{margin-top:60px;background:#0c1923}', js: "const top_ = document.getElementById('top'); function fit() { let bar = document.querySelector('.mean'); if (innerWidth <= 767) { if (bar) return; top_.style.display = 'none'; bar = document.createElement('div'); bar.className = 'mean'; bar.innerHTML = '<a href=\"#nav\" class=\"reveal menu-reveal\"><span></span><span></span><span></span></a><nav><ul style=\"display:none\">' + top_.querySelector('ul').innerHTML + '</ul></nav>'; document.body.prepend(bar); const u = bar.querySelector('ul'); bar.querySelector('a').onclick = (e) => { e.preventDefault(); u.style.display = u.style.display === 'none' ? 'block' : 'none'; }; } else { if (bar) bar.remove(); top_.style.display = ''; } } fit(); addEventListener('resize', fit);" },
  // two buttons, two menus
  pair: { header: `<button class="t c" aria-label="Shop categories menu">&#9776;</button>${T.replace('class="t"', 'class="t m"')}${NAV()}<nav id="c" class="q"><a href="/keeps/#1">Rye</a> <a href="/keeps/#2">White</a></nav>`, css: Q, js: "for (const [b, m] of [['.c', 'c'], ['.m', 'p']]) document.querySelector(b).onclick = () => document.getElementById(m).classList.toggle('o');" },
  // links that come in one after the other, each by a style of its own; and a height the script measured
  steps: { header: T + NAV(), css: `${Q}@media(max-width:799px){.q li{opacity:0;transform:translateX(-30px)}}`, js: "const p = document.getElementById('p'); document.querySelector('.t').onclick = () => { const o = p.classList.toggle('o'); p.querySelectorAll('li').forEach((l, i) => setTimeout(() => { l.style.opacity = o ? 1 : ''; l.style.transform = o ? 'none' : ''; }, i * 30)); };" },
  high: { header: T + NAV(), css: `${Q}@media(max-width:799px){.q{display:block;max-height:0;overflow:hidden;padding:0}}`, js: "const p = document.getElementById('p'); document.querySelector('.t').onclick = () => { p.style.maxHeight = p.style.maxHeight ? '' : p.scrollHeight + 'px'; };" },
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };
// Pages where a copy once showed what the old site showed to nobody. `.gone`: a script takes it out before anybody sees it; `.soft`: it stays, hidden, and only an open menu would show it.
const TAKE = "document.querySelectorAll('.gone').forEach(e => e.remove());", RED = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="30"><rect width="90" height="30" fill="#c00"/></svg>')}`;
const SOFT = "document.querySelectorAll('.soft').forEach(e => { e.style.display = 'none'; });", PHONES = '@media(min-width:800px){.q{display:none}}@media(max-width:799px){.wide{display:none}}';
const TRAPS = {
  // the script writes on the page that this is a phone, and the menu's look goes by it
  phone: { header: T + NAV(''), css: `${Q}@media(max-width:799px){.q ul{display:grid;grid-template-columns:repeat(4,1fr)}.phone .q ul{grid-template-columns:1fr}.phone .q li{padding:9px}}`, js: `const fit = () => document.body.classList.toggle('phone', innerWidth < 800); fit(); addEventListener('resize', fit); ${OPENS}` },
  // its button opens nothing any more once the page was scrolled to its end
  spent: { header: T + NAV(''), css: Q, js: `${OPENS}const t = document.querySelector('.t'); addEventListener('scroll', () => { if (scrollY > 300) t.onclick = null; });` },
  // the script writes other words over those in the page, in the menu and beside it
  words: { header: T + NAV('<li class="who"><a href="/words/#a">Welcome back, Anna</a></li>'), css: Q, js: `document.querySelector('.who a').textContent = 'Sign in'; document.querySelector('.cost').textContent = 'From 19'; ${OPENS}`, after: '<p class="cost">Dealer price 12</p>' },
  // not words, and not links
  things: { header: T + NAV(`<li class="gone"><input placeholder="Trade code"></li><li class="gone"><img alt="Trade list" width="90" height="30" src="${RED}"></li><li class="gone bf"></li><li class="gone"><select><option>Dealer login</option></select></li>`), css: `${Q}.bf::before{content:"Members 20% off"}`, js: TAKE + OPENS },
  // a menu that opens without a script
  check: { header: `<input type="checkbox" id="c" style="position:absolute;opacity:0"><label class="t" for="c" aria-label="Menu">&#9776;</label>${WIDE}${NAV('<li class="soft"><a href="/check/#t">Trade door</a></li>')}`, css: `${Q}${PHONES}@media(max-width:799px){#c:checked~.q{display:block}}`, js: SOFT },
  // the same word where it is seen, and in the menu where it is not
  again: { header: WIDE + T + NAV('<li class="soft"><a href="/again/#in">Vouchers</a></li>'), css: Q + PHONES, js: SOFT + OPENS, after: '<p><a href="/again/#out">Vouchers</a></p>' },
  // a line the press adds, and a look for the last of the row
  last: { header: T + NAV(), css: `${Q}.q li:last-child a{background:rgb(212, 85, 10)}`, js: "const p = document.getElementById('p'); document.querySelector('.t').onclick = () => { if (p.classList.toggle('o')) p.firstElementChild.insertAdjacentHTML('beforeend', '<li class=\"call\"><a href=\"tel:1\">Call now</a></li>'); else p.querySelector('.call').remove(); };" },
  // a list folded to no height, opened by a part that is no button and does not look like one
  fold: { header: T + NAV('<li><div class="top-toggle">Cakes</div><div class="low"><a href="/fold/#w">Wedding cake</a><a class="gone" href="/fold/#c">Cost list</a></div></li>'), css: `${Q}.low{max-height:0;overflow:hidden}.top-toggle.on + .low{max-height:900px}`, js: `${TAKE}${OPENS}document.querySelector('.top-toggle').onclick = (e) => e.target.classList.toggle('on');` },
};
// Pages of one site, with time to open only three: each of the later ones has something of its own that a script takes out.
const LATER = Object.fromEntries(['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((n, i) => [n, { header: `${T}${NAV(`<li><a href="/two/">Two</a></li>${i > 1 ? `<li class="gone"><a href="/${n}/#t">Hidden${i}</a></li>` : ''}`)}`, css: Q, js: TAKE + OPENS }]));
// Menus that do not open where they stand: the old script puts them, or the links in them, somewhere else. And lists in a menu that wait for more than a press.
const LOW = '<div class="low"><a href="/leaf/#w">Wedding cake</a><a class="soft" href="/leaf/#c">Cost list</a></div>', HOME = NAV('<li class="staff"><a href="/made/#s">Staff door</a></li>');
const MOVED = {
  // the part it goes into is drawn by the script, which measures it by the page (site builders do)
  made: { header: `${HOME}${T}`, css: `${Q}@media(max-width:799px){.q.o{position:static}.over{position:absolute;top:60px;left:0;right:0;overflow:hidden;z-index:4}}`, js: "const p = document.getElementById('p'), t = document.querySelector('.t'), h = p.parentNode, o = document.createElement('div'); o.className = 'over'; o.style.display = 'none'; h.append(o); t.onclick = () => { if (p.classList.toggle('o')) { o.style.display = 'block'; o.style.height = document.body.scrollHeight + 'px'; o.append(p); p.style.transform = 'translateY(0px)'; } else { p.removeAttribute('style'); o.style.display = 'none'; h.insertBefore(p, t); } };" },
  // it is on the page
  over: { header: `${HOME}${T}<div class="over"></div>`, css: `${Q}.over{display:none}@media(max-width:799px){.q.o{position:static}.over.o{display:block;position:absolute;top:60px;left:0;right:0;z-index:4}}`, js: "const p = document.getElementById('p'), t = document.querySelector('.t'), o = document.querySelector('.over'), h = p.parentNode; t.onclick = () => { if (p.classList.toggle('o')) { o.classList.add('o'); o.append(p); } else { o.classList.remove('o'); h.insertBefore(p, t); } };" },
  // it is at the end of the page before anybody presses, and only there it has its look
  foot: { header: `${HOME}${T}`, css: `${Q}@media(max-width:799px){body>.q{display:block;position:fixed;top:60px;bottom:0;right:0;left:auto;width:280px;transform:translateX(100%);visibility:hidden}body.go>.q{transform:none;visibility:visible}}`, js: "const p = document.getElementById('p'), t = document.querySelector('.t'), h = p.parentNode, fit = () => { if (innerWidth < 800) document.body.append(p); else h.insertBefore(p, t); }; fit(); addEventListener('resize', fit); t.onclick = () => document.body.classList.toggle('go');" },
  // only the links go, into a list that stands empty on the page
  hold: { header: `${HOME}${T}`, css: `${Q}.side{display:none}@media(max-width:799px){.side.o{display:block;position:absolute;top:60px;left:0;width:240px;background:#246;z-index:4}.side a{display:block;padding:9px;color:#fff}}`, after: '<aside class="side"><p>Our pages</p><ul class="here"></ul></aside>', js: "const fit = () => { const to = document.querySelector(innerWidth < 800 ? '.here' : '#p ul'); document.querySelectorAll('#p li, .here li').forEach(l => to.append(l)); }; fit(); addEventListener('resize', fit); document.querySelector('.t').onclick = () => document.querySelector('.side').classList.toggle('o');" },
  // a list in a <details> that stays out of sight until the script has given it its class, and lies over the menu then
  leaf: { header: T + NAV(`<li><details><summary class="plus">Cakes</summary>${LOW.replace('<a', '<button class="shut-it">Cakes</button><a')}</details></li>`), css: `${Q}@media(max-width:799px){.q .low{position:absolute;inset:0;background:#135;visibility:hidden;transform:translateX(100%)}.q .go .low{visibility:visible;transform:none}}`, js: `${SOFT}${OPENS.replace(/for \(const x.*/, '')}const d = document.querySelector('details'); d.firstChild.onclick = () => setTimeout(() => d.classList.toggle('go', d.open), 10); document.querySelector('.shut-it').onclick = () => { d.classList.remove('go'); setTimeout(() => { d.open = false; }, 200); };` },
  // a list folded to no height, whose links stand side by side with others in it; and one a tick in a box opens
  flat: { header: T + NAV(`<li><div class="top-toggle">Cakes</div><div class="low"><p><a href="/flat/#w">Wedding cake</a></p><p><a href="/flat/#b">Birthday cake</a></p></div></li>`), css: `${Q}.low{max-height:0;overflow:hidden}.top-toggle{cursor:pointer}.top-toggle.on + .low{max-height:900px}`, js: `${OPENS}document.querySelector('.top-toggle').onclick = (e) => e.target.classList.toggle('on');` },
  // something floats over the foot of every page, and the last link of the menu is under it
  badge: { header: T + NAV('<li class="end"><a href="/badge/#g">Give</a></li>'), css: `${Q}@media(max-width:799px){.q.o{position:fixed;bottom:0}.end{position:absolute;bottom:10px}}.made-by{position:fixed;bottom:0;left:0;right:0;height:70px;background:#000;color:#fff;z-index:9}`, js: OPENS, after: '<div class="made-by">Made with love</div>' },
  tick: { header: T + NAV(`<li><input type="checkbox" id="k" class="box"><label class="plus" for="k">Cakes</label>${LOW}</li>`), css: `${Q}.box,.low{display:none}.box:checked~.low{display:block}`, js: SOFT + OPENS.replace(/for \(const x.*/, '') },
};
// What a review of the menus found: a site is not to notice that its menu was tried, and what its script took away stays away at any width and under any finger.
const ROOMY = 'const p = document.getElementById("p"); document.querySelector(".t").onclick = () => p.classList.toggle("o");';
const FOUND = {
  // every press tells the old site something, and the menu holds buttons that do things
  send: { header: T + NAV('<li><button class="clear">Empty the basket</button><a class="done" href="/send/#u">Undo</a></li><li><button class="off">Sign out</button><a class="done" href="/send/#i">Sign in again</a></li>'), css: `${Q}.done{display:none}`, js: `${ROOMY}document.querySelector('.t').addEventListener('click', () => fetch('/pressed', { method: 'POST', body: 'x' })); document.querySelector('.clear').onclick = () => fetch('/basket/empty'); document.querySelector('.off').onclick = () => fetch('/off');` },
  // a link only a tablet has, which the script takes away for whoever is not signed in
  tablet: { header: T + NAV('<li class="trade gone"><a href="/tablet/#t">Trade orders</a></li>'), css: `${Q}.trade{display:none}@media(min-width:700px){.trade{display:list-item}}`, js: TAKE + ROOMY },
  // a list that shows under a finger or the Tab key, with such a link in it
  finger: { header: T + NAV('<li class="has"><a href="/finger/#c">Cakes</a><ul class="low"><li><a href="/finger/#r">Rolls</a></li><li class="gone"><a href="/finger/#d">Dealer list</a></li></ul></li>'), css: `${Q}.low{display:none!important}.has:hover>.low,.has:focus-within>.low{display:block!important}`, js: TAKE + ROOMY },
  // links and words the old site hides from outside the menu: by a name its script gives the page, by a style it writes, or only on a wider window
  guest: { header: T + NAV('<li class="has"><a href="/guest/#c">Cakes</a><div class="low"><a href="/guest/#r">Rolls</a><p class="members"><a href="/guest/#d">Dealer list</a></p><p class="price">Trade price 1.10</p></div></li><li class="trade members"><a href="/guest/#t">Trade orders</a></li>'), css: `${Q}.low{display:none!important}.has:hover>.low,.has:focus-within>.low{display:block!important}.trade{display:none}@media(min-width:600px){.trade{display:list-item}}.is-guest .members{display:none!important}`, js: `document.body.classList.add('is-guest'); document.head.insertAdjacentHTML('beforeend', '<style>.price{display:none}</style>'); ${ROOMY}` },
  // a link a tablet has and a phone has not, for everybody; and one the script puts in front of the others
  more: { header: T + NAV('<li class="trade"><a href="/more/#t">Book a table</a></li>'), css: `${Q}.trade{display:none}@media(min-width:700px){.trade{display:list-item}}`, js: `document.querySelector('#p ul').insertAdjacentHTML('afterbegin', '<li><a href="/more/#x">Christmas offers</a></li>'); ${ROOMY}` },
  // a button that signs out, in the header of a page without a phone menu, and one in a menu that only its name tells of
  door: { header: '<button class="nav-btn nav-logout" id="nav-out"><i></i></button>', js: "document.getElementById('nav-out').onclick = () => fetch('/off?by=button');" },
  names: { header: T + NAV('<li><button class="js-logout"><i>x</i></button><a class="done" href="/names/#i">Sign in again</a></li><li><button class="go">Session</button><a class="done" href="/names/#j">Again</a></li>'), css: `${Q}.done{display:none}`, js: `${ROOMY}document.querySelector('.js-logout').onclick = () => fetch('/off?by=name'); document.querySelector('.go').onclick = () => fetch('/api/logout?now=1');` },
  // lists in lists, three deep, whose buttons come in sight one after the other; one link in the deepest is taken away by the script
  deep: { header: T + NAV('<li class="has"><a href="/deep/#c">Cakes</a><button class="plus one">+</button><ul class="in"><li><a href="/deep/#r">Rolls</a></li><li class="has"><a href="#">Wedding</a><button class="plus two">+</button><ul class="in"><li><a href="/deep/#t">Three tiers</a></li><li class="has"><a href="/deep/#f">Flowers</a><button class="plus three">+</button><ul class="in"><li><a href="/deep/#s">Sugar roses</a></li><li class="trade"><a href="/deep/#x">Trade roses</a></li></ul></li></ul></li></ul></li>'), css: `${Q}.q .in{display:none}.q .in.o{display:block}.plus{display:inline-block}.gone{display:none!important}`, js: `${ROOMY}for (const x of document.querySelectorAll('.plus')) x.onclick = () => x.nextElementSibling.classList.toggle('o'); document.querySelector('.trade').classList.add('gone');` },
  // a folder that waits beside the menu, away from its button, which is a link to a page of its own; and one that nothing opens
  folder: { header: T + `<div id="p" class="q"><div class="root"><a href="/folder/#w">Work</a><a href="/folder/#o">About us</a><a href="/folder/all/" data-folder-id="/all">Projects</a></div><div class="side" data-folder="/all"><a href="/" data-action="back">Back</a><a href="/folder/#h">Houses</a><a href="/folder/#g">Gardens</a></div><div class="side" data-folder="/none"><a href="/folder/#n">Barns</a></div></div>`, css: `.t{display:none;background:none;border:0;color:#fff;font-size:24px}.q a{color:#fff;display:block;padding:6px}.side{display:none}@media(max-width:799px){.t{display:block}.q{visibility:hidden;position:absolute;top:60px;left:0;width:100%;height:400px;overflow:hidden;background:#246;z-index:3}.q.o{visibility:visible}.root,.side{display:block;position:absolute;inset:0;transform:translateX(0)}.side{transform:translateX(100%)}.q.in .root{transform:translateX(-100%)}.side.now{transform:none}}`, js: `${ROOMY}const f = document.querySelector('.side'); document.querySelector('[data-folder-id]').onclick = (e) => { e.preventDefault(); f.classList.add('now'); p.classList.add('in'); }; document.querySelector('[data-action=back]').onclick = (e) => { e.preventDefault(); f.classList.remove('now'); p.classList.remove('in'); };` },
  // a list that opens by a drawing
  drawing: { header: T + NAV('<li><a href="/drawing/#c">Cakes</a><svg class="ar" viewBox="0 0 9 9" width="24" height="24"><path d="M1 3l3 3 3-3"/></svg><ul class="low"><li><a href="/drawing/#r">Rolls</a></li></ul></li>'), css: `${Q}.q .low{display:none}.q .op>.low{display:block}.ar{cursor:pointer}`, js: `${ROOMY}document.querySelector('svg.ar').addEventListener('click', (e) => e.currentTarget.parentElement.classList.toggle('op'));` },
  // a list that waits beside the menu, in a menu whose look the script brings with it
  beside: { header: T + NAV('<li><button class="more">Cakes</button><div class="low"><button class="shut-it">Back</button><a href="/beside/#r">Rolls</a><a href="/beside/#w">Wedding cake</a></div></li>'), css: `${Q}.low{position:absolute;top:0;left:0;width:100%;height:100%;background:#135;transform:translateX(100%);visibility:hidden}.op>.low{transform:none;visibility:visible}`, js: `const look = new CSSStyleSheet(); look.replaceSync('@media(max-width:799px){.q.o{display:block;position:fixed;top:60px;left:0;bottom:0;width:320px;overflow:hidden;background:#246;padding:20px;letter-spacing:1px}}'); document.adoptedStyleSheets = [look]; ${ROOMY}const l = document.querySelector('.more').parentElement; document.querySelector('.more').onclick = () => l.classList.add('op'); document.querySelector('.shut-it').onclick = () => l.classList.remove('op');` },
};
/** What the third look at the menus found: words written over, looks that hide, many lists and lists that take their time, and presses with effects. */
const DARK = ['top:-9999px;position:absolute', 'display:inline-block;transform:translateY(-3000px)', 'opacity:.01', 'position:absolute;clip:rect(0,0,0,0)', 'clip-path:inset(100%)', 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(1px,1px,1px,1px)', 'position:absolute;left:-9999px'];
const WAYS = {
  // the script writes other words over some in a list under a finger, and over a line only a tablet has
  words: { header: T + NAV('<li class="has"><a href="/words/#c">Cakes</a><div class="low"><a href="/words/#r">Rolls</a><p class="cost">Trade price 1.10</p></div></li><li class="call"><a href="/words/#n">Staff line 0199</a></li>'), css: `${Q}.low{display:none!important}.has:hover>.low,.has:focus-within>.low{display:block!important}.call{display:none}@media(min-width:700px){.call{display:list-item}}`, js: `document.querySelector('.cost').textContent = 'Price 2.20'; document.querySelector('.call a').textContent = 'Call us'; ${ROOMY}` },
  // links the script hides by a look that leaves them their place
  dark: { header: T + NAV(DARK.map((_, i) => `<li><a class="d${i}" href="/dark/#${i}">Secret ${i}</a></li>`).join('')), css: `${Q}${DARK.map((d, i) => `.out .d${i}{${d}}`).join('')}`, js: `document.body.classList.add('out'); ${ROOMY}` },
  // more lists under a finger than there are fingers, and one with two more inside each other
  many: { header: T + NAV(Array.from({ length: 13 }, (_, i) => `<li class="has"><a href="/many/#c${i}">Kind ${i}</a><ul class="low"><li><a href="/many/#r${i}">Loaf ${i}</a></li>${i === 5 ? '<li class="has"><a href="/many/#x">Inner</a><ul class="low"><li class="has"><a href="/many/#y">Deeper</a><ul class="low"><li><a href="/many/#z">Deepest</a></li></ul></li></ul></li>' : ''}</ul></li>`).join('')), css: `${Q}.q .low{display:none}.q .has:hover>.low,.q .has:focus-within>.low{display:block}`, js: ROOMY },
  // lists that open and shut only after a while; and menu links that come in one after the other, the last of them lower than the window
  slow: { header: T + NAV(['Rye', 'Oat', 'Malt', 'Fig'].map(n => `<li class="has"><a href="/slow/#${n}">${n}</a><button class="more">+</button><ul class="low"><li><a href="/slow/#${n}l">${n} loaf</a></li></ul></li>`).join('')), css: `${Q}.q .low{max-height:0;overflow:hidden;display:block;transition:max-height .5s}.q .op>.low{max-height:200px}`, js: `${ROOMY}document.querySelectorAll('.more').forEach(b => b.onclick = () => setTimeout(() => b.parentNode.classList.toggle('op'), 400));` },
  row: { header: T + NAV(Array.from({ length: 16 }, (_, i) => `<li><a href="/row/#${i}">Stop ${i}</a></li>`).join('')), css: `${Q}.q.o{max-height:260px;overflow-y:auto}.q li{opacity:0;padding:5px}.q li.on{opacity:1}@media(min-width:800px){.q li{opacity:1}}`, js: `${ROOMY}document.querySelector('.t').addEventListener('click', () => document.querySelectorAll('#p li').forEach((l, i) => setTimeout(() => l.classList.add('on'), 90 * i)));` },
  // a picture and a line of words that never stand still
  floats: { header: T + NAV(''), css: `${Q}@keyframes up{from{transform:translateY(-140px)}to{transform:translateY(160px)}}@keyframes by{from{margin-left:0}to{margin-left:190px}}.fly{display:block;animation:up .73s linear infinite alternate}.run{animation:by 1.1s linear infinite alternate}`, js: ROOMY, after: '<div class="show"><img class="fly" width="90" height="60" alt="A loaf" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2290%22 height=%2260%22%3E%3Crect width=%2290%22 height=%2260%22 fill=%22%23a63%22/%3E%3C/svg%3E"><p class="run">Fresh today</p></div>' },
  // buttons of lists whose names sound like an effect
  called: { header: T + NAV(['reset-list btn', 'toggle remove-all-styles', 'js-login-logout-toggle'].map((c, i) => `<li><button class="${c}">Kind ${i}</button><ul class="low"><li><a href="/called/#l${i}">Loaf ${i}</a></li></ul></li>`).join('')), css: `${Q}.q .low{display:none}.q .op>.low{display:block}`, js: `${ROOMY}document.querySelectorAll('.q button').forEach(b => b.onclick = () => b.parentNode.classList.toggle('op'));` },
  // buttons nothing tells of, that ask for what empties and signs out by a picture, a script, another window and an address
  asks: { header: T + NAV(['×', 'Salir', 'End visit', 'Start over', 'Other'].map((t, i) => `<li><button id="a${i}">${t}</button><a class="done" href="/asks/#d${i}">Done ${i}</a></li>`).join('')), css: `${Q}.done{display:none}`, js: `${ROOMY}const on = (i, f) => { document.getElementById('a' + i).onclick = f; }; on(0, () => fetch('/cart/clear.js')); on(1, () => { new Image().src = '/logout?now=1'; }); on(2, () => { const s = document.createElement('script'); s.src = '/session/logout.js'; document.body.append(s); }); on(3, () => fetch('/cart/change?line=1&quantity=0')); on(4, () => { open('/signout'); location.href = '/logout'; });` },
};
// Seven pages with time to open only three, on a theme that names each page on <body> and has an id on the part around the menu only.
const BODIES = Object.fromEntries(['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((n) => [n, { body: ` class="inner tmpl-${n}"`, header: `<div id="masthead">${T}${NAV('<li><a href="/two/">Two</a></li>')}</div>`, css: `${Q}@media(max-width:799px){.going .q{display:block;position:absolute;top:60px;left:0;right:0;background:#246;z-index:3}}`, js: "document.querySelector('.t').onclick = () => document.body.classList.toggle('going');" }]));
const ARGS = { later: ['--check-minutes=0.02'], bodies: ['--check-minutes=0.02'] };
/** "-off": the same site copied without trying its menus. */
const SITES = { site: SITE, keeps: KEEPS, traps: TRAPS, later: LATER, 'site-off': SITE, 'keeps-off': KEEPS, 'traps-off': TRAPS, moved: MOVED, 'moved-off': MOVED, found: FOUND, ways: WAYS, bodies: BODIES };
const listen = (fn) => new Promise(r => { const s = http.createServer(fn); s.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections?.(); s.close(); } })); });

const made = {};
/** Each of the two sites is copied once, the way the service does it: a plain run, with --menu-shim, into a folder named from where it runs. */
const ready = (which = 'site', SITE = SITES[which]) => (made[which] ||= (async () => {
  const got = [], site = await listen((req, res) => {
    if (req.method !== 'GET' || /^\/(basket|off|api|cart|logout|session|signout)/.test(req.url)) got.push(`${req.method} ${req.url}`);
    const k = new URL(req.url, 'http://x').pathname.replace(/^\/|\/$/g, '') || Object.keys(SITE)[0];
    if (!SITE[k]) { res.writeHead(404).end(); return; }
    const html = doc({ title: k, all: Object.keys(SITE), ...SITE[k] });
    res.writeHead(200, { 'content-type': TYPES['.html'] }).end(k === 'width' ? html.replace('<body>', '<body class="is-small">') : html);
  });
  const child = spawn(process.execPath, [fileURLToPath(new URL('../cli/index.mjs', import.meta.url)), 'rescue', site.url, `--out=${which}`, '--menu-shim', '--max-minutes=10', '--delay=0', ...(ARGS[which] || []), ...(/-off$/.test(which) ? ['--no-menu-check'] : [])], { cwd: TMP, env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0' } });
  let said = '';
  child.stdout.on('data', d => { said += d; }); child.stderr.on('data', d => { said += d; });
  const code = await new Promise(r => child.on('close', r));
  assert.equal(code, 0, said);
  if (process.env.SAY) console.error(said.split('\n').filter(l => /phone menu/.test(l)).map(l => l.slice(0, 170)).join('\n'));
  ends.push(() => site.close());
  const dir = path.join(TMP, which);
  const copy = await listen((req, res) => {
    let f = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
  });
  const b = await startBrowser(pw, browser.path);
  ends.push(() => b.close(), () => copy.close());
  return { said, got, dir, b, url: copy.url, old: site.url, html: (k) => readFileSync(path.join(dir, k, 'index.html'), 'utf8'), report: readFileSync(path.join(dir, 'RESCUE-REPORT.md'), 'utf8') };
})());

const WORDS = { subs: ['First', 'Fourth'] };
/** The links of the menu a visitor sees: in sight, and not under something else. */
const inSight = (page) => page.evaluate(() => [...document.querySelectorAll('a[href]')].filter(a => {
  if (a.closest('main') || a.classList.contains('logo')) return false;
  const r = a.getBoundingClientRect(), cs = getComputedStyle(a), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && !!e && (a === e || a.contains(e) || e.contains(a));
}).map(a => a.textContent.trim().replace(/\s+v$/, '')));
const press = async (page) => { const t = page.locator('[data-kiln-menu-toggle]:visible, summary:visible').first(); await t.click({ timeout: 3000 }); await page.waitForTimeout(450); };
const asked = (kind) => WORDS[kind] || NAMES;
const holds = (seen, kind) => asked(kind).every(w => seen.some(s => s.toLowerCase() === w.toLowerCase()));

for (const kind of KINDS.filter(k => !['none', 'broken', 'never'].includes(k))) {
  test(`menus, in a browser: ${kind}`, { skip: SKIP, timeout: 400000 }, async () => {
    const { b, url } = await ready(), page = await b.newPage({ viewport: { width: 390, height: 844 } }), faults = [];
    page.on('pageerror', e => faults.push(e.message));
    try {
      const at = `${url}/${kind}/`;
      await page.goto(at); await page.waitForTimeout(150);
      const state = () => page.evaluate(() => document.documentElement.outerHTML.replace(/ aria-expanded="[^"]*"| style=""/g, ''));
      const before = await state();
      assert.deepEqual(await inSight(page), [], 'closed when the page loads');
      await press(page);
      assert.ok(holds(await inSight(page), kind), `the button opens the menu: ${await inSight(page)}`);
      if (kind !== 'native') {                                     // <details> closes as the browser has it
        await page.keyboard.press('Escape'); await page.waitForTimeout(450);
        assert.deepEqual(await inSight(page), [], 'Escape closes it');
        assert.equal(await state(), before, 'and nothing of the page is left changed');
        await press(page);
        await page.mouse.click(kind === 'over' ? 380 : 8, 835); await page.waitForTimeout(450);
        if (kind !== 'style' && kind !== 'long') assert.deepEqual(await inSight(page), [], 'a press outside closes it');
        else { await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
        await press(page);
        await page.evaluate(() => { for (const a of document.querySelectorAll('a[href]')) a.addEventListener('click', e => e.preventDefault()); });
        await page.evaluate(() => [...document.querySelectorAll('a[href]')].find(a => !a.closest('main') && a.getBoundingClientRect().width > 1 && a.textContent.trim().toLowerCase() === 'fourth').click());
        await page.waitForTimeout(450);
        assert.deepEqual(await inSight(page), [], 'a link in it closes it');
      }
      if (!['far', 'side', 'over'].includes(kind)) {          // these are closed by a button of their own, or cover it
        if (kind !== 'native') await press(page);
        await press(page);
        assert.deepEqual(await inSight(page), [], 'the button closes it');
      }
      await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(200);
      if (kind === 'width') return;                                 // (which header a computer gets is no matter of the menu)
      const wide = await inSight(page);
      assert.deepEqual(wide.map(w => w.toLowerCase()), NAMES.map(w => w.toLowerCase()), 'a computer shows its own menu and nothing of this');
      assert.equal(await page.locator('[data-kiln-menu-toggle]:visible').count(), 0, 'and no button');
      assert.deepEqual(faults, []);
    } finally { await page.close(); }
  });
}

test('menus, in a browser: the open menu stands where the original\'s stood, and a drawer is on its own side', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url } = await ready();
  const wants = { class: [0, 60, 390], side: [130, 0, 260], drawn: [0, 60, 390], over: [0, 0, 280] };
  for (const [kind, [left, top, width]] of Object.entries(wants)) {
    const page = await b.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await page.goto(`${url}/${kind}/`); await press(page);
      const box = await page.evaluate(() => { const r = document.querySelector('[data-kiln-menu-box]').getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round); });
      assert.ok(Math.abs(box[0] - left) <= 2 && Math.abs(box[1] - top) <= 2 && Math.abs(box[2] - width) <= 40, `${kind}: ${box}`);
    } finally { await page.close(); }
  }
});

test('menus, in a browser: a branch opens by its arrow and closes again, and a long menu scrolls to its end', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url } = await ready(), page = await b.newPage({ viewport: { width: 390, height: 600 } });
  try {
    await page.goto(`${url}/subs/`); await press(page);
    assert.ok(!(await inSight(page)).includes('Inner one'), 'shut until it is asked for, as on the old site');
    await page.locator('[data-kiln-menu-sub]').click(); await page.waitForTimeout(100);
    assert.ok((await inSight(page)).includes('Inner two'));
    await page.locator('[data-kiln-menu-sub]').click(); await page.waitForTimeout(100);
    const seen = await inSight(page);
    assert.ok(!seen.includes('Inner one') && seen.includes('First'), String(seen));
    await page.goto(`${url}/long/`); await press(page);
    assert.ok(!(await inSight(page)).includes('Number 26'));
    await page.mouse.move(100, 300); for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(40); }
    assert.ok((await inSight(page)).includes('Number 26'), 'the last link can be reached');
  } finally { await page.close(); }
});

test('menus, in a browser: a button of any tag works from the keyboard', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url } = await ready(), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${url}/div/`);
    await page.locator('[data-kiln-menu-toggle]').focus(); await page.keyboard.press('Enter');
    assert.ok(holds(await inSight(page), 'div'));
    assert.equal(await page.locator('[data-kiln-menu-toggle]').getAttribute('aria-expanded'), 'true');
  } finally { await page.close(); }
});

test('menus, in a browser: a page without a menu gets none, a drawn menu brings no handler, and the report is true', { skip: SKIP, timeout: 400000 }, async () => {
  const { html, report, said } = await ready();
  for (const k of ['none', 'broken', 'never']) assert.ok(!html(k).includes('data-kiln-menu-'), `${k}: no menu where none opened`);
  assert.ok(!html('drawn').includes('onclick'), 'nothing a browser runs came with the drawn part');
  assert.match(html('drawn'), /data-kiln-menu-panel=""/);
  for (const k of ['class', 'drawn', 'far', 'over']) assert.match(html(k), /data-cms-menu="main"/, `${k}: the menu of a computer is still the one the owner edits`);
  assert.match(report, /- Phone menu: works on /);
  assert.match(report, /look at \/broken\/ on a phone\. We could not copy the old site's own menu/);
  assert.match(report, /no menu button on a phone on [^\n]*\/never\//);
  assert.ok(!/did not come across|on every page/.test(report), report);
  assert.doesNotMatch(said, /phone menu unknown/);
});

/** Every file of a folder, by its way in it. */
const files = (dir, at = '') => readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(dir, path.join(at, e.name)) : [path.join(at, e.name)]));
for (const which of ['site', 'keeps', 'traps', 'moved']) {
  test(`menus, in a browser: with the menus every page is the page it is without them, but for the menu's own marks: ${which}`, { skip: SKIP, timeout: 900000 }, async () => {
    const on = await ready(which), off = await ready(`${which}-off`), text = (x, f) => bare(readFileSync(path.join(x.dir, f), 'utf8')), here = files(on.dir).filter(f => !/kiln-menu\.js$|RESCUE-REPORT/.test(f));
    assert.deepEqual(here.sort(), files(off.dir).filter(f => !/kiln-menu\.js$|RESCUE-REPORT/.test(f)).sort());
    for (const f of here.filter(f => /\.(html|css|js|json)$/.test(f))) assert.equal(text(on, f), text(off, f), f);
    assert.ok(here.filter(f => /\.html$/.test(f) && /data-kiln-menu-toggle/.test(readFileSync(path.join(on.dir, f), 'utf8'))).length >= (which === 'traps' ? 5 : 6), 'and the menus are there');
    const about = (x) => x.report.split('\n').filter(l => /^- /.test(l) && !/Phone menu|--out|npx|posted into the old site: none/.test(l)).join('\n');
    assert.equal(about(on), about(off), 'and the report says nothing else than before');
  });
}

test('menus, in a browser: the editor changes the menu of such a copy as before, and its phone menu still opens', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url, html } = await ready(), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try {
    for (const kind of ['width', 'class', 'far']) {
      // what the editor's "Save to all pages" does with a page
      const was = html(kind), inner = menuInner(was, 'main'), rows = menuLinks(inner);
      assert.deepEqual(rows.map(l => l.label), NAMES, `${kind}: every link of the menu is there to change`);
      const asked = [...rows.map((l, from) => ({ ...l, from })), { label: 'Cakes', href: '/cakes/', from: null }];
      const res = applyEdits(was, [{ key: 'main', html: rewriteMenu(inner, rows, asked) }]), now = res.html ?? res.text ?? res;
      assert.match(menuInner(now, 'main'), /<a href="\/cakes\/">Cakes<\/a>/);
      await page.route(`**/${kind}/`, r => r.fulfill({ contentType: 'text/html', body: now }));
      await page.goto(`${url}/${kind}/`); await press(page);
      const seen = await inSight(page);
      assert.ok(holds(seen, kind), `${kind}: ${seen}`);
      if (kind === 'width') assert.ok(seen.includes('Cakes'), 'one menu for both widths shows the change on a phone');
    }
  } finally { await page.close(); }
});

/** The words in sight, with where they stand: not see-through, not cut off, not beside the window. */
const wordsNow = (page) => page.evaluate(() => {
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), g = document.createRange();
  for (let n; (n = w.nextNode());) {
    const e = n.parentElement;
    if (!n.data.trim() || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    g.selectNodeContents(n);
    const r = g.getBoundingClientRect();
    let [l, t, x, b] = [Math.max(0, r.left), r.top, Math.min(innerWidth, r.right), r.bottom];
    for (let p = e; p && p !== document.body; p = p.parentElement) if (/hidden|clip/.test(getComputedStyle(p).overflowY)) { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); x = Math.min(x, q.right); t = Math.max(t, q.top); b = Math.min(b, q.bottom); }
    if (x - l < 2 || b - t < 2) continue;
    const o = document.elementFromPoint((l + x) / 2, (t + b) / 2);
    out.push(`${n.data.replace(/\s+/g, ' ').trim()} @${[r.left, r.top + scrollY].map(Math.round)}${t < innerHeight && o && o !== e && !o.contains(e) && !e.contains(o) ? ' covered' : ''}`);
  }
  return out;
});
/** On a phone: the words in sight with the menu shut, and those that come in sight with it open, each list of it opened too. On a computer: the words and where they stand. */
async function everyState(b, address) {
  const out = { opens: new Set() }, page = await b.newPage({ viewport: { width: 1440, height: 900 } }), plain = (l) => l.map(w => w.replace(/ @.*/, ''));
  try {
    await page.goto(address); await page.waitForTimeout(200);
    out.wide = await wordsNow(page);
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto('about:blank'); await page.goto(address); await page.waitForTimeout(200);
    out.shut = plain(await wordsNow(page));
    const add = async () => { for (const w of plain(await wordsNow(page))) if (!out.shut.includes(w)) out.opens.add(w); };
    for (const t of await page.locator('.t:visible, .reveal:visible, [data-kiln-menu-toggle]:visible').all()) {
      await t.click(); await page.waitForTimeout(400); await add();
      for (const sel of ['.plus', '.top-toggle']) for (let i = 0, n = await page.locator(sel).count(); i < n; i++) { await page.locator(sel).nth(i).evaluate(e => e.click()); await page.waitForTimeout(30); await add(); }
      out.fields = await page.evaluate(() => [...document.querySelectorAll('nav input, nav select, nav img, .bf')].filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 0).length);
      await t.click(); await page.waitForTimeout(400);
    }
    return out;
  } finally { await page.close(); }
}
/** What the copy's menu opens was in the old site's open menu, and a computer shows the page it shows without the menu. */
const holdsBack = async (kind, site = 'keeps') => {
  const { b, url, old } = await ready(site), was = await everyState(b, `${old}/${kind}/`), now = await everyState(b, `${url}/${kind}/`);
  assert.deepEqual([...now.opens].filter(w => !was.opens.has(w)), [], `${kind}: everything the menu shows was in the old site's menu`);
  if (SITES[`${site}-off`]) assert.deepEqual(now.wide, (await everyState(b, `${(await ready(`${site}-off`)).url}/${kind}/`)).wide, `${kind}: the same words in the same places on a computer`);
  if (kind !== 'check') for (const w of NAMES) assert.ok(now.opens.has(w) || (kind === 'bar' && now.shut.includes(w)), `${kind}: the menu shows ${w}: ${[...now.opens]}`);
  return { ...now, was };
};
for (const kind of ['keeps', 'lists', 'bar', 'pair']) {
  test(`menus, in a browser: what the old site's open menu did not show is not in the copy's: ${kind}`, { skip: SKIP, timeout: 900000 }, async () => {
    const now = await holdsBack(kind);
    if (kind === 'keeps') { assert.ok(now.opens.has('Wedding cake'), 'the list beside the hidden links opens'); for (const w of ['Cost list', 'My account', 'Log out', 'Dealer prices', 'Summer draft']) assert.ok(!now.opens.has(w), w); }
    if (kind === 'lists') { for (const w of ['Thing1', 'Thing17', 'Zebra']) assert.ok(now.opens.has(w), `${w} opens by its button`); assert.ok(!now.opens.has('Staff rota')); }
  });
}
for (const kind of ['words', 'things', 'again', 'last', 'fold', 'phone', 'spent']) {
  test(`seen, in a browser: nothing comes in sight with the copy's menu that was not in the old one: ${kind}`, { skip: SKIP, timeout: 900000 }, async () => {
    const now = await holdsBack(kind, 'traps'), { b, url } = await ready('traps'), page = await b.newPage({ viewport: { width: 390, height: 844 } });
    try {
      if (kind === 'things') assert.equal(now.fields, 0, 'no field, picture or written mark either');
      if (kind === 'fold') assert.ok(now.opens.has('Wedding cake') && !now.opens.has('Cost list'), 'the list opens in the copy');
      if (kind === 'words') assert.ok(now.wide.some(w => w.startsWith('Welcome back, Anna @')) && now.wide.some(w => w.startsWith('Dealer price 12 @')), 'the rest of the page is no matter of the menu');
      await page.goto(`${url}/${kind}/`); await press(page);
      if (kind === 'phone') {
        assert.deepEqual(await page.evaluate(() => { const at = [...document.querySelectorAll('#p li')].slice(0, 2).map(e => e.getBoundingClientRect()); return [at[1].top > at[0].top + 20, document.body.classList.contains('phone')]; }), [true, true], 'one link under the other, as on the old phone');
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(() => document.body.classList.contains('phone')), false, 'and the page itself is as it was');
      }
      if (kind === 'again') assert.equal(await page.evaluate(() => [...document.querySelectorAll('a[href$="#in"]')].filter(a => a.checkVisibility()).length), 0, 'the same word at another address is no excuse');
      if (kind === 'last') {
        assert.ok((await inSight(page)).includes('Call now'));
        await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1440, height: 900 });
        assert.equal(await page.evaluate(() => getComputedStyle([...document.querySelectorAll('#p li')].at(-1).firstChild).backgroundColor), 'rgb(212, 85, 10)');
        assert.equal(await page.locator('#p li').count(), NAMES.length);
      }
    } finally { await page.close(); }
  });
}
for (const kind of Object.keys(MOVED)) {
  test(`menus, in a browser: a menu that opens in another place, or a list in it that waits for more than a press: ${kind}`, { skip: SKIP, timeout: 900000 }, async () => {
    const now = await holdsBack(kind, 'moved'), { b, url, old, report } = await ready('moved'), page = await b.newPage({ viewport: { width: 390, height: 844 } }), was = await b.newPage({ viewport: { width: 390, height: 844 } });
    try {
      assert.ok(!now.opens.has('Staff door') && !now.opens.has('Cost list'), [...now.opens].join());
      const at = (p) => p.evaluate(() => [...document.querySelectorAll('#p li > a, .here li > a')].filter(a => a.checkVisibility()).map(a => { const r = a.getBoundingClientRect(); return [a.textContent, Math.round(r.left), Math.round(r.top)]; }));
      await was.goto(`${old}/${kind}/`); await was.locator('.t').click(); await was.waitForTimeout(400);
      await page.goto(`${url}/${kind}/`);
      const text = () => page.evaluate(() => { for (const e of document.querySelectorAll('[aria-expanded]')) e.removeAttribute('aria-expanded'); return document.body.innerHTML; }), first = await text();
      await press(page);
      assert.deepEqual(await at(page), await at(was), 'the links stand where they stood');
      if (kind === 'badge') assert.ok(now.opens.has('Give'));
      if (['leaf', 'flat', 'tick'].includes(kind)) {
        const link = page.locator('a', { hasText: 'Wedding cake' }).first(), open = page.locator('.plus, .top-toggle').first();
        assert.equal(await link.isVisible() && kind !== 'flat', false, 'shut at first');
        await open.click(); await page.waitForTimeout(200);
        assert.ok(await link.evaluate(a => { const r = a.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return a.contains(e); }), 'a finger reaches it');
        if (kind === 'leaf') { await page.locator('.shut-it').click(); await page.waitForTimeout(100); assert.equal(await link.isVisible(), false); assert.ok(await page.locator('#p').isVisible(), 'back to the menu, which stays open'); }
        else await open.click();
      }
      await page.keyboard.press('Escape'); await page.waitForTimeout(100);
      assert.equal(await text(), first, 'and the page is as it was, everything in its own place');
      assert.ok(!report.split('\n').some(l => l.includes('Phone menu: look at') && l.includes(`/${kind}/`)), report);
    } finally { await page.close(); await was.close(); }
  });
}
test('menus, in a browser: the old site is sent nothing while its menu is tried, and no button that empties or signs out is pressed', { skip: SKIP, timeout: 900000 }, async () => {
  const { got, report } = await ready('found');
  assert.deepEqual(got, []);
  assert.match(report, /Phone menu: works/);
});
test('menus, in a browser: a link the old script had taken away stays out of the open menu at the width of a tablet, under a finger and with the Tab key', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, report } = await ready('found');
  for (const [kind, width, gone, there] of [['tablet', 760, 'Trade orders', 'First'], ['finger', 390, 'Dealer list', 'Rolls'], ['finger', 760, 'Dealer list', 'Rolls'], ['guest', 390, 'Dealer list', 'Rolls'], ['guest', 760, 'Dealer list', 'Rolls'], ['guest', 760, 'Trade orders', 'Rolls'], ['more', 390, 'Book a table', 'Christmas offers'], ['more', 760, 'Trade orders', 'Book a table']]) {
    const page = await b.newPage({ viewport: { width, height: 844 } }), all = new Set(), words = new Set(), look = async () => { await page.waitForTimeout(60); for (const w of await inSight(page)) all.add(w); for (const w of await page.evaluate(() => [...document.querySelectorAll('#p p')].filter(e => e.checkVisibility()).map(e => e.textContent.trim()))) words.add(w); };
    try {
      await page.goto(`${url}/${kind}/`); await press(page); await look();
      for (const a of await page.locator('#p li:visible').all()) { await a.hover({ timeout: 2000 }).catch(() => {}); await look(); }
      for (let i = 0; i < 9; i++) { await page.keyboard.press('Tab'); await look(); }
      assert.ok(all.has(there), `${kind} at ${width}: ${[...all]}`);
      assert.ok(!all.has(gone), `${kind} at ${width}: ${[...all]}`);
      assert.ok(!words.has('Trade price 1.10'), `${kind} at ${width}: words that are no link`);
    } finally { await page.close(); }
  }
  assert.match(report, /"Trade orders".*in the page, and we did not see/);
  assert.match(report, /"Trade price 1\.10"/);
  assert.ok(!/written there by a script/.test(report), 'the copy has what the script put in front');
  assert.ok(!/"Rolls"[^.]*we did not see/.test(report), 'what opens under a finger is not said to be left out');
});
test('menus, in a browser: lists in lists open one after the other, down to the deepest', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, report } = await ready('found');
  for (const width of [390, 760]) {
    const page = await b.newPage({ viewport: { width, height: 844 } }), now = async () => { await page.waitForTimeout(80); return inSight(page); };
    try {
      await page.goto(`${url}/deep/`); await page.locator('[data-kiln-menu-toggle]').click();
      const shut = await now(); assert.ok(!shut.includes('Rolls'), `${width}: shut until it is asked for: ${shut}`);
      await page.locator('.one').click(); assert.ok((await now()).includes('Rolls')); assert.ok(!(await now()).includes('Three tiers'));
      await page.locator('.two').click(); assert.ok((await now()).includes('Three tiers')); assert.ok(!(await now()).includes('Sugar roses'));
      await page.locator('.three').click();
      const all = await now();
      for (const l of ['Cakes', 'Rolls', 'Wedding', 'Three tiers', 'Flowers', 'Sugar roses']) assert.ok(all.includes(l), `${width}: ${l} in ${all}`);
      assert.ok(!all.includes('Trade roses'), String(all));
      await page.locator('.one').click(); const again = await now(); assert.ok(!again.includes('Rolls'), `${width}: shut again: ${again}`);
    } finally { await page.close(); }
  }
  assert.ok(!/"(Three tiers|Sugar roses|Flowers)"/.test(report));
});
test('menus, in a browser: a folder away from its button opens, and goes back', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, html, report } = await ready('found'), page = await b.newPage({ viewport: { width: 390, height: 844 } }), now = async () => { await page.waitForTimeout(80); return inSight(page); };
  try {
    await page.goto(`${url}/folder/`); await page.locator('[data-kiln-menu-toggle]').click();
    assert.deepEqual(await now(), ['Work', 'About us', 'Projects']);
    await page.locator('[data-folder-id]').click(); assert.deepEqual(await now(), ['Back', 'Houses', 'Gardens']);
    await page.locator('[data-action=back]').click(); assert.deepEqual(await now(), ['Work', 'About us', 'Projects']);
    assert.match(page.url(), /\/folder\/$/);
  } finally { await page.close(); }
  assert.match(html('folder'), /<div[^>]*data-folder="\/none"[^>]*data-kiln-menu-out/, 'what nothing opened stays out');
  assert.ok(!/"(Houses|Gardens|Back)"/.test(report));
});
test('menus, in a browser: words and links the old site never let anybody see stay out of the menu, under a finger, by the Tab key and on a tablet', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, report } = await ready('ways');
  for (const [kind, not, there] of [['words', /Trade price|Staff line/, 'Rolls'], ['dark', /Secret/, 'First']]) for (const width of [390, 760]) {
    const page = await b.newPage({ viewport: { width, height: 844 } }), all = new Set(), look = async () => { await page.waitForTimeout(60); for (const w of await page.evaluate(() => [...document.querySelectorAll('#p a, #p p')].filter(e => { const r = e.getBoundingClientRect(), o = document.elementFromPoint(r.left + 3, r.top + r.height / 2); return e.checkVisibility() && Number(getComputedStyle(e).opacity) > 0.05 && r.width > 2 && e.contains(o); }).map(e => e.textContent.trim()))) all.add(w); };
    try {
      await page.goto(`${url}/${kind}/`); await press(page); await look();
      for (const a of await page.locator('#p li:visible').all()) { await a.hover({ timeout: 2000 }).catch(() => {}); await look(); }
      for (let i = 0; i < 9; i++) { await page.keyboard.press('Tab'); await look(); }
      assert.ok(all.has(there), `${kind} at ${width}: ${[...all]}`);
      assert.deepEqual([...all].filter(w => not.test(w)), [], `${kind} at ${width}`);
    } finally { await page.close(); }
  }
  for (const w of ['Trade price 1.10', 'Staff line 0199']) assert.ok(report.includes(`"${w}"`), `the report names ${w}`);
});
test('seen: a part is not called hidden by pictures taken while the menu was still sliding in', async () => {
  const W = 20, H = 10, png = (at) => {
    const raw = Buffer.alloc(H * (W * 3 + 1)), part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b) >>> 0); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.fill(at(x, y), y * (W * 3 + 1) + 1 + x * 3, y * (W * 3 + 1) + 4 + x * 3);
    head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
  };
  // two words beside each other: the left one is seen, the right one never is. Of the first `n` pictures the left half still moves, fades slowly, or is not drawn at all
  const ask = async (n0, how = 'moves', free = false) => {
    let gone = -1, n = 0, call = null; const waits = [];
    const page = { exposeBinding: async (_, f) => { call = f; }, evaluate: async (_, x) => { gone = x; }, waitForTimeout: async (ms) => { waits.push(ms); }, screenshot: async () => {
      const t = n++, late = t < n0, ground = late && how === 'moves' ? (t * 60) % 256 : late && how === 'fades' ? 240 - t * 6 : 255, word = gone === 0 || (late && how === 'undrawn') ? 0 : 120;
      return png((x, y) => (x < 10 ? ground - (y > 5 ? 0 : word) : 255) & 255);
    } };
    await inkWatch(page);
    const yes = await call(null, [[{ i: 0, free, boxes: [{ l: 0, t: 0, r: 10, b: 6 }] }, { i: 1, free: false, boxes: [{ l: 11, t: 0, r: 20, b: 6 }] }]]);
    return { yes, waits: waits.length, n };
  };
  assert.deepEqual(await ask(0), { yes: [0], waits: 0, n: 3 }, 'a still picture is asked once, and its no counts');
  for (const how of ['moves', 'fades']) { const r = await ask(4, how); assert.deepEqual([r.yes, r.waits > 0], [[0], true], `${how}: taken again`); }
  assert.deepEqual((await ask(4, 'undrawn', true)).yes, [0], 'a part that nothing lies over, in a corner that was drawn late');
  assert.deepEqual((await ask(1000, 'undrawn', true)).yes, [], 'and one that no picture shows stays unseen');
  assert.equal((await ask(1000, 'undrawn', true)).waits, 3);
});
test('menus: what moves by itself is no sign that the menu changed the page, and everything else still is', () => {
  const at = (k, y, more = {}) => ({ k, t: `part ${k}`, kind: 'text', i: 0, b: [0, y, 100, 20], o: true, m: false, ...more }), page = [at('1', 0), at('2', 40), at('3', 80, { m: true })];
  assert.deepEqual(MENUS.differs(page, [at('1', 0), at('2', 40), at('3', 160, { m: true, o: false })]), []);
  assert.deepEqual(MENUS.differs(page, [at('1', 0), at('2', 40), at('3', 95)]), [], 'it had come to rest in one of the two');
  assert.deepEqual(MENUS.differs(page, page.slice(0, 2)), [], 'or was out of sight just then');
  assert.deepEqual(MENUS.differs(page, [at('1', 0), at('2', 48), page[2]]), ['part 2']);
  assert.deepEqual(MENUS.differs(page, [at('1', 0, { o: false }), page[1], page[2]]), ['part 1']);
  assert.deepEqual(MENUS.differs(page, [page[1], page[2]]), ['part 1']);
  assert.deepEqual(MENUS.differs(page, [...page, at('4', 120)]), ['part 4']);
});
test('menus, in a browser: a page with a picture that floats up and down keeps its phone menu', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, report } = await ready('ways'), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${url}/floats/`); await press(page);
    const seen = await inSight(page);
    for (const w of ['First', 'Fourth']) assert.ok(seen.includes(w), `${w} in ${seen}`);
    assert.doesNotMatch(report, /Phone menu: look at [^\n]*\/floats\//);
  } finally { await page.close(); }
});
test('menus, in a browser: every list under a finger is there, however many and however deep', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, report } = await ready('ways'), page = await b.newPage({ viewport: { width: 390, height: 844 } }), all = new Set(), look = async () => { await page.waitForTimeout(40); for (const w of await inSight(page)) all.add(w); };
  try {
    await page.goto(`${url}/many/`); await press(page);
    for (let i = 0; i < 13; i++) { await page.locator('#p > ul > .has').nth(i).locator('> a').hover(); await look(); if (i === 5) for (const t of ['Inner', 'Deeper']) { await page.locator('#p a', { hasText: t }).hover(); await look(); } }
    for (const w of [...Array.from({ length: 13 }, (_, i) => `Loaf ${i}`), 'Deeper', 'Deepest']) assert.ok(all.has(w), `${w} in ${[...all]}`);
  } finally { await page.close(); }
  assert.deepEqual(report.split('\n').filter(l => /"(Loaf \d+|Deeper|Deepest)"/.test(l)), []);
});
test('menus, in a browser: lists that take their time, lists whose buttons have odd names, and links that come in one by one are all in the copy', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url } = await ready('ways');
  for (const [kind, buttons, links] of [['slow', '.more', ['Rye loaf', 'Oat loaf', 'Malt loaf', 'Fig loaf']], ['called', '#p li > button', ['Loaf 0', 'Loaf 1', 'Loaf 2']]]) {
    const page = await b.newPage({ viewport: { width: 390, height: 844 } }), flat = () => page.evaluate(() => [...document.querySelectorAll('.low a')].filter(a => { const r = a.getBoundingClientRect(), e = document.elementFromPoint(r.left + 3, r.top + r.height / 2); return a.checkVisibility() && a.contains(e); }).map(a => a.textContent));
    try {
      await page.goto(`${url}/${kind}/`); await press(page); assert.deepEqual(await flat(), [], `${kind}: shut at first`);
      for (const [i, l] of links.entries()) { await page.locator(buttons).nth(i).click(); await page.waitForTimeout(700); assert.ok((await flat()).includes(l), `${kind}: ${l}`); await page.locator(buttons).nth(i).click(); await page.waitForTimeout(700); assert.deepEqual(await flat(), [], `${kind}: ${l} shuts again`); }
    } finally { await page.close(); }
  }
  const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try { await page.goto(`${url}/row/`); await press(page); assert.equal(await page.evaluate(() => [...document.querySelectorAll('#p li')].filter(e => e.checkVisibility({ opacityProperty: true })).length), 20); } finally { await page.close(); }
});
test('menus, in a browser: nothing that empties or signs out is asked for, by a picture, a script, another window or an address', { skip: SKIP, timeout: 900000 }, async () => {
  const { got, b, url } = await ready('ways');
  assert.deepEqual(got, []);
  const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try { await page.goto(`${url}/asks/`); await press(page); assert.ok(holds(await inSight(page), 'asks'), 'and its menu still works in the copy'); } finally { await page.close(); }
});
test('menus, in a browser: a list opens by a drawing, and one that waits beside the menu comes over it as broad as it was', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, old } = await ready('found');
  for (const [kind, opener, link] of [['drawing', 'svg.ar', 'Rolls'], ['beside', '.more', 'Wedding cake']]) {
    const boxes = [];
    for (const [at, first] of [[old, '.t'], [url, '[data-kiln-menu-toggle]']]) {
      const page = await b.newPage({ viewport: { width: 390, height: 844 } });
      try {
        await page.goto(`${at}/${kind}/`); await page.locator(first).click(); await page.waitForTimeout(400);
        assert.ok(!(await inSight(page)).includes(link), `${kind}: shut until it is asked for`);
        await page.locator(opener).click(); await page.waitForTimeout(400);
        assert.ok((await inSight(page)).includes(link), `${kind}: it opens`);
        boxes.push(await page.evaluate(() => { const r = document.querySelector('.low').getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round); }));
      } finally { await page.close(); }
    }
    assert.ok(boxes[0].every((n, i) => Math.abs(n - boxes[1][i]) <= 3), `${kind}: ${boxes.join(' / ')}`);
  }
});
test('menus, in a browser: a menu that opens by a name on <body> works on a page there was no time to open', { skip: SKIP, timeout: 900000 }, async () => {
  const { b, url, report } = await ready('bodies');
  assert.match(report, /have the same menu as a page we opened/);
  for (const n of Object.keys(BODIES)) {
    const page = await b.newPage({ viewport: { width: 390, height: 844 } });
    try { await page.goto(`${url}/${n}/`); assert.deepEqual(await inSight(page), []); await press(page); assert.ok(holds(await inSight(page), n), `${n}: ${await inSight(page)}`); } finally { await page.close(); }
  }
});
test('menus, in a browser: a menu that opens without a script is left as it is, and the report names what it shows beyond the old one', { skip: SKIP, timeout: 900000 }, async () => {
  const { html, report } = await ready('traps');
  assert.ok(!html('check').includes('data-kiln-menu-'));
  assert.match(report, /- Phone menu: it shows "Trade door", which we did not see when we opened the old site's menu/);
});
test('menus, in a browser: a page there was no time to open has the menu, without the link no tried page showed, and the report names it', { skip: SKIP, timeout: 900000 }, async () => {
  const { report, said, html } = await ready('later'), closed = Object.keys(LATER).filter(n => !new RegExp(`\\] /${n === 'one' ? '' : `${n}/`}  phone menu works`).test(said));
  assert.ok(closed.length >= 2 && closed.length <= 6, said);
  for (const n of Object.keys(LATER)) { assert.match(html(n === 'one' ? '' : n), /data-kiln-menu-toggle/, n); await holdsBack(n, 'later'); }
  for (const n of closed.filter(n => !['one', 'two'].includes(n))) assert.match(report, new RegExp(`Phone menu: [^\\n]*"Hidden${Object.keys(LATER).indexOf(n)}"[^\\n]*leaves`));
  assert.match(report, /the same menu as a page we opened/);
  for (const line of report.split('\n').filter(l => /^- Phone menu: works/.test(l))) for (const n of closed) assert.ok(!line.includes(`/${n}/`), line);
});
test('menus, in a browser: the report names what is left out and the button that does not work, in sentences an owner gets to read', { skip: SKIP, timeout: 900000 }, async () => {
  const report = withoutCommands((await ready('keeps')).report);
  for (const w of ['Cost list', 'My account', 'Log out']) assert.match(report, new RegExp(`- Phone menu: .*(${w}|and \\d+ more).*leaves`), w);
  assert.match(report, /another button that looks like one for a menu, "Shop categories menu"/);
  assert.match((await ready()).report, /its own list of links, apart from the menu a computer shows/);
  assert.ok(!/look at \/bar\//.test(report), 'a button that a script made is in the copy');
});

test('menus, in a browser: a link the owner adds shows on a phone when the old script gave each link its own style, or measured the height', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url, html } = await ready('keeps'), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try {
    for (const kind of ['steps', 'high']) {
      const was = html(kind), inner = menuInner(was, 'main'), rows = menuLinks(inner);
      const res = applyEdits(was, [{ key: 'main', html: rewriteMenu(inner, rows, [...rows.map((l, from) => ({ ...l, from })), { label: 'Vouchers', href: '/v/', from: null }]) }]), now = res.html ?? res.text ?? res;
      await page.route(`**/${kind}/`, r => r.fulfill({ contentType: 'text/html', body: now }));
      await page.goto(`${url}/${kind}/`); await press(page);
      const seen = await wordsNow(page);
      for (const w of ['Fourth', 'Vouchers']) assert.ok(seen.some(t => t.startsWith(`${w} @`)), `${kind}: ${w} in ${seen}`);
      await holdsBack(kind);
    }
  } finally { await page.close(); }
});
