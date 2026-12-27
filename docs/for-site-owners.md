# Kiln for site owners

This is the admin guide: everything you do with a Kiln site over its life, from setup
to handing out access to (if it comes to it) leaving. For the pitch and architecture,
see the [README](../README.md). For the deploy details, see
[self-hosting.md](self-hosting.md).

## What you're running

Kiln makes a static HTML site editable in the browser. Your site's HTML files are the
content database; every edit becomes a Git commit to your repo, and your host
redeploys. There are three pieces:

- your repo on GitHub (the content, with full history),
- your static host (Cloudflare Pages, GitHub Pages, etc.),
- a small Cloudflare Worker (`kiln-auth`) that handles sign-in and pushes commits.

Three ways to run it:

| Route | Price | Who runs the worker |
|---|---|---|
| Self-host | free | you (about 30 to 45 minutes the first time, [guide](self-hosting.md)) |
| Kiln Cloud | $4.99/mo per site | we do; your content stays in your repo and host |
| Kiln Cloud + hosting | $14.99/mo per site | we do, and we host the site on your own domain |

All three run the same open source (AGPL-3.0) editor. [Forms](#forms), visitor numbers and
the emails about waiting suggestions need Kiln Cloud. The [AI writing helper](#ai-assist-optional)
needs a service you run yourself. You can move between the three.

## Getting started

```bash
cd your-site-repo
npx github:kilncms/kiln#release
```

The wizard deploys the worker (or points you at Kiln Cloud), creates the KV
namespace, registers the GitHub App, copies the editor bundles and the `/kiln` entry
page into your site, writes `assets/kiln-config.js`, and adds a `_headers` file with
a few [security headers](#security-headers) if the site has none. It then lists the
pages that do not load the editor yet and offers to add the two script tags to
each, just before `</body>`:

```html
<script src="/assets/kiln-config.js"></script>
<script src="/assets/kiln.js" defer></script>
```

A page without those two lines has no editor: you would sign in at `/kiln` and
land back on a plain page. Pages you add later need them too; running the wizard
again adds them to any page that lacks them and changes nothing else, and
`kiln doctor` fails if your home page does not load `kiln.js`. When it's done,
push, visit `yoursite.com/kiln`, and sign in with GitHub.

`npx github:kilncms/kiln#release --help` lists every command.

There is deliberately no edit button on the site itself. `/kiln` is the only door in,
and visitors never see any of this — they get your plain site plus a script of about 4.5 KB.

Health-check an install any time:

```bash
npx github:kilncms/kiln#release doctor
```

### If you rename or transfer the repository

Renaming the repository on GitHub, or moving it to another account, does not
break the site that day: GitHub keeps answering to the old name. It does so only
until someone else takes that name, so do not leave it at that.

**What to change.** One line: `repo` in `kiln-config.js`, to the repository's
current `owner/name`, then deploy the site. It is safe to do at any time.
`doctor` fails until you have (and, for a public repository, tells you the name
to use). After a move to another account, Kiln's GitHub App also has to be
installed on the repository there; `doctor` checks that too.

**What follows by itself.** The worker knows a repository by its GitHub id, which
never changes. As soon as the site is used under the new name, what is stored
for it moves there: the people list, a Kiln Cloud registration, comment threads,
suggestions waiting for review, scheduled posts, API tokens and members'
sign-ins. Nobody has to be added again and no token has to be made again. A
site with hundreds of comment threads takes a few minutes to move; nothing is
hidden meanwhile, and a post scheduled for that moment is published once.

**What people will notice.** Editors are asked to sign in once more. Members
stay signed in, and scripts keep working with the tokens they have. For a few
minutes, people on pages opened before and after the change do not see each
other in the "is also editing this page" notice.

If the old name ever answers as a different repository (someone else took it, or
you deleted the repository and made it again), the worker shows and changes
nothing stored under that name, for anyone, and `doctor` says what to do.

That includes the people and scripts already let in. An editor's session, a
member's sign-in and an API token work only for the repository they were made
for. While the name answers as a different one, the editor does not start for
an editor who is signed in, a member is signed out, signing in is refused with
a page that says why, and a script's token is refused with a sentence that says
why. Nothing they send reaches the other repository. The worker notices within
about ten minutes of the name changing hands: it remembers GitHub's last answer
for that long. Once `repo` is corrected, tokens and members' sign-ins work again
and editors sign in once more, as above.
After a repository that was deleted and made again, sign-ins and tokens made for
the first one stay refused: members sign in again, tokens are made again, and an
editor whose browser still holds the old sign-in clears this site's data in the
browser first (the editor has no button for that when it cannot start).

### If your site is built by a generator

**Astro.** Kiln edits the content files the pages are built from (source mode),
and your host rebuilds the site after each publish. The setup wizard finds the
Astro project, asks how the site is built, writes `mode: 'source'` into the
config, puts Kiln's files under `public/`, and copies the helper file
`src/lib/kiln-astro.mjs` into the project. Then, once:

1. In your templates, one line per field: `{...kilnSource(entry, 'title')}` on
   what shows a value, `{...kilnBody(entry)}` on what wraps `<Content />`,
   `{...kilnEntry(entry)}` on a card or an entry's article (the wizard prints
   the lines).
2. In `astro.config.mjs`, `integrations: [kiln()]` from the same file, so the
   editor checks values against your collections' schemas before anything is
   committed.
3. Make sure your host builds and deploys on every push.

What your editors can then do: words, dates, times, numbers, yes/no; an entry's
formatted text with the toolbar; pictures and their descriptions; link
addresses; new entries, copies, drafts, order, schedules; History and Page
settings. What stays read-only says why when it is clicked: a table in a text,
a component in MDX, a picture taken from another website. The full list is in
[source-mode.md](source-mode.md). How these sites stand with publishing several
pages together is under
[Publishing several pages together](#publishing-several-pages-together).

**Eleventy, Hugo and Jekyll.** Kiln can't edit their content files. It can copy
the finished site by its address into plain HTML pages, which it edits in full. The wizard and `kiln doctor` recognize them and say so, and Kiln edits
only the HTML files committed in the repository. If the repository holds the
built pages, the editor refuses to edit them and says why: the next build would
erase the edit.

### If your AI built a React app

A site made with Lovable, v0 or Bolt is usually a React app: its HTML file is
an empty shell and the words are written in the app's code. There are two ways
to use Kiln on it.

**Keep the app.** With the project in your GitHub account, Kiln moves the words
out of the code into files it can edit, once, and the app stays an app. Forms,
sign-ins and the database go on working. Everything about it is in
[Editing a React app](react-apps.md).

**Leave the app behind.** Copy the site into plain HTML:

```bash
npm install playwright-core
npx github:kilncms/kiln#release rescue https://your-site.lovable.app --render --menu-shim --try
```

This opens each page in a browser you already have (Chrome, Edge, Brave or
Chromium), lets the app finish, and saves the finished page as plain HTML with
its pictures and styles. The app's scripts are left out, so the page can no
longer redraw itself over your edits. `--try` lets you serve the folder and
click a word at once, with nothing published. When you are happy, delete
`assets/kiln-config.js`, push the folder to GitHub and run the wizard above.

The PDFs, documents, sounds and films your pages link to come along, under
their own names. `RESCUE-REPORT.md` names any that did not, such as one that is
too big. Copy those yourself before you switch the old site off.

What you give up with a copy, said plainly:

- **Anything that needed the app to keep running.** Forms sent by script,
  sign-in, search, shopping carts, filters, animated counters, and anything
  loaded from a database. They are still drawn and no longer work.
  `RESCUE-REPORT.md` in the folder lists each one, page by page. On Kiln Cloud
  you can add a new [form](#forms) that works without the app.
- **Sliders that change by themselves.** Reviews or pictures that took turns
  stand in a row that a visitor moves by hand.
- **The phone menu, tabs and accordions**, unless you pass `--menu-shim`, which
  adds two small scripts of ours that open and close them. The menu button of
  the old site is pressed while the copy is compared with it, and the copy's
  button opens the same menu. A link the old site kept out of its menu, such as
  one for members, stays out of it. Where the menu could not be made to open,
  the report says so.
- **The way back.** From here on the site is changed in Kiln or by editing the
  HTML. If you go back to the AI builder and export again, you copy it again and
  your Kiln edits are not in the new export.
- **Pages that are different every time** (a random headline, a live number)
  keep whatever the first visit showed. The report names them.

Good fits for a copy: a brochure site, a portfolio, a landing page, a restaurant
or a trades site. Keep the app if it has accounts, a cart, a dashboard, or
content that comes from a database.

## Making things editable

Kiln only lets people edit elements that carry a `data-cms` annotation. Three ways to
add them, from least to most effort:

1. **Auto-tag**: a conservative first pass over headings, paragraphs, images, buttons,
   lists, card lists and the nav menu, and over the words in plain elements: the cells
   of a table, a label or a price in a `<span>`, a phone or mail link. A price, a time,
   a phone number, a mail address or a street address is marked wherever it stands, the
   header and footer included; other plain words only in the main text of the page.
   Three ways to run it, all the same pass:
   `npx github:kilncms/kiln#release tag` in a terminal (review with `git diff`, undo
   with `git checkout -- .`); **Mark what can be edited** on the site's row in the
   Kiln Cloud dashboard (the whole site, one commit); or **Make this whole page
   editable** in the editor, in the bar of ✨ Make text/images editable (the page
   that is open, saved at once as one commit). Each says how much it would mark
   before it does anything. It never makes tables repeatable (the words in the cells
   can be changed, rows are not added), it marks nothing inside or around a part that
   is already marked, and running it twice adds nothing. It leaves out what is not the
   page's own words: icons, counters, menus, forms, cookie notices, text a script fills
   in, and a table of more than 300 cells.
2. **Click-to-tag**: sign in, open **✨ Make text/images editable** in the Kiln menu,
   and click elements on the page. Kiln writes the annotations into the repo file for
   you — text, plain text, image, repeat block, gallery, events. This is also how you
   un-tag something. Clicking words that nobody has set up, with no tool open, says so
   in the status line and offers **Make this editable** for them right there. (Not inside
   a block of a list: there the line says which parts can be changed.)
3. **AI bulk-tag**: paste [KILN_PROMPT.md](../KILN_PROMPT.md) into Claude, Cursor, v0,
   or whatever built your site, along with the site. It teaches the tool every Kiln
   convention (blog templates, menus, partials, galleries, the members area) and wires
   the whole thing.

Most sites end up using a mix: auto-tag first, then click-to-tag the stragglers.

## Theme tokens

Open **Theme** in the Kiln menu (under *Whole site*) and your site's design system —
brand colors, font choices, key sizes — becomes a control panel. No setup file: Kiln
reads the CSS custom properties your stylesheets declare on `:root`, which most
hand-written and AI-generated sites already have. If yours doesn't, add one block:

```css
:root {
  --brand-primary: #b8472a;
  --brand-ink: #1c1c28;
  --font-display: 'Fraunces', serif;
  --space-hero: 6rem;
}
```

…and use the variables in your rules (`color: var(--brand-primary)`). The panel then
shows a color picker per color, a font menu per font (offering fonts the page already
loads — to introduce a brand-new font, add its `<link>`/`@font-face` to the site
first), and a unit-preserving input per size. Values it can't safely edit as a single
control — `var()` references, gradients, `url()`s, shadows — are listed with the words
"Set in the style sheet" and nothing to type in.

Each setting is named for what it does, worked out from its own name: `--r-sm` is
"Corner roundness, small", `--maxw` is "Widest the page gets", `--display` is "Heading
font", `--cream-2` is "Cream, second shade". A name Kiln does not know keeps its own
words (`--brand-ink` is "Brand ink"). A font is listed by its first family's name. The
font a setting had when Theme was opened stays in its list, and choosing it writes the
original line back exactly. Every other face comes with a fallback of its own kind.

Changes preview live on the page as you drag, and a sentence above the buttons says
what Apply is about to change ("This changes the mustard color and the heading font
on every page."). **Apply** commits them to the
stylesheet file itself — one commit per touched stylesheet, byte-exact around the
edited values, with a message in the same words ("Theme: mustard color, heading font
(via Kiln)") — and the status line reports when the live site has picked it up
("The new theme is live ✓").
Because the stylesheet is the source of truth, your CSS *is* the brand kit: nothing
to keep in sync, and every change is in your git history like any other edit.

Invited editors don't get the panel by default — grant **Theme (colors & fonts)** in
People & access (their stylesheet writes stay inside their page scope, like
everything else).

## A notice on every page

**Notice on every page**, in the Kiln menu under *Whole site*, puts one short line at the
top of your site: "Closed December 24 to January 2". Write the line (up to 140 characters),
and if you like a link and the last day it should show. Pick dark, light or your site's own
color, look at the bar in the panel, and press **Publish**. It goes onto every page in one
change, also the members' pages and the pages new ones are made from.

- After its last day it is gone by itself, by each visitor's own calendar. The next time you
  save a notice, or make a page from another, the old one is cleaned out of the files too.
- To change it, open the panel again, or click the bar while you are signed in. **Take it
  off** removes it from every page, and leaves each file as it was before.
- A header that stays at the top of the screen begins under the notice, and moves back to its
  own place when the notice is scrolled away.
- Only you see this panel. The people you invite cannot open it, and what they publish leaves
  the notice as it is. Going back to an earlier version of a page keeps today's notice.
- One change writes up to 100 pages; a larger site gets several, one after the other, up to 1,000 pages.
- It is for sites whose pages are HTML files. On a site built with Astro, or made as a React
  app, the menu does not offer it.

## Inviting people

Open **People & access** in the Kiln menu. Add a person by their email address and
pick a role:

- **Editor** — edits content inline, publishes. No GitHub account needed; they sign
  in at `yoursite.com/kiln`, with Google or, where your sign-in service sends email, with a
  link sent to them.
- **Member** — no editing; unlocks your gated `/members/` pages and files.

No email goes out when you add somebody. The panel shows the address to send them, with a
Copy button.

For each person you also set:

- **Access duration** — 1 to 360 days, or never expires. When it lapses they just
  see the login screen again; re-add or renew them in this panel.
- **Page scope** (editors) — "Pages this editor can change": limit them to specific
  pages or folders, or leave it empty for the whole site. Everything else shows as
  read-only for them, with a note saying which pages they do have. It is a limit on
  changing, not on reading: an invited editor can read the files of the site's
  repository, so keep passwords and private papers out of it. The files that
  run the site itself (its address record, redirects, build settings) are never
  theirs to change, whatever is chosen here.
- **Section scope** (editors) — within a page, limit them to specific sections. The
  picker shows each section with the first words of its content, so you know exactly
  what you're granting. Leave it blank for the whole page. Kiln's sign-in service
  holds them to it, not only the editing screen: a save that changes anything
  outside their sections is refused. An editor limited to sections cannot add or
  copy pages, or change page settings (title, description), the site menu or the
  theme, whatever tools you grant them.
- **Feature grants** (editors) — which menu tools they get: drafts, history, new
  posts, scheduling, the site menu, find & replace, AI assist, theme tokens,
  [adding sections](#adding-a-section), and **Make things
  editable** (the two tools "Make text/images editable" and "Add a section"; a
  suggest-only editor or a reviewer is never shown them, and only the owner can
  add a [form](#forms)). **AI
  assist** does something only on a site whose worker has an AI key (see
  below); a worker that reports it has none is not offered the box.
- **Suggest-only publishing** (editors) — see below.

Removing someone ends their access, including a sign-in they already hold. An
editor is signed out at once. A member is turned away from the members area
within about five minutes: the gate on your site asks Kiln whether each
signed-in member is still on the list at most once every five minutes. If Kiln
cannot be reached, the last answer stands for up to an hour, then the members
area closes until it can be. A members area set up with an earlier version of
Kiln does not do this until you run `npx github:kilncms/kiln#release update` and
deploy; `kiln doctor` tells you which one a site has.

### Suggest-mode editors

Tick **Suggest-only publishing** on a person and their Publish button becomes
**Suggest changes**: instead of committing to the live site, their edits arrive in
your **Suggestions** panel (Kiln menu → Whole site) with their name, the page, and an
optional note. You see a per-section before/after, then **Approve** or **Decline**.

On Kiln Cloud you get an email when suggestions or comments wait for you: one for all
of them, at most every six hours, with a button that opens them. You can switch it off
under **Account** in your dashboard, and the site's card there shows how many wait.

Approving merges the suggestion into the *current* page — their edits re-apply
section by section on top of anything published since, so approving an old
suggestion doesn't wipe newer work — and the commit carries their name as author.
Declining records your call (with an optional note); nothing changes on the site.
It's Google-Docs "suggesting" for your website, and the worker enforces it: a
suggest-mode session physically cannot write to your live branch. They can still
save drafts; scheduling is off for them (a schedule would publish directly).

If the words on the page have changed since a suggestion was made, **Approve** does not
publish at once. It shows the words as they were then, as they are now and as
suggested, and you choose **Use the suggestion** or **Decline**.

### An AI assistant that suggests

On Kiln Cloud, open the site in the dashboard, then **People**, and connect an AI
assistant. You give it a name, say what it may do and for how long. Unless you choose
otherwise it suggests: what it writes waits in **Suggestions** with its name until you
approve it. You are shown its access code once, with settings to copy into Claude
Desktop, Claude Code or another assistant that speaks MCP. The computer it runs on
needs [Node](https://nodejs.org). You can stop its access at any time, in the same place.

If you run Kiln's service yourself, [mcp/README.md](../mcp/README.md) says how to make
the code and set the assistant up.

### Preview links

Add one line to your `window.KILN` config and Kiln can hand out links to a built
preview of unpublished work. (On Kiln's hosting there is nothing to add: see below.)

```js
preview: 'https://{branch}.<project>.pages.dev',   // Cloudflare Pages
```

On Netlify it's `preview: 'https://{branch}--<site>.netlify.app'` — and branch
deploys must be enabled for the site (Site configuration → Build & deploy → Branches).
`{branch}` is replaced with the branch's URL-safe alias.

On Kiln's hosting there is nothing to type. Kiln writes the `preview:` line into
your settings file by itself, when the site first goes on the hosting, or within a
day for a site that was there already. It then puts every suggestion and every
shared draft up at a preview address of its own. A preview leaves out the pages
under `members/` and asks search engines not to list it. If your settings file
already has a `preview:` line that you typed, Kiln leaves it as it is.
**Check this site** in the dashboard says whether the line is there
("Suggestions get a preview").

With it configured: **Share a preview link** (under *Your unpublished edits*) saves a
draft and gives you a link to send around, and each suggestion also lands on its own
`kiln/suggest-<name>` branch so the review panel offers **Open preview** — the real
page, built by your host, before you approve.

One prerequisite: Google sign-in needs a one-time OAuth client setup on your worker
(two secrets, about five minutes). See
[Google sign-in setup](google-sign-in.md). On Kiln Cloud
this is done already.

Send invitees the matching one-pager so you don't have to explain anything:
[for-editors.md](for-editors.md) or [for-members.md](for-members.md).

### The trust model, honestly

An invited editor can edit content within the scope you gave them, and their changes
commit to your repo (authored with their name, committed by your GitHub App's bot).
Scoping controls where they can write, not how good their writing is — invite people
you'd trust with the keys to those pages.

What they cannot do, regardless of scope: touch your domain or deploy configuration.
The worker enforces a hard allowlist on every editor commit — that one repo only, only
the paths granted to them, and never CNAME, `_redirects`, `.github/`, `functions/`, or
other sensitive files. No deletes, no force-pushes. And because every edit is a
commit, anything they do is visible in your repo history and reversible.

### What editors can upload

An editor writes content, never code, and the worker holds them to a short list of
file types:

- pages (`.html`) and stylesheets (`.css`), which is what the editor itself saves;
- pictures: JPG, PNG, GIF, WebP, AVIF, ICO;
- PDFs;
- Word, Excel and PowerPoint files (`.docx`, `.xlsx`, `.pptx`) and their OpenDocument
  equivalents;
- fonts (WOFF, WOFF2, TTF, OTF);
- audio and video (MP3, M4A, MP4, MOV, WebM, OGG, WAV).

On a site built from content files (Astro), an editor changes the words and values of an
entry. What tells the build which file to run or where to write a page stays yours: the
settings `layout` and `permalink` at the top of a file, and the code in an `.mdx` file
(imports, exports, components and `{…}`).

Each file can be up to 15 MB, and an upload has to be what its name says: the worker
looks at the first bytes of the file, so a script saved as `photo.png` is refused.
Everything else is refused too, with a plain message in the editor. That includes
SVG, XML and XSL files and `.xhtml` pages (a browser can run script from all of them),
Markdown and other content files a generator builds from (those are edited through
source mode, not uploaded), and older `.doc`, `.xls` and `.ppt` files.

You are not held to this list: as the owner you can still add an SVG logo or any other
file, from the editor or from git.

## AI assist (optional)

Bring your own Anthropic API key and Kiln adds three small AI surfaces to the
editor: a ✨ menu on the text toolbar (**Improve · Shorten · Change tone… ·
Translate… · Custom…**, always with a before/after preview), **✨ Alt text** on
the image toolbar, and an optional one-line brief on **＋ New post or page**
that drafts the template's content for you.

Setup is one command on your auth worker — the key is stored as a secret and
never reaches the browser:

```bash
npx wrangler secret put AI_API_KEY --config wrangler.self.toml
```

Two things worth knowing:

- **Who sees it** — you (the owner) always have it once the key is set. Invited
  editors only get the ✨ buttons if you grant them the **AI assist** feature in
  People & access; each call spends your API credit, so the grant is opt-in.
  Optionally set an `AI_MODEL` var on the worker to override the default
  small/fast Claude model.
- **Same rules as human edits** — AI output is treated exactly like typing: it
  renders through the editor's sanitizer, stages like any edit, and publishes
  through the same commit pipeline and server-side content guard. The AI can
  suggest words; it can't sneak in scripts, and nothing goes live until you hit
  Publish.

## Publishing, drafts, scheduling, history

- **Publish** — the edits on a page stage there and go out together as one commit.
  Edits waiting on several pages can also go out as one commit: see
  [Publishing several pages together](#publishing-several-pages-together). As soon as
  something is staged, a **Publish** button showing the number of edits appears beside
  the pencil (it is also the first item in the pencil's menu). It opens a sheet that
  lists every edit as before and after, lets one edit be dropped, warns about a
  picture with no description, a link that goes nowhere or an empty heading, and
  takes a one-line note that becomes the commit message. The live site updates when
  your host finishes redeploying, typically about a minute. **Settings → Publish
  without the preview** skips the sheet in that browser.
- **Undo** — for ten seconds after a publish the confirmation offers Undo. It makes
  one more ordinary commit that puts the page file back exactly as it was (never a
  force push) and returns the edits to the page, unpublished. If the file has changed
  since, it writes nothing and points to History. It covers a publish that changed
  one page; shared headers and footers go through History. On a site a generator
  builds, a publish to content files has no Undo line: a failed build offers
  "Undo this change", and History lists each content file's versions with
  **Go back to this** (and brings back a removed entry).
- **Drafts** — save work privately without publishing; come back to it later.
- **Scheduling** — publish at a chosen time. The worker re-applies the edits at fire
  time (and re-checks the author still has access).
- **History & restore** — browse every published version in plain language and
  restore any of them. A restore is shown on the page itself first (Keep or
  Cancel), per section or whole page, so it looks as the site will look, fade-ins
  and all. Undoing a publish that added a section removes it again.
- **Deleted pages** — a page you delete in **Page settings** can be brought back,
  right away in the dialog that says it was deleted, or later from **Search & jump**,
  where **Deleted pages** comes after the site's pages. It lists each deleted page
  with its address, who deleted it and when. **Bring it back** puts the page's file
  back exactly as it was, as one new commit, and the site rebuilds with it. If there
  is a page at that address again, nothing is written over. Pages deleted on GitHub
  or by a push are listed too. Comments, drafts and scheduled changes for the page
  wait for it; one whose time has passed goes out soon after the page comes back
  (up to 14 days after its time), and the list says so first. The links that went
  with the page come back too; ones you took out by hand are yours to put back. Only
  the site's owner can delete a page, and only the owner sees this list.
- **The address of a page** — **Page settings** has **Address**, where the owner changes
  the last part of it: `/about.html` becomes `/our-story.html`. It is one commit: the
  page, every link to it on the site, the menu, and its entry in the sitemap. The old
  address goes on working. On a host that reads `_redirects` (Kiln's hosting, Cloudflare,
  Netlify) it leads on by lines in that file, under a comment that starts with `# Kiln:`;
  on any other host a small page stays there that does the same. Change the address back
  and the page is where it was, and the address it had in between leads to it. Comments,
  waiting suggestions, scheduled changes and who may edit the page go along, and History
  goes on with the versions from before. Text somebody else has typed there and not
  published does not. Links in a feed or written by a script are not changed: they get
  there through the old address, and so do links beyond the first 100 pages. The home
  page and the pages Kiln itself needs keep theirs, and so do the pages of a site that is
  built from content files or is an app.
- **The sitemap** — a new page or post goes into the site's `sitemap.xml` in the same
  commit, written the way the other entries are, whoever makes it. A site that has none
  gets one with the owner's next new page, when the site's own address is known, and
  `robots.txt` names it. Pages that ask search engines to stay away (`noindex`), members
  pages and templates are not listed.
- **Site icon** — the small picture in a browser's tab, beside the site's name in a search,
  and on a phone's home screen. In the menu under Whole site: choose a picture from your
  device or from the site, the part of it that shows, or the whole of it, and see it in the
  three places. **Save to all pages** writes it on every page in one commit and takes the old
  icon's lines out. Search engines and phones show the new one after some days or weeks. Only
  the owner has it, on a site made of HTML pages; a site that is built from content files, or
  is an app, keeps its icon in its own code.
- **Where a deleted page's address leads** — the question before a delete asks where
  visitors go who still have the address: the home page, another page, or nowhere. The
  lines for it go into `_redirects`, at the top, under a comment that starts with
  `# Kiln:`, and leave it again when the page comes back or a new one takes its place.
  It is asked on Cloudflare Pages, Netlify and Kiln's own hosting, which read that file.
- **The whole site, back to an earlier day** — in Search & jump, and as **The whole
  site…** in History. Pick a day, or a moment of it, and read which pages would change,
  come back or come off the site. Nothing is written until you press **Take the whole
  site back**. It is one new commit; **Undo** in the next dialog puts every file back,
  and later the list has the moment before it too. These stay as they are now: Kiln’s own files
  (`assets/kiln*`, `kiln.html`), the settings of your host (`_headers`, `_redirects`,
  `netlify.toml`, `functions/` and the like), and pictures added since. A day from
  before Kiln was set up cannot be picked.
- **Check the whole site** — in Search & jump. Reads every page as it is in your
  repository, 100 at a time, and lists links that lead nowhere, pictures that are
  missing, not described or over 1.5 MB, pages without a title or a description, titles
  used twice, pages marked `noindex`, and a `robots.txt` that keeps every search engine
  out. A dead link in the menu is one line for all its pages, and **Lead to … instead**
  repairs it on all of them in one commit. It does not try links to other websites.
- **Site-wide tools** — the **Site menu** edits navigation across every page in one
  commit; **Find & replace** changes a phrase everywhere; **Page settings** edits
  title, description, and social image; **+ New** creates posts and pages from your
  `_templates/`, or from one of the site's own pages when there are none
  ([how that works](what-editors-can-do.md#new-posts-and-pages-without-templates)).

If two people edit at once, each sees who else is on the page, and publishing warns
before overwriting a field the other person changed. Different fields merge cleanly.

### Publishing several pages together

Until version 0.11.0 every Publish was one page and one commit, so your host
rebuilt the site once for every page. Someone changing 30 pages made 30 commits
and 30 rebuilds. Now the edits on several pages can go out as one commit, and the
host rebuilds once.

An editor's edits wait in their own browser as they move from page to page, as they
always have. Nothing is sent anywhere until Publish. When other pages hold edits
that are not published, the pencil's menu shows **Waiting on other pages (4)** under
**Your unpublished edits**. It opens a sheet that lists those pages, the current
page first, each with its changes as before and after, when they were made
("edited 2 days ago"), **Open** to go to that page and **Discard**, which asks
first. Its main button reads **Publish 7 edits on 3 pages** and makes one commit;
**Only this page** publishes the current page by itself, as before. The note under
**What changed?** becomes the commit's first line. Without a note the commit reads
"Publish 30 pages together (via Kiln)", with one line for each page under it.

That works without changing anything. For people who edit across many pages,
**Settings** has a choice under **Your editor (this browser)**: **One page at a
time** (the default) or **Several pages together**. It belongs to one person in one
browser. With **Several pages together** the Publish button counts every waiting
page, the browser's "Leave site?" question is skipped when everything on the page
is safely kept in the browser, coming back to a page puts its waiting edits back
without a question, and waiting edits are kept for 30 days from the last change to
that page (one week with **One page at a time**). If the browser has no room to
keep them, the editor says so and asks before the page is left. Waiting edits are
lost when a private window is closed or when the browser clears the site's stored
data, which some browsers do by themselves after a while, so editors should
publish what matters rather than leave it waiting.

If someone else changed the same part of a page in the meantime, nothing is
published and the editor asks, for each such part, **Keep theirs** or **Use mine**,
then publishes. A change they made to another part of the same page stands beside
yours. A part that is no longer on the page stays waiting and the rest is
published. If someone publishes at the same moment, Kiln checks again and tries
again by itself.

New pictures go in the same commit. A change to a part shared across pages (a
header or footer marked as shared) goes to every page that has it, in the same
commit. In each page's History the change reads "Published with 29 other pages";
bringing a version back is still done one page at a time. There is no ten-second
Undo after publishing several pages together, so History is the way back.

What to know before you rely on it:

- What waits lives in one browser. Another device, another browser or a private
  window does not have it, and clearing the browser's data removes it. For work
  that has to move between devices, **Save as draft** (one page at a time) is
  still there.
- One publish takes up to 100 pages and 20 new pictures. An invited editor
  publishes 20 pages at a time, and the editor offers **Publish these 20 first**.
- People who may only suggest or only comment do not see any of this. The demo on
  the home page does not have it.
- **Schedule for later** still schedules one page's changes. Scheduled changes are
  not part of a set.
- On a site a generator builds (Astro), each content file is still saved by itself
  when published from the page in this release. The service can already save
  several content files as one commit (`/healthz` says `sourceSets: true`), and the
  editor will use it in a later release.

What updating takes: on a self-hosted site of plain pages, updating the editor
files is enough (`npx github:kilncms/kiln#release update`, see
[Keeping the editor up to date](#keeping-the-editor-up-to-date)), and the service
can stay as it is. Kiln Cloud + hosting sites are updated for you. Kiln Cloud sites
on your own host run the same update command.

## Visitor numbers

*On Kiln Cloud.* The dashboard can show how many visits your site had, day by day,
which pages were opened, where visits came from and how many were on a phone. It is off
until you press **Start counting** (your site, then **Visitors**).

**What is counted.** A *visit* is a page opened from somewhere that is not your site: a
search, a link elsewhere, an address typed. *Pages opened* counts every page. A page
loaded again, or gone back to, is not counted, and neither are you and your editors while
signed in, or search engines and other programs that say what they are.

**What is not.** There is no cookie, nothing is kept in the visitor's browser and nobody
gets a number. Kiln keeps totals for each day and nothing about a person: no network
address, no browser, no time of day. That also means it cannot say how many different
*people* came: somebody who comes twice is two visits. Days are kept for 400 days, and
**Delete the numbers** removes them all at once.

**To see which link worked,** add a name to it: `https://yoursite.com/?ref=flyer` is listed
under *Where visits came from* as "flyer". `utm_source` works as well.

**What it changes on your site:** one line, `visits: true`, in `kiln-config.js`, written for
you as a commit. An older Kiln on the site is brought up to date first. Take the line out, or
press **Stop counting**, and nothing is sent any more. If your site has a
[Content-Security-Policy](#adding-a-content-security-policy), `connect-src` has to allow your
worker's address on every page, not only for the editor.

The numbers are honest estimates. Some browsers and blockers stop any counting, and a
program that pretends to be a person is counted as one.

## Adding a section

Hover the gap between two sections of a page and Kiln shows a slim **+ Add section**
divider (plus one after the last). Clicking it opens a picker with small pictures of
the sections your site already has: this page's first, then those of other pages. Choose
one and a copy of it goes where you clicked, with its words and pictures ready to be
changed. Nothing is live until Publish, and Undo takes it away. A section with a form,
a map or a video from another site in it is not offered, and a page with nothing to
copy has no divider.

### Block library

A site can also keep **blocks**, which the picker shows first: ready-made sections that live as plain HTML files in a `_blocks/` folder
at the repo root. Each file is one block: a single top-level element (typically a
`<section>`) with normal `data-cms` annotations inside, optionally named by a
first-line comment:

```html
<!-- kiln-block: {"title":"Feature cards","description":"A heading with three editable cards."} -->
<section class="features">…</section>
```

No manifest → the filename becomes the title (`feature-cards.html` → "Feature
cards"). The picker previews each block wearing the page's own stylesheets, so what
you see is what lands. Inserting stages the section like any other edit — nothing is
live until Publish — and Kiln renames any `data-cms` key that would collide with one
already on the page. Hovering a section Kiln added also offers **✕ Remove section**.

The library is how you give editors sections made for the purpose: have whoever built the site (or an AI given
[KILN_PROMPT.md](../KILN_PROMPT.md)) write a handful of approved sections once, and
everyone has those to choose from.

Two things to know:

- **The feature grant** — you always have it. Invited editors need the **Add sections**
  tool ticked in People & access (off by default), and an editor limited to some parts
  of pages, or to suggesting, is not shown it.
- **Blocks are content-only** — `<script>` tags and event handler attributes are
  stripped when a block is inserted (and the worker refuses them server-side on
  editor publishes). Style blocks with your site's stylesheet; keep behavior in your
  site's own JS, keyed off classes.

## Videos, maps and booking pages

- **Add one.** In the editor, press **＋ Add a section** in the Kiln menu, choose
  **Video** or **Map**, and click where it should go. For a video, paste its link
  from YouTube or Vimeo. For a map, type the address or the name of the place, or
  paste a link from Google Maps or OpenStreetMap. You see it before you add it.
- **Change or remove one.** Every video and map from these four has a **Change
  video** or **Change map** button on it while you are signed in, also one that was
  on the page before Kiln. A video that is not published yet can be changed too.
- **Who can.** You, and every invited editor who may publish that whole page.
  Editors kept to some sections, suggest-only editors and reviewers do not see the
  button. Adding one is part of the **Make things editable** grant.
- **What visitors load.** A video is shown by YouTube or Vimeo and a map by Google
  or OpenStreetMap, so those sites see the visitor's visit, as with any video or
  map on a website. Kiln uses YouTube's address without cookies until the video is
  played, and asks Vimeo not to track. If your site has a privacy page, name them
  there.
- **A booking page.** You, the owner, also have **Booking page** there: paste the link to
  your page on Calendly, Cal.com, Acuity (`app.acuityscheduling.com` or `….as.me`) or a
  Google Calendar, and visitors pick a time on your page. What they type goes to that
  service and not to Kiln, so name it on your privacy page. An invited editor can neither
  add one nor change where it leads.
- **No other website can be shown this way.** The service refuses a frame from any
  other address when an invited editor saves it. You can still put any embed code
  into the page's file yourself.

On a site with a Content-Security-Policy, add to `frame-src` what you use:
`https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com https://www.openstreetmap.org`.

## Forms

Forms come with Kiln Cloud, on both plans, wherever the site is published. A copy
of Kiln you run yourself has no forms. Only the site's owner can add or change a
form. Invited editors are never offered it.

A form is plain HTML on your page. We keep what visitors send for 90 days and
email each entry to you.

- **Make one.** In the editor, press **＋ Add a section** in the Kiln menu and
  choose **Form**. Start from Contact, Sign-up or Booking request, then change the
  fields, the words on the button and the thank-you message. The form starts
  taking entries when you publish the page. Or press **Make a form** under
  **Forms** in the dashboard, then **Copy the HTML** and paste it into a page
  yourself.
- **The old form of a copied site.** A contact form that came along from Wix,
  Squarespace or WordPress still shows on the page and sends nowhere. Click it in the
  editor and press **Make it work**: a Kiln form with the same questions, choices and
  button takes its place when you publish.
- **Limits.** A site can have 20 forms and a form 30 fields. A field is short
  text, an email address, a phone number, long text, a dropdown, a checkbox or a
  date. We refuse a form set up to ask for a password or a card number, and any
  entry that holds a card number.
- **The spam check.** A check that a person is sending the form runs out of sight
  on your page, and a hidden field catches robots. If the check cannot finish
  there, the visitor passes through a short page of ours and then sees your
  thank-you message. A form takes entries only from your own site's pages. One
  connection can send 10 an hour. A site takes 200 a day and keeps 10,000 at once.
- **Entries.** Under **Forms** in the dashboard you read them newest first.
  **Download (CSV)** saves them as a file for a spreadsheet. You can delete some
  or all, and deleted entries cannot be brought back.
- **Who gets the email.** You, at your account's address, once we know it is
  yours. Signing in with Google or an email link does that, and **Confirm your
  address** under **Forms** does it for anyone else. In a form's **Settings** you
  can add up to 5 more addresses. Each one gets a link and receives entries only
  after pressing Confirm on it. The link works for 7 days. Adding an address needs
  a paid plan or a card on file. We email up to 100 entries a day for one site and
  300 a day across your sites. Past that, entries are kept and marked **Not
  emailed**.
- **Stop links.** Every entry email has one. Yours switches off the emails for
  that form. Its entries are still kept, and **Email each entry to me** in
  Settings switches the emails back on. When another address presses Stop, we
  send it nothing more and you cannot add it to another form. After 30 days you
  can have us ask it once more. We ask one time only.
- **Off and removed.** Untick **Taking entries** in Settings and visitors are told
  the form is not taking entries just now. **Remove the form** in the editor
  takes it off the page at the next publish and keeps its entries. **Remove this
  form** in the dashboard deletes the form and all its entries. When a site's
  plan ends its forms stop taking entries. When a site is removed, its forms and
  entries are deleted with it.

What the service stores for a form, and for how long, is in
[deleting-data.md](deleting-data.md).

## The members area

Anything under `/members/` — pages and files like PDFs — can be gated behind a member
sign-in, checked at the edge before the file is served. No database, no per-seat
pricing; members are just entries in your People list.

On Kiln Cloud + hosting, look for **Members area** under People on your site's page in the
dashboard. **Make a members area** gives your site a first members page and a page to sign
in at, both in your site's own look. Then **Invite a person** as a member, and send them
the address of your members area. In the editor, **New post or page** makes more members
pages: choose **Members only**. **Switch off** closes the area again, with its pages kept
where nobody can open them, or deleted. Nothing in it is ever shown to a visitor who has
not signed in.

On Cloudflare Pages, setup is copying one directory of functions into your site and
setting two secrets. [members-area.md](members-area.md) has the exact steps, for both.
Send new members [for-members.md](for-members.md).

Gated pages and files are sent with `Cache-Control: private, no-store`, so neither a
shared cache nor the browser keeps a copy after a member signs out. If you set up the
members area before this was added, copy `templates/functions/` into your site again
to pick it up.

## Security headers

New sites get a small `_headers` file from the setup wizard. Cloudflare Pages and
Netlify read it and send these headers with every page and file:

| Header | What it does |
|---|---|
| `X-Content-Type-Options: nosniff` | The browser trusts the file type your host declares and does not guess. |
| `Referrer-Policy: strict-origin-when-cross-origin` | Other sites learn which site a visitor came from, not which page. |
| `Content-Security-Policy: frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` | Only your own site can show your pages inside a frame. This stops another site from framing your pages, editor included, to trick a signed-in editor into clicking something. |
| `Strict-Transport-Security: max-age=31536000` | A browser that has visited once uses HTTPS for the next year. |

The wizard never overwrites a `_headers` file you already have. To add these lines to
an existing one, copy them from [`templates/_headers`](../templates/_headers). On an
Astro site the wizard writes the file to `public/`, the folder Astro publishes as it
is; with another generator, put it in that generator's folder of the same kind.
GitHub Pages does not read `_headers`; there the headers have to come from a proxy
in front of the site, such as Cloudflare.

Two lines you may need to change:

- If you show your own pages inside a frame on another site of yours, name that site:
  `frame-ancestors 'self' https://other.example`, and delete the `X-Frame-Options`
  line (it can only say "same site").
- If part of your domain still needs plain HTTP, delete the
  `Strict-Transport-Security` line before you publish. Once a browser has seen it, it
  holds for the stated time.

### Adding a Content-Security-Policy

Kiln does not ship a policy that limits scripts. Only you know which scripts, fonts
and embeds your site loads, and a policy that is too tight breaks pages for visitors.
If you write one, this is what Kiln itself needs allowed:

| Directive | Needs | Why |
|---|---|---|
| `script-src` | `'self'` | `kiln-config.js`, `kiln.js` and the editor are files on your own site. Kiln uses no inline script and no `eval`. |
| `style-src` | `'self' 'unsafe-inline'` | The editor, and the gallery, filter and calendar features, style themselves from script. |
| `img-src` | `'self' data: blob:` | Previews of images you have picked but not published yet. |
| `connect-src` | `'self' data: blob:`, your worker's address, `https://api.github.com`, `https://raw.githubusercontent.com` | Sign-in and publishing go to the worker (`worker` in `kiln-config.js`; `https://auth.kilncms.com` on Kiln Cloud). Edits go through the worker. The editor asks GitHub whether a newer version exists. |
| `frame-src` | `'self'` | The block previews. |

A starting point, with your own worker's address in place of the example:

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob: https://kiln-auth.you.workers.dev https://api.github.com https://raw.githubusercontent.com; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'
```

Put it on the one `Content-Security-Policy` line, keeping `frame-ancestors 'self'` in
it, and add whatever your own pages load (analytics, web fonts, video embeds). Then
sign in at `/kiln`, edit, publish, and watch the browser console: anything the policy
blocks is reported there by name.

One thing to know if you use the members area: `members-login.html` carries its
sign-in script inline, and `script-src 'self'` blocks inline script. Move that script
into a file of its own (for example `/assets/members-login.js`) before you turn the
policy on.

## Keeping the editor up to date

Self-hosters update on their own schedule:

```bash
cd your-site-repo
npx github:kilncms/kiln#release update
```

It copies the latest `kiln.js`, `kiln-editor.js`, and `kiln-features.js` into your
site wherever the current ones live, and offers to commit and push. That's the whole
upgrade. Who does it depends on the plan. Self-hosted: you, for the site, and you
also redeploy your worker. Kiln Cloud: you, for the site (the same command); the
worker is ours and is updated for you. Kiln Cloud + hosting: both are updated for you.
`kiln doctor` and the editor tell you when a newer editor exists.

## Leaving

Kiln is designed to be easy to walk away from. Your content is not "in" Kiln — it's
plain HTML in your repo, right now, already. To remove Kiln entirely:

1. Delete the two script tags from your pages
   (`kiln-config.js` and `kiln.js`).
2. Optionally delete the Kiln files themselves (`assets/kiln*.js`, `kiln.html`) and
   uninstall the GitHub App from the repo.

The site keeps working, with every edit anyone ever made intact. Nothing to export,
no lock-in to unwind. What the worker still holds about the site and its people,
and how each part is deleted, is in [Deleting what Kiln keeps](deleting-data.md).
