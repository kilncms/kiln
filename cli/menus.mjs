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
 *   4. with a plain menu, made from the links of the menu a computer shows
 *
 * The first one that shows the menu's links where they were is kept. Nothing
 * here goes by the names of themes. What is learned on one page is used for
 * the pages there was no time to open (carryMenu).
 *
 * Everything but trialMenu and fitMenu is pure, or runs inside the page.
 */
import { parse, parseFragment, serialize } from 'parse5';

const STAMP = 'data-kx';
const PHONE = { width: 390, height: 844 };
const getAttr = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const putAttr = (n, name, value) => { const a = n.attrs.find(x => x.name === name); if (a) a.value = value; else n.attrs.push({ name, value }); };
const dropAttr = (n, name) => { n.attrs = n.attrs.filter(a => a.name !== name); };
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
      if (real(el) || !shown(el) || el.matches('input:not([type=checkbox]), select, textarea') || el.closest('form')) continue;
      if (el.closest('[id^="kiln-"], [class^="kiln-"]')) continue;     // our own editor, on a site that has it
      if (el.querySelectorAll('a[href]').length > 1 || el.querySelector('input:not([type=checkbox]), select, h1, h2, p')) continue;
      const text = squash(el.innerText), said = [el.getAttribute('aria-label'), el.getAttribute('title'), text.length < 25 ? text : ''].join(' ');
      const names = [el.id, el.getAttribute('class'), el.getAttribute('aria-controls'), el.getAttribute('data-framer-name'), el.getAttribute('data-testid'), el.getAttribute('data-target'), el.getAttribute('data-bs-target'), el.getAttribute('for'), ...[...el.querySelectorAll('*')].slice(0, 8).map(c => (typeof c.className === 'string' ? c.className : c.getAttribute('class') || ''))].join(' ');
      let s = 0;
      if (MENU.test(said)) s += 5; else if (MENU.test(names)) s += 4;
      if (/^menu$/i.test(text)) s += 2;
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
    for (const el of document.querySelectorAll('*')) { if (GONE.has(el.tagName)) continue; const r = el.getBoundingClientRect(); was.set(el, { a: attrsOf(el), vis: shown(el), top: r.top, area: r.width * r.height, out: r.left >= innerWidth - 1 || r.right <= 1 || r.bottom <= 0 }); }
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
    let last = '', f = [];
    const end = Date.now() + most;
    await sleep(120);
    for (let still = 0; Date.now() < end && still < 2;) {
      await sleep(110); finish();
      f = fresh();
      const now = f.map(e => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; }).join(' ');
      still = f.length && now === last ? still + 1 : 0;
      last = now;
      if (!f.length && Date.now() > end - most + 900) break;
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
    return f.length;
  }

  // ── what the press changed ──
  const parts = (el) => [el, ...el.querySelectorAll('*')].filter(e => { for (let a = e; a; a = a.parentElement) { if (GONE.has(a.tagName)) return false; if (a === el) return true; } return true; });
  /** A part drawn by the press, as plain HTML with numbers of its own (which the live part gets too). */
  function piece(el) {
    const n = pieces++, live = parts(el);
    live.forEach((e, i) => { e.removeAttribute(K2); e.setAttribute(K, `m${n}-${i}`); });
    const c = el.cloneNode(true);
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
  const placeOf = (el) => { let prev = el.previousElementSibling; while (prev && (num(prev) === null || drawn(num(prev)))) prev = prev.previousElementSibling; return { parent: num(el.parentElement), after: prev ? num(prev) : null }; };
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
    const out = { changes: [], away: [], pieces: [], css: newRules(), texts: [] };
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
    const topOf = (e) => { let t = e; while (t.parentElement && num(t.parentElement) === null && !isBig(t.parentElement)) t = t.parentElement; return t; };
    for (const e of [...parts(scope), ...(all ? [...parts(T), ...chain] : [])]) if (num(e) === null && !isBig(e) && !e.closest('svg svg')) tops.add(topOf(e));
    if (all) for (const e of document.body.querySelectorAll('*')) {     // the shade over the rest of the page
      if (num(e) !== null || S.was.has(e) || GONE.has(e.tagName)) continue;
      const r = e.getBoundingClientRect();
      if (r.width * r.height > W * H * 0.4 && /fixed|absolute/.test(getComputedStyle(e).position) && shown(e) && !NOTICE.test(`${e.id} ${e.getAttribute('class') || ''}`)) tops.add(topOf(e));
    }
    for (const t of tops) {
      if (!t.isConnected || GONE.has(t.tagName)) continue;
      const inSvg = t.parentElement.closest('svg');
      if (inSvg) continue;
      const at = placeOf(t);
      if (at.parent === null) continue;
      const holds = t.contains(scope) || scope.contains(t) || t.querySelector('a[href]') || T.contains(t);
      out.pieces.push({ ...at, html: piece(t), kind: holds ? '' : 'backdrop', toggle: t.contains(T) });
    }
    // the page's own parts: what changed on them, and what went away
    for (const [e, w] of S.was) {
      const k = num(e);
      if (k === null || drawn(k)) continue;
      if (!e.isConnected) { if (w.vis && w.area > 0 && !document.querySelector(`[${K}="${k}"]`) && out.away.length < 30) out.away.push(k); continue; }
      const a = attrsOf(e), near = scope.contains(e);
      if (near || same(w.a, a)) continue;
      const loud = noisy.get(e), names = [...new Set([...Object.keys(a), ...Object.keys(w.a)])].filter(n => a[n] !== w.a[n] && !(loud && loud.has(n) && !chain.includes(e)));
      if (names.length) out.changes.push({ k, from: Object.fromEntries(names.map(n => [n, w.a[n] ?? null])), to: Object.fromEntries(names.map(n => [n, a[n] ?? null])) });
    }
    if (out.changes.length > 150) out.changes = out.changes.filter(c => { const e = document.querySelector(`[${K}="${c.k}"]`); return e && (chain.includes(e) || T.contains(e) || e.contains(T) || e.parentElement === document.body); });
    for (const e of parts(scope)) { const k = num(e); if (k !== null && !drawn(k)) out.changes.push({ k, full: attrsOf(e) }); }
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
      out[id] = o;
    }
    return out;
  }
  const byId = (id) => document.querySelector(`[${K}="${id}"], [${K2}="${id}"]`);
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/^rgba\(.*, 0\)$|^transparent$/.test(c)) return c; } return 'rgb(255, 255, 255)'; };

  /** Everything the copy needs to know of the open menu. */
  function told() {
    const got = collect(box, { all: true });
    const seen = [...box.querySelectorAll(ITEMS)].filter(e => words(e) && shown(e)).slice(0, 150);
    const links = seen.map(e => ({ id: num(e), text: words(e).slice(0, 80), href: e.getAttribute('href') || '', hit: hit(e), box: rectOf(e) })).filter(l => l.id !== null);
    const around = []; for (let e = box.parentElement; e && !isBig(e); e = e.parentElement) if (num(e) !== null) around.push(num(e));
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
    return { ...got, early, over, box: num(box), links, ids, looks: looks(ids), closers: closers.map(num), rect: rectOf(box), bg: bgOf(box), toggle: num(T), sig: sigOf(T), locked: /hidden|clip/.test(getComputedStyle(document.body).overflowY + getComputedStyle(document.documentElement).overflowY) || getComputedStyle(document.body).position === 'fixed', wide: innerWidth };
  }

  /** The parts of the open menu that open more of it: each is pressed, and what that changes is told like the menu itself. */
  async function inner({ most = 14, time = 5000 } = {}) {
    const end = Date.now() + time, out = [], stay = [], groups = new Map(), also = new Map(), inBox = box;
    const dark = [...inBox.querySelectorAll('a[href]')].filter(a => !shown(a) && squash(a.textContent));
    for (const a of dark.slice(0, 200)) {
      let t = null, p = a.parentElement, more = [];
      for (; p && inBox.contains(p) && !t; p = p.parentElement) {
        if (p.closest('details:not([open])')) break;
        const c = [...p.querySelectorAll('button, [role=button], [aria-expanded], a, summary, i, span, div, svg')].filter(e => !e.contains(a) && shown(e) && (e.matches('button, [role=button], [aria-expanded], a') || getComputedStyle(e).cursor === 'pointer') && !e.matches('summary'));
        t = c.find(e => e.hasAttribute('aria-expanded') && !real(e)) || c.find(e => e.matches('button, [role=button]')) || c.find(e => !real(e)) || c[0] || null;
        if (t) more = c.filter(e => e !== t && num(e) !== null && !real(e) && e.getBoundingClientRect().width < 90).reverse().slice(0, 2);   // the small arrow in or beside it
      }
      if (!t) { stay.push(a); continue; }
      groups.set(t, [...(groups.get(t) || []), a]);
      also.set(t, more);
    }
    const menuT = T, menuS = S, where = location.href, before = [...inBox.querySelectorAll('a[href]')].filter(shown);
    for (const [first, links] of groups) {
      if (out.length >= most || Date.now() > end || location.href !== where) { stay.push(...links); continue; }
      let t = first, open = [], veils = [], shownBefore = [];
      const arrows = also.get(first) || [], says = (e) => /toggle|arrow|caret|chevron|expand|plus|sub-?menu/i.test(e.getAttribute('class') || '');
      for (const way of first.tagName === 'A' && arrows.some(says) ? [...arrows.filter(says), first] : [first, ...arrows]) {
        if (num(way) === null || !way.isConnected) continue;
        t = way;
        t.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        T = t; noisy = new Map(); S = snap();
        veils = hidersOf(links);
        shownBefore = [...inBox.querySelectorAll(ITEMS)].filter(e => shown(e));
        go(t);
        for (let i = 0; i < 6; i++) { await sleep(70); finish(); open = links.filter(a => a.isConnected && shown(a)); if (open.length && i > 1) break; }
        if (open.length || !inBox.isConnected || Date.now() > end) break;
        // a press that shut the whole menu: opened again for the next
        if (!before.some(shown)) { go(menuT); for (let i = 0; i < 6 && !before.some(shown); i++) { await sleep(70); finish(); } }
      }
      if (T === menuT) { stay.push(...links); continue; }
      if (!open.length || !inBox.isConnected) {
        const drawn = inBox.isConnected ? [...inBox.querySelectorAll('a[href]')].filter(a => !S.was.has(a) && shown(a)) : [];
        if (!drawn.length) { stay.push(...links); continue; }
        open = drawn;
      }
      const got = collect(inBox);
      got.changes = got.changes.map(c => (c.full ? (() => { const e = byId(c.k), w = e && S.was.get(e); if (!w) return null; const names = [...new Set([...Object.keys(c.full), ...Object.keys(w.a)])].filter(n => c.full[n] !== w.a[n]); return names.length ? { k: c.k, from: Object.fromEntries(names.map(n => [n, w.a[n] ?? null])), to: Object.fromEntries(names.map(n => [n, c.full[n] ?? null])) } : null; })() : c)).filter(Boolean);
      const back = [...inBox.querySelectorAll(ITEMS)].find(e => !shownBefore.includes(e) && shown(e) && !real(e) && num(e) !== null && /(^|[^a-z])(back|zur|atr[aá]s|retour)|^[‹<←]/i.test(`${words(e)} ${e.getAttribute('aria-label') || ''} ${e.getAttribute('class') || ''} ${e.getAttribute('data-action') || ''}`));
      out.push({ t: num(t), link: real(t), hiders: veils, ...got, back: back ? num(back) : null, links: open.map(a => ({ id: num(a), text: words(a).slice(0, 80) })).filter(l => l.id !== null) });
      go(back && !shown(t) ? back : t);
      for (let i = 0; i < 5; i++) { await sleep(60); finish(); if (!open.some(shown)) break; }
    }
    T = menuT; S = menuS;
    // what no press opened stands open in the copy: the hidden parts between it and the menu
    return { subs: out, stay: hidersOf(stay) };
  }
  /** The parts between these links and the menu that keep them out of sight. */
  function hidersOf(links) {
    const hiders = new Set();
    for (const a of links) for (let e = a; e && e !== box; e = e.parentElement) { const cs = getComputedStyle(e); if (num(e) !== null && (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.1 || (e.getBoundingClientRect().height < 3 && e.children.length))) hiders.add(num(e)); }
    return [...hiders];
  }

  /** The classes of the page and its header, which a script of the old site may set by the width of the window: { number: classes }. */
  function standing() {
    const of = new Set([document.documentElement, document.body]);
    for (const h of [...document.querySelectorAll('header, [role=banner], nav')].slice(0, 6)) { for (let e = h; e; e = e.parentElement) of.add(e); for (const e of [...h.querySelectorAll('[class]')].slice(0, 200)) of.add(e); }
    return Object.fromEntries([...of].filter(e => num(e) !== null).map(e => [num(e), e.getAttribute('class') || '']));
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
  function measure(ids, texts = []) {
    finish();
    const out = {};
    for (const id of ids) { const e = byId(id); if (e) out[id] = { hit: hit(e), shown: shown(e), box: rectOf(e) }; }
    const all = texts.length ? [...document.querySelectorAll('a, button')].filter(hit).map(e => words(e).toLowerCase()) : [];
    return { parts: out, texts: texts.map(t => all.includes(t.toLowerCase())) };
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

  window.__kilnMenu = { ready, go: () => go(), opened, told, inner, standing, wideMenu, measure, looks, reach, spot, state, outside, rest: finish, shown: (id) => { const e = byId(id); return !!e && shown(e); } };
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

export const parseStyle = (s) => { const m = new Map(); for (const d of String(s || '').split(/;(?![^(]*\))/)) { const i = d.indexOf(':'); if (i > 0) m.set(d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()); } return m; };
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
 */
export function planMenu(menu, have, { stand = [] } = {}) {
  const plan = { sets: new Map(), marks: new Map(), pieces: [], css: menu.css || '', styles: new Map() };
  const set = (k, state, ops) => { if (!ops || k === null) return; const at = plan.sets.get(k) || {}; at[state] = addOps(at[state], ops); plan.sets.set(k, at); };
  const mark = (k, name, value = '') => { if (k !== null && k !== undefined) plan.marks.set(k, { ...plan.marks.get(k), [name]: value }); };
  if (menu.early) plan.pieces.push({ ...menu.early, kind: 'button', state: 'menu' });
  mark(menu.toggle, 'data-kiln-menu-toggle');
  mark(menu.box, 'data-kiln-menu-box');
  for (const k of menu.closers || []) mark(k, 'data-kiln-menu-close');
  const from = (got, state) => {
    for (const c of got.changes) set(c.k, state, c.full ? opsOf(have.get(c.k) || c.full, { ...Object.fromEntries(Object.keys(have.get(c.k) || {}).map(n => [n, null])), ...c.full }) : opsOf(c.from, c.to));
    for (const k of got.away) mark(k, 'data-kiln-menu-away', state);
    for (const t of got.texts || []) set(t.k, state, { t: t.to });
    for (const p of got.pieces) plan.pieces.push({ ...p, state });
  };
  from(menu, 'menu');
  (menu.subs || []).forEach((s, i) => {
    if (stand.includes(i)) { for (const k of s.hiders) set(k, 'menu', { s: firm(OPEN) }); return; }
    const state = `s${i + 1}`;
    mark(s.t, 'data-kiln-menu-sub', state);
    if (s.back !== null) mark(s.back, 'data-kiln-menu-back', state);
    from(s, state);
    if (s.css) plan.css += `\n${s.css}`;
  });
  for (const k of menu.stay || []) set(k, 'menu', { s: firm(OPEN) });
  for (const { k, how } of menu.over || []) {
    mark(k, 'data-kiln-menu-top', how);
    const at = plan.sets.get(k)?.menu;
    if (at?.a) delete at.a.open;
    if (how === 'modal') plan.shut = [...(plan.shut || []), k];
  }
  // the button says itself whether the menu is open
  for (const at of plan.sets.values()) for (const o of Object.values(at)) if (o.a) delete o.a['aria-expanded'];
  return plan;
}

/**
 * A plain menu from the links a computer shows. button: the number of the
 * page's own menu button, or null to be given one, which stands in the row of
 * the menu (row: the number of the part the menu is in) or in the page's corner.
 */
export const plainPlan = (list, button, row = null) => ({ sets: new Map(), styles: new Map(), css: '', marks: new Map([[list, { 'data-kiln-menu-list': '' }], ...(button !== null ? [[button, { 'data-kiln-menu-toggle': '' }]] : [])]),
  pieces: button !== null ? [] : [{ parent: row ?? 'body', after: row !== null ? list : null, state: 'menu', kind: 'button', html: `<button type="button" data-kiln-menu-toggle data-kiln-menu-made="${row !== null ? 'row' : 'corner'}" aria-label="Menu" aria-expanded="false"><span></span><span></span><span></span></button>` }] });

/**
 * The page with the classes a computer gets, and what of them a phone gets
 * instead (state "narrow", up to the width `under`). A theme's script sets
 * them by the width of the window, and the page itself comes with one of the
 * two, whichever the server had kept: without this the header of the other
 * width is broken.
 */
export function withWidths(plan, widths) {
  if (!widths?.parts.length) return plan;
  const out = { ...plan, base: new Map(), sets: new Map([...plan.sets].map(([k, v]) => [k, { ...v }])), marks: new Map(plan.marks) };
  for (const { k, wide, narrow } of widths.parts) {
    out.base.set(k, [...wide.map(c => `+${c}`), ...narrow.map(c => `-${c}`)]);
    out.sets.set(k, { ...out.sets.get(k), narrow: { c: [...narrow.map(c => `+${c}`), ...wide.map(c => `-${c}`)] } });
  }
  out.marks.set(widths.root, { ...out.marks.get(widths.root), 'data-kiln-menu-under': String(widths.under) });
  return out;
}
const NOTHING = () => ({ sets: new Map(), marks: new Map(), styles: new Map(), pieces: [], css: '' });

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

// ─── the page with the menu in it ────────────────────────────────────────────

/** The attributes of each numbered part of a page. */
export function attrsByNumber(stamped) {
  const by = new Map();
  walk(parse(String(stamped)), n => { const k = n.attrs && getAttr(n, STAMP); if (k !== undefined && k !== null) by.set(k, Object.fromEntries(n.attrs.filter(a => a.name !== STAMP).map(a => [a.name, a.value]))); });
  return by;
}

/**
 * The numbered page with the marks and parts of the plan in it. The parts wait
 * inside <template data-kiln-menu-late>, so that marking the page for the
 * editor passes them by and finds the page's own menu as before; `settle`
 * takes them out of it. Answers { html, missing } (numbers that are not there).
 */
export function changeMenu(stamped, plan) {
  const doc = parse(String(stamped)), by = new Map(), missing = [];
  let body = null;
  walk(doc, n => {
    if (n.tagName === 'body' && !body) body = n;
    if (!n.attrs) return;
    // marks and parts of an earlier try (render.mjs) make way
    if (getAttr(n, 'data-kiln-menu-panel') !== undefined && n.parentNode) { const i = n.parentNode.childNodes.indexOf(n); if (i >= 0) n.parentNode.childNodes.splice(i, 1); return; }
    n.attrs = n.attrs.filter(a => !/^data-kiln-menu(-|$)/.test(a.name));
    const k = getAttr(n, STAMP);
    if (k !== undefined) by.set(k, n);
  });
  const late = (html) => parseFragment(`<template data-kiln-menu-late>${serialize(still(html))}</template>`).childNodes[0];
  const spots = new Map();
  for (const p of plan.pieces) {
    const parent = p.parent === 'body' ? body : by.get(p.parent), after = p.after !== null ? by.get(p.after) : null;
    if (!parent) { missing.push(p.parent); continue; }
    const t = late(p.html), root = t.content.childNodes.find(n => n.tagName);
    if (!root) continue;
    if (p.kind !== 'button') putAttr(root, p.state === 'menu' ? 'data-kiln-menu-panel' : 'data-kiln-menu-part', p.state === 'menu' ? p.kind || '' : p.state);
    else putAttr(root, 'data-kiln-menu-narrow', '');
    walk(t.content, n => { const k = n.attrs && getAttr(n, STAMP); if (k !== undefined && k !== null && !by.has(k)) by.set(k, n); });
    const spot = `${p.parent}/${p.after}`, prev = spots.get(spot) || (after && after.parentNode === parent ? after : null);
    t.parentNode = parent;
    parent.childNodes.splice(prev ? parent.childNodes.indexOf(prev) + 1 : 0, 0, t);
    spots.set(spot, t);
  }
  if (plan.css && body) { const t = late(`<style data-kiln-menu-css>${plan.css.replace(/<\/style/gi, '')}</style>`); t.parentNode = body; body.childNodes.push(t); }
  const on = (k, fn) => { const n = by.get(k); if (n) fn(n); else missing.push(k); };
  for (const k of plan.shut || []) on(k, n => dropAttr(n, 'open'));
  for (const [k, c] of plan.base || []) on(k, n => { const had = classes(getAttr(n, 'class')), off = c.filter(x => x[0] === '-').map(x => x.slice(1)), add = c.filter(x => x[0] === '+').map(x => x.slice(1)); putAttr(n, 'class', [...had.filter(x => !off.includes(x)), ...add.filter(x => !had.includes(x))].join(' ')); });
  for (const [k, m] of plan.marks) on(k, n => { for (const [name, v] of Object.entries(m)) putAttr(n, name, v); });
  for (const [k, s] of plan.styles) on(k, n => { const st = parseStyle(getAttr(n, 'style')); for (const [p, v] of Object.entries(s)) st.set(p, v); putAttr(n, 'style', styleText(st)); });
  for (const [k, s] of plan.sets) on(k, n => putAttr(n, 'data-kiln-menu-set', JSON.stringify(s)));
  return { html: serialize(doc), missing };
}

/** The finished page: the menu's parts taken out of the templates they waited in. */
export function settle(html) {
  if (!/<template data-kiln-menu-late/.test(html)) return html;
  const doc = parse(html), found = [];
  walk(doc, n => { if (n.tagName === 'template' && getAttr(n, 'data-kiln-menu-late') !== undefined) found.push(n); });
  for (const t of found) {
    const kids = t.parentNode.childNodes, inner = t.content.childNodes;
    for (const c of inner) c.parentNode = t.parentNode;
    kids.splice(kids.indexOf(t), 1, ...inner);
  }
  return serialize(doc);
}

// ─── pages nobody opened ─────────────────────────────────────────────────────

const named = (n) => `${n.tagName}.${classes(getAttr(n, 'class')).filter(c => !/active|current|page-|post-/.test(c)).sort().join('.')}`;
/** Each numbered part of a page by its way from <body>: the tag and classes at each step, and which of those alike it is. */
function ways(stamped) {
  const by = new Map(), back = new Map();
  const go = (n, way) => {
    const count = new Map();
    for (const c of n.childNodes || []) {
      if (!c.tagName) continue;
      const id = getAttr(c, 'id'), s = named(c), i = count.get(s) || 0;
      count.set(s, i + 1);
      const at = id && !/\d{3,}/.test(id) ? `#${id}` : `${way}>${s}:${i}`, k = getAttr(c, STAMP);
      if (k !== undefined) { if (!back.has(at)) back.set(at, k); by.set(k, at); }
      go(c, at);
    }
  };
  const doc = parse(String(stamped));
  walk(doc, n => { if (n.tagName === 'html') { by.set(getAttr(n, STAMP), 'html'); back.set('html', getAttr(n, STAMP)); go(n, ''); } });
  return { by, back };
}

/** The plan of one page for another page of the site with the same header, or null when its parts are not all there. */
export function carryMenu(plan, fromHtml, toHtml) {
  const a = ways(fromHtml), b = ways(toHtml), to = (k) => (k === null || k === 'body' || /^m/.test(k) ? k : b.back.get(a.by.get(k)));
  let lost = 0;
  const map = (m, must) => { const out = new Map(); for (const [k, v] of m) { const t = to(k); if (t === undefined) { if (must(v)) return null; lost++; continue; } out.set(t, v); } return out; };
  const marks = map(plan.marks, v => ['data-kiln-menu-toggle', 'data-kiln-menu-box', 'data-kiln-menu-list', 'data-kiln-menu-under'].some(n => n in v));
  const sets = map(plan.sets, () => false), base = plan.base ? map(plan.base, () => false) : undefined;
  if (!marks || lost > Math.max(2, (plan.marks.size + plan.sets.size) * 0.15)) return null;
  const pieces = [];
  for (const p of plan.pieces) { const parent = to(p.parent), after = to(p.after); if (parent === undefined) return null; pieces.push({ ...p, parent, after: after ?? null }); }
  return { ...plan, marks, sets, pieces, ...(base ? { base } : {}) };
}

// ─── in the browser ──────────────────────────────────────────────────────────

/**
 * Press the original's menu button at the width of a phone. The page is open
 * at the width of a computer, and is not used for anything afterwards.
 * Answers { state: 'opened', ... } (told and inner above), or 'shut' (there is
 * a button, and nothing that looks like a menu came), or 'none' (no button);
 * with `wide`, the menu a computer shows, and `asIs`: a phone shows that one too.
 */
export async function trialMenu(page, { stamped, wideSeen }) {
  const run = (fn, ...a) => page.evaluate(([f, x]) => window.__kilnMenu[f](...x), [fn, a]);
  const pair = () => page.evaluate((h) => { window.__kilnSeen.pair(h); }, stamped);
  const top = () => page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await top();
  await page.waitForTimeout(120);
  const wide = await run('wideMenu').catch(() => null), before = await run('standing');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(350);
  await pair();
  await top();
  const widths = await widthsOf(page, before, () => run('standing')).catch(() => null);
  let asIs = false;
  if (wide) { const m = await run('measure', wide.links.map(l => l.id)); asIs = Object.values(m.parts).filter(p => p.hit).length * 2 >= wide.links.length; }
  const known = (wide?.links || []).map(l => l.text.toLowerCase());
  let button = null;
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
    const more = await run('inner').catch(() => ({ subs: [], stay: [] }));
    return { state: 'opened', label: at.label, ...told, ...more, wide, asIs, widths };
  }
  return { state: button ? 'shut' : 'none', button, label: button?.label || '', wide, asIs, widths };
}

/** Which classes differ between a computer (`before`) and a phone, and up to what width the phone's hold: { root, under, parts: [{ k, wide, narrow }] }, or null. */
async function widthsOf(page, before, standing) {
  const now = await standing(), parts = [];
  for (const k of Object.keys(now)) {
    if (before[k] === undefined || before[k] === now[k]) continue;
    const a = classes(before[k]), b = classes(now[k]), wide = a.filter(c => !b.includes(c)), narrow = b.filter(c => !a.includes(c));
    if (wide.length || narrow.length) parts.push({ k, wide, narrow });
  }
  if (!parts.length) return null;
  const is = async (w) => { await page.setViewportSize({ width: w, height: PHONE.height }); await page.waitForTimeout(160); return standing(); };
  let low = PHONE.width, high = 1440;
  while (high - low > 3) { const w = Math.round((low + high) / 2), s = await is(w); if (parts.every(({ k, narrow, wide }) => { const c = classes(s[k]); return narrow.every(x => c.includes(x)) && !wide.some(x => c.includes(x)); })) low = w; else high = w; }
  // what does not come back is no matter of the width
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(200);
  const again = await standing(), true_ = parts.filter(({ k }) => again[k] === before[k]);
  await page.setViewportSize(PHONE); await page.waitForTimeout(300);
  return true_.length ? { root: Object.keys(now)[0], under: low, parts: true_ } : null;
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
 * answer; html: the numbered page as it will be; make(html) → the finished
 * page; bench: openChecker's. Answers { state, plan, label, score, tried } where state
 * is 'works', 'plain' (made from the menu a computer shows), 'own' (it works
 * without a script), 'none' (there is no menu) or 'shut'.
 */
export async function fitMenu({ menu, html, make, bench, already = false }) {
  if (!menu || menu.state === 'unknown') return { state: 'unknown', plan: null, error: menu?.error };
  const tried = [], have = new Map([...attrsByNumber(html), ...(menu.early ? attrsByNumber(menu.early.html) : [])]);
  const attempt = async (name, plan, want) => {
    plan = plan && withWidths(plan, menu.widths);
    const h = plan ? changeMenu(html, plan).html : html;
    const r = await bench.run(settle(await make(h)), { ...want, wire: !!plan || already });
    const diff = want.looks ? lookDiff(want.looks, r.looks || {}, { box: want.box }) : new Map();
    r.diff = [...diff.values()].reduce((n, d) => n + Object.keys(d).length, 0);
    const t = { name, plan, r, diff, score: want.links ? scoreOf(want, r) : 0 };
    tried.push(`${name} ${t.score}`);
    return t;
  };
  if (menu.state === 'opened') {
    const want = { toggle: menu.toggle, box: menu.box, links: menu.links, ids: menu.ids, looks: menu.looks, subs: (menu.subs || []).map(s => ({ t: s.t, links: s.links.map(l => l.id), back: s.back })) };
    const own = /^m/.test(menu.toggle) ? null : await attempt('as it is', menu.widths ? NOTHING() : null, { ...want, subs: [] });
    if (own && own.score >= 85) return { state: already ? 'works' : 'own', plan: own.plan, label: menu.label, score: own.score, tried };
    let best = await attempt('the press', planMenu(menu, have), want);
    if (best.score < 97 && best.diff.size) {
      // (looks that hang on each other: what is left after the first is set once more)
      for (let i = 0; i < 2 && best.score < 97 && best.diff.size; i++) { const b = await attempt('its look', withLooks(best.plan, best.diff), want); if (b.score > best.score) best = b; else break; }
    }
    if (best.score >= 60) {
      const stand = want.subs.map((s, i) => i).filter(i => best.r.subs?.[i] === false);
      if (stand.length) { const p = planMenu(menu, have, { stand }); const b = await attempt('standing open', withLooks({ ...p, styles: new Map(best.plan.styles) }, best.score < 97 ? new Map([...best.diff]) : new Map()), want); if (b.score >= best.score - 15) best = b; }
      if (best.r.unreached?.length) {
        const top = Math.max(0, menu.rect[1]), d = { 'overflow-y': 'auto', 'max-height': top > 4 ? `calc(100dvh - ${top}px)` : '100dvh', 'overscroll-behavior': 'contain' };
        const b = await attempt('scrolling', withLooks(best.plan, new Map([[menu.box, d]])), want);
        if (b.score >= best.score - 5 && b.r.unreached.length < best.r.unreached.length) best = b;
      }
      return { state: 'works', plan: best.plan, label: menu.label, score: best.score, unreached: best.r.unreached?.length || 0, clean: best.r.clean, tried };
    }
  }
  // no menu of the original's own to open: one made from the links a computer shows
  const real = (menu.wide?.links || []).filter(l => l.to);
  if (real.length < 2 || (menu.asIs && menu.state !== 'opened')) return { state: menu.state === 'opened' || menu.state === 'shut' ? 'shut' : 'none', plan: menu.widths ? withWidths(NOTHING(), menu.widths) : null, label: menu.label, asIs: !!menu.asIs, lost: !menu.asIs && (menu.wide?.links.length || 0) > 1, tried };
  const own = menu.state === 'opened' ? menu.toggle : menu.button && menu.button.score >= 7 ? menu.button.k : null;
  let row = null;
  walk(parse(String(html)), n => { if (n.attrs && getAttr(n, STAMP) === menu.wide.k && n.parentNode?.attrs) row = getAttr(n.parentNode, STAMP) ?? null; });
  const ways = [...(own !== null && !/^m/.test(own) ? [[own]] : []), ...(row !== null ? [[null, row]] : []), [null, null]], put = [];
  for (const [button, at = null] of ways) {
    const t = await attempt('a plain menu', plainPlan(menu.wide.k, button, at), { toggle: button, texts: real.map(l => l.text), ids: [], subs: [] });
    const n = (t.r.texts || []).filter(Boolean).length;
    tried[tried.length - 1] = `a plain menu ${n}/${real.length}`;
    if (!t.r.toggle || n * 10 < real.length * 7) continue;
    const got = { state: 'plain', plan: t.plan, label: button !== null ? menu.label : 'Menu', made: button === null, never: menu.state === 'none', score: 0, clean: t.r.clean, tried };
    if (button !== null) return got;
    // a button of our own: where it covers nothing and pushes nothing down
    put.push({ got, bad: (t.r.spot?.over || 0) * 100 + Math.max(0, (t.r.spot?.grew || 0) - 14) });
    if (put.at(-1).bad === 0) break;
  }
  if (put.length) return put.sort((a, b) => a.bad - b.bad)[0].got;
  return { state: 'shut', plan: menu.widths ? withWidths(NOTHING(), menu.widths) : null, label: menu.label, tried };
}

// ─── what the report says ────────────────────────────────────────────────────

const whereList = (hrefs) => { const u = [...new Set(hrefs)].map(h => (h === '/' ? 'the home page' : h)); return u.length > 4 ? `${u.slice(0, 4).join(', ')} and ${u.length - 4} more` : u.join(', '); };
/**
 * The report's lines about the phone menu. menus: [{ href, menu }] with fitMenu's
 * answer for each page. Nothing is said of a page without a menu, or whose
 * menu a phone shows as it stands. total: how many pages the copy has.
 */
export function menuLines(menus, total = menus.length) {
  const of = (...s) => menus.filter(m => m.menu && s.includes(m.menu.state)), L = [];
  const works = of('works', 'own'), plain = of('plain'), shut = of('shut', 'unknown'), label = (l) => (l.map(m => m.menu.label).find(Boolean) || 'Menu').replace(/[\s`*_<>[\]|]+/g, ' ').trim().slice(0, 40);
  const all = works.length === total ? (total === 1 ? '' : ' on every page') : ` on ${whereList(works.map(m => m.href))}`;
  if (works.length) L.push(`- Phone menu: works${all}. The button "${label(works)}" opens it${works.some(m => m.menu.state === 'works') ? ' through assets/kiln-menu.js, a small script in the copy' : ' as it did on the old site'}.`);
  const missed = plain.filter(m => !m.menu.never), never = plain.filter(m => m.menu.never), every = (l) => (l.length === total && total > 1 ? 'every page' : whereList(l.map(m => m.href)));
  if (missed.length) L.push(`- Phone menu: a plain one on ${every(missed)}. The old site's own phone menu could not be copied, so its button opens the links of the menu a computer shows, in the page's own colors. Look at it on a phone.`);
  if (never.length) L.push(`- Phone menu: the old site shows no menu on a phone, so visitors there could not reach its links. The copy has a menu button on ${every(never)}, only on a phone, which opens them. Look at it on a phone.`);
  const lost = menus.filter(m => m.menu?.state === 'none' && m.menu.lost);
  if (lost.length) L.push(`- Phone menu: none on ${every(lost)}, though a computer shows one there. Look at ${lost.length === 1 ? 'it' : 'them'} on a phone.`);
  if (shut.length) L.push(`- Phone menu: look at ${whereList(shut.map(m => m.href))} on a phone. The menu button there may not open the menu.`);
  return L;
}
