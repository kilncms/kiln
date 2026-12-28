/**
 * "Waiting on other pages": the words and the sorting behind the sheet that
 * publishes the edits waiting on several pages as one commit
 * (publish-sheet.js openSetSheet, publish-set.js publishSet).
 *
 * Pure, and tested in node (test/set-sheet.test.js). Nothing here reads the
 * page or the browser's storage: the caller hands in the saved copies and the
 * check a restored value passes (main.js safeToRestore).
 */
import { savedPage, savedMore } from './saved-edits.js';

/** An invited editor's set holds no more pages than this: the service checks every page of the commit, twice. */
export const EDITOR_SET_PAGES_MAX = 20;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The menu item: "Waiting on other pages (4)", the number being pages. */
export const waitingItemLabel = (pages) => `Waiting on other pages (${pages})`;

/** "edited 2 days ago", from how long ago the copy was written (ms), or '' when that is not known. */
export function editedAgo(age) {
  if (!Number.isFinite(age) || age < 0) return '';
  const min = Math.floor(age / 60000), hour = Math.floor(age / 3600000), day = Math.floor(age / 86400000);
  if (min < 1) return 'edited just now';
  if (hour < 1) return `edited ${plural(min, 'minute')} ago`;
  if (day < 1) return `edited ${plural(hour, 'hour')} ago`;
  return day === 1 ? 'edited yesterday' : `edited ${day} days ago`;
}

/** The main button: "Publish 7 edits on 3 pages". */
export function setLabel({ edits, pages }) {
  if (pages <= 1) return `Publish ${plural(edits, 'edit')}`;
  return `Publish ${plural(edits, 'edit')} on ${pages} pages`;
}

/** The question before a page's waiting changes are discarded ("Discard", as everywhere else in Kiln). */
export function dropPageCopy(count, title) {
  const name = String(title || '').trim() || 'this page';
  return {
    title: count === 1 ? 'Discard this change?' : 'Discard these changes?',
    body: `Discard the ${count === 1 ? 'waiting change' : `${count} waiting changes`} on ${name}? ${count === 1 ? 'It has' : 'They have'} not been published.`,
    cancel: 'Keep them', go: 'Discard',
  };
}

/** The words of the page heading's two controls. */
export const PAGE_CONTROLS = { open: 'Open', drop: 'Discard' };

/** What another tab is told when a page's waiting changes went from here. */
/** Said in the set sheet when what is waiting changed after the list was drawn (another tab): the list is drawn again, and nothing goes. */
export const SET_CHANGED_TEXT = 'What is waiting changed since this list was shown, so it was drawn again. Look it over, then press again.';
export const OTHER_TAB_TEXT = { published: 'These were published from another tab.', dropped: 'These were discarded in another tab.' };

/** The row under a change that a check held back. */
export const HELD_TEXT = 'This change holds code Kiln does not publish from here. Open the page to look at it.';
/** The row under a change whose new picture this browser did not keep: publishing it would put the address of a missing picture on the site. */
export const PICTURE_GONE_TEXT = 'This change added a picture this browser no longer holds. Open the page and add it again.';
/** The heading's line for this page when it cannot go in a set. */
export const OWN_PUBLISH_TEXT = 'Published from the page itself';

/** The invited editor's limit, said in the sheet. */
export const editorLimitText = (max = EDITOR_SET_PAGES_MAX) => `Kiln publishes ${max} pages at a time for an invited editor. Publish these ${max} first, then the rest.`;
export const firstPagesLabel = (n) => `Publish these ${n} first`;

/** A set past one of publish-set.js's limits, said in the sheet. `pages`: how many pages the set holds. One page with too many pictures goes from the page itself. */
export function overText(over, pages = 2) {
  if (!over) return '';
  if (over.what === 'pictures' && pages < 2) return `This page holds ${over.count} new pictures, and Kiln sends ${over.max} at a time from this list. Open the page and publish it there.`;
  if (over.what === 'pictures') return `Kiln sends ${over.max} new pictures at a time, and these hold ${over.count}. Publish the first pages now, then the rest.`;
  return `Kiln publishes ${over.max} pages at a time, and this would change ${over.count}. Publish these ${over.max} first, then the rest.`;
}

/**
 * A set whose files pass the limit. The pages of a set never pass it
 * themselves (firstPages), so the files over it come from a shared part, which
 * goes to every page that has it: publishing fewer pages changes nothing. Said
 * in the sheet, with the way that works.
 */
export const sharedOverText = (over, editor = false) => `Kiln publishes ${over.max} pages at a time${editor ? ' for an invited editor' : ''}, and a part shared across pages would change ${over.count}. Publish that part from its own page with “Only this page”.`;

/** Of a set's pages ([{ path, copy }]), the files of those whose waiting changes include a shared part. */
export function sharedPagePaths(entries) {
  const paths = [];
  for (const e of entries || []) {
    if (!e || !e.path || paths.includes(e.path)) continue;
    if (Object.values(savedMore(e.copy)).some(m => m && m.shared === true)) paths.push(e.path);
  }
  return paths;
}

/** Something that stops the whole set, said in the sheet. */
export function blockedText(blocked, nameOf = (p) => p) {
  const b = (blocked || [])[0];
  if (!b) return '';
  if (b.reason === 'picture') return `Two pages each added a different picture called ${String(b.path).split('/').pop()}. Publish one of those pages from the page itself first.`;
  return `A list on ${nameOf(b.path)} cannot be published from here without losing something. Open that page and publish it from there.`;
}

/** Why a change is still waiting after a set, for the done line. */
const LEFT_WHY = {
  part_gone: 'the part it changed is no longer on the page',
  not_applied: 'it could not be put into the page',
  page_gone: 'its page is no longer on the site',
  not_utf8: 'its page is not saved as plain text Kiln can write',
  no_page: 'Kiln does not know which file it belongs to',
  picture_gone: 'this browser no longer holds the picture it added',
  not_in_file: 'it holds code that the page’s file does not have there',
};

/** The line when a set is done: "Published 3 pages as one change. 1 edit is still waiting: …". */
export function setDoneText({ pages, left = [] }) {
  const head = pages ? `Published ${plural(pages, 'page')} as one change.` : 'Nothing needed publishing: the pages already read that way.';
  if (!left.length) return pages ? `${head} The site is rebuilding once.` : head;
  const reasons = [...new Set(left.map(l => l.reason))];
  const why = reasons.length === 1 && LEFT_WHY[reasons[0]] ? `: ${LEFT_WHY[reasons[0]]}` : '';
  return `${head} ${left.length === 1 ? '1 edit is' : `${left.length} edits are`} still waiting${why}.`;
}

/** What the "going live" watch after a set is called: "Your 2 pages" (the live line reads "Your 2 pages: live ✓"). */
export const setDeployName = (pages) => (pages > 1 ? `Your ${pages} pages` : 'Your page');

/** The "going live" line after a set: "Your 2 pages are going live… usually under a minute". */
export const setGoingLine = (pages) => `${setDeployName(pages)} ${pages > 1 ? 'are' : 'is'} going live… usually under a minute`;

/** How long the done line after a set is left to be read before the "going live" line may take its place (ms). */
export const SET_DONE_STAYS = 5000;

/**
 * The question when someone else changed a part of a set's page since it was
 * edited here. `page` is the page's title, or null for the page that is open.
 * Its own words: the question for sites a generator builds
 * (source-fields.js theirsOrMine) says something else happened.
 */
export function setTheirsOrMine({ part, page, theirs, mine } = {}) {
  const clip = (t) => { const s = String(t ?? ''); return s.length > 600 ? `${s.slice(0, 600)}…` : s; };
  const where = String(page ?? '').trim() ? `on “${String(page).trim()}”` : 'on this page';
  return {
    title: 'Someone else changed this',
    body: `${String(part || 'A part').trim()} ${where} was changed by someone else since you edited it.`,
    theirs: clip(theirs) || '(nothing)',
    mine: clip(mine) || '(nothing)',
    keep: 'Keep theirs',
    use: 'Use mine',
    note: 'Keep theirs discards your edit. Use mine publishes yours in its place.',
  };
}

/**
 * A saved copy of a page that is not open, with every HTML value that fails
 * `safe(value, what the part held before)` taken out. Those stay waiting in storage and are not published.
 * Returns { copy, held: [key] }; `copy` is null when nothing is left to send.
 */
export function holdBack(saved, safe) {
  if (!saved || typeof saved !== 'object' || !saved.edits || typeof saved.edits !== 'object') return { copy: null, held: [] };
  const edits = {}, held = [];
  for (const [key, e] of Object.entries(saved.edits)) {
    if (!e || typeof e !== 'object') continue;
    const values = [e.html, ...(e.attrs && typeof e.attrs === 'object' ? Object.values(e.attrs) : [])];
    let ok = true;
    try { ok = (e.html === undefined || typeof e.html === 'string') && safe(e.html, saved.more?.[key]?.was); } catch { ok = false; }
    if (ok && e.attrs) ok = values.slice(1).every(v => typeof v === 'string' && !/^\s*(javascript|vbscript|data:text\/html)/i.test(v));
    if (ok) edits[key] = e; else held.push(key);
  }
  if (!Object.keys(edits).length) return { copy: null, held };
  // A content-file edit (`source`) is never in a set in this step: it is left out of the copy that is sent.
  const { source, sourceWas, ...rest } = saved;
  return { copy: { ...rest, edits }, held };
}

/**
 * A saved copy with the parts that were published (or dropped for theirs)
 * taken out. Returns the copy to write back, or null when nothing is left in
 * it, so the caller removes it. The number the button showed is not kept: it
 * no longer counts what is left.
 */
export function withoutKeys(saved, keys) {
  if (!saved || typeof saved !== 'object' || !saved.edits) return null;
  const gone = new Set(keys);
  const edits = {}, more = {};
  for (const [k, v] of Object.entries(saved.edits)) if (!gone.has(k)) edits[k] = v;
  if (saved.more && typeof saved.more === 'object') for (const [k, v] of Object.entries(saved.more)) if (!gone.has(k) && Object.hasOwn(edits, k)) more[k] = v;
  const source = saved.source && typeof saved.source === 'object' ? saved.source : {};
  if (!Object.keys(edits).length && !Object.keys(source).length && !saved.typed) return null;
  const { n, ...rest } = saved;
  const out = { ...rest, edits };
  if (saved.more) out.more = more;
  return out;
}

/**
 * Of `keys`, the ones whose value in the copy kept now is still the value
 * that was sent (`sent`, the copy the set published from). Only those are
 * cleared after a set: a part edited again meanwhile (in another tab, say)
 * stays waiting with its newer value.
 */
export function sentKeys(now, sent, keys) {
  const a = now && typeof now === 'object' && now.edits && typeof now.edits === 'object' ? now.edits : {};
  const b = sent && typeof sent === 'object' && sent.edits && typeof sent.edits === 'object' ? sent.edits : {};
  return (keys || []).filter(k => Object.hasOwn(a, k) && Object.hasOwn(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/**
 * The values of `keys` in a copy's edits, for the notice other tabs hear
 * (main.js tellOtherTabs): { key: value } for each key the copy holds.
 */
export function noticeValues(edits, keys) {
  const from = edits && typeof edits === 'object' ? edits : {};
  const out = {};
  for (const k of keys || []) if (typeof k === 'string' && Object.hasOwn(from, k)) out[k] = from[k];
  return out;
}

/**
 * Another tab says it published (or discarded) parts of the page kept under
 * `pageKey`. Of those, the parts this tab may stop showing as waiting: the
 * ones whose value here (`mine`, Map key → value, with the words in a box
 * still open) is the value that tab sent. A part typed into again here since
 * (the words not yet saved when the other tab read the copy) stays waiting
 * with the newer words; so does a part the notice carries no value for (a
 * notice from an older editor), as afterSet does with sentKeys.
 */
export function otherTabClears(said, pageKey, mine) {
  const pages = said && typeof said === 'object' && said.pages && typeof said.pages === 'object' ? said.pages : {};
  const listed = Object.hasOwn(pages, pageKey) && Array.isArray(pages[pageKey]) ? pages[pageKey] : [];
  const all = said && said.values && typeof said.values === 'object' ? said.values : {};
  const sent = Object.hasOwn(all, pageKey) && all[pageKey] && typeof all[pageKey] === 'object' ? all[pageKey] : {};
  const here = mine instanceof Map ? mine : new Map();
  return listed.filter(k => typeof k === 'string' && here.has(k) && Object.hasOwn(sent, k)
    && JSON.stringify(here.get(k)) === JSON.stringify(sent[k]));
}

/**
 * What the set sheet shows, as one string that changes when any page, part or
 * value in it does (not when only a time does). "Publish all" compares it at
 * the press with what the sheet last drew, so nothing goes that was not shown.
 */
export function setSeen(entries) {
  return JSON.stringify((entries || []).map(e => [e.key, e.path, e.copy?.edits || {}, e.copy?.source || null]));
}

/**
 * A change the set dropped that no longer waits: the person kept the other
 * words ('theirs'), or a newer edit of their own to the same shared part went
 * to every page in its place ('older'). While that newer edit is itself left
 * waiting (`left`: its page or its part is gone), the older one waits with it,
 * so none of the person's words are lost.
 */
export function setDropped(d, left = []) {
  if (!d) return false;
  if (d.reason === 'theirs') return true;
  return d.reason === 'older' && !(left || []).some(l => l && l.key === d.key);
}

/**
 * What a set leaves nothing waiting of: Map path → [key], the parts it
 * published (or that the file already read as) and the parts it dropped.
 * A part left waiting is in neither.
 */
export function setClears(res) {
  const clear = new Map();
  const add = (path, keys) => clear.set(path, [...new Set([...(clear.get(path) || []), ...keys])]);
  for (const p of (res && res.published) || []) add(p.path, p.keys);
  for (const d of (res && res.dropped) || []) if (setDropped(d, res.left)) add(d.path, [d.key]);
  return clear;
}

/** The file a saved copy is for, read with care (saved-edits.js savedPage), or null. */
export function copyPath(saved) {
  return savedPage(saved)?.path || null;
}

/**
 * Whether this page's staged changes can go in a set: text and attribute
 * edits and new pictures only. Anything else (an added or removed section, a
 * part made editable, a whole-page restore, a content-file edit, a page whose
 * file is not known) is published from the page itself.
 */
export function canJoinSet({ path, structural = 0, restoring = false, source = 0 }) {
  return !!path && !structural && !restoring && !source;
}

/**
 * Which pages go in this publish: the first `max`, this page first. `pages`
 * are { path } in the order the sheet shows them. Returns the paths.
 */
export function firstPages(pages, max) {
  const seen = [];
  for (const p of pages) if (p.path && !seen.includes(p.path)) seen.push(p.path);
  return Number.isFinite(max) && max > 0 ? seen.slice(0, max) : seen;
}
