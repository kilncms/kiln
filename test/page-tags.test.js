// A page somebody made so that the service would never get through it. The five-minute job looks after everybody's sites,
// and Cloudflare ends a run that takes too long or too much room, so one such page kept all the others waiting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kilnScript, tangled } from '../src/page-tags.js';
import { withKilnTags } from '../worker/prepare.js';
import { withCharset } from '../worker/lookafter.js';
import { readdirSync, readFileSync } from 'node:fs';

const HALF_MB = 512 * 1024;
const fill = (s) => s.repeat(Math.ceil(HALF_MB / s.length));
const quick = (what, fn) => { const from = process.cpuUsage().user; const r = fn(); const ms = (process.cpuUsage().user - from) / 1000; assert.ok(ms < 1500, `${what} took ${ms | 0} ms`); return r; };

test('Kiln\'s script is found as before', () => {
  const yes = ['<script src="/assets/kiln.js" defer></script>', "<SCRIPT defer SRC='https://x.y/kiln.js?v=3'></SCRIPT>", '<script async\n src="kiln.js"></script>', '<script src="/a.js"></script><script src="/assets/kiln.js"></script>'];
  const no = ['<script src="/assets/kiln-config.js"></script>', '<script src="/assets/mykiln.jsx"></script>', '<p>kiln.js</p>', '<script>var a="kiln.js"</script>', '<a href="/kiln.js">x</a>', ''];
  for (const h of yes) assert.ok(kilnScript(h), h);
  for (const h of no) assert.equal(kilnScript(h), null, h);
  assert.equal(kilnScript(yes[1]), 'https://x.y/kiln.js?v=3');
});

test('a page of tags that never close is read in no time, and told apart from a page', () => {
  for (const piece of ['<script src="', '<script ', '<script src="kiln.js?', "<script src='", '<meta charset ', '<meta ', '<head ', '<p ']) {
    const page = fill(piece);
    quick(`kilnScript of ${piece}`, () => kilnScript(page));
    assert.equal(quick(`tangled of ${piece}`, () => tangled(page)), true, piece);
  }
  quick('the character set', () => withCharset(fill('<meta charset ')));
  quick('Kiln\'s lines', () => withKilnTags(fill('<script src="')));
  // bold left open a thousand times, each a little different, and a thousand paragraphs: 30 KB, a million elements
  assert.equal(tangled('<body><p>' + Array.from({ length: 1600 }, (_, i) => `<b id=${i}>`).join('') + '<p>x'.repeat(1600)), true);
});

test('ordinary pages are not taken for one', () => {
  const p = '<p class="a">Some <b>bold</b> words and <i>others</i>, <font color="red">red</font>.</p>\n';
  assert.equal(tangled(fill(p)), false);
  assert.equal(tangled('<font size=2><b>'.repeat(20) + p.repeat(3000)), false, 'an old page that forgets to close a few');
  assert.equal(tangled(`<script>${'for(var i=0;i<n;i++)if(a<b)c=i<i;'.repeat(9000)}</script>${p.repeat(500)}`), false, 'a long script with no > in it');
  assert.equal(tangled(`<img src="data:image/png;base64,${'A'.repeat(HALF_MB)}">`), false);
  for (const d of ['../demo/', '../templates/']) for (const f of (() => { try { return readdirSync(new URL(d, import.meta.url)); } catch { return []; } })().filter(n => n.endsWith('.html'))) {
    assert.equal(tangled(readFileSync(new URL(d + f, import.meta.url), 'utf8')), false, f);
  }
});

test('old pages people did write, with tags left open or closed in odd ways, are read', () => {
  const page = (body) => `<!doctype html><html><head><title>x</title></head><body>${body}</body></html>`;
  assert.equal(tangled(page('<p><b>Question<b> and its answer</p>\n'.repeat(480))), false);
  const row = `<tr>${'<td><font size=2>A word</td>'.repeat(4)}</tr>\n`;
  assert.equal(tangled(page(`<table>${row.repeat(300)}</table>`)), false);
  assert.equal(tangled(page('<p><i class="icon-star" /> A word</p>\n'.repeat(700))), false);
});

test('closing what is not the hostile one does not hide it', () => {
  const many = Array.from({ length: 1500 }, (_, i) => `<b id=${i}>`).join('') + '<i>'.repeat(4) + '<i></i>'.repeat(1500);
  assert.equal(tangled(`${many}${'<p>x'.repeat(1500)}`), true);
});
