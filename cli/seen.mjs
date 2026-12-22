/**
 * kiln rescue: the copy shows nothing the old site showed to nobody.
 *
 * A copy has no scripts, so whatever a script of the old site took away stands
 * in it again: a dealer's price, a link for staff, a greeting with a name. What
 * may be seen is not guessed from words, addresses or class names. While the
 * original is open (visible.mjs), every numbered part a visitor could make out
 * is written down, in every state a visitor can bring the page to: at the
 * width of a computer and of a phone, scrolled to its end, with each folded
 * part and each menu open, and under the pointer. The copy is looked at the
 * same way. A part that shows there and was never in sight on the original is
 * hidden for good (UNSEEN), and a part a script had put other words in gets
 * the words that were seen.
 *
 * "In sight" is what a person could make out: not see-through, cut off,
 * covered, beside the window, of no size, or in ink like its background. What
 * the layout cannot settle is settled by the picture: the words are taken out
 * of the drawing for a moment, and when nothing changes nobody could read them.
 *
 * seenInPage runs inside the page, inkWatch drives the browser, the rest is pure.
 */
import { inflateSync } from 'node:zlib';
import { parse, serialize } from 'parse5';

const STAMP = 'data-kx';
const getAttr = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const putAttr = (n, name, value) => { const a = n.attrs.find(x => x.name === name); if (a) a.value = value; else n.attrs.push({ name, value }); };
const dropAttr = (n, name) => { n.attrs = n.attrs.filter(a => a.name !== name); };
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const plain = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
function walk(node, fn) {
  fn(node);
  for (const c of [...(node.childNodes || [])]) walk(c, fn);
  if (node.content) walk(node.content, fn);
}

/** The mark on a part nobody saw on the old site, and the one rule that keeps it out of sight at every width and in every state. */
export const UNSEEN = 'data-kiln-unseen';
export const UNSEEN_CSS = `/* Parts of the old site's page that no visitor saw there: a script had taken them away. */
[${UNSEEN}][${UNSEEN}][${UNSEEN}] { display: none !important; }
[${UNSEEN}-before]::before, [${UNSEEN}-after]::after { content: none !important; }
`;

// ─── in the page ─────────────────────────────────────────────────────────────

/** Runs before the page's own scripts, in the original and in the copy: puts what looks on window.__kilnEyes. */
export function seenInPage() {
  if (window.top !== window) return;
  const K = 'data-kx', FAR = 1e9, DIM = 0.1;
  const NOT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD', 'TITLE', 'BASE', 'BR', 'WBR', 'SOURCE', 'TRACK', 'PARAM', 'DATALIST', 'OPTION', 'OPTGROUP']);
  const DRAWN = /^(IMG|SVG|VIDEO|CANVAS|IFRAME|EMBED|OBJECT|AUDIO|METER|PROGRESS)$/;
  const NOTICE = /cookie|consent|gdpr|ccpa|onetrust|(^|[\s_-])(cky|cmplz|cc-window|iubenda|didomi|osano|termly|usercentrics)|intercom|crisp-client|tawk|drift-|hubspot-messages|newsletter|popup|modal|chat-?widget/i;
  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim(), plain = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
  const isBig = (el) => el === document.documentElement || el === document.body;
  const meet = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const boxOf = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const NONE = { l: 0, t: 0, r: 0, b: 0 };
  const recs = new Map(), byPart = new Map(), said = new Map(), quiet = new Set();
  let known = new Set(), pending = [], sheet = null, deepest = 0;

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
  function look({ near = false, inside = null } = {}) {
    finish();
    const W = innerWidth, H = innerHeight, out = [], range = document.createRange();
    const put = (el, up, more, rects, ink = null) => {
      const lit = [];
      for (const q of rects) { const c = meet(q, up.clip); if (c.r - c.l >= more.min && c.b - c.t >= (more.min > 3 ? 4 : 3)) lit.push(c); }
      if (!lit.length) return;
      const k = el.getAttribute(K), a = up.link;
      const boxes = lit.map(c => ({ l: Math.max(c.l, 0), r: Math.min(c.r, W), t: Math.max(c.t, 0), b: Math.min(c.b, H) })).filter(c => c.b - c.t >= 3 && c.r - c.l >= 1.5).sort((x, y) => (y.r - y.l) * (y.b - y.t) - (x.r - x.l) * (x.b - x.t)).slice(0, 3);
      const { min, ...rest } = more, q = lit[0];
      out.push({ el, k, at: k ?? up.at, kind: '', t: '', i: 0, src: '', h: a ? a.href : '', a: a ? a.getAttribute(K) : null, ...rest, b: [q.l, q.t + scrollY, q.r - q.l, q.b - q.t].map(Math.round), boxes, geo: !boxes.length, doubt: up.doubt || up.op < 0.3, ink, op: up.op, row: up.row });
    };
    const visit = (el, from) => {
      if (NOT.has(el.tagName) || (inside && !inside.some(o => o.contains(el) || el.contains(o)))) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.contentVisibility === 'hidden') return;
      const r = el.getBoundingClientRect(), big = isBig(el), tag = el.tagName.toUpperCase();
      if (near && !big && r.width * r.height > 0 && (r.bottom < -150 || r.top > H + 150)) return;
      const fo = /opacity\(([\d.]+)(%?)\)/.exec(cs.filter), op = from.op * Number(cs.opacity) * (fo ? Number(fo[1]) / (fo[2] ? 100 : 1) : 1);
      if (op < DIM) return;
      const fixed = cs.position === 'fixed' && !big, moved = cs.transform !== 'none' || cs.perspective !== 'none' || cs.translate !== 'none', placed = cs.position !== 'static' || moved;
      let clip = fixed ? from.clipFix : cs.position === 'absolute' ? from.clipPos : from.clip, doubt = from.doubt;
      // what is held in the window and begins below it is out of sight for good; what only runs on below a low one is not
      if (fixed && r.height > 0 && (r.top >= H - 1 || r.bottom <= 1)) clip = NONE;
      // words for people who hear the page: a box of a point or two, cut off
      if (el.childNodes.length && /absolute|fixed/.test(cs.position) && cs.overflowX !== 'visible' && r.width <= 2 && r.height <= 2) for (const e of [el, ...el.querySelectorAll(`[${K}]`)]) quiet.add(e.getAttribute(K));
      if (cs.clipPath !== 'none') { if (!clipLeaves(cs.clipPath, r)) return; doubt = true; }
      if ((cs.maskImage || cs.webkitMaskImage || 'none') !== 'none' || (cs.filter !== 'none' && !/^drop-shadow/.test(cs.filter)) || cs.mixBlendMode !== 'normal' || cs.backfaceVisibility === 'hidden') doubt = true;
      const cut = /absolute|fixed/.test(cs.position) && /^rect\(([^)]*)\)/.exec(cs.clip || '');
      if (cut) { const [t, ri, b, l] = cut[1].split(/[ ,]+/).map(v => (v === 'auto' ? null : parseFloat(v))); clip = meet(clip, { l: l === null ? -FAR : r.left + l, t: t === null ? -FAR : r.top + t, r: ri === null ? FAR : r.left + ri, b: b === null ? FAR : r.top + b }); }
      const at = el.getAttribute(K) ?? from.at, link = tag === 'A' && el.hasAttribute('href') ? el : from.link, row = from.row || (el.hasAttribute('data-kiln-menu-drawn') ? el : null);
      const own = { op, clip, doubt, at: from.at, link, row }, visible = cs.visibility === 'visible', size = parseFloat(cs.fontSize);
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
      const next = { op, doubt, at, link, row, clip: inner, clipPos: placed ? inner : from.clipPos, clipFix: moved ? inner : from.clipFix };
      if (tag === 'DETAILS' && !el.open) { const s = [...el.children].find(c => c.tagName === 'SUMMARY'); if (s) visit(s, next); return; }
      for (const c of el.children) visit(c, next);
    };
    const all = { l: 0, r: W, t: -scrollY, b: FAR };
    visit(document.body, { op: 1, doubt: false, at: null, link: null, row: null, clip: all, clipPos: all, clipFix: { l: 0, r: W, t: 0, b: FAR } });
    return out;
  }

  /** What lies over a part, and what is behind it: sets `over` (something is), `doubt` (only the picture can tell). `rest`: a notice or a box over the whole window is no reason, for a visitor closes it. */
  function stack(list, rest) {
    const W = innerWidth, H = innerHeight, hits = new CSSStyleSheet();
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
        if (!rest || cover.contains(x.el)) continue;
        for (let e = cover; e && !isBig(e) && !e.contains(x.el); e = e.parentElement) {
          const r = e.getBoundingClientRect(), big = r.width >= W * 0.6 && r.height >= H * 0.6;
          if (/fixed|absolute/.test(getComputedStyle(e).position) && (big || NOTICE.test(`${e.id} ${e.getAttribute('class') || ''}`))) { x.over = false; x.doubt = false; break; }
        }
      }
    } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== hits); }
  }

  const sure = (v) => !!(v.yes || (v.geo && !v.no));
  const keyOf = (x) => `${x.k ?? `u${x.at}`}|${x.kind}|${x.i}|${x.t}|${x.h}|${x.kind === 'picture' ? x.src : ''}`;
  /** Look, and write down what is in sight. `inside`: only in these parts. `state`: "wide" or "narrow" for the page at rest, any other word for one a visitor brought about. */
  async function note(state = 'state', { near = false, inside = null } = {}) {
    const rest = state === 'wide' || state === 'narrow', list = look({ near, inside }), times = new Map(), whole = new Map(), direct = new Map();
    stack(list, rest);
    if (rest) deepest = Math.max(deepest, scrollY + innerHeight);
    const ask = [];
    for (const x of list) {
      const key = keyOf(x); let v = recs.get(key);
      if (!v) recs.set(key, v = { k: x.k, at: x.at, kind: x.kind, t: x.t, i: x.i, h: x.h, src: x.src, a: x.a, y: x.b[1], yes: 0, no: 0, geo: 0, most: 0, row: x.row ? 1 : 0 });
      times.set(key, (times.get(key) || 0) + 1);
      v.most = Math.max(v.most, times.get(key));
      if (x.geo) { if (!x.doubt || x.b[1] > deepest) v.geo = 1; }
      else if (!x.doubt || known.has(x.k)) v.yes = 1;
      else if (!v.yes) { if (v.no < 2 && ask.length < 160) ask.push({ x, v }); else if (v.no < 1) v.yes = 1; }
    }
    if (ask.length) {
      const yes = await picture(ask.map(a => a.x));
      ask.forEach((a, i) => { if (yes.has(i)) a.v.yes = 1; else a.v.no++; });
    }
    // what each part says, of the words a visitor could make out
    const lit = list.filter(x => !x.kind && x.at !== null && sure(recs.get(keyOf(x))));
    for (const x of lit) { whole.set(x.at, (whole.get(x.at) || '') + plain(x.t)); if (x.k !== null) { const d = direct.get(x.k) || []; d[x.i] = x.t; direct.set(x.k, d); } }
    for (const [k, t] of whole) { const p = byPart.get(k) || new Set(); if (p.size < 14) p.add(t); byPart.set(k, p); }
    // what each part says now: at rest by the width, else in the last state that showed it
    for (const [k, d] of new Map([...[...whole].map(([k, t]) => [k, [t]]), ...direct])) {
      const m = said.get(k) || {}, now = JSON.stringify(direct.has(k) ? [...d].map(t => t || '') : lit.filter(x => x.at === k).map(x => x.t));
      const l = m[rest ? state : 'state'] ||= []; if (l[l.length - 1] !== now && l.length < 6) l.push(now);
      said.set(k, m);
    }
    return list.length;
  }
  /** Which of these change the drawing when they are taken out of it: their places in the list. */
  async function picture(list) {
    if (!window.__kilnInk) return new Set(list.map((_, i) => i));
    const layers = [];
    const apart = (a, b) => a.boxes.every(p => b.boxes.every(q => p.r + 2 < q.l || q.r + 2 < p.l || p.b + 1 < q.t || q.b + 1 < p.t));
    list.forEach((x, i) => { const l = layers.find(l => l.every(j => apart(list[j], x))); if (l) l.push(i); else layers.push([i]); });
    pending = layers.slice(0, 7).map(l => l.map(i => list[i]));
    const yes = new Set(await window.__kilnInk(layers.slice(0, 7).map(l => l.map(i => ({ i, boxes: list[i].boxes })))));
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

  /** Everything in sight in some state since the page opened. */
  function told() {
    return { list: [...recs.values()].filter(sure).map(({ yes, no, geo, ...v }) => v), quiet: [...quiet], whole: [...byPart].map(([k, s]) => [k, [...s]]), said: [...said], here: [...new Set([...document.querySelectorAll(`[${K}]`)].map(e => e.getAttribute(K)))] };
  }
  const shown = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  /** Open each folded <details> in turn, as a visitor may. */
  async function folds(root = document.body, most = 30) {
    const y = scrollY;
    for (const d of [...root.querySelectorAll('details:not([open])')].slice(0, most)) {
      if (!shown(d.querySelector('summary'))) continue;
      d.open = true;
      if (root === document.body) d.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      await note('open', { near: true });
      d.open = false;
    }
    if (scrollY !== y) scrollTo({ top: y, behavior: 'instant' });
  }
  /** A second look at what is laid out and never came in sight: some parts come in only while a visitor stays with them. */
  async function patient(state, most = 9) {
    const seen = new Set([...recs.values()].filter(sure).map(v => v.k)), tops = [], y = scrollY;
    for (const el of document.querySelectorAll(`h1, h2, h3, h4, p, li, img, blockquote, figcaption`)) {
      if (seen.has(el.getAttribute(K)) || el.getAttribute(K) === null || (el.tagName !== 'IMG' && !squash(el.textContent)) || [...el.querySelectorAll(`[${K}]`)].some(c => seen.has(c.getAttribute(K)))) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width < 8 || r.height < 8 || cs.visibility === 'collapse' || r.right < 0 || r.left > innerWidth) continue;
      const top = r.top + scrollY;
      if (!tops.some(t => top >= t && top < t + innerHeight * 0.6)) tops.push(top);
    }
    for (const t of tops.sort((a, b) => a - b).slice(0, most)) { scrollTo({ top: Math.max(0, t - innerHeight * 0.3), behavior: 'instant' }); await new Promise(r => setTimeout(r, 750)); await note(state, { near: true }); }
    if (scrollY !== y) scrollTo({ top: y, behavior: 'instant' });
  }
  /** The numbered parts inside these that nothing below them hides: slides wait beside their box, and a visitor can move to them. */
  function within(ks) {
    const out = [];
    const go = (el, top) => { if (NOT.has(el.tagName) && el.tagName !== 'BR') return; const cs = getComputedStyle(el); if (!top && (cs.display === 'none' || cs.visibility !== 'visible' && getComputedStyle(el.parentElement).visibility === 'visible' || Number(cs.opacity) < DIM)) return; const k = el.getAttribute(K); if (k !== null) out.push(k); for (const c of el.children) go(c, false); };
    for (const k of ks) for (const e of document.querySelectorAll(`[${K}="${k}"]`)) go(e, true);
    return [...new Set(out)];
  }
  /** Parts that take turns in one place (a line of praise, a picture): those that are out of sight now, when one of them was seen before or there is something to press for the next. */
  function turns() {
    const seen = new Set([...recs.values()].filter(sure).map(v => v.k)), was = (el) => [el, ...el.querySelectorAll(`[${K}]`)].some(e => seen.has(e.getAttribute(K))), out = [];
    const NEXT = '[class*="next" i], [class*="prev" i], [aria-label*="next" i], [aria-label*="prev" i], [class*="dots" i], [class*="pagination" i]';
    for (const up of document.body.querySelectorAll('*')) {
      if (up.children.length < 2 || up.children.length > 60 || up.closest('header, nav, form, select, table, [role=navigation], svg')) continue;
      const groups = new Map();
      for (const c of up.children) { if (c.getAttribute(K) === null || !squash(c.textContent) && !c.querySelector('img')) continue; const key = `${c.tagName} ${[...c.classList].filter(x => !/active|current|show|visible|selected|(^|-)(in|on|is|first|last)(-|$)|\d/i.test(x)).sort().join(' ')}`; groups.set(key, [...(groups.get(key) || []), c]); }
      for (const g of groups.values()) {
        const off = g.filter(c => !shown(c));
        if (g.length < 2 || !off.length || off.length === g.length) continue;
        let next = false;
        for (let e = up, i = 0; e && !isBig(e) && i < 3 && !next; e = e.parentElement, i++) next = !!e.querySelector(NEXT);
        if (off.some(was) || (next && g.length - off.length <= 4)) out.push(...off.map(c => c.getAttribute(K)));
      }
    }
    return within(out);
  }
  /** Was this part, or anything in it, in sight before now? */
  const saw = (el) => { const ks = new Set([el, ...el.querySelectorAll('*')].map(e => e.getAttribute(K)).filter(k => k !== null)), t = squash(el.textContent); for (const v of recs.values()) if (sure(v) && (v.k !== null ? ks.has(v.k) : ks.size === 0 && v.t === t && v.h === (el.href || ''))) return true; return false; };
  /** What stands where, for a page looked at twice. */
  const places = () => { const l = look(); stack(l, false); return l.filter(x => !x.late).map(x => ({ k: x.k, t: x.t, kind: x.kind, i: x.i, b: x.b, o: !x.over })); };
  /** The rows of a plain phone menu, with the numbers of the links each was made from. */
  const rows = () => [...document.querySelectorAll('[data-kiln-menu-drawn] > *')].map(e => ({ t: squash(e.textContent), h: e.getAttribute('href') || '', from: [...document.querySelectorAll('[data-kiln-menu-list] a, [data-kiln-menu-list] button')].filter(a => (a.getAttribute('href') || '') === (e.getAttribute('href') || '') && !a.hasAttribute('data-kiln-menu-skip')).map(a => a.getAttribute(K)) }));

  window.__kilnEyes = { note, told, folds, patient, within, turns, saw, places, rows, blank, know: (ks) => { known = new Set(ks); }, clear: () => { recs.clear(); byPart.clear(); said.clear(); deepest = 0; } };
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
/** Lets the page ask which of its parts change the picture (window.__kilnInk). Called before the page is opened. */
export async function inkWatch(page) {
  const shoot = cameraOf(page);
  await page.exposeBinding('__kilnInk', async (_, layers) => {
    const yes = [], take = (n) => page.evaluate((n) => window.__kilnEyes.blank(n), n);
    try {
      const a = await shoot(), shots = [];
      for (let n = 0; n < layers.length; n++) { await take(n); shots.push(await shoot()); }
      await take(-1);
      const again = await shoot();
      layers.forEach((l, n) => { for (const { i, boxes } of l) if (changedPoints(a, shots[n], again, boxes) >= 4) yes.push(i); });
    } catch { for (const l of layers) for (const { i } of l) yes.push(i); await take(-1).catch(() => {}); }
    return yes;
  });
  return shoot;
}

// ─── what may be seen ────────────────────────────────────────────────────────

const LANDMARK = /^(html|body|main)$/, PICTURES = /^(img|svg|video|canvas|iframe|embed|object|audio)$/, FIELDS = /^(input|select|textarea)$/;
/** The top of the page and its menus. A header or a row of links inside an article is the article's own. */
const HEADS = (n) => n.tagName === 'header' || n.tagName === 'nav' || /^(banner|navigation|menu|menubar)$/.test(getAttr(n, 'role') || '');
const inner = (n, wanted) => { let t = ''; walk(n, c => { if (c.nodeName === '#text' && !(c.parentNode && /^(script|style|noscript|template)$/.test(c.parentNode.tagName))) t += ` ${c.value}`; }); return squash(wanted ? t.slice(0, wanted) : t); };
/** Each numbered part of a page: its own words, where it stands, and what it is. */
export function partsOf(html) {
  const by = new Map(), doc = parse(String(html));
  const go = (n, up, way, head, href, text = false) => {
    if (/^(script|style|noscript)$/.test(n.tagName)) return;
    let at = up, path = way, top = head, link = href;
    const k = n.attrs && getAttr(n, STAMP);
    if (n.tagName) {
      const id = getAttr(n, 'id');
      path = id && !/\d{3,}/.test(id) ? `#${id}` : `${way}>${n.tagName}.${String(getAttr(n, 'class') || '').split(/\s+/).filter(c => c && !/active|current|page[-_]|post-|selected|menu-item-\d|is-here/.test(c)).sort().join('.')}`;
      if (/^(main|article)$/.test(n.tagName) || getAttr(n, 'role') === 'main') text = true;
      if (!text && (HEADS(n) || /(^|[\s_-])(menu|nav|navbar|navigation|drawer|off-?canvas)([\s_-]|$)/i.test(`${id || ''} ${getAttr(n, 'class') || ''}`) && !/^(body|html|main)$/.test(n.tagName))) top = true;
      if (n.tagName === 'a' && getAttr(n, 'href') !== undefined) link = getAttr(n, 'href');
    }
    if (k !== undefined && k !== null) {
      const texts = /^(textarea|select)$/.test(n.tagName) ? [] : n.childNodes.filter(c => c.nodeName === '#text' && c.value.trim()).map(c => squash(c.value));
      by.set(k, { k, n, up, tag: n.tagName, cls: String(getAttr(n, 'class') || ''), kids: [], texts, way: path, head: top, href: link, src: getAttr(n, 'src') || '', words: FIELDS.test(n.tagName) ? squash(getAttr(n, 'value') || getAttr(n, 'placeholder')) : '', content: texts.length > 0 || PICTURES.test(n.tagName) || (FIELDS.test(n.tagName) && getAttr(n, 'type') !== 'hidden') });
      if (up !== null) by.get(up)?.kids.push(k);
      at = k;
    }
    for (const c of n.tagName === 'svg' ? [] : n.childNodes || []) go(c, at, path, top, link, text);
    if (n.content) go(n.content, at, path, top, link, text);
  };
  go(doc, null, '', false, '');
  return by;
}

const full = (h, base) => { try { return h ? new URL(h, base).href : ''; } catch { return String(h || ''); } };
/** One picture in another size: "/a/loaf-300x200.jpg?w=300" and "/a/loaf.jpg". */
const stem = (src) => String(src || '').replace(/[?#].*$/, '').replace(/[-_]\d+x\d+(?=\.\w+$)/, '').replace(/\.\w+$/, '').split('/').pop().toLowerCase();
const wordy = (t) => /[\p{L}\p{N}]{2}/u.test(String(t).replace(/[\ue000-\uf8ff]/g, ''));

/** What a page showed in some state (`told` of seenInPage), ready to be asked. kept: parts that wait for a visitor (slides, folded parts nobody had the time to open). */
export function sightOf(told, { kept = [], drawn = false } = {}) {
  const parts = new Map(), loose = new Map(), at = (k) => { if (!parts.has(k)) parts.set(k, { texts: new Set(), whole: [], kinds: new Set(), hung: new Set(), field: null, srcs: new Set(), said: null, moves: false }); return parts.get(k); };
  for (const v of told.list) {
    if (v.k === null) { const key = v.kind === 'picture' ? `picture|${stem(v.src)}` : `${v.kind}|${plain(v.t)}|${v.h}`; loose.set(key, (loose.get(key) || 0) + v.most); if (v.kind === 'picture' && v.at !== null) (at(v.at).inside ||= []).push(v.src); continue; }
    const p = at(v.k);
    if (!v.kind) p.texts.add(plain(v.t)); else if (v.kind === 'before' || v.kind === 'after') p.hung.add(`${v.kind}|${v.t}`); else p.kinds.add(v.kind);
    if (v.kind === 'field') p.field = v.t;
    if (v.src) p.srcs.add(v.src);
  }
  for (const [k, l] of told.whole) if (parts.has(k)) parts.get(k).whole = l; else parts.set(k, { texts: new Set(), whole: l, kinds: new Set(), hung: new Set(), field: null, srcs: new Set(), said: null, moves: false });
  // words that change by themselves are left to the page: they changed more than once while nobody touched it
  for (const [k, m] of told.said) { const p = parts.get(k); if (!p) continue; const l = [m.wide, m.narrow].filter(Boolean); p.moves = l.some(x => x.length > 2); p.said = JSON.parse((l[0] || m.state || ['[]']).at(-1)); }
  // (a part that holds pieces a script drew, and nothing of its own, is in `whole` alone)
  // everything that was read or shown anywhere: a box in which words took turns is a row of all of them in the copy
  const every = new Set([...parts.values()].flatMap(p => [...p.texts, ...p.whole])), drawings = new Set([...parts.values()].flatMap(p => [...p.srcs].map(stem)));
  for (const v of told.list) { if (!v.kind) every.add(plain(v.t)); if (v.src) drawings.add(stem(v.src)); }
  return { parts, loose, every, drawings, quiet: new Set(told.quiet || []), kept: new Set(kept), here: new Set(told.here), drawn };
}

/** The topmost parts under `k` with something in them, nothing of which was ever in sight. */
export function unseenUnder(page, k, was) {
  const out = [];
  const go = (x) => { const all = under(page, x); if (!all.some(y => was.parts.has(y) || was.kept.has(y))) { if (all.some(y => page.get(y).content)) out.push(x); return; } page.get(x).kids.forEach(go); };
  if (page.has(k)) go(k);
  return out;
}
export const nothingHid = () => ({ never: new Map(), words: new Map(), fields: new Map(), hung: new Map(), options: new Set(), firm: new Set() });
export const isNothing = (h) => !h.never.size && !h.words.size && !h.fields.size && !h.hung.size && !h.options.size && !h.firm.size;
export function addHid(a, b) {
  const out = { never: new Map([...a.never, ...b.never]), words: new Map([...a.words, ...b.words]), fields: new Map([...a.fields, ...b.fields]), hung: new Map(a.hung), options: new Set([...a.options, ...b.options]), firm: new Set([...a.firm, ...b.firm]) };
  for (const [k, s] of b.hung) out.hung.set(k, new Set([...(out.hung.get(k) || []), ...s]));
  return out;
}

/** Everything under a part, itself first. */
export const under = (page, k) => { const out = [k]; for (let i = 0; i < out.length; i++) out.push(...(page.get(out[i])?.kids || [])); return out; };
export const saidBy = (page, k) => { const p = page.get(k); return p ? inner(p.n) || squash(under(page, k).map(x => page.get(x)).map(x => getAttr(x.n, 'alt') || getAttr(x.n, 'placeholder') || getAttr(x.n, 'aria-label') || '').join(' ')) : ''; };

/**
 * What has to go from the copy. was: sightOf the original; now: what the copy
 * shows (`told().list`); page: partsOf the page the copy was made from; url:
 * its address. No excuse by words or address, but for one: a part the script
 * took out and drew anew has no number any more, and stands for itself once.
 */
export function verdict({ was, now, page, url = 'http://x/', known = nothingHid() }) {
  const out = nothingHid(), loose = new Map(was.loose), ok = new Set(), never = new Map(), seenPart = (k) => was.parts.get(k);
  const holds = (k) => under(page, k).some(x => was.parts.has(x) || was.kept.has(x) || ok.has(x));
  const absent = (k) => !was.here.has(k), gone = (k) => !was.drawn && absent(k), drawnPart = (k) => /^[xymzw]/.test(k), turned = (k) => /^z/.test(k);
  const take = (key) => { const n = loose.get(key) || 0; if (n > 0) loose.set(key, n - 1); return n > 0; };
  const redrawn = (k, x) => {
    if (!absent(k) && !drawnPart(k)) return false;
    if (x.kind === 'picture') {
      if (take(`picture|${stem(x.src || page.get(k)?.src)}`)) return true;
      for (let up = page.get(k)?.up, i = 0; up !== null && up !== undefined && i < 3; up = page.get(up)?.up, i++) if (was.parts.get(up)?.inside?.length) return true;
      return false;
    }
    if (take(`${x.kind || ''}|${plain(x.t)}|${full(page.get(k)?.href, url)}`)) return true;
    if (page.get(k)?.href) return false;
    const w = plain(x.t);
    for (let up = page.get(k)?.up, i = 0; w.length >= 12 && up !== null && up !== undefined && i < 3; up = page.get(up)?.up, i++) if (was.parts.get(up)?.whole.some(t => t.includes(w))) return true;
    return false;
  };
  const judge = (x) => {
    const k = x.k, part = page.get(k);
    if (!part || out.options.has(k)) return;
    // hidden already, and in sight all the same: a rule of the site's own is stronger
    for (let up = k; up !== null && up !== undefined; up = page.get(up)?.up) if (known.never.has(up)) { out.firm.add(up); return; }
    const p = seenPart(k), kept = was.kept.has(k);
    if (turned(k)) { const w = plain(x.t); if (x.kind === 'picture' ? was.drawings.has(stem(x.src || part.src)) : !x.kind && (was.every.has(w) || (w.length >= 12 && [...was.every].some(t => t.includes(w))))) { ok.add(k); return; } }
    if (x.kind === 'option') { const at = optionList(page, k); if (!was.parts.has(at) && !was.kept.has(at) && !drawnPart(k)) return; if (!p && !kept && !redrawn(k, x) && was.parts.has(optionList(page, k)) && !gone(optionList(page, k))) out.options.add(k); else ok.add(k); return; }
    if (!x.kind) {
      const w = plain(x.t);
      if (p && (p.texts.has(w) || p.whole.some(t => t.includes(w)))) { ok.add(k); return; }
      if (kept || redrawn(k, x)) { ok.add(k); return; }
      if (p && p.moves && (p.texts.size || p.whole.length)) { ok.add(k); return; }
      if (p && p.said?.some(Boolean)) { out.words.set(k, p.said); ok.add(k); return; }
      never.set(k, x.t); return;
    }
    if (x.kind === 'before' || x.kind === 'after') {
      if (p?.hung.has(`${x.kind}|${x.t}`) || kept) return;
      if (!wordy(x.t) && (p || holds(k))) return;
      if (!never.has(k)) never.set(k, x.t);
      out.hung.set(k, new Set([...(out.hung.get(k) || []), x.kind]));
      return;
    }
    if (p || kept) { ok.add(k); if (x.kind === 'field' && x.t && p && p.field !== null && plain(p.field) !== plain(x.t) && wordy(x.t)) out.fields.set(k, p.field); return; }
    if (drawnPart(k) && redrawn(k, x)) { ok.add(k); return; }
    if (x.kind === 'back' || x.kind === 'press') { if (!holds(k) && !under(page, k).some(c => c !== k && page.get(c)?.content)) never.set(k, x.t); return; }
    if (redrawn(k, x)) { ok.add(k); return; }
    never.set(k, x.t);
  };
  // (a list may hold several looks at the page: the same words of the same part are asked about once)
  const once = new Map(now.filter(x => x.k !== null).map(x => [[x.k, x.kind, x.i, x.t, x.kind === 'picture' ? x.src : ''].join('|'), x]));
  for (const x of once.values()) judge(x);
  // what a script took out of the page was in nobody's sight, whether or not a state we tried brings it back
  const covered = (k) => { for (let up = k; up !== null && up !== undefined; up = page.get(up)?.up) if (known.never.has(up)) return true; return false; };
  if (!was.drawn) for (const [k, part] of page) if (part.content && !covered(k) && gone(k) && !drawnPart(k) && !ok.has(k) && !never.has(k) && !was.parts.has(k)) judge({ k, kind: part.texts.length ? '' : FIELDS.test(part.tag) ? 'field' : 'picture', t: part.texts.join(' ') || part.words, src: part.src });
  // the whole row and not only the words in it, as long as nothing in it was seen or waits to be shown
  const lost = new Set([...never.keys(), ...known.never.keys()]);
  const empty = (k) => under(page, k).every(x => !was.parts.has(x) && !was.kept.has(x) && !ok.has(x) && (!page.get(x).content || lost.has(x) || gone(x)));
  for (const k of never.keys()) {
    if (known.never.has(k)) continue;
    if (!empty(k)) { if (out.hung.has(k)) continue; if (page.get(k).texts.length) out.words.set(k, ['']); continue; }
    let top = k;
    for (let up = page.get(k).up; up !== null && up !== undefined && page.get(up) && !LANDMARK.test(page.get(up).tag) && page.get(up).kids.length < 400 && empty(up); up = page.get(up).up) top = up;
    if (!known.never.has(top)) out.never.set(top, saidBy(page, top) || never.get(k));
  }
  for (const [k] of out.never) { for (const x of under(page, k)) if (x !== k) { out.never.delete(x); out.words.delete(x); out.hung.delete(x); } out.hung.delete(k); }
  for (const k of [...out.words.keys()]) if (known.words.has(k) && plain(known.words.get(k).join('')) === plain(out.words.get(k).join(''))) out.words.delete(k);
  for (const k of [...out.hung.keys()]) if (known.hung.has(k)) out.hung.delete(k);
  return out;
}
const optionList = (page, k) => { let up = page.get(k)?.up; while (up && page.get(up)?.tag !== 'select') up = page.get(up)?.up; return up; };

/** The numbered page with that done to it. Nothing is taken out of its place, so a rule for the last of a row still finds the same one. */
export function applyHid(html, hid) {
  if (isNothing(hid)) return html;
  const doc = parse(String(html));
  walk(doc, n => {
    const k = n.attrs && getAttr(n, STAMP);
    if (k === undefined || k === null) return;
    if (hid.never.has(k)) { putAttr(n, UNSEEN, ''); dropAttr(n, 'data-kiln-shown'); dropAttr(n, 'data-kiln-menu-set'); if (hid.firm.has(k)) putAttr(n, 'style', `${(getAttr(n, 'style') || '').replace(/;?\s*$/, '; ').replace(/^; /, '')}display: none !important`); }
    for (const w of hid.hung.get(k) || []) putAttr(n, `${UNSEEN}-${w}`, '');
    if (hid.fields.has(k)) { const t = hid.fields.get(k), v = getAttr(n, 'value'); if (v) putAttr(n, 'value', t); else putAttr(n, 'placeholder', t); }
    if (hid.words.has(k)) {
      const to = hid.words.get(k), own = n.childNodes.filter(c => c.nodeName === '#text' && c.value.trim()), one = own.length !== to.length;
      own.forEach((c, i) => { const [, a, , b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(c.value); c.value = a + (one ? (i ? '' : squash(to.join(' '))) : to[i]) + b; });
    }
  });
  if (hid.options.size) walk(doc, n => { if (n.childNodes) n.childNodes = n.childNodes.filter(c => !(c.tagName === 'option' && hid.options.has(getAttr(c, STAMP)))); });
  return serialize(doc);
}

// ─── pages nobody opened ─────────────────────────────────────────────────────

const lineOf = (p, url) => `${p.way}|${plain(p.texts.join(' ') || p.words)}|${full(p.href, url)}|${p.tag === 'img' ? stem(p.src) : ''}`;
const GENERAL = /^(menu-item|item|row|col|text|title|active|nav-item|nav-link|elementor-element|widget|block|wp-block-[a-z]+)$/i;
const kind = (page, p) => { const list = p.cls.split(/\s+/).filter(Boolean).sort(), up = page.get(p.up); return `${p.tag}.${list.join('.')}<${up ? `${up.tag}.${up.cls.split(/\s+/).sort().join('.')}` : ''}`; };
/** What the opened pages say of each part: seen, seen with other words, or never. pages: [{ page: partsOf, url, was, hid }]. */
export function teach(pages) {
  const lines = new Map(), kinds = new Map(), slots = new Map(), rank = { never: 0, words: 1, seen: 2 };
  for (const { page, url, was, hid } of pages) {
    const lost = new Set([...hid.never.keys()].flatMap(k => under(page, k)));
    for (const [k, p] of page) {
      if (lost.has(k) || was.parts.has(k) || hid.words.has(k)) { const list = p.cls.split(/\s+/).filter(Boolean); if (list.some(c => !GENERAL.test(c))) { const at = kinds.get(kind(page, p)) || { no: 0, yes: 0 }; if (lost.has(k)) at.no++; else at.yes++; kinds.set(kind(page, p), at); } }
      if (!p.content) continue;
      const what = lost.has(k) ? 'never' : hid.words.has(k) ? 'words' : was.parts.has(k) || was.kept.has(k) ? 'seen' : 'never', key = lineOf(p, url), had = lines.get(key);
      if (!had || rank[what] > rank[had.what]) lines.set(key, { what, words: hid.words.get(k), out: lost.has(k) });
    }
  }
  // a place that holds one thing on every page, and other words on each (the page's name): "slot"
  pages.forEach(({ page, hid, was }) => {
    const here = new Map();
    for (const [k, p] of page) if (p.content) here.set(p.way, [...(here.get(p.way) || []), k]);
    for (const [way, ks] of here) { const s = slots.get(way) || { words: new Set(), ok: true, n: 0 }, p = page.get(ks[0]); s.n++; s.words.add(plain(p.texts.join(' '))); if (ks.length > 1 || p.href || hid.words.has(ks[0]) || !(was.parts.has(ks[0]) || was.kept.has(ks[0]))) s.ok = false; slots.set(way, s); }
  });
  return { lines, kinds, slots };
}
/**
 * The same for a page nobody opened: a part of its header or menu with no twin
 * on an opened page that was seen there is hidden. `most`: when more than half
 * of the header has none, the header is another one, nobody knows it, and it
 * is left alone and gets no menu (strange).
 */
export function untaught(page, url, { lines, kinds, slots = new Map() }) {
  const hid = nothingHid(), lone = [], many = new Map();
  for (const p of page.values()) if (p.content) many.set(p.way, (many.get(p.way) || 0) + 1);
  const slot = (p) => { const s = slots.get(p.way); return !!s && s.ok && s.n > 1 && s.words.size > 1 && many.get(p.way) === 1 && !p.href; };
  let heads = 0;
  const dark = new Set();
  for (const [k, p] of page) {
    if (dark.has(k) || (p.up !== null && dark.has(p.up))) { dark.add(k); continue; }
    const by = kinds.get(kind(page, p));
    if (by && by.no > 0 && !by.yes) { dark.add(k); hid.never.set(k, saidBy(page, k)); continue; }
    if (!p.content) continue;
    const twin = lines.get(lineOf(p, url));
    if (p.head) heads++;
    if (twin?.what === 'words') hid.words.set(k, twin.words);
    else if (twin?.what === 'never' && (twin.out || p.head)) hid.never.set(k, saidBy(page, k));
    else if (!twin && p.head && !slot(p)) lone.push(k);
  }
  const strange = heads > 0 && lone.length * 2 > heads;
  if (!strange) for (const k of lone) hid.never.set(k, saidBy(page, k));
  // the whole row, where nothing else stands in it
  const bad = new Set(hid.never.keys()), empty = (k) => under(page, k).every(x => bad.has(x) || dark.has(x) || !page.get(x).content);
  for (const k of [...hid.never.keys()]) { let top = k; if (page.get(k).kids.some(c => !empty(c))) { hid.never.delete(k); if (page.get(k).texts.length) hid.words.set(k, ['']); continue; } for (let up = page.get(k).up; up !== null && page.get(up) && !LANDMARK.test(page.get(up).tag) && empty(up); up = page.get(up).up) top = up; if (top !== k) { hid.never.delete(k); hid.never.set(top, saidBy(page, top)); } }
  for (const k of [...hid.never.keys()]) for (const x of under(page, k)) if (x !== k) { hid.never.delete(x); hid.words.delete(x); }
  return { hid, strange };
}
/** Pages in the order to open them: the first, then each time the one whose header holds most that no page before it had. */
export function bestOrder(pages, most = 12) {
  const left = pages.map(p => { const page = partsOf(p.stamped), s = new Set(); for (const x of page.values()) if (x.content && x.head) s.add(lineOf(x, p.url)); return { p, s }; }), had = new Set(), out = [];
  while (left.length && out.length < most) {
    const news = left.map(x => (out.length ? [...x.s].filter(l => !had.has(l)).length : 1)), i = out.length ? news.indexOf(Math.max(...news)) : 0;
    if (!news[i]) break;
    const [x] = left.splice(i, 1);
    for (const l of x.s) had.add(l);
    out.push(x.p);
  }
  return [...out, ...left.map(x => x.p)];
}

/** The report's lines on what stays hidden. pages: [{ href, hidden: [words], opened }]. */
export function hiddenLines(pages) {
  const by = new Map(), clean = (s) => squash(String(s).replace(/[\s`*_<>[\]|]+/g, ' ')), where = (h) => (h === '/' ? 'the home page' : h);
  for (const { href, hidden, opened = true } of pages) {
    const words = [...new Set((hidden || []).map(clean).filter(wordy).map(w => (w.length > 60 ? `${w.slice(0, 59).trimEnd()}…` : w)))].sort();
    if (!words.length) continue;
    const key = JSON.stringify([opened, words]);
    by.set(key, [...(by.get(key) || []), href]);
  }
  return [...by].slice(0, 12).map(([key, hrefs]) => {
    const [opened, w] = JSON.parse(key), one = w.length === 1, on = hrefs.length > 6 ? `${hrefs.slice(0, 6).map(where).join(', ')} and ${hrefs.length - 6} more pages` : hrefs.map(where).join(', ');
    return `- Hidden on ${on}: ${w.slice(0, 12).map(x => `"${x}"`).join(', ')}${w.length > 12 ? ` and ${w.length - 12} more` : ''}. ${opened ? `${one ? 'It is' : 'They are'} in the page of the old site, and we never saw ${one ? 'it' : 'them'} there, so the copy keeps ${one ? 'it' : 'them'} hidden too.` : `We did not open ${hrefs.length === 1 ? 'that page' : 'those pages'}, and on the pages we did open nobody saw ${one ? 'this' : 'these'}, so the copy hides ${one ? 'it' : 'them'}. If a visitor of the old site can see ${one ? 'it' : 'them'}, tell us or put ${one ? 'it' : 'them'} back.`} Anybody who reads the page's source can still find ${one ? 'it' : 'them'}, as on the old site: take ${one ? 'it' : 'them'} out if ${one ? 'it is' : 'they are'} private.`;
  });
}
