/**
 * The old page and its copy side by side (`kiln rescue --pictures=<folder>`):
 * for the pages that came out most unlike the original, two small pictures
 * each, for the one who has to look at them. visible.mjs compares the pages
 * and takes the pictures; here is which pages, and where the files go.
 *
 *   <folder>/0-old.jpg, 0-new.jpg, 1-old.jpg …   0 is the most different page
 *   <folder>/pictures.json                       [{ n, page }], page its path in the copy
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { apart } from './visible.mjs';

export const MOST_PAIRS = 6;                     // and the home page, when it is not among them
const PAGE = /^\/(?!\/)[^\s\\\x00-\x1f\x7f]{0,199}$/;   // a path of the site itself, as Kiln's service takes it

/** The pages to show, most different first, and the home page always. `pages`: compareAll's. A page that was not compared is not among them. */
export function pagesToShow(pages) {
  const all = [...pages].filter(p => p.checked && PAGE.test(p.href)).sort((a, b) => apart(b) - apart(a));
  const out = all.filter(p => apart(p) > 0).slice(0, MOST_PAIRS), home = all.find(p => p.href === '/');
  return home && !out.includes(home) ? [...out, home] : out;
}

/**
 * Takes the pictures and writes them. `list`: [{ href, url }] in their order;
 * `picture`: the checker's. Both pages of a pair are opened at once, and a pair
 * of which one did not come is left out. No pair is begun after `until`, and
 * none is waited for much longer. Answers how many there are.
 */
export async function takePairs({ list, dir, picture, until = Infinity, now = Date.now }) {
  mkdirSync(dir, { recursive: true });
  const taken = [];
  for (const { href, url } of list) {
    if (now() > until) break;
    const [old, copy] = await Promise.all([{ url }, { href }].map(p => picture(p).catch(() => null)));
    if (!old || !copy) continue;
    const n = taken.length;
    writeFileSync(path.join(dir, `${n}-old.jpg`), old);
    writeFileSync(path.join(dir, `${n}-new.jpg`), copy);
    taken.push({ n, page: href });
  }
  writeFileSync(path.join(dir, 'pictures.json'), JSON.stringify(taken));
  return taken.length;
}
