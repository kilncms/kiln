import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlockManifest, blockTitleFromPath, collectCmsKeys, uniquifyCmsKeys, nearGaps, yieldsTo, clearOf, toShow } from '../src/editor/blocks.js';
import { readFileSync } from 'node:fs';
import { indexHtml, insertAfterNthTag } from '../src/engine.js';

// ─── parseBlockManifest ──────────────────────────────────────────────────────

test('parseBlockManifest: first-line manifest names the block and is stripped', () => {
  const src = '<!-- kiln-block: {"title":"Hero with photo","description":"Big image, headline."} -->\n<section><h1 data-cms="hero">Hi</h1></section>';
  const b = parseBlockManifest(src);
  assert.equal(b.title, 'Hero with photo');
  assert.equal(b.description, 'Big image, headline.');
  assert.equal(b.html, '<section><h1 data-cms="hero">Hi</h1></section>');
});

test('parseBlockManifest: no manifest → nulls, html untouched', () => {
  const src = '<section>plain</section>';
  const b = parseBlockManifest(src);
  assert.equal(b.title, null);
  assert.equal(b.description, null);
  assert.equal(b.html, src);
});

test('parseBlockManifest: broken JSON still strips the comment, yields no title', () => {
  const b = parseBlockManifest('<!-- kiln-block: {title: nope} -->\n<section>x</section>');
  assert.equal(b.title, null);
  assert.equal(b.html, '<section>x</section>');
});

test('parseBlockManifest: a kiln-block comment NOT on the first line is content, not manifest', () => {
  const src = '<section>x</section>\n<!-- kiln-block: {"title":"Late"} -->';
  const b = parseBlockManifest(src);
  assert.equal(b.title, null);
  assert.equal(b.html, src);
});

test('parseBlockManifest: BOM and leading spaces before the manifest are tolerated', () => {
  const b = parseBlockManifest('﻿  <!-- kiln-block: {"title":"T"} -->\r\n<section>x</section>');
  assert.equal(b.title, 'T');
  assert.equal(b.html, '<section>x</section>');
});

// ─── blockTitleFromPath ──────────────────────────────────────────────────────

test('blockTitleFromPath: humanizes the filename', () => {
  assert.equal(blockTitleFromPath('_blocks/feature-cards.html'), 'Feature cards');
  assert.equal(blockTitleFromPath('_blocks/photo_strip.html'), 'Photo strip');
  assert.equal(blockTitleFromPath('hero.html'), 'Hero');
  assert.equal(blockTitleFromPath('_blocks/two--column__text.html'), 'Two column text');
});

// ─── collectCmsKeys ──────────────────────────────────────────────────────────

test('collectCmsKeys: finds data-cms, -repeat, -menu, -list; ignores -attr and -plain', () => {
  const html = `<section data-cms-repeat="cards" data-kiln-gallery>
    <h3 data-cms="card_title">A</h3>
    <img data-cms="pic" data-cms-attr="src" src="x.jpg">
    <span data-cms='single_quoted' data-cms-plain>text</span>
    <nav data-cms-menu="main"></nav>
    <div data-cms-list="post_list"></div>
  </section>`;
  const keys = collectCmsKeys(html);
  assert.deepEqual([...keys].sort(), ['card_title', 'cards', 'main', 'pic', 'post_list', 'single_quoted']);
  assert.equal(keys.has('src'), false);   // data-cms-attr's value is an attr NAME, never a key
});

test('collectCmsKeys: dedupes repeated keys and reads unquoted values', () => {
  const keys = collectCmsKeys('<div data-cms=one></div><p data-cms="one"></p><p data-cms="two"></p>');
  assert.deepEqual([...keys].sort(), ['one', 'two']);
});

// ─── uniquifyCmsKeys ─────────────────────────────────────────────────────────

test('uniquifyCmsKeys: no collision → unchanged', () => {
  const html = '<section><h2 data-cms="fresh">x</h2></section>';
  const out = uniquifyCmsKeys(html, new Set(['other']));
  assert.equal(out.html, html);
  assert.equal(out.renames.size, 0);
});

test('uniquifyCmsKeys: colliding keys get _2 (then _3…) suffixes', () => {
  const out = uniquifyCmsKeys('<h2 data-cms="title">x</h2>', new Set(['title', 'title_2']));
  assert.equal(out.renames.get('title'), 'title_3');
  assert.equal(out.html, '<h2 data-cms="title_3">x</h2>');
});

test('uniquifyCmsKeys: a key repeated inside the block renames consistently', () => {
  const html = '<div data-cms-repeat="cards"><h3 data-cms="card_t">A</h3><h3 data-cms="card_t">B</h3></div>';
  const out = uniquifyCmsKeys(html, new Set(['cards', 'card_t']));
  assert.equal(out.renames.get('cards'), 'cards_2');
  assert.equal(out.renames.get('card_t'), 'card_t_2');
  assert.equal(out.html,
    '<div data-cms-repeat="cards_2"><h3 data-cms="card_t_2">A</h3><h3 data-cms="card_t_2">B</h3></div>');
});

test('uniquifyCmsKeys: covers -repeat, -menu and -list; leaves data-cms-attr alone', () => {
  const html = '<nav data-cms-menu="main"></nav><div data-cms-list="posts"></div>'
    + '<img data-cms="img" data-cms-attr="src">';
  const out = uniquifyCmsKeys(html, new Set(['main', 'posts', 'img']));
  assert.equal(out.html,
    '<nav data-cms-menu="main_2"></nav><div data-cms-list="posts_2"></div>'
    + '<img data-cms="img_2" data-cms-attr="src">');
});

test('uniquifyCmsKeys: a rename never collides with another key already in the block', () => {
  // "a" collides with the page; "a_2" is already used INSIDE the block → a → a_3.
  const html = '<p data-cms="a">x</p><p data-cms="a_2">y</p>';
  const out = uniquifyCmsKeys(html, new Set(['a']));
  assert.equal(out.renames.get('a'), 'a_3');
  assert.equal(out.html, '<p data-cms="a_3">x</p><p data-cms="a_2">y</p>');
});

test('uniquifyCmsKeys: preserves single quotes and quotes bare values', () => {
  const out = uniquifyCmsKeys("<p data-cms='k'>x</p><p data-cms=k>y</p>", new Set(['k']));
  assert.equal(out.html, `<p data-cms='k_2'>x</p><p data-cms="k_2">y</p>`);
});

// A block as KILN_PROMPT.md writes one.
const EXAMPLE_BLOCK = `<!-- kiln-block: {"title":"Feature cards","description":"A heading with three editable cards."} -->
<section class="features">
  <h2 data-cms="cards_title">Why choose us</h2>
  <div class="card-grid" data-cms-repeat="cards">
    <div class="card"><h3 data-cms="card_title">Fast</h3><p data-cms="card_body">Words</p></div>
    <div class="card"><h3 data-cms="card_title">Friendly</h3><p data-cms="card_body">Words</p></div>
  </div>
</section>`;

// ─── the whole staging pipeline, minus the DOM ───────────────────────────────

test('uniquified block splices into a page via insertAfterNthTag and indexes cleanly', () => {
  const page = '<html><body><main><section id="hero"><h1 data-cms="cards_title">Hi</h1></section></main></body></html>';
  const taken = new Set(indexHtml(page).fields.keys());        // { cards_title }
  const { html } = uniquifyCmsKeys(parseBlockManifest(EXAMPLE_BLOCK).html, taken);
  const out = insertAfterNthTag(page, 'section', 0, '\n' + html.trim() + '\n');
  const { fields, warnings } = indexHtml(out);
  assert.equal(fields.get('cards_title').key, 'cards_title');  // the page's own key survives
  assert.equal(fields.get('cards_title_2').tag, 'h2');         // the block's renamed heading
  assert.equal(fields.get('cards').kind, 'repeat');            // the repeat container arrives intact
  assert.equal(warnings.length, 0);                            // no duplicate-key warnings
});

// ─── section dividers: where they show, and what they give way to ────────────

test('blocks: on a phone only the dividers around the touched section show', () => {
  // dividers are numbered by the section they follow; the last is the end of the page
  assert.deepEqual(nearGaps(5, 2), [1, 2], 'the one above and the one below');
  assert.deepEqual(nearGaps(5, 0), [0], 'the first section has nothing above it');
  assert.deepEqual(nearGaps(5, 4), [3, 4], 'the last section keeps the end-of-page slot');
  assert.deepEqual(nearGaps(1, 0), [0]);
  assert.deepEqual(nearGaps(5, -1), [], 'nothing touched yet: no dividers');
  assert.deepEqual(nearGaps(5, 9), []);
  const css = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.ok(css.includes('.kiln-block-gap{opacity:0;pointer-events:none;height:44px}'), 'hidden by default at phone size');
  assert.ok(css.includes('.kiln-block-gap.kiln-gap-near{opacity:1;pointer-events:auto}'));
});

test('blocks: a divider gives way to the Undo, Redo and Publish row, the pencil and the demo banner', () => {
  const row = { top: 700, bottom: 744 }, pencil = { top: 760, bottom: 816 };
  assert.equal(yieldsTo({ top: 690, bottom: 734 }, [row, pencil]), true, 'runs into the row');
  assert.equal(yieldsTo({ top: 750, bottom: 794 }, [row, pencil]), true, 'runs into the pencil');
  assert.equal(yieldsTo({ top: 640, bottom: 684 }, [row, pencil]), false, 'clear above, with air to spare');
  assert.equal(yieldsTo({ top: 650, bottom: 696 }, [row, pencil]), true, 'closer than the 6 px of air');
  assert.equal(yieldsTo({ top: 300, bottom: 344 }, []), false, 'nothing held: nothing to give way to');
  assert.equal(yieldsTo({ top: 300, bottom: 344 }, [null, { top: 0, bottom: 0 }]), false, 'a control that is not showing holds nothing');
  const css = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.ok(css.includes('.kiln-block-gap.kiln-gap-yield{visibility:hidden;pointer-events:none}'));
  assert.match(css, /heldBoxes: \(\) => \['#kiln-quick', '#kiln-fab', '#kiln-sandbox-banner'/);
});

test('a tap on a part of one line opens the part: no divider comes up over the words that were touched', () => {
  // measured on a new page at 390 px: the heading's section ends at 217, its divider is 44 px high, the text is one line
  const boxes = [{ top: 195, bottom: 239 }, { top: 287, bottom: 331 }], words = { top: 217, bottom: 247 };
  assert.deepEqual(clearOf(nearGaps(2, 1), boxes, words), [1], 'the one below the text still shows');
  assert.deepEqual(clearOf([0, 1], boxes, { top: 239, bottom: 287 }), [0, 1], 'words that only touch a divider are not under it');
});

test('a small picture of a slider shows the slide that is up, and what waits to fade in is shown', () => {
  const stage = {}, box = (left, top, w = 600, h = 200) => ({ left, top, right: left + w, bottom: top + h });
  const part = (name, hidden, laid, { classes = ['review'], tag = 'DIV', of = stage, drawn = laid } = {}) => ({ name, hidden, laid, drawn, of, sort: { tag, classes } });
  const shown = (...parts) => toShow(parts).map(p => p.name);
  // nine reviews in one place, the second is up
  assert.deepEqual(shown(...Array.from({ length: 9 }, (_, i) => part(i, i !== 1, box(0, 0), { classes: i === 1 ? ['review', 'active'] : ['review'], drawn: box(0, i === 1 ? 0 : 14) }))), []);
  assert.deepEqual(shown(part('a', true, box(0, 0)), part('b', true, box(0, 0)), part('c', true, box(0, 0))), ['a'], 'none is up: the first');
  // slides in a row, each moved back over the first
  assert.deepEqual(shown(part('a', false, box(0, 0)), part('b', true, box(600, 0), { drawn: box(0, 0) }), part('c', true, box(1200, 0), { drawn: box(0, 0) })), []);
  // lines and cards that wait: one under the other, side by side, and drawn a little lower than they will be
  assert.deepEqual(shown(part('a', false, box(0, 0, 600, 24)), part('b', true, box(0, 24, 600, 24), { drawn: box(0, 48, 600, 24) }), part('c', false, box(0, 48, 600, 24))), ['b']);
  assert.deepEqual(shown(part('a', true, box(0, 0, 200)), part('b', true, box(210, 0, 200)), part('c', true, box(420, 0, 200))), ['a', 'b', 'c']);
  // words that fade in over a picture are not a slide of it
  assert.deepEqual(shown(part('photo', false, box(0, 0), { tag: 'IMG', classes: [] }), part('words', true, box(0, 0), { classes: ['over'] })), ['words']);
  assert.deepEqual(shown(part('photo', false, box(0, 0), { classes: ['bg'] }), part('words', true, box(0, 0), { classes: ['over'] })), ['words']);
});
