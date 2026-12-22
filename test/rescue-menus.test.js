/** kiln rescue: the phone menu of a copy opens as it did on the old site, whatever it is made of (cli/menus.mjs, MENU_SHIM in cli/render.mjs). */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { findBrowser, loadPlaywright, startBrowser } from '../cli/render.mjs';
import { attrsByNumber, carryMenu, changeMenu, menuLines, opsOf, plainPlan, planMenu } from '../cli/menus.mjs';
import * as MENUS from '../cli/menus.mjs';
import { applyHid, bestOrder, changedPoints, hiddenLines, nothingHid, partsOf, sightOf, teach, untaught, verdict } from '../cli/seen.mjs';
import { plainMenuLine } from '../cli/rescue.mjs';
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

test('menus: a page nobody opened gets the menu of a page like it, and one with another header does not', () => {
  const head = (cls = 'top') => `<header class="${cls}"><button class="btn">Menu</button><nav id="n"><a href="/">Home</a></nav></header>`;
  const a = stampPage(`<body class="page-1">${head()}<h1>One</h1></body>`), b = stampPage(`<body class="page-2"><div class="bar">New</div>${head()}<h1>Two</h1></body>`), c = stampPage(`<body>${head('other')}</body>`);
  const at = (h, tag) => [...treeOf(h)].find(([, v]) => v.tag === tag)[0];
  const plan = planMenu({ toggle: at(a, 'button'), box: at(a, 'nav'), changes: [{ k: at(a, 'nav'), from: { class: null }, to: { class: 'open' } }], away: [], pieces: [], closers: [] }, attrsByNumber(a));
  const got = carryMenu(plan, a, b, { toggle: at(a, 'button'), subs: [] });
  assert.deepEqual([[...got.plan.marks.keys()], [...got.plan.sets.keys()], got.want.toggle], [[at(b, 'button'), at(b, 'nav')], [at(b, 'nav')], at(b, 'button')]);
  assert.equal(carryMenu(plan, a, c), null);
});

test('menus: the report says which menu each page has, and says "every page" only when it is every page', () => {
  const m = (state, more) => ({ state, label: 'Menu', ...more });
  assert.match(menuLines([{ href: '/', menu: m('works') }, { href: '/a/', menu: m('works') }])[0], /^- Phone menu: works on every page\. The button "Menu" opens it through assets\/kiln-menu\.js/);
  assert.match(menuLines([{ href: '/', menu: m('works') }], 2)[0], /works on the home page\./);
  const L = menuLines([{ href: '/', menu: m('plain') }, { href: '/a/', menu: m('plain', { never: true }) }, { href: '/b/', menu: m('shut', { button: true }) }, { href: '/e/', menu: m('unknown', { button: false }) }, { href: '/c/', menu: m('none') }, { href: '/d/', menu: m('none', { lost: true }) }]).join('\n');
  for (const says of [/a plain one on the home page\./, /menu button on \/a\/, only on a phone/, /look at \/b\/ on a phone/, /none on \/d\/, though a computer shows one/]) assert.match(L, says);
  assert.ok(!L.includes('/c/') && !L.includes('/e/') && !/[\u2013\u2014]|--|npx/.test(L));
});

test('menus: a style is read once from front to back, and a semicolon inside brackets or quotes ends nothing', () => {
  const m = MENUS.parseStyle('color: red; background: url("data:image/png;base64,AA;BB)") no-repeat; --x: "a;b"; MAX-height : 3px');
  assert.deepEqual([...m], [['color', 'red'], ['background', 'url("data:image/png;base64,AA;BB)") no-repeat'], ['--x', '"a;b"'], ['max-height', '3px']]);
  const t0 = Date.now(); MENUS.parseStyle(';'.repeat(200000));
  assert.ok(Date.now() - t0 < 500, `${Date.now() - t0} ms`);
});

test('menus: a menu carried to a page nobody opened leaves out what the first page left out, and shows no part that page hides', () => {
  const at = (more, li = '') => stampPage(`<html><body><header><nav class="n"><ul><li><a href="/">Home</a></li><li${li}><a href="/b/">Bread</a></li>${more}</ul></nav><button class="b">x</button></header></body></html>`);
  const from = at('<li><a href="/s/">Staff prices</a></li>'), to = at('<li><a href="/s/">Staff prices</a></li><li><a href="/o/">Old draft</a></li>', ' style="display:none"');
  const no = (html, what) => { let k; for (const [n, a] of attrsByNumber(html)) if (what(a)) k ??= n; return k; }, by = (html, href) => no(html, a => a.href === href);
  const liOf = (html, i) => String(Number(by(html, i)) - 1);
  const list = no(from, a => a.class === 'n'), plain = plainPlan(list, no(from, a => a.class === 'b'), null, [by(from, '/s/')]);
  plain.sets.set(liOf(from, '/b/'), { menu: { s: { display: 'block !important' } } });
  const got = carryMenu(plain, from, to).plan, left = [...got.marks].filter(([, v]) => 'data-kiln-menu-skip' in v).map(([k]) => k);
  assert.deepEqual(left, [by(to, '/s/')]);
  assert.equal(got.sets.size, 0, 'what that page hides by its own style is not given the look of the first page');
  assert.equal(carryMenu(plain, from, from).plan.sets.size, 1);
});

const token = (k, t, more) => ({ k, at: k, kind: '', t, i: 0, h: '', src: '', most: 1, ...more });
/** The sight of a page: what was seen (tokens), and which numbers are still in it. */
const sight = (list, here, o) => sightOf({ list, here, quiet: [], whole: list.filter(x => !x.kind).map(x => [x.k, [x.t.replace(/\s+/g, '').toLowerCase()]]), said: list.filter(x => !x.kind).map(x => [x.k, { wide: [JSON.stringify([x.t])] }]) }, o);
const numbered = (inner) => { const h = stampPage(`<html><head></head><body>${inner}</body></html>`), page = partsOf(h), k = (words) => [...page].find(([, p]) => p.texts.join(' ') === words)?.[0]; return { h, page, k }; };

test('seen: what shows in the copy and was never in sight on the original is hidden, the same words elsewhere are no excuse, and a slide waits where it is', () => {
  const { h, page, k } = numbered('<ul><li><a href="/shop/">Shop</a></li><li><a href="/shop-trade/">Shop</a></li></ul><p>Dealer price 12</p><p>Next slide</p><p>Rye</p>');
  const shop = [...page].filter(([, p]) => p.texts[0] === 'Shop').map(([n]) => n), here = [...page.keys()].filter(n => n !== k('Dealer price 12'));
  const was = sight([token(shop[0], 'Shop'), token(k('Rye'), 'Rye')], here, { kept: [k('Next slide')] });
  const hid = verdict({ was, now: [token(shop[0], 'Shop'), token(shop[1], 'Shop'), token(k('Next slide'), 'Next slide'), token(k('Rye'), 'Rye')], page });
  assert.deepEqual([...hid.never.values()].sort(), ['Dealer price 12', 'Shop'], 'the second Shop, and what a script took out of the page whether or not it shows now');
  assert.ok([...hid.never.keys()].includes(page.get(shop[1]).up), 'the whole row goes, and stays where it was');
  const done = applyHid(h, hid);
  assert.match(done, /<li [^>]*data-kiln-unseen=""><a [^>]*href="\/shop-trade\/"/);
  assert.match(done, /<p data-kx="\d+">Next slide/);
  assert.equal((done.match(/<li/g) || []).length, 2);
});

test('seen: a part a script gave other words gets the words that were seen, and words that change by themselves are left', () => {
  const { h, page, k } = numbered('<a href="/account/">Welcome back, Anna</a><p>09:15</p><select><option>Rye</option><option>Dealer login</option></select><input placeholder="Trade code">');
  const [a, clock] = [k('Welcome back, Anna'), k('09:15')], tag = (t, i = 0) => [...page].filter(([, p]) => p.tag === t)[i][0], here = [...page.keys()];
  const told = { list: [token(a, 'Sign in'), token(clock, '10:01'), token(tag('select'), '', { kind: 'field' }), token(tag('option'), 'Rye', { kind: 'option' }), token(tag('input'), 'Your name', { kind: 'field' })], here, whole: [], said: [[a, { wide: ['["Sign in"]'] }], [clock, { wide: ['["10:01"]', '["10:02"]', '["10:03"]'] }]] };
  const hid = verdict({ was: sightOf(told), now: [token(a, 'Welcome back, Anna'), token(clock, '09:15'), token(tag('select'), '', { kind: 'field' }), token(tag('option'), 'Rye', { kind: 'option' }), token(tag('option', 1), 'Dealer login', { kind: 'option' }), token(tag('input'), 'Trade code', { kind: 'field' })], page });
  const done = unstampPage(applyHid(h, hid));
  assert.match(done, /<a href="\/account\/">Sign in<\/a><p>09:15<\/p><select><option>Rye<\/option><\/select><input placeholder="Your name">/);
  assert.equal(hid.never.size, 0);
});

test('seen: on a page nobody opened, a part of the menu that no opened page showed is hidden, the page keeps its name, and a strange header is left alone', () => {
  const at = (title, more = '') => numbered(`<header><h1>${title}</h1><nav><a href="/">Home</a><a href="/b/">Bread</a>${more}</nav></header><main><p>Words of ${title}</p></main>`);
  const all = (p, not = []) => sight([...p.page].filter(([k, x]) => x.texts.length && !not.includes(k)).map(([k, x]) => token(k, x.texts[0])), [...p.page.keys()]);
  const one = at('One'), two = at('Two', '<a href="/t/">Trade</a>'), trade = two.k('Trade');
  const known = teach([{ page: one.page, url: 'http://x/', was: all(one), hid: nothingHid() }, { page: two.page, url: 'http://x/two/', was: all(two, [trade]), hid: { ...nothingHid(), never: new Map([[trade, 'Trade']]) } }]);
  const three = at('Three', '<a href="/t/">Trade</a><a href="/s/">Staff</a>'), got = untaught(three.page, 'http://x/three/', known);
  assert.deepEqual([[...got.hid.never.values()].sort(), got.strange], [['Staff', 'Trade'], false]);
  const other = numbered('<header><nav><a href="/x/">Eins</a><a href="/y/">Zwei</a></nav></header>');
  assert.deepEqual([untaught(other.page, 'http://x/', known).hid.never.size, untaught(other.page, 'http://x/', known).strange], [0, true]);
  const pages = [one, at('Four'), three].map((p, i) => ({ url: 'http://x/', stamped: p.h, i }));
  assert.deepEqual(bestOrder(pages).map(p => p.i).slice(0, 2), [0, 2], 'the page with something new in its header is opened before the others');
});

test('seen: two pictures are the same but for what changes on them, and what moves by itself does not count', () => {
  const pic = (...on) => { const data = new Uint8Array(400); for (const i of on) data[i * 4] = 200; return { w: 10, h: 10, n: 4, data }; }, all = [{ l: 0, t: 0, r: 10, b: 10 }];
  assert.equal(changedPoints(pic(1, 2, 3), pic(), pic(1, 2, 3), all), 3);
  assert.equal(changedPoints(pic(1, 2, 3), pic(), pic(1), all), 1);
  assert.equal(changedPoints(pic(1, 2, 3), pic(), null, [{ l: 0, t: 5, r: 10, b: 10 }]), 0);
});

test('seen: the report names what stays hidden once, by page and by its words, and does not say a page was opened that was not', () => {
  const L = hiddenLines([{ href: '/', hidden: ['Dealer price 12'], opened: true }, { href: '/a/', hidden: ['Dealer price 12'], opened: true }, { href: '/b/', hidden: ['Staff', '*'], opened: false }, { href: '/c/', hidden: [] }]);
  assert.equal(L.length, 2);
  assert.match(L[0], /^- Hidden on the home page, \/a\/: "Dealer price 12"\. It is in the page of the old site, and we never saw it there/);
  assert.match(L[1], /^- Hidden on \/b\/: "Staff"\. We did not open that page/);
  assert.equal(withoutCommands(L.join('\n')), L.join('\n'));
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

test('menus: the report says where the menu was not tried, what stays hidden and what does not open, in sentences an owner gets to read', () => {
  const p = (href, menu) => ({ href, menu: { label: 'Menu', ...menu } });
  const L = menuLines([p('/', { state: 'works', kept: ['Trade prices'], closed: ['Cakes'], late: ['Rye'], others: ['Shop categories'], apart: true }), p('/a/', { state: 'works', carried: true }), p('/b/', { state: 'untried' })], 4), text = L.join('\n');
  assert.match(L[0], /works on the home page\. /);
  assert.match(text, /- Phone menu: \/a\/ has the same top as a page we opened, and got the same menu\. We did not open that page/);
  assert.ok(!L.some(l => /works/.test(l) && /not tried|\/a\//.test(l)), 'never "works" and "not tried" of one page');
  assert.match(text, /not tried on \/b\/, and it may not open there/);
  assert.match(text, /"Trade prices" is in the page, but the menu does not show it\. .*so it stays hidden/);
  assert.match(text, /the list under "Cakes" does not open in the copy/);
  assert.match(text, /no time to open every list in the old menu, so "Rye" does not show/);
  assert.match(text, /another button that looks like one for a menu, "Shop categories"\. That one was not made to work/);
  assert.match(text, /its own list of links.*After a change in Site menu/);
  assert.equal(withoutCommands(text), text, 'nothing of it is cut from the report in the dashboard');
  assert.ok(!/every page/.test(text));
  // a page whose button is known from its words alone
  const odd = [{ href: '/c/', found: true, known: false, label: 'Menu' }], known = { href: '/', found: true, known: true, label: 'Menu' };
  for (const l of [plainMenuLine(odd, true), plainMenuLine([known, ...odd], true)]) assert.match(withoutCommands(l), /button "Menu" does not open the menu on a phone[^.]*on \/c\//);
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
const doc = ({ header, css = '', js = '', after = '', title, all = KINDS }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>${BASE}${css}</style></head><body><header><a href="/" class="logo">Bakery</a>${header}</header><main><h1>Page ${title}</h1><p>Bread, buns and good coffee, every day from seven.</p><p>${all.map(k => `<a href="/${k}/">Go to ${k}</a>`).join(' ')}</p></main>${after}<script>${js}</script></body></html>`;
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
  keeps: { header: T + NAV(`${branch('Cakes', '<li><a href="/keeps/#w">Wedding cake</a></li><li class="staff"><a href="/keeps/#c">Cost list</a></li>')}<li class="staff"><a href="/keeps/#m">My account</a></li><li style="display:none"><a href="/keeps/#d">Summer draft</a></li>`).replace('</nav>', '<div class="staff"><p>Rye 1.10, code MILL22</p><a href="/keeps/#t">Trade order form</a></div></nav>'), css: Q, js: OPENS },
  // more lists than there is patience for
  lists: { header: T + NAV(Array.from({ length: 17 }, (_, i) => branch(`Group${i + 1}`, `<li><a href="/keeps/#g${i}">Thing${i + 1}</a></li>`)).join('') + branch('Last', '<li><a href="/keeps/#z">Zebra</a></li><li class="staff"><a href="/keeps/#k">Staff rota</a></li>')), css: Q, js: OPENS },
  // no menu on a phone: the plain one has what a computer shows, at rest or under the pointer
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
  // the script writes other words over those in the page, in the menu and beside it
  words: { header: T + NAV('<li class="who"><a href="/words/#a">Welcome back, Anna</a></li>'), css: Q, js: `document.querySelector('.who a').textContent = 'Sign in'; document.querySelector('.cost').textContent = 'From 19'; ${OPENS}`, after: '<p class="cost">Dealer price 12</p>' },
  // the whole page, not the menu alone
  whole: { header: `<nav class="wide"><ul>${li}</ul></nav>`, css: '.off{display:none!important}', js: `${TAKE}document.querySelector('.late').className = 'off';`, after: '<section><p>Rye 1.10</p><p class="gone">Trade price 0.70</p><p class="gone"><a href="/whole/#s">Staff door</a></p><p class="late">Members only</p></section>' },
  // not words, and not links
  things: { header: T + NAV(`<li class="gone"><input placeholder="Trade code"></li><li class="gone"><img alt="Trade list" width="90" height="30" src="${RED}"></li><li class="gone bf"></li><li class="gone"><select><option>Dealer login</option></select></li>`), css: `${Q}.bf::before{content:"Members 20% off"}`, js: TAKE + OPENS },
  // there, and nobody could make it out: the plain menu is made without them
  looks: { header: `<nav class="wide"><ul>${li}${['opacity:.01', 'position:absolute;clip:rect(0,0,0,0)', 'color:#123', 'font-size:0', 'position:absolute;left:-9999px', 'filter:opacity(0)', 'color:transparent', 'display:inline-block;width:30px;overflow:hidden;text-indent:-999px', '-webkit-mask:linear-gradient(transparent,transparent);mask:linear-gradient(transparent,transparent)'].map((s, i) => `<li><a href="/looks/#${i}" style="${s}">Secret${i + 1}</a></li>`).join('')}<li class="cov"><a href="/looks/#c">Secret10</a></li></ul></nav>`, css: '.cov{position:relative}.cov::after{content:"";position:absolute;inset:0;background:#123}@media(max-width:799px){.wide{display:none}}' },
  // a menu that opens without a script
  check: { header: `<input type="checkbox" id="c" style="position:absolute;opacity:0"><label class="t" for="c" aria-label="Menu">&#9776;</label>${WIDE}${NAV('<li class="soft"><a href="/check/#t">Trade door</a></li>')}`, css: `${Q}${PHONES}@media(max-width:799px){#c:checked~.q{display:block}}`, js: SOFT },
  // the same word where it is seen, and in the menu where it is not
  again: { header: WIDE + T + NAV('<li class="soft"><a href="/again/#in">Vouchers</a></li>'), css: Q + PHONES, js: SOFT + OPENS, after: '<p><a href="/again/#out">Vouchers</a></p>' },
  // a line the press adds, and a look for the last of the row
  last: { header: T + NAV(), css: `${Q}.q li:last-child a{background:rgb(212, 85, 10)}`, js: "const p = document.getElementById('p'); document.querySelector('.t').onclick = () => { if (p.classList.toggle('o')) p.firstElementChild.insertAdjacentHTML('beforeend', '<li class=\"call\"><a href=\"tel:1\">Call now</a></li>'); else p.querySelector('.call').remove(); };" },
  // a list folded to no height, opened by a part that is no button and does not look like one
  fold: { header: T + NAV('<li><div class="top-toggle">Cakes</div><div class="low"><a href="/fold/#w">Wedding cake</a><a class="gone" href="/fold/#c">Cost list</a></div></li>'), css: `${Q}.low{max-height:0;overflow:hidden}.top-toggle.on + .low{max-height:900px}`, js: `${TAKE}${OPENS}document.querySelector('.top-toggle').onclick = (e) => e.target.classList.toggle('on');` },
  // a link that is a drawing, and has a name for people who hear the page
  icon: { header: `<nav class="wide"><ul>${li}<li><a href="/icon/#i" aria-label="Pictures of us"><svg width="22" height="22"><circle cx="11" cy="11" r="9" fill="#fff"/></svg></a></li></ul></nav>`, css: '@media(max-width:799px){.wide{display:none}}' },
};
// Pages of one site, with time to open only three: each of the later ones has something of its own that a script takes out.
const LATER = Object.fromEntries(['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((n, i) => [n, { header: `${T}${NAV(`<li><a href="/two/">Two</a></li>${i > 1 ? `<li class="gone"><a href="/${n}/#t">Hidden${i}</a></li>` : ''}`)}`, css: Q, js: TAKE + OPENS }]));
const ARGS = { later: ['--check-minutes=0.02'] };
const SITES = { site: SITE, keeps: KEEPS, traps: TRAPS, later: LATER };
const listen = (fn) => new Promise(r => { const s = http.createServer(fn); s.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections?.(); s.close(); } })); });

const made = {};
/** Each of the two sites is copied once, the way the service does it: a plain run, with --menu-shim, into a folder named from where it runs. */
const ready = (which = 'site', SITE = SITES[which]) => (made[which] ||= (async () => {
  const site = await listen((req, res) => {
    const k = new URL(req.url, 'http://x').pathname.replace(/^\/|\/$/g, '') || Object.keys(SITE)[0];
    if (!SITE[k]) { res.writeHead(404).end(); return; }
    const html = doc({ title: k, all: Object.keys(SITE), ...SITE[k] });
    res.writeHead(200, { 'content-type': TYPES['.html'] }).end(k === 'width' ? html.replace('<body>', '<body class="is-small">') : html);
  });
  const child = spawn(process.execPath, [fileURLToPath(new URL('../cli/index.mjs', import.meta.url)), 'rescue', site.url, `--out=${which}`, '--menu-shim', '--max-minutes=10', '--delay=0', ...(ARGS[which] || [])], { cwd: TMP, env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0' } });
  let said = '';
  child.stdout.on('data', d => { said += d; }); child.stderr.on('data', d => { said += d; });
  const code = await new Promise(r => child.on('close', r));
  assert.equal(code, 0, said);
  if (process.env.SAY) console.error(said.split('\n').filter(l => /phone menu/.test(l)).map(l => l.slice(0, 170)).join('\n'));
  if (which === 'site') site.close(); else ends.push(() => site.close());
  const dir = path.join(TMP, which);
  const copy = await listen((req, res) => {
    let f = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
  });
  const b = await startBrowser(pw, browser.path);
  ends.push(() => b.close(), () => copy.close());
  return { said, dir, b, url: copy.url, old: site.url, html: (k) => readFileSync(path.join(dir, k, 'index.html'), 'utf8'), report: readFileSync(path.join(dir, 'RESCUE-REPORT.md'), 'utf8') };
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

for (const kind of KINDS.filter(k => k !== 'none')) {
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
      if (!['broken', 'never', 'far', 'side', 'over'].includes(kind)) {          // these are closed by a button of their own, or cover it
        if (kind !== 'native') await press(page);
        await press(page);
        assert.deepEqual(await inSight(page), [], 'the button closes it');
      }
      await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(200);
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

test('menus, in a browser: a button of any tag works from the keyboard, and a header set by width is right at both', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url, html } = await ready(), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${url}/div/`);
    await page.locator('[data-kiln-menu-toggle]').focus(); await page.keyboard.press('Enter');
    assert.ok(holds(await inSight(page), 'div'));
    assert.equal(await page.locator('[data-kiln-menu-toggle]').getAttribute('aria-expanded'), 'true');
    await page.goto(`${url}/width/`);
    assert.equal(await page.evaluate(() => document.body.className), 'is-small');
    await page.setViewportSize({ width: 1200, height: 800 }); await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.body.className), 'is-large');
    assert.match(html('width'), /<body class="is-large"/, 'the page itself comes as a computer shows it');
  } finally { await page.close(); }
});

test('menus, in a browser: a page without a menu gets none, a drawn menu brings no handler, and the report is true', { skip: SKIP, timeout: 400000 }, async () => {
  const { html, report, said } = await ready();
  assert.ok(!html('none').includes('data-kiln-menu-'), 'no menu where there was none');
  assert.ok(!html('drawn').includes('onclick'), 'nothing a browser runs came with the drawn part');
  assert.match(html('drawn'), /data-kiln-menu-panel=""/);
  for (const k of ['class', 'drawn', 'far', 'over']) assert.match(html(k), /data-cms-menu="main"/, `${k}: the menu of a computer is still the one the owner edits`);
  assert.match(report, /- Phone menu: works on /);
  assert.match(report, /- Phone menu: a plain one on \/broken\//);
  assert.match(report, /the old site shows no menu on a phone[^\n]*menu button on \/never\//);
  assert.ok(!/did not come across|on every page/.test(report), report);
  assert.doesNotMatch(said, /phone menu unknown/);
});

test('menus, in a browser: when the owner changes the menu of such a copy, a plain phone menu shows the change', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url, html } = await ready(), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.route('**/broken/', r => r.fulfill({ contentType: 'text/html', body: html('broken').replace(/<li>(<a href="\/style\/"[^>]*>)Third<\/a><\/li>/, '<li>$1Cakes</a></li>') }));
    await page.goto(`${url}/broken/`); await press(page);
    const seen = (await inSight(page)).map(w => w.toLowerCase());
    assert.ok(seen.includes('cakes') && !seen.includes('third'), String(seen));
  } finally { await page.close(); }
});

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
/** Every state a visitor can bring a page to: shut, open, each list open, at the width of a phone and of a computer, with the pointer on each part of the menu. */
async function everyState(b, address) {
  const all = new Set(), out = {}, page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const add = async () => { const now = await wordsNow(page); for (const w of now) all.add(w.replace(/ @.*/, '')); return now; };
  try {
    await page.goto(address); await page.waitForTimeout(200);
    out.wide = await add();
    for (const e of await page.locator('header li:visible').all()) { await e.hover({ timeout: 1000 }); await add(); }
    await page.mouse.move(700, 800);
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto('about:blank'); await page.goto(address); await page.waitForTimeout(200);
    out.shut = await add(); out.open = [];
    for (const t of await page.locator('.t:visible, .reveal:visible, [data-kiln-menu-toggle]:visible').all()) {
      await t.click(); await page.waitForTimeout(400); out.open.push(...await add());
      for (let i = 0, n = await page.locator('.plus').count(); i < n; i++) { await page.locator('.plus').nth(i).evaluate(e => e.click()); await add(); }
      await t.click(); await page.waitForTimeout(400);
    }
    return { all, ...out };
  } finally { await page.close(); }
}

const holdsBack = async (kind, site = 'keeps') => {
  const { b, url, old } = await ready(site), was = await everyState(b, `${old}/${kind}/`), now = await everyState(b, `${url}/${kind}/`);
  const known = new Set([...was.all].flatMap(t => t.toLowerCase().split(' ')));
  assert.deepEqual([...now.all].filter(t => !t.toLowerCase().split(' ').every(w => known.has(w))), [], `${kind}: every word was in sight on the old site`);
  assert.deepEqual(now.wide, was.wide, `${kind}: the same words in the same places on a computer`);
  for (const w of [...NAMES, ...(kind === 'plain' ? ['Bread', 'Rye loaf'] : [])]) assert.ok(now.open.some(t => t.startsWith(`${w} @`)), `${kind}: the menu shows ${w}: ${now.open}`);
  return now;
};
for (const kind of Object.keys(TRAPS).filter(k => k !== 'looks')) {
  test(`seen, in a browser: nothing shows in the copy that the old site showed to nobody, and its menu opens: ${kind}`, { skip: SKIP, timeout: 400000 }, async () => {
    const now = kind === 'icon' ? null : await holdsBack(kind, 'traps'), { b, url, html } = await ready('traps'), page = await b.newPage({ viewport: { width: 390, height: 844 } });
    try {
      if (kind === 'words') assert.ok(now.all.has('Sign in') && now.all.has('From 19') && !/Anna|Dealer/.test(html('words')), 'the words that were seen are written into the page');
      if (kind === 'whole') assert.ok(now.all.has('Rye 1.10') && now.wide.length > 8);
      await page.goto(`${url}/${kind}/`);
      if (kind === 'check') { await page.locator('label.t').click(); assert.equal(await page.getByText('Trade door').isVisible(), false); return; }
      await press(page);
      if (kind === 'again') assert.equal(await page.evaluate(() => [...document.querySelectorAll('a[href$="#in"]')].filter(a => a.checkVisibility()).length), 0, 'the same word at another address is no excuse');
      if (kind === 'things') assert.equal(await page.evaluate(() => [...document.querySelectorAll('nav input, nav select, nav img, .bf')].filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 0).length), 0, 'no field, picture or written mark either');
      if (kind === 'fold') { await page.getByText('Cakes', { exact: true }).click(); await page.waitForTimeout(200); assert.ok((await inSight(page)).includes('Wedding cake'), 'the list opens in the copy'); }
      if (kind === 'icon') assert.ok((await inSight(page)).includes('Pictures of us'), 'the drawing has its name in the menu');
      if (kind === 'last') {
        assert.ok((await inSight(page)).includes('Call now'));
        await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1440, height: 900 });
        assert.equal(await page.evaluate(() => getComputedStyle([...document.querySelectorAll('#p li')].at(-1).firstChild).backgroundColor), 'rgb(212, 85, 10)');
        assert.equal(await page.locator('#p li').count(), NAMES.length);
      }
    } finally { await page.close(); }
  });
}
test('seen, in a browser: links nobody could make out are not in the menu that is made for a phone', { skip: SKIP, timeout: 400000 }, async () => {
  const { b, url } = await ready('traps'), page = await b.newPage({ viewport: { width: 390, height: 844 } });
  try { await page.goto(`${url}/looks/`); await press(page); assert.deepEqual(await inSight(page), NAMES); } finally { await page.close(); }
});
test('seen, in a browser: a page there was no time to open shows no link of its own that the opened pages do not vouch for, and the report names it', { skip: SKIP, timeout: 400000 }, async () => {
  const { report, said } = await ready('later'), closed = Object.keys(LATER).filter(n => !new RegExp(`\\] /${n === 'one' ? '' : `${n}/`}  phone menu works`).test(said));
  assert.ok(closed.length >= 2 && closed.length <= 5, said);
  for (const n of Object.keys(LATER)) { const now = await holdsBack(n, 'later'); assert.ok(now.wide.some(w => w.startsWith(`Page ${n} @`))); }
  for (const n of closed.filter(n => !['one', 'two'].includes(n))) assert.match(report, new RegExp(`- Hidden on [^\\n]*/${n}/[^\\n]*Hidden\\d[^\\n]*We did not open`));
  for (const line of report.split('\n').filter(l => /^- Phone menu: works/.test(l))) for (const n of closed) assert.ok(!line.includes(`/${n}/`), line);
});
for (const kind of ['keeps', 'lists', 'plain', 'bar']) {
  test(`menus, in a browser: what the old site showed to nobody is not seen in the copy, and a computer shows the same page: ${kind}`, { skip: SKIP, timeout: 400000 }, async () => {
    const now = await holdsBack(kind);
    if (kind === 'keeps') assert.ok(now.all.has('Wedding cake'), 'the list beside the hidden links opens');
    if (kind === 'lists') for (const w of ['Thing1', 'Thing17', 'Zebra']) assert.ok(now.all.has(w), `${w} opens by its button`);
  });
}

test('menus, in a browser: the report names what stays hidden and the button that does not work, in sentences an owner gets to read', { skip: SKIP, timeout: 400000 }, async () => {
  const report = withoutCommands((await ready('keeps')).report);
  for (const w of ['Cost list', 'My account', 'Summer draft', 'Trade order form', 'Staff rota', 'Staff prices']) assert.ok(new RegExp(`- (Hidden on|Phone menu:) .*(${w}|and \\d+ more).*(but the menu does not show|we never saw)`).test(report), `${w}: ${report}`);
  assert.match(report, /another button that looks like one for a menu, "Shop categories menu"/);
  assert.match(report, /its own list of links, apart from the menu a computer shows/);
  await holdsBack('pair');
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
