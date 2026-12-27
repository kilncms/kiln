/**
 * Source-mode decision logic (SOURCE-MODE-SPEC §5, §8, §9, §14 and
 * SOURCE-MODE-IMPL "Worker endpoints").
 *
 * Everything here is PURE — no fetch, no env, no KV — so the refusal and
 * validation rules behind POST /source/commit|revert|duplicate unit-test
 * without a GitHub call in sight; worker/index.js keeps only the fetch glue.
 * The worker's own path guards (isSensitivePath, pathInScope) and the safety
 * primitives (engine.safeUrl, sanitize-guard.checkFragment) are injected at
 * the call site rather than re-implemented — single source of truth.
 */

import { getAdapter, adapterIds } from '../src/adapters/index.js';
import { safeSourcePath, parsePointer } from '../src/adapters/pointer.js';
import { riskyUrls, pictureUrls } from '../src/adapters/markdown.js';
import { picturePlace } from '../src/adapters/pictures.js';
import { frontmatterRange, readFrontmatterValue } from '../src/adapters/frontmatter.js';
import { isHtmlPath, settingsBlock } from './sanitize-guard.js';
import { hasSectionLimit, SECTION_REFUSALS } from './section-scope.js';
import { isWordsFile, publicFile } from '../src/adapters/words-file.js';
import { addressProblem, placeKind } from '../src/adapters/app-address.js';
import { wordsImportOf, WORDS_NAME } from '../src/react-firstpass.js';

/** Per-request edit cap (IMPL contract rule 3: 1..100). */
export const SOURCE_EDITS_MAX = 100;

/** Exact copy for a vanished content file (IMPL contract rule 5). */
export const SOURCE_FILE_GONE =
  'That content file no longer exists — the page may have been rebuilt since you loaded it. Reload.';

// ─── What a content file tells the site's build ──────────────────────────────
// Some settings at the top of a content file do more than hold words: `layout`
// names a file the build loads and runs (Astro takes an address with code in
// it), `permalink` says where the page is written, `templateEngineOverride`
// and `eleventyComputed` make the build run what the file holds. Those are
// the owner's: an invited editor's change keeps each as it is. A layout named
// by one plain word is a choice from a list, not a file, and stays open.
const BUILD_SETTING = /^(?:layout|permalink|templateengineoverride|eleventycomputed|eleventydataschema|setup)$/i;
const PLAIN_LAYOUT = (name, value) => /^layout$/i.test(name) && typeof value === 'string' && /^[\w -]{1,40}$/.test(value);
export const BUILD_SETTING_REFUSED = 'only the site owner can change a setting that steers how the site is built';
export const MDX_CODE_REFUSED = 'only the site owner can add MDX code: components, { … }, imports and exports';
export const BUILD_TAG_REFUSED = 'only the site owner can add {{ … }} or {% … %} to a site that Astro does not build';
// Read by Hugo and Jekyll: where a page is written, what reads its text, and settings handed on to the pages under it.
// Elsewhere `url` is a plain address, so these count only where Astro does not build the site (`elsewhere`).
const BUILD_SETTING_ELSEWHERE = /^(?:url|markup|aliases|cascade|outputs|redirect_from|redirect_to)$/i;

const atTop = (text) => String(text ?? '').replace(/^\uFEFF?\s*/, '');
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
/** A block that names no such setting in any way a build could read: no word of them, and nothing YAML spells or joins otherwise. */
const saysNothing = (block) => !/layout|permalink|templateengine|eleventy|setup|url|markup|aliases|cascade|outputs|redirect_|<<|\\|(?:^|[\s[{,:?-])!/im.test(block) && /^(?:---|\+\+\+)[ \t]*\r?\n/.test(block);

/**
 * Those settings of a content file, each as text, by where it stands. A block that Kiln and a build may read differently
 * counts as a whole, unless it names none of them. A block that joins one group into another (`<<`) is looked through.
 */
function buildSettings(text, counts) {
  const t = atTop(text), block = settingsBlock(t), out = new Map();
  if (!block) return out;
  const r = frontmatterRange(t);
  let all = null;
  if (r && r.format !== 'json' && r.fmEnd + 3 === block.length) { try { all = readFrontmatterValue(r.format, t.slice(r.fmStart, r.fmEnd), []); } catch { all = null; } }
  if (!all || typeof all !== 'object') return saysNothing(block) ? out : out.set('', block);
  const joins = block.includes('<<');
  const look = (group, at) => {
    for (const [k, v] of Object.entries(group)) {
      if (k === '<<' || counts(k)) out.set(at + k, asText(v));
      if (joins && v && typeof v === 'object') look(v, `${at}${k}/`);
    }
  };
  look(all, '');
  return out;
}

/**
 * Would this change of a content file by an invited editor steer the build? True when a setting above is new or
 * another, or when a file with no settings gets a block of them. `fresh`: a new entry, which always has a block.
 * `elsewhere`: a site that something other than Astro builds.
 */
export function changesBuild(before, after, { fresh = false, elsewhere = false } = {}) {
  const counts = (k) => BUILD_SETTING.test(k) || (elsewhere && BUILD_SETTING_ELSEWHERE.test(k));
  const had = buildSettings(before, counts), has = buildSettings(after, counts);
  if (!fresh && !settingsBlock(atTop(before)) && settingsBlock(atTop(after))) return true;
  return [...has].some(([k, v]) => v !== had.get(k) && !PLAIN_LAYOUT(k, v));
}

/**
 * Rule 1: who may source-edit at all. Suggest-mode has no source pipeline yet
 * (v1 — SOURCE-MODE-IMPL "Out of scope"), and review-mode is comment-only
 * everywhere. Applies to commit AND revert/duplicate: all three are direct
 * writes to the live branch — same door, same lock as /schedule.
 * Returns { status, error } to refuse, or null to proceed.
 */
export function sourceModeRefusal(actor) {
  if (!actor) return { status: 401, error: 'unauthorized' };
  if (actor.mode === 'review') return { status: 403, error: 'review-mode: comment-only access' };
  if (actor.mode === 'suggest') return { status: 403, error: 'suggest-mode: source edits can’t be proposed yet' };
  return null;
}

/** Whether this person may change only some parts of pages. The owner never is. */
const limitedToParts = (actor) => !!actor && !actor.admin && hasSectionLimit(actor.keys);

/**
 * Rule 2: the path gauntlet, in contract order — safeSourcePath (the attribute
 * is attacker-controlled, §14), the worker's sensitive denylist, the actor's
 * path scope, adapter.canEdit, and the adapter's own sensitivePaths() by
 * prefix. Applied to every actor, admins included — a source endpoint never
 * writes config/code, whoever asks.
 *
 * `adapter`: the resolved adapter for /source/commit. For revert/duplicate
 * pass `anyEditable: true` instead — the file must be editable by ANY
 * registered adapter or be an HTML page (a revert restores whatever the failed
 * commit touched), and the UNION of every adapter's sensitivePaths() applies
 * (fail closed).
 *
 * Returns { status, error } to refuse, or { file } (normalized) to proceed.
 */
export function refuseSourcePath(file, actor, { isSensitivePath, pathInScope }, { adapter = null, anyEditable = false } = {}) {
  const clean = safeSourcePath(file);
  if (!clean) return { status: 400, error: 'bad file path' };
  if (sourcePathSensitive(clean, isSensitivePath)) return { status: 403, error: 'forbidden path for editor' };
  if (!pathInScope(clean, actor && actor.paths)) return { status: 403, error: 'outside your editing scope' };
  // Somebody limited to some parts of a page: a part is an element of an HTML
  // page (section-scope.js). A content file and an app's words file have none,
  // so nothing in them is one of theirs.
  if (limitedToParts(actor) && !isHtmlPath(clean)) return { status: 403, error: SECTION_REFUSALS.contentFile.error };
  const adapters = adapter ? [adapter] : adapterIds().map(getAdapter);
  if (anyEditable) {
    const editable = isHtmlPath(clean) || adapters.some(a => { try { return !!a.canEdit(clean); } catch { return false; } });
    if (!editable) return { status: 400, error: 'file type not editable' };
  } else if (!adapter.canEdit(clean)) {
    return { status: 400, error: 'file type not editable by this adapter' };
  }
  for (const a of adapters) {
    let sens;
    try { sens = a.sensitivePaths() || []; } catch { return { status: 403, error: 'forbidden path for editor' }; }
    if (sens.some(p => p && clean.startsWith(p))) return { status: 403, error: 'forbidden path for editor' };
  }
  return { file: clean };
}

/**
 * Rules 1–3 of POST /source/commit: actor mode, adapter resolution, the path
 * gauntlet, edit-count cap, and per-edit pointer parseability. Returns
 * { status, error, detail? } to refuse the whole request, or
 * { adapter, file, cleanEdits: [{ pointer, value, type, key }] } to proceed
 * (key defaults to the pointer, mirroring adapter.applyEdits).
 */
export function validateSourceRequest({ file, edits, adapter: adapterId, actor } = {}, deps) {
  const refuse = sourceModeRefusal(actor);
  if (refuse) return refuse;
  const adapter = getAdapter(adapterId);
  if (!adapter) return { status: 400, error: 'unknown adapter', detail: String(adapterId || '') };
  const p = refuseSourcePath(file, actor, deps, { adapter });
  if (p.error) return { status: p.status, error: p.error };
  if (!Array.isArray(edits) || !edits.length || edits.length > SOURCE_EDITS_MAX) {
    return { status: 400, error: 'bad edits' };
  }
  const cleanEdits = [];
  for (const e of edits) {
    if (!e || typeof e !== 'object' || typeof e.pointer !== 'string' || !parsePointer(e.pointer)) {
      return { status: 400, error: 'bad pointer', detail: String((e && e.pointer) ?? '') };
    }
    // Refused before the file is read, so that a scheduled change hears it at once; judged again from the file (changesBuild).
    const at = parsePointer(e.pointer);
    if (!actor.admin && at[0] === 'frontmatter' && at.length > 1 && BUILD_SETTING.test(at[1]) && !(at.length === 2 && PLAIN_LAYOUT(at[1], e.value))) {
      return { status: 403, error: BUILD_SETTING_REFUSED, detail: at[1] };
    }
    const clean = { pointer: e.pointer, value: e.value, type: e.type, key: e.key ?? e.pointer };
    // A top-level field the file may not have yet (a draft mark, an order, a description): added on a line of its own.
    if (e.add === true) clean.add = true;
    // A React app's words are plain text, whatever their key is called: /body there is no Markdown text.
    // And what kind of place it is the file says (appPlaces), so what the request calls it is dropped.
    if (adapter.id === 'react') { clean.plain = true; delete clean.type; }
    // What the field held when the editor read it, when the editor says so (changedSinceRead).
    if (isSingleValue(e.was)) clean.was = e.was;
    cleanEdits.push(clean);
  }
  return { adapter, file: p.file, cleanEdits, ...(!actor.admin && { invited: true }) };
}

const isSingleValue = (v) => ['string', 'number', 'boolean'].includes(typeof v);

// ─── A field someone else changed is not written over ────────────────────────
// An edit may say what its field held when the editor read it (`was`: what
// the built page showed). When the file no longer says that, somebody changed
// the field since the page was built, and writing the edit would replace
// their change without anyone having seen it. That one edit is left out, with
// what the file says now, so the editor can show both and let the person
// choose. An edit that says nothing is written as it always was: that is how
// an editor from before this check keeps working.

/** The skip reason for an edit whose field no longer says what the editor read. */
export const CHANGED_SINCE_READ = 'changed since it was read';

const spaced = (s) => String(s).replace(/\s+/g, ' ').trim();

/**
 * An entry's text as the page shows it. The file holds markdown and the page
 * what the site made of it: a backslash before a mark is gone, the common
 * entities are their characters, and quotes, dashes and dots may have been
 * typeset. Both sides are brought to the same plain form before comparing.
 */
function proseWords(text) {
  return spaced(String(text)
    .replace(/\\([\\`*_{}[\]()#+\-.!<>~|])/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/\u2026/g, '...').replace(/[\u2013\u2014]|-{2,3}/g, '-'));
}

const YES = /^(true|yes|on)$/i;
const NO = /^(false|no|off)$/i;

/**
 * Does the file's value say what was read? Compared as a reader sees it:
 * spacing does not count (a template may put the value on a line of its own),
 * a number is a number however it is written, and an entry's text is its
 * words (proseWords).
 */
export function sameAsRead(current, was, { pointer, type, plain, kind } = {}) {
  if (kind === 'src' || kind === 'href') return current === was;      // an address is the same one or another
  if (current === null || current === undefined) return spaced(was) === '';
  if (pointer === '/body' && !plain) return proseWords(current) === proseWords(was);
  if (typeof current === 'boolean' || type === 'boolean') {
    const truth = (v) => (typeof v === 'boolean' ? v : YES.test(spaced(v)) ? true : NO.test(spaced(v)) ? false : null);
    return truth(current) !== null && truth(current) === truth(was);
  }
  if (typeof current === 'number' || type === 'number') {
    const n = (v) => (spaced(v) === '' ? NaN : Number(spaced(v)));
    if (!Number.isNaN(n(current)) || !Number.isNaN(n(was))) return n(current) === n(was);
  }
  return spaced(current) === spaced(was);
}

/**
 * The edits whose field no longer says what the editor read, as skip entries
 * with what the file says now: [{ key, reason, current }]. Looked at only when
 * an edit says what it read, and only for a single value: a field that is
 * gone, or holds a list, is the adapter's to refuse, with its own reason. An
 * edit that would write what the file already says is nobody's to ask about.
 */
export function changedSinceRead(adapter, text, file, edits) {
  const out = [];
  let parsed = null;
  for (const e of edits || []) {
    if (!isSingleValue(e.was)) continue;
    let current;
    try {
      parsed = parsed || adapter.parse(text, file);
      current = adapter.read(parsed, e.pointer);
    } catch { continue; }
    if (current === undefined || (current !== null && typeof current === 'object')) continue;
    if (sameAsRead(current, e.was, e) || sameAsRead(current, e.value, e)) continue;
    out.push({ key: e.key ?? e.pointer, reason: CHANGED_SINCE_READ, current: typeof current === 'string' ? current.trim() : (current ?? '') });
  }
  return out;
}

/**
 * What a `url` field holds: a web address, an email or a phone link, or a
 * place on this site (a path from its root, a path from here, a place on the
 * page). Nothing with a space in it, and no words: "Get tickets" is a label.
 * An empty value is let through: it clears the field.
 */
export function isAddress(value) {
  const v = String(value);
  if (v === '') return true;
  if (/[\s\u0000-\u001f\u007f]/.test(v)) return false;
  return /^(?:https?:\/\/.|mailto:.|tel:.|\/(?!\/)|\.\.?\/|[#?])/i.test(v);
}

/**
 * The reason for words in a url field. It begins the way the reason for an
 * unsafe scheme does, so an editor from before this rule says its own
 * sentence about addresses.
 */
export const NOT_AN_ADDRESS =
  'not a safe URL: it needs to start with http:, https:, mailto: or tel:, or be a path on this site such as /about';

/**
 * Rule 4: typed validation before applying (§9), per-edit and never fatal
 * (§8.1 — a bad value skips its edit, the rest of the batch still lands).
 * Returns [{ key, reason }] for the edits the commit must skip.
 *
 * Every string value that is not pinned down by a stricter shape (the
 * date/time regexes, safeUrl) runs checkFragment — markdown can contain raw
 * HTML and is not inert (§14), and a client-declared type is
 * attacker-controlled, so unknown/enum/image types fail closed into the same
 * markup check rather than skipping it.
 */
/**
 * Pictures a commit would name (rule 4, third part). A picture field holds
 * the path of a picture in the repository, in the place Astro reads it from
 * (a path from the content file, or an address under public/); anything else
 * is refused without looking. The rest are looked up before the commit: a
 * build fails on a picture that is not there. A Markdown text is looked at
 * for pictures it did not name before; one on another site is the site's own
 * business.
 *
 * Returns { check: [{ key, path }], skips: [{ key, reason }] }.
 */
export function picturesToCheck(edits, file, { currentOf = () => undefined, mdx = false } = {}) {
  const check = [];
  const skips = [];
  for (const e of edits || []) {
    const key = e.key ?? e.pointer;
    if (e.type === 'image') {
      const place = typeof e.value === 'string' ? picturePlace(file, e.value) : { why: 'not-picture' };
      if (place.why) skips.push({ key, reason: 'needs to be a picture on this site' });
      else check.push({ key, path: place.path });
      continue;
    }
    if (!isMarkdownEdit(e) || typeof e.value !== 'string') continue;
    const had = new Map();
    const before = currentOf(e);
    for (const u of typeof before === 'string' ? pictureUrls(before, { mdx }) : []) had.set(u, (had.get(u) || 0) + 1);
    for (const u of pictureUrls(e.value, { mdx })) {
      if (had.get(u)) { had.set(u, had.get(u) - 1); continue; }
      const place = picturePlace(file, u);
      if (!place.why) check.push({ key, path: place.path });
    }
  }
  return { check, skips };
}

export function typedEditProblems(edits, { safeUrl, checkFragment }) {
  const skips = [];
  for (const e of edits || []) {
    const key = e.key ?? e.pointer;
    const { value, type } = e;
    if (!['string', 'number', 'boolean'].includes(typeof value)) {
      skips.push({ key, reason: 'unsupported value type' });
      continue;
    }
    if (type === 'date') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) skips.push({ key, reason: 'needs to be a date, like 2026-09-20' });
      continue;
    }
    if (type === 'time') {
      if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) skips.push({ key, reason: 'needs to be a time, like 14:30' });
      continue;
    }
    if (type === 'url') {
      // A scheme that could run code, as always; then words that are no address at all.
      if (typeof value !== 'string' || safeUrl(value) !== value) skips.push({ key, reason: 'not a safe URL' });
      else if (!isAddress(value)) skips.push({ key, reason: NOT_AN_ADDRESS });
      continue;
    }
    if (type === 'boolean') {
      if (typeof value !== 'boolean') skips.push({ key, reason: 'needs to be true or false' });
      continue;
    }
    if (type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) skips.push({ key, reason: 'needs to be a number' });
      continue;
    }
    // string / text / untyped / unrecognized: markup check. A field that
    // holds Markdown is checked against what it holds now, once the file has
    // been read (markdownProblems): it may keep an embed it already has.
    if (typeof value === 'string' && !isMarkdownEdit(e) && checkFragment(value)) {
      skips.push({ key, reason: 'value may not contain script markup' });
    }
  }
  return skips;
}

/** An edit to a field that holds Markdown: an entry's body, or a field stamped `?type=markdown`. */
export const isMarkdownEdit = (e) => !!e && !e.plain && (e.pointer === '/body' || e.type === 'markdown');

/**
 * The second half of rule 4, for Markdown, once the file has been read: the
 * new text may hold the executable markup (scripts, handlers, frames, forms)
 * and the links that would run code (`javascript:` and the like) that the
 * field holds now, and nothing more. `currentOf(edit)` is the field's text in
 * the file ('' or undefined when it has none). Returns skips like
 * typedEditProblems.
 */
export function markdownProblems(edits, currentOf, { checkFragmentWrite, mdx = false }) {
  const skips = [];
  for (const e of edits || []) {
    if (!isMarkdownEdit(e) || typeof e.value !== 'string') continue;
    let cur = '';
    try { cur = currentOf(e); } catch { cur = ''; }
    cur = typeof cur === 'string' ? cur : '';
    const added = checkFragmentWrite(cur, e.value) || addedToken(riskyUrls(cur, { mdx }), riskyUrls(e.value, { mdx }));
    if (added) skips.push({ key: e.key ?? e.pointer, reason: 'value may not contain script markup' });
  }
  return skips;
}

function addedToken(before, after) {
  const counts = new Map();
  for (const t of before) counts.set(t, (counts.get(t) || 0) + 1);
  for (const t of after) {
    const c = counts.get(t) || 0;
    if (c > 0) { counts.set(t, c - 1); continue; }
    return t;
  }
  return null;
}

// ─── The words files of a React app ─────────────────────────────────────────

/**
 * isSensitivePath for a content file. It refuses the files a host reads by name
 * (package.json, vercel.json) in any spelling; a words file may be called
 * Package.json after its component (words-file.js leaves out the real ones), so
 * it is judged by its folders alone. Every other file is judged as it is.
 */
export function sourcePathSensitive(file, isSensitivePath) {
  return isSensitivePath(isWordsFile(file) ? String(file).replace(/[^/]+$/, 'words.json') : file);
}

/** Said when somebody asks to copy, add or remove a words file: the app's code reads each by name. */
export const WORDS_FILE_STAYS = 'the words of an app are kept in files its code reads, so Kiln adds, copies and removes none';

/**
 * Pictures and links of a React app (app-address.js), once its words file has
 * been read. What kind of place an edit names is decided from the file alone.
 * `currentOf(edit)` is what the file holds there. Returns
 *   edits   the edits, each with the `kind` of its place
 *   skips   those refused already: [{ key, reason }]
 *   check   a picture on the site itself: its file must be in the repository
 *           before anything names it
 *   empty   an address that is to give way to the picture the code brings: only
 *           where the code brings one (bringsPicture)
 */
export function appPlaces(edits, { adapter, file }, parsed) {
  const out = { edits: [], skips: [], check: [], empty: [] };
  for (const e of edits || []) {
    const kind = adapter.kindAt(parsed, e.pointer), had = adapter.read(parsed, e.pointer), edit = { ...e, kind };
    out.edits.push(edit);
    if (!kind) continue;
    if (kind !== 'src' || e.value === had) continue;
    if (e.value === '') { out.empty.push(edit); continue; }
    const why = addressProblem(kind, e.value);
    if (why) { out.skips.push({ key: e.key, reason: why }); continue; }
    const path = publicFile(file, e.value);
    if (path) out.check.push({ key: e.key, path });
  }
  return out;
}

/** Does a request name a picture or a link by its pointer? Before the file is read, for what is only written later. */
export const namesAddress = (edits) => (edits || []).some(e => placeKind(parsePointer(e.pointer)));

/** The files whose words a words file can be, in the order to look: 'src/kiln/Hero-2.json' → src/Hero-2.tsx, …, src/Hero.tsx, …. A .ts file holds lists that components share. */
export function componentsOf(file) {
  if (!isWordsFile(file)) return [];
  const segs = file.split('/');
  segs.splice(segs.indexOf('kiln'), 1);
  const own = segs.join('/').replace(/\.json$/, ''), stem = own.replace(/-[2-9]$/, '');
  return [...new Set([own, stem])].flatMap(p => ['.tsx', '.ts', '.jsx', '.js'].map(x => p + x));
}

/** Does this component read its words from `file`? */
export const readsWords = (component, code, file) => wordsImportOf(component, code, { base: '', paths: new Set([file]) }) === file;

/** Does this component read its words from `file`, and bring a picture of its own for the place `segs`: `kilnWords.img.src || hero`? */
export function bringsPicture(component, code, file, segs) {
  if (!readsWords(component, code, file)) return false;
  const place = segs.map(s => (/^\d+$/.test(s) ? `\\[${s}\\]` : `\\.${s.replace(/[^\w]/g, '\\$&')}`)).join('');
  return new RegExp(`(?<![\\w$.])${WORDS_NAME}${place}\\s*\\|\\|\\s*[A-Za-z_$]`).test(code);
}

/**
 * What going back to an earlier version writes for `file`, given its text now
 * (null when it is not there) and then: { text } or { status, error } to
 * refuse. `kept`: a list with more or fewer items than then stayed as it is,
 * or an address that may not stand there. `options` as for react.js putBack.
 * Null for any file that is no words file: those go back whole.
 * A words file keeps the keys it has now (react.js putBack), because the code
 * reads them.
 */
export function wordsPutBack(file, now, then, options = {}) {
  if (!isWordsFile(file)) return null;
  if (now === null) return { status: 404, error: SOURCE_FILE_GONE };
  const back = getAdapter('react').putBack(now, then, file, options);
  return back || { status: 422, error: 'that version is not a words file' };
}

// ─── Entries: a new one, a copy, one removed ────────────────────────────────

/** Said when a new entry would take the name of a file that is there. */
export const ENTRY_EXISTS = 'a file with that name is already there';

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const FIELDS_MAX = 50;
const BODY_MAX = 512 * 1024;

/**
 * POST /source/create, rules 1–4: who may, which file, what goes in it.
 * `fields` are the new entry's top-level front matter values (text, numbers,
 * yes/no, dates, lists of those); `body` its Markdown text (none of it may
 * run: nothing is there to keep); `copyOf` another entry to copy, with these
 * fields written over it (or added). Returns { status, error, detail? } to
 * refuse, or { adapter, file, copyOf, edits, content } to go on (`content`
 * is the new file's text when it is not a copy).
 */
export function entryRequest({ file, fields, body = '', copyOf, adapter: adapterId, actor } = {}, deps) {
  const refuse = sourceModeRefusal(actor);
  if (refuse) return refuse;
  const adapter = getAdapter(adapterId);
  if (!adapter || typeof adapter.newEntry !== 'function') return { status: 400, error: 'unknown adapter', detail: String(adapterId || '') };
  const p = refuseSourcePath(file, actor, deps, { adapter });
  if (p.error) return { status: p.status, error: p.error };
  let from = null;
  if (copyOf !== undefined && copyOf !== null) {
    const c = refuseSourcePath(copyOf, actor, deps, { adapter });
    if (c.error) return { status: c.status, error: c.error };
    from = c.file;
    if (from === p.file) return { status: 409, error: ENTRY_EXISTS };
  }
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return { status: 400, error: 'bad fields' };
  const names = Object.keys(fields);
  if (names.length > FIELDS_MAX) return { status: 400, error: 'bad fields' };
  const scalar = (v) => (typeof v === 'string' && v.length <= 10000) || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
  for (const k of names) {
    const v = fields[k];
    if (!FIELD_NAME.test(k)) return { status: 400, error: 'bad field name', detail: k };
    if (!actor.admin && BUILD_SETTING.test(k) && !PLAIN_LAYOUT(k, v)) return { status: 403, error: BUILD_SETTING_REFUSED, detail: k };
    if (!(scalar(v) || (Array.isArray(v) && v.length <= 50 && v.every(scalar)))) return { status: 400, error: 'bad field value', detail: k };
    for (const t of Array.isArray(v) ? v : [v]) {
      if (typeof t === 'string' && deps.checkFragment(t)) return { status: 422, error: 'value may not contain script markup', detail: k };
    }
  }
  if (typeof body !== 'string' || body.length > BODY_MAX) return { status: 400, error: 'bad body' };
  if (body && markdownProblems([{ pointer: '/body', value: body, key: 'body' }], () => '', { checkFragmentWrite: deps.checkFragmentWrite, mdx: /\.mdx$/i.test(p.file) }).length) {
    return { status: 422, error: 'value may not contain script markup', detail: 'body' };
  }
  // A copy's fields are written over the ones it has: as yes/no, a number or a date where that is what they are.
  const typeOf = (v) => (typeof v === 'boolean' ? 'boolean' : typeof v === 'number' ? 'number'
    : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'date' : undefined);
  const edits = names.map(k => ({ pointer: `/frontmatter/${k}`, value: fields[k], key: k, add: true, ...(typeOf(fields[k]) && { type: typeOf(fields[k]) }) }));
  return { adapter, file: p.file, copyOf: from, edits, content: from ? null : adapter.newEntry(fields, body) };
}

/**
 * Sibling names for /source/duplicate (§19: v1 "add an entry" = duplicate).
 * 'a/e.md' → ['a/e-copy.md', 'a/e-copy-2.md', … 'a/e-copy-10.md']; the caller
 * probes in order and takes the first free name. Capped so a pathological
 * directory can't turn one request into unbounded GETs.
 */
export function duplicateCandidates(file, max = 10) {
  const m = /^(.*?)(\.[^./]+)$/.exec(String(file || ''));
  if (!m) return [];
  const [, stem, ext] = m;
  const out = [`${stem}-copy${ext}`];
  for (let i = 2; out.length < max; i++) out.push(`${stem}-copy-${i}${ext}`);
  return out;
}

// ─── Several content files as one commit (a "set") ───────────────────────────
// POST /source/commit and /source/revert take { files: [...] } as a second
// form, written as ONE commit. Every rule of the one-file form holds file by
// file. Two differences, both for the set as a whole: a field somebody else
// changed since the editor read it stops the whole set before anything is
// written (the editor asks about each, then sends the set again), and a set
// is refused whole when any file in it is refused. A value that is simply not
// acceptable is still left out with its reason while the rest go.

/** Most files one set may change: the number the Site menu already uses. */
export const SOURCE_SET_MAX = 100;

export const SET_TOO_LARGE = `One set can change at most ${SOURCE_SET_MAX} files. Publish the rest in a second go.`;
export const SET_CHANGED_SINCE_READ = 'Someone else changed some of these fields since they were read, so nothing was saved.';
export const SET_HEAD_MOVED = 'conflict: the site changed while saving — try again';
export const SET_NOTHING_APPLIED = 'no edits could be applied';
export const SET_NOT_A_FILE = 'not an ordinary file';

const modeCode = (refuse, actor) => (refuse.status === 401 ? 'unauthorized' : actor && actor.mode === 'review' ? 'review_mode' : 'suggest_mode');

/**
 * Rules 1 to 3 of /source/commit for a set: { files: [{ file, edits }], adapter }.
 * Returns { status, error, code, file?, detail? } to refuse the whole set, or
 * { adapter, files: [{ adapter, file, cleanEdits }] } to go on.
 */
export function validateSourceSet({ files, adapter, actor } = {}, deps) {
  const refuse = sourceModeRefusal(actor);
  if (refuse) return { ...refuse, code: modeCode(refuse, actor) };
  if (!Array.isArray(files) || !files.length) return { status: 400, error: 'bad files', code: 'bad_files' };
  if (files.length > SOURCE_SET_MAX) return { status: 400, error: SET_TOO_LARGE, code: 'too_many_files', detail: files.length };
  const out = [];
  const seen = new Set();
  for (const f of files) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return { status: 400, error: 'bad files', code: 'bad_files' };
    const v = validateSourceRequest({ file: f.file, edits: f.edits, adapter, actor }, deps);
    if (v.error) return { status: v.status, error: v.error, code: 'file_refused', file: typeof f.file === 'string' ? f.file : '', ...(v.detail !== undefined && { detail: v.detail }) };
    if (seen.has(v.file)) return { status: 400, error: 'the same file twice in one set', code: 'same_file_twice', file: v.file };
    seen.add(v.file);
    out.push(v);
  }
  return { adapter: out[0].adapter, files: out };
}

/**
 * /source/revert for a set: { files: [path, ...], toSha }. The same path rules
 * as the one-file revert, file by file. Returns a refusal as validateSourceSet
 * does, or { files: [cleanPath, ...] }.
 */
export function validateRevertSet({ files, toSha, actor } = {}, deps) {
  if (!/^[a-f0-9]{40}$/.test(String(toSha || ''))) return { status: 400, error: 'bad toSha', code: 'bad_to_sha' };
  const refuse = sourceModeRefusal(actor);
  if (refuse) return { ...refuse, code: modeCode(refuse, actor) };
  if (!Array.isArray(files) || !files.length) return { status: 400, error: 'bad files', code: 'bad_files' };
  if (files.length > SOURCE_SET_MAX) return { status: 400, error: SET_TOO_LARGE, code: 'too_many_files', detail: files.length };
  const out = [];
  for (const f of files) {
    const p = refuseSourcePath(f, actor, deps, { anyEditable: true });
    if (p.error) return { status: p.status, error: p.error, code: 'file_refused', file: typeof f === 'string' ? f : '' };
    if (out.includes(p.file)) return { status: 400, error: 'the same file twice in one set', code: 'same_file_twice', file: p.file };
    out.push(p.file);
  }
  return { files: out };
}

/**
 * What a set comes to, from each file's checked edits (read at the same head):
 * [{ file, gone } | { file, path, moved, applied, allSkipped, invalid, content, source }].
 * Any field changed by somebody else stops the set: { stop: { status, body } }.
 * Otherwise { writes: [{ file, content }], files: [{ file, applied, skipped, unchanged? }],
 * leftOut: [{ file, error, code, skipped? }] }: a file that is gone, or not an
 * ordinary file, or where no edit could be applied, or that would not parse,
 * is left out with its reason and the rest go.
 */
export function planSourceSet(results) {
  const changed = [];
  for (const r of results) for (const m of r.moved || []) changed.push({ file: r.file, ...m });
  if (changed.length) return { stop: { status: 409, body: { error: SET_CHANGED_SINCE_READ, code: 'changed_since_read', changed } } };
  const writes = [];
  const files = [];
  const leftOut = [];
  for (const r of results) {
    if (r.gone) { leftOut.push({ file: r.file, error: SOURCE_FILE_GONE, code: 'file_gone' }); continue; }
    if (r.path && r.path !== r.file) { leftOut.push({ file: r.file, error: SET_NOT_A_FILE, code: 'not_a_file' }); continue; }
    if (!r.applied.length) { leftOut.push({ file: r.file, error: SET_NOTHING_APPLIED, code: 'nothing_applied', skipped: r.allSkipped }); continue; }
    if (r.invalid) { leftOut.push({ file: r.file, error: r.invalid, code: 'invalid' }); continue; }
    if (r.content === r.source) { files.push({ file: r.file, applied: r.applied, skipped: r.allSkipped, unchanged: true }); continue; }
    writes.push({ file: r.file, content: r.content });
    files.push({ file: r.file, applied: r.applied, skipped: r.allSkipped });
  }
  return { writes, files, leftOut };
}
