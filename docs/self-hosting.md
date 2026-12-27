# Self-hosting Kiln

The complete deploy guide for running your own Kiln backend, whether that's one site
or an agency's worth of client sites. Self-hosting is free and unrestricted; the paid
tiers exist for people who'd rather not do this page.

If you're deciding between routes, or looking for day-to-day admin (people, drafts,
history), that's [for-site-owners.md](for-site-owners.md). This page is the plumbing.

## The two pieces

1. **The `kiln-auth` worker** — a Cloudflare Worker you deploy once, on the free
   tier. It handles GitHub and Google sign-in, holds all tokens server-side in
   Workers KV, and proxies editor commits behind a path allowlist. This is the only
   thing you operate.
2. **Your site** — a static site in a GitHub repo, served by any host that redeploys
   on push. The Kiln script tags and editor bundles live inside the site itself.
   [What each host needs](#what-each-host-needs) is below.

There is no third piece. No database to run, no server to patch.

## The fast path: the wizard

```bash
cd your-site-repo
npx github:kilncms/kiln#release
```

The wizard walks the whole setup: it deploys the worker to your Cloudflare account,
creates the KV namespace, runs the GitHub App registration, and asks where your site
is published. For Cloudflare Pages it takes you through connecting the repo and reads
the site's address from the list of projects in your own account. For Netlify, Vercel,
GitHub Pages or another host it asks for the address and goes on. Then it sets
`ALLOWED_ORIGINS` to that address, copies `kiln.js` + `kiln-editor.js` + `kiln-features.js` and the
`kiln.html` entry page into your site, writes `assets/kiln-config.js`, offers to add
the two script tags to every page that lacks them, and offers a first-pass auto-tag
of your HTML. It writes a config the manual steps below would
have produced by hand — so if the wizard worked, you can skip straight to
[Google sign-in](#google-sign-in) and [verifying](#verify-with-kiln-doctor).

The wizard puts the worker's code and its `wrangler.toml` in `kiln-worker/`, inside
your site's folder. A `.gitignore` in there keeps the whole folder out of your site's
repository, so your host never publishes it. Keep a copy of
`kiln-worker/wrangler.toml`: [upgrading](#upgrading) from another computer needs it.

## The manual worker deploy

```bash
git clone https://github.com/kilncms/kiln && cd kiln   # or your fork
npm install
cd worker
cp wrangler.example.toml wrangler.self.toml
npx wrangler kv namespace create KILN
```

The last command prints an id. Answer no when it offers to add it for you.

`wrangler.self.toml` is your own configuration, and git ignores it.
**Your own copy of the example is not optional**: `worker/wrangler.toml` is the
maintainers' file, and its top level holds placeholders that cannot be deployed.

In `wrangler.self.toml`, three values are marked `CHANGE`:

1. **`name`**, for example `kiln-auth`. Your worker lives at
   `<name>.YOUR-SUBDOMAIN.workers.dev` (or a custom domain you own, if you add
   your own route later).
2. **The KV namespace `id`** under `[[kv_namespaces]]`: the id from the create
   command above.
3. **`ALLOWED_ORIGINS`**: your site's address(es), comma-separated, e.g.
   `"https://example.com"`. Sign-in requests from any other address are refused.

The example has no database block (that is Kiln Cloud's billing state, which
self-hosting never touches) and no route. If you never schedule posts you can
delete its `[triggers]` cron.

Every wrangler command below takes `--config wrangler.self.toml`.

Then:

```bash
npx wrangler deploy --config wrangler.self.toml
```

## Register the GitHub App

Open `https://YOUR-WORKER-URL/setup` in a browser and press the button. This uses
GitHub's app-manifest flow: it registers a GitHub App under your account and the
worker captures the credentials directly — you never copy a secret anywhere.

Then install the app on your site's repo. Choose **Only select repositories** and
pick the repo, not "All repositories". The app only ever needs the repos Kiln edits,
and adding more later is one click on the same install page.

The app starts out private, which is right for repositories in your own account.
The people you invite never need the app. To install it on a client's or an
organization's repository, make it public first: GitHub → Settings → Developer
settings → GitHub Apps → your app → Advanced → **Make public**.

## Put the editor on your site

The wizard does this part too. By hand, in your site's repository:

1. Copy `dist/kiln.js`, `dist/kiln-editor.js` and `dist/kiln-features.js` from your
   clone of Kiln into your site's `assets/` folder. They are already built.
2. Make `assets/kiln-config.js`:

   ```js
   window.KILN = {
     repo:   'you/your-site-repo',
     branch: 'main',
     worker: 'https://YOUR-WORKER-URL',
     styles: [],
   };
   ```

3. Add these two lines before `</body>` on every page. The editor starts only on
   pages that have them:

   ```html
   <script src="/assets/kiln-config.js"></script>
   <script src="/assets/kiln.js" defer></script>
   ```

4. Make `kiln.html` at the top of the site. It is the sign-in page, and it is what
   `yoursite.com/kiln` shows:

   ```html
   <!doctype html>
   <html lang="en"><head>
   <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
   <meta name="robots" content="noindex"><title>Sign in · Kiln</title>
   </head><body>
   <script src="/assets/kiln-config.js"></script>
   <script src="/assets/kiln.js" defer></script>
   </body></html>
   ```

5. Mark what can be edited. `npx github:kilncms/kiln#release tag` makes a first pass you
   can check with `git diff`. The attributes are described in
   [KILN_PROMPT.md](../KILN_PROMPT.md).
6. Commit and push. When your host has published the commit, open `yoursite.com/kiln`
   and sign in with GitHub.

On an Astro site the files of steps 1, 2 and 4 go under `public/`, and the two lines go
into the layout as `<script is:inline src="…">`. The rest of that setup is in
[source-mode.md](source-mode.md). For a React app, run the wizard:
[react-apps.md](react-apps.md) says what it changes.

## What each host needs

Any host works that publishes your GitHub repository by itself on every push.
Kiln's files are read from the top of an address (`/assets/kiln.js`, `/kiln`), so the
site needs an address of its own and cannot sit in a folder of another site.

| Host | Settings | Good to know |
|---|---|---|
| Cloudflare Pages | Connect to Git. For plain HTML: no build command, output directory `/` | the members area works here |
| Netlify | Import the repository. For plain HTML: no build command, publish directory `.` | |
| Vercel | Import the repository. For plain HTML: framework preset **Other**, no build command | the free plan is for personal sites that are not a business. Put `{ "cleanUrls": true }` in `vercel.json`. Without it the sign-in page is at `/kiln.html`, and `/kiln` is not found |
| GitHub Pages | Settings → Pages → Deploy from a branch | GitHub does not allow it for running an online business. Give the site a domain of its own, or name the repository `<you>.github.io`. A site at `<you>.github.io/repo/` is in a folder, and the editor does not start there |

The members area needs a gate in front of its pages, which runs on Cloudflare Pages or
Kiln's own hosting. The `_headers` file Kiln adds and the forwarding of old addresses
(`_redirects`) are read by Cloudflare Pages and Netlify.

## Google sign-in

Needed if you'll invite editors or members who sign in with Google. They can also
sign in with [a link sent to their email](#sign-in-links-by-email). Skip both if you're
the only person who'll ever touch the site.

Follow [Google sign-in setup](google-sign-in.md). Short
version: create a Google OAuth 2.0 Client ID (Web application), add the redirect URI
`https://YOUR-WORKER-URL/google/callback`, then:

```bash
cd worker
npx wrangler secret put GOOGLE_CLIENT_ID --config wrangler.self.toml
npx wrangler secret put GOOGLE_CLIENT_SECRET --config wrangler.self.toml
```

(If the setup wizard made your worker folder, it has its own `wrangler.toml`: leave `--config …` off.)

## Sign-in links by email

Optional, beside Google sign-in or in place of it. The worker sends the email through
Cloudflare Email Service, from a domain in the same Cloudflare account.

1. In the Cloudflare dashboard, open **Email Service → Email Sending → Onboard Domain**
   and add your domain.
2. Writing to people outside your own Cloudflare account needs the
   [Workers Paid plan](https://developers.cloudflare.com/email-service/platform/pricing/).
   On the free plan the email reaches only addresses you have verified in that account.
3. In `wrangler.self.toml`, add the address the email comes from under `[vars]`, and take
   the `#` off the `[[send_email]]` block:

   ```toml
   CUSTOMER_MAIL_FROM = "hello@your-domain.com"

   [[send_email]]
   name = "NOTIFY"
   ```

4. Deploy again. `https://YOUR-WORKER-URL/healthz` then says `"emailSignIn": true`, and
   the sign-in page offers **Get a sign-in link by email**.

Only an address on the site's **People & access** list is sent a link. One address can
ask for 3 links in 15 minutes.

## Members area (optional)

Gates everything under `/members/` — pages and files — at the edge, on Cloudflare
Pages. (A site on Kiln's own hosting needs none of the steps below: Kiln guards its
pages under `members/` by itself.) Copy the entire `templates/functions/` directory (4 files) into your site's
`functions/`, and `templates/_routes.json` and `templates/members-login.html` to the
site root, then set the two Pages secrets ([members-area.md](members-area.md) has the
details):

```bash
openssl rand -hex 32 | npx wrangler pages secret put KILN_MEMBER_SECRET --project-name <project>
printf 'https://YOUR-WORKER-URL' | npx wrangler pages secret put KILN_WORKER --project-name <project>
```

`KILN_MEMBER_SECRET` signs the member cookie; `KILN_WORKER` lets the redeem function
talk to your worker's Google sign-in. That's the whole configuration.

## Verify with kiln doctor

```bash
cd your-site-repo
npx github:kilncms/kiln#release doctor
```

It reads `assets/kiln-config.js` and checks the chain end to end: worker reachable,
GitHub App registered and installed on the repo, site live, `kiln.js`
loading, the host actually deploying from the repo (a surprisingly common silent
failure), CORS allowing your origin, and the members gate. Run it after setup and
any time something feels off.

## Upgrading

Two things run your site's editing, and each has its own command. Do the worker
first: a current worker still serves an older editor.

```bash
cd your-site-repo
npx github:kilncms/kiln#release update --worker   # the worker
npx github:kilncms/kiln#release update            # the editor on your pages
```

`update --worker` is for a worker the setup wizard made, which lives in
`kiln-worker/` with a copy of the worker's code. It lists the files that differ
from the current worker, asks, replaces them, and then asks whether to run
`npx wrangler deploy` there. After a deploy it reads the version back from the
worker's `/healthz`. It never touches `kiln-worker/wrangler.toml`, your secrets,
or anything the worker has stored (sign-ins, people lists, app credentials). If
you changed the worker's code yourself, that change is replaced, and Git does not keep
that folder, so copy your version first. A worker kept in another folder:
`update --worker=<folder>`.

A worker set up from the example file before December 27, 2026 may have
`[[unsafe.bindings]]` with `limit = 20` in its configuration. That stops an editor after
20 requests in a minute. Replace the block with the two `[[ratelimits]]` blocks in
`worker/wrangler.example.toml`, and deploy.

`update` re-copies the latest three bundles into your site (wherever your current
`kiln.js` lives) and offers to commit and push. Your host redeploys and everyone
gets the new editor.

A worker deployed from a clone of the Kiln repo, without the wizard, is upgraded
in that clone: pull, then `npx wrangler deploy --config wrangler.self.toml` from
`worker/` again. KV data survives redeploys untouched.

### Owners' GitHub sign-ins move to the worker

From this version the worker keeps a site owner's GitHub sign-in itself, and
the owner's browser holds only a session that works through the worker, from
that site, on that site's repository. Update the worker first, then the editor
files (the two commands above). Nobody has to sign in again: the first time an
owner who is signed in the old way opens their site with the new editor files,
the editor hands the old sign-in to the worker, gets a session back, and
forgets the GitHub key. The editor reads `"ownerSessions": true` from the
worker's `/healthz` to know the worker can do this.
A site whose editor files are older keeps signing in the old way until they
are updated, so the two can be updated a day apart. There is nothing to
configure.

### Publishing several pages together

From version 0.11.0 an editor can publish the edits waiting on several pages as one
commit, so the host rebuilds once (see
[the owner's guide](for-site-owners.md#publishing-several-pages-together)). On a
site of plain pages this needs the editor files only: run `update` (the second
command above). The worker can stay as it is. On a site a generator builds, the
editor still saves each content file by itself in this release; update the worker
too, so it already says `sourceSets: true` (below) when the next editor release
uses it.

### A site a generator builds (source mode)

Source mode edits the content files an Astro site is built from. Each part of
it needs the worker to say it can, in its `/healthz`, and the editor offers only
what the worker it talks to says; an older worker keeps those parts read-only,
each with a sentence:

| `/healthz` says | What the editor offers |
|---|---|
| `modes` includes `source` | plain words, dates, times, numbers, yes/no in front matter |
| `sourceMarkdown: true` | an entry's formatted text, with the toolbar |
| `sourceMedia: true` | replacing pictures, link addresses |
| `sourceEntries: true` | adding, copying and removing entries, drafts, order, schedules, History and Page settings |
| `sourceSets: true` | nothing yet: the worker can save several content files as one commit, and the next editor release uses it to publish several pages together |

So after an upgrade, deploy the worker as well as the editor, and check
`/healthz`. On the site, `src/lib/kiln-astro.mjs` is the helper file the
wizard copied in. When it is an older copy, `update` says so and asks before
replacing it with the newer one (`kilnEntry`, the `alt` and `href` options,
`kiln()` publishing the schema); a file there that is not Kiln's is left alone.
Eleventy, Hugo and Jekyll sites have no source mode: Kiln edits only the HTML files
committed in their repositories, or a plain HTML copy of the finished site
(`rescue`, in [cli.md](cli.md)).

### When someone asks for their data to be deleted

[Deleting what Kiln keeps](deleting-data.md) lists what your worker stores about
people and sites, what deletes each part, and the steps for a person who was
invited and for a whole account.

## One worker, many sites

A single worker can serve every site and client you have. This is the agency setup,
and it's mostly just configuration:

- **`ALLOWED_ORIGINS`** lists each site's origin, comma-separated:

  ```toml
  ALLOWED_ORIGINS = "https://client-a.com,https://client-b.com,https://your-own-site.com"
  ```

  Adding a site later means adding its origin here and deploying again. The wizard
  does that for you: run it in the next site's folder, and when it finds the worker in
  your Cloudflare account, choose to use it and give the folder of its `wrangler.toml`.

- **Each site's `kiln-config.js`** names its own repo and points `worker:` at the
  same worker URL.

- **The GitHub App install** covers whichever repos you select. For your own repos,
  add each one to the existing install. A client's repo under their GitHub account
  installs the same app on their account, for which the app has to be
  [public](#register-the-github-app).

- **People are kept per repo.** The editor and member allowlists are stored keyed by
  repository, so client A's editors have no path to client B's site. Owner actions
  on a People list are verified against push access to that specific repo.

- **Sessions and grants are scoped per repo too** — an editor session is bound to
  one repo and to the paths granted in it.

The example file and the wizard's file limit requests: 100 a minute for one network
address, and 120 a minute for each person at work. The numbers are in the
`[[ratelimits]]` blocks, and a worker without those blocks limits nothing. Visitors never touch the worker at all, so the free Workers plan covers
the requests of many sites. The limit to know about is storage writes: the free
plan allows 1,000 KV writes a day, and when they are used up nobody can sign in
until midnight UTC. A sign-in is a few writes, a comment or a People change is
one, and an open editor writes its "who is here" entry once every five minutes
(about 100 a day for one person editing all day). A handful of editors fits; a
busy team, or several sites on one worker, should be on the Workers Paid plan,
which has no daily write limit.

`https://<your worker>/healthz?deep=1` answers 200 when the worker can reach
its storage and GitHub accepts its App key, and 503 naming the part that failed
(`kv`, `d1`, `app`) otherwise. Point any uptime monitor at it.

## Every setting

[ENVIRONMENTS.md](../ENVIRONMENTS.md) lists every name the worker reads and what it does.
The short table at its top is all a self-hosted worker may need.
