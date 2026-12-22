/**
 * kiln rescue: the phone menu of a copy opens the way it did on the old site.
 *
 * The script that ran the menu button is gone from a copy. While the original
 * is open in a browser (visible.mjs), its menu button is pressed at the width
 * of a phone, and what the press changes is written down: the attributes of
 * the page's own parts (classes, styles, aria-expanded), the parts that are
 * drawn only then, and the ones that go away. The copy's button is given the
 * same changes to make and to take back (assets/kiln-menu.js, MENU_SHIM in
 * render.mjs), and then pressed in a browser too:
 *
 *   1. as the copy is: a menu made of <details> or a checkbox needs nothing
 *   2. with the changes of the press
 *   3. with the look of the open menu written out where it still differs
 *      (styles that a script of the old site made up as it went)
 *
 * The first one that shows the menu's links where they were is kept, once it
 * shows nothing the old site's open menu did not (seen.mjs). When there is
 * none, the copy is left as it would be without all this.
 *
 * The rest of the page is not touched: the menu is a set of marks
 * (data-kiln-menu-...) and of <template>s at the end of the page, put into the
 * finished file as text (graft). Nothing here goes by the names of themes.
 * What is learned on one page is used for the pages there was no time to open,
 * where the menu is the same (carryMenu).
 *
 * Everything but trialMenu and fitMenu is pure, or runs inside the page.
 */
import { parse, parseFragment, serialize, serializeOuter } from 'parse5';
import { full, inkWatch, leftOut, neverStood, partsOf, saidBy, seenInPage, strangers, toldOf, together, under } from './seen.mjs';

const STAMP = 'data-kx';
const PHONE = { width: 390, height: 844 };
const getAttr = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const putAttr = (n, name, value) => { const a = n.attrs.find(x => x.name === name); if (a) a.value = value; else n.attrs.push({ name, value }); };
function walk(node, fn) {
  fn(node);
  for (const c of [...(node.childNodes || [])]) walk(c, fn);
  if (node.content) walk(node.content, fn);
}

// ─── in the page ─────────────────────────────────────────────────────────────

/** Runs before the page's own scripts, in the original and in the copy: puts what presses and looks on window.__kilnMenu. */
export function menuInPage() {
  if (window.top !== window) return;
  const K = 'data-kx', K2 = 'data-ky';
  const GONE = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD', 'TITLE', 'BASE']);
  /** What is never pressed on somebody's site, even to see whether a list opens. */
  const HARM = /\b(log|sign)[\s-]?(out|off)\b|\bdelete\b|\b(empty|clear|remove|discard)\b.{0,12}\b(all|basket|cart|bag|list|item|account|everything|order)\b|\breset\b.{0,12}\b(order|basket|cart|list|all)\b|abmelden|ausloggen|l\u00f6schen|d[e\u00e9]connexion|cerrar sesi[o\u00f3]n|uitloggen|\besci\b|\bsair\b|wyloguj|logg?a? ut\b/i;
  const HARMS = /(log|sign)[-_]?(out|off)([^a-z]|$)|(empty|clear|delete|remove|reset|cancel)[-_]?(the[-_]?)?(cart|basket|bag|order|account)([^a-z]|$)/i, TOGGLES = /toggle|menu|drop|(log|sign)[-_]?in/i;
  const harms = (el) => HARM.test(`${el.textContent.length < 80 ? el.textContent : ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`) || HARMS.test([el, ...el.querySelectorAll('*')].slice(0, 6).map(e => `${`${e.id} ${e.getAttribute('class') || ''}`.split(/\s+/).filter(c => !TOGGLES.test(c)).join(' ')} ${e.getAttribute('name') || ''} ${e.getAttribute('data-action') || ''} ${e.getAttribute('onclick') || ''}`).join(' '));
  const NOTICE = /cookie|consent|gdpr|ccpa|onetrust|(^|[\s_-])(cky|cmplz|cc-window|iubenda|didomi|osano|termly|usercentrics)|intercom|crisp-client|tawk|drift-|hubspot-messages|newsletter|popup-modal|chat-?widget/i;
  const ITEMS = 'a, button, [role=button], [role=menuitem], summary';
  const PROPS = ['display', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'visibility', 'opacity', 'transform', 'translate', 'clip-path', 'overflow-x', 'overflow-y', 'flex-direction', 'flex-wrap', 'flex-grow', 'justify-content', 'align-items', 'align-self', 'row-gap', 'column-gap', 'order',
    'grid-template-columns', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border-radius', 'background-color', 'background-image', 'color', 'fill', 'stroke', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-align', 'text-decoration-line', 'list-style-type',
    'box-shadow', 'white-space', 'box-sizing', 'max-height', 'max-width', 'width', 'height', 'pointer-events', 'content-visibility', 'filter', 'backdrop-filter'];
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const isBig = (el) => el === document.documentElement || el === document.body;
  const num = (el) => (el && el.getAttribute ? el.getAttribute(K) || el.getAttribute(K2) : null);
  const words = (el) => squash(el.innerText || el.textContent || el.getAttribute('aria-label') || el.querySelector('img[alt]')?.alt || '');
  const attrsOf = (el) => { const o = {}; for (const a of el.attributes) if (a.name !== K && a.name !== K2) o[a.name] = a.value; return o; };
  const real = (el) => { const h = el.getAttribute('href'); return el.tagName === 'A' && !!h && !/^(#|javascript:)/i.test(h.trim()); };
  const bare = (s) => s.replace(/ data-k[xy]="[^"]*"/g, '');

  function finish() {
    for (const a of document.getAnimations ? document.getAnimations() : []) {
      try { if (a.playState === 'running' && (!a.timeline || a.timeline === document.timeline) && a.effect.getComputedTiming().endTime !== Infinity) a.finish(); } catch { /* one that cannot be ended */ }
    }
  }
  const shown = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  /** Can a finger reach the element where it stands in the window now? */
  function hit(el) {
    let r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) { const g = document.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect(); }
    if (r.width < 4 || r.height < 4) return false;
    const y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2, l = Math.max(r.left, 0), w = Math.min(r.right, innerWidth) - l;
    if (w < 4 || y < 0 || y >= innerHeight || r.bottom <= 0 || r.top >= innerHeight) return false;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    return [0.5, 0.2, 0.8].some(p => { const e = document.elementFromPoint(l + w * p, y); return !!e && (e === el || el.contains(e)); });
  }
  const fixed = (el) => { for (let e = el; e && !isBig(e); e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return e; return null; };

  // ── what a visitor makes out (seen.mjs) ──
  const saw = async (root) => { await window.__kilnEyes.note(); if (root) await window.__kilnEyes.folds(root); };
  const known = (el) => window.__kilnEyes.saw(el);
  /** What floats over every page (a chat box, a badge) and happens to lie over a link of the open menu does not keep that link from anybody. */
  function unveil() {
    for (const a of box ? box.querySelectorAll(ITEMS) : []) {
      if (!shown(a)) continue;
      const r = a.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), f = e && !a.contains(e) && !e.contains(a) ? fixed(e) : null;
      if (!f || f.contains(box) || box.contains(f) || f.contains(T) || !S.was.get(f)?.vis) continue;
      const q = f.getBoundingClientRect();
      if (q.width * q.height < innerWidth * innerHeight * 0.35) f.style.setProperty('display', 'none', 'important');
    }
  }

  // ── the button ──
  const BAD = /search|cart|basket|\bbag\b|account|log-?in|sign-?in|language|currency|cookie|chat|theme|dark-?mode|\bshare|\bplay|\bpause|\bmute|slide|carousel|accept|wishlist|favou?rite|scroll|to-?top|back-?to|accordion|faq/i;
  const MENU = /menu|navbar|navigation|(^|[^a-z])nav([^a-z]|$)|hamburger|burger|drawer|off-?canvas|sidenav|sidebar-toggle|toggler/i;
  /** The parts that may be the phone menu's button, the likeliest first. `wide`: the numbers a computer shows. */
  function buttons(wide) {
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (GONE.has(el.tagName) || el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 8 || r.height > 130 || r.width > innerWidth || r.top < -5 || r.right < 5 || r.left > innerWidth - 5) continue;
      if (r.top > 260 && !fixed(el)) continue;
      const says = el.matches('button, summary, label, [role=button], [aria-expanded], [aria-haspopup], [aria-controls], [onclick], a:not([href]), a[href^="#"], a[href^="javascript"]');
      const cs = getComputedStyle(el);
      // any other tag, when its own name or its one word says so
      const tells = !el.querySelector('a[href]') && (/(menu|nav|navbar)[-_]?(button|btn|toggle|toggler|trigger|icon|open)|(toggle|open|btn|button)[-_]?(menu|nav)|hamburger|burger/i.test(`${el.id} ${el.getAttribute('class') || ''}`) || /^menu$/i.test(squash(el.innerText)));
      if (!says && !tells && !(cs.cursor === 'pointer' && getComputedStyle(el.parentElement).cursor !== 'pointer')) continue;
      if (real(el) || !shown(el) || harms(el) || el.matches('input:not([type=checkbox]), select, textarea') || el.closest('form')) continue;
      if (el.closest('[id^="kiln-"], [class^="kiln-"]')) continue;     // our own editor, on a site that has it
      if (el.querySelectorAll('a[href]').length > 1 || el.querySelector('input:not([type=checkbox]), select, h1, h2, p')) continue;
      const text = squash(el.innerText), said = [el.getAttribute('aria-label'), el.getAttribute('title'), text.length < 25 ? text : ''].join(' ');
      const names = [el.id, el.getAttribute('class'), el.getAttribute('aria-controls'), el.getAttribute('data-framer-name'), el.getAttribute('data-testid'), el.getAttribute('data-target'), el.getAttribute('data-bs-target'), el.getAttribute('for'), ...[...el.querySelectorAll('*')].slice(0, 8).map(c => (typeof c.className === 'string' ? c.className : c.getAttribute('class') || ''))].join(' ');
      let s = 0;
      if (MENU.test(said)) s += 5; else if (MENU.test(names)) s += 4;
      if (/^menu$/i.test(text)) s += 2;
      else if (/^\W*((open|toggle|show|main|mobile|site)\W+)*(the\W+)?(menu|navigation)\W*$/i.test(said)) s += 1;                // "Menu" before "Shop categories menu"
      if (BAD.test(said) && !MENU.test(said)) s -= 7; else if (BAD.test(names) && !MENU.test(names)) s -= 5;
      if (el.hasAttribute('aria-expanded') || el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-controls')) s += 2;
      const k = el.getAttribute(K);
      if (wide && !(k !== null && wide.has(k))) s += 3;
      const bars = [...el.querySelectorAll('span, i, div, b, em')].concat(el).filter(b => { const q = b.getBoundingClientRect(); return q.height >= 1 && q.height <= 7 && q.width >= 10; }).length;
      const lines = el.querySelectorAll('svg path, svg line, svg rect').length || (el.tagName.toLowerCase() === 'svg' ? el.querySelectorAll('path, line, rect').length : 0);
      if (!text && (bars >= 1 || (lines >= 1 && lines <= 6) || el.querySelector('img, i'))) s += 2;
      if (text.length > 24) s -= 5;
      if (el.closest('header, nav, [role=banner], [role=navigation]')) s += 1;
      if (el.closest('footer, main article')) s -= 4;
      if (r.left < 90 || r.right > innerWidth - 90) s += 1;
      if (r.top > innerHeight * 0.6) s -= 3;                                                 // what floats at the bottom is more often a chat box
      if (s >= 5) out.push({ el, s, r });
    }
    out.sort((a, b) => b.s - a.s || a.r.top - b.r.top);
    const kept = [];
    for (const c of out) if (!kept.some(o => o.el.contains(c.el) || c.el.contains(o.el))) kept.push(c);
    return kept;
  }

  // ── the press ──
  let list = [], T = null, S = null, box = null, pieces = 0, early = null, own = '-', noisy = new Map(), watcher = null;
  const same = (a, b) => { const x = Object.keys(a), y = Object.keys(b); return x.length === y.length && x.every(k => a[k] === b[k]); };
  function snap() {
    finish();
    const was = new Map(), svg = new Map(), text = new Map(), sheets = new Map(), before = new Set();
    for (const el of document.querySelectorAll('*')) { if (GONE.has(el.tagName)) continue; const r = el.getBoundingClientRect(); was.set(el, { up: el.parentElement, a: attrsOf(el), vis: shown(el), top: r.top, area: r.width * r.height, out: r.left >= innerWidth - 1 || r.right <= 1 || r.bottom <= 0 }); }
    const items = new Map();
    for (const el of document.querySelectorAll(ITEMS)) { const h = hit(el); items.set(el, h); if (h) before.add(`${words(el)}|${el.getAttribute('href') || ''}`); }
    for (const e of document.querySelectorAll(`svg[${K}]`)) if (e.getBoundingClientRect().top < innerHeight) svg.set(num(e), bare(e.innerHTML));
    if (T) for (const e of [T, ...T.querySelectorAll('*')]) if (!e.children.length && num(e) !== null) text.set(num(e), squash(e.textContent));
    for (const s of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) { try { sheets.set(s, s.cssRules.length); } catch { sheets.set(s, -1); } }
    return { was, items, svg, text, sheets, before };
  }
  /** Get ready to press the n-th likely button: nothing lies over it, and the page as it stands is written down. Where to press, or null. */
  async function ready(n, wide) {
    if (n === 0) {
      scrollTo({ top: 0, behavior: 'instant' });
      for (const el of document.querySelectorAll('div, section, aside, dialog')) if (NOTICE.test(`${el.id} ${el.getAttribute('class') || ''}`) && getComputedStyle(el).position === 'fixed') el.style.setProperty('display', 'none', 'important');
      await sleep(80);
      list = buttons(wide ? new Set(wide) : null);
    }
    const c = list[n];
    if (!c || !c.el.isConnected) return null;
    T = c.el; box = null;
    const at = () => { const r = T.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    let p = at(), free = false;
    for (let i = 0; i < 5; i++) {     // a banner or a "first visit" box over the button
      const e = document.elementFromPoint(p.x, p.y);
      if (!e || e === T || T.contains(e) || e.contains(T)) { free = !!e; break; }
      const f = fixed(e);
      if (!f || f.contains(T)) break;
      f.style.setProperty('display', 'none', 'important'); p = at();
    }
    noisy = new Map();
    watcher?.disconnect();
    watcher = new MutationObserver(l => { for (const m of l) noisy.set(m.target, (noisy.get(m.target) || new Set()).add(m.attributeName)); });
    watcher.observe(document.documentElement, { subtree: true, attributes: true });
    await sleep(260);
    watcher.disconnect();
    early = null; own = '-';
    if (num(T) === null) {
      let t = T; while (t.parentElement && num(t.parentElement) === null && !isBig(t.parentElement)) t = t.parentElement;
      const place = placeOf(t);
      if (place.parent !== null && !t.closest('svg svg')) { own = `m${pieces}-`; early = { ...place, html: piece(t) }; }
    }
    S = snap();
    return { ...p, free, k: num(T), label: squash(T.getAttribute('aria-label') || T.innerText || T.getAttribute('title')).slice(0, 60), score: c.s, sig: sigOf(T) };
  }
  const sigOf = (el) => ({ tag: el.tagName.toLowerCase(), cls: squash(el.getAttribute('class')), label: el.getAttribute('aria-label') || '' });
  /** A press made by script, for a button the mouse did not get through to. */
  function go(t = T) {
    for (const e of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) t.dispatchEvent(new (e.startsWith('p') ? PointerEvent : MouseEvent)(e, { bubbles: true, cancelable: true, view: window, button: 0 }));
    if (typeof t.click === 'function') t.click(); else t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
  }
  /** The links and buttons a finger can reach now and could not before the press. */
  function fresh() {
    const out = [];
    for (const el of document.querySelectorAll(ITEMS)) {
      if (T.contains(el) || S.items.get(el) || !words(el)) continue;
      const w = S.was.get(el);
      if (w && w.vis && w.top >= innerHeight - 4 && !fixed(el)) continue;                          // it only came up from below
      if (!w && S.before.has(`${words(el)}|${el.getAttribute('href') || ''}`)) continue;            // the page drew it again
      if (hit(el)) out.push(el);
    }
    return out;
  }
  const common = (els) => { let a = els[0]; for (const e of els) while (a && !a.contains(e)) a = a.parentElement; return a; };
  /** Wait until what the press opened has come to rest. How many links it shows, and is it a menu? `known`: the words of the menu a computer shows. */
  async function opened(known, most = 1500) {
    let last = '', f = [], end = Date.now() + most, had = 0;
    const start = Date.now();
    await sleep(120);
    for (let still = 0; Date.now() < end && still < 2;) {
      await sleep(110); finish();
      f = fresh();
      const now = f.map(e => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; }).join(' ');
      still = f.length && now === last ? still + 1 : 0;
      last = now;
      // (links that come one after the other are waited for as long as they come)
      if (f.length > had) { had = f.length; end = Math.min(Math.max(end, Date.now() + 500), start + most + 2500); }
      if (!f.length && Date.now() > start + 900) break;
    }
    const links = f.filter(e => e.tagName === 'A'), match = f.filter(e => known.includes(words(e).toLowerCase())).length;
    if (!(links.length >= 2 || (links.length === 1 && f.length >= 2) || (f.length && match >= 1))) return 0;
    let seeds = links.length ? links : f;
    box = common(seeds);
    for (let i = 0; i < 6 && box && (isBig(box) || box.querySelector('main') || box.tagName === 'MAIN'); i++) {   // a link of the page that came free with it
      const groups = new Map();
      for (const e of seeds) { let a = e; while (a.parentElement && a.parentElement !== box) a = a.parentElement; if (a !== box) groups.set(a, [...(groups.get(a) || []), e]); }
      const top = [...groups.values()].sort((a, b) => b.length - a.length)[0];
      if (!top || top.length === seeds.length) break;
      seeds = top; box = common(seeds);
    }
    if (!box || isBig(box)) return 0;
    const closed = (p) => { const w = S.was.get(p); return !w || !w.vis || w.area < 16 || w.out; };
    while (box.parentElement && !isBig(box.parentElement) && !box.parentElement.contains(T) && closed(box.parentElement)) box = box.parentElement;
    if (box.tagName === 'A') box = box.parentElement;
    // (and those that still come in, lower in the menu than the window shows)
    const dark = () => [...box.querySelectorAll('a[href], button')].filter(e => !shown(e)).length;
    for (let left = dark(), late = Date.now() + 2600; left && Date.now() < late;) { await sleep(240); finish(); const now = dark(); if (now >= left) break; left = now; }
    return f.length;
  }

  // ── what the press changed ──
  const parts = (el) => [el, ...el.querySelectorAll('*')].filter(e => { for (let a = e; a; a = a.parentElement) { if (GONE.has(a.tagName)) return false; if (a === el) return true; } return true; });
  /** Numbers that stand on one part (a script that copied a part copied its number too). */
  function alone() { const n = new Map(); for (const e of document.querySelectorAll(`[${K}]`)) n.set(num(e), (n.get(num(e)) || 0) + 1); return (e) => num(e) !== null && !drawn(num(e)) && n.get(num(e)) === 1; }
  /** May this part go to another place while the menu is open? Not the button, and not the page itself. */
  const goes = (e) => { const w = S.was.get(e); return !isBig(e) && !e.contains(T) && e.tagName !== 'MAIN' && !e.querySelector('main') && !(w && w.vis && w.area > innerWidth * innerHeight); };
  /** Does this part, drawn by a script, stand round the page's own button? Then it is no part of the menu. */
  const wraps = (e) => e.contains(T) && num(T) !== null && !drawn(num(T));
  /**
   * A part drawn by the press, as plain HTML with numbers of its own (which the
   * live part gets too). With `one` (alone()): a part of the page itself that
   * the script put in it is left out, keeps its number, and is told by places().
   */
  function piece(el, one = null) {
    const kept = []; if (one) for (const e of el.querySelectorAll(`[${K}]`)) if (one(e) && goes(e) && !kept.some(r => r.contains(e))) kept.push(e);
    const n = pieces++, live = parts(el).filter(e => !kept.some(r => r.contains(e)));
    live.forEach((e, i) => { e.removeAttribute(K2); e.setAttribute(K, `m${n}-${i}`); });
    kept.forEach(e => e.setAttribute('data-kiln-kept', ''));
    const c = el.cloneNode(true);
    kept.forEach(e => e.removeAttribute('data-kiln-kept'));
    c.querySelectorAll('[data-kiln-kept]').forEach(x => x.remove());
    c.querySelectorAll('script, style, noscript, link, template, meta').forEach(x => x.remove());
    const a = live.filter(x => x.tagName === 'IMG'), b = [c, ...c.querySelectorAll('img')].filter(x => x.tagName === 'IMG');
    b.forEach((x, i) => { const s = a[i] && (a[i].currentSrc || a[i].src); if (s && !/^blob:/.test(s) && (!x.getAttribute('src') || /^data:/.test(x.getAttribute('src')))) x.setAttribute('src', s); });
    for (const x of [c, ...c.querySelectorAll('*')]) {
      for (const t of [...x.attributes]) if (/^on/i.test(t.name)) x.removeAttribute(t.name);
      for (const t of ['src', 'href', 'poster']) { const v = x.getAttribute(t); if (v && !/^(#|data:|mailto:|tel:|sms:|javascript:)/i.test(v)) { try { x.setAttribute(t, new URL(v, document.baseURI).href); } catch { /* left as it is */ } } }
    }
    return c.outerHTML;
  }
  /** A number given to a part the press drew (and not to one that was there before it). */
  const drawn = (k) => /^m/.test(k) && !k.startsWith(own);
  /** A height a script measured from what is in the part ("max-height: 312px") cuts off a link added later: { property: what holds for any number of links }. */
  function measured(e) {
    const s = e.style, out = {};
    if (!s || !(/px$/.test(s.maxHeight) || /px$/.test(s.height))) return out;
    const text = e.getAttribute('style'), h = e.offsetHeight;
    if (h <= 4) return out;
    s.setProperty('transition', 'none', 'important');
    for (const [p, v] of [['max-height', 'none'], ['height', 'auto']]) {
      const was = s.getPropertyValue(p), first = s.getPropertyPriority(p);
      if (!/px$/.test(was)) continue;
      s.setProperty(p, v, first);
      if (Math.abs(e.offsetHeight - h) <= 2) out[p] = v; else s.setProperty(p, was, first);
    }
    e.setAttribute('style', text);
    return out;
  }
  const attrsNow = (e) => { const a = attrsOf(e), m = a.style ? measured(e) : {}; for (const p of Object.keys(m)) a.style = a.style.replace(new RegExp(`(^|;)\\s*${p}\\s*:[^;]*`, 'gi'), `$1 ${p}: ${m[p]}`); return a; };
  /** The numbered part it stands in and the one before it there. `any`: that one may be drawn by the press. */
  function placeOf(el, any = false) {
    for (let e = el; ; e = e.parentElement) {
      let prev = e.previousElementSibling;
      while (prev && (num(prev) === null || (!any && drawn(num(prev))))) prev = prev.previousElementSibling;
      const up = e.parentElement;
      if (prev || !up || num(up) !== null) { let p = up; while (p && num(p) === null) p = p.parentElement; return { parent: p ? num(p) : null, after: prev && num(up) !== null ? num(prev) : null }; }
    }
  }
  function newRules() {
    const css = [];
    for (const s of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      let r; try { r = s.cssRules; } catch { continue; }
      const had = S.sheets.has(s) ? S.sheets.get(s) : 0;
      if (had >= 0 && r.length > had) css.push(...[...r].slice(had).map(x => x.cssText));
    }
    return css.join('\n').slice(0, 200000);
  }
  /** After the press: { changes, away, pieces, css }, for the parts in `scope` and around it. */
  function collect(scope, { all = false } = {}) {
    const out = { changes: [], away: [], pieces: [], moved: [], css: newRules(), texts: [] }, one = alone();
    const chain = []; for (let e = scope; e; e = e.parentElement) chain.push(e);
    // drawings that became another drawing (three bars, a cross)
    for (const e of document.querySelectorAll(`svg[${K}]`)) {
      const k = num(e), was = S.svg.get(k);
      if (was === undefined || drawn(k) || was === bare(e.innerHTML) || !(T.contains(e) || scope.contains(e) || e.closest('header, nav'))) continue;
      const at = { parent: num(e.parentElement), after: k };
      if (at.parent === null) continue;
      out.away.push(k); out.pieces.push({ ...at, html: piece(e), kind: '' });
    }
    // parts without a number: drawn by the press, or by a script before it and never seen until now
    const tops = new Set(), W = innerWidth, H = innerHeight;
    const topOf = (e) => { let t = e; while (t.parentElement && num(t.parentElement) === null && !isBig(t.parentElement) && !wraps(t.parentElement)) t = t.parentElement; return t; };
    for (const e of [...parts(scope), ...(all ? [...parts(T), ...chain] : [])]) if (num(e) === null && !isBig(e) && !e.closest('svg svg')) tops.add(topOf(e));
    if (all) for (const e of document.body.querySelectorAll('*')) {     // the shade over the rest of the page
      if (num(e) !== null || S.was.has(e) || GONE.has(e.tagName)) continue;
      const r = e.getBoundingClientRect();
      if (r.width * r.height > W * H * 0.4 && /fixed|absolute/.test(getComputedStyle(e).position) && shown(e) && !NOTICE.test(`${e.id} ${e.getAttribute('class') || ''}`)) tops.add(topOf(e));
    }
    for (const t of tops) {
      if (!t.isConnected || GONE.has(t.tagName) || wraps(t)) continue;
      const inSvg = t.parentElement.closest('svg');
      if (inSvg) continue;
      const at = placeOf(t);
      if (at.parent === null) continue;
      const holds = t.contains(scope) || scope.contains(t) || t.querySelector('a[href]') || T.contains(t);
      out.pieces.push({ ...at, html: piece(t, one), kind: holds ? '' : 'backdrop', toggle: t.contains(T) });
    }
    // the page's own parts: what changed on them, and what went away
    for (const [e, w] of S.was) {
      const k = num(e);
      if (k === null || drawn(k)) continue;
      if (!e.isConnected) { if (w.vis && w.area > 0 && !document.querySelector(`[${K}="${k}"]`) && out.away.length < 30) out.away.push(k); continue; }
      if (scope.contains(e) || same(w.a, attrsOf(e))) continue;
      const a = attrsNow(e);
      const loud = noisy.get(e), names = [...new Set([...Object.keys(a), ...Object.keys(w.a)])].filter(n => a[n] !== w.a[n] && !(loud && loud.has(n) && !chain.includes(e)));
      if (names.length) out.changes.push({ k, from: Object.fromEntries(names.map(n => [n, w.a[n] ?? null])), to: Object.fromEntries(names.map(n => [n, a[n] ?? null])) });
    }
    for (const [e, w] of S.was) if (e.isConnected && w.up !== e.parentElement && one(e) && goes(e)) out.moved.push({ k: num(e), ...placeOf(e, true) });
    if (out.changes.length > 150) out.changes = out.changes.filter(c => { const e = document.querySelector(`[${K}="${c.k}"]`); return e && (chain.includes(e) || T.contains(e) || e.contains(T) || e.parentElement === document.body); });
    for (const e of parts(scope)) { const k = num(e); if (k !== null && !drawn(k)) out.changes.push({ k, full: attrsNow(e) }); }
    if (T) for (const e of [T, ...T.querySelectorAll('*')]) { const k = num(e), t = S.text.get(k); if (t !== undefined && !e.children.length && t !== squash(e.textContent)) out.texts.push({ k, to: squash(e.textContent) }); }
    return out;
  }
  const rectOf = (el) => { let r = el.getBoundingClientRect(); if (r.width < 1) { const g = document.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect(); } return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
  /** How the parts with these numbers look now: { id: { property: value } }. */
  function looks(ids) {
    const out = {};
    for (const id of ids) {
      const e = byId(id);
      if (!e) continue;
      const cs = getComputedStyle(e), o = {};
      for (const p of PROPS) o[p] = cs.getPropertyValue(p);
      const m = e.getAttribute('style') ? measured(e) : {};
      if (m['max-height']) o['max-height'] = 'none';
      if (m.height) o.height = '';
      out[id] = o;
    }
    return out;
  }
  const byId = (id) => document.querySelector(`[${K}="${id}"], [${K2}="${id}"]`);
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/^rgba\(.*, 0\)$|^transparent$/.test(c)) return c; } return 'rgb(255, 255, 255)'; };

  /** Everything the copy needs to know of the open menu. */
  function told() {
    const got = collect(box, { all: true }), one = alone();
    // where the menu's own parts stand now: a script may have put them in another place than the page has them, as it began or with the press
    const places = [...new Set([...[...S.was].filter(([e, w]) => e.isConnected && w.up !== e.parentElement).map(([e]) => e), ...parts(box)])].filter(e => one(e) && goes(e)).map(e => ({ k: num(e), ...placeOf(e, true) }));
    for (let e = box; e && !isBig(e); e = e.parentElement) if (one(e) && goes(e)) places.push({ k: num(e), ...placeOf(e, true) });
    const seen = [...box.querySelectorAll(ITEMS)].filter(e => words(e) && shown(e)).slice(0, 150);
    const links = seen.map(e => ({ id: num(e), text: words(e).slice(0, 80), href: e.getAttribute('href') || '', hit: hit(e), box: rectOf(e) })).filter(l => l.id !== null);
    const around = []; for (let e = box.parentElement; e && !isBig(e); e = e.parentElement) if (num(e) !== null) around.push(num(e));
    // the classes of all it stands in: some themes write there how wide the window is, and their styles go by it
    const stands = {}; for (const el of [box, T]) for (let e = el.parentElement; e; e = e.parentElement) if (num(e) !== null) stands[num(e)] = e.getAttribute('class') || '';
    const ids = [...around, ...parts(box).slice(0, 500).map(num), ...parts(T).slice(0, 30).map(num)].filter(k => k !== null);
    // drawn over everything by the browser itself: opened the same way in the copy
    const over = [...document.querySelectorAll('[popover], dialog')].filter(e => (e.contains(box) || box.contains(e) || !S.was.get(e)?.vis) && num(e) !== null).map(e => { try { return e.matches(':popover-open') ? { k: num(e), how: 'popover' } : e.matches('dialog:modal') ? { k: num(e), how: 'modal' } : null; } catch { return null; } }).filter(Boolean);
    const closers = [];
    for (const e of document.querySelectorAll('button, [role=button], a, div, span, svg')) {
      if (closers.length > 6 || T.contains(e) || num(e) === null || (S.items.get(e) && !box.contains(e)) || real(e) || closers.some(c => c.contains(e))) continue;
      const w = S.was.get(e), says = `${e.getAttribute('aria-label') || ''} ${e.id} ${e.getAttribute('class') || ''} ${e.children.length < 2 ? squash(e.textContent).slice(0, 12) : ''}`;
      if ((w && w.vis && w.area > 16) || !/(^|[^a-z])(close|dismiss|schlie|cerrar|fermer)|^\s*[×✕✖x]\s*$/i.test(says) || !hit(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 160 && r.height < 90 && (e.matches('button, [role=button], a') || getComputedStyle(e).cursor === 'pointer')) closers.push(e);
    }
    // a second button that looks like one for a menu
    const others = list.filter(c => c.el !== T && c.el.isConnected && S.was.get(c.el)?.vis && !box.contains(c.el) && !closers.some(x => x.contains(c.el) || c.el.contains(x)) && c.s >= 6).map(c => squash(c.el.getAttribute('aria-label') || c.el.innerText || c.el.getAttribute('title')).slice(0, 40) || 'Menu').slice(0, 3);
    return { ...got, places, stands, early, over, others, box: num(box), links, ids, looks: looks(ids), closers: closers.map(num), rect: rectOf(box), bg: bgOf(box), toggle: num(T), sig: sigOf(T), locked: /hidden|clip/.test(getComputedStyle(document.body).overflowY + getComputedStyle(document.documentElement).overflowY) || getComputedStyle(document.body).position === 'fixed', wide: innerWidth };
  }

  /** The parts of the open menu that open more of it: each is pressed, and what that changes is told like the menu itself. */
  let folded = [], unopened = [];
  // (a list folded to no height still has its links laid out below it)
  const flat = (a) => { for (let e = a.parentElement; e && box.contains(e); e = e.parentElement) if (e.getBoundingClientRect().height < 3 && getComputedStyle(e).overflowY !== 'visible') return true; return false; };
  // (nor is one in sight that waits beside the window, unless its row can be pushed aside with a finger)
  const swiped = (a) => { for (let e = a.parentElement; e && box.contains(e); e = e.parentElement) if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) { const r = e.getBoundingClientRect(); return r.right > 1 && r.left < innerWidth - 1 && r.width > 40; } return false; };
  const aside = (a) => { const r = a.getBoundingClientRect(); return (r.right <= 1 || r.left >= innerWidth - 1) && !swiped(a); }, lit = (a) => shown(a) && !flat(a) && !aside(a);
  /** The links with a place in a list of the menu that no press, finger or key brought in sight; also those that came by themselves, so that nothing is known to open them. */
  const missed = () => [...new Set(folded.filter(a => a.isConnected && dim.includes(a)).map(a => squash(a.textContent).slice(0, 40)))];
  /** The links there was no time to open, and that did not come under a finger or by the Tab key after that. */
  const late = () => [...new Set(unopened.filter(a => a.isConnected && !known(a)).map(a => squash(a.textContent).slice(0, 40)))];
  async function inner({ most = 40, time = 12000 } = {}) {
    const end = Date.now() + time, out = [], late = [], tabs = [], used = new Set(), inBox = box;
    const dark = [...inBox.querySelectorAll('a[href]')].filter(a => !lit(a) && squash(a.textContent));
    folded = dark.filter(a => shown(a) && (flat(a) || aside(a)));
    // a <details> that shows its links by itself needs nothing; one that waits for its script is pressed like any other
    const bare = new Map(), unaided = (d) => { if (!bare.has(d)) { d.open = true; finish(); bare.set(d, [...d.querySelectorAll('a[href]')].some(lit)); d.open = false; } return bare.get(d); };
    // which button opens which links; within: the button of the list these stand in, which is open just now
    // what a part is called where a button could say so: its id, and what its data attributes hold ("/shop" in data-folder and in the button's data-folder-id)
    const called = (e) => [...e.attributes].filter(x => (x.name === 'id' || /^data-(?!k[xy]$|kiln)/.test(x.name)) && x.value.length > 1 && !/^(true|false|\d+|root)$|[{\s]/.test(x.value)).map(x => x.value.replace(/^[#.]/, ''));
    const tells = (e) => [...e.attributes].filter(x => /^(aria-controls|href|data-(?!k[xy]$|kiln).*)$/.test(x.name) && (x.name !== 'href' || /^#./.test(x.value)) && x.value.length > 1).map(x => x.value.trim().replace(/^[#.]/, ''));
    const tied = (a, within) => {
      for (let p = a.parentElement; p && p !== inBox && inBox.contains(p) && !(within && p.contains(within)); p = p.parentElement) {
        const names = called(p);
        const t = names.length && [...inBox.querySelectorAll('a, button, [role=button], [aria-controls], label, span, div')].filter(e => !p.contains(e) && tells(e).some(x => names.includes(x)) && lit(e));
        if (t && t.length === 1) return t[0];
      }
      return null;
    };
    const sorted = (links, within) => { const groups = new Map(), also = new Map(), rest = new Map();
    for (const a of links) {
      let t = null, p = a.parentElement, more = [], beside = [], d = null;
      for (let e = p; e && inBox.contains(e); e = e.parentElement) if (e.tagName === 'DETAILS' && !e.open) d = e;
      if (d) { const s = [...d.children].find(x => x.tagName === 'SUMMARY'); if (!s || num(s) === null || !lit(s) || unaided(d)) continue; t = s; }
      if (!t) t = tied(a, within);
      for (; p && inBox.contains(p) && !t && !(within && p.contains(within)); p = p.parentElement) {
        const c = [...p.querySelectorAll('button, [role=button], [aria-expanded], a, label, summary, i, span, div, svg')].filter(e => !e.contains(a) && lit(e) && (e.matches('button, [role=button], [aria-expanded], a, label, [class*="toggle" i]') || getComputedStyle(e).cursor === 'pointer') && !e.matches('summary'));
        t = c.find(e => e.hasAttribute('aria-expanded') && !real(e)) || c.find(e => e.matches('button, [role=button]')) || c.find(e => !real(e)) || c[0] || null;
        if (t) more = c.filter(e => e !== t && num(e) !== null && !real(e) && e.getBoundingClientRect().width < 90).reverse().slice(0, 2);   // the small arrow in or beside it
        if (t) beside = c.filter(e => e !== t && !more.includes(e) && num(e) !== null && !real(e) && e.matches('button, [role=button], [role=tab], [aria-expanded], a, label') && !/close|search|theme|dark|lang|schlie|such|ferm|cerrar/i.test(`${words(e)} ${e.getAttribute('aria-label') || ''} ${e.getAttribute('class') || ''}`)).slice(0, 7);   // (a tab, or "Show all")
      }
      if (!t || used.has(t)) continue;
      groups.set(t, [...(groups.get(t) || []), a]);
      also.set(t, more); rest.set(t, beside);
    }
    return { groups, also, rest }; };
    const menuT = T, menuS = S, where = location.href, before = [...inBox.querySelectorAll('a[href]')].filter(shown);
    const through = async ({ groups, also, rest }, within = null, deep = 0) => { for (const [first, links] of groups) {
      if (out.length >= most || Date.now() > end || location.href !== where) { late.push(...links.filter(a => !known(a))); continue; }
      let t = first, press = go, name = '', open = [], veils = new Map(), shownBefore = [];
      const arrows = also.get(first) || [], says = (e) => /toggle|arrow|caret|chevron|expand|plus|sub-?menu/i.test(e.getAttribute('class') || '');
      const near = first.tagName === 'A' && arrows.some(says) ? [...arrows.filter(says), first] : [first, ...arrows], beside = (rest.get(first) || []).filter(e => !near.includes(e));
      for (const way of [...near, ...beside]) {
        if (num(way) === null || !way.isConnected || harms(way) || used.has(way)) continue;
        const quick = beside.includes(way);
        t = way;
        name = [t, t.parentElement?.querySelector('a, span')].map(e => (e && e.querySelector('*') ? squash(e.innerText) : e && squash(e.textContent)) || '').find(s => /[^\W_]{2}|[^\x00-\x7f]{2}/.test(s)) || t.getAttribute('aria-label') || '';
        t.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        T = t; noisy = new Map(); S = snap();
        veils = new Map(links.map(a => [a, hidersOf([a])]));
        shownBefore = [...inBox.querySelectorAll(ITEMS)].filter(lit);
        // (a script that hears both the finger and the click of one press opens and shuts the list again: then the click alone)
        for (press of [go, (e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))]) {
          press(t);
          for (let i = 0; i < (quick ? 3 : press === go && !real(t) ? 14 : 6); i++) { await sleep(70); finish(); open = links.filter(a => a.isConnected && lit(a)); if (open.length && i > 1) break; }
          if (open.length || !inBox.isConnected || !before.some(shown) || location.href !== where || real(t) || quick) break;
        }
        if (open.length || !inBox.isConnected || Date.now() > end || (within !== null && !before.some(shown))) break;
        // a press that shut the whole menu: opened again for the next
        if (!before.some(shown)) { go(menuT); for (let i = 0; i < 6 && !before.some(shown); i++) { await sleep(70); finish(); } }
      }
      if (T === menuT || (within !== null && !before.some(shown))) continue;
      if (!open.length || !inBox.isConnected) {
        const drawn = inBox.isConnected ? [...inBox.querySelectorAll('a[href]')].filter(a => !S.was.has(a) && shown(a)) : [];
        if (!drawn.length) continue;
        open = drawn;
      }
      const got = collect(inBox);
      await saw();
      got.changes = got.changes.map(c => (c.full ? (() => { const e = byId(c.k), w = e && S.was.get(e); if (!w) return null; const names = [...new Set([...Object.keys(c.full), ...Object.keys(w.a)])].filter(n => c.full[n] !== w.a[n]); return names.length ? { k: c.k, from: Object.fromEntries(names.map(n => [n, w.a[n] ?? null])), to: Object.fromEntries(names.map(n => [n, c.full[n] ?? null])) } : null; })() : c)).filter(Boolean);
      // a press that writes nothing on the page (a tick in a box, that styles go by) does the same in the copy, without a script
      const native = !got.changes.length && !got.pieces.length && !got.away.length && !got.moved.length && !got.css && t.tagName === 'LABEL';
      const come = [...inBox.querySelectorAll(ITEMS)].filter(e => !shownBefore.includes(e) && lit(e) && num(e) !== null && (!real(e) || e.dataset.action === 'back' || /^(back|zur[uü]ck|atr[aá]s|retour|volver|indietro|terug)$/i.test(words(e)))), back = come.find(e => /(^|[^a-z])(back|zur|atr[aá]s|retour)|^[‹<←]/i.test(`${words(e)} ${e.getAttribute('aria-label') || ''} ${e.getAttribute('class') || ''} ${e.getAttribute('data-action') || ''}`))
        // (or the one that closes the list it stands in, by its name or by saying what the list is called, where that lies over what opened it)
        || (hit(t) ? null : come.find(e => t.parentElement.contains(e) && (/close/i.test(`${e.getAttribute('class') || ''} ${e.getAttribute('aria-label') || ''}`) || words(e) === name)));
      // how the list looks open: a look written out for the open menu would hold it shut
      const lists = new Set(); for (const a of open) for (let e = a, on = true; on && e && e !== inBox; e = e.parentElement) { lists.add(e); if ((veils.get(a) || []).includes(num(e))) for (const x of parts(e).slice(0, 200)) lists.add(x); }
      // only what the press showed: a link beside it that stayed out of sight is none of its
      used.add(t); folded = folded.filter(a => !open.includes(a));
      const had = shownBefore.filter(e => e.tagName === 'A');
      const at = out.push({ t: num(t), within, native, link: real(t), name: name.slice(0, 40), hiders: [...new Set(open.flatMap(a => veils.get(a) || []))], ...got, looks: looks([...lists].map(num).filter(k => k !== null)), back: back ? num(back) : null, links: open.map(a => ({ id: num(a), text: words(a).slice(0, 80) })).filter(l => l.id !== null) }) - 1;
      // a list in the list: its button is in sight only now
      const inside = links.filter(a => a.isConnected && !lit(a));
      if (deep < 3 && inside.length) await through(sorted(inside, t), at, deep + 1);
      press(back && !hit(t) ? back : t);
      for (let i = 0; i < 14; i++) { await sleep(60); finish(); if (!open.some(lit) || (i > 4 && had.some(e => e.isConnected && !lit(e)))) break; }
      if (t.tagName === 'SUMMARY') for (let i = 0; i < 8 && t.parentElement.open; i++) await sleep(60);
      // a tab shuts by another tab alone, and that is not said of a list here: the first one is shown again, and the report names the others
      const lost = had.filter(e => e.isConnected && !lit(e));
      if (lost.length && open.some(lit)) {
        out.length = at; tabs.push((/[^\W_]{2}|[^\x00-\x7f]{2}/.test(words(t)) ? squash(words(t)) : name).slice(0, 40));
        for (const e of [first, ...beside, ...arrows]) { if (e === t || !e.isConnected || harms(e) || real(e)) continue; go(e); for (let i = 0; i < 3; i++) { await sleep(60); finish(); } if (lost.every(lit)) break; }
      }
      // what the press did not show may wait for the next one beside it
      const more = links.filter(a => a.isConnected && !lit(a) && !known(a)), next = [first, ...beside].filter(e => !used.has(e) && e !== first);
      if (beside.includes(t) && more.length && more.length < links.length && next.length) { groups.set(next[0], [...(groups.get(next[0]) || []), ...more]); rest.set(next[0], next.slice(1)); }
    } };
    await through(sorted(dark.slice(0, 200)));
    T = menuT; S = menuS;
    // what no press showed is not shown in the copy either, only told
    folded = folded.filter(a => !late.includes(a)); unopened = late;
    return { subs: out, tabs };
  }
  // ── what waits for a finger or the Tab key ──
  let waiting = [], dim = [];
  /** How many places there are to point at, beside links of the menu nobody saw yet. `from`: the one pointed at now, whose list may hold others. */
  function waits(from = -1, most = 60) {
    const come = [];
    if (from < 0) { waiting = []; dim = [...box.querySelectorAll('a[href], button')].filter(a => !lit(a) && squash(a.textContent) && (folded.includes(a) || !known(a))); }
    for (const a of dim) for (let p = a.parentElement; p && box.contains(p) && waiting.length + come.length < most; p = p.parentElement) {
      const c = [...p.querySelectorAll('a, button, [role=button], [tabindex], span, p, div')].filter(e => !e.contains(a) && lit(e)), e = c.find(x => x.matches('a, button, [role=button], [tabindex]')) || c[0];
      if (!e) continue;
      if (!waiting.includes(e) && !come.includes(e)) come.push(e);
      break;
    }
    // (a list in a list comes right after the one it is in, while that is open)
    waiting.splice(from + 1, 0, ...come);
    return waiting.length;
  }
  const point = (i) => { const e = waiting[i]; if (!e?.isConnected) return null; e.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 }; };
  const holdOn = (i) => { document.activeElement?.blur?.(); if (i >= 0) waiting[i]?.focus({ preventScroll: true }); };
  const came = () => { finish(); const n = dim.length; dim = dim.filter(a => !lit(a)); return dim.length < n; };
  /** The parts between these links and the menu that keep them out of sight. */
  function hidersOf(links) {
    const hiders = new Set();
    for (const a of links) for (let e = a; e && e !== box; e = e.parentElement) { const cs = getComputedStyle(e); if (num(e) !== null && (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.1 || (e.getBoundingClientRect().height < 3 && e.children.length))) hiders.add(num(e)); }
    return [...hiders];
  }

  /** The menu a computer shows: the links at the top of the page. Read at the width of a computer. */
  function wideMenu() {
    let links = [...document.querySelectorAll('a[href], header button, nav button')].filter(a => { const r = a.getBoundingClientRect(); return r.top + scrollY < 260 && r.top + scrollY > -5 && shown(a) && squash(a.innerText) && squash(a.innerText).length < 40 && r.height < 100 && !a.closest('footer') && num(a) !== null; });
    // those of the page's head, when it has one: links at the top of the page itself are no menu
    const head = links.filter(a => a.closest('header, nav, [role=banner], [role=navigation]') && !a.closest('main article'));
    if (head.length >= 2) links = head;
    let host = null, most = 1;
    for (const a of links) for (let p = a.parentElement, i = 0; p && !isBig(p) && i < 8; p = p.parentElement, i++) {
      const n = links.filter(x => p.contains(x)).length, r = p.getBoundingClientRect();
      if (num(p) === null || n < 2 || r.height > 260 || p.querySelector('h1, main') || n < most || (n === most && host)) continue;
      host = p; most = n;
    }
    // the tightest part that holds them, without the logo beside it
    const logo = (a) => !!a.querySelector('img, svg') || /^(\/|\.\/|index\.html?|\/index\.html?)?$/.test((a.getAttribute('href') || '').replace(location.origin, '')) || /logo|brand|wordmark/i.test(a.getAttribute('class') || '');
    let at = host;
    for (let on = !!at; on;) {
      on = false;
      const mine = links.filter(x => at.contains(x));
      for (const c of at.children) {
        const in_ = mine.filter(x => c.contains(x)), out_ = mine.filter(x => !c.contains(x)), more = out_.filter(x => !logo(x)).length;
        if (num(c) !== null && c.tagName !== 'A' && c.tagName !== 'BUTTON' && in_.length >= 2 && (more === 0 || (more === 1 && in_.length >= 3))) { at = c; on = true; break; }
      }
    }
    return at ? { k: num(at), links: links.filter(x => at.contains(x)).map(x => ({ id: num(x), text: squash(x.innerText), to: !!x.getAttribute('href') })) } : null;
  }

  // ── in the copy ──
  /** Which of these parts can be reached now, and where they stand. */
  function measure(ids) {
    finish();
    const out = {};
    for (const id of ids) { const e = byId(id); if (e) out[id] = { hit: hit(e), shown: shown(e), box: rectOf(e) }; }
    return { parts: out };
  }
  /** Can each of these be brought into view by a finger? The numbers of those that cannot. */
  async function reach(ids) {
    const no = [];
    for (const id of ids) {
      const e = byId(id);
      if (!e || !shown(e)) continue;
      if (hit(e)) continue;
      for (let p = e.parentElement; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && (isBig(p) ? !/hidden|clip/.test(getComputedStyle(p).overflowY) : /auto|scroll/.test(getComputedStyle(p).overflowY))) { const r = e.getBoundingClientRect(), q = isBig(p) ? { top: 0, height: innerHeight } : p.getBoundingClientRect(); if (r.top < q.top || r.bottom > q.top + q.height) (isBig(p) ? document.scrollingElement : p).scrollTop += r.top - q.top - q.height / 2; }
      if (!hit(e)) no.push(id);
    }
    return no;
  }
  const spot = (id) => { const e = byId(id); if (!e) return null; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return { x, y, shown: shown(e), free: !!h && (e.contains(h) || h.contains(e)) }; };
  /** The page's attributes as one text, to see that closing the menu leaves nothing behind. */
  const state = () => [...document.querySelectorAll('*')].filter(e => !GONE.has(e.tagName)).map(e => { const a = attrsOf(e); delete a['aria-expanded']; return JSON.stringify(a); }).join('\n');
  /** A place outside the open menu a finger could press, or null. */
  const outside = () => { const b = document.querySelector('[data-kiln-menu-box]'), t = document.querySelector('[data-kiln-menu-toggle]'); for (const y of [0.97, 0.8, 0.6]) for (const x of [0.97, 0.03, 0.5]) { const e = document.elementFromPoint(innerWidth * x, innerHeight * y); if (e && b && !b.contains(e) && !(t && t.contains(e)) && !e.closest('a, button, input')) return { x: innerWidth * x, y: innerHeight * y }; } return null; };

  /** Is a part with this tag and these classes in sight? */
  const there = (sig) => [...document.querySelectorAll(sig.tag)].some(e => squash(e.getAttribute('class')) === sig.cls && shown(e));

  window.__kilnMenu = { unveil, saw: () => saw(box), there, breadth: () => (box && shown(box) ? Math.round(box.getBoundingClientRect().width) : 0), ready, go: () => go(), opened, told, inner, missed, late, waits, point, holdOn, came, wideMenu, measure, looks, reach, spot, state, outside, rest: finish, shown: (id) => { const e = byId(id); return !!e && shown(e); } };
}

// ─── what the copy is given ──────────────────────────────────────────────────

const FRAMES = /^(iframe|frame|object|embed)$/, WORDS = /^(title|alt|content|value|placeholder|label|summary|aria-.*|data-.*)$/;
/**
 * What some script of the old site drew, as a fragment with nothing in it a
 * browser runs: no script, no handler (onclick...), no page written into an
 * attribute (srcdoc), no javascript: address in any attribute. Asked here and
 * not in the page, whose own scripts could answer for us. What the reading
 * and writing of odd markup turns into something else is read again.
 * `page`: a whole page a browser drew (--render); its script, base and meta
 * tags are cleanPage's to read and take out.
 */
export function still(html, { page = false } = {}) {
  let text = String(html), frag;
  for (let n = 0; n < 4; n++) {
    frag = page ? parse(text) : parseFragment(text);
    const gone = [];
    walk(frag, el => {
      if (!el.tagName) return;
      el.attrs = el.attrs.filter(a => {
        if (/^on/i.test(a.name) || a.name === 'srcdoc') return false;
        if (WORDS.test(a.name)) return true;
        const v = a.value.replace(/[\u0000-\u0020\u007f-\u00a0\u200b-\u200f\u2028\u2029\ufeff]/g, '');
        if (/(^|;)(javascript|vbscript|livescript):/i.test(v)) return false;
        return !(/^data:(?!image\/(?!svg)|audio|video|font)/i.test(v) && (FRAMES.test(el.tagName) || a.name === 'href' || a.name === 'action' || a.name === 'formaction') && el.tagName !== 'image' && el.tagName !== 'use');
      });
      if ((!page && (el.tagName === 'script' || el.tagName === 'base' || (el.tagName === 'meta' && getAttr(el, 'http-equiv') !== undefined))) || (FRAMES.test(el.tagName) && !getAttr(el, 'src') && !getAttr(el, 'data') && !getAttr(el, 'data-src'))) gone.push(el);
    });
    for (const el of gone) { const kids = el.parentNode.childNodes, i = kids.indexOf(el); if (i >= 0) kids.splice(i, 1); }
    const now = serialize(frag);
    if (now === text) break;
    text = now;
  }
  return frag;
}

/** A style attribute as a map. A semicolon inside brackets or quotes ends nothing; read once from front to back. */
export function parseStyle(s) {
  const m = new Map(), text = String(s || '');
  let from = 0, deep = 0, quote = '';
  const put = (d) => { const i = d.indexOf(':'); if (i > 0) m.set(d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()); };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(') deep++;
    else if (c === ')') deep = Math.max(0, deep - 1);
    else if (c === ';' && !deep) { put(text.slice(from, i)); from = i + 1; }
  }
  put(text.slice(from));
  return m;
}
const styleText = (m) => [...m].map(([k, v]) => `${k}: ${v}`).join('; ');
const classes = (s) => String(s || '').split(/\s+/).filter(Boolean);
/** Attributes that say what a part is and not how it stands. */
const LEAVE = /^(id|src|srcset|sizes|href|name|value|type|for|alt|width|height|nonce|integrity|loading|decoding|fetchpriority|contenteditable|srcdoc|action|formaction|xlink:href|data|from|to|values|by|data-cms.*|data-kiln.*|data-k[xy]|on.*)$/;
/** A size a script worked out from the window it was in holds for any phone. */
const anyPhone = (v) => String(v).replace(/(?<![\d.])390(\.\d+)?px/g, '100vw').replace(/(?<![\d.])844(\.\d+)?px/g, '100dvh');

/** What to change on a part so that attributes `from` become `to` (null: not there): { c: ['+on', '-off'], s: { property: value|null }, a: { name: value|null } }, or null. */
export function opsOf(from, to) {
  const o = {};
  for (const name of Object.keys(to)) {
    if (LEAVE.test(name) || (from[name] ?? null) === (to[name] ?? null)) continue;
    if (name === 'class') {
      const a = classes(from.class), b = classes(to.class), c = [...b.filter(x => !a.includes(x)).map(x => `+${x}`), ...a.filter(x => !b.includes(x)).map(x => `-${x}`)];
      if (c.length) o.c = c;
    } else if (name === 'style') {
      const a = parseStyle(from.style), b = parseStyle(to.style), s = {};
      for (const [p, v] of b) if (a.get(p) !== v) s[p] = anyPhone(v);
      for (const p of a.keys()) if (!b.has(p)) s[p] = null;
      if (Object.keys(s).length) o.s = s;
    } else (o.a ||= {})[name] = to[name] ?? null;
  }
  return Object.keys(o).length ? o : null;
}
const addOps = (a = {}, b = {}) => ({ ...(a.c || b.c ? { c: [...new Set([...(a.c || []), ...(b.c || [])])] } : {}), ...(a.s || b.s ? { s: { ...a.s, ...b.s } } : {}), ...(a.a || b.a ? { a: { ...a.a, ...b.a } } : {}), ...(b.t ?? a.t ? { t: b.t ?? a.t } : {}) });

const OPEN = { display: 'block', visibility: 'visible', opacity: '1', height: 'auto', 'max-height': 'none', position: 'static', transform: 'none', overflow: 'visible', 'clip-path': 'none', 'pointer-events': 'auto' };
const firm = (s) => Object.fromEntries(Object.entries(s).map(([p, v]) => [p, `${v} !important`]));

/**
 * What the copy's page is given, from what the press on the original changed.
 * `have`: number → the attributes the part has in the copy. Answers
 * { sets: Map(number → { state: ops }), marks: Map(number → { attribute: value }), pieces, css }.
 * The states are "menu" and, for the parts of it that open more, "s1", "s2"...
 * `page` (partsOf the copy's page): a part of the menu that stands somewhere
 * else in it than in the old site's open menu goes there while it is open.
 */
export function planMenu(menu, have, { stand = [], page = null } = {}) {
  const plan = { sets: new Map(), marks: new Map(), pieces: [], moves: [], css: menu.css || '', styles: new Map() };
  const set = (k, state, ops) => { if (!ops || k === null) return; const at = plan.sets.get(k) || {}; at[state] = addOps(at[state], ops); plan.sets.set(k, at); };
  const mark = (k, name, value = '') => { if (k !== null && k !== undefined) plan.marks.set(k, { ...plan.marks.get(k), [name]: value }); };
  if (menu.early) plan.pieces.push({ ...menu.early, kind: 'button', state: 'menu', under: menu.under || 0 });
  mark(menu.toggle, 'data-kiln-menu-toggle');
  mark(menu.box, 'data-kiln-menu-box');
  for (const k of menu.closers || []) mark(k, 'data-kiln-menu-close');
  const from = (got, state) => {
    for (const c of got.changes) set(c.k, state, c.full ? opsOf(have.get(c.k) || c.full, { ...Object.fromEntries(Object.keys(have.get(c.k) || {}).map(n => [n, null])), ...c.full }) : opsOf(c.from, c.to));
    for (const k of got.away) mark(k, 'data-kiln-menu-away', state);
    for (const t of got.texts || []) set(t.k, state, { t: t.to });
    for (const p of got.pieces) plan.pieces.push({ ...p, state });
    for (const m of (state === 'menu' ? menu.places : got.moved) || []) {
      const at = page?.get(m.k);
      if (at && m.parent !== null && (at.up !== m.parent || state !== 'menu') && !under(page, m.k).includes(m.parent) && !plan.moves.some(x => x.k === m.k)) plan.moves.push({ ...m, state });
    }
  };
  from(menu, 'menu');
  // a width the script worked out for a phone does not fill a computer's window
  const own = plan.sets.get(menu.box)?.menu?.s;
  if (own?.width === '100vw' && menu.broad > 390 && menu.broad < 1400) own.width = `min(100vw, ${menu.broad}px)`;
  (menu.subs || []).forEach((s, i) => {
    if (stand.includes(i)) { for (const k of s.hiders) set(k, 'menu', { s: firm(OPEN) }); return; }
    if (s.native) return;
    const state = `s${i + 1}`;
    mark(s.t, 'data-kiln-menu-sub', state);
    if (s.back !== null) mark(s.back, 'data-kiln-menu-back', state);
    from(s, state);
    if (s.css) plan.css += `\n${s.css}`;
  });
  for (const { k, how } of menu.over || []) {
    mark(k, 'data-kiln-menu-top', how);
    const at = plan.sets.get(k)?.menu;
    if (at?.a) delete at.a.open;
  }
  // the button says itself whether the menu is open
  for (const at of plan.sets.values()) for (const o of Object.values(at)) if (o.a) delete o.a['aria-expanded'];
  return plan;
}

/** Marks a part the old site's open menu did not show. It is out of the copy's menu for as long as that is open, and otherwise stands as it did. */
const OUT = 'data-kiln-menu-out';
/** The plan with these parts left out of the open menu. */
export function without(plan, ks) {
  const out = { ...plan, sets: new Map([...plan.sets].map(([k, v]) => [k, { ...v }])), marks: new Map(plan.marks) };
  for (const k of ks) {
    // (a part that is drawn with a list inside the menu is not there before that list opens)
    const state = plan.pieces.find(p => p.html.includes(` data-kx="${k}"`))?.state || 'menu', at = out.sets.get(k) || {};
    at[state] = addOps(at[state], { s: { display: 'none !important' } });
    out.sets.set(k, at); out.marks.set(k, { ...out.marks.get(k), [OUT]: '' });
  }
  return out;
}

const tight = (t) => String(t || '').replace(/\s+/g, '').toLowerCase();
const px = (v) => { const m = /^(-?[\d.]+)px$/.exec(v || ''); return m ? Number(m[1]) : null; };
const KEEP_HIDDEN = new Set(['display', 'visibility', 'opacity', 'max-height', 'height', 'transform', 'clip-path', 'content-visibility', 'pointer-events']);
const hides = (p, v) => (p === 'display' && v === 'none') || (p === 'visibility' && v !== 'visible') || (p === 'opacity' && Number(v) < 0.1) || (p === 'pointer-events' && v === 'none') || (p === 'content-visibility' && v === 'hidden');
/** Where the open menu looks different in the copy: Map(number → { property: the original's value }). Sizes only where they are the part's own. */
export function lookDiff(want, got, { box = null } = {}) {
  const out = new Map();
  for (const [k, w] of Object.entries(want)) {
    const g = got[k], d = {};
    if (!g) continue;
    const placed = /fixed|absolute/.test(w.position), drawing = w.fill !== undefined && w.width && px(w.width) !== null && px(w.width) <= 64;
    for (const [p, v] of Object.entries(w)) {
      if (g[p] === v || v === '' || p === 'grid-template-columns') continue;
      const a = px(v), b = px(g[p]);
      if (a !== null && b !== null && Math.abs(a - b) <= 1.5) continue;
      if (/^(top|right|bottom|left)$/.test(p)) continue;                                   // below, together
      if ((p === 'width' || p === 'height') && !(placed || k === box || drawing)) continue;
      if ((p === 'fill' || p === 'stroke') && !drawing) continue;
      if (hides(p, v)) continue;                                                            // what more a press opens is not shut for good
      if (/^margin/.test(p) && a !== null && Math.abs(a) > 60) continue;                    // "auto", worked out
      if (/^border-.*-(color|style)$/.test(p) && w[p.replace(/-(color|style)$/, '-width')] === '0px') continue;
      if (p === 'height' && a !== null && a > 844) { d.height = 'auto'; continue; }
      d[p] = p === 'width' && a !== null && Math.abs(a - 390) <= 3 ? '100vw' : p === 'height' && a !== null && Math.abs(a - 844) <= 3 ? '100dvh' : anyPhone(v);
    }
    if (w.position !== 'static' && ['top', 'left', 'right'].some(p => g[p] !== w[p] && !(px(g[p]) !== null && px(w[p]) !== null && Math.abs(px(g[p]) - px(w[p])) <= 1.5))) {
      if (placed) {
        if (w.right === '0px' && w.left !== '0px') { d.right = '0px'; d.left = 'auto'; } else { d.left = anyPhone(w.left); d.right = 'auto'; }
        d.top = anyPhone(w.top); d.bottom = 'auto';
      } else if (w.position === 'relative') { d.left = w.left; d.top = w.top; }
    }
    if (Object.keys(d).length) out.set(k, d);
  }
  return out;
}

/** The plan with those looks written out: on parts the press drew in their own style, on the page's own parts while the menu is open. */
export function withLooks(plan, diff) {
  const out = { ...plan, sets: new Map([...plan.sets].map(([k, v]) => [k, { ...v }])), styles: new Map(plan.styles) };
  const early = plan.pieces.find(p => p.kind === 'button')?.html || '';
  for (const [k, d] of diff) {
    const s = firm({ ...d, ...(KEEP_HIDDEN.has(Object.keys(d)[0]) ? { transition: 'none' } : {}) });
    if (/^m/.test(k) && !early.includes(`data-kx="${k}"`)) out.styles.set(k, { ...out.styles.get(k), ...s });
    else { const at = out.sets.get(k) || {}; at.menu = addOps(at.menu, { s }); out.sets.set(k, at); }
  }
  return out;
}

/** The plan with the look of each list of the menu when it is open, where the look of the menu itself is written out: that has the list as it is while shut. */
export function withLists(plan, menu) {
  const out = { ...plan, sets: new Map([...plan.sets].map(([k, v]) => [k, { ...v }])) };
  (menu.subs || []).forEach((sub, i) => {
    if (sub.native) return;
    for (const [k, w] of Object.entries(sub.looks || {})) {
      const was = menu.looks[k], d = {}, placed = /fixed|absolute/.test(w.position);
      if (!was) continue;
      for (const [p, v] of Object.entries(w)) if ((was[p] !== v || (placed && p === 'width' && sub.hiders.includes(k))) && v !== '' && p !== 'grid-template-columns') d[p] = p === 'height' && !placed ? 'auto' : p === 'width' && !placed ? null : anyPhone(v);
      delete d[d.width === null ? 'width' : ''];
      if (!Object.keys(d).length) continue;
      const at = out.sets.get(k) || {}, state = `s${i + 1}`;
      at[state] = addOps(at[state], { s: firm(d) });
      out.sets.set(k, at);
    }
  });
  return out;
}

// ─── the page with the menu in it ────────────────────────────────────────────

/** The attributes of each numbered part of a page. */
export function attrsByNumber(stamped) {
  const by = new Map();
  walk(parse(String(stamped)), n => { const k = n.attrs && getAttr(n, STAMP); if (k !== undefined && k !== null) by.set(k, Object.fromEntries(n.attrs.filter(a => a.name !== STAMP).map(a => [a.name, a.value]))); });
  return by;
}

/**
 * The numbered page with the marks of the plan in it. The parts a script drew
 * wait in <template data-kiln-menu-piece> at the end of the page, and
 * assets/kiln-menu.js puts them where they belong while they are wanted.
 * Answers { html, missing } (numbers that are not there).
 */
export function changeMenu(stamped, plan) {
  const doc = parse(String(stamped)), by = new Map(), missing = [];
  let body = null;
  walk(doc, n => {
    if (n.tagName === 'body' && !body) body = n;
    if (!n.attrs) return;
    // marks and parts of an earlier try (render.mjs) make way
    if ((getAttr(n, 'data-kiln-menu-panel') !== undefined || getAttr(n, 'data-kiln-menu-piece') !== undefined) && n.parentNode) { const i = n.parentNode.childNodes.indexOf(n); if (i >= 0) n.parentNode.childNodes.splice(i, 1); return; }
    n.attrs = n.attrs.filter(a => !/^data-kiln-menu(-|$)/.test(a.name));
    const k = getAttr(n, STAMP);
    if (k !== undefined) by.set(k, n);
  });
  // what a script drew waits at the end of the page, in a <template>, so that no part of the page gets another neighbour
  const wait = (html, name, how) => { const t = parseFragment(`<template data-kiln-menu-piece="${name}">${serialize(still(html))}</template>`).childNodes[0]; for (const [a, v] of Object.entries(how)) putAttr(t, a, v); t.parentNode = body; body.childNodes.push(t); return t; };
  const more = (n, name, v) => putAttr(n, name, [getAttr(n, name), v].filter(Boolean).join(' '));
  let count = 0;
  for (const p of body ? plan.pieces : []) {
    const parent = p.parent === 'body' ? body : by.get(p.parent), after = p.after !== null ? by.get(p.after) : null;
    if (!parent) { missing.push(p.parent); continue; }
    const name = `p${++count}`, t = wait(p.html, name, { 'data-kiln-menu-for': p.kind === 'button' ? 'button' : p.state, ...(p.kind === 'button' && p.under ? { 'data-kiln-menu-most': String(p.under) } : {}) }), root = t.content.childNodes.find(n => n.tagName);
    if (!root) { t.parentNode.childNodes.pop(); continue; }
    if (p.kind !== 'button') putAttr(root, p.state === 'menu' ? 'data-kiln-menu-panel' : 'data-kiln-menu-part', p.state === 'menu' ? p.kind || '' : p.state);
    walk(t.content, n => { const k = n.attrs && getAttr(n, STAMP); if (k !== undefined && k !== null && !by.has(k)) by.set(k, n); });
    more(parent, 'data-kiln-menu-spot', name);
    if (after) more(after, 'data-kiln-menu-next', name);
  }
  // a part of the page that goes to another place while the menu is open: it stands where it did, and only the place is marked
  for (const m of plan.moves || []) {
    const el = by.get(m.k), parent = by.get(m.parent), after = m.after !== null ? by.get(m.after) : null;
    if (!el || !parent) { missing.push(el ? m.parent : m.k); continue; }
    const name = `p${++count}`;
    putAttr(el, 'data-kiln-menu-move', name); putAttr(el, 'data-kiln-menu-for', m.state);
    more(parent, 'data-kiln-menu-spot', name);
    if (after) more(after, 'data-kiln-menu-next', name);
  }
  if (plan.css && body) wait(`<style data-kiln-menu-css>${plan.css.replace(/<\/style/gi, '')}</style>`, `p${++count}`, { 'data-kiln-menu-for': 'menu' });
  const on = (k, fn) => { const n = by.get(k); if (n) fn(n); else missing.push(k); };
  for (const [k, m] of plan.marks) on(k, n => { for (const [name, v] of Object.entries(m)) putAttr(n, name, v); });
  for (const [k, s] of plan.styles) on(k, n => { const st = parseStyle(getAttr(n, 'style')); for (const [p, v] of Object.entries(s)) st.set(p, v); putAttr(n, 'style', styleText(st)); });
  for (const [k, s] of plan.sets) on(k, n => putAttr(n, 'data-kiln-menu-set', JSON.stringify(s)));
  return { html: serialize(doc), missing };
}

/** The finished page without the marks and parts of an earlier menu (render.mjs). Nothing else of the text changes. */
export function unmarked(html) {
  if (!/data-kiln-menu/.test(html)) return html;
  const cuts = [];
  const go = (n) => {
    const at = n.sourceCodeLocation, tag = at?.startTag || at;
    if (n.attrs && at && n.tagName !== 'style') {
      if (getAttr(n, 'data-kiln-menu-panel') !== undefined || getAttr(n, 'data-kiln-menu-piece') !== undefined) { cuts.push([at.startOffset, at.endOffset]); return; }
      for (const a of n.attrs) if (/^data-kiln-menu(-|$)/.test(a.name) && tag.attrs?.[a.name]) { let from = tag.attrs[a.name].startOffset; while (/\s/.test(html[from - 1])) from--; cuts.push([from, tag.attrs[a.name].endOffset]); }
    }
    for (const c of n.childNodes || []) go(c);
    if (n.content) go(n.content);
  };
  go(parse(html, { sourceCodeLocationInfo: true }));
  return cuts.sort((a, b) => b[0] - a[0]).reduce((t, [a, b]) => t.slice(0, a) + t.slice(b), html);
}

/**
 * The menu put into the finished page. page: the page's file as it is without
 * the menu; marked: the same page numbered and with the marks in it, cleaned
 * the same way. The marks are written into the text of `page` beside what is
 * there, and the waiting parts before </body>, so everything else stays as it
 * was, letter for letter. null when the two are not the same page.
 */
export function graft(page, marked) {
  const text = unmarked(page), puts = [], pieces = [];
  const list = (doc) => { const out = []; const go = (n) => { if (n.tagName === 'template' && getAttr(n, 'data-kiln-menu-piece') !== undefined) { pieces.push(n); return; } if (n.tagName) out.push(n); for (const c of n.childNodes || []) go(c); if (n.content) go(n.content); }; go(doc); return out; };
  const a = list(parse(text, { sourceCodeLocationInfo: true })), b = list(parse(String(marked)));
  if (a.length !== b.length || a.some((n, i) => n.tagName !== b[i].tagName)) return null;
  for (const [i, n] of b.entries()) {
    const mine = n.attrs.filter(x => /^data-kiln-menu-/.test(x.name));
    if (!mine.length) continue;
    const at = a[i].sourceCodeLocation?.startTag || a[i].sourceCodeLocation;
    if (!at) return null;
    puts.push([at.endOffset - (text[at.endOffset - 2] === '/' ? 2 : 1), mine.map(x => ` ${x.name}="${x.value.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/"/g, '&quot;')}"`).join('')]);
  }
  const end = a.find(n => n.tagName === 'body')?.sourceCodeLocation?.endTag?.startOffset;
  if (pieces.length) { if (end === undefined) return null; puts.push([end, pieces.map(n => serializeOuter(n).replace(/ data-kxm?="[\w-]*"/g, '')).join('')]); }
  return puts.sort((x, y) => y[0] - x[0]).reduce((t, [i, s]) => t.slice(0, i) + s + t.slice(i), text);
}

/**
 * What is not the same on one look at a page as on another: what came, what
 * went, what moved and what is covered now. Lists of window.__kilnEyes.places.
 * What moves by itself (`m`) stands elsewhere at every look, and that says
 * nothing about the page.
 */
export function differs(a, b) {
  const by = (l) => new Map(l.map((x, i) => [x.k !== null ? `${x.k}|${x.kind}|${x.i}|${x.t}` : `${x.t}|${i}`, x])), x = by(a), y = by(b), out = [];
  for (const [k, p] of x) { const q = y.get(k); if (q ? !p.m && !q.m && (p.b.some((v, i) => Math.abs(v - q.b[i]) > 3) || (p.o && !q.o)) : !p.m) out.push(p.t || k); }
  for (const [k, q] of y) if (!x.has(k) && !q.m) out.push(q.t || k);
  return out;
}

// ─── pages nobody opened ─────────────────────────────────────────────────────

const named = (n) => `${n.tagName}.${classes(getAttr(n, 'class')).filter(c => !/active|current|page-|post-/.test(c)).sort().join('.')}`;
/** Each numbered part of a page by its way from <body>: the tag and classes at each step, and which of those alike it is. */
function ways(stamped) {
  const by = new Map(), back = new Map(), nodes = new Map();
  const go = (n, way) => {
    const count = new Map();
    for (const c of n.childNodes || []) {
      if (!c.tagName) continue;
      const id = getAttr(c, 'id'), s = named(c), i = count.get(s) || 0;
      count.set(s, i + 1);
      const at = c.tagName === 'body' ? 'body' : id && !/\d{3,}/.test(id) ? `#${id}` : `${way}>${s}:${i}`, k = getAttr(c, STAMP);
      if (k !== undefined) { if (!back.has(at)) back.set(at, k); by.set(k, at); nodes.set(k, c); }
      go(c, at);
    }
  };
  const doc = parse(String(stamped));
  walk(doc, n => { if (n.tagName === 'html') { by.set(getAttr(n, STAMP), 'html'); back.set('html', getAttr(n, STAMP)); go(n, ''); } });
  return { by, back, nodes };
}

/**
 * The menu of a page where it was tried, for a page nobody opened. tried:
 * { plan, toggle, box, html, url, links: numbers of the links that were in
 * sight }. The menu's parts have to be the same there: the same button, the
 * same links with the same words at the same addresses, in the same order. A
 * part of the menu that is not is left out of it (`out`: its words). null when
 * the menu is another one, and nobody knows what it shows.
 */
export function carryMenu(tried, html, url) {
  const a = ways(tried.html), b = ways(html), { plan, box, toggle } = tried, pairs = new Map(), odd = [], gone = [], deeps = new Map();
  const words = (n) => n.childNodes.filter(c => c.nodeName === '#text').map(c => c.value.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' '), kids = (n) => n.childNodes.filter(c => c.tagName && !/^(script|style|noscript|template|link|meta)$/.test(c.tagName));
  const own = (n, at) => { const v = (x) => getAttr(n, x), href = v('href'); return JSON.stringify([named(n), words(n), href === undefined ? null : full(href, at), v('src') ? full(v('src'), at) : '', v('placeholder') || '', v('alt') || '', v('hidden') !== undefined || /(^|;)\s*(display\s*:\s*none|visibility\s*:\s*(hidden|collapse)|opacity\s*:\s*0(\.0+)?\s*(!|;|$))/i.test(v('style') || '')]); };
  const deep = (n, at) => { if (!deeps.has(n)) deeps.set(n, n.tagName === 'svg' ? serializeOuter(n).replace(/ data-kx="[^"]*"/g, '') : `${own(n, at)}[${kids(n).map(c => deep(c, at)).join()}]`); return deeps.get(n); };
  const pair = (x, y) => { const k = getAttr(x, STAMP), t = getAttr(y, STAMP); if (k !== undefined && t !== undefined) pairs.set(k, t); };
  const whole = (x, y) => { pair(x, y); if (x.tagName !== 'svg') { const p = kids(x), q = kids(y); p.forEach((c, i) => whole(c, q[i])); } };
  const align = (x, y) => {
    if (own(x, tried.url) !== own(y, url)) return false;
    pair(x, y);
    // the longest run of children that are the same on both, and what lies between them
    const p = kids(x), q = kids(y), is = (i, j) => deep(p[i], tried.url) === deep(q[j], url), run = Array.from({ length: p.length + 1 }, () => new Array(q.length + 1).fill(0));
    for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--) run[i][j] = is(i, j) ? run[i + 1][j + 1] + 1 : Math.max(run[i + 1][j], run[i][j + 1]);
    const between = (l, r) => { for (const c of l) { const i = r.findIndex(d => align(c, d)); if (i < 0) gone.push(c); else odd.push(...r.splice(0, i + 1).slice(0, -1)); } odd.push(...r); };
    let l = [], r = [];
    for (let i = 0, j = 0; i < p.length || j < q.length;) {
      if (i < p.length && j < q.length && is(i, j)) { between(l, r); l = []; r = []; whole(p[i++], q[j++]); } else if (j >= q.length || (i < p.length && run[i + 1][j] >= run[i][j + 1])) l.push(p[i++]); else r.push(q[j++]);
    }
    between(l, r);
    return true;
  };
  const mate = (k) => b.nodes.get(b.back.get(a.by.get(k))), same = (k) => { const x = a.nodes.get(k), y = mate(k); return !!x && !!y && deep(x, tried.url) === deep(y, url); };
  if (!/^m/.test(toggle) && !same(toggle)) return null;
  // (a part that goes into the menu as it opens is as much of the menu as what stands in it)
  const there = partsOf(tried.html), roots = [...(/^m/.test(box) ? [] : [box])];
  for (const { k } of plan?.moves || []) if (!roots.some(r => under(there, r).includes(k))) roots.push(k);
  for (const k of roots) { const x = a.nodes.get(k), y = mate(k); if (!x || !y || !align(x, y)) return null; }
  // a menu the old script drew was made from what is on the page: those links have to be there too
  const said = (doc, at) => { const out = new Set(); for (const n of doc.nodes.values()) if (n.tagName === 'a' && getAttr(n, 'href') !== undefined) out.add(`${words(n)}|${full(getAttr(n, 'href'), at)}`); return out; };
  if (plan?.pieces.some(p => p.kind !== 'button' && /<a\s/.test(p.html))) {
    const first = said(a, tried.url), here = said(b, url);
    for (const p of plan.pieces) { let no = false; walk(parseFragment(p.html), n => { if (n.tagName !== 'a') return; const l = `${words(n)}|${full(getAttr(n, 'href'), tried.url)}`; if (first.has(l) && !here.has(l)) no = true; }); if (no) return null; }
  }
  const links = (l) => { const out = []; for (const n of l) walk(n, c => { if (c.tagName === 'a' && getAttr(c, 'href') !== undefined) out.push(getAttr(c, STAMP)); }); return out; };
  if (links(gone).filter(k => tried.links.includes(k)).length * 5 > tried.links.length || links(odd).length * 2 > Math.max(tried.links.length, 2)) return null;
  const inside = new Set(roots.flatMap(k => under(there, k))), to = (k) => (k === null || k === 'body' || /^m/.test(k) ? k : inside.has(k) ? pairs.get(k) : b.back.get(a.by.get(k)));
  const out = odd.map(n => getAttr(n, STAMP)), page = partsOf(html);
  if (out.includes(undefined)) return null;
  if (!plan) return odd.length ? null : { plan: null, out: [] };
  let lost = 0;
  const map = (m) => { const l = new Map(); for (const [k, v] of m) { const t = to(k); if (t === undefined) { if (!inside.has(k)) lost++; } else l.set(t, v); } return l; };
  const marks = map(plan.marks), sets = map(plan.sets), pieces = [];
  if (lost > Math.max(2, (plan.marks.size + plan.sets.size) * 0.15)) return null;
  for (const p of plan.pieces) { const parent = to(p.parent), after = to(p.after); if (parent === undefined) return null; pieces.push({ ...p, parent, after: after ?? null }); }
  const moves = [];
  for (const m of plan.moves || []) { const k = to(m.k), parent = to(m.parent), after = to(m.after); if (k === undefined || parent === undefined) return null; moves.push({ ...m, k, parent, after: after ?? null }); }
  return { plan: without({ ...plan, marks, sets, pieces, moves }, out), out: out.map(k => saidBy(page, k)).filter(Boolean) };
}

// ─── in the browser ──────────────────────────────────────────────────────────

/**
 * Press the original's menu button at the width of a phone. The page is open
 * at the width of a computer, and is not used for anything afterwards.
 * Answers { state: 'opened', ... } (told and inner above), or 'shut' (there is
 * a button, and nothing that looks like a menu came), or 'none' (no button);
 * with `wide`, the menu a computer shows, `asIs`: a phone shows that one too,
 * and `seen`: all that was in sight while the menu was open (seen.mjs);
 * `seenWide`: the same at the width of a computer, where that shows the button too.
 */
export async function trialMenu(page, { stamped, wideSeen }) {
  const run = (fn, ...a) => page.evaluate(([f, x]) => window.__kilnMenu[f](...x), [fn, a]);
  const pair = () => page.evaluate((h) => { window.__kilnSeen.pair(h); }, stamped);
  const top = () => page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await inkWatch(page);
  await page.evaluate(seenInPage);
  await top();
  await page.waitForTimeout(120);
  const wide = await run('wideMenu').catch(() => null);
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(350);
  await pair();
  await top();
  let asIs = false, button = null;
  if (wide) { const m = await run('measure', wide.links.map(l => l.id)); asIs = Object.values(m.parts).filter(p => p.hit).length * 2 >= wide.links.length; }
  const known = (wide?.links || []).map(l => l.text.toLowerCase());
  for (let n = 0; n < 4; n++) {
    const at = await run('ready', n, wideSeen);
    if (!at) { if (n === 0) break; continue; }
    button ||= at;
    let got = 0;
    if (at.free) { await page.mouse.click(at.x, at.y); got = await run('opened', known); }
    if (!got) { await run('go'); got = await run('opened', known); }
    if (!got) { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(80); continue; }
    await pair();
    const told = await run('told');
    if (told.box === null || told.toggle === null || told.links.length < 1) { await page.keyboard.press('Escape').catch(() => {}); continue; }
    await page.evaluate(() => window.__kilnEyes.clear());
    await run('unveil');
    await run('saw');
    const more = await run('inner').catch(() => ({ subs: [] })), size = {}, sight = () => page.evaluate(() => window.__kilnEyes.told());
    // (a list may open under a finger or by the Tab key alone)
    for (let i = 0, end = Date.now() + 10000, n = await run('waits').catch(() => 0); i < n && Date.now() < end; i++) {
      const p = await run('point', i).catch(() => null);
      let more = false;
      if (!p) continue;
      await page.mouse.move(p.x, p.y); await page.waitForTimeout(90);
      if (await run('came')) { more = true; await run('saw'); }
      await run('holdOn', i).catch(() => {}); await page.waitForTimeout(50);
      if (await run('came')) { more = true; await run('saw'); }
      if (more) n = await run('waits', i).catch(() => n);
    }
    await page.mouse.move(0, 0); await run('holdOn', -1).catch(() => {});
    const seen = await sight(), missed = await run('missed').catch(() => []), late = await run('late').catch(() => []);
    // a button a computer shows too: what the menu shows there, and how broad it is
    const open = () => run('go').catch(() => {}), there = async (width, height = PHONE.height) => { await page.setViewportSize({ width, height }); await page.waitForTimeout(160); return run('there', at.sig).catch(() => false); };
    await open(); await page.waitForTimeout(150);
    // (what the menu has on a tablet is no stranger there)
    for (const w of [800, 767]) {
      if (!await there(w, 900)) continue;
      await open(); await page.waitForTimeout(350);
      if (await run('breadth').catch(() => 0)) { await run('saw'); size.seenMid = await sight(); await open(); await page.waitForTimeout(150); }
      break;
    }
    if (await there(1440, 900)) {
      await open(); await page.waitForTimeout(450);
      size.broad = await run('breadth').catch(() => 0);
      if (size.broad) { await run('saw'); size.seenWide = await sight(); }
    } else if (told.early) {
      // a button a script draws: the widest window that has it
      let low = PHONE.width, high = 1440;
      while (high - low > 2) { const w = Math.round((low + high) / 2); if (await there(w)) low = w; else high = w; }
      size.under = low;
    }
    return { state: 'opened', label: at.label, ...told, ...more, missed, late, ...size, wide, asIs, seen };
  }
  return { state: button ? 'shut' : 'none', button, label: button?.label || '', wide, asIs };
}

/** The numbers of all that is left out of the open menu of a page, with all that is in it. */
function attrsUnder(html) {
  const page = partsOf(html), out = new Set();
  for (const [k, p] of page) for (let a = k; a !== null && a !== undefined; a = page.get(a)?.up) if (page.get(a)?.n.attrs?.some(x => x.name === OUT)) { out.add(k); break; }
  return out;
}

/** How near a try comes: every link of the original's menu there, where it was, looking as it did, none of it left when it is shut. Bigger is better, 100 is all. */
export function scoreOf(want, r) {
  if (!r || !r.toggle) return 0;
  const hits = want.links.filter(l => l.hit), of = hits.length ? hits : want.links;
  const seen = of.filter(l => r.parts[l.id]?.hit || (!l.hit && r.parts[l.id]?.shown));
  const share = of.length ? seen.length / of.length : 0;
  const off = seen.length ? seen.reduce((n, l) => n + Math.min(200, Math.abs(l.box[0] - r.parts[l.id].box[0]) + Math.abs(l.box[1] - r.parts[l.id].box[1])), 0) / seen.length : 200;
  return Math.max(0, Math.round(share * 100 - Math.min(30, off / 4) - Math.min(15, (r.diff || 0) / 4) - (r.early ? 60 : 0) - (r.stays ? 30 : 0)));
}

/**
 * Give one page of the copy its phone menu and see it work. menu: trialMenu's
 * answer; html: the numbered page as it will be; url: the old page's address;
 * make(html) → the finished page; bench: openChecker's. Answers { state, plan,
 * label, score, tried } where state is 'works', 'own' (it works without a
 * script), 'none' (there is no menu) or 'shut': there is one, and the copy is
 * left as it would be without this (`why`: "press", the old menu did not open;
 * "other", the copy's did not come out like it; "more", the copy's would show
 * something the old one did not). `out`: the words that are left out of the
 * open menu; `shows`: those that a menu which needs no script shows all the same.
 */
export async function fitMenu({ menu, html, url, make, bench, already = false }) {
  if (!menu) return { state: 'unknown', plan: null };
  const tried = [], answer = (o) => ({ plan: null, tried, label: menu.label, button: !!(menu.toggle || menu.button), others: menu.others || [], late: menu.late || [], missed: menu.missed || [], ...o });
  if (menu.state !== 'opened') return answer({ state: menu.button ? 'shut' : 'none', why: 'press', lost: !menu.asIs && (menu.wide?.links.length || 0) > 1 });
  const have = new Map([...attrsByNumber(html), ...(menu.early ? attrsByNumber(menu.early.html) : [])]);
  const want = { toggle: menu.toggle, box: menu.box, links: menu.links, ids: menu.ids, looks: menu.looks, subs: (menu.subs || []).map(s => ({ t: s.t, within: s.within ?? null, links: s.links.map(l => l.id), back: s.back })) };
  const w = menu.seenWide, both = w ? together(menu.seen, w) : menu.seen, ever = together(menu.seen, menu.seenMid, w);
  const built = (plan) => (plan ? changeMenu(html, plan).html : html), copy = partsOf(html), planned = (o) => planMenu(menu, have, { ...o, page: copy });
  const attempt = async (name, plan) => {
    const r = await bench.run(await make(built(plan)), { ...want, wire: !!plan || already }), diff = lookDiff(want.looks, r.looks || {}, { box: want.box });
    r.diff = [...diff.values()].reduce((n, d) => n + Object.keys(d).length, 0);
    const t = { plan, r, diff, score: scoreOf(want, r) };
    tried.push(`${name} ${t.score}`);
    return t;
  };
  /** What the menu shows in the copy and did not on the old site, at both widths. The picture is asked only where the layout leaves a doubt. */
  const extra = async (h, page, wire) => {
    const made = await make(h);
    for (const ask of [false, true]) {
      const looks = await bench.shows(made, { toggle: want.toggle, box: want.box, subs: want.subs, wire, ask }), odd = looks.map(l => strangers({ ...l, seen: l.wide ? both : menu.seen, page, url }));
      if (ask || !odd.flat().some(x => x.doubt)) return { odd: odd.flat(), open: looks.flatMap(l => l.open), shut: looks.flatMap(l => l.shut), places: looks.places };
    }
  };
  const own = /^m/.test(menu.toggle) ? null : await attempt('as it is', null);
  if (own && own.score >= 85) {
    const page = partsOf(html), { odd } = await extra(html, page, already);
    if (!odd.length || !already) return answer({ state: already ? 'works' : 'own', score: own.score, shows: [...new Set(odd.map(x => x.t || saidBy(page, x.k)))].filter(Boolean) });
  }
  let best = await attempt('the press', planned());
  // (looks that hang on each other: what is left after the first is set once more)
  for (let i = 0; i < 2 && best.score < 97 && best.diff.size; i++) { const b = await attempt('its look', withLooks(best.plan, best.diff)); if (b.score > best.score) best = b; else break; }
  // (or the theme writes on the page that this is a phone, and the menu's look goes by that: said for as long as it is open)
  if (best.score < 90) {
    const plan = planned();
    for (const [k, v] of Object.entries(menu.stands || {})) {
      const ops = have.has(k) && !menu.changes.some(c => c.k === k && c.full) ? opsOf({ class: have.get(k).class ?? null }, { class: v }) : null, at = plan.sets.get(k) || {};
      if (ops) plan.sets.set(k, { ...at, menu: addOps(at.menu, ops) });
    }
    let b = await attempt('as on a phone', plan);
    if (b.score < 97 && b.diff.size) { const c = await attempt('its look', withLooks(b.plan, b.diff)); if (c.score > b.score) b = c; }
    if (b.score > best.score + 4) best = b;
  }
  if (best.score < 60) return answer({ state: 'shut', why: 'other' });
  if (want.subs.length && (best.plan.styles.size || [...best.plan.sets.values()].some(v => Object.values(v.menu?.s || {}).some(x => /!important/.test(x))))) {
    const b = await attempt('its lists', withLists(best.plan, menu)), opens = (x) => (x.r.subs || []).filter(Boolean).length;
    if (b.score >= best.score - 3 && opens(b) >= opens(best)) best = b;
  }
  const stand = want.subs.map((s, i) => i).filter(i => best.r.subs?.[i] === false);
  if (stand.length) { const b = await attempt('standing open', withLooks({ ...planned({ stand }), styles: new Map(best.plan.styles) }, best.score < 97 ? new Map([...best.diff]) : new Map())); if (b.score >= best.score - 15) best = b; }
  if (best.r.unreached?.length) {
    const from = Math.max(0, menu.rect[1]), d = { 'overflow-y': 'auto', 'max-height': from > 4 ? `calc(100dvh - ${from}px)` : '100dvh', 'overscroll-behavior': 'contain' };
    const b = await attempt('scrolling', withLooks(best.plan, new Map([[menu.box, d]])));
    if (b.score >= best.score - 5 && b.r.unreached.length < best.r.unreached.length) best = b;
  }
  // nothing in it the old site's open menu did not show
  const out = new Set();
  let plan = best.plan, places = null, absent = [], sight = '';
  // (what never had a place in the old menu goes first: in the copy it may wait for a finger, the Tab key or a wider window)
  {
    const page = partsOf(built(plan)), never = (kept) => neverStood({ seen: ever, page, url, roots: [menu.box, ...(plan.moves || []).map(m => m.k)], stop: [menu.toggle], kept });
    let lost = never([]);
    // (what the copy keeps from sight as the old site did is no matter: words for a screen reader)
    const veil = new Set(ever.veiled || []), dim = [...new Set(lost.flatMap(k => under(page, k)))].filter(k => veil.has(k));
    if (dim.length) lost = never(await bench.hidden(await make(built(plan)), want.toggle, dim));
    const said = toldOf(page, lost, ever);
    for (const t of said) out.add(t);
    if (lost.length) { plan = without(plan, lost); tried.push(`never in the old menu: ${said.join(' / ').slice(0, 90)}`); }
  }
  for (let i = 0; ; i++) {
    const page = partsOf(built(plan)), now = await extra(built(plan), page, true);
    if (!now.odd.length) {
      places = now.places; sight = tight(now.open.map(x => x.t).join('|'));
      // (a link the script put into the menu, and that is not in the copy's)
      const parts = [menu.box, ...(plan.moves || []).map(m => m.k)].filter(k => page.has(k)), inIt = new Set(parts.flatMap(k => under(page, k))), there = tight([...parts.map(k => saidBy(page, k)), ...now.open.map(x => x.t)].join('|'));
      absent = [...new Set(menu.seen.list.filter(v => v.h && !v.kind && inIt.has(v.at) && /[\p{L}\p{N}]{2}/u.test(v.t) && !there.includes(tight(v.t))).map(v => v.t))];
      break;
    }
    const ks = i < 4 ? leftOut({ ...now, seen: both, page, stop: [menu.box, menu.toggle], roots: (plan.moves || []).map(m => m.k) }) : null, said = now.odd.map(x => x.t || saidBy(page, x.k)).filter(Boolean);
    if (!ks) { tried.push(`not used: it would show ${said.slice(0, 3).join(' / ').slice(0, 80)}`); return answer({ state: 'shut', why: 'more', shows: said }); }
    for (const k of ks) out.add(saidBy(page, k));
    plan = without(plan, ks);
    tried.push(`left out: ${ks.map(k => saidBy(page, k)).join(' / ').slice(0, 90)}`);
  }
  if (out.size) {
    // (a link that went with it is not missed; a menu that loses half its links is another menu)
    const b = await attempt('without that', plan), under = attrsUnder(built(plan)), rest = want.links.filter(l => !under.has(l.id));
    if (rest.length * 2 < want.links.length || scoreOf({ ...want, links: rest }, b.r) < best.score - 20) return answer({ state: 'shut', why: 'more', shows: [...out] });
    best = { ...best, r: b.r, plan };
  }
  // and the page with its menu shut as it was (one that is not the same twice is asked once more)
  const bare = async () => bench.shows(await make(html), { wire: already }), early = !!menu.early;
  let off = [];
  for (let i = 0; i < 2; i++) { const was = (await bare()).places; off = [...differs(was.wide, places.wide), ...(early ? [] : differs(was.narrow, places.narrow))]; if (!off.length) break; }
  if (off.length) { tried.push(`not used: the page itself changed (${off.slice(0, 3).join(' / ').slice(0, 80)})`); return answer({ state: 'shut', why: 'other' }); }
  const left = attrsUnder(built(plan)), wide = (menu.wide?.links || []).map(l => l.id), subs = [...plan.marks.values()].map(v => v['data-kiln-menu-sub']).filter(Boolean);
  return answer({ state: 'works', plan, absent, score: best.score, unreached: best.r.unreached?.length || 0, out: [...out].filter(t => t && !(menu.late || []).some(l => t.startsWith(l))),
    closed: (menu.subs || []).filter((s, i) => best.r.subs?.[i] === false && (s.native || subs.includes(`s${i + 1}`) || s.links.some(l => left.has(l.id) && !sight.includes(tight(l.text))))).map(s => s.name).concat(menu.tabs || []).filter(Boolean), apart: wide.length > 1 && !menu.links.some(l => wide.includes(l.id)) });
}

// ─── what the report says ────────────────────────────────────────────────────

const whereList = (hrefs) => { const u = [...new Set(hrefs)].map(h => (h === '/' ? 'the home page' : h)); return u.length > 4 ? `${u.slice(0, 4).join(', ')} and ${u.length - 4} more` : u.join(', '); };
/**
 * The report's lines about the phone menu. menus: [{ href, menu }] with fitMenu's
 * answer for each page. Nothing is said of a page without a menu. total: how
 * many pages the copy has. Written for the owner of the site: a sentence with
 * a command in it, or that speaks of the tool, does not reach them
 * (worker/bring.js, withoutCommands).
 */
export function menuLines(menus, total = menus.length) {
  const of = (...s) => menus.filter(m => m.menu && s.includes(m.menu.state)), L = [], clean = (s) => s.replace(/[\s`*_<>[\]|]+/g, ' ').trim();
  const works = of('works', 'own').filter(m => !m.menu.carried), alike = of('works', 'own').filter(m => m.menu.carried), shut = of('shut', 'unknown').filter(m => m.menu.button), untried = of('untried'), label = (l) => clean(l.map(m => m.menu.label).find(Boolean) || 'Menu').slice(0, 40);
  const all = works.length === total ? (total === 1 ? '' : ' on every page') : ` on ${whereList(works.map(m => m.href))}`, one = (l, a, b) => (l.length === 1 ? a : b);
  const names = (l) => (l.length > 6 ? `${l.slice(0, 6).join(', ')} and ${l.length - 6} more` : l.join(', ')), say = (key, list = works) => [...new Set(list.flatMap(m => m.menu[key] || []).map(clean).filter(t => /[\p{L}\p{N}]{2}/u.test(t)).map(t => (t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t)))].map(t => `"${t}"`);
  if (works.length) L.push(`- Phone menu: works${all}. The button "${label(works)}" opens it${works.some(m => m.menu.state === 'works') ? ' through assets/kiln-menu.js, a small script in the copy' : ' as it did on the old site'}.`);
  if (alike.length) L.push(`- Phone menu: ${whereList(alike.map(m => m.href))} ${one(alike, 'has', 'have')} the same menu as a page we opened, and it was put in there too. We did not open ${one(alike, 'that page', 'those pages')}, so look at ${one(alike, 'it', 'one of them')} on a phone.`);
  // a menu that was not used: the copy is as it would be without all this
  const more = shut.filter(m => m.menu.why === 'more'), other = shut.filter(m => m.menu.why !== 'more');
  if (more.length) L.push(`- Phone menu: look at ${whereList(more.map(m => m.href))} on a phone. We could not copy the old site's menu there without showing ${names(say('shows', more)) || 'something'}, which we did not see in the old menu, so ${more.some(m => m.menu.theme) ? 'the button there opens the links in the way its theme is known to, and may show it' : 'the menu button there may not open the menu'}.`);
  const plainly = other.filter(m => m.menu.theme), rest = other.filter(m => !m.menu.theme);
  if (plainly.length) L.push(`- Phone menu: look at ${whereList(plainly.map(m => m.href))} on a phone. We could not copy the old site's own menu there. The button "${label(plainly)}" opens the links in the way its theme is known to, and we did not see it work.`);
  if (rest.length) L.push(`- Phone menu: look at ${whereList(rest.map(m => m.href))} on a phone. We could not copy the old site's own menu there, so the menu button there may not open the menu.`);
  if (untried.length) L.push(`- Phone menu: not tried on ${whereList(untried.map(m => m.href))}, where the menu is not the same as on the pages we opened, and it may not open there. Look at ${one(untried, 'that page', 'those pages')} on a phone.`);
  const lost = of('none').filter(m => m.menu.lost);
  if (lost.length) L.push(`- Phone menu: the old site shows no menu button on a phone on ${whereList(lost.map(m => m.href))}, though a computer shows a menu there. Look at ${one(lost, 'it', 'them')} on a phone.`);
  // what is not as a visitor of the old site had it, once each
  const out = [...new Set(say('out', [...works, ...alike]))], absent = say('absent'), shows = say('shows'), closed = say('closed'), late = say('late'), missed = say('missed').filter(x => !out.includes(x)), others = say('others');
  if (out.length) L.push(`- Phone menu: ${names(out)} ${one(out, 'is', 'are')} in the page, and we did not see ${one(out, 'it', 'them')} when we opened the old site's menu, so the phone menu of the copy leaves ${one(out, 'it', 'them')} out.${[...works, ...alike].some(m => m.menu.out?.length && !m.menu.apart) ? ` Look at the menu on a computer too: ${one(out, 'it', 'they')} may show there.` : ''}`);
  if (absent.length) L.push(`- Phone menu: ${names(absent)} ${one(absent, 'was', 'were')} in the old site's menu, written there by a script, and ${one(absent, 'is', 'are')} not in the copy's. Add ${one(absent, 'it', 'them')} in Site menu if you want ${one(absent, 'it', 'them')} back.`);
  if (shows.length) L.push(`- Phone menu: it shows ${names(shows)}, which we did not see when we opened the old site's menu. Take ${one(shows, 'it', 'them')} out of the menu if ${one(shows, 'it is', 'they are')} not for visitors.`);
  if (closed.length) L.push(`- Phone menu: the list under ${names(closed)} does not open in the copy.`);
  if (late.length) L.push(`- Phone menu: there was no time to open every list in the old menu, so ${names(late)} ${one(late, 'does', 'do')} not show in it.`);
  if (missed.length) L.push(`- Phone menu: we did not find what opens ${names(missed)} in the old site's menu, so ${one(missed, 'it', 'they')} may not show in the phone menu of the copy.`);
  if (others.length) L.push(`- Phone menu: the old site has ${one(others, 'another button that looks like one for a menu', 'more buttons that look like ones for a menu')}, ${names(others)}. ${one(others, 'That one was', 'Those were')} not made to work in the copy.`);
  if (works.some(m => m.menu.apart)) L.push('- Phone menu: it has its own list of links, apart from the menu a computer shows, as on the old site. After a change in Site menu, look at the page on a phone: the change may not show there.');
  return L;
}
