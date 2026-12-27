/**
 * What the Theme panel writes into a style sheet that every page shares: only a value that stands on its own, and only
 * the site's own setting, never the one for a dark mode or a small screen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wholeValue, applyTokenEdits, discoverTokens } from '../src/editor/theme.js';

test('a bracket or a quote left open is no value: it would take the rest of the sheet along', () => {
  for (const v of ['rgb(200, 20, 30', 'oklch(0.7 0.1', '"Fraunces', "'Lora", 'red; } body { display: none', 'red}', '{', 'calc(1rem + (2px)', '1rem)', '[a)', 'red /* note', '*/ red', 'red\\', '#fff !important', '', '  ']) {
    assert.equal(wholeValue(v), false, v);
  }
  for (const v of ['#b5532d', 'rgb(200, 20, 30)', 'oklch(0.7 0.1 40)', 'clamp(1rem, calc(1rem + 2vw), 3rem)', '"Fraunces", Georgia, serif', "'It\\'s', serif", '"a;b{", serif', 'var(--accent)', '0 1px 2px rgba(0,0,0,.2)', '1.6']) {
    assert.equal(wholeValue(v), true, v);
  }
});

test('such a value never reaches the file, whoever asks', () => {
  const css = ':root{--accent:#112233;--space:1rem}body{color:var(--accent)}';
  const [accent] = discoverTokens(css);
  assert.throws(() => applyTokenEdits(css, [{ ...accent, newValue: 'rgb(200, 20, 30' }]), /--accent/);
  assert.equal(applyTokenEdits(css, [{ ...accent, newValue: 'rgb(200, 20, 30)' }]).css, css.replace('#112233', 'rgb(200, 20, 30)'));
});

test('a setting inside a dark mode, a small screen or a @supports is told from the site’s own', () => {
  const css = ':root { --bg: #fff; --gap: 2rem }\n@media (prefers-color-scheme: dark) { :root { --bg: #111 } }\n@media (max-width: 600px) { :root { --gap: 1rem } p { margin: 0 } }\n@layer base { :root { --ink: #222 } }\n:root { --late: 1px }';
  assert.deepEqual(discoverTokens(css).map(t => [t.name, t.value, !!t.conditional]),
    [['--bg', '#fff', false], ['--gap', '2rem', false], ['--bg', '#111', true], ['--gap', '1rem', true], ['--ink', '#222', false], ['--late', '1px', false]]);
  const panel = readFileSync(new URL('../src/editor/theme.js', import.meta.url), 'utf8');
  assert.match(panel, /for \(const t of sheet\.tokens\) if \(!t\.conditional\) map\.set/);
  assert.match(panel, /discoverTokens\(text, path\)\.filter\(t => !t\.conditional\)/, 'nor after somebody else changed the sheet');
});
