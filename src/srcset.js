/**
 * A picture's list of files (`srcset`), read the way a browser reads it.
 *
 * The list is separated by commas, and a comma may just as well be part of an
 * address: Wix writes the size of a picture into it
 * (…/v1/fill/w_640,h_480,q_80/menu.jpg 1x), and so do other picture services.
 * Cut at every comma, such an address falls to pieces, none of them a file.
 * The rule browsers follow: an address runs until the next space, only commas
 * at its very end close the entry, and what stands between the address and the
 * next comma says when that file is used (1x, 640w).
 *
 * One reader for the copier (cli/rescue.mjs) and the editor
 * (page-from-page.js).
 */

/** The list with every address put through `move`; everything around them is kept as it was. */
export function inSrcset(value, move) {
  const s = String(value);
  let out = '', i = 0;
  while (i < s.length) {
    const lead = /^[\s,]*/.exec(s.slice(i))[0];
    out += lead; i += lead.length;
    const m = /^\S+/.exec(s.slice(i));
    if (!m) break;
    const tail = /,*$/.exec(m[0])[0], url = m[0].slice(0, m[0].length - tail.length);
    out += move(url); i += url.length;
    if (tail) continue;
    const when = /^[^,]*/.exec(s.slice(i))[0];
    out += when; i += when.length;
  }
  return out;
}

/** The addresses in the list, in order. */
export function srcsetUrls(value) {
  const urls = [];
  inSrcset(value, (u) => { urls.push(u); return u; });
  return urls;
}
