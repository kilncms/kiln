/**
 * A dialog of the app itself, open over the page (Radix, shadcn and their
 * like), and Kiln beside it.
 *
 * Such a dialog is drawn at the end of <body> and means to be alone: it makes
 * everything beside it inert and hidden from a screen reader, takes the
 * pointer from <body>, brings the keyboard back when it leaves, and closes on
 * Esc or on a press outside it. To the dialog Kiln's toolbar and panels are
 * "outside", and they are drawn into the same <body>. While one is open:
 *
 *   - Kiln's own parts are given back the pointer and the keyboard;
 *   - what is pressed, focused or scrolled in them stays there: the event ends
 *     at the part's own box, before the document hears of it;
 *   - Esc closes what Kiln has open first, and the app's dialog after that.
 *
 * With no such dialog open nothing here does anything. Two kinds it cannot
 * help with: a <dialog> opened with showModal(), which a browser keeps above
 * everything, and a dialog that listens before the page does (Headless UI),
 * which closes when Kiln's toolbar is pressed; what was typed is kept then.
 */

const DIALOGS = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-radix-popper-content-wrapper]';
const ENDS_AT_KILN = ['pointerdown', 'mousedown', 'touchstart', 'touchmove', 'wheel', 'focusin'];

/** Whether a dialog that is not Kiln's is on the screen. `chrome`: the selector of Kiln's own parts. */
export function appDialogOpen(doc, chrome) {
  return [...doc.querySelectorAll(DIALOGS)].some(el => !el.closest(chrome) && el.getClientRects().length > 0);
}

/** `escape()` closes what Kiln has open and says whether there was anything. */
export function besideAppDialogs({ win, doc, chrome, escape }) {
  const open = () => appDialogOpen(doc, chrome);
  const partOf = (n) => {
    let at = n && n.nodeType === 1 ? n.closest(chrome) : null;
    for (let up; at && (up = at.parentElement?.closest(chrome));) at = up;
    return at;
  };
  const armed = new WeakSet();
  const stay = (e) => { if (open()) e.stopPropagation(); };
  // On the way down to a part of Kiln's: from now on its box ends these on their way up. What the part itself does with them is untouched.
  const arm = (e) => {
    const box = partOf(e.target);
    if (!box || armed.has(box)) return;
    armed.add(box);
    for (const type of ENDS_AT_KILN) box.addEventListener(type, stay, { passive: true });
  };
  for (const type of ENDS_AT_KILN) win.addEventListener(type, arm, { capture: true, passive: true });
  // The keyboard goes from the dialog to a part of Kiln's: the dialog is not told, or it would take it back.
  win.addEventListener('focusout', (e) => { if (partOf(e.relatedTarget) && !partOf(e.target) && open()) e.stopImmediatePropagation(); }, true);
  win.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing || !open() || !escape()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  const free = () => {
    if (!open()) return;
    for (const el of doc.body.children) {
      if (!el.matches(chrome)) continue;
      if (el.hasAttribute('inert')) el.removeAttribute('inert');
      if (el.getAttribute('aria-hidden') === 'true') el.removeAttribute('aria-hidden');
    }
  };
  new win.MutationObserver(free).observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['inert', 'aria-hidden'] });
  // <body> may have lost the pointer: Kiln's parts have their own. (:where, so that a layer of Kiln's that lets it through still does.)
  const css = doc.createElement('style');
  css.textContent = `:where(${chrome}){pointer-events:auto}`;
  doc.head.append(css);
}

// ─── The pointer, while an app's words are changed ───────────────────────────

const MOVES = ['pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave'];
const PRESSES = ['pointerdown', 'mousedown', 'touchstart'];
/** A button that opens a menu or a list. A dialog's button waits for the click, which the editor takes anyway. */
const OPENS_A_MENU = '[aria-haspopup]:not([aria-haspopup="false"]):not([aria-haspopup="dialog"])';

/**
 * What the app is not told of the pointer:
 *
 *   - while a text of it is typed in, that the pointer moves. A menu (Radix)
 *     gives the keyboard to whatever the pointer is over and takes it back when
 *     it leaves, and a menu that opens under the pointer closes: the typing
 *     would end in the middle of a word;
 *   - that a button's words were pressed, when that opens a menu. Such a button
 *     answers to the press, before the click the editor waits for, and the
 *     menu then lies over the words.
 *
 * `typing()`: the element typed in, or null. `takes(event)`: whether a click
 * there is the editor's (and not "Press the button", or one that goes through).
 */
export function quietPointer({ win, chrome, typing, takes }) {
  const at = (e) => (e.target?.nodeType === 1 ? e.target : null);
  for (const type of MOVES) win.addEventListener(type, (e) => { if (typing() && !at(e)?.closest(chrome)) e.stopImmediatePropagation(); }, true);
  for (const type of PRESSES) win.addEventListener(type, (e) => { if (at(e)?.closest(OPENS_A_MENU) && takes(e)) e.stopImmediatePropagation(); }, { capture: true, passive: true });
}
