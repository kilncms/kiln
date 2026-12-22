/**
 * How a line looks on the page, asked of the browser, where the page's file
 * alone cannot say it:
 *
 *   notForText   whether the site's stylesheets draw a paragraph of a class in
 *                capitals, or hide it until a script of the page brings it in
 *                (a new page's text never takes such a style)
 *   showAsKept   a list, a heading or a paragraph the browser made inside a
 *                paragraph (list-button.js says why it stays there while the
 *                part is open) takes on that paragraph's look: letters all in
 *                capitals, spaced out, small. It is kept and published outside
 *                it, so while the part is open it is drawn as it looks there.
 */
import { isBlockTag } from './one-paragraph.js';

/** Is a paragraph with these classes and this style in capitals on this page, or not to be seen? */
export function notForText(classes, style = '', doc = document) {
  const p = doc.createElement('p');
  if (classes.length) p.className = classes.join(' ');
  p.style.cssText = style;
  p.style.setProperty('position', 'absolute', 'important');
  (doc.querySelector('main') || doc.body).appendChild(p);
  const cs = doc.defaultView.getComputedStyle(p);
  const yes = cs.textTransform === 'uppercase' || /small-caps/.test(cs.fontVariantCaps || '') || Number(cs.opacity) < 0.05 || cs.visibility === 'hidden' || cs.display === 'none';
  p.remove();
  return yes;
}

// What a paragraph hands down to what is in it, and what a block's own size of letters decides.
const LOOK = ['color', 'font-family', 'font-size', 'font-style', 'font-weight', 'font-variant-caps', 'font-stretch', 'letter-spacing', 'word-spacing', 'line-height', 'text-align', 'text-indent', 'text-transform', 'text-shadow', 'margin-top', 'margin-bottom'];
const HOLDS = /^(?:P|H[1-6])$/;

/** The blocks that stand inside a paragraph or a heading of the part, the outermost of each: [{ line, block }]. */
export function blocksInLines(el) {
  const out = [];
  (function look(n) {
    for (const c of Array.from(n.children || [])) {
      if (n !== el && HOLDS.test(n.tagName) && isBlockTag(c.tagName)) out.push({ line: n, block: c });
      else look(c);
    }
  })(el);
  return out;
}

/** The look of `block` where it will be: behind its paragraph, in the same part. Read off a copy with no words in it, which is gone again at once. */
function lookBehind(el, { line, block }) {
  const twins = [];
  for (let n = line.parentElement; n; n = n.parentElement) { twins.unshift(n.cloneNode(false)); if (n === el) break; }
  twins.reduce((a, b) => (a.appendChild(b), b));
  const top = twins[0], at = twins[twins.length - 1], twin = block.cloneNode(false);
  top.style.setProperty('position', 'absolute', 'important');
  top.style.setProperty('visibility', 'hidden', 'important');
  at.append(line.cloneNode(false), twin);
  el.after(top);
  const cs = el.ownerDocument.defaultView.getComputedStyle(twin);
  const look = LOOK.map(name => `${name}:${cs.getPropertyValue(name)}!important`).join(';');
  top.remove();
  return look;
}

let drawn = { key: '', sheet: null };
/** Called after every change to the open part `el` (it has the class kiln-editing while it is open). */
export function showAsKept(el) {
  const doc = el.ownerDocument, esc = doc.defaultView.CSS.escape, sorts = new Map();
  for (const b of blocksInLines(el)) {
    const classes = [...b.block.classList];
    sorts.set(`.kiln-editing ${b.line.tagName.toLowerCase()}${[...b.line.classList].map(c => `.${esc(c)}`).join('')}>${b.block.tagName.toLowerCase()}${classes.length ? classes.map(c => `.${esc(c)}`).join('') : ':not([class])'}`, b);
  }
  const key = sorts.size ? `${doc.defaultView.innerWidth} ${[...sorts.keys()].join()}` : '';
  if (key === drawn.key && (!key || drawn.of === el)) return;   // typing on: nothing new to look at
  const css = [...sorts].map(([sel, b]) => `${sel}{${lookBehind(el, b)}}`).join('\n');
  if (!drawn.sheet?.isConnected) {
    drawn.sheet = doc.createElement('style');
    drawn.sheet.setAttribute('data-kiln', '');
    doc.head.appendChild(drawn.sheet);
  }
  drawn.sheet.textContent = css;
  drawn = { ...drawn, key, of: el };
}
