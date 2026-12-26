/**
 * What a real browser writes when somebody types, presses B or I or moves words, and what of it is kept
 * (src/editor/typed-looks.js): the page's own colors stay, the browser's leftovers go, and no words become unreadable.
 * Driven with the keyboard, in a real browser: KILN_PLAYWRIGHT=<folder of playwright>, and KILN_BROWSER=webkit or
 * firefox for the other two.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW = process.env.KILN_PLAYWRIGHT, BROWSER = process.env.KILN_BROWSER || 'chromium', skip = PW ? false : 'needs KILN_PLAYWRIGHT';
const FF = BROWSER === 'firefox';

const OWN = 'rgb(180, 83, 9)', BODY = 'rgb(20, 20, 20)', HEAD = 'rgb(0, 0, 90)', C = 'style="color:#b45309"';
const PATCH = '<p>Fresh <span style="background:#111;color:#fff;padding:4px">new</span> daily</p>';
const GRADIENT = 'style="background:linear-gradient(90deg,#f00,#00f);-webkit-background-clip:text;color:transparent"';
// [what, tag, its inside, [selection: a selector, or two places as [selector, offset]], what is done, the words looked at, what they must look like]
const CASES = [
  ['a letter typed in a heading with a colored word', 'h1', `Fresh <span ${C}>bread</span> daily`, 'END', ['+!'], 'bread', { color: OWN }],
  ['a letter typed in a colored paragraph', 'div', `<p ${C}>Fresh <i>bread</i> daily</p>`, 'END', ['+!'], 'bread', { color: OWN }],
  ['B on a colored word', 'h1', `Fresh <span ${C}>bread</span> daily`, 'span', ['bold'], 'bread', { color: OWN }],
  ['B on a colored strong word', 'div', `<p>Fresh <strong ${C}>bread</strong> daily</p>`, 'strong', ['bold'], 'bread', { color: OWN, weight: '400' }],
  ['I on a colored slanted word', 'div', `<p>Fresh <em ${C}>bread</em> daily</p>`, 'em', ['italic'], 'bread', { color: OWN, slant: 'normal' }],
  ['B on a colored bold link', 'div', '<p>Fresh <a href="/m" style="color:#b45309;font-weight:700">bread</a> daily</p>', 'a', ['bold'], 'bread', { color: OWN, link: true }],
  ['B on a colored bold paragraph', 'div', '<p style="color:#b45309;font-weight:700">Fresh bread daily</p>', 'p', ['bold'], 'bread', { color: OWN, weight: '400' }],
  ['a colored heading made a paragraph', 'div', '<h2 style="color:#b45309;text-align:center">Fresh bread</h2><p>Two</p>', 'h2', ['formatBlock:p'], 'bread', { color: OWN }],
  ['B on a plain word of a heading', 'h1', 'Fresh <u>bread</u> daily', 'u', ['bold'], 'bread', { weight: FF ? null : '400' }],
  ['B with nothing selected, then a word', 'h1', 'Fresh ', 'END', ['bold', '+bread'], 'bread', { weight: FF ? null : '400' }],
  ['a colored word deleted and typed anew', 'div', `<p>Fresh <span ${C}>new</span> daily</p>`, 'span', ['Backspace', '+bread'], 'bread', { color: FF ? null : OWN }],
  ['a colored word typed over', 'div', `<p>Fresh <span ${C}>new</span> daily</p>`, 'span', ['+bread'], 'bread', { color: FF ? null : OWN }],
  ['a white word on a dark patch, deleted and typed anew', 'div', PATCH, 'span', ['Backspace', '+bread'], 'bread', { readable: true }],
  ['a white word on a dark patch, typed over', 'div', PATCH, 'span', ['+bread'], 'bread', { readable: true }],
  ['a gradient heading joined to the line above', 'div', `<p>Fresh</p><h2 ${GRADIENT}>bread</h2>`, ['h2', 0], ['Backspace'], 'bread', { color: BODY }],
  ['a line joined to a gradient heading above', 'div', `<h2 ${GRADIENT}>Fresh</h2><p>bread</p>`, ['p', 0], ['Backspace'], 'Fresh', { color: 'rgba(0, 0, 0, 0)' }],
  ['a line with a look of its own joined to a heading', 'div', '<h2 style="font-size:32px">Fresh</h2><p style="font-size:18px;color:#333">bread</p>', ['p', 0], ['Backspace'], 'bread', { color: HEAD, size: '32px' }],
  ['a line joined to a heading after B was pressed elsewhere', 'div', '<h2>Fresh</h2><p>bread <u>now</u></p>', 'u', ['bold', { at: ['p', 0] }, 'Backspace'], 'bread', { weight: '700' }],
  ['two lines typed over', 'div', '<h2 style="font-size:32px">Fresh now</h2><p style="font-size:18px;color:#333">Every bread</p>', [['h2', 5], ['p', 5]], ['+,'], 'bread', { color: HEAD, size: '32px' }],
  ['a colored word in a line that is joined', 'div', `<h2>Fresh</h2><p>every <span ${C}>bread</span></p>`, ['p', 0], ['Backspace'], 'bread', { color: FF ? undefined : OWN }],   // Firefox loses these words itself, on any page; its Undo brings them back
  ['Enter in the middle of a colored word', 'div', `<p>Fresh <span ${C}>oldbread</span></p>`, ['span', 3], ['Enter'], 'bread', { color: OWN }],
  ['Enter in a word made light', 'div', '<h2>Fresh <u>oldbread</u></h2>', 'u', ['bold', { at: ['u', 3] }, 'Enter', '+x'], 'old', { weight: FF ? null : '400' }],
  ['B, a letter, Backspace, then a word', 'h1', 'Fresh ', 'END', ['bold', '+x', 'Backspace', '+bread'], 'bread', { weight: FF ? null : '400' }],
  ['a word made light, deleted, and another typed', 'h1', 'Fresh <u>old</u>', 'u', ['bold', 'Backspace', '+bread'], 'bread', { weight: FF ? null : '400' }],
  ['white words of a dark quote joined to a line above', 'div', '<p>Fresh</p><blockquote class="band"><span style="color:#fff">bread</span></blockquote>', ['blockquote', 0], ['Backspace'], 'bread', { readable: FF ? null : true }],   // Firefox moves the words as they are: what is seen is what is kept
  ['a white word in a dark badge, deleted and typed anew', 'div', '<p>Fresh <span class="band" style="color:#fff">old</span> daily</p>', 'span', ['Backspace', '+bread'], 'bread', { readable: true }],
  ['a letter beside a part nobody can type in', 'div', '<p>Call <span contenteditable="false" style="color:red">us</span> bread</p>', 'END', ['+!'], 'us', { color: 'rgb(255, 0, 0)' }],
];

test('looks: the page’s own colors and what somebody pressed for stay; the browser’s leftovers go', { skip }, async () => {
  const entry = `export * from ${JSON.stringify(path.join(ROOT, 'src/editor/list-button.js'))}; export * from ${JSON.stringify(path.join(ROOT, 'src/editor/typed-looks.js'))};`;
  const lib = createRequire(import.meta.url)('esbuild').buildSync({ stdin: { contents: entry, resolveDir: ROOT }, bundle: true, write: false, format: 'iife', globalName: 'LB' }).outputFiles[0].text;
  const browser = await createRequire(import.meta.url)(PW)[BROWSER].launch(), wrong = [];
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>body{font:16px Georgia;color:${BODY}}p{font-weight:normal}h1,h2{color:${HEAD}}.band{background:#063}</style><main></main>`);
    await page.addScriptTag({ content: `${lib};window.LB=LB` });
    const select = (at) => page.evaluate((at) => {
      const el = document.querySelector('main').firstChild, S = getSelection();
      const spot = ([q, o]) => { const w = document.createTreeWalker(el.querySelector(q), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && o > n.data.length) o -= n.data.length; return [n, o]; };
      if (at === 'END') { S.selectAllChildren(el); S.collapseToEnd(); } else if (typeof at === 'string') S.selectAllChildren(el.querySelector(at)); else if (Array.isArray(at[0])) S.setBaseAndExtent(...spot(at[0]), ...spot(at[1])); else S.collapse(...spot(at));
    }, at);
    for (const [what, tag, html, sel, steps, words, want] of CASES) {
      await page.evaluate(({ tag, html, scripted }) => {
        const main = document.querySelector('main'), el = document.createElement(tag); el.innerHTML = html; main.replaceChildren(el); el.contentEditable = 'true';
        document.execCommand('defaultParagraphSeparator', false, 'p');
        // as a fade-in leaves it; the copy that is kept has what the file has
        const own = el.querySelector('[style]'); window.FILE = own?.getAttribute('style'); window.SCRIPTED = scripted && own; if (window.SCRIPTED) own.style.opacity = '1';
        window.WAS = [el.innerHTML, html].join('\n'); window.WATCH = LB.newWatch(el);
        el.addEventListener('beforeinput', e => LB.noteBefore(WATCH, e.inputType, getSelection().getRangeAt(0)));
        el.addEventListener('input', e => LB.noteInput(WATCH, el, e.inputType));
        el.focus();
      }, { tag, html, scripted: sel === 'END' });
      await select(sel);
      for (const s of steps) {
        if (typeof s === 'object') await select(s.at);
        else if (s[0] === '+') await page.keyboard.type(s.slice(1));
        else if (/^[A-Z]/.test(s)) await page.keyboard.press(s);
        else await page.evaluate((s) => { const [c, v] = s.split(':'), look = LB.pressedLook(c); if (look) WATCH.pressed.add(look); document.execCommand(c, false, v ?? null); }, s);   // as the toolbar's buttons do
      }
      const r = await page.evaluate((words) => {
        const main = document.querySelector('main'), el = main.firstChild, box = LB.copyOf(el, WATCH); box.removeAttribute('contenteditable');
        const live = el.innerHTML; if (window.SCRIPTED) box.querySelector('[style]')?.setAttribute('style', FILE);
        if (el.tagName === 'DIV') LB.tidyTyped(box, { loose: false, was: WAS, pressed: WATCH.pressed }); else LB.withoutLooks(box, WAS, WATCH.pressed);
        main.replaceChildren(box);
        const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode()) && !n.data.includes(words));
        if (!n) return { live, kept: box.innerHTML };
        const s = getComputedStyle(n.parentElement); let ground = n.parentElement; while (ground !== document.body && /, 0\)$|transparent/.test(getComputedStyle(ground).backgroundColor)) ground = ground.parentElement;
        const light = (c) => (c.match(/\d+/g) || [255]).slice(0, 3).reduce((a, b) => a + Number(b), 0) / 3, back = ground === document.body ? 255 : light(getComputedStyle(ground).backgroundColor);
        return { live, kept: box.innerHTML, color: s.color, weight: s.fontWeight, slant: s.fontStyle, size: s.fontSize, link: !!n.parentElement.closest('a'), readable: Math.abs(light(s.color) - back) > 100 };
      }, words);
      for (const [k, v] of Object.entries(want)) if (v !== null && r[k] !== v) wrong.push(`${what}: ${k} is ${r[k]}, not ${v}\n  the browser wrote ${r.live}\n  kept is ${r.kept}`);
      if (/font-family|caret|orphans|white-space|data-kiln|<font/.test(r.kept)) wrong.push(`${what}: left over: ${r.kept}`);
    }
    // words copied to another background keep a color that can be read there
    const put = await page.evaluate(() => { const g = (color, image = 'none') => ({ color, image }), h = (c) => `Fresh <span style="color: ${c};">bread</span>`, W = g('rgb(255, 255, 255)');
      return [LB.readableOn(h('white'), g('rgb(0, 60, 30)'), W), LB.readableOn(h('#b45309'), g('rgb(255, 250, 240)'), W), LB.readableOn(h('white'), W, W), LB.readableOn(h('#b45309'), W, g('rgb(0, 0, 0)', 'url("x")')), LB.readableOn('<span style="background: black; color: white;">x</span>', g('rgb(0, 0, 0)'), W), LB.readableOn('<a class="band"><b style="color: white;">x</b></a>', g('rgb(0, 102, 51)'), W)]; });
    if (JSON.stringify(put) !== JSON.stringify(['Fresh <span>bread</span>', 'Fresh <span style="color: #b45309;">bread</span>', 'Fresh <span style="color: white;">bread</span>', 'Fresh <span>bread</span>', '<span style="background: black; color: white;">x</span>', '<a class="band"><b style="color: white;">x</b></a>'])) wrong.push(`copied: ${put.join(' | ')}`);
    // a word of an input method in Safari, and a word that is dragged, by the names their events have
    const named = await page.evaluate(() => ['insertFromComposition', 'deleteByComposition', 'insertFromPaste', 'deleteContentBackward', 'insertFromDrop'].map((type) => {
      const el = document.createElement('h1'); el.innerHTML = 'Fresh'; const watch = LB.newWatch(el); watch.pressed.add('font-weight');
      if (type === 'insertFromDrop') { el.innerHTML = 'Fresh <span style="font-weight: normal;">bread</span>'; document.body.append(el); LB.noteInput(watch, el, 'formatBold'); const r = document.createRange(); r.selectNodeContents(el.lastChild); LB.noteBefore(watch, 'deleteByDrag', r); el.lastChild.remove(); LB.noteInput(watch, el, 'deleteByDrag'); LB.noteBefore(watch, type, null); el.remove(); }
      el.innerHTML = 'Fresh <span style="font-weight: normal;">bread</span>'; LB.noteInput(watch, el, type);
      return LB.withoutLooks(LB.copyOf(el, watch), 'Fresh', watch.pressed).innerHTML.includes('normal');
    }));
    if (named.join() !== 'true,true,false,false,true') wrong.push(`by the names of the events: ${named}`);
    // the page's own is not touched by opening it and typing nothing of note
    const same = await page.evaluate((html) => { const el = document.createElement('div'); el.innerHTML = html; return LB.withoutLooks(el.cloneNode(true), html, new Set(['font-weight'])).innerHTML === el.innerHTML; }, `<h2 ${GRADIENT}>Fresh</h2>${PATCH}<p style="font-weight:normal">x</p>`);
    if (!same) wrong.push('untouched, something was taken off');
  } finally { await browser.close(); }
  assert.deepEqual(wrong, [], wrong.join('\n\n'));
});
