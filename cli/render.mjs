/**
 * kiln rescue --render: freeze a site that is drawn by JavaScript.
 *
 * A site made with Lovable, v0 or Bolt is usually a React app: the server
 * sends an empty shell and the words arrive when the script runs. This module
 * opens each page in a real browser, waits until it has finished, and hands
 * back the finished document so rescue.mjs can clean, localise and tag it like
 * any other page.
 *
 * The browser is one that is already on the machine (Chrome, Edge, Brave,
 * Chromium, or a Playwright Chromium). It is driven through `playwright-core`,
 * an optional peer that is looked up only when --render is passed. Nothing is
 * downloaded.
 *
 * browserCandidates, findBrowser, firstDifference and applyMenu are pure and
 * exported for tests.
 */
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { parse, parseFragment, serialize } from 'parse5';

export const NO_BROWSER = 'No Chrome, Edge, Brave or Chromium was found on this machine. Install Google Chrome, or pass --browser with the path to a Chromium-based browser.';
export const NO_PLAYWRIGHT = 'Rendering needs the playwright-core package, which Kiln does not install for you. Run `npm install playwright-core` in this folder (it is small and downloads no browser), then run the same command again.';

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 800 };

// ─── finding a browser ───────────────────────────────────────────────────────

/** Fixed places a Chromium-based browser is installed, most common first. */
export function browserCandidates(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'darwin') {
    const apps = [
      ['Google Chrome', 'Google Chrome'], ['Microsoft Edge', 'Microsoft Edge'],
      ['Chromium', 'Chromium'], ['Brave Browser', 'Brave Browser'],
    ];
    return ['/Applications', path.join(home, 'Applications')]
      .flatMap(root => apps.map(([app, bin]) => `${root}/${app}.app/Contents/MacOS/${bin}`));
  }
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    const rel = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe',
      'Chromium\\Application\\chrome.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'];
    return roots.flatMap(r => rel.map(x => `${r}\\${x}`));
  }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];
  const dirs = [...String(env.PATH || '').split(':').filter(Boolean), '/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/google/chrome'];
  return [...new Set(dirs.flatMap(d => names.map(n => `${d}/${n}`)))];
}

/** Where Playwright keeps the browsers it downloaded, newest revision first. */
function playwrightBrowsers(platform, env, home, fs) {
  const root = env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0'
    ? env.PLAYWRIGHT_BROWSERS_PATH
    : platform === 'darwin' ? path.join(home, 'Library', 'Caches', 'ms-playwright')
      : platform === 'win32' ? path.join(env.LOCALAPPDATA || home, 'ms-playwright')
        : path.join(home, '.cache', 'ms-playwright');
  let dirs = [];
  try { dirs = fs.readdir(root); } catch { return []; }
  const rev = (d) => Number(d.split('-').pop()) || 0;
  const out = [];
  for (const d of dirs.filter(x => /^chromium-\d+$/.test(x)).sort((a, b) => rev(b) - rev(a))) {
    let subs = [];
    try { subs = fs.readdir(path.join(root, d)); } catch { continue; }
    for (const s of subs.filter(x => x.startsWith('chrome-'))) {
      const base = path.join(root, d, s);
      out.push(
        path.join(base, 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        path.join(base, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        path.join(base, 'chrome'), path.join(base, 'chrome.exe'),
      );
    }
  }
  return out;
}

/**
 * Start the browser with its own sandbox round the pages, since it runs the old
 * site's scripts on this machine. Playwright leaves that out unless asked. A
 * machine that refuses it (root in a container, a Linux that keeps programs
 * from making one) gets the browser without; `sandboxed` says which it was.
 */
export async function startBrowser(pw, executablePath) {
  const how = { executablePath, headless: true };
  let browser, sandboxed = true;
  try { browser = await pw.chromium.launch({ ...how, chromiumSandbox: true }); }
  catch { sandboxed = false; browser = await pw.chromium.launch({ ...how, chromiumSandbox: false }); }
  browser.sandboxed = sandboxed;
  return browser;
}

/**
 * The browser to drive: --browser when given (an error if it is not there),
 * else the first installed one. Returns { path } or { error }.
 */
export function findBrowser(explicit, deps = {}) {
  const fs = { exists: deps.exists || existsSync, readdir: deps.readdir || readdirSync };
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const home = deps.home || os.homedir();
  if (explicit && explicit !== true) {
    return fs.exists(explicit) ? { path: explicit } : { error: `There is no browser at ${explicit}. Check the path given to --browser.` };
  }
  if (env.KILN_BROWSER && fs.exists(env.KILN_BROWSER)) return { path: env.KILN_BROWSER };
  // Brave last: its ad blocking can leave things out of the saved page
  const fixed = browserCandidates(platform, env, home);
  const brave = (p) => /brave/i.test(p);
  for (const p of [...fixed.filter(p => !brave(p)), ...playwrightBrowsers(platform, env, home, fs), ...fixed.filter(brave)]) {
    if (fs.exists(p)) return { path: p };
  }
  return { error: NO_BROWSER };
}

/** playwright-core, from KILN_PLAYWRIGHT, the folder the command runs in, or
 *  next to Kiln itself. null when it is not installed anywhere. */
export function loadPlaywright(env = process.env, cwd = process.cwd()) {
  const tries = [];
  const here = createRequire(import.meta.url);
  if (env.KILN_PLAYWRIGHT) tries.push(() => here(path.resolve(env.KILN_PLAYWRIGHT)));
  const local = createRequire(path.join(cwd, 'package.json'));
  for (const name of ['playwright-core', 'playwright']) {
    tries.push(() => local(name), () => here(name));
  }
  for (const t of tries) {
    try { const m = t(); if (m?.chromium) return m; } catch { /* next */ }
  }
  return null;
}

// ─── in the page ─────────────────────────────────────────────────────────────

/** Runs before any of the page's own scripts: notes which elements were given
 *  an event handler and which addresses the app moved to without a page load. */
function initScript() {
  const EV = /^(click|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|keydown|keyup|change|input|submit)$/;
  const handlers = new Map();
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    try {
      if (this instanceof Element && EV.test(type)) {
        if (!handlers.has(this)) handlers.set(this, new Set());
        handlers.get(this).add(type);
      }
    } catch { /* never get in the page's way */ }
    return add.call(this, type, fn, opts);
  };
  const routes = new Set();
  for (const k of ['pushState', 'replaceState']) {
    const orig = history[k];
    history[k] = function (state, title, url) {
      try { if (url != null) routes.add(new URL(url, location.href).href); } catch { /* ignore */ }
      return orig.apply(this, arguments);
    };
  }
  window.__kilnRender = { handlers, routes };
}

/** Walk down the page so lazy pictures and scroll-triggered sections load. */
async function scrollThrough() {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const el = document.scrollingElement || document.documentElement;
  const step = Math.max(200, Math.floor(innerHeight * 0.8));
  for (let y = 0, n = 0; y < el.scrollHeight && n < 80; y += step, n++) {
    el.scrollTo({ top: y, behavior: 'instant' });
    await sleep(120);
  }
  el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
  await sleep(200);
  el.scrollTo({ top: 0, behavior: 'instant' });
  await sleep(100);
  await Promise.race([
    Promise.all([...document.images].filter(i => !i.complete && (i.currentSrc || i.src)).map(i => new Promise(r => {
      i.addEventListener('load', r, { once: true });
      i.addEventListener('error', r, { once: true });
    }))),
    sleep(5000),
  ]);
}

function pageText() {
  return (document.body?.innerText || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Buttons in the header or navigation that cannot be seen at this width. */
function noteHiddenButtons() {
  const seen = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const all = [...document.querySelectorAll('header button, nav button, header [role=button], nav [role=button], button[aria-label*="menu" i], button[aria-controls], button[class*="menu" i], button[class*="burger" i], button[class*="nav" i]')];
  window.__kilnRender.hiddenWide = new Set(all.filter(b => !seen(b)));
  return document.body.querySelectorAll('*').length;
}

/** At phone width: the button that appeared is the menu button. Marks it. */
function markMenuToggle() {
  const R = window.__kilnRender;
  const seen = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const score = (b) => (/menu|nav|toggle/i.test(label(b) + ' ' + (b.getAttribute('class') || '') + ' ' + (b.getAttribute('aria-controls') || '')) ? 2 : 0)
    + (b.hasAttribute('aria-expanded') ? 2 : 0) + (!b.innerText.trim() && b.querySelector('svg, span, i') ? 1 : 0);
  const cands = [...(R.hiddenWide || [])].filter(b => b.isConnected && seen(b)).sort((a, b) => score(b) - score(a));
  const elements = document.body.querySelectorAll('*').length;
  if (!cands.length) return { found: false, elements };
  cands[0].setAttribute('data-kiln-menu-toggle', '');
  return { found: true, label: label(cands[0]) || 'menu', elements };
}

/** Number every element, so a piece captured later can be put back in place. */
function stampElements() {
  let n = 0;
  for (const el of document.body.querySelectorAll('*')) el.setAttribute('data-kf', String(n++));
  document.body.setAttribute('data-kf', 'body');
}

/** Start watching what the menu button adds, removes or changes when it is pressed. */
function watchMenu() {
  const M = window.__kilnRender.menu = { added: [], removed: [], classes: new Map() };
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'childList') {
        m.addedNodes.forEach(n => { if (n.nodeType === 1) M.added.push(n); });
        m.removedNodes.forEach(n => { if (n.nodeType === 1) M.removed.push({ node: n, parent: m.target }); });
      } else if (!M.classes.has(m.target)) M.classes.set(m.target, m.oldValue || '');
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
}

/** After the press: the pieces that appeared, and the classes that changed. */
function collectMenu() {
  const M = window.__kilnRender.menu;
  const toggle = document.querySelector('[data-kiln-menu-toggle]');
  const kf = (el) => (el && el.getAttribute ? el.getAttribute('data-kf') : null);
  const sig = (el) => el.tagName + '.' + (el.getAttribute('class') || '');
  const fresh = [];   // { parent, after, node }: an element that was not there before the press
  // An app that redraws a whole part hands back a copy of what was there plus
  // the menu. Walk old and new side by side and keep only what has no partner.
  const compare = (was, now) => {
    const olds = [...was.children];
    let i = 0, last = null;
    for (const c of now.children) {
      let j = i;
      while (j < olds.length && sig(olds[j]) !== sig(c)) j++;
      if (j < olds.length) { compare(olds[j], c); last = olds[j]; i = j + 1; }
      else fresh.push({ parent: kf(was), after: kf(last), node: c });
    }
  };
  const paired = new Set();
  const tops = [...new Set(M.added)].filter(n => n.isConnected && kf(n) === null && !(toggle && toggle.contains(n))
    && kf(n.parentElement) !== null && !/^(SCRIPT|STYLE|LINK)$/.test(n.tagName));
  for (const n of tops) {
    const old = M.removed.find(r => !paired.has(r.node) && r.parent === n.parentElement && kf(r.node) !== null && sig(r.node) === sig(n));
    if (old) { paired.add(old.node); compare(old.node, n); continue; }
    let prev = n.previousElementSibling;
    while (prev && kf(prev) === null) prev = prev.previousElementSibling;
    fresh.push({ parent: kf(n.parentElement), after: kf(prev), node: n });
  }
  const linked = (n) => n.matches('a[href]') || !!n.querySelector('a[href]');
  const panels = [];
  if (fresh.some(f => linked(f.node))) {
    for (const f of fresh) {
      if (f.parent === null) continue;
      const clone = f.node.cloneNode(true);
      clone.setAttribute('data-kiln-menu-panel', linked(f.node) ? '' : 'backdrop');
      panels.push({ parent: f.parent, after: f.after, html: clone.outerHTML });
    }
  }
  const swaps = [];
  for (const [el, was] of M.classes) {
    if (!el.isConnected || kf(el) === null || (toggle && toggle.contains(el))) continue;
    const now = el.getAttribute('class') || '';
    if (now !== was) swaps.push({ kf: kf(el), open: now });
  }
  return { panels, swaps };
}

/**
 * Freeze the page as it stands: write styles that exist only in memory into
 * their <style>, list what will stop working without script, return the HTML.
 */
function freeze() {
  const R = window.__kilnRender || { handlers: new Map(), routes: new Set() };
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const label = (el) => clean(el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('alt'));

  // styles a script inserted rule by rule: the element is empty, the sheet is not
  let styles = 0;
  for (const s of document.querySelectorAll('style')) {
    let rules; try { rules = s.sheet && s.sheet.cssRules; } catch { continue; }
    if (!rules || !rules.length) continue;
    const text = s.textContent || '';
    let same = false;
    if (text.trim()) {
      try { const probe = new CSSStyleSheet(); probe.replaceSync(text); same = probe.cssRules.length >= rules.length; } catch { same = true; }
    }
    if (!same) { s.textContent = [...rules].map(r => r.cssText).join('\n'); styles++; }
  }
  for (const sheet of document.adoptedStyleSheets || []) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    if (!rules.length) continue;
    const s = document.createElement('style');
    s.textContent = [...rules].map(r => r.cssText).join('\n');
    document.head.appendChild(s);
    styles++;
  }

  // "You need to enable JavaScript": no longer true of this page
  for (const n of document.querySelectorAll('noscript')) if (/javascript/i.test(n.textContent || '')) n.remove();

  const frameworkHandler = (el) => {
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactProps$')) {
        const p = el[k] || {};
        return Object.keys(p).some(n => /^on(Click|Change|Submit|MouseDown|PointerDown|KeyDown|Input|Toggle|Select)/.test(n) && typeof p[n] === 'function');
      }
      if (k === '_vei') return Object.keys(el[k] || {}).length > 0;
    }
    return false;
  };
  const hasHandler = (el) => {
    if (el.hasAttribute('onclick') || el.hasAttribute('onchange') || el.hasAttribute('onsubmit')) return true;
    const own = R.handlers.get(el);
    if (own && own.size && own.size < 8) return true;   // 8 or more kinds: a framework's root, not a control
    return frameworkHandler(el);
  };

  const forms = [...document.querySelectorAll('form')].map(f => {
    const head = f.querySelector('legend, h1, h2, h3, h4') || f.closest('section, article, div')?.querySelector('h1, h2, h3, h4');
    const submit = f.querySelector('[type=submit], button:not([type=button])');
    const action = f.getAttribute('action') || '';
    return { label: clean(head?.innerText) || clean(submit?.innerText) || 'form', fields: f.querySelectorAll('input:not([type=hidden]), select, textarea').length,
      action: /^https?:|^\//.test(action) ? action : '' };
  });

  const controls = [], reported = [];
  const ARIA = '[aria-expanded], [aria-haspopup], [role=tab], [aria-roledescription=carousel]';
  for (const el of document.body.querySelectorAll('*')) {
    if (reported.some(r => r.contains(el))) continue;
    const tag = el.tagName.toLowerCase();
    if (/^(script|style|svg|path|html|body|form|option|label)$/.test(tag) || el.closest('svg')) continue;
    const aria = el.matches(ARIA);
    if (!aria && !hasHandler(el)) continue;
    if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      if (href && href !== '#' && !/^javascript:/i.test(href)) continue;   // a real link works without script
    }
    if (/^(input|select|textarea|button)$/.test(tag) && el.closest('form')) continue;   // counted with its form
    if (tag === 'summary' || tag === 'details') continue;
    if (el.id === 'root' || el.id === '__next' || el.id === 'app') continue;
    const kind = el.hasAttribute('data-kiln-menu-toggle') ? 'the phone menu button'
      : el.matches('[role=tab]') ? 'tab'
        : el.matches('[aria-roledescription=carousel]') ? 'carousel'
          : el.matches('[aria-expanded], [aria-haspopup]') ? 'opens something'
            : /^(input|select|textarea)$/.test(tag) ? 'input'
              : /^(button|a)$/.test(tag) || el.getAttribute('role') === 'button' ? 'button' : 'clickable area';
    reported.push(el);
    if (kind === 'clickable area' && !label(el)) continue;   // a wrapper with nothing to name it by
    controls.push({ kind, label: label(el) || tag });
  }

  const invisible = [];
  for (const el of document.querySelectorAll('[style*="opacity"]')) {
    if (invisible.length >= 5) break;
    if (Number(getComputedStyle(el).opacity) < 0.05 && clean(el.innerText) && el.getBoundingClientRect().height > 0
      && !invisible.some(t => t === clean(el.innerText))) invisible.push(clean(el.innerText));
  }
  let shadow = 0;
  for (const el of document.body.querySelectorAll('*')) if (el.shadowRoot) shadow++;

  const dt = document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : '<!DOCTYPE html>';
  return {
    html: dt + '\n' + document.documentElement.outerHTML,
    lost: {
      forms, controls, styles, invisible, shadow,
      canvases: document.querySelectorAll('canvas').length,
      blobs: document.querySelectorAll('img[src^="blob:"], video[src^="blob:"], source[src^="blob:"]').length,
    },
    routes: [...R.routes],
  };
}

/** Press each button in the navigation and note where the app goes. */
async function clickNavButtons() {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const found = [];
  const start = location.href;
  const cands = [...document.querySelectorAll('nav button, header button, [role=navigation] button, nav [role=link], header [role=link], nav [role=button], nav li')]
    .filter(b => !b.hasAttribute('data-kiln-menu-toggle') && !b.hasAttribute('aria-expanded') && !b.hasAttribute('aria-haspopup')
      && !b.closest('form') && !b.querySelector('a[href], button') && (b.innerText || '').trim()).slice(0, 12);
  for (const b of cands) {
    const text = b.innerText.replace(/\s+/g, ' ').trim().slice(0, 60);
    try { b.click(); } catch { continue; }
    await sleep(150);
    if (location.origin + location.pathname !== new URL(start).origin + new URL(start).pathname) {
      found.push({ label: text, url: location.href });
      history.back();
      await sleep(200);
    }
  }
  return found;
}

// ─── pure helpers ────────────────────────────────────────────────────────────

/** The first line two renderings of a page disagree on, or null. */
export function firstDifference(a, b) {
  if (a === b) return null;
  const A = String(a).split('\n'), B = String(b).split('\n');
  const setB = new Set(B), setA = new Set(A);
  const was = A.find(l => !setB.has(l)), now = B.find(l => !setA.has(l));
  const cut = (s) => (s === undefined ? '(nothing)' : s.length > 70 ? s.slice(0, 67) + '...' : s);
  if (was === undefined && now === undefined) return { was: '(same lines, different order)', now: '' };
  return { was: cut(was), now: cut(now) };
}

const getAttr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
function walk(node, fn) {
  fn(node);
  for (const c of [...(node.childNodes || [])]) walk(c, fn);
  if (node.content) walk(node.content, fn);
}

/**
 * The script a copied page loads to make its phone menu open and close. What it
 * reads (written by applyMenu below, rescue.mjs plainMenu and menus.mjs):
 *   data-kiln-menu-toggle   the button
 *   template data-kiln-menu-piece   a part the old site's script drew. It waits at the end of the page and is put in its place
 *                           (data-kiln-menu-spot names the part it goes in, data-kiln-menu-next the one it follows) while the
 *                           state in data-kiln-menu-for is on; "button": a menu button, there while the menu a computer shows
 *                           is not, or, with data-kiln-menu-most, in a window no wider than that
 *   data-kiln-menu-panel    a part that is only there while the menu is open ("backdrop": the shade, a press on it closes)
 *   data-kiln-menu-swap     the class of the open state
 *   data-kiln-menu-set      {state: {c: classes on and off, s: style, a: attributes, t: words}}, state "menu" or a part of it ("s1")
 *   data-kiln-menu-away     a part that is not there while that state is on
 *   data-kiln-menu-box      the open menu: a press outside it, or on a link in it, closes
 *   data-kiln-menu-top      a part the browser itself draws over the page ("popover", or "modal" for a <dialog>)
 *   data-kiln-menu-close    a button that closes
 *   data-kiln-menu-sub, -part, -back   what opens a part of the menu, what is only there then, what goes back
 *   data-kiln-menu-list     the menu a computer shows, from which a plain one is drawn when the old site's own could not be opened
 *   data-kiln-menu-under    the widest window that gets the state "narrow": the classes the old site's script gave its header on a phone
 *   data-kiln-menu-made     a button of our own: "row" stands beside the menu it opens, "corner" at the top of the page
 *   data-kiln-menu-skip     a part whose words the old site showed to nobody: a plain menu leaves it out
 *   data-kiln-menu-name     what a link that is only a drawing is called in a plain menu
 * Everything it changes is put back when the menu closes.
 */
export const MENU_SHIM = `/* Kiln menu: opens and closes the phone menu on a page copied by "kiln rescue --menu-shim". */
(function () {
  var D = document, W = window, opened = {}, undo = {}, drawn = null, wide = 0;
  function all(sel, from) { return Array.prototype.slice.call((from || D).querySelectorAll(sel)); }
  function buttons() { return all('[data-kiln-menu-toggle]'); }
  var list = D.querySelector('[data-kiln-menu-list]');
  var root = D.querySelector('[data-kiln-menu-under]'), under = root ? Number(root.getAttribute('data-kiln-menu-under')) : 0;
  if (!buttons().length && !under && !D.querySelector('template[data-kiln-menu-piece]')) return;
  /* Parts the old site's script drew: in their place while they are wanted, and nowhere on the page otherwise. */
  function pieces(state, on) {
    var left = all('template[data-kiln-menu-piece]').filter(function (t) { return t.getAttribute('data-kiln-menu-for') === state && !!t.kiln !== on; }).reverse();
    if (!on) { left.forEach(function (t) { t.kiln.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); }); t.kiln = null; }); return; }
    for (var tries = 0; left.length && tries < 4; tries++) left = left.filter(function (t) {
      var name = t.getAttribute('data-kiln-menu-piece'), home = D.querySelector('[data-kiln-menu-spot~="' + name + '"]') || (t.content.querySelector('style[data-kiln-menu-css]') ? D.body : null), after = D.querySelector('[data-kiln-menu-next~="' + name + '"]');
      if (!home) return true;
      var part = D.importNode(t.content, true);
      t.kiln = Array.prototype.slice.call(part.childNodes);
      home.insertBefore(part, home === D.body && part.querySelector('style[data-kiln-menu-css]') ? null : after && after.parentNode === home ? after.nextSibling : home.firstChild);
      return false;
    });
  }
  function hidden(e) { return !!e.closest('[data-kiln-unseen]'); }
  function real(el) { return el.tagName === 'A' && !/^(#?$|javascript:)/i.test((el.getAttribute('href') || '').trim()); }
  function seen(el) { var r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && W.getComputedStyle(el).visibility !== 'hidden'; }
  function put(el, name, value) { if (/^(on|src|href$|action$|formaction$|xlink)/i.test(name)) return; if (value === null) el.removeAttribute(name); else el.setAttribute(name, value); }
  function change(e, o, back) {
    var cls = e.getAttribute('class'), sty = e.getAttribute('style'), was = {}, words = null, turned = [];
    (o.c || []).forEach(function (c) { var n = c.slice(1), on = c.charAt(0) === '+'; if (e.classList.contains(n) !== on) { e.classList[on ? 'add' : 'remove'](n); turned.push([n, on]); } });
    Object.keys(o.a || {}).forEach(function (n) { was[n] = e.getAttribute(n); put(e, n, o.a[n]); });
    Object.keys(o.s || {}).forEach(function (p) {
      var v = o.s[p], m = v === null ? null : /^([^]*?)\\s*(!\\s*important)?$/.exec(v);
      if (m) e.style.setProperty(p, m[1], m[2] ? 'important' : ''); else e.style.removeProperty(p);
    });
    if (o.t !== undefined && !e.firstElementChild) { words = e.textContent; e.textContent = o.t; }
    back.push(function () {
      if (words !== null) e.textContent = words;
      if (o.s) put(e, 'style', sty);
      Object.keys(was).forEach(function (n) { put(e, n, was[n]); });
      turned.forEach(function (t) { e.classList[t[1] ? 'remove' : 'add'](t[0]); });
      var now = (e.getAttribute('class') || '').split(/\\s+/).sort().join(' '), then = (cls || '').split(/\\s+/).sort().join(' ');
      if (turned.length && now === then) put(e, 'class', cls);
    });
  }
  /* A link the owner added: when each of its neighbours is given the same by the opening menu, so is this one. */
  function mine(e) { try { return JSON.parse(e.getAttribute('data-kiln-menu-set')).menu || null; } catch (x) { return null; } }
  function said(o) { return o && JSON.stringify([(o.c || []).slice().sort(), Object.keys(o.s || {}).filter(function (p) { return !/delay/.test(p); }).sort().map(function (p) { return [p, o.s[p]]; })]); }
  function added(a, back) {
    var li = a.parentElement, e = li && li.tagName === 'LI' && li.children.length === 1 ? li : a, near, inner;
    if (a.hasAttribute('data-kiln-menu-set') || e.hasAttribute('data-kiln-menu-set') || a.hasAttribute('data-kiln-menu-skip')) return;
    near = Array.prototype.filter.call(e.parentElement.children, function (x) { return x !== e && x.tagName === e.tagName; });
    function like(el, list) { var o = list.length > 1 && list[0] && mine(list[0]); if (o && list.every(function (x) { return x && said(mine(x)) === said(o); })) change(el, { c: o.c, s: o.s }, back); }
    like(e, near.filter(function (x) { return x.hasAttribute('data-kiln-menu-set') || !x.querySelector('[data-kiln-menu-skip]'); }));
    if (e !== a) { inner = near.map(function (x) { return x.querySelector('a[href]'); }).filter(function (x) { return x && !x.hasAttribute('data-kiln-menu-skip'); }); like(a, inner); }
  }
  function set(state, on) {
    if (!!opened[state] === on) return;
    if (state === 'menu' && !on) Object.keys(opened).forEach(function (k) { if (k !== 'menu' && k !== 'narrow') set(k, false); });
    opened[state] = on;
    var main = state === 'menu';
    if (on) {
      pieces(state, true);
      ready();
      if (main) wide = W.innerWidth;
      var back = undo[state] = [];
      all('[data-kiln-menu-set]').forEach(function (e) { var o; try { o = JSON.parse(e.getAttribute('data-kiln-menu-set'))[state]; } catch (x) { return; } if (o && !hidden(e)) change(e, o, back); });
      if (main) all('a[href]', D.querySelector('[data-kiln-menu-box]') || D.createElement('i')).forEach(function (a) { added(a, back); });
      if (main && list) draw();
    } else {
      (undo[state] || []).reverse().forEach(function (f) { f(); });
      if (main && drawn) { drawn.parentNode.removeChild(drawn); drawn = null; }
      pieces(state, false);
    }
    all(main ? '[data-kiln-menu-panel],[data-kiln-menu-away="menu"]' : '[data-kiln-menu-part="' + state + '"],[data-kiln-menu-away="' + state + '"]').forEach(function (p) { put(p, 'data-kiln-open', on ? '' : null); });
    if (main) all('[data-kiln-menu-top]').forEach(function (e) {
      try { if (e.getAttribute('data-kiln-menu-top') === 'modal') { if (on) e.showModal(); else e.close(); } else if (on) e.showPopover(); else e.hidePopover(); } catch (x) {}
    });
    if (main) all('[data-kiln-menu-swap]').forEach(function (e) {
      var now = e.getAttribute('class') || '';
      e.setAttribute('class', e.getAttribute('data-kiln-menu-swap'));
      e.setAttribute('data-kiln-menu-swap', now);
    });
    (main ? buttons() : all('[data-kiln-menu-sub="' + state + '"]')).forEach(function (b) { b.setAttribute('aria-expanded', String(on)); });
  }

  /* The plain menu: the links of the menu a computer shows, in the page's own colours and letters. */
  function rgb(c) { var m = /rgba?\\(([^)]+)\\)/.exec(c || ''), v = m ? m[1].split(/[ ,/]+/).map(Number) : null; return v && (v.length < 4 || v[3] > 0.5) ? v : null; }
  function light(v) { return v.slice(0, 3).map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce(function (n, x, i) { return n + x * [0.2126, 0.7152, 0.0722][i]; }, 0); }
  function apart(a, b) { var x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function worded(a) { var c = a.cloneNode(true); all('[data-kiln-menu-skip],[data-kiln-unseen]', c).forEach(function (x) { x.parentNode.removeChild(x); }); return c.textContent; }
  function draw() {
    var button = buttons().filter(seen)[0] || buttons()[0], links = all('a[href], button', list).filter(function (a) { return !a.closest('[data-kiln-menu-skip]') && !hidden(a) && (a.hasAttribute('href') || a.parentElement !== list && a.parentElement.querySelector('a[href]')); }), first = links[0], ink = null, paper = null, e, cs, low = 0;
    if (!first) return;
    for (e = button; e && !paper; e = e.parentElement) { paper = rgb(W.getComputedStyle(e).backgroundColor); if (e === button) paper = null; }
    paper = paper || rgb(W.getComputedStyle(D.body).backgroundColor) || [255, 255, 255];
    cs = W.getComputedStyle(first);
    [cs.color, W.getComputedStyle(D.body).color, 'rgb(17, 17, 17)', 'rgb(255, 255, 255)'].forEach(function (c) { var v = rgb(c); if (!ink && v && apart(v, paper) >= 4.5) ink = v; });
    for (e = button.parentElement === D.body ? bar() || button : button; e && e !== D.body; e = e.parentElement) { var r = e.getBoundingClientRect(); if (r.height < 180) low = Math.max(low, r.bottom); }
    low = Math.max(0, Math.round(low));
    drawn = D.createElement('nav');
    drawn.setAttribute('data-kiln-menu-box', '');
    drawn.setAttribute('data-kiln-menu-drawn', '');
    drawn.setAttribute('aria-label', 'Menu');
    drawn.style.cssText = 'position:fixed;left:0;right:0;top:' + low + 'px;max-height:calc(100vh - ' + low + 'px);overflow-y:auto;overscroll-behavior:contain;z-index:2147483000;box-sizing:border-box;margin:0;padding:6px 0 14px;text-align:left;box-shadow:0 14px 28px rgba(0,0,0,.18);background:rgb(' + paper.slice(0, 3).join(',') + ');color:rgb(' + (ink || [17, 17, 17]).slice(0, 3).join(',') + ');font-family:' + cs.fontFamily + ';font-weight:' + cs.fontWeight + ';letter-spacing:' + cs.letterSpacing + ';text-transform:' + cs.textTransform;
    if (CSS.supports && CSS.supports('max-height', '100dvh')) drawn.style.maxHeight = 'calc(100dvh - ' + low + 'px)';
    var had = {};
    links.forEach(function (a) {
      var words = (worded(a).trim() || a.getAttribute('data-kiln-menu-name') || a.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim(), href = a.getAttribute('href'), deep = 0, p;
      if (!words || had[words + '|' + href]) return;
      had[words + '|' + href] = 1;
      for (p = a.parentElement; p && p !== list; p = p.parentElement) if (/^(UL|OL)$/.test(p.tagName)) deep++;
      if (list.tagName !== 'UL' && list.tagName !== 'OL') deep--;
      var row = D.createElement(href ? 'a' : 'div');
      if (href) row.setAttribute('href', href);
      if (a.getAttribute('target')) { row.setAttribute('target', a.getAttribute('target')); row.setAttribute('rel', 'noopener'); }
      row.textContent = words;
      row.style.cssText = 'display:block;box-sizing:border-box;padding:13px 22px 13px ' + (22 + Math.max(0, deep) * 18) + 'px;font-size:17px;line-height:1.35;color:inherit;background:none;text-decoration:none;border:0;border-bottom:1px solid rgba(127,127,127,.25)';
      drawn.appendChild(row);
    });
    D.body.appendChild(drawn);
  }
  function bar() { return D.querySelector('header, [role=banner], nav'); }
  /* A button of our own, and one a script of the old site made: there while the menu a computer shows is not. */
  function fit() {
    if (opened.menu) return;
    var links = list ? all('a[href]', list) : [], there = links.length > 0 && links.filter(function (a) { var r = a.getBoundingClientRect(); return seen(a) && r.right > 0 && r.left < W.innerWidth; }).length * 2 >= links.length;
    all('template[data-kiln-menu-for="button"]').forEach(function (t) { var most = Number(t.getAttribute('data-kiln-menu-most')); pieces('button', most ? W.innerWidth <= most : !(list && there)); });
    ready();
    all('[data-kiln-menu-made]').forEach(function (b) {
      if (there) return;
      b.removeAttribute('style');
      var top = bar(), box = top && top.getBoundingClientRect();
      if (b.getAttribute('data-kiln-menu-made') === 'corner') {
        b.style.position = 'absolute';
        b.style.top = Math.max(4, Math.round(box && box.height > 30 && box.height < 160 ? box.top + W.pageYOffset + (box.height - 44) / 2 : 10)) + 'px';
        b.style.right = '8px';
      }
      /* the colour of a link beside it that has no colour behind it, and can be read */
      var e, paper = null, own = all('a', top || D.body).filter(function (a) { return seen(a) && a.textContent.trim() && !rgb(W.getComputedStyle(a).backgroundColor); });
      for (e = b.parentElement === D.body ? top : b.parentElement; e && !paper && e !== D.body; e = e.parentElement) paper = rgb(W.getComputedStyle(e).backgroundColor);
      own.concat(links, [D.body]).some(function (a) { var c = W.getComputedStyle(a).color, v = rgb(c); if (!v || (paper && apart(v, paper) < 3)) return false; b.style.color = c; return true; });
    });
  }

  function plain(t) { return t.tagName === 'A' ? !t.hasAttribute('href') : !/^(BUTTON|SUMMARY|INPUT|LABEL)$/.test(t.tagName); }
  function ready() { all('[data-kiln-menu-toggle],[data-kiln-menu-sub]').forEach(function (t) { if (plain(t)) { if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '0'); if (!t.hasAttribute('role')) t.setAttribute('role', 'button'); } });
  buttons().forEach(function (t) { if (!t.hasAttribute('aria-expanded')) t.setAttribute('aria-expanded', 'false'); }); }
  ready();
  D.addEventListener('click', function (ev) {
    var t = ev.target, x;
    if (!t || !t.closest) return;
    if (opened.menu) {
      if ((x = t.closest('[data-kiln-menu-back]'))) { ev.preventDefault(); set(x.getAttribute('data-kiln-menu-back'), false); return; }
      if ((x = t.closest('[data-kiln-menu-sub]'))) {
        var s = x.getAttribute('data-kiln-menu-sub');
        if (opened[s] && real(x)) { set('menu', false); return; }
        ev.preventDefault(); set(s, !opened[s]); return;
      }
    }
    if (t.closest('[data-kiln-menu-toggle]')) { ev.preventDefault(); set('menu', !opened.menu); return; }
    if (!opened.menu) return;
    if (t.closest('[data-kiln-menu-close]')) { ev.preventDefault(); set('menu', false); return; }
    if (t.matches('dialog[data-kiln-menu-top=modal]')) { x = t.getBoundingClientRect(); if (ev.clientX < x.left || ev.clientX > x.right || ev.clientY < x.top || ev.clientY > x.bottom) { set('menu', false); return; } }
    var panel = t.closest('[data-kiln-menu-panel]'), box = t.closest('[data-kiln-menu-box]'), btn = t.closest('button');
    if (!panel && !box) { if (D.querySelector('[data-kiln-menu-box]')) set('menu', false); return; }
    if ((panel && !box && panel.getAttribute('data-kiln-menu-panel') === 'backdrop') || t.closest('a[href]') ||
        (btn && (/close|dismiss/i.test((btn.getAttribute('aria-label') || '') + ' ' + btn.textContent) || !btn.textContent.trim()))) set('menu', false);
  });
  D.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if (ev.key === 'Escape' && opened.menu) { set('menu', false); var b = buttons().filter(seen)[0]; if (b && b.focus) b.focus(); return; }
    if ((ev.key === 'Enter' || ev.key === ' ') && t && t.matches && t.matches('[data-kiln-menu-toggle],[data-kiln-menu-sub]') && plain(t)) { ev.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }
  });
  /* turned on its side, or a wider window: a menu whose button is gone is shut */
  function size() { if (under) set('narrow', W.innerWidth <= under); }
  W.addEventListener('resize', function () {
    if (opened.menu && W.innerWidth !== wide) { set('menu', false); size(); fit(); if (buttons().some(seen)) set('menu', true); }
    else { size(); fit(); }
  });
  size();
  fit();
  W.addEventListener('load', fit);
})();
`;
export const MENU_STYLE = '<style data-kiln-menu>[data-kiln-menu-panel]:not([data-kiln-open]),[data-kiln-menu-part]:not([data-kiln-open]),[data-kiln-menu-away][data-kiln-open]{display:none!important}'
  + '[data-kiln-menu-made]{display:flex;flex:none;flex-direction:column;justify-content:center;align-items:center;gap:5px;width:44px;height:44px;margin:0;padding:0;border:0;background:none;color:inherit;cursor:pointer;z-index:99999}[data-kiln-menu-made] span{display:block;width:24px;height:2px;margin:0;background:currentColor}</style>';

/**
 * Put what the menu button revealed back into the frozen page, closed, and
 * remove the numbering. `menu` is { panels, swaps } from collectMenu, or null
 * to only remove the numbering. Returns { html, panels, swaps }.
 */
export function applyMenu(html, menu) {
  if (!/\sdata-kf="/.test(html)) return { html, panels: 0, swaps: 0 };
  const doc = parse(html);
  const byKf = new Map();
  walk(doc, n => { const k = n.attrs && getAttr(n, 'data-kf'); if (k !== undefined) byKf.set(k, n); });
  let panels = 0, swaps = 0;
  for (const p of menu?.panels || []) {
    const parent = byKf.get(p.parent);
    if (!parent) continue;
    const nodes = parseFragment(p.html).childNodes.filter(n => n.tagName);
    const after = p.after !== null ? byKf.get(p.after) : null;
    let at = after ? parent.childNodes.indexOf(after) + 1 : 0;
    for (const n of nodes) { n.parentNode = parent; parent.childNodes.splice(at++, 0, n); panels++; }
  }
  for (const s of menu?.swaps || []) {
    const el = byKf.get(s.kf);
    if (!el) continue;
    el.attrs.push({ name: 'data-kiln-menu-swap', value: s.open });
    swaps++;
  }
  walk(doc, n => { if (n.attrs) n.attrs = n.attrs.filter(a => a.name !== 'data-kf'); });
  return { html: serialize(doc), panels, swaps };
}

// ─── the renderer ────────────────────────────────────────────────────────────

/**
 * Start a browser. Returns { render(url, { first }), close(), cache, requests }
 * or { error } with a sentence for the person at the keyboard.
 *
 * cache: every response body the browser fetched (assetKey → { buf, ct }), so
 * rescue does not ask the site for the same file twice.
 */
export async function openRenderer(opts = {}) {
  const pw = loadPlaywright();
  if (!pw) return { error: NO_PLAYWRIGHT };
  const found = findBrowser(opts.browser);
  if (found.error) return { error: found.error };
  let browser;
  try { browser = await startBrowser(pw, found.path); }
  catch (e) { return { error: `The browser at ${found.path} did not start (${String(e.message).split('\n')[0]}). Pass --browser with the path to another one.` }; }
  const context = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce', userAgent: opts.userAgent });
  await context.addInitScript(initScript);

  const cache = new Map(), pending = new Set();
  const maxOne = opts.maxAssetBytes || 20 * 1024 * 1024, maxAll = opts.maxTotalBytes || 250 * 1024 * 1024;
  let held = 0, requests = 0;
  context.on('request', () => { requests++; });
  context.on('response', (res) => {
    if (res.request().method() !== 'GET' || res.status() !== 200) return;
    const type = res.request().resourceType();
    if (!['stylesheet', 'image', 'font', 'media'].includes(type)) return;
    let key; try { const u = new URL(res.url()); if (!/^https?:$/.test(u.protocol)) return; key = u.origin + u.pathname + u.search; } catch { return; }
    if (cache.has(key)) return;
    const p = res.body().then(buf => {
      if (buf.length > maxOne || held + buf.length > maxAll || cache.has(key)) return;
      held += buf.length;
      cache.set(key, { buf, ct: (res.headers()['content-type'] || '').toLowerCase() });
    }).catch(() => { /* gone before it could be read */ }).finally(() => pending.delete(p));
    pending.add(p);
  });

  const timeout = opts.timeout || 30000;
  const settle = async (page) => {
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => true) : true)).catch(() => {});
    await page.evaluate(scrollThrough).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(opts.settle ?? 600);
  };
  const siteOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.toLowerCase().replace(/^www\./, '') + (x.port ? ':' + x.port : '') : ''; } catch { return ''; } };
  /**
   * Open an address. With watch, the visit ends the moment the page asks to go
   * to another site, whether the server forwards it there or a script sends it
   * there once the page is open: { moved } is that other address. Nothing is
   * waited for and the other site's pages are not read.
   */
  const open = async (url, { watch = false } = {}) => {
    const page = await context.newPage();
    let moved = null, tell = () => {};
    const leaving = new Promise(r => { tell = r; });
    const home = siteOf(url);
    // Closing a page in the middle of its move to another site can hang for
    // good, so the move is given a moment to land first, and the close a limit.
    const away = async () => {
      await page.waitForURL(u => { const to = siteOf(String(u)); return !!to && to !== home; }, { waitUntil: 'commit', timeout: 3000 }).catch(() => {});
      await Promise.race([page.close().catch(() => {}), new Promise(r => setTimeout(r, 5000))]);
    };
    if (watch) {
      page.on('request', (req) => {
        try {
          if (moved || !req.isNavigationRequest() || req.frame() !== page.mainFrame()) return;
          const to = siteOf(req.url());
          if (to && to !== home) { moved = req.url(); tell(); }
        } catch { /* a request from a frame that is already gone */ }
      });
    }
    const going = page.goto(url, { waitUntil: 'load', timeout }).then(res => ({ res }), e => ({ e }));
    const got = await Promise.race([going, leaving.then(() => ({}))]);
    if (moved) { await away(); return { moved }; }
    if (got.e) { await page.close().catch(() => {}); return { reason: /Timeout/i.test(got.e.message) ? 'the page took too long to load' : String(got.e.message).split('\n')[0] }; }
    return { page, res: got.res, leaving, moved: () => moved, away };
  };

  /**
   * Render one page. Returns { reason } when it could not be loaded, { moved }
   * when it sent the browser to another site (never for the first page, which
   * may forward to the site's real address), else
   * { html, url, status, contentType, lost, routes, menu, changed, scripted }.
   */
  async function render(url, { first = false } = {}) {
    const o = await open(url, { watch: !first });
    if (o.reason || typeof o.moved === 'string') return o;
    const { page, res } = o;
    try {
      const status = res ? res.status() : 200;
      const contentType = res ? (res.headers()['content-type'] || '').toLowerCase() : '';
      if (status >= 400 || (contentType && !contentType.includes('html'))) return { url: page.url(), status, contentType };
      // The phone menu button is the one that is only there on a narrow screen.
      // Looked for before the page is scrolled: an app that redraws when the
      // width changes starts its scroll-triggered animations over, and they
      // must have run by the time the page is saved.
      await Promise.race([page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}), o.leaving]);
      if (o.moved()) { await o.away(); return { moved: o.moved() }; }
      const wide = await page.evaluate(noteHiddenButtons);
      await page.setViewportSize(PHONE);
      await page.waitForTimeout(250);
      const toggle = await page.evaluate(markMenuToggle);
      await page.setViewportSize(DESKTOP);
      await page.waitForTimeout(250);
      const scripted = Math.abs(toggle.elements - wide) > 2;
      await settle(page);
      const text = await page.evaluate(pageText);
      if (toggle.found && !(await page.locator('[data-kiln-menu-toggle]').count())) toggle.found = false;   // redrawn since

      if (opts.menuShim && toggle.found) await page.evaluate(stampElements);
      const frozen = await page.evaluate(freeze);
      let html = frozen.html;
      const menu = { found: toggle.found, label: toggle.label, shimmed: false, tried: !!opts.menuShim };
      if (opts.menuShim && toggle.found) {
        let got = null;
        try {
          await page.setViewportSize(PHONE);
          await page.waitForTimeout(250);
          await page.evaluate(watchMenu);
          await page.locator('[data-kiln-menu-toggle]').first().click({ timeout: 3000 });
          await page.waitForTimeout(700);
          got = await page.evaluate(collectMenu);
        } catch { /* the button could not be pressed: reported as not shimmed */ }
        const applied = applyMenu(html, got);
        html = applied.html;
        menu.shimmed = applied.panels + applied.swaps > 0;
        await page.keyboard.press('Escape').catch(() => {});
        await page.setViewportSize(DESKTOP).catch(() => {});
      }

      // routes the app reaches from buttons, not links (first page only)
      const routes = [...frozen.routes];
      const navButtons = first ? await page.evaluate(clickNavButtons).catch(() => []) : [];
      for (const b of navButtons) routes.push(b.url);

      // a second visit: a page that comes out differently cannot be frozen faithfully
      let changed = null;
      if (opts.secondVisit !== false) {
        const again = await open(url);
        if (again.page) {
          try { await settle(again.page); changed = firstDifference(text, await again.page.evaluate(pageText)); }
          catch { /* could not compare */ }
          await again.page.close().catch(() => {});
        }
      }
      if (o.moved()) { await o.away(); return { moved: o.moved() }; }   // sent away by script while it was being read
      return { html, url: page.url(), status, contentType, lost: frozen.lost, routes, navButtons, menu, changed, scripted };
    } finally {
      await page.close().catch(() => {});
    }
  }

  return {
    browserPath: found.path,
    cache,
    get requests() { return requests; },
    render,
    async close() {
      await Promise.allSettled([...pending]);
      await browser.close().catch(() => {});
    },
  };
}
