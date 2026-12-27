/**
 * The list buttons in a rich part (src/editor/list-button.js), run on a
 * stand-in for the browser that does what Chrome was seen to do: it nests the
 * list in the paragraph it came from, puts the cursor at the start of the
 * line, turns a list back into loose words, and its undo gives back the markup
 * of one command at a time. The real browsers (Chrome, Firefox, Safari) are
 * driven through the same presses by scripts/ui-check.mjs ("writing").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linesOf, placeOf, pointOf, endOf, pressList, afterUndo, backspaceInList, holdsLoose, tidyTyped, newSteps } from '../src/editor/list-button.js';
import { contrast, pressedLook, withoutLooks } from '../src/editor/typed-looks.js';
import { page } from './tiny-dom.js';

const UL = 'insertUnorderedList', OL = 'insertOrderedList';
const isList = (n) => /^(UL|OL)$/.test(n?.tagName || '');

/** A part being typed in, with a selection and the browser's commands. */
function typing(html) {
  const el = page(`<div>${html}</div>`), make = (t) => el.ownerDocument.createElement(t);
  const sel = {
    rangeCount: 1, anchorNode: el, anchorOffset: 0, focusNode: el, focusOffset: 0,
    get isCollapsed() { return this.anchorNode === this.focusNode && this.anchorOffset === this.focusOffset; },
    setBaseAndExtent(a, i, f, j) { Object.assign(this, { anchorNode: a, anchorOffset: i, focusNode: f, focusOffset: j }); },
  };
  const at = (n, o) => sel.setBaseAndExtent(n, o, n, o);
  const up = (n, want) => { for (; n && n !== el; n = n.parentNode) if (n.nodeType === 1 && want(n)) return n; return null; };
  const undo = [], redo = [];
  const commands = {
    list(tag) {
      const li = up(sel.anchorNode, n => n.tagName === 'LI');
      if (li && li.parentNode.tagName === tag) {   // off: the words, a line break after them, in the place of the item
        const list = li.parentNode, words = [...li.childNodes], rest = make(tag);
        let past = false;
        for (const c of [...list.childNodes]) { if (c === li) { past = true; c.remove(); } else if (past) rest.appendChild(c); }
        const after = list.nextSibling, home = list.parentNode;
        for (const w of [...words, ...(words[0]?.tagName === 'BR' ? [] : [make('br')]), ...(rest.childNodes.length ? [rest] : [])]) home.insertBefore(w, after);
        if (!list.childNodes.length) list.remove();
        if (words[0].nodeType === 3) at(words[0], 0); else at(home, home.childNodes.indexOf(words[0]));
        return;
      }
      if (li) { const l = li.parentNode, other = make(tag); for (const c of [...l.childNodes]) other.appendChild(c); l.parentNode.insertBefore(other, l); l.remove(); at(li.childNodes[0], 0); return; }
      const p = up(sel.anchorNode, n => n.parentNode === el), q = up(sel.focusNode, n => n.parentNode === el), list = make(tag), several = p !== q;
      const all = p ? el.childNodes.slice(el.childNodes.indexOf(p), el.childNodes.indexOf(q) + 1) : [el];
      for (const b of all) { const item = make('li'); for (const c of [...b.childNodes]) item.appendChild(c); if (!item.childNodes.length) item.appendChild(make('br')); list.appendChild(item); if (b !== p && b !== el) b.remove(); }
      (p || el).appendChild(list);   // nested in the first paragraph
      const first = list.childNodes[0].childNodes[0];
      if (several) return;           // the selection stays on the words it was on
      if (first.nodeType === 3) at(first, 0); else at(list.childNodes[0], 0);
    },
    formatBlock() {
      const run = sel.anchorNode.nodeType === 3 ? sel.anchorNode : sel.anchorNode.childNodes[sel.anchorOffset], home = run.parentNode, p = make('p'), next = run.nextSibling;
      home.insertBefore(p, run);
      if (run.tagName !== 'BR' && next?.tagName === 'BR') next.remove();
      p.appendChild(run);
    },
  };
  const step = (from, to) => { const s = from.pop(); if (!s) return; to.push(el.cloneNode(true)); for (const c of [...el.childNodes]) c.remove(); for (const c of [...s.childNodes]) el.appendChild(c); at(el, 0); };
  const exec = (cmd) => {
    if (cmd === 'undo' || cmd === 'redo') { step(cmd === 'undo' ? undo : redo, cmd === 'undo' ? redo : undo); afterUndo(el, cmd === 'undo' ? 'historyUndo' : 'historyRedo', kit); return; }
    undo.push(el.cloneNode(true)); redo.length = 0;
    if (cmd === 'formatBlock') commands.formatBlock(); else commands.list(cmd === UL ? 'UL' : 'OL');
  };
  const kit = { sel, exec, again: (cmd, still) => { if (still()) exec(cmd); }, steps: newSteps() };
  const start = { loose: holdsLoose(el), was: el.innerHTML };
  const t = {
    el, sel,
    put(line, k, line2 = line, k2 = k) { const a = pointOf(el, { line, at: k }), f = pointOf(el, { line: line2, at: k2 }); sel.setBaseAndExtent(a[0], a[1], f[0], f[1]); return t; },
    enter() { const p = make('p'); p.appendChild(make('br')); el.insertBefore(p, up(sel.anchorNode, n => n.parentNode === el).nextSibling); at(p, 0); return t; },
    press(cmd = UL) { pressList(el, cmd, kit); return t; },
    type(words) { const n = sel.anchorNode, o = sel.anchorOffset; if (n.nodeType === 3) { n.data = n.data.slice(0, o) + words + n.data.slice(o); at(n, o + words.length); } else { const w = page(`<i>${words}</i>`).childNodes[0]; const br = n.childNodes[o]; n.insertBefore(w, br); if (br?.tagName === 'BR') br.remove(); at(w, words.length); } return t; },
    undo() { exec('undo'); return t; }, redo() { exec('redo'); return t; },
    get kept() { const box = el.cloneNode(true); return tidyTyped(box, start).innerHTML; },
  };
  return t;
}

test('a new list after a line: the words typed next go in the bullet, not on the line above', () => {
  for (const [cmd, tag] of [[UL, 'ul'], [OL, 'ol']]) {
    const t = typing('<p>What to bring:</p>').put(0, 14).enter().press(cmd).type('A jar');
    assert.equal(t.kept, `<p>What to bring:</p><${tag}><li>A jar</li></${tag}>`);
  }
});

test('a line with words keeps the cursor where it was in them, at the start, the middle and the end of a part', () => {
  const three = '<p>One</p><p>Two</p><p>Three</p>';
  assert.equal(typing(three).put(1, 1).press().type('#').kept, '<p>One</p><ul><li>T#wo</li></ul><p>Three</p>');
  assert.equal(typing(three).put(0, 0).press().type('#').kept, '<ul><li>#One</li></ul><p>Two</p><p>Three</p>');
  assert.equal(typing(three).put(2, 5).press(OL).type('#').kept, '<p>One</p><p>Two</p><ol><li>Three#</li></ol>');
  assert.equal(typing('<p>One</p>').put(0, 3).press().type('#').kept, '<ul><li>One#</li></ul>');
});

test('several lines become one list and stay selected', () => {
  const t = typing('<p>One</p><p>Two</p><p>Three</p>').put(0, 1, 1, 2).press();
  assert.equal(t.kept, '<ul><li>One</li><li>Two</li></ul><p>Three</p>');
  assert.deepEqual([t.sel.anchorNode.data, t.sel.anchorOffset, t.sel.focusNode.data, t.sel.focusOffset], ['One', 1, 'Two', 2]);
});

test('pressed again, each line is a paragraph again, and one Undo has the list back', () => {
  assert.equal(typing('<p>One</p><p>Two</p>').put(1, 1).press().press().type('#').kept, '<p>One</p><p>T#wo</p>');
  assert.equal(typing('<p>One</p>').put(0, 3).enter().press().press().type('#').kept, '<p>One</p><p>#</p>');
  const list = '<p>We open:</p><ul><li>Monday</li><li>Tuesday</li></ul><p>Bye</p>';
  const t = typing(list).put(1, 2, 2, 3).press();
  assert.equal(t.kept, '<p>We open:</p><p>Monday</p><p>Tuesday</p><p>Bye</p>');
  assert.deepEqual([t.sel.anchorNode.data, t.sel.anchorOffset, t.sel.focusNode.data, t.sel.focusOffset], ['Monday', 2, 'Tuesday', 3]);
  t.undo();
  assert.equal(t.el.innerHTML, list, 'one press of Undo, though the browser took several steps');
  assert.deepEqual([t.sel.anchorNode.data, t.sel.anchorOffset, t.sel.focusOffset], ['Monday', 2, 3]);
  t.redo();
  assert.equal(t.kept, '<p>We open:</p><p>Monday</p><p>Tuesday</p><p>Bye</p>');
});

test('Undo has the words back, and Redo the list, with the cursor where it was', () => {
  const t = typing('<p>One</p><p>Two</p>').put(1, 2).press().undo();
  assert.equal(t.el.innerHTML, '<p>One</p><p>Two</p>');
  assert.equal(t.redo().type('#').kept, '<p>One</p><ul><li>Tw#o</li></ul>');
});

test('while the part is open the list stays where the browser made it: its undo goes by those elements', () => {
  assert.equal(typing('<p>One</p>').put(0, 3).press().el.innerHTML, '<p><ul><li>One</li></ul></p>');
});

test('Backspace turns a line back only at the very start of a list', () => {
  const list = '<p>One</p><ul><li>Two<br>more</li><li>Three</li></ul>';
  const at = (line, k, html = list) => { const t = typing(html).put(line, k); return backspaceInList(t.el, t.sel); };
  assert.equal(at(1, 0), UL);
  assert.equal(at(1, 0, list.replace(/ul>/g, 'ol>')), OL);
  assert.equal(at(1, 1), null, 'after the first letter');
  assert.equal(at(2, 0), null, 'the second line of the first item');
  assert.equal(at(3, 0), null, 'a later item: it joins the one above, as everywhere');
  assert.equal(at(0, 0), null, 'a paragraph');
  assert.equal(at(1, 0, '<p>x</p><ul><li><br></li></ul>'), UL, 'a new bullet with nothing in it');
  const t = typing(list).put(1, 0, 1, 2);
  assert.equal(backspaceInList(t.el, t.sel), null, 'words are selected: Backspace takes them away');
});

test('linesOf, placeOf, pointOf: an empty line is a line, and space the page does not draw is not counted', () => {
  const el = page('<div>\n  <p>One\n   two</p>\n  <p><br></p><ul><li>Three</li><li></li></ul>last<br></div>');
  const lines = linesOf(el);
  assert.deepEqual(lines.map(l => l.marks.length - 1), [7, 0, 5, 0, 4]);
  const second = el.children[1];
  assert.deepEqual(placeOf(el, second, 0), { line: 1, at: 0 });
  assert.deepEqual(placeOf(el, el, el.childNodes.length), { line: 4, at: 4 }, 'the end of the part is the end of its last line');
  assert.deepEqual(pointOf(el, { line: 1, at: 0 }), [second, 0]);
  assert.equal(pointOf(el, { line: 9, at: 0 }), null);
  assert.deepEqual(endOf(page('<div>\n <p>One</p>\n</div>')).map(x => x.data ?? x), ['One', 3]);
  const blank = page('<div></div>');
  assert.deepEqual(endOf(blank), [blank, 0]);
});

test('tidyTyped: what a browser leaves behind while typing goes, and nothing the page had', () => {
  const tidy = (html, was = '', loose = false) => tidyTyped(page(`<div>${html}</div>`), { loose, was }).innerHTML;
  assert.equal(tidy('<p>One</p><ul><li><br></li></ul>'), '<p>One</p>', 'a bullet pressed and left');
  assert.equal(tidy('<ul><li>One</li><li><br></li></ul>'), '<ul><li>One</li></ul>');
  assert.equal(tidy('<ul><li>One</li><li></li></ul>', '<ul><li>One</li><li></li></ul>'), '<ul><li>One</li><li></li></ul>', 'the page had it');
  assert.equal(tidy('<ul class="menu"><li class="gap"></li></ul>'), '<ul class="menu"><li class="gap"></li></ul>');
  assert.equal(tidy('Words<div>more</div><div><br></div>', '', true), 'Words<p>more</p><p><br></p>', 'a line of its own, which used to run into the one before');
  assert.equal(tidy('One<br><p>Two</p>'), '<p>One</p><p>Two</p>');
  assert.equal(tidy('One<br><p>Two</p>', '', true), 'One<br><p>Two</p>', 'the part held loose words when it was opened');
  assert.equal(tidy('<p>a <span style="font-size: 17px;">b</span> <span class="accent">c</span></p>'), '<p>a b <span class="accent">c</span></p>');
  const own = '<p>a <span style="color: red;">b</span></p>';
  assert.equal(tidy(own.replace('a ', 'another '), own), own.replace('a ', 'another '), 'the page\'s own colour stays');
  // Safari writes the look on the paragraph or the bold word itself.
  assert.equal(tidy('<p style="font-family: var(--body); color: rgb(42, 39, 34);">Two</p>'), '<p>Two</p>');
  assert.equal(tidy('<ul><li>Two <b style="font-family: &quot;Fraunces&quot;, serif;">bold</b></li></ul>'), '<ul><li>Two <b>bold</b></li></ul>');
  assert.equal(tidy('<p style="color: red; font-family: var(--body);">Two</p>', '<ul><li style="color:red">Two</li></ul>'), '<p style="color: red;">Two</p>', 'the line had a colour of its own');
  assert.equal(tidy('<p style="font-family: &quot;Fraunces&quot;, serif;">Two</p><p>x</p>', '<p style="font-family: &quot;Fraunces&quot;, serif;">Two</p>'), '<p style="font-family: &quot;Fraunces&quot;, serif;">Two</p><p>x</p>');
  assert.equal(tidy('<p style="text-align: center; color: rgb(1, 2, 3);">Two</p>'), '<p style="text-align: center;">Two</p>', 'where a line stands is not a look a browser hands on');
  assert.equal(tidy('<p><a href="/x" style="padding: 8px; background-color: green; color: white;">Go</a></p>'), '<p><a href="/x" style="padding: 8px; background-color: green; color: white;">Go</a></p>', 'a button');
  assert.equal(tidyTyped(page('<div><p style="color: red;">Two</p></div>'), { loose: false }).innerHTML, '<p style="color: red;">Two</p>', 'not known how it was opened: nothing is taken');
});

test('withoutLooks: the same in a part that is one line', () => {
  const kept = (html, was = '') => withoutLooks(page(`<h1>${html}</h1>`), was).innerHTML;
  assert.equal(kept('A few <b style="color: rgb(42, 39, 34); font-family: var(--body);">red</b> words'), 'A few <b>red</b> words');
  assert.equal(kept('One <span style="font-size: 2em;">two <em style="color: red;">three</em></span>'), 'One two <em>three</em>');
  assert.equal(kept('One <em style="color: red;">two</em> more', 'One <em style="color:red">two</em>'), 'One <em style="color: red;">two</em> more');
  assert.equal(kept('<img style="width: 40%;" src="/a.webp"> <i class="icon" style="color: red;"></i>', '<i class="icon" style="color: red;"></i>'), '<img style="width: 40%;" src="/a.webp"> <i class="icon" style="color: red;"></i>');
});

test('withoutLooks: what the page had anywhere stays, declaration by declaration, and what somebody pressed for', () => {
  const kept = (html, was = '', pressed = []) => withoutLooks(page(`<h1>${html}</h1>`), was, new Set(pressed)).innerHTML;
  const was = 'Fresh <span style="color: red; opacity: 1;">bread</span>\nFresh <span style="color:red">bread</span>';
  assert.equal(kept('Fresh <span style="color:red">bread</span>!', was), 'Fresh <span style="color:red">bread</span>!', 'as the file has it, while a script wrote it anew on the page');
  assert.equal(kept('Fresh <b><span style="color: red; font-size: 32px;">bread</span></b>', was), 'Fresh <b><span style="color: red;">bread</span></b>', 'the browser wrote the color anew, and a size of its own');
  assert.equal(kept('Fresh <span style="font-weight: normal;" data-kiln-meant="">bread</span>', '', ['font-weight']), 'Fresh <span style="font-weight: normal;">bread</span>', 'B on a word of a heading');
  assert.equal(kept('Fresh <span style="font-weight: normal;">bread</span>', '', ['font-weight']), 'Fresh bread', 'B was pressed, and these words were moved here');
  assert.equal(kept('Fresh <span style="font-weight: 400; font-size: 16px;" data-kiln-meant="">bread</span>', '', ['font-weight']), 'Fresh <span style="font-weight: 400;">bread</span>', 'so Chrome writes it after a letter was taken back');
  assert.equal(kept('Fresh <span style="font-weight: 350;" data-kiln-meant="">bread</span>', '', ['font-weight']), 'Fresh bread', 'no button makes that');
  assert.equal(kept('Fresh <span style="font-weight: normal;">bread</span>'), 'Fresh bread', 'nobody pressed B');
  assert.equal(kept('<font color="red" face="Arial">bread</font>', '<font color="red">bread</font>'), '<span style="color: red;">bread</span>');
  // a paragraph's look is the paragraph's: on words only when they were typed or pressed there
  assert.equal(kept('Fresh <span style="color: red;">bread</span>', '<p style="color: red;">bread</p>'), 'Fresh bread');
  assert.equal(kept('Fresh <span style="color: red;" data-kiln-meant="">bread</span>', '<p style="color: red;">bread</p>'), 'Fresh <span style="color: red;">bread</span>');
  // a color that stood on a background of its own goes with it
  const patch = 'Fresh <span style="background-color: black; color: white; padding: 4px;">new</span>';
  assert.equal(kept('Fresh <font color="white"><span style="background-color: black;">hot</span></font>', patch), 'Fresh <span style="color: white;"><span style="background-color: black;">hot</span></span>');
  assert.equal(kept('Fresh <font color="white">hot</font>', patch), 'Fresh hot', 'white on nothing could not be read');
  assert.equal(kept('Fresh <span style="color: white;">hot</span>', `${patch} <i style="color: white;">x</i>`), 'Fresh <span style="color: white;">hot</span>', 'white stood without a patch too');
  assert.equal(kept('Fresh <span style="color: white; background-color: green;">hot</span>', '<b style="color: white;">hot</b>'), 'Fresh hot', 'the background written with it goes, and the color with that');
  assert.equal(withoutLooks(page('<h1 data-cms="a">Fresh <span data-cms="a" class="x">bread <span data-cms="b">x</span></span></h1>'), '').innerHTML, 'Fresh bread <span data-cms="b">x</span>', 'Safari’s copy of the part itself round a dropped word');
  assert.equal(kept('Call <span contenteditable="false" style="color: red;">us</span>'), 'Call <span contenteditable="false" style="color: red;">us</span>');
  assert.ok(contrast('#ffffff', 'rgb(255, 255, 255)') === 1 && contrast('#000000', 'rgb(255, 255, 255)') === 21 && contrast('red', '#ffffff') === null);
  assert.equal(kept('Fresh <span class="kw" style="font-size: 17px; opacity: 0.5;">hot</span>', 'Fresh <span class="kw">hot</span>'), 'Fresh <span class="kw" style="opacity: 0.5;">hot</span>', 'a span with a class');
  assert.deepEqual(['formatBold', 'formatItalic', 'formatUnderline', 'insertText', undefined].map(pressedLook), ['font-weight', 'font-style', 'text-decoration', null, null]);
});

test('the editor: the buttons, Backspace, Undo and what is kept all go through these', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(oneBlock\) \{ setStatus\(NO_LIST_HERE, 'idle'\); el\.focus\(\); return; \}\s*\n\s*el\.focus\(\);\s*\n\s*pressList\(el, cmd, browserList\(\)\);/);
  assert.match(main, /e\.inputType === 'deleteContentBackward' \? richPartAt\(e\.target\) : null;/);
  assert.match(main, /afterUndo\(el, e\.inputType, browserList\(\)\);\s*\n\s*showAsKept\(el\);/);
  assert.match(main, /if \(state\.active === el && openedWith\.was !== null\) withoutLooks\(box, openedWith\.was, openedWith\.pressed\);/);
  assert.match(main, /if \(holdsBlocks\(el\.tagName\)\) \{\s*\n[^\n]*isBox\);[^\n]*\n\s*const held = tidyTyped\(box, state\.active === el \? openedWith : \{\}\);/);
  const open = main.slice(main.indexOf('function withOpenBox('), main.indexOf('function openListHtml('));
  assert.equal(open.match(/heldHtml\(el/g).length, 4, 'the copy kept in the browser while typing, and what it is compared with');
});
