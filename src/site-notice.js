/**
 * A notice on every page: one short line at the top of the site ("Closed
 * December 24 to January 2"), with an optional link and an optional last day.
 *
 * It is written into each page's own file, as ordinary HTML with its look in
 * its own `style`, so a visitor without scripts sees it and it needs nothing
 * from the site's stylesheet:
 *
 *   <div data-kiln-notice data-until="2027-01-02" role="region" aria-label="Notice" style="…">…</div>
 *
 * It stands first in <body>, or after a "Skip to content" link that is first.
 * After its last day kiln.js takes it off the screen, by the visitor's own calendar, and it
 * is not carried along when a page is made from another.
 *
 * Every other byte of a page stays as it was: a notice goes in with one line
 * break before it, and comes out with that line break.
 *
 * Pure of the page, and tested in node (test/site-notice.test.js). The panel
 * is src/editor/notice-panel.js.
 */
import { parse } from 'parse5';
import { NOTICE_MARK, isNotice, safeUrl } from './engine.js';

/** The most a notice may say. */
export const NOTICE_MAX = 140;
/** The colors every site is offered; the site's own comes beside them (notice-panel.js). */
export const NOTICE_COLORS = [{ name: 'Dark', color: '#1f2430' }, { name: 'Light', color: '#f1f3f5' }];
const HEX = /^#[0-9a-f]{6}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const attrOf = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const els = (n) => (n.childNodes || []).filter(c => c.tagName);
const wordsIn = (n) => (n.nodeName === '#text' ? n.value : (n.childNodes || []).map(wordsIn).join(''));
const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
// `{` too: a site's build may fill in `{{ … }}` wherever it finds it.
const esc = (s) => String(s).replace(/[&<>"{]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '{': '&#123;' }[c]));

// ─── What it says ────────────────────────────────────────────────────────────

/** Today by this computer's own calendar, as a date field writes it. */
export const todayHere = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Is its last day over? On the last day itself it still shows. */
export const isOver = (notice, today = todayHere()) => !!notice?.until && notice.until < today;

/** The line as it is kept: one line, no longer than it may be. */
export const noticeText = (typed) => [...oneLine(typed)].slice(0, NOTICE_MAX).join('').trim();

/**
 * The address as every page can use it, '' for none, or null for one that
 * cannot be a link here. ("example.com" is made a web address before it comes
 * here, typedLink in notice-panel.js.) The same notice stands on pages in different
 * folders, so an address on this site always begins at its top; `base` is
 * where that is ('' or '/shop' for a site that lives in a folder of its host).
 */
export function noticeLink(typed, base = '') {
  const raw = String(typed ?? '').trim();
  if (!raw) return '';
  if (/^\+?[\d\s().-]{6,}$/.test(raw) && raw.replace(/\D/g, '').length >= 6) return `tel:${raw.replace(/[^\d+]/g, '')}`;
  let v = raw;
  if (/[\s\\\u0000-\u001f\u007f]/.test(v) || safeUrl(v) !== v) return null;
  if (v.startsWith('//')) v = `https:${v}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return /^(?:https?:\/\/[^/]|mailto:[^?]|tel:\+?\d)/i.test(v) ? v : null;
  return v.startsWith('/') ? v : `${base}/${v.replace(/^(?:\.\.?\/)+/, '')}`;
}

const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How well two colors (#rrggbb) can be told apart, 1 to 21. */
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** The words' color on `color`: whichever of these can be read, always at 4.5 to 1 or better. */
export const wordsOn = (color) => ['#ffffff', '#111827', '#000000'].find(c => contrast(c, color) >= 4.5);

/** The notice as it stands in a page's file. Everything typed is escaped, and a color or a day that is none is left out. */
export function noticeHtml({ text, href = '', until = '', color = NOTICE_COLORS[0].color }) {
  const back = HEX.test(color) ? color.toLowerCase() : NOTICE_COLORS[0].color;
  const link = href ? noticeLink(href) : '';
  const room = 'padding:12px 16px';
  const look = ['box-sizing:border-box', 'position:relative', 'z-index:9999', 'float:none', 'flex:0 0 auto', 'grid-column:1/-1', 'width:100%', 'max-width:none', 'margin:0', link ? 'padding:0' : room,
    `background:${back}`, `color:${wordsOn(back)}`, ...(contrast(back, '#ffffff') < 1.3 ? ['border-bottom:1px solid #d5d9de'] : []),
    'font-family:inherit', 'font-size:15px', 'font-weight:600', 'font-style:normal', 'line-height:20px', 'letter-spacing:normal', 'text-transform:none', 'text-align:center', 'overflow-wrap:anywhere'].join(';');
  const words = esc(noticeText(text));
  return `<div ${NOTICE_MARK}${DAY.test(until) ? ` data-until="${until}"` : ''} role="region" aria-label="Notice" style="${look}">`
    + `${link ? `<a href="${esc(link)}" style="display:block;${room};color:inherit;text-decoration:underline">${words}</a>` : words}</div>`;
}

// ─── Where it stands ─────────────────────────────────────────────────────────

const INSIDE = new Set(['a', 'span', 'strong', 'b', 'em', 'i', 'small', 'br']);
const plain = (n) => els(n).every(c => INSIDE.has(c.tagName) && plain(c));

/** The page read once: its body, whether it is a page at all, and each notice on it as { node, start, end, whole }. */
function look(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const root = els(doc).find(n => n.tagName === 'html');
  const head = els(root).find(n => n.tagName === 'head'), body = els(root).find(n => n.tagName === 'body');
  const written = (n) => !!n?.sourceCodeLocation?.startTag;
  // A piece of HTML that other pages take in (a header kept in a file of its own) is no page. Nor is one that only leads on to another address.
  const page = !!body && (doc.childNodes.some(n => n.nodeName === '#documentType') || [root, head, body].some(written) || els(head).some(n => n.tagName === 'title'))
    && !els(head).some(n => n.tagName === 'meta' && /^refresh$/i.test(attrOf(n, 'http-equiv') || '') && /url\s*=/i.test(attrOf(n, 'content') || ''));
  const found = [];
  (function walk(n) {
    for (const c of els(n)) {
      if (!isNotice(c)) { walk(c); continue; }
      const at = c.sourceCodeLocation;
      // One somebody opened by hand and did not close reaches into the page: never cut that out.
      if (at) found.push({ node: c, start: at.startOffset, end: at.endOffset, whole: !!at.endTag && plain(c) });
    }
  })(doc);
  return { page, body, found };
}

/** With the line break it was put in with. */
const reach = (html, { start, end }) => ({ start: start - (html.slice(start - 2, start) === '\r\n' ? 2 : html[start - 1] === '\n' ? 1 : 0), end });
const cutOut = (html, found) => [...found].sort((a, b) => b.start - a.start).reduce((t, f) => { const r = reach(t, f); return t.slice(0, r.start) + t.slice(r.end); }, html);

const UNSEEN = new Set(['script', 'noscript', 'style', 'template', 'link', 'meta']);
const inPage = (a) => a.tagName === 'a' && /^#./.test(attrOf(a, 'href') || '') && !!oneLine(wordsIn(a) || attrOf(a, 'aria-label'));
/** "Skip to content", alone or with others of its kind in a wrapper that holds nothing else. */
function isSkipLink(n) {
  if (!n.sourceCodeLocation?.endTag) return false;
  if (inPage(n)) return true;
  const inside = els(n);
  return ['div', 'p', 'nav', 'ul', 'li', 'span'].includes(n.tagName) && inside.length > 0 && inside.every(isSkipLink) && oneLine(wordsIn(n)) === oneLine(inside.map(wordsIn).join(' '));
}

/** Where in the file it goes, or -1. */
function placeFor(html, body) {
  const first = els(body).find(n => !UNSEEN.has(n.tagName) && !isNotice(n));
  if (first && isSkipLink(first)) return first.sourceCodeLocation.endOffset;
  const tag = body.sourceCodeLocation?.startTag;
  if (tag) return tag.endOffset;
  const start = body.childNodes.find(n => n.sourceCodeLocation)?.sourceCodeLocation.startOffset;   // a page that never says <body>
  return start ?? html.length;
}

const put = (html, body, piece) => { const at = placeFor(html, body); return html.slice(0, at) + (/\r\n/.test(html) ? '\r\n' : '\n') + piece + html.slice(at); };

/** The notice on this page as { text, href, until, color }, or null. */
export function readNotice(html) {
  const text = String(html ?? '');
  if (!text.includes(NOTICE_MARK)) return null;
  const f = look(text).found.find(x => x.whole);
  if (!f) return null;
  const until = attrOf(f.node, 'data-until') || '';
  return { text: oneLine(wordsIn(f.node)), href: attrOf(els(f.node).find(n => n.tagName === 'a') || {}, 'href') || '', until: DAY.test(until) ? until : '',
    color: /(?:^|;)\s*background:\s*(#[0-9a-f]{6})/i.exec(attrOf(f.node, 'style') || '')?.[1].toLowerCase() || '' };
}

/**
 * The page's file with this notice and no other, or without one (`piece` '').
 * Null where it is left alone: it is no page of its own, or a notice on it
 * was changed by hand so that where it ends cannot be told.
 */
export function withNotice(html, piece) {
  const text = String(html);
  if (!piece && !text.includes(NOTICE_MARK)) return text;
  const { page, found } = look(text);
  if (found.some(f => !f.whole) || (piece && !page)) return null;
  if (piece && found.length === 1) return text.slice(0, found[0].start) + piece + text.slice(found[0].end);
  const bare = cutOut(text, found);
  return piece ? put(bare, look(bare).body, piece) : bare;
}

/** A page made from another does not take along a notice that is over. */
export const withoutOver = (html, today) => (isOver(readNotice(html), today) ? withNotice(html, '') ?? html : html);

/**
 * `next`, a new text of a page, with exactly the notice `now` has, the page's
 * file as it is. A page put back to an earlier version keeps today's notice,
 * and no publish of anything else changes it.
 */
export function keepNotice(now, next) {
  if (!now.includes(NOTICE_MARK) && !next.includes(NOTICE_MARK)) return next;
  const pieces = (html) => look(html).found.map(f => (f.whole ? html.slice(f.start, f.end) : null));
  const has = pieces(now), had = pieces(next);
  if (has.includes(null) || had.includes(null) || (has.length === had.length && has.every((p, i) => p === had[i]))) return next;
  return withNotice(next, has[0] || '') ?? next;
}
