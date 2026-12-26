# Kiln — Complete Feature Inventory

_Generated for the launch audit, 2026-07-12. Every user-facing and backend
capability across the app, worker, CLI, demo, and marketing site._

## The six user types

| Type | How they sign in | What they can do |
|---|---|---|
| **Visitor** | nothing | sees a plain static site + the ~4 KB boot shim; galleries/filters/calendars run for them |
| **Owner / admin** | GitHub (App OAuth, push access to the repo) | full editing, People & access, settings, history, schedule, everything |
| **Invited editor** | Google (added by email) | inline editing scoped to granted paths + section keys + granted menu tools; no GitHub account |
| **Member** | Google (added by email) | unlocks gated `/members/` pages, PDFs, and assets; no editing |
| **Self-hoster** | runs their own worker | deploys `kiln-auth` to their Cloudflare account; owns all data |
| **Kiln Cloud customer** | GitHub, Google or an email link on app.kilncms.com | registers a site, pays via Stripe, Kiln hosts the worker |

## 1. Visitor runtime (loaded on every page)

- `kiln.js` boot shim (~4 KB gzip): detects `/kiln`, loads editor only after sign-in, otherwise inert.
- `kiln-features.js` (lazy, ~8 KB gzip) — visitor-facing dynamic behavior driven by attributes:
  - `data-kiln-gallery` — image gallery + lightbox
  - `data-kiln-filters` — client-side filtering of card lists
  - `data-kiln-tags` — tag chips / filtering
  - `data-kiln-events` — event calendar (month / week / day views, event popovers)
  - `data-kiln-thumb` — thumbnail behavior
- Fails safe: a worker outage or bad config must never break the visitor-facing page (verify in audit).

## 2. Editable content model (`data-cms` conventions)

- `data-cms="key"` — editable rich text region
- `data-cms-plain` — plain-text-only region
- `data-cms-attr="src|href|..."` — edit an attribute (image src, link href/label)
- `data-cms-repeat="name"` — duplicatable/removable blocks (tables never auto-repeated)
- `data-cms-menu="name"` — nav managed across ALL pages at once
- `data-cms-list="name"` — blog/card list that new posts prepend into
- `data-cms-partial` — shared partial across pages

## 3. Editor UI (`kiln-editor.js`, sign-in only, ~102 KB gzip)

Toolbar / menu features (each grantable per-editor to invited editors):
- Inline click-to-edit text + rich text
- Image edit / upload / resize (Small / Medium / Large)
- Repeats: add "New item", remove, reorder
- **Page settings** (title, description, the picture for shared links chosen from the device or the site, a preview of the search result and the shared link while typing; the owner can keep a page out of search engines, which also takes it out of the sitemap)
- **The address of a page** (owner only, in Page settings: the last part of it; links, menu and sitemap follow in the same change, the old address leads on, comments, suggestions, scheduled changes and editors' pages go along)
- **The sitemap** (a new page goes into it in the same change, also an invited editor's; a site without one gets one with the owner's next page)
- **History & restore** (browse commits, restore a prior version)
- **Deleted pages** (owner only, in Search & jump and right after a delete: a deleted page's file back as it was; the question before the delete lets its old address lead to another page)
- **The whole site, back to an earlier day** (owner only, in Search & jump and History: pick a day, read what changes, one commit, Undo; Kiln's and the host's own files stay)
- **Check the whole site** (owner only, in Search & jump: dead links, missing pictures, descriptions, titles, noindex, robots.txt; one press repairs a dead link on every page)
- **Save drafts**
- **New posts & pages** (blog + new-page templates, or one of the site's own pages when it has none)
- **Schedule publishing** (field-level edits re-applied at fire time)
- **Edit site menu** (cross-page nav)
- **Find & replace**
- **Notice on every page** (owner only): one short line at the top of every page, with an optional link and last day, in dark, light or the site's own color; one commit for all pages (up to 100), taken off the same way; hidden after its last day by the visitor's own calendar; a pinned header begins under it; HTML sites only
- **Make things editable** (annotate elements live: "✨ Make text/images editable")
- **People & access** (owner only) — add editors/members by email, set role, expiry days, path scope, section keys, feature grants
- **Presence** — "who else is editing this page right now" (advisory, per-field merge at publish)
- Publish → GitHub commit via the worker proxy; conflict-safe per-field merge (sha-retry)
- **Publish several pages together** (0.11.0): waiting edits on several pages, kept in the browser, go out as one commit with their new pictures and shared parts; "Waiting on other pages (N)" sheet; Settings choice "One page at a time" / "Several pages together"; Keep theirs / Use mine for the same part; up to 100 pages and 20 new pictures (20 pages for an invited editor); plain-page sites only for now (the worker's several-files source form, `sourceSets: true` on `/healthz`, waits for the next editor release)

## 4. Auth worker (`auth.kilncms.com`, `worker/index.js`)

- One-time GitHub App setup via manifest flow (`/setup`) — no secret copying
- Admin GitHub App OAuth (single-repo scope, 8-hr expiring tokens, refresh tokens server-side in KV)
- Google sign-in for invited editors + members (`/google/login`, `/google/callback`, `/google/claim`)
- People allowlist (`/admin/people`) — push-verified owner writes
- GitHub API proxy (`/gh/*`) — allowlisted endpoints only, path-scoped, sensitive-path blocked, commit-diff verified, force-push blocked, subtree writes blocked, traversal blocked
- Scheduled publishing (`/schedule`, cron) — re-validates scope at fire time
- Presence (`/presence`) — 90 s TTL, per-person key
- Rate limiting (optional RL binding) on public/costly routes
- Per-origin CORS allowlist (static list + Cloud D1 lookup)

## 5. Members area (Cloudflare Pages Functions, `templates/functions/`)

- `/members/_middleware.js` — edge gate; HMAC-SHA256 signed cookie (`kiln_member`), HttpOnly/Secure/SameSite=Lax
- `/api/member-redeem-google.js` — exchanges the worker's one-time Google code for a site session cookie
- Cross-tenant guard: a member of site A can't redeem into site B (repo/origin binding)
- On Kiln's hosting: the same gate in the site's Worker (`worker/members-gate.js`); the owner makes, opens and closes the area from the dashboard (`worker/members-area.js`, `MEMBERS_AREA`)
- `/members/pass` — the owner, and an editor whose pages take in all of `members/`, open the members pages with the sign-in they edit with

## 6. Kiln Cloud billing (`worker/cloud.js`)

- GitHub-identity dashboard sessions (bearer token, server-side OAuth token)
- Site registration with push-access verification + app-install check
- Stripe's Checkout page (Managed Payments) and Billing Portal
- Signed webhook (`/cloud/webhook/stripe`) — the only thing that flips a site to `active`; replay-guarded
- 7-day self-serve trial, clock anchored to first registration (no trial farming)
- Owner-only admin: overview (MRR/ARR/insights), grant status, diagnose, runbook
- **Pricing (backend):** Kiln Cloud **$4.99/mo** or $49.99/yr, Kiln Cloud + hosting **$14.99/mo** or $149.99/yr

## 7. CLI (`npx github:kilncms/kiln#release`, `cli/index.mjs`)

- `tag` — conservative auto-annotation of an existing site (headings, paragraphs, images, card lists, menu, table cells, prices, hours and phone numbers)
- Worker deploy, KV namespace creation, GitHub App manifest flow, config wiring
- `scripts/release.mjs` — the only way to staging and production (`deploy:test`, `deploy:prod`)
- `scripts/propagate-bundles.mjs` — copies released bundles into consumer site repos: the canary first (`npm run propagate`), customers as a second explicit step (`-- --customers`)

## 8. Marketing site (`kilncms.com`)

Pages: index, pricing, docs, get-started, marketplace, privacy, terms, refund.
Redirects map legacy `/self-hosted`, `/kiln-cloud`, `/fully-managed` → product anchors.

## 9. Added 2026-08-19 (v0.4.0 — the review-loop release)

- **Comments** — pin→thread→resolve on the live page (worker KV `cmt:*`), open-count
  badges, per-page sidebar; `comments` feature grant; **Reviewer preset** = `mode:
  'review'`, enforced worker-side (all proxy writes refused).
- **Suggest mode** — `mode:'suggest'` people; field-level suggestions in KV `sug:*`;
  admin queue w/ per-field diff; approve = conflict-safe server-side re-apply (same
  path as the API), suggester keeps name authorship (noreply email); proxy +
  schedule + suggestions guards enforce the mode.
- **Preview links** — `preview:'https://{branch}.…'` config template; Share-preview
  (kiln-drafts) + per-suggestion `kiln/suggest-*` branch previews.
- **Named versions** — git tags `kiln/<ts>-<slug>` via the proxy; History panel
  section; sandboxed side-by-side visual restore for every restore path.
- **Deploy-aware publish status** — `deployState()` wired into the journal; "Live ✓ —
  view site"; when the host could not put a change on the site, why, and "Undo this change".
- **⌘K palette** — pages/fields/actions + site-wide text search, scope-aware.
- **Block library** — `_blocks/*.html` + section chrome ("+ Add section", ✕ remove);
  `blocks` grant; BLOCK_SANITIZE; shared `stageSectionInsert` with gallery/events.
- Videos, maps and booking pages (these the owner's alone): `src/embeds.js` (the one list of allowed frames, used by the editor
  and by `worker/sanitize-guard.js`), `src/editor/video-map.js` (add, change, remove;
  a frame is found in the file by its address, no marks needed). ui-check: "videos and maps".
- **Theme panel** — `:root` custom-property discovery, live preview, byte-exact
  stylesheet commits; `theme` grant.
- **AI assist** — `POST /ai/assist` (BYO `AI_API_KEY` secret, Anthropic, SSRF-guarded
  image fetch); editor ✨ improve/shorten/tone/translate/custom + alt-text +
  new-post template-fill; `ai` grant (never default).
- **REST API Phase 0** — `atok:*` scoped tokens (SHA-256-stored), `/admin/api-tokens`
  mint/list/revoke; `GET /api/v1/pages|fields`, `PATCH /api/v1/edits` with the full
  guard stack + sha-retry. Token kinds `read` / `suggest` (the default) / `publish`: a
  suggesting token's edits go to the `sug:*` queue (202, at most 30 waiting per token).
  At most 20 tokens per site.
- **AI assistants in the dashboard**: the owner of a Kiln Cloud site makes, sees and
  stops tokens under People (`/cloud/sites/tokens`, `/cloud/sites/tokens/revoke`).
- **Newer words are never replaced silently** (`worker/field-words.js`) — a `rev` per
  field, 409 `changed` on a stale one; suggestions remember the words they replace, and
  approving over changed ones asks the owner first.
- **kiln-mcp** (`mcp/`) — stdio MCP server over the REST API (list_pages, get_fields,
  edit_fields, site_info).
- **CLI**: `kiln rescue <url>` (crawl/clean/localize/tag a builder-hosted site) ·
  `kiln new [dir]` (scaffold from a template repo).
- **Phone-first editing** — bottom-sheet chrome, ≥40px targets, visualViewport
  keyboard-aware toolbar; desktop unchanged.

## 10. Demo (`demo.kilncms.com`, `kiln-demo` repo)

- Sandbox mode (`sandbox: true` in kiln-config): every visitor edits a private,
  local-only, auto-resetting copy — no real commits.
- Full site: home, about, blog (index + posts), members area, `/kiln` entry.
