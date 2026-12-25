/**
 * Newer words are never replaced silently.
 *
 * Two places write words that were chosen earlier, by somebody who looked at
 * the page as it was then: a script or an assistant with an API token, and an
 * owner who approves a suggestion. Saving by key keeps everybody else's parts
 * of the page as they are, but the part itself was written over whatever it
 * had come to say meanwhile. Here is what tells the two apart:
 *
 *   rev     a short fingerprint that comes with each field when it is read
 *           and may go back with an edit. Two halves, "<words>-<attributes>",
 *           because a link's words and its address are changed one by one.
 *   was     what a waiting suggestion remembers of the words it replaces
 *
 * A fingerprint is no secret and proves nothing: whoever leaves it out writes
 * as before. It only has to be another one when the words are others. Spaces
 * and line ends do not count, so a file saved by another program is not a
 * change. An edit that asks for what the page already says never clashes: that
 * is the same request sent twice, and nothing is lost by it.
 */

import { attrNameAllowed, indexHtml, wordsUnder } from '../src/engine.js';

/** What a rev looks like. Anything else sent as one is a mistake worth telling. */
const REV = /^[0-9a-z]{1,16}-[0-9a-z]{1,16}$/;
export const isRev = (rev) => typeof rev === 'string' && REV.test(rev);

/** The longest words a suggestion remembers as they are; of longer ones it keeps the fingerprint. */
export const WAS_MAX = 20000;

const plain = (text) => String(text).replace(/\s+/g, ' ').trim();

/** 53 bits of a text, in base 36 (cyrb53: short, quick, and no waiting for crypto.subtle for each of 500 fields). */
function print(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** null (nothing there) is not the same as no words. */
const printWords = (words) => (words === null ? 'none' : print(plain(words)));

/** The fingerprint of one field of `raw` as indexHtml found it: its words, and the attributes an edit may write. */
export function revOf(raw, field) {
  const words = field.inner ? raw.slice(field.inner.start, field.inner.end) : null;
  const attrs = [...field.has].filter(([name]) => attrNameAllowed(name)).map(([name, value]) => `${name}=${plain(value)}`).sort();
  return `${printWords(words)}-${print(attrs.join('\n'))}`;
}

const suggestedBy = (e) => String(e.attr !== undefined ? e.value : e.html);
const saysAlready = (e, now) => now !== null && plain(now) === plain(suggestedBy(e));

/**
 * The edits whose `rev` is no longer the page's: [{ key, attr?, current, rev }],
 * with the words as they are now and their rev (both null when the part is
 * gone). Edits sent without a rev are not looked at.
 */
export function changedUnderRev(raw, edits) {
  if (!edits.some(e => e.rev !== undefined)) return [];
  const { fields } = indexHtml(raw);
  const now = wordsUnder(raw, edits, fields);
  const out = [];
  edits.forEach((e, i) => {
    if (e.rev === undefined) return;
    const field = fields.get(e.key);
    const rev = field ? revOf(raw, field) : null;
    const half = e.attr !== undefined ? 1 : 0;
    if (rev && rev.split('-')[half] === e.rev.split('-')[half]) return;
    if (saysAlready(e, now[i])) return;
    out.push({ key: e.key, ...(e.attr !== undefined && { attr: e.attr }), current: now[i], rev });
  });
  return out;
}

/** The fields a write changed, each with its new rev (null: no longer on the page), so its sender can go on without reading again. */
export function revsAfter(before, after, inScope) {
  const a = indexHtml(before).fields, b = indexHtml(after).fields;
  const out = {};
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    if (!inScope(key)) continue;
    const then = a.has(key) ? revOf(before, a.get(key)) : null, now = b.has(key) ? revOf(after, b.get(key)) : null;
    if (then !== now) out[key] = now;
  }
  return out;
}

/**
 * The edits of a suggestion as they are stored: nothing but what an edit is
 * made of, and what each one replaces.
 *   raw    the page as the service reads it now, or null when it could not be read
 *   edits  as sent. An editor may send `was` with one: the words its page had
 *          when it was opened.
 * The service's own reading is what counts. The editor's stands in when there
 * is none, and also when the two differ: then the page changed while the
 * person was writing, and the words they had before them are the older ones.
 * Believing the editor there can only make the owner be asked, never keep a
 * question from them.
 */
export function rememberWords(raw, edits) {
  const now = raw === null ? null : wordsUnder(raw, edits);
  return edits.map((e, i) => {
    const kept = e.attr !== undefined ? { key: e.key, attr: String(e.attr), value: String(e.value) } : { key: e.key, html: String(e.html) };
    const theirs = typeof e.was === 'string' && e.was.length <= WAS_MAX ? e.was : undefined;
    let was = now ? now[i] : theirs;
    if (now && theirs !== undefined && was !== null && plain(theirs) !== plain(was)) was = theirs;
    if (was === undefined) return kept;
    return was !== null && was.length > WAS_MAX ? { ...kept, wasRev: printWords(was) } : { ...kept, was };
  });
}

/** The same edits without what they remember: once a suggestion is decided there is nothing left to compare. */
export function forgetWords(edits) {
  return (edits || []).map(({ was, wasRev, ...e }) => e);
}

/**
 * The parts whose words changed since a suggestion was made:
 * { changed: [{ key, attr?, was?, now, suggested }], seen }. `was` is missing
 * when it was too long to keep; `now` is null when the part is gone. `seen`
 * stands for the words as they are now: whoever approves all the same sends it
 * back, so their yes is to these words and not to ones that come after.
 */
export function changedSinceSuggested(raw, edits) {
  const now = wordsUnder(raw, edits);
  const changed = [];
  edits.forEach((e, i) => {
    if (e.was === undefined && e.wasRev === undefined) return;   // from before suggestions remembered
    if ((e.wasRev ?? printWords(e.was)) === printWords(now[i]) || saysAlready(e, now[i])) return;
    changed.push({ key: e.key, ...(e.attr !== undefined && { attr: e.attr }), ...(e.was !== undefined && { was: e.was }), now: now[i], suggested: suggestedBy(e) });
  });
  return { changed, seen: changed.length ? print(changed.map(c => [c.key, c.attr || '', printWords(c.now)].join('\n')).join('\n\n')) : null };
}
