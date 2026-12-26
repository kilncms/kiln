/**
 * The Bullet list and Numbered list buttons in a rich part of a page, and
 * Backspace at the start of a list.
 *
 * The list itself is made by the browser's own command, so that the browser's
 * undo takes it back. What the browsers get wrong around it is put right here:
 *
 *   - the cursor. Chrome puts it at the start of the line, and at the end of a
 *     part Firefox makes the list after the line. The cursor (or the
 *     selection) is kept as a line and a place in that line, and set again.
 *     An empty line is a line of its own: a place counted in words alone would
 *     be the end of the line above, and the next words typed would go there.
 *   - the list inside the paragraph it came from (`<p><ul>…</ul></p>`), which
 *     no page can hold. It stays there while the part is open, because the
 *     browser's undo goes by the elements it made: moving them made Undo lose
 *     the words. It is put right in what is kept (`tidyTyped`).
 *   - pressed again, the lines come back as loose words. Each is made a
 *     paragraph again, and one Undo takes all of it back.
 *   - Backspace at the start of a list joined its words to the line above. It
 *     turns the line back into a paragraph.
 *
 * Every function takes the part, the selection and the browser's command, so
 * that the tests run them in node (on test/tiny-dom.js).
 */
import { isBlockTag, liftBlocks } from './one-paragraph.js';

const SPACE = /[ \t\r\n\f]/;
const isEl = (n) => n && n.nodeType === 1;
const tagOf = (n) => String(n.tagName || '').toUpperCase();
const kids = (n) => Array.from(n.childNodes || []);
const dataOf = (n) => String(n.data ?? n.nodeValue ?? '');
/** One thing in a line that is not words: a picture, or a part that cannot be typed in. */
const isOurs = (n) => /(^|\s)kiln-(item-ctl|ctl-cell|repeat-add)(\s|$)/.test((n.getAttribute && n.getAttribute('class')) || '');   // the editor's own buttons on a block
const isThing = (n) => /^(IMG|PICTURE|VIDEO|AUDIO|IFRAME|SVG|BUTTON|INPUT|SELECT)$/.test(tagOf(n)) || n.getAttribute('contenteditable') === 'false';

/**
 * The lines of a part as a person sees them: { marks }, where a mark is a
 * place in the page before or after each character, `marks[k]` being the
 * place k characters in. Space the browser does not draw is not counted.
 */
export function linesOf(root) {
  const lines = [];
  let cur = null, gap = false;   // the line being read, and whether it ends in a space so far
  const at = (n) => [n.parentNode, kids(n.parentNode).indexOf(n)];
  const start = (node, offset) => { if (!cur) { cur = { marks: [[node, offset]] }; lines.push(cur); gap = true; } };
  const close = () => { cur = null; };
  const walk = (n) => {
    if (n.nodeType === 3) {
      const t = dataOf(n);
      for (let i = 0; i < t.length; i++) {
        const space = SPACE.test(t[i]);
        if (space && (!cur || gap)) continue;
        start(n, i);
        if (cur.marks.length === 1) cur.marks[0] = [n, i];
        cur.marks.push([n, i + 1]);
        gap = space;
      }
      return;
    }
    if (!isEl(n) || isOurs(n)) return;
    if (tagOf(n) === 'BR') { start(...at(n)); close(); return; }
    if (isThing(n)) { const [p, i] = at(n); start(p, i); cur.marks.push([p, i + 1]); gap = false; return; }
    if (!isBlockTag(tagOf(n))) { for (const c of kids(n)) walk(c); return; }
    close();
    const had = lines.length;
    for (const c of kids(n)) walk(c);
    if (tagOf(n) === 'LI' && lines.length === had) start(n, 0);   // an item with nothing in it still has its bullet
    close();
  };
  for (const c of kids(root)) walk(c);
  return lines;
}

/** Does the place [a, i] come before (-1), at (0) or after (1) the place [b, j]? */
function order(root, [a, i], [b, j]) {
  const path = (n, o) => { const p = [o]; for (let x = n; x !== root && x.parentNode; x = x.parentNode) p.unshift(kids(x.parentNode).indexOf(x)); return p; };
  const p = path(a, i), q = path(b, j);
  for (let k = 0; k < Math.min(p.length, q.length); k++) if (p[k] !== q[k]) return p[k] < q[k] ? -1 : 1;
  // one is inside the element the other stands before
  return Math.sign(p.length - q.length);
}

/**
 * The line and the place in it of a point in the page (a node and an offset,
 * as a selection gives them). A point between two lines, or after the last,
 * is the end of the line before it.
 */
export function placeOf(root, node, offset, lines = linesOf(root)) {
  const upTo = (marks) => { let n = 0; while (n < marks.length && order(root, marks[n], [node, offset]) <= 0) n++; return Math.max(0, n - 1); };
  const line = upTo(lines.map(l => l.marks[0]));
  return { line, at: lines.length ? upTo(lines[line].marks) : 0 };
}

/** The point in the page of a line and a place in it, or null when there is no such line. */
export function pointOf(root, { line, at }, lines = linesOf(root)) {
  const marks = lines[line]?.marks;
  return marks ? marks[Math.min(at, marks.length - 1)] : null;
}

/** Where the cursor goes when a part is opened: the end of its last line. */
export function endOf(root) {
  const lines = linesOf(root);
  return (lines.length && pointOf(root, { line: lines.length - 1, at: Infinity }, lines)) || [root, kids(root).length];
}

const up = (root, node, want) => { for (let n = node; n && n !== root; n = n.parentNode) if (isEl(n) && want(n)) return n; return null; };
const itemAt = (root, node) => up(root, node, n => tagOf(n) === 'LI');
const listOf = (item) => (item && /^(UL|OL)$/.test(tagOf(item.parentNode)) ? item.parentNode : null);
const TAG = { insertUnorderedList: 'UL', insertOrderedList: 'OL' };

/** What was selected, as lines and places: { from, to, back }, or null when it is not in the part. */
function selected(el, sel) {
  if (!sel.rangeCount || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return null;
  const lines = linesOf(el);
  return { a: placeOf(el, sel.anchorNode, sel.anchorOffset, lines), f: placeOf(el, sel.focusNode, sel.focusOffset, lines), lines };
}
function select(el, sel, { a, f }) {
  const lines = linesOf(el), p = pointOf(el, a, lines), q = pointOf(el, f, lines);
  if (p && q) sel.setBaseAndExtent(p[0], p[1], q[0], q[1]);
}

/**
 * What the browser's undo is to do at the states a press went through:
 * `before` and `after`, where the cursor belongs, and `during`, which nobody
 * should stop at. Kept for as long as a part is open.
 */
export const newSteps = () => ({ before: new Map(), after: new Map(), during: new Set() });

/**
 * The button is pressed. `exec(command, value)` runs the browser's command.
 * The lines the selection touches become a list, or, when all of them are in
 * a list of this kind already, paragraphs again.
 */
export function pressList(el, cmd, { sel, exec, steps = newSteps() }) {
  const was = selected(el, sel);
  if (!was) { exec(cmd); return; }
  const before = el.innerHTML;
  const first = Math.min(was.a.line, was.f.line), last = Math.max(was.a.line, was.f.line);
  const inList = (line) => { const p = pointOf(el, { line, at: 0 }); return p ? listOf(itemAt(el, p[0])) : null; };
  let off = was.lines.length > 0;
  for (let l = first; l <= last && off; l++) { const list = inList(l); off = !!list && tagOf(list) === TAG[cmd] && !itemAt(el, list); }
  const during = [];
  const run = (c, v) => { exec(c, v); during.push(el.innerHTML); };
  if (!off) {
    select(el, sel, was);   // on the words themselves: a point beside a paragraph is read differently by each browser
    run(cmd);
    // Firefox gives each item the class of the paragraph it was: under a label in capitals the whole list was in capitals. The other browsers do not.
    const lines = linesOf(el);
    for (let l = first; l <= last; l++) {
      const p = pointOf(el, { line: l, at: 0 }, lines), item = p && itemAt(el, p[0]), had = item && item.getAttribute('class');
      if (had && before.includes(`<p class="${had}"`) && !before.includes(`<li class="${had}"`)) item.removeAttribute('class');
    }
  } else {
    for (let l = last; l >= first; l--) {
      select(el, sel, { a: { line: l, at: 0 }, f: { line: l, at: 0 } });
      if (inList(l)) run(cmd);
      // now loose words, or a line among others in the paragraph the list was made in
      const lines = linesOf(el), p = pointOf(el, { line: l, at: 0 }, lines);
      const block = p && up(el, p[0], n => isBlockTag(tagOf(n)));
      if (p && (!block || (tagOf(block) === 'P' && lines.some((x, i) => i !== l && block.contains(x.marks[0][0]))))) run('formatBlock', 'p');
    }
  }
  const now = linesOf(el);
  let keep = was;
  if (was.lines.length && now.length !== was.lines.length) {
    // The browser joined or left out a line: it knows which one the cursor is in, and the place in it is ours.
    const got = selected(el, sel);
    if (got) keep = { a: { line: got.a.line, at: was.a.at }, f: { line: got.f.line, at: was.f.at } };
  }
  select(el, sel, keep);
  const after = el.innerHTML;
  for (const html of during) if (html !== after && html !== before) steps.during.add(html);
  steps.during.delete(after); steps.during.delete(before);
  steps.before.set(before, { a: was.a, f: was.f });
  steps.after.set(after, { a: keep.a, f: keep.f });
}

/**
 * After the browser's own undo or redo (`kind` is the input event's): the
 * cursor, or the rest of the same press. `again(command, still)` runs undo or
 * redo once more when this one is over (a browser does nothing when asked in
 * the middle), if `still()`: Safari takes several steps back in one go.
 */
export function afterUndo(el, kind, { sel, again, steps }) {
  const cmd = kind === 'historyUndo' ? 'undo' : kind === 'historyRedo' ? 'redo' : '';
  if (!cmd) return;
  if (steps.during.has(el.innerHTML)) { again(cmd, () => steps.during.has(el.innerHTML)); return; }   // comes back here for the next one
  const at = (cmd === 'undo' ? steps.before : steps.after).get(el.innerHTML);
  if (at) select(el, sel, at);
}

/** Backspace with the cursor at the very start of a list: the command that turns its first line back, or null. */
export function backspaceInList(el, sel) {
  if (!sel.isCollapsed || !el.contains(sel.anchorNode)) return null;
  const item = itemAt(el, sel.anchorNode), list = listOf(item);
  if (!list || itemAt(el, list) || kids(list).find(n => tagOf(n) === 'LI') !== item) return null;
  const was = selected(el, sel);
  if (!was || was.a.at !== 0) return null;
  // a second line inside the item is not the start of the list
  const above = was.a.line > 0 ? pointOf(el, { line: was.a.line - 1, at: 0 }, was.lines) : null;
  if (above && itemAt(el, above[0]) === item) return null;
  return tagOf(list) === 'OL' ? 'insertOrderedList' : 'insertUnorderedList';
}

const wordless = (n) => !String(n.textContent || '').replace(/[\s​]/g, '');
const nothingIn = (n) => wordless(n) && kids(n).every(c => !isEl(c) || tagOf(c) === 'BR');
const bare = (n) => !Array.from(n.attributes || []).length;
const isLoose = (n) => (n.nodeType === 3 ? !wordless(n) : isEl(n) && !isBlockTag(tagOf(n)));

// What holds words, and what a browser writes on it when it moves the words, so that they go on looking as they did.
const WORDS = /^(?:P|LI|UL|OL|H[1-6]|BLOCKQUOTE|B|STRONG|I|EM|U|S|A|SMALL|SUB|SUP|CODE|MARK)$/;
const LOOK_OF_WORDS = /^(?:color|caret-color|background-color|font(?:-[a-z-]+)?|letter-spacing|word-spacing|line-height|white-space(?:-collapse)?|text-(?:transform|indent|size-adjust|wrap(?:-mode)?|decoration(?:-[a-z]+)*)|orphans|widows|-webkit-[a-z-]+)\s*:/i;

const STYLE_ATTR = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const plain = (t) => String(t).replace(/\s+/g, '').toLowerCase();
/** What a style says, a declaration each, written the one way this browser writes it: `#b45309` and `rgb(180, 83, 9)` are one color, `font` is its parts. */
function saysOf(doc, style) {
  const css = doc.createElement('i').style;
  if (css && typeof css.getPropertyValue === 'function') {
    css.cssText = style;
    return Array.from(css, name => ({ name, value: css.getPropertyValue(name) }));
  }
  return style.split(';').map(d => d.trim()).filter(Boolean).map(d => ({ name: d.slice(0, d.indexOf(':')).trim().toLowerCase(), value: d.slice(d.indexOf(':') + 1).trim() }));
}
/** Takes the declarations `goes` picks out of an element's style. True when nothing of it is left. An untouched style stays as it was written. */
function dropSays(n, goes) {
  const style = n.getAttribute('style'); if (!style) return true;
  const says = saysOf(n.ownerDocument, style), stays = says.filter(d => !goes(d));
  if (stays.length === says.length) return !says.length;
  if (!stays.length) { n.removeAttribute('style'); return true; }
  if (n.style && typeof n.style.removeProperty === 'function') for (const d of says) { if (!stays.includes(d)) n.style.removeProperty(d.name); }
  else n.setAttribute('style', `${stays.map(d => `${d.name}: ${d.value}`).join('; ')};`);
  return false;
}

/** The browser commands that write a look of the person's own, and what they write. */
const PRESSED = { formatBold: 'font-weight', formatItalic: 'font-style', formatUnderline: 'text-decoration', formatStrikeThrough: 'text-decoration' };
/** The look an input event says the person gave the words, from a button or the keyboard: 'font-weight' … or null. */
export const pressedLook = (inputType) => PRESSED[inputType] || null;

/**
 * Takes off the look a browser writes on words it moved or was given to paste, so that they go on looking as they did:
 * `<span style>`, and in Safari a style on the paragraph or the bold word itself. What `was` (the part's inside as it
 * was opened, and as the file has it) says anywhere is the page's own, and stays, also when the browser wrote it anew
 * on another element, as it does when a colored word is made bold. So does what the person pressed for (`pressed`, of
 * pressedLook): "normal" on a word of a heading is somebody's B, while a moved word brings its weight as a number. And
 * so do a picture behind words, and a link drawn as a button by its own style.
 */
export function withoutLooks(root, was, pressed = new Set()) {
  const doc = root.ownerDocument, had = new Set();
  for (const m of was.matchAll(STYLE_ATTR)) for (const d of saysOf(doc, (m[1] ?? m[2]).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'))) had.add(plain(`${d.name}:${d.value}`));
  const own = (d) => had.has(plain(`${d.name}:${d.value}`)) || [...pressed].some(p => d.name.startsWith(p) && !/\d/.test(d.value));
  const inside = (n = root, out = []) => { for (const c of kids(n)) if (isEl(c) && c.getAttribute('contenteditable') !== 'false') { out.push(c); inside(c, out); } return out; };
  for (const n of inside()) {
    if (/^(?:SPAN|FONT)$/.test(tagOf(n))) {
      const looks = Array.from(n.attributes || []).filter(a => a.name !== 'style'), html = n.outerHTML;
      if (looks.some(a => !/^(color|face|size)$/.test(a.name)) || was.includes(html.slice(0, html.indexOf('>') + 1))) continue;
      const bareNow = dropSays(n, d => !own(d));
      for (const a of looks) if (!plain(was).includes(plain(`${a.name}="${a.value}"`))) n.removeAttribute(a.name);
      if (bareNow && !Array.from(n.attributes || []).length) { for (const c of kids(n)) n.parentNode.insertBefore(c, n); n.remove(); }
      continue;
    }
    const style = WORDS.test(tagOf(n)) && n.getAttribute('style');
    if (style && !/url\(|padding|border/i.test(style)) dropSays(n, d => LOOK_OF_WORDS.test(`${d.name}:`) && !own(d));
  }
  return root;
}

/** Does this part hold words of its own beside its paragraphs, in none of them? */
export function holdsLoose(root) { return kids(root).some(isLoose); }

/**
 * What was typed into a rich part (`root`, a copy of it), as a page can hold
 * it: a list or a paragraph out of the paragraph it was made in; a line the
 * browser put in a <div> as a paragraph; and where the part held only
 * paragraphs to begin with (`loose` false), words left beside them in a
 * paragraph each. With `was`, the part's inside as it was opened, what the
 * browser added on its own goes too, and nothing of the page's: a bullet with
 * nothing after it, a line break after the last word of a line, and the look
 * it writes on words it moved: `<span style>`, and in Safari a style on the
 * paragraph or the bold word itself.
 */
export function tidyTyped(root, { loose = true, was = null, pressed } = {}) {
  const all = (tag, n = root, out = []) => { for (const c of kids(n)) if (isEl(c) && c.getAttribute('contenteditable') !== 'false') { if (tag.test(tagOf(c))) out.push(c); all(tag, c, out); } return out; };
  const like = (tag) => root.ownerDocument.createElement(tag);
  for (const d of all(/^DIV$/)) {
    if (kids(d).some(c => isEl(c) && isBlockTag(tagOf(c)))) continue;
    const p = like('p');
    for (const a of Array.from(d.attributes || [])) p.setAttribute(a.name, a.value);
    for (const c of kids(d)) p.appendChild(c);
    d.parentNode.insertBefore(p, d);
    d.remove();
  }
  liftBlocks(root);
  if (!loose) {
    let p = null;
    for (const c of kids(root)) {
      if (isEl(c) && tagOf(c) === 'BR') { p = null; c.remove(); continue; }
      if (!isLoose(c)) { if (isEl(c)) p = null; continue; }
      if (!p) { p = like('p'); root.insertBefore(p, c); }
      p.appendChild(c);
    }
  }
  if (was === null) return root;
  withoutLooks(root, was, pressed);
  const added = (html) => !was.includes(html);
  for (const line of all(/^(LI|P)$/)) {
    if (!added(line.outerHTML)) continue;
    const list = tagOf(line) === 'LI' && bare(line) ? listOf(line) : null;
    if (list && nothingIn(line)) { line.remove(); if (bare(list) && nothingIn(list)) list.remove(); continue; }
    const inside = kids(line), isBr = (n) => isEl(n) && tagOf(n) === 'BR', n = inside.length;
    if (n > 1 && isBr(inside[n - 1]) && !isBr(inside[n - 2])) inside[n - 1].remove();
  }
  return root;
}
