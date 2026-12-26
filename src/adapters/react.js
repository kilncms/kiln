/**
 * React source adapter: the words of an app made with Lovable, Bolt, v0 or by
 * hand, once they have been moved into words files (docs/source-mode.md).
 *
 * A words file is a JSON file beside the app's code that holds the words of
 * one component file: src/components/Hero.tsx has src/kiln/components/Hero.json,
 * and in an app without src/, app/page.tsx has kiln/app/page.json. The code
 * reads its words from there, so an edit never touches code.
 *
 * What this adapter may do is one thing: put another string where a string is.
 * It adds no key and removes none (the code would show nothing, or fail, where
 * a word it reads is missing), and it writes no other JSON file of the
 * repository. Everything outside the changed string keeps its bytes. React
 * writes the words as text, so no value can become markup.
 *
 * A place whose last key is `src` or `href` holds an address, one called `alt`
 * a picture's description (app-address.js): the file itself says so, and never
 * whoever asks. An address takes another address and nothing else.
 *
 * Pointers are RFC 6901 from the top of the file: /h1, /features/0/title.
 */

import { parsePointer } from './pointer.js';
import { applyJsonEdits, validateJson } from './json-splice.js';
import { isWordsFile, placeName } from './words-file.js';
import { placeKind, addressProblem } from './app-address.js';

/** The longest text one part may hold, in characters. */
export const WORDS_MAX = 20000;

const NOT_A_PLACE = new Set(['__proto__', 'prototype', 'constructor']);
const isObject = (v) => !!v && typeof v === 'object';

/** The value at `segs`, by the file's own keys only; undefined when there is none. */
function at(json, segs) {
  let v = json;
  for (const seg of segs) {
    if (!isObject(v) || NOT_A_PLACE.has(seg)) return undefined;
    if (Array.isArray(v) && !/^(?:0|[1-9]\d*)$/.test(seg)) return undefined;
    if (!Object.hasOwn(v, seg)) return undefined;
    v = v[seg];
  }
  return v;
}

/** Every string of the file with its pointer, in the file's order. */
function strings(json, path = [], out = []) {
  if (typeof json === 'string') out.push({ path, value: json });
  else if (isObject(json)) for (const k of Object.keys(json)) strings(json[k], [...path, k], out);
  return out;
}

const RUNS = /^(?:(?:javascript|vbscript):|data:(?:[\w.+-]+\/|[,;]))/i;
const runs = (v) => RUNS.test(v.replace(/[\u0000-\u0020\u007f-\u00a0]/g, ''));
/**
 * What stands at a place that holds `had`: 'src', 'href', 'alt', or null for words. A list of the app may call a text
 * `src` ("Source: BBC"); the reader takes addresses only from what is one, so a value that is none is such a text.
 */
const kindOf = (segs, had) => { const kind = placeKind(segs); return kind && (kind === 'alt' || !addressProblem(kind, had)) ? kind : null; };
/** How many items a list has: an array, or one written as { "0": …, "1": … } for an app whose type check asks for that. Null for anything else. */
const itemsOf = (v) => (Array.isArray(v) ? v.length : isObject(v) && Object.keys(v).length && Object.keys(v).every((k, i) => k === String(i)) ? Object.keys(v).length : null);
const parseJson = (text) => { try { return JSON.parse(text); } catch { return undefined; } };

export default {
  id: 'react',
  displayName: 'React',

  /** Which file paths this adapter will write at all. */
  canEdit(path) {
    return isWordsFile(path);
  },

  /** An app whose words have been moved. Any other React app is not this adapter's yet. */
  detect(files) {
    return (files || []).some(f => isWordsFile(f)) ? 0.9 : 0;
  },

  /** Which file a page's words are in cannot be told from its address: the marks on the page say it. */
  mapRoute() {
    return [];
  },

  parse(text) {
    return { json: parseJson(String(text)) };
  },

  /** One pointer's value now; undefined when the file has none there. */
  read(parsed, pointer) {
    const segs = Array.isArray(pointer) ? pointer : parsePointer(String(pointer));
    return segs && segs.length ? at(parsed.json, segs) : undefined;
  },

  /** What kind of place a pointer names in the file as it is: 'src', 'href', 'alt', or null for words and for no place. */
  kindAt(parsed, pointer) {
    const segs = parsePointer(String(pointer || '')), had = segs && segs.length ? at(parsed.json, segs) : undefined;
    return typeof had === 'string' ? kindOf(segs, had) : null;
  },

  /** The file at a glance, for History's preview: each string under its place, written as words. */
  fields(text) {
    const fields = {};
    for (const s of strings(parseJson(String(text)))) fields[placeName(s.path)] = s.value;
    return { format: 'json', fields, body: '' };
  },

  // No newEntry: this adapter makes, copies and removes no files.

  /**
   * The contract of every adapter: { content, applied: [key], skipped: [{ key, reason }] }.
   * An empty value means something in two places only: a picture that needs no description, and an address that gives
   * way to the picture the code brings (`kilnWords.img.src || hero`). The file cannot tell whether the code does, so
   * whoever read the code says it: `ownPicture` on the edit.
   */
  applyEdits(text, edits, path) {
    const raw = String(text);
    const skipped = [];
    const none = (reason) => ({ content: raw, applied: [], skipped: (edits || []).map(e => ({ key: e.key ?? e.pointer, reason })) });
    if (!this.canEdit(path)) return none('file type not editable by this adapter');
    const json = parseJson(raw);
    if (!isObject(json)) return none('file is not a words file');
    const good = [];
    for (const e of edits || []) {
      const key = e.key ?? e.pointer;
      const no = (reason) => skipped.push({ key, reason });
      const segs = parsePointer(String(e.pointer || ''));
      if (!segs || !segs.length || segs.some(s => NOT_A_PLACE.has(s))) { no('malformed pointer'); continue; }
      const had = at(json, segs);
      if (had === undefined) { no('pointer not found in source'); continue; }
      if (typeof had !== 'string') { no('type mismatch'); continue; }
      if (typeof e.value !== 'string' || (e.type && e.type !== 'string' && e.type !== 'text')) { no('unsupported value type'); continue; }
      const kind = kindOf(segs, had);
      const mayBeEmpty = e.value === '' && (e.value === had || kind === 'alt' || (kind === 'src' && e.ownPicture === true));
      if (!e.value.trim() && !mayBeEmpty) { no('empty'); continue; }   // a text with no words cannot be clicked again
      if (e.value.length > WORDS_MAX) { no('too long'); continue; }
      // Words are only ever shown. An address that runs code is refused all the same, should an app make a link of one.
      if (runs(e.value)) { no('script markup is not allowed'); continue; }
      const wrong = kind && addressProblem(kind, e.value);
      if (wrong) { no(wrong); continue; }
      good.push({ key, segs, value: e.value });
    }
    if (!good.length) return { content: raw, applied: [], skipped };
    const r = applyJsonEdits(raw, good);
    skipped.push(...r.skipped);
    if (r.text === null || !r.applied.length) return { content: raw, applied: [], skipped };
    // Read back as the app reads it: a key written twice, say, would take the edit in a place nobody reads.
    const now = parseJson(r.text);
    if (good.some(e => r.applied.includes(e.key) && at(now, e.segs) !== e.value)) return none('edit would corrupt the file');
    return { content: r.text, applied: r.applied, skipped };
  },

  /**
   * An earlier version put back into the file as it is now: the strings both
   * hold get their earlier words. The file is not put back whole, because the
   * code may read keys by now that the earlier version does not have, and an
   * app that reads a missing key shows nothing at all. A list that has more or
   * fewer items by now stays as it is: its places mean other items, and the
   * words of one would land in another. An earlier address is held to the rule
   * for addresses as a new one is, and stays out when it does not pass.
   * `ownPicture(segs)`: does the code bring a picture for an empty address there?
   * `addresses: false`: pictures and links stay as they are.
   * Returns { text, kept } (`kept`: something of the earlier version was left
   * out), or null when either is not a words file.
   */
  putBack(current, earlier, path, { ownPicture = () => false, addresses = true } = {}) {
    const now = parseJson(String(current));
    const then = parseJson(String(earlier));
    if (!isObject(now) || !isObject(then)) return null;
    const sameLists = (segs) => segs.every((_, i) => {
      const a = at(now, segs.slice(0, i)), b = at(then, segs.slice(0, i));
      return itemsOf(a) === null || itemsOf(a) === itemsOf(b);
    });
    const other = strings(now).map(s => ({ segs: s.path, was: s.value, value: at(then, s.path) })).filter(e => typeof e.value === 'string' && e.value !== e.was);
    const fits = (e) => {
      const kind = placeKind(e.segs);
      if (!kind) return true;
      if (kind !== 'alt' && addressProblem(kind, e.was) && addressProblem(kind, e.value)) return !runs(e.value);   // words, then and now
      return addresses && !runs(e.value) && !addressProblem(kind, e.value) && (kind !== 'src' || e.value !== '' || ownPicture(e.segs));
    };
    const edits = other.filter(e => sameLists(e.segs) && fits(e)).map((e, i) => ({ key: String(i), segs: e.segs, value: e.value }));
    const kept = edits.length < other.length;
    if (!edits.length) return { text: String(current), kept };
    if (!this.canEdit(path)) return null;
    const r = applyJsonEdits(String(current), edits);
    return r.text === null || r.applied.length !== edits.length ? null : { text: r.text, kept };
  },

  /** Cheap check before the commit: null, or a plain reason. */
  validate(text) {
    const bad = validateJson(String(text));
    if (bad) return `the words file is not valid JSON: ${bad}`;
    return isObject(parseJson(String(text))) ? null : 'the words file holds no words';
  },

  buildHints() {
    return { framework: 'React' };
  },

  sensitivePaths() {
    return ['.kiln/'];
  },
};
