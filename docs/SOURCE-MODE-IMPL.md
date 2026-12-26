# Source Mode — implementation contracts (phase 1+2)

Companion to SOURCE-MODE-SPEC.md. The spec says WHAT; this pins the interfaces
so worker, editor and CLI work can proceed in parallel without drift. If a
contract here must change, change this file in the same commit.

## Deviation from the spec draft (final)

The provenance attribute is **`data-kiln-source`**, not `data-kiln-src`.
`data-kiln-src` already ships as the editor's transient staged-image marker
(an `<img>` awaiting upload carries its future path there until publish). The
two meanings must be distinguishable at a glance; everything else about §4.3
(format, RFC 6901 pointers, `?type=` hint) is unchanged. `src/adapters/pointer.js`
exports `SOURCE_ATTR` — use it, never the literal string.

## Shipped core (committed, tested — build on it, do not fork it)

- `src/adapters/pointer.js` — `parseSourceRef(ref)` → `{ path, pointer, rawPointer, type }|null`;
  `safeSourcePath`, `parsePointer`, `formatPointer`, `SOURCE_ATTR`.
- `src/adapters/yaml-splice.js` — surgical YAML editing (worker-side only).
- `src/adapters/astro.js` — the adapter. `applyEdits(text, edits, path)` takes
  `edits: [{ pointer: '/frontmatter/title', value, type?, key? }]` and returns
  `{ content, applied: [key], skipped: [{ key, reason }] }`. Also `canEdit(path)`,
  `validate(text, path)` → `null | reason`, `detect`, `mapRoute`, `read`,
  `buildHints`, `sensitivePaths()`.
- `src/adapters/index.js` — `getAdapter(id)`, `adapterIds()`, `detectAll(files)`,
  `generatorSignals(files)`.
- `src/adapters/detect.js` — **yaml-free**; with `markdown.js` (which imports
  nothing), the only adapter modules the editor bundle may import besides pointer.js.

## Worker endpoints (owner: worker workstream)

All under the existing worker; auth = the same session resolution as `/presence`
(admin `Authorization: Bearer` GitHub token, or `X-Kiln-Session` for invited
editors). CORS like existing endpoints.

### POST /source/commit
Request:
```json
{ "repo": "owner/name", "branch": "main", "adapter": "astro",
  "file": "src/content/events/e.md",
  "edits": [{ "pointer": "/frontmatter/title", "value": "New", "type": "string" }],
  "message": "optional commit message" }
```
Rules, in order:
1. actor resolved; review-mode → 403 comment-only; suggest-mode → 403
   `"suggest-mode: source edits can’t be proposed yet"` (v1).
2. `adapter` must resolve via `getAdapter`; `file` must pass `safeSourcePath`,
   `!isSensitivePath`, `pathInScope(actor.paths)`, `adapter.canEdit(file)`, and
   not start with any `adapter.sensitivePaths()` entry (prefix match).
3. `edits` array 1..100; each pointer must `parsePointer`.
4. Typed validation before applying (§9), skip-with-reason per edit:
   `date` → `/^\d{4}-\d{2}-\d{2}$/`; `time` → `/^([01]\d|2[0-3]):[0-5]\d$/`;
   `url` → engine `safeUrl(value) === value`, and (since 2026-10) the shape
   of an address, `isAddress`; `boolean` → true/false;
   `number` → finite. Every STRING-carrying value (string/text/markdown and
   untyped) additionally runs `checkFragment(value)` from sanitize-guard —
   markdown can contain raw HTML and is not inert (§14); a hit skips the edit
   with `"value may not contain script markup"`.
5. GET current file via installation token. 404 → 404
   `{ "error": "That content file no longer exists — the page may have been rebuilt since you loaded it. Reload." }`.
6. `adapter.applyEdits(current, edits, file)`; zero applied → 422 `{ skipped }`.
7. `adapter.validate(next, file)` → non-null → 422 `{ error }`. Unchanged
   content → 200 `{ ok, unchanged: true, applied, skipped }` (no commit).
8. PUT with `sha`; author attribution exactly like the /gh proxy
   (`{ name: "<actor> (via Kiln)", email: "kiln-editor@users.noreply.github.com" }`).
   On sha conflict: re-GET, re-apply the SAME edits, retry **once** (§8.2);
   second conflict → 409.
9. 200 → `{ "ok": true, "file": "...", "commit": { "sha": "...", "parent": "..." },
   "applied": [...], "skipped": [...] }` — `parent` = first parent of the new
   commit (the PUT response carries `commit.parents`), used by revert.

### POST /source/revert
`{ "repo", "branch"?, "file", "toSha" }` — actor auth + the same path rules as
/source/commit rule 2 (any adapter's canEdit OR isHtmlPath — a revert restores
whatever the failed commit touched). Fetch the file content at `toSha`
(`?ref=`), PUT it over the current head with the current sha. This is §12's
one-click revert; response mirrors /source/commit.

### POST /source/duplicate  (v1 "add an entry" = duplicate, §19)
`{ "repo", "branch"?, "file" }` — same auth/path rules. Copies the file to a
sibling path `name-copy.md` / `name-copy-2.md` (first free). Exact byte copy.
Response `{ ok, path, commit: { sha, parent } }`.

### GET /healthz — capability handshake (§13)
Extend the existing response with `"modes": ["html", "source"],
"adapters": ["astro"], "version": <existing or worker version>`. The editor
treats a healthz without `modes` as an old worker and renders source fields
read-only-with-tooltip instead of erroring.

### Pinned while implementing the worker (shipped in worker/source.js + index.js)

Where the contract above left room, these are the decisions now in code:

- **Rule 2 applies to every actor, admins included.** A source endpoint never
  writes config/code, whoever asks; an admin who really must can use their own
  GitHub token. (Precedent split: the /gh proxy exempts admins, /schedule does
  not — source follows /schedule, fail closed.)
- **Mode refusals (rule 1) also gate /source/revert and /source/duplicate** —
  both are direct writes to the live branch; letting a suggest/review session
  through would sidestep the suggest guard exactly like scheduling would.
- **`checkFragment` runs on EVERY string value not pinned by a stricter shape**
  — declared `enum`/`image`/unknown types included, not just
  string/text/markdown/untyped. `type` rides in from an attacker-controllable
  attribute, and `type: 'enum'` on a `/body` pointer must not smuggle raw HTML
  past the §14 markdown check.
- **Values must be scalars** (string | number | boolean); anything else skips
  that edit with `unsupported value type` (yaml-splice only addresses scalars).
- **healthz was plain-text `ok`**, not JSON; it now returns
  `{ ok: true, modes, adapters, version }` (same 200 — status probes keep
  working; the runbook's curl line was updated). CORS-wrapped so the editor can
  actually read it cross-origin. `version` is a worker constant kept in step
  with package.json.
- **Revert/duplicate refuse the UNION of every registered adapter's
  `sensitivePaths()`** (prefix match), since no single adapter is named.
- **Revert edges:** file missing at `toSha` → 404 with a clear error; file
  identical at head → `{ ok, unchanged: true }`, no commit; file deleted at
  head → the PUT (no sha) recreates it.
- **Default commit messages:** `Kiln: update <file>`,
  `Kiln: revert <file> to <sha7>`, `Kiln: duplicate <file>`.
- **For the CLI workstream:** cli/prepack.mjs's vendored worker file list needs
  `worker/source.js` (new import of worker/index.js — a self-host deploy fails
  without it, same failure mode sanitize-guard.js had).

## Editor behaviour (owner: editor workstream)

- Feature-detect: no `[data-kiln-source]` on the page → not one new code path
  runs (§13). Never import yaml-splice/astro/index from the editor — only
  `pointer.js`, `detect.js` and `markdown.js`.
- Scan `[data-kiln-source]`, `parseSourceRef`; malformed → field not editable,
  ONE console warn with the element (§8.1). Both `data-cms` and
  `data-kiln-source` on one element → source wins, console warn (§4.3).
- Capability check once per boot (healthz). Worker without source →
  lock affordance + tooltip "This site's Kiln worker needs an update to edit
  source-built content."
- Staging: same look/feel as data-cms fields (§10). Undo/redo integrate with
  the existing session history. Sandbox mode stages locally, never commits.
- Publish: group staged source edits by FILE; POST /source/commit per file,
  sequentially, one commit per file (§5). Summary line
  "Saving N changes across M content files."
- Publish states (§11/§12): `Saved → Building… → Published ✓ / Build failed ✕`.
  After the LAST commit, poll through the existing /gh proxy every ~10s for up
  to 5 min: combined commit status `GET /repos/{r}/commits/{sha}/status` AND
  deployments `GET /repos/{r}/deployments?sha={sha}` + that deployment's
  statuses (Cloudflare Pages reports via deployments). First terminal signal
  wins; timeout → "Still building. Your change is saved and will appear when
  the build finishes." Failure → surface + a revert button per committed file
  → POST /source/revert with that commit's `parent`.
- Provenance affordance: "where does this come from?" showing
  `events/e.md → title` (§10).
- §7.3 guard: html-mode boot (no source fields), fetch the repo ROOT listing
  once via the proxy (`GET /repos/{r}/contents`), run `generatorSignals`; if a
  generator is detected AND the page file Kiln resolved sits under a build-output
  dir (or `builtHtml` is true), show the blocking explanation from §7.3 instead
  of decorating fields.

### Pinned while implementing the editor (shipped in src/editor/source-fields.js + main.js)

Where the contract above left room, these are the decisions now in code:

- **Every /source/commit edit carries `key: <full data-kiln-source ref>`** (the
  `state.pendingSource` key). Worker + adapter already echo `e.key ?? e.pointer`
  into `applied`/`skipped`, so responses map straight back onto staged fields;
  the editor also falls back to pointer matching if a hop ever strips keys.
  Don't repurpose `edit.key` for anything else.
- **A 404 from page resolution is non-fatal when `cfg.mode === 'source'` or the
  page carries `[data-kiln-source]`** — source-mode URLs usually have no
  committed HTML file, so the editor boots with an empty page index instead of
  dying (HTML-only features degrade; source editing works). Everything else
  keeps today's fatal handling.
- **v1 source fields stage the element's textContent** (contenteditable,
  plaintext-only where supported) — §6's degrade-to-string, until typed
  controls land. `type=image` refs and `<img>` elements render read-only with
  a lock rather than staging garbage.
- **Terminal build signals are ONLY `success` and `failure`/`error`**; an empty
  combined status (`total_count: 0`) is not a signal, and
  queued/pending/in_progress/inactive keep polling until the 5-min timeout
  copy. A failure seen in the same tick as a success wins (a failed deploy
  means not live).
- **Suggest-mode Publish with staged source edits POSTs /source/commit anyway**
  and surfaces the worker's 403 copy verbatim (no client-side pre-block, per
  §13's server-enforcement rule); staged HTML edits still reroute to
  suggestions. (Replaced in 2026-10: see "Nothing overwritten unasked" below.)
- **The §7.3 guard caches the root-listing verdict in
  `sessionStorage["kiln_srcguard:<repo>"]`** ({ gen, builtHtml }); the
  page-path condition re-evaluates per page. A listing failure never blocks.
- **Client-side path/section scope is not applied to source fields** (their
  edits target FILES, not the current page) — the worker's
  `pathInScope`/sensitive-path rules are the enforcement, and skipped-edit
  reasons surface on the field. Review-mode seats stay read-only client-side.

### Changed after the editor was first watched on built pages (2026-10)

The first time the editor was driven in a browser on pages Astro built, as an
invited editor, these were put right. Where one replaces a line above, this is
the contract now. All of it is `src/editor/source-fields.js` plus its wiring in
main.js; nothing changes in what the worker is asked or answers.

- **A field's words are staged, except where the words are not the value.**
  `/body` is staged only when it renders as ONE plain paragraph (one `<p>` with
  no element inside): the paragraph is the editing surface, and the value goes
  out with markdown's own characters escaped (`markdownText`). Any other body
  is read-only: its textContent would be committed as the whole body, without
  its formatting. An `<a>` stamped `type=url` is read-only (its words are a
  label, and were being saved as the address), like `<img>` and `type=image`.
- **`number` and `boolean` go to the worker as a number and a boolean**
  (`typedValue`, applied in `groupSourceEdits`); what is staged and saved in the
  browser stays the text typed. They went as strings, which the worker refuses,
  so neither could ever be saved from the page.
- **Typed values are checked when the field is left**, by the worker's own rules
  (rule 4): a wrong one is not staged, the words that were there come back, and
  the status line says how to write it. A field whose words on the page are not
  a value of its type (a date the template writes out) says so when it is
  opened. The worker's check is unchanged and still the one that counts.
- **Read-only is decided at decoration** (`lockReason`): a worker without source
  mode, a path outside the folders this person was given (this REPLACES "client
  side path scope is not applied to source fields"; the worker's `pathInScope`
  is still the enforcement), a file the adapter does not write (for `astro`:
  anything but `.md`, `.markdown`, `.mdx`), an `.mdx` body, and the three cases
  above. The sentence is the element's title, and a click puts it in the status
  line.
- **Skipped and refused edits are listed** in their own box (`#kiln-srcskip`)
  with a sentence each (`skipSentence`, `refusalSentence`); the reason is no
  longer only the field's title. A 403 from `/source/commit` (scope, a
  forbidden path, suggest-mode) is listed there too, not shown in the
  "your sign-in does not allow this" dialog. Suggest-mode still POSTs and
  still shows the worker's answer, as a sentence.
- **Names**: the publish sheet, the saved-edits question and Copy my text use
  `sourceLabel` ("Title · Spring fair"). `friendlyRef` stays for "Where does
  this come from?" and for the owner's hover hint.
- **States**: the line while the build is watched is "Saved. The site is
  rebuilding with your change…". "Published ✓" is still said only on a success
  signal. A publish is kept in `localStorage["kiln_building:<repo>"]`
  (`buildRecord`: the commits, and each field's value before and after) for 30
  minutes: after a reload the saved values are shown on a page that still has
  the old ones and the build goes on being watched, and after a failed build
  "Undo this change" re-stages that file's edits.
- **A page with no file of its own** (`state.page.path === ''`): History and
  Page settings open a sentence, not a list of the repository's commits and a
  form that cannot be saved; no draft is looked for.

Still open, and written down rather than patched (a formatted body edited on
the page has since landed: "Formatted text" below): a control for pictures and for link addresses, History for content
files, adding and removing entries (`/source/duplicate` has no button), and
what a click on template text should say.

### Nothing overwritten unasked, nothing offered that cannot be done (2026-10)

What changed in the contract after that round. The worker changed here, so
each point says what an older editor or an older worker does.

- **An edit may say what its field held when the editor read it**: `was`, a
  string, number or boolean, beside `value`. In `/source/commit`, after the
  typed checks and before `applyEdits`, `changedSinceRead` reads each such
  field from the current file (`adapter.read`) and, when it no longer says
  `was` and does not already say `value`, leaves that edit out with
  `{ key, reason: "changed since it was read", current }`. `current` is the
  file's value as read (a body trimmed). The rest of the edits are applied as
  before; none applied is still a 422 with `skipped`. The check runs again on
  the retry after a sha conflict, against the file as it is then. A field that
  is gone, or holds a list, is left to `applyEdits` and its own reasons.
  To write over the other change knowingly the editor sends the same edit with
  `was` set to the `current` it was given.
- **Compared as a reader sees it** (`sameAsRead`): runs of white space are one
  space and the ends are trimmed (a template may put the value on a line of
  its own); a number is a number however written; a yes/no likewise; `/body`
  is compared as its words, since the file holds markdown and the page shows
  it without the backslash escapes and with typeset quotes, dashes and dots.
- **Compatibility.** No `was` on an edit, no check: an editor from before this
  is written as it always was. A worker from before this ignores `was` and
  writes; the editor then has nothing to ask. `/healthz` gains
  `"sourceWas": true` so a script can tell which worker it is talking to
  (`scripts/e2e-source.mjs` says so when its case fails).
- **What the editor sends as `was`** (`readAs`, `sourceWas` in main.js): what
  the field's first place on the page showed when the page was read, when that
  is the value itself; for a typed field, the first place whose words are a
  value of that type (a date written out as "September 20, 2026" is not, and
  then nothing is sent). After a publish from the page, what was published.
  After "Use mine", the `current` the worker gave.
- **What the person sees** (`changedRefs`, `theirsOrMine`, `askWhich`): such an
  edit is not in the "not saved" box. One dialog per field, "Someone else
  changed this", with Theirs and Yours, **Keep theirs** (the edit is dropped;
  the page shows their value, or for a body says to reload once the site has
  rebuilt and takes no edit meanwhile) and **Use mine** (published again with
  `was: current`). Put away without an answer, the edit stays staged.
- **A `url` is an address** (`isAddress`, in the worker and, by the same rule,
  in the editor's `typedValue`): `http://` or `https://` and something after
  it, `mailto:`, `tel:`, or a place on the site (`/…` but not `//…`, `./`,
  `../`, `#…`, `?…`), with no white space. Words are skipped with
  `"not a safe URL: it needs to start with http:, https:, mailto: or tel:, or
  be a path on this site such as /about"`; the first three words are what an
  older editor matches, so it says its own sentence about addresses. An
  unsafe scheme keeps the bare `"not a safe URL"`. An empty value is still
  taken (it clears the field).
- **A value is written the way its line was** (`serializeScalar`): a line that
  was single- or double-quoted stays so, whatever the type (an apostrophe on a
  single-quoted line is doubled; a line break moves it to double quotes). On
  an unquoted line, or a key with no value: `boolean`, `number` and `date` are
  bare; `time` is double-quoted; other text is bare only when YAML 1.2 and 1.1
  both read it back as the same text and it is none of yes/no/on/off/y/n,
  true/false, null, a number in any spelling, sixty-based digits, a date. A
  leading `#` is quoted (it was written bare, as a comment). Inside `[ ]` or
  `{ }` a value with a comma or a bracket is quoted.
- **A body is written where the body was** (`astro.applyEdits`): the blank
  lines between the frontmatter and the text, and whatever ends the file, stay;
  blank lines sent around the new text are not added to them.
- **Suggest-only and comment-only editors.** This REPLACES "Suggest-mode
  Publish with staged source edits POSTs /source/commit anyway": for a
  suggest-only editor every source field is read-only at decoration
  (`lockReason`, `seat: 'suggest'`), and on a page with no file the menu has
  no Suggest button. The worker's 403 is unchanged and is still what counts.
  The first line (`startLine` in grants.js) says what this person can do on
  this page. Comments are filed under the page's file, so on a page with no
  file `initComments` is not started and the Comments button is hidden, for
  everyone: the worker answers 400 to every comment there.
- **Search & jump on a generated site** (`site-pages.js`): the list is not the
  repository's `.html` files. Candidates are the adapter's routes (for
  `astro`: files under `src/pages` that are one page each, and `public/*.html`
  except the sign-in page), the same-site links on the page and on every page
  found, and the sitemap's addresses. Each is fetched from the built site and
  listed only if it answers with HTML that is not what the site answers for an
  address that cannot exist. At most 60 addresses are asked for. The words
  fetched are what "Search site text" searches.

Still open after this: a field whose stored value the page does not show (a
date written out) is saved without the question; suggestions and comments for
content files and generated pages.

### Formatted text (2026-10)

An entry's body and a field stamped `?type=markdown` are edited with the
toolbar and written back as Markdown. Where this replaces a line above, this
is the contract now.

- **The pieces.** `src/adapters/markdown.js` (no imports: the editor and the
  worker both load it) splits Markdown into top-level blocks with their exact
  offsets (`markdownBlocks`, MDX with `{ mdx: true }`), parses inline text with
  CommonMark's delimiter rules (`parseInline`), writes a page block back as
  Markdown in the file's own style (`blockMarkdown`, `sniffStyle`), and plans
  the smallest change (`planBody`, `rewriteBlock`). `src/editor/source-rich.js`
  does the page side: `prepare` (match, lock what is kept), `readPage`, `plan`.
  `src/adapters/frontmatter.js` finds and writes front matter in YAML, TOML
  (`toml-splice.js`) or JSON (`json-splice.js`).
- **Read before editing.** `POST /source/read { repo, branch, adapter, file,
  pointer } → { value, sha }` returns what one field holds (the body, or a
  front matter value), through the same gauntlet as `/source/commit`
  (`validateSourceRequest`). The editor never parses YAML; the worker does.
- **Matching.** The page's prose blocks (P, H1–H6, UL, OL, BLOCKQUOTE, HR,
  top level of the stamped element) are matched in order to the file's prose
  blocks by kind and by words (`matchBlocks`; typeset quotes, dashes and dots
  equal their plain forms; a component, an expression or HTML inside a
  paragraph matches any words). A mismatch in words is `changed` (someone
  changed the file since the page was built): the field is not offered and
  says so. A mismatch in count or kind is `unmatched`: read-only, with a
  sentence, and a console warning naming the block.
- **Kept as written** (`data-kiln-keep="b<n>"`, `contenteditable="false"`):
  every non-prose top-level element (a table, code, raw HTML, a component) and
  every prose block that holds something the page cannot give back
  (`rewritable` is false: inline HTML, an MDX component or expression, a
  footnote mark). Clicking one says why (`keepSentence`). Typing that would
  delete one is refused (`beforeinput`); if one still goes, `planBody` answers
  `kept-moved` and nothing is staged. Pictures inside prose are matched to the
  file's pictures in order by their descriptions and carry `data-kiln-keep="<n>"`:
  they are written back as the file's own `![…](…)`, never as the address the
  page shows.
- **Writing.** Unchanged blocks keep their bytes. A changed block is found in
  the file by matching characters, and only the changed part is replaced; the
  result must have the same shape as the new block (`shapeOf`: blocks, marks,
  links, pictures, words), else the whole block is written as the page now
  has it when nothing in it would be lost (`rewritable`), else nothing is
  staged (`not-writable`). Added blocks go after the block before them on the
  page, or before the block after them; between two kept parts they are refused
  (`ambiguous`).
- **On the wire.** The staged entry is `{ value: <the field's new Markdown>,
  md: true, html, words, type? }`; `groupSourceEdits` sends `value` as it is
  (no escaping) and `was` is the Markdown that was read. `html` is what Undo,
  Redo and a restored copy put back on the page (`writeInside`); `words` is what
  the publish sheet shows.
- **The worker's checks.** A Markdown edit (`/body`, or `type: 'markdown'`) is
  not refused by `typedEditProblems` for markup it may already hold;
  `markdownProblems` runs once the file is read: the new text may hold the
  executable markup (`checkFragmentWrite`) and the risky link addresses
  (`riskyUrls`: `javascript:`, `vbscript:`, `data:text/html`, `data:image/svg`)
  the field holds now, and none more. In `.mdx`, `astro.applyEdits` takes a body
  only when `mdxCode(old)` equals `mdxCode(new)`: the same imports, exports,
  components and expressions, in order. `/healthz` gains `sourceMarkdown: true`.
- **Compatibility.** An editor uses this path only when `/healthz` says
  `sourceMarkdown` and it has a way to read files; otherwise a formatted body
  is read-only as before, and a one-paragraph body is edited as plain words. A
  worker from before this never sees a formatted body from a new editor.
- **Saved in the browser.** A staged formatted text keeps `md`, `html` and
  `words` in the browser's saved copy (`readDraft`), so one brought back after a
  reload is still sent as Markdown.

### Pictures, link addresses and the site's schema (2026-10)

- **Stamping.** `kilnSource(entry, field, { type: 'image', alt })` on a
  picture adds `data-kiln-source-alt` for its description field;
  `kilnSource(entry, field, { href })` on a link adds `data-kiln-source-href`
  (with `?type=url`) for its address field. Every front matter reference made
  by the helpers carries `&c=<collection>`; `parseSourceRef` returns it as
  `collection`, and older editors ignore it.
- **Where a picture goes.** `src/adapters/pictures.js` (shared): `picturePlace`
  reads a picture field's value the way Astro does (`/x.png` is
  `public/x.png`; anything else is a path from the content file) and returns
  its repository path, its folder and the style it is written in (`./`,
  `../`, bare, `/`), or why there is none (`empty`, `remote`, `alias`,
  `outside`, `not-picture`). `pictureValue` writes a new path in the same
  style; `pictureFileName` names an upload from its own name plus a stamp, so
  nothing is written over.
- **The editor.** A picture field opens a toolbar: "Replace picture…" and the
  description (when there is a field for it). The field's value is read with
  `/source/read` (the page shows Astro's optimised copy, not the path).
  `pictureTarget` (source-media.js) refuses up front, with a sentence, a
  picture with no folder to follow, a folder outside the editor's grant, or a
  field whose schema says `format: uri`. The chosen file goes through
  `bitmapToScaled`/`canvasToFile` (at most 2400 pixels wide; WebP, else JPEG,
  else PNG for see-through pictures) and `uploadProblem`, is queued with
  `stageBinary`, and the staged entry is `{ value, type: 'image', display,
  upload }`. A picture inside a formatted text is replaced from the text: the
  picture loses its `data-kiln-keep` mark and carries `data-kiln-md-src`, which
  `blockMarkdown` writes instead of the address the page shows; only its block
  is rewritten. A link's address is a toolbar input beside its words
  (`stageSourceAttr`: `typedValue(…, 'url')`, then the schema).
- **Publishing.** Queued files are committed first, in one commit
  (`commitStagedFiles`, which leaves out any file no staged value names), then
  the content files (`publishSource`). A source-only publish with pictures
  takes the same order.
- **The worker.** `picturesToCheck` (worker/source.js): a `type: 'image'` value
  must be a picture path `picturePlace` accepts, else
  `needs to be a picture on this site`; it and every picture a Markdown edit
  names that the field did not name before are looked up (`HEAD
  /contents/<path>?ref=<branch>`), and one that is not there is left out with
  `picture not found: <path>`. A picture on another site in Markdown is not
  looked up. `/healthz` gains `sourceMedia: true`; an editor without it keeps
  pictures and link addresses read-only.
- **The site's schema.** `kiln()` writes `<outDir>/kiln-schema.json`
  (`{ version: 1, collections: { <name>: <JSON Schema> } }`) at
  `astro:build:done`, from `.astro/collections/<name>.schema.json`. The editor
  reads `/kiln-schema.json` once when a reference names a collection
  (`source-schema.js`: `fieldSchema`, `valueProblem`, `problemSentence`) and
  refuses a value with the sentence before it is staged: `maxLength`,
  `minLength`, `format: uri` and `email`, `enum`, `pattern`, a required field
  left empty. No schema: nothing is checked and nothing is guessed. `image()`
  is a plain string in Astro's JSON Schema; the reference's `?type=image` is
  what makes a field a picture.

### Entries, drafts, order, schedules, History and Page settings (2026-10)

- **Stamping.** `kilnEntry(entry)` → `data-kiln-entry="<path>?c=<collection>"`
  on the element that shows one entry. The page's own entry is the file whose
  body (`kilnBody`) is on the page, else the one entry the page stamps.
- **Adding a field.** An edit with `add: true` writes a top-level field the
  file does not have yet, on a line of its own (`applyFrontmatterEdits`:
  YAML at the end, TOML before the first table, JSON before the closing
  brace); every other edit still only changes a value that is there. Only a
  plain name (`[A-Za-z_][A-Za-z0-9_-]*`), never a nested field.
- **The worker.**
  `POST /source/create { file, fields, body?, copyOf? }`: a new entry from its
  top-level fields (`astro.newEntry`: YAML front matter, a blank line, the
  text) or a copy of `copyOf` with `fields` written over it (or added). The
  path gauntlet for both files, no script in a field and none in the text
  (`entryRequest`), the "New posts & pages" grant, and never over a file
  that is there (`HEAD` first, and a PUT without a sha): 409
  `a file with that name is already there`.
  `POST /source/remove { file }`: DELETE with the file's sha, message
  `Kiln: remove <file>`, same grant.
  `POST /source/fields { file, at? }`: `{ format, fields, body, sha }`, the
  top-level values (text, numbers, yes/no, dates, lists of those) and the
  text, now or at a commit (`astro.fields`).
  `POST /source/history { file | folder }`: the commits that changed the file,
  or any file under the folder, newest first, at most 30:
  `{ sha, parent, when, who, what }`. `/source/revert` to a remove commit's
  parent brings the file back.
  `POST /schedule { at, desc?, source: { adapter, file, edits } }`: checked as
  `/source/commit` checks (no `was` is kept), and when it fires applied to the
  file as it is then through the same `commitSourceEdits`, under the
  scheduler's existing rules (the editor's current scope, the Schedule grant).
  `/schedules` says `kind: 'source'`. `/healthz` gains `sourceEntries: true`.
- **The editor** (`src/editor/source-entries.js`, pure): `collectionsOn`
  (collection → folder, usual extension), `entryFileName` (slug of the title,
  `-2`… when taken), `entryForm` (the title and the schema's required fields
  without defaults, each as text, date, number, yes/no, choice, list or URL;
  `cannot` lists a required group of fields or picture), `entryValues`,
  `draftRule` (config `draftField`/`draftValue`, else a boolean `draft` in the
  schema, else, without a schema, a `draft` field the entries have),
  `orderRule` (config `orderField`, else `order`/`sort`/`weight`/`position`/
  `priority`), `moveEntry` (swap two distinct values, else number again from
  1), `versionWords`. main.js: the Entry button and box, **Add an entry**,
  **Entries & drafts** (the collection folder from the git tree, each file's
  fields read, drafts first), the new-entry box, scheduling a draft, History
  (`sourceHistoryPanel`, `previewVersion`) and Page settings
  (`sourcePageSettings`). A draft mark, an order and Page settings are hidden
  fields (`hiddenField`) staged with `stageSourcePending`, shown in the publish
  sheet by a line of words (`note`). A failed build after an entry was added
  is undone by removing it again.

### Pictures and links in a React app: the worker's side (2026-12)
- **What a place is, the file says.** In a words file (`src/kiln/**.json`) a
  place whose last key is `src`, `href` or `alt` is a picture's address, a
  link's address or a picture's description (`adapters/app-address.js`
  `placeKind`; `react.js` `kindAt`). A `src` or `href` that holds no address
  now is a text the app calls so. A `type` in the request is dropped for this
  adapter, and nothing else the request says about the kind counts.
- **What may stand there.** `addressProblem`: `not a safe URL` for a link,
  `needs to be a picture on this site` for a picture. Both are lists of what is
  allowed. A picture on the site itself must be in the repository
  (`<app folder>/public/<path>`, `publicFile` in `words-file.js`), else
  `picture not found: <path>`; one that stands there already is not looked up.
- **Empty.** `alt` may be empty. `src` may be empty only where the component
  brings a picture of its own for that place, `kilnWords.img.src || hero`,
  which the worker reads in the component at that moment (`ownPictures`,
  `bringsPicture`); otherwise the reason is `empty`.
- **`was`** is compared to the letter for `src` and `href`.
- **Who.** The words file must be in the editor's folders, as for words, and a
  new picture goes through the `/gh` door, where `public/...` must be in them
  too. An editor kept to some parts of pages (`keys`) changes no picture and no
  link of an app: `outside the parts you can edit`, and a 403 at `/schedule`.
- **An earlier version** (`/source/revert`) gives back an address only when it
  may stand there now; what stays out is told by `lists_kept: true`.
- `/healthz` gains `sourceAddresses: true`. An editor offers no picture and no
  link of an app without it.

### Lists several components share (2026-12)
- **What is taken.** An exported constant of a module of the app (`.ts`, `.js`,
  `.tsx`, …): an array of objects or strings, an object, or one string, written
  out, with a type annotation, `satisfies` or `as const`. Its module becomes a
  changed file like a component: `src/data/services.ts` reads
  `src/kiln/data/services.json`. A component that shows a text of it carries the
  mark with the path of *that* words file; when it has no words of its own it
  gets no words file and no import.
- **Reading** (`src/react-lists.js`, `sharedLists`). Every use of the list is
  followed through all modules of the app: imports, re-exports, aliases, `map`,
  `filter`, `find`, `[key]`, props of the app's own components, `useState`, a
  TanStack loader. A field that is compared, put into an address, a class, a key
  of another list, an id or an unknown call is left out; a list that goes where
  it cannot be followed is left out whole. The app's tests do not count. If one
  module could not be read, no list is taken.
  - *Each string for itself.* `pages[key].title` and `pages.home.title` are the
    same words: what one use forbids holds for the other.
  - *Tools.* A module that a tool runs outside the build (`scripts/`,
    `*.config.*`, one named in a script of `package.json`, one beside `src/` that
    nobody imports) keeps every list it reaches, through as many files as it
    takes, in the code: a plain Node fails at the import of a `.json` file.
  - *Names it cannot see through.* A path that is put together (`import(\`…${n}\`)`),
    a pattern of files, an unknown short name, `?raw`, and an `.mdx` file keep the
    lists they may mean in the code.
  - *Types.* A string under `as const`, or a const that is only a string, is its
    own type. It stays where it goes to a written type that does not take any
    string, or to one that cannot be read (`fits`).
  - *JSON.* `JSON.stringify` is harmless in a script of type
    `application/ld+json` and nowhere else.
  - *Promises.* What an async function answers with is followed after `await`;
    a `.then`, or anything else that is given the promise, spoils it.
- **How a mark names the item.** The number of the `map`; for an item that was
  looked up or filtered, or stands in a list that was copied (it may be sorted
  where it stands), `${services.indexOf(service)}`; for a copy of the item, as a
  loader hands it on, a Next.js page to a `"use client"` part, or a server
  action to whoever calls it, `${services.findIndex((k) => k.slug ===
  service.slug)}`, by a field whose values are all different and stay in the code. A copy that is not found
  gives `-1`, which names no place, so the editor offers nothing there. An
  element that may show one of two lists gets no mark.
- **Lists as objects.** With `noUncheckedIndexedAccess` a list in JSON would not
  pass the app's type check (`kilnWords.services[0]` may be undefined there). In
  such an app every list is written `{ "0": …, "1": … }`. Pointers are the same.
  `putBack` treats such an object as a list: another number of items leaves it
  as it is.
- **The check.** `checkReactChange` holds each changed file, the module too, to
  the same rule as before. For a mark that names another file, `leadsHome` walks
  back from what the element shows, through the files as they will be, to the
  string in the list; the place must be the very one there. Every text of a
  module must be named by some mark (`namedElsewhere`). If one file fails, its
  lists are taken out of the plan and all is worked out again.
- **Marks that lead nowhere** (`deadMarks`). A list the AI wrote anew has its
  words in the code again, and the pages kept their marks. A mark whose words
  file the file of its list does not import, or that no file of the app names at
  all, is read as if it were not there, and written anew. The old words file is
  left as it is.
- **Limits.** The service reads the other modules only when all of them, with
  the components, are at most `MAX_REACT_FILES` files and `MAX_REACT_TOTAL`
  bytes and none is larger than `MAX_REACT_MODULE_BYTES`. Otherwise the pass
  goes on as before, without shared lists.

## CLI + fixtures + integration (owner: cli workstream)

- Wizard: detection step via `detectGenerators` on the local file listing;
  §7.2 dialogue; source-mode selection records `mode: 'source', adapter: 'astro'`
  in the generated kiln-config; wizard's §7.3 warning when tooling + committed
  output are both present.
- `kiln doctor`: the §13 check — repo looks generator-built but config says
  html mode → warn with the §7.3 copy. Uses detect.js on the LOCAL tree.
- Self-host plumbing: generated worker package.json gains `yaml: "^2"`; the
  offline fallback copy list and cli/prepack.mjs must vendor `src/adapters/`
  and node_modules `yaml` alongside parse5/entities.
- Fixtures `test/fixtures/{astro-min,astro-comments,astro-broken,mixed,traversal}`
  + integration tests for spec §17.1 items not already covered by unit tests.
- `integrations/astro/` — `@kilncms/astro` package: the explicit `kilnSource()`
  helper stamping `data-kiln-source` (+ `?type=`), `KILN_DISABLE=1` no-op,
  README. Schema export (.kiln/schema.json) is phase 4 — document as such.

## Config surface

`window.KILN` gains optional `mode: 'html' | 'source'` (absent ⇒ 'html', §13)
and `adapter: 'astro'`. kiln-config.js remains the single site-side source of
truth.

## Out of scope for this pass (tracked, deliberate)

Suggest-mode source edits; scheduled source edits; typed field CONTROLS (date
picker etc. — §6 degrade-to-string applies, validation is worker-side); schema
discovery; data-file adapter; automatic Astro provenance transform.
