# Deleting what Kiln keeps

What Kiln stores about a person or a site, and how each part is deleted when
someone asks. For the operator of a Kiln worker: Kiln Cloud's operator, or
whoever runs their own. It describes what the code does today; how fast a
request is answered is the operator's promise to make, in the privacy policy.

## Where things are

| What | Where | Gone by itself |
|---|---|---|
| A Kiln Cloud account: GitHub login, public email, when it was last at the dashboard, (only while `CAMPAIGN_TAGS` is on) the campaign tags of the link it was made from, (only while `CAME_FROM_PAGES` is on) the page of Kiln's it landed on and the site that sent it, (only while `FIRST_QUESTIONS` is on) what a new person answered on their first visit: where their site is now, who will edit it and how they heard of Kiln, and (only while `ADDRESS_CONFIRM` is on) an address they gave and have not confirmed yet (cleared after 30 days if it is never confirmed; the link sent to it is kept with the address in the key-value store for 24 hours, and confirms nothing once the account is gone) | D1 `accounts` | Never |
| How many sign-in links were asked for an address: a scrambled copy (SHA-256) of the address and a count | KV `ecount:…`, `ecountday:…` | 15 minutes; a day |
| A Cloud site: repository, address, plan, subscription id, and (only while `EDITOR_DAYS` is on) how many changes were published and when the first was | D1 `sites` | When the site is removed |
| A Cloud site's visitor numbers, once its owner switched them on: counts by the day of visits, pages, where from and phones, nothing about a visitor (only while `VISITS` is on) | D1 `visit_days`, `visit_parts` | After 400 days, when the owner deletes them, and when the site is removed |
| The days a Cloud site's editor was opened, one row a day and nothing else (only while `EDITOR_DAYS` is on) | D1 `editor_days` | After 400 days, and when the site is removed |
| The operator's card and log about a Cloud customer (only while `CUSTOMER_CARD` is on): the operator's notes, what the operator wrote to the person and what the person answered, calls, what they came for, why they left, what they asked for and when they were told about it, and the next step with its day | D1 `customer_card`, `customer_log` | Never: removed with the account, by hand (below) |
| The automatic notes (only while `AUTO_NOTES` is on, or `mine` for the operator's own accounts): each note sent, and each try the operator sent to one of his own accounts (`via` 'try'), is a line of the card's log; the stop link's token, when the person stopped the notes and a pause the operator set are on the account's row; marks that each note went once, ids only | D1 `customer_log`, `accounts`, `gates` | With the account, by hand (below); the marks with it too |
| The email about a failed payment (only while `CARD_FAILED_NOTE` is on): that a bill waits for it or that it went, as the site's id, Stripe's invoice id and a time | D1 `gates` (`cardfail:<site>:<invoice>`, `cardhold:<site>:<invoice>`), KV `mail:card-failed:<site>:<invoice>` | 400 days from the notice, or from the email once it went (the hour's hold: a day or two; KV: 60 days); sooner by hand (below) |
| What waits for a site's owner (only while `WAITING_NOTICES` is on): for each suggestion or comment nobody has answered, its id, a comment's page (its file name), when it came and when the owner was emailed about it. Never the words or who wrote them: those are in the suggestion or comment itself. On the account: when its owner switched these emails off | D1 `waiting_items`, `accounts` (`waiting_off_at`); a mark in `gates` that a site had its email (`waiting:<site>`) | When it is answered; with the site when it is removed; at the latest after 180 days. The mark: a day or two. The switch: with the account |
| The box on kilncms.com, "Email me how Kiln works" (only while `PROSPECTS` is on): the address someone gave (lower-cased), the site's address if they gave one, when they asked and whether the one email went. Never the connection's address: the hourly count holds a hash of it that changes every day | D1 `prospects`; marks in `gates` (a scrambled copy of the address, and the row's number while its email waits for room) | The row: 90 days from the ask, by the five-minute job; sooner by hand (below). The scrambled copy: 30 days from the ask. An email waits for room for three days at most, and at most 100 wait; the row stays its 90 days whether the email went or not |
| Form entries (only while `FORMS` is on): what a visitor sent through a form on a Kiln Cloud site, the fields the site's owner set and nothing else, the page it was sent from (host and path only), when, and whether it was emailed to the owner. Never the connection's address: the hourly count holds a hash of it that changes every day | D1 `form_entries`; the form itself in `forms` (with the token of the stop link in the owner's own entry emails); marks in `gates` (hashes and ids only) | 90 days, by the five-minute job; sooner when the owner deletes them in the dashboard; with the site when it is removed |
| Extra addresses for a form's entries (only while `FORMS` and `FORMS_RECIPIENTS` are on): an address the site's owner added to get a form's entries, when it was sent its link, and when it confirmed or asked to stop; while it waits, a hash of its confirm link; the token of its stop link | D1 `form_recipients` | When the owner removes it in the dashboard; otherwise with its form (removed by the owner, or with the site), and the five-minute job removes any whose form is gone. An address that asked to stop cannot be removed by the owner; it stays until its form goes, and the stop itself is kept apart (next row) |
| An address that pressed Stop in a form's emails (only while `FORMS` and `FORMS_RECIPIENTS` are on): the account whose form it was, a SHA-256 of the address in lower case (never the address), when it stopped, and when the owner had Kiln ask it once more (allowed once, 30 days after the stop at the soonest) | D1 `form_stops` | When the person confirms from a later link, unless the owner had Kiln ask it once more: then only the mark of that ask stays (no stop), so the owner can never ask a second time; otherwise with the account (the five-minute job removes the stops of accounts that are gone). It outlives the form on purpose, so the owner cannot ask again through another form or site |
| Two accounts of one person made into one: which account went into which, when, by the person or the operator, and the joined account's row as it was (its ways to sign in, addresses and stop-link token) | D1 `account_joins` | Never: removed with either account, by hand (below) |
| The people invited to a site: email, name, role, folders | KV `people:<owner/repo>` | Never |
| An editor's or member's sign-in | KV `esess:…`, `msess:…` | After the days the owner chose; never when that is 0 |
| The owner's GitHub sign-in (a refresh token) | KV `sid:…` | 180 days after its last use |
| A Cloud dashboard sign-in (with a GitHub token) | KV `csess:…` | 30 days |
| Connecting GitHub to an account, while it is under way: a code that works once, what GitHub answered (with a GitHub token), and how often it was started | KV `link:…`, `linkback:…`, `linkn:…` | 10 minutes; the count after 2 hours |
| Pictures of a copied website: the top of up to seven pages, of the old website and of the copy each. They show what anybody can see on that website, people in its photos included. The page's path is kept beside each | KV `bringpic:<job>:…` | 30 days, and when the site is removed (so step 1 below, removing an account's sites, takes them too) |
| How far a copy of a website is: the step and two numbers, and a scrambled copy (SHA-256) of the word its job says them with (nothing about any person) | KV `bringat:<job>`, `bringsay:…` | 45 minutes |
| Comment threads: each message's name, email and words | KV `cmt:<owner/repo>:…` | Never |
| Suggestions of invited people: who, their note, the edited page and, until it is decided, the words on the page it would replace | KV `sug:<owner/repo>:…` | Never |
| Suggestions of an API token: the token's name and id (no person), its note, the same words | KV `sug:<owner/repo>:…` | 30 days after the owner decided; never while they wait |
| Scheduled publishes: who set it (their name, and for a site's owner their GitHub username and number), the edits | KV `sched:…` | 14 days after they fire |
| A line of the operator's "Needs you" that the operator hid: its kind, an account id, a site id | KV `nhide:…` | 30 days |
| The operator's own fixed monthly costs, each a name and dollars a month (nothing about any person) | KV `ops:costs` | until the operator changes them |
| What the operator's own paid sites add to each day's money, one amount a day (nothing about any customer) | KV `totals:own` | 400 days |
| What customers were charged, Stripe's fees and what is left, as three totals for each of three windows (nothing about any person or payment) | KV `ops:stripe-fees` | replaced once a day |
| API tokens (in the dashboard: AI assistants): the name the owner gave it, its repository, the folders and parts it is held to, what it may do, when it was made and when it ends. The token itself is never kept, only a SHA-256 of it, which is the entry's key | KV `atok:…` | After their days; never when 0; at once when the owner stops its access |
| When a site address was first registered (for the trial) | KV `firstseen:<origin>` | Never |
| That a repository was removed from Kiln Cloud (keeps its tokens and schedules stopped) | KV `cloudgone:<owner/repo>` | Never; cleared if the site is added again, and deleted when the person asks for that too |
| A repository's identity (its name may be a person's login) | KV `rid:…`, `rname:…` | Never; deleted when the person asks for that too (the trial record goes the same way) |
| Which editor build a site last ran | KV `ebuild:<owner/repo>` | Never |
| Who is editing which page now | KV `pres:…` | 6½ minutes |
| Daily backups of D1 and of the KV entries above | the operator's machine | After 14 backups |
| Billing | Stripe | Canceled, never deleted, by Kiln |
| Commits: "Name (via Kiln)", a no-reply address | the site's own repository | Never |
| Drafts | the repository's `kiln-drafts` branch | Never |
| Suggestion previews | branches `kiln/suggest-<name>` | Never |
| Named versions | tags `kiln/<time>-<name>` | Never |

Kiln sends text and pictures to Anthropic when an editor uses AI assist, and keeps
neither. Worker logs name repositories, not people.

## A person who was invited to a site asks to be removed

1. The site's owner removes them in **People & access**. That takes them off
   `people:`, ends their sign-ins at once (`esess:`, `msess:`) and cancels the
   publishes they scheduled.
2. Their comments and suggestions stay. To delete their comments, the owner
   deletes the threads in Comments. Suggestions have no delete button: the
   operator deletes their `sug:` entries by hand (below).
3. Their name stays in the repository's history as the author of the commits
   they made. Removing it means rewriting that history, which is the site
   owner's choice and can't be undone.

## A Kiln Cloud customer asks for their account to be deleted

There is no button for this yet: the operator does it.

1. In the admin dashboard, remove each of their sites (**Remove** cancels the
   subscription first, and refuses if it can't).
2. Delete the account row, and with it the card and the log the operator
   kept about the person and what is left of the days their sites' editors
   were opened (from `worker/`, with the production config; find
   the account's id first with `SELECT id FROM accounts WHERE github_login =
   '<login>'`):
   `npx wrangler d1 execute kiln_cloud --remote --command
   "DELETE FROM visit_days WHERE site_id IN (SELECT id FROM sites WHERE
   account_id = '<id>'); DELETE FROM visit_parts WHERE site_id IN (SELECT id
   FROM sites WHERE account_id = '<id>');
   DELETE FROM editor_days WHERE site_id IN (SELECT id FROM sites WHERE
   account_id = '<id>'); DELETE FROM editor_days WHERE site_id NOT IN
   (SELECT id FROM sites);
   DELETE FROM customer_log WHERE account_id = '<id>'; DELETE FROM
   customer_card WHERE account_id = '<id>'; DELETE FROM activity WHERE
   account_id = '<id>'; DELETE FROM kept_starts WHERE account_id = '<id>';
   DELETE FROM own_moves WHERE account_id = '<id>';
   DELETE FROM conversions WHERE account_id = '<id>'; DELETE FROM
   security_log WHERE account_id = '<id>'; DELETE FROM gates WHERE key GLOB
   'auto*:<id>:*' OR key GLOB 'auto*:<id>' OR key GLOB 'asks:*:<id>:*' OR
   key GLOB 'oalert:auto_*:<id>:*' OR key GLOB 'oalert:auto_*:<id>';
   DELETE FROM account_joins WHERE from_id = '<id>' OR into_id = '<id>';
   DELETE FROM accounts WHERE id =
   '<id>'; UPDATE customer_card SET off_list = NULL, same_as = NULL WHERE
   same_as = '<id>'"`.
   The last statement is for an account the operator left off the list as
   another login of this person: with this account gone, that one is the
   person, and is back on the list. `gates` holds the marks of the automatic
   notes (`auto:<note>:<id>:<site>`, `autofail:auto:…`, `autorest:<id>`,
   `autoweek:<id>`) and of what the person asked from the dashboard
   (`asks:<kind>:<id>:<day>`): ids and times only. The marks of the emails about
   failed payments have the site's id, so note the ids of their sites before
   step 1 (`SELECT id FROM sites WHERE account_id = '<id>'`) and run `DELETE
   FROM gates WHERE key GLOB 'card*:<site>:*'` for each. The same marks in KV
   are in step 3. The stop link's token, the
   stop and the pause of the automatic notes are columns of the account's row
   and go with it. `account_joins` keeps each join of two of the person's
   accounts, with the joined account's row as it was: the statement removes
   the rows on either side. `registrations` (domains Kiln registered for them) has the
   account's id too: delete its rows (`DELETE FROM registrations WHERE
   account_id = '<id>'`) once no domain of theirs is still being handed over.
   Read each table back with `SELECT COUNT(*) … WHERE account_id = '<id>'`.
   The box on kilncms.com may also hold an address of theirs (`prospects`):
   `DELETE FROM prospects WHERE email = lower('<address>');` for each address
   they used.
3. Delete the KV entries written under the account's id. List each prefix
   (`npx wrangler kv key list --binding KILN --remote --prefix <prefix>`) and
   delete what it lists (`npx wrangler kv key delete --binding KILN --remote
   <key>`): `signinwait:<id>` (a new way to sign in that waits), `brought:<id>:` (sites they brought in), `keptup:<id>:` and
   `keeplock:<id>` (kept sites), `welcomen:<id>:` (first-visit answers asked),
   `cgh:<id>` (GitHub repositories they made, also `cgh:<id>:…`), `cghn:<id>:`
   and `linkn:<id>:` (counts, two hours), `changes:<id>`, `look:<id>`,
   `people:<id>`, `regsearch:d:<id>` and `regsearch:h:<id>` (domain searches),
   `addr-again:<id>:` and `addr-asks:<id>:` (address confirmations). Two kinds
   hold the id inside the key or the value, not at the front: list `nhide:`
   and delete the keys with `:<id>:` in them (lines of "Needs you" the
   operator hid, 30 days), and list `csess:` and delete each dashboard sign-in
   whose value has `"account_id":"<id>"` (30 days). The automatic notes keep
   nothing in KV but the operator's alert marks: list `oalert:auto_` and
   delete the keys with `:<id>` in them (they are in `gates` too, removed
   above). A reply's mark (`reply:<hash>` in `gates`) holds no person.
   Set it up for me keeps `setupcopy:<site>` for each site the account had
   (the account's id and the address copied from; it goes by itself two days
   after the copy): delete it for each of their sites. The emails about failed
   payments keep `mail:card-failed:<site>:<invoice>` (the time the email went,
   60 days): list `mail:card-failed:<site>:` for each of their sites and delete
   what it lists.

   A site made from files on the person's computer also has a row in
   `uploads` (migration 0040: the site, a random key, counts and the commit,
   no file and no file name): `DELETE FROM uploads WHERE account_id = '<id>';`
4. For each repository the sites had, delete the KV entries that name it
   (and `cloudgone:<repo>`, `rname:<repo>` and its `rid:<number>` when the
   person asks for the kept names and the trial record to go too):
   `people:<repo>`, `ebuild:<repo>`, every `cmt:<repo>:…`, every `sug:<repo>:…`, and the `sched:`,
   `atok:`, `esess:` and `msess:` entries whose value names the repository
   (`npx wrangler kv key list --binding KILN --remote --prefix <prefix>`, then
   `npx wrangler kv key delete --binding KILN --remote <key>`).
5. The marks that count the free days hold nothing but a time:
   `firstseen:<site address>`, `firstseen:repo:<GitHub's number for the
   repository>`, `firstseen:gh:<GitHub's number for the account>` and
   `firstseen:domain:<domain>`. They are what stops free days from being
   started again, so deleting them lets the same site, repository, account or
   domain have free days once more. Delete them when the person asks for
   everything to go. `copied:<address>`, which counts how often an old site
   was copied in, goes by itself 30 days after the last copy.
6. Ask them to uninstall the Kiln GitHub App from their repositories. Until
   they do, an API token or a schedule left in KV could still commit, so step 4
   comes before telling them it is done.
7. In Stripe, delete the customer if they ask for their billing record
   to go too.
8. The daily backups still hold the data until they roll over (14 days). Say so
   in the answer.

## Someone who used the box on kilncms.com asks to be removed

They have no account. Delete their rows (the address they gave, lower-cased):
`DELETE FROM prospects WHERE email = lower('<address>');`. The 30-day mark that
stops a second email is a hash in `gates` and goes by itself 30 days after they
asked. An email that was still waiting for room is not sent once its row is
gone. Nothing else was kept: no second email is ever sent.

## A visitor who sent a form entry asks to be removed

They have no account, and the entry is kept for the site's owner, who can
delete it in the dashboard. Find their rows by what they wrote (the address
they gave is usually enough), lower-cased:
`SELECT id, form_id, site_id, at FROM form_entries WHERE lower(data) LIKE '%' || lower('<address>') || '%';`
Check each row is theirs, then `DELETE FROM form_entries WHERE id IN (<those ids>);`.
The copy already emailed to the site's owner is the owner's to delete: tell
the visitor so, and tell the owner which entry it was. Nothing else was kept:
no connection address, and the hourly count is a hash that changes every day.
The daily backups still hold the rows until they roll over (14 days). Say so
in the answer.

## A site's owner leaves Kiln but keeps their site

Their repository keeps everything Kiln committed, which is theirs. The
`kiln-drafts` branch, `kiln/suggest-…` branches and `kiln/…` tags can be deleted
in GitHub. The worker's entries are deleted as in steps 2 to 5 above.
