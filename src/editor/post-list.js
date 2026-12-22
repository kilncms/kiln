/**
 * The page that lists a site's posts: finding it, and putting a new post on it.
 *
 * A page we made ourselves holds the list `post_list`, and a new card goes in
 * at its top. A site can mark a list of its own with that name; when it holds
 * cards of the site's own, the new one is made like the first of those. A blog that was copied in has a list of its own (a WordPress
 * blog's articles, say). A new post is added to that one only when it is
 * plain which part it is and what each piece of a card is: the cards are of
 * one kind, side by side, and each has a heading that links to a post of this
 * site. The new card is the first one again with only its heading, date, line
 * of text and link kept, and with the new post's own words in them. When any
 * of that is in doubt the answer is null, and nothing on the page is touched.
 *
 * Pure, and tested in node (test/post-list.test.js).
 */
import { parse, parseFragment, serialize } from 'parse5';
import { indexHtml, applyEdits } from '../engine.js';
import { isEl, els, attrOf, classesOf, find, findAll, textOf, within, walk, oneLine, escText, escAttr, relativeTo } from './page-from-page.js';

/** The part that holds the cards on a list page we made (and on the starter site's). */
export const POST_LIST = 'post_list';

// blog, news, journal: what a page that lists posts is called, in the languages we have met.
const LIST_WORDS = /^(?:(?:our|the|my|latest)-)?(?:blog|blogs|blogue|news|journal|posts|articles|stories|updates|notes|diary|magazine|noticias|actualites|nouvelles|aktuelles|neuigkeiten|nieuws|notizie|nyheter)(?:-(?:and|page|posts|news|updates|index)[a-z-]*)?$/i;

/** Is this file, by its address, the page that lists posts? `rel` is its path from the top of the site. */
export function listAddress(rel) {
  const segs = String(rel).replace(/(?:^|\/)index\.html?$/i, '').replace(/\.html?$/i, '').split('/').filter(Boolean);
  return segs.length > 0 && segs.length <= 2 && LIST_WORDS.test(segs[segs.length - 1]);
}

const HEADING = /^h[1-6]$/;
const DATE_CLASS = /(?:^|[-_])(?:date|published|posted-on|time)(?:$|[-_])/i;
const DATE_WORDS = /^(?:\w+,?\s+)?(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\.?\s+\p{L}{3,}\.?,?\s+\d{4})$/iu;
// post-12, category-news, tag-x: what one post is filed under.
const OWN_CLASS = /\d|^(?:category|tag|post_tag|sticky|has-post-thumbnail|first|last|odd|even|format)(?:$|-)/i;
const kindOf = (n) => `${n.tagName}.${classesOf(n).filter(c => !OWN_CLASS.test(c)).sort().join('.')}`;

/** A link of the page at `from` as a path of the site ('blog/hello'), or null when it leads elsewhere. */
export function placeOf(href, from, hosts = []) {
  let u;
  try { u = new URL(String(href ?? '').trim(), `https://site.invalid/${from}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || (u.host !== 'site.invalid' && !hosts.includes(u.host))) return null;
  let p = u.pathname;
  try { p = decodeURIComponent(p); } catch { /* as written */ }
  return p.replace(/^\/+/, '').replace(/(?:^|\/)index\.html?$/i, '').replace(/\.html?$/i, '').replace(/\/+$/, '');
}

const titleLink = (card) => {
  const h = find(card, n => HEADING.test(n.tagName) && textOf(n));
  if (!h) return null;
  const a = find(h, n => n.tagName === 'a' && attrOf(n, 'href')) || (() => { for (let x = h.parentNode; isEl(x); x = x.parentNode) { if (x.tagName === 'a' && attrOf(x, 'href')) return x; if (x === card) break; } return null; })();
  return a ? { h, a } : null;
};

/** The copied list on a page: { box, cards } with the cards in order, or null. `places` are the site's pages, as placeOf gives them. */
function findCards(doc, rel, places) {
  const good = [];
  walk(doc, n => {
    if (!isEl(n) || ['nav', 'header', 'footer', 'aside', 'form', 'select'].includes(n.tagName)) return n.nodeName === '#document' || !isEl(n) ? undefined : false;
    const groups = new Map();
    for (const c of els(n)) if (!HEADING.test(c.tagName) && c.tagName !== 'p') groups.set(kindOf(c), [...(groups.get(kindOf(c)) || []), c]);
    for (const cards of groups.values()) {
      const links = cards.map(titleLink);
      const wp = cards[0].tagName === 'article' && classesOf(cards[0]).some(c => c === 'type-post' || c === 'hentry');
      if (cards.length < (wp ? 1 : 2) || links.some(l => !l)) continue;
      const to = links.map(l => placeOf(attrOf(l.a, 'href'), rel));
      if (to.some(p => !p || !places.has(p)) || new Set(to).size !== to.length) continue;
      if (cards.some(c => findAll(c, x => HEADING.test(x.tagName) && !!titleLink({ ...c, childNodes: [x] })).length > 1)) continue;
      good.push({ box: n, cards, to });
    }
  });
  if (!good.length) return null;
  const most = Math.max(...good.map(g => g.cards.length));
  const best = good.filter(g => g.cards.length === most);
  return best.length === 1 ? best[0] : null;
}

/**
 * What a page can do for a new post: { kind: 'ours', posts } for a list we
 * made, { kind: 'theirs', posts } for a copied list a card can be added to,
 * or null. `posts` are the listed pages, newest first as the page has them.
 */
export function readList(html, rel, places) {
  const own = indexHtml(html).fields.get(POST_LIST);
  if (own?.inner && (own.kind === 'list' || own.kind === 'repeat')) {
    const inside = parseFragment(html.slice(own.inner.start, own.inner.end));
    return { kind: 'ours', posts: findAll(inside, n => n.tagName === 'a').map(a => placeOf(attrOf(a, 'href'), rel)).filter(p => p && places.has(p)) };
  }
  if (!listAddress(rel) && !/<body\b[^>]*\bclass\s*=\s*["'][^"']*\bblog\b/i.test(html)) return null;
  const got = findCards(parse(html, { sourceCodeLocationInfo: true }), rel, places);
  return got ? { kind: 'theirs', posts: got.to } : null;
}

/** Where the cards of the post at `place` stand on a page that lists posts, each with the space before it: [{ start, end }]. */
export function postCuts(html, rel, places, place) {
  const cutOf = (at, from = 0) => ({ start: from + at.startOffset - /\s*$/.exec(html.slice(from, from + at.startOffset))[0].length, end: from + at.endOffset });
  const own = indexHtml(html).fields.get(POST_LIST);
  if (own?.inner && (own.kind === 'list' || own.kind === 'repeat')) {
    const inside = parseFragment(html.slice(own.inner.start, own.inner.end), { sourceCodeLocationInfo: true });
    // A card is the post's own when every page of the site it leads to is that post.
    const leads = (c) => [c, ...findAll(c, () => true)].filter(n => n.tagName === 'a').map(a => placeOf(attrOf(a, 'href'), rel)).filter(p => p && places.has(p));
    return els(inside).filter(c => c.sourceCodeLocation && leads(c).length && leads(c).every(p => p === place)).map(c => cutOf(c.sourceCodeLocation, own.inner.start));
  }
  if (!listAddress(rel) && !/<body\b[^>]*\bclass\s*=\s*["'][^"']*\bblog\b/i.test(html)) return [];
  const got = findCards(parse(html, { sourceCodeLocationInfo: true }), rel, places);
  return got ? got.cards.filter((c, i) => got.to[i] === place && c.sourceCodeLocation).map(c => cutOf(c.sourceCodeLocation)) : [];
}

/** A card on a list page we made: the post's title, linked, its date, and its one line when it has one. */
export function ownCard({ title, href, date, line = '' }) {
  return `
  <article>
    <h2 data-cms="${POST_LIST}_title"><a href="${escAttr(href)}">${escText(title)}</a></h2>
    <p data-cms="${POST_LIST}_when"><small>${escText(date)}</small></p>${line ? `\n    <p data-cms="${POST_LIST}_body">${escText(line)}</p>` : ''}
  </article>`;
}

const setAttr = (n, name, value) => { const a = n.attrs.find(x => x.name === name); if (a) a.value = value; else n.attrs.push({ name, value }); };
const offAttr = (n, name) => { n.attrs = n.attrs.filter(a => a.name !== name); };
const words = (n, text) => { n.childNodes = [{ nodeName: '#text', value: text, parentNode: n }]; };

/** The first card again, as the new post's. Null when a piece of it cannot be told. */
function cardLike(cardHtml, rel, { title, href, date, line, inRepeat, key }) {
  const frag = parseFragment(cardHtml);
  const card = els(frag)[0];
  const link = card && titleLink(card);
  if (!link) return null;
  const own = placeOf(attrOf(link.a, 'href'), rel);
  const when = find(card, n => !within(n, link.h) && !within(link.h, n) && textOf(n) && textOf(n).length <= 60
    && (n.tagName === 'time' || (/\d/.test(textOf(n)) && classesOf(n).some(c => DATE_CLASS.test(c)) && !find(n, x => x.tagName === 'time')) || (!els(n).length && DATE_WORDS.test(textOf(n)))));
  const about = find(card, n => n.tagName === 'p' && textOf(n) && !within(n, link.h) && !(when && (within(n, when) || within(when, n))) && !DATE_WORDS.test(textOf(n))
    && !(findAll(n, x => x.tagName === 'a').length && textOf(n).length <= 40));
  const more = findAll(card, n => n.tagName === 'a' && n !== link.a && !within(link.h, n) && placeOf(attrOf(n, 'href'), rel) === own && !/#/.test(attrOf(n, 'href') || '')
    && textOf(n) && textOf(n) !== textOf(link.h) && textOf(n).length <= 40 && !(when && within(n, when)) && !(about && within(about, n)));
  const keep = [link.h, when, line ? about : null, ...more.slice(0, 1)].filter(Boolean);
  const path = new Set();
  for (const k of keep) for (let x = k; isEl(x); x = x.parentNode) path.add(x);
  (function prune(n) {
    if (keep.includes(n)) return;
    n.childNodes = n.childNodes.filter(c => (c.nodeName === '#text' ? !c.value.trim() : isEl(c) && path.has(c)));
    els(n).forEach(prune);
  })(card);

  // The heading keeps what it is made of, down to its link.
  if (within(link.h, link.a)) { link.h.childNodes = [link.a]; link.a.parentNode = link.h; }
  const inner = (n) => { const only = els(n); if (only.length === 1 && !n.childNodes.some(c => c.nodeName === '#text' && c.value.trim()) && ['span', 'strong', 'em'].includes(only[0].tagName)) inner(only[0]); else words(n, title); };
  inner(within(link.h, link.a) ? link.a : link.h);
  if (when) { words(when, date); if (attrOf(when, 'datetime') !== undefined) offAttr(when, 'datetime'); }
  else {
    const p = parseFragment(`<p><small>${escText(date)}</small></p>`).childNodes[0];
    const box = link.h.parentNode;
    if (!isEl(box) || box.tagName === 'a') return null;
    box.childNodes.splice(box.childNodes.indexOf(link.h) + 1, 0, p);
    p.parentNode = box;
  }
  if (line && about) words(about, line);
  for (const n of findAll(card, () => true)) {
    if (n.tagName === 'a') {
      if (placeOf(attrOf(n, 'href'), rel) !== own) { if (when && (within(n, when) || within(when, n))) { offAttr(n, 'href'); continue; } return null; }
      setAttr(n, 'href', href);
      for (const a of ['title', 'aria-label']) if (attrOf(n, a) !== undefined) setAttr(n, a, title);
    }
    for (const a of ['id', 'aria-labelledby', 'aria-describedby', 'data-id', 'data-post-id', 'data-item-id', 'style']) if (a !== 'style' ? attrOf(n, a) !== undefined : /url\(/i.test(attrOf(n, a) || '')) offAttr(n, a);
    const cls = classesOf(n), left = cls.filter(c => !OWN_CLASS.test(c) || /^format/.test(c));
    if (cls.length !== left.length) { if (left.length) setAttr(n, 'class', left.join(' ')); else offAttr(n, 'class'); }
    // In a list of blocks every card has the same names; elsewhere each marked part needs one of its own.
    if (!inRepeat && attrOf(n, 'data-cms') !== undefined) setAttr(n, 'data-cms', key());
    if (!inRepeat) for (const a of ['data-cms-repeat', 'data-cms-list', 'data-cms-menu']) offAttr(n, a);
  }
  const out = serialize(frag);
  const seen = parseFragment(out);
  const all = findAll(seen, n => n.tagName === 'a' && attrOf(n, 'href') !== undefined);
  if (!all.length || all.some(a => attrOf(a, 'href') !== href) || find(seen, n => ['img', 'picture', 'iframe', 'video', 'script', 'form'].includes(n.tagName))) return null;
  if (!textOf(seen).includes(oneLine(title)) || !textOf(seen).includes(oneLine(date))) return null;
  return out;
}

/** How this page writes the addresses of the site's own pages: from the top of the site ('/about/'), or from where the page is. */
export function writesFromTop(html) {
  const hrefs = findAll(parse(String(html)), n => n.tagName === 'a').map(a => (attrOf(a, 'href') || '').trim()).filter(h => h && !/^(?:[a-z][a-z0-9+.-]*:|#|\/\/|\?)/i.test(h));
  return !hrefs.length || hrefs.filter(h => h.startsWith('/')).length * 2 >= hrefs.length;
}

/** The address of a page of the site as the page at `rel` would write it. `target` is the page's file. */
export function linkTo(html, rel, target, href) {
  if (writesFromTop(html)) return href;
  const to = /(?:^|\/)index\.html$/.test(target) && !/index\.html/i.test(html) ? target.slice(0, -'index.html'.length) : target;
  return relativeTo(rel, to);
}

/**
 * In a list named `post_list`, the first card that is the site's own and not
 * one of ours: { html } of it, with where the first card of all begins (`at`).
 * Null when the list holds none.
 */
function markedCards(html, rel, places) {
  const own = indexHtml(html).fields.get(POST_LIST), from = own.inner.start;
  const cards = els(parseFragment(html.slice(from, own.inner.end), { sourceCodeLocationInfo: true }))
    .filter(c => { const l = c.sourceCodeLocation?.endTag && titleLink(c); return l && places.has(placeOf(attrOf(l.a, 'href'), rel)); });
  const like = cards.find(c => !(c.tagName === 'article' && !classesOf(c).length && attrOf(titleLink(c).h, 'data-cms') === `${POST_LIST}_title`));
  if (!like) return null;
  const { startOffset, endOffset } = like.sourceCodeLocation;
  return { html: html.slice(from + startOffset, from + endOffset), at: from + cards[0].sourceCodeLocation.startOffset, inRepeat: own.kind === 'repeat' };
}

/**
 * The list page with the new post's card first. Null when the page has no
 * list, or a card cannot be made the way its others are.
 */
export function addPost(html, rel, places, { title, target, href, date, line = '' }) {
  const list = readList(html, rel, places);
  if (!list) return null;
  const to = linkTo(html, rel, target, href);
  const used = new Set(indexHtml(html).fields.keys());
  const key = () => { let k = 'post_card', i = 2; while (used.has(k)) k = `post_card_${i++}`; used.add(k); return k; };
  const before = (at, card) => {
    const lead = /[ \t]*$/.exec(html.slice(0, at))[0];
    return html.slice(0, at) + card + (html[at - lead.length - 1] === '\n' ? `\n${lead}` : '') + html.slice(at);
  };
  if (list.kind === 'ours') {
    const like = markedCards(html, rel, places);
    const card = like && cardLike(like.html, rel, { title, href: to, date, line, inRepeat: like.inRepeat, key });
    if (card) {
      const out = before(like.at, card);
      if (readList(out, rel, new Set([...places, placeOf(to, rel)])).posts[0] === placeOf(to, rel)) return out;
    }
    const done = applyEdits(html, [{ key: POST_LIST, prepend: ownCard({ title, href: to, date, line }) }]);
    return done.applied.length ? done.html : null;
  }
  const { box, cards } = findCards(parse(html, { sourceCodeLocationInfo: true }), rel, places);
  const first = cards[0].sourceCodeLocation;
  if (!first?.endTag) return null;
  let inRepeat = false;
  for (let x = box; x; x = x.parentNode) if (isEl(x) && attrOf(x, 'data-cms-repeat') !== undefined) inRepeat = true;
  const card = cardLike(html.slice(first.startOffset, first.endOffset), rel, { title, href: to, date, line, inRepeat, key });
  if (!card) return null;
  const out = before(first.startOffset, card);
  // Read again as it will be: the new post first, and every other card as it was.
  const after = findCards(parse(out, { sourceCodeLocationInfo: true }), rel, new Set([...places, placeOf(to, rel)]));
  return after && after.cards.length === cards.length + 1 && after.to[0] === placeOf(to, rel) ? out : null;
}
