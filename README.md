<p align="center">
  <a href="https://kilncms.com"><img src="https://kilncms.com/assets/img/kiln-k.png" alt="Kiln" width="74" height="96"></a>
</p>

<h1 align="center">Kiln</h1>

<p align="center">
  <strong>Edit your website by clicking the text on the page and typing.</strong><br>
  An open-source, click-to-edit CMS for static sites. Every publish is a commit to your own GitHub repository.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/kilncms/kiln/actions/workflows/ci.yml"><img src="https://github.com/kilncms/kiln/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PRs welcome"></a>
</p>

<p align="center">
  <a href="https://kilncms.com">Website</a> ·
  <a href="https://kilncms.com/#see">Kiln in 90 seconds (video)</a> ·
  <a href="https://demo.kilncms.com">Demo</a> ·
  <a href="https://kilncms.com/docs">Docs</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://kilncms.com/#see"><img src="https://kilncms.com/assets/video/kiln-launch-poster-stamp.webp" alt="Watch Kiln in 90 seconds" width="800"></a><br>
  <a href="https://kilncms.com/#see">Watch Kiln in 90 seconds</a>
</p>

Kiln makes a static website editable in place. The site's owner marks which parts of
their HTML pages can change; they and the people they invite then open the live site,
click the words or pictures, change them, and press **Publish**. Each publish saves
plain files to the owner's own GitHub repository, and the site's host puts the new
version live. There is no database to run, and a plain HTML site needs no build step.

Kiln is for anyone who runs a website and wants to change it themselves, from prices,
hours and photos to blog posts and new pages. That includes people who build sites for
clients and want the client to make those changes, people whose site was made with an AI
tool such as Lovable, v0 or Bolt, and people leaving WordPress, Squarespace or Wix for
plain files they own. Kiln is open source, and developers can run it themselves for free.

## Contents

- [Try it in a minute](#try-it-in-a-minute)
- [How it works](#how-it-works)
- [Features](#features)
- [Quick start](#quick-start)
- [Marking a page as editable](#marking-a-page-as-editable)
- [The command-line tool](#the-command-line-tool)
- [Anonymous usage counts](#anonymous-usage-counts)
- [Plans](#plans)
- [Security model](#security-model)
- [Documentation](#documentation)
- [Limitations](#limitations)
- [Development](#development)
- [License](#license)

## Try it in a minute

<a href="https://demo.kilncms.com"><img src="docs/img/kiln-demo.webp" alt="The Kiln demo as it opens: a T-shirt shop's page with dashed outlines around the words that can be changed, a hint at the headline that says Click this and type, and the round Kiln button in the corner" width="800"></a>

Open the live demo at **[demo.kilncms.com](https://demo.kilncms.com)**, click a word
that has a dashed outline, type, and publish. The picture above is that demo as it opens.
What you change there is saved only for you.

The home page of **[kilncms.com](https://kilncms.com)** is itself a Kiln site: the
**Edit this page** link at the bottom opens the same editor on the page that describes it.

## How it works

1. **Mark what can change.** Add a few HTML attributes to your pages (by hand, with
   `kiln tag`, by clicking in the browser, or by giving [KILN_PROMPT.md](KILN_PROMPT.md)
   to the AI that built the site), plus two script tags.
2. **Sign in at `yoursite.com/kiln`.** The owner signs in with GitHub. Invited editors
   sign in with Google, or with a link sent to their email address, and need no GitHub account.
3. **Click and type.** A round Kiln button appears in the corner. Every outlined part of
   the page can be clicked and changed where it stands.
4. **Publish.** A sheet shows each change before and after. Publishing saves the edited
   files to your GitHub repository as one commit, with the editor's name on it.
5. **Your host puts it live.** Cloudflare Pages, Netlify, Vercel or GitHub Pages sees the
   new commit and redeploys, usually in under a minute.

```mermaid
flowchart LR
    A["Browser<br/>(you or an invited editor)"] -->|"sign in, publish"| B["Sign-in service<br/>(a Cloudflare Worker)"]
    B -->|"checks the editor's limits,<br/>then commits"| C["Your GitHub repository"]
    C -->|"new commit"| D["Your host<br/>(Cloudflare Pages, Netlify…)"]
    D --> E["Live site"]
```

Visitors to the site load one small script (about 4.5 KB compressed) and nothing else.
The editor itself loads only after someone signs in. On a plain HTML site Kiln edits the
page's own HTML at the exact place that changed, so the rest of your hand-written
formatting is left as it was and each commit's diff is small.

<details>
<summary>The pieces, and what each one costs</summary>

| Piece | What it is | Size or cost |
|---|---|---|
| `kiln.js` | The script every visitor loads | about 11 KB, 4.5 KB compressed |
| `kiln-features.js` | Galleries, filters and calendars for visitors, loaded only on pages that use them | about 25 KB, 8 KB compressed |
| `kiln-editor.js` | The editor, loaded only after sign-in | about 1.2 MB, 410 KB compressed |
| Sign-in service (`kiln-auth`) | A Cloudflare Worker: GitHub and Google sign-in, and the commit pipeline every invited editor's change goes through | Cloudflare's free Workers plan for a few editors (see [self-hosting](docs/self-hosting.md)) |
| Your repository | The content, with every earlier version | free |
| Your host | Serves the site; Cloudflare Pages and Kiln's own hosting also run the members area | free on Cloudflare Pages or GitHub Pages |

</details>

## Features

Editors change the words and the pictures. The layout, the fonts and the colors stay
the way the site was built.

### Editing

- **Words:** bold, italic, links and lists, and a Style menu that offers the site's own
  CSS classes, so text stays in the site's design.
- **Pictures:** replace one by uploading (it is made web-sized) or by picking one the
  site already has, crop it, describe it, and set its size. The full-size original is kept.
- **Videos, maps and booking pages:** from a link. Editors add videos (YouTube, Vimeo) and maps
  (Google Maps, OpenStreetMap); the owner also a booking page (Calendly, Cal.com, Acuity,
  Google Calendar). The service refuses a frame from any
  other site when an invited editor saves it.
- **Documents:** add a PDF or another file to a text as a link, a chip or a card.
- **Repeating blocks:** duplicate, reorder and remove cards, list items and table rows.
- **Site-wide tools:** the site menu on every page in one commit, a notice on every page
  with a last day, the site's icon, find and replace across the site, and a search that
  jumps to any page, field or tool.
- **Page settings:** title, description and social picture, shown as Google and a shared
  link show them, and the page's address. Links, menu and sitemap follow a new address,
  and the old one leads to it.
- **Sections and theme:** add sections from a library of blocks kept in the repository,
  and change the colors and fonts the stylesheet already names.
- **On a phone:** the same editor, laid out for a thumb.
- **Keyboard and screen reader:** every editable part is in the Tab order, Enter opens
  it and Esc leaves it, toolbars and buttons have names, and each dialog is named by its
  heading and holds the keyboard while it is open. The first-visit guide is read out to a
  screen reader. None of what the editor adds for this is published.
- **AI writing helper** (optional, self-hosted only, with your own Anthropic key):
  shorten, reword or translate a field, or describe a picture, with a before and after.

### Publishing and history

- **Check, then publish:** every change waits on the page until Publish, which shows
  each one before and after and lets you drop any of them. It warns about a dead link, a
  picture with no description, or something your edit made too wide for a phone, and most
  warnings have a button that puts them right. A note becomes the commit message.
- **Undo:** for ten seconds after publishing, Undo takes that publish back as one more
  commit. Ctrl+Z or ⌘Z undoes any change not yet published.
- **Several pages in one publish:** changes on several pages wait in your browser and
  go out as one commit, so the site rebuilds once. Up to 100 pages and 20 new pictures
  at a time.
- **Drafts and schedules:** save a change privately, or publish it at a chosen time.
- **History:** every version of a page, in plain words, reaching back to the first. Any
  version can be previewed on the page and brought back, for the whole page or one
  section, and a publish can be given a name.
- **The whole site, back to an earlier day:** see first which pages would change, then take
  the whole site back in one commit that can itself be undone.
- **Check the whole site:** dead links, missing or undescribed pictures, pages without a
  title, and pages hidden from search engines, in one list.
- **Deleted pages** come back exactly as they were, and the owner chooses where visitors
  who still have the old address go.
- **Edits made at the same time:** when two people change the same part, Kiln warns and
  keeps both versions.

### People and access

- **Invite by email address**, with no GitHub account needed, for 1 to 360 days or with no
  end date. Removing someone ends their access: an editor at once, a member within
  about five minutes.
- **Choose what each person can change:** whole site, some pages, or some parts of a
  page, and which tools they get (drafts, History, new posts, scheduling, the menu, find
  and replace, comments, the AI helper, blocks, theme).
- **Suggest-only editors** propose changes that you approve or decline, and with one
  setting your host can build a preview of each suggestion first.
- **Reviewers** can leave comments pinned to any part of the live page and change nothing.
- **An email when something waits, on Kiln Cloud:** one for the owner about new suggestions
  and comments, at most every six hours.
- **Who else is here:** editors see who else is signed in, and on which page.
- **Members area:** pages and files under `/members/` that only signed-in members can
  open, on Cloudflare Pages or Kiln's own hosting.

### Content types

- **Lists** with tags: tag any block, and visitors get filter buttons above the list.
- **Photo galleries** with captions and a full-screen viewer for visitors.
- **Events** that visitors can also see as a month, week or day calendar.
- **Forms, on Kiln Cloud:** a form on a page keeps what visitors send for 90 days and
  emails each entry to you. The old contact form of a copied site can be made to work
  again where it stands. See [forms](docs/for-site-owners.md#forms).
- **Blog posts and new pages** from templates kept in the repository, added to the blog
  index and the sitemap in the same commit, with no build step.
- **Visitor numbers, on Kiln Cloud:** visits, pages and where they came from, once the owner
  switches them on. No cookies, and nothing about a visitor is kept.

### For developers

- **Astro, in source mode:** on an Astro site Kiln saves the Markdown and MDX content
  files the pages are built from: text with its formatting, titles, dates, pictures,
  links and whole entries. See [source mode](docs/source-mode.md).
- **An API** that reads a page's editable parts as JSON and writes changes back as a
  checked commit with a name on it, with tokens limited by page, part and expiry.
- **An MCP server**, [`kiln-mcp`](mcp/README.md), so an AI assistant can edit the site
  through that API and nothing else. What it sends waits for your approval unless you
  choose otherwise.
- **Rescue from a website builder:** `rescue` copies a live Squarespace, Wix or
  WordPress site into plain HTML files, with a report of what did not come across.
- **React apps from Lovable, Bolt or v0**, edited in their own files: Kiln moves the words,
  pictures and links written in the code into files of their own, once, and the app stays an app. See
  [editing a React app](docs/react-apps.md). Or `rescue --render` copies the app into plain
  HTML pages.

The full list, tool by tool, is in [what editors can do](docs/what-editors-can-do.md) and
on [kilncms.com/docs](https://kilncms.com/docs).

## Quick start

Kiln Cloud needs your site in a GitHub repository, connected to a host that redeploys
on every commit (Cloudflare Pages is free and allows business sites). Running it yourself
needs the same, plus Node 20 or newer and git. Kiln Cloud + hosting needs neither.

The setup tool runs straight from this repository with `npx github:kilncms/kiln#release`,
which always gives the newest release. It is also on npm as `@kilncms/create`, which can be
many releases behind. Not `npx create-kiln`: that name on npm belongs to an unrelated
project. Kiln Cloud needs no command at all: the dashboard adds Kiln to your repository
for you.

### Kiln Cloud: we run the sign-in service

A few minutes if your host already publishes the site from GitHub, and 7 days free with
no card. The full version is [the four steps on kilncms.com](https://kilncms.com/get-started?utm_source=github&utm_medium=readme).

1. Sign in at [app.kilncms.com](https://app.kilncms.com/?utm_source=github&utm_medium=readme) with GitHub and install the
   [Kiln GitHub App](https://github.com/apps/kiln-cms) on your site's repository only
   (**Only select repositories**).
2. Pick that repository, type the site's live address and press **Add this site**. The
   7 free days start then.
3. Press **Add Kiln to my site**. The dashboard first shows the one change it will make
   in your repository (two lines on each page and the few files the editor needs), and
   writes nothing until you say yes.
4. When your host has published that commit, press **Edit site**, sign in, click
   something and publish.

Prefer a terminal? In your site's folder, `npx github:kilncms/kiln#release` does the same
as step 3 (press Enter to choose Kiln Cloud), and the other three steps stay as they are.

### Run it yourself: free, on your own accounts

About 30 to 45 minutes the first time, for someone at home in a terminal. You need a
Cloudflare account (the free plan is enough for a few editors).

1. In your site's folder, run the setup tool and choose to run it yourself:
   ```bash
   npx github:kilncms/kiln#release
   ```
   It deploys the sign-in service to your Cloudflare account and creates its storage.
   Then it asks where your site is published (Cloudflare Pages, or another host such as
   Netlify, Vercel or GitHub Pages) and puts the editor on your pages.
2. If the setup tool has not taken you there, open `https://<your-worker>.workers.dev/setup`
   and press the button. It registers your
   own GitHub App, and the service keeps its credentials: you never copy a secret. Then
   install the app on your site's repository.
3. To invite editors or members, add [Google sign-in](docs/google-sign-in.md) (two
   secrets, about five minutes) or
   [sign-in links by email](docs/self-hosting.md#sign-in-links-by-email).
4. Check the setup, then open `yoursite.com/kiln` and sign in:
   ```bash
   npx github:kilncms/kiln#release doctor
   ```

<details>
<summary>Deploying the sign-in service by hand instead</summary>

```bash
git clone https://github.com/kilncms/kiln && cd kiln
npm install
cd worker
cp wrangler.example.toml wrangler.self.toml
npx wrangler kv namespace create KILN
```

The last command prints an id. Answer no when it offers to add it for you. `wrangler.self.toml` is
your own configuration, and git ignores it. Set three things in it: `name`, the KV id, and
`ALLOWED_ORIGINS` (your site's address). Then:

```bash
npx wrangler deploy --config wrangler.self.toml
```

`worker/wrangler.example.toml` is a complete configuration for your own account, with
the three values to change marked. (`worker/wrangler.toml` is the maintainers' file; its
top level holds placeholders and cannot be deployed.) Then register the GitHub App and
put the editor on your site: three files from `dist/`, which are already built, a small
config file, two lines on every page, and a sign-in page. The whole walkthrough is in
[self-hosting.md](docs/self-hosting.md).

</details>

### Kiln Cloud + hosting: we host the site too

For a site that needs a home as well. Start the free trial on
[kilncms.com/pricing](https://kilncms.com/pricing?utm_source=github&utm_medium=readme) and sign in with Google, with a link
sent to your email, or with GitHub. You need no GitHub account: Kiln keeps your site's
files, and once the site has been paid for it moves them into a GitHub account of your
own when you ask. To copy a site you have on Wix, Squarespace, WordPress or an AI tool,
answer **On a web host, site builder or AI tool** when Kiln asks where your site is now, and
point your domain's name servers at Kiln when you are ready. (On Kiln Cloud, the $4.99 plan,
you choose a host of your own that publishes from GitHub instead, and when you subscribe the
copy moves into your GitHub account.) If the finished site is a folder on
your computer, or a .zip of one, answer **In files on my computer** and drop it in (up to
400 files and 30 MB in all).

### Start a new site from a template

```bash
npx github:kilncms/kiln#release new my-site
cd my-site
npx github:kilncms/kiln#release
```

`new` copies a template (the demo site, unless `--from owner/repo` names another), gives
it a fresh git history and a README that says what to change first. The second command
sets Kiln up for it.

### Move an existing site in

From Squarespace, Wix or WordPress, copy the live pages into plain files you own:

```bash
npx github:kilncms/kiln#release rescue https://your-site.com
```

An AI-built React app (Lovable, v0, Bolt) can [stay an app](docs/react-apps.md) and be edited in
its own repository. To leave the app behind, copy it into plain HTML once:

```bash
npm install playwright-core
npx github:kilncms/kiln#release rescue https://your-site.lovable.app --render --menu-shim
```

Both write a folder ready to push, with a `RESCUE-REPORT.md`.
Forms, shops, sign-ins and anything else that needed the old server or the app's own
scripts stop working, and the report lists each one. On Kiln Cloud an old contact form can
be made to work again, or a new [form](docs/for-site-owners.md#forms) added. Details in
[the command-line tool guide](docs/cli.md#copying-a-site-out-of-a-website-builder).

## Marking a page as editable

Kiln reads plain HTML attributes. Nothing else in the page has to change.

```html
<!-- Formatted text: bold, italic, links and lists when edited -->
<h1 data-cms="hero_headline">Welcome</h1>

<!-- Plain text only: emails, phone numbers, prices -->
<span data-cms="contact_email" data-cms-plain>hi@example.com</span>

<!-- A picture that can be replaced -->
<img data-cms="hero_img" data-cms-attr="src" src="/assets/img/hero.jpg" alt="...">

<!-- A link whose words and address can both change -->
<a data-cms="cta" href="/contact.html">Get in touch</a>

<!-- Blocks that can be duplicated, reordered and removed -->
<div class="card-grid" data-cms-repeat="services">
  <div class="card">
    <h3 data-cms="card_title">Service A</h3>
    <p data-cms="card_desc">Description…</p>
  </div>
</div>
```

Then two script tags at the end of `<body>` on every page, and a small config file that
the setup tool writes for you:

```html
<script src="/assets/kiln-config.js"></script>
<script src="/assets/kiln.js" defer></script>
```

```js
// /assets/kiln-config.js
window.KILN = {
  repo:   'you/your-site-repo',
  branch: 'main',
  worker: 'https://kiln-auth.you.workers.dev',
  styles: [],
};
```

There are three ways to add the attributes: `npx github:kilncms/kiln#release tag` makes a
careful first pass you can review with `git diff`; **Make text/images editable** in the
editor lets you click the parts after you sign in, or make that same first pass over the
page that is open with **Make this whole page editable**; or paste
[KILN_PROMPT.md](KILN_PROMPT.md) into the AI that built the site. That file is also the
full reference: menus, shared headers and footers, galleries, events, blog templates, new
pages and the members area.

## The command-line tool

Run it in your site's folder as `npx github:kilncms/kiln#release [command]`. `--help`
lists every command and option; given with a command too, nothing is run and nothing is changed.

| Command | What it does |
|---|---|
| (none) | Sets Kiln up for the site in this folder: asks a few questions, copies the editor in, adds it to your pages, offers to commit |
| `doctor` | Checks a set-up site and says what is wrong |
| `update` | Copies the current editor into the site, and the members gate if the site has one |
| `update --worker` | Self-hosted only: brings your sign-in service up to date and offers to deploy it |
| `tag` | Marks headings, text and images editable, as a first pass (`--dry` shows what would change) |
| `add-site` | Adds this site to Kiln Cloud |
| `new [dir]` | Starts a new site from a template |
| `rescue <url>` | Copies a site out of a website builder into plain HTML (`--render` for a site drawn by JavaScript, `--try` to try editing it on this computer) |

More on each command, the limits of `rescue`, and what copying an app costs:
[docs/cli.md](docs/cli.md).

## Anonymous usage counts

Kiln sends us an anonymous count when you install or update it, and a self-hosted sign-in service sends one once a week, so we know how many people use it. The count holds a random id, the version, the command, html or Astro, and your Node version and system type; a self-hosted service sends rough ranges of its sites and editors instead. Nothing about you, your site or your files is in it, and no IP address is stored. Lines are kept for 400 days.

Turn it off with `npx @kilncms/create telemetry off`, `KILN_TELEMETRY=0` or `DO_NOT_TRACK=1`; it is off by itself in CI. For a self-hosted service, set `USAGE_PINGS = "off"` in its `wrangler.toml`. Every field, with an example: [docs/telemetry.md](docs/telemetry.md).

## Plans

The editor is the same on all three. Your site's files are yours on all three: in a
GitHub account you own, or, on Kiln Cloud + hosting with no GitHub account, kept by Kiln
and moved into a GitHub account of your own when you ask. You can move between the plans
later.

| | Run it yourself | Kiln Cloud | Kiln Cloud + hosting |
|---|---|---|---|
| **Price** | $0, open source | $4.99 a month or $49.99 a year, per site | $14.99 a month or $149.99 a year, per site |
| **Who runs what** | You run the sign-in service on your own Cloudflare account, with your own GitHub App | We run the sign-in service, the GitHub App and Google sign-in for your editors | Everything in Kiln Cloud, and your site is served from Kiln's Cloudflare account on your own domain |
| **Your part** | About 30 to 45 minutes the first time, for developers at home in a terminal | Install the GitHub App and add the site in the dashboard, a few minutes | Add the site in the dashboard and point your domain's name servers at Kiln; no GitHub account needed |
| **Included** | Every editing feature, including the AI writing helper with your own Anthropic key (no [forms](docs/for-site-owners.md#forms), visitor numbers or emails about waiting suggestions) | Blog posts and new pages, editors, members, drafts, History, scheduling, comments and suggestions, and [forms](docs/for-site-owners.md#forms) that email you each entry (not the AI writing helper) | Everything in Kiln Cloud, email forwarding on your domain if it has no email yet, and your support requests answered first |
| **Trial** | | 7 days free, no card | 7 days free, no card |

Plans are per site, not per person: add as many editors and members as the site needs.
Billing is handled by Stripe; prices and
billing questions are on [kilncms.com/pricing](https://kilncms.com/pricing).

**When a plan ends**, the editor stops working on the site, and so do its API tokens,
any changes scheduled to publish later, and signing in to a members area. The site, its
files and everything already published stay as they are, in your repository. On Kiln
Cloud + hosting, Kiln keeps serving the site for 30 days after the paid time ends (3 days
after free days that were never paid for), then takes it down; its files are kept, and
subscribing puts it back up.

**You can leave at any time.** Your content is plain HTML in your own repository already.
Delete Kiln's two script tags and the site keeps working, with every edit still in it.
Galleries, filters and calendars become plain lists, and a members area needs replacing.
[Leaving](docs/for-site-owners.md#leaving) and [deleting what Kiln keeps](docs/deleting-data.md)
have the details.

## Security model

- **The owner** signs in with GitHub through a GitHub App installed only on the
  repositories they choose. The GitHub token stays in the sign-in service's storage and
  is never handed to the browser, which holds a session id. Every call the owner's editor
  makes goes through the service, bound to that one repository and site.
- **Invited editors** sign in with Google or a link sent to their email address, and never
  hold GitHub credentials. Every change
  they make goes through the sign-in service, which commits only to that one repository
  and only what that person was given:
  - **pages:** only the pages they were given, never `CNAME`, `_redirects`, `.github/` or
    `functions/`, and nothing is deleted;
  - **parts of a page:** an editor limited to some parts has every save compared with the
    page as it is, and a change outside those parts is refused with the part's name. Such
    an editor cannot add pages or change page settings, the menu or the theme;
  - **tools:** drafts, scheduling, new posts and the rest only when granted, and
    suggest-only and comment-only seats cannot publish;
  - **no scripts:** an editor's HTML may add no script, event handler or framing the page
    did not already have, and uploads are limited to pictures, PDFs, Office documents,
    fonts, audio and video, each under 15 MB and checked by its first bytes. SVG and XML
    files are refused.
- **API tokens** are made by the owner, limited by page, part and expiry, and pass the
  same checks as an invited editor. A new one can only suggest: its edits wait for the
  owner, unless the owner makes one that publishes by itself.
- **Members pages** are checked at the edge with a signed, HttpOnly, Secure cookie and sent
  `private, no-store`.
- Formatted text is cleaned with DOMPurify before it is saved; plain-text fields are saved
  as plain text.

Kiln Cloud holds the access key GitHub gives its app for your repository, as any hosted
editor must. Run it yourself and only you hold it.

To report a security problem, please do not open a public issue: use **Report a
vulnerability** on this repository's [Security tab](https://github.com/kilncms/kiln/security),
or write to hello@kilncms.com. [SECURITY.md](SECURITY.md) lists what matters most.

## Documentation

| Guide | For |
|---|---|
| [For site owners](docs/for-site-owners.md) | Running a Kiln site: marking parts, inviting people, publishing, members, updates and leaving |
| [For editors](docs/for-editors.md) | Send this to someone you invited to edit |
| [For members](docs/for-members.md) | Send this to someone you gave members access |
| [What editors can do](docs/what-editors-can-do.md) | Every editing tool, blog posts, and the API |
| [Self-hosting](docs/self-hosting.md) | Running the sign-in service on your own accounts, and one service for many sites |
| [Google sign-in](docs/google-sign-in.md) | The one-time Google setup a self-hosted service needs for editors and members |
| [Members area](docs/members-area.md) | Pages and files only signed-in members can open |
| [Source mode](docs/source-mode.md) | Editing an Astro site's content files, and what is not done yet |
| [Editing a React app](docs/react-apps.md) | Lovable, Bolt, v0 and others: what Kiln changes, what can be edited, when it is live |
| [The command-line tool](docs/cli.md) | Every command, `rescue`, and copying an AI-built app |
| [KILN_PROMPT.md](KILN_PROMPT.md) | The full attribute reference, written so an AI can make a site Kiln-ready |
| [kiln-mcp](mcp/README.md) | Letting an AI assistant edit the site safely |
| [@kilncms/astro](integrations/astro/) | The Astro helper for source mode |
| [Deleting what Kiln keeps](docs/deleting-data.md) | Where data lives and how each part is removed |
| [Settings](ENVIRONMENTS.md) | Every setting of the sign-in service |
| [kilncms.com/docs](https://kilncms.com/docs) | Every tool, with pictures |
| [kilncms.com/how-it-works](https://kilncms.com/how-it-works) | Which sites work, and who runs what |
| [kilncms.com/api](https://kilncms.com/api) | The API, for scripts and AI assistants |

## Limitations

- **Static sites only.** Your host must redeploy when the repository changes, and a
  publish takes about a minute to go live (that is the host's deploy, not Kiln).
- **Astro is the only site generator Kiln edits.** On Eleventy, Hugo and Jekyll it can't edit
  the content files, and refuses to edit their built pages, which the next build would
  erase. The finished site can be copied by its address into plain HTML, which Kiln edits in full.
- **In a React app, Kiln edits words, pictures and links.** New list items, new pages, page titles
  and words from a database stay in the code. A Vue or Svelte app can only be copied into plain HTML.
- **One configuration edits one repository.** A monorepo works through the `root` setting.
- **Editors and members sign in with Google, or with a link sent to their email address.**
  The email link needs a service that can send email: Kiln Cloud can. A worker you run
  yourself sends none until [Cloudflare's email sending is set up for it](docs/self-hosting.md#sign-in-links-by-email),
  and until then its sign-in page says email sign-in is not set up.
- **Uploads are not tidied.** Pictures already in the repository can be picked again, but
  nothing lists unused uploads or removes them.
- **The first-pass tagger marks a table's cells, not its rows.** The words can be changed; to let people add and remove rows, mark the `<tbody>` by hand. A table of more than 300 cells is left alone.
- **The members area needs Cloudflare Pages or Kiln's own hosting.** On Cloudflare Pages its gate is a Pages Function that you add to the site. On Kiln's hosting there is nothing to set up beyond the sign-in page: put pages under `members/` and Kiln guards them.
- **The AI writing helper is self-hosted only**, with your own Anthropic key.

## Development

```bash
git clone https://github.com/kilncms/kiln && cd kiln
npm install
npm test          # every suite: engine, worker, CLI, source mode, release (node --test)
npm run build     # dist/kiln.js, dist/kiln-editor.js, dist/kiln-features.js
node scripts/check-links.mjs                       # every link in the Markdown points somewhere
node scripts/ui-check.mjs http://localhost:8774/   # browser check of the editor on a local site (needs Playwright, see the file)
npm run dev       # the sign-in service locally, on port 8787
```

<details>
<summary>Repository layout</summary>

```
src/engine.js        the splice engine (parse5 offsets, batch edits, attribute edits)
src/file-policy.js   which file types an invited editor may write (shared by worker and editor)
src/github.js        transports (direct and through the worker), conflict retries, atomic commits
src/autotag.js       the first-pass tagger behind `kiln tag`
src/plain-words.js   what a price, an hour or a phone number looks like, for that tagger
src/kiln.js          the script every visitor loads
src/features.js      galleries, tag filters and the event calendar for visitors
src/editor/          the editor
cli/                 the setup tool: wizard, doctor, update, tag, new, rescue
worker/              the kiln-auth Cloudflare Worker (sign-in and the commit pipeline)
templates/           members-area files and headers the setup tool copies into a site
integrations/astro/  the Astro helper for source mode
mcp/                 kiln-mcp
test/                every suite
scripts/             build, release, propagate, backup and restore, end-to-end, link check
```

</details>

How to run the sign-in service on your own computer, and every setting it reads, is in
[ENVIRONMENTS.md](ENVIRONMENTS.md). How to contribute is in
[CONTRIBUTING.md](CONTRIBUTING.md), and how we treat each other in the
[code of conduct](CODE_OF_CONDUCT.md).

## License

Kiln is open source under the [GNU AGPL-3.0](LICENSE): free to use, run yourself, change
and build on, including for commercial and client work.

- **Your website stays yours.** The license covers Kiln's own code. Putting Kiln on a
  website does not put that website's pages, words, pictures or design under it.
- **If you change Kiln's code** and let other people use your changed service, you must
  offer them your changed source.

Kiln is built and run by Wilder Idea LLC. Questions: hello@kilncms.com.
