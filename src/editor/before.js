/**
 * What a waiting edit was made against, kept from when it was made.
 *
 * A page's unpublished edits are kept in this browser with what each part held
 * when the person began editing it (`was`), a list as the page showed it before
 * the edit (`base`), and the version of the file (`sha`) (saved-edits.js
 * pageRecord). Publishing compares those with the file as it is then, so a
 * change someone else published to the same part meanwhile is asked about and
 * never written over.
 *
 * When the page is loaded again and the edits are put back, the page's own
 * reading of the file is newer, and it may already hold the words someone else
 * published to that part. Taken from that fresh reading, the "before" would
 * match their words, nothing would look changed, and their words would be
 * published over without a question. So what the kept copy said is carried
 * forward for every edit that came back with it, for as long as that edit
 * stays waiting; an edit published or dropped since starts afresh if it is
 * edited again.
 *
 * Pure: tested in node (test/before.test.js).
 */
import { savedPage, savedMore, savedSourceWas } from './saved-edits.js';
import { wordsUnder } from '../engine.js';

// A picture's file, its description and a link's address are attributes of a part. Each is compared under a name of its
// own beside the part's words: "hero\u0001src".
const ATTR = '\u0001';
/** The name one edit is compared under. */
export const comparedAs = (e) => (e.attr === undefined ? e.key : `${e.key}${ATTR}${e.attr}`);
/** The part a compared name belongs to. */
export const partNamed = (name) => String(name).split(ATTR)[0];
/** `values` with what `text` holds for each attribute the edits change. */
export function withAttrs(values, text, edits) {
  const of = (edits || []).filter(e => e.attr !== undefined);
  if (!of.length || typeof text !== 'string') return values;
  const out = Object.assign(Object.create(null), values);
  wordsUnder(text, of).forEach((v, i) => { if (typeof v === 'string') out[comparedAs(of[i])] = v; });
  return out;
}

/** From a copy read back from storage: what its edits were made against, or null when it says nothing. */
export function priorFacts(stored) {
  const page = savedPage(stored);
  if (!page) return null;
  const more = savedMore(stored);
  const sourceWas = savedSourceWas(stored);
  if (!Object.keys(more).length && !Object.keys(sourceWas).length) return null;
  return { path: page.path, sha: page.sha || null, more, sourceWas };
}

/** What `prior` says one part's edit was made against: { was?, base? }, or null when it says nothing for it. */
export function carried(prior, key) {
  const m = prior && prior.more && Object.hasOwn(prior.more, key) ? prior.more[key] : null;
  if (!m || typeof m !== 'object') return null;
  const out = {};
  if (typeof m.was === 'string') out.was = m.was;
  if (typeof m.base === 'string') out.base = m.base;
  if (m.attrs && typeof m.attrs === 'object') out.attrs = m.attrs;
  return Object.keys(out).length ? out : null;
}

/** `prior` holding only the parts still waiting in `edits` and `source`, or null when none is left. */
export function keepWaiting(prior, edits, source) {
  if (!prior) return null;
  const more = {};
  for (const key of Object.keys(prior.more || {})) {
    if (edits && Object.hasOwn(edits, key)) Object.defineProperty(more, key, { value: prior.more[key], enumerable: true, writable: true, configurable: true });
  }
  const sourceWas = {};
  for (const ref of Object.keys(prior.sourceWas || {})) {
    if (source && Object.hasOwn(source, ref)) Object.defineProperty(sourceWas, ref, { value: prior.sourceWas[ref], enumerable: true, writable: true, configurable: true });
  }
  if (!Object.keys(more).length && !Object.keys(sourceWas).length) return null;
  return { ...prior, more, sourceWas };
}

/**
 * The version of the file to keep beside the edits: the kept copy's while an
 * edit still rests on what it said, else this reading's. A kept copy that had
 * no version (its page could not be read back after a publish) keeps none:
 * this reading's version beside what the older copy said would tell a set the
 * file has not changed since the edit, and the check of its parts would be
 * skipped. With no version a set compares part by part.
 */
export function factsSha(prior, path, sha) {
  if (prior && prior.path === path && Object.keys(prior.more || {}).length) return prior.sha || null;
  return sha;
}

/**
 * Which of `keys` someone else has changed in the file since the person began
 * editing them. `freshSha` and `freshValues()` are the file as it is now (the
 * values are read only when needed); `pageSha` and `baseline` are this page's
 * own reading of it; `prior` is what came back with edits that were put back.
 * With no `prior` this is exactly the check a one-page publish always made.
 */
export function changedUnder({ keys, freshSha, freshValues, pageSha, baseline = {}, prior = null }) {
  const kept = (k) => {
    const c = carried(prior, partNamed(k)), attr = String(k).split(ATTR)[1];
    if (attr === undefined) return c ? c.was : undefined;
    return c?.attrs && Object.hasOwn(c.attrs, attr) ? c.attrs[attr] : undefined;
  };
  const before = (k) => { const was = kept(k); return was !== undefined ? was : baseline[k]; };
  // An edit put back after a reload rests on an older reading than this page's: then the file is compared even when it has not changed since the page was loaded.
  const older = keys.some(k => { const was = kept(k); return was !== undefined && was !== baseline[k]; });
  if (freshSha === pageSha && !older) return [];
  const now = freshValues() || {};
  return keys.filter(k => Object.hasOwn(now, k) && before(k) !== undefined && now[k] !== before(k));
}

/**
 * The same question asked of the very text that is about to be written.
 *
 * The check before a publish reads the file once, and the write reads it again
 * some seconds later: pictures and forms are saved in between. `seen` is what
 * that first look found for `keys` (null when it could not be made, so nothing
 * was asked), and `now` is what the file holds at the write. A part somebody
 * published meanwhile is named here, and nothing is written over it.
 */
export function changedSinceLook({ keys, seen = null, now, sameFile = false, baseline = {}, prior = null }) {
  if (!seen) return changedUnder({ keys, freshSha: sameFile ? 'same' : 'other', freshValues: () => now, pageSha: 'same', baseline, prior });
  return keys.filter(k => Object.hasOwn(now, k) && Object.hasOwn(seen, k) && now[k] !== seen[k]);
}

/** Why nothing was written when that finds something. Pressing Publish again asks about it. */
export const CHANGED_JUST_NOW = 'Someone else has just published a change to the same words. Press Publish again to choose which ones stay.';

/**
 * After "Reload & review": the person has been shown that someone else changed
 * these parts and chose to look again, so what the file holds now becomes what
 * their edits rest on. Without this, the same question would come back after
 * every reload. Returns the new `prior`.
 */
export function reviewed(prior, { path, sha, keys, values }) {
  const base = prior && prior.path === path ? prior : { path, sha, more: {}, sourceWas: {} };
  const more = { ...base.more };
  for (const k of keys) {
    if (!Object.hasOwn(values, k)) continue;
    const part = partNamed(k), attr = String(k).split(ATTR)[1], had = Object.hasOwn(more, part) ? more[part] : {};
    Object.defineProperty(more, part, { value: attr === undefined ? { ...had, was: values[k] } : { ...had, attrs: { ...had.attrs, [attr]: values[k] } }, enumerable: true, writable: true, configurable: true });
  }
  return { ...base, path, sha, more };
}
