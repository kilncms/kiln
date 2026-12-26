/**
 * The page on a phone, before it is published.
 *
 * People edit at a desk and their visitors read on a phone. A long word, a
 * wide table or a longer name can be fine on the one and make the whole page
 * slide sideways on the other, and nobody notices until a customer says so.
 * So while the publish sheet is open the page is laid out at a phone's width
 * in a frame nobody sees, once as it was and once with the edits in it. What
 * is wrong only the second time was caused by the edits, and is said beside
 * the edit that did it. What was wrong before is not said: it is not news,
 * and a sheet that always warns is a sheet nobody reads.
 *
 * The frame holds the page's own file with its scripts, frames and counters
 * taken out, and may run nothing (no allow-scripts), so no visit is counted
 * and nothing on the site is set off. allow-same-origin is only so that it
 * can be measured. Whatever does not work out (a page that cannot be read, a
 * style sheet that does not come) ends in silence: this is a help, no gate.
 *
 * The kinds of trouble worth telling an owner about follow OpenSpace's phone
 * check (packages/lint, MIT); the measuring here is Kiln's own.
 */

export const PHONE = { width: 390, height: 720 };
const ROOM = 3;            // a pixel or two is rounding, not trouble
const LOAD_MS = 6000;      // how long the page may take to draw itself
const MOST_BOXES = 4000;   // lines of text looked at on one page

const SAYS = {
  wide: 'On a phone, this is wider than the screen, so the whole page slides sideways.',
  cut: 'On a phone, part of this is cut off.',
  over: 'On a phone, this lies on top of other words.',
  tall: 'On a phone, this picture is taller than the screen.',
};

/**
 * What the edits caused in one part: the measurements before and after, and
 * the trouble that is new, or null. Pure. A measurement is
 * { slides, right, cut, over, tall }: how far the page reaches past the screen,
 * how far this part does, how much of its words is cut off, how much of them
 * lies on others (square pixels), and how tall its tallest picture is.
 */
export function newTrouble(before, after, phone = PHONE) {
  if (!before || !after) return null;
  if (after.slides > ROOM && after.right > ROOM && before.right <= ROOM) return 'wide';
  if (after.cut > ROOM && before.cut <= ROOM) return 'cut';
  if (after.over > 60 && before.over === 0) return 'over';
  if (after.tall > phone.height * 1.15 && before.tall <= phone.height * 1.15 && after.tall > before.tall * 1.2) return 'tall';
  return null;
}
export const saysTrouble = (kind) => SAYS[kind];

/**
 * A page as it stands in the browser, as a file: without what `chrome` names,
 * with the rules a script put into its style sheets, and free to be scrolled.
 */
export function drawnPage(doc, chrome) {
  // Copied into a document that nobody sees: in the page itself a film in the copy would play, aloud, and an element with a script of its own would run it.
  const still = doc.implementation.createHTMLDocument('');
  const page = still.importNode(doc.documentElement, true);
  const rules = (sheet) => { try { return [...sheet.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } };
  const copies = page.querySelectorAll('style');
  doc.querySelectorAll('style').forEach((s, i) => { if (!s.textContent.trim() && s.sheet && copies[i]) copies[i].textContent = rules(s.sheet); });
  for (const sheet of doc.adoptedStyleSheets || []) { const s = still.createElement('style'); s.textContent = rules(sheet); page.querySelector('head').append(s); }
  page.querySelectorAll(chrome).forEach(n => n.remove());
  const body = page.querySelector('body');
  body.style.removeProperty('overflow');
  body.removeAttribute('data-scroll-locked');
  return `<!doctype html>${page.outerHTML}`;
}

/** The page's file as a page that stands still: no scripts, frames, counters or things that start by themselves. */
function stillPage(html, address) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const n of doc.querySelectorAll('script, noscript, iframe, object, embed, template, link[rel~="preload"], link[rel~="modulepreload"], link[rel~="prefetch"], link[rel~="preconnect"], link[rel~="manifest"], meta[http-equiv="refresh" i], meta[http-equiv="content-security-policy" i]')) n.remove();
  for (const n of doc.querySelectorAll('video, audio')) { n.removeAttribute('autoplay'); n.setAttribute('preload', 'none'); }
  for (const n of doc.querySelectorAll('[autofocus]')) n.removeAttribute('autofocus');
  if (!doc.querySelector('base[href]')) { const b = doc.createElement('base'); b.setAttribute('href', address); doc.head.prepend(b); }
  const own = doc.createElement('style');
  own.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}a,button,input,select,textarea,summary,label{pointer-events:none!important}';
  doc.head.append(own);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

const wait = (ms) => new Promise(done => setTimeout(done, ms));

/** A frame with the still page in it, laid out, or null when it did not come. */
async function frameOf(html, into, hidden) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('title', 'The page on a phone');
  frame.tabIndex = -1;
  if (hidden) {
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = `position:fixed!important;left:-9999px;top:0;width:${PHONE.width}px;height:${PHONE.height}px;border:0;visibility:hidden;pointer-events:none`;
  }
  const loaded = new Promise(done => frame.addEventListener('load', () => done(true), { once: true }));
  frame.srcdoc = html;
  into.append(frame);
  await Promise.race([loaded, wait(LOAD_MS)]);
  const doc = frame.contentDocument;
  const drawn = doc?.body && [...doc.querySelectorAll('link[rel~="stylesheet"]')].every(l => l.sheet || l.disabled || (l.media && !frame.contentWindow.matchMedia(l.media).matches));
  if (!drawn) { frame.remove(); return null; }
  await Promise.race([doc.fonts?.ready, wait(1500)]);
  return frame;
}

const find = (doc, sel) => { try { return [...doc.querySelectorAll(sel)]; } catch { return []; } };
/** Put one side of a part ('before' or 'after') into the frame: its words, and its pictures and links. */
function put(doc, part, side) {
  const v = part[side];
  for (const [i, n] of find(doc, part.sel).entries()) {
    if (v.html !== undefined && v.html !== null) n.innerHTML = v.html;
    else if (v.text !== undefined) n.textContent = Array.isArray(v.text) ? (v.text[i] ?? v.text[0] ?? '') : v.text;
    for (const [a, value] of Object.entries(v.attrs || {})) { if (value === undefined || value === null) n.removeAttribute(a); else n.setAttribute(a, value); }
    for (const img of [...(n.matches('img') ? [n] : []), ...n.querySelectorAll('img')]) img.loading = 'eager';
  }
}
async function pictures(doc, parts) {
  const imgs = parts.flatMap(p => find(doc, p.sel)).flatMap(n => (n.matches('img') ? [n] : [...n.querySelectorAll('img')])).filter(i => !i.complete);
  await Promise.race([Promise.all(imgs.map(i => new Promise(done => { i.addEventListener('load', done, { once: true }); i.addEventListener('error', done, { once: true }); }))), wait(3000)]);
}

/** Measure the parts in the frame: Map id → { slides, right, cut, over, tall }. */
function measure(frame, parts) {
  const doc = frame.contentDocument, win = frame.contentWindow, W = PHONE.width;
  const styles = new Map();
  const css = (n) => { let s = styles.get(n); if (!s) { const c = win.getComputedStyle(n); s = { x: c.overflowX, y: c.overflowY, seen: c.visibility !== 'hidden' && Number(c.opacity) > 0.05, pos: c.position }; styles.set(n, s); } return s; };
  const clips = (o) => o === 'hidden' || o === 'clip', scrolls = (o) => o === 'auto' || o === 'scroll';
  const seen = (n) => { for (let e = n; e && e !== doc.documentElement; e = e.parentElement) if (!css(e).seen) return false; return true; };
  /** The lines of text in an element that can be seen. */
  const lines = (root, most = 1500) => {
    const out = [], walk = doc.createTreeWalker(root, 4), range = doc.createRange();
    for (let t = walk.nextNode(); t && out.length < most; t = walk.nextNode()) {
      const p = t.parentElement;
      if (!t.data.trim() || !p || /^(style|title|option)$/i.test(p.tagName) || !seen(p)) continue;
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) out.push({ in: p, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    return out;
  };
  const rootClips = clips(css(doc.documentElement).x) || clips(css(doc.body).x);
  /** How much of a box is cut off by what it stands in. What can be scrolled to is not cut off. */
  const cutOff = (b, from) => {
    let most = 0;
    for (let e = from; e && e !== doc.body; e = e.parentElement) {
      const c = css(e);
      if (scrolls(c.x) || scrolls(c.y)) return most;
      if (!clips(c.x) && !clips(c.y)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return 0;   // closed on purpose (words for a screen reader, a folded part)
      if (clips(c.x)) most = Math.max(most, b.right - r.right, r.left - b.left);
      if (clips(c.y)) most = Math.max(most, b.bottom - r.bottom, r.top - b.top);
    }
    return rootClips ? Math.max(most, b.right - W, -b.left) : most;
  };
  const sideways = (n) => { for (let e = n.parentElement; e && e !== doc.body; e = e.parentElement) if (scrolls(css(e).x) || clips(css(e).x)) return true; return false; };
  const slides = rootClips ? 0 : Math.max(doc.documentElement.scrollWidth, doc.body.scrollWidth) - W;
  let all = null;
  const out = new Map();
  for (const part of parts) {
    const els = find(doc, part.sel);
    if (!els.length) continue;
    const m = { slides, right: 0, cut: 0, over: 0, tall: 0 };
    for (const el of els) {
      const own = lines(el);
      for (const b of own) {
        if (!sideways(b.in) && !(scrolls(css(b.in).x))) m.right = Math.max(m.right, b.right - W);
        m.cut = Math.max(m.cut, cutOff(b, b.in));
      }
      for (const n of [el, ...el.querySelectorAll('img, table, pre, video, button, input, select')]) {
        if (!n.matches('img, table, pre, video, button, input, select') || !seen(n)) continue;
        const r = n.getBoundingClientRect();
        if (r.width < 1) continue;
        if (!sideways(n)) m.right = Math.max(m.right, r.right - W);
        if (n.tagName === 'IMG') m.tall = Math.max(m.tall, r.height);
      }
      all ||= lines(doc.body, MOST_BOXES);
      for (const a of own) for (const b of all) {
        if (el.contains(b.in)) continue;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        // Lines set tight touch by a few pixels; words that lie on others share a good part of their height.
        if (w > 6 && h > Math.min(a.bottom - a.top, b.bottom - b.top) * 0.4) m.over += w * h;
      }
    }
    out.set(part.id, m);
  }
  return out;
}

/**
 * deps: {
 *   address()   the page's own address: its file is read there, once per page
 *   drawn()     optional, for an app that draws its page itself: the page as it is now, as a
 *               file (drawnPage). Its own file has no words in it, or none but the published ones
 *   parts()     → [{ id, sel, before: { html | text, attrs }, after: {…} }], the edits
 *               as they are now; `sel` finds the part in the page's file
 *   file(html)  optional: the page's file with the sections in it that were added, and
 *               without those that were taken out
 *   pictures()  optional: a Map of address → where this browser has a picture that is not uploaded yet
 * }
 * Returns { check(ids, tell), view(box, id) }.
 */
export function phoneLook(deps) {
  let file = null;
  const page = async () => {
    if (deps.drawn) return deps.drawn();
    file ||= (async () => {
      const res = await fetch(deps.address(), { credentials: 'same-origin' });
      if (!res.ok || !/html/i.test(res.headers.get('content-type') || 'html')) return null;
      return res.text();
    })().catch(() => null).then(html => { if (!html) file = null; return html; });
    return file;
  };
  return {
    /** Look at the edits on a phone: tell(id, kind) for each part they made worse. `ids`: only of these. */
    async check(ids, tell) {
      const wanted = deps.parts().filter(p => ids.includes(p.id));
      if (!wanted.length) return;
      const html = await page(), frame = html && await frameOf(stillPage(html, deps.address()), document.body, true);
      if (!frame) return;
      try {
        const doc = frame.contentDocument, parts = deps.parts();
        for (const p of parts) put(doc, p, 'before');
        await pictures(doc, parts);
        const before = measure(frame, wanted);
        for (const p of parts) put(doc, p, 'after');
        await pictures(doc, parts);
        const after = measure(frame, wanted);
        for (const p of wanted) { const kind = newTrouble(before.get(p.id), after.get(p.id)); if (kind) tell(p.id, kind); }
      } catch (err) { console.warn('[kiln] the page could not be looked at as on a phone', err); }
      finally { frame.remove(); }
    },
    /** Show the page with the edits in a phone drawn into `box`, scrolled to the part `id`. True when there is something to see. */
    async view(box, id = null) {
      const html = await page(), frame = html && box.isConnected && await frameOf(stillPage(deps.file ? deps.file(html) : html, deps.address()), box, false);
      if (!frame) return false;
      const doc = frame.contentDocument, parts = deps.parts(), here = deps.pictures?.() || new Map();
      for (const img of doc.querySelectorAll('img')) if (here.has(img.getAttribute('src'))) { img.removeAttribute('srcset'); img.src = here.get(img.getAttribute('src')); }
      for (const p of parts) put(doc, p, 'after');
      await pictures(doc, parts);
      const at = parts.find(p => p.id === id) || parts.find(p => find(doc, p.sel).length);
      const el = at && find(doc, at.sel)[0];
      if (el) { const r = el.getBoundingClientRect(); frame.contentWindow.scrollTo(0, Math.max(0, r.top - Math.max(40, (frame.clientHeight - r.height) / 2))); }
      return true;
    },
  };
}
