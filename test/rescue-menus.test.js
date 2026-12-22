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
import { attrsByNumber, carryMenu, changeMenu, menuLines, opsOf, plainPlan, planMenu, settle } from '../cli/menus.mjs';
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

test('menus: a part the press drew waits in a template, so the page is marked for the editor by its own menu', () => {
  const html = '<body><header><div id="slot"></div><nav><a href="/">Home</a><a href="/a/">A</a><a href="/b/">B</a></nav></header><main><h1>Hello there</h1></main></body>';
  const stamped = stampPage(html), k = (tag) => [...treeOf(stamped)].find(([, v]) => v.tag === tag)[0];
  const plan = planMenu({ toggle: k('nav'), box: 'm0-0', closers: [], changes: [], away: [], texts: [], subs: [], stay: [], css: '.x{color:red}',
    pieces: [{ parent: k('div'), after: null, kind: '', html: '<nav data-kx="m0-0"><a href="/">Home</a><a href="/a/">A</a><a href="/b/">B</a></nav>' }] }, attrsByNumber(stamped));
  const late = unstampPage(changeMenu(stamped, plan).html), tagged = autotag(late).html, done = settle(tagged);
  assert.match(done, /<div id="slot"><nav data-kiln-menu-panel="" data-kiln-menu-box="">/);
  assert.match(done, /<\/div><nav data-kiln-menu-toggle="" data-cms-menu="main">/, 'the old menu is the one the owner edits');
  assert.equal((done.match(/data-cms-menu=/g) || []).length, 1);
  assert.ok(!/<template|data-kx/.test(done));
});

test('menus: a page nobody opened gets the menu of a page like it, and one with another header does not', () => {
  const head = (cls = 'top') => `<header class="${cls}"><button class="btn">Menu</button><nav id="n"><a href="/">Home</a></nav></header>`;
  const a = stampPage(`<body class="page-1">${head()}<h1>One</h1></body>`), b = stampPage(`<body class="page-2"><div class="bar">New</div>${head()}<h1>Two</h1></body>`), c = stampPage(`<body>${head('other')}</body>`);
  const at = (h, tag) => [...treeOf(h)].find(([, v]) => v.tag === tag)[0];
  const plan = planMenu({ toggle: at(a, 'button'), box: at(a, 'nav'), changes: [{ k: at(a, 'nav'), from: { class: null }, to: { class: 'open' } }], away: [], pieces: [], closers: [] }, attrsByNumber(a));
  const got = carryMenu(plan, a, b);
  assert.deepEqual([[...got.marks.keys()], [...got.sets.keys()]], [[at(b, 'button'), at(b, 'nav')], [at(b, 'nav')]]);
  assert.equal(carryMenu(plan, a, c), null);
});

test('menus: the report says which menu each page has, and says "every page" only when it is every page', () => {
  const m = (state, more) => ({ state, label: 'Menu', ...more });
  assert.match(menuLines([{ href: '/', menu: m('works') }, { href: '/a/', menu: m('works') }])[0], /^- Phone menu: works on every page\. The button "Menu" opens it through assets\/kiln-menu\.js/);
  assert.match(menuLines([{ href: '/', menu: m('works') }], 2)[0], /works on the home page\./);
  const L = menuLines([{ href: '/', menu: m('plain') }, { href: '/a/', menu: m('plain', { never: true }) }, { href: '/b/', menu: m('shut') }, { href: '/c/', menu: m('none') }, { href: '/d/', menu: m('none', { lost: true }) }]).join('\n');
  for (const says of [/a plain one on the home page\./, /menu button on \/a\/, only on a phone/, /look at \/b\/ on a phone/, /none on \/d\/, though a computer shows one/]) assert.match(L, says);
  assert.ok(!L.includes('/c/') && !/[\u2013\u2014]|--|npx/.test(L));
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
const doc = ({ header, css = '', js = '', after = '', title }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>${BASE}${css}</style></head><body><header><a href="/" class="logo">Bakery</a>${header}</header><main><h1>Page ${title}</h1><p>Bread, buns and good coffee, every day from seven.</p><p>${KINDS.map(k => `<a href="/${k}/">Go to ${k}</a>`).join(' ')}</p></main>${after}<script>${js}</script></body></html>`;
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };
const listen = (fn) => new Promise(r => { const s = http.createServer(fn); s.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections?.(); s.close(); } })); });

let made = null;
/** The site is copied once, the way the service does it: a plain run, with --menu-shim, into a folder named from where it runs. */
const ready = () => (made ||= (async () => {
  const site = await listen((req, res) => {
    const k = new URL(req.url, 'http://x').pathname.replace(/^\/|\/$/g, '') || 'class';
    if (!SITE[k]) { res.writeHead(404).end(); return; }
    const html = doc({ title: k, ...SITE[k] });
    res.writeHead(200, { 'content-type': TYPES['.html'] }).end(k === 'width' ? html.replace('<body>', '<body class="is-small">') : html);
  });
  const child = spawn(process.execPath, [fileURLToPath(new URL('../cli/index.mjs', import.meta.url)), 'rescue', site.url, '--out=site', '--menu-shim', '--max-minutes=10', '--delay=0'], { cwd: TMP, env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0' } });
  let said = '';
  child.stdout.on('data', d => { said += d; }); child.stderr.on('data', d => { said += d; });
  const code = await new Promise(r => child.on('close', r));
  assert.equal(code, 0, said);
  if (process.env.SAY) console.error(said.split('\n').filter(l => /phone menu/.test(l)).map(l => l.slice(0, 170)).join('\n'));
  site.close();
  const dir = path.join(TMP, 'site');
  const copy = await listen((req, res) => {
    let f = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
  });
  const b = await startBrowser(pw, browser.path);
  ends.push(() => b.close(), () => copy.close());
  return { said, dir, b, url: copy.url, html: (k) => readFileSync(path.join(dir, k, 'index.html'), 'utf8'), report: readFileSync(path.join(dir, 'RESCUE-REPORT.md'), 'utf8') };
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
