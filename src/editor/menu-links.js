/**
 * The links of a site menu, read from a page's own text and written back into
 * it (the Site menu tool in main.js; the save itself is menu-save.js).
 *
 * The tool used to write every page's menu afresh from two things only, each
 * link's words and its address. Whatever else a link carried was lost on every
 * page: `<a class="is-cta" href="/members-login.html">Members</a>` came back
 * without its class, and a styled button became a plain link. The whitespace
 * around the links was written afresh too.
 *
 * Now a save changes only what the person changed:
 *   - a link that was in the menu keeps its own text in each page's file, so
 *     every attribute it had there stays. Its words are written only when the
 *     words were changed, its address only when the address was changed;
 *   - moving a link moves it whole, with the element that wraps it (an `<li>`);
 *   - removing a link removes it whole;
 *   - a link the person added is written like its neighbours: wrapped as they
 *     are, set apart from them by the whitespace the page already uses, and
 *     with the class every link of that page shares, when they share one. It
 *     goes before a button at the end of the menu (placeForNew);
 *   - what is before the first link, between two links and after the last one
 *     stays as the page had it.
 * A page whose menu comes out the same is handed back unchanged, byte for
 * byte, so that the save can leave its file alone.
 *
 * Each page is worked out from its own text. The same link may carry
 * something else on another page (the page it points at often marks it as the
 * current one), and that stays as that page has it.
 *
 * Pure, and tested in node (test/menu-links.test.js).
 */
import { parseFragment } from 'parse5';
import { safeUrl } from '../engine.js';

const isEl = (n) => !!n && typeof n.tagName === 'string';
const kids = (n) => (n && n.childNodes) || [];
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const attrOf = (el, name) => (el.attrs || []).find(a => a.name === name)?.value;
const classesOf = (el) => oneLine(attrOf(el, 'class')).split(' ').filter(Boolean);

function textNodes(n, out = []) {
  for (const c of kids(n)) {
    if (c.nodeName === '#text') out.push(c);
    else if (isEl(c)) textNodes(c, out);
  }
  return out;
}

function anchorsIn(n, out = []) {
  for (const c of kids(n)) {
    if (!isEl(c)) continue;
    if (c.tagName === 'a' && c.sourceCodeLocation) out.push(c);
    else anchorsIn(c, out);
  }
  return out;
}

/**
 * The menu's items as the page's text holds them. An item is a link together
 * with the `<li>` that wraps that link alone, when it has one.
 */
function read(inner) {
  const root = parseFragment(String(inner), { sourceCodeLocationInfo: true });
  const items = anchorsIn(root).map((a) => {
    let unit = a;
    const chain = [a];
    // Only a list item counts as a link's own wrapper. Anything wider (the list, a box around several links) is the menu's, not the link's.
    while (isEl(unit.parentNode) && unit.parentNode.tagName === 'li' && unit.parentNode.sourceCodeLocation && anchorsIn(unit.parentNode).length === 1) {
      unit = unit.parentNode;
      chain.unshift(unit);
    }
    const at = unit.sourceCodeLocation;
    return { a, chain, start: at.startOffset, end: at.endOffset, label: oneLine(textNodes(a).map(t => t.value).join('')), href: attrOf(a, 'href') ?? '' };
  }).sort((x, y) => x.start - y.start);
  return items;
}

/** The links of a menu, in order, as the dialog lists them: [{ label, href }]. */
export function menuLinks(inner) {
  return read(inner).map(({ label, href }) => ({ label, href }));
}

/**
 * What to cut from a menu to take out each link whose address `gone(href)` says is no more: [{ start, end }]. A link goes
 * with what set it apart from the one before it, or from the one after it when it was the first. One that shares its
 * list item with other links (a menu that opens under it) stays.
 */
export function menuCuts(inner, gone) {
  inner = String(inner);
  const items = read(inner), found = [];
  items.forEach((it, i) => {
    if (!gone(it.href) || (it.chain.length === 1 && it.a.parentNode.tagName === 'li' && anchorsIn(it.a.parentNode).length > 1)) return;
    const before = items[i - 1], after = items[i + 1];
    const joins = (from, to) => from <= to && !inner.slice(from, to).includes('<');
    if (before && joins(before.end, it.start)) found.push({ start: before.end, end: it.end });
    else if (after && joins(it.end, after.start)) found.push({ start: it.start, end: after.start });
    else found.push({ start: it.start - /\s*$/.exec(inner.slice(0, it.start))[0].length, end: it.end });
  });
  // Two that touch (the page is in the menu twice, side by side) are one cut.
  return found.reduce((cuts, c) => { const last = cuts[cuts.length - 1]; if (last && c.start <= last.end) last.end = Math.max(last.end, c.end); else cuts.push(c); return cuts; }, []);
}

/**
 * Which of this page's links each link of the dialog's page is: by address
 * and words, then by address, then by words, and last by its place when both
 * menus have as many links. -1 where this page has no such link.
 */
export function matchLinks(origin, here) {
  const to = origin.map(() => -1);
  const used = new Set();
  const take = (same) => origin.forEach((o, i) => {
    if (to[i] !== -1) return;
    const j = here.findIndex((h, k) => !used.has(k) && same(o, h, i, k));
    if (j !== -1) { to[i] = j; used.add(j); }
  });
  take((o, h) => o.href === h.href && o.label === h.label);
  take((o, h) => o.href === h.href);
  take((o, h) => !!o.label && o.label === h.label);
  if (origin.length === here.length) take((o, h, i, k) => i === k);
  return to;
}

/** One existing item's own text, with new words and a new address where they were changed (null: leave it). */
function edited(inner, item, label, href) {
  const at = item.a.sourceCodeLocation;
  const splices = [];
  if (href !== null) {
    const had = (at.attrs || at.startTag?.attrs || {}).href;
    const text = `href="${escAttr(href)}"`;
    if (had) splices.push({ start: had.startOffset, end: had.endOffset, text });
    else splices.push({ start: at.startOffset + 2, end: at.startOffset + 2, text: ` ${text}` });
  }
  if (label !== null) {
    const insideStart = at.startTag ? at.startTag.endOffset : at.startOffset;
    const insideEnd = at.endTag ? at.endTag.startOffset : at.endOffset;
    const words = textNodes(item.a).filter(t => t.value.trim() && t.sourceCodeLocation);
    if (words.length === 1) {
      // The words sit in one place: only they are written, and what is beside them (an icon) stays.
      const w = words[0].sourceCodeLocation;
      const raw = inner.slice(w.startOffset, w.endOffset);
      splices.push({ start: w.startOffset, end: w.endOffset, text: /^\s*/.exec(raw)[0] + escText(label) + /\s*$/.exec(raw)[0] });
    } else if (!words.length) {
      // A link with a picture and no words: the words go after the picture.
      const gap = inner.slice(insideStart, insideEnd).trim() ? ' ' : '';
      splices.push({ start: insideEnd, end: insideEnd, text: gap + escText(label) });
    } else {
      splices.push({ start: insideStart, end: insideEnd, text: escText(label) });
    }
  }
  let out = inner.slice(item.start, item.end);
  for (const s of splices.sort((x, y) => y.start - x.start)) {
    out = out.slice(0, s.start - item.start) + s.text + out.slice(s.end - item.start);
  }
  return out;
}

// What a site calls a link it draws as a button: btn, button, cta, is-cta, wp-block-button__link, navBtn …
const BUTTON = /(?:^|[-_])(?:btn|button|cta)(?:$|[-_])|[a-z](?:Btn|Button|Cta|CTA)$/;
const isButton = (item) => item.chain.some(e => attrOf(e, 'role') === 'button' || classesOf(e).some(c => BUTTON.test(c)));

/**
 * Where a new link goes among this menu's links: after the last ordinary one,
 * so that a button at the end ("Members", "Book now") stays at the end. In a
 * menu with no such button, or of nothing else, that is the end of it.
 */
export function placeForNew(inner) {
  const items = read(String(inner));
  let at = items.length;
  while (at > 0 && isButton(items[at - 1])) at--;
  return at || items.length;
}

/** The same place among the dialog's rows, which may have been moved, added and taken out since: `at` is placeForNew of the menu they came from. */
export function placeInRows(rows, at) {
  let i = rows.length;
  while (i > 0 && Number.isInteger(rows[i - 1].from) && rows[i - 1].from >= at) i--;
  return i || rows.length;
}

/** How a link added to this page is written, from the links the page has. */
function writerFor(inner, items, classesFrom = null) {
  const chainOf = (it) => (entryOf(it) === it.chain[0] ? it.chain : [entryOf(it), ...it.chain]);
  const tagsOf = (it) => chainOf(it).map(e => e.tagName).join(' ');
  // A dropdown's own link is often wrapped another way than the plain ones: a new link is written as most of them are.
  const same = (it) => items.filter(o => tagsOf(o) === tagsOf(it));
  const most = items.reduce((best, it) => (same(it).length > best.length ? same(it) : best), []);
  const alike = most.length * 2 > items.length;
  const shared = (els) => (els.length ? classesOf(els[0]).filter(c => els.every(e => classesOf(e).includes(c))) : []);
  const wraps = alike ? chainOf(most[0]).slice(0, -1).map((e, level) => ({ tag: e.tagName, cls: shared(most.map(it => chainOf(it)[level])) })) : [];
  const linkCls = shared((classesFrom || items).map(it => it.a));
  // The class is written before the address when the page's own links write it so.
  const model = items.find(it => attrOf(it.a, 'class') !== undefined && attrOf(it.a, 'href') !== undefined);
  const where = model && (model.a.sourceCodeLocation.attrs || model.a.sourceCodeLocation.startTag?.attrs || {});
  const classFirst = !!(where && where.class && where.href && where.class.startOffset < where.href.startOffset);
  return (label, href) => {
    const cls = linkCls.length ? `class="${escAttr(linkCls.join(' '))}"` : '';
    const adr = `href="${escAttr(href)}"`;
    let out = `<a ${[classFirst ? cls : adr, classFirst ? adr : cls].filter(Boolean).join(' ')}>${escText(label)}</a>`;
    for (const w of [...wraps].reverse()) out = `<${w.tag}${w.cls.length ? ` class="${escAttr(w.cls.join(' '))}"` : ''}>${out}</${w.tag}>`;
    return out;
  };
}

/** What sets two links apart on this page, for a place the page has no gap of its own for. */
function usualGap(all, lead) {
  // The end of a list, before a button outside it, sets nothing apart: a link behind it would stand outside the list.
  const gaps = all.filter(g => (g.match(/<\//g) || []).length === (g.match(/<[a-z]/gi) || []).length);
  if (gaps.length) {
    const seen = new Map();
    for (const g of gaps) seen.set(g, (seen.get(g) || 0) + 1);
    return [...seen].sort((x, y) => y[1] - x[1])[0][0];
  }
  const ws = /\s*$/.exec(lead)[0];
  return ws.includes('\n') ? ws.slice(ws.lastIndexOf('\n')) : ' ';
}

/**
 * This page's menu with the dialog's rows put into it.
 *
 * `inner`: the inside of the page's menu, as its file holds it.
 * `origin`: menuLinks() of the page the dialog was opened on.
 * `rows`: what the dialog holds now, in order: { label, href, from }, where
 *   `from` is the place the row had in `origin`, or null for a row that was added.
 * Returns the new inside, which is `inner` itself when nothing in it changes.
 */
export function rewriteMenu(inner, origin, rows) {
  inner = String(inner);
  const items = read(inner);
  const filled = (rows || []).filter(r => r && (Number.isInteger(r.from) || oneLine(r.label)));
  if (!items.length) {
    // A menu with no links yet takes them when it holds nothing else; one that holds something else is left alone.
    if (inner.trim()) return inner;
    const fresh = filled.filter(r => oneLine(r.label)).map(r => `<a href="${escAttr(safeUrl(oneLine(r.href) || '/'))}">${escText(oneLine(r.label))}</a>`);
    if (!fresh.length) return inner;
    const ws = /^\s*/.exec(inner)[0];
    const gap = ws.includes('\n') ? ws.slice(ws.lastIndexOf('\n')) : ' ';
    return (ws.includes('\n') ? ws : '') + fresh.join(gap) + (ws.includes('\n') ? inner.slice(ws.length) || '\n' : '');
  }
  const to = matchLinks(origin || [], items);
  // A link the dialog never showed (this page's menu has it alone, or somebody added it a moment ago) is nobody's to
  // take out: it stays behind the link it stands behind. Only where every link the dialog did show was found here:
  // where one was not, the unknown one may be that very link under another name.
  const known = new Set(to), sure = to.every(j => j !== -1);
  // What becomes of each link of this page: the row that is about it, null to leave it as it is, undefined to take it out.
  const rowAt = items.map((_, j) => (known.has(j) || !sure ? undefined : null));
  const order = filled.map(() => -1);
  filled.forEach((row, n) => {
    const j = Number.isInteger(row.from) ? to[row.from] ?? -1 : -1;
    if (j === -1 || !oneLine(row.label) && oneLine(origin[row.from].label)) return;   // its words were cleared: the link is taken out, as it always was
    rowAt[j] = row; order[n] = j;
  });
  // Taken out from the last to the first, so the places of those before stay what they are.
  let text = inner, left = rowAt.map((row, j) => ({ row, j }));
  for (let j = items.length - 1; j >= 0; j--) if (rowAt[j] === undefined) { text = without(text, j); left.splice(j, 1); }
  if (!left.length) {
    // Every link of this page went. New ones, if there are any, stand where the first one stood.
    const fresh = filled.filter(r => oneLine(r.label) && (!Number.isInteger(r.from) || to[r.from] === -1));
    if (!fresh.length) return text;
    const write = writerFor(inner, items.slice(0, placeForNew(inner)));
    // Where the first link's own entry began. What stood before it was not touched, but for the space right in front.
    const at = inner.slice(0, startOf(entryOf(items[0]))).trimEnd().length;
    return text.slice(0, at) + fresh.map(r => write(oneLine(r.label), safeUrl(oneLine(r.href) || '/'))).join(spaceAmong(inner, items)) + text.slice(at);
  }
  // Moved: each entry of a list with what opens under it, among the entries of its own list.
  const placeOf = new Map(order.map((j, n) => [j, n]));
  let last = -1;
  const rank = left.map(({ row, j }) => { if (row) last = placeOf.get(j); return row ? last : last + 0.5; });
  const moved = inOrder(text, rank);
  text = moved.text; left = moved.places.map(k => left[k]);
  // New words, new addresses, and the links that were added: each stands behind the one it stands behind in the dialog.
  const now = read(text), splices = [];
  left.forEach(({ row }, k) => {
    if (!row) return;
    const was = origin[row.from], label = oneLine(row.label), it = now[k];
    const words = label !== was.label ? label : null, address = oneLine(row.href) !== oneLine(was.href) ? safeUrl(oneLine(row.href) || '/') : null;
    if (words !== null || address !== null) splices.push({ start: it.start, end: it.end, text: edited(text, it, words, address) });
  });
  const at = placeForNew(text), added = new Map();   // the link they stand behind, -1 for the start → the new ones
  let behind = -1;
  filled.forEach((row, n) => {
    if (order[n] !== -1) { behind = left.findIndex(x => x.row === row); while (left[behind + 1] && !left[behind + 1].row) behind++; return; }
    if (!oneLine(row.label) || (Number.isInteger(row.from) && to[row.from] !== -1)) return;
    added.set(behind, [...(added.get(behind) || []), row]);
  });
  for (const [k, list] of added) {
    const spot = spotBehind(now, k), write = writerFor(text, isButton(now[spot.like]) && k + 1 > at ? now.filter(it => entryOf(it).parentNode === entryOf(now[spot.like]).parentNode) : spot.among(now), isButton(now[spot.like]) ? now : null);
    const space = spaceAmong(text, now, entryOf(now[spot.like]).parentNode);
    const made = list.map(r => write(oneLine(r.label), safeUrl(oneLine(r.href) || '/'))).map(m => (spot.list && !/^<li\b/.test(m) ? `<li>${m}</li>` : m));
    splices.push(spot.before ? { start: spot.at, end: spot.at, text: made.map(m => m + space).join('') } : { start: spot.at, end: spot.at, text: made.map(m => space + m).join('') });
  }
  for (const c of splices.sort((x, y) => y.start - x.start || y.end - x.end)) text = text.slice(0, c.start) + c.text + text.slice(c.end);
  return text;
}

/** The entry of its list a link stands for: the list item it is the first link of, or its own unit. */
function entryOf(item) {
  const li = item.a.parentNode;
  return item.chain.length === 1 && isEl(li) && li.tagName === 'li' && li.sourceCodeLocation && anchorsIn(li)[0] === item.a ? li : item.chain[0];
}
const startOf = (n) => n.sourceCodeLocation.startOffset, endOf = (n) => n.sourceCodeLocation.endOffset;

/** The menu without its link number `i`. One that a list opens under gives its place to the links of that list. */
function without(inner, i) {
  const items = read(inner), it = items[i], li = it.a.parentNode;
  const put = (start, end, text) => inner.slice(0, start) + text + inner.slice(end);
  if (it.chain.length === 1 && isEl(li) && li.tagName === 'li' && li.sourceCodeLocation && anchorsIn(li).length > 1) {
    const lists = [];
    const look = (n) => { for (const c of kids(n)) if (isEl(c)) { if (/^[uo]l$/.test(c.tagName) && c.sourceCodeLocation?.startTag && c.sourceCodeLocation.endTag) lists.push(c); else look(c); } };
    look(li);
    if (anchorsIn(li)[0] === it.a && lists.length === 1 && anchorsIn(lists[0]).length === anchorsIn(li).length - 1) {
      const at = lists[0].sourceCodeLocation;
      return put(startOf(li), endOf(li), inner.slice(at.startTag.endOffset, at.endTag.startOffset).trim());
    }
    // Something else opens under it: only the link goes, its words stay over what opens.
    const a = it.a.sourceCodeLocation, cls = attrOf(it.a, 'class');
    return put(a.startOffset, a.endOffset, `<span${cls ? ` class="${escAttr(cls)}"` : ''}>${inner.slice(a.startTag.endOffset, a.endTag ? a.endTag.startOffset : a.endOffset)}</span>`);
  }
  const before = items[i - 1], after = items[i + 1];
  const joins = (from, to) => from <= to && !inner.slice(from, to).includes('<');
  if (before && joins(before.end, it.start)) return put(before.end, it.end, '');
  if (after && joins(it.end, after.start)) return put(it.start, after.start, '');
  return put(it.start - /\s*$/.exec(inner.slice(0, it.start))[0].length, it.end, '');
}

/**
 * The menu with its links in the order of `rank` (one number for each link): { text, places }, `places` the links as
 * they stand now, each by the number it had. Whole entries change places, and only within their own list.
 */
function inOrder(inner, rank) {
  const all = rank.map((_, k) => k);
  if (rank.every((r, k) => !k || r >= rank[k - 1])) return { text: inner, places: all };
  const root = parseFragment(inner, { sourceCodeLocationInfo: true });
  const number = new Map(anchorsIn(root).sort((x, y) => startOf(x) - startOf(y)).map((a, k) => [startOf(a), k]));
  const rankOf = (n) => {
    const links = n.tagName === 'a' ? [n] : anchorsIn(n);
    const own = links.map(a => rank[number.get(startOf(a))]);
    return n.tagName === 'li' ? own[0] : Math.min(...own);
  };
  const places = [];
  const written = (node) => {
    if (node.tagName === 'a') { places.push(number.get(startOf(node))); return inner.slice(startOf(node), endOf(node)); }
    const slots = kids(node).filter(c => isEl(c) && c.sourceCodeLocation && (c.tagName === 'a' || anchorsIn(c).length));
    const inside = node.tagName === 'li' ? slots : slots.map((c, k) => ({ c, k, r: rankOf(c) })).sort((x, y) => x.r - y.r || x.k - y.k).map(x => x.c);
    const from = node === root ? 0 : startOf(node), to = node === root ? inner.length : endOf(node);
    let out = '', at = from;
    slots.forEach((slot, k) => { out += inner.slice(at, startOf(slot)) + written(inside[k]); at = endOf(slot); });
    return out + inner.slice(at, to);
  };
  return { text: written(root), places };
}

/** Where a link added behind link `k` goes (-1: at the start): { at, before, like, among }, `like` the link it stands beside. */
function spotBehind(items, k) {
  const list = (it) => entryOf(it).parentNode, next = items[k + 1], prev = items[k];
  const among = (like) => (all) => { const near = all.filter(it => list(it) === list(items[like])); const plain = near.filter(it => !isButton(it)); return plain.length ? plain : near; };
  if (!prev || (next && list(prev) !== list(next) && entryOf(next).tagName === 'li')) return { at: startOf(entryOf(next)), before: true, like: k + 1, among: among(k + 1) };
  if (next) return { at: endOf(entryOf(prev)), before: false, like: k, among: among(k) };
  // Behind the last one: in the list the whole menu is, not in one that opens under a link.
  let top = entryOf(prev);
  for (let n = top.parentNode; isEl(n); n = n.parentNode) if (n.tagName === 'li' && n.sourceCodeLocation) top = n;
  const beside = items.map((it, i) => i).filter(i => list(items[i]) === top.parentNode), like = beside.length ? beside[beside.length - 1] : k;
  return { at: endOf(top), before: false, like, among: among(like), list: top.tagName === 'li' };
}

/** What sets two entries of one list apart (`parent`: that list), or two links of the menu. */
function spaceAmong(inner, items, parent = null) {
  const between = (list) => list.slice(1).map((n, i) => inner.slice(endOf(list[i]), startOf(n))).filter(g => !g.includes('<'));
  const own = parent ? between([...new Set(items.map(entryOf))].filter(n => n.parentNode === parent)) : [];
  return usualGap(own.length ? own : between(items.map(it => it.chain[0])), inner.slice(0, items[0].start));
}
