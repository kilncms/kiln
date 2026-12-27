// The part of the copier that watches what moves runs in the page and takes its helpers from the part that looks at
// what shows (visible.mjs, `help`). On 2026-12-27 one was renamed there and not here: every slider stopped coming
// across, and the report said "for want of time". The browser tests saw it; this one needs no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../cli/${name}`, import.meta.url), 'utf8');
const names = (text) => text.split(',').map((x) => x.split(':')[0].trim()).filter(Boolean);

test('every helper that moves.mjs takes from the page is one that visible.mjs puts there', () => {
  const visible = read('visible.mjs'), moves = read('moves.mjs');
  const given = names(/\bhelp: \{([^}]+)\}/.exec(visible)[1]);
  const taken = names(/, \{([^{}]+)\} = S\.help;/.exec(moves)[1]);
  assert.ok(taken.length >= 5);
  for (const name of taken) assert.ok(given.includes(name), `${name} is not in help`);
  const seen = new Set(names(/window\.__kilnSeen = \{([\s\S]*?)help:/.exec(visible)[1]).concat('help'));
  for (const file of ['moves.mjs', 'visible.mjs']) for (const [, name] of read(file).matchAll(/window\.__kilnSeen\.(\w+)/g)) assert.ok(seen.has(name), `${name} (${file}) is not on __kilnSeen`);
  const does = new Set(names(/window\.__kilnMoves = \{([\s\S]*?)\};/.exec(moves)[1]));
  for (const [, name] of visible.matchAll(/window\.__kilnMoves\.(\w+)/g)) assert.ok(does.has(name), `${name} is not on __kilnMoves`);
});
