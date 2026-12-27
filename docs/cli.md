# The command-line tool

Back to the [README](../README.md). `npx github:kilncms/kiln#release --help` prints every command with its options.

## Commands

`npx github:kilncms/kiln#release` with no arguments runs the setup wizard. These
cover the rest (`--help` lists them with their options). `#release`
fetches the tool as it was last released, which is also what the editor and
`kiln doctor` mean by "latest":

```bash
npx github:kilncms/kiln#release doctor     # health-check an install: worker, app, CORS, bundles, members gate
npx github:kilncms/kiln#release update     # re-copy the latest editor bundles into the site, offer to commit
npx github:kilncms/kiln#release update --worker   # self-hosted: bring the worker in kiln-worker/ up to date, offer to deploy
npx github:kilncms/kiln#release add-site   # add this site to Kiln Cloud (opens the dashboard)
npx github:kilncms/kiln#release tag        # mark headings, text and images editable, as a careful first pass
npx github:kilncms/kiln#release new        # scaffold a fresh site from a template repo, wizard-ready
npx github:kilncms/kiln#release rescue URL # crawl your builder-hosted site into a clean static copy
npx github:kilncms/kiln#release rescue URL --render   # the same for a site drawn by JavaScript (Lovable, v0, Bolt)
npx github:kilncms/kiln#release telemetry off   # stop the anonymous usage count (on, off, status)
```

One more, `mcp`, lets an AI assistant suggest edits. It needs a package beside it, so it
has a longer command of its own: see [kiln-mcp](../mcp/README.md).

## Copying a site out of a website builder

`kiln rescue` is the escape hatch from Squarespace/Wix/WordPress: it crawls the
live site you own, localizes the assets, strips the builder's runtime scripts
(fixing the lazy-loaded images that depend on them), auto-tags the result, and
writes a report — a folder ready to push, host free, and edit with Kiln.

Pages are found by following links and by reading the sitemap, including the
sitemap *indexes* WordPress and Yoast publish (`sitemap.xml`,
`sitemap_index.xml`, `wp-sitemap.xml`). Files are copied up to 20 MB each and
250 MB in all; `--max-asset-mb` and `--max-total-mb` raise those limits (keep
one file under 25 MB, the most Cloudflare Pages accepts).

The files your pages link to or play are copied too: PDFs, Office documents,
calendars, contact cards, sounds and films. They go to `assets/rescued/files/`
under names a visitor can read when saving them, and they are fetched last,
menus and forms before films. A link to a file on somebody else's website stays
a link to it. Archives, programs, and Office files with macros stay where they
are.

A file that is not copied still shows or opens, from the old site at its full
address, and the report lists it under **Files not copied** with the command that copies it:
those files disappear when the old site is switched off. The report has a section named **What to check**: the
contact and search forms that posted into the CMS and now send nowhere, the
comment threads that are kept as shown, and any links to the old sign-in, so
nothing stops silently. On Kiln Cloud you can add a new
[form](for-site-owners.md#forms) to do the job of a contact form that stopped.

### The copy is compared with the original

A copy has no scripts, so whatever a script of the old site showed would stay
hidden in it: sections that fade in as you scroll, a gallery a script fills,
pictures that load late. After copying, `kiln rescue` opens each page beside
the old one in a browser, at the width of a computer and of a phone, scrolls to
the end, and makes visible in the copy what a visitor saw on the old site.
Menus, dialogs and cookie notices stay shut. What still did not come across is
named in the report under **What to check**.

This needs Chrome (or Edge, Brave or Chromium) and `npm install
playwright-core`. Without them the copy is made all the same, and the report
says that it was not compared.

| Option | What it does |
| --- | --- |
| `--no-check` | Leaves the comparing out. |
| `--check-minutes N` | How long the comparing may take (8). Pages it does not reach are mended from what the others showed, and the report lists them. |
| `--max-minutes N` | How long the whole run may take. A big or slow site then ends as a copy of what was read by then. |
| `--tell ADDRESS` | For a service that starts a copy and waits for it: how far the copy is (the step, and how many of how many) is sent to this https address every few seconds, with the word in the variable `KILN_TELL_WORD`. Nothing about the site itself is sent, and a message that does not arrive changes nothing. |
| `--pictures DIR` | Keeps two small pictures, the old page and the copy, of the pages that came out most different (six at most, and the home page), in a folder you name outside the copy. `pictures.json` there says which page each number is, the most different first. |
| `--no-menu-check` | With `--menu-shim`: the old site's phone menu is not opened. The menu button is then marked from the page alone, as the common themes write it. |
| `--again` | Writes over the copy that is already in the folder, and over what was changed in it since. Without it, a folder that holds a copy is left alone. |
| `--menu-shim` | Lets the copy have two small scripts of Kiln's own. One opens the phone menu. The other opens tabs and accordions, moves a row of slides with the old site's arrows and dots, and changes the header once the page is scrolled, where the old header did. Without it, tabs and accordions stand open, a row of slides is moved by hand, and such a header scrolls away with the page. |

## If your AI built a React app

Run the wizard in the app's folder, as in any other site's. It recognises an app
made with Vite, TanStack Start or Next.js, adds Kiln to it, and offers to move
the words written in its code into files Kiln can edit. `tag` does the second
part alone, and again later:

```bash
npx github:kilncms/kiln#release tag --dry   # says what it would move, and changes nothing
npx github:kilncms/kiln#release tag
```

What changes in the code, and what can be edited afterwards, is in
[Editing a React app](react-apps.md).

### Copying an AI-built app into plain HTML

To leave the app behind, copy it as people see it. The file its server sends is
an empty shell and the words are added by script, so plain `rescue` copies
nothing useful. `--render` does:

```bash
npm install playwright-core
npx github:kilncms/kiln#release rescue https://your-site.lovable.app --render --menu-shim
```

`--render` opens every page in a browser already on your machine (Chrome,
Edge, Brave or Chromium; `--browser /path` picks one), waits for it to finish,
scrolls to the end so lazy pictures load, and saves what it sees as plain
HTML. Pages are found from the links on screen, `sitemap.xml` and the routes
the app moves to. The app's own scripts are removed, the styles are kept, and
every page gets Kiln's two script tags. Add `--try` to serve the folder and
click a word straight away, with nothing published.

What it costs: the copy is a picture of the app at one moment. Anything the
app did with script afterwards stops: forms that were sent by script, sign-in,
search, carts, filters, counters, anything read from a database when the
page loads. A slider that changes by itself becomes a row that a visitor moves
by hand. `RESCUE-REPORT.md` lists every form and control
that stopped, and every page that came out differently on a second visit.
On Kiln Cloud you can add a new [form](for-site-owners.md#forms) that works
without the app.
`--menu-shim` adds two small scripts, so the phone menu, tabs and accordions
still open. After copying, the site is edited in Kiln, not in the AI builder: a new export from
the builder would have to be copied again.

## Keeping a site up to date

`kiln update` is the self-host upgrade path: run it from your site's repo and it finds
where `kiln.js` lives, drops the latest `kiln.js` + `kiln-editor.js` + `kiln-features.js`
next to it, and offers to commit and push. `kiln doctor` reads `assets/kiln-config.js`
if present and checks the worker, GitHub App registration and install, site liveness,
CORS, and the members gate. It also fails when the repo has been renamed or moved on
GitHub and the config still has the old name. Correct the config and the worker
brings along everything it stores for the site (people, comments, suggestions,
scheduled posts, API tokens): it knows a repository by its GitHub id, not its name.
