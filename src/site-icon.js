/**
 * The site's icon: the small picture in a browser's tab, beside the site's
 * name in a search, and on a phone's home screen.
 *
 * A page names its icon in its head, so a new one is written on every page
 * (src/editor/icon-save.js does that, as one change). Here is what happens to
 * one page: the lines that name an icon are taken out and three of ours stand
 * where the first of them was. Everything else stays byte for byte.
 *
 * Pure text, tested in node (test/site-icon.test.js).
 */
import { parse } from 'parse5';
import { emitAttrValue } from './engine.js';

/** The files one icon is kept as: its name's end, its width, and the line that names it. */
export const ICON_FILES = [
  { px: 48, line: (href) => `<link rel="icon" type="image/png" sizes="48x48" href="${href}" />` },
  { px: 192, line: (href) => `<link rel="icon" type="image/png" sizes="192x192" href="${href}" />` },
  { px: 180, solid: true, line: (href) => `<link rel="apple-touch-icon" href="${href}" />` },   // a phone fills what is see-through with black
];
/** Where a new icon's files go, from the top of the site. `stamp` keeps one from being shown out of a browser's store for another. */
export const iconPath = (stamp, px) => `assets/uploads/site-icon-${stamp}-${px}.png`;

const NAMES_ICON = /(?:^|\s)(?:icon|apple-touch-icon(?:-precomposed)?|mask-icon|fluid-icon)(?:\s|$)/i;
const attr = (n, name) => n?.attrs?.find(a => a.name === name)?.value;
const all = (n, is, out = []) => { if (is(n)) out.push(n); for (const c of n.childNodes || []) all(c, is, out); return out; };

/**
 * How this page writes the address of a file of the site: what stands before
 * `assets/…`. Read off the line that brings Kiln, which works on this page;
 * without one it is worked out from how deep the page lies.
 */
function toTop(doc, rel) {
  for (const s of all(doc, n => n.tagName === 'script')) {
    const m = /^([^?#]*?)assets\/kiln\.js(?:[?#]|$)/.exec(attr(s, 'src') || '');
    if (m && !/["'<>\s]/.test(m[1])) return m[1];
  }
  return '../'.repeat(String(rel).split('/').length - 1);
}

/**
 * The page with this icon, the same text when it has it, or null when the page
 * has no head to write it in. `rel` is the page's path from the top of the
 * site, `stamp` names the icon's files (iconPath).
 */
export function withIcon(html, { rel, stamp }) {
  const raw = String(html ?? ''), doc = parse(raw, { sourceCodeLocationInfo: true });
  const head = all(doc, n => n.tagName === 'head')[0]?.sourceCodeLocation;
  if (!head?.startTag) return null;
  const old = all(doc, n => n.tagName === 'link' && NAMES_ICON.test(attr(n, 'rel') || '') && n.sourceCodeLocation);
  const top = toTop(doc, rel), eol = /\r\n/.test(raw) ? '\r\n' : '\n';
  const id = old.map(n => attr(n, 'id')).find(Boolean);   // a script of the page may ask for it by name
  const lines = ICON_FILES.map(({ px, line }, i) => { const l = line(top + iconPath(stamp, px)); return !i && id ? l.replace('<link ', () => `<link id="${emitAttrValue(id, '"')}" `) : l; });
  const title = all(doc, n => n.tagName === 'title').find(n => n.sourceCodeLocation?.endTag && n.sourceCodeLocation.startOffset < (head.endOffset ?? Infinity));
  const cuts = old.map((n) => {
    const { startOffset, endOffset } = n.sourceCodeLocation;
    const before = /(?:\r?\n)?[ \t]*$/.exec(raw.slice(0, startOffset))[0], alone = /^[ \t]*(?:\r?\n|$)/.test(raw.slice(endOffset));
    return { start: startOffset - (alone ? before.length : 0), end: endOffset, lead: alone && /\n/.test(before) ? before : '' };
  }).sort((a, b) => a.start - b.start);
  const first = cuts[0], at = first ? first.start : title?.sourceCodeLocation.endOffset ?? head.startTag.endOffset;
  const lead = first ? first.lead : `${eol}  `;
  let out = raw.slice(0, at) + lines.map(l => lead + l).join(''), from = first ? first.end : at;
  for (const c of cuts.slice(1)) { out += raw.slice(from, c.start); from = Math.max(from, c.end); }
  return out + raw.slice(from);
}
