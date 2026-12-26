/**
 * The looks a browser writes on words while somebody types on their own page, and which of them are kept.
 *
 * A browser that moves words, or is given some to paste, writes on them how they looked before (`<span style>`, in
 * Safari also on the paragraph or the bold word itself). That is nobody's wish and goes. But it uses the same means
 * when a colored word is made bold, or typed anew after it was deleted, and then the color is the page's own. So it
 * matters what a look says, who said it before, and what the person did when it came:
 *
 *   - said by a word or a link of the part as it was opened, or as the file has it: the page's own, on any words;
 *   - said by a paragraph or a heading: its own, and on words only when they were typed or pressed, not moved there
 *     from it (Backspace that joins two paragraphs, a cut, a paste);
 *   - "normal" or "none" on words after B, I or U was pressed: the person's;
 *   - a color that stood on a background of its own goes with that background: white words without their dark patch,
 *     or see-through ones without their gradient, could not be read.
 *
 * `watch` says what the person did: `noteInput` is told of every input, and `copyOf` makes the copy that is cleaned
 * with a mark on every element that was typed or pressed. `withoutLooks` reads the marks and takes them off. The page
 * itself is never touched while it is being typed in: the browser's own Undo goes by the elements it made.
 */
import { isBlockTag } from './one-paragraph.js';

const MARK = 'data-kiln-meant';
const isEl = (n) => n && n.nodeType === 1;
const tagOf = (n) => String(n.tagName || '').toUpperCase();
const kids = (n) => Array.from(n.childNodes || []);
const plain = (t) => String(t).replace(/\s+/g, '').toLowerCase();
const decoded = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The browser commands that write a look of the person's own, and what they write. */
const PRESSED = { formatBold: 'font-weight', formatItalic: 'font-style', formatUnderline: 'text-decoration', formatStrikeThrough: 'text-decoration', bold: 'font-weight', italic: 'font-style', underline: 'text-decoration' };
/** The look an input event, or a button of the toolbar, says the person gave the words: 'font-weight' … or null. */
export const pressedLook = (what) => PRESSED[what] || null;

const signature = (n) => ['style', 'color', 'face'].map(a => n.getAttribute(a) || '').join('|');
/** Of a part as it is opened: what stands in it now is nobody's doing since. */
export function newWatch(el = null) {
  const watch = { pressed: new Set(), moves: false, carries: false, seen: new WeakMap(), meant: new WeakSet() };
  if (el) for (const n of el.querySelectorAll('[style], font')) watch.seen.set(n, signature(n));
  return watch;
}
const lineOf = (n) => { let at = isEl(n) ? n : n?.parentNode; while (at && !isBlockTag(tagOf(at))) at = at.parentNode; return at; };

/** Before the browser does it (`beforeinput`): will words be moved? They are when what is typed takes the place of something in two lines. */
export function noteBefore(watch, inputType, range = null) {
  const look = pressedLook(inputType);
  if (look) watch.pressed.add(look);
  if (inputType === 'deleteByDrag' && range) {   // words dragged to another place take along what was pressed for on them
    const at = range.commonAncestorContainer, box = isEl(at) ? at : at.parentNode;
    watch.carries = [box, ...box.querySelectorAll('[style]')].some(n => watch.meant.has(n) && range.intersectsNode(n));
  }
  watch.moves = !!range && !range.collapsed && lineOf(range.startContainer) !== lineOf(range.endContainer);
}
/** After it (`input`): every look that is new or another one since is the person's doing, or words were moved. */
export function noteInput(watch, el, inputType = '') {
  const look = pressedLook(inputType);
  if (look) watch.pressed.add(look);
  const dropped = inputType === 'insertFromDrop' && watch.carries;
  const moved = !dropped && (watch.moves || /^(?:delete(?!.*Composition)|insertFrom(?!Composition))/.test(inputType || ''));   // Safari ends a word of an input method with deleteByComposition and insertFromComposition
  watch.moves = false;
  for (const n of el.querySelectorAll('[style], font')) {
    const says = signature(n);
    if (watch.seen.get(n) === says) continue;
    watch.seen.set(n, says);
    if (/^history/.test(inputType || '')) continue;
    if (moved) watch.meant.delete(n); else watch.meant.add(n);
  }
}
/** A copy of the part, with a mark on every element whose look was typed or pressed. */
export function copyOf(el, watch) {
  const copy = el.cloneNode(true);
  const live = el.querySelectorAll('[style], font'), same = copy.querySelectorAll('[style], font');
  live.forEach((n, i) => { if (watch.meant.has(n) && !n.closest('[contenteditable="false"]')) same[i].setAttribute(MARK, ''); });
  return copy;
}

// What holds words, and what a browser writes on it when it moves the words, so that they go on looking as they did.
const WORDS = /^(?:P|LI|UL|OL|H[1-6]|BLOCKQUOTE|SPAN|B|STRONG|I|EM|U|S|A|SMALL|SUB|SUP|CODE|MARK)$/;
const LOOK_OF_WORDS = /^(?:color|caret-color|background-color|font(?:-[a-z-]+)?|letter-spacing|word-spacing|line-height|white-space(?:-collapse)?|text-(?:transform|indent|size-adjust|wrap(?:-mode)?|decoration(?:-[a-z]+)*)|orphans|widows|-webkit-[a-z-]+)$/i;

const TAG = /<([a-z][a-z0-9-]*)((?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']*))?)*)\s*\/?>/gi;
const STYLE = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

/** What a style says, a declaration each, written the one way this browser writes it: `#b45309` and `rgb(180, 83, 9)` are one color, `font` is its parts. */
function saysOf(doc, style) {
  const css = doc.createElement('i').style;
  if (css && typeof css.getPropertyValue === 'function') {
    css.cssText = style;
    return Array.from(css, name => ({ name, value: css.getPropertyValue(name) }));
  }
  return style.split(';').map(d => d.trim()).filter(Boolean).map(d => ({ name: d.slice(0, d.indexOf(':')).trim().toLowerCase(), value: d.slice(d.indexOf(':') + 1).trim() }));
}
/** Takes the declarations `goes` picks out of an element's style. An untouched style stays as it was written. */
function dropSays(n, says, goes) {
  const stays = says.filter(d => !goes(d));
  if (stays.length === says.length) return;
  if (!stays.length) n.removeAttribute('style');
  else if (n.style && typeof n.style.removeProperty === 'function') for (const d of says) { if (!stays.includes(d)) n.style.removeProperty(d.name); }
  else n.setAttribute('style', `${stays.map(d => `${d.name}: ${d.value}`).join('; ')};`);
}

const isInk = (d) => d.name === 'color' || d.name === '-webkit-text-fill-color';
const isGround = (d) => /^background(?:-color|-image)?$/.test(d.name) && !/^(?:none|transparent|initial|inherit|unset|rgba\(.*,\s*0(?:\.0+)?\))$/i.test(d.value);

/**
 * Takes off `root`, a copy of a part (copyOf), the looks its browser wrote on words. `was`: the part's inside as it was
 * opened and as the file has it; `pressed`: the looks pressed for since. What was there already is not touched, and
 * neither is a picture behind words or a link drawn as a button by its own style.
 */
export function withoutLooks(root, was, pressed = new Set()) {
  const doc = root.ownerDocument, tags = new Set(), styles = new Set(), onWords = new Set(), onLines = new Set(), alone = new Set();
  for (const [tag, name, attrs] of was.matchAll(TAG)) {
    tags.add(tag);
    const m = STYLE.exec(attrs), style = m && decoded(m[1] ?? m[2]);
    const says = style ? saysOf(doc, style) : [];
    const line = isBlockTag(name.toUpperCase());
    if (style) styles.add(`${line}|${style}`);
    if (/^font$/i.test(name)) for (const [, a, v] of attrs.matchAll(/\s(color|face)\s*=\s*"([^"]*)"/gi)) says.push(...saysOf(doc, `${/color/i.test(a) ? 'color' : 'font-family'}: ${decoded(v)}`));
    const ground = says.some(isGround);
    for (const d of says) { const t = plain(`${d.name}:${d.value}`); (line ? onLines : onWords).add(t); if (isInk(d) && !ground) alone.add(t); }
  }
  /** The background written with these words, on the element, round it, or on the one thing in it: true, it stays; false, it goes, and the color with it; null, there is none. */
  const grounded = (n) => {
    const has = (e) => {
      const s = e.getAttribute('style'), g = s ? saysOf(doc, s).filter(isGround).map(d => plain(`${d.name}:${d.value}`)) : [];
      return g.length ? g.some(t => onWords.has(t) || onLines.has(t)) : null;
    };
    for (let e = n; e && e !== root; e = e.parentNode) { const h = has(e); if (h !== null) return h; }
    for (let e = n; ;) {
      const in_ = kids(e).filter(c => isEl(c) || /\S/.test(c.data || ''));
      if (in_.length !== 1 || !isEl(in_[0])) return null;
      e = in_[0];
      const h = has(e); if (h !== null) return h;
    }
  };
  const inside = (n = root, out = []) => { for (const c of kids(n)) if (isEl(c) && c.getAttribute('contenteditable') !== 'false') { out.push(c); inside(c, out); } return out; };
  const field = root.getAttribute('data-cms');
  for (const n of inside()) if (field && n.getAttribute('data-cms') === field) { for (const c of kids(n)) n.parentNode.insertBefore(c, n); n.remove(); }   // Safari puts a copy of the part itself round words that are dropped in it
  const all = inside(), meant = new Set(all.filter(n => n.hasAttribute(MARK)));
  for (const n of meant) n.removeAttribute(MARK);
  /** The element's opening tag, as the page's markup has it. */
  const openTag = (n) => { const c = n.cloneNode(false).outerHTML; return c.slice(0, c.lastIndexOf('</') < 0 ? c.length : c.lastIndexOf('</')); };
  for (let n of all) {
    const known = tags.has(openTag(n)), isMeant = meant.has(n);
    if (tagOf(n) === 'FONT' && !known) {   // what the browser types a deleted word's look back with: said the way a page says it, and read as the rest is
      const span = doc.createElement('span'), color = n.getAttribute('color'), face = n.getAttribute('face');
      const style = [n.getAttribute('style'), color && `color: ${color}`, face && `font-family: ${face}`].filter(Boolean).map(t => t.replace(/;\s*$/, '')).join('; ');
      if (style) span.setAttribute('style', `${style};`);
      for (const c of kids(n)) span.appendChild(c);
      n.parentNode.insertBefore(span, n); n.remove(); n = span;
    }
    const style = n.getAttribute('style');
    if (known || !WORDS.test(tagOf(n)) || (style && styles.has(`${isBlockTag(tagOf(n))}|${style}`))) continue;
    const bareSpan = tagOf(n) === 'SPAN' && !Array.from(n.attributes || []).some(a => a.name !== 'style');
    if (style && (bareSpan || !/url\(|padding|border/i.test(style))) {
      const block = isBlockTag(tagOf(n));
      const own = (d) => {
        const t = plain(`${d.name}:${d.value}`);
        if (isMeant && (!/\d/.test(d.value) || d.value === '400') && [...pressed].some(p => d.name.startsWith(p))) return true;
        if (!onWords.has(t) && !(onLines.has(t) && (block || isMeant))) return false;
        return !isInk(d) || (grounded(n) ?? alone.has(t));
      };
      dropSays(n, saysOf(doc, style), d => (bareSpan || LOOK_OF_WORDS.test(d.name)) && !own(d));
    }
    if (bareSpan && !n.getAttribute('style')) { for (const c of kids(n)) n.parentNode.insertBefore(c, n); n.remove(); }
  }
  return root;
}

/** The contrast of two colors (WCAG), 1 to 21; null when one of them cannot be read. */
export function contrast(a, b) {
  const light = (c) => {
    const p = /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : /^rgba?\(/.test(c) ? (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number) : [];
    if (p.length < 3) return null;
    const [r, g, bl] = p.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = light(a), y = light(b);
  return x === null || y === null ? null : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/**
 * Words copied from one place of the page to another (`html`), whose colors were chosen for the background `from` and
 * now stand on `to` ({ color, image }): a color that could not be read there goes, unless it brings its own background.
 */
export function readableOn(html, from, to) {
  if (from.color === to.color && from.image === to.image) return html;
  const box = document.createElement('template'), pen = document.createElement('canvas').getContext('2d');
  box.innerHTML = html;
  // a badge or a button brings its background by its class: asked of an empty one of its kind
  const brings = (n) => {
    if (/background/i.test(n.getAttribute('style') || '')) return true;
    if (!n.classList.length) return false;
    const one = document.createElement(n.tagName); one.className = n.className; one.style.display = 'none';
    document.body.append(one);
    const { backgroundColor, backgroundImage } = getComputedStyle(one), has = backgroundImage !== 'none' || !/^transparent$|, 0\)$/.test(backgroundColor);
    one.remove();
    return has;
  };
  const onItsOwn = (n) => { for (let e = n; e; e = e.parentElement) if (brings(e)) return true; return false; };
  for (const n of box.content.querySelectorAll('[style]')) {
    if (!n.style.color || onItsOwn(n)) continue;
    pen.fillStyle = '#000000'; pen.fillStyle = n.style.color;   // any way to write a color, read as #rrggbb
    if (to.image === 'none' && (contrast(pen.fillStyle, to.color) ?? 0) >= 3) continue;
    n.style.removeProperty('color');
    if (!n.getAttribute('style')) n.removeAttribute('style');
  }
  return box.innerHTML;
}
