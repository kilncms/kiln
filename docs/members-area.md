# The members area

Back to the [README](../README.md). The guide to send to a member is
[for-members.md](for-members.md); the owner's view is in
[for-site-owners.md](for-site-owners.md#the-members-area).

A static site can have a private section. Everything under `/members/`, pages **and**
files such as PDFs, is checked at the edge by a Cloudflare Pages Function before it is
served. The function reads a signed cookie (HMAC, HttpOnly, Secure), and gated
responses are sent `private, no-store`, so neither a shared cache nor the browser keeps
a copy after a member signs out. There is no database and no per-seat price: members
are entries in the site's People list.

The members area needs Cloudflare Pages or our hosting. On Cloudflare Pages the gate is
a Pages Function that you add to the site ([Setup on Cloudflare Pages](#setup-on-cloudflare-pages)).
On our hosting (the Kiln Cloud + hosting plan) there are no functions and no secrets to
set up. Members sign in with Google, or with a link sent to their email, so the sign-in
service needs [Google sign-in](google-sign-in.md) or a way to send email
(`CUSTOMER_MAIL_FROM` in [ENVIRONMENTS.md](../ENVIRONMENTS.md)); sites on Kiln Cloud,
with or without hosting, have both already.

## On our hosting

Where the service has it switched on (`MEMBERS_AREA`), the site's page in the dashboard
shows **Members area** under People.

1. Press **Make a members area**. The site gets a first members page at `/members/` and a
   page to sign in at, `/members-login.html`, both with the look of the site's own pages.
2. Press **Invite a person**, choose **Member** and type their email address. Tell them
   the address of the members area: signing in is on that page.
3. In the editor, **New post or page** asks who can open a new page: **Members only** puts
   it in the members area. A picture or a document added to a members page is kept there
   too.
4. **Switch off** closes the area. Its pages are kept in the site's files, where our hosting
   shows them to nobody, or deleted. Kept pages come back as they were when it is switched on
   again. The dashboard says the area is closed once nobody is let in any more, about half a
   minute after the switch: until then an address may still answer from the copy before.
   If the site could not be copied without the pages, the gate is shut instead and lets
   nobody in, and we try the copy again every five minutes until it is done, also when the
   plan has ended. The dashboard says what holds the copy.

The pages and the gate go up in one upload. When the gate cannot go up, the pages stay
behind and their addresses answer "not found". That holds at the site's temporary address
and at its own domain, and a preview never carries members pages. As soon as the area is
made, we ask for its first page without a sign-in, at each address of the site. If the
page were ever handed out, the area would be closed again at once.

When the page to sign in at (`/members-login.html`) is taken out of the site's files,
nobody can sign in. The dashboard says so, and one button puts the page back.

A line of the site's `_redirects` file that could show a members page at another address is
left out of what we publish. The site's page in the dashboard names the line.

**When a copy does not go up.** The area is closed all the same. The gate signs members in
with a secret of the site's own (`KILN_MEMBER_SECRET`), and a gate without one lets nobody
in, somebody with a sign-in from before neither. So when the copy without the pages is refused or cannot be
made, we take the secret away (`shutGate()` in `worker/hosting.js`), which needs none of the
site's files and no other permission than putting a site up does. The rest of the site stays
as it is. The five-minute run does it again for as long as the copy is owed, because a copy
that was already running puts the gate up with its secret once more. The next copy that goes
up has no members pages or, when the area was switched on again, a gate with its secret.

**What our hosting does not take.** One file or line never holds the rest of a site. A file
over 25 MB, a file whose name has a `%` in it that is no code for a letter (`100% true.pdf`),
and a line of `_redirects` or `_headers` that Cloudflare would refuse
(`worker/settings-files.js`) are left out, and the site's page in the dashboard names them
with the reason.

It is refused, and nothing is changed, when somebody else could show the pages: the
repository on GitHub is public, GitHub Pages publishes it, or its owner has not said that
no other host does. It is also refused when the site already has a folder of that name
spelled another way (`Members`) or a page of its own at `/members-login.html`.

**By hand.** Pages put under `members/` in the site's files are guarded in the same way,
with the switch on or off. Copy `templates/members-login.html` to the top of the site, so
that members have a page to sign in at. On a site built with Astro this is the way: pages
go in `src/pages/members`, and `members-login.html` in `public`. **Check this site** in
the dashboard says whether the members area is on.

**Leaving our hosting.** Another host does not have our gate. `membersArea()` in
`src/members-area.js` is the one place that says whether a site has members pages, closed
ones included, so that a move can be refused while it has.

## Who may open the pages

Members on the site's People list, until the day set for them. The site's owner, and
every editor whose pages take in all of `members/`, open the
members pages with the sign-in they edit with: the sign-in page takes them through by
itself, for as long as they may change the site. An editor kept to other pages, or to some
of the members pages, is turned away at the pages, but every invited
editor can read the files of the whole site in the editor, members pages included.

## Setup on Cloudflare Pages

On a site that already has a members gate, `npx github:kilncms/kiln#release update`
brings these files up to date. To add one by hand, copy from this repository into your
site:

- the whole `templates/functions/` folder into the site's `functions/` folder
  (`_kiln.js`, `_middleware.js`, `members/_middleware.js` and
  `api/member-redeem-google.js`). The top-level `_middleware.js` sends an encoded
  address such as `/%6Dembers/` to its plain form, so it cannot skip the gate;
- `templates/_routes.json` to the site root, which sends only members addresses, and
  addresses with a `%` in them, to the functions;
- `templates/members-login.html` to the site root, the page where members sign in.

Then set the two Pages secrets:

```bash
openssl rand -hex 32 | npx wrangler pages secret put KILN_MEMBER_SECRET --project-name <project>
printf 'https://kiln-auth.you.workers.dev' | npx wrangler pages secret put KILN_WORKER --project-name <project>
```

Those two secrets are all the members area needs: `KILN_MEMBER_SECRET` signs the member
cookie, and `KILN_WORKER` points the sign-in function at your sign-in service.

## Adding members

Open **People & access** in the Kiln menu and add someone by the email address they sign in with as a
**Member**, for 1 to 360 days or with no end date. They sign in at
`/members-login.html`. Removing someone ends their access within about five minutes, even while they
are signed in.

When a Kiln Cloud plan ends, members who are already signed in lose access within about
five minutes.
