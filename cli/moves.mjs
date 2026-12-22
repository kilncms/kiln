/**
 * kiln rescue: what moves on the old site, and what changes as the page is
 * scrolled.
 *
 * visible.mjs compares a copy with its original as both stand still. Two things
 * escape a look at a page that stands still:
 *
 *   sets    parts that take turns: guest reviews that change by a timer, a
 *           slider with arrows or dots. One of them shows, the others are in
 *           the page and hidden. A copy without scripts would show that one for
 *           good. Here time is run forward in the original and the small
 *           controls beside such parts are pressed, and what comes to be seen
 *           is written down. In the copy the parts stand in a row that is moved
 *           by hand.
 *   bars    a header that is see-through over the first picture and turns solid
 *           once the page is scrolled. What a script changes on it between the
 *           top and further down is written down with the place where it
 *           changes, and a small script of Kiln's own does the same in the copy.
 *           Where that cannot be done the header scrolls away with the page, so
 *           that it never stands unreadable over the words.
 *
 * Nothing goes by the names of sliders. What counts is what the page does.
 *
 * Clocks, counters, a word that changes in a heading, adverts and cookie
 * notices are no sets. What was found and could not be mended is named in the
 * report.
 */

// ─── in the page ─────────────────────────────────────────────────────────────

/** Runs before the page's own scripts, after visible.mjs inPage: puts the watching functions on window.__kilnMoves. */
export function movesInPage() {
  if (window.top !== window || !window.__kilnSeen) return;
  const S = window.__kilnSeen, { finish, clippedAway, squash, isBig, NOTICE, CLONE } = S.help;
  const K = 'data-kx', M = 'data-kxm';

  // ── time: the page's own timers can be run ahead of the clock ──
  const real = { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window), every: window.setInterval.bind(window), stop: window.clearInterval.bind(window), frame: window.requestAnimationFrame.bind(window), now: Date.now.bind(Date), perf: performance.now.bind(performance) };
  const SLOW = 900;              // a timer this long is one a visitor waits for; a shorter one belongs to a movement
  const waiting = new Map();
  let ahead = 0, dated = false;
  const now = () => real.perf() + ahead;
  window.setTimeout = function (fn, ms, ...a) {
    if (typeof fn !== 'function') return real.set(fn, ms, ...a);
    const id = real.set(() => { waiting.delete(id); fn.apply(window, a); }, ms);
    waiting.set(id, { due: now() + (Number(ms) || 0), ms: Number(ms) || 0, every: false, run: () => fn.apply(window, a) });
    return id;
  };
  window.setInterval = function (fn, ms, ...a) {
    if (typeof fn !== 'function') return real.every(fn, ms, ...a);
    const id = real.every(() => { const w = waiting.get(id); if (w) w.due = now() + w.ms; fn.apply(window, a); }, ms);
    waiting.set(id, { due: now() + (Number(ms) || 0), ms: Number(ms) || 0, every: true, run: () => fn.apply(window, a) });
    return id;
  };
  window.clearTimeout = window.clearInterval = function (id) { waiting.delete(id); real.clear(id); real.stop(id); };
  window.requestAnimationFrame = function (fn) { return real.frame(t => fn(t + ahead)); };
  /** From the first jump on, the page's clocks go with it. */
  function date() {
    if (dated) return;
    dated = true;
    const D = window.Date;
    window.Date = new Proxy(D, { construct: (t, a, n) => (a.length ? Reflect.construct(t, a, n) : Reflect.construct(t, [real.now() + ahead], n)), apply: (t) => new t(real.now() + ahead).toString(), get: (t, p) => (p === 'now' ? () => real.now() + ahead : Reflect.get(t, p)) });
    try { performance.now = () => real.perf() + ahead; } catch { /* left as it is */ }
  }
  const frame = () => new Promise(r => { const t = real.set(r, 120); real.frame(() => { real.clear(t); r(); }); });
  /** Run what would have run within `ms`. `quick`: only the short timers; the ones a visitor waits for are put off by as much. */
  async function jump(ms, quick = false) {
    date();
    const end = now() + ms;
    for (let n = 0; n < 400; n++) {
      let next = null, id = 0;
      for (const [i, w] of waiting) if (w.due <= end && !(quick && w.ms >= SLOW) && (!next || w.due < next.due)) { next = w; id = i; }
      if (!next) break;
      const by = Math.max(0, next.due - now());
      ahead += by;
      if (quick) for (const w of waiting.values()) if (w.ms >= SLOW) w.due += by;
      if (next.every) next.due = now() + Math.max(4, next.ms); else { waiting.delete(id); real.clear(id); }
      try { next.run(); } catch { /* the page's own fault */ }
      await null;
    }
    const rest = Math.max(0, end - now());
    ahead += rest;
    if (quick) for (const w of waiting.values()) if (w.ms >= SLOW) w.due += rest;
  }
  /** How long until the next timer a visitor would wait for, or null. Nobody waits more than a quarter of a minute for one. */
  const nextSlow = () => { let d = null; for (const w of waiting.values()) if (w.ms >= SLOW && w.ms <= 15000) { const x = Math.max(0, w.due - now()); if (d === null || x < d) d = x; } return d; };
  /** Let a movement run to its end. */
  async function rest() { await frame(); finish(); await frame(); await jump(800, true); finish(); await frame(); finish(); }
  const press = (t) => { for (const e of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) t.dispatchEvent(new (e.startsWith('p') ? PointerEvent : MouseEvent)(e, { bubbles: true, cancelable: true, view: window, button: 0 })); };

  // ── sets: alike parts of which some show ──
  const LINE = 'h1, h2, h3, h4, h5, h6, p, a, button, label';
  const NOT_IN = 'svg, table, select, picture, video, nav, dialog, [role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=menubar], [role=listbox]';
  const HEADER = 'header, nav, [role=banner], [role=navigation]';
  const CODE = 'style, script, noscript, template';
  /** The words of a part, without the style sheets and scripts that stand in it. */
  const textOf = (el) => { let t = ''; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n && t.length < 4000; n = w.nextNode()) if (!n.parentElement.closest(CODE)) t += `${n.nodeValue} `; return squash(t); };
  const words = (t) => (t ? t.split(' ').length : 0);
  const noted = (el) => { for (let e = el; e && !isBig(e); e = e.parentElement) if (NOTICE.test(`${e.id || ''} ${e.getAttribute('class') || ''}`)) return true; return false; };
  const fixedIn = (el) => { for (let e = el; e && !isBig(e); e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; };
  const cuts = (cs, axis) => cs[axis] !== 'visible' && cs.display !== 'inline';
  /** What can be seen of the inside of p: its own edge and those of the boxes it is in. */
  function windowOf(p) {
    const w = { l: 0, r: document.documentElement.clientWidth || innerWidth, t: -1e6, b: 1e6 };
    for (let e = p; e && !isBig(e); e = e.parentElement) {
      const cs = getComputedStyle(e), r = e.getBoundingClientRect();
      if (cuts(cs, 'overflowX')) { w.l = Math.max(w.l, r.left); w.r = Math.min(w.r, r.right); }
      if (cuts(cs, 'overflowY')) { w.t = Math.max(w.t, r.top); w.b = Math.min(w.b, r.bottom); }
    }
    return w;
  }
  const byHand = (p) => { for (let e = p; e && !isBig(e); e = e.parentElement) { const cs = getComputedStyle(e); if ((/auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1) || (/auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1)) return true; } return false; };
  const pictures = (s) => [s, ...s.querySelectorAll('img, video, [style*="background"]')].filter(e => /^(IMG|VIDEO)$/.test(e.tagName) || /url\(/.test(getComputedStyle(e).backgroundImage));
  const srcOf = (e) => (/^(IMG|VIDEO)$/.test(e.tagName) ? e.currentSrc || e.getAttribute('src') || e.getAttribute('data-src') || '' : getComputedStyle(e).backgroundImage);
  /** The parts of a slide that say whether it shows: its words and pictures. One that shows is enough, for a slide may itself hold parts that take turns. */
  const leavesOf = (s) => {
    if (/^(IMG|VIDEO)$/.test(s.tagName)) return [s];
    const out = new Set();
    for (const e of s.querySelectorAll('*')) { if (out.size > 60) break; if (!e.matches(CODE) && (/^(IMG|VIDEO)$/.test(e.tagName) || [...e.childNodes].some(c => c.nodeType === 3 && squash(c.nodeValue).length > 1))) out.add(e.closest('svg') ? s : e); }
    return out.size ? [...out] : [s];
  };
  const alike = (p) => {
    const by = new Map();
    for (const c of p.children) {
      if (/^(SCRIPT|STYLE|TEMPLATE|LINK|BR|NOSCRIPT|OPTION|SOURCE)$/.test(c.tagName)) continue;
      for (const n of c.classList.length ? c.classList : ['']) { const key = `${c.tagName}.${n}`; if (!by.has(key)) by.set(key, []); by.get(key).push(c); }
    }
    let most = null;
    for (const [key, l] of by) if (l.length > 1 || (key.endsWith('.') && l.length)) {
      // parts without a class, and one among them that got a class for showing
      const all = key.endsWith('.') ? [...p.children].filter(c => c.tagName === l[0].tagName && c.classList.length < 2) : l;
      if (all.length > 1 && (!most || all.length > most.length)) most = all;
    }
    return most;
  };
  function inSight(leaf, p) {
    let op = 1;
    for (let e = leaf; e && e !== p; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || clippedAway(cs, e.getBoundingClientRect()) || (e === leaf && cs.visibility !== 'visible')) return false;
      op *= Number(cs.opacity);
      if (op < 0.3) return false;
    }
    return true;
  }
  function shows(g, s, w) {
    if (!s.leaves.some(e => inSight(e, g.p))) return null;
    const r = s.el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    const x = Math.min(r.right, w.r) - Math.max(r.left, w.l), y = Math.min(r.bottom, w.b) - Math.max(r.top, w.t);
    return x > 0 && y > 0 && x >= Math.min(r.width, w.r - w.l) * 0.5 && y >= Math.min(r.height, w.b - w.t) * 0.5 ? r : null;
  }
  /** Look at a set as it stands: which of its slides show. Answers them as a word that can be compared. */
  function look(g) {
    if (!g.p.isConnected) return (g.gone = true) && '';
    const w = windowOf(g.p), on = [];
    for (const s of g.slides) { const r = shows(g, s, w); if (r) on.push({ s, r }); }
    // parts that lie on top of each other: the upper one is the one that shows
    const top = on.filter(a => !on.some(b => {
      if (a === b) return false;
      const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (x <= 0 || y <= 0 || x * y < a.r.width * a.r.height * 0.8) return false;
      const z = (e) => parseInt(getComputedStyle(e).zIndex, 10) || 0, d = z(b.s.el) - z(a.s.el);
      return d > 0 || (d === 0 && b.s.n > a.s.n);
    }));
    const state = top.map(o => o.s.n).join();
    const fresh = [];
    for (const { s, r } of top) {
      if (!s.at) { s.at = measure(g, s, r, w); s.cls = s.el.getAttribute('class') || ''; if (g.base !== undefined) fresh.push(s.el); }
      g.seen.add(s.same);
    }
    g.most = Math.max(g.most, top.length);
    if (top.some(a => top.some(b => b.r.top > a.r.bottom - 4 && Math.abs(b.r.left - a.r.left) > 4))) g.grid = true;      // in several lines: no row
    if (g.base === undefined) g.base = state; else if (state !== g.state && state) { if (state !== g.last) g.moved = true; if (g.last && g.last.split(',').some(n => !state.split(',').includes(n))) g.turns = true; }
    g.state = state;
    if (state) g.last = state;
    if (fresh.length) S.scan({ only: fresh });
    return state;
  }
  function measure(g, s, r, w) {
    const cs = getComputedStyle(s.el), p = g.p.getBoundingClientRect(), pc = getComputedStyle(g.p), px = (v) => parseFloat(v) || 0;
    const inner = { l: p.left + px(pc.borderLeftWidth) + px(pc.paddingLeft), r: p.right - px(pc.borderRightWidth) - px(pc.paddingRight) };
    const track = p.width > w.r - w.l + 2 || p.left < w.l - 2 || pc.transform !== 'none';
    const box = track ? { l: Math.max(w.l, 0), r: w.r } : { l: Math.max(inner.l, w.l), r: Math.min(inner.r, w.r) };
    // how tall it is of itself, when nothing holds it at the height of its box
    const old = s.el.getAttribute('style');
    for (const [k, v] of [['position', 'relative'], ['inset', 'auto'], ['height', 'auto'], ['min-height', '0'], ['transition', 'none'], ['width', `${r.width}px`]]) s.el.style.setProperty(k, v, 'important');
    const own = s.el.getBoundingClientRect().height;
    if (old === null) s.el.removeAttribute('style'); else s.el.setAttribute('style', old);
    return { w: r.width, h: r.height, left: r.left - box.l, room: Math.max(1, box.r - box.l), own, display: cs.display, x: r.left, r: r.right, track };
  }
  /** The parts of the page of which some show and others wait. */
  function sets() {
    const out = [], named = new Set(S.sliders().filter(s => !s.tall).flatMap(s => s.slides));
    for (const p of document.body.querySelectorAll('*')) {
      if (p.children.length < 2 || p.children.length > 150 || out.length >= 25 || p.closest(NOT_IN)) continue;
      const kids = alike(p);
      if (!kids || !p.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      if (kids.filter(c => named.has(keyOf(c))).length > 1) continue;
      if (kids.filter(S.calledBy).length > 1) continue;       // tabs: a visitor picks one by its name, and the copy opens them by that (OPEN_SHIM)
      const g = { p, slides: [], seen: new Set(), most: 0, moved: false, turns: false, acts: [] }, had = new Map();
      for (const el of kids) {
        const text = textOf(el), pics = pictures(el);
        if (text.length < 2 && !pics.length) continue;
        const what = `${text}|${pics.map(srcOf).join()}`, n = g.slides.length;
        g.slides.push({ el, n, same: n, what, text, pics: pics.length, leaves: leavesOf(el), at: null });
      }
      // a slider's own doubles: of two alike the one the page came with counts
      const came = (s) => (s.el.hasAttribute(K) || !!s.el.querySelector(`[${K}]`) ? 0 : 1);
      for (const s of [...g.slides].sort((a, b) => came(a) - came(b) || a.n - b.n)) { if (had.has(s.what)) s.same = had.get(s.what); else if (CLONE.test(s.el.getAttribute('class') || '') && had.size) s.same = -1; else had.set(s.what, s.n); }
      if (had.size < 2) continue;
      // a word or a figure that changes by itself stays as it is: it is watched, so that none of the others is taken for a part that is missing
      g.small = !!p.closest(LINE) || g.slides.every(s => !s.pics && (words(s.text) <= 3 || getComputedStyle(s.el).display === 'inline'));
      const w = windowOf(p), on = g.slides.filter(s => shows(g, s, w)).length;
      if (!on || (on === g.slides.length && !stacked(g)) || noted(p) || fixedIn(p) || byHand(p)) continue;
      // moved by the style sheet alone: the copy moves as well
      if (document.getAnimations().some(a => a.constructor.name === 'CSSAnimation' && a.effect.target && (a.effect.target.contains(p) || p.contains(a.effect.target)) && a.effect.getComputedTiming().endTime === Infinity && !p.contains(a.effect.target.parentElement?.closest('svg, i')))) continue;
      out.push(g);
    }
    return out;
  }
  const stacked = (g) => { const r = g.slides.map(s => s.el.getBoundingClientRect()); return r.length > 1 && r.every(x => Math.abs(x.left - r[0].left) < 3 && Math.abs(x.top - r[0].top) < 3 && Math.abs(x.width - r[0].width) < 3) && r[0].height > 4; };
  const whole = (g) => g.slides.every(s => s.same < 0 || g.seen.has(s.same));
  const kind = (g) => `${g.p.tagName}.${squash(g.p.getAttribute('class'))}>${g.slides[0].el.tagName}.${[...g.slides[0].el.classList][0] || ''}`;

  // ── the controls beside a set ──
  const REFUSE = new RegExp(`\\b(${['cart|bag|basket|buy|order|check ?out|pay|purchase|like|share|follow|play|pause|mute|delete|remove|submit|subscribe|unsubscribe|send|sign|log ?in|log ?out|log ?off|register|join|close|menu|search|print|download|upload|install|call|book|reserve|donate|vote|add|save|apply|confirm|cancel|ok|okay|yes|accept|allow|agree|deny|decline|reject|dismiss|cookies?|got it',
    'anmelden|abmelden|kaufen|bestellen|warenkorb|buchen|reservieren|bezahlen|senden|absenden|akzeptieren|zustimmen|ablehnen|schliessen|suchen', 'acheter|panier|commander|payer|envoyer|accepter|refuser|fermer|connexion', 'comprar|carrito|pagar|enviar|reservar|aceptar|rechazar|cerrar|salir'].join('|')})\\b|l\u00f6schen|schlie\u00dfen|r\u00e9server|d\u00e9connexion`, 'i');
  function controls(g) {
    const out = [], box = g.p.getBoundingClientRect();
    for (let a = g.p, up = 0; a && !isBig(a) && up < 6 && out.length < 40; a = a.parentElement, up++) {
      if (a.matches('main, article') && up > 1) break;
      for (const t of a.querySelectorAll('*')) {
        if (out.includes(t) || g.p !== t.parentElement && g.slides.some(s => s.el.contains(t)) || g.slides.some(s => s.el === t) || t.closest(`svg *, form, ${HEADER}, dialog, [role=dialog], [data-kiln-menu-toggle]`)) continue;
        const cs = getComputedStyle(t);
        if (!t.matches('button, [role=button], [role=tab], [onclick], input[type=button]') && !(cs.cursor === 'pointer' && getComputedStyle(t.parentElement).cursor !== 'pointer')) continue;
        const link = t.closest('a[href]');       // it, or what holds it, goes to another page
        if (link && !/^(#|javascript:|$)/i.test(link.getAttribute('href'))) continue;
        const r = t.getBoundingClientRect(), text = squash(t.textContent);
        if (r.width < 3 || r.height < 3 || cs.visibility !== 'visible' || t.disabled && !g.seen.size || (t.form && /submit/i.test(t.type || '')) || REFUSE.test(`${text} ${t.getAttribute('aria-label') || ''} ${t.title || ''}`) || NOTICE.test(`${t.id} ${t.getAttribute('class') || ''}`)) continue;
        const row = [...t.parentElement.children].filter(x => x.tagName === t.tagName).length === new Set(g.slides.map(s => s.same).filter(n => n >= 0)).size;
        if (!row && (r.width > 110 || r.height > Math.max(110, box.height + 4) || text.length > 24)) continue;
        out.push(t);
      }
      if (out.length > 1 && up > 0) break;
    }
    return out.slice(0, 40);
  }

  // ── words a script puts in the place of others ──
  const swaps = new Map();       // the box → { states: Map(words → html), round }
  const LETTERS = (t) => t.replace(/[\d\s.,:/%-]+/g, '');
  const bag = (t) => t.split(' ').sort().join(' ');
  /** A short line that is true for one visitor or for this minute. It is never written into a page for everybody. */
  const OF_NOW = /\b(ago|just now|right now|at the moment|today|tonight|tomorrow|good (morning|afternoon|evening|night)|welcome back|(open|closed) now|(we are|we're|currently) (open|closed)|(people|person|visitors?|guests?|others?|customers?|folks) (are|is|have|has|just)|(in|to) (their|your) (cart|basket|bag)|last (booked|bought|ordered)|just (booked|bought|ordered)|only (\w+ )?left|left in stock)\b/i;
  const ofNow = (t) => words(t) <= 14 && OF_NOW.test(t);
  const steady = (el) => { let e = el; while (e && !isBig(e) && (/^(P|SPAN|B|I|EM|STRONG|A|CITE|Q|SMALL|H\d|IMG|BLOCKQUOTE|TIME|SVG)$/i.test(e.tagName) || /^inline/.test(getComputedStyle(e).display))) e = e.parentElement; return e; };
  function swapped(targets, gs) {
    let boxes = new Set();
    for (const t of targets) {
      if (!t.isConnected || isBig(t) || t.closest(`h1, h2, h3, button, label, ${NOT_IN}, form, script, style`) || gs.some(g => g.p.contains(t)) || (LETTERS(t.textContent).length < 18 && !t.querySelector('img'))) continue;
      const b = steady(t);
      if (b && !isBig(b)) boxes.add(b);
    }
    // the words and the name under them stand in boxes of their own: what holds them both is the box
    for (const b of [...boxes]) for (const c of [...boxes]) if (b !== c && b.parentElement === c.parentElement && b.parentElement.children.length <= 6 && !isBig(b.parentElement)) { boxes.delete(b); boxes.delete(c); boxes.add(b.parentElement); }
    boxes = [...boxes].filter(b => ![...boxes].some(c => c !== b && c.contains(b)));
    let any = false;
    for (const b of boxes) {
      if (swaps.size > 8 || !b.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || noted(b) || fixedIn(b)) continue;
      const had = swaps.get(b) || { states: new Map(), round: false }, now = squash(b.innerText);
      const text = [...had.states.keys()].find(t => bag(t) === bag(now)) ?? now;       // the same words in another order: a slider that moves its slides about
      if (text.length > 1500) continue;
      if (had.states.has(text)) { if (had.states.size > 1) had.round = true; }
      else if (LETTERS(text).length >= 18 && words(text) > 3 && ![...had.states.keys()].some(t => LETTERS(t) === LETTERS(text))) { had.states.set(text, S.piece(b, true)); any = true; }
      swaps.set(b, had);
    }
    return any;
  }

  /** Is this element the page's own? Its number; or, when a script put a box round one of the page's own, that one's; or a mark of ours. */
  function keyOf(el, mark) {
    const k = el.getAttribute(K);
    if (k !== null) return k;
    const inner = [...el.querySelectorAll(`[${K}]`)].filter(e => !e.parentElement.closest(`[${K}]`) || !el.contains(e.parentElement.closest(`[${K}]`)));
    if (inner.length === 1 && squash(inner[0].textContent) === squash(el.textContent)) return inner[0].getAttribute(K);
    if (!mark) return el.getAttribute(M);
    if (!el.hasAttribute(M)) el.setAttribute(M, mark);
    return el.getAttribute(M);
  }

  let made = 0;
  /**
   * Watch the page for what moves. known.still: kinds of sets that did not
   * answer to anything on two pages before; they are not pressed again.
   */
  async function watch({ most = 5000, known = {} } = {}) {
    const t0 = real.perf(), left = () => most - (real.perf() - t0), was = { y: scrollY, big: [document.documentElement, document.body].map(e => [e, e.getAttribute('class'), e.getAttribute('style')]) };
    const over = new Set([...document.querySelectorAll('body *')].filter(e => floating(e)));
    const opens = window.open;
    window.open = () => null;       // a press may not bring up another window
    const found = sets(), gs = found.filter(g => !g.small), small = found.filter(g => g.small);
    for (const g of found) look(g);
    swaps.clear();
    let targets = new Set(), stirred = false;
    const eye = new MutationObserver(l => { stirred = true; for (const r of l) if (r.type !== 'attributes') targets.add(r.type === 'characterData' ? r.target.parentElement : r.target); });
    eye.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'src'] });
    const onScroll = () => { stirred = true; };
    addEventListener('scroll', onScroll, true);
    const again = () => { const before = gs.map(g => g.state).join('/'); for (const g of found) if (!g.gone) look(g); return gs.map(g => g.state).join('/') !== before; };
    /** Wait as a visitor would, until nothing changes any more or all has come round. */
    const wait = async (idle, of) => {
      for (let n = 0, quiet = 0; n < 60 && quiet < idle && left() > 0; n++) {
        const d = nextSlow();
        if (d === null && n) break;
        const by = d === null ? 4000 : d + 1;
        stirred = false;
        await jump(by); await frame();
        await new Promise(r => real.set(r, 0));
        if (!stirred) { quiet += by; continue; }
        await rest();
        const t = targets; targets = new Set();
        const moved = again(), other = swapped([...t].filter(Boolean), found);
        quiet = moved || other ? 0 : quiet + by;
        if (of.filter(g => g.moved).every(whole) && [...swaps.values()].every(s => s.round || s.states.size < 1) && (of.some(g => g.moved) || [...swaps.values()].some(s => s.round))) break;
      }
    };
    await wait(11000, gs);
    for (const g of gs) {
      if (g.moved) g.how = 'time';
      // seen in full: at the width of a computer its dots and arrows are pressed all the same, to learn what each of them does
      if ((whole(g) && (!g.moved || innerWidth < 700)) || g.gone || left() < 300) continue;
      if ((known.still || {})[kind(g)] > 1) { g.skipped = true; continue; }
      g.p.scrollIntoView({ block: 'center', behavior: 'instant' });
      const timers = waiting.size;
      await rest(); again();
      if (waiting.size > timers && !g.moved) { await wait(9000, [g]); if (g.moved) g.how = 'time'; }
      if (whole(g) && !g.moved) continue;
      const list = controls(g), n = new Set(g.slides.map(s => s.same).filter(x => x >= 0)).size;
      let idle = 0;
      for (const t of list) {
        if (left() < 200 || (idle > 7 && (!g.moved || !g.acts.length))) break;
        if (whole(g) && new Set(g.acts.map(a => a.t)).size > n + 3) break;
        for (let i = 0; i < n + 1 && left() > 200; i++) {
          const before = g.state, had = g.seen.size;
          press(t); await rest(); again();
          if (g.state === before || !g.state) { if (!i) idle++; break; }
          g.how ||= 'press';
          g.acts.push({ t, from: before, to: g.state });
          if (whole(g) || g.seen.size === had) break;
        }
      }
    }
    eye.disconnect();
    window.open = opens;
    removeEventListener('scroll', onScroll, true);
    const out = { sets: gs.filter(g => !g.gone && !g.skipped).map(g => tell(g)),
      small: small.filter(g => g.moved).map(g => g.slides.map(s => keyOf(s.el)).filter(k => k !== null)),
      swaps: [...swaps].filter(([b, s]) => s.states.size > 1 && b.isConnected).map(([b, s]) => tellSwap(b, s)).filter(Boolean), took: 0 };
    // what came up over the page meanwhile (a letter box, an offer) is put away again
    for (const e of document.querySelectorAll('body *')) if (!over.has(e) && floating(e)) e.style.setProperty('display', 'none', 'important');
    for (const [e, c, s] of was.big) { if (c === null) e.removeAttribute('class'); else e.setAttribute('class', c); if (s === null) e.removeAttribute('style'); else e.setAttribute('style', s); }
    scrollTo({ top: was.y, behavior: 'instant' });
    await frame();
    out.took = Math.round(real.perf() - t0);
    return out;
  }
  const floating = (e) => { const cs = getComputedStyle(e); if (cs.position !== 'fixed' && !e.matches('dialog[open]')) return false; const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility === 'visible' && Number(cs.opacity) > 0.05 && r.width * r.height > 400; };
  function tell(g) {
    const id = `m${++made}`, on = g.slides.filter(s => s.at), first = on[0], num = (s) => Number(s.el.getAttribute(K) ?? NaN), real_ = g.slides.filter(s => s.same === s.n);
    if (real_.every(s => num(s) >= 0)) real_.sort((a, b) => num(a) - num(b));       // in the order of the page, whatever a slider did to it
    const others = [...g.p.children].filter(c => !g.slides.some(s => s.el === c) && !/^(SCRIPT|STYLE|TEMPLATE|LINK|NOSCRIPT)$/.test(c.tagName) && getComputedStyle(c).display !== 'none').length;
    const near = on.filter(s => s !== first && s.at.x > first.at.r - 1).sort((a, b) => a.at.x - b.at.x)[0];
    const index = (state) => { const n = Number(state.split(',')[0]); return real_.findIndex(s => s.n === g.slides[n]?.same); };
    const goes = [], many = real_.length;
    // dots often stand each in a list item of its own, and that item may wear the look of the lit one
    const holder = (t) => (t.parentElement !== g.p && t.parentElement.children.length === 1 && t.parentElement.parentElement?.children.length > 1 ? t.parentElement : t);
    const wears = (t) => { const h = holder(t); return h !== t && new Set([...h.parentElement.children].map(x => x.getAttribute('class') || '')).size > 1 ? h : t; };
    for (const t of new Set(g.acts.map(a => a.t))) {
      const acts = g.acts.filter(a => a.t === t).map(a => [index(a.from), index(a.to)]).filter(([a, b]) => a >= 0 && b >= 0);
      if (!acts.length) continue;
      const by = acts.map(([a, b]) => (b - a + many) % many), kin = holder(t), row = [...kin.parentElement.children].filter(x => x.tagName === kin.tagName);
      const says = `${t.getAttribute('aria-label') || ''} ${t.getAttribute('class') || ''} ${kin.getAttribute('class') || ''} ${squash(t.textContent)}`, arrow = /(^|[^a-z])(next|prev[a-z]*|arrows?|right|left|forward|back)([^a-z]|$)|[›→>»‹←<«]/i.test(says.replace(/([a-z])([A-Z])/g, '$1 $2')) || new Set(acts.map(([, b]) => b)).size > 1;
      if (row.length === many && !arrow) goes.push({ k: keyOf(wears(t), `${id}c${goes.length}`), to: acts[acts.length - 1][1] });
      else if (many > 2 ? by.every(x => x === 1) : /next|right|›|→|>|»/i.test(says)) goes.push({ k: keyOf(t, `${id}c${goes.length}`), by: 1 });
      else if (by.every(x => x === many - 1)) goes.push({ k: keyOf(t, `${id}c${goes.length}`), by: -1 });
    }
    // the dot of the part that showed just then did nothing when it was pressed: it is the one left over
    const named_ = (k) => document.querySelector(`[${K}="${k}"], [${M}="${k}"]`), used = goes.map(x => named_(x.k));
    const dot = goes.length === many - 1 && many > 2 && goes.every(x => x.to !== undefined) && new Set(goes.map(x => x.to)).size === many - 1 && used[0] && holder(used[0]);
    if (dot) {
      const idle = [...dot.parentElement.children].filter(x => x.tagName === dot.tagName && !used.some(u => x === u || x.contains(u))), free = real_.findIndex((s, i) => !goes.some(x => x.to === i));
      if (idle.length === 1 && free >= 0) goes.push({ k: keyOf(dot === used[0] ? idle[0] : idle[0].firstElementChild || idle[0], `${id}c${goes.length}`), to: free });
    }
    // the dot of the first part is the lit one, as when the page opens
    const spots = goes.filter(x => x.to !== undefined), now_ = index(g.state), clsOf = (x) => document.querySelector(`[${K}="${x.k}"], [${M}="${x.k}"]`)?.getAttribute('class') || '';
    const lit = spots.find(x => x.to === now_), dim = spots.filter(x => x !== lit).map(clsOf);
    if (lit && dim.length && dim.every(c => c === dim[0])) { const c = clsOf(lit); for (const x of spots) x.cls = x.to === 0 ? c : dim[0]; }
    // dots a script put there have no words, and nothing else brings them into the copy
    let dots = null;
    const box = [...new Set(g.acts.map(a => a.t))].find(t => !t.hasAttribute(K) && t.parentElement.hasAttribute(K) && ![...t.parentElement.children].some(c => c.hasAttribute(K)))?.parentElement;
    if (box && goes.length && !g.p.contains(box) && !box.contains(g.p) && !squash(box.textContent).replace(/\W/g, '')) dots = { k: box.getAttribute(K), html: S.piece(box, true) };
    return { id, dots, moved: g.moved && !!g.how, turns: g.turns && !g.grid, more: !g.turns, whole: whole(g), how: g.how || '', kind: kind(g), many: g.most, others, p: keyOf(g.p, `${id}p`),
      slides: once(g.slides.map(s => ({ k: keyOf(s.el, `${id}s${s.n}`), n: s.n, same: s.same, seen: s.same >= 0 && g.seen.has(s.same), first: g.base.split(',').includes(String(s.n)), cls: s.at && s.el.hasAttribute(K) | s.el.hasAttribute(M) ? s.cls : null, was: s.el.getAttribute('class') || '', display: s.at?.display || '', words: s.text.slice(0, 80), pics: s.pics, img: /^(IMG|VIDEO)$/.test(s.el.tagName) }))),
      at: first ? { w: Math.round(first.at.w), h: Math.round(Math.max(...on.map(s => s.at.h))), own: Math.round(Math.max(...on.map(s => s.at.own))), left: Math.round(first.at.left), room: Math.round(first.at.room), track: first.at.track, gap: near && g.most > 1 ? Math.max(0, Math.min(200, Math.round(near.at.x - first.at.r))) : 0 } : null, goes };
  }
  /** A slider's doubles carry the number of what they were made from: one part, seen when any of them was. */
  function once(list) {
    const by = new Map();
    for (const x of list) {
      const h = by.get(x.k);
      if (!h) { by.set(x.k, x); continue; }
      h.seen ||= x.seen; h.first ||= x.first;
      if (h.same !== h.n && x.same === x.n) h.same = h.n;
      if (h.cls === null && x.cls !== null) Object.assign(h, { cls: x.cls, was: x.was, display: x.display });
    }
    return [...by.values()];
  }
  function tellSwap(b, s) {
    const all = [...s.states], heads = all.map(([t]) => LETTERS(t));
    // words that are typed letter by letter are one sentence and no set
    if (heads.some((a, i) => heads.some((c, j) => i !== j && (c.startsWith(a) || a.startsWith(c)))) || all.reduce((n, [, h]) => n + h.length, 0) > 400000 || all.some(([t]) => ofNow(t))) return null;
    const cs = getComputedStyle(b);
    // the first words come round last
    if (s.round) all.unshift(all.pop());
    return { k: keyOf(b, `m${++made}p`), round: s.round, states: all.map(([, h]) => h), words: all.map(([t]) => t.slice(0, 60)),
      display: cs.display, dir: cs.flexDirection, gap: cs.gap, align: cs.alignItems, justify: cs.justifyContent, cols: cs.gridTemplateColumns };
  }

  // ── bars that stay in sight while the page is scrolled ──
  const colour = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c || ''); if (!m) return null; const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
  /** Every part that stands fast at this moment, with the ink of its words and what is behind them. */
  function bars() {
    const out = [];
    for (const e of document.body.querySelectorAll('*')) {
      const cs = getComputedStyle(e);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const r = e.getBoundingClientRect();
      if (r.width < innerWidth * 0.3 || r.height < 8 || r.height > innerHeight * 0.6 || r.bottom < 6 || r.top > innerHeight - 6 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || Number(cs.opacity) < 0.15) continue;
      if (cs.position === 'sticky' && Math.abs(r.top - (parseFloat(cs.top) || 0)) > 3) continue;
      if (noted(e) || e.closest('dialog, [role=dialog], [aria-modal=true]') || out.some(o => o.el.contains(e))) continue;
      const parts = [];
      for (const n of [e, ...e.querySelectorAll('*')]) {
        const text = [...n.childNodes].some(c => c.nodeType === 3 && squash(c.nodeValue));
        if (!text || n.closest('svg, script, style') || parts.length > 60 || !n.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const q = n.getBoundingClientRect();
        if (q.width < 2 || q.bottom < 0 || q.top > innerHeight) continue;
        let back = '', op = 1;
        for (let x = n; x; x = x.parentElement) { const s = getComputedStyle(x), c = colour(s.backgroundColor); op *= Number(s.opacity); if (!back && c && c[3] > 0.5) back = c.slice(0, 3).map(Math.round).join(); if (!back && /url\(|gradient/.test(s.backgroundImage)) back = 'picture'; if (x === e) break; }
        if (op < 0.3) continue;
        parts.push({ k: n.getAttribute(K), ink: (colour(getComputedStyle(n).color) || [0, 0, 0]).slice(0, 3).map(Math.round).join(), back });
      }
      if (parts.length || e.querySelector('img, svg')) out.push({ el: e, k: e.getAttribute(K), pos: cs.position, top: r.top < innerHeight * 0.25 && r.width >= innerWidth * 0.5, box: [r.left, r.top, r.width, r.height].map(Math.round), parts });
    }
    return out;
  }
  const plainBars = () => bars().map(({ el, ...b }) => b);
  const goTo = async (y, calm = true) => { scrollTo({ top: y, behavior: 'instant' }); await frame(); await frame(); await jump(calm ? 400 : 200, true); await frame(); finish(); };
  const DATA = /^(data-(?!kx)|aria-(?!label|describedby|controls|owns))/;
  const shotOf = (e) => { const o = { cls: e.getAttribute('class') || '', style: {}, set: {} }; for (const p of e.style) { const v = e.style.getPropertyValue(p); if (!/url\(/.test(v)) o.style[p] = v; } for (const a of e.attributes) if (DATA.test(a.name)) o.set[a.name] = a.value; return o; };
  const shot = () => new Map([...document.querySelectorAll(`[${K}]`)].map(e => [e, shotOf(e)]));
  /** What became of the first look: { add, off, style, set }, or null. */
  function between(a, b) {
    const x = a.cls.split(/\s+/).filter(Boolean), y = b.cls.split(/\s+/).filter(Boolean), style = {}, set = {};
    for (const p of new Set([...Object.keys(a.style), ...Object.keys(b.style)])) if (a.style[p] !== b.style[p]) style[p] = b.style[p] ?? null;
    for (const p of new Set([...Object.keys(a.set), ...Object.keys(b.set)])) if (a.set[p] !== b.set[p]) set[p] = b.set[p] ?? null;
    const add = y.filter(c => !x.includes(c)), off = x.filter(c => !y.includes(c));
    return add.length || off.length || Object.keys(style).length || Object.keys(set).length ? { add, off, style, set } : null;
  }
  /** Only what is the same in both. */
  const shared = (a, b) => {
    if (!a || !b) return null;
    const both = (x, y) => Object.fromEntries(Object.entries(x).filter(([p, v]) => p in y && y[p] === v));
    const r = { add: a.add.filter(c => b.add.includes(c)), off: a.off.filter(c => b.off.includes(c)), style: both(a.style, b.style), set: both(a.set, b.set) };
    return r.add.length || r.off.length || Object.keys(r.style).length || Object.keys(r.set).length ? r : null;
  };
  const isDone = (e, r) => { const n = shotOf(e), c = n.cls.split(/\s+/); return r.add.every(x => c.includes(x)) && !r.off.some(x => c.includes(x)) && Object.entries(r.style).every(([p, v]) => (n.style[p] ?? null) === v) && Object.entries(r.set).every(([p, v]) => (n.set[p] ?? null) === v); };
  /**
   * What a script changes on the bars, and on what they stand in, between the
   * top of the page and further down: { y, bars, rules: [{ k, at, add, off,
   * style, set }] }. The looks further down are taken on the way up, so a
   * header that hides on the way down is there. guess: where the same change
   * came on the page before.
   */
  async function scrolled({ guess = 0 } = {}) {
    const t0 = real.perf(), root = document.scrollingElement || document.documentElement, max = root.scrollHeight - innerHeight;
    if (max < 60) return null;
    await goTo(0);
    const top = shot(), low = Math.min(max, Math.round(innerHeight * 1.4)), y = Math.max(30, low - Math.min(200, Math.round(low * 0.25)));
    await goTo(low, false); await goTo(y);
    const seen = bars(), out = { y, bars: seen.map(({ el, ...b }) => b), rules: [], took: 0 };
    const near = new Set();
    for (const { el, parts } of seen) {
      if (!parts.length && !el.querySelector('a')) continue;
      if (!el.matches(HEADER) && !el.querySelector('a[href]') && !el.closest(HEADER)) continue;       // buttons that need a script of the old site
      for (const e of el.querySelectorAll(`[${K}]`)) near.add(e);
      for (let e = el; e; e = e.parentElement) { near.add(e); if (!isBig(e)) for (const s of e.parentElement.children) near.add(s); }
    }
    const first = shot();
    let found = new Map();
    for (const e of near) { const d = top.has(e) && first.has(e) ? between(top.get(e), first.get(e)) : null; if (d) found.set(e, d); }
    if (found.size) {
      // the same further down still, and undone at the top: else it belongs to the place and not to the scrolling
      const far = Math.min(max, y + innerHeight);
      if (far - y > 150) { await goTo(far, false); await goTo(far - 80); const s = shot(); found = new Map([...found].map(([e, d]) => [e, s.has(e) ? shared(d, between(top.get(e), s.get(e))) : null]).filter(([, d]) => d)); }
      await goTo(0);
      const back = shot();
      found = new Map([...found].filter(([e]) => back.has(e) && !between(top.get(e), back.get(e))));
    }
    if (found.size && found.size <= 60) {
      const on = async (at) => { await goTo(at + 50, false); await goTo(at, false); return [...found].every(([e, d]) => isDone(e, d)); };
      let lo = 0, hi = y;
      if (guess && guess < y && await on(guess + 2)) { hi = guess; if (guess > 4 && await on(guess - 3)) hi = guess - 3; else lo = guess; }
      for (let n = 0; n < 11 && hi - lo > 2; n++) { const mid = Math.floor((lo + hi) / 2); if (await on(mid)) hi = mid; else lo = mid; }
      // top: how the same things are at the top, for a script may have put them that way when the page opened
      const then = (now, was) => Object.fromEntries(Object.keys(now).map(p => [p, was[p] ?? null]));
      for (const [e, d] of found) out.rules.push({ k: e.getAttribute(K), at: hi, ...d, top: { add: d.off, off: d.add, style: then(d.style, top.get(e).style), set: then(d.set, top.get(e).set) } });
    }
    await goTo(0);
    out.took = Math.round(real.perf() - t0);
    return out;
  }
  /** The bars of a copy at the same place. */
  async function barsAt(y) { await goTo(y + 100, false); await goTo(y); const b = plainBars(); await goTo(0); return b; }

  window.__kilnMoves = { watch, scrolled, barsAt };
}

// ─── what becomes of them in the copy ────────────────────────────────────────

const WIDTHS = ['wide', 'narrow'];
const under = (tree, k) => [k, ...(tree.get(k)?.kids || []).flatMap(x => under(tree, x))];
const own = (tree, k) => k !== null && k !== undefined && tree.has(k);
const share = (x) => `${Math.round(x * 10000) / 100}%`;

/** The declarations of a row that is moved by hand. at: what `watch` measured of the set at this width. */
function rowDecls(s) {
  return { display: 'flex', 'flex-flow': 'row nowrap', 'align-items': 'stretch', 'justify-content': 'flex-start', gap: `${s.many > 1 ? s.at.gap : 0}px`, 'overflow-x': 'auto', 'overflow-y': 'hidden', height: 'auto', 'max-height': 'none', 'min-width': '0', 'aspect-ratio': 'auto', transform: 'none', opacity: '1', visibility: 'visible', transition: 'none', animation: 'none', 'scroll-snap-type': 'x mandatory', 'scrollbar-width': 'thin',
    ...(s.at.track ? { width: '100%', 'max-width': '100%', left: 'auto', 'margin-left': '0', 'margin-right': '0' } : {}) };
}
/** Those of a slide in it: as wide a share of the row as it had of the old one, and never over its neighbour. */
function slideDecls(s, display, img, peek) {
  const a = s.at, d = { position: 'relative', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto', float: 'none', transform: 'none', opacity: '1', visibility: 'visible', 'z-index': 'auto', 'pointer-events': 'auto', transition: 'none', animation: 'none', 'clip-path': 'none', 'box-sizing': 'border-box', 'min-width': '0', 'max-width': 'none', 'max-height': 'none', 'scroll-snap-align': 'start', display: display && !/none|contents/.test(display) ? display : 'block' };
  let part = Math.min(1, a.w / a.room), left = 0, right = 0;
  if (s.many > 1) {
    const at = (a.room + a.gap) / (a.w + a.gap), n = Math.max(1, Math.round(at));
    d.width = Math.abs(at - n) < 0.06 && n > 1 ? `calc((100% - ${(n - 1) * a.gap}px) / ${n})` : share(part);
  } else {
    if (part > 0.97) part = 1;
    left = Math.max(0, Math.min(1 - part, a.left / a.room)); right = Math.max(0, 1 - part - left);
    // with no arrow and no dot beside it, the edge of the next one says that there is more
    d.width = peek && part === 1 ? 'calc(100% - 40px)' : share(part);
  }
  d.flex = `0 0 ${d.width}`; d['margin-left'] = share(left); d['margin-right'] = share(right);
  // a slide that is as tall as its box, and not as its words, keeps that height
  const held = a.own < a.h - 6 || a.own > a.h * 1.6 && img;
  if (img && held) { d.height = `${a.h}px`; d['object-fit'] = 'cover'; } else { d.height = 'auto'; d['min-height'] = held ? `${a.h}px` : '0'; }
  return d;
}

/**
 * What to do with what `watch` found, for one page. orig.wide.moves and
 * orig.narrow.moves are its answers. Answers { rows, swaps, left, later }:
 *   rows    sets that become a row
 *   swaps   boxes whose words a script changed: every state stands in a row
 *   left    sets that stay as they are, for the report
 *   later   per width, the numbers of the parts a visitor would come to see by
 *           waiting or by pressing (named sliders' slides among them)
 * first: the copy as it was before any change. It also tells the original's
 * parts apart that show twice, or in turns.
 */
export function planMoves({ orig, first = null, tree, rules, shim = true }) {
  const out = { rows: [], swaps: [], left: [], later: { wide: [], narrow: [] } }, all = new Map();
  for (const w of WIDTHS) for (const s of orig[w].moves?.sets || []) {
    const key = s.slides.map(x => x.k).join();
    if (!all.has(key)) all.set(key, {});
    all.get(key)[w] = s;
  }
  // of words that change in a line, the one the page came with stays; the others are nobody's loss
  for (const w of WIDTHS) for (const keys of orig[w].moves?.small || []) for (const v of WIDTHS) {
    const shown = keys.find(k => first?.[v].parts[k]?.see === 2) ?? keys[0];
    for (const k of keys) if (k !== shown && own(tree, k)) for (const x of under(tree, k)) delete orig[v].parts[x];
  }
  const mine = new Set();
  for (const s of all.values()) {
    const any = [s.wide, s.narrow].filter(Boolean), told = any.find(x => x.moved && x.turns) || any.find(x => x.moved);
    if (!told) continue;
    if (told.slides.some(x => own(tree, x.k))) told.slides = told.slides.filter(x => own(tree, x.k) || x.same === x.n);      // doubles a script made are not in the copy
    const seen = new Set(any.flatMap(x => x.slides.filter(y => y.seen).map(y => y.k))), real = told.slides.filter(x => x.same === x.n && seen.has(x.k)).sort((a, b) => (Number(a.k) - Number(b.k)) || 0), numbered = told.slides.filter(x => own(tree, x.k));
    const p = numbered.length === told.slides.length ? tree.get(told.slides[0].k).parent : told.p, id = told.id;
    if (real.length < 2) continue;
    const made = !numbered.length, with_ = any.find(x => x.goes.length) || told;
    const good = told.turns && (made || (numbered.length === told.slides.length && told.slides.every(x => tree.get(x.k).parent === p))) && p !== null && !under(tree, told.slides[0].k).some(k => mine.has(k)) && any.some(x => x.at);
    // the parts of the slides, at each width: those a visitor comes to see, and those that show twice
    for (const w of WIDTHS) for (const x of told.slides) if (own(tree, x.k)) for (const k of under(tree, x.k)) {
      const o = orig[w].parts[k];
      if (good && x.same !== x.n) { delete orig[w].parts[k]; continue; }
      if (!seen.has(x.k)) continue;
      if (o && o.see === 2) { if (!x.first || o.later) out.later[w].push(k); if (good) o.end = 2; }
      else if (s[w]) { out.later[w].push(k); if (good) orig[w].parts[k] = { ...(o || orig[w === 'wide' ? 'narrow' : 'wide'].parts[k]), see: 1, later: 1 }; }
    }
    if (!good) { out.left.push({ id, k: p, n: real.length, how: told.how, words: real.find(x => !x.first)?.words || '', keys: told.slides.map(x => x.k), more: told.more }); continue; }
    for (const x of told.slides) if (own(tree, x.k)) for (const k of under(tree, x.k)) mine.add(k);
    const ids = { row: [], slides: new Map(real.map(x => [x.k, []])) };
    for (const w of WIDTHS) {
      const g = s[w] && s[w].at ? s[w] : made ? any.find(x => x.at) : null;
      if (!g) { if (told.others) ids.row.push(rules.name({ display: 'contents' }, w)); continue; }
      const only = made && !(s.wide?.at && s.narrow?.at) ? '' : w;
      const name = (d) => { const n = rules.name(d, only); return n; };
      if (!ids.row.includes(name(rowDecls(g)))) ids.row.push(name(rowDecls(g)));
      for (const x of real) { const l = ids.slides.get(x.k), n = name(slideDecls(g, x.display, x.img, !(shim && with_.goes.length) && !real.some(y => y.pics))); if (!l.includes(n)) l.push(n); }
    }
    if (told.slides.some(x => x.same === x.n && !seen.has(x.k))) out.left.push({ id, k: p, n: real.length, how: told.how, words: '', keys: [], part: true });
    out.rows.push({ id, p, size: Object.fromEntries(WIDTHS.map(w => [w, s[w]?.at?.own || 0])), wrap: told.others > 0, how: told.how, ids, goes: with_.goes, dots: shim ? with_.dots : null, words: real.find(x => !x.first)?.words || '',
      slides: real.map(x => ({ k: x.k, cls: x.cls, was: x.was })), drop: told.slides.filter(x => x.same !== x.n).map(x => x.k), hide: told.slides.filter(x => x.same === x.n && !seen.has(x.k)).map(x => x.k), sheet: rules.name({ display: 'none' }) });
  }
  // sliders known by their library: every slide of theirs shows in the copy's row
  for (const w of WIDTHS) for (const s of orig[w].sliders || []) for (const k of s.slides) if (own(tree, k)) out.later[w].push(...under(tree, k));
  const boxes = new Map();
  for (const w of WIDTHS) for (const s of orig[w].moves?.swaps || []) if (!boxes.has(s.k)) boxes.set(s.k, s);
  for (const s of boxes.values()) {
    if (own(tree, s.k)) {        // the words the page came with stand first
      const came = under(tree, s.k).map(k => tree.get(k).words).join(' ').replace(/\s+/g, ' ').trim().slice(0, 30), n = s.words.findIndex(t => t.slice(0, 30) === came);
      if (came && n > 0) for (const l of [s.states, s.words]) l.push(...l.splice(0, n));
    }
    if (own(tree, s.k) && under(tree, s.k).some(k => mine.has(k))) continue;
    if (!s.round || s.states.length < 2) { out.left.push({ id: '', k: s.k, n: s.states.length, how: 'time', words: s.words[1] || '', keys: [], more: false }); continue; }
    const at = { many: 1, at: { gap: 0, track: false } }, laid = /flex|grid/.test(s.display);
    const slide = { flex: '0 0 calc(100% - 40px)', width: 'calc(100% - 40px)', 'min-width': '0', 'box-sizing': 'border-box', 'scroll-snap-align': 'start', display: laid ? s.display.replace('inline-', '') : 'block' };
    if (/flex/.test(s.display)) Object.assign(slide, { 'flex-direction': s.dir, gap: s.gap, 'align-items': s.align, 'justify-content': s.justify });
    if (/grid/.test(s.display)) Object.assign(slide, { 'grid-template-columns': `repeat(${Math.max(1, s.cols.split(/\s+/).filter(Boolean).length)}, minmax(0, 1fr))`, gap: s.gap, 'align-items': s.align });
    out.swaps.push({ k: s.k, row: rules.name(rowDecls(at)), slide: rules.name(slide), box: rules.name({ display: 'block', height: 'auto' }), states: s.states, words: s.words });
    if (own(tree, s.k)) for (const w of WIDTHS) for (const k of under(tree, s.k)) {
      out.later[w].push(k);
      if (k === s.k) { if (orig[w].parts[k]) orig[w].parts[k] = { ...orig[w].parts[k], words: '', chars: 0 }; } else delete orig[w].parts[k];
    }
  }
  for (const w of WIDTHS) out.later[w] = [...new Set(out.later[w])];
  return out;
}

/** What `scrolled` found, for the copy's small script: Map of number → [{ at, only, add, off, style, set }]. The same at both widths is written once. */
export function planBars(orig, tree) {
  const out = new Map();
  for (const w of WIDTHS) for (const { k, at, ...r } of orig[w].scroll?.rules || []) {
    if (!own(tree, k)) continue;
    const l = out.get(k) || [], same = l.find(x => Math.abs(x.at - at) < 6 && JSON.stringify([x.add, x.off, x.style, x.set, x.top]) === JSON.stringify([r.add, r.off, r.style, r.set, r.top]));
    if (same) same.only = ''; else l.push({ at, only: w, ...r });
    out.set(k, l);
  }
  return out;
}

/** How a part stands at the top of the page, of what `planBars` found on it. What the two widths do not agree on is left as it came. */
export function topOf(list) {
  const out = { add: [], off: [], style: {}, set: {} }, tops = list.map(l => l.top).filter(Boolean);
  const one = (name, p) => { const v = tops.filter(t => p in t[name]).map(t => t[name][p]); return v.every(x => x === v[0]); };
  for (const t of tops) {
    for (const c of t.add) if (!out.add.includes(c) && !tops.some(x => x.off.includes(c))) out.add.push(c);
    for (const c of t.off) if (!out.off.includes(c) && !tops.some(x => x.add.includes(c))) out.off.push(c);
    for (const name of ['style', 'set']) for (const [p, v] of Object.entries(t[name])) if (one(name, p)) out[name][p] = v;
  }
  return out;
}

const apart = (a, b) => { if (a === b) return false; const x = a.split(',').map(Number), y = b.split(',').map(Number); return x.length < 3 || y.length < 3 ? true : x.some((v, i) => Math.abs(v - y[i]) > 45); };
/**
 * The bars at the top of a copy that do not look, further down the page, the
 * way they do on the original: [{ k, w, why }]. why is 'other' (another ink or
 * another ground: it may not be readable), 'extra' (the original has none
 * there) or 'gone' (it does not stay in sight in the copy; nothing to mend).
 */
export function barFaults(orig, copy) {
  const out = [];
  for (const w of WIDTHS) {
    const o = orig[w].scroll?.bars?.filter(b => b.top) || [], c = (copy[w].bars || []).filter(b => b.top);
    const was = new Map(o.flatMap(b => b.parts.map(p => [p.k, p])));
    for (const b of c) {
      const both = b.parts.filter(p => p.k !== null && was.has(p.k));
      if (!o.length || (!both.length && b.parts.length && !o.some(x => x.k === b.k))) { out.push({ k: b.k, w, pos: b.pos, why: 'extra' }); continue; }
      if (both.length && both.filter(p => apart(p.ink, was.get(p.k).ink) || apart(p.back, was.get(p.k).back)).length * 4 > both.length) out.push({ k: b.k, w, pos: b.pos, why: 'other' });
    }
    for (const b of o) if (b.parts.length && !c.some(x => x.k === b.k || x.parts.some(p => p.k !== null && b.parts.some(q => q.k === p.k)))) out.push({ k: b.k, w, pos: b.pos, why: 'gone' });
  }
  return out;
}
/** The rule that lets a bar scroll away with the page: the top of the page stays as it was. */
export const letGo = (fault, rules) => rules.name(fault.pos === 'sticky' ? { position: 'relative', top: 'auto' } : { position: 'absolute' }, fault.w);

/** Rows that did not come out right in the copy: a slide nobody sees, slides over each other, or a row over what follows it. The ids of those rows. */
export function rowFaults(rows, orig, copy, tree) {
  const out = [], byMark = new Map([...tree].filter(([, v]) => v.mark).map(([k, v]) => [v.mark, k])), find = (k) => (tree.has(k) ? k : byMark.get(k));
  const over = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  for (const r of rows) for (const w of WIDTHS) {
    const slides = r.slides.map(s => find(s.k)), parts = copy[w].parts;
    if (slides.some(k => k === undefined)) { out.push({ id: r.id, w, why: 'not there' }); break; }
    const boxes = slides.map(k => parts[k]).filter(v => v && v.see);
    if (!boxes.length) continue;                                  // the whole set is out of sight at this width
    const tall = r.size?.[w];
    if (tall && Math.max(...boxes.map(b => b.box[3])) > tall * 1.8 + 120) { out.push({ id: r.id, w, why: 'it came without its look' }); continue; }
    const says = (k) => under(tree, k).some(x => parts[x]?.see === 2 && (parts[x].chars || parts[x].kind || parts[x].bg));
    if (r.ids.row.length && slides.some(k => !says(k)) && says(slides[0])) { out.push({ id: r.id, w, why: 'a slide is not seen' }); continue; }
    if (boxes.some((a, i) => boxes.some((b, j) => j > i && over(a.box, b.box) > 0.1 * Math.min(a.box[2] * a.box[3], b.box[2] * b.box[3])))) { out.push({ id: r.id, w, why: 'slides over each other' }); continue; }
    const within = new Set(slides.flatMap(k => under(tree, k))), first = boxes[0].box, row = [first[0], first[1], first[2], Math.max(...boxes.map(b => b.box[3]))], before = orig[w].parts[r.p]?.box;
    for (const [k, v] of Object.entries(parts)) {
      if (within.has(k) || v.see !== 2 || v.out || !(v.chars || v.kind === 'picture') || !v.box[2] || !v.box[3]) continue;
      const size = v.box[2] * v.box[3], o = orig[w].parts[k];
      if (over(v.box, row) < size * 0.3 || slides.some(s => { for (let u = tree.get(s)?.parent; u; u = tree.get(u)?.parent) if (u === k) return true; return false; })) continue;
      if (o && before && over(o.box, before) > size * 0.15) continue;      // it lay over the pictures on the old site too
      if (!before && o && Math.abs(o.box[1] - v.box[1]) < 40) continue;
      out.push({ id: r.id, w, why: 'it lies over what follows' }); break;
    }
  }
  return out;
}

/**
 * Parts a script filled that came without the script's own style sheet, and stand in the copy as a heap
 * far taller than what the visitor saw. Such a heap does not come across: the report names it instead.
 */
export const heaps = (fills, orig, copy) => fills.filter(f => WIDTHS.some(w => {
  const o = orig[w].parts[f.k]?.box, c = copy[w].parts[f.k]?.box;
  return o && c && o[3] > 20 && c[3] > o[3] * 1.6 + 200;
}));

/** The small script of Kiln's own that does it in the copy (part of assets/kiln-open.js). */
export const MOVE_SHIM = `
/* Kiln: a header that changes once the page is scrolled, and the arrows and dots beside a row that is moved by hand. */
(function () {
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  var bars = [], narrow = window.matchMedia ? window.matchMedia('(max-width: 767.98px)') : { matches: false };
  all('[data-kiln-scrolled]').forEach(function (e) {
    try { JSON.parse(e.getAttribute('data-kiln-scrolled')).forEach(function (r) { bars.push({ e: e, r: r, on: false, was: null }); }); } catch (err) { /* not ours */ }
  });
  function put(e, name, v) { if (v === null || v === undefined) e.removeAttribute(name); else e.setAttribute(name, v); }
  function change(b, on) {
    var e = b.e, r = b.r, p;
    b.on = on;
    if (on) {
      b.was = { add: r.add.filter(function (c) { return !e.classList.contains(c); }), off: r.off.filter(function (c) { return e.classList.contains(c); }), style: {}, set: {} };
      for (p in r.style) { b.was.style[p] = [e.style.getPropertyValue(p), e.style.getPropertyPriority(p)]; if (r.style[p] === null) e.style.removeProperty(p); else e.style.setProperty(p, r.style[p]); }
      for (p in r.set) if (/^(data|aria)-/.test(p)) { b.was.set[p] = e.getAttribute(p); put(e, p, r.set[p]); }
      b.was.add.forEach(function (c) { e.classList.add(c); }); b.was.off.forEach(function (c) { e.classList.remove(c); });
    } else if (b.was) {
      b.was.add.forEach(function (c) { e.classList.remove(c); }); b.was.off.forEach(function (c) { e.classList.add(c); });
      for (p in b.was.style) { if (b.was.style[p][0]) e.style.setProperty(p, b.was.style[p][0], b.was.style[p][1]); else e.style.removeProperty(p); }
      for (p in b.was.set) put(e, p, b.was.set[p]);
      if (!e.getAttribute('style')) e.removeAttribute('style');
      if (!e.getAttribute('class')) e.removeAttribute('class');
    }
  }
  function look() {
    var y = window.pageYOffset, small = narrow.matches, wide = window.innerWidth;
    function fits(o) { if (!o) return true; if (o === 'narrow' || o === 'wide') return (o === 'narrow') === small; o = o.split('-'); return wide >= Number(o[0]) && (!o[1] || wide < Number(o[1]) + 1); }
    function want(b) { return y >= b.r.at && fits(b.r.only); }
    bars.forEach(function (b) { if (b.on && !want(b)) change(b, false); });
    bars.forEach(function (b) { if (!b.on && want(b)) change(b, true); });
  }
  if (bars.length) { window.addEventListener('scroll', look, { passive: true }); window.addEventListener('resize', look); look(); }

  function slides(row) { return Array.prototype.slice.call(row.children).filter(function (s) { return s.getBoundingClientRect().width > 0; }); }
  function place(row) {
    var list = slides(row), x = row.getBoundingClientRect().left, best = 0;
    list.forEach(function (s, i) { if (Math.abs(s.getBoundingClientRect().left - x) < Math.abs(list[best].getBoundingClientRect().left - x)) best = i; });
    return row.scrollLeft + row.clientWidth >= row.scrollWidth - 2 && row.scrollLeft > 0 ? Math.max(best, list.length - 1 - Math.round(row.clientWidth / Math.max(1, list[0].offsetWidth)) + 1) : best;
  }
  function rowOf(t) { return document.querySelector('[data-kiln-row="' + t.getAttribute('data-kiln-goes').split(' ')[0] + '"]'); }
  function mark(row, i) {       // the dot of the slide that shows takes the look of the one that had it
    var key = row.getAttribute('data-kiln-row'), dots = all('[data-kiln-goes^="' + key + ' "]').filter(function (d) { return !/ [+-]/.test(d.getAttribute('data-kiln-goes')); }), on = row.kilnOn || 0;
    if (!dots[i] || !dots[on] || i === on) return;
    var c = dots[on].getAttribute('class'); put(dots[on], 'class', dots[i].getAttribute('class')); put(dots[i], 'class', c);
    row.kilnOn = i;
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest && ev.target.closest('[data-kiln-goes]'), row = t && rowOf(t);
    if (!row) return;
    ev.preventDefault();
    var to = t.getAttribute('data-kiln-goes').split(' ')[1], list = slides(row), i = /^[+-]/.test(to) ? (place(row) + Number(to) + list.length) % list.length : Number(to);
    if (list[i]) row.scrollBy({ left: list[i].getBoundingClientRect().left - row.getBoundingClientRect().left, behavior: 'smooth' });
  });
  all('[data-kiln-row]').forEach(function (row) { row.addEventListener('scroll', function () { mark(row, place(row)); }, { passive: true }); });
})();
`;

// ─── the report ──────────────────────────────────────────────────────────────

/** What the bars at the top of the pages do in the copy and did not on the old site: one line for all the pages. pages: [{ href, bars }] with `bars` as barFaults answers. */
export function barLines(pages, named) {
  const say = (list) => { const n = [...new Set(list.map(p => named(p.href)))]; return n.length > 4 ? `${n.slice(0, 4).join(', ')} and ${n.length - 4} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0]; };
  const gone = pages.filter(p => p.bars.some(b => b.why === 'gone')), other = pages.filter(p => p.bars.some(b => b.why !== 'gone')), L = [];
  const where = (list, f) => (list.every(p => p.bars.filter(f).every(b => b.w === 'narrow')) ? ', on a phone' : list.every(p => p.bars.filter(f).every(b => b.w === 'wide')) ? ', on a computer' : '');
  if (gone.length) L.push(`The bar at the top of ${say(gone)} stays in sight on the old site while a visitor scrolls${where(gone, b => b.why === 'gone')}. In the copy it scrolls away with the page.`);
  if (other.length) L.push(`The bar at the top of ${say(other)} does not look the same in the copy once the page is scrolled${where(other, b => b.why !== 'gone')}. Look whether it can be read.`);
  return L;
}

/** What takes turns on the old site and does not in the copy, in sentences. where: "the home page"; heading: number → the heading above it. */
export function leftLines(left, { where, heading }) {
  return left.map(l => {
    const at = heading(l.k), said = String(l.words || '').replace(/\s+/g, ' ').trim();
    const n = `${at ? `Under "${at}" on` : 'On'} ${where}`;
    if (l.part) return `${n}, the old site shows more parts one after the other than could be looked at. The copy has the first ${l.n} of them.`;
    if (l.more && l.how === 'press') return `${n}, more shows on the old site when a button is pressed${said ? ` ("${said.slice(0, 50)}")` : ''}. That does not show in the copy.`;
    return `${n}, the old site shows ${l.n > 1 ? `${l.n} parts` : 'parts'} one after the other${l.how === 'press' ? ', when a button is pressed' : ', by itself'}. The copy shows only the first${said ? `; the next one begins "${said.slice(0, 50)}"` : ''}.`;
  });
}
