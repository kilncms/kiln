# Kiln environments — dev, test, prod

Kiln has one stateful backend (the `kiln-auth` Cloudflare Worker) and several static
sites (marketing, demo, cloud dashboard) that deploy from Git. This doc defines three
environments so you can change things safely and only touch real customers/money when
you mean to.

TL;DR of what to say:
- **"run it in dev"** → everything local on your Mac, nothing deployed. `npm run dev`.
- **"put it to test"** → deploy to the isolated staging worker + a preview site. `npm run deploy:test`.
- **"put it to prod"** → the live product real customers use. `npm run deploy:prod`.

---

## The three environments

| | **dev (local)** | **test (staging)** | **prod (live)** |
|---|---|---|---|
| Worker | `wrangler dev` on `localhost:8787` (KV and D1 are files under `worker/.wrangler/state`) | `kiln-auth-staging.erikkwilder.workers.dev` | `auth.kilncms.com` |
| KV / D1 | local, disposable | **own** KV `KILN_STAGING` + D1 `kiln-cloud-staging` | prod KV `KILN` + D1 `kiln-cloud` |
| Sites | `python3 -m http.server` locally | CF Pages **preview** branch (e.g. `staging.kilncms.com`) | `kilncms.com`, `app.kilncms.com` (git-connected); `demo.kilncms.com` (uploaded by hand) |
| GitHub App | prod app, or a test app | its own staging app (one-click `/setup`) | prod `kiln-cms` app |
| Stripe (billing) | off | Stripe's sandbox: the six `STRIPE_*` secrets hold sandbox values | **live** |
| Real customers / money | never | never | yes |
| How you get there | `npm run dev` | `npm run deploy:test` | `npm run deploy:prod` (from `main` only) |

The point of **test** is that it's *real deployed infrastructure* (real URLs, real Worker,
real database) but **completely isolated** from production — its own KV namespace and its
own D1 database, so nothing you do there can touch a paying customer or move real money.
It's where you click through a change like a real user before promoting it.

---

## dev — local, nothing deployed

Everything runs on your Mac. Use this for 95% of work: fast, free, zero risk.

```bash
# 1. Build the editor bundles
npm run build

# 2. Run the worker locally (no cloud resources touched)
#    Its KV and D1 are files under worker/.wrangler/state and survive restarts.
#    The local database starts with no tables: create them once, or every
#    /cloud/* route and the scheduled job fail.
(cd worker && npx wrangler d1 migrations apply kiln-cloud-local --local)
npm run dev            # → http://localhost:8787

# 3. Serve a site locally, pointed at the local worker
cd ~/repos/kiln-demo && python3 -m http.server 8788
#   (in that site's assets/kiln-config.js, set worker: 'http://localhost:8787')
```

The demo's **sandbox mode** needs no worker at all — every visitor edits a private,
local-only copy in their own browser. That's the fastest way to test editor UX.

---

## test — deployed but isolated (staging)

A full copy of the backend on `kiln-auth-staging.erikkwilder.workers.dev`, with its **own**
KV namespace and D1 database (already created). Deploy to it with:

```bash
npm run deploy:test        # node scripts/release.mjs --staging
```

It refuses unless the working tree is clean and `dist/` is what the sources
build, so that what runs on staging is a commit. Then it applies any waiting
database migration to the staging database and deploys with the commit recorded:
`curl -s https://kiln-auth-staging.erikkwilder.workers.dev/healthz` shows it as
`build`. Any branch can go to staging.

Wired in `worker/wrangler.toml` under `[env.staging]`:
- `name = "kiln-auth-staging"` → free `*.workers.dev` hostname (never the branded domain)
- **`routes = []`**: staging has no route. The top level has none either, so
  there is nothing to inherit.
- its own `KILN_STAGING` KV (`5900a59c…`) and `kiln-cloud-staging` D1 (`153c3353…`)

### What staging can and cannot exercise

| | On staging |
|---|---|
| The worker's code, config, KV, D1 and cron | yes: the same code path as production, on its own data |
| Database migrations | yes: `deploy:test` applies them to the staging database first |
| Rate limits | yes: the same limiter binding as production |
| Editing through the worker as invited editors (publish, uploads, drafts, versions, every refused write) | yes, as one command, once the two one-time steps below are done: `scripts/e2e.mjs` |
| GitHub sign-in as the site owner | yes, once the staging App exists |
| Google sign-in (editors and members) | no: staging has no Google client. A member being signed out after removal has to be checked by hand, with a Google client added to staging, or on production |
| Kiln Cloud billing | yes, against Stripe's sandbox: the six `STRIPE_*` secrets on staging hold sandbox values, so a checkout, a cancel and a remove can be tried and no real money moves. Stripe's notices reach staging only while the sandbox has a webhook endpoint for the staging worker's address (`/cloud/webhook/stripe`) |
| The Kiln Cloud dashboard | no: `app.kilncms.com` talks to the production worker only |
| `staging.kilncms.com`, `staging-app.kilncms.com` | these names are in the staging config but have no DNS record. Use a `*.pages.dev` address and add it to `ALLOWED_ORIGINS` under `[env.staging.vars]` |

### One-time staging setup (the owner, about 15 minutes)

1. **Register the staging GitHub App.** The staging worker starts with an empty
   KV, so it needs its own App. Open
   `https://kiln-auth-staging.erikkwilder.workers.dev/setup` and click the one
   button: it registers a separate "Kiln CMS (staging)" App and stores its
   credentials in the staging KV.
2. **Make a throwaway test repository.** `npx github:kilncms/kiln#release new kiln-e2e`,
   push it to a private repository, install the staging App on it, and add an
   empty file named `.kiln-e2e` at its root. That file is what allows the
   end-to-end script to write to the repository and to reset it afterwards: a
   repository without it is never written to. The script also needs the
   site's starting page for new pages, `_templates/page.html`, to hold one
   script written into the page itself, as the starter site's does for its
   phone menu: it checks that an editor's new page may keep that script and
   may not carry one more. If the file is missing or has no such script, the
   run stops before it writes anything and says what to add.
3. Optional: connect that repository to a Pages project so an edit can be
   watched going live, and set `KILN_E2E_SITE` to its address.

### The end-to-end run

```bash
node scripts/e2e.mjs --smoke          # 12 checks that write nothing; needs no setup
KILN_E2E_REPO=<owner>/kiln-e2e GH_TOKEN=$(gh auth token) node scripts/e2e.mjs                # a plain-HTML site
KILN_E2E_REPO=<owner>/kiln-e2e-astro GH_TOKEN=$(gh auth token) node scripts/e2e-source.mjs   # a site Astro builds (source mode)
```

**The release runs both by itself** once it knows the two test repositories.
Set them in the shell the release is run from:

```bash
export KILN_E2E_REPO=<owner>/kiln-e2e
export KILN_E2E_SOURCE_REPO=<owner>/kiln-e2e-astro
export GH_TOKEN=$(gh auth token)
export KILN_E2E_RENAME=1     # optional: also rename the test repository and back (the token needs admin on it)
```

`npm run deploy:test` then runs them against staging as soon as the new worker
answers, and `npm run deploy:prod` runs them against staging once more before
anything of production is touched: a failure stops the release with production
as it was. Without the two names the step says, in its own line, that the
end-to-end tests did NOT run, and the release goes on: read the output.

`e2e-source.mjs` is the same idea for source mode: it publishes two fields of
one content file through `/source/commit`, checks on GitHub that this was one
commit by the editor touching only that file and that exactly the two edited
lines changed, has a second editor change a field the first is about to
publish (the first one's edit must be left out with what the file says now,
the other field of the same publish saved, and the edit written once it says
what the file holds), tries what must be refused (text in the page template, a file
outside the editor's folders, the site's configuration, a delete, script
markup, a value of the wrong type, a suggest-only editor), undoes the change
with `/source/revert`, and puts the repository back. Its test repository must
be a source-mode site: content files with `title` and `venue`, and a
`kiln-config.js` that says `mode: 'source', adapter: 'astro'`. The worker it
runs against must be one that checks what an edit read (`sourceWas` in its
`/healthz`): against an older worker the second editor's case fails, and says so.

Both scripts make their editor sessions by writing to the staging KV with
wrangler. If wrangler's browser sign-in is refused that write ("Authentication
error [code: 10000]"; it can read the namespace and still not be allowed to
write it), give wrangler a credential that may: `CLOUDFLARE_API_TOKEN` (a token
with "Workers KV Storage: Edit") and `CLOUDFLARE_ACCOUNT_ID`, or
`CLOUDFLARE_API_KEY`, `CLOUDFLARE_EMAIL` and `CLOUDFLARE_ACCOUNT_ID`, in the
environment of the command. Staging allows 100 requests a minute from one
address; the scripts wait and retry when told to slow down. (It was 20 until
2026-11-12. One person who has just published makes about 12 of the counted
requests a minute by themselves, so two people at one address were refused.)

The full run makes three editor sessions that last 15 minutes (default tools;
New page and Theme granted; suggest-only), by writing them into the staging KV
with wrangler, then drives the worker with them exactly as the editor does:
a text edit and its exact restore, two pictures in one commit, a draft, a named
version, a new page, a stylesheet. It then tries, for real, each write that
must be refused (an SVG, a script in a page, a workflow file, a delete, a
rollback, a forced update, a branch at an unknown commit, a stylesheet and a
new page without their tools, a suggest-only editor publishing directly) and
fails if any gets through. At the end, whatever happened, it ends the sessions,
deletes the branches and tags it made and moves the branch back to where it
started. If someone else committed to the branch meanwhile it resets nothing
and says so. Exit code 0 only if every check passed.

It refuses to run against any worker but staging or a local one (other workers
get `--smoke` at most), and it has no default repository.

---

## prod — live

The real product. There is one way in:

```bash
npm run deploy:prod              # node scripts/release.mjs
npm run deploy:prod -- --dry-run # run every check, change nothing
```

Production lives under `[env.production]` in `worker/wrangler.toml`. The top
level of that file names no production route, KV or D1, so `npx wrangler
deploy` with no `--env` cannot reach it, and no npm script deploys except
through the release script. The script refuses, with one sentence saying what
to do, unless all of these hold:

1. the branch is `main`
2. the working tree is clean
3. `HEAD` is exactly what `origin/main` points at
4. CI passed for that commit
5. `dist/` is what the sources build (rebuilt with the stamp in `dist/VERSION`
   and compared byte for byte)
6. staging `/healthz` reports this same commit as its `build`

Then it applies waiting database migrations to production, tags the commit
`prod-YYYY-MM-DD`, deploys with the commit, the tag and a message attached,
checks that `https://auth.kilncms.com/healthz` now reports the commit, pushes
the tag, and moves the `release` branch forward to the commit. If the deploy
step fails nothing is left behind; if the check after it fails, the message
names the command that goes back.

**The `release` branch** always points at what production runs. `kiln doctor`
and the editor's own "a newer editor exists" notice compare a site's editor
with `release/dist/VERSION`, and the install and update commands in the guides
fetch the tool from that branch (`npx github:kilncms/kiln#release …`). So work
on `main` that has not been released is not offered to anyone as an update,
and `kiln update` does not hand it out. A repository with no `release` branch
(a fork that has never run the release script) falls back to `main`, quietly.

Editors built before this notice moved still read `main`. On a site that has
not updated yet, a `dist/` rebuilt on `main` ahead of a release shows up as "a
newer editor is available". Keep the `dist/` commit and the release together.

It does not touch any site. Bundles go out separately (`npm run propagate`).

**After any worker deploy, confirm prod still owns its domain:**
```bash
curl -s https://auth.kilncms.com/setup/status     # must be {"configured":true,...}
curl -s https://auth.kilncms.com/healthz          # "build" is the commit just released
```

**Going back.** `cd worker && npx wrangler deployments list --env production`,
then `npx wrangler rollback <version id> --env production` with the id of the
version you want. Name the version: a rollback with no id goes back one step,
and until the first release made by the script that step is a build from
before the admin check followed the GitHub rename, which would hand the
operator pages to whoever registers the old username.

---

## A safe change, start to finish

1. **dev:** build, `npm run dev`, click through locally (or use the sandbox demo).
2. **main:** merge the change, push, wait for CI to pass on that commit.
3. **test:** `npm run deploy:test`, open the staging worker + a staging site, do the real
   user flow (sign in, edit, upload, publish) on isolated infrastructure.
4. **prod:** `npm run deploy:prod`. It checks the six conditions above, then deploys
   and tags.
5. **sites:** the worker release changes no site. Sites that carry their own copy of
   the editor get it in two steps, the demo first:

```bash
npm run propagate                  # the canary only: kiln-demo → kiln-demo.pages.dev
#   wait for it to deploy, open it, edit and publish something
npm run propagate -- --customers   # customer sites; refuses unless the canary's
                                   # live kiln.js carries the new build
npm run propagate -- --dry-run     # what would happen; nothing is fetched or pushed
```

`scripts/propagate-bundles.mjs` only sends a released build (`dist/` as
committed, on a commit tagged `prod-…`). For each site it fetches and
fast-forwards the checkout first, refuses if the checkout is on another branch,
has uncommitted changes or holds commits of its own, and **stops at the first
failure**: later sites are not touched. Every commit it pushes is printed with
the command that takes it back. In the list at the top of the script a consumer
can be `{ hold: true }` (skip it) or `{ pin: '<stamp>' }` (leave it on that
build); a new site is one more line under `canary` or `customers`.

**Which demo is which.** `demo.kilncms.com` is the public demo: repo
`~/repos/kiln-demo-mr`, Pages project `kiln-demo-site`, connected to git since
2026-10-22, so a push deploys it; it is the first canary. `~/repos/kiln-demo`
deploys `kiln-demo.pages.dev` from git and is the second. Kiln's own home page
(`~/repos/kilncms.com`, `kilncms.com`) is the third: its "Edit this page" loads the
real editor in its private demo mode, from the copies in its `assets/`. The old hand-uploaded
project `kiln-demo-mr` (`kiln-demo-mr.pages.dev`) no longer has the domain and
can be deleted once nobody needs it for comparison.

Cloudflare's Email Obfuscation is off on the kilncms.com zone (2026-10-22): it
rewrites email addresses in served pages, so the page a visitor gets no longer
matches the file, which breaks Live ✓ and shows editors `[email protected]`.
Keep it off on every zone that serves a Kiln site.

---

## Which version is running where

| What | Where to read it |
|---|---|
| The editor a site serves | `KILN_VERSION` in that site's `kiln.js` (the build stamp, also in `dist/VERSION`) |
| The worker | `curl -s https://auth.kilncms.com/healthz` → `version` (the release number) and `build` (the commit it was deployed from) |
| All three side by side | `npx github:kilncms/kiln#release doctor` in the site: `versions: site bundle … · worker … · latest release …` |
| What production ran on a given day | the git tag `prod-YYYY-MM-DD` that the release script makes for every production deploy |

A worker deployed by hand reports no `build`. `v0.4.0` and `prod-2026-08-19`
mark commit `615a436`, the build production has run since 19 August 2026.

## A hotfix, when `main` holds work that is not ready

1. `git fetch --tags && git switch -c hotfix/<what> <the last prod-… tag>`
2. `git cherry-pick <the fix>` (or write it there), `npm test`.
3. Staging: deploy that branch to staging and check the fix there.
4. Production: release the same commit; it is tagged `prod-YYYY-MM-DD`.
5. Merge back: `git switch main && git merge hotfix/<what>`, so the next
   release from `main` contains the fix and does not undo it.

Step 3 is `npm run deploy:test` on the hotfix branch. Step 4 is
`git push origin hotfix/<what>`, wait for CI, then `npm run deploy:prod --
--hotfix`: the same six checks, with `hotfix/<what>` in place of `main`, and
the same tag.

---

## Seeing when it breaks

- **`/healthz`** is a constant 200: it says the worker is running and which
  build it is. It does not say publishing works.
- **`/healthz?deep=1`** asks the three things publishing depends on and answers
  503 naming the part that failed: `kv` (the namespace answers), `d1` (the
  Kiln Cloud database answers), `app` (the GitHub App's key signs and GitHub
  accepts it). It returns those words only, never an error text or a
  credential, and is rate-limited.

  ```bash
  curl -s 'https://auth.kilncms.com/healthz?deep=1'
  # {"ok":true,…,"checks":{"kv":"ok","d1":"ok","app":"ok"},"failed":[]}
  ```
- **The monitor** (`.github/workflows/monitor.yml`) requests the deep check and
  the two demo sites every 30 minutes and fails if any is down or a demo's home
  page does not load `kiln.js`. A failed scheduled workflow emails the
  repository's owner. It uses no secret. It is a floor, not a pager: GitHub
  starts scheduled runs late when busy and switches a schedule off after 60
  days without a commit. A free external monitor pointed at the same address,
  alerting by push or SMS, is worth the ten minutes.
- **Logs.** `[observability]` is on in every environment, so what the worker
  prints is kept and searchable in the Cloudflare dashboard (Workers → kiln-auth
  → Logs). Each scheduled job prints one line, `{"evt":"cron","job":"schedules"
  |"trials","ok":true|false,"ms":…}`, and one failing no longer stops the other.
  A billing webhook that is refused prints `{"evt":"webhook_rejected",…}`.
- **Storage writes.** An open editor used to write to KV every 30 seconds,
  which alone could use up a free account's 1,000 writes a day and stop
  sign-in until midnight UTC. It now writes on arrival, on moving to another
  page, and every five minutes. Someone who closes the editor is therefore
  listed as present for up to six and a half minutes.

---

## Backups and restore

Everything Kiln Cloud knows is in one D1 database and one KV namespace. If the
KV namespace were emptied, sign-in and publishing would stop for every site,
every site's people list would be gone, and so would every comment, suggestion
and scheduled post. `scripts/backup-cloud.mjs` copies both stores off
Cloudflare every night.

```bash
node scripts/backup-cloud.mjs                 # production → ~/Backups/kiln/
node scripts/backup-cloud.mjs --env staging
node scripts/backup-cloud.mjs --local         # the local database `npm run dev` uses
```

- **What it writes.** One archive per run, `kiln-<source>-YYYYMMDD-HHMMSS.tar.gz`,
  mode 0600 in a 0700 directory, holding `d1.sql` (schema, rows and the
  migration ledger), `kv.json` and `manifest.json` (counts). The 14 newest per
  source are kept (`--keep`, `KILN_BACKUP_KEEP`). `--out` or `KILN_BACKUP_DIR`
  moves the directory; a directory inside this repository is refused.
- **What is in `kv.json`.** Keys starting `app:creds`, `people:`, `atok:`,
  `cmt:`, `sug:`, `sched:`, `firstseen:`, `cloudgone:` (a repository removed
  from Kiln Cloud, so its tokens and schedules stay stopped), and `rid:` and
  `rname:` (which repository, by its GitHub id, each stored name is). Sessions, one-time codes
  and caches are left out: they hold sign-in tokens, and losing them means
  signing in again.
- **It only reads.** The wrangler commands it runs are `d1 export`,
  `kv key list` and `kv bulk get`. A D1 export blocks other queries to the
  database while it runs; with a database this small that is well under a
  second, and the schedule puts it at 03:10.
- **The archive holds the GitHub App's private key.** Treat it like one. To
  encrypt it as well, put an [age](https://age-encryption.org) public key in
  `KILN_BACKUP_RECIPIENT` or in `~/.keys/kiln-backup.pub`; the result is then
  `….tar.gz.age`. With a recipient set, the backup fails if `age` cannot run:
  it never falls back to an unencrypted file.
- **A failed run** leaves no archive, removes none of the earlier ones, exits 1
  and writes one line, `<time> backup FAILED: <why>`.
- **Nightly.** `scripts/com.kilncms.backup.plist` is a launchd template; the
  install commands are in its first lines. Check `~/Backups/kiln/backup.log`.

### Restoring

Always into staging first. Unpack the archive somewhere private:

```bash
mkdir -m 700 /tmp/kiln-restore
# encrypted nightly (….tar.gz.age, the default since 2026-10-22) — the key is
# ~/.keys/kiln-backup.key on the Mini; keep a copy somewhere that is not the Mini
age -d -i ~/.keys/kiln-backup.key ~/Backups/kiln/kiln-production-….tar.gz.age | tar -xzf - -C /tmp/kiln-restore
# older, unencrypted archives:
tar -xzf ~/Backups/kiln/kiln-production-….tar.gz -C /tmp/kiln-restore
cat /tmp/kiln-restore/manifest.json
```

**KV** (people lists, App credentials, comments…). Keys in the file replace
keys of the same name; keys not in the file are left alone.

```bash
node scripts/restore-kv.mjs /tmp/kiln-restore/kv.json --env staging --dry-run
node scripts/restore-kv.mjs /tmp/kiln-restore/kv.json --env staging
node scripts/restore-kv.mjs /tmp/kiln-restore/kv.json --env production --i-mean-production
node scripts/restore-kv.mjs /tmp/kiln-restore/kv.json --env production --i-mean-production --prefix people:
```

Production is refused without `--i-mean-production`. `--prefix` restores only
part, for example one lost people list (`--prefix people:owner/repo`).

**D1, something went wrong in the last 30 days:** use D1's own history first.
It is faster and loses nothing after the moment you pick.

```bash
cd worker
npx wrangler d1 time-travel info kiln-cloud --env production --timestamp 2026-10-06T02:00:00Z
npx wrangler d1 time-travel restore kiln-cloud --env production --bookmark <id from info>
```

**D1, the database is gone or older than that:** load the export into an empty
database. The export creates the tables, so the target must not have them.

```bash
npx wrangler d1 create kiln-cloud-restored          # note the id it prints
#   point [env.production] database_id at it in wrangler.toml, then:
npx wrangler d1 execute kiln-cloud --env production --remote --file /tmp/kiln-restore/d1.sql
npx wrangler d1 migrations list kiln-cloud --env production --remote    # "No migrations to apply"
```

Then release the worker again so it binds the new database, and
`rm -rf /tmp/kiln-restore`.

This was drilled against a local database with the real wrangler: back up,
load `d1.sql` and `kv.json` into an empty copy, read the rows and keys back.
Restoring both took two seconds there. It has not been drilled on staging.

---

## Database changes

The Kiln Cloud database (D1) changes only through numbered files in
`worker/migrations/`. Wrangler keeps a ledger of which files a database has had
(a `d1_migrations` table in that database), so a change is applied once, in
order, and the same way to staging and to production.

```bash
cd worker
npx wrangler d1 migrations list  kiln-cloud-staging --env staging --remote   # what is waiting
npx wrangler d1 migrations apply kiln-cloud-staging --env staging --remote   # staging first
npx wrangler d1 migrations apply kiln-cloud         --env production --remote
npx wrangler d1 migrations apply kiln-cloud --local                          # your machine
```

- **A new change** is a new file, `NNNN_what_it_does.sql`, one number up. Never
  edit a file that has been applied anywhere.
- **Write changes the running worker survives.** The migration is applied
  before the worker that needs it is deployed, so for a few minutes the old
  worker runs against the new schema: add columns as nullable, do not rename or
  drop in the same release as the code change.
- **The two databases that already exist** (staging and production were created
  from the schema by hand before there was a ledger) need no special step.
  `0001_init.sql` is that same schema, written with `CREATE … IF NOT EXISTS`:
  the first `migrations apply` runs it, changes nothing, and records it. This
  was checked on a local database that already had the tables and a row in
  them: the row was still there afterwards and `migrations list` reported
  nothing left to apply.
- **Going back**: D1 keeps 30 days of history. `npx wrangler d1 time-travel
  info kiln-cloud --env production` gives a bookmark for "now" before a
  migration; `time-travel restore --bookmark <id>` returns to it. See
  "Backups and restore" above.
- **After `0012_github_id.sql`**, an account made before it has no GitHub number until its person signs in. To fill the numbers in at once, run `node scripts/fill-github-ids.mjs <login> …`: it prints one `UPDATE` for each login and changes nothing.
  Check that each login still belongs to the person who made the account, then run the statements with `npx wrangler d1 execute kiln-cloud --env production --remote --file <file>` (staging first).
- **Two columns are left over from Lemon Squeezy**, the billing company Kiln
  Cloud could sell through before Stripe: `sites.ls_subscription_id` and
  `accounts.ls_customer_id`. The worker no longer reads or writes them. They
  stay because the tables were created with them, in `0001_init.sql`.

---

## Every name the worker reads

Bindings and variables live in `worker/wrangler.toml` (per environment);
secrets are set with `npx wrangler secret put <NAME> --env <staging|production>`
and are never in a file. A self-hosted worker needs only the rows marked
"self-host" (`worker/wrangler.example.toml` has them).

| Name | Kind | What it is for | Where the value comes from | Needed in |
|---|---|---|---|---|
| `KILN` | KV binding | the App's credentials, sign-ins, people lists, comments, scheduled posts | `npx wrangler kv namespace create KILN` | everywhere (self-host too) |
| `kiln_cloud` | D1 binding | Kiln Cloud accounts and sites | `npx wrangler d1 create …`, then `d1 migrations apply` | staging, production |
| `RL` | rate-limit binding | a small count for one network address (100 a minute): the sign-in routes, the dashboard's reading of a repository, the deep health check, and any request that names no session the worker holds | declared in the config; no value | optional everywhere; the worker does not limit without it |
| `RL_ROOMY` | rate-limit binding | a roomier count for people at work (120 a minute): each signed-in person's requests are counted for their own session, and the public `/standing` read for the address, so several editors behind one address are not refused for each other's work. A session id nobody holds is counted on `RL` for its address | declared in the config; no value | optional everywhere; without it those requests are counted on `RL`, each session and each address still on its own |
| `RL_MAIL` | rate-limit binding | how many sign-in emails one network address may have sent in a minute (5), to any addresses: `POST /email/login`. Each address also has its own counts (3 in 15 minutes, 8 in a day), kept in KV as a scrambled copy | declared in the config; no value | optional everywhere; without it only the counts for each address apply |
| `RL_LOOK` | rate-limit binding | how many looks before adding one account may ask for in a minute (10): `GET /cloud/sites/look`. Without it the look is counted on `RL` under a key of its own. |
| `NOTIFY` | send_email binding | mails operator notes (new signup, billing change, expired trials) to `NOTIFY_TO` | declared in the config; no value | production only; silent everywhere else |
| `CF_VERSION_METADATA` | version-metadata binding | lets `/healthz` show Cloudflare's record of the upload | declared in the config | staging, production |
| `ELSEWHERE` | Durable Object binding | asks GitHub for a person's sign-in from another city when GitHub turns this one away (`worker/github-token.js`). The class is in a service of its own, `worker/other-city/`; without the binding the service asks from where it is, a little later each time | `npx wrangler deploy --config other-city/wrangler.toml --env <staging or production>` once, before the binding | staging, production |
| `ALLOWED_ORIGINS` | variable | the site addresses allowed to sign in (comma-separated). Kiln Cloud sites are allowed from the database instead | you write it | everywhere (self-host too) |
| `CLOUD_DASHBOARD` | variable | where a customer is sent after signing in to the dashboard (`/cloud/callback` for GitHub, `/google/callback` for Google) | the dashboard's address | staging, production |
| `CLOUD_ADMIN` | variable | GitHub login of the operator, compared only when `CLOUD_ADMIN_ID` is not set | the owner's login | staging, production |
| `CLOUD_ADMIN_ID` | variable | numeric GitHub id of the operator; when set, it alone decides for a GitHub sign-in | `gh api user --jq .id` | staging, production |
| `CLOUD_ADMIN_GOOGLE` | secret | Google's own number for the one Google account that may also open the operator's pages. Unset, only the GitHub person can | the `google_sub` of that account in the database | production, optional |
| `AI_MODEL` | variable | overrides the model AI assist uses | optional | where AI assist is on |
| `NOTIFY_FROM` | variable | the From address on operator notes | optional; the default is `notify@kilncms.com` | with the `NOTIFY` binding |
| `CUSTOMER_MAIL_FROM` | variable | the From address on the emails to a customer (site added, free trial ends in two days, free trial ended, and for a site Kiln hosts whose paid plan ended: editing has stopped and the day the site comes down, then once more seven days before that day; and with `CARD_FAILED_NOTE`, a charge that did not go through: `worker/mail.js`). Unset, no customer is written to | an address of a domain that is set up for sending in the same Cloudflare account (dashboard → Email Service → Email Sending → Onboard Domain) | production only, with the `NOTIFY` binding |
| `CUSTOMER_MAIL_REPLY_TO` | variable | where a customer's reply goes | optional; the default is the From address | with `CUSTOMER_MAIL_FROM` |
| `OPERATOR_NAME` | variable | the name of the person who runs the service, for the emails a person stands behind: its first word signs the question and the offer in the customer emails (`worker/mail.js`), and the operator's own notes are signed and sent with it (`worker/operator-write.js`). Unset, the customer emails carry no personal line and a note's draft no signature | optional; the name as a customer should read it | where a person answers the replies; a self-hosted service can leave it unset |
| `KILN_RELEASE_BASE` | variable | where the service fetches the editor's files from when it adds Kiln to a repository from the dashboard (`worker/prepare.js`) or updates the editor there (`worker/update.js`), and where it reads which editor is released (`dist/VERSION`) | optional; the default is the `release` branch of `kilncms/kiln` on raw.githubusercontent.com. A fork that runs its own Kiln Cloud names its own | staging, production |
| `HOSTING_ACCOUNT_ID` | variable | the Cloudflare account that holds the sites Kiln hosts (the Kiln Cloud + hosting plan, `worker/hosting.js`). It holds nothing else | the account's id | staging, production |
| `HOSTING_SUBDOMAIN` | variable | that account's workers.dev name: a hosted site's temporary address is `<site>.<this>.workers.dev` | Cloudflare dashboard → Workers & Pages, in the hosting account | with the account id |
| `HOSTING_PREFIX` | variable | put before the name of every site this environment hosts, so staging's sites are told apart from real ones | `stg-` on staging; unset on production | staging |
| `HOSTING_SERVICE_URL` | variable | this service's own https address. Every address the service hands out is built from it: the callbacks of the GitHub and Google sign-ins, the links in its emails, the address written into a site's settings (`selfOrigin` in `worker/cloud.js`; without it, the request's host over https). The members gate of a hosted site also asks it whether a signed-in member is still on the list (`worker/hosting.js`), and with `HOSTING_MEMBER_KEY` it switches the members area on for hosted sites | `https://kiln-auth-staging.erikkwilder.workers.dev` on staging; `https://auth.kilncms.com` on production | staging, production |
| `KILN_BUILD` | variable | the commit the worker was deployed from, shown by `/healthz` | `scripts/release.mjs` passes it at deploy; never set by hand | staging, production |
| `GOOGLE_CLIENT_ID` | secret | Google sign-in for invited editors and members | Google Cloud console → Credentials → OAuth client (web). Redirect URI: `<worker>/google/callback` | production; optional for self-host and staging |
| `GOOGLE_CLIENT_SECRET` | secret | the same client's secret | same place | with the id |
| `AI_API_KEY` | secret | AI assist (the owner's own Anthropic key) | console.anthropic.com | optional; without it `/ai/assist` answers 501 |
| `STRIPE_SECRET_KEY` | secret | makes Stripe the billing company (Stripe Managed Payments, `worker/billing.js`): creates Checkout Sessions, opens the Billing Portal, cancels subscriptions on Remove, reads the account and the prices for the admin page. Without it nobody can pay | Stripe Dashboard → Developers → API keys, the secret key (or a restricted key with Checkout Sessions, Billing Portal, Subscriptions, Prices and Account, and Read on Invoices for `CARD_FAILED_NOTE`) | staging with a sandbox key, production with the live key |
| `STRIPE_WEBHOOK_SECRET` | secret | verifies that a notice at `/cloud/webhook/stripe` came from Stripe. Without it every notice there is refused | Stripe Dashboard → Developers → Webhooks → the endpoint → Signing secret | with the secret key |
| `STRIPE_PRICE_CLOUD` | secret | the price id of Kiln Cloud paid by the month (product tax code `txcd_10103001`, software as a service for business use) | Stripe Dashboard → Product catalog → the product → the price's id | with the secret key |
| `STRIPE_PRICE_MANAGED` | secret | the price id of Kiln Cloud + hosting paid by the month (product tax code `txcd_10701100`, website hosting) | same | with the secret key |
| `STRIPE_PRICE_CLOUD_YEARLY` | secret | the price id of Kiln Cloud paid by the year. Without it Subscribe offers that plan by the month only, and the webhook treats that price as one it does not sell | same | once the yearly price exists in Stripe |
| `STRIPE_PRICE_MANAGED_YEARLY` | secret | the price id of Kiln Cloud + hosting paid by the year (it includes a domain). Without it nothing knows of a yearly hosting plan | same | once the yearly price exists in Stripe |
| `CAMPAIGN_TAGS` | variable | the switch for keeping the campaign tags of the link a person followed to Kiln (utm_source, utm_medium, utm_campaign) on their new account, for the operator's funnel per campaign (`POST /cloud/account/came-from`). On only when it is exactly `on`. NOT SET on staging or production: it stays off until the privacy page says Kiln keeps them | `on` | staging, production, when the privacy page is ready |
| `FIRST_QUESTIONS` | var | the switch for the three questions a person is asked on their first visit, before their first site: where their site is now, who will edit it, and how they heard of Kiln. On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `ADDRESS_CONFIRM` | var | the switch for asking an account that has no address for one and confirming it by a link sent to that address. Works only while Kiln can write to customers (`CUSTOMER_MAIL_FROM` and the `NOTIFY` binding). On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `LEAVING_QUESTIONS` | var | the switch for why a person stopped: the question after free days end, "ask for 7 more days", and the reason given to Stripe on cancelling. Needs `CUSTOMER_CARD` on: the answers are lines of the operator's log and fields of the card. On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `CAME_FROM_PAGES` | var | the switch for keeping, on a new account once, the page of Kiln's a person landed on and the site that sent them (a host name only). Needs `CAMPAIGN_TAGS` on: they arrive on the same route. On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `VISITS` | var | the switch for visitor numbers (`worker/visits.js`, migration 0046): counts by the day for a site whose owner starts them in the dashboard, and nothing about a visitor. On only when it is exactly `on`. Off: `POST /visit` answers 204 and keeps nothing, and the dashboard has no Visitors section |
| `EDITOR_DAYS` | var | the switch for recording the days a site's editor was opened (one row a day, nothing else) and counting its publishes. On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `SET_UP_FOR_ME` | var | the switch for "send me your site's link": a person with no site asks the operator to set theirs up. Needs `CUSTOMER_CARD` on, `OPERATOR_NAME` set and the copying of sites (`CONVERT_SECRET`, with files kept and hosting on). On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `SET_UP_AUTOMATIC` | var | a setting of `SET_UP_FOR_ME`: `on`, a person's "set it up for me" starts the copy at once, the same start as their own copy button (the same checks, limits, free days and mails), and only an ask that could not start, or whose copy failed, goes to the operator's list with the reason. Off (the default), every ask is a line for the operator, as before. On only when it is exactly `on` and `SET_UP_FOR_ME` is on (read in `worker/engage.js`) | `on` | staging, and production from 0.19.2 |
| `OPERATOR_COPY` | var | the switch for the operator's two actions on the admin page: copy a site in for a person, and run a copy again. Needs the copying of sites. On only when it is exactly `on` (read in `worker/engage.js`; the columns and the table are migration 0029). Off: nothing of it is asked, read or written | `on` | staging when its piece is built; production when the privacy page says so |
| `AUTO_NOTES` | var | the switch for the automatic notes: Kiln sends each customer the note their stage calls for, once, in the operator's name, between 9:00 and 18:00 in `OPERATOR_TIMEZONE`, at most one in 48 hours, each with a link at its foot that stops them (`/notes/stop`). Needs the customer card, customer mail and `OPERATOR_NAME`, and `HOSTING_SERVICE_URL` for the stop link. On only when it is exactly `on` (read in `worker/engage.js`; the columns and tables are migration 0030). `mine` tries the notes on production with nobody real written to: the five-minute job looks only at the accounts the operator left off the list as his own (the card's off list, "mine"), treats each as a new person under every rule, and writes to nobody else; the moment the notes first ran is not written then, so the people already here are counted from the day it becomes `on`; the admin overview shows `auto`, `next_note`, the replies waiting and what Kiln sent for those accounts only, each with `mine: true`, and the operator's list is as with the notes off. Before `mine` is used anywhere, list every account whose card is marked as the operator's own (the card's off list, "mine") with its address, and confirm each is an inbox the operator controls: in `mine` those accounts get the notes, Tries and days by reply. Any other value is off. Off: no note is sent and nothing of it is written. Whatever it says, the operator can send one note now with `POST /admin/cloud/notes/try`, to his own inbox (`NOTIFY_TO`, for a sample person, with a stop link that stops nothing) or to one of his "mine" accounts, at most 30 an hour Each note is in one of three states, set on the admin page (`POST /admin/cloud/notes/save`, `mode`): `auto` goes by itself, `ask` waits on the operator's list as a `note_ready` line until they press Send (`POST /admin/cloud/notes/send`, with their own words if they change them) or Skip (`POST /admin/cloud/notes/skip`), `off` never goes. Every note written and every reply is in one log, `GET /admin/cloud/mail` (pages asked with `next_before` and `next_before_id`), whatever this says. One pause stops every automatic note at once (`POST /admin/cloud/notes/pause-all` `{paused: true|false}`, kept in the database, migration 0031): the five-minute job sends nothing and takes no mark, the note answering an ask for more days does not go (the days still do), and a note whose moment passes goes after Resume only while it still fits; notes in `ask` still wait, the operator's Send and Try still work, replies are still read; the 8:00 mail says "Notes are paused." first. A database without migration 0031 reads as not paused. | `on`, `mine` | production `mine` from 0.19.2: only the accounts the operator marked as his own get the notes (none were marked when it was set); off on staging and by default |
| `REPLIES_IN` | var | the switch for replies coming back into Kiln (`worker/replies-in.js`, the worker's `email` handler): a reply to `CUSTOMER_MAIL_REPLY_TO` from the address of exactly one account, that passed DMARC as Cloudflare checked it, is not automatic mail and has no attachment, becomes a `replied` line on that account's card with the new words only (which pauses the automatic notes for 7 days); words that only ask for more time get the seven days once; the operator is told once. Needs the customer card. Whatever it says, every message the handler gets is first forwarded unchanged to `NOTIFY_TO`, and a failed forward is retried by the sender (never bounced); the handler gets mail only once an Email Routing rule sends the address to this worker. On only when it is exactly `on` (read in `worker/engage.js`). Off: forwarded, nothing read or written | `off` | `on` on staging (its own reply address, `CUSTOMER_MAIL_REPLY_TO = staging-replies@kilncms.com`), for the proofs with a real reply; production after that |
| `PROSPECTS` | var | the switch for the box on kilncms.com, "Email me how Kiln works" (`worker/prospects.js`, migration 0032): `POST /prospects/ask` from `https://kilncms.com` or a Pages preview (`https://*.kilncms.pages.dev`) with an address, an optional site's address and a Turnstile token sends that address ONE plain email in the operator's name, never a second one; one per address in 30 days, five asks an hour from one connection (IPv6 by its /64), 20 emails an hour and 100 a day in all (while either is used up an ask is kept, and the five-minute job sends its email when there is room, the oldest first, for up to three days and three tries, and not to somebody who has signed up meanwhile; with `OWNER_ALERTS` on the operator is told once for that hour or day); at most 100 asks wait, and past that the box answers 503 `full`, with hello@kilncms.com to write to, whatever the address; Turnstile's answer must name kilncms.com or a preview and the action `prospects`; the email always says "your site", never the address typed; the operator's list is `GET /admin/cloud/prospects` (`sent`, and `waiting` for one that will still go); rows go after 90 days. Needs customer mail, the operator's name and the `TURNSTILE_SECRET` secret (without it the route answers 503). On only when it is exactly `on` (read in `worker/engage.js`). Off: the route answers 404 | `off` | `off`; on once the Turnstile widget is made and the secret is set |
| `TURNSTILE_SECRET` | wrangler secret | the secret key of the Cloudflare Turnstile widget on kilncms.com's "Email me how Kiln works" box (`worker/prospects.js`); each ask's token is checked with it. Missing, the box answers 503 and sends nothing | (unset) | set it where `PROSPECTS` is on |
| `FORMS` | var | the switch for forms on customers' sites (`worker/forms.js`, migrations 0041 and 0043): `POST /f/<id>` takes one entry for a form the owner made (`POST /cloud/forms`), keeps the fields the owner set and nothing else for 90 days (`form_entries`; the five-minute job removes them, and the forms and entries of a site no longer on Kiln), and emails it to the account that owns the site, with the visitor's address as reply-to when they gave one. Every entry passes Turnstile on this service's own host (a browser that sent no token is shown a page here with the check, which sends the entry on by itself), a hidden honeypot field, ten entries an hour from one connection to one site, 200 a day and 10,000 kept per site; 100 emails a day per site, 300 a day per account and 500 an hour in all (the operator is told once an hour when that runs out, with `OWNER_ALERTS`), and only to an address Kiln has confirmed (Google's, the email sign-in's, or one confirmed by Kiln's link); otherwise the entry is kept, marked not emailed (`not_emailed` says why). Kiln refuses a form set up to ask for a password or a card (it sees the fields the owner saves, not the page's HTML), refuses an entry holding a card number, and takes entries only from the site's own pages: before the check page is served, the browser's `Origin` (or its `Referer` when there is no `Origin`) must be one of the site's addresses (its address on record, a hosted site's temporary address, its own domain once live, the address its own host showed after a move), each with or without `www.`, and a post naming any other origin is refused. While `FORMS_RECIPIENTS` is on too, an owner may add up to five more addresses per form (migration 0042, `form_recipients`): each gets a link to confirm first (`/f/confirm/<token>`, 7 days) and nothing until it is confirmed, and every email to it carries a stop link (`/f/stop/<token>`, which works while `FORMS` is off too). The owner's own entry email carries a one-press stop link too (`/f/off/<token>`, kept in `forms.owner_stop`, which also works while `FORMS` is off): its button switches off emailing that form's entries to the owner; they are still kept, and the form's Settings in the dashboard switch it back on. Named in `ENGAGE_SWITCHES` (`worker/engage.js`), the list of these switches that the tests keep. Needs customer mail and the two `FORMS_TURNSTILE_*` names, and on a service with hosting a `FORMS_ORIGIN` of its own (see that row). On only when it is exactly `on`. Off: `/f/<id>` and `/f/confirm/…` answer 404 and no form can be made; Stop links (`/f/stop/…`, `/f/off/…`) still work; the owner can still read, download and delete entries (`/cloud/forms/entries`, `.csv`, `/delete`) | `off` | `on` since 2026-12-14 (production and staging) |
| `FORMS_TURNSTILE_SITE_KEY` | var | the public site key of the Turnstile widget made for this service's own host (action `kiln-form`), shown on the check page of `worker/forms.js` | (unset) | set it where `FORMS` is on |
| `FORMS_TURNSTILE_SECRET` | wrangler secret | the secret key of that widget; each form entry's token is checked with it, and must name this service's host, the action `kiln-form` and the form's id. Missing, forms stay off | (unset) | set it where `FORMS` is on |
| `FORMS_ORIGIN` | var | the https address a form's page posts to (`<FORMS_ORIGIN>/f/<id>`), written into customers' pages, so it must never change once forms are on. Set, a form's `/f/<id>`, its thank-you page and its check frame answer only on that host (404 on any other); the confirm and stop links' pages (`/f/confirm/`, `/f/stop/`, `/f/off/`), which show the site's host and the owner's form name, reached on any other host answer a 308 to the same path on this one, so links sent before it was set keep working. That host serves `/f/` and nothing else (also when `HOSTING_SERVICE_URL` is unset or cannot be read): pages whose words customers and visitors write never share the sign-in host. Set but not an https address with no path: forms stay off. On a service with hosting (`HOSTING_SERVICE_URL` set, as on Kiln Cloud), forms stay off until this is set to a host other than `HOSTING_SERVICE_URL`'s (`formsHostFits` in `worker/engage.js`); a `HOSTING_SERVICE_URL` that cannot be read keeps them off too. On a service without hosting it may stay unset: forms then answer on the service's own address as the request reached it. The Turnstile widget must list this host | (unset) | `https://forms.kilncms.com` on production and `https://forms-staging.kilncms.com` on staging, each a Custom Domain of that environment's worker; set it before `FORMS` is on, never after |
| `FORMS_RECIPIENTS` | var | extra addresses for a form's entries (`worker/forms.js`, migration 0042, `form_recipients` and `form_stops`), on top of `FORMS`. On: the dashboard offers up to five more addresses per form, each confirmed by its own link first (`/f/confirm/<token>`, 7 days), with a stop link in every email (`/f/stop/<token>`); links are counted at one per address and form in 10 minutes, 20 a day per account, 8 a day per address (shared with the sign-in and address links, in D1 and KV) and 100 an hour for the whole service (the operator is told once an hour when that runs out, with `OWNER_ALERTS`), and only for a site with a paid plan (`active`) or a card on file (a subscription: in Stripe's trial under `CARD_EARLY`, or paid and set to end; a card added in the free days and cancelled before the first charge does not count). A site in its free days with no card is refused with `recipients_need_card` (403), whose words the dashboard shows in its dialog. A stop holds for every form of every site of the account and outlives its form (`form_stops`, a SHA-256 of the address); the owner may have Kiln ask once more, 30 days after the stop at the soonest, and never twice. Off: no address can be added or confirmed, the dashboard offers none and entries are emailed to the owner only; stop links still work. Not on the admin's list of settings (it stands on `FORMS`). On only when it is exactly `on` | `off` | `on` since 2026-12-14 (production and staging) |
| `MEMBERS_AREA` | var | the switch for making a members area from the dashboard (`worker/members-area.js`, `GET` and `POST /cloud/sites/members`): on a site we host, one press writes `members/index.html` and `members-login.html`, made from one of the site's own pages, in one commit, and publishes them together with the gate; then `/members/` is asked for as a stranger at each of the site's addresses, and if it is ever handed out the area is closed again at once and the operator is told. Refused, with nothing changed, while anybody can read the repository, GitHub Pages publishes it, its owner has not said that no other host does, the site has a folder of that name spelled another way (`Members`) or a page at the sign-in address, or Astro builds the site. Switching off keeps the pages (`members/.closed` is added and nothing under `members/` is published) or deletes them; until the copy without them is up the service owes it (`memclose:<site id>` in KV), the dashboard says it is closing, and the five-minute run tries again, also for a site whose plan has ended. An area whose sign-in page has gone gets it back with the same press as making one. Nothing is stored in the database. Needs hosting and `HOSTING_MEMBER_KEY` with `HOSTING_SERVICE_URL`. On only when it is exactly `on`; `/cloud/me` then says `members_area: true`. Off: neither route is read and the dashboard offers nothing; members pages a site has are guarded all the same, a closed area stays closed, and an owner or editor can still open the members pages of their site (`POST /members/pass`) | `off` | `on` on staging, `off` on production |
| `CARD_EARLY` | var | the switch for asking for the card after the first published change: a Checkout started on a site's own free days asks Stripe for a trial to the end of those days (`subscription_data.trial_end`, at least 48 hours ahead, else no trial and the charge is at once; if Stripe refuses the trial, the page is opened once more without it and the operator is alerted at most once a day), so the card is taken now and nothing is charged until that day; Stripe's webhook alone marks the card (the site stays `trialing`, now with its subscription, which every free-days reminder, expiry and note leaves alone), and `/cloud/me` gives each site `charges_on`, `card_added` and `card_ask` for the dashboard's "Add my card" bar. On only when it is exactly `on` (read in `worker/engage.js`). Off: Checkout charges at once and `/cloud/me` has none of the three | `off` | `on` on staging and production |
| `CARD_FAILED_NOTE` | var | the switch for the customer's email when a charge fails (`worker/card-failed.js`): Stripe's `invoice.payment_failed` puts the bill down as waiting (one row of `gates`, `cardfail:<site>:<invoice>`), and the five-minute job sends the account one email: which site, that nothing is switched off yet, the day editing stops (the site's own `access_until`, 7 days after the first failure, as a day in `OPERATOR_TIMEZONE`), and where to change the card and pay the open bill. When editing is off already it says so, and for a site Kiln hosts also the day the site comes down, or that it is down. One for each failed bill, and only from the notice of its first failed try (`attempt_count` 1), so a bill that first failed while this was off is never written about at a later try. None unless Stripe says at that moment that the invoice is open and its subscription `past_due` or `unpaid`: not when the bill is paid or gone (404), the subscription is over, set to end or no longer the one the site is paid by; none for an account with no address, for the operator's own or one left off the list, or for the first payment of a new subscription (the person is on Stripe's page). While Stripe does not say (no answer, 429, 5xx, 403), nothing goes and the bill is asked about again an hour later, for a week, as is a send that failed (counted in the problem tally); a bill that cannot be looked up here is given up after a day. A key that may not read invoices or subscriptions (401, 403) is said to the operator once, and again only after it had worked. It is a notice about a bill: the automatic notes' hours, rest, pause and stop link do not hold it. While it is on, the operator's list rests three days after the email and then says it went, and the "Payment failed" draft follows it up. Needs `CUSTOMER_MAIL_FROM`, the `NOTIFY` binding and a Stripe key that may read Invoices and Subscriptions. The privacy page says what is kept (the site, Stripe's number for the bill and a time, 400 days). Stripe has a setting of its own that emails customers after each failed payment (Dashboard → Revenue recovery → Emails, "Send emails when card payments fail"): keep it off while this is on, or a customer gets both. On only when it is exactly `on` (read in `worker/engage.js`). Off: only the operator is told, and nothing is kept for it | `off` | `on` since 2026-12-22 (staging and production) |
| `WAITING_NOTICES` | var | the switch for telling a site's owner that something waits for them (`worker/waiting-notices.js`, migration 0047): a suggestion from an invited editor or an assistant, or a comment by somebody else. Each is a row of `waiting_items` (which one, never its words), removed when it is approved, declined, resolved, answered by the owner or deleted. The five-minute job sends one email for all of them, once nothing more has come for 10 minutes or 30 minutes after the first, and at most one for a site in 6 hours (`gates`, `waiting:<site>`). Each item is read again first; with nothing left there is no email. A send that failed is tried again after 30 minutes, for 3 days. None for a site whose plan has ended, an account with no address, or one that switched these emails off on the dashboard's Account page (`accounts.waiting_off_at`). A run looks at 10 sites and reads 25 items of each; a site has at most 200 rows. While it is on, `/cloud/me` says `waiting_mail` and each site's `waiting`, which the site's card shows. The email needs `CUSTOMER_MAIL_FROM` and the `NOTIFY` binding; the count does not. On only when it is exactly `on` (read in `worker/engage.js`). Off, or with no database: nothing is kept, shown or sent | `off` | `on` (staging and production) |
| `FILES_UPLOAD` | var | the switch for "In files on my computer" in the dashboard's add-a-site wizard (`worker/files-in.js`, migration 0040): on Kiln Cloud + hosting a person drops a folder or a .zip of their site, `POST /cloud/sites/files/start` `{name, key}` starts a site whose files Kiln keeps (as `/cloud/sites/start` does, its repository left empty; the same `key` again answers the same site), and `POST /cloud/sites/files?site=` with the .zip as the body checks the files and writes them as one commit, with the site's own settings file; the dashboard then puts it up with `/cloud/sites/hosting`. Limits: 400 files, 25 MB for one file, 30 MB in all; only the kinds of file a hosted site serves; hidden files, `node_modules` and `__MACOSX` are left out; a place outside the folder, a password, a link or a .zip that unpacks past what it declares is refused or left out. Needs files kept and hosting on. On only when it is exactly `on`; `/cloud/me` then says `files_upload: true`. Off: neither route is read, and the wizard says adding files is not here yet | `on` | off everywhere until Erik says; staging first |
| `USAGE_RECEIVER` | var | the switch for anonymous usage from copies of Kiln that people install and run themselves (`worker/usage.js`, migration 0033): `POST /usage/ping` keeps one row per random install id per day (version, command, adapter, Node major, OS family, and from a self-hosted service rough counts in buckets), never an address, a name or a site; at most 1 KB, unknown fields dropped, counted per connection (`RL_ROOMY`, else `RL`) and per install id (24 a day); and, once a day from 08:00 UTC, the public npm downloads of `@kilncms/create` and `kiln-mcp` and GitHub's stars, forks and open issues for `kilncms/kiln` (views and clones too when the secret `GITHUB_STATS_TOKEN` is set: a fine-grained token on that repository with Administration read). The operator reads both at `GET /admin/cloud/usage`. Pings older than 400 days go, whatever this says. On only when it is exactly `on` (read in `worker/engage.js`). Off: the route answers 404, nothing is read, written or fetched | `off` | `on` on staging and production from 0.19.8 (the docs page and the privacy page say so) |
| `USAGE_PINGS` | var | the weekly anonymous ping a copy of the service someone runs themselves sends to Kiln (`worker/usage.js` `weeklyPing`, from the five-minute schedule): its random id (kept in its own KV, `usage:weekly`), its version, and in buckets (0, 1, 2-5, 6+) its sites and the people with editor access, and whether anything was published in about the last week (KV `usage:published`, which a publish writes at most once a week; it goes after 8 days). Once a week at a moment each copy picks at random; 1.5 seconds at most; no retry. Never sent by a worker with the `kiln_cloud` database bound (Kiln's own service) or with `USAGE_RECEIVER` on, nor while `DO_NOT_TRACK` is set. Off when it is `0`, `off`, `false` or `no`. See docs/telemetry.md | `on` (`wrangler.example.toml`, and the setup wizard writes it) | `off` on both (and never sent there anyway) |
| `ONE_ACCOUNT` | var | the switch for one person, one account (`worker/joins.js`, migration 0034): a Google sign-in whose address Google runs (a Gmail address, or a Workspace account of the address's own domain), or a link we emailed opened before it runs out, that belongs to exactly one account signs in to that account and adds the way, instead of making a second account. The person sees "You already have a Kiln account" once, with a quiet "Make a separate account instead". A GitHub sign-in never joins by address, and the operator's account is never joined. Off: every sign-in finds or makes its account as before. On only when it is exactly `on`. | `off` | `on` on staging, and on production from 0.19.9; a session whose own way was taken off is signed out at its next request |
| `OWN_HOST_MOVE` | var | the switch for bring your own host (`worker/own-host.js`, migration 0035): a copy started with `plan` and `host` (`/cloud/sites/bring`, `/cloud/account/set-up`) keeps them on its row (`chosen_plan`, `own_host`) and is still made on Kiln Cloud + hosting as before; `/cloud/checkout?plan=cloud` opens the Kiln Cloud price for a site we keep whose host publishes from GitHub; Stripe's notice marks such a site paid at that price `move_state = 'waiting'` and leaves its hosting up; `/cloud/me` says `own_host_move: true` and each site's `chosen_plan` and `own_host`; a paid one moves into a repository the person made in their own GitHub (`worker/own-move.js`, migration 0036: `/cloud/sites/move`, `/move/repo`, `/move/go`, `/move/host`, and `/cloud/sites/own-host` to change the host before the move). Off: none of these is read or written, and every answer is as before. `on` for everybody; `test` only for the accounts the operator left off the list as his own (the customer card's `mine`, his test accounts), off for everyone else. | `off` | `on` on staging only; production after the move (S2) and a person's run-through |
| `REGISTER_DOMAINS` | var | the switch for a new domain through Kiln (`worker/register.js`). On only when it is exactly `on`. NOT SET on staging or production: it stays off until the matters outside the code are settled (Cloudflare's written answer, a payment method and a default contact on the hosting account, the terms). Off: nothing is offered and the routes do not exist | you set it | not yet |
| `REGISTER_HOLDER` | var | who a registered name is held by. `kiln` (the default): Kiln's company holds it for the customer to use. Only that way is built; any other value keeps the piece off | you set it | optional |
| `REGISTER_MAX_USD` | var | the most a name may cost in a year, first year and renewal alike. Default 15 | you set it | optional |
| `REGISTER_DAILY_MAX` | var | how many names the whole service registers in 24 hours. Default 3 | you set it | optional |
| `REGISTER_STANDIN` | var | `on` puts a stand-in in the place of Cloudflare's registrar, so nothing is asked of Cloudflare and nothing can be bought. For staging only: it is refused unless `HOSTING_PREFIX` is `stg-`, and a service where it is refused offers nothing | you set it | staging, for trying the dashboard |
| `HOSTING_API_TOKEN` | secret | lets the worker put sites up in the hosting account. Without it nothing is hosted and the dashboard does not offer it | a token of the hosting account alone (Workers Scripts: Edit). On the Mini: `~/.keys/kiln-hosting-cf.token` | staging; production once hosting is released |
| `HOSTING_MEMBER_KEY` | secret | switches the members area on for the sites Kiln hosts: each hosted site's own secret, which signs its members' cookies, is worked out from this key and the site's id at every upload and is kept nowhere (`worker/hosting.js`). Unset, the pages under `members/` are left out when a hosted site goes up, so they answer "not found" and are never served openly, and "Check this site" says so. Changing it signs every member of every hosted site out at the site's next upload | a long random value, `openssl rand -hex 32`, set once with `wrangler secret put HOSTING_MEMBER_KEY` | staging; production when hosting is released |
| `GH_WEBHOOK_SECRET` | secret | verifies that a notice at `/gh/webhook` came from GitHub. Without it that route answers 404 | you choose it, and enter the same value in the GitHub App's settings (Webhook secret) | with the hosting token |
| `NOTIFY_TO` | secret | where operator notes go (new signup, billing change, trials expiring unpaid) | a VERIFIED Email Routing destination address on the account | production only, beside the `NOTIFY` send_email binding in wrangler.toml |

Stripe is the only billing company the worker can sell through
(`worker/billing.js`), and it sells once `STRIPE_SECRET_KEY` is set. Without
the key the worker still runs: sites register as trialing and checkout answers
that the payment page could not be opened (code `billing_not_configured`).

**The Stripe webhook.** URL: `<worker>/cloud/webhook/stripe`, signing secret:
the value of `STRIPE_WEBHOOK_SECRET`. Events: `checkout.session.completed`,
`customer.subscription.created`, `customer.subscription.updated`,
`customer.subscription.deleted`, `invoice.payment_failed`. The worker checks
the signature and its time (five minutes at most), handles each event once,
and ignores everything else. Managed Payments must be switched on in the
Stripe Dashboard (Settings → Managed Payments), and both products need a tax
code that is eligible for it. Migration `0017_stripe.sql` adds the columns
the webhook writes: apply it before the Stripe keys are set.

**The GitHub App's webhook (hosted sites).** In the App's settings: Webhook → Active, URL `<worker>/gh/webhook`, the secret in `GH_WEBHOOK_SECRET`; Permissions & events → Subscribe to events → Push. A push to a hosted site's default branch then publishes it within seconds. Without the webhook the five-minute job still notices the change.

**Addresses to register with the sign-in providers.** GitHub App callback URLs:
`<worker>/auth/callback` (site owners) and `<worker>/cloud/callback` (the
dashboard). Google OAuth redirect URI: `<worker>/google/callback`. For
production `<worker>` is `https://auth.kilncms.com`.

**A new database.** `npx wrangler d1 create <name>`, put its id under the
environment's `[[d1_databases]]`, then
`npx wrangler d1 migrations apply <name> --env <environment> --remote`
(see "Database changes").

---

## Resources (canonical instance)

| Resource | dev | test | prod |
|---|---|---|---|
| Worker name | `kiln-auth-local` (never deployed) | `kiln-auth-staging` | `kiln-auth` |
| KV namespace | a file under `worker/.wrangler/state` | `KILN_STAGING` `5900a59cba9e48568d9886d975571fd9` | `KILN` `376ca9e637724d9fabebbc24ba149814` |
| D1 database | `kiln-cloud-local`, a file under `worker/.wrangler/state` | `kiln-cloud-staging` `153c3353-6e1e-4d18-a2b8-9f7b50f517ba` | `kiln-cloud` `a00713f4-3838-49fd-9e53-58961b1feb2e` |

> **Hard-won note:** a staging deploy once took over the production domain, because
> wrangler named environments inherit top-level `[[routes]]`. The top level of
> `worker/wrangler.toml` now has no route and no production id, and
> `test/release.test.js` fails if one comes back. `vars`, KV, D1 and the rate limiter
> are not inherited at all: a new environment must state its own.
