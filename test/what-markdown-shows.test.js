/**
 * Words that look like Markdown are written so that they show as typed: read back, they are the same words.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as md from '../src/adapters/markdown.js';

const show = (text, opts) => md.textOf(md.parseInline(text, opts));

test('a line that begins with a number and a dot keeps no backslash', () => {
  for (const typed of ['1. Call us', '2) Then wait', '2026. A good year', '12.', '# Not a heading', '- Not a list', '+ plus', '> said']) {
    const written = md.escapeText(typed, { lineStart: true });
    assert.equal(show(written), typed, written);
    assert.equal(md.markdownBlocks(written).length, 1);
    assert.equal(md.markdownBlocks(written)[0].type ?? md.markdownBlocks(written)[0].kind, md.markdownBlocks('Plain words')[0].type ?? md.markdownBlocks('Plain words')[0].kind, `${written} is still a paragraph`);
  }
  assert.equal(md.escapeText('1. Call us', { lineStart: true }), '1\\. Call us');
  assert.equal(md.escapeText('1.5 hours', { lineStart: true }), '1.5 hours');
});
