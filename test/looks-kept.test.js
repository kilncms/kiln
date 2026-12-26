/**
 * What a real browser writes when somebody types, presses B or I or moves words, and what of it is kept
 * (withoutLooks in src/editor/list-button.js): the page's own colors stay, the browser's leftovers go.
 * In a real browser: KILN_PLAYWRIGHT=<folder of playwright>, and KILN_BROWSER=webkit or firefox for the other two.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW = process.env.KILN_PLAYWRIGHT, BROWSER = process.env.KILN_BROWSER || 'chromium', skip = PW ? false : 'needs KILN_PLAYWRIGHT';

const OWN = 'rgb(180, 83, 9)', C = 'style="color:#b45309"';
// [what, tag, its inside, what is selected, the command, what the words must look like after a fresh drawing of what is kept]
const CASES = [
  ['a letter typed in a heading with a colored word', 'h1', `Fresh <span ${C}>bread</span> daily`, null, 'insertText:!', { color: OWN }],
  ['a letter typed in a colored paragraph', 'div', `<p ${C}>Fresh <i>bread</i> daily</p>`, null, 'insertText:!', { color: OWN }],
  ['B on a colored word', 'h1', `Fresh <span ${C}>bread</span> daily`, 'span', 'bold', { color: OWN }],
  ['B on a colored strong word', 'div', `<p>Fresh <strong ${C}>bread</strong> daily</p>`, 'strong', 'bold', { color: OWN, weight: '400' }],
  ['I on a colored slanted word', 'div', `<p>Fresh <em ${C}>bread</em> daily</p>`, 'em', 'italic', { color: OWN, slant: 'normal' }],
  ['B on a colored bold link', 'div', '<p>Fresh <a href="/m" style="color:#b45309;font-weight:700">bread</a> daily</p>', 'a', 'bold', { color: OWN, link: true }],
  ['B on a colored bold paragraph', 'div', '<p style="color:#b45309;font-weight:700">Fresh bread daily</p>', 'p', 'bold', { color: OWN, weight: '400' }],
  ['a colored heading made a paragraph', 'div', '<h2 style="color:#b45309;text-align:center">Fresh bread</h2><p>Two</p>', 'h2', 'formatBlock:p', { color: OWN }],
  ['B on a plain word of a heading', 'h1', 'Fresh <u>bread</u> daily', 'u', 'bold', { weight: BROWSER === 'firefox' ? null : '400' }],
];

test('looks: the page’s own colors and what somebody pressed for stay; the browser’s leftovers go', { skip }, async () => {
  const lib = createRequire(import.meta.url)('esbuild').buildSync({ entryPoints: [path.join(ROOT, 'src/editor/list-button.js')], bundle: true, write: false, format: 'iife', globalName: 'LB' }).outputFiles[0].text;
  const browser = await createRequire(import.meta.url)(PW)[BROWSER].launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<style>body{font:16px Georgia;color:rgb(20, 20, 20)}h1,h2{color:rgb(0, 0, 90)}</style><main></main>');
    await page.addScriptTag({ content: `${lib};window.LB=LB` });
    for (const [what, tag, html, sel, cmd, want] of CASES) {
      const r = await page.evaluate(({ tag, html, sel, cmd }) => {
        const main = document.querySelector('main'), el = document.createElement(tag); el.innerHTML = html; main.replaceChildren(el); el.contentEditable = 'true';
        // as a fade-in leaves it, and the copy that is kept has what the file has
        const own = el.querySelector('[style]'), file = own?.getAttribute('style'); if (own && !sel) own.style.opacity = '1';
        const was = [el.innerHTML, html].join('\n'), pressed = new Set(), S = getSelection();
        el.addEventListener('input', e => { const p = LB.pressedLook(e.inputType); if (p) pressed.add(p); });
        el.focus(); if (sel) S.selectAllChildren(el.querySelector(sel)); else { S.selectAllChildren(el); S.collapseToEnd(); }
        const [c, v] = cmd.split(':'); document.execCommand(c, false, v ?? null);
        const box = el.cloneNode(true); box.removeAttribute('contenteditable'); if (own && !sel) box.querySelector('[style]')?.setAttribute('style', file);
        if (tag === 'div') LB.tidyTyped(box, { loose: false, was, pressed }); else LB.withoutLooks(box, was, pressed);
        main.replaceChildren(box);
        const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode()) && !/bread/.test(n.data));
        const s = getComputedStyle(n.parentElement);
        return { wrote: el.innerHTML, kept: box.innerHTML, words: box.textContent, color: s.color, weight: s.fontWeight, slant: s.fontStyle, link: !!n.parentElement.closest('a') };
      }, { tag, html, sel, cmd });
      for (const [k, v] of Object.entries(want)) if (v !== null) assert.equal(r[k], v, `${what}: ${k}\n  the browser wrote ${r.wrote}\n  kept is ${r.kept}`);
      assert.ok(!/font-family|font-size|caret|orphans|white-space/.test(r.kept), `${what}: ${r.kept}`);
    }
    // two paragraphs drawn together: the words go on in the first one's look, with nothing written on them
    const joined = await page.evaluate(() => {
      const main = document.querySelector('main'), el = document.createElement('div'); el.innerHTML = '<h2>Fresh bread</h2><p>Every day</p>'; main.replaceChildren(el); el.contentEditable = 'true';
      const was = el.innerHTML; el.focus(); getSelection().collapse(el.querySelector('p').firstChild, 0); document.execCommand('delete');
      const wrote = el.innerHTML; return { wrote, kept: LB.tidyTyped(el.cloneNode(true), { loose: false, was, pressed: new Set() }).innerHTML };
    });
    assert.equal(joined.kept, '<h2>Fresh breadEvery day</h2>', joined.wrote);
  } finally { await browser.close(); }
});
