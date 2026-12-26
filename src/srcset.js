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

/** The list with every address put through `move(address, when)`; everything around them is kept as it was. */
export function inSrcset(value, move) {
  const s = String(value);
  let out = '', i = 0;
  while (i < s.length) {
    const lead = /^[\s,]*/.exec(s.slice(i))[0];
    out += lead; i += lead.length;
    const m = /^\S+/.exec(s.slice(i));
    if (!m) break;
    const tail = /,*$/.exec(m[0])[0], url = m[0].slice(0, m[0].length - tail.length);
    out += move(url, tail ? '' : /^[^,]*/.exec(s.slice(i + url.length))[0].trim()); i += url.length;
    if (tail) continue;
    const when = /^[^,]*/.exec(s.slice(i))[0];
    out += when; i += when.length;
  }
  return out;
}

/** The address of the widest file in a list that says widths, or ''. */
export function widest(value) {
  let best = '', most = 0;
  inSrcset(value, (u, when) => { const w = Number(/^(\d+)w$/.exec(when)?.[1]) || 0; if (w > most) { most = w; best = u; } return u; });
  return best;
}

/** The addresses in the list, in order. */
export function srcsetUrls(value) {
  const urls = [];
  inSrcset(value, (u) => { urls.push(u); return u; });
  return urls;
}

/**
 * The list without the files that are only for screens sharper than `most`
 * times an ordinary one. Wix lists every picture five times, up to 5x: three
 * quarters and more of all that a copy of such a site weighs, for a
 * difference nobody sees at arm's length. The sharpest one that is left is
 * what such a screen takes. A list with nothing between 1x and `most` keeps
 * its next sharper file, and one that goes by width (640w) is kept whole.
 */
export function sharpEnough(value, most = 2) {
  const entries = [];
  const s = String(value);
  let i = 0;
  while (i < s.length) {
    i += /^[\s,]*/.exec(s.slice(i))[0].length;
    const m = /^\S+/.exec(s.slice(i));
    if (!m) break;
    const tail = /,*$/.exec(m[0])[0], url = m[0].slice(0, m[0].length - tail.length);
    i += m[0].length;
    const when = tail ? '' : /^[^,]*/.exec(s.slice(i))[0];
    i += when.length;
    entries.push({ url, when: when.trim(), x: when.trim() === '' ? 1 : /^\d*\.?\d+x$/i.test(when.trim()) ? parseFloat(when) : null });
  }
  if (entries.some(e => e.x === null) || !entries.some(e => e.x > most)) return s;
  const limit = entries.some(e => e.x > 1 && e.x <= most) ? most : Math.min(...entries.filter(e => e.x > most).map(e => e.x));
  return entries.filter(e => e.x <= limit).map(e => (e.when ? `${e.url} ${e.when}` : e.url)).join(', ');
}
