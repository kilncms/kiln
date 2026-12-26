/**
 * Pictures and links of a try-out app (make.mjs), in a browser: the build as it is shows the pictures its code brings,
 * the one with other addresses shows those, every picture is really there, and React reports nothing.
 *   node scripts/react-try/addresses.mjs <folder> [desk|phone]
 */
import { serve, world, ORIGIN } from './lib.mjs';
import { ADDRESSES } from './shelf.mjs';

const [folder, size = 'desk'] = process.argv.slice(2);
const w = await world(folder, size);
for (const [name, n] of [['build-old', 1], ['build-addresses', 2]]) {
  const server = await serve(folder, name);
  try {
    const o = await w.person(null);
    await o.page.goto(ORIGIN, { waitUntil: 'networkidle' });
    const seen = await o.page.evaluate(() => {
      const s = document.querySelector('.shelf'), at = (e, a) => e.getAttribute(a);
      return { pictures: [...s.querySelectorAll('img')].map(i => ({ src: at(i, 'src'), alt: at(i, 'alt'), mark: at(i, 'data-kiln-attrs'), there: i.complete && i.naturalWidth })), links: [...s.querySelectorAll('a')].map(a => ({ href: at(a, 'href'), mark: at(a, 'data-kiln-attrs') })) };
    });
    const v = Object.fromEntries(ADDRESSES.map(a => [a[0], a[n]])), is = (i, want) => (want ? i.src === want : /loaf[^/]*\.png$/.test(decodeURIComponent(i.src)));
    const src = [v['/img/src'], v['/img_2/src'], v['/shelf/0/photo/src'], v['/shelf/1/photo/src']];
    w.check(`${name}: the pictures are the ones named`, seen.pictures.length === 4 && seen.pictures.every((p, i) => is(p, src[i])), JSON.stringify(seen.pictures));
    w.check(`${name}: each picture is there`, seen.pictures.every(p => p.there === 120), JSON.stringify(seen.pictures.map(p => p.there)));
    w.check(`${name}: the descriptions`, JSON.stringify(seen.pictures.map(p => p.alt)) === JSON.stringify([v['/img/alt'], v['/img_2/alt'], '', '']), JSON.stringify(seen.pictures.map(p => p.alt)));
    w.check(`${name}: the links`, JSON.stringify(seen.links.map(l => l.href)) === JSON.stringify(['/linkTo/href', '/linkTo_2/href', '/shelf/0/url/href', '/shelf/1/url/href'].map(p => v[p])), JSON.stringify(seen.links));
    w.check(`${name}: each is marked, in a list with its own number`, [...seen.pictures, ...seen.links].every(x => x.mark) && /=\/shelf\/1\/photo\/src(?: |$)/.test(seen.pictures[3].mark) && /=\/shelf\/1\/url\/href$/.test(seen.links[3].mark), JSON.stringify([...seen.pictures, ...seen.links].map(x => x.mark)));
    w.check(`${name}: no console error, no hydration warning`, o.errors.length === 0, o.errors.join(' | '));
  } finally { await server.stop(); }
}
await w.close();
console.log(w.bad() ? `${w.bad()} failed` : 'all well');
process.exit(w.bad() ? 1 : 0);
