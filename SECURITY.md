# Security Policy

Kiln writes to your Git repository and gates members-only content, so we take
security reports seriously and are grateful to the people who send them.

Kiln is operated by Wilder Idea LLC.

## Reporting a vulnerability

**Please do not open a public GitHub issue for a security vulnerability.**

Report it privately through GitHub: open the repository's **Security** tab and
choose **Report a vulnerability**, or go straight to
<https://github.com/kilncms/kiln/security/advisories/new>. If you cannot use
that, write to **hello@kilncms.com**.

Tell us enough to reproduce it: the part of Kiln affected, the version or the
address you tested, the steps, and what an attacker could do with it.

## What to expect

- We acknowledge your report within 2 business days.
- We tell you whether we can reproduce it, and keep you updated while we work
  on a fix.
- When the fix is released we credit you in the advisory and the changelog,
  unless you would rather not be named.
- We ask that you give us a reasonable time to fix the problem before you
  write about it in public: 90 days, or sooner once a fix is released.

We do not pay bounties.

## What this policy covers

- The code in this repository: the editor, the `kiln-auth` worker, the
  members gate and the command-line tool.
- The service we run: `auth.kilncms.com`, `app.kilncms.com` and
  `kilncms.com`.

Websites that Kiln's customers make with it belong to those customers. If you
find a problem on one of them that comes from Kiln itself, report it to us. If
it comes from the site's own code, report it to the site's owner. To report a
site that is being used for phishing, malware or spam, write to
hello@kilncms.com. Problems in GitHub, Cloudflare, Google or Stripe go to
those companies.

## Good-faith research

We will not take legal action against you, or ask law enforcement to
investigate you, for security research on Kiln that is done in good faith and
keeps to these rules:

- Test against your own account and your own sites, or against a copy of Kiln
  you host yourself. Do not read, change or delete anyone else's data. If you
  come across someone else's data, stop, and tell us.
- Do not degrade the service: no denial-of-service testing, no spam, no
  automated scanning at a volume that gets in other people's way.
- No social engineering of us, our customers or our providers, and no
  physical attacks.
- Report what you find to us promptly, and give us the time above before you
  publish.

If you are not sure whether something is allowed, ask first at
hello@kilncms.com.

## Supported versions

| Version | Gets security fixes |
|---------|---------------------|
| the [latest release](https://github.com/kilncms/kiln/releases/latest) (0.22.x on December 27, 2026) | yes |
| anything older | no |

A fix goes into a new release, and older releases do not get it. The service we
run is always on the latest release. If you host Kiln yourself, update to get a
fix: `npx github:kilncms/kiln#release update --worker` for your sign-in service,
then `npx github:kilncms/kiln#release update` for the editor on your site.
`npx github:kilncms/kiln#release doctor` prints the versions you run and the latest one.

## Security-sensitive surface

If you are reviewing or reporting, these are the areas that matter most:

- **GitHub App OAuth**: sign-in flow, `state` nonces, and the server-side
  session/refresh-token store in Workers KV.
- **The owner's session**: a site owner's GitHub token is kept in Workers KV
  and never handed to the browser, which holds a session id. Every call the
  owner's editor makes goes through the worker's proxy, bound to one
  repository and one site address, and the token is renewed on the server.
  (A site still on editor files from before this change keeps the old
  behavior, a token in the browser, until its editor files are updated.) Any
  way to make an owner session reach another repository, or to read the token
  it holds, is high severity.
- **Google sign-in for editors and members**: invited people are added to a
  per-repo email allowlist (the "People" list) and authenticate with Google;
  editor sessions are opaque tokens stored in Workers KV, scoped to the repo
  and to the path/section grants for that person, and the worker checks both
  on every save (`worker/section-scope.js` for sections). Editors never hold GitHub
  credentials, and the GitHub App installation token never reaches the browser.
- **Commit proxy**: the `kiln-auth` worker holds a GitHub App installation
  token and proxies editor commits behind a strict method+path allowlist
  (one repo, content paths only, no deletes). Bypasses of that allowlist are
  high severity.
- **One repository per session and token**: an editor session, a member's
  sign-in and an API token carry the id of the repository they were made for,
  and are refused when the name they reach it by answers as a different
  repository (a renamed repository whose old name someone else then takes).
  Any way to use one against another repository is high severity.
- **What an editor session may write**: pages and stylesheets, plus an
  explicit list of inert upload types (raster images, PDF, Office documents,
  fonts, audio, video), each under 15 MB and checked by its leading bytes
  (`src/file-policy.js`). SVG, XML, XSL and XHTML are refused outright: a
  browser runs script from them in the site's origin, where the owner's
  session is kept. HTML written by an editor may add no script, event
  handler or framing that the committed page did not already have
  (`worker/sanitize-guard.js`). Any way for an editor session or an API token
  to land executable content on the site is high severity.
- **Members HMAC gate**: the Cloudflare Pages Function under
  `functions/members/` that validates the HMAC-signed, HttpOnly, Secure cookie
  protecting `/members/` pages and files, and marks what it serves
  `private, no-store`.
- **Addresses the worker requests**: AI assist fetches a picture at an address the
  caller names (public hosts only, checked on every redirect), and Kiln Cloud
  requests the addresses of its customers' sites. Any way to make the worker
  reach another address is high severity.

Forged sessions, allowlist escapes, script execution by an invited editor,
token leakage to the browser, and members-gate bypasses are the
highest-priority classes of issue.
