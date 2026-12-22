/**
 * kiln rescue: what a person can make out of a page as it stands now, asked of
 * the old site's open phone menu and of the copy's (menus.mjs).
 *
 * A copy has no scripts, so what a script of the old site took out of the menu
 * (a link for staff, "Log out") is in the copy's page again. It is not guessed
 * from words, addresses or class names: what comes in sight when the copy's
 * menu opens must have been in sight in the old site's open menu (strangers),
 * and what was not stays out of it (leftOut). Nothing here is asked of, or
 * changes, any other part of the page.
 *
 * "In sight" is what a person could make out: not see-through, cut off,
 * covered, beside the window, of no size, or in ink like its background. What
 * the layout cannot settle is settled by the picture: the words are taken out
 * of the drawing for a moment, and when nothing changes nobody could read them.
 *
 * seenInPage runs inside the page, inkWatch drives the browser, the rest is pure.
 */
import { inflateSync } from 'node:zlib';
import { parse } from 'parse5';

const STAMP = 'data-kx';
const getAttr = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const plain = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
function walk(node, fn) {
  fn(node);
  for (const c of [...(node.childNodes || [])]) walk(c, fn);
  if (node.content) walk(node.content, fn);
}

// ─── in the page ─────────────────────────────────────────────────────────────

/** Runs in the original when its menu is tried, and in the copy: puts what looks on window.__kilnEyes. */
export function seenInPage() {
  if (window.top !== window || window.__kilnEyes) return;
  const K = 'data-kx', FAR = 1e9, DIM = 0.1, DOES = 'a[href], button';
  const NOT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD', 'TITLE', 'BASE', 'BR', 'WBR', 'SOURCE', 'TRACK', 'PARAM', 'DATALIST', 'OPTION', 'OPTGROUP']);
  const DRAWN = /^(IMG|SVG|VIDEO|CANVAS|IFRAME|EMBED|OBJECT|AUDIO|METER|PROGRESS)$/;
  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim(), plain = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
  const isBig = (el) => el === document.documentElement || el === document.body;
  const meet = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const boxOf = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const NONE = { l: 0, t: 0, r: 0, b: 0 };
  const recs = new Map(), byPart = new Map(), stood = new Set(), veiled = new Set(), owns = new Map();
  let pending = [], sheet = null;

  function finish() {
    for (const a of document.getAnimations ? document.getAnimations() : []) {
      try { if (a.playState === 'running' && (!a.timeline || a.timeline === document.timeline) && a.effect.getComputedTiming().endTime !== Infinity) a.finish(); } catch { /* one that cannot be ended */ }
    }
  }
  const rgba = (c) => { const m = /^rgba?\(([^)]+)\)$/.exec(c || ''); if (!m) return null; const v = m[1].split(/[ ,/]+/).map(Number); return v.length < 4 ? [...v.slice(0, 3), 1] : v; };
  const near_ = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

  /** What clip-path leaves of the part: false, nothing. */
  function clipLeaves(c, r) {
    let m = /^inset\(([^)]*)\)/.exec(c);
    if (m) {
      const v = m[1].split(/\s+round\s+/)[0].trim().split(/\s+/), [t, ri = t, b = t, l = ri] = v, of = (x, size) => (/%$/.test(x) ? parseFloat(x) / 100 : size ? parseFloat(x) / size : 0) || 0;
      return !(of(t, r.height) + of(b, r.height) > 0.97 || of(l, r.width) + of(ri, r.width) > 0.97);
    }
    return !/^(circle|ellipse)\(0(\.0+)?(px|%)?[\s)]/.test(c);
  }

  /**
   * Every part in sight by the layout as the page stands now. Answers
   * [{ el, k, at, kind, t, i, h, src, b, boxes, geo, doubt }]: k its number,
   * at the nearest numbered part around it, i which of its own pieces of text,
   * geo: it stands outside the window, so nothing could be asked of the picture.
   */
  function look() {
    finish();
    const W = innerWidth, H = innerHeight, out = [], range = document.createRange();
    const put = (el, up, more, rects, ink = null) => {
      const lit = [];
      for (const q of rects) { const c = meet(q, up.clip); if (c.r - c.l >= more.min && c.b - c.t >= (more.min > 3 ? 4 : 3)) lit.push(c); }
      if (!lit.length) return;
      const k = el.getAttribute(K), a = up.link;
      const boxes = lit.map(c => ({ l: Math.max(c.l, 0), r: Math.min(c.r, W), t: Math.max(c.t, 0), b: Math.min(c.b, H) })).filter(c => c.b - c.t >= 3 && c.r - c.l >= 1.5).sort((x, y) => (y.r - y.l) * (y.b - y.t) - (x.r - x.l) * (x.b - x.t)).slice(0, 3);
      const { min, ...rest } = more, q = lit[0];
      out.push({ el, k, at: k ?? up.at, kind: '', t: '', i: 0, src: '', h: a ? a.href : '', a: a ? a.getAttribute(K) : null, ...rest, b: [q.l, q.t + scrollY, q.r - q.l, q.b - q.t].map(Math.round), boxes, geo: !boxes.length, doubt: up.doubt || up.op < 0.3, ink, op: up.op });
    };
    const visit = (el, from) => {
      if (NOT.has(el.tagName)) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.contentVisibility === 'hidden') return;
      const r = el.getBoundingClientRect(), big = isBig(el), tag = el.tagName.toUpperCase();
      const fo = /opacity\(([\d.]+)(%?)\)/.exec(cs.filter), op = from.op * Number(cs.opacity) * (fo ? Number(fo[1]) / (fo[2] ? 100 : 1) : 1);
      if (op < DIM) return;
      const fixed = cs.position === 'fixed' && !big, moved = cs.transform !== 'none' || cs.perspective !== 'none' || cs.translate !== 'none', placed = cs.position !== 'static' || moved;
      let clip = fixed ? from.clipFix : cs.position === 'absolute' ? from.clipPos : from.clip, doubt = from.doubt;
      // what is held in the window and begins below it is out of sight for good; what only runs on below a low one is not
      if (fixed && r.height > 0 && (r.top >= H - 1 || r.bottom <= 1)) clip = NONE;
      if (cs.clipPath !== 'none') { if (!clipLeaves(cs.clipPath, r)) return; doubt = true; }
      if ((cs.maskImage || cs.webkitMaskImage || 'none') !== 'none' || (cs.filter !== 'none' && !/^drop-shadow/.test(cs.filter)) || cs.mixBlendMode !== 'normal' || cs.backfaceVisibility === 'hidden') doubt = true;
      const cut = /absolute|fixed/.test(cs.position) && /^rect\(([^)]*)\)/.exec(cs.clip || '');
      if (cut) { const [t, ri, b, l] = cut[1].split(/[ ,]+/).map(v => (v === 'auto' ? null : parseFloat(v))); clip = meet(clip, { l: l === null ? -FAR : r.left + l, t: t === null ? -FAR : r.top + t, r: ri === null ? FAR : r.left + ri, b: b === null ? FAR : r.top + b }); }
      const at = el.getAttribute(K) ?? from.at, link = tag === 'A' && el.hasAttribute('href') ? el : from.link;
      const own = { op, clip, doubt, at: from.at, link }, visible = cs.visibility === 'visible', size = parseFloat(cs.fontSize);
      let inner = clip;
      if (!big && cs.display !== 'inline' && cs.display !== 'contents' && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')) {
        const q = meet(clip, boxOf(r)), hand = (o, all, one) => /auto|scroll/.test(o) && all > one + 1;
        if (q.r - q.l < 2 || q.b - q.t < 2) inner = NONE;
        else {
          inner = { l: cs.overflowX === 'visible' ? clip.l : q.l, r: cs.overflowX === 'visible' ? clip.r : q.r, t: cs.overflowY === 'visible' ? clip.t : q.t, b: cs.overflowY === 'visible' ? clip.b : q.b };
          // what can be brought into view by hand is not hidden
          if (hand(cs.overflowX, el.scrollWidth, el.clientWidth)) { if (cs.direction === 'rtl') { inner.r = r.right - el.scrollLeft; inner.l = inner.r - el.scrollWidth; } else { inner.l = r.left - el.scrollLeft; inner.r = inner.l + el.scrollWidth; } }
          if (hand(cs.overflowY, el.scrollHeight, el.clientHeight)) { inner.t = r.top - el.scrollTop; inner.b = inner.t + el.scrollHeight; }
        }
      }
      let words = false;
      if (visible && !/^(TEXTAREA|SELECT|IFRAME|OBJECT|VIDEO|AUDIO|CANVAS|SVG)$/.test(tag)) {
        let i = -1;
        for (const n of el.childNodes) {
          if (n.nodeType !== 3 || !n.data.trim()) continue;
          i++; words = true;
          if (size < 3) continue;
          const c = rgba(cs.webkitTextFillColor) || rgba(cs.color), clear = !!c && c[3] * op < DIM;
          const other = cs.textShadow !== 'none' || parseFloat(cs.webkitTextStrokeWidth) > 0 || /text/.test(cs.webkitBackgroundClip || '');
          if (clear && !other) continue;
          range.selectNodeContents(n);
          put(el, { ...own, clip: inner, doubt: doubt || clear }, { min: 1.5, t: squash(n.data), i, node: n, whole: other }, [...range.getClientRects()].map(boxOf), other ? null : c);
        }
      }
      if (visible) {
        const src = () => { try { return el.currentSrc || el.src || el.data || ''; } catch { return ''; } };
        if (DRAWN.test(tag)) {
          // (a picture that did not come has no size of its own, and is not hidden for that)
          const late = tag === 'IMG' && (!el.complete || !el.naturalWidth) && (r.width < 4 || r.height < 4);
          if (late) out.push({ el, k: el.getAttribute(K), at, kind: 'picture', t: '', i: 0, src: src(), h: link ? link.href : '', a: null, b: [0, 0, 0, 0], boxes: [], geo: true, doubt: false, late: true });
          else put(el, own, { min: 4, kind: 'picture', src: src(), t: squash(el.getAttribute('alt')) }, [boxOf(r)]);
        } else if (tag === 'INPUT' ? el.type !== 'hidden' : /^(SELECT|TEXTAREA)$/.test(tag)) {
          put(el, own, { min: 4, kind: 'field', t: squash(tag === 'SELECT' ? '' : /^(checkbox|radio|range|color|file|password)$/.test(el.type) ? '' : el.value || el.placeholder) }, [boxOf(r)]);
          if (tag === 'SELECT' && out.length && out[out.length - 1].el === el) for (const o of el.querySelectorAll('option')) if (getComputedStyle(o).display !== 'none' && !o.hidden && squash(o.label)) out.push({ el: o, k: o.getAttribute(K), at: o.getAttribute(K) ?? at, kind: 'option', t: squash(o.label), i: 0, src: '', h: '', a: null, b: [0, 0, 0, 0], boxes: [], geo: true, doubt: false });
        } else if (/^(A|BUTTON|SUMMARY)$/.test(tag) && !words) put(el, own, { min: 4, kind: 'press' }, [boxOf(r)]);
        if (/url\(/.test(cs.backgroundImage) && r.width >= 20 && r.height >= 20) put(el, own, { min: 4, kind: 'back', src: (/url\("?([^")]+)/.exec(cs.backgroundImage) || [])[1] || '' }, [boxOf(r)]);
      }
      if (!DRAWN.test(tag) && !/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) for (const where of ['before', 'after']) {
        const ps = getComputedStyle(el, `::${where}`);
        if (/^(none|normal|""|'')$/.test(ps.content) || ps.display === 'none' || ps.visibility !== 'visible' || Number(ps.opacity) * op < DIM || parseFloat(ps.fontSize) < 3) continue;
        const c = rgba(ps.color), t = squash(ps.content.replace(/attr\(([\w-]+)[^)]*\)/g, (_, n) => `"${el.getAttribute(n) || ''}"`).replace(/^"|"$/g, '').replace(/" "|"\s*"/g, ''));
        if (!t || (c && c[3] < DIM) || (/absolute|fixed/.test(ps.position) && (parseFloat(ps.left) < -W || parseFloat(ps.top) < -FAR / 1e5))) continue;
        put(el, own, { min: 1, kind: where, t }, [boxOf(r.width >= 1 && r.height >= 3 ? r : { left: r.left, top: r.top, right: r.left + 6, bottom: r.top + 6 })]);
      }
      if (tag === 'SELECT' || tag === 'TEXTAREA' || DRAWN.test(tag)) return;
      const next = { op, doubt, at, link, clip: inner, clipPos: placed ? inner : from.clipPos, clipFix: moved ? inner : from.clipFix };
      if (tag === 'DETAILS' && !el.open) { const s = [...el.children].find(c => c.tagName === 'SUMMARY'); if (s) visit(s, next); return; }
      for (const c of el.children) visit(c, next);
    };
    const all = { l: 0, r: W, t: -scrollY, b: FAR };
    visit(document.body, { op: 1, doubt: false, at: null, link: null, clip: all, clipPos: all, clipFix: { l: 0, r: W, t: 0, b: FAR } });
    return out;
  }

  /** What lies over a part, and what is behind it: sets `over` (something is), `doubt` (only the picture can tell). */
  function stack(list) {
    const hits = new CSSStyleSheet();
    hits.replaceSync('*,*::before,*::after{pointer-events:auto!important}');
    const had = [...document.adoptedStyleSheets];
    document.adoptedStyleSheets = [...had, hits];
    try {
      for (const x of list) {
        if (x.geo || x.kind === 'before' || x.kind === 'after') continue;
        let free = false, cover = null;
        for (const q of x.boxes) for (const p of [0.5, 0.12, 0.88]) {
          if (free) break;
          const here = document.elementsFromPoint(q.l + (q.r - q.l) * p, (q.t + q.b) / 2), i = here.findIndex(e => e === x.el || x.el.contains(e));
          if (!here.length) continue;
          const paints = (e) => { const cs = getComputedStyle(e), c = rgba(cs.backgroundColor); return !c || c[3] > 0.04 || cs.backgroundImage !== 'none' || DRAWN.test(e.tagName.toUpperCase()) || cs.backdropFilter !== 'none' || ['::before', '::after'].some(w => !/^(none|normal)$/.test(getComputedStyle(e, w).content)); };
          const above = (i < 0 ? here : here.slice(0, i)).filter(e => e.contains(x.el) || paints(e));
          if (i < 0 || above.length) { cover ||= above[0] || here[0]; continue; }
          free = true;
          if (!x.ink) continue;
          // the ink against the first thing behind it that has a colour
          for (const e of here.slice(i)) {
            const cs = getComputedStyle(e), c = rgba(cs.backgroundColor);
            if (cs.backgroundImage !== 'none' || (e !== x.el && DRAWN.test(e.tagName.toUpperCase())) || !c) { x.doubt = true; break; }
            if (c[3] > 0.9) { if (near_(c, x.ink) < 60) x.doubt = true; break; }
            if (c[3] > 0.04 || e.tagName === 'HTML') { if (near_(c[3] > 0.04 ? c : [255, 255, 255], x.ink) < 90) x.doubt = true; if (e.tagName === 'HTML') break; }
          }
        }
        if (free || !cover) continue;
        x.over = true; x.doubt = true;
      }
    } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== hits); }
  }

  /** Is this part, or one around it, kept from sight by its own look: nearly clear, clipped to nothing, far off the page? Told from the style alone, so also of a part in a list that is shut. */
  function hides(e, memo = new Map()) {
    if (!e || isBig(e)) return false;
    if (!memo.has(e)) {
      const cs = getComputedStyle(e), px = (v) => (/px$/.test(v) ? parseFloat(v) : 0), far = (v) => px(v) < -500, off = /absolute|fixed|relative/.test(cs.position);
      const rect = /absolute|fixed/.test(cs.position) && /^rect\(([^)]*)\)/.exec(cs.clip || ''), cut = rect && rect[1].split(/[ ,]+/).map(v => (v === 'auto' ? null : parseFloat(v)));
      const m = /^matrix\(([^)]*)\)/.exec(cs.transform || ''), t = m && m[1].split(',').map(Number), shift = (cs.translate === 'none' ? '' : cs.translate).split(' ').map(px);
      memo.set(e, Number(cs.opacity) < DIM || (cs.clipPath !== 'none' && !clipLeaves(cs.clipPath, { width: 100, height: 100 })) || !!(cut && cut[0] !== null && cut[1] !== null && cut[2] !== null && cut[3] !== null && (cut[2] - cut[0] < 2 || cut[1] - cut[3] < 2))
        || (off && (far(cs.top) || far(cs.left))) || far(cs.marginLeft) || far(cs.marginTop) || far(cs.textIndent) || !!(t && (Math.abs(t[0]) + Math.abs(t[1]) < 0.02 || t[5] < -900)) || (shift[1] || 0) < -900 || hides(e.parentElement, memo));
    }
    return memo.get(e);
  }
  /** Which of these numbered parts are kept from sight that way. */
  const hidden = (ks) => { const memo = new Map(); return ks.filter(k => { const l = [...document.querySelectorAll(`[${K}="${k}"]`)]; return l.length && l.every(e => hides(e, memo)); }); };
  /** What has a place on the page now, whoever may make it out: never what is hidden, folded to nothing or beside the window. What only its own look keeps from sight is `veiled`. */
  function standing(list) {
    const thin = new Map(), folded = (e) => { if (!e || isBig(e)) return false; if (!thin.has(e)) { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); thin.set(e, ((r.height < 3 && cs.overflowY !== 'visible') || (r.width < 3 && cs.overflowX !== 'visible')) || folded(e.parentElement)); } return thin.get(e); };
    const memo = new Map(), say = (k, t) => { const s = owns.get(k) || new Set(); if (t && s.size < 14) s.add(t); owns.set(k, s); };
    for (const x of list) if (x.k !== null) stood.add(x.k);
    for (const e of document.querySelectorAll(`[${K}]`)) {
      const k = e.getAttribute(K);
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > 1 && r.left < innerWidth - 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !folded(e.parentElement)) {
        if (!stood.has(k)) { if (r.bottom + scrollY < 1 || hides(e, memo)) { veiled.add(k); continue; } stood.add(k); }
        // what it says itself, and all that is in it: a script may put other words in the same place
        const t = plain([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' '));
        say(k, t); if (e.childElementCount && e.textContent.length < 400) say(k, plain(e.textContent));
      }
    }
  }
  const sure = (v) => !!(v.yes || (v.geo && !v.no) || v.unsure);
  const keyOf = (x) => `${x.k ?? `u${x.at}`}|${x.kind}|${x.i}|${x.t}|${x.h}|${x.kind === 'picture' ? x.src : ''}`;
  /**
   * Look at the whole page, and write down what is in sight. `ask`: what the
   * layout cannot settle is asked of the picture; else it is only marked.
   * When the picture says no of a part that nothing lies over, the page is
   * looked at afresh a moment later (`again`): a menu that is still being
   * opened may be drawn anew, or stand elsewhere, by then.
   */
  async function note({ ask = true, again = false } = {}) {
    const list = look(), times = new Map(), whole = new Map(), open = [];
    stack(list);
    standing(list);
    for (const x of list) {
      const key = keyOf(x); let v = recs.get(key);
      if (!v) recs.set(key, v = { k: x.k, at: x.at, kind: x.kind, t: x.t, i: x.i, h: x.h, src: x.src, a: x.a, yes: 0, no: 0, geo: 0, most: 0, unsure: 0 });
      times.set(key, (times.get(key) || 0) + 1);
      v.most = Math.max(v.most, times.get(key));
      if (x.geo) v.geo = 1;
      else if (!x.doubt) v.yes = 1;
      else if (!ask) v.unsure = 1;
      else if (!v.yes) { if (again && x.over) continue; if (v.no < 2 && open.length < 160) open.push({ x, v }); else if (v.no < 1) v.yes = 1; }
    }
    if (open.length) {
      const yes = await picture(open.map(a => a.x));
      open.forEach((a, i) => { if (yes.has(i)) a.v.yes = 1; else a.v.no++; });
      if (!again && open.some((a, i) => !yes.has(i) && !a.x.over)) { await new Promise(r => setTimeout(r, 400)); await note({ ask, again: true }); }
    }
    // what each part says, of the words a visitor could make out: a script may have put every letter in a part of its own
    for (const x of list) if (!x.kind && x.at !== null && sure(recs.get(keyOf(x)))) whole.set(x.at, (whole.get(x.at) || '') + plain(x.t));
    for (const [k, t] of whole) { const p = byPart.get(k) || new Set(); if (p.size < 14) p.add(t); byPart.set(k, p); }
  }
  /** Which of these change the drawing when they are taken out of it: their places in the list. */
  async function picture(list) {
    if (!window.__kilnInk) return new Set(list.map((_, i) => i));
    const layers = [];
    const apart = (a, b) => a.boxes.every(p => b.boxes.every(q => p.r + 2 < q.l || q.r + 2 < p.l || p.b + 1 < q.t || q.b + 1 < p.t));
    list.forEach((x, i) => { const l = layers.find(l => l.every(j => apart(list[j], x))); if (l) l.push(i); else layers.push([i]); });
    pending = layers.slice(0, 7).map(l => l.map(i => list[i]));
    const yes = new Set(await window.__kilnInk(layers.slice(0, 7).map(l => l.map(i => ({ i, boxes: list[i].boxes, free: !list[i].over })))));
    for (const l of layers.slice(7)) for (const i of l) yes.add(i);
    pending = [];
    return yes;
  }
  let gone = [];
  /** Take the n-th layer of `pending` out of the drawing; -1 puts everything back. Nothing of the page itself is changed. */
  function blank(n) {
    for (const a of gone) { try { a.cancel(); } catch { /* its part has gone */ } }
    gone = [];
    CSS.highlights?.delete('kiln-ink');
    if (sheet) { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); sheet = null; }
    if (n < 0 || !pending[n]) return;
    const ranges = [];
    for (const x of pending[n]) {
      if (x.node && !x.whole && CSS.highlights) { const g = document.createRange(); g.selectNodeContents(x.node); ranges.push(g); continue; }
      try { gone.push(x.el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1000, iterations: Infinity, ...(/^(before|after)$/.test(x.kind) ? { pseudoElement: `::${x.kind}` } : {}) })); } catch { /* left as it is */ }
    }
    if (!ranges.length) return;
    sheet = new CSSStyleSheet();
    sheet.replaceSync('::highlight(kiln-ink){color:transparent!important;-webkit-text-fill-color:transparent!important;background-color:transparent;text-decoration-color:transparent;text-shadow:none}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    CSS.highlights.set('kiln-ink', new Highlight(...ranges));
  }

  /** Everything in sight since the last clear(). `doubt`: only the picture could tell, and it was not asked. */
  const told = () => ({ list: [...recs.values()].filter(sure).map(({ yes, no, geo, unsure, ...v }) => ({ ...v, doubt: !yes && !(geo && !no) })), whole: [...byPart].map(([k, s]) => [k, [...s]]), here: [...new Set([...document.querySelectorAll(`[${K}]`)].map(e => e.getAttribute(K)))],
    links: [...document.querySelectorAll(DOES)].slice(0, 3000).map(e => [e.getAttribute(K), plain(e.textContent), e.tagName === 'A' ? e.href : '']), stood: [...stood], veiled: [...veiled].filter(k => !stood.has(k)), owns: [...owns].map(([k, s]) => [k, [...s]]) });
  const shown = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  /** Open each folded <details> in `root` in turn, as a visitor may. */
  async function folds(root, o, most = 14) {
    for (const d of [...root.querySelectorAll('details:not([open])')].slice(0, most)) { if (!shown(d.querySelector('summary'))) continue; d.open = true; await note(o); d.open = false; }
  }
  /** Was this part, or anything in it, in sight before now? */
  const saw = (el) => { const ks = new Set([el, ...el.querySelectorAll('*')].map(e => e.getAttribute(K)).filter(k => k !== null)), t = squash(el.textContent); for (const v of recs.values()) if (sure(v) && (v.k !== null ? ks.has(v.k) : ks.size === 0 && v.t === t && v.h === (el.href || ''))) return true; return false; };
  /** The parts something moves, sizes or fades as we look: a picture that floats up and down stands elsewhere at every look. */
  const GOES = /^(transform|translate|scale|rotate|offset(Distance|Path)|left|top|right|bottom|inset|margin|padding|width|height|max|min|fontSize|letterSpacing|lineHeight|gap|flex|opacity|visibility|display|clip)/;
  const going = () => new Set(document.getAnimations().filter(a => { try { return a.playState === 'running' && a.effect.getKeyframes().some(f => Object.keys(f).some(p => GOES.test(p))); } catch { return false; } }).map(a => a.effect.target));
  /** What stands where, for a page looked at twice. `m`: it moves by itself. */
  const places = () => { const l = look(), on = going(), m = (el) => { for (let e = el; e && on.size; e = e.parentElement) if (on.has(e)) return true; return false; }; stack(l); return l.filter(x => !x.late).map(x => ({ k: x.k, t: x.t, kind: x.kind, i: x.i, b: x.b, o: !x.over, m: m(x.el) })); };
  window.__kilnEyes = { note, hidden, told, folds, saw, places, blank, clear: () => { recs.clear(); byPart.clear(); stood.clear(); veiled.clear(); owns.clear(); } };
}

// ─── the picture ─────────────────────────────────────────────────────────────

/** A PNG as the browser writes it (8 bits, not interlaced) → { w, h, n, data }: n values for each point. */
export function pixelsOf(buf) {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), n = buf[25] === 6 ? 4 : buf[25] === 2 ? 3 : 0, parts = [];
  if (!n || buf[24] !== 8 || buf[28]) throw new Error('a picture of another kind');
  for (let at = 8; at < buf.length;) { const size = buf.readUInt32BE(at); if (buf.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(buf.subarray(at + 8, at + 8 + size)); at += size + 12; }
  const raw = inflateSync(Buffer.concat(parts)), row = w * n, data = new Uint8Array(row * h);
  for (let y = 0, from = 0; y < h; y++) {
    const kind = raw[from++], at = y * row, up = at - row;
    for (let x = 0; x < row; x++) {
      const a = x >= n ? data[at + x - n] : 0, b = y ? data[up + x] : 0;
      let add = 0;
      if (kind === 1) add = a; else if (kind === 2) add = b; else if (kind === 3) add = (a + b) >> 1;
      else if (kind === 4) { const c = x >= n && y ? data[up + x - n] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      data[at + x] = raw[from + x] + add;
    }
    from += row;
  }
  return { w, h, n, data };
}
const INK = 20;
/** How many points in these boxes are other in `b` than in `a`, and are the same in `a` and `again` (what moves by itself does not count). */
export function changedPoints(a, b, again, boxes, { most = 6, ink = INK } = {}) {
  let count = 0;
  for (const q of boxes) for (let y = Math.max(0, Math.floor(q.t)); y < Math.min(a.h, Math.ceil(q.b)); y++) for (let x = Math.max(0, Math.floor(q.l)); x < Math.min(a.w, Math.ceil(q.r)); x++) {
    const i = (y * a.w + x) * a.n;
    let d = 0, s = 0;
    for (let c = 0; c < 3; c++) { d = Math.max(d, Math.abs(a.data[i + c] - b.data[i + c])); if (again) s = Math.max(s, Math.abs(a.data[i + c] - again.data[i + c])); }
    if (d >= ink && s < ink / 2 && ++count >= most) return count;
  }
  return count;
}
/** A camera for one open page: the window, or a part of the whole page. (The browser asked by hand, Page.captureScreenshot, leaves out the lowest 87 points of the window.) */
export const cameraOf = (page) => async (clip = null) => pixelsOf(await page.screenshot({ animations: 'allow', caret: 'initial', scale: 'css', ...(clip ? { fullPage: true, clip } : {}) }));
/**
 * Lets the page ask which of its parts change the picture (window.__kilnInk).
 * On a busy computer a menu may still slide or fade in when it is asked for, or
 * a corner of the window may not be drawn yet. So only a still picture can say
 * no, and of a part that nothing lies over (`free`) only all pictures together.
 */
export async function inkWatch(page, rounds = [250, 600, 1200]) {
  const shoot = cameraOf(page);
  await page.exposeBinding('__kilnInk', async (_, layers) => {
    const yes = new Set(), take = (n) => page.evaluate((n) => window.__kilnEyes.blank(n), n);
    let left = layers.map((l, n) => ({ l, n }));
    try {
      for (let r = 0; left.length; r++) {
        const a = await shoot(), shots = new Map();
        for (const { n } of left) { await take(n); shots.set(n, await shoot()); }
        await take(-1);
        const again = await shoot(), next = [];
        for (const { l, n } of left) {
          const open = l.filter(({ i, boxes, free }) => { if (changedPoints(a, shots.get(n), again, boxes) >= 4) { yes.add(i); return false; } return free || changedPoints(a, again, null, boxes, { ink: INK / 2 }) >= 4; });
          if (open.length) next.push({ l: open, n });
        }
        left = next;
        if (!left.length || r >= rounds.length) break;
        await page.waitForTimeout(rounds[r]);
      }
    } catch { for (const { l } of left) for (const { i } of l) yes.add(i); await take(-1).catch(() => {}); }
    return [...yes];
  });
  return shoot;
}

// ─── what may be seen ────────────────────────────────────────────────────────

const HIGH = /^(html|body|main)$/;
/** Each numbered part of a page: { tag, up, kids, href, n }, with the parts that wait in a <template> for the menu to open. */
export function partsOf(html) {
  const by = new Map();
  const go = (n, up) => {
    const k = n.attrs && getAttr(n, STAMP);
    if (k !== undefined && k !== null) { by.set(k, { n, up, tag: n.tagName, href: n.tagName === 'a' ? getAttr(n, 'href') : undefined, kids: [] }); by.get(up)?.kids.push(k); up = k; }
    for (const c of n.childNodes || []) go(c, up);
    if (n.content) go(n.content, up);
  };
  go(parse(String(html)), null);
  return by;
}
/** An address in full; an empty one for a part that is no link. */
export const full = (h, base) => { if (h === undefined || h === null) return ''; try { return new URL(h, base).href; } catch { return String(h); } };
const wordy = (t) => /[\p{L}\p{N}]{2}/u.test(String(t).replace(/[\ue000-\uf8ff]/g, ''));
/** The same page, but for what a script hung behind its address to count by; "" is no page. */
const samePage = (a, b) => { const cut = (h) => String(h || '').replace(/[?#].*$/, ''); return !!a && !!b && cut(a) === cut(b) && !/[?&][^=]*=|#/.test(b); };
/** Words without the number that stands in brackets behind them: "Basket (2)" is "Basket (0)". */
const counted = (t) => plain(t).replace(/\(\d{1,3}\)$/, '()');
/** Everything under a part, itself first. */
export const under = (page, k) => { const out = [k]; for (let i = 0; i < out.length; i++) out.push(...(page.get(out[i])?.kids || [])); return out; };
const wordsIn = (n) => { let t = ''; walk(n, c => { if (c.nodeName === '#text' && !/^(script|style|noscript|template)$/.test(c.parentNode?.tagName || '')) t += ` ${c.value}`; }); return squash(t); };
/** What a part says, for the report. */
export const saidBy = (page, k) => (page.has(k) ? wordsIn(page.get(k).n) || squash(under(page, k).map(x => page.get(x).n).map(n => getAttr(n, 'alt') || getAttr(n, 'placeholder') || getAttr(n, 'aria-label') || '').join(' ')) : '');

/**
 * What comes in sight in the copy when its menu opens, and was not in sight in
 * the old site's open menu. shut, open: what the copy shows with its menu shut
 * and open (told().list); seen: told() of the old site's open menu; page:
 * partsOf the copy's numbered page; url: the old page's address. The same part
 * has to say the same words at the same address. A part a script had drawn anew
 * has no number any more: then the same words at the same address will do.
 */
export function strangers({ shut, open, seen, page, url }) {
  const key = (x) => [x.k ?? `u${x.at}`, x.kind, x.i, x.t, x.h].join('|'), before = new Map(), old = new Map(), whole = new Map(seen.whole), here = new Set(seen.here);
  for (const x of shut) before.set(key(x), (before.get(key(x)) ?? true) && !!x.doubt);
  for (const v of seen.list) { const k = v.k ?? v.at; old.set(k, [...(old.get(k) || []), v]); }
  const drawn = seen.list.filter(v => v.k === null || !page.has(v.k) || /^m/.test(v.k));
  const fine = (x) => {
    if ((x.kind === 'before' || x.kind === 'after') && !wordy(x.t)) return true;                    // an arrow, a plus
    const to = x.a !== null && x.a !== undefined ? full(page.get(x.a)?.href, url) : '', its = (old.get(x.k) || []).filter(v => v.h === to || (x.k !== null && samePage(v.h, to))), w = plain(x.t), like = (v) => v.kind === x.kind && (x.kind === 'field' || plain(v.t) === w || (!!to && counted(v.t) === counted(x.t)));
    if (x.kind === 'back' || x.kind === 'picture' ? (old.get(x.k) || []).some(v => v.kind === x.kind && (x.kind === 'back' || v.h === to)) : its.some(like)) return true;
    if (!x.kind && its.length && (whole.get(x.k) || []).some(t => t.includes(w))) return true;
    if (x.kind === 'back' && under(page, x.k).some(k => old.has(k))) return true;                    // the ground under things that were seen
    return !here.has(x.k) && drawn.some(v => like(v) && v.h === to);
  };
  // (what shows with the menu shut is no matter of the menu, unless that could not be told for sure)
  return open.filter(x => before.get(key(x)) !== false && !fine(x)).map(x => ({ ...x, doubt: !!x.doubt || before.get(key(x)) === true }));
}

/** What several looks at the old site's open menu saw together. */
export const together = (...looks) => { const l = looks.filter(Boolean), all = (name) => l.flatMap(x => x[name] || []), once = (name) => [...new Set(all(name))]; return l.length < 2 ? l[0] : { list: all('list'), whole: all('whole'), here: once('here'), links: all('links'), owns: all('owns'), stood: once('stood'), veiled: once('veiled').filter(k => !l.some(x => x.stood?.includes(k))) }; };
const APART = /^(script|style|noscript|template|option|optgroup|svg|title|br|wbr)$/;
/**
 * The words, links, buttons and fields under these parts that never had a
 * place in the old site's open menu: a script had taken them out ("Log out",
 * for a visitor who is not signed in), or something hides them that a copy may
 * not have. No press, no finger, no Tab key and no wider window brought them
 * out, and in the copy one of those might. Answers the topmost part of each.
 * What the script drew anew, with the same words at the same address, is
 * there. So is a part whose place was taken by other words: those of the copy
 * were never read there. roots: the parts the menu is made of; stop: what is
 * never left out; kept: parts the copy hides as the old site did.
 */
export function neverStood({ seen, page, url, roots, stop = [], kept = [] }) {
  if (!seen.stood) return [];
  const stood = new Set([...seen.stood, ...kept]), owns = new Map(), out = new Set(), all = [];
  for (const [k, l] of seen.owns || []) owns.set(k, [...(owns.get(k) || []), ...l]);
  for (const r of roots) if (page.has(r)) (function go(k) { if (APART.test(page.get(k).tag)) return; all.push(k); page.get(k).kids.forEach(go); })(r);
  const other = (k) => k === null || k === undefined || !page.has(k) || /^m/.test(k), drawn = seen.list.filter(v => other(v.k)), anew = new Set([...(seen.links || []).filter(([k]) => other(k)).map(([, t, h]) => `${t}|${h}`), ...drawn.map(v => `${plain(v.t)}|${v.h || ''}`)]), said = new Set(drawn.map(v => plain(v.t)));
  const own = (n) => n.childNodes.filter(c => c.nodeName === '#text').map(c => c.value).join(' '), does = (p) => p.href !== undefined || p.tag === 'button';
  const holds = (k) => { const p = page.get(k); return does(p) || /[\p{L}\p{N}]/u.test(own(p.n)) || /^(select|textarea)$/.test(p.tag) || (p.tag === 'input' && !/^(hidden|checkbox|radio)$/i.test(getAttr(p.n, 'type') || '')); };
  const number = (t) => t.replace(/^\d{1,3}$/, '0');
  const others = (k) => { const w = plain(own(page.get(k).n)), l = owns.get(k); return !!l && l.length > 0 && wordy(w) && !kept.includes(k) && !l.some(t => t === w || number(counted(t)) === number(counted(w)) || (w.length > 3 && t.includes(w))); };
  const ghost = (k) => { const p = page.get(k); return (!stood.has(k) || others(k)) && !/^m/.test(k) && !(does(p) ? anew.has(`${plain(wordsIn(p.n))}|${p.href !== undefined ? full(p.href, url) : ''}`) : wordy(own(p.n)) && said.has(plain(own(p.n)))); };
  const inside = new Set(all), full_ = new Set(all.filter(holds)), ghosts = new Set([...full_].filter(ghost)), has = (k) => stood.has(k) && !ghosts.has(k);
  for (const k of ghosts) {
    if (stop.includes(k)) continue;
    let top = k;
    for (let up = page.get(k).up; up !== null && inside.has(up) && !roots.includes(up) && !stood.has(up) && !under(page, up).some(x => stop.includes(x) || has(x) || (full_.has(x) && !ghosts.has(x))); up = page.get(up).up) top = up;
    out.add(top);
  }
  for (const k of [...out]) for (const x of under(page, k)) if (x !== k) out.delete(x);
  return [...out];
}
/** What was written in these parts, each piece by itself, without what the old menu did say somewhere. */
export function toldOf(page, ks, seen) {
  const known = new Set([...seen.list.map(v => plain(v.t)), ...seen.whole.flatMap(([, t]) => t)]), out = [];
  const go = (k) => { const p = page.get(k); if (APART.test(p.tag)) return; const t = p.href !== undefined || p.tag === 'button' ? wordsIn(p.n) : squash(p.n.childNodes.filter(c => c.nodeName === '#text').map(c => c.value).join(' ')); if (wordy(t) && !known.has(plain(t))) out.push(t); if (p.href === undefined && p.tag !== 'button') p.kids.forEach(go); };
  ks.forEach(go);
  return [...new Set(out)];
}

/**
 * The parts to leave out of the open menu, so that none of these strangers
 * shows in it: the whole row and not only the words in it, as long as nothing
 * in it was seen in the old menu or shows with the menu shut. null when a
 * stranger cannot be told apart from what a visitor did see. roots: parts that
 * go into the menu from another place, and nothing around them there is meant.
 */
export function leftOut({ odd, shut, open, seen, page, stop = [], roots = [] }) {
  const bad = new Set(odd.map(x => x.k)), good = new Set([...open.filter(x => !odd.some(o => o.k === x.k && o.kind === x.kind && o.i === x.i && o.t === x.t)), ...shut].map(x => x.k ?? x.at)), old = new Set(seen.list.map(v => v.k ?? v.at)), out = new Set();
  const clear = (k) => under(page, k).every(x => !good.has(x) && (bad.has(x) || !old.has(x)));
  for (const k of bad) {
    if (k === null || !page.has(k) || !clear(k) || stop.includes(k)) return null;
    let top = k;
    for (let up = page.get(k).up; up !== null && !roots.includes(top) && page.get(up) && !HIGH.test(page.get(up).tag) && !stop.includes(up) && clear(up); up = page.get(up).up) top = up;
    out.add(top);
  }
  for (const k of [...out]) for (const x of under(page, k)) if (x !== k) out.delete(x);
  return [...out];
}
