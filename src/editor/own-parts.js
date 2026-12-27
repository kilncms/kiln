/**
 * What a rich part of the site holds and the editor would not write itself.
 *
 * A rich part is cleaned before it is kept (sanitize.js SANITIZE): it may hold
 * headings, paragraphs, lists, links and pictures. A part marked by hand can
 * hold more: a table, a film, a drawing, a box with a class, a heading with
 * the name a link leads to. Cleaning took those out when one word of the part
 * was changed, and nothing said so.
 *
 * So before a part is cleaned, each such element that is the FILE's own (the
 * very same opening tag stands in the part's file) gives its place to a plain
 * stand-in, and gets it back afterwards. An element that is as the file has it
 * comes back whole and untouched; in one that was typed in, the words are
 * cleaned as everywhere else and its tag is the file's. Nothing that is not in
 * the file comes back this way, so what is pasted or kept in a browser is
 * cleaned as strictly as ever.
 *
 * Only the DOM; tested in node (test/own-parts.test.js).
 */
import { SANITIZE } from './sanitize.js';
import { isBlockTag } from './one-paragraph.js';

const MARK = 'data-kiln-source';   // the one attribute of ours the cleaning lets through
const KEEPS = new Set(SANITIZE.ALLOWED_TAGS), NAMES = new Set(SANITIZE.ALLOWED_ATTR);
// Nobody types in these on the page: they come back as the file has them, or not at all.
const SEALED = /^(?:script|style|iframe|object|embed|video|audio|canvas|svg|math|noscript|template|select|textarea)$/;
const FIGURE = /^(?:table|caption|colgroup|col|thead|tbody|tfoot|tr|td|th|hr|form|fieldset|details|summary|dl|dt|dd|address|center)$/;

const opening = (el) => el.cloneNode(false).outerHTML;
/** Would the cleaning take this element out, or something of its tag? */
export const cleaningTakes = (el) => !KEEPS.has(el.localName) || Array.from(el.attributes).some(a => !NAMES.has(a.name) && !/^(?:data|aria)-/.test(a.name));
/** The boxes tidyTyped (list-button.js) makes paragraphs of. */
export const isBox = (el) => el.localName === 'div';

/**
 * Puts a stand-in in `root` (a copy of the part) for each element `cares` names
 * that is also in `file`, the part's inside as the file has it. Answers a
 * function that puts them back in a root made from this one, or null when
 * there is none. With `exact`, a drawing, a film or a script counts only when it
 * is the file's to the letter: that is what a look at kept words asks
 * (safeToRestore), where the words themselves go on the page.
 */
export function standIn(root, file, cares = cleaningTakes, mark = `own${Math.random().toString(36).slice(2)}-`, exact = false) {
  if (typeof file !== 'string' || !/<[a-z]/i.test(file)) return null;
  const doc = root.ownerDocument.implementation.createHTMLDocument('');   // runs and loads nothing
  const own = doc.createElement(root.localName), of = new Map(), ids = new Set();
  own.innerHTML = file;
  for (const el of Array.from(own.querySelectorAll('*'))) {
    if (el.id) ids.add(`${el.localName}#${el.id}`);
    if (cares(el)) of.set(opening(el), [...(of.get(opening(el)) || []), el]);
  }
  if (!of.size) return null;
  const held = [];
  const place = (el, tag, what) => {
    const stand = root.ownerDocument.createElement(tag);
    stand.setAttribute(MARK, mark + held.length);
    held.push(what);
    el.parentNode.replaceChild(stand, el);
    return stand;
  };
  (function walk(at) {
    for (const el of Array.from(at.children)) {
      const list = cares(el) ? of.get(opening(el)) : null;
      if (exact && SEALED.test(el.localName) && !(list || []).some(o => o.outerHTML === el.outerHTML)) continue;   // left whole for the check, also what it shares with the file's
      if (!list || !list.length) {
        // The tag is another now (a look was chosen), and the name links lead to is still the file's.
        if (!of.has(opening(el)) && KEEPS.has(el.localName) && el.id && ids.has(`${el.localName}#${el.id}`)) { el.setAttribute(MARK, mark + held.length); held.push({ id: el.id }); }
        walk(el);
        continue;
      }
      const same = list.findIndex(o => o.outerHTML === el.outerHTML), mine = list.splice(Math.max(same, 0), 1)[0];
      const whole = same >= 0 || SEALED.test(el.localName), inside = Array.from(el.childNodes);
      const stand = place(el, KEEPS.has(el.localName) ? el.localName : FIGURE.test(el.localName) || isBlockTag(el.localName.toUpperCase()) ? 'figure' : 'span', { mine, whole });
      if (whole) {   // and what is inside it is spoken for
        for (const o of Array.from(mine.querySelectorAll('*'))) { const l = of.get(opening(o)), i = l ? l.indexOf(o) : -1; if (i >= 0) l.splice(i, 1); }
        continue;
      }
      for (const c of inside) stand.appendChild(c);
      walk(stand);
    }
  })(root);
  if (!held.length) return null;
  return (cleaned) => {
    for (const stand of Array.from(cleaned.querySelectorAll(`[${MARK}]`))) {
      const name = stand.getAttribute(MARK), what = name.startsWith(mark) ? held[Number(name.slice(mark.length))] : null;
      if (!what) continue;
      if (what.id) { stand.removeAttribute(MARK); stand.setAttribute('id', what.id); continue; }
      const back = stand.ownerDocument.importNode(what.mine, what.whole);
      if (!what.whole) for (const c of Array.from(stand.childNodes)) back.appendChild(c);
      stand.parentNode.replaceChild(back, stand);
    }
    return cleaned;
  };
}
