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
 *
 * React keeps these on the elements under names that start the same way since
 * version 17 (and nearly so in 16). Where none is found (another library that
 * draws the same way) every answer falls back to what the page shows.
 *
 * Pure of the editor, tested in node (test/react-page.test.js).
 */

/** Whether this site's pages are drawn by React from words files. */
export function drawnByReact(cfg) {
  return !!cfg && !cfg.sandbox && cfg.mode === 'source' && cfg.adapter === 'react';
}

const own = (node, ...starts) => {
  if (!node) return undefined;
  const key = Object.keys(node).find(k => starts.some(s => k.startsWith(s)));
  return key === undefined ? undefined : node[key];
};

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
  const props = own(el, '__reactProps$', '__reactEventHandlers$');
  if (!props || typeof props !== 'object') return null;
  const c = props.children;
  if (typeof c === 'string' || typeof c === 'number') return String(c);
  if (c === undefined || c === null || typeof c === 'boolean') return props.dangerouslySetInnerHTML ? undefined : '';
  return undefined;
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
        const marked = [...doc.querySelectorAll(`[${attr}]`)];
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
