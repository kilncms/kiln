#!/usr/bin/env node
/**
 * prepack — vendor the repo-root assets the wizard copies into user sites
 * (dist bundles, worker source, engine, templates) into cli/ so the published
 * @kilncms/create tarball is self-contained. Runs automatically on `npm pack` /
 * `npm publish` from cli/. The vendored copies are gitignored; the repo root
 * stays the source of truth.
 */
import { cpSync, rmSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const items = [
  ['dist', 'dist'],
  ['templates', 'templates'],
  ['src/engine.js', 'src/engine.js'],
  ['src/astro-firstpass.js', 'src/astro-firstpass.js'],   // worker/firstpass.js imports it
  ['src/react-app.js', 'src/react-app.js'],               // worker/prepare.js and worker/firstpass.js import it, and so does the wizard
  ['src/react-firstpass.js', 'src/react-firstpass.js'],   // react-app.js imports it
  ['src/react-lists.js', 'src/react-lists.js'],           // and this one, which imports react-firstpass.js
  ['src/srcset.js', 'src/srcset.js'],     // rescue.mjs reads it from PKG_ROOT/src
  ['integrations/astro/index.mjs', 'integrations/astro/index.mjs'],   // the helper the wizard puts into an Astro project
  ['src/autotag.js', 'src/autotag.js'],   // rescue.mjs auto-tags via PKG_ROOT/src/autotag.js
  ['src/builder-words.js', 'src/builder-words.js'],   // autotag.js imports it
  ['src/adapters', 'src/adapters'],       // source mode: wizard detection + doctor + worker copy step
  ['src/file-policy.js', 'src/file-policy.js'],   // imported by worker/index.js — wizard deploy fails without it
  ['worker/index.js', 'worker/index.js'],
  ['worker/cloud.js', 'worker/cloud.js'],
  ['worker/runbook.js', 'worker/runbook.js'],
  ['worker/sanitize-guard.js', 'worker/sanitize-guard.js'], // imported by worker/index.js — wizard deploy fails without it
  ['worker/mail.js', 'worker/mail.js'],                     // imported by worker/cloud.js
  ['worker/hosting.js', 'worker/hosting.js'],               // ditto — copying a hosted site's files to Cloudflare
  ['worker/members-gate.js', 'worker/members-gate.js'],     // imported by worker/hosting.js: the members gate a hosted site is uploaded with
  ['worker/hosted.js', 'worker/hosted.js'],                 // ditto — the record of hosted sites, the push webhook, the sweep
  ['worker/domain-mail.js', 'worker/domain-mail.js'],       // imported by worker/cloud.js: one forwarded email address on a hosted site's own domain
  ['worker/domain.js', 'worker/domain.js'],                 // imported by worker/cloud.js: a hosted site on its owner's own domain
  ['worker/old-files.js', 'worker/old-files.js'],           // imported by worker/cloud.js: files the pages still use from the old site at the domain that is moving
  ['worker/billing.js', 'worker/billing.js'],               // imported by worker/cloud.js: which billing company sells, and the calls to Stripe
  ['worker/register.js', 'worker/register.js'],             // imported by worker/cloud.js: a new domain through Kiln for a yearly hosting plan (switched off unless REGISTER_DOMAINS is "on")
  ['worker/bring.js', 'worker/bring.js'],                   // imported by worker/cloud.js and worker/index.js: bringing a site in from somewhere else, copied by a job outside the service
  ['worker/files-in.js', 'worker/files-in.js'],             // imported by worker/cloud.js: a site from a folder or a .zip on the person's computer (FILES_UPLOAD)
  ['worker/keeps.js', 'worker/keeps.js'],                   // imported by worker/cloud.js and worker/index.js: a site whose files Kiln keeps, for someone with no GitHub account
  ['worker/app-build.js', 'worker/app-build.js'],   // imported by worker/hosting.js: an app made with Vite and React, built by GitHub
  ['worker/schedules.js', 'worker/schedules.js'],   // imported by worker/index.js: what is waiting to be published at a set time
  ['worker/whose-address.js', 'worker/whose-address.js'],   // imported by worker/index.js and worker/cloud.js: whose site an address is, asked before members are let in
  ['worker/prepare.js', 'worker/prepare.js'],               // ditto — adding Kiln to a repository from the dashboard
  ['worker/firstpass.js', 'worker/firstpass.js'],           // ditto — the first pass at what can be edited (uses src/autotag.js)
  ['worker/sitecheck.js', 'worker/sitecheck.js'],           // ditto — the "Check this site" checklist
  ['worker/activity.js', 'worker/activity.js'],
  ['worker/customer-card.js', 'worker/customer-card.js'],   // imported by worker/cloud.js: the card and log the operator keeps about a customer (switched off until CUSTOMER_CARD is "on")
  ['worker/address.js', 'worker/address.js'],               // an address a person gives waits until its own link confirms it (only while ADDRESS_CONFIRM is "on")
  ['worker/gates.js', 'worker/gates.js'],                   // ditto: marks and counts that hold when requests arrive together (owner-alerts.js imports it)
  ['worker/first-answers.js', 'worker/first-answers.js'],   // what a new person says before their first site (only while FIRST_QUESTIONS is "on")
  ['worker/asks.js', 'worker/asks.js'],                     // what a customer asks or answers from the dashboard, and what they told Stripe on cancelling
  ['worker/engage.js', 'worker/engage.js'],                 // the eight settings of what a customer is asked and what Kiln records by itself (each "off" until it is set "on")
  ['worker/needs.js', 'worker/needs.js'],                   // imported by worker/cloud.js: whom the operator would do well to write to today
  ['worker/auto-notes.js', 'worker/auto-notes.js'],         // imported by worker/cloud.js and worker/index.js: the automatic notes (only while AUTO_NOTES is "on")
  ['worker/auto-notes-admin.js', 'worker/auto-notes-admin.js'], // imported by worker/cloud.js: the operator's side of the automatic notes (the overview's additions, the notes page, pause, resume or stop)
  ['worker/prospects.js', 'worker/prospects.js'],           // imported by worker/index.js and cloud.js: the box on kilncms.com (answers 404 while PROSPECTS is off)
  ['worker/forms.js', 'worker/forms.js'],                   // imported by worker/index.js and cloud.js: forms on customers' sites (answers 404 while FORMS is off)
  ['worker/body.js', 'worker/body.js'],                     // imported by worker/index.js and forms.js: a request's body read with a cap on its size
  ['worker/joins.js', 'worker/joins.js'],                   // imported by worker/cloud.js and worker/auto-notes.js: two accounts of one person made into one (nothing calls the join yet)
  ['worker/replies-in.js', 'worker/replies-in.js'],         // imported by worker/index.js: the email handler (forwards always; reads only while REPLIES_IN is "on")
  ['worker/operator-write.js', 'worker/operator-write.js'], // imported by worker/cloud.js: a note from the operator to one person, its drafts and its one send (only while CUSTOMER_CARD is "on")
  ['worker/operator-copy.js', 'worker/operator-copy.js'],   // imported by worker/cloud.js: the operator copies a site in for a person, or runs a copy again (only while OPERATOR_COPY is "on")
  ['worker/alerts.js', 'worker/alerts.js'],                 // ditto — the operator's alerts (switched off until ALERTS is "on")
  ['worker/owner-alerts.js', 'worker/owner-alerts.js'],     // imported by worker/cloud.js and worker/index.js: what the operator hears about customers, as it happens and once a morning (switched off until OWNER_ALERTS is "on")
  ['worker/card-failed.js', 'worker/card-failed.js'],       // imported by worker/cloud.js and worker/operator-write.js: the customer's email when a charge fails
  ['worker/waiting-notices.js', 'worker/waiting-notices.js'],   // imported by worker/index.js and worker/cloud.js: the email to a site's owner when suggestions or comments wait
  ['worker/past-sites.js', 'worker/past-sites.js'],         // imported by worker/cloud.js and worker/operator-write.js: what is known of the sites an account no longer has
  ['worker/copy-jobs.js', 'worker/copy-jobs.js'],           // ditto — the jobs that copy sites, as GitHub sees them (nothing without the copying of sites)
  ['worker/daily-check.js', 'worker/daily-check.js'],       // ditto — the daily site check (switched off until SITE_CHECK_DAILY is "on")             // ditto — the activity record (switched off until ACTIVITY_RECORD is "on")
  ['worker/daily-totals.js', 'worker/daily-totals.js'],     // ditto — the daily totals (switched off until DAILY_TOTALS is "on")
  ['worker/four-numbers.js', 'worker/four-numbers.js'],    // ditto — the operator's four numbers and fixed costs
  ['worker/host-signals.js', 'worker/host-signals.js'],     // imported by worker/cloud.js: what a person's own host left on GitHub for the commits it publishes
  ['worker/live-match.js', 'worker/live-match.js'],         // imported by worker/cloud.js: whether the live site comes from the files Kiln would change
  ['worker/signin-notice.js', 'worker/signin-notice.js'],   // imported by worker/cloud.js: the notice when a way to sign in is added or removed
  ['worker/own-host.js', 'worker/own-host.js'],             // imported by worker/cloud.js: the plan and host chosen for a copy (switched off until OWN_HOST_MOVE is "on")
  ['worker/own-move.js', 'worker/own-move.js'],             // imported by worker/cloud.js: a paid copy's move into the person's own GitHub (switched off until OWN_HOST_MOVE is "on")
  ['worker/usage.js', 'worker/usage.js'],                   // imported by worker/cloud.js and worker/index.js: anonymous usage pings and the daily public numbers (switched off until USAGE_RECEIVER is "on")
  ['worker/security-log.js', 'worker/security-log.js'],     // ditto — the security log (switched off until SECURITY_LOG is "on")
  ['worker/problems.js', 'worker/problems.js'],             // ditto — the problem tally (switched off until PROBLEM_TALLY is "on")
  ['worker/feature-use.js', 'worker/feature-use.js'],       // ditto — feature use (switched off until FEATURE_USE is "on")
  ['worker/editor-days.js', 'worker/editor-days.js'],       // ditto — the days an editor was opened (switched off until EDITOR_DAYS is "on")
  ['worker/section-scope.js', 'worker/section-scope.js'],   // ditto — section limits on page writes
  ['worker/source.js', 'worker/source.js'],                 // ditto — source-mode endpoints
  ['worker/lookafter.js', 'worker/lookafter.js'],           // imported by worker/cloud.js and worker/hosted.js: a hosted site gets Kiln, a character set, a first pass and a current editor by itself
  ['worker/signin-trouble.js', 'worker/signin-trouble.js'],     // imported by worker/index.js: the page a person sees when the last step of a sign-in fails
  ['worker/update.js', 'worker/update.js'],                 // imported by worker/cloud.js: updating the editor in a repository from the dashboard
  ['LICENSE', 'LICENSE'],
];

// Whatever the files above import goes along too, found by reading them: a list kept by hand falls behind.
const named = new Set(items.map(([from]) => from));
const covered = (f) => named.has(f) || items.some(([from]) => f.startsWith(`${from}/`));
const looked = new Set();
(function follow(f) {
  if (looked.has(f) || !existsSync(path.join(ROOT, f))) return;
  looked.add(f);
  if (!covered(f)) { items.push([f, f]); named.add(f); }
  for (const m of readFileSync(path.join(ROOT, f), 'utf8').matchAll(/(?:from|import\()\s*['"](\.[^'"]+\.m?js)['"]/g)) follow(path.posix.join(path.posix.dirname(f), m[1]));
  if (f === 'worker/index.js') for (const n of [...named]) if (/\.m?js$/.test(n)) follow(n);
})('worker/index.js');

// What this script puts into cli/. All of it is generated and gitignored.
const VENDORED = ['dist', 'templates', 'src', 'worker', 'integrations', 'LICENSE'];
for (const dir of VENDORED) {
  rmSync(path.join(HERE, dir), { recursive: true, force: true });
}
// `node prepack.mjs --clean` (npm runs it as postpack) only removes them.
// Left in place they would shadow the repository's own dist/, worker/ and
// templates/ for anyone running cli/index.mjs from this checkout afterwards.
if (process.argv.includes('--clean')) process.exit(0);

for (const [from, to] of items) {
  const src = path.join(ROOT, from);
  if (!existsSync(src)) {
    console.error(`prepack: missing ${src} — run \`npm run build\` at the repo root first`);
    process.exit(1);
  }
  cpSync(src, path.join(HERE, to), { recursive: true });
}
console.log('prepack: vendored dist/, worker/, src/engine.js, templates/ into cli/');
