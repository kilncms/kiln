/**
 * kiln rescue: the copy is compared with the original, as a visitor sees both.
 *
 * A copy has no scripts. Whatever a script of the old site would have shown
 * stays hidden in it: sections that fade in as the page scrolls, a gallery a
 * script fills, a picture whose address waits in a data- attribute. A list of
 * the class names people use for that is never complete, so nothing here goes
 * by names. Each page is opened twice in a browser: the original with its
 * scripts, scrolled to the end, and the copy as it was made. What the visitor
 * saw on the first and cannot see on the second is made visible, and what is
 * still missing afterwards is named in the report.
 *
 * How the two are matched: every element of the page, as it was read, is given
 * a number (data-kx). The browser is handed that numbered page in place of the
 * document, so its scripts work on numbered elements, and the copy is made
 * from the same numbered page. The numbers never reach the finished files.
 *
 * What the visitor did not see stays as it is: menus, dialogs, cookie bars,
 * chat boxes, honeypot fields, words for print or for screen readers. A tab
 * or an accordion is pressed once in the original; what it opens can then be
 * opened in the copy too.
 *
 * Everything but openChecker is pure (or runs inside the page) and is exported
 * for tests.
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parse, parseFragment, serialize } from 'parse5';
import { startBrowser, findBrowser, loadPlaywright, MENU_SHIM, MENU_STYLE, NO_BROWSER, NO_PLAYWRIGHT } from './render.mjs';
import { carryMenu, changeMenu, fitMenu, menuInPage, parseStyle, still, trialMenu } from './menus.mjs';
import { inkWatch, seenInPage } from './seen.mjs';
import { barFaults, barLines, heaps, leftLines, letGo, MOVE_SHIM, movesInPage, planBars, planMoves, rowFaults, topOf } from './moves.mjs';

export const WIDE = { width: 1440, height: 900 };
export const NARROW = { width: 390, height: 844 };
const WIDTHS = ['wide', 'narrow'];
export const STAMP = 'data-kx';
const COUNTERS = /googletagmanager\.com|google-analytics\.com|doubleclick\.net|googleadservices\.com|connect\.facebook\.net|facebook\.com\/tr|hotjar\.com|clarity\.ms|mc\.yandex|matomo|plausible\.io|segment\.(com|io)|cloudflareinsights\.com|usefathom\.com|goatcounter\.com|umami\.is|posthog\.com|mixpanel\.com|statcounter\.com|hs-analytics\.net/i;

// ─── the numbered page ───────────────────────────────────────────────────────

const getAttr = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const putAttr = (n, name, value) => { const a = n.attrs.find(x => x.name === name); if (a) a.value = value; else n.attrs.push({ name, value }); };
const dropAttr = (n, name) => { n.attrs = n.attrs.filter(a => a.name !== name); };
function walk(node, fn) {
  fn(node);
  for (const c of [...(node.childNodes || [])]) walk(c, fn);
}
const UNNUMBERED = new Set(['script', 'style', 'link', 'meta', 'title', 'base', 'noscript', 'template', 'head']);

/** The page with a number on <html>, <body> and every element in the body. */
export function stampPage(html) {
  const doc = parse(String(html));
  let n = 0, body = false;
  walk(doc, el => {
    if (!el.tagName || !el.attrs) return;
    if (el.tagName === 'body') body = true;
    if (el.tagName !== 'html' && (!body || UNNUMBERED.has(el.tagName))) return;
    dropAttr(el, STAMP);
    el.attrs.push({ name: STAMP, value: String(n++) });
  });
  return serialize(doc);
}

/** The page without the numbers. */
export const unstampPage = (html) => String(html).replace(/ data-kxm?="[\w-]*"/g, '');

/** What the comparing needs to know of the numbered page: each element's parent, tag, class, style and own words. */
export function treeOf(stamped) {
  const by = new Map();
  walk(parse(String(stamped)), el => {
    const k = el.attrs && getAttr(el, STAMP);
    if (k === undefined || k === null) return;
    let up = el.parentNode;
    while (up && (!up.attrs || getAttr(up, STAMP) === undefined)) up = up.parentNode;
    const parent = up ? getAttr(up, STAMP) : null;
    by.set(k, { tag: el.tagName, parent, cls: getAttr(el, 'class') || '', style: getAttr(el, 'style') || '', hidden: getAttr(el, 'hidden') !== undefined, mark: getAttr(el, 'data-kxm') || '', kids: [], data: Object.fromEntries(el.attrs.filter(a => /^data-/.test(a.name)).map(a => [a.name, a.value])),
      elements: (el.childNodes || []).filter(c => c.tagName).length, words: (el.childNodes || []).filter(c => c.nodeName === '#text').map(c => c.value).join(' ').replace(/\s+/g, ' ').trim() });
    if (parent !== null) by.get(parent)?.kids.push(k);
  });
  return by;
}

// ─── in the page ─────────────────────────────────────────────────────────────

/** Runs before the page's own scripts, in the original and in the copy: puts the measuring functions on window.__kilnSeen. */
export function inPage() {
  if (window.top !== window) return;
  const K = 'data-kx';
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD', 'TITLE', 'BASE', 'BR', 'WBR', 'SOURCE', 'TRACK', 'PARAM', 'OPTION', 'DATALIST']);
  // Names of notices, chats and advertisements, wherever they stand...
  const NOTICE = /(cookies?|gdpr|ccpa|consent)[\w-]*(bar|banner|notice|popup|modal|law|consent|message|overlay|wall|layer|disclaimer|alert|manager)|onetrust|(^|[\s_-])(cky|cmplz|cc-window|iubenda|didomi|osano|termly|usercentrics)|intercom-(container|lightweight|launcher|messenger|app|frame|namespace)|crisp-client|tawk|drift-(widget|frame|conductor)|hubspot-messages|grecaptcha|recaptcha|adsbygoogle|googlesyndication|google_ads|carbon-?ads|buysellads|native-js|disqus|dsq-/i;
  // ...and words that say it only of a part that floats: a recipe in the category "cookies" is a recipe
  const FLOATING = /cookie|consent|gdpr|ccpa|intercom|drift-/i;
  const OF_A_POST = /(^|\s)(category|cat|tag|post|page|term|type|status|format)[-_][^\s]*/gi;   // what WordPress writes on an article out of its own words
  const isNotice = (el, cs = getComputedStyle(el)) => {
    if (el.matches('dialog, [role=dialog], [role=alertdialog], [aria-modal=true]')) return true;
    const name = nameOf(el).replace(OF_A_POST, ' ');
    return (NOTICE.test(name) || (FLOATING.test(name) && /fixed|sticky|absolute/.test(cs.position))) && !isMost(el);
  };
  /** Does this part hold the page itself? Scripts for smooth scrolling put all of it into one fixed box. */
  const isMost = (el) => !!el.querySelector('h1, main, [role=main], footer') && el.textContent.length * 3 > document.body.textContent.length;
  const CLONE = /clone|duplicate/i;
  // what stands in a page until its script has the real words: {{ price }}, "Please wait while we look up our hours"
  const UNFILLED = /\{\{[^{}]{1,80}\}\}|\[\[[^[\]]{1,80}\]\]|<%[^%]{1,80}%>|^(loading|please wait|one moment|just a moment|laden|lädt|bitte warten|einen moment|cargando|espere|chargement|veuillez patienter|caricamento|carregando)\b.{0,80}$|^[-–—….\s]+$/i;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const classOf = (el) => el.getAttribute('class') || '';
  const nameOf = (el) => `${el.id || ''} ${classOf(el)}`;
  const isBig = (el) => el === document.documentElement || el === document.body;
  const lazy = new WeakSet();    // pictures that said they may load late, before this look asked for them at once
  const best = new Map();        // number (or the element itself, when a script made it) → what was seen of it at its best

  const both = (a, b) => (!a ? b : !b ? a : { l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const area = (q) => Math.max(0, q.r - q.l) * Math.max(0, q.b - q.t);

  /** Is the element cut away to nothing by clip-path or clip? */
  function clippedAway(cs, r) {
    const c = cs.clipPath;
    if (c && c !== 'none') {
      const m = /^inset\(([^)]*)\)/.exec(c);
      if (m) {
        const v = m[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
        const [t, ri = t, b = t, l = ri] = v;
        const of = (x, size) => (/%$/.test(x) ? parseFloat(x) / 100 : size ? parseFloat(x) / size : 0) || 0;
        if (of(t, r.height) + of(b, r.height) > 0.97 || of(l, r.width) + of(ri, r.width) > 0.97) return true;
      }
      if (/^(circle|ellipse)\(0(\.0+)?(px|%)?[\s)]/.test(c)) return true;
      const p = /^polygon\((?:nonzero,|evenodd,)?(.*)\)$/.exec(c);
      if (p) {
        const pts = p[1].split(',').map(s => s.trim().split(/\s+/).map((x, i) => (/%$/.test(x) ? parseFloat(x) / 100 : parseFloat(x) / ((i ? r.height : r.width) || 1))));
        if (pts.length > 2 && pts.every(q => q.length === 2 && q.every(Number.isFinite))) {
          let s = 0;
          pts.forEach((q, i) => { const n = pts[(i + 1) % pts.length]; s += q[0] * n[1] - n[0] * q[1]; });
          if (Math.abs(s) / 2 < 0.02) return true;
        }
      }
    }
    return /absolute|fixed/.test(cs.position) && /^rect\((0px|1px|auto),? (0px|1px),? (0px|1px),? (0px|1px|auto)\)$/.test(cs.clip || '');
  }

  const blurred = (f) => { const m = /blur\(([\d.]+)px\)/.exec(f || ''); return (m && parseFloat(m[1]) >= 5) || /opacity\(0(\.0\d*)?%?\)/.test(f || ''); };
  const backgroundOf = (cs) => { const m = /url\("?((?!data:)[^")]+)"?\)/.exec(cs.backgroundImage || ''); return m ? m[1] : ''; };

  /** The short data attributes of a part: a style sheet may reckon with them. */
  function dataOf(el) {
    const out = {}; let n = 0;
    for (const a of el.attributes) if (a.name.startsWith('data-') && !/^data-(k|cms|test)/.test(a.name) && a.value.length < 25 && n++ < 24) out[a.name] = a.value;
    return n ? out : 0;
  }
  /** The names of the data attributes the style sheets of the page ask for. */
  function askedFor() {
    const out = new Set(), walk = (rules) => { for (const r of rules) { if (r.selectorText) for (const m of r.selectorText.matchAll(/\[(data-[\w-]+)/g)) out.add(m[1]); if (r.cssRules?.length) walk(r.cssRules); } };
    for (const s of document.styleSheets) { try { walk(s.cssRules); } catch { /* a sheet that may not be read */ } }
    return [...out];
  }

  const held = new WeakMap();    // the animation of the style sheet that keeps a part out of sight for a while, by name
  /** How long an animation keeps its part out of sight before anything of it shows, in milliseconds. */
  function hides(a) {
    const t = a.effect.getComputedTiming(), at = a.effect.getKeyframes().filter(f => f.opacity !== undefined || f.visibility !== undefined);
    let until = -1;
    for (const f of at) { if (Number(f.opacity ?? 1) < 0.15 || f.visibility === 'hidden') until = f.computedOffset; else break; }
    return until < 0 ? 0 : until * (Number(t.duration) || 0) + (/both|backwards/.test(t.fill) ? Math.max(0, t.delay) : 0);
  }

  /** End every animation that has an end, the way it looks once it has run. One that waits (paused) is left waiting. */
  function finish() {
    for (const a of document.getAnimations ? document.getAnimations() : []) {
      try {
        if (a.playState === 'paused' || a.playState === 'finished') continue;
        if (a.timeline && a.timeline !== document.timeline) continue;     // tied to the scrolling, not to time
        if (a.effect.getComputedTiming().endTime === Infinity) continue;
        if (a.animationName && !a.effect.pseudoElement && hides(a) > 600) held.set(a.effect.target, a.animationName);
        a.finish();
      } catch { /* one that cannot be ended */ }
    }
  }

  /**
   * Look at the page as it stands. `near`: only at what is around the window.
   * `end`: the page has settled. `only`: write down nothing but these elements
   * and what is in them, as parts that came to be seen later (moves.mjs).
   */
  function scan({ near = false, end = false, only = null } = {}) {
    finish();
    const W = document.documentElement.clientWidth || innerWidth, sx = scrollX, sy = scrollY;
    const strip = { l: 0, t: 0, r: W, b: 1e9 };
    const visit = (el, up) => {
      if (SKIP.has(el.tagName)) return;
      const told = !only || only.some(o => o.contains(el));
      if (!told && !only.some(o => el.contains(o))) return;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (near && !isBig(el) && r.width * r.height > 0 && (r.bottom < -300 || r.top > innerHeight + 300)) return;
      const off = [];
      const op = Number(cs.opacity);
      if (cs.display === 'none') off.push('display');
      if (op < 0.15) off.push('opacity');
      if (cs.contentVisibility === 'hidden') off.push('content');
      if (clippedAway(cs, r)) off.push('clip');
      if (blurred(cs.filter)) off.push('filter');
      const visible = cs.visibility === 'visible';
      const hidden = up.hidden || off.length > 0;
      if (!visible && up.visible) off.push('visibility');
      const fixed = up.fixed || (cs.position === 'fixed' && !isBig(el) && !isMost(el));
      const notice = up.notice || (!isBig(el) && isNotice(el, cs));
      const top = up.top || el.matches('header, nav, [role=banner], [role=navigation]');
      const box = { l: r.left + sx, t: r.top + sy, r: r.right + sx, b: r.bottom + sy };
      const clip = cs.position === 'fixed' ? null : cs.position === 'absolute' ? up.clipPos : up.clip;
      const byHand = !isBig(el) && ((/auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && r.width > 40 && r.height > 20) || (/auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && r.height > 40));
      const cutsX = !isBig(el) && !byHand && cs.overflowX !== 'visible' && cs.display !== 'inline', cutsY = !isBig(el) && !byHand && cs.overflowY !== 'visible' && cs.display !== 'inline';
      if ((cutsX || cutsY) && !hidden && (r.height < 4 || r.width < 4) && el.childNodes.length) off.push('size');
      const inner = cutsX || cutsY ? both(clip, { l: cutsX ? box.l : -1e9, r: cutsX ? box.r : 1e9, t: cutsY ? box.t : -1e9, b: cutsY ? box.b : 1e9 }) : clip;
      const placed = cs.position !== 'static' || cs.transform !== 'none';
      let words = '';
      if (!/^(TEXTAREA|SELECT|IFRAME|OBJECT|VIDEO|AUDIO|CANVAS)$/i.test(el.tagName) && !el.closest('svg')) for (const c of el.childNodes) if (c.nodeType === 3) words += c.nodeValue + ' ';
      words = squash(words);
      let kind = '', src = '', nw = 0;
      const tag = el.tagName.toUpperCase();
      if (tag === 'IMG') { kind = 'picture'; src = el.currentSrc || el.src || ''; nw = el.complete ? el.naturalWidth : 0; if (!nw && /\.svg(\?|#|$)|^data:image\/svg/i.test(src) && el.complete && r.width > 1) nw = 2; }
      else if (tag === 'VIDEO') { kind = 'video'; src = el.currentSrc || el.src || el.poster || ''; nw = src ? 1000 : 0; }
      else if (tag === 'IFRAME' || tag === 'EMBED' || tag === 'OBJECT') { kind = 'frame'; src = el.src || el.data || ''; nw = 1000; }
      else if (tag === 'CANVAS') { kind = 'canvas'; nw = 1000; }
      const bg = backgroundOf(cs);
      let see = 0;
      if (words || kind || bg) {
        let q = box;
        if (words && !kind && area(q) < 1) { const g = document.createRange(); g.selectNodeContents(el); const x = g.getBoundingClientRect(); q = { l: x.left + sx, t: x.top + sy, r: x.right + sx, b: x.bottom + sy }; }
        const all = area(q);
        if (!hidden && visible && all > 0) see = area(both(both(q, clip), up.byHand ? null : strip) || q) / all >= 0.2 && q.b > 0 ? 2 : 1;
      } else see = hidden || !visible ? 0 : 1;
      // a picture that has not arrived, or is a one-pixel stand-in, is not seen
      if (kind && see === 2 && nw <= 1) see = 1;
      const full = up.op * op;
      if (full < 0.15 && see) see = 0;
      const id = el.getAttribute(K);
      const key = id !== null ? id : el;
      const was = best.get(key);
      const now = { see, end: end ? see : (was ? was.end : 0), op, full, off, words: words.slice(0, 400), chars: words.length, kind, src, nw, bg,
        box: [Math.round(box.l), Math.round(box.t), Math.round(r.width), Math.round(r.height)], cut: cutsX || cutsY ? 1 : 0,
        display: cs.display, transform: cs.transform === 'none' ? '' : cs.transform, clipPath: cs.clipPath === 'none' ? '' : cs.clipPath, filter: cs.filter === 'none' ? '' : cs.filter,
        out: fixed && !(top && scrollY < 5) || notice ? 1 : 0, cls: classOf(el), style: el.getAttribute('style') || '', hid: el.hasAttribute('hidden') ? 1 : 0 };
      // a clone a slider made carries the number of what it was made from: together they are one part
      if (!told) { /* only passed through */ } else if (!was || now.see > was.see || (now.see === was.see && now.full >= was.full - 0.01 && !(CLONE.test(now.cls) && !CLONE.test(was.cls)))) {
        if (was && was.out === 0 && now.out === 1 && was.see >= now.see) { was.end = now.end; } else best.set(key, now);
      } else if (end) was.end = Math.max(was.at === scan.n ? was.end : 0, see);
      if (told) {
        if (only && now.see === 2 && best.get(key).see === 2) { best.get(key).later = 1; best.get(key).end = 2; }
        const b = best.get(key);
        b.at = scan.n; b.anim = cs.animationName; b.fs = words ? parseFloat(cs.fontSize) || 0 : 0;
        b.data = dataOf(el); b.held = held.get(el) === cs.animationName ? 1 : 0;
      }
      if (cs.display === 'none') return;
      const next = { hidden, visible, fixed, notice, top, byHand: up.byHand || byHand, op: full, clip: byHand ? null : inner, clipPos: byHand && placed ? null : cutsX || cutsY ? (placed ? inner : up.clipPos) : (placed ? clip : up.clipPos) };
      for (const c of el.children) visit(c, next);
    };
    scan.n = (scan.n || 0) + 1;
    visit(document.documentElement, { hidden: false, visible: true, fixed: false, notice: false, top: false, byHand: false, op: 1, clip: null, clipPos: null });
  }

  /** Go down the page a window at a time and back, looking all the way, as a visitor would. */
  async function tour({ pause = 110, settle = 900, most = 60 } = {}) {
    for (const i of document.querySelectorAll('img[loading=lazy], iframe[loading=lazy]')) { lazy.add(i); i.loading = 'eager'; }
    const el = document.scrollingElement || document.documentElement;
    scan();
    const step = Math.max(200, Math.floor(innerHeight * 0.7)), steps = Math.ceil(el.scrollHeight / step);
    if (steps > most && pause > 50) { pause = Math.max(50, Math.round(pause * most / steps)); most = Math.min(steps, most * 4); }   // a long page: faster, and to its end
    for (let y = 0, n = 0; y < el.scrollHeight && n < most; y += step, n++) {
      scrollTo({ top: y, behavior: 'instant' });
      await sleep(pause);
      if (pause > 50 || n % 2 === 0) scan({ near: true });
    }
    scrollTo({ top: el.scrollHeight, behavior: 'instant' });
    await Promise.race([Promise.all([...document.images].filter(i => !i.complete && (i.currentSrc || i.src)).map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))), sleep(4000)]);
    await sleep(settle);
    scan({ end: true });
    scrollTo({ top: 0, behavior: 'instant' });
    await sleep(Math.min(settle, 350));
    scan({ end: true });
  }

  /** Everything seen since the last call, by number. */
  function told() {
    const parts = {}, root = document.scrollingElement || document.documentElement;
    let chars = 0, pictures = 0;
    for (const [key, v] of best) {
      if (typeof key === 'string') parts[key] = v;
      if (v.see !== 2 || v.out) continue;
      chars += v.chars;
      if ((v.kind || v.bg) && v.box[2] >= 40 && v.box[3] >= 40) pictures++;
    }
    const locked = [document.documentElement, document.body].some(e => /hidden|clip/.test(getComputedStyle(e).overflowY)) && document.documentElement.scrollHeight > innerHeight + 40;
    return { parts, chars, pictures, height: Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0), locked };
  }

  /**
   * Give their numbers back to parts a script drew again: an element without a
   * number that sits where a numbered one is gone, with the same tag and much
   * the same class, is that part.
   */
  function pair(html) {
    const src = new DOMParser().parseFromString(html, 'text/html');
    const from = new Map();
    for (const e of src.querySelectorAll(`[${K}]`)) from.set(e.getAttribute(K), e);
    const here = new Set();
    if (!document.body.hasAttribute(K)) { document.body.setAttribute(K, src.body.getAttribute(K) || ''); document.documentElement.setAttribute(K, src.documentElement.getAttribute(K) || ''); }
    for (const e of document.querySelectorAll(`[${K}]`)) here.add(e.getAttribute(K));
    const same = (a, b) => {
      if (a.tagName !== b.tagName || (a.id && b.id && a.id !== b.id)) return false;
      const x = classOf(a).split(/\s+/).filter(Boolean), y = new Set(classOf(b).split(/\s+/).filter(Boolean));
      if (!x.length || !y.size) return x.length === y.size || squash(a.textContent).slice(0, 40) === squash(b.textContent).slice(0, 40);
      return x.filter(c => y.has(c)).length * 2 >= Math.min(x.length, y.size);
    };
    const alike = (a, b) => a.tagName === b.tagName && !!squash(classOf(a)) && squash(classOf(a)) === squash(classOf(b));
    for (const live of document.body.querySelectorAll('*')) pairKids(live);
    function pairKids(live) {
      const k = live.getAttribute(K), was = k !== null && from.get(k);
      if (!was) return;
      // Some builders send a part once for each width and keep one of them. The
      // one that stands here may now be another of them, by its class: it gets
      // that one's number, and the parts in it are matched anew.
      for (const c of live.children) {
        const own = from.get(c.getAttribute(K));
        if (!own || own.parentElement !== was || alike(own, c)) continue;
        const other = [...was.children].find(f => f.hasAttribute(K) && !here.has(f.getAttribute(K)) && alike(f, c));
        if (!other) continue;
        for (const n of [c, ...c.querySelectorAll(`[${K}]`)]) { here.delete(n.getAttribute(K)); n.removeAttribute(K); }
        c.setAttribute(K, other.getAttribute(K));
        here.add(other.getAttribute(K));
      }
      const free = [...was.children].filter(c => c.hasAttribute(K) && !here.has(c.getAttribute(K)));
      let at = 0;
      for (const c of live.children) {
        if (!free.length || at >= free.length) break;
        if (c.hasAttribute(K) || SKIP.has(c.tagName)) continue;
        let j = free.findIndex((f, n) => n >= at && alike(f, c));
        if (j < 0) j = free.findIndex((f, n) => n >= at && same(f, c));
        if (j < 0) continue;
        c.setAttribute(K, free[j].getAttribute(K));
        here.add(free[j].getAttribute(K));
        at = j + 1;
      }
    }
    const missing = [];
    for (const k of from.keys()) if (!here.has(k)) missing.push(k);
    return missing;
  }
  function pairFirst(html) {     // the page a browser drew itself (--render): start from <body>, then as above
    const src = new DOMParser().parseFromString(html, 'text/html');
    document.documentElement.setAttribute(K, src.documentElement.getAttribute(K) || '');
    document.body.setAttribute(K, src.body.getAttribute(K) || '');
    const kids = (a, b) => {
      const free = [...a.children].filter(c => c.hasAttribute(K));
      let at = 0;
      for (const c of b.children) {
        if (SKIP.has(c.tagName)) continue;
        const j = free.findIndex((f, n) => n >= at && f.tagName === c.tagName && (classOf(f) === classOf(c) || f.id && f.id === c.id || !classOf(f)
          || classOf(f).split(/\s+/).filter(x => c.classList.contains(x)).length * 2 >= f.classList.length));
        if (j < 0) continue;
        c.setAttribute(K, free[j].getAttribute(K));
        at = j + 1;
        kids(free[j], c);
      }
    };
    kids(src.body, document.body);
  }

  /** A piece of the page as plain HTML: no scripts, no handlers, every address in full. */
  function piece(el, inner) {
    const c = el.cloneNode(true);
    c.querySelectorAll('script, style, noscript, link, template, meta').forEach(n => n.remove());
    const live = [el, ...el.querySelectorAll('img')].filter(n => n.tagName === 'IMG'), mine = [c, ...c.querySelectorAll('img')].filter(n => n.tagName === 'IMG');
    mine.forEach((n, i) => { const s = live[i] && (live[i].currentSrc || live[i].src); if (s && !/^blob:/.test(s) && (!n.getAttribute('src') || /^data:/.test(n.getAttribute('src')))) n.setAttribute('src', s); if (live[i] && lazy.has(live[i])) n.setAttribute('loading', 'lazy'); });
    for (const n of [c, ...c.querySelectorAll('*')]) {
      for (const a of [...n.attributes]) if (/^on/i.test(a.name) || a.name === 'data-kx') n.removeAttribute(a.name);
      for (const a of ['src', 'href', 'poster']) { const v = n.getAttribute(a); if (v && !/^(#|data:|mailto:|tel:)/i.test(v)) { try { n.setAttribute(a, new URL(v, document.baseURI).href); } catch { /* left as it is */ } } }
      if (/^blob:/.test(n.getAttribute('src') || '')) n.removeAttribute('src');
    }
    return inner ? c.innerHTML : c.outerHTML;
  }
  const seenIn = (el) => {
    const s = { chars: 0, pictures: 0, words: '', pressed: 0, out: 0 };
    for (const n of [el, ...el.querySelectorAll('*')]) {
      const v = best.get(n) || (n.hasAttribute(K) ? best.get(n.getAttribute(K)) : null);
      if (!v || v.see !== 2) continue;
      if (v.out) { s.out++; continue; }
      s.chars += v.chars;
      if (v.words && s.words.length < 160) s.words = squash(`${s.words} ${v.words}`);
      if (n.closest('button, [role=button]')) s.pressed += v.chars;
      if ((v.kind || v.bg) && v.box[2] >= 40 && v.box[3] >= 40) s.pictures++;
    }
    return s;
  };

  /**
   * What a script put on the page, or in another place on it: `moves` (parts
   * the server sent hidden at the end of the page, for a script to put where
   * they belong, as React does when it sends a page in pieces), `fills` (a part
   * that came empty, or with a nought or "Loading" in it, and was filled), `made` (elements added among
   * the page's own) and `forms` (added forms, which cannot work in a copy).
   */
  function added(html) {
    const src = new DOMParser().parseFromString(html, 'text/html');
    const from = new Map();
    for (const e of src.querySelectorAll(`[${K}]`)) from.set(e.getAttribute(K), e);
    const fills = [], made = [], forms = [], moves = [], done = new Set();
    pieces = [];
    for (const el of document.body.querySelectorAll(`[${K}]`)) {
      const was = from.get(el.getAttribute(K)), up = el.parentElement;
      if (!was || !was.parentElement || !up || !up.hasAttribute(K) || up.getAttribute(K) === was.parentElement.getAttribute(K) || CLONE.test(nameOf(el))) continue;
      let prev = el.previousElementSibling;
      while (prev && !prev.hasAttribute(K)) prev = prev.previousElementSibling;
      moves.push({ k: el.getAttribute(K), to: up.getAttribute(K), after: prev ? prev.getAttribute(K) : null });
    }
    let room = 1500000;
    const big = [];   // pieces too long to take along: said in the report
    // the choices of a list a script filled: without them a form that asks for one cannot be sent
    for (const el of document.body.querySelectorAll(`select[${K}]`)) {
      const k = el.getAttribute(K), was = from.get(k);
      if (!was || done.has(k) || el.options.length <= was.options.length || el.options.length > 400) continue;
      const tidy = (o) => { const n = document.createElement('option'); n.textContent = squash(o.textContent); n.setAttribute('value', o.value); if (o.disabled) n.setAttribute('disabled', ''); return n.outerHTML; };
      fills.push({ k, html: [...el.options].map(tidy).join(''), words: '', pictures: 0, chars: 0 });
      done.add(k);
    }
    // words inside a part of the browser's own making (a shadow tree) are in no file
    const shadowWords = () => [...document.body.querySelectorAll('*')].filter(e => e.shadowRoot && !isNotice(e) && squash(e.shadowRoot.textContent).length > 24 && e.getBoundingClientRect().height > 10)
      .slice(0, 12).map(e => ({ k: (e.closest(`[${K}]`) || document.body).getAttribute(K), words: squash([...e.shadowRoot.querySelectorAll('*')].filter(x => !SKIP.has(x.tagName) && !x.children.length).map(x => x.textContent).join(' ')).slice(0, 80) })).filter(x => x.words);
    const hasForm = (el) => el.matches('form, input:not([type=hidden]), select, textarea') || !!el.querySelector('form, input:not([type=hidden]), select, textarea');
    for (const el of document.body.querySelectorAll(`[${K}]`)) {
      const k = el.getAttribute(K), was = from.get(k);
      if (!was || done.has(k) || el.closest('svg') || [...done].length > 400) continue;
      const before = squash(was.textContent), letters = before.replace(/\s/g, '');
      const bare = !was.querySelector('img, picture, video, iframe, svg, canvas, input') && (!before || (before.length < 30 && !was.children.length && /^\D{0,3}0([.,]0+)?\s?[^\d]{0,6}$|^(loading|please wait|laden|cargando|chargement)\W*$/i.test(before)) || (!was.children.length && UNFILLED.test(before)));
      const fresh = [...el.children].filter(c => !c.hasAttribute(K) && !SKIP.has(c.tagName));
      if (bare && (el.children.length || squash(el.textContent)) && !el.querySelector(`[${K}]`) && !el.matches('input, textarea, select, img, video, audio, iframe, canvas, object, embed')) {
        const s = seenIn(el), now = squash(el.textContent);
        if (!s.out && (s.chars || s.pictures) && (now !== before || s.pictures)) {
          if (hasForm(el)) forms.push({ k, words: s.words.slice(0, 80) });
          else { const h = piece(el, true); if (h.length < 400000 && (room -= h.length) > 0) fills.push({ k, html: h, words: s.words.slice(0, 80), pictures: s.pictures, chars: s.chars, late: before ? 1 : 0 }); else big.push({ k, words: s.words.slice(0, 80) }); }
          done.add(k);
        }
        continue;
      }
      for (const c of fresh) {
        if (c.querySelector(`[${K}]`) || CLONE.test(nameOf(c))) continue;
        const s = seenIn(c);
        if (s.out || (!s.pictures && (s.chars < 2 || s.pressed >= s.chars))) continue;
        // the part's own words cut into pieces by a script (coloured code, words that come in one by one)
        if (!s.pictures && letters.includes(c.textContent.replace(/\s/g, ''))) continue;
        if (hasForm(c)) { forms.push({ k, words: s.words.slice(0, 80) }); continue; }
        let prev = c.previousElementSibling;
        while (prev && !(prev.hasAttribute(K) && from.get(prev.getAttribute(K))?.parentElement === was)) prev = prev.previousElementSibling;
        const h = piece(c, false);
        if (h.length > 400000 || (room -= h.length) < 0) { big.push({ k, words: s.words.slice(0, 80) }); continue; }
        pieces.push({ el: c, words: s.words.slice(0, 40) });
        made.push({ k, after: prev ? prev.getAttribute(K) : null, html: h, words: s.words.slice(0, 160), pictures: s.pictures, chars: s.chars });
      }
    }
    return { fills, made, forms, moves, big, shadows: shadowWords(), look: lookOf([...fills.map(f => document.querySelector(`[${K}="${f.k}"]`)), ...pieces.map(p => p.el)].filter(Boolean), src) };
  }

  /**
   * The rules a script wrote for the pieces it put there. They stand in a
   * style sheet the page did not come with, so without them the pieces would
   * come across as a heap of plain words. Only what fits one of the pieces is
   * taken, with the movements (@keyframes) those rules name.
   */
  function lookOf(els, src) {
    if (!els.length) return '';
    const came = new Set([...src.querySelectorAll('style')].map(s => s.textContent.trim())), links = new Set([...src.querySelectorAll('link[href]')].map(l => { try { return new URL(l.getAttribute('href'), document.baseURI).href; } catch { return ''; } }));
    const parts = els.flatMap(e => [e, ...e.querySelectorAll('*')]).slice(0, 4000), frames = new Map(), out = [];
    const fits = (sel) => { try { const s = sel.replace(/::?(before|after|placeholder|marker|selection|first-letter|first-line|-webkit-[\w-]+|-moz-[\w-]+)/g, '').replace(/:(hover|focus|focus-visible|focus-within|active|visited)\b/g, '').replace(/(^|[\s,>+~(])(?=[,)]|$)/g, '$1*'); return parts.some(e => e.matches(s)); } catch { return false; } };
    const full = (text, base) => text.replace(/url\((["']?)(?!data:|#|https?:|blob:)([^"')]+)\1\)/g, (_, q, u) => { try { return `url("${new URL(u, base).href}")`; } catch { return 'none'; } });
    const walk = (rules, base) => {
      let s = '';
      for (const r of rules) {
        if (/<\/?style|@import/i.test(r.cssText)) continue;
        if (r instanceof CSSKeyframesRule) frames.set(r.name, r.cssText);
        else if (r instanceof CSSStyleRule) { if (fits(r.selectorText)) s += `${full(r.cssText, base)}\n`; }
        else if (r.cssRules) { const inner = walk(r.cssRules, base); if (inner) s += r.conditionText !== undefined ? `${r instanceof CSSMediaRule ? '@media' : r instanceof CSSSupportsRule ? '@supports' : '@container'} ${r.conditionText} {\n${inner}}\n` : inner; }
      }
      return s;
    };
    for (const s of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      const o = s.ownerNode;
      if (s.disabled || (o && (o.tagName === 'LINK' ? links.has(s.href) : came.has(o.textContent.trim()) && o.textContent.trim()))) continue;
      try { const t = walk(s.cssRules, s.href || document.baseURI); if (t) out.push(s.media?.mediaText ? `@media ${s.media.mediaText} {\n${t}}\n` : t); } catch { /* a sheet of another address that may not be read */ }
    }
    let text = out.join('');
    for (const [name, css] of frames) if (new RegExp(`animation[^;}]*\\b${name.replace(/[^\w-]/g, '.')}\\b`).test(text)) text += `${css}\n`;
    return text.length > 200000 ? '' : text;
  }

  /** Which of the pieces `added` found are seen at the width the page has now. */
  let pieces = [];
  const stillSeen = () => { const all = squash(document.body.innerText); return pieces.map(p => { if (!p.el.isConnected) return !p.words || all.includes(squash(p.words)); const s = seenIn(p.el); return !!(s.chars || s.pictures); }); };

  /** The addresses pictures have now: each numbered <img> and <source>. */
  function addresses() {
    const out = {};
    const full = (v) => { try { return new URL(v, document.baseURI).href; } catch { return ''; } };
    const fullSet = (v) => String(v || '').split(/,\s+/).map(p => { const m = /^(\S+)([\s\S]*)$/.exec(p.trim()); return m ? full(m[1].replace(/,$/, '')) + m[2] : ''; }).filter(Boolean).join(', ');
    for (const n of document.querySelectorAll(`img[${K}], source[${K}]`)) {
      const src = n.getAttribute('src'), set = n.getAttribute('srcset');
      if (/^blob:/.test(src || '')) continue;
      out[n.getAttribute(K)] = { src: src && !/^data:/.test(src) ? full(src) : '', set: set && !/^data:/.test(set) ? fullSet(set) : '', sizes: n.getAttribute('sizes') || '', now: n.currentSrc && !/^(data|blob):/.test(n.currentSrc) ? n.currentSrc : '' };
    }
    return out;
  }

  /** Sliders: the box, its slides (as numbers) and how wide each stands in it. */
  function sliders() {
    const out = [];
    const ROOT = '.swiper, .swiper-container, .slick-slider, .splide, .flickity-enabled, .owl-carousel.owl-loaded, .glide, .embla, .carousel, [aria-roledescription=carousel]';
    const SLIDE = '.swiper-slide, .slick-slide, .splide__slide, .flickity-slider > *, .owl-item, .glide__slide, .embla__slide, .carousel-item, [aria-roledescription=slide]';
    for (const root of document.querySelectorAll(ROOT)) {
      if (root.parentElement && root.parentElement.closest(ROOT)) continue;
      const slides = [];
      for (const s of root.querySelectorAll(SLIDE)) {
        if (s.parentElement.closest(SLIDE) || CLONE.test(classOf(s))) continue;
        const own = s.hasAttribute(K) ? s : s.querySelector(`[${K}]`);
        if (own && !slides.some(x => x.k === own.getAttribute(K))) slides.push({ k: own.getAttribute(K), box: s.getBoundingClientRect() });
      }
      if (slides.length < 2) continue;
      const box = root.getBoundingClientRect();
      if (box.width < 40 || box.height < 20) continue;
      const w = slides[0].box.width || box.width, room = root.clientWidth || box.width;
      const tall = slides.every(s => Math.abs(s.box.left - slides[0].box.left) < 3) && slides.some(s => s.box.top - slides[0].box.top > 10);
      out.push({ slides: slides.map(s => s.k), width: Math.round(w), room: Math.round(room), gap: slides[1].box.left > slides[0].box.right ? Math.min(200, Math.round(slides[1].box.left - slides[0].box.right)) : 0, tall });
    }
    return out;
  }

  /** The button that opens this part and has a name of its own, as a tab has; or null. The dots of a slider point at its slides too, and have a number or nothing on them. */
  function calledBy(el) {
    if (!el.id) return null;
    const all = document.querySelectorAll(['aria-controls="', 'data-bs-target="#', 'data-target="#', 'href="#'].map(q => `[${q}${CSS.escape(el.id)}"]`).join());
    return [...all].find(t => !el.contains(t) && !t.contains(el) && t.textContent.replace(/\b(go to|slide|page|item|review|testimonial|of|number)\b/gi, '').replace(/[\d\s.,:/%-]+/g, '').length > 1) || null;
  }

  /**
   * Press each part that opens something on the page itself (an accordion, a
   * tab) and note what it opened. Menus, dialogs, links to other pages and
   * anything in a form are not pressed.
   */
  async function openers({ most = 120, time = 12000, but = [] } = {}) {
    const stop = Date.now() + time, out = [];
    const shown = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.height > 4 && r.width > 4 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: false }); };
    const reads = (el) => squash(el.innerText).length;
    const byId = (id) => { try { return id ? document.getElementById(id) : null; } catch { return null; } };
    const target = (t) => {
      const named = t.getAttribute('aria-controls') || (t.getAttribute('data-bs-target') || t.getAttribute('data-target') || '').replace(/^#/, '') || (/^#./.test(t.getAttribute('href') || '') ? t.getAttribute('href').slice(1) : '');
      return byId(named.split(/\s+/)[0]);
    };
    const floats = (el) => { for (let e = el; e && !isBig(e); e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; };
    // (a question may stand in the <header> of its own article: only the page's header is a menu's)
    const inHeader = (t) => { const h = t.closest('header'); return !!h && !h.parentElement.closest('article, section, main, li'); };
    const barred = (t) => !shown(t) || floats(t) || inHeader(t) || t.closest('nav, [role=navigation], [role=menubar], [role=menu], form, dialog, [role=dialog], [data-kiln-menu-toggle]') || isNotice(t)
      || /menu|dialog|listbox|true/.test(t.getAttribute('aria-haspopup') || '') || (t.tagName === 'A' && !/^(#|javascript:|$)/i.test(t.getAttribute('href') || '')) || (!!t.form && /submit/i.test(t.type || ''));
    const list = [];
    for (const t of document.querySelectorAll('[role=tab], [aria-expanded=false], [data-toggle=collapse], [data-bs-toggle=collapse], [data-toggle=tab], [data-bs-toggle=tab]')) if (!barred(t)) list.push({ t, p: target(t), tab: t.matches('[role=tab], [data-toggle=tab], [data-bs-toggle=tab]') });
    // tabs that say so nowhere: parts beside each other, each with a button that names it, and one of them shows
    for (const box of new Set([...document.body.querySelectorAll('[id]')].map(e => e.parentElement))) {
      const l = [...box.children].map(p => ({ t: calledBy(p), p })).filter(x => x.t);
      if (l.length > 1 && l.filter(x => shown(x.p)).length === 1) for (const x of l) if (list.length < most && !barred(x.t) && !list.some(y => y.t === x.t || y.p === x.p)) list.push({ ...x, tab: true });
    }
    // no word of what opens what: a hidden part with words in it, right after something that can be pressed
    for (const p of document.body.querySelectorAll(`[${K}]`)) {
      if (list.length >= most) break;
      const t = p.previousElementSibling;
      if (!t || SKIP.has(p.tagName) || shown(p) || squash(p.textContent).length < 15 || barred(t) || !squash(t.textContent) || squash(t.textContent).length > 200) continue;
      if (list.some(x => x.p === p || t.contains(x.t) || x.t.contains(t))) continue;
      if (getComputedStyle(t).cursor === 'pointer' || t.querySelector('button, [role=button]')) list.push({ t: t.querySelector('button, [role=button]') || t, p, tab: false });
    }
    const go = (t) => { for (const e of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) t.dispatchEvent(new (e.startsWith('p') ? PointerEvent : MouseEvent)(e, { bubbles: true, cancelable: true, view: window, button: 0 })); };
    const where = location.href.split('#')[0];
    const num = (el) => (el ? el.getAttribute(K) : null);
    const classes = (els) => new Map(els.map(e => [e, classOf(e)]));
    // the tab that is open when the page comes is looked at first, before a press shuts it
    const isOn = (x) => (x.tab && (x.t.getAttribute('aria-selected') === 'true' || shown(x.p)) ? 1 : 0), lit = new Map();
    list.sort((a, b) => isOn(b) - isOn(a));
    // the tabs that take turns: those of one list, or, where no list says so, of the nearest box that holds another tab
    const boxes = new Map();
    const groupOf = (t) => {
      let g = t.closest('[role=tablist], ul, .nav, .tabs');
      if (!g) for (g = t.parentElement; g && !list.some(x => x.tab && x.t !== t && x.p !== target(t) && g.contains(x.t)); g = g.parentElement);
      if (!g) return 'g';
      if (num(g) !== null) return num(g);
      if (!boxes.has(g)) boxes.set(g, `b${boxes.size + 1}`);
      return boxes.get(g);
    };
    // every other button of the same part: one row of titles for computers and another for phones
    const twins = (t, p) => list.filter(x => x.t !== t && x.p && x.p === p && num(x.t) !== null).map(x => num(x.t)).concat(p && p.id ? [...document.querySelectorAll(`[aria-controls="${CSS.escape(p.id)}"]`)].filter(x => x !== t && num(x) !== null).map(num) : []).filter((k, i, a) => a.indexOf(k) === i);
    let tried = 0;
    for (const { t, p, tab } of list.slice(0, most)) {
      if (Date.now() > stop || location.href.split('#')[0] !== where) break;
      tried++;
      if (num(t) === null || (p && but.includes(num(p)))) continue;
      const group = tab ? t.closest('[role=tablist], ul, .nav, .tabs') : null, gid = tab ? groupOf(t) : '';
      if (tab && (t.getAttribute('aria-selected') === 'true' || shown(p))) {
        if (p && num(p) === null || !p) continue;
        const o = { t: num(t), p: num(p), tab: true, group: gid, on: true, also: twins(t, p), swaps: [] }, els = [t, ...t.querySelectorAll('*'), ...(t.parentElement !== group ? [t.parentElement] : []), p].filter(e => num(e) !== null);
        out.push(o);
        if (!lit.has(o.group)) lit.set(o.group, { o, was: classes(els) });
        continue;
      }
      if (p && shown(p)) continue;
      const item = p ? (() => { let a = t.parentElement; while (a && !a.contains(p)) a = a.parentElement; return a && list.filter(x => a.contains(x.t)).length === 1 && !isBig(a) ? a : null; })() : null;
      const chain = []; if (p) for (let a = p; a && a !== item && !a.contains(t); a = a.parentElement) chain.push(a);
      const watch = [t, ...t.querySelectorAll('*'), ...chain, ...(item ? [item] : [])].filter(e => num(e) !== null);
      const was = classes(watch);
      go(t);
      let panel = p;
      for (let i = 0; i < 6; i++) { await sleep(70); finish(); panel = target(t) || p; if (shown(panel) && reads(panel) > 1) break; }
      if (!panel || !shown(panel) || reads(panel) < 2 || panel.contains(t) || floats(panel)) continue;
      const outer = num(panel) !== null ? panel : null, first = tab && lit.get(gid);
      // what the open tab looks like once another is pressed
      if (first && !first.o.swaps.length) first.o.swaps = [...first.was].filter(([e, c]) => classOf(e) !== c).map(([e]) => ({ k: num(e), cls: classOf(e) }));
      const fresh = outer && !panel.querySelector(`[${K}]`) && panel.children.length ? piece(panel, true) : '';
      if (outer) out.push({ t: num(t), p: num(panel), tab, group: gid, on: false, also: twins(t, panel), display: getComputedStyle(panel).display, fresh, words: squash(panel.innerText).slice(0, 80),
        swaps: watch.filter(e => classOf(e) !== was.get(e)).map(e => ({ k: num(e), cls: classOf(e) })) });
      if (!tab) { go(t); await sleep(40); }
    }
    // what was found and not pressed, for want of time or because there were too many
    if (list.length > tried) out.push({ rest: list.length - tried });
    return out;
  }

  /** The numbered part that lies over most of the window at the top of the page (a loading screen), or null. */
  function cover() {
    const n = new Map(), W = innerWidth, H = innerHeight;
    for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const y of [0.15, 0.4, 0.6, 0.85]) {
      let e = document.elementFromPoint(W * x, H * y), at = null;
      for (; e && !isBig(e); e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'absolute') { const r = e.getBoundingClientRect(); if (r.width * r.height >= W * H * 0.6) at = e; } }
      if (at) n.set(at, (n.get(at) || 0) + 1);
    }
    const [e, c] = [...n].sort((a, b) => b[1] - a[1])[0] || [];
    return e && c >= 15 ? e.getAttribute(K) : null;
  }

  /** What the page's script has written on these parts: { k: { cls, style, data } }. */
  function wrote(ks) {
    const out = {};
    for (const k of ks) { const e = document.querySelector(`[data-kx="${k}"]`); if (e) out[k] = { cls: classOf(e), style: e.getAttribute('style') || '', data: dataOf(e) }; }
    return out;
  }
  window.__kilnSeen = { askedFor, wrote, tour, scan, told, pair, pairFirst, added, addresses, sliders, calledBy, openers, cover, stillSeen, piece, clear: () => best.clear(), help: { finish, clippedAway, squash, isBig, isNotice, CLONE } };
}

// ─── what is missing, and why ────────────────────────────────────────────────

/** A part a visitor saw on the original: words, a picture or a background, not in a notice or a floating box. */
const isContent = (v) => !!v && v.see === 2 && !v.out && (v.chars > 0 || !!v.kind || (!!v.bg && v.box[2] >= 40 && v.box[3] >= 40));
const flat = (t) => { if (!t) return true; const m = /^matrix\(([^)]*)\)$/.exec(t); if (!m) return false; const v = m[1].split(',').map(Number); return Math.abs(v[0] - 1) < 0.02 && Math.abs(v[3] - 1) < 0.02 && Math.abs(v[1]) < 0.02 && Math.abs(v[2]) < 0.02 && Math.abs(v[4]) < 3 && Math.abs(v[5]) < 3; };

/** Shown for a moment, while another part now stands in the same place: a slide that has passed. */
function passed(k, orig, tree) {
  const v = orig[k];
  if (!v || v.end >= v.see) return false;
  const [x, y, w, h] = v.box;
  return (tree.get(tree.get(k)?.parent)?.kids || []).some(s => {
    const o = orig[s];
    if (s === k || !o || o.end < 1 || o.full < 0.5) return false;
    const [a, b, c, d] = o.box;
    const over = Math.max(0, Math.min(x + w, a + c) - Math.max(x, a)) * Math.max(0, Math.min(y + h, b + d) - Math.max(y, b));
    return w * h > 0 && over / (w * h) > 0.5;
  });
}

/**
 * The parts a visitor saw on the original and does not see on the copy, at one
 * width: [{ k, why }]. why is 'hidden' (it is there and hidden), 'picture'
 * (its picture is missing or a stand-in), 'cut' (outside the edge of a box or
 * of the page) or 'gone' (not in the copy at all).
 */
export function lostParts(orig, copy, tree) {
  const out = [];
  for (const [k, o] of Object.entries(orig)) {
    if (!isContent(o)) continue;
    const c = copy[k];
    if (c && c.see === 2) {
      if (o.kind === 'picture' && o.nw > 60 && c.nw && c.nw * 4 <= o.nw && o.box[2] > c.nw * 1.5) out.push({ k, why: 'picture' });
      else if (o.bg && !c.bg && o.box[2] >= 40 && o.box[3] >= 40) out.push({ k, why: 'picture' });
      continue;
    }
    // Words a script of the old site wrote straight into the part (an address hidden from robots) stand in the copy in an element inside it.
    if (c && !c.chars && o.chars && !o.kind && !(o.bg && !c.bg) && packed(wordsInside(k, copy, tree)).includes(packed(o.words)) && !packed(wordsInside(k, orig, tree)).includes(packed(o.words))) continue;
    let up = k, gone = false;
    for (; up; up = tree.get(up)?.parent) if (passed(up, orig, tree)) { gone = true; break; }
    if (gone) continue;
    if (!c) out.push({ k, why: tree.has(k) && hiderOf(k, copy, tree) ? 'hidden' : 'gone' });
    // a box with nothing in it but the picture a script would have put behind it
    else if (!o.kind && !o.chars && o.bg && !c.bg && !hiderOf(k, copy, tree)) out.push({ k, why: 'picture' });
    else if (o.kind && c.nw <= 1 && (c.see === 1 || !hiderOf(k, copy, tree))) out.push({ k, why: 'picture' });
    else out.push({ k, why: c.see === 1 ? 'cut' : 'hidden' });
  }
  return out;
}
const packed = (s) => String(s || '').replace(/\s+/g, '');
const wordsInside = (k, parts, tree) => (tree.get(k)?.kids || []).map(x => `${parts[x]?.see === 2 ? parts[x].words : ''}${wordsInside(x, parts, tree)}`).join('');
const hiderOf = (k, copy, tree) => { for (let up = k; up; up = tree.get(up)?.parent) if (copy[up]?.off?.length) return up; return null; };

/** The element that hides each lost part: itself or something it is in, hidden in the copy in a way it is not in the original. Map of number → the ways. */
export function causesOf(lost, orig, copy, tree) {
  const out = new Map();
  for (const { k, why } of lost) {
    if (why === 'gone') continue;
    for (let up = k; up; up = tree.get(up)?.parent) {
      const o = orig[up], c = copy[up];
      if (!o || !c) continue;
      const ways = (c.off || []).filter(w => !(o.off || []).includes(w));
      // moved out of sight: over the edge of the page in the copy, inside it in the original
      if (why === 'cut' && !flat(c.transform) && c.transform !== o.transform) ways.push('transform');
      if (ways.length) out.set(up, [...new Set([...(out.get(up) || []), ...ways])]);
    }
  }
  return out;
}

/** Parts that show in both and are not at rest in the copy: half faded, or still where their animation starts. */
export function unsettled(orig, copy, tree) {
  const out = new Map();
  for (const [k, o] of Object.entries(orig)) {
    const c = copy[k], s = tree.get(k);
    if (!c || !s || o.out || o.see < 1 || c.see < 1 || o.end < 1 || (o.cls === s.cls && o.style === s.style)) continue;
    const ways = [];
    if (o.op - c.op > 0.2 && o.op > 0.5) ways.push('opacity');
    if (flat(o.transform) && !flat(c.transform)) ways.push('transform');
    if (ways.length) out.set(k, ways);
  }
  return out;
}

const styleText = (m) => [...m].map(([k, v]) => `${k}: ${v}`).join('; ');
const HIDING = ['opacity', 'visibility', 'transform', 'translate', 'scale', 'rotate', 'clip-path', 'clip', 'filter', 'display', 'max-height', 'content-visibility', '-webkit-transform'];

/**
 * First try: leave the part the way the script left it. The classes the
 * script put on and took off, the hiding declarations it changed in the part's
 * own style, and the hidden attribute. null when the script changed none of
 * them on this part (it changed something around it).
 */
export function replayOf(live, was) {
  const clean = (s) => s.split(/\s+/).filter(Boolean);
  const before = clean(was.cls), after = clean(live.cls).filter(c => !/clone|duplicate/i.test(c));
  const add = after.filter(c => !before.includes(c)), off = before.filter(c => !after.includes(c));
  const a = parseStyle(was.style), b = parseStyle(live.style), style = {};
  for (const p of HIDING) if ((a.get(p) || '') !== (b.get(p) || '')) style[p] = b.has(p) ? b.get(p) : null;
  const unhide = was.hidden && !live.hid;
  return add.length || off.length || Object.keys(style).length || unhide ? { add, off, style, unhide } : null;
}

const SHAPE = ['position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'min-height', 'padding', 'padding-top', 'padding-bottom', 'margin-left', 'margin-right', 'aspect-ratio', 'object-fit', 'object-position', 'overflow', 'flex', 'flex-basis'];
/**
 * The shape a script gave a part in its own style: a picture's box kept at two
 * thirds of its width, a picture stretched over its box. Only what holds at
 * every width (shares and words, no pixels), as { property: value }.
 */
export function shapeOf(live, was) {
  const a = parseStyle(was.style), b = parseStyle(live.style), out = {};
  for (const p of SHAPE) if (b.has(p) && b.get(p) !== a.get(p) && !/[1-9][\d.]*(px|vh|dvh|svh|em|rem)|var\(|calc\(/.test(b.get(p))) out[p] = b.get(p);
  return out;
}
const otherSize = (o, c) => [2, 3].some(i => Math.abs(o.box[i] - c.box[i]) > Math.max(6, o.box[i] * 0.03));

/** For the small script: from the top of the page on, however far it is pulled down. */
const ALWAYS = -100000;
/** Names that tell what a part is doing just now, not how wide the page is. */
const DOING = /active|open|current|select|hover|focus|scroll|stick|clone|duplicate|load|ready|animat|visible|shown?|in-?view|lazy|slide|swiper|slick|expand|collaps/i;
/** Between a phone (390) and a computer (1440) the old page is asked again what its script has written there: what fits a computer is too wide for a tablet. */
const BETWEEN = [800, 1024, 1280], FROM = [0, 768, 1024, 1280, 1440];
/** What one part says at each of the five widths, the phone first; where nobody asked in between, a computer's holds from 768 pixels on. */
const fiveOf = (orig, k) => { const wide = orig.wide.parts[k], b = orig.between; return [b?.[NARROW.width] ? b[NARROW.width][k] || {} : orig.narrow.parts[k], ...BETWEEN.map(w => (b ? b[w]?.[k] || {} : wide)), wide]; };
/** One value for each width, undefined where there is none → [{ w, v }]: from where to where each holds. w '' for every width, 'narrow', 'wide', or "1024-1199", "1200-". */
export function spansOf(values) {
  const out = [];
  for (let i = 0; i < 5; i++) {
    if (values[i] === undefined) continue;
    let e = i; while (e < 4 && values[e + 1] === values[i]) e++;
    out.push({ v: values[i], w: i === 0 ? (e === 4 ? '' : e === 0 ? 'narrow' : `0-${FROM[e + 1] - 1}`) : e === 4 ? (i === 1 ? 'wide' : `${FROM[i]}-`) : `${FROM[i]}-${FROM[e + 1] - 1}` });
    i = e;
  }
  return out;
}
/** [{ k, w, name, v }] → [{ k, w, [as]: { name: v } }]: what one part is told at one width, together. */
const gathered = (l, as) => { const by = new Map(); for (const { k, w, name, v } of l) { const key = `${k}|${w}`; if (!by.has(key)) by.set(key, { k, w, [as]: {} }); by.get(key)[as][name] = v; } return [...by.values()]; };
/**
 * The classes the old site's script gives its parts at some widths only (a
 * phone style that waits for "sqs-narrow-width", "is-mobile"): [{ k, w, c }].
 */
export function widthClasses(orig, tree) {
  const out = [], all = (v) => String(v || '').split(/\s+/).filter(Boolean);
  for (const [k, own] of tree) {
    const a = orig.wide.parts[k], b = orig.narrow.parts[k];
    if (!a || !b || a.cls === b.cls) continue;
    const at = fiveOf(orig, k).map(o => new Set(all(o?.cls))), first = new Set(all(own.cls));
    for (const c of new Set(at.flatMap(s => [...s]))) if (!first.has(c) && !(at[0].has(c) && at[4].has(c)) && !DOING.test(c)) for (const { w } of spansOf(at.map(s => (s.has(c) ? 1 : undefined)))) out.push({ k, w, c });
  }
  return new Set(out.map(x => x.c)).size > 16 ? [] : out;
}
/** Classes a script gave a part, and that it kept when the window was made narrower: [{ k, c }]. It may have asked for the width once, as the page came. */
export function keptClasses(orig, tree) {
  const out = [], all = (v) => String(v || '').split(/\s+/).filter(Boolean);
  for (const [k, own] of tree) {
    const a = orig.wide.parts[k], b = orig.narrow.parts[k];
    if (!a || !b || a.cls === own.cls) continue;
    const first = new Set(all(own.cls)), low = new Set(all(b.cls));
    for (const c of all(a.cls)) if (!first.has(c) && low.has(c) && !DOING.test(c)) out.push({ k: String(k), c });
  }
  return out.slice(0, 300);
}
/**
 * The settings the old site's script writes on its parts: what the style sheet
 * reckons with ("--text-size: 26.6%") and how many stand beside each other
 * ("grid-template-columns: repeat(3, 1fr)"): [{ k, w, d }], w '' where all widths
 * have the same. A length in pixels that differs from width to width is left
 * out: it was reckoned for that one window.
 */
export function wroteSettings(orig, tree) {
  const out = [], length = (v) => /\d(px|r?em|vh|vw)\b/.test(v || ''), of = (style) => new Map([...String(style || '').matchAll(/(?:^|;)\s*(--[\w-]+|grid(?:-[a-z]+)*|(?:column-|row-)?gap|columns|column-count|flex-(?:direction|wrap|flow)|justify-content|align-items|order)\s*:\s*([^;"{}<>]+)/g)].map(m => [m[1], m[2].trim()]));
  for (const [k, was] of tree) {
    const a = orig.wide.parts[k], b = orig.narrow.parts[k];
    if ((!a || a.style === was.style) && (!b || b.style === was.style)) continue;
    const own = of(was.style), five = fiveOf(orig, k).map(o => o && of(o.style)), at = b ? five : five.map(m => m || five[4]);
    for (const name of new Set(at.flatMap(m => (m ? [...m.keys()] : [])))) {
      let v = at.map(m => m?.get(name));
      if (v.every(x => x === v[0])) {
        // a length that the style sheet reckons with and that a phone has too may be left from the wide window: not for the phone
        if (v[0] !== own.get(name)) out.push({ k, w: /^--/.test(name) && length(v[0]) ? 'wide' : '', name, v: v[0] });
      } else if (!v.some(length)) for (const s of spansOf(v)) if (s.v !== own.get(name)) out.push({ k, w: s.w, name, v: s.v });
    }
  }
  return gathered(out, 'd');
}
const share = (a, b) => (Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))) / Math.max(1, Math.min(a[2] * a[3], b[2] * b[3]));
/** How much of these boxes lies on the one before or after it, 0 to 1. */
const heaped = (boxes) => { let n = 0; boxes.forEach((b, i) => { if ([boxes[i - 1], boxes[i + 1]].some(x => x && share(b, x) > 0.4)) n++; }); return boxes.length ? n / boxes.length : 0; };
/**
 * Parts the old site's script gave each its place (a gallery laid like
 * bricks), which lie on one another in the copy: [{ p, w, kids, from, to }].
 */
export function heapsOf(orig, copy, tree, not = new Set()) {
  // (one whose size the script wrote too has none left in the copy)
  const out = [], sunk = (b) => Math.min(b[2], b[3]) < 4;
  for (const w of WIDTHS) for (const [p, v] of tree) {
    if (v.kids.length < 2 || not.has(p)) continue;
    const o = orig[w].parts, c = copy[w].parts, kids = v.kids.filter(k => o[k] && c[k] && !not.has(k) && !o[k].out && o[k].see && o[k].full > 0.15 && Math.min(o[k].box[2], o[k].box[3]) > 24 && (sunk(c[k].box) || (c[k].see && Math.min(c[k].box[2], c[k].box[3]) > 24)));
    if (kids.length < 2 || kids.length > 200 || !o[p] || o[p].box[2] < 60) continue;
    const from = kids.map(k => o[k].box), to = kids.map(k => c[k].box);
    const stand = to.filter(b => !sunk(b));
    if (heaped(from) > 0 || (heaped(stand) * stand.length + (to.length - stand.length > 1 ? to.length - stand.length : 0)) / to.length < 0.6 || o[p].box[3] < 24) continue;
    out.push({ p, w, kids, from, to });
  }
  return out;
}
/** The rules that let such parts stand in as many columns as they stood in, whatever the width of the window: Map of number → declarations. */
export function spreadOf({ p, kids, from }, box, parts) {
  const [x, , W] = box, near = (a, b) => Math.abs(a - b) < 9, lefts = [], pct = (n) => `${Math.floor(n / W * 10000) / 100}%`;
  for (const b of from) if (!lefts.some(l => near(l, b[0]))) lefts.push(b[0]);
  const wide = from.map(b => b[2]), even = Math.max(...wide) - Math.min(...wide) < Math.max(9, W * 0.03), n = lefts.length, out = new Map();
  let gx = Infinity, gy = Infinity;
  for (const a of from) for (const b of from) {
    if (a === b) continue;
    if (b[0] >= a[0] + a[2] - 2 && Math.min(a[1] + a[3], b[1] + b[3]) > Math.max(a[1], b[1])) gx = Math.min(gx, Math.max(0, b[0] - a[0] - a[2]));
    if (b[1] >= a[1] + a[3] - 2 && Math.min(a[0] + a[2], b[0] + b[2]) > Math.max(a[0], b[0])) gy = Math.min(gy, Math.max(0, b[1] - a[1] - a[3]));
  }
  gx = gx === Infinity ? 0 : gx; gy = Math.round(gy === Infinity ? gx : gy);
  const still = { position: 'relative', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto', transform: 'none', height: 'auto', float: 'none', 'max-width': 'none' };
  const row = (b) => from.filter(a => near(a[1], b[1])), bricks = even && n > 1 && from.some(b => row(b).some(a => Math.abs(a[3] - b[3]) > Math.max(12, b[3] * 0.15)));
  const pictures = kids.filter(k => parts.some(x => x.k === k && x.picture)).length * 2 > kids.length;
  if (bricks && pictures) {
    out.set(p, { display: 'block', height: 'auto', columns: String(n), 'column-gap': pct(gx) });
    for (const k of kids) out.set(k, { ...still, display: 'block', width: '100%', margin: `0 0 ${gy}px`, 'break-inside': 'avoid' });
    return out;
  }
  const left = Math.min(...from.map(b => b[0])) - x, right = x + W - Math.max(...from.map(b => b[0] + b[2]));
  out.set(p, { display: 'flex', 'flex-flow': 'row wrap', 'align-items': 'flex-start', 'justify-content': left > W * 0.04 && Math.abs(left - right) < W * 0.04 ? 'center' : 'flex-start', height: 'auto', gap: `${gy}px ${pct(gx)}` });
  kids.forEach((k, i) => out.set(k, { ...still, flex: '0 0 auto', width: pct(even ? Math.min(from[i][2], (W - gx * (n - 1)) / n) : from[i][2]), margin: '0' }));
  return out;
}

/** The data attributes the old site's script writes where the style sheet asks for them ("data-gallery-images: 3"): [{ k, w, set }], w '' where all widths have the same. */
export function wroteData(orig, tree, asked = []) {
  const out = [], names = new Set(asked);
  if (names.size) for (const [k, was] of tree) {
    const five = fiveOf(orig, k).map(o => o && (o.data || {})), at = five[0] ? five : five.map(d => d || five[4]);
    for (const name of new Set(at.flatMap(d => Object.keys(d || {})))) if (names.has(name)) for (const { w, v } of spansOf(at.map(d => d?.[name]))) if (v !== was.data?.[name] && !DOING.test(`${name} ${v}`)) out.push({ k, w, name, v });
  }
  const all = gathered(out, 'set');
  return all.length > 400 ? [] : all;
}
/** How far the parts of a copy are from as wide, and their words from as large, as they were: the sum of the shares by which they differ, over both widths. */
export function offLook(orig, copy) {
  let d = 0;
  for (const w of WIDTHS) for (const [k, o] of Object.entries(orig[w].parts)) {
    const c = copy[w].parts[k];
    if (!c || o.see !== 2 || c.see !== 2 || o.out) continue;
    const by = Math.abs(o.box[2] - c.box[2]);
    if (o.box[2] >= 20 && by > Math.max(6, o.box[2] * 0.05)) d += Math.min(1, by / Math.max(o.box[2], c.box[2]));
    if (o.fs && c.fs && Math.abs(o.fs - c.fs) > o.fs * 0.1) d += Math.abs(o.fs - c.fs) / Math.max(o.fs, c.fs);
  }
  return d;
}

/** The same for both widths: of the classes, only what the script changed at each of them. */
export function replayBoth(k, orig, was) {
  const at = WIDTHS.map(w => orig[w].parts[k]).filter(Boolean).map(o => replayOf(o, was));
  if (at.length < 2 || !at[0] || !at[1]) return at.length === 1 ? at[0] : null;
  const [a, b] = at, r = { add: a.add.filter(c => b.add.includes(c)), off: a.off.filter(c => b.off.includes(c)), style: { ...b.style, ...a.style }, unhide: a.unhide && b.unhide };
  return r.add.length || r.off.length || Object.keys(r.style).length || r.unhide ? r : null;
}

/** Second try: the declarations that end each way of hiding, with the value the part had on the original. */
export function forceOf(ways, live) {
  const d = {};
  for (const w of ways) {
    if (w === 'opacity') d.opacity = live.op > 0.9 ? '1' : String(Math.round(live.op * 100) / 100);
    if (w === 'visibility') d.visibility = 'visible';
    if (w === 'display') d.display = live.display && live.display !== 'none' ? live.display : 'block';
    if (w === 'content') d['content-visibility'] = 'visible';
    if (w === 'clip') { d['clip-path'] = live.clipPath || 'none'; d.clip = 'auto'; }
    if (w === 'filter') d.filter = live.filter || 'none';
    if (w === 'transform') d.transform = flat(live.transform) ? 'none' : live.transform;
    if (w === 'size') { d.height = 'auto'; d['max-height'] = 'none'; d['min-height'] = 'fit-content'; d.overflow = 'visible'; if (live.box[2] >= 4) d['max-width'] = 'none'; }
  }
  // an animation that waits for a script would hold the part at its first frame
  if (Object.keys(d).length) { d.animation = 'none'; if ((ways.includes('opacity') || ways.includes('transform')) && d.transform === undefined && flat(live.transform)) d.transform = 'none'; }
  return d;
}

// ─── the added style sheet ───────────────────────────────────────────────────

/** The rules the copy needs, each once however many parts and pages use it. */
export function newRules() {
  const ids = new Map();
  return {
    /** The name of the rule with these declarations, for every width or for 'wide' or 'narrow' only. */
    name(decls, only = '') {
      const text = Object.entries(decls).map(([p, v]) => `  ${p}: ${v} !important;`).join('\n');
      const key = `${only}|${text}`;
      if (!ids.has(key)) ids.set(key, { id: `s${ids.size + 1}`, only, text });
      return ids.get(key).id;
    },
    get size() { return ids.size; },
    /** The rules as a style sheet; `use` (a Set of names) leaves out the ones no page uses. */
    css(use = null) {
      const out = [];
      for (const r of ids.values()) {
        if (use && !use.has(r.id)) continue;
        const rule = `[data-kiln-shown~="${r.id}"] {\n${r.text}\n}`;
        const [from, to] = r.only === 'narrow' ? [0, 767] : r.only === 'wide' ? [768, 0] : r.only.split('-').map(Number);
        out.push(r.only ? `@media ${[from && `(min-width: ${from}px)`, to && `(max-width: ${to}.98px)`].filter(Boolean).join(' and ')} {\n${rule}\n}` : rule);
      }
      return out.length ? `/* Parts one of the old site's scripts showed, found by opening the old page and this copy side by side. */\n${out.join('\n')}\n` : '';
    },
  };
}

/** What opens and closes tabs and accordions in the copy (assets/kiln-open.js), and the style it needs. */
export const OPEN_SHIM = `/* Kiln: opens and closes the tabs and accordions of a page copied by "kiln rescue". */
(function () {
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function isTab(t) { return t.hasAttribute('data-kiln-tab-of'); }
  function set(t, open) {
    var key = t.getAttribute('data-kiln-opens');
    if ((t.getAttribute('data-kiln-is-open') === 'yes') === open) return;
    // one part can have two buttons, one for computers and one for phones: both know
    all('[data-kiln-opens="' + key + '"]').forEach(function (b) {
      b.setAttribute('data-kiln-is-open', open ? 'yes' : 'no');
      b.setAttribute(isTab(b) ? 'aria-selected' : 'aria-expanded', String(open));
    });
    all('[data-kiln-panel="' + key + '"]').forEach(function (p) {
      if (open) { p.setAttribute('data-kiln-open', ''); p.removeAttribute('data-kiln-shut'); }
      else { p.removeAttribute('data-kiln-open'); if (isTab(t)) p.setAttribute('data-kiln-shut', ''); }
    });
    all('[data-kiln-swap-for="' + key + '"]').forEach(function (e) {
      var now = e.getAttribute('class') || '';
      e.setAttribute('class', e.getAttribute('data-kiln-swap') || '');
      e.setAttribute('data-kiln-swap', now);
    });
  }
  function press(t) {
    if (!isTab(t)) { set(t, t.getAttribute('data-kiln-is-open') !== 'yes'); return; }
    all('[data-kiln-tab-of="' + t.getAttribute('data-kiln-tab-of') + '"]').forEach(function (o) { if (o.getAttribute('data-kiln-opens') !== t.getAttribute('data-kiln-opens')) set(o, false); });
    set(t, true);
  }
  function plain(t) { return !/^(A|BUTTON|SUMMARY|INPUT)$/.test(t.tagName); }
  all('[data-kiln-opens]').forEach(function (t) {
    if (plain(t)) { if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '0'); if (!t.hasAttribute('role')) t.setAttribute('role', 'button'); }
  });
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest && ev.target.closest('[data-kiln-opens]');
    var a = t && ev.target.closest('a[href]');   // a link of its own inside the title leads where it says
    if (a && a !== t && t.contains(a) && !/^(#|javascript:|$)/i.test(a.getAttribute('href') || '')) return;
    if (t) { ev.preventDefault(); press(t); }
  });
  document.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if ((ev.key === 'Enter' || ev.key === ' ') && t && t.matches && t.matches('[data-kiln-opens]') && plain(t)) { ev.preventDefault(); press(t); }
  });
})();
` + MOVE_SHIM;
export const OPEN_CSS = `/* Tabs and accordions: what assets/kiln-open.js opens and closes. */
[data-kiln-panel][data-kiln-open] {
  display: var(--kiln-as, block) !important;
  visibility: visible !important;
  opacity: 1 !important;
  height: auto !important;
  max-height: none !important;
  min-height: fit-content !important;
  overflow: visible !important;
  transform: none !important;
  clip-path: none !important;
  content-visibility: visible !important;
  grid-template-rows: none !important;
}
[data-kiln-panel][data-kiln-shut] { display: none !important; }
`;

// ─── changing the page ───────────────────────────────────────────────────────

const newChanges = () => ({ replay: new Map(), force: new Map(), pictures: new Map(), backs: new Map(), moves: [], fills: [], made: [], drop: new Set(), opens: [], never: new Set(), rows: [], swaps: [], bars: new Map(), script: false, look: '' });
const isEmpty = (c) => !c.rows.length && !c.swaps.length && !c.bars.size && !c.replay.size && !c.force.size && !c.pictures.size && !c.backs.size && !c.moves.length && !c.fills.length && !c.made.length && !c.drop.size && !c.opens.length;

/** A page of the copy with the style and the script its phone menu needs, as rescue.mjs wireKiln writes them. */
const withMenu = (html) => (/assets\/kiln-menu\.js/.test(html) ? html : html.replace(/<\/head>/i, () => `${MENU_STYLE}</head>`).replace(/<\/body>(?![\s\S]*<\/body>)/i, () => '<script src="/assets/kiln-menu.js" defer></script></body>'));

/** The same for the script that opens tabs, turns the header and moves the rows. */
const withOpen = (html) => (/assets\/kiln-open\.js/.test(html) ? html : html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => '<script src="/assets/kiln-open.js" defer></script></body>'));
/** Does a page with these changes need that script? */
const usesScript = (c) => c.opens.length > 0 || (c.script && (c.bars.size > 0 || c.rows.some(r => r.goes.length > 0)));

/** The numbered page with the changes made in it. Addresses are written in full: cleaning the page turns them into the copy's own. */
export function changePage(stamped, ch) {
  const doc = parse(String(stamped)), by = new Map();
  walk(doc, n => { const k = n.attrs && getAttr(n, STAMP); if (k !== undefined && k !== null) by.set(k, n); });
  const cut = (n) => { const kids = n.parentNode?.childNodes, i = kids ? kids.indexOf(n) : -1; if (i >= 0) kids.splice(i, 1); };
  const replay = (n, r) => {
    const cls = (getAttr(n, 'class') || '').split(/\s+/).filter(c => c && !r.off.includes(c));
    for (const c of r.add) if (!cls.includes(c)) cls.push(c);
    if (r.add.length || r.off.some(c => (getAttr(n, 'class') || '').split(/\s+/).includes(c))) { if (cls.length) putAttr(n, 'class', cls.join(' ')); else dropAttr(n, 'class'); }
    if (r.unhide) dropAttr(n, 'hidden');
    if (Object.keys(r.style).length) {
      const st = parseStyle(getAttr(n, 'style'));
      for (const [p, v] of Object.entries(r.style)) { if (v === null) st.delete(p); else st.set(p, v); }
      if (st.size) putAttr(n, 'style', styleText(st)); else dropAttr(n, 'style');
    }
  };
  for (const [k, r] of ch.replay) { const n = by.get(k); if (n) replay(n, r); }
  // a header stands as it does at the top of the old page; what changes further down is written on it below (changeMoves)
  for (const [k, l] of ch.bars || []) {
    const n = by.get(k), top = topOf(l);
    if (!n) continue;
    replay(n, top);
    for (const [p, v] of Object.entries(top.set)) if (/^(data|aria)-/.test(p)) { if (v === null) dropAttr(n, p); else putAttr(n, p, v); }
  }
  for (const [k, p] of ch.pictures) {
    const n = by.get(k);
    if (!n) continue;
    if (p.src) putAttr(n, 'src', p.src);
    if (p.set) putAttr(n, 'srcset', p.set); else if (p.src && getAttr(n, 'srcset') && /^data:/i.test(getAttr(n, 'srcset').trim())) dropAttr(n, 'srcset');
    if (p.set && p.sizes && p.sizes !== 'auto') putAttr(n, 'sizes', p.sizes);
    // what a lazy loader would look at is now done
    for (const a of ['data-src', 'data-lazy-src', 'data-srcset', 'data-lazy-srcset']) if (getAttr(n, a) !== undefined && (p.src || p.set)) dropAttr(n, a);
  }
  for (const [k, url] of ch.backs) {
    const n = by.get(k);
    if (!n) continue;
    const st = parseStyle(getAttr(n, 'style'));
    st.set('background-image', `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`);
    putAttr(n, 'style', styleText(st));
  }
  for (const m of ch.moves) {
    const n = by.get(m.k), to = by.get(m.to), after = m.after !== null ? by.get(m.after) : null;
    if (!n || !to) continue;
    let inside = false;
    for (let up = to; up; up = up.parentNode) if (up === n) inside = true;
    if (inside) continue;
    cut(n);
    const i = after ? to.childNodes.indexOf(after) : -1;
    to.childNodes.splice(i + 1, 0, n);
    n.parentNode = to;
  }
  const grow = (parent, html, piece = '') => {
    const whole = still(html), kids = whole.childNodes;
    let i = 0;
    if (piece) walk(whole, c => { if (c.tagName && c.attrs && !UNNUMBERED.has(c.tagName)) putAttr(c, STAMP, `${piece}-${i++}`); });
    for (const c of kids) c.parentNode = parent;
    return kids;
  };
  // words straight in the part have no element of their own to be seen by: the part's own number counts for them
  ch.fills.forEach((f, i) => { const n = by.get(f.k); if (n) n.childNodes = grow(n, f.html, `x${i}`); });
  const at = new Map();   // several pieces after the same part keep their order
  for (const [j, m] of ch.made.entries()) {
    const n = by.get(m.k);
    if (!n) continue;
    const spot = `${m.k}/${m.after}`, after = at.get(spot) || (m.after !== null ? by.get(m.after) : null);
    const kids = grow(n, m.html, `y${j}`), i = after ? n.childNodes.indexOf(after) + 1 : 0;
    if (m.shown) for (const c of kids) if (c.attrs) putAttr(c, 'data-kiln-shown', m.shown);
    n.childNodes.splice(i, 0, ...kids);
    if (kids.length) at.set(spot, kids[kids.length - 1]);
  }
  if (ch.look && (ch.fills.length || ch.made.length)) {
    let head = null;
    walk(doc, n => { if (!head && n.tagName === 'head') head = n; });
    if (head) head.childNodes.push({ nodeName: 'style', tagName: 'style', attrs: [{ name: 'data-kiln-look', value: '' }], namespaceURI: head.namespaceURI, parentNode: head, childNodes: [{ nodeName: '#text', value: `\n${ch.look}` }] });
  }
  if (ch.rows?.length || ch.swaps?.length || ch.bars?.size) changeMoves(doc, by, ch, { cut, grow });
  for (const k of ch.drop) { const n = by.get(k); if (n) cut(n); }
  for (const [k, ids] of ch.force) { const n = by.get(k); if (n && ids.length) addShown(n, ids); }
  ch.opens.forEach((o, i) => {
    const t = by.get(o.t), p = by.get(o.p);
    if (!t || !p) return;
    const key = `o${i + 1}`;
    putAttr(t, 'data-kiln-opens', key);
    putAttr(p, 'data-kiln-panel', key);
    if (o.tab) putAttr(t, 'data-kiln-tab-of', `t${o.group}`);
    for (const k of o.also || []) {
      const twin = by.get(k);
      if (!twin || getAttr(twin, 'data-kiln-opens')) continue;
      putAttr(twin, 'data-kiln-opens', key);
      if (o.tab) putAttr(twin, 'data-kiln-tab-of', `t${o.group}`);
      if (o.on) putAttr(twin, 'data-kiln-is-open', 'yes');
    }
    if (o.on) { putAttr(t, 'data-kiln-is-open', 'yes'); putAttr(p, 'data-kiln-open', ''); }
    if (o.fresh) p.childNodes = grow(p, o.fresh);
    if (o.display && !/^(block|none|contents|inline)$/.test(o.display)) { const st = parseStyle(getAttr(p, 'style')); st.set('--kiln-as', o.display); putAttr(p, 'style', styleText(st)); }
    for (const s of o.swaps || []) { const n = by.get(s.k); if (n) { putAttr(n, 'data-kiln-swap-for', key); putAttr(n, 'data-kiln-swap', s.cls); } }
  });
  return serialize(doc);
}

const addShown = (n, ids) => putAttr(n, 'data-kiln-shown', [...new Set([...(getAttr(n, 'data-kiln-shown') || '').split(/\s+/).filter(Boolean), ...ids])].join(' '));
/** The part of changePage for what moves (moves.mjs planMoves, planBars): rows, the arrows beside them, words that took turns, and a header that changes. */
function changeMoves(doc, by, ch, { cut, grow }) {
  const mark = new Map();
  walk(doc, n => { const m = n.attrs && getAttr(n, 'data-kxm'); if (m) mark.set(m, n); });
  const at = (k) => by.get(k) || mark.get(k);
  for (const r of ch.rows || []) {
    const slides = r.slides.map(s => at(s.k)), first = slides[0], up = first?.parentNode;
    if (!up || slides.some(s => !s || s.parentNode !== up)) continue;
    r.slides.forEach((s, i) => {
      const n = slides[i];
      for (const a of ['hidden', 'inert', 'aria-hidden']) dropAttr(n, a);
      if (s.cls !== null) {     // the classes it had while it showed
        const list = (t) => String(t || '').split(/\s+/).filter(Boolean), on = list(s.cls).filter(c => !/clone|duplicate/i.test(c));
        if (on.join(' ') !== list(getAttr(n, 'class')).join(' ')) { if (on.length) putAttr(n, 'class', on.join(' ')); else dropAttr(n, 'class'); }
      }
      addShown(n, r.ids.slides.get(s.k) || []);
    });
    for (const k of r.drop) { const n = at(k); if (n) cut(n); }
    for (const k of r.hide) { const n = at(k); if (n) addShown(n, [r.sheet]); }
    let row = up;
    if (r.wrap) {               // a heading or the arrows stand among the slides: they stay where they are
      row = { nodeName: 'div', tagName: 'div', attrs: [{ name: STAMP, value: `w-${r.id}` }], namespaceURI: up.namespaceURI, childNodes: [], parentNode: up };
      up.childNodes.splice(up.childNodes.indexOf(first), 0, row);
      for (const n of slides) { cut(n); n.parentNode = row; row.childNodes.push(n); }
    }
    putAttr(row, 'data-kiln-row', r.id);
    addShown(row, r.ids.row);
    if (ch.script) for (const g of r.goes) { const n = at(g.k); if (n && g.cls !== undefined && g.cls !== (getAttr(n, 'class') || '')) putAttr(n, 'class', g.cls); if (n) putAttr(n, 'data-kiln-goes', `${r.id} ${g.to !== undefined ? g.to : g.by > 0 ? '+1' : '-1'}`); }
  }
  (ch.swaps || []).forEach((s, i) => {
    const n = at(s.k);
    if (!n) return;
    n.childNodes = grow(n, `<div data-kiln-row="z${i}" data-kiln-shown="${s.row}">${s.states.map(h => `<div data-kiln-shown="${s.slide}">${h}</div>`).join('')}</div>`, `z${i}`);
    addShown(n, [s.box]);
  });
  if (ch.script) for (const [k, l] of ch.bars || []) { const n = by.get(k); if (n) putAttr(n, 'data-kiln-scrolled', JSON.stringify(l.map(({ at: y, only, add, off, style, set }) => ({ at: y, ...(only ? { only } : {}), add, off, style, set })))); }
}

const wordsOnly = (html) => { let t = ''; walk(parseFragment(String(html)), n => { if (n.nodeName === '#text') t += n.value + ' '; }); return t.replace(/\s+/g, ' ').trim(); };

/**
 * What to change, from what was seen: orig and copy are { wide, narrow } (what
 * `told` answers), with orig.added, orig.addresses, orig.sliders, orig.openers
 * and copy.cover beside them. The first round leaves parts the way the old
 * site's script left them; `force` is the second, for parts that did not come
 * back that way.
 */
export function planChanges({ orig, copy, tree, rules, force = false, shim = true, before = null }) {
  const ch = before || newChanges();
  const seenCopyWords = new Map();
  const inSlider = new Set();
  // what takes turns, and what changes on the header (moves.mjs): decided before, once for the page
  if (!before) { ch.script = shim; ch.rows = [...orig.moves?.rows || []]; ch.swaps = [...orig.moves?.swaps || []]; ch.bars = planBars(orig, tree);
    for (const r of ch.rows) if (r.dots && tree.has(r.dots.k) && !ch.fills.some(f => f.k === r.dots.k)) ch.fills.push({ ...r.dots, words: '', pictures: 0, chars: 0 }); }
  for (const r of ch.rows) { if (!r.wrap) inSlider.add(r.p); for (const s of r.slides) inSlider.add(s.k); }
  for (const l of orig.moves?.left || []) for (const k of l.keys) inSlider.add(k);

  if (!force) {
    // a loading screen that its script would have taken away
    for (const w of WIDTHS) {
      const k = copy[w]?.cover;
      if (k === null || k === undefined || !tree.has(k)) continue;
      const o = orig[w].parts[k];
      if (o && o.end >= 1 && o.full >= 0.15 && !o.off.length) continue;
      const inside = (function all(x) { return [x, ...(tree.get(x)?.kids || []).flatMap(all)]; })(k);
      if (!inside.some(x => isContent(orig[w].parts[x]) && orig[w].parts[x].end === 2)) ch.drop.add(k);
    }
    // what the server sent out of sight for a script to put in its place, and what stood there until then
    const absent = new Set(orig.missing || []);
    const lostAt = new Set(WIDTHS.flatMap(w => lostParts(orig[w].parts, copy[w].parts, tree).filter(l => l.why === 'hidden').map(l => l.k)));
    const under = (x) => [x, ...(tree.get(x)?.kids || []).flatMap(under)];
    const moved = new Set();
    for (const m of orig.added?.moves || []) {
      if (!moved.has(m.to) && ![...moved].some(x => tree.get(m.k)?.parent === x) && !under(m.k).some(x => lostAt.has(x))) continue;
      ch.moves.push(m);
      for (const x of under(m.k)) moved.add(x);
      for (const k of tree.get(m.to)?.kids || []) if (absent.has(k)) ch.drop.add(k);
    }
    // what a script put on the page
    const has = (k, words) => {   // are these words already seen in this part of the copy?
      if (!seenCopyWords.has(k)) {
        seenCopyWords.set(k, under(k).map(x => copy.wide.parts[x]).filter(v => v && v.see === 2).map(v => v.words).join(' '));
      }
      const w = words.slice(0, 40);
      return w.length > 2 && seenCopyWords.get(k).includes(w);
    };
    const filled = new Set();
    for (const f of orig.added?.fills || []) { ch.fills.push(f); filled.add(f.k); }
    ch.look = orig.added?.look || '';
    for (const m of orig.added?.made || []) {
      if (filled.has(m.k) || (!m.pictures && has(m.k, m.words))) continue;
      const kids = tree.get(m.k)?.kids || [];
      // the page's own parts that the script took out to put this in ("Loading...", a grey stand-in)
      const taken = kids.filter(k => absent.has(k));
      if (m.pictures && kids.length && !taken.length && m.words && has(m.k, m.words)) continue;
      ch.made.push(m.wide ? { ...m, shown: rules.name({ display: 'none' }, 'narrow') } : m);
      for (const k of taken) ch.drop.add(k);
    }
  }

  // sliders: the slides stand in a row that can be moved by hand
  for (const w of WIDTHS) for (const s of orig[w].sliders || []) {
    const parent = tree.get(s.slides[0])?.parent;
    if (!parent || s.tall || !s.slides.every(k => tree.get(k)?.parent === parent)) continue;
    s.slides.forEach(k => { inSlider.add(k); }); inSlider.add(parent);
    if (force) continue;
    const row = { display: 'flex', 'flex-flow': 'row nowrap', 'overflow-x': 'auto', 'overflow-y': 'hidden', transform: 'none', opacity: '1', visibility: 'visible', width: '100%', height: 'auto', 'scroll-snap-type': 'x mandatory', 'scrollbar-width': 'thin', gap: `${s.gap}px` };
    // as many slides beside each other as the original had, or one that takes the same share of the box
    const at = (s.room + s.gap) / (s.width + s.gap), n = Math.max(1, Math.round(at));
    const wide = Math.abs(at - n) < 0.06 ? (n === 1 ? '100%' : `calc((100% - ${(n - 1) * s.gap}px) / ${n})`) : `${Math.min(100, Math.round(s.width / s.room * 1000) / 10)}%`;
    const slide = { flex: `0 0 ${wide}`, width: wide, 'max-width': 'none', 'min-width': '0', margin: '0', position: 'relative', left: 'auto', top: 'auto', float: 'none', transform: 'none', opacity: '1', visibility: 'visible', 'scroll-snap-align': 'start' };
    const put = (k, d) => { const id = rules.name(d, w); const l = ch.force.get(k) || []; if (!l.includes(id)) ch.force.set(k, [...l, id]); };
    put(parent, row);
    for (const k of s.slides) { const c = copy[w].parts[k]; put(k, c && c.display === 'none' || !c ? { ...slide, display: orig[w].parts[k]?.display && orig[w].parts[k].display !== 'none' ? orig[w].parts[k].display : 'block' } : slide); }
  }
  const inRow = (k) => { for (let up = k; up; up = tree.get(up)?.parent) if (inSlider.has(up)) return true; return false; };

  for (const w of WIDTHS) {
    const o = orig[w].parts, c = copy[w].parts, other = w === 'wide' ? 'narrow' : 'wide';
    const lost = lostParts(o, c, tree).filter(l => !ch.drop.has(l.k));
    // a part a script fills has no words of its own to miss, and may be waiting to be shown all the same
    for (const { k } of [...ch.fills, ...ch.made]) if (o[k] && c[k] && hiderOf(k, c, tree) && !hiderOf(k, o, tree) && !lost.some(l => l.k === k)) lost.push({ k, why: 'hidden' });
    if (!force) for (const { k, why } of lost) {
      if (why !== 'picture' && !(o[k].kind === 'picture' && (!c[k] || c[k].nw <= 1))) continue;   // hidden, and without its address too
      const a = orig.addresses?.[k];
      if (o[k].bg && !o[k].kind) { ch.backs.set(k, o[k].bg); continue; }
      if (o[k].kind !== 'picture' || !a) continue;
      ch.pictures.set(k, { src: a.src || a.now, set: a.set, sizes: a.sizes });
      const up = tree.get(k)?.parent;    // <picture>: its other addresses too
      if (tree.get(up)?.tag === 'picture') for (const s of tree.get(up).kids) if (tree.get(s).tag === 'source' && orig.addresses[s]) ch.pictures.set(s, { src: '', set: orig.addresses[s].set, sizes: orig.addresses[s].sizes });
    }
    // out of sight for the first seconds, until the old site's script says that it has started: nothing says so in the copy
    if (!force) for (const [k, v] of Object.entries(c)) {
      const was = o[k];
      if (!v.held || !was || was.anim === v.anim || was.full < 0.15 || was.off.length || !tree.has(k)) continue;
      const id = rules.name({ animation: 'none' }), had = ch.force.get(k) || [];
      if (!had.includes(id)) ch.force.set(k, [...had, id]);
    }
    const causes = causesOf(lost.filter(l => l.why !== 'picture' || (c[l.k] && c[l.k].see === 0)), o, c, tree);
    for (const [k, ways] of unsettled(o, c, tree)) if (!causes.has(k) && !inRow(k)) causes.set(k, ways);
    for (const [k, ways] of causes) {
      if (inSlider.has(k) || (inRow(k) && passed(k, o, tree))) continue;
      const replay = !force && !ch.never.has(k) && replayBoth(k, orig, tree.get(k));
      if (replay) { if (!ch.replay.has(k)) ch.replay.set(k, replay); continue; }
      if (ch.replay.has(k) && !force) continue;
      const d = forceOf(ways, o[k]);
      if (!Object.keys(d).length) continue;
      // at the other width the original may keep the part hidden in the same way: then the rule is for this width only
      // (or have taken it out of the page: a layout of its own for each width)
      const there = orig[other].parts[k];
      const only = there && there.see ? '' : w;
      const id = rules.name(d, only), had = ch.force.get(k) || [];
      if (!had.includes(id)) ch.force.set(k, [...had, id]);
    }
  }
  // a picture whose size the script wrote into it, once it has its address
  if (force) for (const w of WIDTHS) for (const [k, was] of tree) {
    const o = orig[w].parts[k], c = copy[w].parts[k];
    if (was.tag !== 'img' || !isContent(o) || !c || c.nw <= 1 || inRow(k) || !otherSize(o, c)) continue;
    const live = parseStyle(o.style), box = orig[w].parts[was.parent]?.box;
    if (!/px/.test(live.get('width') || '') || !/px/.test(live.get('height') || '') || parseStyle(was.style).has('width')) continue;
    const id = rules.name({ width: box && Math.abs(box[2] - o.box[2]) < 3 ? '100%' : `${o.box[2]}px`, 'max-width': '100%', height: `${o.box[3]}px`, 'object-fit': live.get('object-fit') || 'cover' }, w);
    ch.force.set(k, [...new Set([...(ch.force.get(k) || []), id])]);
  }
  // a box whose shape the script wrote into it, where the copy's has another size
  if (!force) for (const [k, was] of tree) {
    const o = orig.wide.parts[k], c = copy.wide.parts[k];
    if (!o || !c || o.out || o.style === was.style || !o.box[2] || !otherSize(o, c) || inSlider.has(k)) continue;
    const style = shapeOf(o, was);
    if (!Object.keys(style).length) continue;
    const had = ch.replay.get(k) || { add: [], off: [], style: {}, unhide: false };
    ch.replay.set(k, { ...had, style: { ...had.style, ...style } });
  }
  // the page itself held still until a script let it scroll
  if (copy.wide.locked && !orig.wide.locked) {
    const id = rules.name({ overflow: 'visible', height: 'auto' });
    for (const [k, v] of tree) if (v.tag === 'html' || v.tag === 'body') ch.force.set(k, [...new Set([...(ch.force.get(k) || []), id])]);
  }

  // tabs and accordions: only those whose words cannot be read in the copy
  if (!force) {
    const readable = (p, w = 'wide') => { const v = (function under(x) { return [x, ...(tree.get(x)?.kids || []).flatMap(under)]; })(p).map(x => copy[w].parts[x]).filter(v => v && v.chars); return v.length > 0 && v.some(x => x.see === 2); };
    const tabs = new Map();
    for (const o of orig.openers || []) {
      if (!tree.has(o.t) || !tree.has(o.p)) continue;
      if (o.tab) { if (!tabs.has(o.group)) tabs.set(o.group, []); tabs.get(o.group).push(o); continue; }
      if (readable(o.p, o.phone ? 'narrow' : 'wide')) continue;
      if (shim) ch.opens.push(o);
      else openWide(o);
    }
    for (const list of tabs.values()) {
      const shut = list.filter(o => !readable(o.p, o.phone ? 'narrow' : 'wide') || (o.also?.length && !readable(o.p, 'narrow')));
      if (!shut.length) continue;
      if (shim) { if (!list.some(o => o.on)) list[0].on = readable(list[0].p); ch.opens.push(...list); }
      else shut.forEach(openWide);
    }
  }
  /** No script wanted in the copy: what a press would open stands open. */
  function openWide(o) {
    const id = rules.name({ display: o.display && !/none|contents/.test(o.display) ? o.display : 'block', visibility: 'visible', opacity: '1', height: 'auto', 'max-height': 'none', 'min-height': 'fit-content', overflow: 'visible', transform: 'none', 'clip-path': 'none', 'content-visibility': 'visible' });
    ch.force.set(o.p, [...new Set([...(ch.force.get(o.p) || []), id])]);
    if (o.fresh) ch.fills.push({ k: o.p, html: o.fresh, words: o.words, pictures: 0, chars: wordsOnly(o.fresh).length });
  }
  return ch;
}

// ─── what is still missing ───────────────────────────────────────────────────

/** Parts a change brought to light that a visitor of the original does not see at that width: a layout for phones shown on a computer, say. */
export function tooMuch(orig, now, first) {
  const out = [];
  for (const w of WIDTHS) for (const [k, c] of Object.entries(now[w].parts)) {
    if (!isContent(c) || first[w].parts[k]?.see === 2 || /^[xyzw]/.test(k)) continue;
    const o = orig[w].parts[k];
    if (!o || !o.see) out.push({ k, w, chars: c.chars + (c.kind || c.bg ? 150 : 0) });
  }
  return out;
}

/** The changes without the ones that brought such parts to light: those are made for one width alone in the second round. */
export function lessOf(ch, extra, tree) {
  const out = copyChanges(ch);
  for (const { k } of extra) for (let up = k; up; up = tree.get(up)?.parent) if (out.replay.has(up)) { out.replay.delete(up); out.never.add(up); break; }
  return out;
}

/** The pieces a script made (ch.fills and ch.made) that nobody sees in the copy at any width. `copy` null: none of them is in it. */
export function unseenPieces(ch, copy) {
  if (!ch) return [];
  const all = [...ch.fills.map((f, i) => ({ ...f, id: `x${i}-`, own: f.k })).filter(f => f.chars || f.pictures || f.chars === undefined), ...ch.made.map((m, i) => ({ ...m, id: `y${i}-` }))];
  return all.filter(p => !copy || !WIDTHS.some(w => Object.entries(copy[w].parts).some(([k, v]) => (k.startsWith(p.id) || (ch.swaps || []).some((s, i) => k.startsWith(`z${i}-`) && p.html?.includes(`data-kxm="${s.k}"`)) || (k === p.own && (v.chars > 0 || v.bg))) && isContent(v))));
}
const costOf = (pieces) => pieces.reduce((n, p) => n + (p.chars || 0) + 150 * (p.pictures || 0), 0);

/** How far a copy is from the original: words and pictures that are missing, and a page that got shorter or longer. Smaller is better. */
export function distance(orig, copy, tree) {
  let d = 0;
  for (const w of WIDTHS) {
    for (const { k, why } of lostParts(orig[w].parts, copy[w].parts, tree)) {
      const v = orig[w].parts[k];
      d += (v.chars + (v.kind || v.bg ? 150 : 0)) * (why === 'cut' ? 0.3 : 1);
    }
    d += Math.min(100, Math.abs(orig[w].height - copy[w].height) * 0.05);
    if (copy[w].height > 2500 && copy[w].height > orig[w].height * 1.25) d += Math.min(3000, (copy[w].height - orig[w].height) * 0.2);
    if (copy[w].cover !== null && copy[w].cover !== undefined && !(orig[w].parts[copy[w].cover]?.end >= 1)) d += 5000;
  }
  return Math.round(d);
}

/** How far a page of the copy stayed from its original once everything was tried. p is one of compareAll's pages; 0 when it was not compared. */
export const apart = (p) => p?.distance?.[1] || 0;

const named = (href) => (href === '/' ? 'the home page' : `the page ${href}`);
const quoted = (s, n = 60) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return `"${t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t}"`; };

/**
 * What a page still misses, in sentences for the report. Grouped by the
 * heading above it, so a gallery is one line and not twelve. `there(address)`:
 * is that file in the copy? A picture whose file is there did come across,
 * however slowly the browser showed it, and is never called missing.
 */
/** `later` is `first` a moment on: a clock, or a counter a few steps further. A year and a price are no such thing. */
export function ticks(first, later) {
  const clock = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g, bare = (x) => String(x).replace(clock, '0:00');
  const a = bare(first), b = bare(later), num = /\d+/g;
  if (a.replace(num, '0') !== b.replace(num, '0')) return false;
  const was = a.match(num) || [], is = b.match(num) || [];
  return !/[$€£¥%]/.test(a) && was.every((x, i) => x === is[i] || (!/^(19|20)\d\d$/.test(x) && Number(is[i]) > Number(x) && Number(is[i]) - Number(x) <= 9));
}

export function missingLines({ href, orig, copy, tree, pieces = [], left = [], heap = [], there = () => false }) {
  const L = [], where = named(href), groups = new Map(), counted = new Set();
  const heading = headings(tree, orig.wide.parts);
  // what takes turns and stayed as it was has a sentence of its own
  for (const l of left) for (const x of l.keys) (function all(k) { counted.add(k); (tree.get(k)?.kids || []).forEach(all); })(x);
  L.push(...leftLines(left, { where, heading }));
  for (const p of new Set(heap.map(h => h.p))) { const h = heap.find(x => x.p === p), under = heading(h.kids[0]); L.push(`${h.kids.length} parts ${under ? `under ${quoted(under, 50)} ` : ''}on ${where}${heap.some(x => x.p === p && x.w === 'wide') ? '' : ', as it shows on a phone,'} lie on top of one another in the copy. A script of the old site gave each its place.`); }
  for (const w of WIDTHS) for (const { k, why } of lostParts(orig[w].parts, copy[w].parts, tree)) {
    if (counted.has(k)) continue;
    counted.add(k);
    const v = orig[w].parts[k], under = heading(k), phone = w === 'narrow', c = copy[w].parts[k];
    if (why === 'picture' && c && (v.kind ? !(c.nw > 1) && c.src && there(c.src) : c.bg && there(c.bg))) continue;   // its file is in the copy and had only not come yet; a small stand-in that did come is no picture
    const g = groups.get(`${under}|${phone}`) || { under, phone, pictures: 0, words: [], chars: 0, canvas: 0, cut: 0, cutWords: [] };
    if (why === 'cut') { if (v.kind || v.bg) g.cut++; if (v.chars > 1) g.cutWords.push(v.words); groups.set(`${under}|${phone}`, g); continue; }
    if (v.kind === 'canvas') g.canvas++; else if ((v.kind || v.bg) && v.box[2] >= 40 && v.box[3] >= 40) g.pictures++;
    if (v.chars) { g.words.push(v.words); g.chars += v.chars; }
    groups.set(`${under}|${phone}`, g);
  }
  for (const g of groups.values()) {
    const at = `${g.under ? `under ${quoted(g.under, 50)} ` : ''}on ${where}${g.phone ? ', as it shows on a phone,' : ''}`;
    if (g.pictures >= 3) L.push(`The photo gallery ${at} did not come across: ${g.pictures} of its pictures are missing.`);
    else if (g.pictures) L.push(`${g.pictures === 1 ? 'A picture' : 'Two pictures'} ${at} did not come across.`);
    if (g.cut >= 2) L.push(`Part of a slider or a moving strip ${at} stays out of sight: ${g.cut} of its pictures.`);
    if (g.canvas) L.push(`Something drawn by a script ${at} did not come across.`);
    else if (g.cutWords.join('').length >= 12) L.push(`Some words ${at} are cut off, and nothing on the page opens them: ${quoted(g.cutWords.find(x => x.length > 12) || g.cutWords[0])}${g.cutWords.length > 1 ? ` and ${g.cutWords.length - 1} more` : ''}.`);
    if (g.chars >= 25 || g.words.some(x => /\d/.test(x) && x.length > 2)) L.push(`Some words ${at} do not show: ${quoted(g.words.find(x => x.length > 12) || g.words[0])}${g.words.length > 1 ? ` and ${g.words.length - 1} more` : ''}.`);
  }
  for (const p of pieces) {
    const at = `${heading(p.k) ? `under ${quoted(heading(p.k), 50)} ` : ''}on ${where}`;
    if (p.pictures >= 3) L.push(`The photo gallery ${at} did not come across: ${p.pictures} of its pictures are missing.`);
    else if (p.pictures || p.chars >= 25) L.push(`Something a script puts ${at} did not come across${p.words ? `: ${quoted(p.words)}` : ''}.`);
  }
  // words a script put in the place of others: what stands in the file is what the copy shows
  const other = Object.entries(orig.wide.parts).filter(([k, o]) => {
    const c = copy.wide.parts[k], n = orig.narrow?.parts[k];
    return isContent(o) && c?.see === 2 && c.words && o.words && !o.kind && alike(o.words) !== alike(c.words) && !ticks(c.words, o.words) && (!n || !n.words || alike(n.words) === alike(o.words)) && !counted.has(k);
  });
  for (const [k, o] of other.slice(0, 6)) L.push(`Words ${heading(k) ? `under ${quoted(heading(k), 50)} ` : ''}on ${where} are written by a script on the old site, so the copy shows others: ${quoted(copy.wide.parts[k].words)} where it said ${quoted(o.words)}.`);
  if (other.length > 6) L.push(`${other.length - 6} more pieces of text on ${where} were written by a script, and the copy shows what stood there before.`);
  const late = (orig.added?.fills || []).filter(f => f.late && f.words);
  if (late.length) L.push(`${late.length === 1 ? 'Words' : `${late.length} pieces of text`} on ${where} came from a script. The copy keeps them as they were when it was made, so change them when they change: ${late.slice(0, 3).map(f => quoted(f.words)).join(', ')}${late.length > 3 ? ', and more' : ''}.`);
  for (const b of orig.added?.big || []) L.push(`Something a script puts ${heading(b.k) ? `under ${quoted(heading(b.k), 50)} ` : ''}on ${where} is too long to take along, so it did not come across${b.words ? `: ${quoted(b.words)}` : ''}.`);
  for (const b of orig.added?.shadows || []) L.push(`Something a script draws ${heading(b.k) ? `under ${quoted(heading(b.k), 50)} ` : ''}on ${where} did not come across: ${quoted(b.words)}.`);
  if (orig.untried) L.push(`${orig.untried} more questions or tabs on ${where} were not tried out, for want of time. Press them in the copy: one that does not open has its words in the page's file.`);
  for (const f of orig.added?.forms || []) L.push(`A form on ${where} was put there by a script and did not come across${f.words ? ` (${quoted(f.words, 40)})` : ''}. Add a new form in its place.`);
  for (const w of WIDTHS) {
    const o = orig[w], c = copy[w];
    if (c.height > 2500 && c.height > o.height * 1.8) { L.unshift(`The copy of ${where} is ${Math.round(c.height / Math.max(o.height, 1)) > 2 ? `about ${Math.round(c.height / Math.max(o.height, 1))} times as long as` : 'much longer than'} the original${w === 'narrow' ? ' on a phone' : ''}, so it does not look like it. Open the two side by side.`); break; }
    if (L.length) break;
    if (o.height > 1200 && c.height < o.height * 0.6 && c.chars < o.chars * 0.9) L.push(`The copy of ${where} is much shorter than the original${w === 'narrow' ? ' on a phone' : ''}. Open the two side by side.`);
    else if (o.chars > 200 && c.chars < o.chars * 0.7) L.push(`The copy of ${where} shows fewer words than the original${w === 'narrow' ? ' on a phone' : ''}. Open the two side by side.`);
  }
  return [...new Set(L)];
}

const alike = (w) => String(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** For each number, the words of the last heading before it in the page. */
function headings(tree, parts) {
  const at = new Map();
  let last = '';
  for (const [k, v] of tree) {
    if (/^h[1-4]$/.test(v.tag)) {
      const words = (function under(x) { const n = tree.get(x); return [n.words, ...n.kids.map(under)].join(' '); })(k).replace(/\s+/g, ' ').trim();
      if (words && !parts[k]?.out) last = words;
    }
    at.set(k, last);
  }
  return (k) => at.get(k) || '';
}

// ─── pages there was no time to open ─────────────────────────────────────────

// Classes any site may use to hide or show a part: they say nothing about which part it is.
const GENERAL = /^(js|is|has|no|u|w|uk|md|sm|lg|xl)?[-_:]*(hidden|hide|d-none|display-none|none|collapsed?|invisible|visually-hidden|sr-only|screen-reader-text|off|closed?|inactive|disabled|opacity-\d+|scale-\d+|(-?translate|transition|duration|delay|ease)[\w./[\]-]*|show[ns]?|visible|active|open(ed)?|on|block|flex|grid|inline|loading|loaded|ready)$/i;
const LANDMARK = new Set(['header', 'nav', 'footer', 'aside', 'dialog', 'form', 'table']);
const listOf = (cls) => [...new Set(String(cls || '').split(/\s+/).filter(Boolean))].sort();
/** A part by its tag, its whole class list, the part it stands in, and the region of the page. */
const kindOf = (tree, v) => {
  const up = v.parent !== null ? tree.get(v.parent) : null;
  let region = '';
  for (let u = up; u && !region; u = u.parent !== null ? tree.get(u.parent) : null) if (LANDMARK.has(u.tag)) region = u.tag;
  return JSON.stringify([v.tag, listOf(v.cls), up ? [up.tag, listOf(up.cls)] : null, region]);
};

/**
 * What the opened pages teach about the ones that were not. Two things:
 *   fades   a class of the site's own whose parts were all there and only
 *           see-through until a script showed them the same way: words that
 *           fade in as the page scrolls
 *   parts   a part that was really kept out of sight (display, visibility, the
 *           hidden attribute, a class taken off) teaches only about its like:
 *           the same tag with the same whole class list in the same place, and
 *           never when nothing but a general class ("hidden") tells it apart.
 * Whatever else is hidden stays so: it may be hidden for good, and nobody
 * looked. `near`: the classes that make a part doubtful (applyLearned counts
 * those, for the report). pages: [{ tree, orig, copy, changes }].
 */
export function learn(pages) {
  const byClass = new Map(), byKind = new Map(), bad = new Set(), badKind = new Set(), near = new Set();
  const count = (m, key, what) => { if (!m.has(key)) m.set(key, new Map()); m.get(key).set(what, (m.get(key).get(what) || 0) + 1); };
  const turns = new Set(pages.flatMap(p => (p.changes.rows || []).flatMap(r => [r.p, ...r.slides.map(s => s.k)]).map(k => p.tree.get(k))));
  for (const { tree, orig, copy, changes } of pages) for (const [k, v] of tree) {
    // parts that take turns teach nothing about a page nobody watched
    if (turns.has(v)) { for (const c of listOf(v.cls)) { bad.add(c); near.add(c); } badKind.add(kindOf(tree, v)); continue; }
    const r = changes.replay.get(k), f = changes.force.get(k), list = listOf(v.cls);
    const what = r && !Object.values(r.style).some(x => /px|matrix|%/.test(String(x))) ? { replay: { add: r.add, off: r.off, style: r.style, unhide: r.unhide } } : null;
    const both = what || f ? JSON.stringify({ ...what, ...(f ? { force: f } : {}) }) : '';
    if (!both) { const o = orig.wide.parts[k]; if (!o || !o.see || (o.off || []).length) { for (const c of list) bad.add(c); badKind.add(kindOf(tree, v)); } continue; }
    const was = [copy?.wide, copy?.narrow].map(w => w?.parts?.[k]?.off), off = was.every(Boolean) ? was.flat() : ['unknown'];
    const fades = off.length > 0 && off.every(x => x === 'opacity' || x === 'filter') && !(r && (r.off.length || r.unhide || 'display' in r.style || 'visibility' in r.style));
    if (fades) for (const c of list) count(byClass, c, both); else for (const c of list) bad.add(c);
    const own = list.filter(c => !GENERAL.test(c) && !r?.off.includes(c));
    if (own.length) count(byKind, kindOf(tree, v), both);
    if (!fades) for (const c of [...own, ...(r?.off || [])]) near.add(c);
  }
  const agreed = (m, no) => new Map([...m].filter(([c, w]) => !no.has(c) && w.size === 1 && [...w.values()][0] >= 2).map(([c, w]) => [c, JSON.parse([...w.keys()][0])]));
  const fades = agreed(byClass, bad);
  for (const c of fades.keys()) if (GENERAL.test(c)) fades.delete(c);
  return { fades, parts: agreed(byKind, badKind), near, bars: learnBars(pages) };
}
const barKind = (tree, v) => (/^(html|body)$/.test(v.tag) ? v.tag : kindOf(tree, v));
/** What changes on the header as the page is scrolled, where at least two pages were opened and all that have such a part agree. Map of kind → the changes. */
function learnBars(pages) {
  const says = new Map();
  for (const { changes, tree } of pages) for (const k of changes.bars?.keys() || []) says.set(barKind(tree, tree.get(k)), null);
  if (!says.size) return says;
  const heard = new Map();
  for (const { changes, tree } of pages) for (const [k, v] of tree) { const kind = barKind(tree, v); if (says.has(kind)) { if (!heard.has(kind)) heard.set(kind, []); heard.get(kind).push(JSON.stringify(changes.bars?.get(k) || null)); } }
  for (const [kind, l] of heard) if (l.length > 1 && l[0] !== 'null' && l.every(x => x === l[0])) says.set(kind, JSON.parse(l[0])); else says.delete(kind);
  return says;
}

/** The changes for a page nobody opened, from what `learn` answered; `doubt`: how many parts were left hidden that a script may show. */
export function applyLearned(stamped, { fades, parts, near, bars = new Map() }, { shim = true } = {}) {
  const ch = newChanges();
  ch.script = shim;
  ch.doubt = 0;
  if (!fades.size && !parts.size && !near.size && !bars.size) return ch;
  const tree = treeOf(stamped);
  if (bars.size) for (const [k, v] of tree) { const l = bars.get(barKind(tree, v)); if (l) ch.bars.set(k, l); }
  for (const [k, v] of tree) {
    const list = listOf(v.cls), l = parts.get(kindOf(tree, v)) || fades.get(list.find(c => fades.has(c)));
    if (!l) { if (list.some(c => near.has(c))) ch.doubt++; continue; }
    if (l.replay) ch.replay.set(k, l.replay);
    if (l.force) ch.force.set(k, [...l.force]);
  }
  return ch;
}

const usesSheet = (c) => c.rows.length > 0 || c.swaps.length > 0 || c.force.size > 0 || c.opens.length > 0 || c.made.some(m => m.shown);

/** How many parts a page's changes made visible, for the report. */
export const changedParts = (ch) => ch.replay.size + [...ch.force.keys()].filter(k => !ch.replay.has(k)).length + ch.pictures.size + ch.backs.size + ch.moves.length + ch.fills.length + ch.made.length + (ch.rows?.length || 0) + (ch.swaps?.length || 0);
/** The rules a page's changes use. */
const rulesOf = (ch) => [...new Set([...[...ch.force.values()].flat(), ...ch.made.map(m => m.shown), ...ch.rows.flatMap(r => [...r.ids.row, ...[...r.ids.slides.values()].flat(), r.hide.length ? r.sheet : '']), ...ch.swaps.flatMap(s => [s.row, s.slide, s.box])].filter(Boolean))];

// ─── the browser ─────────────────────────────────────────────────────────────

const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const EFFECT = /(^|[/_.?=&-])(log|sign)[-_]?(out|off)([/_.?=&-]|$)|[/_?=&-](empty|clear|delete|remove|destroy|unsubscribe|reset)([/_.?=&-]|$)|\/(cart|basket|bag)\/(change|add|update)|[?&](quantity|qty)=/i;
/** Is something asked for that signs out, empties or changes? A picture or a style sheet of that name is only a file. */
const effects = (u) => { const p = u.slice(u.indexOf('/', 8)); return EFFECT.test(p) && !/\.(css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf)(\?v(er)?=[\w.-]*)?$/i.test(p); };
const within = (ms, what) => { let t; return Promise.race([what, new Promise((_, no) => { t = setTimeout(() => no(new Error('it took too long')), ms); })]).finally(() => clearTimeout(t)); };
/** How long a page has waited for its files: wait(what) is such a time, spent() all of it so far. */
export const waitsOf = () => { let n = 0, from = 0, sum = 0; return { wait: async (what) => { if (!n++) from = Date.now(); try { return await what; } finally { if (!--n) sum += Date.now() - from; } }, spent: () => sum + (n ? Date.now() - from : 0) }; };
/** The same limit, without the time the page waited for its files, though never past `end` for that. */
export const withinWork = (ms, waits, what, end = Infinity) => {
  let t; const t0 = Date.now(), had = waits.spent();
  return Promise.race([what, new Promise((_, no) => {
    const look = () => { const left = Math.min(t0 + ms + waits.spent() - had, Math.max(t0 + ms, end)) - Date.now(); if (left <= 0) no(new Error('it took too long')); else t = setTimeout(look, Math.min(left, 60000)); };
    look();
  })]).finally(() => clearTimeout(t));
};

/**
 * Start a browser for the comparing. Answers { error } or
 * { original(page), copy(html), close() }.
 *
 *   held     (address) → { buf, ct } or null: a file the rescue already has, so
 *            the old site is not asked for it again
 *   out      the folder of the copy, where its files are read from
 *   sheet    () → the text of the added style sheet as it stands
 *   sheetAt  its place in the copy
 */
export async function openChecker({ browser: which, held = () => null, out, sheet = () => '', sheetAt = '', timeout = 25000 } = {}) {
  // in full: with a folder named from where the command runs (--out=site) not one file of the copy was found, and every picture was called missing
  if (out) out = path.resolve(out);
  const pw = loadPlaywright();
  if (!pw) return { error: NO_PLAYWRIGHT };
  const found = findBrowser(which);
  if (found.error) return { error: found.error === NO_BROWSER ? NO_BROWSER : found.error };
  let browser;
  try { browser = await startBrowser(pw, found.path); }
  catch (e) { return { error: `The browser at ${found.path} did not start (${String(e.message).split('\n')[0]}).` }; }
  const ua = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version().split('.')[0]}.0.0.0 Safari/537.36 kiln-rescue/0.1`;
  // Animations are left on: a page that shows everything at once to people who
  // asked for less motion would hide its fault from this look at it.
  const context = async () => {
    const c = await browser.newContext({ viewport: WIDE, userAgent: ua, reducedMotion: 'no-preference', serviceWorkers: 'block', ignoreHTTPSErrors: true, bypassCSP: true });
    await c.addInitScript(inPage);
    await c.addInitScript(movesInPage);
    await c.addInitScript(menuInPage);
    return c;
  };
  // Whatever goes wrong with one request ends that request, never the run.
  // what one page taught about the next: where its header changes, and which parts do not answer to anything
  const habits = { guess: { wide: 0, narrow: 0 }, still: {}, once: 0 };
  const calmly = (handle) => async (route) => { try { await handle(route); } catch { await route.abort().catch(() => {}); } };
  const answer = (route, f) => route.fulfill({ status: 200, body: f.buf, contentType: f.ct || 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } });

  /** The two widths of one open page: what is seen at each. */
  const oneWidth = async (page, w, { pause, settle, each = async () => ({}) }) => {
    await each(w, 'before');
    await page.evaluate((o) => window.__kilnSeen.tour(o), { pause, settle });
    await each(w, 'after');
    return { ...await page.evaluate(() => window.__kilnSeen.told()), ...await each(w, 'more') };
  };
  const bothWidths = async (page, o) => {
    const wide = await oneWidth(page, 'wide', o);
    await page.setViewportSize(NARROW); await page.waitForTimeout(Math.min(o.settle, 300)); await page.evaluate(() => window.__kilnSeen.clear());
    return { wide, narrow: await oneWidth(page, 'narrow', o) };
  };

  /**
   * The original, as a visitor sees it. page: { url, stamped, drawn, menu }. With
   * `drawn` the site draws its pages itself, so it is asked for the page again
   * and the parts are matched by their place; else the browser is handed the
   * numbered page in place of the document. With `menu` the page stays open and
   * the answer has trial(), which presses its phone menu when all else is done,
   * and leave(), which closes it.
   */
  async function original({ url, stamped, drawn = false, menu = false }) {
    const ctx = await context(), news = [], leave = () => ctx.close().catch(() => {});
    let stays = false, pressing = false;
    try {
      let page = await ctx.newPage();
      page.on('dialog', d => d.dismiss().catch(() => {}));
      let first = true, held_still = false, hands = false;
      await ctx.route('**/*', calmly((route) => {
        const q = route.request(), u = q.url();
        if (COUNTERS.test(u)) return route.abort();
        if ((hands || pressing) && !/^(GET|HEAD|OPTIONS)$/.test(q.method())) return route.abort();     // nothing is sent while the page is tried out
        if ((hands || pressing) && effects(u)) return route.abort('aborted');       // nor asked for what signs out or empties
        if ((hands || pressing) && q.isNavigationRequest() && !q.frame().parentFrame() && q.frame() !== page.mainFrame()) return route.abort('aborted');       // nor is another window opened
        if (!drawn && first && q.isNavigationRequest() && q.frame() === page.mainFrame()) { first = false; return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: stamped }); }
        if (q.method() === 'GET' && ['stylesheet', 'image', 'font'].includes(q.resourceType())) { const f = held(u); if (f) return answer(route, f); }
        // the page may not leave for another one while it is being looked at
        if (q.isNavigationRequest() && q.frame() === page.mainFrame() && (held_still || hands || pressing || (!first && !drawn))) return pressing ? route.fulfill({ status: 204 }) : route.abort('aborted');       // (204 leaves the page where it is, and so does this reason; with any other the browser puts a page of its own in its place)
        return route.continue();
      }));
      // The same page as it comes to a window of this width: loaded there. A script may measure the window once, and never again.
      const freshAt = async (width) => {
        const c = await context(); news.push(c);
        const p = await c.newPage();
        let come = false, given = false;
        p.on('dialog', d => d.dismiss().catch(() => {}));
        await c.route('**/*', calmly((route) => {
          const q = route.request(), u = q.url(), main = q.isNavigationRequest() && q.frame() === p.mainFrame();
          if (COUNTERS.test(u) || (come && (!/^(GET|HEAD|OPTIONS)$/.test(q.method()) || main || effects(u)))) return route.abort('aborted');
          if (main && !drawn) { if (given) return route.abort('aborted'); given = true; return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: stamped }); }
          if (q.method() === 'GET' && ['stylesheet', 'image', 'font'].includes(q.resourceType())) { const f = held(u); if (f) return answer(route, f); }
          return route.continue();
        }));
        await p.setViewportSize(width === NARROW.width ? NARROW : { width, height: WIDE.height });
        await p.goto(url, { waitUntil: 'load', timeout: 12000 }).catch((e) => { if (!/Timeout/i.test(e.message)) throw e; });
        await p.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
        come = true;
        const pair = () => p.evaluate(([h, first]) => { first ? window.__kilnSeen.pairFirst(h) : window.__kilnSeen.pair(h); }, [stamped, drawn]);
        await pair();
        await p.evaluate((o) => window.__kilnSeen.tour(o), { pause: 40, settle: 300 });
        if (!drawn) await pair();
        return p;
      };
      await page.goto(url, { waitUntil: 'load', timeout }).catch(async (e) => { if (!/Timeout/i.test(e.message)) throw e; });
      await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => {});
      await page.evaluate(() => (document.fonts ? Promise.race([document.fonts.ready.then(() => true), new Promise(r => setTimeout(r, 2000))]) : true)).catch(() => {});
      // a page that scrolls inside a box of its own, moved by a script, only answers to the wheel
      const still = await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollHeight <= innerHeight + 5);
      if (still) { await page.mouse.move(600, 400); for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(90); } }
      let missing = [];
      const seenWide = {}, moved = {};
      const how = { pause: 110, settle: 900, each: async (w, when) => {
        if (when === 'before') { if (drawn && w === 'wide') await page.evaluate((h) => window.__kilnSeen.pairFirst(h), stamped); if (!drawn) { const gone = new Set(await page.evaluate((h) => window.__kilnSeen.pair(h), stamped)); missing = w === 'wide' ? [...gone] : missing.filter(k => gone.has(k)); } }
        if (when === 'after') { hands = true; moved[w] = await watchMoves(page, w, drawn ? '' : stamped); hands = false; }
        if (when !== 'more') return {};
        const more = { ...moved[w], sliders: await page.evaluate(() => window.__kilnSeen.sliders()) };
        if (w === 'wide') { seenWide.added = drawn ? { fills: [], made: [], forms: [], moves: [], look: '' } : await page.evaluate((h) => { const S = window.__kilnSeen; const gone = S.pair(h); return { ...S.added(h), gone }; }, stamped); seenWide.addresses = await page.evaluate(() => window.__kilnSeen.addresses()); if (seenWide.added.gone) missing = seenWide.added.gone; }
        else if (!drawn) (await page.evaluate(() => window.__kilnSeen.stillSeen())).forEach((yes, i) => { if (!yes && seenWide.added.made[i]) seenWide.added.made[i].wide = true; });
        return more;
      } }, seen = await bothWidths(page, how);
      // what the script writes at a phone's or a computer's width is asked for in between too
      const asks = treeOf(stamped), names = await page.evaluate(() => window.__kilnSeen.askedFor()), tells = (at) => [...widthClasses(at, asks), ...wroteSettings(at, asks), ...wroteData(at, asks, names)], told = tells(seen);
      // (a class that is there at both widths, and not on a phone the page was loaded on: asked on the first pages of a site, whose others do the same)
      let kept = told.length || habits.once < 2 ? keptClasses(seen, asks) : [], one = null;
      const wrote = (p, ks) => p.evaluate((l) => window.__kilnSeen.wrote(l), ks), come = (w) => within(24000, freshAt(w)).catch(() => null);
      if (kept.length && !told.length) {
        one = await come(NARROW.width);
        const v = one && await wrote(one, [...new Set(kept.map(x => x.k))]).catch(() => null);
        kept = v ? kept.filter(({ k, c }) => v[k] && !String(v[k].cls || '').split(/\s+/).includes(c)) : [];
        if (!kept.length) habits.once++;
      }
      if (told.length || kept.length) {
        const ks = [...new Set([...told, ...kept].map(x => String(x.k)))];
        seenWide.between = {};
        const widths = [NARROW.width, ...BETWEEN], fresh = await Promise.all(widths.map((w, i) => (i === 0 && one) || come(w)));
        for (const [i, w] of widths.entries()) {
          let v = fresh[i] && await wrote(fresh[i], ks).catch(() => null);
          if (!v && i) { await page.setViewportSize({ width: w, height: WIDE.height }); await page.waitForTimeout(260); v = await wrote(page, ks); }
          if (v) seenWide.between[w] = v;
        }
        // a phone that has the page of a computer, because the window was made narrower after it was loaded, is looked at once more as it comes to a phone
        const phone = seenWide.between[NARROW.width], parts = phone && { ...seen.narrow.parts, ...Object.fromEntries(Object.entries(phone).filter(([k]) => seen.narrow.parts[k]).map(([k, v]) => [k, { ...seen.narrow.parts[k], ...v }])) };
        if (phone && JSON.stringify(tells({ ...seen, narrow: { ...seen.narrow, parts } })) !== JSON.stringify(told)) {
          const was = page;
          page = fresh[0];
          try { await page.evaluate(() => { scrollTo({ top: 0, behavior: 'instant' }); window.__kilnSeen.clear(); }); seen.narrow = await oneWidth(page, 'narrow', how); } catch { /* as it was */ } finally { page = was; }
        }
      }
      await Promise.all(news.splice(0).map(c => c.close().catch(() => {})));
      await page.setViewportSize(WIDE);
      await page.waitForTimeout(150);
      // (nothing that is pressed here may send a vote or an order to the old site)
      hands = true;
      const opened = await within(16000, page.evaluate(() => window.__kilnSeen.openers())).catch(() => []);
      // what folds only on a phone: a footer's headings, titles a computer never shows
      await page.setViewportSize(NARROW); await page.waitForTimeout(150);
      const phone = await within(9000, page.evaluate((but) => window.__kilnSeen.openers({ most: 60, time: 6000, but }), opened.map(o => o.p).filter(Boolean))).catch(() => []);
      await page.setViewportSize(WIDE); await page.waitForTimeout(100);
      hands = false;
      const pressed = new Set(opened.flatMap(o => [o.t, ...(o.also || [])]));
      opened.push(...phone.filter(o => o.t && !pressed.has(o.t) && !opened.some(x => x.p === o.p)).map(o => ({ ...o, phone: true, group: o.tab ? `p${o.group}` : '' })));
      held_still = true;
      const all = { ...seen, ...seenWide, missing, openers: opened.filter(o => o.t), untried: Math.max(0, ...opened.map(o => o.rest || 0), ...phone.map(o => o.rest || 0)) };
      if (!menu) return all;
      stays = true;
      const wideSeen = Object.entries(seen.wide.parts).filter(([, v]) => v.see === 2).map(([k]) => k);
      // (what was pressed before can have left the menu's own script half way: a button that opens nothing is asked once more in a page fresh from the old site)
      const again = async () => {
        await page.close().catch(() => {});
        pressing = held_still = hands = false; first = true;
        page = await ctx.newPage();
        page.on('dialog', d => d.dismiss().catch(() => {}));
        await page.setViewportSize(NARROW);       // (and as it comes to a phone)
        await page.goto(url, { waitUntil: 'load', timeout: 12000 }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
        pressing = held_still = true;
        await page.setViewportSize(WIDE); await page.waitForTimeout(200);
        return within(24000, trialMenu(page, { stamped, wideSeen }));
      };
      return { ...all, leave, trial: async () => {
        pressing = true;
        try { const t = await within(42000, trialMenu(page, { stamped, wideSeen })); return t.state === 'shut' ? await again().catch(() => t) : t; } finally { await leave(); }
      } };
    } finally { for (const c of news) await c.close().catch(() => {}); if (!stays) await leave(); }
  }

  /** What moves on the page as it is open now, and what changes on its header as it is scrolled (moves.mjs), at one width. */
  async function watchMoves(page, w, stamped) {
    if (w === 'wide' && stamped) await page.evaluate((h) => { window.__kilnSeen.pair(h); }, stamped).catch(() => {});
    // Out of time is said in the report. A fault of our own is not "for want of time", so it is said as what it is.
    const none = (e) => { if (/\b(?:Type|Reference|Syntax|Range)Error\b/.test(String(e?.message))) console.error(`  ⚠ watching what moves stopped with a fault of the tool: ${String(e.message).split('\n')[0].slice(0, 200)}`); return null; };
    const scroll = await within(8000, page.evaluate((o) => window.__kilnMoves.scrolled(o), { guess: habits.guess[w] })).catch(none);
    if (scroll?.rules.length) habits.guess[w] = Math.max(...scroll.rules.map(r => r.at));
    const moves = await within(12000, page.evaluate((o) => window.__kilnMoves.watch(o), { known: { still: habits.still } })).catch(none);
    for (const s of moves?.sets || []) if (s.moved) habits.still[s.kind] = -1000; else if (!s.whole) habits.still[s.kind] = (habits.still[s.kind] || 0) + 1;
    return { scroll, moves };
  }

  /** The copy, as a visitor sees it. html is the numbered copy of one page; its files are read from the copy's folder. */
  async function copy(html, href = '/', at = 'http://copy.kiln.invalid', { down = null } = {}) {
    const ctx = await context();
    try {
      const page = await ctx.newPage();
      await serveCopy(ctx, page, () => html, at);
      await page.goto(at + href, { waitUntil: 'load', timeout }).catch((e) => { if (!/Timeout/i.test(e.message)) throw e; });
      await page.evaluate(() => (document.fonts ? Promise.race([document.fonts.ready.then(() => true), new Promise(r => setTimeout(r, 1500))]) : true)).catch(() => {});
      const asked = await page.evaluate(() => window.__kilnSeen.askedFor());
      return Object.assign(await bothWidths(page, { pause: 15, settle: 60, each: async (w, when) => (when === 'more' ? { cover: await page.evaluate(() => window.__kilnSeen.cover()), bars: down?.[w] ? await page.evaluate((y) => window.__kilnMoves.barsAt(y), down[w]) : [] } : {}) }), { asked });
    } finally { await ctx.close().catch(() => {}); }
  }
  /** Answer for the copy's own address: the page from `html()`, everything else from the copy's folder. */
  const serveCopy = (ctx, page, html, at) => ctx.route('**/*', calmly((route) => {
        const u = new URL(route.request().url());
        if (COUNTERS.test(u.href)) return route.abort();
        if (u.origin !== at) return route.continue();
        if (route.request().isNavigationRequest() && route.request().frame() === page.mainFrame()) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html() });
        if (u.pathname === '/assets/kiln-menu.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: MENU_SHIM });
        if (u.pathname === '/assets/kiln-open.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: OPEN_SHIM });
        if (sheetAt && u.pathname === `/${sheetAt}`) return route.fulfill({ status: 200, contentType: 'text/css', body: sheet() });
        let file; try { file = path.join(out, decodeURIComponent(u.pathname)); } catch { return route.fulfill({ status: 404, body: '' }); }
        if (!file.startsWith(path.resolve(out) + path.sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) return route.fulfill({ status: 404, body: '' });
        return answer(route, { buf: readFileSync(file), ct: TYPES[path.extname(file).toLowerCase()] });
      }));

  /**
   * Where a phone menu is tried: one page of the copy. run(html, want) presses
   * the button at the width of a phone and answers what stands where then;
   * want: { toggle, links, ids, looks, subs, wire }. shows(html, want) answers
   * what a person can make out with the menu shut and open: [{ shut, open }] at
   * the width of a phone, and of a computer where that has the button too
   * (`wide`), with `places`, where everything stands with the menu shut.
   */
  async function bench(href = '/', at = 'http://copy.kiln.invalid') {
    const ctx = await context();
    await ctx.addInitScript(seenInPage);
    const page = await ctx.newPage();
    await inkWatch(page);
    let html = '';
    await serveCopy(ctx, page, () => html, at);
    const run = (fn, ...a) => page.evaluate(([f, x]) => window.__kilnMenu[f](...x), [fn, a]), eyes = (fn, ...a) => page.evaluate(([f, x]) => window.__kilnEyes[f](...x), [fn, a]);
    const wait = (ms) => page.waitForTimeout(ms);
    const open = async (h, wire, size) => {
      html = wire ? withMenu(h) : h;
      await page.setViewportSize(size);
      await page.mouse.move(0, 0);
      await page.goto(at + href, { waitUntil: 'load', timeout }).catch((e) => { if (!/Timeout/i.test(e.message)) throw e; });
      await page.evaluate(() => (document.fonts ? Promise.race([document.fonts.ready.then(() => true), new Promise(r => setTimeout(r, 1500))]) : true)).catch(() => {});
      await wait(60);
    };
    const press = async (toggle) => { const s = toggle === null ? null : await run('spot', toggle); if (!s || !s.shown) return false; await page.mouse.click(s.x, s.y); await wait(90); await run('rest'); await wait(60); await run('rest'); return true; };
    const click = async (s) => { await page.evaluate((id) => document.querySelector(`[data-kx="${id}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), s.t); await wait(60); await run('rest'); };
    // a list in a list of the menu opens when the one around it is open
    const around = (s, all) => { const l = [s]; while (l.length < 5 && all[l[0].within]) l.unshift(all[l[0].within]); return l; };
    const into = async (s, all) => { for (const x of around(s, all)) await click(x); };
    const back = async (s, all) => { for (const x of around(s, all).reverse()) await leave(x); };
    const leave = async (s) => { await page.evaluate(([id, back]) => (document.querySelector(`[data-kiln-menu-back][data-kx="${back}"]`) || document.querySelector(`[data-kx="${id}"]`))?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), [s.t, s.back]); await wait(30); };
    return {
      close: () => ctx.close().catch(() => {}),
      /** Which of these parts the copy keeps from sight by their own look, with its menu open. */
      async hidden(h, toggle, ks) { await open(h, true, NARROW); await press(toggle); return eyes('hidden', ks); },
      async shows(h, { toggle = null, box = null, subs = [], wire = false, ask = false } = {}) {
        const out = Object.assign([], { places: {} }), take = async () => { const { list } = await eyes('told'); await eyes('clear'); return list; };
        for (const [w, size] of [['narrow', NARROW], ['wide', WIDE]]) {
          await open(h, wire, size);
          out.places[w] = await eyes('places');
          if (toggle === null) continue;
          await eyes('note', { ask });
          const shut = await take();
          if (!await press(toggle)) continue;
          await eyes('note', { ask });
          await page.evaluate(([id, o]) => { const b = document.querySelector(`[data-kx="${id}"]`); return b && window.__kilnEyes.folds(b, o); }, [box, { ask }]);
          for (const s of subs) { await into(s, subs); await eyes('note', { ask }); await back(s, subs); }
          const seen = await take();
          // once more with it shut: what moves by itself is no matter of the menu
          if (wire) { await page.keyboard.press('Escape'); await wait(60); await run('rest'); } else await press(toggle);
          await eyes('note', { ask });
          out.push({ wide: w === 'wide', shut: [...shut, ...await take()], open: seen });
        }
        return out;
      },
      async run(h, want) {
        await open(h, want.wire, NARROW);
        const links = want.links.map(l => l.id), of = [...new Set([...links, ...want.subs.flatMap(s => s.links)])], out = { toggle: false, parts: {}, subs: [], unreached: [] };
        const shut = await run('measure', of);
        // the menu a visitor would see without having pressed anything
        out.early = want.links.filter(l => l.hit && shut.parts[l.id]?.hit).length * 2 > want.links.filter(l => l.hit).length;
        out.toggle = await press(want.toggle);
        if (!out.toggle) return out;
        const m = await run('measure', of);
        out.parts = m.parts;
        out.looks = await run('looks', want.ids);
        if (!Object.values(m.parts).some(p => p.hit)) return out;
        for (const s of want.subs) {
          if (!s.links.length) { out.subs.push(true); continue; }
          await into(s, want.subs);
          const got = await run('measure', s.links);
          out.subs.push(Object.values(got.parts).filter(p => p.shown && p.box[0] < NARROW.width - 4 && p.box[0] + p.box[2] > 4).length * 2 >= s.links.length);      // (beside the window is not open)
          await back(s, want.subs);
        }
        // a small phone: every link can still be brought into view
        await page.setViewportSize({ width: NARROW.width, height: 460 });
        await wait(80);
        out.unreached = links.length ? await run('reach', links.filter(id => m.parts[id]?.shown)) : [];
        await page.setViewportSize(NARROW);
        if (want.wire) {
          await page.keyboard.press('Escape');
          await wait(60); await run('rest');
          const after = await run('measure', of);
          out.stays = Object.values(after.parts).filter(p => p.hit).length > Object.values(shut.parts).filter(p => p.hit).length + 1;
        }
        return out;
      },
    };
  }

  /**
   * What a visitor sees when a page opens, as a small JPEG: the first 1600
   * points of it at the width of a computer, at half their size. { url } is a
   * page of the old site and { href } one of the copy, as its files are now.
   * null when the page did not open or its picture would not get small enough.
   */
  async function picture({ url = '', href = '' }) {
    const at = 'http://copy.kiln.invalid', high = 1600, most = 120 * 1024;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 0.5, userAgent: ua, reducedMotion: 'no-preference', serviceWorkers: 'block', ignoreHTTPSErrors: true });
    const take = async () => {
      const page = await ctx.newPage();
      page.on('dialog', d => d.dismiss().catch(() => {}));
      if (href) await serveCopy(ctx, page, () => readFileSync(path.join(out, decodeURIComponent(href), /\.html?$/i.test(href) ? '' : 'index.html'), 'utf8'), at);
      else await ctx.route('**/*', calmly((route) => {
        const q = route.request(), u = q.url();
        if (COUNTERS.test(u)) return route.abort();
        const f = q.method() === 'GET' && ['stylesheet', 'image', 'font'].includes(q.resourceType()) ? held(u) : null;
        return f ? answer(route, f) : route.continue();
      }));
      const came = await page.goto(href ? at + href : url, { waitUntil: 'load', timeout: 12000 }).catch((e) => { if (!/Timeout/i.test(e.message)) throw e; return null; });
      if (came && came.status() >= 400) return null;
      await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
      // what comes only when it is scrolled to is scrolled to
      await page.evaluate(async (end) => {
        const to = (top) => scrollTo({ top, behavior: 'instant' });
        for (let y = 0; y < end; y += 450) { to(y); await new Promise(r => setTimeout(r, 90)); }
        to(0);
      }, high);
      await page.waitForTimeout(400);
      const tall = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0));
      for (const quality of [60, 45, 30]) {
        const shot = await page.screenshot({ type: 'jpeg', quality, fullPage: true, clip: { x: 0, y: 0, width: 1280, height: Math.min(high, Math.max(tall, 200)) }, animations: 'disabled', timeout: 8000 });
        if (shot.length <= most) return shot;
      }
      return null;
    };
    try { return await within(30000, take()); } finally { await ctx.close().catch(() => {}); }
  }

  /** Is the file this address of the copy names among the copy's files, with something in it? */
  const has = (address, at = 'http://copy.kiln.invalid') => {
    try { const u = new URL(address); if (u.origin !== at) return false; const file = path.join(out, decodeURIComponent(u.pathname)); return file.startsWith(out + path.sep) && (statSync(file, { throwIfNoEntry: false })?.size || 0) > 0; } catch { return false; }
  };
  return { browserPath: found.path, sandboxed: browser.sandboxed, original, copy, bench, picture, has, close: () => browser.close().catch(() => {}) };
}

/**
 * Compare every page with its original and mend what can be mended.
 *
 *   pages   [{ id, href, url, html, drawn }]: html as it was read
 *   clean   (id, numberedHtml, { sheet }) → the page as the copy will have it, numbers kept
 *   fetch   (numberedHtml, url) → brings in the files the page now names
 *   until   the time (ms) after which no more pages are opened
 *   shim    whether the copy may have the small script that opens tabs and accordions
 *   menus   whether the old site's own phone menu is tried out for the copy (menus.mjs). It changes nothing else: each page
 *           has a `menu` more, and its html is the same with it and without
 *   stop    the time after which nothing at all is begun: what the menus take is added to `until` up to here
 *
 * Answers { pages: Map(id → { html, parts, sheet, opens, missing, before,
 * after, original, checked, error }), rules, unchecked }. html is the page as
 * read with the changes in it (null when there are none). menu: fitMenu's answer,
 * with `marked`, the numbered page with the menu in it, for menus.mjs graft.
 */
export async function compareAll({ checker, rules, pages, clean, fetch: files, until, stop = until, shim = true, menus = false, atOnce = 3, say = () => {}, now = Date.now }) {
  const out = new Map(), taught = [], waiting = [...pages], waits = new Map(pages.map(p => [p.id, waitsOf()]));
  let used = 0, spent = 0;
  // (many pictures from a slow server are no fault of the page: the time they take is not held against it, as long as there is any)
  const last = Math.min(stop, until + 90000);
  const bring = (p, h) => waits.get(p.id).wait(files(h, p.url));
  /** Compare one page. With menus: what is needed to try its menu afterwards. */
  const one = async (p) => {
    const stamped = stampPage(p.html), tree = treeOf(stamped);
    const orig = await checker.original({ url: p.url, stamped, drawn: p.drawn, menu: shim && menus });
    try { return await compare(p, stamped, tree, orig); } catch (e) { orig.leave?.(); throw e; }
  };
  const compare = async (p, stamped, tree, orig) => {
    const down = { wide: orig.wide.scroll?.y, narrow: orig.narrow.scroll?.y };
    const first = await checker.copy(clean(p.id, stamped, { sheet: false }), p.href, undefined, { down });
    const moves = orig.moves = planMoves({ orig, first, tree, rules, shim });
    let ch = planChanges({ orig, copy: first, tree, rules, shim });
    const planned = ch, before = distance(orig, first, tree) + costOf(unseenPieces(ch, null));
    let bestOf = { d: before, look: first, ch: null, shape: tree };
    let shape = tree;     // the parts may stand in other places once the page is changed
    const make = async (c) => { const h = changePage(stamped, c); shape = treeOf(h); await bring(p, h); const html = clean(p.id, h, { sheet: usesSheet(c) }); return checker.copy(usesScript(c) ? withOpen(html) : html, p.href, undefined, { down }); };
    if (!isEmpty(ch)) {
      const far = (l) => distance(orig, l, shape) + costOf(unseenPieces(planned, l)) + tooMuch(orig, l, first).reduce((n, x) => n + x.chars, 0);
      let look = await make(ch), d = far(look);
      // a row that did not come out right is taken back, and the report says what the visitor misses
      let faults = moves.faults = [];
      const heap = new Set(heaps(ch.fills, orig, look));
      if (heap.size) { ch = { ...copyChanges(ch), fills: ch.fills.filter(f => !heap.has(f)) }; look = await make(ch); d = far(look); }
      moves.faults = faults = rowFaults(ch.rows, orig, look, shape);
      const wrong = new Set(faults.map(f => f.id));
      if (wrong.size) {
        for (const x of ch.rows.filter(x => wrong.has(x.id) && !(heap.size && faults.some(f => f.id === x.id && f.why === 'not there')))) moves.left.push({ id: x.id, k: x.p, n: x.slides.length, how: x.how, words: x.words, keys: x.slides.map(s => s.k), more: false });
        ch.rows = moves.rows = ch.rows.filter(x => !wrong.has(x.id));
        look = await make(ch); d = far(look);
      }
      const extra = tooMuch(orig, look, first);
      if (extra.length) { ch = lessOf(ch, extra, shape); look = await make(ch); d = far(look); }
      const gain = (ch.opens.length || [...ch.force.values()].length || ch.bars.size ? 60 : 0) + (ch.rows.length || ch.swaps.length ? 260 : 0);    // what a visitor can reach now does not show in the count
      if (d <= before + gain) bestOf = { d, look, ch, shape };
      const more = planChanges({ orig, copy: look, tree: shape, rules, shim, force: true, before: copyChanges(ch) });
      if (JSON.stringify([...more.force]) !== JSON.stringify([...ch.force])) {
        look = await make(more); d = far(look);
        if (d < bestOf.d || (bestOf.ch === null && d <= before + gain)) bestOf = { d, look, ch: more, shape };
      }
    }
    // what the old site's script told its own style sheet: settings and data attributes it wrote on the parts, and names it gives them
    // at one width only (the small script gives those in the copy). Kept where the copy then looks more like the old site.
    const names = shim ? widthClasses(orig, tree) : [], data = shim ? wroteData(orig, tree, first.asked) : [], settings = wroteSettings(orig, tree), tries = new Set();
    for (const [n, a, d] of [[1, 1, 1], [1, 0, 1], [0, 0, 1], [1, 0, 0], [0, 1, 0]]) {
      const some = [n ? names : [], a ? data : [], d ? settings : []], key = some.map(x => x.length).join();
      if (key === '0,0,0' || tries.has(key)) continue;
      tries.add(key);
      const c = bestOf.ch ? copyChanges(bestOf.ch) : { ...newChanges(), script: shim }, was = shape;
      const tell = (k, w, f) => { const l = [...(c.bars.get(k) || [])], i = l.findIndex(b => b.at === ALWAYS && (b.only || '') === w); if (i < 0) l.unshift(f({ at: ALWAYS, only: w, add: [], off: [], style: {}, set: {} })); else l[i] = f(l[i]); c.bars.set(k, l); };
      for (const x of some[0]) tell(x.k, x.w, b => ({ ...b, add: [...b.add, x.c] }));
      for (const x of some[1]) tell(x.k, x.w, b => ({ ...b, set: { ...b.set, ...x.set } }));
      for (const x of some[2]) c.force.set(x.k, [...new Set([...(c.force.get(x.k) || []), rules.name(x.d, x.w)])]);
      const look = await make(c), far = distance(orig, look, shape) + costOf(unseenPieces(planned, look));
      if (process.env.KILN_SAY) console.error('  told', key, far, bestOf.d, offLook(orig, look), offLook(orig, bestOf.look));
      if (far <= bestOf.d + 0.5 && offLook(orig, look) < offLook(orig, bestOf.look) - 0.2) { bestOf = { ...bestOf, d: far, look, ch: c, shape }; break; }
      shape = was;
    }
    // parts the script gave each its place, on a heap without it
    const taken = new Set([...(bestOf.ch?.rows || []).flatMap(x => [x.p, ...x.slides.map(s => s.k)]), ...moves.left.flatMap(l => l.keys), ...WIDTHS.flatMap(w => (orig[w].sliders || []).flatMap(x => x.slides))]);
    let heap = heapsOf(orig, bestOf.look, tree, taken);
    if (heap.length) {
      const c = bestOf.ch ? copyChanges(bestOf.ch) : { ...newChanges(), script: shim }, was = shape;
      const pictured = (w) => { const o = orig[w].parts, has = (k) => o[k]?.kind === 'picture' || !!o[k]?.bg || (tree.get(k)?.kids || []).some(has); return has; };
      for (const x of heap) for (const [k, d] of spreadOf(x, orig[x.w].parts[x.p].box, x.kids.map(k => ({ k, picture: pictured(x.w)(k) })))) c.force.set(k, [...new Set([...(c.force.get(k) || []), rules.name(d, x.w)])]);
      let look = await make(c);
      // a tile with nothing but a picture behind it is as high as the script made it
      const low = heap.flatMap(x => x.kids.map((k, i) => ({ x, k, h: Math.round(x.from[i][3]) })).filter(({ k, h }) => (look[x.w].parts[k]?.box[3] || 0) < h * 0.7));
      if (low.length) { for (const { x, k, h } of low) c.force.set(k, [...new Set([...(c.force.get(k) || []), rules.name({ 'min-height': `${h}px`, 'box-sizing': 'border-box' }, x.w)])]); look = await make(c); }
      const left = heapsOf(orig, look, tree, taken), far = distance(orig, look, shape) + costOf(unseenPieces(planned, look));
      const tall = heap.some(x => { const a = orig[x.w].parts[x.p].box[3], b = look[x.w].parts[x.p]?.box[3] || 0; return b < a * 0.5 || b > a * 1.9 + 80; });
      if (process.env.KILN_SAY) console.error('  heap', heap.length, left.length, tall, far, bestOf.d);
      if (left.length < heap.length && !tall && far <= bestOf.d + 1) { bestOf = { ...bestOf, d: far, look, ch: c, shape }; heap = left; } else shape = was;
    }
    // a header that does not look further down the page as it did on the old site scrolls away with the page
    const stiff = barFaults(orig, bestOf.look).filter(f => f.why !== 'gone' && f.k !== null && tree.has(f.k));
    if (stiff.length) {
      const c = bestOf.ch ? copyChanges(bestOf.ch) : newChanges();
      for (const f of stiff) c.force.set(f.k, [...new Set([...(c.force.get(f.k) || []), letGo(f, rules)])]);
      const look = await make(c);
      bestOf = { ...bestOf, look, ch: c, shape };
    }
    const bars = barFaults(orig, bestOf.look);
    ch = bestOf.ch;
    taught.push({ tree, orig, copy: first, changes: ch || newChanges() });
    const base = ch ? changePage(stamped, ch) : stamped;
    const sum = (x) => ({ wide: { chars: x.wide.chars, pictures: x.wide.pictures, height: x.wide.height }, narrow: { chars: x.narrow.chars, pictures: x.narrow.pictures, height: x.narrow.height } });
    out.set(p.id, { checked: true, href: p.href, blind: !orig.wide.moves || !orig.narrow.moves, html: ch ? unstampPage(base) : null, menu: null, parts: ch ? changedParts(ch) : 0, sheet: !!ch && (usesSheet(ch)), uses: ch ? rulesOf(ch) : [], opens: ch ? ch.opens.length : 0, script: !!ch && usesScript(ch), rows: ch ? ch.rows.length + ch.swaps.length : 0,
      later: moves.later, faults: moves.faults || [], bars, took: { wide: (orig.wide.scroll?.took || 0) + (orig.wide.moves?.took || 0), narrow: (orig.narrow.scroll?.took || 0) + (orig.narrow.moves?.took || 0) },
      missing: missingLines({ href: p.href, orig, copy: bestOf.look, tree: bestOf.shape, there: checker.has, heap, left: moves.left, pieces: unseenPieces(planned, bestOf.ch ? bestOf.look : null) }), original: sum(orig), before: sum(first), after: sum(bestOf.look), distance: [before, bestOf.d] });
    return orig.trial ? { orig, base, ch } : null;
  };
  // The phone menu, once the page itself is done with. Most pages of a site have the same one.
  const fitted = [], unknown = [];
  const menuFor = async (p, { orig, base, ch }) => {
    let b;
    try {
      const menu = await orig.trial();
      b = await checker.bench(p.href);
      const got = await withinWork(40000, waits.get(p.id), fitMenu({ menu, html: base, url: p.url, bench: b, already: /\sdata-kiln-menu-toggle[\s=>]/.test(base), make: async (h) => { await bring(p, h); const html = clean(p.id, h, { sheet: !!ch && usesSheet(ch) }); return ch && usesScript(ch) ? withOpen(html) : html; } }), last);
      if (got.state === 'works' || got.state === 'own') fitted.push({ got, plan: got.plan, toggle: menu.toggle, box: menu.box, html: base, url: p.url, links: menu.links.map(l => l.id).concat(...(menu.subs || []).map(s => s.links.map(l => l.id))) });
      return got.plan ? { ...got, marked: changeMenu(base, got.plan).html } : got;
    } catch (e) { unknown.push({ p, base }); return { state: 'unknown', plan: null, button: true, error: String(e.message).split('\n')[0] }; }
    finally { orig.leave(); await b?.close(); }
  };
  /** For a page whose menu was not tried: the one of a page where it was, when the two are the same. */
  const carried = (p, base) => {
    const all = fitted.map(f => ({ f, c: carryMenu(f, base, p.url) })).filter(x => x.c).sort((x, y) => x.c.out.length - y.c.out.length)[0];
    if (!all) return { state: 'untried', plan: null };
    const { state, label } = all.f.got;
    return { state, label, plan: all.c.plan, out: all.c.out, carried: true, ...(all.c.plan ? { marked: changeMenu(base, all.c.plan).html } : {}) };
  };
  const worker = async () => {
    for (;;) {
      const p = waiting.shift();
      if (!p) return;
      if (now() > Math.max(until, Math.min(stop, until + spent / atOnce))) { waiting.unshift(p); return; }
      const t0 = now(), job = one(p);
      let left = null;
      try { left = await withinWork(90000, waits.get(p.id), job, last); }
      catch (e) { out.set(p.id, { checked: false, html: null, parts: 0, sheet: false, uses: [], opens: 0, missing: [], error: String(e.message).split('\n')[0] }); job.then(l => l?.orig.leave(), () => {}); }
      if (left) { const t1 = now(); out.get(p.id).menu = await menuFor(p, left); spent += now() - t1; }
      say(p, out.get(p.id), ++used, now() - t0);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, pages.length) }, worker));
  if (fitted.length) for (const { p, base } of unknown) out.get(p.id).menu = carried(p, base);
  const learned = learn(taught);
  const rest = [...waiting, ...pages.filter(p => out.get(p.id)?.checked === false)];
  for (const p of rest) {
    let stamped, ch, base;
    try { stamped = stampPage(p.html); ch = applyLearned(stamped, learned, { shim }); base = isEmpty(ch) ? stamped : changePage(stamped, ch); }
    catch (e) {   // parts thousands deep in each other: this page stays as it is, and the others are compared
      if (!(e instanceof RangeError)) throw e;
      out.set(p.id, { ...(out.get(p.id) || {}), href: p.href, checked: false, menu: null, html: null, parts: 0, sheet: false, uses: [], opens: 0, missing: [] });
      continue;
    }
    out.set(p.id, { ...(out.get(p.id) || {}), href: p.href, checked: false, menu: fitted.length ? carried(p, base) : null, html: isEmpty(ch) ? null : unstampPage(base), parts: changedParts(ch), sheet: ch.force.size > 0, uses: rulesOf(ch), opens: 0, script: usesScript(ch), bars: [], missing: [], doubt: ch.doubt });
  }
  return { pages: out, unchecked: rest.map(p => p.href), learned };
}
const copyChanges = (c) => ({ replay: new Map(c.replay), force: new Map(c.force), pictures: new Map(c.pictures), backs: new Map(c.backs), moves: [...c.moves], fills: [...c.fills], made: [...c.made], drop: new Set(c.drop), opens: [...c.opens], never: new Set(c.never), rows: [...c.rows], swaps: [...c.swaps], bars: new Map(c.bars), script: c.script, look: c.look });

/**
 * The lines for the report's "What to check": what did not come across, by
 * name, and the pages that were not compared. r is compareAll's answer with
 * hrefs, or { error } when no browser could be used.
 */
export function checkLines(r) {
  if (!r) return [];
  if (r.error) return [`- This copy was not compared with the original in a browser, so look at each page yourself: parts the old site showed with a script may be missing. ${r.error}`];
  // the page that came out most different comes first, and what 40 lines have no room for is on the pages that are most alike
  const L = [], all = [...r.pages.values()].sort((a, b) => apart(b) - apart(a)), missing = [...barLines(all.filter(p => p.bars?.length), named), ...all.flatMap(p => p.missing)];
  for (const m of missing.slice(0, 40)) L.push(`- ${m}`);
  if (missing.length > 40) L.push(`- And ${missing.length - 40} more parts like these.`);
  const blind = all.filter(p => p.checked && p.blind);
  if (blind.length) L.push(`- What changes by itself or by a press was not looked at on ${blind.slice(0, 8).map(p => named(p.href)).join(', ')}${blind.length > 8 ? ` and ${blind.length - 8} more` : ''}, for want of time. If a slider stands there on the old site, compare the two yourself.`);
  if (r.unchecked.length) {
    const u = r.unchecked;
    L.push(`- ${u.length === 1 ? 'One page was' : `${u.length} pages were`} copied and not compared with the original, for want of time or because ${u.length === 1 ? 'it' : 'one'} did not open: ${u.slice(0, 8).join(', ')}${u.length > 8 ? ` and ${u.length - 8} more` : ''}. Look at ${u.length === 1 ? 'it' : 'a few of them'} yourself.`);
    const doubt = u.filter(h => [...r.pages.values()].some(p => p.href === h && p.doubt));
    if (doubt.length) L.push(`- Hidden parts on ${doubt.slice(0, 8).join(', ')}${doubt.length > 8 ? ` and ${doubt.length - 8} more` : ''}: the copy leaves them hidden, because the old site may keep them so on purpose. If the old page shows more than the copy, that is what is missing.`);
  }
  return L;
}

/** The line at the top of the report that says the comparing was done. '' when it was not. */
export function comparedLine(r) {
  if (!r || r.error) return '';
  const all = [...r.pages.values()], done = all.filter(p => p.checked).length, missing = all.reduce((n, p) => n + p.missing.length, 0) + barLines(all.filter(p => p.bars?.length), named).length, rows = all.reduce((n, p) => n + (p.rows || 0), 0), opens = all.reduce((n, p) => n + p.opens, 0);
  if (!done) return '';
  return `- Compared with the original: ${done === all.length ? (done === 1 ? 'the page was' : `all ${done} pages were`) : `${done} of the ${all.length} pages were`} opened in a browser beside the old one, at the width of a computer and of a phone, at the top and scrolled down. We also waited for what changes by itself, and pressed the arrows and dots beside it. ${missing ? `What we noticed is under "What to check" below (${missing}).` : `On ${done === 1 ? 'that page' : 'those pages'} we found nothing that shows on the old site and is missing from the copy.`}${rows ? ` ${rows === 1 ? 'One set' : `${rows} sets`} of parts that took turns on the old site (a slider, reviews that change by themselves) ${rows === 1 ? 'stands' : 'stand'} in a row now, and a visitor moves it by hand.` : ''}${opens ? ` ${opens} tab${opens === 1 ? '' : 's'} or folded part${opens === 1 ? '' : 's'} can be opened, through a small script of Kiln's own, assets/kiln-open.js.` : ''}`;
}
