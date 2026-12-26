/**
 * A page that React draws, and keeps drawing (mode 'source', adapter 'react').
 *
 * What the editor has to know of React, and nothing else of it:
 *
 *   - when it may touch the page. A page drawn on a server is taken over by
 *     React in the browser, which compares it with what it would have drawn;
 *     anything changed before that is a mismatch, and React draws the page
 *     again. Nothing of Kiln's goes on the page before `reactReady`.
 *   - which element is React's by now (`reactHas`): parts of a page can be
 *     taken over later than the rest.
 *   - what React believes an element shows (`drawnWords`). React writes an
 *     element's text only when its own words for it change. When one element
 *     is used for another text (the panel under a row of tabs), the words the
 *     editor put there can therefore stay under the wrong name; what React
 *     last asked for is the words to compare with, never the page's.
 *   - which of an element's own texts are its words, where tags or code stand
 *     beside them (`piecesIn`), and how each of them is given an element of
 *     its own to be typed in without React noticing (`wrapPieces`).
 *
 * React keeps these on the elements under names that start the same way since
 * version 17 (and nearly so in 16). Where none is found (another library that
 * draws the same way) every answer falls back to what the page shows.
 *
 * Pure of the editor, tested in node (test/react-page.test.js).
 */

import { ATTRS_ATTR } from '../adapters/app-address.js';

/** Whether this site's pages are drawn by React from words files. */
export function drawnByReact(cfg) {
  return !!cfg && !cfg.sandbox && cfg.mode === 'source' && cfg.adapter === 'react';
}

const own = (node, ...starts) => {
  if (!node) return undefined;
  const key = Object.keys(node).find(k => starts.some(s => k.startsWith(s)));
  return key === undefined ? undefined : node[key];
};

/** What React last asked this element to be: its props, or undefined when it is not React's. */
export function drawnProps(el) {
  const props = own(el, '__reactProps$', '__reactEventHandlers$');
  return props && typeof props === 'object' ? props : undefined;
}

/** True once React has this element for its own. */
export function reactHas(el) {
  return own(el, '__reactFiber$', '__reactInternalInstance$') !== undefined;
}

/**
 * The words React last asked this element to show: a string, or null when it
 * is not React's, or undefined when it shows more than one plain text (then
 * its inside is React's to keep, and the editor must not write there).
 */
export function drawnWords(el) {
  if (inBox.has(el)) return inBox.get(el).words;
  const props = own(el, '__reactProps$', '__reactEventHandlers$');
  if (!props || typeof props !== 'object') return null;
  const c = props.children;
  if (typeof c === 'string' || typeof c === 'number') return String(c);
  if (c === undefined || c === null || typeof c === 'boolean') return props.dangerouslySetInnerHTML ? undefined : '';
  return undefined;
}

// ── Words with tags or code beside them ──────────────────────────────────────

/** A text of the page with parts in it: `<h1 data-kiln-pieces="…Hero.json#/h1?at=0,2">Build <b>faster</b> sites</h1>`. */
export const PIECES_ATTR = 'data-kiln-pieces';
const PIECE = 'kiln-text';
const HTML = 'http://www.w3.org/1999/xhtml';
/** A part of the app that shows its words somewhere inside itself: the question of an FAQ with an arrow beside it, its answer in a box. */
export const INSIDE_ATTR = 'data-kiln-inside';

/** `…Hero.json#/h1?at=0,2` as { ref, at: [0, 2] }: where the words are, and which of the element's children they are. */
export function piecesRef(mark) {
  const m = /^([^#?]+#\/[^?]+)\?at=(\d+(?:,\d+)*)$/.exec(String(mark || ''));
  return m ? { ref: m[1], at: m[2].split(',').map(Number) } : null;
}

/**
 * The words that are the children `at` of an element, each with its own text
 * on the page: [{ node, words }], or null when React does not show them there.
 * Read from what React keeps: `children` as it was last asked for, and its own
 * list of what it drew for them (a text there has the kind 6, a list inside
 * the children, which a component hands on, the kind 7). Needs nothing from
 * outside itself: scripts/react-apps/build.mjs runs it in the pages of other apps.
 */
export function piecesIn(el, at) {
  const own = (start) => el[Object.keys(el).find(k => k.startsWith(start))];
  const props = own('__reactProps$'), drawn = own('__reactFiber$');
  if (!props || !drawn || !at.length) return null;
  const isText = (c) => (typeof c === 'string' && c !== '') || typeof c === 'number';
  const find = (children, path) => {
    const all = Array.isArray(children) ? children : [children];
    if (at.every(n => isText(all[n]))) return { path, all };
    if (path.length > 2 || !Array.isArray(children)) return null;
    for (let i = 0; i < all.length; i++) { const got = Array.isArray(all[i]) ? find(all[i], [...path, i]) : null; if (got) return got; }
    return null;
  };
  const got = find(props.children, []);
  if (!got) return null;
  const child = (of, index, kind) => { let c = of && of.child; while (c && c.index !== index) c = c.sibling; return c && c.tag === kind ? c : null; };
  for (const top of [drawn, drawn.alternate]) {
    const within = got.path.reduce((of, i) => child(of, i, 7), top);
    const nodes = at.map(n => (child(within, n, 6) || {}).stateNode);
    if (nodes.every(n => n && n.nodeType === 3)) return nodes.map((node, i) => ({ node, words: String(got.all[at[i]]) }));
  }
  return null;
}

const boxOf = new WeakMap();    // React's text -> the element around it
const inBox = new WeakMap();    // that element -> { node, words }
const guarded = new WeakSet();

/** Whether this is an element Kiln put around one of React's texts. */
export const isPiece = (el) => inBox.has(el);

/**
 * React goes on putting things in this element and taking them out, next to
 * texts that are no longer straight in it. What it asks for is done with the
 * element around the text instead; a text it moves or takes away comes out of it.
 */
function guard(el) {
  if (guarded.has(el)) return;
  guarded.add(el);
  const does = Object.getPrototypeOf(el);
  const around = (n) => { const box = n && boxOf.get(n); return box && box.parentNode === el ? box : null; };
  const out = (n) => { const box = around(n); if (box) { does.removeChild.call(el, box); boxOf.delete(n); } return !!box; };
  el.insertBefore = (n, ref) => { out(n); return does.insertBefore.call(el, n, around(ref) || ref); };
  el.appendChild = (n) => { out(n); return does.appendChild.call(el, n); };
  el.removeChild = (n) => (out(n) ? n : does.removeChild.call(el, n));
}

/**
 * Gives each of the element's own words an element of its own, `<kiln-text>`,
 * which takes typing like any other marked element. React's text itself stays
 * in it, so what React writes later is still seen. Returns those elements, or
 * null when the words are not found (then nothing is changed).
 */
export function wrapPieces(el, attr) {
  const mark = piecesRef(el.getAttribute(PIECES_ATTR));
  return mark ? boxed(el, attr, mark.at, (i) => `${mark.ref}/${i}`) : null;
}

function boxed(el, attr, at, refOf) {
  const found = el.namespaceURI === HTML ? piecesIn(el, at) : null;
  // Each text is where React put it, or in its own element here (typed in, it may have been taken out of that one).
  if (!found || !found.every(({ node }) => node.parentNode === el || boxOf.get(node)?.parentNode === el)) return null;
  guard(el);
  return found.map(({ node, words }, i) => {
    let box = boxOf.get(node);
    if (node.parentNode === el) {
      box = el.ownerDocument.createElement(PIECE);
      const does = Object.getOwnPropertyDescriptor(el.ownerDocument.defaultView.Node.prototype, 'textContent');
      const at = box;
      // Written like any element's words; it is always React's own text that says them.
      Object.defineProperty(at, 'textContent', { configurable: true, get: () => does.get.call(at), set: (v) => {
        if (node.data !== String(v)) node.data = String(v);
        if (at.childNodes.length !== 1 || at.firstChild !== node) at.replaceChildren(node);
      } });
      Object.getPrototypeOf(el).insertBefore.call(el, box, node);
      box.append(node);
      boxOf.set(node, box);
    }
    inBox.set(box, { node, words });
    const ref = refOf(i);
    if (box.getAttribute(attr) !== ref) box.setAttribute(attr, ref);
    return box;
  });
}

const shownIn = new WeakMap();    // a part with INSIDE_ATTR -> the element of the app that shows its words, and nothing else
const insideOf = new WeakMap();   // the element that was named in it -> that part

/**
 * The element that shows the words of a part marked with INSIDE_ATTR: the
 * app's own where they are all it holds, else one around them, as wrapPieces
 * makes it. In a list: empty while the part shows none (an answer that is
 * shut), null when there are more words in it than those.
 */
export function wrapInside(el, attr) {
  const ref = el.getAttribute(INSIDE_ATTR);
  const named = (at) => { insideOf.set(at, el); if (at.getAttribute(attr) !== ref) at.setAttribute(attr, ref); return [at]; };
  const known = shownIn.get(el);
  if (known && known.isConnected && el.contains(known) && typeof drawnWords(known) === 'string') return named(known);
  shownIn.delete(el);
  const holders = new Set();
  const look = (n) => { for (const c of n.childNodes) {
    if (c.nodeType === 3) { if (/\S/.test(c.data)) holders.add(n); }
    else if (c.nodeType === 1 && c.namespaceURI === HTML) { if (inBox.has(c)) holders.add(n); else look(c); }
  } };
  look(el);
  if (!holders.size) return [];
  if (holders.size > 1) return null;
  const [at] = holders;
  if (!reactHas(at)) return [];
  if (typeof drawnWords(at) === 'string') { shownIn.set(el, at); return named(at); }
  // The one text among the children, which may have been handed on in a list of their own.
  const props = own(at, '__reactProps$'), isText = (c) => (typeof c === 'string' && c !== '') || typeof c === 'number';
  const places = [];
  const seek = (all) => all.forEach((c, i) => { if (Array.isArray(c)) seek(c); else if (isText(c) && /\S/.test(c)) places.push(i); });   // not the space before an icon
  seek([].concat(props?.children ?? []));
  const box = places.length === 1 ? boxed(at, attr, places, () => ref) : null;
  return box && named(box[0]);
}

/** Whether `el` was named inside a part that has let go of those words: React may keep the elements and show others in them. */
export function insideGone(el, attr) {
  const part = insideOf.get(el);
  return !!part && (part.getAttribute(INSIDE_ATTR) !== el.getAttribute(attr) || !part.contains(el));
}

/** What was typed there, back in React's own text: a browser may have put another in its place. */
export function settlePiece(el) {
  if (el.childNodes.length !== 1 || el.firstChild !== inBox.get(el).node) el.textContent = el.textContent;
}

/** What was typed keeps the space it had towards the part beside it: "Build " before a bold word stays apart from it. */
export function keepEdges(words, was) {
  if (!words.trim()) return words;
  const before = /^\s*/.exec(was)[0], after = /\s*$/.exec(was)[0];
  return (before && !/^\s/.test(words) ? before : '') + words + (after && !/\s$/.test(words) ? after : '');
}

/** The nodes React draws into: true when all are drawn, false when one is not yet, null when there is none. */
export function rootsDone(doc) {
  const places = [doc, doc.documentElement, doc.body, ...(doc.body ? doc.body.children : [])].filter(Boolean);
  let seen = null;
  for (const at of places) {
    if (at._reactRootContainer) { seen = seen !== false; continue; }   // drawn in one go, before anything else runs
    const fiber = own(at, '__reactContainer$');
    if (!fiber) continue;
    const now = fiber.stateNode && fiber.stateNode.current;
    if (!now) return false;
    if (!now.child || (now.memoizedState && now.memoizedState.isDehydrated)) return false;
    seen = seen !== false;
  }
  return seen;
}

/** How long a page is waited for: that React starts at all, and that it is done. */
export const REACT_WAIT = 10000;

/**
 * Resolves once React is done with the page as it was sent: 'ready', or
 * 'late' when that could not be seen in time. A page React fails on still
 * gets its editor then, which says what can be changed.
 */
export async function reactReady({ doc, attr, now = Date.now, wait = (ms) => new Promise(r => setTimeout(r, ms)), limit = REACT_WAIT } = {}) {
  const until = now() + limit;
  for (;;) {
    if (rootsDone(doc)) {
      // The effects of the first drawing run now; and what each marked element holds is React's by then.
      await wait(60);
      if (rootsDone(doc)) {
        const marked = [...doc.querySelectorAll(`[${attr}],[${PIECES_ATTR}],[${INSIDE_ATTR}],[${ATTRS_ATTR}]`)];
        if (!marked.length || marked.some(reactHas)) return 'ready';
      }
    }
    if (now() >= until) return 'late';
    await wait(80);
  }
}

/** What a person presses: the link, the button or the tab that `el` is, or is in. */
export function pressable(el) {
  return (el && el.closest && el.closest('a[href], button, summary, [role="button"], [role="tab"], [role="menuitem"], [role="link"]')) || null;
}

const ICON = 64;    // no icon in a button is larger
/**
 * Whether a finger set down at x, y is on an icon beside the words that `el`
 * shows, in the same button: the arrow of a question. A phone's browser gives
 * such a press to the words when they are near, and says so in the click. A
 * picture is no icon, nor is anything that lies behind the words.
 */
export function onIconBeside(el, x, y) {
  const part = pressable(el.parentElement);   // the words have a role of their own while they can be edited
  if (!part) return false;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  const lines = [...range.getClientRects()];
  return [...part.querySelectorAll('svg, img')].some((i) => {
    const b = i.getBoundingClientRect();
    return !el.contains(i) && b.width <= ICON && b.height <= ICON && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
      && !lines.some(l => l.left < b.right - 1 && l.right > b.left + 1 && l.top < b.bottom - 1 && l.bottom > b.top + 1);
  });
}

/**
 * Press it the way a finger does. Some parts (tabs, menus) answer to the
 * press and not to the click that follows.
 */
export function press(el, win) {
  const at = { bubbles: true, cancelable: true, composed: true, button: 0, view: win };
  const P = win.PointerEvent || win.MouseEvent;
  el.dispatchEvent(new P('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new win.MouseEvent('mousedown', at));
  el.dispatchEvent(new P('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new win.MouseEvent('mouseup', at));
  el.click();
}

/** What the menu's items that write pages, menus and styles say on such a site: those are its code. */
export const NOT_IN_APPS = {
  newpost: 'New pages are made in the app itself, so Kiln can’t add one here.',
  menu: 'This site’s menu is part of the app. Click a word in it to change that word.',
  theme: 'The colors and fonts are part of the app, so Kiln can’t change them here.',
  findreplace: 'Find & replace can’t look through an app’s words yet. Click a text on the page to change it.',
};

/** Said about a text whose element React fills with more than one thing. */
export const PUT_TOGETHER = 'This text is put together from several parts, so it can’t be changed here. Ask the site’s owner.';
