/**
 * Every app of apps.json, read as text only: fetched, its changes worked out
 * and checked, and each changed component compared with the old one by a
 * compiler that is not Kiln's (same-code.mjs). Nothing is installed or built.
 *   node scripts/react-apps/read.mjs <empty folder>
 */
import { APPS, changesFor, fetchApp, filesOf } from './lib.mjs';
import { sameCode } from './same-code.mjs';
import { passingParts, tallyReact } from '../../src/react-firstpass.js';

const root = process.argv[2];
let bad = 0, whole = 0, files = 0, strings = 0, total = 0, safe = 0;
for (const app of APPS) {
  const name = `${app.kind} ${app.id}`;
  try {
    await fetchApp(app, `${root}/${app.id}`);
    const all = filesOf(`${root}/${app.id}`);
    const t = tallyReact(all, { passes: passingParts(all) });
    total += t.total; safe += t.safe;
    let wrong = 0, n = 0;
    whole += tallyReact(all, { passes: passingParts(all), pieces: false }).safe;
    for (const pieces of [true, false]) for (const c of changesFor(all, { pieces })) {
      n++;
      const [was, now] = await sameCode(c.path, c.before, c.text, JSON.parse(c.wordsText));
      if (was !== now) { wrong++; const k = [...was].findIndex((x, i) => x !== now[i]); console.log(`  differs: ${c.path}\n    ${was.slice(Math.max(0, k - 60), k + 80)}\n    ${now.slice(Math.max(0, k - 60), k + 80)}`); }
      if (pieces) { files++; strings += c.pieces.length; }
    }
    bad += wrong;
    console.log(`${wrong ? 'FAILED ' : 'ok     '} ${name}: ${n} changes, ${t.safe} of ${t.total} elements`);
  } catch (e) { bad++; console.log(`FAILED  ${name}: ${e.message}`); }
}
console.log(`${files} files, ${strings} strings, ${safe} of ${total} elements (${whole} without pieces); ${bad} wrong`);
process.exit(bad ? 1 : 0);
