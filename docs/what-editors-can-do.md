# What editors can do

Back to the [README](../README.md). The guide to send to someone you invite is [for-editors.md](for-editors.md), and every tool is described on [kilncms.com/docs](https://kilncms.com/docs).

## The editor

Click any outlined text and type. (Editable parts show their outline for a moment when
the page opens, and keep a faint one on touch screens.) The toolbar has **bold / italic /
underline / lists / links / clear** and a **Style** menu listing the site's own CSS classes
(`window.KILN.styles`), so typography stays designed and editors pick from the palette.
Everything stages on the page and publishes together as one commit: a **Publish** button
showing the number of edits appears beside the pencil as soon as there is something to
publish. It opens a sheet that shows each edit as before and after (changed words marked,
pictures side by side, added and removed blocks named), where one edit can be dropped and a
one-line note becomes the commit message. For ten seconds after publishing, **Undo** takes
that publish back as one more ordinary commit and returns the edits to the page.
**⌘Z / Ctrl+Z** undoes any staged change, blocks and image swaps included.

- **Images** — click to replace: upload one (auto-compressed), or pick **From this
  site** from the pictures the repository already holds (no new file is committed).
  Write alt text, and drag the corner handle to resize the moment the image is added. Kiln keeps the full-resolution
  original and publishes a web-optimized copy at the chosen size, so enlarging later
  never degrades.
- **Documents** — insert a PDF or file into text as a link, a chip, or a card, and
  choose whether it opens in a new tab or downloads. Files land in `/assets/files/`
  (or the gated `/members/files/` on a members page). Invited editors can add
  pictures, PDFs, Office documents, fonts, audio and video, up to 15 MB each. One who may
  change a members page can always add a picture to it;
  [the owner's guide](for-site-owners.md#what-editors-can-upload) has the list.
- **Blocks & tables** — anything in a `data-cms-repeat` gets duplicate / reorder /
  remove / tag controls, table rows included. Tag blocks and visitors get automatic
  filter buttons.
- **Crop** — keep one part of a picture, in the shape of its place, square, wide or tall
- **Videos & maps** — add a video from YouTube or Vimeo or a map of an address, and
  change or remove the ones on the page (for editors who publish the whole page); the owner
  can also put a booking page there, from Calendly, Cal.com, Acuity or Google Calendar
- **Galleries & events** — add a photo gallery (multi-upload, captions, per-gallery
  thumbnail size; visitors get a full-screen viewer) or an events list (structured
  form; visitors get list + month/week/day calendar views) anywhere on a page — you
  click where the new section goes.
- **Drafts, scheduling, history** — save privately, publish at a chosen time, and
  browse every published version in plain language. Undoing always **previews on the
  page first** (keep or cancel), per section or for the whole page, and undoing a
  publish that *added* a section removes it again.
- **Several pages together:** edits on several pages wait in the browser and go out
  as **one commit**, so the host rebuilds once: **Waiting on other pages** in the menu
  lists them, and **Publish 7 edits on 3 pages** sends them all. **Settings** offers
  **Several pages together** for people who work that way. Up to 100 pages and 20 new
  pictures in one go (20 pages for an invited editor). On generator-built sites each
  content file is still saved by itself in this release.
- **Site-wide** — **Site menu** edits navigation across every page in one commit;
  **Find & replace** changes a phrase everywhere at once; **Page settings** edits the
  title, description, and social image; **+ New** creates posts and pages from your
  `_templates/`, or from one of the site's own pages when there are none. The owner
  can delete a page there, choose where visitors go who still have its address, and
  bring it back from **Deleted pages** in Search & jump. The owner can also change the
  page's address there: the links to it follow, and the old address leads to the new one.
- **The whole site at once (the owner, in Search & jump)** — **Check the whole site**
  lists dead links, missing or undescribed pictures and what search engines would miss,
  and points a dead link at the right page everywhere. **The whole site, back to an
  earlier day** shows what would change, does it in one step, and can be undone.
- **Together** — editors see who else is online and on which page; conflicting edits
  to the same field get an explicit warning with both versions kept. **💬 Comments**
  pin review threads to any element on the live page (resolve, reopen, badges), and a
  **Reviewer** seat comments without being able to change anything.
- **Suggest & approve** — suggest-only editors propose; owners see per-field
  before/after in a **Suggestions** queue and approve (a conflict-safe merge that
  keeps the suggester's name on the commit) or decline. With one `preview` config
  line, drafts and suggestions get real branch-preview URLs from your host.
- **Versions with names** — name any publish ("summer menu"), and every restore
  shows a side-by-side "now vs. then" preview before it stages.
- **⌘K** — jump to any page, field, or tool, or search the site's text with
  in-context results.
- **Sections & theme** — "+ Add section" puts a copy of one of the site's own sections
  where you ask, or a ready-made one from the repo's `_blocks/` library, and the **Theme**
  panel turns the site's `:root` CSS variables into color pickers and font menus —
  applied as byte-exact stylesheet commits.
- **AI assist** (optional, bring your own key) — improve/shorten/retone/translate any
  field with a before/after preview, generate image alt text, or draft a new post
  from a one-line brief. Same sanitizer, same commit pipeline, grant-gated.
- **On a phone** — the whole editor reshapes into bottom sheets with thumb-sized
  targets and a keyboard-aware toolbar. Update your hours from the parking lot.

## Blog posts with no build step

Put two files in your repo, `_templates/post.html` (a full page using
`data-cms="post_title|post_date|post_body"`) and `_templates/post-card.html` (the list
card with `{{title}}/{{href}}/{{date}}` placeholders), and give your blog index a
`data-cms-list="post_list"` container. The **+ New post** button clones the template and
splices a card into the index as ONE atomic commit (Git Data API), so the site never
deploys half-written. The new post page is itself click-editable.

## New posts and pages without templates

A site with none of `_templates/page.html`, `post.html` and `post-card.html` needs no
setup. **New post or page** makes the new one from a page the site already has:

- **Start from** lists up to six of the site's pages. The new page keeps the header, menu,
  footer and styles of the one picked, with a title and a text to click on. That page's
  own text, pictures, description, forms and scripts are left out. Somebody who may change
  only some folders is offered the pages in them, and the new page goes there too.
- **Listed on** (posts) is the site's blog page when it is a plain list we can add to, or
  a new page called Blog. The newest post goes first, with its date.
- **One line about it** is the page's description for search results. For a post it is also
  shown on the blog page, and the label says so when it is.
- **Add it to the menu** is there when the menu can be edited in Kiln (`data-cms-menu`) by
  the person signed in. One change writes the link into up to 100 pages, the home page first,
  and the last step says how many pages have it. When the menu is not changed, the last step
  shows the address to paste into a link.

Everything is saved as one commit, with the page's entry in the site's sitemap when it
has one. An address that is already taken is refused. The owner
can press **Undo** right after: the new pages go, and the changed ones are again the files
they were. Later, **Page settings** has **Delete this page**; its line in the blog list and
its link in the menu are then taken off separately. A sitemap or feed file on the site is not
changed, and a picture that a page's styles put behind its banner stays.

## The API, and safe AI write access

The page is the schema: `GET /api/v1/fields?path=/` returns a page's editable
fields as JSON, and `PATCH /api/v1/edits` sends changes back. On Kiln Cloud the owner makes
a token in the dashboard, under **People**, with **Connect an assistant**, and stops its
access there. Owners mint tokens scoped
by path, section keys and expiry — a token is a headless, scoped editor session, and it
inherits every guard the proxy applies to humans. Each token is one of three kinds: it
**reads only**, it **suggests** and the owner approves, or it **publishes by itself**, as
a sanitized, attributed git commit. A new token suggests unless you say otherwise. What
it suggests waits in **Suggestions** in the editor, beside what suggest-only editors sent,
under the token's name with "(assistant)" after it.

Newer words are not replaced unseen. A script can send back the fingerprint (`rev`) a
field came with, and is refused if the words have changed since. When the words changed
after something was suggested, by a person or an assistant, **Approve** first shows the
words then, the words now and the suggested ones.

On top of the API, [`mcp/`](../mcp/README.md) ships **kiln-mcp**: point Claude (or any
MCP client) at your site and every AI edit is field-scoped and script-proof, and waits
for your yes or is one `git revert` from gone, whichever you chose. "Every Monday, update the specials
from the sheet" can be a
scheduled job. Every address and field of the API is on [kilncms.com/api](https://kilncms.com/api).
