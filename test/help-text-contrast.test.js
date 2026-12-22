import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

/** The contrast of two colors, as WCAG counts it. */
const light = (hex) => { const [r, g, b] = hex.match(/../g).map(h => parseInt(h, 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const long = (c) => (c.length === 3 ? [...c].map(x => x + x).join('') : c);

// The rules whose words stand on one of the editor's dark surfaces: its menu, bars, toolbar, search and guide.
const DARK = /^(?:#kiln-(?:fab|topbar|toolbar|undo|previewbar|pickbar|guide|publish|status|notice|update|sandbox|cmt-hint)|\.kiln-(?:user|fab|tb|guide|pal|btn-ghost|status|brand|sbx|item-ctl|srcfail)|@)/;
const SIGN = '.kiln-ps-warn-mark';   // a sign beside words that say the same

test('the editor\'s words on white can be read: at least 4.5 to 1', () => {
  const dir = new URL('../src/editor/', import.meta.url), pale = [];
  let seen = 0;
  for (const f of readdirSync(dir).filter(n => n.endsWith('.js'))) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    for (const [, names, rule] of text.matchAll(/^([.#@][^{}\n]*)\{([^{}]*)\}/gm)) {
      const color = /(?:^|;)\s*color:#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(rule)?.[1];
      if (!color || DARK.test(names) || names.includes(':disabled') || names === SIGN) continue;
      const under = /(?:^|;)\s*background:[^;]*#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(rule)?.[1];
      if (/background:/.test(rule) && !under) continue;   // on a color of its own that is named elsewhere
      seen++;
      const c = contrast(long(color), long(under || 'ffffff'));
      if (c < 4.5) pale.push(`${f} ${names} ${c.toFixed(2)}`);
    }
  }
  assert.ok(seen > 40, `rules read: ${seen}`);
  assert.deepEqual(pale, []);
});
