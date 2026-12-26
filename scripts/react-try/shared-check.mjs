/**
 * The list two components of a try-out app share (shared.mjs), in a browser: in the build as it is and in the one with
 * other words, every marked element shows what the words file holds at its place, the same field in both components has
 * the same place, and the owner's typing goes there.
 *   node scripts/react-try/shared-check.mjs <folder make.mjs filled> [desk|phone]
 */
import { serve, world, step, ORIGIN } from './lib.mjs';
import { SHARED, sharedWords } from './shared.mjs';

const [folder, size = 'desk'] = process.argv.slice(2);
const w = await world(folder, size), { kind, words } = w.app, file = sharedWords(kind), check = w.check;
/** Every marked element of the breads: its place, and what a visitor sees. */
const look = (page) => page.evaluate(() => [...document.querySelectorAll('.breads [data-kiln-source], .breads [data-kiln-attrs], main.bread [data-kiln-source]')].map(e => ({
  tag: e.localName, ref: e.dataset.kilnSource || e.dataset.kilnAttrs.replace('#src=', '#'), says: e.localName === 'img' ? e.getAttribute('src') : e.textContent, there: e.localName !== 'img' || (e.complete && e.naturalWidth > 0) })));
for (const [name, n] of [['build-old', 1], ['build-addresses', 2]]) {
  const now = JSON.parse(words[file]), server = await serve(folder, name);
  for (const s of SHARED(kind)) { const p = s[0].slice(1).split('/'), last = p.pop(); p.reduce((v, k) => v[k], now)[last] = s[n]; }
  const right = (all) => all.filter(x => x.ref.startsWith(`${file}#`)).every(x => { const v = x.ref.split('#')[1].slice(1).split('/').reduce((o, k) => o?.[k], now); return x.there && (v === '' && x.tag === 'img' ? /loaf[^/]*\.png$/.test(x.says) : v === x.says); });
  const at = (all, tag, p) => all.some(x => x.tag === tag && x.ref === `${file}#${p}`);
  try {
    await step(w, name, async () => {
      const v = await w.person(null);
      await v.page.goto(ORIGIN, { waitUntil: 'networkidle' });
      const picture = async () => { await v.page.locator('.bread img').scrollIntoViewIfNeeded(); await v.page.waitForTimeout(500); };
      await picture();
      let all = await look(v.page);
      const own = all.filter(x => x.ref.startsWith(`${file}#`));
      check(`${name}: every place holds what is shown there`, own.length === 13 && right(all), JSON.stringify(all));
      check(`${name}: the list and the page of one bread name the same place`, at(all, 'span', '/breads/1/name') && at(all, 'h3', '/breads/1/name') && at(all, 'p', '/breads/1/text') && at(all, 'li', '/breads/1/days/0'), JSON.stringify(own.map(x => x.ref)));
      check(`${name}: a filtered list keeps its own numbers`, at(all, 'p', '/breads/2/text'));
      await v.press(v.page.locator('#show-white'));
      await picture();
      all = await look(v.page);
      check(`${name}: another bread chosen, other places`, at(all, 'h3', '/breads/0/name') && at(all, 'img', '/breads/0/photo/src') && at(all, 'li', '/breads/0/days/1') && right(all), JSON.stringify(all));
      if (kind === 'start') {
        await v.page.goto(new URL('/breads/seed', ORIGIN).href, { waitUntil: 'networkidle' });
        all = await look(v.page);
        check(`${name}: a page made by a route's loader names them too`, at(all, 'h1', '/breads/1/name') && at(all, 'p', '/breads/1/text') && right(all), JSON.stringify(all));
        check(`${name}: and the title says the words`, (await v.page.title()).startsWith(now.breads[1].name), await v.page.title());
      }
      check(`${name}: no console error, no hydration warning`, v.errors.length === 0, v.errors.join(' | '));
      await v.close();
    });
    if (n === 1) await step(w, 'the owner', async () => {
      const o = await w.person('owner'), ref = `${file}#/bakery/contact/hours`, both = `${file}#/breads/1/text`;
      await o.go('/');
      await o.page.waitForTimeout(1200);
      await o.retype(ref, 'Open from five');
      const s = await o.shows(ref);
      check('the owner: typed into a text of the shared list', s?.text === 'Open from five' && s.staged, JSON.stringify(s));
      await o.retype(both, 'Seeds, and more seeds.');
      await o.publish();
      const sent = o.worker.commits.flatMap(c => c.edits.map(e => `${c.file}#${e.pointer} = ${e.value}`)).sort();
      check('the owner: Publish writes to the one words file', JSON.stringify(sent) === JSON.stringify([`${both} = Seeds, and more seeds.`, `${ref} = Open from five`].sort()), JSON.stringify(sent));
      check('the owner: no console error', o.errors.length === 0, o.errors.join(' | '));
      await o.shot('shared');
    });
  } finally { await server.stop(); }
}
await w.close();
console.log(w.bad() ? `${w.bad()} failed` : 'all well');
process.exit(w.bad() ? 1 : 0);
