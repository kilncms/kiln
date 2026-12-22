/**
 * What a new page or post is called in a page's History.
 *
 * One change makes the new page, adds its link to the menu on every page that
 * has the menu, and puts a post on the page that lists them. Each of those
 * pages has the change in its own History, where "New page: Classes" read as
 * if that page were the new one. History says what happened to the page it is
 * the history of. The change names the pages it made, the list it wrote to and
 * the menu's new link; of an older change, the page's address tells.
 *
 * Pure, and tested in node (test/new-words.test.js).
 */
import { plainAddress } from './page-address.js';
import { listAddress } from './post-list.js';

/** The lines under the change's first line: the pages it made (the new one first), the list page it added a card to, and the menu's new link. */
export const newDetails = ({ pages = [], list = '', menu = '' }) =>
  [...pages.map(p => `Page: ${p}`), ...(list ? [`List: ${list}`] : []), ...(menu ? [`Menu: ${menu}`] : [])].join('\n');

const linesOf = (message, name) => [...String(message).matchAll(new RegExp(`^${name}: (.+)$`, 'gm'))].map(m => m[1]);

/** What a change that made a page or a post, or took it away again, did to the page at `path`, in words; '' for any other change. */
export function newWords(message, path = '') {
  const first = String(message).split('\n')[0];
  const undo = /^Undo "New (page|post): (.+)" \(via Kiln\)$/.exec(first);
  const m = undo || /^New (page|post): (.+) \(via Kiln\)$/.exec(first);
  if (!m) return '';
  const [, kind, title] = m;
  const pages = linesOf(message, 'Page'), lists = linesOf(message, 'List'), menu = linesOf(message, 'Menu')[0];
  const place = String(path).replace(/(?:^|\/)index\.html?$/i, '').replace(/\.html?$/i, '').split('/');
  const last = place[place.length - 1], address = plainAddress(title);
  // A title with nothing in it that an address can hold got an address of its own (page-address.js).
  const isNew = pages.length ? path === pages[0] : address ? last === address : new RegExp(`^${kind}(?:-|$)`).test(last);
  if (isNew) return undo ? `Took this ${kind} away again` : `Made this ${kind}`;
  if (pages.includes(path)) return undo ? 'Took this page away again' : `Made this page, with the post “${title}” on it`;
  const listsIt = pages.length ? lists.includes(path) : kind === 'post' && listAddress(place.slice(-2).join('/'));
  if (listsIt) return undo ? `Took the post “${title}” off this page` : `Added the post “${title}” to this page`;
  const link = menu || (kind === 'post' ? 'Blog' : title);
  return undo ? `Took ${link} off the menu` : `Added ${link} to the menu`;
}
