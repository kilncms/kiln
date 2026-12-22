/**
 * The names a piece of a page's HTML is marked with, and new names for them
 * where a page has them already: what a section that is added to a page needs,
 * whether it comes from the block library (blocks.js) or is a copy of one the
 * site has (own-sections.js). Pure, and tested in node (test/blocks.test.js).
 */

// data-cms / -repeat / -menu / -list attributes and their key values. The
// leading [\s"'] capture stands in for a lookbehind (older Safari can't parse
// lookbehind — a bad regex LITERAL would break the whole editor at load).
// data-cms-attr / data-cms-plain deliberately don't match: -attr's value is an
// attribute NAME, -plain is a bare flag.
const CMS_KEY_RE = /([\s"'])(data-cms(?:-repeat|-menu|-list)?)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

/** Distinct data-cms(-repeat/-menu/-list) key values used in an HTML snippet. */
export function collectCmsKeys(html) {
  const keys = new Set();
  for (const m of String(html ?? '').matchAll(CMS_KEY_RE)) {
    const v = (m[4] ?? m[5] ?? m[6] ?? '').trim();
    if (v) keys.add(v);
  }
  return keys;
}

/**
 * Rename any block key that collides with `taken` (the page's keys + keys in
 * already-pending inserts) to `key_2`, `key_3`, … A key repeated INSIDE the
 * block (cards in a repeat share their field names) renames consistently to
 * the same new name. Returns { html, renames: Map<old, new> }.
 */
export function uniquifyCmsKeys(html, taken) {
  const src = String(html ?? '');
  const takenSet = new Set(taken || []);
  const own = collectCmsKeys(src);
  const used = new Set([...takenSet, ...own]);   // renames must dodge both worlds
  const renames = new Map();
  for (const k of own) {
    if (!takenSet.has(k)) continue;
    let n = 2, next = `${k}_${n}`;
    while (used.has(next)) next = `${k}_${++n}`;
    used.add(next);
    renames.set(k, next);
  }
  if (!renames.size) return { html: src, renames };
  const out = src.replace(CMS_KEY_RE, (full, pre, attr, _q, dq, sq, uq) => {
    const v = (dq ?? sq ?? uq ?? '').trim();
    const r = renames.get(v);
    if (!r) return full;
    const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '"';
    return `${pre}${attr}=${quote}${r}${quote}`;
  });
  return { html: out, renames };
}
