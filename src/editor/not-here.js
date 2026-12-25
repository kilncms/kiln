/**
 * A tap on something that cannot be changed here.
 *
 * A page often shows one thing twice: a shirt in a row of favourites and
 * again in the full list, a phone number in the header and in the footer.
 * Whoever set the site up marked one of them as editable and not the other,
 * and to the person editing they look the same. A tap on the unmarked one
 * did nothing they could read.
 *
 * Where the editor can tell that what was tapped shows the same thing as a
 * part that CAN be changed, it says so and offers to go there:
 *
 *   - it is inside a link, one editable part is under a link to the same
 *     address, and (when it has words) that part reads the same; or
 *   - it is in no link, and exactly one editable part on the page reads the
 *     same.
 *
 * Anything less sure gets no such answer: several parts with the same words
 * and nothing to tell them apart, a link in the site's own menu (which must go
 * on being a link), a tap on a whole section. The editor does not say the copy
 * will follow the part it points to: on most sites they are two separate
 * pieces of the page.
 *
 * Words that nobody has set up get a line of their own (setUpLine). Whoever
 * may use "Make text/images editable" is offered that very tool for them;
 * anyone else is told whom to ask. Nothing is held back for it: a link still
 * goes where it goes.
 *
 * Pure, and tested in node; reading the page is main.js's.
 */

const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * tapped: { words, href, nav }  the words of what was tapped ('' for a
 *         picture), the address of the link it is in (or null), whether it is
 *         in the site's own menu, header or footer navigation
 * fields: [{ key, list, words, href }]  every editable part: its name, the
 *         list it is in (or null), its words, the address of the link it is
 *         in or under (or null)
 * Returns { field, same: 'words' | 'place' } or null.
 */
export function findTwin(tapped, fields) {
  if (tapped.nav) return null;
  const words = flat(tapped.words);
  if (words.length > 200) return null;
  if (tapped.href) {
    const there = fields.filter(f => f.href === tapped.href);
    if (!there.length) return null;
    if (words) {
      const same = there.filter(f => flat(f.words) === words);
      return same.length === 1 ? { field: same[0], same: 'words' } : null;
    }
    // no words of its own (a picture): the item it belongs to, when one list item leads there
    const lists = new Set(there.map(f => f.list));
    return lists.size === 1 && there[0].list ? { field: there[0], same: 'place' } : null;
  }
  if (words.length < 2) return null;
  const same = fields.filter(f => flat(f.words) === words);
  return same.length === 1 ? { field: same[0], same: 'words' } : null;
}

/**
 * What the status line says.
 *   { same: 'words' | 'place', name, list }  a twin was found: `list` is the
 *       readable name of the list it is in (or null), `name` the part's own
 *   { inBlock, picture }  no twin, but the tap was on an unmarked part of an
 *       editable block
 */
export function notHereWords(info) {
  if (info.same === 'words') return `This copy can’t be changed here. The same words can, in ${info.list || `“${info.name}”`}.`;
  if (info.same === 'place') return `This can’t be changed here. The same item is in ${info.list || `“${info.name}”`}, where its outlined parts can.`;
  return `This ${info.picture ? 'picture ' : ''}isn’t set up to be changed here. The outlined parts of this block are.`;
}

/** True when a press at (x, y) was on the words themselves, not on the empty rest of the box they are in. */
export function onWords(boxes, x, y, slack = 4) {
  return boxes.some(b => b.width > 0 && x >= b.left - slack && x <= b.right + slack && y >= b.top - slack && y <= b.bottom + slack);
}

/** True when following a link takes the person off this page, in this tab: a line put up here would only flash by. */
export function linkLeaves(link, here) {
  if (!link || !link.href) return false;
  if (link.target && link.target !== '_self') return false;
  let to, from;
  try { to = new URL(link.href, here); from = new URL(here); } catch { return false; }
  if (!/^https?:$/.test(to.protocol)) return false;   // tel:, mailto:
  return !(to.origin === from.origin && to.pathname === from.pathname && to.search === from.search && (to.hash || /#$/.test(link.href)));
}

/**
 * The line for words or a picture nobody has set up, or null for no line.
 *   words      what was pressed ('' for a picture)
 *   picture    a picture was pressed
 *   onIt       the press was on the words or the picture, not beside them
 *   selecting  the press ended a selection: the person is copying
 *   leaves     the press follows a link off this page
 *   tool       it is part of the site's menu, or opens or switches something
 *   canMake    this person may use "Make text/images editable" here
 *   target     that tool has something to take here (a part of the page's file with nothing marked in it)
 *   canEdit    this person has something to change on this page
 * Returns { text, make }: `make` says the line offers the tool.
 */
export function setUpLine(press) {
  if (!press.onIt || press.selecting || press.leaves || press.tool) return null;
  if (!press.picture && !/[\p{L}\d]/u.test(press.words || '')) return null;
  const what = press.picture ? 'This picture' : 'This';
  if (press.canMake) return press.target ? { text: `${what} isn’t set up to be changed yet.`, make: true } : null;
  if (!press.canEdit) return null;
  return { text: `${press.picture ? 'This picture' : 'This part'} isn’t set up to be changed. Ask the site’s owner.`, make: false };
}
export const MAKE_LABEL = 'Make this editable';
