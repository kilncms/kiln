/**
 * Which picture a press on something with nothing in it is meant for (pictureUnder in src/editor/react-attrs.js): the
 * one under its shade, and none under the dark behind an open menu, which closes that.
 * In a real browser: KILN_PLAYWRIGHT=<folder of playwright>, and KILN_BROWSER=webkit or firefox for the other two.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW = process.env.KILN_PLAYWRIGHT, skip = PW ? false : 'needs KILN_PLAYWRIGHT';
const PIC = '<img style="display:block;width:300px;height:300px">', ALL = 'position:absolute;inset:0;', OVER = 'position:fixed;inset:0;background:#0006;';

test('pictureUnder: a shade is the picture’s, the dark behind a menu is the menu’s', { skip }, async () => {
  const lib = createRequire(import.meta.url)('esbuild').buildSync({ entryPoints: [path.join(ROOT, 'src/editor/react-attrs.js')], bundle: true, write: false, format: 'iife', globalName: 'RA' }).outputFiles[0].text;
  const browser = await createRequire(import.meta.url)(PW)[process.env.KILN_BROWSER || 'chromium'].launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } }), got = {};
    for (const [name, html] of Object.entries({
      'a shade over a photograph': `<div style="position:relative;width:300px">${PIC}<div style="${ALL}"></div></div>`,
      'a photograph that stays while the page scrolls, and its shade': `<div style="position:fixed;inset:0">${PIC}</div><div style="${OVER}"></div>`,
      'the dark behind a menu, over a page with a photograph': `<nav><div style="${OVER}"></div></nav><section>${PIC}</section>`,
      'the dark behind a menu, over the logo in a bar that stays': `<header style="position:fixed;inset:0 0 auto 0;height:300px">${PIC}</header><div style="${OVER}"></div>`,
      'the dark inside the box of an open window': `<section>${PIC}</section><div style="position:fixed;inset:0"><div style="${ALL}"></div></div>`,
      'words on a photograph': `<div style="position:relative;width:300px">${PIC}<div style="${ALL}">Bread at six</div></div>`,
    })) {
      await page.setContent(`<body style="margin:0">${html}`);
      await page.evaluate(`${lib};window.RA=RA`);
      got[name] = await page.evaluate(() => !!RA.pictureUnder(document, 100, 100, { chrome: '.kiln-none', ours: (el) => el.tagName === 'IMG' }));
    }
    assert.deepEqual(Object.values(got), [true, true, false, false, false, false], JSON.stringify(got));
  } finally { await browser.close(); }
});
